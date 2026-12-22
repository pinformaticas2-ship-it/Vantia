// ── Firma de documentos del expediente (01/12/2026) ──────────────────────────
// Firma electrónica simple de Dominica (sin proveedor externo): el despacho
// envía un documento del expediente a una persona, que lo abre con un enlace
// único, lo lee y firma con el dedo o el ratón. Dominica guarda:
//   - el PDF tal y como se envió (y su huella SHA-256), para que no cambie
//     entre el envío y la firma;
//   - el PDF firmado: cada página con un pie «Firmado electrónicamente por…»
//     y una hoja final de evidencias (firma, nombre, NIF, fecha y hora, IP,
//     navegador y huella del original), que se guarda en Adjuntos.
// Es una firma electrónica simple (art. 3 eIDAS); no es una firma cualificada.
import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import pool from '../config/database';
import { ensureFileOnDisk, previewWordAsPdf, saveExpedienteAttachmentFromBuffer } from './filesController';
import { enviarCorreoDelDespacho, escaparHtml, SinCuentaCorreo } from '../utils/correoDespacho';
import { getClientIp } from '../utils/clientIp';
import { logActivityForReq } from './activityController';
import { idiomasDe } from '../utils/idiomaAviso';

const org = (req: Request) => (req as any).organizacionId as string;
const uid = (req: Request) => (req as any).auth?.userId || 'SYSTEM';

/** El documento del expediente en PDF (si es Word, convertido con LibreOffice). */
async function pdfDelArchivo(expedienteId: string, fileId: string): Promise<{ pdf: Buffer; nombre: string }> {
  const { rows } = await pool.query(
    `SELECT stored_name, original_name, document_name, mimetype, storage_provider, drive_file_id, dropbox_file_id
       FROM client_files WHERE id = $1 AND client_id = $2`, [fileId, expedienteId]);
  if (!rows.length) throw Object.assign(new Error('Documento no encontrado en el expediente.'), { status: 404 });
  const f = rows[0];
  const nombre = String(f.document_name || f.original_name || 'Documento').replace(/\.[a-z0-9]{2,5}$/i, '');
  const ext = path.extname(f.original_name || f.stored_name || '').toLowerCase();
  if (ext === '.pdf' || f.mimetype === 'application/pdf') {
    const p = await ensureFileOnDisk(expedienteId, f.stored_name, f.storage_provider, f.drive_file_id, f.dropbox_file_id);
    if (!fs.existsSync(p)) throw Object.assign(new Error('No se encuentra el archivo.'), { status: 404 });
    return { pdf: fs.readFileSync(p), nombre };
  }
  // Mismo conversor que la vista previa en PDF (con su caché).
  const ruta = await new Promise<string>((resolve, reject) => {
    let status = 200;
    const fakeRes: any = {
      setHeader() { return fakeRes; },
      status(s: number) { status = s; return fakeRes; },
      json(b: any) { reject(Object.assign(new Error(b?.error || 'No se pudo convertir a PDF.'), { status: status >= 400 ? status : 422 })); return fakeRes; },
      sendFile(p: string) { resolve(p); return fakeRes; },
      send() { reject(new Error('No se pudo convertir a PDF.')); return fakeRes; },
    };
    Promise.resolve(previewWordAsPdf({ params: { clientId: expedienteId, fileId } } as any, fakeRes)).catch(reject);
  });
  return { pdf: fs.readFileSync(ruta), nombre };
}

