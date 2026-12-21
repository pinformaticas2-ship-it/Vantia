import { Response } from 'express';
import pool from '../config/database';
import { resolveEffectivePermission, nivelCubre } from '../config/permissions';
import { cuentasDeClientes, indicadoresDeExpedientes, IndicadoresExpediente } from '../services/expedientesIndicadores';
import { REMITENTE_JUZGADO } from './expedienteFlujoController';
import { resolveUserName } from './activityController';

// Dashboard «Hoy» (15/12/2026): lo que hay que mirar al empezar el día, en
// una sola petición.
//  · Tareas y plazos: los de quien mira (igual que /api/tasks/me) o, con
//    ?ambito=despacho y siendo propietario/admin, los de todo el despacho.
//  · Notificaciones, firmas, indicadores y expedientes parados: de la
//    organización activa, si tiene permiso de ver Expedientes / Clientes.
//  · Pendiente de cobro: solo propietario/admin (como el widget de Facturación).
//  · Correos del juzgado sin apuntar: solo los del buzón de quien mira.

const HOY = `(NOW() AT TIME ZONE 'Europe/Madrid')::date`;
const REF_EXP = `COALESCE(NULLIF(x.ref_expediente, ''), x.anio::text || '/' || x.num_exp::text)`;
const DIAS_PARADO = 60;

// Las cifras de cada expediente se calculan con varias consultas agrupadas: con
// mucha gente con el Dashboard abierto (se refresca cada minuto) se reutilizan
// durante un minuto por organización.
const cacheInd = new Map<string, { t: number; m: Promise<Map<string, IndicadoresExpediente>> }>();
function indicadoresCache(org: string) {
  const c = cacheInd.get(org);
  if (c && Date.now() - c.t < 60_000) return c.m;
  const m = indicadoresDeExpedientes(org);
  cacheInd.set(org, { t: Date.now(), m });
  m.catch(() => cacheInd.delete(org));
  if (cacheInd.size > 500) for (const k of [...cacheInd.keys()].slice(0, 100)) cacheInd.delete(k);
  return m;
}

