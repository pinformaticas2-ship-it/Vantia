import { Response } from 'express';
import pool from '../config/database';
import { versionEsperada, condicionVersion, responderChoque } from '../utils/choques';

// ── Tarjetas del despacho (21/12/2026) ───────────────────────────────────────
// Las tarjetas con las que paga el despacho y lo que se carga en ellas cada mes.
// Del número solo se guardan los 4 últimos dígitos. Un cargo puede ser gasto
// del despacho o pagarse por cuenta de un cliente: entonces va a la cuenta del
// expediente como gasto (suplido) y se mantiene igual que el cargo mientras no
// se haya facturado.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const r2 = (n: any) => Math.round((Number(n) || 0) * 100) / 100;

function autor(req: any): string {
  const c = req.auth?.sessionClaims;
  return (c && (c.name || c.full_name || [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email)) || req.auth?.userId || 'Sistema';
}

const texto = (v: any, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** Solo 4 dígitos. Si llega un número entero de tarjeta, se queda con los 4 últimos y se descarta el resto. */
function ultimos4(v: any): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
}

function datosTarjeta(b: any) {
  const limite = b?.limite === '' || b?.limite == null ? null : r2(b.limite);
  const dia = b?.dia_cargo === '' || b?.dia_cargo == null ? null : Math.trunc(Number(b.dia_cargo));
  return {
    nombre: texto(b?.nombre, 120),
    banco: texto(b?.banco, 120),
    ultimos4: ultimos4(b?.ultimos4),
    titular: texto(b?.titular, 150),
    tipo: b?.tipo === 'debito' ? 'debito' : 'credito',
    limite: limite != null && limite > 0 ? limite : null,
    dia_cargo: dia != null && dia >= 1 && dia <= 31 ? dia : null,
    activa: b?.activa === false ? false : true,
    notas: texto(b?.notas, 2000),
  };
}

/** GET /api/facturacion/tarjetas?mes=YYYY-MM */
export const listTarjetas = async (req: any, res: Response) => {
  try {
    const org = req.organizacionId;
    const hoy = new Date();
    const mes = MES_RE.test(String(req.query.mes || '')) ? String(req.query.mes) : `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    const desde = `${mes}-01`;
    const [{ rows: tarjetas }, { rows: cargos }] = await Promise.all([
      pool.query(
        `SELECT t.*,
                COALESCE((SELECT SUM(c.importe) FROM tesoreria_tarjeta_cargos c
                           WHERE c.tarjeta_id = t.id AND c.fecha >= $2::date AND c.fecha < ($2::date + INTERVAL '1 month')), 0) AS gastado_mes,
                (SELECT COUNT(*) FROM tesoreria_tarjeta_cargos c WHERE c.tarjeta_id = t.id AND NOT c.justificante)::int AS sin_justificante
           FROM tesoreria_tarjetas t WHERE t.organizacion_id = $1
          ORDER BY t.activa DESC, t.nombre`, [org, desde]),
      pool.query(
        `SELECT c.*, c.fecha::text AS fecha, x.anio || '/' || x.num_exp AS expediente_ref, x.descripcion AS expediente_desc,
                a.factura_id AS apunte_factura_id
           FROM tesoreria_tarjeta_cargos c
           LEFT JOIN expedientes x ON x.id = c.expediente_id AND x.organizacion_id = c.organizacion_id
           LEFT JOIN expediente_apuntes a ON a.id = c.apunte_id
          WHERE c.organizacion_id = $1 AND c.fecha >= $2::date AND c.fecha < ($2::date + INTERVAL '1 month')
          ORDER BY c.fecha DESC, c.created_at DESC`, [org, desde]),
    ]);
    const total = r2(cargos.reduce((s, c) => s + Number(c.importe), 0));
    const aClientes = r2(cargos.filter((c) => c.categoria === 'expediente').reduce((s, c) => s + Number(c.importe), 0));
    res.json({
      success: true,
      mes,
      tarjetas: tarjetas.map((t) => ({ ...t, gastado_mes: r2(t.gastado_mes) })),
      cargos,
      resumen: { total, a_clientes: aClientes, despacho: r2(total - aClientes), sin_justificante: cargos.filter((c) => !c.justificante).length },
    });
  } catch (e: any) {
    console.error('listTarjetas', e);
    res.status(500).json({ success: false, error: 'No se pudieron cargar las tarjetas.' });
  }
};

/** POST /api/facturacion/tarjetas */
export const createTarjeta = async (req: any, res: Response) => {
  try {
    const d = datosTarjeta(req.body);
    if (!d.nombre) return res.status(400).json({ success: false, error: 'Ponle un nombre a la tarjeta (por ejemplo, «Visa Sabadell»).' });
    const { rows } = await pool.query(
      `INSERT INTO tesoreria_tarjetas (organizacion_id, nombre, banco, ultimos4, titular, tipo, limite, dia_cargo, activa, notas, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [req.organizacionId, d.nombre, d.banco, d.ultimos4, d.titular, d.tipo, d.limite, d.dia_cargo, d.activa, d.notas, autor(req)]);
    res.status(201).json({ success: true, tarjeta: rows[0] });
  } catch (e: any) {
    console.error('createTarjeta', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar la tarjeta.' });
  }
};

/** PUT /api/facturacion/tarjetas/:id */
export const updateTarjeta = async (req: any, res: Response) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  try {
    const d = datosTarjeta(req.body);
    if (!d.nombre) return res.status(400).json({ success: false, error: 'Ponle un nombre a la tarjeta.' });
    const esperada = versionEsperada(req.body);
    const { rows } = await pool.query(
      `UPDATE tesoreria_tarjetas SET nombre=$1, banco=$2, ultimos4=$3, titular=$4, tipo=$5, limite=$6, dia_cargo=$7, activa=$8, notas=$9, updated_at=NOW()
        WHERE id=$10 AND organizacion_id=$11 AND ${condicionVersion(12)} RETURNING *`,
      [d.nombre, d.banco, d.ultimos4, d.titular, d.tipo, d.limite, d.dia_cargo, d.activa, d.notas, id, req.organizacionId, esperada]);
    if (!rows.length) {
      const { rows: act } = await pool.query(`SELECT * FROM tesoreria_tarjetas WHERE id=$1 AND organizacion_id=$2`, [id, req.organizacionId]);
      if (!act.length) return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' });
      return responderChoque(res, { tipo: 'tarjeta', id, actual: act[0], mensaje: 'Otra persona ha cambiado esta tarjeta mientras la editabas.' });
    }
    res.json({ success: true, tarjeta: rows[0] });
  } catch (e: any) {
    console.error('updateTarjeta', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar la tarjeta.' });
  }
};

/** DELETE /api/facturacion/tarjetas/:id — con cargos ya pasados a expedientes facturados, no se borra: se desactiva. */
export const deleteTarjeta = async (req: any, res: Response) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(`SELECT id FROM tesoreria_tarjetas WHERE id=$1 AND organizacion_id=$2 FOR UPDATE`, [id, req.organizacionId]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' }); }
    const { rows: fact } = await client.query(
      `SELECT 1 FROM tesoreria_tarjeta_cargos c JOIN expediente_apuntes a ON a.id = c.apunte_id
        WHERE c.tarjeta_id = $1 AND a.factura_id IS NOT NULL LIMIT 1`, [id]);
    if (fact.length) {
      await client.query(`UPDATE tesoreria_tarjetas SET activa = FALSE, updated_at = NOW() WHERE id = $1`, [id]);
      await client.query('COMMIT');
      return res.json({ success: true, desactivada: true, mensaje: 'Tiene gastos ya facturados a clientes: se ha desactivado en lugar de borrarla.' });
    }
    // Los apuntes que generó en expedientes (sin facturar) se van con ella.
    await client.query(
      `DELETE FROM expediente_apuntes WHERE id IN (SELECT apunte_id FROM tesoreria_tarjeta_cargos WHERE tarjeta_id = $1 AND apunte_id IS NOT NULL)`, [id]);
    await client.query(`DELETE FROM tesoreria_tarjetas WHERE id = $1`, [id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('deleteTarjeta', e);
    res.status(500).json({ success: false, error: 'No se pudo borrar la tarjeta.' });
  } finally { client.release(); }
};

// ── Cargos ───────────────────────────────────────────────────────────────────

async function datosCargo(req: any, client: any) {
  const b = req.body || {};
  const concepto = texto(b.concepto, 300);
  const importe = r2(b.importe);
  const fecha = FECHA_RE.test(String(b.fecha || '')) ? String(b.fecha) : new Date().toISOString().slice(0, 10);
  let expediente_id: string | null = UUID_RE.test(String(b.expediente_id || '')) ? String(b.expediente_id) : null;
  const categoria = b.categoria === 'expediente' && expediente_id ? 'expediente' : 'despacho';
  if (categoria === 'despacho') expediente_id = null;
  if (expediente_id) {
    const { rows } = await client.query(`SELECT id FROM expedientes WHERE id = $1 AND organizacion_id = $2`, [expediente_id, req.organizacionId]);
    if (!rows.length) return { error: 'Ese expediente no es de este despacho.' };
  }
  if (!concepto) return { error: 'Escribe en qué se gastó.' };
  if (!(importe > 0)) return { error: 'El importe tiene que ser mayor que cero.' };
  return { concepto, importe, fecha, categoria, expediente_id, justificante: !!b.justificante, notas: texto(b.notas, 2000) };
}

const conceptoApunte = (t: any, concepto: string) => `${concepto}${t?.ultimos4 ? ` (tarjeta ····${t.ultimos4})` : ' (pagado con tarjeta)'}`;

/** POST /api/facturacion/tarjetas/:id/cargos */
export const createCargo = async (req: any, res: Response) => {
  const { id } = req.params;
  if (!UUID_RE.test(id)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: tj } = await client.query(`SELECT * FROM tesoreria_tarjetas WHERE id=$1 AND organizacion_id=$2`, [id, req.organizacionId]);
    if (!tj.length) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Tarjeta no encontrada.' }); }
    const d: any = await datosCargo(req, client);
    if (d.error) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, error: d.error }); }
    let apunteId: string | null = null;
    if (d.expediente_id) {
      const { rows: ap } = await client.query(
        `INSERT INTO expediente_apuntes (expediente_id, concepto, tipo, importe, fecha, notas, created_by, categoria)
         VALUES ($1,$2,'cargo',$3,$4,$5,$6,'gasto') RETURNING id`,
        [d.expediente_id, conceptoApunte(tj[0], d.concepto), d.importe, d.fecha, 'Pagado con la tarjeta del despacho', autor(req)]);
      apunteId = ap[0].id;
    }
    const { rows } = await client.query(
      `INSERT INTO tesoreria_tarjeta_cargos (organizacion_id, tarjeta_id, fecha, concepto, importe, categoria, expediente_id, apunte_id, justificante, notas, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *, fecha::text AS fecha`,
      [req.organizacionId, id, d.fecha, d.concepto, d.importe, d.categoria, d.expediente_id, apunteId, d.justificante, d.notas, autor(req)]);
    await client.query('COMMIT');
    res.status(201).json({ success: true, cargo: rows[0] });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('createCargo', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar el cargo.' });
  } finally { client.release(); }
};