// ── Varios firmantes (18/12/2026) ────────────────────────────────────────────
// Un envío = un documento y 1 a 10 firmantes (filas con la misma grupo_id).
// Cada uno firma con su enlace. «A la vez»: cualquiera firma cuando quiera;
// «en orden»: cada uno espera al anterior y su correo sale cuando le toca.
// Con un solo firmante todo sigue como antes (su PDF firmado al momento).
// Con varios, cuando firma el último se genera un único PDF con el pie de
// todos y una hoja de evidencias por firmante, y va a Adjuntos.
const MAX_FIRMANTES = 10;
const CORREO_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function idiomaDe(organizacionId: string, expedienteId: string, correo: string, firmante: string, pedido: any): Promise<'es' | 'en'> {
  if (pedido === 'en' || pedido === 'es') return pedido;
  if (!correo) return 'es';
  const { rows: [c] } = await pool.query(
    // Varias fichas pueden compartir correo (p. ej. familiares): primero la de su nombre, luego el titular.
    `SELECT idioma FROM entities en WHERE organizacion_id = $1 AND lower(email) = lower($2)
      ORDER BY (unaccent(lower(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')))) = unaccent(lower($4))) DESC,
               (en.id = (SELECT cliente_id FROM expedientes WHERE id = $3)) DESC
      LIMIT 1`, [organizacionId, correo, expedienteId, firmante]).catch(() => ({ rows: [] as any[] }));
  return c?.idioma === 'en' ? 'en' : 'es';
}

const enlaceDe = (base: string, token: string, idioma: string) => `${base}/firmar/${token}${idioma === 'en' ? '?lang=en' : ''}`;

/** Correo con el enlace personal de firma, en el idioma de quien firma. */
async function enviarCorreoFirma(organizacionId: string, d: { correo: string; firmante: string; documento: string; enlace: string; mensaje?: string | null; en: boolean; otros?: string[] }) {
  const { rows: [o] } = await pool.query(`SELECT nombre FROM organizaciones WHERE id = $1`, [organizacionId]);
  const { en } = d;
  const otros = d.otros?.length
    ? `<p>${en ? 'It is also signed by' : 'También lo firman'}: ${escaparHtml(d.otros.join(', '))}.</p>` : '';
  await enviarCorreoDelDespacho(organizacionId, {
    to: [d.correo],
    subject: en ? `Document to sign: ${d.documento}` : `Documento para firmar: ${d.documento}`,
    html: `<p>${en ? 'Hello' : 'Hola'}, ${escaparHtml(d.firmante)}:</p>
<p>${escaparHtml(o?.nombre || (en ? 'The firm' : 'El despacho'))} ${en ? 'is sending you' : 'te envía'} <strong>${escaparHtml(d.documento)}</strong> ${en ? 'to read and sign.' : 'para que lo leas y lo firmes.'}</p>
${otros}
${d.mensaje ? `<p>${escaparHtml(String(d.mensaje).slice(0, 2000)).replace(/\n/g, '<br>')}</p>` : ''}
<p><a href="${escaparHtml(d.enlace)}" style="display:inline-block;padding:10px 18px;background:#b91c1c;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">${en ? 'Read and sign' : 'Leer y firmar'}</a></p>
<p style="color:#64748b;font-size:12px">${en ? 'This link is personal and expires in 30 days. If you were not expecting this email, please ignore it.' : 'El enlace es personal y caduca en 30 días. Si no esperabas este correo, ignóralo.'}</p>`,
  });
}

