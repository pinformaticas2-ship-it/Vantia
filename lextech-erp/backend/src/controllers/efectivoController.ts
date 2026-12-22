// ── Pagos y cobros en efectivo del expediente (03/12/2026) ───────────────────
// El despacho paga en efectivo a un procurador, colaborador… o cobra en
// efectivo a un cliente. Se elige a la persona, se pone el importe y el
// concepto, y esa persona firma el recibo en el momento (en una tableta Wacom
// STU conectada al ordenador, o en la pantalla con el dedo o el ratón).
//
// El texto del recibo sale de una plantilla por despacho con variables
// ({{nombre}}, {{documento}}, {{importe}}…). La fecha es SIEMPRE la del
// momento de firmar, puesta aquí en el servidor.
//
// Al firmar se genera el PDF (texto + firma + datos de la firma), se guarda en
// el registro y en los adjuntos del expediente, y si se pide se anota en el
// libro de apuntes (pago → gasto/cargo, cobro → provisión/abono).
import { Request, Response } from 'express';
import crypto from 'crypto';
import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import pool from '../config/database';
import { saveExpedienteAttachmentFromBuffer } from './filesController';
import { getClientIp } from '../utils/clientIp';
import { logActivityForReq } from './activityController';
import { eurosEnLetras } from '../services/plantillasFormulas';

const org = (req: Request) => (req as any).organizacionId as string;
const uid = (req: Request) => (req as any).auth?.userId || 'SYSTEM';
function nombreUsuario(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name || c.full_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || req.auth?.userId || 'Sistema';
}

type Tipo = 'pago' | 'cobro';
const ORIGENES = ['cliente', 'procurador', 'abogado', 'colaborador', 'trabajador', 'proveedor', 'contrario', 'otro'];
// Fichas de la Base de datos (directorio_profesionales) a las que se puede pagar o cobrar.
const TIPOS_BD: Record<string, string> = { PROCURADOR: 'procurador', ABOGADO: 'abogado', COLABORADOR: 'colaborador', TRABAJADOR: 'trabajador', PROVEEDOR: 'proveedor' };

// Mismo texto por defecto que el frontend (components/expediente/efectivo.ts).
export const PLANTILLA_POR_DEFECTO: Record<Tipo, string> = {
  pago:
    'Yo, {{nombre}}, con {{tipo_documento}} {{documento}}, declaro haber recibido de {{despacho}} la cantidad de {{importe}} ({{importe_letras}}) en efectivo, en concepto de {{concepto}}, en relación con el expediente {{expediente}}.\n\n'
    + 'Y para que así conste, firmo el presente recibo en {{lugar}}, a {{fecha}}.',
  cobro:
    'Yo, {{nombre}}, con {{tipo_documento}} {{documento}}, declaro haber entregado a {{despacho}} la cantidad de {{importe}} ({{importe_letras}}) en efectivo, en concepto de {{concepto}}, en relación con el expediente {{expediente}}.\n\n'
    + '{{despacho}} da por recibida dicha cantidad. Y para que así conste, firmo el presente recibo en {{lugar}}, a {{fecha}}.',
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Fecha y hora en España (el servidor puede estar en UTC). */
function enMadrid(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { dia: Number(p.day), mes: Number(p.month), anio: Number(p.year), hora: `${p.hour}:${p.minute}` };
}
const dos = (n: number) => String(n).padStart(2, '0');

export function tipoDocumento(doc: string): string {
  const d = String(doc || '').toUpperCase().replace(/[\s.-]/g, '');
  if (/^[XYZ]\d{7}[A-Z]$/.test(d)) return 'NIE';
  if (/^\d{8}[A-Z]$/.test(d)) return 'DNI';
  if (/^[A-HJNP-SUVW]\d{7}[0-9A-J]$/.test(d)) return 'CIF';
  return 'DNI/NIE';
}
export const importeTexto = (n: number) =>
  `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })} €`;

export function rellenarPlantilla(texto: string, v: Record<string, string>): string {
  return String(texto || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k) => (k.toLowerCase() in v ? v[k.toLowerCase()] : m));
}

