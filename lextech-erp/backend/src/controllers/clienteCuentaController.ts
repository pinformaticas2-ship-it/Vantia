import { Response } from 'express';
import pool from '../config/database';
import { cuentasDeClientes, indicadoresDeExpedientes } from '../services/expedientesIndicadores';

// ── Cuenta del cliente (21/12/2026) ──────────────────────────────────────────
// La cuenta general del cliente (lo que no es de un expediente concreto) y, a
// la vez, la de cada uno de sus expedientes y el total de las dos: lo que el
// cliente debe o tiene a favor en conjunto, sin contar nada dos veces.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIAS = ['provision', 'gasto', 'honorario', 'otro'];
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

function autor(req: any): string {
  const c = req.auth?.sessionClaims;
  return (c && (c.name || c.full_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email)) || req.auth?.userId || 'Sistema';
}

async function clienteDelDespacho(req: any, res: Response): Promise<string | null> {
  const { id } = req.params;
  if (!UUID_RE.test(id)) { res.status(400).json({ success: false, error: 'ID inválido.' }); return null; }
  const { rows } = await pool.query(`SELECT id FROM entities WHERE id = $1 AND organizacion_id = $2`, [id, req.organizacionId]);
  if (!rows.length) { res.status(404).json({ success: false, error: 'Cliente no encontrado.' }); return null; }
  return id;
}

/** GET /api/entities/:id/cuenta */
export const getCuentaCliente = async (req: any, res: Response) => {
  try {
    const id = await clienteDelDespacho(req, res); if (!id) return;
    const org = req.organizacionId;
    const [{ rows: apuntes }, cuentas, { rows: exps }] = await Promise.all([
      pool.query(`SELECT * FROM cliente_apuntes WHERE cliente_id = $1 AND organizacion_id = $2 ORDER BY fecha DESC, created_at DESC`, [id, org]),
      cuentasDeClientes(org, [id]),
      pool.query(
        `SELECT x.id, x.anio || '/' || x.num_exp AS ref, x.descripcion, x.estado FROM expedientes x
          WHERE x.organizacion_id = $1 AND (x.cliente_id = $2
            OR EXISTS (SELECT 1 FROM expediente_clientes v WHERE v.expediente_id = x.id AND v.cliente_id = $2 AND v.rol = 'Titular'))
          ORDER BY x.anio DESC, x.num_exp DESC`, [org, id]).catch(() =>
        pool.query(`SELECT x.id, x.anio || '/' || x.num_exp AS ref, x.descripcion, x.estado FROM expedientes x WHERE x.organizacion_id = $1 AND x.cliente_id = $2 ORDER BY x.anio DESC, x.num_exp DESC`, [org, id])),
    ]);
    const ind = exps.length ? await indicadoresDeExpedientes(org, exps.map((e: any) => String(e.id))) : new Map();
    const expedientes = exps.map((e: any) => {
      const i = ind.get(String(e.id));
      return { ...e, saldo: r2(i?.saldo ?? 0), sin_facturar: r2(i?.sin_facturar ?? 0) };
    });
    const cuenta = cuentas.get(id) || null;
    const total = {
      saldo: r2((cuenta?.saldo || 0) + expedientes.reduce((s: number, e: any) => s + e.saldo, 0)),
      sin_facturar: r2((cuenta?.sinFacturar || 0) + expedientes.reduce((s: number, e: any) => s + e.sin_facturar, 0)),
    };
    res.json({ success: true, data: { apuntes, cuenta, expedientes, total } });
  } catch (e: any) {
    console.error('cuenta del cliente:', e);
    res.status(500).json({ success: false, error: 'No se pudo cargar la cuenta del cliente.' });
  }
};

function leerApunte(b: any) {
  const categoria = CATEGORIAS.includes(b?.categoria) ? b.categoria : 'otro';
  const tipo = categoria === 'provision' ? 'abono' : categoria === 'otro' ? (b?.tipo === 'abono' ? 'abono' : 'cargo') : 'cargo';
  const importe = parseFloat(String(b?.importe ?? '').replace(',', '.'));
  return { categoria, tipo, importe };
}

/** POST /api/entities/:id/apuntes */
export const createApunteCliente = async (req: any, res: Response) => {
  try {
    const id = await clienteDelDespacho(req, res); if (!id) return;
    const { concepto, fecha, notas } = req.body || {};
    const { categoria, tipo, importe } = leerApunte(req.body);
    if (!String(concepto || '').trim()) return res.status(400).json({ success: false, error: 'El concepto es obligatorio.' });
    if (!Number.isFinite(importe) || importe < 0) return res.status(400).json({ success: false, error: 'Importe inválido.' });
    const { rows } = await pool.query(
      `INSERT INTO cliente_apuntes (organizacion_id, cliente_id, concepto, categoria, tipo, importe, fecha, notas, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [req.organizacionId, id, String(concepto).trim().slice(0, 300), categoria, tipo, importe, fecha || new Date().toISOString().slice(0, 10), String(notas || '').trim() || null, autor(req)]);
    res.status(201).json({ success: true, data: rows[0] });
  } catch (e: any) {
    console.error('apunte del cliente:', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar el apunte.' });
  }
};

/** PUT /api/entities/:id/apuntes/:apunteId */
export const updateApunteCliente = async (req: any, res: Response) => {
  try {
    const id = await clienteDelDespacho(req, res); if (!id) return;
    if (!UUID_RE.test(req.params.apunteId)) return res.status(400).json({ success: false, error: 'ID inválido.' });
    const { rows: [ant] } = await pool.query(`SELECT * FROM cliente_apuntes WHERE id = $1 AND cliente_id = $2 AND organizacion_id = $3`, [req.params.apunteId, id, req.organizacionId]);
    if (!ant) return res.status(404).json({ success: false, error: 'Apunte no encontrado.' });
    const b = { ...ant, ...Object.fromEntries(Object.entries(req.body || {}).filter(([, v]) => v !== undefined)) };
    const { categoria, tipo, importe } = leerApunte(b);
    if (!String(b.concepto || '').trim()) return res.status(400).json({ success: false, error: 'El concepto es obligatorio.' });
    if (!Number.isFinite(importe) || importe < 0) return res.status(400).json({ success: false, error: 'Importe inválido.' });
    const { rows } = await pool.query(
      `UPDATE cliente_apuntes SET concepto=$1, categoria=$2, tipo=$3, importe=$4, fecha=$5, notas=$6, updated_at=NOW()
        WHERE id=$7 AND cliente_id=$8 AND organizacion_id=$9 RETURNING *`,
      [String(b.concepto).trim().slice(0, 300), categoria, tipo, importe, b.fecha, String(b.notas || '').trim() || null, req.params.apunteId, id, req.organizacionId]);
    res.json({ success: true, data: rows[0] });
  } catch (e: any) {
    console.error('apunte del cliente:', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar el apunte.' });
  }
};

/** DELETE /api/entities/:id/apuntes/:apunteId */
export const deleteApunteCliente = async (req: any, res: Response) => {
  try {
    const id = await clienteDelDespacho(req, res); if (!id) return;
    const { rowCount } = await pool.query(`DELETE FROM cliente_apuntes WHERE id = $1 AND cliente_id = $2 AND organizacion_id = $3`, [req.params.apunteId, id, req.organizacionId]);
    if (!rowCount) return res.status(404).json({ success: false, error: 'Apunte no encontrado.' });
    res.json({ success: true });
  } catch (e: any) {
    console.error('apunte del cliente:', e);
    res.status(500).json({ success: false, error: 'No se pudo eliminar el apunte.' });
  }
};