// POST /api/expedientes/:id/firmas
//   { fileId, firmantes: [{ nombre, email?, nif?, idioma? }], enOrden?, enviar?, mensaje?, enlaceBase }
//   (o, como antes, un solo firmante con nombre / email / nif / idioma)
export async function crearFirma(req: Request, res: Response) {
  const b = req.body || {};
  const lista: any[] = Array.isArray(b.firmantes) && b.firmantes.length ? b.firmantes : [{ nombre: b.nombre, email: b.email, nif: b.nif, idioma: b.idioma }];
  const firmantes = lista.map((f) => ({
    nombre: String(f?.nombre || '').trim().slice(0, 200),
    email: String(f?.email || '').trim().slice(0, 200),
    nif: String(f?.nif || '').trim().toUpperCase().slice(0, 30) || null,
    idioma: f?.idioma,
  }));
  if (!b.fileId || !firmantes.length || firmantes.some((f) => !f.nombre)) return res.status(400).json({ success: false, error: 'Elige el documento y pon el nombre de quien firma.' });
  if (firmantes.length > MAX_FIRMANTES) return res.status(400).json({ success: false, error: `Como mucho ${MAX_FIRMANTES} firmantes por envío.` });
  const malo = firmantes.find((f) => f.email && !CORREO_RE.test(f.email));
  if (malo) return res.status(400).json({ success: false, error: `El correo de ${malo.nombre} no es válido.` });
  const varios = firmantes.length > 1;
  const enOrden = varios && b.enOrden === true;
  const mensaje = b.mensaje ? String(b.mensaje).slice(0, 2000) : null;
  const base = /^https?:\/\/[^\s/]+$/i.test(String(b.enlaceBase || '')) ? String(b.enlaceBase) : (process.env.FRONTEND_URL || '').replace(/\/$/, '');
  try {
    const { pdf, nombre: documento } = await pdfDelArchivo(req.params.id, b.fileId);
    // Que sea un PDF de verdad y se pueda abrir antes de mandarlo a nadie.
    await PDFDocument.load(pdf, { ignoreEncryption: false }).catch(() => { throw Object.assign(new Error('El PDF está protegido o dañado y no se puede firmar.'), { status: 422 }); });
    const hash = crypto.createHash('sha256').update(pdf).digest('hex');
    const grupoId = crypto.randomUUID();
    const creados: any[] = [];
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      for (let i = 0; i < firmantes.length; i++) {
        const f = firmantes[i];
        const token = crypto.randomBytes(24).toString('base64url');
        // Idioma de quien firma (16/12/2026): el que se pida o el de su ficha de cliente (mismo correo); si no, español.
        const idioma = await idiomaDe(org(req), req.params.id, f.email, f.nombre, f.idioma);
        // En orden, el correo de los siguientes sale cuando les toca.
        const correoLuego = Boolean(b.enviar && f.email && enOrden && i > 0);
        const { rows: [fila] } = await db.query(
          `INSERT INTO firmas_documentos (organizacion_id, expediente_id, file_id, documento, token, firmante_nombre, firmante_email, firmante_nif,
             hash_original, pdf_original, created_by, idioma, grupo_id, orden, en_orden, correo_pendiente, mensaje, enlace_base)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
           RETURNING id, documento, token, estado, firmante_nombre, firmante_email, firmante_nif, expires_at, created_at, orden, grupo_id, en_orden`,
          [org(req), req.params.id, b.fileId, documento.slice(0, 300), token, f.nombre, f.email || null, f.nif, hash, pdf, uid(req), idioma,
            grupoId, i + 1, enOrden, correoLuego, mensaje, base.slice(0, 300)]);
        creados.push({ ...fila, idioma, enlace: enlaceDe(base, token, idioma), enviado: null as string | null, avisoEnvio: null as string | null, correoLuego });
      }
      await db.query('COMMIT');
    } catch (e) {
      await db.query('ROLLBACK').catch(() => {});
      throw e;
    } finally { db.release(); }

    // Correos: a todos ya, o solo al primero si es en orden.
    if (b.enviar) {
      for (const c of creados) {
        if (!c.firmante_email || c.correoLuego) continue;
        try {
          await enviarCorreoFirma(org(req), {
            correo: c.firmante_email, firmante: c.firmante_nombre, documento, enlace: c.enlace, mensaje, en: c.idioma === 'en',
            otros: varios ? creados.filter((x) => x.id !== c.id).map((x) => x.firmante_nombre) : undefined,
          });
          c.enviado = c.firmante_email;
        } catch (e: any) {
          c.avisoEnvio = e instanceof SinCuentaCorreo ? e.message : 'No se pudo enviar el correo; copia el enlace y mándalo tú.';
        }
      }
    }
    logActivityForReq(req, `Documento enviado a firmar: ${documento} (${creados.map((c) => c.firmante_nombre).join(', ')})${enOrden ? ' — en orden' : ''}`, 'EXPEDIENTE', req.params.id);
    const limpio = creados.map(({ correoLuego, ...c }) => ({ ...c, correoCuandoToque: correoLuego }));
    // Compatibilidad: con un firmante, los datos de siempre en la raíz.
    res.status(201).json({ success: true, data: { ...limpio[0], grupoId, enOrden, firmantes: limpio, avisoEnvio: limpio.find((c) => c.avisoEnvio)?.avisoEnvio || null } });
  } catch (e: any) {
    res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'No se pudo preparar el documento para firmar.' });
  }
}

