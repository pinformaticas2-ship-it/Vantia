import { Response } from 'express';
import pool from '../config/database';
import { logActivityForReq } from './activityController';
import { normalizarNombre } from './directorioUsoController';

const pgErr = (e: any) => `${e?.message || String(e)}${e?.code ? ' | code: ' + e.code : ''}`;

// Directorio / Base de datos del despacho. Una sola tabla
// (directorio_profesionales) para todas las fichas que no dependen de un
// expediente, como las «Bases de Datos» de MN Program (03/12/2026): además de
// procuradores, abogados y partes contrarias, trabajadores, contactos,
// proveedores, financiadores, personas de contacto, juzgados, poderes,
// coligantes, colaboradores, organismos y notarías. Lo propio de cada tipo
// va en «extra» (JSONB). Borrar manda a la papelera (deleted_at).
export const TIPOS_DIRECTORIO = [
  'PROCURADOR', 'ABOGADO', 'CONTRARIO', 'TRABAJADOR', 'CONTACTO', 'PROVEEDOR', 'FINANCIADOR',
  'PERSONA_CONTACTO', 'JUZGADO', 'PODER', 'COLIGANTE', 'COLABORADOR', 'ORGANISMO', 'NOTARIA',
] as const;
type TipoDirectorio = typeof TIPOS_DIRECTORIO[number];

function normalizeTipo(raw: any): TipoDirectorio | null {
  const value = String(raw || '').trim().toUpperCase() as TipoDirectorio;
  return (TIPOS_DIRECTORIO as readonly string[]).includes(value) ? value : null;
}
const ERROR_TIPO = 'Tipo de ficha no válido.';

function nullIfEmpty(v: any): string | null {
  const value = String(v ?? '').trim();
  return value ? value : null;
}

const LABELS: Record<TipoDirectorio, string> = {
  PROCURADOR: 'Procurador', ABOGADO: 'Abogado', CONTRARIO: 'Parte contraria', TRABAJADOR: 'Trabajador', CONTACTO: 'Contacto',
  PROVEEDOR: 'Proveedor', FINANCIADOR: 'Financiador', PERSONA_CONTACTO: 'Persona de contacto', JUZGADO: 'Juzgado', PODER: 'Poder',
  COLIGANTE: 'Coligante', COLABORADOR: 'Colaborador', ORGANISMO: 'Organismo', NOTARIA: 'Notaría',
};
const etiqueta = (tipo: string) => LABELS[tipo as TipoDirectorio] || tipo;

// Columnas de texto editables (las que no aplican a un tipo quedan en NULL).
export const TEXT_FIELDS = [
  'last_name', 'colegio', 'num_colegiado', 'despacho', 'nif_cif',
  'email', 'website',
  'address_street', 'address_cp', 'address_town', 'address_province', 'address_country',
  'phone_1', 'phone_2', 'phone_3', 'mobile', 'fax',
  'notes',
  'cuenta_consignaciones', 'codigo_repre', 'especialidad',
] as const;
type CampoTexto = typeof TEXT_FIELDS[number];
// Límite de cada columna (las VARCHAR de la tabla): se recorta en vez de fallar al importar.
const MAX: Partial<Record<CampoTexto | 'first_name', number>> = {
  first_name: 150, last_name: 150, colegio: 200, num_colegiado: 50, despacho: 200, nif_cif: 20, email: 200, website: 200,
  address_street: 300, address_cp: 10, address_town: 150, address_province: 100, address_country: 100,
  phone_1: 50, phone_2: 50, phone_3: 50, mobile: 50, fax: 50, cuenta_consignaciones: 50, codigo_repre: 50, especialidad: 150,
};
const recortar = (campo: CampoTexto | 'first_name', v: string | null) => (v && MAX[campo] ? v.slice(0, MAX[campo]) : v);

function readTextFields(body: any): Record<CampoTexto, string | null> {
  const out = {} as Record<CampoTexto, string | null>;
  for (const f of TEXT_FIELDS) out[f] = recortar(f, nullIfEmpty(body?.[f]));
  return out;
}

