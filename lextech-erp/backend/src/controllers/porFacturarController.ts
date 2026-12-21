import { Response } from 'express';
import pool from '../config/database';
import { cuentasDeClientes, indicadoresDeExpedientes } from '../services/expedientesIndicadores';

// ── Tesorería · Por facturar (21/12/2026) ────────────────────────────────────
// Trabajo y honorarios sin facturar: de cada expediente y de la cuenta general
// de cada cliente (sin contar nada dos veces). Lo más grande primero.
const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

export const getPorFacturar = async (req: any, res: Response) => {
  const org = req.organizacionId;
  try {
    const [ind, cuentas, { rows: exps }] = await Promise.all([
      indicadoresDeExpedientes(org),
      cuentasDeClientes(org),
      pool.query(
        `SELECT x.id, x.anio || '/' || x.num_exp AS ref, x.descripcion, x.estado, x.cliente_id, x.cliente_nombre
           FROM expedientes x WHERE x.organizacion_id = $1`, [org]),
    ]);
    const filas: any[] = [];
    for (const e of exps) {
      const i = ind.get(String(e.id));
      if (i && i.sin_facturar > 0.005) filas.push({ tipo: 'expediente', id: e.id, ref: e.ref, descripcion: e.descripcion, estado: e.estado, cliente_id: e.cliente_id, cliente: e.cliente_nombre, importe: r2(i.sin_facturar), saldo: r2(i.saldo) });
    }
    if (cuentas.size) {
      const { rows: nombres } = await pool.query(
        `SELECT id, TRIM(COALESCE(NULLIF(commercial_name, ''), first_name || COALESCE(' ' || last_name, ''))) AS nombre
           FROM entities WHERE organizacion_id = $1 AND id = ANY($2::uuid[])`, [org, [...cuentas.keys()]]);
      const nom = new Map(nombres.map((r: any) => [String(r.id), r.nombre]));
      for (const [id, c] of cuentas) {
        if (!nom.has(id) || c.sinFacturar <= 0.005) continue;
        filas.push({ tipo: 'cliente', id, ref: 'Cuenta del cliente', descripcion: 'Cuenta general (sin expediente)', cliente_id: id, cliente: nom.get(id), importe: r2(c.sinFacturar), saldo: r2(c.saldo) });
      }
    }
    filas.sort((a, b) => b.importe - a.importe);
    res.json({ success: true, data: { filas, total: r2(filas.reduce((s, f) => s + f.importe, 0)) } });
  } catch (e: any) {
    console.error('por facturar:', e);
    res.status(500).json({ success: false, error: 'No se pudo calcular lo pendiente de facturar.' });
  }
};
