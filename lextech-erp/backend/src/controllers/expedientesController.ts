import { Response } from 'express';
import { plantillasAlAbrir } from './expedienteFlujoController';
import { asignarRuta } from '../services/expedienteFlujo';
import { rutaAutomatica, alCambiarAsunto } from '../services/rutasAutomaticas';
import pool from '../config/database';
import { conNumeroDeCliente } from './entities';
import { logActivityForReq, resolveUserName } from './activityController';
import { asegurarDocsBase } from '../services/docsBaseExpediente';
import { emitirConCliente, emitirEvento } from '../services/motorAutomatizaciones';
import { rehacerDesdeCampos, listarContrarios, guardarContrarios } from '../services/contrariosExpediente';
import { indicadoresDeExpedientes } from '../services/expedientesIndicadores';
import { cronologiaExpediente } from '../services/cronologiaExpediente';
import { resolveEffectivePermission, nivelCubre } from '../config/permissions';

function reqUserName(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name || c.full_name
    || [c.first_name, c.last_name].filter(Boolean).join(' ')
    || c.email || req.auth?.userId || 'Sistema';
}

function clampImportStatus(status: any): string {
  const value = String(status || '').toLowerCase();
  const allowed = new Set(['uploaded', 'configuring', 'reviewing', 'processing', 'completed', 'failed']);
  return allowed.has(value) ? value : 'uploaded';
}

function normalizeCount(value: any): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function nullableText(value: any): string | null {
  const normalized = String(value ?? '').trim();
  return normalized ? normalized : null;
}

function nullableNumeric(value: any) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const normalized = String(value).trim();
  if (!normalized || normalized === '-' || normalized === '—') return null;
  return value;
}

// Nombres legibles de las columnas de "expedientes" que tienen restricción
// NOT NULL, para poder señalar el campo exacto que falta en vez de un
// mensaje genérico.
const EXPEDIENTE_FIELD_LABELS: Record<string, string> = {
  anio: 'Año', num_exp: 'Número de expediente', descripcion: 'Descripción',
  cliente_id: 'Cliente', tipo: 'Tipo de expediente', estado: 'Estado',
  organizacion_id: 'Organización',
};

function friendlyExpedienteError(e: any) {
  const raw = String(e?.message || '');

  if (e?.code === '22P02' && /type numeric/i.test(raw)) {
    return 'No se pudo guardar el expediente porque algún importe o número relacionado venía vacío o con formato inválido.';
  }
  if (e?.code === '22P02' && /date/i.test(raw)) {
    return 'No se pudo guardar el expediente porque alguna fecha no tiene un formato válido.';
  }
  if (e?.code === '23502') { // not_null_violation -- pg expone la columna exacta en e.column
    const campo = EXPEDIENTE_FIELD_LABELS[e.column as string] || 'un campo obligatorio';
    return `Falta rellenar el campo obligatorio "${campo}".`;
  }
  if (e?.code === '23505') { // unique_violation
    return 'Ya existe un expediente con ese mismo número para este año. Prueba a cambiar el número o deja que se asigne automáticamente.';
  }
  if (e?.code === '23503') { // foreign_key_violation
    return 'El cliente seleccionado no es válido o ya no existe. Actualiza la página e inténtalo de nuevo.';
  }

  // Error inesperado (típicamente un bug de programación, no algo que el
  // usuario haya hecho mal): no le enseñamos el mensaje técnico de Postgres
  // -- solo queda en el log del servidor para poder diagnosticarlo.
  console.error('❌ expedientesController:', raw, e?.code ? `| code: ${e.code}` : '');
  return 'No se pudo guardar el expediente por un error inesperado. Inténtalo de nuevo; si persiste, contacta con soporte.';
}

// Códigos de Postgres que son "culpa" de los datos enviados (400, corregible
// por el usuario) frente a un fallo inesperado del servidor (500).
const EXPEDIENTE_CLIENT_ERROR_CODES = new Set(['22P02', '23502', '23505', '23503']);
function expedienteHttpStatus(e: any): number {
  return EXPEDIENTE_CLIENT_ERROR_CODES.has(e?.code) ? 400 : 500;
}

function normalizeExpedienteRelationPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Abogado responsable como usuario de Dominica (15/12/2026). Solo un miembro de la
 * organización; abogado_propio guarda su nombre, que es lo que usan las
 * plantillas y los escritos. Quitarlo (null) no borra el nombre escrito.
 */
async function asignarAbogadoUsuario(req: any, expedienteId: string, userId: any): Promise<void> {
  const uid = String(userId ?? '').trim() || null;
  if (uid) {
    const { rows } = await pool.query(`SELECT 1 FROM organizacion_miembros WHERE organizacion_id = $1 AND user_id = $2`, [req.organizacionId, uid]);
    if (!rows.length) return;
    const nombre = await resolveUserName(uid).catch(() => null);
    await pool.query(
      `UPDATE expedientes SET abogado_user_id = $3, abogado_propio = COALESCE($4, abogado_propio), updated_at = NOW() WHERE id = $1 AND organizacion_id = $2`,
      [expedienteId, req.organizacionId, uid, nombre && nombre !== uid ? nombre : null],
    );
  } else {
    await pool.query(`UPDATE expedientes SET abogado_user_id = NULL, updated_at = NOW() WHERE id = $1 AND organizacion_id = $2`, [expedienteId, req.organizacionId]);
  }
}

