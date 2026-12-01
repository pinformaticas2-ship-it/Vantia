import { Request, Response } from 'express';
import pool from '../config/database';
import { configPlazos, calcularVencimiento, avisoAntes, PLAZO_POR_TIPO } from '../services/expedienteFlujo';
import { crearTarea } from './tasksController';
import { emitirConCliente } from '../services/motorAutomatizaciones';

// Recordatorios pendientes de TODOS los expedientes de la organización activa
// (para la campana de notificaciones del topbar -- listNotificaciones de
// arriba es por expediente concreto, esto es la vista agregada "todo lo que
// tengo pendiente"). El frontend decide cuáles mostrar según lo cerca que
// esté fecha_limite, igual que ya hace con las tareas de /api/tasks/me.
export async function listNotificacionesPendientes(req: Request, res: Response) {
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return res.json({ data: [] });
  try {
    const { rows } = await pool.query(
      `SELECT n.id, n.titulo, n.fecha_limite, n.expediente_id,
              e.anio, e.num_exp, e.ref_propia, e.cliente_nombre
         FROM exp_notificaciones n
         JOIN expedientes e ON e.id = n.expediente_id
        WHERE n.estado = 'pendiente' AND e.organizacion_id = $1
        ORDER BY n.fecha_limite ASC NULLS LAST
        LIMIT 100`,
      [organizacionId],
    );
    res.json({ data: rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

export async function listNotificaciones(req: Request, res: Response) {
  const { id } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT n.*, t.estado AS tarea_estado, t.user_id AS tarea_responsable_id, t.titulo AS tarea_titulo
         FROM exp_notificaciones n LEFT JOIN client_tasks t ON t.id = n.task_id
        WHERE n.expediente_id = $1 ORDER BY n.fecha_recepcion DESC, n.created_at DESC`,
      [id]
    );
    res.json({ data: rows });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

// ── Alta de notificación con su plazo encadenado (01/12/2026) ──────────────
// Si viene `plazo_dias`, el servidor calcula el vencimiento (días hábiles con
// los festivos del despacho, o naturales) y, salvo `crear_tarea: false`, crea
// la tarea de plazo —que a su vez se pone sola en la Agenda— para el
// responsable elegido. Todo en una petición, para no dejar la notificación sin
// su plazo si algo falla a medias.
const TIPOS_LEGIBLES: Record<string, string> = {
  cedula_emplazamiento: 'Cédula de emplazamiento', providencia: 'Providencia', auto: 'Auto', sentencia: 'Sentencia',
  diligencia_ordenacion: 'Diligencia de ordenación', decreto: 'Decreto', citacion: 'Citación', requerimiento: 'Requerimiento',
  notificacion: 'Notificación', exhorto: 'Exhorto', otro: 'Otro',
};
const fechaEs = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split('-').reverse().join('/') : '');

export async function createNotificacion(req: Request, res: Response) {
  const { id } = req.params;
  const org = (req as any).organizacionId;
  const { tipo, titulo, descripcion, fecha_recepcion, estado, plazo_dias, plazo_unidad, crear_tarea, responsable_id, accion, email_id, tarea_descripcion } = req.body;
  let { fecha_limite } = req.body;
  const userId = (req as any).auth?.userId || 'SYSTEM';
  if (!titulo || !fecha_recepcion) {
    return res.status(400).json({ error: 'titulo y fecha_recepcion son obligatorios' });
  }
  try {
    const dias = plazo_dias === '' || plazo_dias == null ? null : Math.round(Number(plazo_dias));
    const unidad: 'habiles' | 'naturales' = plazo_unidad === 'naturales' ? 'naturales' : 'habiles';
    if (dias != null && Number.isFinite(dias) && dias >= 0) {
      const cfg = await configPlazos(org);
      fecha_limite = calcularVencimiento(String(fecha_recepcion), dias, unidad, cfg) || fecha_limite;
    }
    const { rows } = await pool.query(
      `INSERT INTO exp_notificaciones (expediente_id, tipo, titulo, descripcion, fecha_recepcion, fecha_limite, estado, created_by, plazo_dias, plazo_unidad, email_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [id, tipo || 'notificacion', titulo, descripcion || null, fecha_recepcion, fecha_limite || null, estado || 'pendiente', userId,
       dias != null && Number.isFinite(dias) ? dias : null, dias != null ? unidad : null, email_id || null]
    );
    const notif = rows[0];

    let tarea: any = null;
    if (notif.fecha_limite && crear_tarea !== false && notif.estado === 'pendiente') {
      const vence = String(fechaIso(notif.fecha_limite));
      const cfg = await configPlazos(org);
      const hoy = new Date().toISOString().slice(0, 10);
      let aviso: string | null = avisoAntes(vence, 3, cfg);
      if (aviso < hoy) aviso = null;
      const que = String(accion || '').trim() || `Plazo: ${titulo}`;
      try {
        tarea = await crearTarea(org, userId, {
          titulo: que.slice(0, 300),
          // La ficha la manda ya en el idioma de quien la usa; si no, en español.
          descripcion: typeof tarea_descripcion === 'string' && tarea_descripcion.trim() ? tarea_descripcion.trim().slice(0, 2000)
            : `${TIPOS_LEGIBLES[notif.tipo] || notif.tipo} notificada el ${fechaEs(fechaIso(notif.fecha_recepcion))}${notif.plazo_dias != null ? ` · ${notif.plazo_dias} días ${notif.plazo_unidad === 'naturales' ? 'naturales' : 'hábiles'}` : ''}.`,
          plazo: vence, fecha_aviso: aviso, tipo: 'plazo_procesal', prioridad: 'alta',
          expediente_id: id, userId: responsable_id || null,
        });
        await pool.query(`UPDATE client_tasks SET notificacion_id = $1 WHERE id = $2`, [notif.id, tarea.id]);
        await pool.query(`UPDATE exp_notificaciones SET task_id = $1 WHERE id = $2`, [tarea.id, notif.id]);
        notif.task_id = tarea.id;
      } catch (e: any) {
        console.error('Plazo de la notificación sin tarea:', e?.message || e);
      }
    }

    const { rows: [exp] } = await pool.query(`SELECT anio, num_exp, descripcion, cliente_id FROM expedientes WHERE id = $1`, [id]);
    emitirConCliente(org, 'notificacion.recibida', {
      notificacion: { id: notif.id, tipo: TIPOS_LEGIBLES[notif.tipo] || notif.tipo, titulo: notif.titulo, fecha: fechaEs(fechaIso(notif.fecha_recepcion)), vence: fechaEs(fechaIso(notif.fecha_limite)) },
      expediente: { id, ref: exp ? `${exp.anio}/${exp.num_exp}` : '', descripcion: exp?.descripcion || '' },
    }, { clienteId: exp?.cliente_id || null, expedienteId: id }, userId);

    res.status(201).json({ data: { ...notif, tarea } });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

// pg devuelve DATE como Date construido en hora local; se lee con getters locales.
function fechaIso(v: any): string | null {
  if (!v) return null;
  if (v instanceof Date) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  return String(v).slice(0, 10);
}

export async function updateNotificacion(req: Request, res: Response) {
  const { id, nid } = req.params;
  const { tipo, titulo, descripcion, fecha_recepcion, fecha_limite, estado } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE exp_notificaciones
       SET tipo=$1, titulo=$2, descripcion=$3, fecha_recepcion=$4, fecha_limite=$5, estado=$6
       WHERE id=$7 AND expediente_id=$8 RETURNING *`,
      [tipo, titulo, descripcion || null, fecha_recepcion, fecha_limite || null, estado, nid, id]
    );
    if (!rows.length) return res.status(404).json({ error: 'No encontrada' });
    const n = rows[0];
    // La tarea de su plazo va a la par: respondida/archivada → tarea hecha;
    // si cambia la fecha límite, la tarea (y su evento de Agenda) también.
    if (n.task_id) {
      const hecha = n.estado !== 'pendiente';
      const { rows: [t] } = await pool.query(
        `UPDATE client_tasks SET estado = CASE WHEN $2 THEN 'completada' WHEN estado = 'completada' THEN 'pendiente' ELSE estado END,
                plazo = COALESCE($3::date, plazo), updated_at = NOW()
          WHERE id = $1 AND expediente_id = $4 RETURNING agenda_event_id, estado`,
        [n.task_id, hecha, n.fecha_limite, id]);
      if (t?.agenda_event_id) {
        await pool.query(
          `UPDATE agenda_events SET status = $2,
                  start_at = CASE WHEN $3::date IS NULL THEN start_at ELSE ($3::date + TIME '08:00') AT TIME ZONE 'UTC' END,
                  end_at   = CASE WHEN $3::date IS NULL THEN end_at   ELSE ($3::date + TIME '18:00') AT TIME ZONE 'UTC' END,
                  updated_at = NOW()
            WHERE id = $1 AND source = 'task-sync'`,
          [t.agenda_event_id, t.estado === 'completada' ? 'completado' : 'pendiente', n.fecha_limite]);
      }
    }
    res.json({ data: n });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

// GET /api/expedientes/plazos/calcular?desde=2026-12-01&dias=20&unidad=habiles
export async function calcularPlazo(req: Request, res: Response) {
  const org = (req as any).organizacionId;
  const desde = String(req.query.desde || '').slice(0, 10);
  const dias = Number(req.query.dias);
  const unidad = req.query.unidad === 'naturales' ? 'naturales' : 'habiles';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !Number.isFinite(dias)) return res.status(400).json({ error: 'Fecha o días no válidos' });
  try {
    const cfg = await configPlazos(org);
    const vence = calcularVencimiento(desde, dias, unidad, cfg);
    res.json({ data: { vence, aviso: vence ? avisoAntes(vence, 3, cfg) : null, excluirAgosto: cfg.excluirAgosto, excluirNavidad: cfg.excluirNavidad, festivosPropios: cfg.festivos.size } });
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}

// GET/PUT /api/expedientes/plazos/config — festivos locales y criterios del despacho
export async function verConfigPlazos(req: Request, res: Response) {
  const org = (req as any).organizacionId;
  try {
    const cfg = await configPlazos(org);
    const { rows } = await pool.query(`SELECT to_char(fecha,'YYYY-MM-DD') AS fecha, nombre FROM org_festivos WHERE organizacion_id = $1 ORDER BY fecha`, [org]);
    res.json({ data: { excluir_agosto: cfg.excluirAgosto, excluir_navidad: cfg.excluirNavidad, festivos: rows, sugerencias: PLAZO_POR_TIPO } });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
}

export async function guardarConfigPlazos(req: Request, res: Response) {
  const org = (req as any).organizacionId;
  const rol = (req as any).organizacionRol;
  if (rol && !['propietario', 'admin'].includes(rol)) return res.status(403).json({ error: 'Solo un administrador del despacho puede cambiar los festivos.' });
  const { excluir_agosto, excluir_navidad, festivos } = req.body || {};
  const lista = (Array.isArray(festivos) ? festivos : [])
    .map((f: any) => ({ fecha: String(f?.fecha || '').slice(0, 10), nombre: String(f?.nombre || '').trim().slice(0, 120) || null }))
    .filter((f: any) => /^\d{4}-\d{2}-\d{2}$/.test(f.fecha)).slice(0, 300);
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query(
      `INSERT INTO org_plazos_config (organizacion_id, excluir_agosto, excluir_navidad) VALUES ($1,$2,$3)
       ON CONFLICT (organizacion_id) DO UPDATE SET excluir_agosto = EXCLUDED.excluir_agosto, excluir_navidad = EXCLUDED.excluir_navidad, updated_at = NOW()`,
      [org, excluir_agosto !== false, excluir_navidad !== false]);
    await db.query(`DELETE FROM org_festivos WHERE organizacion_id = $1`, [org]);
    for (const f of lista) {
      await db.query(`INSERT INTO org_festivos (organizacion_id, fecha, nombre) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [org, f.fecha, f.nombre]);
    }
    await db.query('COMMIT');
  } catch (e: any) {
    await db.query('ROLLBACK').catch(() => {});
    return res.status(500).json({ error: e.message });
  } finally { db.release(); }
  return verConfigPlazos(req, res);
}

export async function deleteNotificacion(req: Request, res: Response) {
  const { id, nid } = req.params;
  try {
    await pool.query(`DELETE FROM exp_notificaciones WHERE id=$1 AND expediente_id=$2`, [nid, id]);
    res.status(204).end();
  } catch (e: any) {
    res.status(500).json({ error: e.message });
  }
}
