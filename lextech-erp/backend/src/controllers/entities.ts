import { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import pool from '../config/database';
import type { PoolClient } from 'pg';
import { logActivity, logActivityForReq } from './activityController';
import { CLIENT_FILES_ROOT, UPLOADS_CLIENTS_ROOT as UPLOADS_ROOT } from '../config/paths';
import { sendClientWelcomeEmail } from '../utils/clientWelcomeEmail';
import { normalizarIdioma } from '../utils/idiomas';
import { saveMiscUpload } from '../utils/miscUploads';
import { emitirConCliente, emitirEvento } from '../services/motorAutomatizaciones';

/** Convierte strings vacíos/guiones a null (evita casts fallidos en PostgreSQL) */
const nullIfEmpty = (v: any) => {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string') {
    const normalized = v.trim();
    if (!normalized || normalized === '—' || normalized === '-') return null;
    return normalized;
  }
  return v;
};

/** Extrae el nombre legible del usuario desde las sessionClaims de Clerk */
function reqUserName(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name
    || c.full_name
    || [c.first_name, c.last_name].filter(Boolean).join(' ')
    || c.email
    || c.username
    || req.auth?.userId
    || 'Sistema';
}

/** Formatea un error de PG de forma legible */
const pgErr = (e: any) =>
  `${e?.message || String(e)}${e?.detail ? ' | detail: ' + e.detail : ''}${e?.code ? ' | code: ' + e.code : ''}`;

const friendlyEntityError = (e: any) => {
  const raw = String(e?.message || '');
  if (e?.code === '22P02' && /type numeric/i.test(raw)) {
    return 'No se pudo guardar el cliente porque algún campo numérico tiene un formato inválido. Revisa código postal, teléfonos y otros campos opcionales.';
  }
  if (e?.code === '22P02' && /date/i.test(raw)) {
    return 'No se pudo guardar el cliente porque alguna fecha no tiene un formato válido.';
  }
  return pgErr(e);
};