/** PUT /api/facturacion/tarjetas/cargos/:cargoId */
export const updateCargo = async (req: any, res: Response) => {
  const { cargoId } = req.params;
  if (!UUID_RE.test(cargoId)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: act } = await client.query(
      `SELECT c.*, c.fecha::text AS fecha, t.ultimos4, a.factura_id AS apunte_factura_id FROM tesoreria_tarjeta_cargos c
         JOIN tesoreria_tarjetas t ON t.id = c.tarjeta_id
         LEFT JOIN expediente_apuntes a ON a.id = c.apunte_id
        WHERE c.id = $1 AND c.organizacion_id = $2 FOR UPDATE OF c`, [cargoId, req.organizacionId]);
    if (!act.length) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Cargo no encontrado.' }); }
    const viejo = act[0];
    const esperada = versionEsperada(req.body);
    if (esperada && Math.abs(new Date(esperada).getTime() - new Date(viejo.updated_at).getTime()) >= 1) {
      await client.query('ROLLBACK');
      return responderChoque(res, { tipo: 'cargo de tarjeta', id: cargoId, actual: viejo, mensaje: 'Otra persona ha cambiado este cargo mientras lo editabas.' });
    }
    const d: any = await datosCargo(req, client);
    if (d.error) { await client.query('ROLLBACK'); return res.status(400).json({ success: false, error: d.error }); }

    // Si ya se facturó al cliente, lo que afecta a la factura no se puede tocar.
    const tocaApunte = viejo.expediente_id !== d.expediente_id || r2(viejo.importe) !== d.importe || viejo.concepto !== d.concepto || viejo.fecha !== d.fecha;
    if (viejo.apunte_factura_id && tocaApunte) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, error: 'Este gasto ya está facturado al cliente: no se puede cambiar el importe, la fecha, el concepto ni el expediente. Sí puedes marcar el ticket o cambiar las notas.' });
    }
    let apunteId: string | null = viejo.apunte_id;
    if (tocaApunte) {
      if (apunteId && viejo.expediente_id === d.expediente_id) {
        await client.query(`UPDATE expediente_apuntes SET concepto=$1, importe=$2, fecha=$3, updated_at=NOW() WHERE id=$4`,
          [conceptoApunte(viejo, d.concepto), d.importe, d.fecha, apunteId]);
      } else {
        if (apunteId) await client.query(`DELETE FROM expediente_apuntes WHERE id = $1`, [apunteId]);
        apunteId = null;
        if (d.expediente_id) {
          const { rows: ap } = await client.query(
            `INSERT INTO expediente_apuntes (expediente_id, concepto, tipo, importe, fecha, notas, created_by, categoria)
             VALUES ($1,$2,'cargo',$3,$4,$5,$6,'gasto') RETURNING id`,
            [d.expediente_id, conceptoApunte(viejo, d.concepto), d.importe, d.fecha, 'Pagado con la tarjeta del despacho', autor(req)]);
          apunteId = ap[0].id;
        }
      }
    }
    const { rows } = await client.query(
      `UPDATE tesoreria_tarjeta_cargos SET fecha=$1, concepto=$2, importe=$3, categoria=$4, expediente_id=$5, apunte_id=$6, justificante=$7, notas=$8, updated_at=NOW()
        WHERE id=$9 RETURNING *, fecha::text AS fecha`,
      [d.fecha, d.concepto, d.importe, d.categoria, d.expediente_id, apunteId, d.justificante, d.notas, cargoId]);
    await client.query('COMMIT');
    res.json({ success: true, cargo: rows[0] });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('updateCargo', e);
    res.status(500).json({ success: false, error: 'No se pudo guardar el cargo.' });
  } finally { client.release(); }
};

