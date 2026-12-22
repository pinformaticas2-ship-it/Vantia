// ── Movimientos bancarios en Dominica (09/12/2026) ─────────────────────────────
// Tesorería → Cuentas bancarias. Los movimientos de las cuentas del despacho
// se importan del extracto del banco (Norma 43 o Excel/CSV) y se gestionan
// aquí: se asignan a un expediente o a una factura (que queda cobrada), se
// anotan en el libro del expediente, se categorizan y se marcan revisados.
//
// Preparado para un agregador PSD2: las cuentas tienen origen/proveedor y los
// movimientos origen = 'psd2'; el alta de movimientos pasa siempre por
// guardarMovimientos(), que es lo que llamaría el conector.
import { Request, Response } from 'express';
import crypto from 'crypto';
import pool from '../config/database';
import { parseNorma43, esNorma43, ErrorNorma43, ENTIDADES } from '../services/norma43';
import { logActivityForReq } from './activityController';

const org = (req: Request) => (req as any).organizacionId as string;
const uid = (req: Request) => (req as any).auth?.userId || 'SYSTEM';
function nombreUsuario(req: any): string {
  const c = req.auth?.sessionClaims;
  if (!c) return req.auth?.userId || 'Sistema';
  return c.name || c.full_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || req.auth?.userId || 'Sistema';
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Para Trazabilidad: todo lo que cambia o quita movimientos queda registrado.
const eur = (n: any) => `${Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const resumenMov = (m: any) => `${new Date(m.fecha).toISOString().slice(0, 10)} ${eur(m.importe)} «${String(m.concepto || '').slice(0, 60)}»`;
const ESTADOS = ['pendiente', 'revisado', 'ignorado'];
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface MovimientoNuevo {
  fecha: string; fechaValor?: string | null; concepto: string; importe: number; saldo?: number | null;
  conceptoComun?: string | null; referencia1?: string | null; referencia2?: string | null; documento?: string | null;
}

/**
 * Guarda movimientos sin duplicar. La huella es cuenta + fecha + importe +
 * concepto + referencias + nº de orden entre movimientos idénticos del mismo
 * lote: volver a importar el mismo extracto no repite nada, y dos cargos
 * iguales el mismo día siguen siendo dos.
 */
export async function guardarMovimientos(db: any, d: {
  organizacionId: string; cuentaId: string; importacionId: string | null; origen: string; movimientos: MovimientoNuevo[];
}): Promise<{ nuevos: number; duplicados: number }> {
  const vistos = new Map<string, number>();
  let nuevos = 0, duplicados = 0;
  for (const m of d.movimientos) {
    const base = [d.cuentaId, m.fecha, m.importe.toFixed(2), (m.concepto || '').toLowerCase().replace(/\s+/g, ' ').trim(),
      m.referencia1 || '', m.referencia2 || '', m.documento || ''].join('|');
    const n = (vistos.get(base) || 0) + 1;
    vistos.set(base, n);
    const huella = crypto.createHash('sha256').update(`${base}|${n}`).digest('hex');
    const r = await db.query(
      `INSERT INTO bank_movimientos (organizacion_id, cuenta_id, importacion_id, origen, fecha, fecha_valor, concepto, concepto_comun,
         referencia1, referencia2, documento, importe, saldo, huella)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (cuenta_id, huella) DO NOTHING`,
      [d.organizacionId, d.cuentaId, d.importacionId, d.origen, m.fecha, m.fechaValor || null, (m.concepto || '').slice(0, 2000),
        m.conceptoComun || null, (m.referencia1 || '').slice(0, 40) || null, (m.referencia2 || '').slice(0, 40) || null,
        (m.documento || '').slice(0, 20) || null, m.importe, m.saldo ?? null, huella]);
    if (r.rowCount) nuevos++; else duplicados++;
  }
  return { nuevos, duplicados };
}

/** Saldo de la cuenta: el del último movimiento que lo traiga. */
async function actualizarSaldo(db: any, cuentaId: string) {
  await db.query(
    `UPDATE billing_bank_accounts b SET balance = m.saldo, saldo_fecha = m.fecha, updated_at = NOW()
       FROM (SELECT saldo, fecha FROM bank_movimientos WHERE cuenta_id = $1 AND saldo IS NOT NULL
              ORDER BY fecha DESC, created_at DESC, id DESC LIMIT 1) m
      WHERE b.id = $1 AND (b.saldo_fecha IS NULL OR m.fecha >= b.saldo_fecha)`, [cuentaId]);
}

// ── GET /api/bancos/cuentas ─────────────────────────────────────────────────
export async function listarCuentas(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT b.id, b.name, b.bank_name, b.iban, b.balance, b.currency, b.saldo_fecha, b.origen, b.proveedor, b.n43_cuenta,
              COUNT(m.id)::int AS movimientos,
              COUNT(m.id) FILTER (WHERE m.estado = 'pendiente')::int AS pendientes,
              MAX(m.fecha) AS ultimo_movimiento
         FROM billing_bank_accounts b
         LEFT JOIN bank_movimientos m ON m.cuenta_id = b.id
        WHERE b.organizacion_id = $1
        GROUP BY b.id ORDER BY b.name`, [org(req)]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    console.error('bancos listarCuentas:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudieron cargar las cuentas.' });
  }
}

