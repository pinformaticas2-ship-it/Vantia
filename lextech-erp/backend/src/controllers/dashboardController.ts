import { Response } from 'express';
import pool from '../config/database';
import { resolveEffectivePermission, nivelCubre } from '../config/permissions';

// Dashboard «Hoy» (15/12/2026): lo que hay que mirar al empezar el día, en
// una sola petición. Las tareas son siempre las de quien mira (igual que
// /api/tasks/me); lo del despacho (notificaciones, firmas, indicadores) solo
// de la organización activa y si tiene permiso de ver Expedientes / Clientes.

const HOY = `(NOW() AT TIME ZONE 'Europe/Madrid')::date`;
const REF_EXP = `COALESCE(NULLIF(x.ref_expediente, ''), x.anio::text || '/' || x.num_exp::text)`;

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
    const q = (sql: string, p: any[]) => pool.query(sql, p).then((r) => r.rows);
    const nada = Promise.resolve([] as any[]);

    const [cuentas, tareas, notificaciones, firmas, indExp, indCli] = await Promise.all([
      q(`SELECT COUNT(*) FILTER (WHERE estado <> 'completada' AND plazo < ${HOY})::int AS vencidas,
                COUNT(*) FILTER (WHERE estado <> 'completada' AND plazo >= ${HOY} AND plazo <= ${HOY} + 7)::int AS semana,
                COUNT(*) FILTER (WHERE estado = 'urgente')::int AS urgentes,
                COUNT(*) FILTER (WHERE estado = 'pendiente')::int AS pendientes,
                COUNT(*) FILTER (WHERE estado = 'completada')::int AS hechas
           FROM client_tasks
          WHERE user_id = $1 AND organizacion_id = $2 AND COALESCE(tipo, '') <> 'actuacion'`, [uid, org]),
      // Vencidas, las de los próximos 7 días y las urgentes sin fecha
      q(`SELECT ct.id, ct.titulo, to_char(ct.plazo, 'YYYY-MM-DD') AS plazo, ct.tipo, ct.estado, ct.prioridad,
                ct.expediente_id, ${REF_EXP} AS expediente_ref, x.descripcion AS expediente_desc,
                COALESCE(e.commercial_name, NULLIF(TRIM(COALESCE(e.first_name, '') || ' ' || COALESCE(e.last_name, '')), ''), ct.client_name) AS cliente
           FROM client_tasks ct
           LEFT JOIN expedientes x ON x.id = ct.expediente_id AND x.organizacion_id = ct.organizacion_id
           LEFT JOIN entities e ON e.id = ct.client_id
          WHERE ct.user_id = $1 AND ct.organizacion_id = $2
            AND ct.estado <> 'completada' AND COALESCE(ct.tipo, '') <> 'actuacion'
            AND (ct.plazo <= ${HOY} + 7 OR (ct.plazo IS NULL AND ct.estado = 'urgente'))
          ORDER BY ct.plazo ASC NULLS LAST, ct.created_at DESC
          LIMIT 40`, [uid, org]),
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
    ]);

    // Plazos: las tareas que son plazos (procesales o con fecha límite) y las
    // notificaciones pendientes con fecha límite, juntas y por fecha.
    const plazos = [
      ...tareas.filter((x: any) => x.plazo && /plazo/i.test(String(x.tipo || ''))).map((x: any) => ({ ...x, origen: 'tarea', fecha: x.plazo })),
      ...notificaciones.filter((n: any) => n.fecha_limite).map((n: any) => ({ ...n, origen: 'notificacion', fecha: n.fecha_limite })),
    ].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).slice(0, 15);

    res.json({
      success: true,
      data: {
        hoy: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date()),
        tareas: { ...(cuentas[0] || {}), lista: tareas },
        plazos,
        notificaciones,
        firmas,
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
