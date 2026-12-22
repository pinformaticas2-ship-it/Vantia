import pool from '../config/database';

// Cifras de cada expediente para la lista y el Dashboard (15/12/2026): próximo
// plazo, última actividad y saldo económico, de todos los expedientes de la
// organización con pocas consultas (agrupadas), en vez de una por expediente.

const n = (v: any) => Number(v || 0);

export interface FilaApunte { categoria: string; tipo: string; total: any; sin_facturar: any }
export interface Economico {
  provision: number; gastos: number; trabajo: number;
  actuaciones: { importe: number; horas: number; n: number };
  honorariosApuntes: number; sinFacturar: number; nSinFacturar: number;
  facturado: number; cobrado: number; nFacturas: number;
  recibido: number; consumido: number; saldo: number; superaProvision: boolean;
}

/**
 * La cuenta del expediente: lo recibido (provisión + cobrado) frente a lo
 * consumido (gastos + trabajo o facturado, lo mayor). La usan la ficha
 * (economicoDe) y las cifras de todos los expedientes, para que coincidan.
 */
export function calcularEconomico(ap: FilaApunte[], a: any, f: any): Economico {
  const suma = (cat: string, tipo?: string) => ap.filter((r) => r.categoria === cat && (!tipo || r.tipo === tipo)).reduce((s, r) => s + n(r.total), 0);
  const provision = suma('provision', 'abono');
  const gastos = suma('gasto', 'cargo');
  const honorariosApuntes = suma('honorario', 'cargo');
  const honorariosApuntesSinFacturar = ap.filter((r) => r.categoria === 'honorario' && r.tipo === 'cargo').reduce((s, r) => s + n(r.sin_facturar), 0);
  a = a || {};
  f = f || {};
  const trabajo = n(a.importe) + honorariosApuntes;
  const recibido = provision + n(f.cobrado);
  const consumido = gastos + Math.max(trabajo, n(f.facturado));
  return {
    provision, gastos, trabajo,
    actuaciones: { importe: n(a.importe), horas: n(a.horas), n: a.n || 0 },
    honorariosApuntes,
    sinFacturar: n(a.sin_facturar) + honorariosApuntesSinFacturar,
    nSinFacturar: (a.n_sin_facturar || 0) + ap.filter((r) => r.categoria === 'honorario' && n(r.sin_facturar) > 0).length,
    facturado: n(f.facturado), cobrado: n(f.cobrado), nFacturas: f.n || 0,
    recibido, consumido,
    saldo: Math.round((recibido - consumido) * 100) / 100,
    // Aviso: lo hecho (trabajo + gastos) supera lo recibido (provisión + cobrado).
    superaProvision: consumido > recibido + 0.005 && (provision > 0 || consumido > 0),
  };
}

export interface IndicadoresExpediente {
  proximo_plazo: string | null;   // YYYY-MM-DD: tarea pendiente o notificación con fecha límite (la más antigua: si está vencida, se ve)
  siguiente_plazo: string | null; // YYYY-MM-DD: el primero de hoy en adelante (aunque haya otros ya vencidos)
  plazos_vencidos: number;        // cuántos plazos pendientes tienen la fecha pasada
  ultima_actividad: string | null; // YYYY-MM-DD
  dias_sin_movimiento: number | null;
  saldo: number;
  sin_facturar: number;
  supera_provision: boolean;
}