// ── GET /api/bancos/movimientos?cuenta&desde&hasta&q&tipo=in|out&estado&limit&offset
export async function listarMovimientos(req: Request, res: Response) {
  const q = req.query as Record<string, string>;
  const conds = ['m.organizacion_id = $1'];
  const vals: any[] = [org(req)];
  const p = (v: any) => { vals.push(v); return `$${vals.length}`; };
  if (q.cuenta && UUID_RE.test(q.cuenta)) conds.push(`m.cuenta_id = ${p(q.cuenta)}`);
  if (q.desde && FECHA_RE.test(q.desde)) conds.push(`m.fecha >= ${p(q.desde)}`);
  if (q.hasta && FECHA_RE.test(q.hasta)) conds.push(`m.fecha <= ${p(q.hasta)}`);
  if (q.tipo === 'in') conds.push('m.importe > 0');
  if (q.tipo === 'out') conds.push('m.importe < 0');
  if (ESTADOS.includes(q.estado)) conds.push(`m.estado = ${p(q.estado)}`);
  if (q.expediente && UUID_RE.test(q.expediente)) conds.push(`m.expediente_id = ${p(q.expediente)}`);
  if (q.q?.trim()) {
    const like = p(`%${q.q.trim()}%`);
    conds.push(`(unaccent(m.concepto) ILIKE unaccent(${like}) OR m.referencia1 ILIKE ${like} OR m.referencia2 ILIKE ${like}
      OR COALESCE(m.notas,'') ILIKE ${like} OR COALESCE(m.categoria,'') ILIKE ${like} OR m.importe::text LIKE ${p(`%${q.q.trim().replace(',', '.')}%`)})`);
  }
  const limit = Math.min(Math.max(Number(q.limit) || 100, 1), 500);
  const offset = Math.max(Number(q.offset) || 0, 0);
  const where = conds.join(' AND ');
  try {
    const [lista, tot] = await Promise.all([
      pool.query(
        `SELECT m.*, b.name AS cuenta_nombre,
                e.anio AS exp_anio, e.num_exp AS exp_num, e.ref_expediente AS exp_ref, e.descripcion AS exp_descripcion, e.cliente_nombre AS exp_cliente,
                f.num AS factura_num, f.contacto AS factura_contacto, f.total AS factura_total, f.estado AS factura_estado
           FROM bank_movimientos m
           JOIN billing_bank_accounts b ON b.id = m.cuenta_id
           LEFT JOIN expedientes e ON e.id = m.expediente_id
           LEFT JOIN facturacion_facturas f ON f.id = m.factura_id
          WHERE ${where}
          ORDER BY m.fecha DESC, m.created_at DESC, m.id DESC
          LIMIT ${limit} OFFSET ${offset}`, vals),
      pool.query(
        `SELECT COUNT(*)::int AS total,
                COALESCE(SUM(importe) FILTER (WHERE importe > 0), 0) AS entradas,
                COALESCE(SUM(importe) FILTER (WHERE importe < 0), 0) AS salidas,
                COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes
           FROM bank_movimientos m WHERE ${where}`, vals),
    ]);
    res.json({ success: true, data: lista.rows, resumen: tot.rows[0] });
  } catch (e: any) {
    console.error('bancos listarMovimientos:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudieron cargar los movimientos.' });
  }
}