export const getExpedientes = async (req: any, res: Response) => {
  try {
    const q = ((req.query.q as string) || '').trim();
    const estado = (req.query.estado as string) || '';
    const tipo = (req.query.tipo as string) || '';
    const anio = parseInt(req.query.anio as string, 10) || 0;
    const clienteId = ((req.query.clienteId as string) || '').trim();
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 300, 500);
    const offset = Math.max(parseInt(req.query.offset as string, 10) || 0, 0);

    const conds: string[] = [`e.organizacion_id = $1`];
    const vals: any[] = [req.organizacionId];
    let p = 2;

    if (q) {
      conds.push(`(
        unaccent(COALESCE(e.descripcion, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.ref_propia, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.ref_expediente, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.cliente_nombre, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.contrario, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.juzgado, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.nig, '')) ILIKE unaccent($${p})
        OR unaccent(COALESCE(e.num_autos, '')) ILIKE unaccent($${p})
        OR CAST(e.num_exp AS TEXT) ILIKE $${p}
      )`);
      vals.push(`%${q}%`);
      p++;
    }
    if (estado) { conds.push(`e.estado = $${p}`); vals.push(estado); p++; }
    if (tipo) { conds.push(`e.tipo = $${p}`); vals.push(tipo); p++; }
    if (anio) { conds.push(`e.anio = $${p}`); vals.push(anio); p++; }
    // «Mis expedientes»: de los que soy el abogado responsable.
    if (req.query.mios === '1' && req.auth?.userId) { conds.push(`e.abogado_user_id = $${p}`); vals.push(req.auth.userId); p++; }
    // Los de un cliente: aquellos de los que es titular y aquellos en los que
    // interviene como cliente vinculado (expediente_clientes, 11/12/2026).
    let pCliente = 0;
    if (clienteId) {
      conds.push(`(e.cliente_id = $${p} OR EXISTS (SELECT 1 FROM expediente_clientes ec WHERE ec.expediente_id = e.id AND ec.cliente_id = $${p}))`);
      vals.push(clienteId); pCliente = p; p++;
    }

    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

    const sql = `
      SELECT e.*,
             ent.first_name || COALESCE(' ' || ent.last_name, '') AS cliente_nombre_linked
             ${pCliente ? `, CASE WHEN e.cliente_id IS DISTINCT FROM $${pCliente}::uuid
                 THEN COALESCE((SELECT NULLIF(ec.rol, '') FROM expediente_clientes ec WHERE ec.expediente_id = e.id AND ec.cliente_id = $${pCliente}::uuid), 'Cliente vinculado')
               END AS vinculo_rol` : ''}
      FROM expedientes e
      LEFT JOIN entities ent ON ent.id = e.cliente_id
      ${where}
      ORDER BY e.anio DESC, e.num_exp DESC
      LIMIT $${p} OFFSET $${p + 1}
    `;
    vals.push(limit, offset);

    const countSql = `SELECT COUNT(*) FROM expedientes e ${where}`;
    const [rows, countRow] = await Promise.all([
      pool.query(sql, vals),
      pool.query(countSql, vals.slice(0, -2)),
    ]);

    res.json({ data: rows.rows, total: parseInt(countRow.rows[0].count, 10) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const getStats = async (req: any, res: Response) => {
  try {
    const r = await pool.query(`
      SELECT
        COUNT(*) AS total,
        COUNT(*) FILTER (WHERE estado = 'abierto') AS abiertos,
        COUNT(*) FILTER (WHERE estado = 'cerrado') AS cerrados,
        COUNT(*) FILTER (WHERE estado = 'suspendido') AS suspendidos,
        COUNT(*) FILTER (WHERE estado = 'archivado') AS archivados,
        EXTRACT(YEAR FROM NOW())::int AS anio_actual,
        COUNT(*) FILTER (WHERE anio = EXTRACT(YEAR FROM NOW())::int) AS este_anio
      FROM expedientes
      WHERE organizacion_id = $1
    `, [req.organizacionId]);
    res.json({ data: r.rows[0] });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// ── GET /api/expedientes/contrarios ─────────────────────────────
// Valores ya usados de "contrario" en esta organización, para autocompletar el
// formulario de expediente -- no es una entidad vinculada como el cliente,
// solo texto libre, así que esto evita escribir el mismo nombre de dos formas
// distintas en expedientes diferentes.
export const getContrarioSuggestions = async (req: any, res: Response) => {
  try {
    const r = await pool.query(
      `SELECT DISTINCT contrario FROM expedientes
       WHERE organizacion_id = $1 AND contrario IS NOT NULL AND contrario <> ''
       ORDER BY contrario ASC
       LIMIT 300`,
      [req.organizacionId]
    );
    res.json({ data: r.rows.map((row: any) => row.contrario) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const getImportHistory = async (req: any, res: Response) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 200);
    const r = await pool.query(
      `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count,
              notes, created_at, updated_at, user_id, user_name
       FROM expediente_import_batches
       WHERE organizacion_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [req.organizacionId, limit]
    );

    res.json({ data: r.rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const getImportBatchDetail = async (req: any, res: Response) => {
  try {
    const [batchResult, itemsResult] = await Promise.all([
      pool.query(
        `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count,
                notes, created_at, updated_at, user_id, user_name
         FROM expediente_import_batches
         WHERE id = $1 AND organizacion_id = $2`,
        [req.params.id, req.organizacionId]
      ),
      pool.query(
        `SELECT id, row_number, reference, status, error_message, payload, created_expediente_id,
                created_at, updated_at
         FROM expediente_import_items
         WHERE batch_id = $1
         ORDER BY row_number ASC NULLS LAST, created_at ASC`,
        [req.params.id]
      ),
    ]);

    if (!batchResult.rows.length) {
      return res.status(404).json({ error: 'Lote de importacion no encontrado' });
    }

    res.json({ data: { ...batchResult.rows[0], items: itemsResult.rows } });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const createImportBatch = async (req: any, res: Response) => {
  const client = await pool.connect();

  try {
    const fileName = String(req.body?.file_name || '').trim();
    if (!fileName) {
      return res.status(400).json({ error: 'file_name es obligatorio' });
    }

    const status = clampImportStatus(req.body?.status);
    const totalCount = normalizeCount(req.body?.total_count);
    const completedCount = normalizeCount(req.body?.completed_count);
    const errorCount = normalizeCount(req.body?.error_count);
    const pendingCount = req.body?.pending_count != null
      ? normalizeCount(req.body?.pending_count)
      : Math.max(totalCount - completedCount - errorCount, 0);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() || null : null;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const userId = req.auth?.userId || 'SYSTEM';
    const userName = reqUserName(req);

    await client.query('BEGIN');

    const batchInsert = await client.query(
      `INSERT INTO expediente_import_batches
         (user_id, user_name, file_name, status, total_count, completed_count, error_count, pending_count, notes, organizacion_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id, file_name, status, total_count, completed_count, error_count, pending_count,
                 notes, created_at, updated_at, user_id, user_name`,
      [userId, userName, fileName, status, totalCount, completedCount, errorCount, pendingCount, notes, req.organizacionId]
    );

    const batch = batchInsert.rows[0];

    for (const rawItem of items) {
      const rowNumber = rawItem?.row_number != null ? normalizeCount(rawItem.row_number) : null;
      const reference = typeof rawItem?.reference === 'string' ? rawItem.reference.trim() || null : null;
      const rawStatus = String(rawItem?.status || '').toLowerCase();
      const itemStatus = rawStatus === 'completed' || rawStatus === 'failed' || rawStatus === 'processing'
        ? rawStatus
        : 'uploaded';
      const errorMessage = typeof rawItem?.error_message === 'string' ? rawItem.error_message.trim() || null : null;
      const payload = rawItem?.payload ?? null;
      const createdExpedienteId = typeof rawItem?.created_expediente_id === 'string'
        ? rawItem.created_expediente_id
        : null;

      await client.query(
        `INSERT INTO expediente_import_items
           (batch_id, row_number, reference, status, error_message, payload, created_expediente_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [batch.id, rowNumber, reference, itemStatus, errorMessage, payload, createdExpedienteId]
      );
    }

    await client.query('COMMIT');

    await logActivityForReq(
      req,
      `Importacion CSV registrada: ${fileName}`,
      'EXPEDIENTE_IMPORT',
      batch.id,
      fileName,
      'UPLOAD'
    );

    res.status(201).json({ data: batch });
  } catch (e: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
};

export const updateImportBatch = async (req: any, res: Response) => {
  try {
    const status = req.body?.status != null ? clampImportStatus(req.body.status) : null;
    const notes = req.body?.notes != null
      ? (typeof req.body.notes === 'string' ? req.body.notes.trim() || null : null)
      : undefined;
    const totalCount = req.body?.total_count != null ? normalizeCount(req.body.total_count) : undefined;
    const completedCount = req.body?.completed_count != null ? normalizeCount(req.body.completed_count) : undefined;
    const errorCount = req.body?.error_count != null ? normalizeCount(req.body.error_count) : undefined;
    const pendingCount = req.body?.pending_count != null ? normalizeCount(req.body.pending_count) : undefined;

    const current = await pool.query(
      `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count, notes
       FROM expediente_import_batches
       WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, req.organizacionId]
    );

    if (!current.rows.length) {
      return res.status(404).json({ error: 'Lote de importacion no encontrado' });
    }

    const prev = current.rows[0];
    const nextTotal = totalCount ?? prev.total_count ?? 0;
    const nextCompleted = completedCount ?? prev.completed_count ?? 0;
    const nextErrors = errorCount ?? prev.error_count ?? 0;
    const nextPending = pendingCount ?? Math.max(nextTotal - nextCompleted - nextErrors, 0);

    const r = await pool.query(
      `UPDATE expediente_import_batches
       SET status = $1,
           total_count = $2,
           completed_count = $3,
           error_count = $4,
           pending_count = $5,
           notes = $6,
           updated_at = NOW()
       WHERE id = $7
       RETURNING id, file_name, status, total_count, completed_count, error_count, pending_count,
                 notes, created_at, updated_at, user_id, user_name`,
      [status ?? prev.status, nextTotal, nextCompleted, nextErrors, nextPending, notes === undefined ? prev.notes : notes, req.params.id]
    );

    const batch = r.rows[0];

    await logActivityForReq(
      req,
      `Importacion CSV actualizada: ${batch.file_name} (${batch.status})`,
      'EXPEDIENTE_IMPORT',
      batch.id,
      batch.file_name,
      batch.status === 'failed' ? 'ACTION' : 'UPLOAD'
    );

    res.json({ data: batch });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const getExpediente = async (req: any, res: Response) => {
  try {
    const r = await pool.query(
      `SELECT e.*, ent.first_name || COALESCE(' ' || ent.last_name, '') AS cliente_nombre_linked,
              ent.phone_1, ent.phone_mobile, ent.email AS cliente_email
       FROM expedientes e
       LEFT JOIN entities ent ON ent.id = e.cliente_id
       WHERE e.id = $1 AND e.organizacion_id = $2`,
      [req.params.id, req.organizacionId]
    );
    if (!r.rows.length) return res.status(404).json({ error: 'Expediente no encontrado' });
    res.json({ data: r.rows[0] });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const getRelatedExpedientes = async (req: any, res: Response) => {
  try {
    const expedienteId = req.params.id;
    const r = await pool.query(
      `SELECT e.*
       FROM expediente_relations rel
       JOIN expedientes e
         ON e.id = CASE
           WHEN rel.expediente_id = $1 THEN rel.related_expediente_id
           ELSE rel.expediente_id
         END
       WHERE (rel.expediente_id = $1 OR rel.related_expediente_id = $1)
         AND e.organizacion_id = $2
       ORDER BY e.anio DESC, e.num_exp DESC`,
      [expedienteId, req.organizacionId]
    );
    res.json({ data: r.rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const addRelatedExpediente = async (req: any, res: Response) => {
  try {
    const expedienteId = String(req.params.id || "").trim();
    const relatedExpedienteId = String(req.body?.related_expediente_id || "").trim();

    if (!expedienteId || !relatedExpedienteId) {
      return res.status(400).json({ error: 'Falta el expediente a relacionar' });
    }
    if (expedienteId === relatedExpedienteId) {
      return res.status(400).json({ error: 'No puedes relacionar un expediente consigo mismo' });
    }

    const bothOwned = await pool.query(
      `SELECT COUNT(*)::int AS n FROM expedientes WHERE id = ANY($1::uuid[]) AND organizacion_id = $2`,
      [[expedienteId, relatedExpedienteId], req.organizacionId]
    );
    if (bothOwned.rows[0]?.n !== 2) {
      return res.status(404).json({ error: 'Expediente no encontrado' });
    }

    const [leftId, rightId] = normalizeExpedienteRelationPair(expedienteId, relatedExpedienteId);

    const existing = await pool.query(
      `SELECT 1
         FROM expediente_relations
        WHERE expediente_id = $1 AND related_expediente_id = $2
        LIMIT 1`,
      [leftId, rightId]
    );

    if (existing.rowCount) {
      return res.status(409).json({ error: 'Estos expedientes ya están relacionados' });
    }

    await pool.query(
      `INSERT INTO expediente_relations (expediente_id, related_expediente_id, created_by)
       VALUES ($1,$2,$3)
       ON CONFLICT (expediente_id, related_expediente_id) DO NOTHING`,
      [leftId, rightId, reqUserName(req)]
    );

    // Se registra en el historial de AMBOS expedientes (no solo el que
    // originó la acción) para que la relación se vea reflejada consultando
    // cualquiera de los dos.
    const [thisInfo, otherInfo] = await Promise.all([
      pool.query(`SELECT anio, num_exp, descripcion FROM expedientes WHERE id = $1`, [expedienteId]),
      pool.query(`SELECT anio, num_exp, descripcion FROM expedientes WHERE id = $1`, [relatedExpedienteId]),
    ]);
    const label = (row: any) => row ? `${row.anio}/${row.num_exp}${row.descripcion ? ' - ' + row.descripcion : ''}` : 'expediente';
    logActivityForReq(req, `Expediente relacionado: ${label(otherInfo.rows[0])}`, 'EXPEDIENTE', expedienteId, 'UPDATE' as any);
    logActivityForReq(req, `Expediente relacionado: ${label(thisInfo.rows[0])}`, 'EXPEDIENTE', relatedExpedienteId, 'UPDATE' as any);

    const related = await pool.query(
      `SELECT e.*
       FROM expediente_relations rel
       JOIN expedientes e
         ON e.id = CASE
           WHEN rel.expediente_id = $1 THEN rel.related_expediente_id
           ELSE rel.expediente_id
         END
       WHERE (rel.expediente_id = $1 OR rel.related_expediente_id = $1)
         AND e.organizacion_id = $2
       ORDER BY e.anio DESC, e.num_exp DESC`,
      [expedienteId, req.organizacionId]
    );

    res.status(201).json({ data: related.rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const removeRelatedExpediente = async (req: any, res: Response) => {
  try {
    const expedienteId = String(req.params.id || "").trim();
    const relatedId = String(req.params.relatedId || "").trim();
    if (!expedienteId || !relatedId) {
      return res.status(400).json({ error: 'Falta el expediente relacionado' });
    }
    // Igual que addRelatedExpediente: ambos expedientes tienen que ser de
    // esta organización -- si no, cualquiera podría borrar una relación de
    // otro despacho conociendo los dos UUID.
    const bothOwned = await pool.query(
      `SELECT COUNT(*)::int AS n FROM expedientes WHERE id = ANY($1::uuid[]) AND organizacion_id = $2`,
      [[expedienteId, relatedId], req.organizacionId]
    );
    if (bothOwned.rows[0]?.n !== 2) {
      return res.status(404).json({ error: 'Expediente no encontrado' });
    }
    const [leftId, rightId] = normalizeExpedienteRelationPair(expedienteId, relatedId);
    await pool.query(
      `DELETE FROM expediente_relations
       WHERE expediente_id = $1 AND related_expediente_id = $2`,
      [leftId, rightId]
    );

    const [thisInfo, otherInfo] = await Promise.all([
      pool.query(`SELECT anio, num_exp, descripcion FROM expedientes WHERE id = $1`, [expedienteId]),
      pool.query(`SELECT anio, num_exp, descripcion FROM expedientes WHERE id = $1`, [relatedId]),
    ]);
    const label = (row: any) => row ? `${row.anio}/${row.num_exp}${row.descripcion ? ' - ' + row.descripcion : ''}` : 'expediente';
    logActivityForReq(req, `Relación quitada con: ${label(otherInfo.rows[0])}`, 'EXPEDIENTE', expedienteId, 'UPDATE' as any);
    logActivityForReq(req, `Relación quitada con: ${label(thisInfo.rows[0])}`, 'EXPEDIENTE', relatedId, 'UPDATE' as any);

    res.json({ ok: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const createExpediente = async (req: any, res: Response) => {
  const {
    anio, num_exp: numExpFromBody, ref_propia, ref_expediente, descripcion, tipo, cliente_id, cliente_nombre,
    contrario, procurador, procurador_contrario, abogado_propio, abogado_contrario, juzgado, tipo_proc, num_autos, nig,
    estado, observaciones, fecha_inicio, fecha_cierre, importe,
    tipos_asunto, cuantia_principal, intereses, costas, cuantia_total,
    indeterminado, etapa, persona_contacto, contacto, centro, color,
  } = req.body;

  try {
    const yr = anio || new Date().getFullYear();

    // Si el cliente envía num_exp explícito (p.ej. extraído de "2026/001"), lo usamos directamente
    const numExpFixed = numExpFromBody != null ? Number(numExpFromBody) : null;

    // Leer config del contador para este año (solo necesario si no hay num_exp fijo)
    const cfgR = await pool.query(
      `SELECT min_num, auto_fill, override_next FROM expediente_counter_config_org WHERE organizacion_id = $1 AND anio = $2`, [req.organizacionId, yr]
    );
    const cfg = cfgR.rows[0] || { min_num: 1, auto_fill: true, override_next: null };
    const minNum: number = cfg.min_num ?? 1;
    const autoFill: boolean = cfg.auto_fill !== false;

    let numExp: number;

    if (numExpFixed && Number.isFinite(numExpFixed) && numExpFixed > 0) {
      // El cliente proporcionó un num_exp explícito (importación CSV con referencia "YYYY/NNN")
      numExp = numExpFixed;
    } else if (cfg.override_next != null && (await pool.query(
      // Usar el número fijado a mano, una sola vez: se reclama y borra en la
      // misma operación, así dos altas a la vez no lo usan las dos.
      `UPDATE expediente_counter_config_org SET override_next = NULL
        WHERE organizacion_id = $1 AND anio = $2 AND override_next = $3 RETURNING 1`, [req.organizacionId, yr, cfg.override_next]
    )).rowCount) {
      numExp = cfg.override_next;
    } else if (autoFill) {
      // Primer hueco disponible >= min_num (rellena huecos) -- por organización,
      // así cada despacho empieza su propia numeración desde min_num.
      const nextR = await pool.query(
        `WITH bounds AS (
            SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS top_n FROM expedientes WHERE anio = $1 AND organizacion_id = $3
         ),
         seq AS (SELECT generate_series($2, (SELECT top_n FROM bounds)) AS n)
         SELECT MIN(s.n) AS next FROM seq s
         WHERE s.n NOT IN (SELECT num_exp FROM expedientes WHERE anio = $1 AND organizacion_id = $3)`,
        [yr, minNum, req.organizacionId]
      );
      numExp = nextR.rows[0]?.next ?? minNum;
    } else {
      // Modo clásico: MAX + 1, respetando min_num (por organización)
      const maxR = await pool.query(
        `SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS next FROM expedientes WHERE anio = $1 AND organizacion_id = $3`,
        [yr, minNum, req.organizacionId]
      );
      numExp = maxR.rows[0]?.next ?? minNum;
    }

    // Importación masiva: si ya hay un expediente con esa referencia interna, no
    // se crea otro (volver a subir el mismo archivo duplicaba todos).
    if (req.headers['x-bulk-import'] === '1' && String(ref_propia || '').trim()) {
      const ya = await pool.query(
        `SELECT anio, num_exp FROM expedientes WHERE organizacion_id = $1 AND LOWER(TRIM(ref_propia)) = LOWER(TRIM($2)) LIMIT 1`,
        [req.organizacionId, String(ref_propia)]);
      if (ya.rows[0]) return res.status(409).json({ error: `Ya existe el expediente ${ya.rows[0].anio}/${ya.rows[0].num_exp} con la referencia «${String(ref_propia).trim()}»: no se ha duplicado.` });
    }

    let nombre = cliente_nombre || null;
    let resolvedClienteId = cliente_id || null;

    if (resolvedClienteId && !nombre) {
      const cr = await pool.query(
        `SELECT first_name || COALESCE(' ' || last_name, '') AS n FROM entities WHERE id = $1 AND organizacion_id = $2`,
        [resolvedClienteId, req.organizacionId]
      );
      // Si el cliente indicado no existe en esta organización (id de otra
      // organización, manipulado o de datos obsoletos), no lo enlazamos --
      // evita que un expediente quede vinculado al cliente de otro despacho.
      if (!cr.rows.length) {
        resolvedClienteId = null;
      } else {
        nombre = cr.rows[0].n || null;
      }
    } else if (resolvedClienteId && nombre) {
      const cr = await pool.query(
        `SELECT id FROM entities WHERE id = $1 AND organizacion_id = $2`,
        [resolvedClienteId, req.organizacionId]
      );
      if (!cr.rows.length) resolvedClienteId = null;
    }

    if (!resolvedClienteId && nombre) {
      // Sin cliente_id (o no válido) pero con nombre: buscar primero por
      // coincidencia exacta dentro de esta organización.
      const searchName = nombre.trim().replace(/\s+/g, ' ');
      // Buscar y, si no está, crear, todo dentro del bloqueo de altas de clientes
      // del despacho: en una importación van varias filas a la vez y dos
      // expedientes del mismo cliente nuevo creaban dos clientes iguales.
      // (Los % y _ del nombre, literales: ILIKE los tomaba como comodines.)
      const cliente = await conNumeroDeCliente(req.organizacionId, async (db, numero) => {
        const found = await db.query(
          `SELECT id FROM entities
            WHERE (TRIM(COALESCE(commercial_name,'')) ILIKE $1
               OR TRIM(COALESCE(first_name,'') || COALESCE(' ' || last_name,'')) ILIKE $1)
              AND organizacion_id = $2
            LIMIT 1`,
          [searchName.replace(/[\\%_]/g, (m) => `\\${m}`), req.organizacionId]
        );
        if (found.rows.length) return found;
        // No existe → cliente mínimo sin DNI (para importaciones CSV);
        // nif_cif es único por despacho: placeholder único por registro.
        const parts = searchName.split(' ');
        return db.query(
          `INSERT INTO entities
             (type, first_name, last_name, nif_cif, client_status, date_alta, created_by, organizacion_id, internal_number)
           VALUES ('CLIENTE', $1, $2, 'IMP-' || LEFT(gen_random_uuid()::text, 8), 'Alta', CURRENT_DATE, $3, $4, $5)
           RETURNING id`,
          [parts[0] || searchName, parts.slice(1).join(' ') || null, reqUserName(req), req.organizacionId, numero]
        );
      });
      resolvedClienteId = cliente.rows[0].id;
    }

    // Retry loop: si otro proceso insertan el mismo num_exp concurrentemente (race condition
    // durante importación CSV masiva), recalculamos num_exp y reintentamos hasta 10 veces.
    let r: any = null;
    let attempts = 0;
    while (!r && attempts < 10) {
      attempts++;
      if (attempts > 1) {
        // Recalcular num_exp tras colisión (sin volver al número fijado a
        // mano: si chocó, ese ya está cogido)
        if (autoFill) {
          const nextR2 = await pool.query(
            `WITH bounds AS (
                SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS top_n FROM expedientes WHERE anio = $1 AND organizacion_id = $3
             ),
             seq AS (SELECT generate_series($2, (SELECT top_n FROM bounds)) AS n)
             SELECT MIN(s.n) AS next FROM seq s
             WHERE s.n NOT IN (SELECT num_exp FROM expedientes WHERE anio = $1 AND organizacion_id = $3)`,
            [yr, minNum, req.organizacionId]
          );
          numExp = nextR2.rows[0]?.next ?? minNum;
        } else {
          const maxR2 = await pool.query(
            `SELECT GREATEST(COALESCE(MAX(num_exp), 0), $2 - 1) + 1 AS next FROM expedientes WHERE anio = $1 AND organizacion_id = $3`,
            [yr, minNum, req.organizacionId]
          );
          numExp = maxR2.rows[0]?.next ?? minNum;
        }
      }

      try {
        r = await pool.query(
          `INSERT INTO expedientes
             (anio, num_exp, ref_propia, ref_expediente, descripcion, tipo,
              cliente_id, cliente_nombre, contrario, procurador, juzgado,
              tipo_proc, num_autos, nig, estado, observaciones,
              fecha_inicio, fecha_cierre, importe,
              tipos_asunto, cuantia_principal, intereses, costas, cuantia_total,
              indeterminado, etapa, persona_contacto, contacto, centro, color,
              procurador_contrario, abogado_propio, abogado_contrario,
              created_by, organizacion_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35)
           RETURNING *`,
          [
            yr, numExp,
            nullableText(ref_propia), nullableText(ref_expediente),
            nullableText(descripcion), tipo || 'judicial',
            resolvedClienteId, nombre,
            nullableText(contrario), nullableText(procurador),
            nullableText(juzgado), nullableText(tipo_proc),
            nullableText(num_autos), nullableText(nig),
            estado || 'abierto',
            nullableText(observaciones),
            fecha_inicio || null, fecha_cierre || null,
            nullableNumeric(importe),
            nullableText(tipos_asunto),
            nullableNumeric(cuantia_principal),
            nullableNumeric(intereses),
            nullableNumeric(costas),
            nullableNumeric(cuantia_total),
            indeterminado === true || indeterminado === 'true',
            nullableText(etapa),
            nullableText(persona_contacto),
            nullableText(contacto),
            nullableText(centro),
            nullableText(color) || 'ninguno',
            nullableText(procurador_contrario),
            nullableText(abogado_propio),
            nullableText(abogado_contrario),
            reqUserName(req),
            req.organizacionId,
          ]
        );
      } catch (insertErr: any) {
        // 23505 = unique_violation — race condition, reintentar con nuevo num_exp
        if (insertErr?.code === '23505' && attempts < 10) { r = null; continue; }
        throw insertErr;
      }
    }

    // Importación masiva (X-Bulk-Import): expedientes históricos. Sin entrada de
    // actividad por fila (el lote deja la suya), sin documentos base, sin tareas
    // «al abrir» y sin automatizaciones (podían mandar un correo a cada cliente).
    if (req.body?.abogado_user_id) {
      await asignarAbogadoUsuario(req, r.rows[0].id, req.body.abogado_user_id);
      const re = await pool.query(`SELECT * FROM expedientes WHERE id = $1`, [r.rows[0].id]);
      if (re.rows[0]) r.rows[0] = re.rows[0];
    }
    if (req.headers['x-bulk-import'] === '1') return res.status(201).json({ data: r.rows[0] });
    logActivityForReq(req, `Expediente creado: ${yr}/${numExp} - ${descripcion || ''}`, 'EXPEDIENTE', r.rows[0].id);
    // Documentos base (LOPD, toma de requisitos, hoja de encargo) si la
    // organización los tiene activados; en segundo plano, no retrasa el alta.
    asegurarDocsBase(req.organizacionId, r.rows[0].id, req.auth?.userId || 'SYSTEM').catch((e) => console.error('[docs-base]', e?.message));
    // Ruta de tramitación elegida al crear (16/12/2026): queda en su primera
    // etapa con las tareas «al abrir» y las de esa etapa. Sin ruta, las
    // tareas de plantilla «al abrir» de su tipo, como antes (01/12/2026).
    // Sin ruta elegida a mano: la que el despacho tiene asignada a su tipo de
    // asunto o de expediente (17/12/2026). «ruta_id: null» explícito = sin ruta.
    let conRuta = false;
    const rutaAlta = req.body?.ruta_id && req.body.ruta_id !== 'ninguna'
      ? String(req.body.ruta_id)
      : req.body?.ruta_id === 'ninguna' ? null
      : req.body?.ruta_id === null || req.body?.sin_ruta === true ? null : await rutaAutomatica(req.organizacionId, r.rows[0]).catch(() => null);
    if (rutaAlta) {
      try {
        const a = await asignarRuta(req.organizacionId, r.rows[0].id, rutaAlta, req.auth?.userId || 'SYSTEM', { tareasIniciales: true });
        if (a?.ruta) { conRuta = true; r.rows[0].ruta_id = a.ruta.id; r.rows[0].etapa = a.etapa; }
      } catch (e: any) { console.warn('[ruta al crear]', e?.message || e); }
    }
    if (!conRuta) plantillasAlAbrir(req.organizacionId, r.rows[0].id, req.auth?.userId || 'SYSTEM');
    emitirConCliente(req.organizacionId, 'expediente.creado', {
      expediente: { id: r.rows[0].id, ref: `${r.rows[0].anio}/${r.rows[0].num_exp}`, descripcion: r.rows[0].descripcion || '', tipo: r.rows[0].tipo || '' },
    }, { clienteId: r.rows[0].cliente_id }, req.auth?.userId);
    res.status(201).json({ data: r.rows[0] });
  } catch (e: any) {
    res.status(expedienteHttpStatus(e)).json({ error: friendlyExpedienteError(e) });
  }
};

// Nombres legibles de los campos editables de "expedientes", para poder
// decir en el historial QUÉ cambió en vez de un genérico "actualizado".
const EXPEDIENTE_EDITABLE_FIELD_LABELS: Record<string, string> = {
  ref_propia: 'Ref. propia', ref_expediente: 'Ref. expediente', descripcion: 'Descripción', tipo: 'Tipo',
  cliente_id: 'Cliente', contrario: 'Parte contraria', contrario_nif: 'NIF de la parte contraria', procurador: 'Procurador', procurador_contrario: 'Procurador contrario',
  abogado_propio: 'Abogado propio', abogado_contrario: 'Abogado contrario', juzgado: 'Juzgado', tipo_proc: 'Tipo de procedimiento',
  num_autos: 'Núm. autos', nig: 'NIG', estado: 'Estado', observaciones: 'Observaciones', fecha_inicio: 'Fecha de inicio',
  fecha_cierre: 'Fecha de cierre', importe: 'Importe', tipos_asunto: 'Tipo de asunto', cuantia_principal: 'Cuantía principal',
  intereses: 'Intereses', costas: 'Costas', cuantia_total: 'Cuantía total', indeterminado: 'Indeterminado', etapa: 'Etapa',
  persona_contacto: 'Persona de contacto', contacto: 'Contacto', centro: 'Centro', color: 'Color',
};

function summarizeExpedienteChanges(before: any, after: any): string {
  const changed = Object.entries(EXPEDIENTE_EDITABLE_FIELD_LABELS)
    .filter(([key]) => String(before?.[key] ?? '') !== String(after?.[key] ?? ''))
    .map(([, label]) => label);
  if (changed.length === 0) return 'sin cambios en los campos';
  if (changed.length <= 4) return changed.join(', ');
  return `${changed.slice(0, 4).join(', ')} y ${changed.length - 4} más`;
}

export const updateExpediente = async (req: any, res: Response) => {
  const body = req.body;

  try {
    const beforeR = await pool.query(`SELECT * FROM expedientes WHERE id=$1 AND organizacion_id=$2`, [req.params.id, req.organizacionId]);
    const before = beforeR.rows[0] || null;
    if (!before) return res.status(404).json({ error: 'Expediente no encontrado' });

    // Aviso de choque: si el frontend manda expectedUpdatedAt (el updated_at
    // que tenía cargado en pantalla) y ya no coincide con el actual, alguien
    // más guardó un cambio mientras este usuario editaba -- se rechaza el
    // guardado en vez de sobreescribirlo en silencio. Es opcional (si no se
    // manda, se comporta como antes) para no romper otros sitios que llamen
    // a este endpoint sin pasar por el formulario de edición.
    const expectedUpdatedAt = body.expectedUpdatedAt;
    // Con el expediente actual y quién lo cambió por última vez, para que la
    // pantalla ofrezca juntar los cambios en vez de pisarlos.
    const responderChoque = async (actual: any) => {
      const q = await pool.query(
        `SELECT user_name FROM activity_log WHERE entity_id = $1 AND entity_type = 'EXPEDIENTE' ORDER BY created_at DESC LIMIT 1`, [String(req.params.id)],
      ).catch(() => ({ rows: [] as any[] }));
      return res.status(409).json({
        error: 'Otra persona ha cambiado este expediente mientras lo editabas.',
        conflict: true,
        current: actual,
        quien: q.rows[0]?.user_name || null,
        cuando: actual?.updated_at || null,
      });
    };
    if (expectedUpdatedAt && before.updated_at &&
        new Date(expectedUpdatedAt).getTime() !== new Date(before.updated_at).getTime()) {
      return responderChoque(before);
    }

    // Actualización parcial: cualquier campo que el cliente NO mande en el body
    // (p.ej. un "cambiar estado" en bloque que solo envía {estado}) conserva su
    // valor actual en vez de sobreescribirse a null/vacío. Antes esta función
    // asumía que SIEMPRE llegaba el objeto completo y borraba en silencio todo
    // lo que faltara -- un cambio de estado en bloque vaciaba descripción,
    // contrario, juzgado, importes, etc. de cada expediente afectado.
    const pick = <K extends string>(key: K) => (body[key] !== undefined ? body[key] : before?.[key]);
    const ref_propia = pick('ref_propia'), ref_expediente = pick('ref_expediente'),
      descripcion = pick('descripcion'), tipo = pick('tipo'),
      cliente_id = pick('cliente_id'), cliente_nombre = pick('cliente_nombre'),
      contrario = pick('contrario'), procurador = pick('procurador'),
      procurador_contrario = pick('procurador_contrario'), abogado_propio = pick('abogado_propio'),
      abogado_contrario = pick('abogado_contrario'), juzgado = pick('juzgado'),
      tipo_proc = pick('tipo_proc'), num_autos = pick('num_autos'), nig = pick('nig'),
      estado = pick('estado'), observaciones = pick('observaciones'),
      fecha_inicio = pick('fecha_inicio'), fecha_cierre = pick('fecha_cierre'), importe = pick('importe'),
      tipos_asunto = pick('tipos_asunto'), cuantia_principal = pick('cuantia_principal'),
      intereses = pick('intereses'), costas = pick('costas'), cuantia_total = pick('cuantia_total'),
      indeterminado = pick('indeterminado'), etapa = pick('etapa'),
      persona_contacto = pick('persona_contacto'), contacto = pick('contacto'),
      centro = pick('centro'), color = pick('color'), contrario_nif = pick('contrario_nif');

    let nombre = cliente_nombre || null;
    let resolvedClienteId = cliente_id || null;
    if (resolvedClienteId) {
      const cr = await pool.query(
        `SELECT first_name || COALESCE(' ' || last_name, '') AS n FROM entities WHERE id = $1 AND organizacion_id = $2`,
        [resolvedClienteId, req.organizacionId]
      );
      // Igual que en createExpediente: si el cliente no es de esta organización,
      // no lo enlazamos (evita vincular un expediente al cliente de otro despacho).
      if (!cr.rows.length) {
        resolvedClienteId = null;
        nombre = cliente_nombre || null;
      } else if (!nombre) {
        nombre = cr.rows[0].n || null;
      }
    }

    const r = await pool.query(
      `UPDATE expedientes SET
         ref_propia=$1, ref_expediente=$2, descripcion=$3, tipo=$4,
         cliente_id=$5, cliente_nombre=$6, contrario=$7, procurador=$8,
         juzgado=$9, tipo_proc=$10, num_autos=$11, nig=$12,
         estado=$13, observaciones=$14, fecha_inicio=$15, fecha_cierre=$16,
         importe=$17,
         tipos_asunto=$18, cuantia_principal=$19, intereses=$20, costas=$21,
         cuantia_total=$22, indeterminado=$23, etapa=$24,
         persona_contacto=$25, contacto=$26, centro=$27, color=$28,
         procurador_contrario=$29, abogado_propio=$30, abogado_contrario=$31,
         contrario_nif=$34,
         updated_at=NOW()
       WHERE id=$32 AND organizacion_id=$33
         -- Los campos que no llegan se rellenan con «before»: solo se escribe si
         -- nadie ha guardado entre la lectura y aquí (si no, se pisaría su cambio).
         AND date_trunc('milliseconds', updated_at) IS NOT DISTINCT FROM date_trunc('milliseconds', $35::timestamptz)
       RETURNING *`,
      [
        nullableText(ref_propia), nullableText(ref_expediente),
        nullableText(descripcion), tipo || 'judicial',
        resolvedClienteId, nombre,
        nullableText(contrario), nullableText(procurador),
        nullableText(juzgado), nullableText(tipo_proc),
        nullableText(num_autos), nullableText(nig),
        estado || 'abierto',
        nullableText(observaciones),
        fecha_inicio || null, fecha_cierre || null,
        nullableNumeric(importe),
        nullableText(tipos_asunto),
        nullableNumeric(cuantia_principal),
        nullableNumeric(intereses),
        nullableNumeric(costas),
        nullableNumeric(cuantia_total),
        indeterminado === true || indeterminado === 'true',
        nullableText(etapa),
        nullableText(persona_contacto),
        nullableText(contacto),
        nullableText(centro),
        nullableText(color) || 'ninguno',
        nullableText(procurador_contrario),
        nullableText(abogado_propio),
        nullableText(abogado_contrario),
        req.params.id,
        req.organizacionId,
        nullableText(contrario_nif)?.toUpperCase().replace(/[^0-9A-Z]/g, '') || null,
        before.updated_at ? new Date(before.updated_at).toISOString() : null,
      ]
    );
    if (!r.rows.length) {
      const otra = await pool.query(`SELECT * FROM expedientes WHERE id=$1 AND organizacion_id=$2`, [req.params.id, req.organizacionId]);
      if (!otra.rows.length) return res.status(404).json({ error: 'Expediente no encontrado' });
      // Alguien guardó justo en medio. Si quien llama no vigila choques
      // (p. ej. un cambio de estado en bloque), se reintenta con lo nuevo;
      // si los vigila, se le avisa.
      if (!expectedUpdatedAt && !req._reintentoExp) { req._reintentoExp = true; return updateExpediente(req, res); }
      return responderChoque(otra.rows[0]);
    }
    let exp = r.rows[0];
    if (body.abogado_user_id !== undefined && (body.abogado_user_id || null) !== (before.abogado_user_id || null)) {
      await asignarAbogadoUsuario(req, exp.id, body.abogado_user_id);
      exp = (await pool.query(`SELECT * FROM expedientes WHERE id = $1`, [exp.id])).rows[0] || exp;
    }
    // Si se han cambiado los datos de la contraria desde el formulario, la lista de partes contrarias se pone al día.
    if (['contrario', 'contrario_nif', 'abogado_contrario', 'procurador_contrario'].some((k) => (before?.[k] ?? null) !== (exp[k] ?? null))) {
      await rehacerDesdeCampos(req.organizacionId, exp.id);
    }
    // Cambió el tipo de asunto o de expediente: se pone la ruta que le toca
    // (si no tenía ruta o la tenía puesta sola por el tipo anterior).
    if ((before.tipos_asunto || '') !== (exp.tipos_asunto || '') || (before.tipo || '') !== (exp.tipo || '')) {
      const cambio = await alCambiarAsunto(req.organizacionId, before, exp, req.auth?.userId || 'SYSTEM').catch((e) => { console.warn('[ruta por asunto]', e?.message); return null; });
      if (cambio) exp = (await pool.query(`SELECT * FROM expedientes WHERE id = $1`, [exp.id])).rows[0] || exp;
    }
    const label = exp.descripcion ? `${exp.anio}/${exp.num_exp} - ${exp.descripcion}` : `${exp.anio}/${exp.num_exp}`;
    const changeSummary = summarizeExpedienteChanges(before, exp);
    logActivityForReq(req, `Expediente actualizado (${changeSummary}): ${label}`, 'EXPEDIENTE', exp.id, 'UPDATE' as any);
    res.json({ data: exp });
  } catch (e: any) {
    res.status(expedienteHttpStatus(e)).json({ error: friendlyExpedienteError(e) });
  }
};

// PATCH /api/expedientes/:id/cliente — vincular un expediente ya existente a
// un cliente sin tener que reenviar el resto del formulario del expediente
// (a diferencia de updateExpediente, que exige el objeto completo).
export const linkExpedienteCliente = async (req: any, res: Response) => {
  const { id } = req.params;
  const clienteId = nullableText(req.body?.cliente_id);
  if (!clienteId) return res.status(400).json({ error: 'cliente_id es obligatorio' });

  try {
    const cr = await pool.query(
      `SELECT first_name || COALESCE(' ' || last_name, '') AS n FROM entities WHERE id = $1 AND organizacion_id = $2`,
      [clienteId, req.organizacionId]
    );
    if (!cr.rows.length) return res.status(404).json({ error: 'Cliente no encontrado' });
    const nombre = cr.rows[0].n;

    const r = await pool.query(
      `UPDATE expedientes SET cliente_id = $1, cliente_nombre = $2, updated_at = NOW()
       WHERE id = $3 AND organizacion_id = $4 RETURNING *`,
      [clienteId, nombre, id, req.organizacionId]
    );
    if (!r.rows.length) return res.status(404).json({ error: 'Expediente no encontrado' });

    const exp = r.rows[0];
    const label = exp.descripcion ? `${exp.anio}/${exp.num_exp} - ${exp.descripcion}` : `${exp.anio}/${exp.num_exp}`;
    logActivityForReq(req, `Expediente vinculado a cliente: ${label} → ${nombre}`, 'EXPEDIENTE', exp.id, 'UPDATE' as any);
    res.json({ data: exp });
  } catch (e: any) {
    res.status(expedienteHttpStatus(e)).json({ error: friendlyExpedienteError(e) });
  }
};

export const getExpedienteHistorial = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const [
      expRes, actRes, filesRes, notesRes, tasksRes,
      taskFilesRes, facturasRes, presupuestosRes, emailsRes, agendaRes, taskActRes,
      apuntesRes, notifRes,
    ] = await Promise.all([
      pool.query(
        `SELECT id, anio, num_exp, descripcion, estado, created_at, updated_at, fecha_inicio, fecha_cierre FROM expedientes WHERE id=$1 AND organizacion_id=$2`,
        [id, req.organizacionId]
      ),
      pool.query(
        `SELECT user_name, action_type, event_type, created_at FROM activity_log
         WHERE entity_id=$1 ORDER BY created_at ASC LIMIT 500`,
        [id]
      ),
      pool.query(
        `SELECT original_name, document_name, category, size_bytes, mimetype, created_by, created_at
         FROM client_files WHERE client_id=$1 ORDER BY created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT content, category, priority, created_by, created_at FROM notes WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT id, titulo, tipo, estado, plazo, created_at, updated_at FROM client_tasks WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT tf.original_name, tf.document_name, tf.size_bytes, tf.mimetype, tf.created_by, tf.created_at, ct.titulo AS task_titulo
         FROM task_files tf
         JOIN client_tasks ct ON tf.task_id = ct.id
         WHERE ct.expediente_id = $1
         ORDER BY tf.created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT num, contacto, total, estado, fecha, created_by, created_at
         FROM facturacion_facturas WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT num, contacto, total, estado, fecha, created_by, created_at
         FROM facturacion_presupuestos WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT subject, from_email, from_name, to_emails, snippet, is_draft, sent_at, created_at
         FROM emails WHERE expediente_id=$1 ORDER BY COALESCE(sent_at, created_at) ASC LIMIT 200`,
        [id]
      ),
      pool.query(
        `SELECT title, description, type, status, start_at, end_at, user_name, created_at
         FROM agenda_events WHERE expediente_id=$1 ORDER BY start_at ASC`,
        [id]
      ),
      pool.query(
        `SELECT al.user_name, al.action_type, al.event_type, al.created_at, ct.titulo AS task_titulo
         FROM activity_log al
         JOIN client_tasks ct ON al.entity_id = ct.id
         WHERE ct.expediente_id = $1 AND al.entity_type = 'TASK'
         ORDER BY al.created_at ASC`,
        [id]
      ),
      // Libro de apuntes y notificaciones judiciales (antes no salían en el registro)
      pool.query(
        `SELECT concepto, tipo, categoria, importe, created_by, created_at
         FROM expediente_apuntes WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ).catch(() => ({ rows: [] as any[] })),
      pool.query(
        `SELECT titulo, tipo, estado, fecha_recepcion, fecha_limite, created_by, created_at
         FROM exp_notificaciones WHERE expediente_id=$1 ORDER BY created_at ASC`,
        [id]
      ).catch(() => ({ rows: [] as any[] })),
    ]);

    if (!expRes.rows.length) return res.status(404).json({ error: 'Expediente no encontrado' });
    const exp = expRes.rows[0];
    const events: any[] = [];

    // ── Alta del expediente ──────────────────────────────────────────────────
    events.push({
      type: 'alta',
      timestamp: exp.fecha_inicio || exp.created_at,
      title: `Expediente ${exp.anio}/${exp.num_exp} dado de alta`,
      user_name: null,
    });

    // ── Activity log directo del expediente ─────────────────────────────────
    // Skip entries that are now covered by dedicated table queries
    const SKIP_PATTERN = /^(Archivo subido:|Nota añadida:|Nota eliminada:|Adjuntos añadidos|Expediente creado:)/i;
    for (const a of actRes.rows) {
      if (SKIP_PATTERN.test(a.action_type)) continue;
      let type = 'cambio';
      if (/Archivo eliminado:/i.test(a.action_type))       type = 'archivo_eliminado';
      else if (/reapert/i.test(a.action_type))             type = 'reapertura';
      else if (/^(Expediente relacionado|Relación quitada)/i.test(a.action_type)) type = 'relacionado';
      events.push({ type, timestamp: a.created_at, title: a.action_type, user_name: a.user_name });
    }

    // ── Archivos adjuntos directos al expediente ─────────────────────────────
    for (const f of filesRes.rows) {
      events.push({
        type: 'archivo',
        timestamp: f.created_at,
        title: f.document_name || f.original_name,
        user_name: f.created_by,
        meta: { size_bytes: f.size_bytes, category: f.category, mimetype: f.mimetype },
      });
    }

    // ── Notas ────────────────────────────────────────────────────────────────
    for (const n of notesRes.rows) {
      const preview = n.content.length > 120 ? n.content.slice(0, 120) + '…' : n.content;
      events.push({
        type: 'nota',
        timestamp: n.created_at,
        title: preview,
        user_name: n.created_by,
        meta: { category: n.category, priority: n.priority },
      });
    }

    // ── Tareas y actuaciones ─────────────────────────────────────────────────
    const ACTUACION_TIPOS = new Set(['plazo_procesal', 'vista_juicio', 'notificacion', 'escrito', 'diligencia']);
    for (const t of tasksRes.rows) {
      const isAct = ACTUACION_TIPOS.has(t.tipo);
      events.push({
        type: isAct ? 'actuacion' : 'tarea',
        timestamp: t.created_at,
        title: t.titulo,
        user_name: null,
        meta: { estado: t.estado, plazo: t.plazo, tipo: t.tipo },
      });
      // If completed, add a completion event at the updated_at time
      if (t.estado === 'completada' && t.updated_at && String(t.updated_at) !== String(t.created_at)) {
        events.push({
          type: 'tarea_completada',
          timestamp: t.updated_at,
          title: `Completada: ${t.titulo}`,
          user_name: null,
          meta: { tipo: t.tipo },
        });
      }
    }

    // ── Archivos adjuntos a tareas de este expediente ────────────────────────
    for (const tf of taskFilesRes.rows) {
      events.push({
        type: 'adjunto_tarea',
        timestamp: tf.created_at,
        title: tf.document_name || tf.original_name,
        user_name: tf.created_by,
        meta: { task_titulo: tf.task_titulo, size_bytes: tf.size_bytes, mimetype: tf.mimetype },
      });
    }

    // ── Libro de apuntes ─────────────────────────────────────────────────────
    for (const a of apuntesRes.rows) {
      events.push({
        type: 'apunte',
        timestamp: a.created_at,
        title: a.concepto,
        user_name: a.created_by,
        meta: { total: a.importe, tipo: a.categoria || a.tipo },
      });
    }

    // ── Notificaciones judiciales ────────────────────────────────────────────
    for (const n of notifRes.rows) {
      events.push({
        type: 'notificacion',
        timestamp: n.created_at,
        title: n.titulo,
        user_name: n.created_by,
        meta: { estado: n.estado, plazo: n.fecha_limite, tipo: n.tipo },
      });
    }

    // ── Activity log de tareas (solo eliminaciones de adjuntos) ─────────────
    for (const a of taskActRes.rows) {
      if (/Adjunto eliminado/i.test(a.action_type)) {
        events.push({
          type: 'adjunto_tarea_eliminado',
          timestamp: a.created_at,
          title: a.action_type,
          user_name: a.user_name,
          meta: { task_titulo: a.task_titulo },
        });
      }
    }

    // ── Facturas ─────────────────────────────────────────────────────────────
    for (const f of facturasRes.rows) {
      events.push({
        type: 'factura',
        timestamp: f.created_at,
        title: `Factura ${f.num} — ${f.contacto}`,
        user_name: f.created_by,
        meta: { total: f.total, estado: f.estado, num: f.num },
      });
    }

    // ── Presupuestos ─────────────────────────────────────────────────────────
    for (const p of presupuestosRes.rows) {
      events.push({
        type: 'presupuesto',
        timestamp: p.created_at,
        title: `Presupuesto ${p.num} — ${p.contacto}`,
        user_name: p.created_by,
        meta: { total: p.total, estado: p.estado, num: p.num },
      });
    }

    // ── Correos asociados ─────────────────────────────────────────────────────
    for (const e of emailsRes.rows) {
      events.push({
        type: e.is_draft ? 'correo_borrador' : 'correo',
        timestamp: e.sent_at || e.created_at,
        title: e.subject || '(sin asunto)',
        user_name: e.from_name || e.from_email,
        meta: { from: e.from_email, to: e.to_emails, snippet: e.snippet, is_draft: e.is_draft },
      });
    }

    // ── Eventos de agenda ─────────────────────────────────────────────────────
    for (const a of agendaRes.rows) {
      events.push({
        type: 'agenda',
        timestamp: a.start_at,
        title: a.title,
        user_name: a.user_name,
        // "estado" (no "status") -- es la clave que pinta el chip genérico en el frontend
        meta: { type: a.type, estado: a.status, end_at: a.end_at },
      });
    }

    // ── Cierre ───────────────────────────────────────────────────────────────
    if (exp.fecha_cierre) {
      const cierreTs = exp.updated_at || (exp.fecha_cierre + 'T23:59:59.000Z');
      events.push({ type: 'cierre', timestamp: cierreTs, title: 'Expediente cerrado', user_name: null });
    }

    // ── Resolver IDs de Clerk a nombres legibles ─────────────────────────────
    const clerkIdRe = /^user_[A-Za-z0-9]+$/;
    const uniqueIds = [...new Set(
      events.map(e => e.user_name).filter((u): u is string => typeof u === 'string' && clerkIdRe.test(u))
    )];
    if (uniqueIds.length > 0) {
      const pairs = await Promise.all(
        uniqueIds.map(uid => resolveUserName(uid).then(name => [uid, name] as [string, string]).catch(() => [uid, uid] as [string, string]))
      );
      const nameMap: Record<string, string> = Object.fromEntries(pairs);
      for (const ev of events) {
        if (typeof ev.user_name === 'string' && nameMap[ev.user_name]) {
          ev.user_name = nameMap[ev.user_name];
        }
      }
    }

    events.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    return res.json({ success: true, data: events });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// Tablas que apuntan a un expediente sin clave foránea (la base de datos no
// las limpia sola). Antes, al borrar un expediente sus tareas y actuaciones se
// quedaban sueltas (29/12/2026). Lo que es del expediente se borra; lo que
// tiene vida propia (correos, citas, canales, vistas) se conserva sin enlace.
export const LIMPIEZA_AL_BORRAR_EXPEDIENTE: { tabla: string; accion: 'borrar' | 'desvincular' }[] = [
  { tabla: 'client_tasks', accion: 'borrar' },
  { tabla: 'chat_expediente_sesiones', accion: 'borrar' },
  { tabla: 'expediente_plaud_links', accion: 'borrar' },
  { tabla: 'dosier_claude_descargas', accion: 'borrar' },
  { tabla: 'vantia_pending_actions', accion: 'borrar' },
  { tabla: 'emails', accion: 'desvincular' },
  { tabla: 'agenda_events', accion: 'desvincular' },
  { tabla: 'chat_canales', accion: 'desvincular' },
  { tabla: 'vistas_solicitudes', accion: 'desvincular' },
];

export const deleteExpediente = async (req: any, res: Response) => {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const r = await db.query(
      `DELETE FROM expedientes WHERE id=$1 AND organizacion_id=$2 RETURNING anio, num_exp, descripcion`,
      [req.params.id, req.organizacionId]
    );
    if (!r.rows.length) { await db.query('ROLLBACK'); return res.status(404).json({ error: 'Expediente no encontrado' }); }
    // Solo las tablas que existen en esta instalación (algunas se crean al usarse).
    const { rows: existentes } = await db.query(
      `SELECT table_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'expediente_id' AND table_name = ANY($1::text[])`,
      [LIMPIEZA_AL_BORRAR_EXPEDIENTE.map((x) => x.tabla)],
    );
    const hay = new Set(existentes.map((x: any) => x.table_name));
    for (const { tabla, accion } of LIMPIEZA_AL_BORRAR_EXPEDIENTE) {
      if (!hay.has(tabla)) continue;
      // El expediente ya se ha comprobado que es de este despacho (id único).
      // Igual que al borrar una tarea suelta: su cita en la agenda se va con ella.
      if (tabla === 'client_tasks' && hay.has('agenda_events')) {
        await db.query(
          `DELETE FROM agenda_events WHERE id IN (SELECT agenda_event_id FROM client_tasks WHERE expediente_id::text = $1 AND agenda_event_id IS NOT NULL)`,
          [String(req.params.id)],
        );
      }
      if (accion === 'borrar') await db.query(`DELETE FROM ${tabla} WHERE expediente_id::text = $1`, [String(req.params.id)]);
      else await db.query(`UPDATE ${tabla} SET expediente_id = NULL WHERE expediente_id::text = $1`, [String(req.params.id)]);
    }
    await db.query('COMMIT');
    logActivityForReq(req, `Expediente eliminado: ${r.rows[0].anio}/${r.rows[0].num_exp}`, 'EXPEDIENTE', req.params.id);
    res.json({ ok: true });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    res.status(500).json({ error: e.message });
  } finally {
    db.release();
  }
};

// Devuelve solo la lista de años disponibles (rápido)
export const getCounterConfig = async (req: any, res: Response) => {
  try {
    const currentYear = new Date().getFullYear();
    const { rows: cfgRows } = await pool.query(
      `SELECT anio FROM expediente_counter_config_org WHERE organizacion_id = $1 ORDER BY anio DESC`, [req.organizacionId]
    );
    const { rows: expYears } = await pool.query(
      `SELECT DISTINCT anio FROM expedientes WHERE organizacion_id = $1 ORDER BY anio DESC LIMIT 10`,
      [req.organizacionId]
    );
    const years = Array.from(
      new Set([currentYear, ...cfgRows.map((r: any) => r.anio), ...expYears.map((r: any) => r.anio)])
    ).sort((a, b) => b - a).slice(0, 6);
    return res.json({ success: true, data: years });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// Devuelve config + estadísticas de UN año concreto
export const getCounterConfigYear = async (req: any, res: Response) => {
  const yr = Number(req.params.anio);
  if (!Number.isInteger(yr) || yr < 2000 || yr > 2100) return res.status(400).json({ error: 'Año inválido' });
  try {
    const { rows: cfgRows } = await pool.query(
      `SELECT min_num, auto_fill, override_next FROM expediente_counter_config_org WHERE organizacion_id = $1 AND anio = $2`, [req.organizacionId, yr]
    );
    const cfg = cfgRows[0] || {};
    const minNum: number = cfg.min_num ?? 1;
    const autoFill: boolean = cfg.auto_fill !== false;
    const overrideNext: number | null = cfg.override_next ?? null;

    const { rows: usedRows } = await pool.query(
      `SELECT num_exp FROM expedientes WHERE anio = $1 AND organizacion_id = $2 ORDER BY num_exp`, [yr, req.organizacionId]
    );
    const used: number[] = usedRows.map((r: any) => r.num_exp);
    const maxUsed = used.length ? Math.max(...used) : 0;

    let nextNum: number;
    if (overrideNext != null) {
      nextNum = overrideNext;
    } else if (autoFill) {
      // Primer hueco (limitado a max 9999 para evitar series gigantes)
      const top = Math.min(maxUsed + 1, 9999);
      const usedSet = new Set(used);
      nextNum = minNum;
      for (let i = minNum; i <= top + 1; i++) {
        if (!usedSet.has(i)) { nextNum = i; break; }
      }
    } else {
      nextNum = Math.max(maxUsed + 1, minNum);
    }

    const gaps: number[] = [];
    const usedSet2 = new Set(used);
    for (let i = minNum; i <= maxUsed && gaps.length < 20; i++) {
      if (!usedSet2.has(i)) gaps.push(i);
    }

    return res.json({ success: true, data: { anio: yr, min_num: minNum, auto_fill: autoFill, override_next: overrideNext, used_count: used.length, max_used: maxUsed, next_num: nextNum, gaps } });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const setCounterConfig = async (req: any, res: Response) => {
  const { anio, min_num, auto_fill, override_next } = req.body;
  const yr = Number(anio);
  if (!Number.isInteger(yr) || yr < 2000 || yr > 2100) return res.status(400).json({ error: 'Año inválido' });
  const mn = Number(min_num ?? 1);
  if (!Number.isInteger(mn) || mn < 1) return res.status(400).json({ error: 'Número mínimo inválido (debe ser >= 1)' });
  const af = auto_fill !== false;
  const ov = override_next != null ? Number(override_next) : null;
  if (ov !== null && (!Number.isInteger(ov) || ov < 1)) return res.status(400).json({ error: 'Número de override inválido' });
  try {
    await pool.query(
      `INSERT INTO expediente_counter_config_org (organizacion_id, anio, min_num, auto_fill, override_next)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (organizacion_id, anio) DO UPDATE SET min_num = EXCLUDED.min_num, auto_fill = EXCLUDED.auto_fill, override_next = EXCLUDED.override_next`,
      [req.organizacionId, yr, mn, af, ov]
    );
    return res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// ── Partes contrarias (15/12/2026) ──────────────────────────────────────────
// GET/PUT /api/expedientes/:id/contrarios — la lista de la ficha. La ruta ya
// comprueba el permiso de Expedientes y que el expediente sea del despacho.
export const verContrarios = async (req: any, res: Response) => {
  try {
    res.json({ data: await listarContrarios(req.organizacionId, req.params.id) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const guardarListaContrarios = async (req: any, res: Response) => {
  try {
    const { rows: [exp] } = await pool.query(`SELECT anio, num_exp, descripcion, estado FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [req.params.id, req.organizacionId]);
    if (!exp) return res.status(404).json({ error: 'Expediente no encontrado' });
    if (exp.estado === 'cerrado' || exp.estado === 'archivado') return res.status(409).json({ error: 'El expediente está cerrado: no se puede modificar.' });
    const lista = await guardarContrarios(req.organizacionId, req.params.id, req.body?.contrarios);
    const label = exp.descripcion ? `${exp.anio}/${exp.num_exp} - ${exp.descripcion}` : `${exp.anio}/${exp.num_exp}`;
    logActivityForReq(req, `Partes contrarias actualizadas (${lista.length}): ${label}`, 'EXPEDIENTE', req.params.id, 'UPDATE' as any);
    res.json({ data: lista });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// GET /api/expedientes/indicadores — próximo plazo, última actividad y saldo de
// cada expediente de la organización (columnas y vistas de la lista).
export const verIndicadoresLista = async (req: any, res: Response) => {
  try {
    const m = await indicadoresDeExpedientes(req.organizacionId);
    res.json({ data: Object.fromEntries(m) });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// ── Vistas guardadas de la lista (15/12/2026) ───────────────────────────────
// Cada usuario guarda sus filtros con un nombre; solo los ve él.
export const listarVistasGuardadas = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, nombre, filtros FROM expediente_vistas_guardadas WHERE organizacion_id = $1 AND user_id = $2 ORDER BY created_at`,
      [req.organizacionId, req.auth?.userId],
    );
    res.json({ data: rows });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
};

export const crearVistaGuardada = async (req: any, res: Response) => {
  try {
    const nombre = String(req.body?.nombre || '').trim().slice(0, 80);
    if (!nombre) return res.status(400).json({ error: 'Ponle un nombre a la vista.' });
    const filtros = req.body?.filtros && typeof req.body.filtros === 'object' ? req.body.filtros : {};
    if (JSON.stringify(filtros).length > 5000) return res.status(400).json({ error: 'Demasiados filtros.' });
    const { rows: [{ n }] } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM expediente_vistas_guardadas WHERE organizacion_id = $1 AND user_id = $2`, [req.organizacionId, req.auth?.userId],
    );
    if (n >= 20) return res.status(400).json({ error: 'Como mucho 20 vistas guardadas: borra alguna antes.' });
    const { rows } = await pool.query(
      `INSERT INTO expediente_vistas_guardadas (organizacion_id, user_id, nombre, filtros) VALUES ($1, $2, $3, $4) RETURNING id, nombre, filtros`,
      [req.organizacionId, req.auth?.userId, nombre, JSON.stringify(filtros)],
    );
    res.status(201).json({ data: rows[0] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
};

export const borrarVistaGuardada = async (req: any, res: Response) => {
  try {
    await pool.query(`DELETE FROM expediente_vistas_guardadas WHERE id = $1 AND organizacion_id = $2 AND user_id = $3`, [req.params.vistaId, req.organizacionId, req.auth?.userId]);
    res.json({ data: { ok: true } });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
};

// ── Abogado y procurador enlazados al Directorio (15/12/2026) ───────────────
// GET /api/expedientes/:id/profesionales — cada nombre del expediente (abogado,
// procurador y los de cada parte contraria) con su ficha del Directorio si hay
// una con el mismo nombre (sin tildes ni mayúsculas). Sin permiso de ver el
// Directorio, solo los nombres.
export const verProfesionalesExpediente = async (req: any, res: Response) => {
  try {
    const org = req.organizacionId;
    const { rows: [exp] } = await pool.query(
      `SELECT abogado_propio, procurador FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org],
    );
    if (!exp) return res.status(404).json({ error: 'Expediente no encontrado' });
    const contrarios = await listarContrarios(org, req.params.id).catch(() => [] as any[]);
    const nivel = await resolveEffectivePermission(org, req.auth?.userId, req.organizacionRol, 'directorio' as any).catch(() => 'ninguno' as const);
    const verFichas = nivelCubre(nivel as any, 'lectura');
    const ficha = async (tipo: string, nombre?: string | null) => {
      const n = String(nombre || '').trim();
      if (!n || !verFichas) return null;
      const { rows } = await pool.query(
        `SELECT id, tipo, first_name, last_name, colegio, num_colegiado, despacho, email, phone_1, mobile
           FROM directorio_profesionales
          WHERE organizacion_id = $1 AND UPPER(tipo) = $2 AND deleted_at IS NULL
            AND unaccent(LOWER(TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')))) = unaccent(LOWER($3))
          LIMIT 1`,
        [org, tipo, n],
      ).catch(() => ({ rows: [] as any[] }));
      return rows[0] || null;
    };
    res.json({
      data: {
        abogado: { nombre: exp.abogado_propio || null, ficha: await ficha('ABOGADO', exp.abogado_propio) },
        procurador: { nombre: exp.procurador || null, ficha: await ficha('PROCURADOR', exp.procurador) },
        contrarios: await Promise.all(contrarios.map(async (c: any) => ({
          id: c.id,
          nombre: c.nombre,
          ficha: await ficha('CONTRARIO', c.nombre),
          abogado: c.abogado ? { nombre: c.abogado, ficha: await ficha('ABOGADO', c.abogado) } : null,
          procurador: c.procurador ? { nombre: c.procurador, ficha: await ficha('PROCURADOR', c.procurador) } : null,
        }))),
        puedeVerDirectorio: verFichas,
      },
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

// ── Cronología única (15/12/2026) ───────────────────────────────────────────
// GET /api/expedientes/:id/cronologia — todo lo del expediente por fecha.
// Los autores guardados como id de usuario se cambian por su nombre.
export const verCronologia = async (req: any, res: Response) => {
  try {
    const items = await cronologiaExpediente(req.organizacionId, req.params.id, req.auth?.userId);
    const ids = [...new Set(items.map((x) => x.autor).filter((a): a is string => !!a && /^user_/.test(a)))];
    const nombres = new Map<string, string>();
    await Promise.all(ids.map(async (id) => { nombres.set(id, (await resolveUserName(id).catch(() => null)) || id); }));
    const sistema = new Set(['SYSTEM', 'buzon', 'sistema']);
    res.json({
      data: items.map((x) => ({ ...x, autor: x.autor && sistema.has(x.autor) ? 'Dominica' : x.autor ? nombres.get(x.autor) || x.autor : null })),
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};