/** Cifras de todos los expedientes de la organización (o de los indicados). */
export async function indicadoresDeExpedientes(organizacionId: string, ids?: string[]): Promise<Map<string, IndicadoresExpediente>> {
  const filtro = ids?.length ? `AND x.id = ANY($2::uuid[])` : '';
  const p = ids?.length ? [organizacionId, ids] : [organizacionId];
  const [exps, ap, act, fac, plazos, actividad] = await Promise.all([
    pool.query(`SELECT x.id, to_char(x.fecha_inicio, 'YYYY-MM-DD') AS inicio FROM expedientes x WHERE x.organizacion_id = $1 ${filtro}`, p),
    pool.query(
      `SELECT a.expediente_id, a.categoria, a.tipo, COALESCE(SUM(a.importe),0)::float AS total,
              COALESCE(SUM(a.importe) FILTER (WHERE a.factura_id IS NULL),0)::float AS sin_facturar
         FROM expediente_apuntes a JOIN expedientes x ON x.id = a.expediente_id
        WHERE x.organizacion_id = $1 ${filtro} GROUP BY 1, 2, 3`, p),
    pool.query(
      `SELECT t.expediente_id, COALESCE(SUM(t.importe),0)::float AS importe, COALESCE(SUM(t.horas),0)::float AS horas, COUNT(*)::int AS n,
              COALESCE(SUM(t.importe) FILTER (WHERE t.factura_id IS NULL),0)::float AS sin_facturar,
              COUNT(*) FILTER (WHERE t.factura_id IS NULL AND COALESCE(t.importe,0) > 0)::int AS n_sin_facturar
         FROM client_tasks t JOIN expedientes x ON x.id = t.expediente_id
        WHERE t.organizacion_id = $1 AND x.organizacion_id = $1 AND t.tipo = 'actuacion' ${filtro} GROUP BY 1`, p),
    pool.query(
      `SELECT f.expediente_id, COALESCE(SUM(f.total),0)::float AS facturado,
              COALESCE(SUM(f.total) FILTER (WHERE f.estado = 'cobrada'),0)::float AS cobrado, COUNT(*)::int AS n
         FROM facturacion_facturas f JOIN expedientes x ON x.id = f.expediente_id
        WHERE f.organizacion_id = $1 AND x.organizacion_id = $1 ${filtro} GROUP BY 1`, p).catch(() => ({ rows: [] as any[] })),
    // Próximo plazo: tarea sin completar (no actuación) o notificación pendiente con fecha límite.
    pool.query(
      `SELECT id, to_char(MIN(f), 'YYYY-MM-DD') AS fecha,
              to_char(MIN(f) FILTER (WHERE f >= (NOW() AT TIME ZONE 'Europe/Madrid')::date), 'YYYY-MM-DD') AS siguiente,
              COUNT(*) FILTER (WHERE f < (NOW() AT TIME ZONE 'Europe/Madrid')::date)::int AS vencidos FROM (
         SELECT t.expediente_id AS id, t.plazo AS f FROM client_tasks t JOIN expedientes x ON x.id = t.expediente_id
          WHERE t.organizacion_id = $1 AND x.organizacion_id = $1 AND t.estado <> 'completada' AND COALESCE(t.tipo,'') <> 'actuacion' AND t.plazo IS NOT NULL ${filtro}
         UNION ALL
         SELECT nt.expediente_id, nt.fecha_limite FROM exp_notificaciones nt JOIN expedientes x ON x.id = nt.expediente_id
          WHERE x.organizacion_id = $1 AND nt.estado = 'pendiente' AND nt.fecha_limite IS NOT NULL ${filtro}
       ) z GROUP BY id`, p),
    // Última actividad: actuaciones (por su fecha), notificaciones, apuntes y correos enlazados.
    // No cuentan los adjuntos: una migración los sube todos el mismo día.
    pool.query(
      `SELECT id, to_char(MAX(f), 'YYYY-MM-DD') AS fecha FROM (
         SELECT t.expediente_id AS id, COALESCE(t.plazo, t.created_at::date) AS f FROM client_tasks t JOIN expedientes x ON x.id = t.expediente_id
          WHERE t.organizacion_id = $1 AND x.organizacion_id = $1 AND t.tipo = 'actuacion' ${filtro}
         UNION ALL
         SELECT nt.expediente_id, nt.fecha_recepcion FROM exp_notificaciones nt JOIN expedientes x ON x.id = nt.expediente_id
          WHERE x.organizacion_id = $1 ${filtro}
         UNION ALL
         SELECT a.expediente_id, a.fecha::date FROM expediente_apuntes a JOIN expedientes x ON x.id = a.expediente_id
          WHERE x.organizacion_id = $1 ${filtro}
         UNION ALL
         SELECT e.expediente_id, (e.sent_at AT TIME ZONE 'Europe/Madrid')::date FROM emails e JOIN expedientes x ON x.id = e.expediente_id
          WHERE x.organizacion_id = $1 AND e.is_draft = false ${filtro}
       ) z WHERE f IS NOT NULL AND f <= (NOW() AT TIME ZONE 'Europe/Madrid')::date GROUP BY id`, p).catch(() => ({ rows: [] as any[] })),
  ]);

  const agrupar = <T>(rows: any[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) { const k = String(r.expediente_id); if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
    return m;
  };
  const apPor = agrupar<FilaApunte>(ap.rows);
  const actPor = new Map(act.rows.map((r: any) => [String(r.expediente_id), r]));
  const facPor = new Map(fac.rows.map((r: any) => [String(r.expediente_id), r]));
  const plazoPor = new Map(plazos.rows.map((r: any) => [String(r.id), r as { fecha: string; siguiente: string | null; vencidos: number }]));
  const actividadPor = new Map(actividad.rows.map((r: any) => [String(r.id), r.fecha as string]));
  const hoy = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  const dias = (desde: string) => Math.round((Date.parse(hoy + 'T12:00:00Z') - Date.parse(desde + 'T12:00:00Z')) / 86_400_000);

  const out = new Map<string, IndicadoresExpediente>();
  for (const x of exps.rows) {
    const id = String(x.id);
    const eco = calcularEconomico(apPor.get(id) || [], actPor.get(id), facPor.get(id));
    const inicio: string | null = x.inicio || null;
    const ultima = actividadPor.get(id) || inicio;
    out.set(id, {
      proximo_plazo: plazoPor.get(id)?.fecha || null,
      siguiente_plazo: plazoPor.get(id)?.siguiente || null,
      plazos_vencidos: plazoPor.get(id)?.vencidos || 0,
      ultima_actividad: ultima || null,
      dias_sin_movimiento: ultima ? Math.max(0, dias(ultima)) : null,
      saldo: eco.saldo,
      sin_facturar: Math.round(eco.sinFacturar * 100) / 100,
      supera_provision: eco.superaProvision,
    });
  }
  return out;
}

// ── Cuenta general del cliente (21/12/2026) ──────────────────────────────────
// Apuntes del cliente que no son de un expediente concreto, y sus facturas sin
// expediente. Misma fórmula que la de un expediente (calcularEconomico).
export async function cuentasDeClientes(organizacionId: string, clienteIds?: string[]): Promise<Map<string, Economico>> {
  const filtro = clienteIds?.length ? `AND x.cliente_id = ANY($2::uuid[])` : '';
  const filtroF = clienteIds?.length ? `AND f.client_id::text = ANY($2::text[])` : '';
  const p = clienteIds?.length ? [organizacionId, clienteIds] : [organizacionId];
  const [ap, fac] = await Promise.all([
    pool.query(
      `SELECT x.cliente_id, x.categoria, x.tipo, COALESCE(SUM(x.importe),0)::float AS total,
              COALESCE(SUM(x.importe) FILTER (WHERE x.factura_id IS NULL),0)::float AS sin_facturar
         FROM cliente_apuntes x WHERE x.organizacion_id = $1 ${filtro} GROUP BY 1, 2, 3`, p).catch(() => ({ rows: [] as any[] })),
    pool.query(
      `SELECT f.client_id AS cliente_id, COALESCE(SUM(f.total),0)::float AS facturado,
              COALESCE(SUM(f.total) FILTER (WHERE f.estado = 'cobrada'),0)::float AS cobrado, COUNT(*)::int AS n
         FROM facturacion_facturas f
        WHERE f.organizacion_id = $1 AND f.expediente_id IS NULL AND f.client_id IS NOT NULL ${filtroF} GROUP BY 1`, p).catch(() => ({ rows: [] as any[] })),
  ]);
  const ids = new Set<string>([...ap.rows.map((r: any) => String(r.cliente_id)), ...fac.rows.map((r: any) => String(r.cliente_id))]);
  const out = new Map<string, Economico>();
  for (const id of ids) {
    out.set(id, calcularEconomico(
      ap.rows.filter((r: any) => String(r.cliente_id) === id),
      {},
      fac.rows.find((r: any) => String(r.cliente_id) === id) || {},
    ));
  }
  return out;
}