export async function verHoy(req: any, res: Response) {
  const uid = req.auth?.userId;
  const org = req.organizacionId;
  const rol = req.organizacionRol;
  if (!uid || !org) return res.status(401).json({ success: false, error: 'No autenticado' });

  try {
    const [nivelExp, nivelCli] = await Promise.all([
      resolveEffectivePermission(org, uid, rol, 'expedientes').catch(() => 'ninguno' as const),
      resolveEffectivePermission(org, uid, rol, 'clientes').catch(() => 'ninguno' as const),
    ]);
    const verExp = nivelCubre(nivelExp, 'lectura');
    const verCli = nivelCubre(nivelCli, 'lectura');
    const gestor = rol === 'propietario' || rol === 'admin';
    const despacho = gestor && req.query.ambito === 'despacho';
    const q = (sql: string, p: any[]) => pool.query(sql, p).then((r) => r.rows);
    const nada = Promise.resolve([] as any[]);
    // De quién son las tareas: las mías o, en la vista de despacho, las de todos.
    const deQuien = despacho ? `$1::text IS NOT NULL` : `ct.user_id = $1`;

    const [cuentas, tareas, notificaciones, firmas, indExp, indCli, correosJuzgado] = await Promise.all([
      q(`SELECT COUNT(*) FILTER (WHERE estado <> 'completada' AND plazo < ${HOY})::int AS vencidas,
                COUNT(*) FILTER (WHERE estado <> 'completada' AND plazo >= ${HOY} AND plazo <= ${HOY} + 7)::int AS semana,
                COUNT(*) FILTER (WHERE estado = 'urgente')::int AS urgentes,
                COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
                COUNT(*) FILTER (WHERE estado = 'completada')::int AS hechas
           FROM client_tasks ct
          WHERE ${deQuien} AND ct.organizacion_id = $2 AND COALESCE(ct.tipo, '') <> 'actuacion'`, [uid, org]),
      // Vencidas, las de los próximos 7 días y las urgentes sin fecha
      q(`SELECT ct.id, ct.titulo, to_char(ct.plazo, 'YYYY-MM-DD') AS plazo, ct.tipo, ct.estado, ct.prioridad, ct.user_id,
                ct.expediente_id, ${REF_EXP} AS expediente_ref, x.descripcion AS expediente_desc,
                COALESCE(e.commercial_name, NULLIF(TRIM(COALESCE(e.first_name, '') || ' ' || COALESCE(e.last_name, '')), ''), ct.client_name) AS cliente
           FROM client_tasks ct
           LEFT JOIN expedientes x ON x.id = ct.expediente_id AND x.organizacion_id = ct.organizacion_id
           LEFT JOIN entities e ON e.id = ct.client_id
          WHERE ${deQuien} AND ct.organizacion_id = $2
            AND ct.estado <> 'completada' AND COALESCE(ct.tipo, '') <> 'actuacion'
            AND (ct.plazo <= ${HOY} + 7 OR (ct.plazo IS NULL AND ct.estado = 'urgente'))
          ORDER BY ct.plazo ASC NULLS LAST, ct.created_at DESC
          LIMIT ${despacho ? 120 : 40}`, [uid, org]),
      verExp ? q(`SELECT n.id, n.titulo, n.tipo, to_char(n.fecha_recepcion, 'YYYY-MM-DD') AS recibida,
                         to_char(n.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
                         n.expediente_id, ${REF_EXP} AS expediente_ref, x.descripcion AS expediente_desc
                    FROM exp_notificaciones n
                    JOIN expedientes x ON x.id = n.expediente_id
                   WHERE x.organizacion_id = $1 AND n.estado = 'pendiente'
                   ORDER BY n.fecha_limite ASC NULLS LAST, n.fecha_recepcion DESC
                   LIMIT 15`, [org]) : nada,
      verExp ? q(`SELECT f.id, f.documento, f.firmante_nombre, to_char(f.expires_at, 'YYYY-MM-DD') AS caduca,
                         f.expediente_id, ${REF_EXP} AS expediente_ref
                    FROM firmas_documentos f
                    JOIN expedientes x ON x.id = f.expediente_id
                   WHERE f.organizacion_id = $1 AND x.organizacion_id = $1 AND f.estado = 'pendiente' AND f.expires_at > NOW()
                   ORDER BY f.expires_at ASC
                   LIMIT 10`, [org]).catch(() => []) : nada,
      verExp ? q(`SELECT COUNT(*) FILTER (WHERE estado = 'abierto')::int AS abiertos,
                         COUNT(*) FILTER (WHERE date_trunc('month', created_at AT TIME ZONE 'Europe/Madrid') = date_trunc('month', NOW() AT TIME ZONE 'Europe/Madrid'))::int AS nuevos_mes
                    FROM expedientes WHERE organizacion_id = $1`, [org]) : nada,
      verCli ? q(`SELECT COUNT(*)::int AS total,
                         COUNT(*) FILTER (WHERE date_trunc('month', created_at AT TIME ZONE 'Europe/Madrid') = date_trunc('month', NOW() AT TIME ZONE 'Europe/Madrid'))::int AS nuevos_mes
                    FROM entities WHERE organizacion_id = $1`, [org]) : nada,
      // Correos del juzgado de mi buzón (30 días) que no se han apuntado como notificación
      q(`SELECT e.id, e.subject, e.from_name, e.from_email, e.sent_at, e.expediente_id,
                ${REF_EXP} AS expediente_ref
           FROM emails e
           LEFT JOIN expedientes x ON x.id = e.expediente_id AND x.organizacion_id = $2
          WHERE e.user_id = $1 AND e.is_draft = false AND upper(COALESCE(e.folder, 'INBOX')) = 'INBOX'
            AND e.sent_at > NOW() - INTERVAL '30 days'
            AND (e.account_id IN (SELECT id FROM email_accounts WHERE organizacion_id = $2)
                 OR e.gmail_profile_id IN (SELECT id FROM email_oauth_profiles WHERE organizacion_id = $2))
            AND ${REMITENTE_JUZGADO}
            AND NOT EXISTS (SELECT 1 FROM exp_notificaciones nn WHERE nn.email_id = e.id)
          ORDER BY e.sent_at DESC LIMIT 10`, [uid, org]).catch(() => [] as any[]),
    ]);

    // Nombre del responsable de cada tarea (vista de despacho)
    if (despacho) {
      const ids = [...new Set(tareas.map((x: any) => x.user_id).filter(Boolean))] as string[];
      const nombres = new Map<string, string>();
      await Promise.all(ids.map(async (id) => nombres.set(id, (await resolveUserName(id).catch(() => null)) || id)));
      for (const x of tareas) x.responsable = x.user_id ? nombres.get(x.user_id) || null : null;
    }

    // Plazos: las tareas que son plazos (procesales o con fecha límite) y las
    // notificaciones pendientes con fecha límite, juntas y por fecha.
    const plazos = [
      ...tareas.filter((x: any) => x.plazo && /plazo/i.test(String(x.tipo || ''))).map((x: any) => ({ ...x, origen: 'tarea', fecha: x.plazo })),
      ...notificaciones.filter((n: any) => n.fecha_limite).map((n: any) => ({ ...n, origen: 'notificacion', fecha: n.fecha_limite })),
    ].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).slice(0, despacho ? 40 : 15);

    // Expedientes parados y pendiente de cobro (cifras por expediente)
    let parados: any[] = [];
    let cobros: { lista: any[]; total_pendiente: number; total_sin_facturar: number } | null = null;
    if (verExp) {
      const ind = await indicadoresCache(org).catch(() => new Map<string, IndicadoresExpediente>());
      const { rows: exps } = await pool.query(
        `SELECT x.id, ${REF_EXP} AS ref, x.descripcion, x.estado, x.abogado_propio, x.abogado_user_id, x.cliente_nombre
           FROM expedientes x WHERE x.organizacion_id = $1 AND x.estado = 'abierto'`, [org]);
      const conInd = exps.map((x: any) => ({ ...x, ...(ind.get(String(x.id)) || {}) }));
      parados = conInd
        .filter((x: any) => Number(x.dias_sin_movimiento) >= DIAS_PARADO)
        .sort((a: any, b: any) => b.dias_sin_movimiento - a.dias_sin_movimiento)
        .slice(0, 8)
        .map((x: any) => ({ id: x.id, ref: x.ref, descripcion: x.descripcion, cliente: x.cliente_nombre, abogado: x.abogado_propio, mio: x.abogado_user_id === uid, dias: x.dias_sin_movimiento, ultima_actividad: x.ultima_actividad }));
      if (gestor) {
        // Cuenta general de cada cliente (lo que no es de un expediente): una
        // fila por cliente, contada una sola vez (21/12/2026).
        const cuentas = await cuentasDeClientes(org).catch(() => new Map());
        let generales: any[] = [];
        if (cuentas.size) {
          const { rows: nombres } = await pool.query(
            `SELECT id, TRIM(COALESCE(NULLIF(commercial_name, ''), first_name || COALESCE(' ' || last_name, ''))) AS nombre
               FROM entities WHERE organizacion_id = $1 AND id = ANY($2::uuid[])`, [org, [...cuentas.keys()]]);
          const nom = new Map(nombres.map((r: any) => [String(r.id), r.nombre]));
          generales = [...cuentas.entries()].filter(([id]) => nom.has(id)).map(([id, c]: [string, any]) => ({
            id, cliente_id: id, es_cliente: true, ref: 'Cuenta del cliente', descripcion: 'Cuenta general (sin expediente)',
            cliente_nombre: nom.get(id), saldo: c.saldo, sin_facturar: Math.round(c.sinFacturar * 100) / 100,
          }));
        }
        const deudas = [...conInd, ...generales].filter((x: any) => Number(x.saldo) < -0.005 || Number(x.sin_facturar) > 0.005);
        cobros = {
          lista: deudas
            .sort((a: any, b: any) => (Math.max(-a.saldo, a.sin_facturar)) < (Math.max(-b.saldo, b.sin_facturar)) ? 1 : -1)
            .slice(0, 8)
            .map((x: any) => ({ id: x.id, ref: x.ref, descripcion: x.descripcion, cliente: x.cliente_nombre, saldo: x.saldo, sin_facturar: x.sin_facturar, es_cliente: !!x.es_cliente })),
          total_pendiente: Math.round(deudas.reduce((s: number, x: any) => s + Math.max(0, -Number(x.saldo || 0)), 0) * 100) / 100,
          total_sin_facturar: Math.round(deudas.reduce((s: number, x: any) => s + Number(x.sin_facturar || 0), 0) * 100) / 100,
        };
      }
    }

    res.json({
      success: true,
      data: {
        hoy: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()),
        ambito: despacho ? 'despacho' : 'mio',
        puedeVerDespacho: gestor,
        tareas: { ...(cuentas[0] || {}), lista: tareas },
        plazos,
        notificaciones,
        firmas,
        correosJuzgado,
        parados,
        cobros,
        indicadores: {
          expedientes: verExp ? indExp[0] || null : null,
          clientes: verCli ? indCli[0] || null : null,
        },
      },
    });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e.message });
  }
}