async function datosExpediente(expedienteId: string, organizacionId: string) {
  const { rows: [e] } = await pool.query(
    `SELECT e.id, e.anio, e.num_exp, e.ref_expediente, e.descripcion, e.cliente_id, e.cliente_nombre, e.procurador, e.abogado_propio,
            o.nombre AS despacho, o.nif_cif AS cif_despacho, o.direccion_fiscal
       FROM expedientes e JOIN organizaciones o ON o.id = e.organizacion_id
      WHERE e.id = $1 AND e.organizacion_id = $2`, [expedienteId, organizacionId]);
  return e || null;
}
const refExpediente = (e: any) => e.ref_expediente || `${e.anio}/${e.num_exp}`;

async function plantillas(organizacionId: string): Promise<Record<Tipo, string>> {
  const { rows } = await pool.query(`SELECT tipo, texto FROM recibos_efectivo_plantillas WHERE organizacion_id = $1`, [organizacionId]);
  const out = { ...PLANTILLA_POR_DEFECTO };
  for (const r of rows) if (r.tipo === 'pago' || r.tipo === 'cobro') out[r.tipo as Tipo] = r.texto;
  return out;
}

// ── GET /api/expedientes/:id/efectivo/personas ──────────────────────────────
// A quién se puede pagar o cobrar: primero las del expediente (cliente,
// procurador, abogado), luego la Base de datos (procuradores, abogados,
// colaboradores, trabajadores, proveedores) con su NIF para rellenar el recibo solo.
export async function personasEfectivo(req: Request, res: Response) {
  try {
    const e = await datosExpediente(req.params.id, org(req));
    if (!e) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });
    const nombreEnt = (c: any) => (c.commercial_name && !c.first_name ? c.commercial_name : [c.first_name, c.last_name].filter(Boolean).join(' ')) || c.commercial_name || '';
    const personas: any[] = [];
    if (e.cliente_id) {
      const { rows: [c] } = await pool.query(`SELECT id, first_name, last_name, commercial_name, nif_cif FROM entities WHERE id = $1`, [e.cliente_id]);
      if (c) personas.push({ origen: 'cliente', ref: c.id, nombre: nombreEnt(c), documento: c.nif_cif || '', delExpediente: true });
    } else if (e.cliente_nombre) {
      personas.push({ origen: 'cliente', ref: null, nombre: e.cliente_nombre, documento: '', delExpediente: true });
    }
    const { rows: dir } = await pool.query(
      `SELECT id, tipo, first_name, last_name, nif_cif, despacho FROM directorio_profesionales
        WHERE organizacion_id = $1 AND tipo = ANY($2::text[]) AND deleted_at IS NULL AND COALESCE(estado, 'Alta') <> 'Baja'
        ORDER BY first_name, last_name`, [org(req), Object.keys(TIPOS_BD)]);
    const norm = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
    const delExp = new Set([norm(e.procurador), norm(e.abogado_propio)].filter(Boolean));
    const usados = new Set<string>();
    for (const d of dir) {
      const nombre = [d.first_name, d.last_name].filter(Boolean).join(' ');
      const origen = TIPOS_BD[d.tipo] || 'otro';
      const enExp = delExp.has(norm(nombre));
      if (enExp) usados.add(norm(nombre));
      personas.push({ origen, ref: d.id, nombre, documento: d.nif_cif || '', detalle: d.despacho || null, delExpediente: enExp });
    }
    // Procurador / abogado escritos a mano en el expediente y que no están en el Directorio.
    for (const [origen, n] of [['procurador', e.procurador], ['abogado', e.abogado_propio]] as const) {
      if (n && !usados.has(norm(n))) personas.push({ origen, ref: null, nombre: n, documento: '', delExpediente: true });
    }
    personas.sort((a, b) => Number(b.delExpediente) - Number(a.delExpediente));
    res.json({
      success: true,
      data: {
        personas,
        expediente: { ref: refExpediente(e), descripcion: e.descripcion, cliente: e.cliente_nombre },
        despacho: { nombre: e.despacho, cif: e.cif_despacho, direccion: e.direccion_fiscal },
        plantillas: await plantillas(org(req)),
        porDefecto: PLANTILLA_POR_DEFECTO,
      },
    });
  } catch (err: any) {
    console.error('personasEfectivo:', err?.message || err);
    res.status(500).json({ success: false, error: 'No se pudieron cargar las personas.' });
  }
}