// ─────────────────────────────────────────────────────────────
// GET /api/entities  — con búsqueda, filtro y paginación
// ─────────────────────────────────────────────────────────────
export const getEntities = async (req: any, res: Response) => {
  try {
    const search = (req.query.search as string || '').trim();
    const typeFilter = req.query.type as string || '';
    const statusFilter = req.query.status as string || '';
    // El listado de clientes se carga entero en el frontend (filtra/ordena/pagina
    // en cliente), asi que el limite por defecto debe cubrir despachos grandes.
    // Antes el tope era 200/500 y con mas clientes que eso quedaban invisibles
    // sin ningun aviso ni forma de verlos.
    const limit  = Math.min(parseInt(req.query.limit  as string) || 5000, 20000);
    const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);

    const conditions: string[] = [`organizacion_id = $1`];
    const values: any[] = [req.organizacionId];
    let p = 2;

    // Búsqueda por texto (nombre, NIF, email)
    if (search) {
      conditions.push(`(
        first_name ILIKE $${p} OR last_name ILIKE $${p}
        OR nif_cif ILIKE $${p} OR email ILIKE $${p}
        OR commercial_name ILIKE $${p}
      )`);
      values.push(`%${search}%`);
      p++;
    }

    // Filtro por tipo
    if (typeFilter) {
      conditions.push(`type = $${p}`);
      values.push(typeFilter);
      p++;
    }

    // Filtro por estado
    if (statusFilter) {
      conditions.push(`client_status = $${p}`);
      values.push(statusFilter);
      p++;
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [result, countResult] = await Promise.all([
      pool.query(`
        SELECT
          e.id, e.internal_number, e.type, e.client_status,
          e.first_name, e.last_name, e.commercial_name, e.nif_cif,
          e.email, e.phone_1, e.phone_mobile,
          e.address_town, e.address_province,
          e.photo_url, e.created_at, e.date_alta, e.lopd, e.color,
          (SELECT COUNT(*) FROM activity_log al
           WHERE al.entity_id = e.id AND al.entity_type = 'CLIENT'
             AND al.action_type NOT LIKE 'Nota%'
          )::int AS total_actuaciones,
          -- Los suyos: de los que es titular y en los que interviene como cliente vinculado
          (SELECT COUNT(*) FROM expedientes exp
           WHERE exp.organizacion_id = e.organizacion_id
             AND (exp.cliente_id = e.id OR EXISTS (SELECT 1 FROM expediente_clientes ecl WHERE ecl.expediente_id = exp.id AND ecl.cliente_id = e.id))
          )::int AS total_expedientes,
          (SELECT COUNT(*) FROM expedientes exp
           WHERE exp.organizacion_id = e.organizacion_id AND exp.estado = 'abierto'
             AND (exp.cliente_id = e.id OR EXISTS (SELECT 1 FROM expediente_clientes ecl WHERE ecl.expediente_id = exp.id AND ecl.cliente_id = e.id))
          )::int AS expedientes_abiertos
        FROM entities e
        ${where}
        ORDER BY e.created_at DESC
        LIMIT $${p} OFFSET $${p + 1}
      `, [...values, limit, offset]),
      // Total real de filas que cumplen el filtro (independiente del limit/offset
      // de la pagina) -- antes se devolvia result.rowCount, que solo refleja
      // cuantas filas trajo ESTA pagina, no el total.
      pool.query(`SELECT COUNT(*)::int AS total FROM entities e ${where}`, values),
    ]);

    return res.json({ success: true, data: result.rows, count: countResult.rows[0]?.total ?? result.rowCount });
  } catch (error: any) {
    console.error('❌ getEntities:', pgErr(error));
    res.status(500).json({ success: false, error: pgErr(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// Numeracion de clientes (mismo concepto que "Configurar numeracion" de
// expedientes, pero sin dimension de "anio").
// GET  /api/entities/counter-config
// POST /api/entities/counter-config
// 01/12/2026: por despacho (client_counter_config_org). Antes era una fila
// global (client_counter_config id=1): el «siguiente número» que fijaba un
// despacho lo gastaba el cliente que diera de alta otro.
// ─────────────────────────────────────────────────────────────
async function configNumeracion(db: { query: (...a: any[]) => Promise<any> }, org: string) {
  const { rows } = await db.query(
    `SELECT min_num, auto_fill, override_next FROM client_counter_config_org WHERE organizacion_id = $1`, [org],
  );
  const cfg = rows[0] || {};
  return { minNum: (cfg.min_num ?? 1) as number, autoFill: cfg.auto_fill !== false, overrideNext: (cfg.override_next ?? null) as number | null };
}

async function numerosUsados(db: { query: (...a: any[]) => Promise<any> }, org: string): Promise<number[]> {
  const { rows } = await db.query(
    `SELECT internal_number FROM entities WHERE internal_number IS NOT NULL AND organizacion_id = $1 ORDER BY internal_number`, [org],
  );
  return rows.map((r: any) => r.internal_number);
}

function siguienteLibre(used: number[], minNum: number, autoFill: boolean): number {
  const maxUsed = used.length ? Math.max(...used) : 0;
  if (!autoFill) return Math.max(maxUsed + 1, minNum);
  // Primer hueco libre (limitado para evitar series gigantes)
  const top = Math.min(maxUsed + 1, 999999);
  const usedSet = new Set(used);
  for (let i = minNum; i <= top + 1; i++) if (!usedSet.has(i)) return i;
  return top + 1;
}

export const getEntitiesCounterConfig = async (req: any, res: Response) => {
  try {
    const { minNum, autoFill, overrideNext } = await configNumeracion(pool, req.organizacionId);
    const used = await numerosUsados(pool, req.organizacionId);
    const maxUsed = used.length ? Math.max(...used) : 0;
    const nextNum = overrideNext != null && !used.includes(overrideNext) ? overrideNext : siguienteLibre(used, minNum, autoFill);
    const gaps: number[] = [];
    const usedSet = new Set(used);
    for (let i = minNum; i <= maxUsed && gaps.length < 20; i++) {
      if (!usedSet.has(i)) gaps.push(i);
    }
    return res.json({
      success: true,
      data: { min_num: minNum, auto_fill: autoFill, override_next: overrideNext, used_count: used.length, max_used: maxUsed, next_num: nextNum, gaps },
    });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

export const setEntitiesCounterConfig = async (req: any, res: Response) => {
  const { min_num, auto_fill, override_next } = req.body;
  const mn = Number(min_num ?? 1);
  if (!Number.isInteger(mn) || mn < 1) return res.status(400).json({ error: 'Número mínimo inválido (debe ser >= 1)' });
  const af = auto_fill !== false;
  const ov = override_next != null && override_next !== '' ? Number(override_next) : null;
  if (ov !== null && (!Number.isInteger(ov) || ov < 1)) return res.status(400).json({ error: 'Número de override inválido' });
  try {
    await pool.query(
      `INSERT INTO client_counter_config_org (organizacion_id, min_num, auto_fill, override_next)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (organizacion_id) DO UPDATE SET min_num = EXCLUDED.min_num, auto_fill = EXCLUDED.auto_fill, override_next = EXCLUDED.override_next`,
      [req.organizacionId, mn, af, ov]
    );
    return res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
};

/**
 * Siguiente número interno del despacho según su configuración. Si viene del
 * «siguiente número» de un solo uso, lo consume para que el siguiente cliente
 * vuelva al modo normal (y si ese número ya está cogido, no lo repite).
 * Llamarla dentro de conNumeroDeCliente, para que dos altas a la vez no
 * reciban el mismo número.
 */
export async function resolveNextInternalNumber(dbClient: any, organizacionId: string): Promise<number> {
  const { minNum, autoFill, overrideNext } = await configNumeracion(dbClient, organizacionId);
  const used = await numerosUsados(dbClient, organizacionId);
  if (overrideNext != null) {
    await dbClient.query(`UPDATE client_counter_config_org SET override_next = NULL WHERE organizacion_id = $1`, [organizacionId]);
    if (!used.includes(overrideNext)) return overrideNext;
  }
  return siguienteLibre(used, minNum, autoFill);
}

/**
 * Da el siguiente número de cliente e inserta con él dentro de una misma
 * transacción, con un cerrojo por despacho: antes, dos altas a la vez (dos
 * personas, una importación, el CRM…) podían salir con el mismo número.
 */
export async function conNumeroDeCliente<T = any>(organizacionId: string, insertar: (db: PoolClient, numero: number) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`entities-numero:${organizacionId}`]);
    const numero = await resolveNextInternalNumber(db, organizacionId);
    const r = await insertar(db, numero);
    await db.query('COMMIT');
    return r;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    db.release();
  }
}

// ─────────────────────────────────────────────────────────────
// GET /api/entities/check-nif?nif=<NIF_CIF>
// ─────────────────────────────────────────────────────────────
export const checkNifCif = async (req: any, res: Response) => {
  const nif = (req.query.nif as string || '').trim().toUpperCase();
  if (!nif) return res.json({ exists: false, entity: null });
  try {
    const result = await pool.query(
      `SELECT id, type, client_status, first_name, last_name, commercial_name, nif_cif, email, phone_1, phone_mobile, address_town
       FROM entities WHERE UPPER(nif_cif) = $1 AND organizacion_id = $2 LIMIT 1`,
      [nif, req.organizacionId]
    );
    if (result.rows.length === 0) return res.json({ exists: false, entity: null });
    return res.json({ exists: true, entity: result.rows[0] });
  } catch (e: any) {
    res.status(500).json({ exists: false, error: e.message });
  }
};

// ─────────────────────────────────────────────────────────────
// GET /api/entities/:id
// ─────────────────────────────────────────────────────────────
export const getEntityById = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `SELECT * FROM entities WHERE id = $1 AND organizacion_id = $2`,
      [id, req.organizacionId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error('❌ getEntityById:', pgErr(error));
    res.status(500).json({ success: false, error: pgErr(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// POST /api/entities
// ─────────────────────────────────────────────────────────────
// Datos bancarios / mandato SEPA y referencia del cliente (15/10/2026): se
// guardan aparte para no tocar el alta/edición; solo los que vengan.
const EXTRA_CLIENTE = ['iban', 'bic', 'mandato_numero', 'mandato_fecha', 'referencia_cliente', 'idioma'] as const;
async function guardarExtraCliente(id: string, organizacionId: string, body: any) {
  const presentes = EXTRA_CLIENTE.filter((k) => body && k in body);
  if (!presentes.length) return;
  const limpiar = (k: string, v: any) => {
    if (k === 'idioma') return normalizarIdioma(v); // columna NOT NULL: por defecto 'es'
    const t = String(v ?? '').trim();
    if (!t) return null;
    return k === 'iban' ? t.replace(/\s+/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim() : t.slice(0, 200);
  };
  await pool.query(
    `UPDATE entities SET ${presentes.map((k, i) => `${k} = $${i + 3}`).join(', ')} WHERE id = $1 AND organizacion_id = $2`,
    [id, organizacionId, ...presentes.map((k) => limpiar(k, body[k]))],
  );
}

export const createEntity = async (req: any, res: Response) => {
  const {
    type, client_status, document_type,
    first_name, last_name, commercial_name,
    nif_cif, gender, birth_date,
    nationality, expedition_country, legal_nature,
    address_street, address_town, address_cp,
    address_province, address_country,
    email, phone_1, phone_2, phone_3,
    phone_mobile, phone_fax, website,
    date_alta, date_baja,
    lopd, commercial_communications, center,
    photo_url,
  } = req.body;

  const userId = req.auth?.userId || 'SYSTEM';

  // El NIF/CIF es opcional (columna nullable): hay entidades reales sin el
  // (asociaciones, importaciones CSV masivas...). El formulario manual sigue
  // pidiendolo en el frontend, pero el backend solo exige el nombre.
  if (!first_name) {
    return res.status(400).json({
      success: false,
      error: 'El nombre es obligatorio.'
    });
  }

  // Normalizar fechas: empty string → null (PostgreSQL no acepta '' en columnas DATE)
  const safeBirthDate  = nullIfEmpty(birth_date);
  const safeDateAlta   = nullIfEmpty(date_alta)  || new Date().toISOString().split('T')[0];
  const safeDateBaja   = nullIfEmpty(date_baja);

  try {
    // Numero interno segun la config de "Configurar numeracion" (min/auto-fill/
    // override), igual criterio que expedientes. Si no hay config guardada usa
    // el comportamiento por defecto (proximo hueco libre desde 1).
    const masiva = req.headers['x-bulk-import'] === '1';
    const result = await conNumeroDeCliente(req.organizacionId, async (db, internalNumber) => {
      // Importación masiva: el mismo NIF escrito de otra forma (puntos, guiones,
      // minúsculas) también es el mismo cliente. Dentro del bloqueo de altas del
      // despacho: dos filas iguales a la vez tampoco se duplican.
      const nifNorm = String(nif_cif || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (masiva && nifNorm) {
        const dup = await db.query(
          `SELECT internal_number, TRIM(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')) AS nombre FROM entities
            WHERE organizacion_id = $1 AND UPPER(REGEXP_REPLACE(COALESCE(nif_cif,''), '[^A-Za-z0-9]', '', 'g')) = $2 LIMIT 1`,
          [req.organizacionId, nifNorm]);
        if (dup.rows[0]) throw Object.assign(new Error(`Ya existe el cliente nº ${dup.rows[0].internal_number ?? '?'} (${dup.rows[0].nombre}) con ese NIF/CIF: no se ha duplicado.`), { duplicado: true });
      }
      return db.query(`
      INSERT INTO entities (
        internal_number,
        type, client_status, document_type,
        first_name, last_name, commercial_name,
        nif_cif, gender, birth_date,
        nationality, expedition_country, legal_nature,
        address_street, address_town, address_cp,
        address_province, address_country,
        email, phone_1, phone_2, phone_3,
        phone_mobile, phone_fax, website,
        date_alta, date_baja,
        lopd, commercial_communications, center,
        photo_url, created_by, organizacion_id
      ) VALUES (
        $32,
        $1, $2, $3,
        $4, $5, $6,
        $7, $8, $9::date,
        $10, $11, $12,
        $13, $14, $15,
        $16, $17,
        $18, $19, $20, $21,
        $22, $23, $24,
        $25::date, $26::date,
        $27, $28, $29,
        $30, $31, $33
      ) RETURNING *`,
      [
        nullIfEmpty(type)                    || 'CLIENTE',   // $1
        nullIfEmpty(client_status)           || 'Alta',      // $2
        nullIfEmpty(document_type)           || 'DNI',       // $3
        first_name,                                          // $4
        nullIfEmpty(last_name),                              // $5
        nullIfEmpty(commercial_name),                        // $6
        nullIfEmpty(nif_cif),                                // $7
        nullIfEmpty(gender),                                 // $8
        safeBirthDate,                                       // $9  ::date
        nullIfEmpty(nationality)             || 'Española',  // $10
        nullIfEmpty(expedition_country)      || 'España',    // $11
        nullIfEmpty(legal_nature),                           // $12
        nullIfEmpty(address_street),                         // $13
        nullIfEmpty(address_town),                           // $14
        nullIfEmpty(address_cp),                             // $15
        nullIfEmpty(address_province),                       // $16
        nullIfEmpty(address_country)         || 'España',    // $17
        nullIfEmpty(email),                                  // $18
        nullIfEmpty(phone_1),                                // $19
        nullIfEmpty(phone_2),                                // $20
        nullIfEmpty(phone_3),                                // $21
        nullIfEmpty(phone_mobile),                           // $22
        nullIfEmpty(phone_fax),                              // $23
        nullIfEmpty(website),                                // $24
        safeDateAlta,                                        // $25 ::date
        safeDateBaja,                                        // $26 ::date
        nullIfEmpty(lopd)                    || 'Pendiente', // $27
        nullIfEmpty(commercial_communications) || 'No',      // $28
        nullIfEmpty(center),                                 // $29
        nullIfEmpty(photo_url),                              // $30
        userId,                                              // $31
        internalNumber,                                      // $32
        req.organizacionId,                                  // $33
      ]
    );
    });
    await guardarExtraCliente(result.rows[0].id, req.organizacionId, req.body);
    // Crear carpetas para archivos del cliente (uploads del servidor + carpeta local)
    try {
      const clientId = result.rows[0].id;
      const serverFolder = path.join(UPLOADS_ROOT, clientId);
      const localFolder  = path.join(CLIENT_FILES_ROOT, clientId);
      if (!fs.existsSync(serverFolder)) fs.mkdirSync(serverFolder, { recursive: true });
      if (!fs.existsSync(localFolder))  fs.mkdirSync(localFolder,  { recursive: true });
    } catch (err) {
      console.warn('⚠️ No se pudo crear carpeta para cliente:', err);
    }

    // Foto del DNI (subida con uploadDNI.single('dni_image') en la ruta) --
    // antes multer guardaba el archivo en disco pero nadie enlazaba la ruta
    // resultante con el cliente: la imagen se quedaba huérfana, sin
    // aparecer en ningún sitio de la app aunque el alta "funcionara".
    const dniFile = (req as any).file as { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined;
    if (dniFile) {
      try {
        const filename = await saveMiscUpload(dniFile, 'dni');
        const dniImageUrl = `/uploads/dnis/${filename}`;
        await pool.query(`UPDATE entities SET dni_image_url = $1 WHERE id = $2`, [dniImageUrl, result.rows[0].id]);
        result.rows[0].dni_image_url = dniImageUrl;
      } catch (err) {
        console.warn('⚠️ No se pudo enlazar la imagen del DNI al cliente:', err);
      }
    }

    // Registrar actividad (fire-and-forget, no bloquea la respuesta).
    // Las altas de una importacion CSV masiva no se registran una a una aqui
    // -- el lote ya deja su propia entrada consolidada de "Alta masiva" en
    // createEntityImportBatch/updateEntityImportBatch, para no inundar la
    // trazabilidad con cientos de filas individuales.
    if (req.headers['x-bulk-import'] !== '1') {
      const entityName = `${first_name} ${last_name || ''}`.trim() + ` (${nif_cif || 'sin NIF'})`;
      logActivityForReq(req, 'Nuevo cliente creado', 'CLIENT', result.rows[0].id, entityName);
      // Correo de confirmación al cliente -- solo en altas "de verdad", nunca
      // en una importación CSV masiva (sería spam a clientes históricos).
      // Fire-and-forget: si falla o no hay cuenta configurada, no afecta al alta.
      if ((nullIfEmpty(type) || 'CLIENTE') === 'CLIENTE') {
        void sendClientWelcomeEmail(req.organizacionId, { email, first_name, last_name, idioma: req.body?.idioma });
        emitirConCliente(req.organizacionId, 'cliente.creado', {}, { clienteId: result.rows[0].id }, req.auth?.userId);
      }
    }

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    if (error?.duplicado) return res.status(409).json({ success: false, error: error.message, code: 'DUPLICADO' });
    console.error('❌ createEntity:', pgErr(error));
    if (error.code === '23505') {
      return res.status(409).json({ success: false, error: 'Este NIF/CIF ya está registrado.' });
    }
    const status = error?.code === '22P02' ? 400 : 500;
    res.status(status).json({ success: false, error: friendlyEntityError(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// PUT /api/entities/:id
// ─────────────────────────────────────────────────────────────
export const updateEntity = async (req: any, res: Response) => {
  const { id } = req.params;
  const {
    type, client_status, document_type,
    first_name, last_name, commercial_name,
    nif_cif, gender, birth_date,
    nationality, expedition_country, legal_nature,
    address_street, address_town, address_cp,
    address_province, address_country,
    email, phone_1, phone_2, phone_3,
    phone_mobile, phone_fax, website,
    date_alta, date_baja,
    lopd, commercial_communications, center,
    photo_url,
  } = req.body;

  const { expectedUpdatedAt } = req.body;
  const safeBirthDate = nullIfEmpty(birth_date);
  const safeDateAlta  = nullIfEmpty(date_alta);
  const safeDateBaja  = nullIfEmpty(date_baja);

  try {
    // Aviso de choque: el frontend manda expectedUpdatedAt (el updated_at que
    // tenía en pantalla). La comprobación va en el propio UPDATE (atómica: sin
    // carrera entre leer y escribir). Si no casa, otra persona guardó mientras
    // tanto: 409 con el cliente actual y quién lo cambió, para que la pantalla
    // ofrezca juntar los cambios en vez de pisarlos. Sin expectedUpdatedAt, como antes.
    const esperado = expectedUpdatedAt ? new Date(expectedUpdatedAt) : null;
    const esperadoIso = esperado && !Number.isNaN(esperado.getTime()) ? esperado.toISOString() : null;

    const result = await pool.query(`
      UPDATE entities SET
        type                     = $1,
        client_status            = $2,
        document_type            = $3,
        first_name               = $4,
        last_name                = $5,
        commercial_name          = $6,
        nif_cif                  = $7,
        gender                   = $8,
        birth_date               = $9::date,
        nationality              = $10,
        expedition_country       = $11,
        legal_nature             = $12,
        address_street           = $13,
        address_town             = $14,
        address_cp               = $15,
        address_province         = $16,
        address_country          = $17,
        email                    = $18,
        phone_1                  = $19,
        phone_2                  = $20,
        phone_3                  = $21,
        phone_mobile             = $22,
        phone_fax                = $23,
        website                  = $24,
        date_alta                = $25::date,
        date_baja                = $26::date,
        lopd                     = $27,
        commercial_communications = $28,
        center                   = $29,
        photo_url                = $30
      WHERE id = $31 AND organizacion_id = $32
        AND ($33::timestamptz IS NULL OR date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $33::timestamptz))
      RETURNING *`,
      [
        nullIfEmpty(type)                    || 'CLIENTE',
        nullIfEmpty(client_status)           || 'Alta',
        nullIfEmpty(document_type)           || 'DNI',
        first_name,
        nullIfEmpty(last_name),
        nullIfEmpty(commercial_name),
        nullIfEmpty(nif_cif),
        nullIfEmpty(gender),
        safeBirthDate,
        nullIfEmpty(nationality)             || 'Española',
        nullIfEmpty(expedition_country)      || 'España',
        nullIfEmpty(legal_nature),
        nullIfEmpty(address_street),
        nullIfEmpty(address_town),
        nullIfEmpty(address_cp),
        nullIfEmpty(address_province),
        nullIfEmpty(address_country)         || 'España',
        nullIfEmpty(email),
        nullIfEmpty(phone_1),
        nullIfEmpty(phone_2),
        nullIfEmpty(phone_3),
        nullIfEmpty(phone_mobile),
        nullIfEmpty(phone_fax),
        nullIfEmpty(website),
        safeDateAlta,
        safeDateBaja,
        nullIfEmpty(lopd)                    || 'Pendiente',
        nullIfEmpty(commercial_communications) || 'No',
        nullIfEmpty(center),
        nullIfEmpty(photo_url),
        id,
        req.organizacionId,
        esperadoIso,
      ]
    );
    if (result.rows.length === 0) {
      const actual = await pool.query(`SELECT * FROM entities WHERE id = $1 AND organizacion_id = $2`, [id, req.organizacionId]);
      if (!actual.rows.length) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
      const quien = await pool.query(
        `SELECT user_name FROM activity_log WHERE entity_id = $1 AND entity_type = 'CLIENT' ORDER BY created_at DESC LIMIT 1`, [String(id)],
      ).catch(() => ({ rows: [] as any[] }));
      return res.status(409).json({
        success: false,
        conflict: true,
        current: actual.rows[0],
        quien: quien.rows[0]?.user_name || null,
        cuando: actual.rows[0].updated_at,
        error: 'Otra persona ha cambiado este cliente mientras lo editabas.',
      });
    }
    await guardarExtraCliente(id, req.organizacionId, req.body);
    const updatedRow = { ...result.rows[0] };
    for (const k of EXTRA_CLIENTE) if (k in (req.body || {})) (updatedRow as any)[k] = req.body[k] || null;
    const updatedName = updatedRow.commercial_name
      || [updatedRow.first_name, updatedRow.last_name].filter(Boolean).join(' ')
      || id;
    logActivityForReq(req, 'Datos del cliente actualizados', 'CLIENT', id, updatedName);
    res.json({ success: true, data: updatedRow });
  } catch (error: any) {
    console.error('❌ updateEntity:', pgErr(error));
    if (error.code === '23505') {
      return res.status(409).json({ success: false, error: 'Este NIF/CIF ya está registrado.' });
    }
    const status = error?.code === '22P02' ? 400 : 500;
    res.status(status).json({ success: false, error: friendlyEntityError(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// PATCH /api/entities/:id  — actualización parcial de campos
// ─────────────────────────────────────────────────────────────
export const patchEntity = async (req: any, res: Response) => {
  const { id } = req.params;
  const ALLOWED = [
    'client_status', 'date_baja', 'date_alta',
    'lopd', 'center', 'commercial_communications',
    'type', 'commercial_name', 'website', 'color',
  ];
  const entries = Object.entries(req.body).filter(([k]) => ALLOWED.includes(k));
  if (entries.length === 0) {
    return res.status(400).json({ success: false, error: 'Sin campos válidos para actualizar' });
  }
  const sets   = entries.map(([k], i) => `${k} = $${i + 1}`).join(', ');
  const values = entries.map(([, v]) => (v === '' ? null : v));
  try {
    const result = await pool.query(
      `UPDATE entities SET ${sets}, updated_at = NOW() WHERE id = $${entries.length + 1} AND organizacion_id = $${entries.length + 2} RETURNING *`,
      [...values, id, req.organizacionId]
    );
    if (result.rows.length === 0)
      return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
    const updated = result.rows[0];
    const clientName = updated.commercial_name || [updated.first_name, updated.last_name].filter(Boolean).join(' ');
    const changedFields = entries.map(([k]) => k).join(', ');
    logActivityForReq(req, `Cliente actualizado (${changedFields})`, 'CLIENT', id, clientName);
    res.json({ success: true, data: updated });
  } catch (error: any) {
    console.error('❌ patchEntity:', pgErr(error));
    res.status(500).json({ success: false, error: pgErr(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// DELETE /api/entities/:id
// ─────────────────────────────────────────────────────────────
export const deleteEntity = async (req: any, res: Response) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `DELETE FROM entities WHERE id = $1 AND organizacion_id = $2 RETURNING id, first_name, last_name, commercial_name`,
      [id, req.organizacionId]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
    }
    const deleted = result.rows[0];
    const clientName = deleted.commercial_name || [deleted.first_name, deleted.last_name].filter(Boolean).join(' ');
    logActivityForReq(req, 'Cliente eliminado', 'CLIENT', id, clientName);
    res.json({ success: true, message: 'Cliente eliminado correctamente' });
  } catch (error: any) {
    console.error('❌ deleteEntity:', pgErr(error));
    res.status(500).json({ success: false, error: pgErr(error) });
  }
};

// ─────────────────────────────────────────────────────────────
// Importacion masiva de clientes por CSV — lotes de importacion
// (mismo patron que expediente_import_batches/items en expedientesController.ts)
// ─────────────────────────────────────────────────────────────

function clampImportStatus(status: any): string {
  const value = String(status || '').toLowerCase();
  const allowed = new Set(['uploaded', 'configuring', 'reviewing', 'processing', 'completed', 'failed']);
  return allowed.has(value) ? value : 'uploaded';
}

function normalizeCount(value: any): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

export const getEntityImportHistory = async (req: any, res: Response) => {
  try {
    const limit = Math.min(parseInt(req.query.limit as string, 10) || 50, 200);
    const r = await pool.query(
      `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count,
              notes, created_at, updated_at, user_id, user_name
       FROM entity_import_batches
       WHERE organizacion_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [req.organizacionId, limit]
    );
    res.json({ success: true, data: r.rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

export const getEntityImportBatchDetail = async (req: any, res: Response) => {
  try {
    const [batchResult, itemsResult] = await Promise.all([
      pool.query(
        `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count,
                notes, created_at, updated_at, user_id, user_name
         FROM entity_import_batches
         WHERE id = $1 AND organizacion_id = $2`,
        [req.params.id, req.organizacionId]
      ),
      pool.query(
        `SELECT id, row_number, reference, status, error_message, payload, created_entity_id,
                created_at, updated_at
         FROM entity_import_items
         WHERE batch_id = $1
         ORDER BY row_number ASC NULLS LAST, created_at ASC`,
        [req.params.id]
      ),
    ]);

    if (!batchResult.rows.length) {
      return res.status(404).json({ success: false, error: 'Lote de importacion no encontrado' });
    }

    res.json({ success: true, data: { ...batchResult.rows[0], items: itemsResult.rows } });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

export const createEntityImportBatch = async (req: any, res: Response) => {
  const client = await pool.connect();

  try {
    const fileName = String(req.body?.file_name || '').trim();
    if (!fileName) {
      client.release();
      return res.status(400).json({ success: false, error: 'file_name es obligatorio' });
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
      `INSERT INTO entity_import_batches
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
      const createdEntityId = typeof rawItem?.created_entity_id === 'string'
        ? rawItem.created_entity_id
        : null;

      await client.query(
        `INSERT INTO entity_import_items
           (batch_id, row_number, reference, status, error_message, payload, created_entity_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [batch.id, rowNumber, reference, itemStatus, errorMessage, payload, createdEntityId]
      );
    }

    await client.query('COMMIT');

    logActivityForReq(req, `Alta masiva iniciada: ${fileName} (${totalCount} fila${totalCount === 1 ? '' : 's'})`, 'CLIENT_IMPORT', batch.id, fileName, 'UPLOAD');

    res.status(201).json({ success: true, data: batch });
  } catch (e: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: pgErr(e) });
  } finally {
    client.release();
  }
};

export const updateEntityImportBatch = async (req: any, res: Response) => {
  const client = await pool.connect();
  try {
    const status = req.body?.status != null ? clampImportStatus(req.body.status) : null;
    const notes = req.body?.notes != null
      ? (typeof req.body.notes === 'string' ? req.body.notes.trim() || null : null)
      : undefined;
    const totalCount = req.body?.total_count != null ? normalizeCount(req.body.total_count) : undefined;
    const completedCount = req.body?.completed_count != null ? normalizeCount(req.body.completed_count) : undefined;
    const errorCount = req.body?.error_count != null ? normalizeCount(req.body.error_count) : undefined;
    const pendingCount = req.body?.pending_count != null ? normalizeCount(req.body.pending_count) : undefined;
    const items = Array.isArray(req.body?.items) ? req.body.items : null;

    await client.query('BEGIN');

    const current = await client.query(
      `SELECT id, file_name, status, total_count, completed_count, error_count, pending_count, notes
       FROM entity_import_batches
       WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, req.organizacionId]
    );

    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Lote de importacion no encontrado' });
    }

    const prev = current.rows[0];
    const nextTotal = totalCount ?? prev.total_count ?? 0;
    const nextCompleted = completedCount ?? prev.completed_count ?? 0;
    const nextErrors = errorCount ?? prev.error_count ?? 0;
    const nextPending = pendingCount ?? Math.max(nextTotal - nextCompleted - nextErrors, 0);

    const r = await client.query(
      `UPDATE entity_import_batches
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

    // Si se mandan items (resultado fila a fila del import), sustituimos los
    // que ya hubiera para este lote -- permite reintentar y volver a guardar.
    if (items) {
      await client.query(`DELETE FROM entity_import_items WHERE batch_id = $1`, [batch.id]);
      for (const rawItem of items) {
        const rowNumber = rawItem?.row_number != null ? normalizeCount(rawItem.row_number) : null;
        const reference = typeof rawItem?.reference === 'string' ? rawItem.reference.trim() || null : null;
        const rawStatus = String(rawItem?.status || '').toLowerCase();
        const itemStatus = rawStatus === 'completed' || rawStatus === 'failed' || rawStatus === 'processing'
          ? rawStatus
          : 'uploaded';
        const errorMessage = typeof rawItem?.error_message === 'string' ? rawItem.error_message.trim() || null : null;
        const payload = rawItem?.payload ?? null;
        const createdEntityId = typeof rawItem?.created_entity_id === 'string' ? rawItem.created_entity_id : null;

        await client.query(
          `INSERT INTO entity_import_items
             (batch_id, row_number, reference, status, error_message, payload, created_entity_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [batch.id, rowNumber, reference, itemStatus, errorMessage, payload, createdEntityId]
        );
      }
    }

    await client.query('COMMIT');

    logActivityForReq(
      req,
      `Alta masiva: ${batch.completed_count} cliente${batch.completed_count === 1 ? '' : 's'} creado${batch.completed_count === 1 ? '' : 's'}` +
        (batch.error_count > 0 ? `, ${batch.error_count} con error` : '') +
        ` — ${batch.file_name}`,
      'CLIENT_IMPORT',
      batch.id,
      batch.file_name,
      batch.status === 'failed' ? 'ACTION' : 'UPLOAD'
    );

    res.json({ success: true, data: batch });
  } catch (e: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: pgErr(e) });
  } finally {
    client.release();
  }
};

// ── POST /api/entities/imports/:id/undo ── deshacer un lote: borra los
// clientes que se llegaron a crear en esa importacion ─────────────────────
export const undoEntityImportBatch = async (req: any, res: Response) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const batchRes = await client.query(
      `SELECT id, file_name FROM entity_import_batches WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, req.organizacionId]
    );
    if (!batchRes.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Lote de importacion no encontrado' });
    }

    const itemsRes = await client.query(
      `SELECT id, created_entity_id FROM entity_import_items
       WHERE batch_id = $1 AND status = 'completed' AND created_entity_id IS NOT NULL`,
      [req.params.id]
    );

    const entityIds = itemsRes.rows.map((r: any) => r.created_entity_id);
    let deletedCount = 0;
    if (entityIds.length > 0) {
      // La FK entity_import_items.created_entity_id tiene ON DELETE SET NULL,
      // asi que al borrar las entidades el item deja constancia (sin violar
      // el CHECK de status, que no admite un valor tipo "undone").
      const del = await client.query(
        `DELETE FROM entities WHERE id = ANY($1::uuid[]) RETURNING id`,
        [entityIds]
      );
      deletedCount = del.rowCount || 0;
    }

    const batch = batchRes.rows[0];
    await client.query(
      `UPDATE entity_import_batches
       SET notes = COALESCE(notes || ' | ', '') || $2, updated_at = NOW()
       WHERE id = $1`,
      [req.params.id, `Deshecha: se eliminaron ${deletedCount} clientes creados por este lote.`]
    );

    await client.query('COMMIT');

    logActivityForReq(req, `Importacion CSV deshecha: ${batch.file_name} (${deletedCount} clientes eliminados)`, 'CLIENT_IMPORT', batch.id, batch.file_name, 'ACTION');

    res.json({ success: true, data: { deletedCount } });
  } catch (e: any) {
    await client.query('ROLLBACK');
    res.status(500).json({ success: false, error: pgErr(e) });
  } finally {
    client.release();
  }
};