/** Busca la cuenta del extracto entre las del despacho, o la crea. */
async function cuentaParaN43(db: any, organizacionId: string, userId: string, c: { entidad: string; oficina: string; cuenta: string; clave: string; divisa: string }) {
  const { rows: [porClave] } = await db.query(
    `SELECT id FROM billing_bank_accounts WHERE organizacion_id = $1 AND n43_cuenta = $2 LIMIT 1`, [organizacionId, c.clave]);
  if (porClave) return { id: porClave.id, creada: false };
  // IBAN español: ES kk EEEE OOOO DD CCCCCCCCCC
  const { rows: [porIban] } = await db.query(
    `SELECT id FROM billing_bank_accounts
      WHERE organizacion_id = $1 AND upper(replace(COALESCE(iban,''), ' ', '')) LIKE $2 LIMIT 1`,
    [organizacionId, `ES__${c.entidad}${c.oficina}__${c.cuenta}`]);
  if (porIban) {
    await db.query(`UPDATE billing_bank_accounts SET n43_cuenta = $2 WHERE id = $1`, [porIban.id, c.clave]);
    return { id: porIban.id, creada: false };
  }
  const banco = ENTIDADES[c.entidad] || `Entidad ${c.entidad}`;
  const { rows: [nueva] } = await db.query(
    `INSERT INTO billing_bank_accounts (user_id, name, bank_name, balance, currency, organizacion_id, n43_cuenta, origen)
     VALUES ($1,$2,$3,0,$4,$5,$6,'n43') RETURNING id`,
    [userId, `${banco} ·${c.cuenta.slice(-4)}`, banco, c.divisa === 'EUR' || !c.divisa ? 'EUR' : c.divisa, organizacionId, c.clave]);
  return { id: nueva.id, creada: true };
}