/** Datos propios del tipo (notario, fecha del poder, partido judicial…): solo texto, acotado. */
function readExtra(raw: any): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw).slice(0, 30)) {
    if (!/^[a-z_][a-z0-9_]{0,40}$/i.test(k)) continue;
    const s = String(v ?? '').trim().slice(0, 1000);
    if (s) out[k] = s;
  }
  return out;
}

export const getProfesionales = async (req: any, res: Response) => {
  const tipo = normalizeTipo(req.query.tipo);
  if (!tipo) return res.status(400).json({ success: false, error: ERROR_TIPO });

  const q = String(req.query.q || '').trim();

  try {
    const conds = ['tipo = $1', 'organizacion_id = $2', 'deleted_at IS NULL'];
    const vals: any[] = [tipo, req.organizacionId];
    if (q) {
      vals.push(`%${q}%`);
      const nTxt = vals.length;
      // Teléfonos: se comparan solo las cifras («600 12 34» encuentra «600123456»)
      const cifras = q.replace(/\D/g, '');
      vals.push(cifras.length >= 3 ? `%${cifras}%` : null);
      const nTel = vals.length;
      const tel = (c: string) => `regexp_replace(COALESCE(${c}, ''), '\\D', '', 'g') ILIKE $${nTel}`;
      conds.push(`(
        unaccent(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) ILIKE unaccent($${nTxt})
        OR unaccent(COALESCE(despacho, '')) ILIKE unaccent($${nTxt})
        OR unaccent(COALESCE(colegio, '')) ILIKE unaccent($${nTxt})
        OR unaccent(COALESCE(address_town, '')) ILIKE unaccent($${nTxt})
        OR COALESCE(num_colegiado, '') ILIKE $${nTxt}
        OR COALESCE(nif_cif, '') ILIKE $${nTxt}
        OR COALESCE(email, '') ILIKE $${nTxt}
        OR ($${nTel}::text IS NOT NULL AND (${tel('phone_1')} OR ${tel('phone_2')} OR ${tel('phone_3')} OR ${tel('mobile')}))
      )`);
    }

    const { rows } = await pool.query(
      `SELECT * FROM directorio_profesionales WHERE ${conds.join(' AND ')}
       ORDER BY first_name ASC, last_name ASC`,
      vals
    );
    res.json({ success: true, data: rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

export const getProfesionalById = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(`SELECT * FROM directorio_profesionales WHERE id = $1 AND organizacion_id = $2`, [req.params.id, req.organizacionId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'No encontrado' });
    res.json({ success: true, data: rows[0] });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

function normalizeEstado(raw: any): string {
  return String(raw || '').trim() === 'Baja' ? 'Baja' : 'Alta';
}

export const createProfesional = async (req: any, res: Response) => {
  const tipo = normalizeTipo(req.body?.tipo);
  const firstName = recortar('first_name', nullIfEmpty(req.body?.first_name));
  if (!tipo) return res.status(400).json({ success: false, error: ERROR_TIPO });
  if (!firstName) return res.status(400).json({ success: false, error: 'El nombre es obligatorio' });

  const userId = req.auth?.userId || 'SYSTEM';
  const fields = readTextFields(req.body);
  fields.address_country = fields.address_country || 'España';
  const turnoOficio = req.body?.turno_oficio === true || req.body?.turno_oficio === 'true';
  const estado = normalizeEstado(req.body?.estado);

  const cols = ['tipo', 'first_name', 'created_by', 'turno_oficio', 'estado', 'organizacion_id', 'extra', 'origen', ...TEXT_FIELDS];
  const vals: any[] = [tipo, firstName, userId, turnoOficio, estado, req.organizacionId, JSON.stringify(readExtra(req.body?.extra)), 'manual',
    ...TEXT_FIELDS.map(f => fields[f])];
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(',');

  // evitarDuplicado: alta rápida desde «nombres sin ficha». Si dos personas
  // pulsan a la vez, el candado hace que la segunda encuentre la ficha de la
  // primera en vez de crear otra igual.
  const evitarDuplicado = req.body?.evitarDuplicado === true;
  const cx = await pool.connect();
  try {
    await cx.query('BEGIN');
    if (evitarDuplicado) {
      const clave = normalizarNombre(`${firstName} ${fields.last_name || ''}`);
      await cx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`directorio:${req.organizacionId}:${tipo}:${clave}`]);
      const { rows: ya } = await cx.query(
        `SELECT * FROM directorio_profesionales WHERE organizacion_id = $1 AND tipo = $2 AND deleted_at IS NULL`, [req.organizacionId, tipo]);
      const igual = ya.find((r: any) => normalizarNombre(`${r.first_name || ''} ${r.last_name || ''}`) === clave);
      if (igual) {
        await cx.query('ROLLBACK');
        return res.status(409).json({ success: false, duplicado: true, data: igual, error: 'Ya hay una ficha con ese nombre' });
      }
    }
    const { rows } = await cx.query(
      `INSERT INTO directorio_profesionales (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      vals
    );
    await cx.query('COMMIT');
    const p = rows[0];
    logActivityForReq(req, `${etiqueta(tipo)} creado: ${p.first_name} ${p.last_name || ''}`.trim(), 'DIRECTORIO', p.id, undefined, 'CREATE');
    res.status(201).json({ success: true, data: p });
  } catch (e: any) {
    await cx.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: pgErr(e) });
  } finally {
    cx.release();
  }
};

export const updateProfesional = async (req: any, res: Response) => {
  const firstName = recortar('first_name', nullIfEmpty(req.body?.first_name));
  if (!firstName) return res.status(400).json({ success: false, error: 'El nombre es obligatorio' });

  const fields = readTextFields(req.body);
  fields.address_country = fields.address_country || 'España';
  const turnoOficio = req.body?.turno_oficio === true || req.body?.turno_oficio === 'true';
  const estado = normalizeEstado(req.body?.estado);

  const setCols = ['first_name', 'turno_oficio', 'estado', ...TEXT_FIELDS];
  const vals: any[] = [firstName, turnoOficio, estado, ...TEXT_FIELDS.map(f => fields[f])];
  // «extra» solo se toca si viene (los formularios antiguos no lo mandan).
  if (req.body && 'extra' in req.body) { setCols.push('extra'); vals.push(JSON.stringify(readExtra(req.body.extra))); }
  const setClause = setCols.map((c, i) => `${c} = $${i + 1}`).join(', ');

  // Aviso de choque (varias personas a la vez): el formulario manda el
  // updated_at con el que abrió la ficha. Si ya no coincide, otra persona
  // guardó mientras tanto y no se pisa en silencio: 409 con la ficha actual
  // y quién la cambió, para que la pantalla ofrezca juntar o elegir.
  // La comprobación va en el mismo UPDATE (atómica: sin carrera entre leer y escribir).
  // «forzar» = el usuario ya vio el aviso y eligió guardar lo suyo.
  const esperado = req.body?.expectedUpdatedAt ? new Date(req.body.expectedUpdatedAt) : null;
  const comprobar = esperado && !Number.isNaN(esperado.getTime()) && req.body?.forzar !== true;
  const params = [...vals, req.params.id, req.organizacionId];
  let condicion = '';
  if (comprobar) {
    params.push(esperado!.toISOString());
    condicion = ` AND date_trunc('milliseconds', updated_at) = date_trunc('milliseconds', $${params.length}::timestamptz)`;
  }

  try {
    const { rows } = await pool.query(
      `UPDATE directorio_profesionales SET ${setClause}, updated_at = NOW()
       WHERE id = $${setCols.length + 1} AND organizacion_id = $${setCols.length + 2} AND deleted_at IS NULL${condicion}
       RETURNING *`,
      params
    );
    if (!rows.length) {
      const { rows: act } = await pool.query(
        `SELECT * FROM directorio_profesionales WHERE id = $1 AND organizacion_id = $2`, [req.params.id, req.organizacionId]);
      if (!act.length) return res.status(404).json({ success: false, error: 'No encontrado' });
      const actual = act[0];
      // Quién hizo el último cambio (o quién la mandó a la papelera)
      const { rows: log } = await pool.query(
        `SELECT user_name, created_at FROM activity_log
          WHERE entity_id = $1 AND entity_type = 'DIRECTORIO' ORDER BY created_at DESC LIMIT 1`,
        [String(req.params.id)],
      ).catch(() => ({ rows: [] as any[] }));
      const enPapelera = !!actual.deleted_at;
      return res.status(409).json({
        success: false,
        conflict: true,
        papelera: enPapelera,
        current: actual,
        quien: log[0]?.user_name || null,
        cuando: enPapelera ? actual.deleted_at : actual.updated_at,
        error: enPapelera
          ? 'Otra persona ha mandado esta ficha a la papelera mientras la editabas.'
          : 'Otra persona ha cambiado esta ficha mientras la editabas.',
      });
    }
    const p = rows[0];
    logActivityForReq(req, `${etiqueta(p.tipo)} actualizado: ${p.first_name} ${p.last_name || ''}`.trim(), 'DIRECTORIO', p.id, undefined, 'UPDATE');
    res.json({ success: true, data: p });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

/** Borrar = a la papelera (se puede recuperar). */
export const deleteProfesional = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `UPDATE directorio_profesionales SET deleted_at = NOW(), deleted_by = $3
        WHERE id = $1 AND organizacion_id = $2 AND deleted_at IS NULL RETURNING *`,
      [req.params.id, req.organizacionId, req.auth?.userId || null],
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'No encontrado' });
    const p = rows[0];
    logActivityForReq(req, `${etiqueta(p.tipo)} a la papelera: ${p.first_name} ${p.last_name || ''}`.trim(), 'DIRECTORIO', p.id, undefined, 'DELETE');
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

// ── Base de datos: árbol, buscador, papelera e importación ─────────────────

// GET /api/directorio/resumen → cuántas fichas hay de cada tipo (para el árbol).
export const resumenBaseDatos = async (req: any, res: Response) => {
  try {
    const [porTipo, clientes, papelera] = await Promise.all([
      pool.query(`SELECT tipo, COUNT(*)::int AS n FROM directorio_profesionales WHERE organizacion_id = $1 AND deleted_at IS NULL GROUP BY tipo`, [req.organizacionId]),
      pool.query(`SELECT COUNT(*)::int AS n FROM entities WHERE organizacion_id = $1`, [req.organizacionId]),
      pool.query(`SELECT COUNT(*)::int AS n FROM directorio_profesionales WHERE organizacion_id = $1 AND deleted_at IS NOT NULL`, [req.organizacionId]),
    ]);
    const tipos: Record<string, number> = Object.fromEntries(TIPOS_DIRECTORIO.map((t) => [t, 0]));
    for (const r of porTipo.rows) tipos[r.tipo] = r.n;
    res.json({ success: true, data: { tipos, clientes: clientes.rows[0]?.n || 0, papelera: papelera.rows[0]?.n || 0 } });
  } catch (e: any) { res.status(500).json({ success: false, error: pgErr(e) }); }
};

// GET /api/directorio/buscar?q= → «Buscar ficha»: en todos los tipos y en clientes.
export const buscarFicha = async (req: any, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ success: true, data: [] });
  const like = `%${q}%`;
  try {
    const [fichas, clientes] = await Promise.all([
      pool.query(
        `SELECT id, tipo, first_name, last_name, nif_cif, email, phone_1, address_town
           FROM directorio_profesionales
          WHERE organizacion_id = $1 AND deleted_at IS NULL
            AND (unaccent(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'')) ILIKE unaccent($2)
                 OR COALESCE(nif_cif,'') ILIKE $2 OR COALESCE(email,'') ILIKE $2 OR COALESCE(phone_1,'') ILIKE $2
                 OR unaccent(COALESCE(despacho,'')) ILIKE unaccent($2))
          ORDER BY first_name LIMIT 60`, [req.organizacionId, like]),
      pool.query(
        `SELECT id, first_name, last_name, commercial_name, nif_cif, email, phone_1, address_town
           FROM entities
          WHERE organizacion_id = $1
            AND (unaccent(COALESCE(first_name,'') || ' ' || COALESCE(last_name,'') || ' ' || COALESCE(commercial_name,'')) ILIKE unaccent($2)
                 OR COALESCE(nif_cif,'') ILIKE $2 OR COALESCE(email,'') ILIKE $2 OR COALESCE(phone_1,'') ILIKE $2)
          ORDER BY first_name LIMIT 30`, [req.organizacionId, like]).catch(() => ({ rows: [] as any[] })),
    ]);
    res.json({
      success: true,
      data: [
        ...clientes.rows.map((c: any) => ({ ...c, tipo: 'CLIENTE', first_name: c.commercial_name || c.first_name, last_name: c.commercial_name ? null : c.last_name })),
        ...fichas.rows,
      ],
    });
  } catch (e: any) { res.status(500).json({ success: false, error: pgErr(e) }); }
};

// GET /api/directorio/papelera
export const listarPapelera = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, tipo, first_name, last_name, nif_cif, deleted_at FROM directorio_profesionales
        WHERE organizacion_id = $1 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 500`, [req.organizacionId]);
    res.json({ success: true, data: rows });
  } catch (e: any) { res.status(500).json({ success: false, error: pgErr(e) }); }
};

// POST /api/directorio/:id/restaurar
export const restaurarFicha = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `UPDATE directorio_profesionales SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW()
        WHERE id = $1 AND organizacion_id = $2 AND deleted_at IS NOT NULL RETURNING *`, [req.params.id, req.organizacionId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'No encontrado' });
    logActivityForReq(req, `${etiqueta(rows[0].tipo)} recuperado de la papelera: ${rows[0].first_name} ${rows[0].last_name || ''}`.trim(), 'DIRECTORIO', rows[0].id, undefined, 'UPDATE');
    res.json({ success: true, data: rows[0] });
  } catch (e: any) { res.status(500).json({ success: false, error: pgErr(e) }); }
};

