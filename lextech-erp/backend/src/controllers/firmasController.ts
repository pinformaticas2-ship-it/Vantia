// ── Firma de documentos del expediente (01/12/2026) ──────────────────────────
// Firma electrónica simple de Vantia (sin proveedor externo): el despacho
// envía un documento del expediente a una persona, que lo abre con un enlace
// único, lo lee y firma con el dedo o el ratón. Vantia guarda:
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

// POST /api/expedientes/:id/firmas  { fileId, nombre, email?, nif?, enviar?, enlaceBase }
export async function crearFirma(req: Request, res: Response) {
  const { fileId, nombre, email, nif, enviar, enlaceBase, mensaje } = req.body || {};
  const firmante = String(nombre || '').trim().slice(0, 200);
  const correo = String(email || '').trim().slice(0, 200);
  if (!fileId || !firmante) return res.status(400).json({ success: false, error: 'Elige el documento y pon el nombre de quien firma.' });
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return res.status(400).json({ success: false, error: 'El correo no es válido.' });
  try {
    const { pdf, nombre: documento } = await pdfDelArchivo(req.params.id, fileId);
    // Que sea un PDF de verdad y se pueda abrir antes de mandarlo a nadie.
    await PDFDocument.load(pdf, { ignoreEncryption: false }).catch(() => { throw Object.assign(new Error('El PDF está protegido o dañado y no se puede firmar.'), { status: 422 }); });
    const token = crypto.randomBytes(24).toString('base64url');
    const hash = crypto.createHash('sha256').update(pdf).digest('hex');
    const { rows: [firma] } = await pool.query(
      `INSERT INTO firmas_documentos (organizacion_id, expediente_id, file_id, documento, token, firmante_nombre, firmante_email, firmante_nif, hash_original, pdf_original, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING id, documento, token, estado, firmante_nombre, firmante_email, firmante_nif, expires_at, created_at`,
      [org(req), req.params.id, fileId, documento.slice(0, 300), token, firmante, correo || null, String(nif || '').trim().slice(0, 30) || null, hash, pdf, uid(req)]);
    const base = /^https?:\/\/[^\s/]+$/i.test(String(enlaceBase || '')) ? String(enlaceBase) : (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    // Idioma de quien firma (16/12/2026): el que se pida o el de su ficha de
    // cliente (mismo correo); si no, español. Correo y página de firma, en ese idioma.
    let idioma = req.body?.idioma === 'en' || req.body?.idioma === 'es' ? req.body.idioma : null;
    if (!idioma && correo) {
      const { rows: [c] } = await pool.query(
        // Varias fichas pueden compartir correo (p. ej. familiares): primero la de su nombre, luego el titular.
        `SELECT idioma FROM entities en WHERE organizacion_id = $1 AND lower(email) = lower($2)
          ORDER BY (unaccent(lower(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')))) = unaccent(lower($4))) DESC,
                   (en.id = (SELECT cliente_id FROM expedientes WHERE id = $3)) DESC
          LIMIT 1`, [org(req), correo, req.params.id, firmante]).catch(() => ({ rows: [] as any[] }));
      idioma = c?.idioma === 'en' ? 'en' : 'es';
    }
    idioma = idioma || 'es';
    await pool.query(`UPDATE firmas_documentos SET idioma = $2 WHERE id = $1`, [firma.id, idioma]).catch(() => {});
    const enlace = `${base}/firmar/${token}${idioma === 'en' ? '?lang=en' : ''}`;
    const en = idioma === 'en';
    let enviado: string | null = null;
    let avisoEnvio: string | null = null;
    if (enviar && correo) {
      try {
        const { rows: [o] } = await pool.query(`SELECT nombre FROM organizaciones WHERE id = $1`, [org(req)]);
        await enviarCorreoDelDespacho(org(req), {
          to: [correo],
          subject: en ? `Document to sign: ${documento}` : `Documento para firmar: ${documento}`,
          html: `<p>${en ? 'Hello' : 'Hola'}, ${escaparHtml(firmante)}:</p>
<p>${escaparHtml(o?.nombre || (en ? 'The firm' : 'El despacho'))} ${en ? 'is sending you' : 'te envía'} <strong>${escaparHtml(documento)}</strong> ${en ? 'to read and sign.' : 'para que lo leas y lo firmes.'}</p>
${mensaje ? `<p>${escaparHtml(String(mensaje).slice(0, 2000)).replace(/\n/g, '<br>')}</p>` : ''}
<p><a href="${escaparHtml(enlace)}" style="display:inline-block;padding:10px 18px;background:#b91c1c;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold">${en ? 'Read and sign' : 'Leer y firmar'}</a></p>
<p style="color:#64748b;font-size:12px">${en ? 'This link is personal and expires in 30 days. If you were not expecting this email, please ignore it.' : 'El enlace es personal y caduca en 30 días. Si no esperabas este correo, ignóralo.'}</p>`,
        });
        enviado = correo;
      } catch (e: any) {
        avisoEnvio = e instanceof SinCuentaCorreo ? e.message : 'No se pudo enviar el correo; copia el enlace y mándalo tú.';
      }
    }
    logActivityForReq(req, `Documento enviado a firmar: ${documento} (${firmante})`, 'EXPEDIENTE', req.params.id);
    res.status(201).json({ success: true, data: { ...firma, enlace, enviado, avisoEnvio } });
  } catch (e: any) {
    res.status(e.status || 500).json({ success: false, error: e.status ? e.message : 'No se pudo preparar el documento para firmar.' });
  }
}

export async function listarFirmas(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT id, file_id, documento, token, estado, firmante_nombre, firmante_email, firmante_nif, firmado_at, signed_file_id, expires_at, created_at
         FROM firmas_documentos WHERE expediente_id = $1 AND organizacion_id = $2 ORDER BY created_at DESC`, [req.params.id, org(req)]);
    res.json({ success: true, data: rows.map((r: any) => ({ ...r, estado: r.estado === 'pendiente' && new Date(r.expires_at) < new Date() ? 'caducado' : r.estado })) });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

export async function anularFirma(req: Request, res: Response) {
  try {
    const { rowCount } = await pool.query(
      `UPDATE firmas_documentos SET estado = 'anulado', pdf_original = NULL
        WHERE id = $1 AND expediente_id = $2 AND organizacion_id = $3 AND estado = 'pendiente'`, [req.params.firmaId, req.params.id, org(req)]);
    if (!rowCount) return res.status(404).json({ success: false, error: 'No hay ninguna firma pendiente con ese identificador.' });
    res.json({ success: true });
  } catch (e: any) { res.status(500).json({ success: false, error: e.message }); }
}

// ── Público (con el token) ───────────────────────────────────────────────────
async function firmaPorToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const { rows } = await pool.query(
    `SELECT f.*, o.nombre AS despacho FROM firmas_documentos f JOIN organizaciones o ON o.id = f.organizacion_id WHERE f.token = $1`, [token]);
  return rows[0] || null;
}

// GET /api/public/firma/:token
export async function verFirmaPublica(req: Request, res: Response) {
  const f = await firmaPorToken(req.params.token).catch(() => null);
  if (!f) return res.status(404).json({ success: false, error: 'Enlace no válido.' });
  const caducado = f.estado === 'pendiente' && new Date(f.expires_at) < new Date();
  res.json({
    success: true,
    data: {
      documento: f.documento, despacho: f.despacho, firmante: f.firmante_nombre, nif: f.firmante_nif,
      estado: caducado ? 'caducado' : f.estado, firmadoAt: f.firmado_at, huella: f.hash_original,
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
const ansi = (s: string) => String(s || '').replace(/[^\x20-\x7E -ÿ]/g, '?');

export async function firmarDocumento(pdfOriginal: Buffer, d: { firmante: string; nif: string | null; cuando: Date; ip: string; agente: string; huella: string; firmaPng: Buffer; id: string; despacho: string; documento: string }): Promise<Buffer> {
  const pdf = await PDFDocument.load(pdfOriginal);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const img = await pdf.embedPng(d.firmaPng);
  const pie = ansi(`Firmado electronicamente por ${d.firmante}${d.nif ? ` (${d.nif})` : ''} el ${fechaHora(d.cuando)} - Ref. ${d.id.slice(0, 8)}`);
  for (const page of pdf.getPages()) {
    const { width } = page.getSize();
    page.drawText(pie, { x: 24, y: 10, size: 6.5, font, color: rgb(0.35, 0.38, 0.45), maxWidth: width - 48 });
  }
  const hoja = pdf.addPage([595.28, 841.89]);
  let y = 780;
  const linea = (etq: string, valor: string) => {
    hoja.drawText(ansi(etq), { x: 56, y, size: 9, font: bold, color: rgb(0.2, 0.22, 0.28) });
    hoja.drawText(ansi(valor), { x: 190, y, size: 9, font, color: rgb(0.1, 0.1, 0.12), maxWidth: 350 });
    y -= 20;
  };
  hoja.drawText('Hoja de firma electronica', { x: 56, y, size: 18, font: bold, color: rgb(0.1, 0.1, 0.12) }); y -= 34;
  linea('Documento', d.documento);
  linea('Enviado por', d.despacho);
  linea('Firmado por', d.firmante);
  if (d.nif) linea('NIF', d.nif);
  linea('Fecha y hora', `${fechaHora(d.cuando)} (hora de Madrid)`);
  linea('Direccion IP', d.ip || '-');
  linea('Navegador', d.agente.slice(0, 110) || '-');
  linea('Huella SHA-256', d.huella.slice(0, 32));
  hoja.drawText(d.huella.slice(32), { x: 190, y: y + 8, size: 9, font, color: rgb(0.1, 0.1, 0.12) }); y -= 6;
  linea('Referencia', d.id);
  y -= 10;
  hoja.drawText('Firma', { x: 56, y, size: 9, font: bold, color: rgb(0.2, 0.22, 0.28) });
  const escala = Math.min(320 / img.width, 140 / img.height, 1);
  hoja.drawRectangle({ x: 190, y: y - 150, width: 340, height: 160, borderColor: rgb(0.8, 0.82, 0.86), borderWidth: 1 });
  hoja.drawImage(img, { x: 200, y: y - 140, width: img.width * escala, height: img.height * escala });
  y -= 190;
  hoja.drawText(ansi('El firmante leyo el documento y lo firmo con un enlace personal enviado por el despacho. La huella SHA-256 identifica'), { x: 56, y, size: 8, font, color: rgb(0.35, 0.38, 0.45) }); y -= 12;
  hoja.drawText(ansi('el documento original: cualquier cambio posterior la alteraria. Firma electronica simple (art. 3.10 Reglamento eIDAS).'), { x: 56, y, size: 8, font, color: rgb(0.35, 0.38, 0.45) });
  pdf.setTitle(ansi(`${d.documento} (firmado)`));
  pdf.setProducer('Vantia');
  return Buffer.from(await pdf.save());
}

// POST /api/public/firma/:token  { firma: 'data:image/png;base64,…', acepto: true }
export async function firmarPublico(req: Request, res: Response) {
  const { firma, acepto } = req.body || {};
  if (acepto !== true) return res.status(400).json({ success: false, error: 'Marca la casilla para confirmar que has leído el documento.' });
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(firma || ''));
  if (!m) return res.status(400).json({ success: false, error: 'Dibuja tu firma.' });
  const png = Buffer.from(m[1], 'base64');
  if (png.length < 500 || png.length > 2 * 1024 * 1024) return res.status(400).json({ success: false, error: 'La firma no es válida; vuelve a dibujarla.' });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    // FOR UPDATE: dos envíos a la vez (doble clic) no firman dos veces.
    const { rows } = await db.query(
      `SELECT f.*, o.nombre AS despacho FROM firmas_documentos f JOIN organizaciones o ON o.id = f.organizacion_id
        WHERE f.token = $1 FOR UPDATE OF f`, [String(req.params.token || '')]);
    const f = rows[0];
    if (!f) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Enlace no válido.' }); }
    if (f.estado !== 'pendiente') { await db.query('ROLLBACK'); return res.status(409).json({ success: false, error: f.estado === 'firmado' ? 'Este documento ya está firmado.' : 'Este enlace ya no está activo.' }); }
    if (new Date(f.expires_at) < new Date()) { await db.query('ROLLBACK'); return res.status(410).json({ success: false, error: 'Este enlace ha caducado.' }); }
    const cuando = new Date();
    const ip = getClientIp(req);
    const agente = String(req.headers['user-agent'] || '').slice(0, 300);
    const firmado = await firmarDocumento(f.pdf_original, {
      firmante: f.firmante_nombre, nif: f.firmante_nif, cuando, ip, agente, huella: f.hash_original, firmaPng: png,
      id: f.id, despacho: f.despacho, documento: f.documento,
    });
    const archivo = await saveExpedienteAttachmentFromBuffer(f.expediente_id, firmado, `${f.documento} (firmado).pdf`, 'application/pdf', `Firma de ${f.firmante_nombre}`);
    await db.query(
      `UPDATE firmas_documentos SET estado = 'firmado', firmado_at = $2, firmado_ip = $3, firmado_agente = $4, signed_file_id = $5 WHERE id = $1`,
      [f.id, cuando, ip, agente, archivo.id]);
    await db.query('COMMIT');
    if (f.created_by && f.created_by !== 'SYSTEM') {
      // Aviso en la campana de quien lo envió, en su idioma.
      idiomasDe([f.created_by]).then((m) => {
        const en = m.get(f.created_by) === 'en';
        return pool.query(
          `INSERT INTO avisos_internos (organizacion_id, user_id, titulo, cuerpo, url) VALUES ($1,$2,$3,$4,$5)`,
          [f.organizacion_id, f.created_by,
            en ? `${f.firmante_nombre} has signed «${f.documento}»` : `${f.firmante_nombre} ha firmado «${f.documento}»`,
            en ? 'The signed document is in the case attachments.' : 'El documento firmado está en los adjuntos del expediente.',
            `/dashboard/expedientes/${f.expediente_id}?tab=documentos&sub=adjuntos`]);
      }).catch(() => {});
    }
    res.json({ success: true, data: { firmadoAt: cuando } });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    console.error('firmarPublico:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudo guardar la firma. Inténtalo de nuevo.' });
  } finally { db.release(); }
}