// ── POST /api/bancos/importar ───────────────────────────────────────────────
// Norma 43:   { formato: 'n43', archivo, texto }
// Excel/CSV:  { formato: 'tabla', archivo, cuentaId, movimientos: [{ fecha, concepto, importe, saldo? }] }
//             (el navegador lee el Excel y empareja las columnas)
export async function importarExtracto(req: Request, res: Response) {
  const b = req.body || {};
  const archivo = String(b.archivo || '').slice(0, 300) || null;
  const db = await pool.connect();
  try {
    let lotes: { cuentaId: string; movimientos: MovimientoNuevo[]; creada?: boolean; nombre?: string; avisos?: string[] }[] = [];
    if (b.formato === 'n43') {
      const texto = String(b.texto || '');
      if (!esNorma43(texto)) return res.status(400).json({ success: false, error: 'El archivo no parece un extracto Norma 43. Si es un Excel o CSV, impórtalo como tabla.' });
      const cuentas = parseNorma43(texto);
      await db.query('BEGIN');
      for (const c of cuentas) {
        const { id, creada } = await cuentaParaN43(db, org(req), uid(req), c);
        lotes.push({
          cuentaId: id, creada, nombre: `${ENTIDADES[c.entidad] || c.entidad} ·${c.cuenta.slice(-4)}`, avisos: c.avisos,
          movimientos: c.movimientos.map((m) => ({
            fecha: m.fecha, fechaValor: m.fechaValor, concepto: m.concepto, importe: m.importe, saldo: m.saldo,
            conceptoComun: m.conceptoComun, referencia1: m.referencia1, referencia2: m.referencia2, documento: m.documento,
          })),
        });
      }
    } else if (b.formato === 'tabla') {
      if (!UUID_RE.test(String(b.cuentaId || ''))) return res.status(400).json({ success: false, error: 'Elige la cuenta a la que pertenece el extracto.' });
      const { rows: [cta] } = await pool.query(`SELECT id, name FROM billing_bank_accounts WHERE id = $1 AND organizacion_id = $2`, [b.cuentaId, org(req)]);
      if (!cta) return res.status(404).json({ success: false, error: 'Cuenta no encontrada.' });
      const filas = Array.isArray(b.movimientos) ? b.movimientos.slice(0, 20000) : [];
      const movimientos: MovimientoNuevo[] = [];
      filas.forEach((f: any, i: number) => {
        const importe = Math.round(Number(f?.importe) * 100) / 100;
        if (!FECHA_RE.test(String(f?.fecha || '')) || !Number.isFinite(importe)) {
          throw Object.assign(new Error(`Fila ${i + 1}: fecha o importe no válidos.`), { status: 400 });
        }
        const saldo = f?.saldo === null || f?.saldo === undefined || f?.saldo === '' ? null : Math.round(Number(f.saldo) * 100) / 100;
        movimientos.push({ fecha: f.fecha, concepto: String(f.concepto || '').trim(), importe, saldo: Number.isFinite(saldo as number) ? saldo : null,
          fechaValor: FECHA_RE.test(String(f?.fechaValor || '')) ? f.fechaValor : null });
      });
      if (!movimientos.length) return res.status(400).json({ success: false, error: 'No hay movimientos que importar.' });
      await db.query('BEGIN');
      lotes = [{ cuentaId: cta.id, nombre: cta.name, movimientos }];
    } else {
      return res.status(400).json({ success: false, error: 'Formato no reconocido.' });
    }

    const { rows: [imp] } = await db.query(
      `INSERT INTO bank_importaciones (organizacion_id, archivo, formato, created_by, created_by_nombre) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [org(req), archivo, b.formato, uid(req), nombreUsuario(req)]);
    let nuevos = 0, duplicados = 0;
    const resumen: any[] = [];
    for (const l of lotes) {
      const r = await guardarMovimientos(db, { organizacionId: org(req), cuentaId: l.cuentaId, importacionId: imp.id, origen: b.formato === 'n43' ? 'n43' : 'excel', movimientos: l.movimientos });
      await actualizarSaldo(db, l.cuentaId);
      nuevos += r.nuevos; duplicados += r.duplicados;
      resumen.push({ cuentaId: l.cuentaId, cuenta: l.nombre, creada: Boolean(l.creada), ...r, avisos: l.avisos || [] });
    }
    await db.query(`UPDATE bank_importaciones SET nuevos = $2, duplicados = $3 WHERE id = $1`, [imp.id, nuevos, duplicados]);
    await db.query('COMMIT');
    logActivityForReq(req, `Extracto bancario importado${archivo ? ` (${archivo})` : ''}: ${nuevos} movimientos nuevos`, 'BANCOS', imp.id, undefined, 'UPLOAD');
    res.status(201).json({ success: true, data: { importacionId: imp.id, nuevos, duplicados, cuentas: resumen } });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    if (e instanceof ErrorNorma43 || e?.status === 400) return res.status(400).json({ success: false, error: e.message });
    console.error('bancos importar:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudo importar el extracto.' });
  } finally { db.release(); }
}

// ── GET /api/bancos/importaciones ───────────────────────────────────────────
export async function listarImportaciones(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT i.*, (SELECT COUNT(*)::int FROM bank_movimientos m WHERE m.importacion_id = i.id) AS quedan
         FROM bank_importaciones i WHERE i.organizacion_id = $1 ORDER BY i.created_at DESC LIMIT 30`, [org(req)]);
    res.json({ success: true, data: rows });
  } catch (e: any) {
    res.status(500).json({ success: false, error: 'No se pudieron cargar las importaciones.' });
  }
}