export async function listarFirmas(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT id, file_id, documento, token, estado, firmante_nombre, firmante_email, firmante_nif, firmado_at, signed_file_id, expires_at, created_at,
              idioma, COALESCE(grupo_id, id) AS grupo_id, orden, en_orden, correo_pendiente
         FROM firmas_documentos WHERE expediente_id = $1 AND organizacion_id = $2 ORDER BY created_at DESC, orden ASC`, [req.params.id, org(req)]);
    res.json({ success: true, data: rows.map((r: any) => ({ ...r, estado: r.estado === 'pendiente' && new Date(r.expires_at) < new Date() ? 'caducado' : r.estado })) });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// DELETE /api/expedientes/:id/firmas/:firmaId — anula el envío entero si es de
// varios firmantes (el documento ya no se completaría).
export async function anularFirma(req: Request, res: Response) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE firmas_documentos SET estado = 'anulado', pdf_original = NULL, firma_png = NULL, correo_pendiente = FALSE
        WHERE expediente_id = $2 AND organizacion_id = $3 AND estado = 'pendiente'
          AND (id = $1 OR grupo_id = (SELECT grupo_id FROM firmas_documentos WHERE id = $1 AND expediente_id = $2 AND organizacion_id = $3))`,
      [req.params.firmaId, req.params.id, org(req)]);
    if (!rowCount) return res.status(404).json({ success: false, error: 'No hay ninguna firma pendiente con ese identificador.' });
    // Si ya habían firmado algunos, sus firmas quedan sin documento final: se borran.
    await pool.query(
      `UPDATE firmas_documentos SET firma_png = NULL
        WHERE grupo_id = (SELECT grupo_id FROM firmas_documentos WHERE id = $1) AND signed_file_id IS NULL`, [req.params.firmaId]).catch(() => {});
    res.json({ success: true, data: { anuladas: rowCount } });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Público (con el token) ───────────────────────────────────────────────────
async function firmaPorToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { rows } = await pool.query(
    `SELECT f.*, o.nombre AS despacho FROM firmas_documentos f JOIN organizaciones o ON o.id = f.organizacion_id WHERE f.token = $1`, [token]);
  return rows[0] || null;
}

async function delGrupo(q: { query: (s: string, v: any[]) => Promise<any> }, grupoId: string | null, idPropio: string, bloquear = false) {
  if (!grupoId) return [];
  const { rows } = await q.query(
    `SELECT id, firmante_nombre, firmante_nif, estado, orden, firmado_at, firmado_ip, firmado_agente, firma_png, expires_at
       FROM firmas_documentos WHERE grupo_id = $1 ORDER BY ${bloquear ? 'id' : 'orden, id'}${bloquear ? ' FOR UPDATE' : ''}`, [grupoId]);
  return bloquear ? rows.sort((a: any, b: any) => a.orden - b.orden) : rows;
}

/** En un envío en orden: quién falta por firmar antes que esta persona. */
const faltanAntes = (f: any, grupo: any[]) => (f.en_orden ? grupo.filter((g) => g.orden < f.orden && g.estado !== 'firmado') : []);