// ── PUT /api/expedientes/:id/efectivo/plantilla  { tipo, texto | null } ─────
// Guarda el texto del recibo para todo el despacho (null = volver al de serie).
export async function guardarPlantillaEfectivo(req: Request, res: Response) {
  const tipo = req.body?.tipo as Tipo;
  if (tipo !== 'pago' && tipo !== 'cobro') return res.status(400).json({ success: false, error: 'Tipo inválido.' });
  const texto = req.body?.texto == null ? null : String(req.body.texto).trim().slice(0, 2000);
  try {
    if (!texto) await pool.query(`DELETE FROM recibos_efectivo_plantillas WHERE organizacion_id = $1 AND tipo = $2`, [org(req), tipo]);
    else await pool.query(
      `INSERT INTO recibos_efectivo_plantillas (organizacion_id, tipo, texto) VALUES ($1,$2,$3)
       ON CONFLICT (organizacion_id, tipo) DO UPDATE SET texto = EXCLUDED.texto, updated_at = NOW()`, [org(req), tipo, texto]);
    res.json({ success: true, data: await plantillas(org(req)) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'No se pudo guardar el texto del recibo.' });
  }
}

// ── GET /api/expedientes/:id/efectivo ───────────────────────────────────────
export async function listarRecibosEfectivo(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT id, anio, numero, tipo, persona_origen, persona_nombre, persona_documento, concepto, importe, estado,
              dispositivo, file_id, apunte_id, firmado_at, anulado_at, created_by_nombre
         FROM recibos_efectivo WHERE expediente_id = $1 AND organizacion_id = $2 ORDER BY firmado_at DESC`, [req.params.id, org(req)]);
    res.json({ success: true, data: rows });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'No se pudieron cargar los recibos.' });
  }
}

// ── PDF ─────────────────────────────────────────────────────────────────────
/** pdf-lib con fuentes estándar solo dibuja WinAnsi: lo que no quepa sale como «?». */
function limpio(font: PDFFont, s: string): string {
  let out = '';
  for (const ch of String(s || '').replace(/\t/g, ' ').replace(/\r/g, '')) {
    if (ch === '\n') { out += ch; continue; } // los saltos de párrafo los reparte partirLineas
    try { font.widthOfTextAtSize(ch, 10); out += ch; } catch { out += '?'; }
  }
  return out;
}
function partirLineas(font: PDFFont, texto: string, size: number, ancho: number): string[] {
  const lineas: string[] = [];
  for (const parrafo of texto.split('\n')) {
    if (!parrafo.trim()) { lineas.push(''); continue; }
    let actual = '';
    for (const palabra of parrafo.split(/\s+/)) {
      const prueba = actual ? `${actual} ${palabra}` : palabra;
      if (font.widthOfTextAtSize(prueba, size) <= ancho || !actual) actual = prueba;
      else { lineas.push(actual); actual = palabra; }
    }
    lineas.push(actual);
  }
  return lineas;
}

export async function generarPdf(d: {
  tipo: Tipo; numero: string; despacho: string; cifDespacho: string | null; direccion: string | null;
  texto: string; importe: number; concepto: string; expediente: string; nombre: string; documento: string;
  fechaTexto: string; firmaPng: Buffer; dispositivo: string; registradoPor: string; ip: string; id: string;
}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const firma = await pdf.embedPng(d.firmaPng);
  const page = pdf.addPage([595.28, 841.89]);
  const X = 56, ANCHO = 595.28 - 112;
  const gris = rgb(0.38, 0.4, 0.46), negro = rgb(0.08, 0.09, 0.11), linea = rgb(0.82, 0.84, 0.87);
  const txt = (s: string, x: number, y: number, size: number, f: PDFFont = font, color = negro) =>
    page.drawText(limpio(f, s), { x, y, size, font: f, color });

  // Cabecera: despacho a la izquierda, número y fecha a la derecha.
  let y = 785;
  txt(d.despacho, X, y, 13, bold);
  if (d.cifDespacho) txt(`CIF/NIF: ${d.cifDespacho}`, X, y - 15, 8.5, font, gris);
  if (d.direccion) {
    partirLineas(font, limpio(font, d.direccion), 8.5, 260).slice(0, 3)
      .forEach((l, i) => txt(l, X, y - (d.cifDespacho ? 27 : 15) - i * 11, 8.5, font, gris));
  }
  const der = (s: string, yy: number, size: number, f: PDFFont) => {
    const s2 = limpio(f, s);
    page.drawText(s2, { x: X + ANCHO - f.widthOfTextAtSize(s2, size), y: yy, size, font: f, color: negro });
  };
  der(`Recibo nº ${d.numero}`, y, 10.5, bold);
  der(`Expediente ${d.expediente}`, y - 15, 8.5, font);

  y = 690;
  page.drawLine({ start: { x: X, y: y + 18 }, end: { x: X + ANCHO, y: y + 18 }, thickness: 1, color: linea });
  txt(d.tipo === 'pago' ? 'RECIBO DE PAGO EN EFECTIVO' : 'RECIBO DE COBRO EN EFECTIVO', X, y - 8, 16, bold);

  // Importe destacado
  y -= 52;
  page.drawRectangle({ x: X, y: y - 14, width: ANCHO, height: 44, color: rgb(0.97, 0.97, 0.98), borderColor: linea, borderWidth: 1 });
  txt('IMPORTE', X + 14, y + 12, 7.5, bold, gris);
  txt(importeTexto(d.importe), X + 14, y - 4, 16, bold);
  const letras = limpio(font, eurosEnLetras(d.importe));
  partirLineas(font, letras, 8.5, ANCHO - 200).slice(0, 2).forEach((l, i) => txt(l, X + 190, y + 6 - i * 11, 8.5, font, gris));

  // Cuerpo
  y -= 52;
  // Si el texto es largo se reduce la letra (hasta 8 pt) para que quepa entero
  // encima de la firma; lo firmado no se puede cortar.
  const cuerpo = limpio(font, d.texto);
  let size = 11, lineas = partirLineas(font, cuerpo, size, ANCHO);
  const alto = (ls: string[], s: number) => ls.reduce((h, l) => h + (l ? s * 1.45 : s * 0.9), 0);
  while (size > 8 && alto(lineas, size) > y - 330) { size -= 0.5; lineas = partirLineas(font, cuerpo, size, ANCHO); }
  for (const l of lineas) {
    if (l) txt(l, X, y, size);
    y -= l ? size * 1.45 : size * 0.9;
  }
  y = Math.max(y, 300);

  // Firma
  y -= 30; // la firma, justo debajo del texto (el texto se corta antes de y = 330)
  txt('Firma', X, y, 9, bold, gris);
  const caja = { x: X, y: y - 150, w: 300, h: 140 };
  page.drawRectangle({ x: caja.x, y: caja.y, width: caja.w, height: caja.h, borderColor: linea, borderWidth: 1 });
  const esc = Math.min((caja.w - 20) / firma.width, (caja.h - 20) / firma.height, 1);
  page.drawImage(firma, {
    x: caja.x + (caja.w - firma.width * esc) / 2, y: caja.y + (caja.h - firma.height * esc) / 2,
    width: firma.width * esc, height: firma.height * esc,
  });
  let yy = caja.y - 16;
  txt(d.nombre, X, yy, 10, bold); yy -= 13;
  if (d.documento) { txt(`${tipoDocumento(d.documento)}: ${d.documento}`, X, yy, 9, font, gris); yy -= 12; }
  txt(`Firmado el ${d.fechaTexto} (hora de Madrid)`, X, yy, 9, font, gris);

  // Datos de la firma, a la derecha de la caja
  let ey = y - 8;
  const ex = X + 320;
  const dato = (k: string, v: string) => {
    txt(k, ex, ey, 7.5, bold, gris); ey -= 10;
    partirLineas(font, limpio(font, v), 8, ANCHO - 320).slice(0, 2).forEach((l) => { txt(l, ex, ey, 8, font, negro); ey -= 10; });
    ey -= 4;
  };
  dato('Concepto', d.concepto);
  dato('Firmado con', d.dispositivo === 'wacom' ? 'Tableta de firma Wacom STU' : 'Pantalla (dedo o ratón)');
  dato('Registrado por', d.registradoPor);
  dato('Dirección IP', d.ip || '-');
  dato('Referencia', d.id);

  page.drawText(limpio(font, 'Firma electrónica simple (art. 3.10 del Reglamento eIDAS) realizada de forma presencial. Documento generado por Dominica.'),
    { x: X, y: 40, size: 7, font, color: gris });
  pdf.setTitle(limpio(font, `Recibo ${d.numero} - ${d.nombre}`));
  pdf.setProducer('Dominica');
  pdf.setCreationDate(new Date());
  return Buffer.from(await pdf.save());
}

// ── POST /api/expedientes/:id/efectivo ──────────────────────────────────────
// { tipo, persona: { origen, ref, nombre, documento }, importe, concepto, lugar,
//   plantilla, firma: 'data:image/png;base64,…', dispositivo, anotar }
export async function crearReciboEfectivo(req: Request, res: Response) {
  const b = req.body || {};
  const tipo = b.tipo as Tipo;
  if (tipo !== 'pago' && tipo !== 'cobro') return res.status(400).json({ success: false, error: 'Elige si es un pago o un cobro.' });
  const nombre = String(b.persona?.nombre || '').trim().slice(0, 250);
  const documento = String(b.persona?.documento || '').trim().toUpperCase().slice(0, 30);
  const origen = ORIGENES.includes(b.persona?.origen) ? b.persona.origen : 'otro';
  const ref = /^[0-9a-f-]{36}$/i.test(String(b.persona?.ref || '')) ? b.persona.ref : null;
  const concepto = String(b.concepto || '').trim().slice(0, 300);
  const lugar = String(b.lugar || '').trim().slice(0, 120);
  const importe = Math.round(Number(b.importe) * 100) / 100;
  if (!nombre) return res.status(400).json({ success: false, error: 'Elige a la persona.' });
  if (!documento) return res.status(400).json({ success: false, error: 'Falta el DNI/NIE de la persona.' });
  if (!Number.isFinite(importe) || importe <= 0 || importe > 10_000_000) return res.status(400).json({ success: false, error: 'El importe no es válido.' });
  if (!concepto) return res.status(400).json({ success: false, error: 'Pon el concepto.' });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(b.firma || ''));
  if (!m) return res.status(400).json({ success: false, error: 'Falta la firma.' });
  const png = Buffer.from(m[1], 'base64');
  if (png.length < 300 || png.length > 2 * 1024 * 1024) return res.status(400).json({ success: false, error: 'La firma no es válida; vuelve a firmar.' });
  const dispositivo = b.dispositivo === 'wacom' ? 'wacom' : 'pantalla';

  const e = await datosExpediente(req.params.id, org(req)).catch(() => null);
  if (!e) return res.status(404).json({ success: false, error: 'Expediente no encontrado' });

  const ahora = new Date();
  const md = enMadrid(ahora);
  const plantilla = String(b.plantilla || '').trim().slice(0, 2000) || (await plantillas(org(req)))[tipo];
  const vars: Record<string, string> = {
    nombre, documento, tipo_documento: tipoDocumento(documento),
    importe: importeTexto(importe), importe_letras: eurosEnLetras(importe),
    concepto, lugar: lugar || '________', despacho: e.despacho || 'el despacho', cif_despacho: e.cif_despacho || '',
    expediente: refExpediente(e), cliente: e.cliente_nombre || '',
    fecha: `${md.dia} de ${MESES[md.mes - 1]} de ${md.anio}`, fecha_corta: `${dos(md.dia)}/${dos(md.mes)}/${md.anio}`,
  };
  const ip = getClientIp(req);
  const registradoPor = nombreUsuario(req);

  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // Numeración correlativa por despacho y año, sin huecos por carreras.
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`recibos_efectivo:${org(req)}:${md.anio}`]);
    const { rows: [n] } = await db.query(
      `SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM recibos_efectivo WHERE organizacion_id = $1 AND anio = $2`, [org(req), md.anio]);
    const numero = `RE-${md.anio}/${String(n.n).padStart(4, '0')}`;
    vars.numero = numero;
    const texto = rellenarPlantilla(plantilla, vars);
    const id = crypto.randomUUID();
    const pdf = await generarPdf({
      tipo, numero, despacho: e.despacho, cifDespacho: e.cif_despacho, direccion: e.direccion_fiscal, texto, importe, concepto,
      expediente: refExpediente(e), nombre, documento, fechaTexto: `${vars.fecha_corta} a las ${md.hora}`, firmaPng: png,
      dispositivo, registradoPor, ip, id,
    });
    let apunteId: string | null = null;
    if (b.anotar !== false) {
      const { rows: [a] } = await db.query(
        `INSERT INTO expediente_apuntes (expediente_id, concepto, tipo, importe, fecha, notas, created_by, categoria)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [e.id, `${tipo === 'pago' ? 'Pago' : 'Cobro'} en efectivo · ${nombre}: ${concepto}`.slice(0, 300),
          tipo === 'pago' ? 'cargo' : 'abono', importe, `${md.anio}-${dos(md.mes)}-${dos(md.dia)}`, `Recibo ${numero}`,
          registradoPor, tipo === 'pago' ? 'gasto' : 'provision']);
      apunteId = a.id;
    }
    await db.query(
      `INSERT INTO recibos_efectivo (id, organizacion_id, expediente_id, anio, numero, tipo, persona_origen, persona_ref, persona_nombre,
         persona_documento, concepto, importe, lugar, texto, dispositivo, firma_png, pdf, hash_pdf, apunte_id, firmado_at, firmado_ip,
         created_by, created_by_nombre)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
      [id, org(req), e.id, md.anio, n.n, tipo, origen, ref, nombre, documento, concepto, importe, lugar || null, texto, dispositivo,
        png, pdf, crypto.createHash('sha256').update(pdf).digest('hex'), apunteId, ahora, ip, uid(req), registradoPor]);
    await db.query('COMMIT');

    // Copia en los adjuntos del expediente (si falla, el recibo ya está guardado).
    let fileId: string | null = null;
    try {
      const nombreArchivo = `Recibo ${numero.replace('/', '-')} ${tipo === 'pago' ? 'pago' : 'cobro'} efectivo - ${nombre}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
      const archivo = await saveExpedienteAttachmentFromBuffer(e.id, pdf, nombreArchivo, 'application/pdf', registradoPor);
      fileId = archivo?.id || null;
      if (fileId) await pool.query(`UPDATE recibos_efectivo SET file_id = $1 WHERE id = $2`, [fileId, id]);
    } catch (err: any) {
      console.warn('recibo efectivo → adjuntos:', err?.message || err);
    }
    logActivityForReq(req, `Recibo ${numero}: ${tipo} en efectivo de ${importeTexto(importe)} ${tipo === 'pago' ? 'a' : 'de'} ${nombre}`, 'EXPEDIENTE', e.id);
    res.status(201).json({ success: true, data: { id, numero, fileId, apunteId, firmadoAt: ahora } });
  } catch (err: any) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('crearReciboEfectivo:', err?.message || err);
    res.status(500).json({ success: false, error: 'No se pudo guardar el recibo. Inténtalo de nuevo.' });
  } finally { db.release(); }
}

