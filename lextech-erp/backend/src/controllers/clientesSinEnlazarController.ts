import { Response } from 'express';
import pool from '../config/database';
import { logActivityForReq } from './activityController';
import { normalizarNombre } from './directorioUsoController';

// Expedientes con el nombre del cliente escrito pero sin enlazar a su ficha
// (22/12/2026): pasa con los importados y con los creados escribiendo el
// nombre a mano. Sin enlace no salen en la ficha del cliente, ni en su cuenta,
// ni en su correo. Se agrupan por nombre y, si hay un cliente con ese mismo
// nombre, se propone enlazarlos con un clic.

const pgErr = (e: any) => `${e?.message || String(e)}${e?.code ? ' | code: ' + e.code : ''}`;

// GET /api/entities/expedientes-sin-cliente
export const expedientesSinCliente = async (req: any, res: Response) => {
  const org = req.organizacionId;
  try {
    const [exps, clis] = await Promise.all([
      pool.query(
        `SELECT id::text, anio, num_exp, ref_expediente, ref_propia, descripcion, estado, cliente_nombre
           FROM expedientes
          WHERE organizacion_id = $1 AND cliente_id IS NULL AND NULLIF(TRIM(cliente_nombre), '') IS NOT NULL
          ORDER BY anio DESC, num_exp DESC`, [org]),
      pool.query(
        `SELECT id::text, first_name, last_name, commercial_name, nif_cif, client_status
           FROM entities WHERE organizacion_id = $1`, [org]),
    ]);
    const porNombre = new Map<string, any[]>();
    for (const c of clis.rows) {
      for (const n of [`${c.first_name || ''} ${c.last_name || ''}`, c.commercial_name]) {
        const k = normalizarNombre(n);
        if (!k) continue;
        const l = porNombre.get(k) || [];
        if (!l.some(x => x.id === c.id)) l.push(c);
        porNombre.set(k, l);
      }
    }
    const grupos = new Map<string, { nombre: string; expedientes: any[]; candidatos: any[] }>();
    for (const e of exps.rows) {
      const k = normalizarNombre(e.cliente_nombre);
      if (!k) continue;
      const g = grupos.get(k) || { nombre: String(e.cliente_nombre).trim().replace(/\s+/g, ' '), expedientes: [], candidatos: (porNombre.get(k) || []).map(c => ({
        id: c.id, nombre: `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.commercial_name, nif_cif: c.nif_cif, estado: c.client_status,
      })) };
      g.expedientes.push({ id: e.id, ref: e.ref_expediente || e.ref_propia || `${e.num_exp}/${e.anio}`, descripcion: e.descripcion, estado: e.estado });
      grupos.set(k, g);
    }
    res.json({
      success: true,
      data: [...grupos.values()].sort((a, b) => (b.candidatos.length ? 1 : 0) - (a.candidatos.length ? 1 : 0) || b.expedientes.length - a.expedientes.length),
    });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};

// POST /api/entities/:id/enlazar-expedientes { expedienteIds: string[] }
// Solo enlaza los que siguen sin cliente: si otra persona ya enlazó uno a otro
// cliente mientras tanto, ese no se toca y se dice cuántos se han saltado.
export const enlazarExpedientes = async (req: any, res: Response) => {
  const org = req.organizacionId;
  const ids: string[] = Array.isArray(req.body?.expedienteIds) ? req.body.expedienteIds.map(String).slice(0, 500) : [];
  if (!ids.length) return res.status(400).json({ success: false, error: 'No hay expedientes que enlazar' });
  try {
    const { rows: cli } = await pool.query(
      `SELECT id, TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')) AS nombre FROM entities WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, org]);
    if (!cli.length) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
    const { rows } = await pool.query(
      `UPDATE expedientes SET cliente_id = $1, updated_at = NOW()
        WHERE organizacion_id = $2 AND id::text = ANY($3::text[]) AND cliente_id IS NULL
        RETURNING id, anio, num_exp`,
      [req.params.id, org, ids]);
    for (const r of rows) {
      logActivityForReq(req, `Expediente ${r.num_exp}/${r.anio} enlazado al cliente ${cli[0].nombre}`, 'EXPEDIENTE', r.id, undefined, 'UPDATE');
    }
    res.json({ success: true, enlazados: rows.length, saltados: ids.length - rows.length });
  } catch (e: any) {
    res.status(500).json({ success: false, error: pgErr(e) });
  }
};