/** DELETE /api/facturacion/tarjetas/cargos/:cargoId */
export const deleteCargo = async (req: any, res: Response) => {
  const { cargoId } = req.params;
  if (!UUID_RE.test(cargoId)) return res.status(400).json({ success: false, error: 'ID inválido.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT c.apunte_id, a.factura_id FROM tesoreria_tarjeta_cargos c LEFT JOIN expediente_apuntes a ON a.id = c.apunte_id
        WHERE c.id = $1 AND c.organizacion_id = $2 FOR UPDATE OF c`, [cargoId, req.organizacionId]);
    if (!rows.length) { await client.query('ROLLBACK'); return res.status(404).json({ success: false, error: 'Cargo no encontrado.' }); }
    if (rows[0].factura_id) { await client.query('ROLLBACK'); return res.status(409).json({ success: false, error: 'Este gasto ya está facturado al cliente: no se puede borrar.' }); }
    if (rows[0].apunte_id) await client.query(`DELETE FROM expediente_apuntes WHERE id = $1`, [rows[0].apunte_id]);
    await client.query(`DELETE FROM tesoreria_tarjeta_cargos WHERE id = $1`, [cargoId]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('deleteCargo', e);
    res.status(500).json({ success: false, error: 'No se pudo borrar el cargo.' });
  } finally { client.release(); }
};
