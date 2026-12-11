import { Response } from 'express';
import pool from '../config/database';
import { simpleParser } from 'mailparser';
import { resolveEffectivePermission, nivelCubre, NivelAcceso } from '../config/permissions';
import { logActivityForReq, resolveUserName } from './activityController';
import { saveExpedienteAttachmentFromBuffer } from './filesController';

// ─────────────────────────────────────────────────────────────────────────
// Correos adjuntos (11/12/2026)
//
// Correos archivados en la ficha de un cliente o de un expediente: los que se
// traen de otro programa (MN Program) y los que alguien sube como .eml. No
// son los del buzón conectado (tabla emails, pestaña «Correo»): estos no se
// sincronizan con ningún servidor, son una copia guardada tal cual llegó.
//
// Los archivos adjuntos de cada correo se guardan como adjuntos normales del
// expediente o del cliente (client_files) y el correo solo apunta a ellos
// (adjuntos: [{ nombre, file_id, propietario_id, tamano, mimetype, disponible }]);
// así se ven también en «Adjuntos» y se abren con las mismas herramientas.
// Si de un correo importado solo se conoce el nombre del adjunto (el archivo
// no venía en la copia), queda con disponible:false y una nota.
// ─────────────────────────────────────────────────────────────────────────

type Ambito = { tipo: 'expediente' | 'cliente'; id: string };

function reqUserName(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name || c.full_name
    || [c.first_name, c.last_name].filter(Boolean).join(' ')
    || c.email || req.auth?.userId || 'Sistema';
}

/** Comprueba que el expediente / cliente es del despacho y que quien pide tiene el permiso. */
async function comprobarAmbito(req: any, res: Response, ambito: Ambito, requerido: NivelAcceso): Promise<boolean> {
  const org = req.organizacionId;
  const rol = req.organizacionRol;
  if (!org || !rol) { res.status(401).json({ success: false, error: 'No autenticado' }); return false; }
  const tabla = ambito.tipo === 'expediente' ? 'expedientes' : 'entities';
  const { rows } = await pool.query(
    `SELECT 1 FROM ${tabla} WHERE id::text = $1 AND organizacion_id = $2 LIMIT 1`, [ambito.id, org],
  );
  if (!rows.length) { res.status(404).json({ success: false, error: 'No encontrado.' }); return false; }
  const nivel = await resolveEffectivePermission(org, req.auth?.userId, rol, ambito.tipo === 'expediente' ? 'expedientes' : 'clientes');
  if (!nivelCubre(nivel, requerido)) {
    res.status(403).json({ success: false, error: requerido === 'edicion' ? 'No tienes permiso para modificar esto.' : 'No tienes permiso para ver esto.' });
    return false;
  }
  return true;
}

function ambitoDe(src: any): Ambito | null {
  const exp = String(src?.expedienteId || src?.expediente_id || '').trim();
  const cli = String(src?.clienteId || src?.cliente_id || '').trim();
  if (exp) return { tipo: 'expediente', id: exp };
  if (cli) return { tipo: 'cliente', id: cli };
  return null;
}

const COLUMNAS_LISTA = `c.id, c.cliente_id, c.expediente_id, c.direccion, c.de, c.para, c.cc, c.asunto, c.fecha,
  LEFT(COALESCE(NULLIF(c.cuerpo_texto, ''), regexp_replace(COALESCE(c.cuerpo_html, ''), '<[^>]*>', ' ', 'g')), 400) AS resumen,
  jsonb_array_length(c.adjuntos) AS num_adjuntos, c.origen, c.created_by_nombre, c.created_at,
  e.anio AS exp_anio, e.num_exp AS exp_num, e.descripcion AS exp_descripcion`;