// ── GET /api/expedientes/:id/efectivo/:reciboId/pdf ─────────────────────────
export async function pdfReciboEfectivo(req: Request, res: Response) {
  try {
    const { rows: [r] } = await pool.query(
      `SELECT pdf, anio, numero, estado FROM recibos_efectivo WHERE id = $1 AND expediente_id = $2 AND organizacion_id = $3`,
      [req.params.reciboId, req.params.id, org(req)]);
    if (!r?.pdf) return res.status(404).json({ success: false, error: 'Recibo no encontrado.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="recibo-RE-${r.anio}-${String(r.numero).padStart(4, '0')}${r.estado === 'anulado' ? '-ANULADO' : ''}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(r.pdf);
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'No se pudo abrir el recibo.' });
  }
}

// ── DELETE /api/expedientes/:id/efectivo/:reciboId  (anular) ────────────────
// No se borra: queda anulado (la numeración no puede tener huecos) y se quita
// su apunte del libro si todavía no se ha facturado.
export async function anularReciboEfectivo(req: Request, res: Response) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const { rows: [r] } = await db.query(
      `UPDATE recibos_efectivo SET estado = 'anulado', anulado_at = NOW(), anulado_por = $4
        WHERE id = $1 AND expediente_id = $2 AND organizacion_id = $3 AND estado = 'firmado'
        RETURNING apunte_id, anio, numero`, [req.params.reciboId, req.params.id, org(req), nombreUsuario(req)]);
    if (!r) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'No hay ningún recibo firmado con ese identificador.' }); }
    let apunteQuitado = false;
    if (r.apunte_id) {
      const del = await db.query(`DELETE FROM expediente_apuntes WHERE id = $1 AND expediente_id = $2 AND factura_id IS NULL`, [r.apunte_id, req.params.id]);
      apunteQuitado = (del.rowCount || 0) > 0;
    }
    await db.query('COMMIT');
    logActivityForReq(req, `Recibo en efectivo RE-${r.anio}/${String(r.numero).padStart(4, '0')} anulado`, 'EXPEDIENTE', req.params.id);
    res.json({ success: true, data: { apunteQuitado } });
  } catch (err: any) {
    await db.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: 'No se pudo anular el recibo.' });
  } finally { db.release(); }
}