// GET /api/public/firma/:token
export async function verFirmaPublica(req: Request, res: Response) {
  const f = await firmaPorToken(req.params.token).catch(() => null);
  if (!f) return res.status(404).json({ success: false, error: 'Enlace no válido.' });
  const caducado = f.estado === 'pendiente' && new Date(f.expires_at) < new Date();
  const grupo = await delGrupo(pool, f.grupo_id, f.id).catch(() => []);
  const antes = faltanAntes(f, grupo);
  res.json({
    success: true,
    data: {
      documento: f.documento, despacho: f.despacho, firmante: f.firmante_nombre, nif: f.firmante_nif,
      estado: caducado ? 'caducado' : f.estado, firmadoAt: f.firmado_at, huella: f.hash_original,
      // Varios firmantes: quiénes son y cómo va (sin correos ni datos de otros).
      firmantes: grupo.length > 1 ? grupo.map((g: any) => ({ nombre: g.firmante_nombre, estado: g.estado, orden: g.orden, firmadoAt: g.firmado_at, tu: g.id === f.id })) : [],
      enOrden: Boolean(f.en_orden),
      esperaA: antes.length ? antes.map((g: any) => g.firmante_nombre) : [],
    },
  });
}

// GET /api/public/firma/:token/pdf  (el original mientras está pendiente)
export async function pdfFirmaPublica(req: Request, res: Response) {
  const f = await firmaPorToken(req.params.token).catch(() => null);
  if (!f || f.estado !== 'pendiente' || !f.pdf_original || new Date(f.expires_at) < new Date()) {
    return res.status(404).json({ success: false, error: 'Documento no disponible.' });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="documento.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(f.pdf_original);
}

const fechaHora = (d: Date) => d.toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
// pdf-lib con fuentes estándar solo dibuja WinAnsi: se quitan los caracteres que no quepan.
const ansi = (s: string) => String(s || '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

export interface FirmanteEvidencia { firmante: string; nif: string | null; cuando: Date; ip: string; agente: string; firmaPng: Buffer; id: string }

/**
 * PDF firmado: pie en cada página y una hoja de evidencias por firmante.
 * Con un firmante, el pie de siempre; con varios, sus nombres y la remisión a
 * las hojas finales.
 */
export async function firmarDocumentoVarios(pdfOriginal: Buffer, d: { huella: string; despacho: string; documento: string; firmantes: FirmanteEvidencia[]; ref: string }): Promise<Buffer> {
  const pdf = await PDFDocument.load(pdfOriginal);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const n = d.firmantes.length;
  const pieCompleto = n === 1
    ? `Firmado electronicamente por ${d.firmantes[0].firmante}${d.firmantes[0].nif ? ` (${d.firmantes[0].nif})` : ''} el ${fechaHora(d.firmantes[0].cuando)} - Ref. ${d.ref.slice(0, 8)}`
    : `Firmado electronicamente por ${d.firmantes.map((f) => `${f.firmante}${f.nif ? ` (${f.nif})` : ''}`).join(', ')} - ${n} hojas de firma al final - Ref. ${d.ref.slice(0, 8)}`;
  for (const page of pdf.getPages()) {
    const { width } = page.getSize();
    // Si no cabe en una línea, se recorta con «…».
    let pie = ansi(pieCompleto);
    while (pie.length > 20 && font.widthOfTextAtSize(pie, 6.5) > width - 48) pie = pie.slice(0, -2);
    if (pie !== ansi(pieCompleto)) pie = `${pie.slice(0, -1)}...`;
    page.drawText(pie, { x: 24, y: 10, size: 6.5, font, color: rgb(0.35, 0.38, 0.45) });
  }
  for (let i = 0; i < n; i++) {
    const f = d.firmantes[i];
    const img = await pdf.embedPng(f.firmaPng);
    const hoja = pdf.addPage([595.28, 841.89]);
    let y = 780;
    const linea = (etq: string, valor: string) => {
      hoja.drawText(ansi(etq), { x: 56, y, size: 9, font: bold, color: rgb(0.2, 0.22, 0.28) });
      hoja.drawText(ansi(valor), { x: 190, y, size: 9, font, color: rgb(0.1, 0.1, 0.12), maxWidth: 350 });
      y -= 20;
    };
    hoja.drawText(n > 1 ? ansi(`Hoja de firma electronica (${i + 1} de ${n})`) : 'Hoja de firma electronica', { x: 56, y, size: 18, font: bold, color: rgb(0.1, 0.1, 0.12) }); y -= 34;
    linea('Documento', d.documento);
    linea('Enviado por', d.despacho);
    linea('Firmado por', f.firmante);
    if (f.nif) linea('NIF', f.nif);
    linea('Fecha y hora', `${fechaHora(f.cuando)} (hora de Madrid)`);
    linea('Direccion IP', f.ip || '-');
    linea('Navegador', f.agente.slice(0, 110) || '-');
    linea('Huella SHA-256', d.huella.slice(0, 32));
    hoja.drawText(d.huella.slice(32), { x: 190, y: y + 8, size: 9, font, color: rgb(0.1, 0.1, 0.12) }); y -= 6;
    linea('Referencia', f.id);
    if (n > 1) linea('Firmantes', d.firmantes.map((x) => x.firmante).join(', '));
    y -= 10;
    hoja.drawText('Firma', { x: 56, y, size: 9, font: bold, color: rgb(0.2, 0.22, 0.28) });
    const escala = Math.min(320 / img.width, 140 / img.height, 1);
    hoja.drawRectangle({ x: 190, y: y - 150, width: 340, height: 160, borderColor: rgb(0.8, 0.82, 0.86), borderWidth: 1 });
    hoja.drawImage(img, { x: 200, y: y - 140, width: img.width * escala, height: img.height * escala });
    y -= 190;
    hoja.drawText(ansi('El firmante leyo el documento y lo firmo con un enlace personal enviado por el despacho. La huella SHA-256 identifica'), { x: 56, y, size: 8, font, color: rgb(0.35, 0.38, 0.45) }); y -= 12;
    hoja.drawText(ansi('el documento original: cualquier cambio posterior la alteraria. Firma electronica simple (art. 3.10 Reglamento eIDAS).'), { x: 56, y, size: 8, font, color: rgb(0.35, 0.38, 0.45) });
  }
  pdf.setTitle(ansi(`${d.documento} (firmado)`));
  pdf.setProducer('Dominica');
  return Buffer.from(await pdf.save());
}

/** Un solo firmante (lo de siempre). */
export async function firmarDocumento(pdfOriginal: Buffer, d: { firmante: string; nif: string | null; cuando: Date; ip: string; agente: string; huella: string; firmaPng: Buffer; id: string; despacho: string; documento: string }): Promise<Buffer> {
  return firmarDocumentoVarios(pdfOriginal, {
    huella: d.huella, despacho: d.despacho, documento: d.documento, ref: d.id,
    firmantes: [{ firmante: d.firmante, nif: d.nif, cuando: d.cuando, ip: d.ip, agente: d.agente, firmaPng: d.firmaPng, id: d.id }],
  });
}

/** Aviso en la campana de quien lo envió, en su idioma. */
function avisarCreador(f: any, es: { titulo: string; cuerpo: string }, en: { titulo: string; cuerpo: string }, sub: 'adjuntos' | 'generados' = 'adjuntos') {
  if (!f.created_by || f.created_by === 'SYSTEM') return;
  idiomasDe([f.created_by]).then((m) => {
    const t = m.get(f.created_by) === 'en' ? en : es;
    return pool.query(
      `INSERT INTO avisos_internos (organizacion_id, user_id, titulo, cuerpo, url) VALUES ($1,$2,$3,$4,$5)`,
      [f.organizacion_id, f.created_by, t.titulo, t.cuerpo, `/dashboard/expedientes/${f.expediente_id}?tab=documentos&sub=${sub}`]);
  }).catch(() => {});
}

// POST /api/public/firma/:token  { firma: 'data:image/png;base64,…', acepto: true }
export async function firmarPublico(req: Request, res: Response) {
  const { firma, acepto } = req.body || {};
  if (acepto !== true) return res.status(400).json({ success: false, error: 'Marca la casilla para confirmar que has leído el documento.' });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(firma || ''));
  if (!m) return res.status(400).json({ success: false, error: 'Dibuja tu firma.' });
  const png = Buffer.from(m[1], 'base64');
  if (png.length < 500 || png.length > 2 * 1024 * 1024) return res.status(400).json({ success: false, error: 'La firma no es válida; vuelve a dibujarla.' });
  const token = String(req.params.token || '');
  const db = await pool.connect();
  let siguiente: any = null;
  let completo: { archivoId: string; total: number } | null = null;
  let f: any = null;
  try {
    await db.query('BEGIN');
    // Envío de varios: se bloquea el grupo entero (siempre en el mismo orden,
    // por id) para que dos firmantes a la vez no generen dos PDF finales.
    const { rows: [g] } = await db.query(`SELECT grupo_id FROM firmas_documentos WHERE token = $1`, [token]);
    const grupo = g?.grupo_id ? await delGrupo(db, g.grupo_id, '', true) : [];
    // FOR UPDATE: dos envíos a la vez (doble clic) no firman dos veces.
    const { rows } = await db.query(
      `SELECT f.*, o.nombre AS despacho FROM firmas_documentos f JOIN organizaciones o ON o.id = f.organizacion_id
        WHERE f.token = $1 FOR UPDATE OF f`, [token]);
    f = rows[0];
    if (!f) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Enlace no válido.' }); }
    if (f.estado !== 'pendiente') { await db.query('ROLLBACK'); return res.status(409).json({ success: false, error: f.estado === 'firmado' ? 'Este documento ya está firmado.' : 'Este enlace ya no está activo.' }); }
    if (new Date(f.expires_at) < new Date()) { await db.query('ROLLBACK'); return res.status(410).json({ success: false, error: 'Este enlace ha caducado.' }); }
    const antes = faltanAntes(f, grupo);
    if (antes.length) {
      await db.query('ROLLBACK');
      return res.status(409).json({ success: false, error: `Todavía no te toca firmar: falta que firme ${antes.map((x: any) => x.firmante_nombre).join(', ')}.` });
    }
    const cuando = new Date();
    const ip = getClientIp(req);
    const agente = String(req.headers['user-agent'] || '').slice(0, 300);

    if (grupo.length <= 1) {
      // Un solo firmante: su PDF firmado al momento, como siempre.
      const firmado = await firmarDocumento(f.pdf_original, {
        firmante: f.firmante_nombre, nif: f.firmante_nif, cuando, ip, agente, huella: f.hash_original, firmaPng: png,
        id: f.id, despacho: f.despacho, documento: f.documento,
      });
      const archivo = await saveExpedienteAttachmentFromBuffer(f.expediente_id, firmado, `${f.documento} (firmado).pdf`, 'application/pdf', `Firma de ${f.firmante_nombre}`);
      await db.query(
        `UPDATE firmas_documentos SET estado = 'firmado', firmado_at = $2, firmado_ip = $3, firmado_agente = $4, signed_file_id = $5 WHERE id = $1`,
        [f.id, cuando, ip, agente, archivo.id]);
      await db.query('COMMIT');
      avisarCreador(f,
        { titulo: `${f.firmante_nombre} ha firmado «${f.documento}»`, cuerpo: 'El documento firmado está en los adjuntos del expediente.' },
        { titulo: `${f.firmante_nombre} has signed «${f.documento}»`, cuerpo: 'The signed document is in the case attachments.' });
      return res.json({ success: true, data: { firmadoAt: cuando } });
    }

    // Varios firmantes: se guarda esta firma y, si era la última, el PDF final.
    await db.query(
      `UPDATE firmas_documentos SET estado = 'firmado', firmado_at = $2, firmado_ip = $3, firmado_agente = $4, firma_png = $5 WHERE id = $1`,
      [f.id, cuando, ip, agente, png]);
    const yo = grupo.find((x: any) => x.id === f.id);
    Object.assign(yo, { estado: 'firmado', firmado_at: cuando, firmado_ip: ip, firmado_agente: agente, firma_png: png });
    const pendientes = grupo.filter((x: any) => x.estado !== 'firmado');
    if (!pendientes.length) {
      const final = await firmarDocumentoVarios(f.pdf_original, {
        huella: f.hash_original, despacho: f.despacho, documento: f.documento, ref: f.grupo_id,
        firmantes: grupo.map((x: any) => ({
          firmante: x.firmante_nombre, nif: x.firmante_nif, cuando: new Date(x.firmado_at), ip: x.firmado_ip || '', agente: x.firmado_agente || '',
          firmaPng: x.firma_png, id: x.id,
        })),
      });
      const archivo = await saveExpedienteAttachmentFromBuffer(f.expediente_id, final, `${f.documento} (firmado por todos).pdf`, 'application/pdf', `Firma de ${grupo.map((x: any) => x.firmante_nombre).join(', ')}`);
      await db.query(`UPDATE firmas_documentos SET signed_file_id = $2 WHERE grupo_id = $1`, [f.grupo_id, archivo.id]);
      completo = { archivoId: archivo.id, total: grupo.length };
    } else if (f.en_orden) {
      // Le toca al siguiente: su correo, si estaba pendiente, sale ahora.
      const sig = pendientes.sort((a: any, b: any) => a.orden - b.orden)[0];
      const { rows: [s] } = await db.query(
        `UPDATE firmas_documentos SET correo_pendiente = FALSE WHERE id = $1 AND correo_pendiente RETURNING id, token, firmante_nombre, firmante_email, idioma, mensaje, enlace_base`, [sig.id]);
      siguiente = s || null;
    }
    await db.query('COMMIT');
    const firmados = grupo.filter((x: any) => x.estado === 'firmado').length;
    if (completo) {
      avisarCreador(f,
        { titulo: `Han firmado todos «${f.documento}»`, cuerpo: `Las ${completo.total} firmas están en un solo PDF en los adjuntos del expediente.` },
        { titulo: `Everyone has signed «${f.documento}»`, cuerpo: `All ${completo.total} signatures are in one PDF in the case attachments.` });
    } else {
      avisarCreador(f,
        { titulo: `${f.firmante_nombre} ha firmado «${f.documento}» (${firmados} de ${grupo.length})`, cuerpo: `Faltan: ${pendientes.map((x: any) => x.firmante_nombre).join(', ')}.` },
        { titulo: `${f.firmante_nombre} has signed «${f.documento}» (${firmados} of ${grupo.length})`, cuerpo: `Still to sign: ${pendientes.map((x: any) => x.firmante_nombre).join(', ')}.` },
        'generados');
    }
    if (siguiente?.firmante_email) {
      enviarCorreoFirma(f.organizacion_id, {
        correo: siguiente.firmante_email, firmante: siguiente.firmante_nombre, documento: f.documento,
        enlace: enlaceDe(siguiente.enlace_base || (process.env.FRONTEND_URL || '').replace(/\/$/, ''), siguiente.token, siguiente.idioma),
        mensaje: siguiente.mensaje, en: siguiente.idioma === 'en',
        otros: grupo.filter((x: any) => x.id !== siguiente.id).map((x: any) => x.firmante_nombre),
      }).catch((e) => console.warn('firma en orden: no se pudo avisar al siguiente:', e?.message || e));
    }
    res.json({ success: true, data: { firmadoAt: cuando, firmados, total: grupo.length, completo: Boolean(completo) } });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('firmarPublico:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudo guardar la firma. Inténtalo de nuevo.' });
  } finally { db.release(); }
}