// GET /api/correos-adjuntos?expedienteId=… | ?clienteId=…
// En la ficha del cliente salen los suyos y los de sus expedientes (de los que
// es titular o en los que está vinculado), con el expediente indicado.
export const listarCorreosAdjuntos = async (req: any, res: Response) => {
  const ambito = ambitoDe(req.query);
  if (!ambito) return res.status(400).json({ success: false, error: 'Falta el expediente o el cliente.' });
  try {
    if (!(await comprobarAmbito(req, res, ambito, 'lectura'))) return;
    const org = req.organizacionId;
    const { rows } = ambito.tipo === 'expediente'
      ? await pool.query(
          `SELECT ${COLUMNAS_LISTA} FROM correos_adjuntos c LEFT JOIN expedientes e ON e.id = c.expediente_id
            WHERE c.organizacion_id = $1 AND c.expediente_id::text = $2
            ORDER BY c.fecha DESC NULLS LAST, c.created_at DESC`, [org, ambito.id])
      : await pool.query(
          `SELECT ${COLUMNAS_LISTA} FROM correos_adjuntos c LEFT JOIN expedientes e ON e.id = c.expediente_id
            WHERE c.organizacion_id = $1 AND (
              c.cliente_id::text = $2
              OR c.expediente_id IN (
                SELECT x.id FROM expedientes x WHERE x.organizacion_id = $1 AND (x.cliente_id::text = $2
                  OR EXISTS (SELECT 1 FROM expediente_clientes ec WHERE ec.expediente_id = x.id AND ec.cliente_id::text = $2))))
            ORDER BY c.fecha DESC NULLS LAST, c.created_at DESC`, [org, ambito.id]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

async function cargarCorreo(req: any, id: string) {
  const { rows } = await pool.query(
    `SELECT c.*, e.anio AS exp_anio, e.num_exp AS exp_num, e.descripcion AS exp_descripcion
       FROM correos_adjuntos c LEFT JOIN expedientes e ON e.id = c.expediente_id
      WHERE c.id::text = $1 AND c.organizacion_id = $2`, [id, req.organizacionId]);
  return rows[0] || null;
}

// GET /api/correos-adjuntos/:id — el correo entero (cuerpo y adjuntos)
export const verCorreoAdjunto = async (req: any, res: Response) => {
  try {
    const c = await cargarCorreo(req, req.params.id);
    if (!c) return res.status(404).json({ success: false, error: 'Correo no encontrado.' });
    const ambito: Ambito = c.expediente_id ? { tipo: 'expediente', id: c.expediente_id } : { tipo: 'cliente', id: c.cliente_id };
    if (!(await comprobarAmbito(req, res, ambito, 'lectura'))) return;
    res.json({ success: true, data: c });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

const direcciones = (v: any): string | null => {
  if (!v) return null;
  const lista = Array.isArray(v) ? v : [v];
  const txt = lista.map((x: any) => x?.text || '').filter(Boolean).join(', ');
  return txt || null;
};

// POST /api/correos-adjuntos/eml  (multipart: archivo=.eml, expedienteId | clienteId)
export const subirCorreoEml = async (req: any, res: Response) => {
  const ambito = ambitoDe(req.body);
  if (!ambito) return res.status(400).json({ success: false, error: 'Falta el expediente o el cliente.' });
  const archivo = req.file;
  if (!archivo?.buffer?.length) return res.status(400).json({ success: false, error: 'Sube un archivo .eml.' });
  if (!/\.eml$/i.test(archivo.originalname || '') && !/message\/rfc822/i.test(archivo.mimetype || '')) {
    return res.status(400).json({ success: false, error: 'Solo se pueden adjuntar correos en formato .eml (en Outlook: «Guardar como»).' });
  }
  try {
    if (!(await comprobarAmbito(req, res, ambito, 'edicion'))) return;
    const correo = await simpleParser(archivo.buffer);
    const userId = req.auth?.userId || 'SYSTEM';
    const adjuntos: any[] = [];
    for (const a of correo.attachments || []) {
      // Las imágenes incrustadas en el texto (firmas, logos) no son adjuntos.
      if ((a as any).related || a.contentDisposition === 'inline') continue;
      const nombre = a.filename || 'adjunto';
      const fila = await saveExpedienteAttachmentFromBuffer(ambito.id, a.content, nombre, a.contentType || 'application/octet-stream', userId);
      adjuntos.push({ nombre, file_id: fila.id, propietario_id: ambito.id, tamano: a.size || a.content.length, mimetype: a.contentType || null, disponible: true });
    }
    const de = direcciones(correo.from);
    const { rows } = await pool.query(
      `INSERT INTO correos_adjuntos
         (organizacion_id, cliente_id, expediente_id, direccion, de, para, cc, cco, asunto, fecha,
          cuerpo_html, cuerpo_texto, message_id, adjuntos, origen, origen_ref, created_by, created_by_nombre)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,'eml',$15::jsonb,$16,$17)
       RETURNING id`,
      [
        req.organizacionId,
        ambito.tipo === 'cliente' ? ambito.id : null,
        ambito.tipo === 'expediente' ? ambito.id : null,
        String(req.body?.direccion || '') === 'enviado' ? 'enviado' : 'recibido',
        de, direcciones(correo.to), direcciones(correo.cc), direcciones(correo.bcc),
        correo.subject || null, correo.date || null,
        typeof correo.html === 'string' ? correo.html : null,
        correo.text || null, correo.messageId || null,
        JSON.stringify(adjuntos),
        JSON.stringify({ archivo: archivo.originalname }),
        userId, (userId !== 'SYSTEM' ? await resolveUserName(userId).catch(() => null) : null) || reqUserName(req),
      ],
    );
    logActivityForReq(req, `Correo adjuntado: ${correo.subject || '(sin asunto)'}`, ambito.tipo === 'expediente' ? 'EXPEDIENTE' : 'CLIENT', ambito.id);
    res.status(201).json({ success: true, data: { id: rows[0].id, adjuntos: adjuntos.length } });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// DELETE /api/correos-adjuntos/:id — quita el correo; sus adjuntos siguen en «Adjuntos».
export const borrarCorreoAdjunto = async (req: any, res: Response) => {
  try {
    const c = await cargarCorreo(req, req.params.id);
    if (!c) return res.status(404).json({ success: false, error: 'Correo no encontrado.' });
    const ambito: Ambito = c.expediente_id ? { tipo: 'expediente', id: c.expediente_id } : { tipo: 'cliente', id: c.cliente_id };
    if (!(await comprobarAmbito(req, res, ambito, 'edicion'))) return;
    await pool.query(`DELETE FROM correos_adjuntos WHERE id = $1 AND organizacion_id = $2`, [c.id, req.organizacionId]);
    logActivityForReq(req, `Correo adjunto quitado: ${c.asunto || '(sin asunto)'}`, ambito.tipo === 'expediente' ? 'EXPEDIENTE' : 'CLIENT', ambito.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// ─────────────────────────────────────────────────────────────────────────
// Clientes vinculados a un expediente (además del titular)
// ─────────────────────────────────────────────────────────────────────────

// GET /api/expedientes/:id/clientes-vinculados
export const listarClientesVinculados = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT ec.cliente_id, ec.rol, ec.created_by, ec.created_at,
              TRIM(ent.first_name || COALESCE(' ' || ent.last_name, '')) AS nombre, ent.nif_cif, ent.internal_number
         FROM expediente_clientes ec
         JOIN expedientes e ON e.id = ec.expediente_id AND e.organizacion_id = $2
         JOIN entities ent ON ent.id = ec.cliente_id AND ent.organizacion_id = $2
        WHERE ec.expediente_id::text = $1
        ORDER BY ec.created_at`, [req.params.id, req.organizacionId]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// POST /api/expedientes/:id/clientes-vinculados  { cliente_id, rol? }
export const vincularCliente = async (req: any, res: Response) => {
  const clienteId = String(req.body?.cliente_id || '').trim();
  const rol = String(req.body?.rol || '').trim().slice(0, 80) || null;
  if (!clienteId) return res.status(400).json({ success: false, error: 'Elige un cliente.' });
  try {
    const { rows } = await pool.query(
      `SELECT e.cliente_id, TRIM(ent.first_name || COALESCE(' ' || ent.last_name, '')) AS nombre
         FROM expedientes e, entities ent
        WHERE e.id::text = $1 AND e.organizacion_id = $3 AND ent.id::text = $2 AND ent.organizacion_id = $3`,
      [req.params.id, clienteId, req.organizacionId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Cliente o expediente no encontrado.' });
    if (String(rows[0].cliente_id || '') === clienteId) return res.status(400).json({ success: false, error: 'Ya es el cliente titular del expediente.' });
    await pool.query(
      `INSERT INTO expediente_clientes (expediente_id, cliente_id, rol, created_by) VALUES ($1, $2, $3, $4)
       ON CONFLICT (expediente_id, cliente_id) DO UPDATE SET rol = EXCLUDED.rol`,
      [req.params.id, clienteId, rol, reqUserName(req)]);
    logActivityForReq(req, `Cliente vinculado: ${rows[0].nombre}${rol ? ` (${rol})` : ''}`, 'EXPEDIENTE', req.params.id);
    res.status(201).json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

// DELETE /api/expedientes/:id/clientes-vinculados/:clienteId
export const desvincularCliente = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM expediente_clientes ec USING expedientes e, entities ent
        WHERE ec.expediente_id = e.id AND e.organizacion_id = $3 AND ec.cliente_id = ent.id
          AND ec.expediente_id::text = $1 AND ec.cliente_id::text = $2
        RETURNING TRIM(ent.first_name || COALESCE(' ' || ent.last_name, '')) AS nombre`,
      [req.params.id, req.params.clienteId, req.organizacionId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'No estaba vinculado.' });
    logActivityForReq(req, `Cliente desvinculado: ${rows[0].nombre}`, 'EXPEDIENTE', req.params.id);
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
};