// ── DELETE /api/bancos/importaciones/:id  (deshacer) ────────────────────────
// Quita los movimientos de esa importación que aún no se han gestionado.
export async function deshacerImportacion(req: Request, res: Response) {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const { rows: [imp] } = await db.query(`SELECT id FROM bank_importaciones WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org(req)]);
    if (!imp) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Importación no encontrada.' }); }
    const { rows: borrados } = await db.query(
      `DELETE FROM bank_movimientos WHERE importacion_id = $1 AND organizacion_id = $2
          AND estado = 'pendiente' AND expediente_id IS NULL AND factura_id IS NULL AND apunte_id IS NULL
        RETURNING cuenta_id`, [req.params.id, org(req)]);
    const { rows: [q] } = await db.query(`SELECT COUNT(*)::int AS n FROM bank_movimientos WHERE importacion_id = $1`, [req.params.id]);
    for (const c of new Set(borrados.map((r: any) => r.cuenta_id))) {
      await db.query(`UPDATE billing_bank_accounts SET saldo_fecha = NULL WHERE id = $1`, [c]);
      await actualizarSaldo(db, c as string);
    }
    await db.query('COMMIT');
    logActivityForReq(req, `Importación bancaria deshecha: ${borrados.length} movimientos quitados, ${q.n} conservados`, 'BANCOS', req.params.id, undefined, 'DELETE');
    res.json({ success: true, data: { borrados: borrados.length, conservados: q.n } });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: 'No se pudo deshacer la importación.' });
  } finally { db.release(); }
}

// ── GET /api/bancos/movimientos/:id/sugerencias ─────────────────────────────
// Para un ingreso: facturas pendientes con el mismo importe o cuyo número o
// cliente aparecen en el concepto. Para cualquiera: expedientes cuya
// referencia (2026/123) o cliente aparecen en el concepto.
export async function sugerencias(req: Request, res: Response) {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  try {
    const { rows: [m] } = await pool.query(`SELECT * FROM bank_movimientos WHERE id = $1 AND organizacion_id = $2`, [req.params.id, org(req)]);
    if (!m) return res.status(404).json({ success: false, error: 'Movimiento no encontrado.' });
    const texto = `${m.concepto || ''} ${m.referencia1 || ''} ${m.referencia2 || ''}`;
    const facturas = Number(m.importe) > 0 ? (await pool.query(
      `SELECT f.id, f.num, f.contacto, f.total, f.fecha, f.estado, f.expediente_id,
              (ABS(f.total - $2) < 0.01) AS mismo_importe,
              (length(f.num) >= 3 AND strpos(upper($3), upper(f.num)) > 0) AS num_en_concepto,
              (length(f.contacto) >= 4 AND strpos(unaccent(upper($3)), unaccent(upper(split_part(f.contacto, ' ', 1)))) > 0) AS cliente_en_concepto
         FROM facturacion_facturas f
        WHERE f.organizacion_id = $1 AND f.estado <> 'cobrada'
          AND (ABS(f.total - $2) < 0.01 OR (length(f.num) >= 3 AND strpos(upper($3), upper(f.num)) > 0))
        ORDER BY (ABS(f.total - $2) < 0.01) DESC, f.fecha DESC LIMIT 8`, [org(req), Number(m.importe), texto])).rows : [];
    const refs = Array.from(new Set((texto.match(/\b(20\d{2})\s*[/-]\s*(\d{1,5})\b/g) || []).map((s) => s.replace(/\s|-/g, '/').replace(/\/+/, '/'))));
    const expedientes = (await pool.query(
      `SELECT id, anio, num_exp, ref_expediente, descripcion, cliente_nombre
         FROM expedientes
        WHERE organizacion_id = $1 AND (
              (anio::text || '/' || num_exp::text) = ANY($2::text[])
           OR (ref_expediente IS NOT NULL AND length(ref_expediente) >= 4 AND strpos(upper($3), upper(ref_expediente)) > 0)
           OR (cliente_nombre IS NOT NULL AND length(cliente_nombre) >= 6 AND strpos(unaccent(upper($3)), unaccent(upper(cliente_nombre))) > 0))
        ORDER BY created_at DESC LIMIT 6`, [org(req), refs, texto])).rows;
    // Expediente de las facturas sugeridas, si lo tienen.
    res.json({ success: true, data: { facturas, expedientes } });
  } catch (e: any) {
    console.error('bancos sugerencias:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudieron calcular sugerencias.' });
  }
}

// ── GET /api/bancos/buscar?q=  (expedientes y facturas para asignar a mano)
export async function buscarParaAsignar(req: Request, res: Response) {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ success: true, data: { expedientes: [], facturas: [] } });
  try {
    const like = `%${q}%`;
    const [e, f] = await Promise.all([
      pool.query(
        `SELECT id, anio, num_exp, ref_expediente, descripcion, cliente_nombre FROM expedientes
          WHERE organizacion_id = $1 AND ((anio::text || '/' || num_exp::text) LIKE $2 OR COALESCE(ref_expediente,'') ILIKE $2
             OR unaccent(COALESCE(cliente_nombre,'')) ILIKE unaccent($2) OR unaccent(COALESCE(descripcion,'')) ILIKE unaccent($2))
          ORDER BY created_at DESC LIMIT 10`, [org(req), like]),
      pool.query(
        `SELECT id, num, contacto, total, fecha, estado, expediente_id FROM facturacion_facturas
          WHERE organizacion_id = $1 AND (num ILIKE $2 OR unaccent(contacto) ILIKE unaccent($2) OR total::text LIKE $3)
          ORDER BY (estado <> 'cobrada') DESC, fecha DESC LIMIT 10`, [org(req), like, `%${q.replace(',', '.')}%`]),
    ]);
    res.json({ success: true, data: { expedientes: e.rows, facturas: f.rows } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: 'No se pudo buscar.' });
  }
}

// ── PATCH /api/bancos/movimientos/:id ───────────────────────────────────────
// { estado?, categoria?, notas?, expedienteId? (null quita), facturaId? (null quita),
//   marcarCobrada?: bool, anotarEnExpediente?: bool }
export async function gestionarMovimiento(req: Request, res: Response) {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const b = req.body || {};
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const { rows: [m] } = await db.query(`SELECT * FROM bank_movimientos WHERE id = $1 AND organizacion_id = $2 FOR UPDATE`, [req.params.id, org(req)]);
    if (!m) { await db.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Movimiento no encontrado.' }); }
    const sets: string[] = [];
    const vals: any[] = [];
    const set = (col: string, v: any) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };

    if (b.estado !== undefined) {
      if (!ESTADOS.includes(b.estado)) throw Object.assign(new Error('Estado no válido.'), { status: 400 });
      set('estado', b.estado);
    }
    if (b.categoria !== undefined) set('categoria', String(b.categoria || '').trim().slice(0, 60) || null);
    if (b.notas !== undefined) set('notas', String(b.notas || '').trim().slice(0, 2000) || null);

    let expedienteId: string | null = m.expediente_id;
    if (b.expedienteId !== undefined) {
      if (b.expedienteId === null) expedienteId = null;
      else {
        if (!UUID_RE.test(String(b.expedienteId))) throw Object.assign(new Error('Expediente no válido.'), { status: 400 });
        const { rows: [e] } = await db.query(`SELECT id FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [b.expedienteId, org(req)]);
        if (!e) throw Object.assign(new Error('Expediente no encontrado.'), { status: 404 });
        expedienteId = e.id;
      }
      set('expediente_id', expedienteId);
    }

    let facturaCobrada = false;
    if (b.facturaId !== undefined) {
      if (b.facturaId === null) set('factura_id', null);
      else {
        if (!UUID_RE.test(String(b.facturaId))) throw Object.assign(new Error('Factura no válida.'), { status: 400 });
        const { rows: [f] } = await db.query(`SELECT id, expediente_id, estado FROM facturacion_facturas WHERE id = $1 AND organizacion_id = $2`, [b.facturaId, org(req)]);
        if (!f) throw Object.assign(new Error('Factura no encontrada.'), { status: 404 });
        set('factura_id', f.id);
        // La factura arrastra su expediente si el movimiento aún no tenía.
        if (!expedienteId && f.expediente_id && b.expedienteId === undefined) { expedienteId = f.expediente_id; set('expediente_id', expedienteId); }
        if (b.marcarCobrada && f.estado !== 'cobrada' && Number(m.importe) > 0) {
          await db.query(`UPDATE facturacion_facturas SET estado = 'cobrada', updated_at = NOW() WHERE id = $1`, [f.id]);
          facturaCobrada = true;
        }
      }
    }

    // Apunte en el libro del expediente (una sola vez por movimiento).
    let apunteCreado = false;
    if (b.anotarEnExpediente && expedienteId && !m.apunte_id) {
      const entra = Number(m.importe) > 0;
      const { rows: [a] } = await db.query(
        `INSERT INTO expediente_apuntes (expediente_id, concepto, tipo, importe, fecha, notas, created_by, categoria)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
        [expedienteId, `${entra ? 'Cobro' : 'Pago'} por banco: ${m.concepto || '(sin concepto)'}`.slice(0, 300), entra ? 'abono' : 'cargo',
          Math.abs(Number(m.importe)), m.fecha, 'Movimiento bancario', nombreUsuario(req), entra ? 'provision' : 'gasto']);
      set('apunte_id', a.id);
      apunteCreado = true;
    }

    // Asignar algo cuenta como revisarlo, salvo que se diga otra cosa.
    if (b.estado === undefined && (b.expedienteId || b.facturaId || b.categoria) && m.estado === 'pendiente') set('estado', 'revisado');
    if (!sets.length) { await db.query('ROLLBACK'); return res.status(400).json({ success: false, error: 'Nada que cambiar.' }); }
    set('gestionado_por', nombreUsuario(req));
    sets.push('gestionado_at = NOW()');
    vals.push(m.id);
    await db.query(`UPDATE bank_movimientos SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    await db.query('COMMIT');
    const cambios = [
      b.estado && `estado ${b.estado}`,
      b.expedienteId !== undefined && (expedienteId ? 'asignado a expediente' : 'quitado del expediente'),
      b.facturaId !== undefined && (b.facturaId ? 'asignado a factura' : 'quitada la factura'),
      facturaCobrada && 'factura marcada como cobrada', apunteCreado && 'anotado en el libro del expediente',
      b.categoria !== undefined && 'categoría', b.notas !== undefined && 'notas',
    ].filter(Boolean).join(', ');
    logActivityForReq(req, `Movimiento bancario ${resumenMov(m)}: ${cambios}`, 'BANCOS', m.id, undefined, 'UPDATE');
    res.json({ success: true, data: { facturaCobrada, apunteCreado } });
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    if (e?.status) return res.status(e.status).json({ success: false, error: e.message });
    console.error('bancos gestionar:', e?.message || e);
    res.status(500).json({ success: false, error: 'No se pudo guardar el movimiento.' });
  } finally { db.release(); }
}

// ── DELETE /api/bancos/movimientos/:id ──────────────────────────────────────
export async function borrarMovimiento(req: Request, res: Response) {
  if (!UUID_RE.test(req.params.id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  try {
    const { rows: [m] } = await pool.query(
      `DELETE FROM bank_movimientos WHERE id = $1 AND organizacion_id = $2 RETURNING cuenta_id, fecha, importe, concepto`, [req.params.id, org(req)]);
    if (!m) return res.status(404).json({ success: false, error: 'Movimiento no encontrado.' });
    logActivityForReq(req, `Movimiento bancario borrado: ${resumenMov(m)}`, 'BANCOS', req.params.id, undefined, 'DELETE');
    res.json({ success: true });
  } catch (e: any) {
    res.status(500).json({ success: false, error: 'No se pudo borrar el movimiento.' });
  }
}