// DELETE /api/directorio/:id/definitivo → borrar del todo (solo desde la papelera).
export const borrarDefinitivo = async (req: any, res: Response) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM directorio_profesionales WHERE id = $1 AND organizacion_id = $2 AND deleted_at IS NOT NULL RETURNING tipo, first_name, last_name, id`,
      [req.params.id, req.organizacionId]);
    if (!rows.length) return res.status(404).json({ success: false, error: 'Solo se puede borrar del todo lo que está en la papelera.' });
    logActivityForReq(req, `${etiqueta(rows[0].tipo)} borrado definitivamente: ${rows[0].first_name} ${rows[0].last_name || ''}`.trim(), 'DIRECTORIO', rows[0].id, undefined, 'DELETE');
    res.json({ success: true });
  } catch (e: any) { res.status(500).json({ success: false, error: pgErr(e) }); }
};

const MAX_FILAS_IMPORTACION = 10_000;
const clave = (s: string | null | undefined) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * POST /api/directorio/importar { filas: [{ tipo, first_name, ...campos, extra }], duplicados: 'omitir' | 'completar' }
 *
 * Importa fichas (desde Excel). No duplica: una fila es la misma ficha si es
 * del mismo tipo y coincide el NIF/CIF o, sin NIF, el nombre completo (sin
 * tildes ni mayúsculas), también dentro del propio archivo. Con «completar»,
 * las que ya existían se completan con los datos que les falten (nunca se
 * pisa lo que ya tenían). Todo en una transacción: o entra el archivo entero o nada.
 */
export const importarFichas = async (req: any, res: Response) => {
  const filas: any[] = Array.isArray(req.body?.filas) ? req.body.filas : [];
  const completar = req.body?.duplicados === 'completar';
  if (!filas.length) return res.status(400).json({ success: false, error: 'No hay filas que importar.' });
  if (filas.length > MAX_FILAS_IMPORTACION) return res.status(400).json({ success: false, error: `Como mucho ${MAX_FILAS_IMPORTACION} filas por importación.` });

  const org = req.organizacionId;
  const userId = req.auth?.userId || 'SYSTEM';
  const errores: { fila: number; error: string }[] = [];
  const cliente = await pool.connect();
  try {
    await cliente.query('BEGIN');
    // Un despacho importando a la vez desde dos sitios no duplica: se hace de uno en uno.
    await cliente.query(`SELECT pg_advisory_xact_lock(hashtext('directorio-importar:' || $1))`, [org]);
    const { rows: existentes } = await cliente.query(
      `SELECT id, tipo, first_name, last_name, nif_cif FROM directorio_profesionales WHERE organizacion_id = $1 AND deleted_at IS NULL`, [org]);
    const porNif = new Map<string, string>();
    const porNombre = new Map<string, string>();
    const registrar = (tipo: string, id: string, nombre: string, nif: string | null) => {
      if (nif) porNif.set(`${tipo}|${clave(nif)}`, id);
      porNombre.set(`${tipo}|${clave(nombre)}`, id);
    };
    for (const e of existentes) registrar(e.tipo, e.id, `${e.first_name || ''} ${e.last_name || ''}`, e.nif_cif);

    let creadas = 0, completadas = 0, omitidas = 0;
    const porTipo: Record<string, number> = {};
    for (let i = 0; i < filas.length; i++) {
      const f = filas[i] || {};
      const tipo = normalizeTipo(f.tipo);
      const nombre = recortar('first_name', nullIfEmpty(f.first_name));
      if (!tipo) { errores.push({ fila: i + 1, error: ERROR_TIPO }); continue; }
      if (!nombre) { errores.push({ fila: i + 1, error: 'Sin nombre' }); continue; }
      const campos = readTextFields(f);
      const extra = readExtra(f.extra);
      const completo = `${nombre} ${campos.last_name || ''}`;
      const ya = (campos.nif_cif && porNif.get(`${tipo}|${clave(campos.nif_cif)}`)) || porNombre.get(`${tipo}|${clave(completo)}`);
      if (ya) {
        if (!completar) { omitidas++; continue; }
        // Completa solo lo vacío; extra: añade las claves que no tenía.
        const sets = TEXT_FIELDS.filter((c) => campos[c]).map((c, j) => `${c} = COALESCE(NULLIF(${c}, ''), $${j + 3})`);
        const vals = TEXT_FIELDS.filter((c) => campos[c]).map((c) => campos[c]);
        await cliente.query(
          `UPDATE directorio_profesionales SET ${[...sets, `extra = $${vals.length + 3}::jsonb || extra`, 'updated_at = NOW()'].join(', ')}
            WHERE id = $1 AND organizacion_id = $2`,
          [ya, org, ...vals, JSON.stringify(extra)]);
        completadas++;
        continue;
      }
      const cols = ['tipo', 'first_name', 'created_by', 'estado', 'organizacion_id', 'extra', 'origen', ...TEXT_FIELDS];
      const vals: any[] = [tipo, nombre, userId, 'Alta', org, JSON.stringify(extra), 'importacion',
        ...TEXT_FIELDS.map((c) => (c === 'address_country' ? campos[c] || 'España' : campos[c]))];
      const { rows } = await cliente.query(
        `INSERT INTO directorio_profesionales (${cols.join(', ')}) VALUES (${cols.map((_, j) => `$${j + 1}`).join(',')}) RETURNING id`, vals);
      registrar(tipo, rows[0].id, completo, campos.nif_cif);
      creadas++;
      porTipo[tipo] = (porTipo[tipo] || 0) + 1;
    }
    await cliente.query('COMMIT');
    const resumen = Object.entries(porTipo).map(([t, n]) => `${n} ${etiqueta(t).toLowerCase()}`).join(', ');
    logActivityForReq(req, `Base de datos: importadas ${creadas} fichas${resumen ? ` (${resumen})` : ''}`, 'DIRECTORIO', undefined, undefined, 'CREATE');
    res.json({ success: true, data: { creadas, completadas, omitidas, errores: errores.slice(0, 200), totalErrores: errores.length, porTipo } });
  } catch (e: any) {
    await cliente.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: pgErr(e) });
  } finally {
    cliente.release();
  }
};
