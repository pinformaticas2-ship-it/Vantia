import { Request, Response } from 'express';
import path from 'path';
import dns from 'dns/promises';
import net from 'net';
import pool from '../config/database';
import { sendPushToUsers } from '../utils/webPush';
import { resolveUserName } from './activityController';
import { avisarOrganizacionChat } from '../utils/chatRealtime';
import { mencionaA, prefsDe } from '../utils/avisoPreferencias';

// ── helpers ──────────────────────────────────────────────────────────────────
const ok  = (res: Response, data: any, status = 200) => res.status(status).json({ success: true,  data });
const err = (res: Response, msg: string, status = 500) => res.status(status).json({ success: false, error: msg });
const resolveAuthDisplayName = (auth: any) => {
  const claims = auth?.sessionClaims || {};
  const nameParts = [claims.first_name, claims.last_name].filter(Boolean);
  const resolved = [
    claims.name,
    nameParts.length ? nameParts.join(' ') : null,
    claims.username,
    claims.email,
  ].find(value => typeof value === 'string' && value.trim());
  return resolved || 'Sin nombre';
};
// Las respuestas en hilo no cuentan como "sin leer" de la conversación (como
// en Slack): se ven en el hilo, y a quien participa le llega el aviso.
const unreadCountExpr = (userParam = '$1') => `
  (SELECT COUNT(*) FROM chat_mensajes msg
    WHERE msg.canal_id = c.id
      AND msg.deleted_at IS NULL
      AND msg.hilo_id IS NULL
      AND msg.user_id != ${userParam}
      AND (m.last_read_at IS NULL OR msg.created_at > m.last_read_at)
  )::int
`;

// ── Aislamiento por organización ────────────────────────────────────────────
// El chat interno era global (compartido por todas las organizaciones) desde
// que existe -- se quedó fuera de la Fase 1 de multi-organización a
// propósito. Estos guards comprueban que el canal/mensaje sobre el que se
// pide una acción pertenece de verdad a la organización activa de quien la
// pide, para no operar (ni siquiera leer) sobre datos de otra organización.
async function assertCanalInOrg(canalId: string, organizacionId: string | undefined): Promise<boolean> {
  if (!canalId || !organizacionId) return false;
  const { rows } = await pool.query(`SELECT 1 FROM chat_canales WHERE id = $1 AND organizacion_id = $2`, [canalId, organizacionId]);
  return rows.length > 0;
}
async function assertMensajeInOrg(mensajeId: string, organizacionId: string | undefined): Promise<boolean> {
  if (!mensajeId || !organizacionId) return false;
  const { rows } = await pool.query(`
    SELECT 1 FROM chat_mensajes m JOIN chat_canales c ON c.id = m.canal_id
    WHERE m.id = $1 AND c.organizacion_id = $2
  `, [mensajeId, organizacionId]);
  return rows.length > 0;
}
/** Además de ser de la organización, un canal privado o un mensaje directo
 *  solo lo puede leer o escribir quien es miembro (antes bastaba con conocer
 *  su id). Los públicos se pueden ver sin haberse unido. */
async function puedeUsarCanal(canalId: string, organizacionId: string | undefined, userId: string): Promise<boolean> {
  if (!canalId || !organizacionId) return false;
  const { rows } = await pool.query(
    `SELECT c.tipo, EXISTS (SELECT 1 FROM chat_miembros mb WHERE mb.canal_id = c.id AND mb.user_id = $3) AS miembro
       FROM chat_canales c WHERE c.id = $1 AND c.organizacion_id = $2`,
    [canalId, organizacionId, userId],
  );
  if (!rows.length) return false;
  return rows[0].miembro || (rows[0].tipo !== 'privado' && rows[0].tipo !== 'directo');
}

/** Un mensaje con sus reacciones, la cita a la que responde y el resumen de
 *  su hilo (cuántas respuestas, la última y quién ha contestado). */
const SEL_MENSAJE = `
  SELECT m.*,
    (SELECT json_agg(json_build_object('emoji', r.emoji, 'user_id', r.user_id, 'user_name', r.user_name))
       FROM chat_reacciones r WHERE r.mensaje_id = m.id) AS reacciones,
    (SELECT row_to_json(r2.*) FROM chat_mensajes r2 WHERE r2.id = m.reply_to_id AND r2.canal_id = m.canal_id) AS reply_to,
    h.respuestas, h.ultima_respuesta_at, h.hilo_autores
  FROM chat_mensajes m
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS respuestas, MAX(hr.created_at) AS ultima_respuesta_at,
      (SELECT json_agg(a) FROM (
         SELECT DISTINCT ON (ha.user_id) ha.user_id, ha.user_name, ha.avatar_url
           FROM chat_mensajes ha WHERE ha.hilo_id = m.id AND ha.deleted_at IS NULL
          ORDER BY ha.user_id, ha.created_at DESC LIMIT 4) a) AS hilo_autores
      FROM chat_mensajes hr WHERE hr.hilo_id = m.id AND hr.deleted_at IS NULL
  ) h ON true
`;

// ── Canales ───────────────────────────────────────────────────────────────────

export async function getCanales(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(`
      SELECT
        c.id, c.nombre, c.descripcion, c.tipo, c.foto_url,
        c.expediente_id, c.cliente_id, c.archivado, c.created_at,
        m.last_read_at, m.role_label, m.status AS my_status, m.silenciado,
        ${unreadCountExpr('$1')} AS no_leidos,
        (SELECT contenido FROM chat_mensajes msg
          WHERE msg.canal_id = c.id AND msg.deleted_at IS NULL AND msg.hilo_id IS NULL
          ORDER BY msg.created_at DESC LIMIT 1
        ) AS ultimo_mensaje,
        (SELECT user_name FROM chat_mensajes msg
          WHERE msg.canal_id = c.id AND msg.deleted_at IS NULL AND msg.hilo_id IS NULL
          ORDER BY msg.created_at DESC LIMIT 1
        ) AS ultimo_mensaje_autor,
        (SELECT created_at FROM chat_mensajes msg
          WHERE msg.canal_id = c.id AND msg.deleted_at IS NULL AND msg.hilo_id IS NULL
          ORDER BY msg.created_at DESC LIMIT 1
        ) AS ultimo_mensaje_at,
        (SELECT COUNT(*) FROM chat_miembros WHERE canal_id = c.id)::int AS total_miembros,
        (SELECT dm.user_id
          FROM chat_miembros dm
          WHERE dm.canal_id = c.id AND dm.user_id != $1
          ORDER BY dm.joined_at ASC
          LIMIT 1
        ) AS dm_target_user_id,
        (SELECT dm.user_name
          FROM chat_miembros dm
          WHERE dm.canal_id = c.id AND dm.user_id != $1
          ORDER BY dm.joined_at ASC
          LIMIT 1
        ) AS dm_target_user_name,
        (SELECT dm.avatar_url
          FROM chat_miembros dm
          WHERE dm.canal_id = c.id AND dm.user_id != $1
          ORDER BY dm.joined_at ASC
          LIMIT 1
        ) AS dm_target_avatar_url
      FROM chat_canales c
      JOIN chat_miembros m ON m.canal_id = c.id AND m.user_id = $1
      WHERE c.archivado = false AND c.organizacion_id = $2
      ORDER BY COALESCE(c.updated_at, c.created_at) DESC, c.nombre ASC
    `, [userId, (req as any).organizacionId]);

    // El nombre/avatar guardados en chat_miembros son una foto fija tomada al crear
    // el DM; si en ese momento Clerk no tenía nombre (o el usuario lo cambió después),
    // se queda obsoleto para siempre. Lo refrescamos aquí con el valor actual de Clerk.
    try {
      const liveUsers = await getCachedSystemUsers();
      const liveBysId = new Map(liveUsers.map((u: any) => [u.user_id, u]));
      for (const row of rows) {
        if (row.dm_target_user_id) {
          const live = liveBysId.get(row.dm_target_user_id);
          if (live?.user_name) {
            row.dm_target_user_name = live.user_name;
            row.dm_target_avatar_url = live.avatar_url ?? row.dm_target_avatar_url;
          }
        }
      }
    } catch {
      // si falla el refresco, seguimos con los valores guardados en BD
    }

    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function createCanal(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  if (!userId) return err(res, 'No autenticado', 401);
  const { nombre, descripcion, tipo = 'publico', expediente_id, cliente_id } = req.body;
  if (!nombre?.trim()) return err(res, 'Nombre requerido', 400);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'Organización no resuelta', 400);
  try {
    const { rows } = await pool.query(`
      INSERT INTO chat_canales (nombre, descripcion, tipo, expediente_id, cliente_id, created_by, organizacion_id)
      VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *
    `, [nombre.trim(), descripcion || null, tipo, expediente_id || null, cliente_id || null, userId, organizacionId]);
    const canal = rows[0];
    await pool.query(`
      INSERT INTO chat_miembros (canal_id, user_id, user_name, avatar_url, role, role_label, last_read_at)
      VALUES ($1, $2, $3, $4, 'admin', 'Administrador', NOW())
      ON CONFLICT (canal_id, user_id) DO NOTHING
    `, [canal.id, userId, userName, avatarUrl]);
    return ok(res, canal, 201);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function updateCanal(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { nombre, descripcion } = req.body;
  // Foto del grupo: solo una imagen subida al chat (/api/chat/uploads/image);
  // null la quita. Sin la clave en el body, no se toca.
  const cambiaFoto = Object.prototype.hasOwnProperty.call(req.body || {}, 'foto_url');
  const fotoUrl = cambiaFoto ? (req.body.foto_url ?? null) : null;
  if (cambiaFoto && fotoUrl !== null && (typeof fotoUrl !== 'string' || !/^\/uploads\/chat\/[\w.-]+\.(png|jpe?g|gif|webp)$/i.test(fotoUrl))) {
    return err(res, 'Foto no válida', 400);
  }
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    if (cambiaFoto) {
      const { rows: miembro } = await pool.query(
        `SELECT c.tipo FROM chat_canales c JOIN chat_miembros m ON m.canal_id = c.id AND m.user_id = $2 WHERE c.id = $1`,
        [id, userId],
      );
      if (!miembro.length) return err(res, 'Solo los miembros del grupo pueden cambiar su foto', 403);
      if (miembro[0].tipo === 'directo') return err(res, 'Los mensajes directos usan la foto de la persona', 400);
    }
    const { rows } = await pool.query(`
      UPDATE chat_canales SET nombre = COALESCE($1, nombre), descripcion = COALESCE($2, descripcion),
        foto_url = CASE WHEN $4 THEN $5 ELSE foto_url END, updated_at = NOW()
      WHERE id = $3 RETURNING *
    `, [nombre?.trim() || null, descripcion ?? null, id, cambiaFoto, fotoUrl]);
    if (!rows.length) return err(res, 'Canal no encontrado', 404);
    return ok(res, rows[0]);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function archivarCanal(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    await pool.query(`UPDATE chat_canales SET archivado = true WHERE id = $1`, [id]);
    return ok(res, { id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function marcarLeido(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    await pool.query(`UPDATE chat_miembros SET last_read_at = NOW() WHERE canal_id = $1 AND user_id = $2`, [id, userId]);
    return ok(res, { ok: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function marcarTodoLeido(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  try {
    await pool.query(`UPDATE chat_miembros SET last_read_at = NOW() WHERE user_id = $1`, [userId]);
    return ok(res, { ok: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /api/chat/canales/:id/miembros — miembros del canal con perfil */
export async function getCanalMiembros(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    const { rows } = await pool.query(`
      SELECT user_id, user_name, avatar_url, role, role_label, status, joined_at, last_read_at
      FROM chat_miembros WHERE canal_id = $1
      ORDER BY role DESC, user_name ASC
    `, [id]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /api/chat/perfil/:userId — tarjeta de una persona del despacho
 *  (16/11/2026): cargo y teléfono que puso en Ajustes → Mi perfil. Solo entre
 *  miembros del mismo despacho. */
export async function getPerfilPersona(req: Request, res: Response) {
  const yo = (req as any).auth?.userId;
  const org = (req as any).organizacionId;
  const otro = String(req.params.userId || '').slice(0, 150);
  if (!yo) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(
      `SELECT m.rol, p.extras->>'cargo' AS cargo, p.extras->>'telefono' AS telefono
         FROM organizacion_miembros m LEFT JOIN user_preferences p ON p.user_id = m.user_id
        WHERE m.organizacion_id = $1 AND m.user_id = $2`,
      [org, otro],
    );
    if (!rows.length) return err(res, 'Esa persona no está en este despacho', 404);
    return ok(res, { userId: otro, nombre: await resolveUserName(otro), rol: rows[0].rol, cargo: rows[0].cargo || '', telefono: rows[0].telefono || '' });
  } catch (e: any) { return err(res, e.message); }
}

// ── Status y Rol ──────────────────────────────────────────────────────────────

/** PUT /api/chat/me/status */
// "Disponible" sale solo del latido de presencia (ver getPresence y
// computeEffectiveStatus en el frontend). Estos son avisos deliberados de la
// persona ("estoy en juicio", "no molestar", "ausente"...); status=null deja
// el estado en automático. Además puede llevar un estado personalizado
// (texto + emoji + color) y una caducidad ("hasta").
//
// 09/10/2026: se guarda en chat_presence por (usuario, organización). Antes
// iba en chat_miembros.status (se perdía si no estabas en ningún canal y cada
// organización pisaba a las demás) y el personalizado solo en el navegador.
const MANUAL_STATUS_OVERRIDES = new Set(['ocupado', 'no_molestar', 'en_juicio', 'en_reunion', 'ausente']);
const COLORES_ESTADO = new Set(['emerald', 'blue', 'amber', 'violet', 'rose', 'slate']);

export async function updateMyStatus(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'Organización no resuelta', 400);
  const body = (req.body || {}) as { status?: string | null; texto?: string | null; emoji?: string | null; color?: string | null; hasta?: string | null };
  const status = body.status ?? null;
  if (status !== null && !MANUAL_STATUS_OVERRIDES.has(status)) return err(res, 'Status no válido', 400);
  const texto = typeof body.texto === 'string' ? body.texto.trim().slice(0, 100) || null : null;
  const emoji = texto && typeof body.emoji === 'string' ? body.emoji.trim().slice(0, 16) || null : null;
  const color = texto && typeof body.color === 'string' && COLORES_ESTADO.has(body.color) ? body.color : null;
  let hasta: Date | null = null;
  if (body.hasta) {
    const d = new Date(body.hasta);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) return err(res, 'Fecha de caducidad no válida', 400);
    if (d.getTime() - Date.now() > 31 * 24 * 3600_000) return err(res, 'Como máximo un mes', 400);
    hasta = d;
  }
  if (!status && !texto) hasta = null;
  try {
    await pool.query(`
      INSERT INTO chat_presence (user_id, organizacion_id, last_active_at, last_seen_at, estado, estado_texto, estado_emoji, estado_color, estado_hasta)
      VALUES ($1, $2, NOW(), NOW(), $3, $4, $5, $6, $7)
      ON CONFLICT (user_id, organizacion_id) DO UPDATE SET
        estado = EXCLUDED.estado, estado_texto = EXCLUDED.estado_texto, estado_emoji = EXCLUDED.estado_emoji,
        estado_color = EXCLUDED.estado_color, estado_hasta = EXCLUDED.estado_hasta
    `, [userId, organizacionId, status, texto, emoji, color, hasta]);
    return ok(res, { status, texto, emoji, color, hasta: hasta?.toISOString() ?? null });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** Estado guardado que sigue vigente (todo null si caducó o no hay). */
function estadoVigente(row: any) {
  const vacio = { status: null, texto: null, emoji: null, color: null, hasta: null };
  if (!row) return vacio;
  if (row.estado_hasta && new Date(row.estado_hasta).getTime() <= Date.now()) return vacio;
  return {
    status: row.estado && MANUAL_STATUS_OVERRIDES.has(row.estado) ? row.estado : null,
    texto: row.estado_texto || null,
    emoji: row.estado_emoji || null,
    color: row.estado_color || null,
    hasta: row.estado_hasta ? new Date(row.estado_hasta).toISOString() : null,
  };
}

/** GET /api/chat/me/status — el estado que había guardado (en esta
 *  organización), para no perderlo al recargar ni al cambiar de equipo. */
export async function getMyStatus(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  try {
    const { rows } = await pool.query(
      `SELECT estado, estado_texto, estado_emoji, estado_color, estado_hasta FROM chat_presence WHERE user_id = $1 AND organizacion_id = $2`,
      [userId, organizacionId],
    );
    return ok(res, estadoVigente(rows[0]));
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Presencia real (conectado / ausente / desconectado) ─────────────────────

// Umbrales (en segundos) para decidir si alguien "acaba de conectarse" y
// avisar al momento; el frontend usa los mismos (PRESENCE_* en Chat.tsx).
const PRESENCIA_ACTIVO_S = 45;
const PRESENCIA_ABIERTA_S = 180;

/** PUT /api/chat/me/heartbeat — "sigo aquí". Con la pestaña visible lo manda
 *  cada 20 s; en segundo plano ({ oculto: true }) cada minuto, y solo dice
 *  "tengo la app abierta" (→ ausente, no desconectado). */
export async function updateHeartbeat(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'Organización no resuelta', 400);
  const oculto = (req.body as any)?.oculto === true;
  try {
    // Clave (user_id, organizacion_id) -- no solo user_id -- para que alguien
    // que pertenece a varias organizaciones tenga una fila de presencia POR
    // organización, no una sola compartida que la última organización activa
    // le "robaba" a las demás (ver migración chat_presence en migrations.ts).
    const { rows: antes } = await pool.query(
      `SELECT EXTRACT(EPOCH FROM (NOW() - last_active_at))::int AS activo_s,
              EXTRACT(EPOCH FROM (NOW() - GREATEST(last_active_at, COALESCE(last_seen_at, last_active_at))))::int AS visto_s
         FROM chat_presence WHERE user_id = $1 AND organizacion_id = $2`,
      [userId, organizacionId],
    );
    if (oculto) {
      await pool.query(`
        INSERT INTO chat_presence (user_id, organizacion_id, last_active_at, last_seen_at)
        VALUES ($1, $2, NOW() - INTERVAL '1 hour', NOW())
        ON CONFLICT (user_id, organizacion_id) DO UPDATE SET last_seen_at = NOW()
      `, [userId, organizacionId]);
    } else {
      await pool.query(`
        INSERT INTO chat_presence (user_id, organizacion_id, last_active_at, last_seen_at)
        VALUES ($1, $2, NOW(), NOW())
        ON CONFLICT (user_id, organizacion_id) DO UPDATE SET last_active_at = NOW(), last_seen_at = NOW()
      `, [userId, organizacionId]);
    }
    // Si con este latido cambia lo que ven los demás (se acaba de conectar,
    // o vuelve a la pestaña tras estar ausente), se les avisa al momento en
    // vez de esperar a su siguiente consulta.
    const prev = antes[0];
    const cambia = !prev
      || prev.visto_s > PRESENCIA_ABIERTA_S
      || (!oculto && prev.activo_s > PRESENCIA_ACTIVO_S);
    if (cambia) void avisarOrganizacionChat(organizacionId, 'presencia', null).catch(() => {});
    return ok(res, { ok: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /api/chat/presence — último latido y estado de cada persona de la
 *  organización activa; el frontend calcula con esto si está conectado,
 *  ausente o desconectado. */
export async function getPresence(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  try {
    // Se manda la antigüedad ya calculada por el propio servidor (en
    // segundos), no la fecha en bruto -- si mandáramos la fecha, cada
    // navegador la restaría con SU PROPIO reloj, y si el reloj de alguien
    // está descuadrado unos minutos (nada raro: VMs, Windows sin hora
    // automática...) esa persona vería a todo el mundo -- incluido a sí
    // misma -- como ausente/desconectado aunque los datos reales fueran
    // correctos. Así el cálculo no depende de qué hora marque cada equipo.
    const { rows } = await pool.query(
      `SELECT user_id,
              EXTRACT(EPOCH FROM (NOW() - last_active_at))::int AS age_seconds,
              EXTRACT(EPOCH FROM (NOW() - GREATEST(last_active_at, COALESCE(last_seen_at, last_active_at))))::int AS seen_age_seconds,
              estado, estado_texto, estado_emoji, estado_color, estado_hasta
       FROM chat_presence WHERE organizacion_id = $1`,
      [organizacionId]
    );
    return ok(res, rows.map((r: any) => {
      const e = estadoVigente(r);
      return {
        user_id: r.user_id, age_seconds: r.age_seconds, seen_age_seconds: r.seen_age_seconds,
        estado: e.status, estado_texto: e.texto, estado_emoji: e.emoji, estado_color: e.color,
      };
    }));
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** PUT /api/chat/me/role */
/** PUT /canales/:id/silenciar { silenciado } — silenciar un canal para mí
 *  (12/11/2026): sin avisos salvo que me mencionen; en la lista sale atenuado. */
export async function silenciarCanal(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const silenciado = req.body?.silenciado === true;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    const { rowCount } = await pool.query(`UPDATE chat_miembros SET silenciado = $3 WHERE canal_id = $1 AND user_id = $2`, [id, userId, silenciado]);
    if (!rowCount) return err(res, 'No eres miembro de este canal', 403);
    return ok(res, { canal_id: id, silenciado });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function updateMyRole(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { role_label, canal_id } = req.body;
  if (!role_label?.trim()) return err(res, 'Role requerido', 400);
  try {
    if (canal_id) {
      await pool.query(`UPDATE chat_miembros SET role_label = $1 WHERE user_id = $2 AND canal_id = $3`, [role_label, userId, canal_id]);
    } else {
      await pool.query(`UPDATE chat_miembros SET role_label = $1 WHERE user_id = $2`, [role_label, userId]);
    }
    return ok(res, { role_label });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Mensajes ──────────────────────────────────────────────────────────────────

export async function getMensajes(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { before, since, limit = '60' } = req.query as Record<string, string>;
  const lim = Math.min(parseInt(limit) || 60, 100);
  try {
    if (!(await puedeUsarCanal(id, (req as any).organizacionId, userId))) return err(res, 'Canal no encontrado', 404);
    let query: string;
    let params: any[];
    // Las respuestas en hilo no salen en la conversación (solo su resumen
    // bajo el mensaje principal) -- ver getHilo.
    const BASE = `${SEL_MENSAJE} WHERE m.canal_id = $1 AND m.deleted_at IS NULL AND m.hilo_id IS NULL`;
    if (since) {
      query = `${BASE} AND m.created_at > $2 ORDER BY m.created_at ASC LIMIT $3`;
      params = [id, since, lim];
    } else if (before) {
      query = `${BASE} AND m.created_at < (SELECT created_at FROM chat_mensajes WHERE id = $2) ORDER BY m.created_at DESC LIMIT $3`;
      params = [id, before, lim];
    } else {
      query = `${BASE} ORDER BY m.created_at DESC LIMIT $2`;
      params = [id, lim];
    }
    const { rows } = await pool.query(query, params);
    const msgs = before ? rows.reverse() : since ? rows : rows.reverse();
    return ok(res, msgs);
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /mensajes/:id/hilo — el mensaje principal y todas sus respuestas. */
export async function getHilo(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const { rows: base } = await pool.query(`SELECT canal_id, hilo_id FROM chat_mensajes WHERE id = $1`, [id]);
    if (!base.length) return err(res, 'Mensaje no encontrado', 404);
    // Si piden el hilo desde una respuesta, se abre el de su mensaje principal.
    const principalId = base[0].hilo_id || id;
    if (!(await puedeUsarCanal(base[0].canal_id, (req as any).organizacionId, userId))) return err(res, 'Mensaje no encontrado', 404);
    const [{ rows: principal }, { rows: respuestas }] = await Promise.all([
      pool.query(`${SEL_MENSAJE} WHERE m.id = $1`, [principalId]),
      pool.query(`${SEL_MENSAJE} WHERE m.hilo_id = $1 AND m.deleted_at IS NULL ORDER BY m.created_at ASC LIMIT 500`, [principalId]),
    ]);
    if (!principal.length) return err(res, 'Mensaje no encontrado', 404);
    return ok(res, { principal: principal[0], respuestas });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /canales/:id/cambios?desde=ISO — mensajes EDITADOS o con reacciones
 *  nuevas y mensajes BORRADOS desde esa hora (09/10/2026: "since" solo traía
 *  mensajes nuevos; las ediciones, borrados y reacciones de los demás no se
 *  veían hasta cambiar de conversación). "ahora" es la hora del servidor, para
 *  la siguiente consulta (sin depender del reloj del navegador). Una respuesta
 *  nueva en un hilo también "cambia" su mensaje principal (el contador). */
export async function getCambiosMensajes(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const desde = new Date(String(req.query.desde || ''));
  if (Number.isNaN(desde.getTime())) return err(res, 'Parámetro "desde" no válido', 400);
  try {
    if (!(await puedeUsarCanal(id, (req as any).organizacionId, userId))) return err(res, 'Canal no encontrado', 404);
    const [{ rows: ahora }, { rows: cambiados }, { rows: borrados }] = await Promise.all([
      pool.query(`SELECT NOW() AS ahora`),
      pool.query(
        `${SEL_MENSAJE}
          WHERE m.canal_id = $1 AND m.deleted_at IS NULL AND m.hilo_id IS NULL AND m.updated_at > $2 AND m.updated_at > m.created_at
          ORDER BY m.updated_at ASC LIMIT 200`,
        [id, desde],
      ),
      pool.query(`SELECT id FROM chat_mensajes WHERE canal_id = $1 AND deleted_at > $2 LIMIT 500`, [id, desde]),
    ]);
    return ok(res, { cambiados, borrados: borrados.map((r: any) => r.id), ahora: ahora[0].ahora });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** Reenvía un mensaje a otras conversaciones (29/12/2026, como en WhatsApp).
 *  Se copia en el servidor desde el original, así nadie puede hacer pasar por
 *  reenviado un texto inventado, y solo a conversaciones que la persona puede
 *  usar en SU organización. Sin cita ni hilo: entra como mensaje nuevo. */
export async function reenviarMensaje(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  const organizacionId = (req as any).organizacionId;
  if (!userId) return err(res, 'No autenticado', 401);
  const destinos: string[] = Array.isArray(req.body?.canal_ids)
    ? [...new Set<string>(req.body.canal_ids.filter((x: any) => typeof x === 'string' && x))] : [];
  if (!destinos.length) return err(res, 'Elige al menos una conversación', 400);
  if (destinos.length > 20) return err(res, 'Como mucho 20 conversaciones a la vez', 400);
  try {
    const { rows: orig } = await pool.query(
      `SELECT * FROM chat_mensajes WHERE id = $1 AND deleted_at IS NULL`, [req.params.id]);
    const o = orig[0];
    if (!o || !(await puedeUsarCanal(o.canal_id, organizacionId, userId))) return err(res, 'El mensaje ya no existe', 404);
    const enviados: any[] = [];
    for (const canalId of destinos) {
      if (!(await puedeUsarCanal(canalId, organizacionId, userId))) continue;
      const { rows } = await pool.query(`
        INSERT INTO chat_mensajes (canal_id, user_id, user_name, avatar_url, contenido, tipo, gif_url, image_url, file_url, file_name, file_mime, reenviado)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true) RETURNING *
      `, [canalId, userId, userName, avatarUrl, o.contenido, o.tipo, o.gif_url, o.image_url, o.file_url, o.file_name, o.file_mime]);
      await pool.query(
        `WITH autor AS (
           UPDATE chat_miembros SET last_read_at = NOW() WHERE canal_id = $1 AND user_id = $2 RETURNING 1
         )
         UPDATE chat_canales SET updated_at = NOW() WHERE id = $1`, [canalId, userId]);
      enviados.push({ ...rows[0], reacciones: null, reply_to: null });
      void avisarMensajeNuevo(canalId, userId, o.contenido || '', `↪ ${(o.contenido || '').slice(0, 130)}`);
      // La ruta /mensajes/:id/reenviar no la reconoce el aviso automático
      // (apuntaría al canal de origen): se avisa aquí de cada destino.
      void avisarOrganizacionChat(organizacionId, 'mensajes', canalId).catch(() => {});
    }
    if (!enviados.length) return err(res, 'No puedes escribir en esas conversaciones', 403);
    return ok(res, enviados, 201);
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** Push a los miembros de una conversación por un mensaje nuevo (sin hilo).
 *  Respeta "No molestar", silenciados y "solo menciones". Nunca lanza. */
async function avisarMensajeNuevo(canalId: string, userId: string, contenido: string, preview: string) {
  try {
    const { rows: canalRows } = await pool.query(`SELECT nombre, tipo, organizacion_id FROM chat_canales WHERE id = $1`, [canalId]);
    const canal = canalRows[0];
    if (!canal) return;
    const { rows: candidatos } = await pool.query(
      `SELECT m.user_id, m.user_name, m.silenciado FROM chat_miembros m
         LEFT JOIN chat_presence p ON p.user_id = m.user_id AND p.organizacion_id = $3
        WHERE m.canal_id = $1 AND m.user_id <> $2
          AND NOT (COALESCE(p.estado, '') IN ('no_molestar', 'en_juicio', 'en_reunion')
                   AND (p.estado_hasta IS NULL OR p.estado_hasta > NOW()))`,
      [canalId, userId, canal.organizacion_id],
    );
    if (!candidatos.length) return;
    const isDM = canal.tipo === 'directo';
    let miembros: any[] = candidatos;
    if (!isDM) {
      const prefs = await prefsDe(candidatos.map((m: any) => m.user_id));
      const vivos = new Map<string, string>((await getCachedSystemUsers().catch(() => [] as any[])).map((u: any) => [u.user_id, u.user_name]));
      miembros = candidatos.filter((m: any) => {
        if (mencionaA(contenido, [m.user_name, vivos.get(m.user_id)])) return true;
        if (m.silenciado) return false;
        return prefs.get(m.user_id)?.chatModo !== 'menciones';
      });
    }
    if (!miembros.length) return;
    const senderName = await resolveUserName(userId);
    await sendPushToUsers(miembros.map((m: any) => m.user_id), {
      title: isDM ? senderName : `#${canal.nombre || 'canal'}`,
      body: isDM ? preview : `${senderName}: ${preview}`,
      url: `/dashboard/chat?canal=${canalId}`,
      tag: `chat-${canalId}`,
      tipo: isDM ? 'chat_dm' : 'chat',
    });
  } catch { /* el aviso nunca debe romper el reenvío */ }
}

export async function sendMensaje(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { contenido, tipo = 'texto', reply_to_id, hilo_id, gif_url, image_url, file_url, file_name, file_mime } = req.body;
  if (!contenido?.trim() && !gif_url && !image_url && !file_url) return err(res, 'Contenido vacío', 400);
  try {
    if (!(await puedeUsarCanal(id, (req as any).organizacionId, userId))) return err(res, 'Canal no encontrado', 404);
    // La cita y el hilo tienen que ser de ESTE canal (antes no se miraba: con
    // el id de un mensaje de otro canal, u otra organización, su texto salía
    // como cita en la respuesta).
    let hiloAutorId: string | null = null;
    if (hilo_id) {
      const { rows: h } = await pool.query(
        `SELECT user_id FROM chat_mensajes WHERE id = $1 AND canal_id = $2 AND hilo_id IS NULL AND deleted_at IS NULL`,
        [hilo_id, id],
      );
      if (!h.length) return err(res, 'El mensaje del hilo ya no existe', 404);
      hiloAutorId = h[0].user_id;
    }
    if (reply_to_id) {
      const { rows: r } = await pool.query(`SELECT 1 FROM chat_mensajes WHERE id = $1 AND canal_id = $2`, [reply_to_id, id]);
      if (!r.length) return err(res, 'El mensaje citado no es de esta conversación', 400);
    }
    const normalizedType = file_url ? 'archivo' : image_url ? 'imagen' : gif_url ? 'gif' : tipo;
    const fallbackContent = gif_url ? 'GIF' : image_url ? 'Imagen' : file_url ? (file_name || 'Archivo') : '';
    const { rows } = await pool.query(`
      INSERT INTO chat_mensajes (canal_id, user_id, user_name, avatar_url, contenido, tipo, reply_to_id, hilo_id, gif_url, image_url, file_url, file_name, file_mime)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *
    `, [id, userId, userName, avatarUrl, (contenido || '').trim() || fallbackContent, normalizedType, reply_to_id || null, hilo_id || null, gif_url || null, image_url || null, file_url || null, file_name || null, file_mime || null]);
    const msg: any = { ...rows[0], reacciones: null, reply_to: null };
    // 19/10/2026: lo que va después del mensaje, en un solo viaje a la base de
    // datos (antes eran cuatro seguidos, y cada uno cuesta un viaje de ida y
    // vuelta al servidor de Supabase): leído y avatar del autor, fuera su
    // "escribiendo..." y el canal sube en la lista. Una respuesta en hilo no
    // marca la conversación como leída ni la sube: solo "toca" el mensaje
    // principal para que los demás vean el contador nuevo.
    const [replyRows] = await Promise.all([
      reply_to_id ? pool.query(`SELECT * FROM chat_mensajes WHERE id = $1`, [reply_to_id]).then((r) => r.rows) : Promise.resolve([]),
      hilo_id
        ? pool.query(
          `WITH escribiendo AS (
             DELETE FROM chat_typing_status WHERE canal_id = $2 AND user_id = $3 RETURNING 1
           )
           UPDATE chat_mensajes SET updated_at = NOW() WHERE id = $1`,
          [hilo_id, id, userId],
        )
        : pool.query(
          `WITH autor AS (
             UPDATE chat_miembros SET last_read_at = NOW(), avatar_url = COALESCE($1, avatar_url), user_name = $2
              WHERE canal_id = $3 AND user_id = $4 RETURNING 1
           ), escribiendo AS (
             DELETE FROM chat_typing_status WHERE canal_id = $3 AND user_id = $4 RETURNING 1
           )
           UPDATE chat_canales SET updated_at = NOW() WHERE id = $3`,
          [avatarUrl, userName, id, userId],
        ),
    ]);
    msg.reply_to = replyRows[0] || null;

    // Push a los demás miembros del canal (nunca al propio autor). No se
    // espera (fire-and-forget): si falla o tarda, no debe retrasar la
    // respuesta del envío del mensaje.
    void (async () => {
      try {
        const { rows: canalRows } = await pool.query(`SELECT nombre, tipo, organizacion_id FROM chat_canales WHERE id = $1`, [id]);
        const canal = canalRows[0];
        if (!canal) return;
        // Quien se puso "No molestar", "En juicio" o "En reunión" (y sigue
        // vigente) no recibe push del chat: lo verá al volver (13/10/2026).
        // En un hilo solo se avisa a quien escribió el mensaje principal y a
        // quien ya ha contestado en él (como en Slack), no a todo el canal.
        const { rows: candidatos } = await pool.query(
          `SELECT m.user_id, m.user_name, m.silenciado FROM chat_miembros m
             LEFT JOIN chat_presence p ON p.user_id = m.user_id AND p.organizacion_id = $3
            WHERE m.canal_id = $1 AND m.user_id <> $2
              AND NOT (COALESCE(p.estado, '') IN ('no_molestar', 'en_juicio', 'en_reunion')
                       AND (p.estado_hasta IS NULL OR p.estado_hasta > NOW()))
              AND ($4::uuid IS NULL OR m.user_id = $5 OR EXISTS (
                    SELECT 1 FROM chat_mensajes hm WHERE hm.hilo_id = $4::uuid AND hm.user_id = m.user_id))`,
          [id, userId, canal.organizacion_id, hilo_id || null, hiloAutorId],
        );
        if (!candidatos.length) return;
        const isDM = canal.tipo === 'directo';
        // 12/11/2026, como en Slack: en un canal silenciado, o con "solo
        // menciones", solo avisa si te mencionan. Los directos y los hilos en
        // los que participas, siempre.
        let miembros: any[] = candidatos;
        if (!isDM && !hilo_id) {
          const prefs = await prefsDe(candidatos.map((m: any) => m.user_id));
          const vivos = new Map<string, string>((await getCachedSystemUsers().catch(() => [] as any[])).map((u: any) => [u.user_id, u.user_name]));
          miembros = candidatos.filter((m: any) => {
            if (mencionaA(contenido, [m.user_name, vivos.get(m.user_id)])) return true;
            if (m.silenciado) return false;
            return prefs.get(m.user_id)?.chatModo !== 'menciones';
          });
        }
        if (!miembros.length) return;
        const preview = (msg.contenido || fallbackContent || '').slice(0, 140);
        // userName sale de las claims de la sesión (resolveAuthDisplayName), que en
        // muchas cuentas no llevan nombre y caen en "Sin nombre" -- para el push se
        // resuelve el nombre real contra la propia API de Clerk (igual que ya hace
        // el resto de la app para mostrar nombres de otros usuarios).
        const senderName = await resolveUserName(userId);
        const enHilo = hilo_id ? ' (hilo)' : '';
        await sendPushToUsers(
          miembros.map((m: any) => m.user_id),
          {
            title: isDM ? `${senderName}${enHilo}` : `#${canal.nombre || 'canal'}${enHilo}`,
            body: isDM ? preview : `${senderName}: ${preview}`,
            url: `/dashboard/chat?canal=${id}${hilo_id ? `&hilo=${hilo_id}` : ''}`,
            tag: `chat-${id}`,
            tipo: isDM ? 'chat_dm' : 'chat',
          },
        );
      } catch { /* el push nunca debe romper el envío del mensaje */ }
    })();

    return ok(res, msg, 201);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// Nombre aleatorio con la misma pinta que generaba antes multer.diskStorage
// -- así la URL pública (/uploads/chat/<archivo>) no cambia de forma.
function randomUploadFilename(originalName: string, fallbackExt: string): string {
  const ext = (path.extname(originalName || '').toLowerCase() || fallbackExt);
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;
}

export async function uploadChatImage(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const file = (req as any).file as Express.Multer.File | undefined;
  if (!file) return err(res, 'Imagen requerida', 400);
  try {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(rawExt) ? rawExt : '.png';
    const filename = randomUploadFilename(file.originalname, safeExt);
    await pool.query(
      `INSERT INTO chat_uploads (filename, kind, original_name, mimetype, size_bytes, data)
       VALUES ($1,'image',$2,$3,$4,$5)`,
      [filename, file.originalname || null, file.mimetype, file.size, file.buffer],
    );
    const imageUrl = path.posix.join('/uploads', 'chat', filename);
    return ok(res, {
      image_url: imageUrl,
      original_name: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
    }, 201);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function uploadChatFile(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const file = (req as any).file as Express.Multer.File | undefined;
  if (!file) return err(res, 'Archivo requerido', 400);
  try {
    const filename = randomUploadFilename(file.originalname, '.bin');
    await pool.query(
      `INSERT INTO chat_uploads (filename, kind, original_name, mimetype, size_bytes, data)
       VALUES ($1,'file',$2,$3,$4,$5)`,
      [filename, file.originalname || null, file.mimetype, file.size, file.buffer],
    );
    const fileUrl = path.posix.join('/uploads', 'chat', 'files', filename);
    return ok(res, {
      file_url: fileUrl,
      file_name: file.originalname,
      file_mime: file.mimetype,
      file_size: file.size,
    }, 201);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Sesiones de expediente ────────────────────────────────────────────────────

export async function getSesionExpediente(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    const { rows } = await pool.query(
      `SELECT * FROM chat_expediente_sesiones WHERE canal_id = $1 AND cerrado_at IS NULL ORDER BY iniciado_at DESC LIMIT 1`,
      [id]
    );
    return ok(res, rows[0] || null);
  } catch (e: any) { return err(res, e.message); }
}

export async function iniciarSesionExpediente(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { expediente_id, expediente_ref } = req.body;
  if (!expediente_id) return err(res, 'expediente_id requerido', 400);
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    // Cerrar sesión activa previa si existe
    await pool.query(
      `UPDATE chat_expediente_sesiones SET cerrado_at = NOW() WHERE canal_id = $1 AND cerrado_at IS NULL`,
      [id]
    );
    const { rows } = await pool.query(
      `INSERT INTO chat_expediente_sesiones (canal_id, expediente_id, expediente_ref, iniciado_por)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [id, expediente_id, expediente_ref || null, userId]
    );
    return ok(res, rows[0], 201);
  } catch (e: any) { return err(res, e.message); }
}

export async function cerrarSesionExpediente(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    await pool.query(
      `UPDATE chat_expediente_sesiones SET cerrado_at = NOW() WHERE canal_id = $1 AND cerrado_at IS NULL`,
      [id]
    );
    return ok(res, { ok: true });
  } catch (e: any) { return err(res, e.message); }
}

export async function getConversacionesExpediente(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const { rows: sesiones } = await pool.query(
      `SELECT s.*, c.nombre AS canal_nombre, c.tipo AS canal_tipo
       FROM chat_expediente_sesiones s
       JOIN chat_canales c ON c.id = s.canal_id AND c.organizacion_id = $2
       WHERE s.expediente_id = $1
       ORDER BY s.iniciado_at DESC`,
      [id, (req as any).organizacionId]
    );
    // Para cada sesión, traer un snippet del primer y último mensaje
    const systemUsers = await getCachedSystemUsers();
    const clerkNames = new Map(
      systemUsers
        .filter((u: any) => u?.user_id)
        .map((u: any) => [u.user_id, u.user_name])
    );
    const enriched = await Promise.all(sesiones.map(async (s: any) => {
      const { rows: memberRows } = await pool.query(
        `SELECT user_id, user_name
         FROM chat_miembros
         WHERE canal_id = $1
         ORDER BY joined_at ASC NULLS LAST, user_name ASC`,
        [s.canal_id]
      );
      const memberNames = Array.from(
        new Set(
          memberRows
            .map((member: any) => {
              const candidates = [
                clerkNames.get(member.user_id),
                member.user_name,
              ].map((value: any) => (typeof value === 'string' ? value.trim() : ''));
              return candidates.find(value => value && value.toLowerCase() !== 'sin nombre') || '';
            })
            .filter(Boolean)
        )
      );
      const canalNombreResuelto =
        s.canal_tipo === 'dm' && memberNames.length
          ? memberNames.join(' · ')
          : s.canal_nombre;
      const iniciadoPorNombre =
        [
          clerkNames.get(s.iniciado_por),
          ...memberRows
            .filter((member: any) => member.user_id === s.iniciado_por)
            .map((member: any) => member.user_name),
        ]
          .map((value: any) => (typeof value === 'string' ? value.trim() : ''))
          .find(value => value && value.toLowerCase() !== 'sin nombre') || 'Sin nombre';

      const params = [s.canal_id, s.iniciado_at];
      let cutoffSql = '';
      if (s.cerrado_at) {
        params.push(s.cerrado_at);
        cutoffSql = `AND m.created_at <= $3`;
      }
      const { rows: msgs } = await pool.query(
        `SELECT
           m.id,
           m.user_id,
           m.user_name,
           m.contenido,
           m.tipo,
           m.image_url,
           m.file_url,
           m.file_name,
           m.gif_url,
           m.created_at,
           cm.user_name AS member_user_name
         FROM chat_mensajes m
         LEFT JOIN LATERAL (
           SELECT user_name
           FROM chat_miembros cm
           WHERE cm.canal_id = m.canal_id AND cm.user_id = m.user_id
           ORDER BY cm.joined_at DESC NULLS LAST
           LIMIT 1
         ) cm ON TRUE
         WHERE m.canal_id = $1 AND m.created_at >= $2 ${cutoffSql} AND m.deleted_at IS NULL
         ORDER BY m.created_at ASC`,
        params
      );
      return {
        ...s,
        canal_nombre: canalNombreResuelto,
        iniciado_por_nombre: iniciadoPorNombre,
        total_mensajes: msgs.length,
        mensajes: msgs.map((msg: any) => {
          const authorCandidates = [
            clerkNames.get(msg.user_id),
            msg.member_user_name,
            msg.user_name,
          ].map((value: any) => (typeof value === 'string' ? value.trim() : ''));
          const autor_nombre = authorCandidates.find(value => value && value.toLowerCase() !== 'sin nombre') || 'Sin nombre';
          return { ...msg, autor_nombre };
        }),
      };
    }));
    return ok(res, enriched);
  } catch (e: any) { return err(res, e.message); }
}

export async function getTypingStatus(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    await pool.query(
      `DELETE FROM chat_typing_status WHERE canal_id = $1 AND updated_at < NOW() - INTERVAL '10 seconds'`,
      [id]
    );
    const { rows } = await pool.query(`
      SELECT ts.user_id, ts.user_name, ts.avatar_url
      FROM chat_typing_status ts
      JOIN chat_miembros m ON m.canal_id = ts.canal_id AND m.user_id = ts.user_id
      WHERE ts.canal_id = $1
        AND ts.user_id != $2
        AND ts.updated_at >= NOW() - INTERVAL '6 seconds'
      ORDER BY ts.updated_at DESC
    `, [id, userId]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function updateTypingStatus(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { typing } = req.body as { typing?: boolean };
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    const member = await pool.query(
      `SELECT 1 FROM chat_miembros WHERE canal_id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    if (!member.rows.length) return err(res, 'No eres miembro de este canal', 403);

    if (!typing) {
      await pool.query(`DELETE FROM chat_typing_status WHERE canal_id = $1 AND user_id = $2`, [id, userId]);
      return ok(res, { typing: false });
    }

    await pool.query(`
      INSERT INTO chat_typing_status (canal_id, user_id, user_name, avatar_url, updated_at)
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT (canal_id, user_id)
      DO UPDATE SET user_name = EXCLUDED.user_name, avatar_url = EXCLUDED.avatar_url, updated_at = NOW()
    `, [id, userId, userName, avatarUrl]);
    return ok(res, { typing: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function editMensaje(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { contenido } = req.body;
  if (!contenido?.trim()) return err(res, 'Contenido vacío', 400);
  try {
    if (!(await assertMensajeInOrg(id, (req as any).organizacionId))) return err(res, 'Mensaje no encontrado', 404);
    const { rows } = await pool.query(`
      UPDATE chat_mensajes SET contenido = $1, editado = true, updated_at = NOW()
      WHERE id = $2 AND user_id = $3 AND deleted_at IS NULL RETURNING *
    `, [contenido.trim(), id, userId]);
    if (!rows.length) return err(res, 'Mensaje no encontrado o sin permisos', 404);
    return ok(res, rows[0]);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function deleteMensaje(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertMensajeInOrg(id, (req as any).organizacionId))) return err(res, 'Mensaje no encontrado', 404);
    const { rows } = await pool.query(
      `SELECT id, canal_id, user_id FROM chat_mensajes WHERE id = $1 AND deleted_at IS NULL`,
      [id]
    );
    if (!rows.length) return err(res, 'Mensaje no encontrado', 404);

    const message = rows[0];
    if (message.user_id !== userId) {
      const { rows: membershipRows } = await pool.query(
        `SELECT role FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`,
        [message.canal_id, userId]
      );
      if (membershipRows[0]?.role !== 'admin') {
        return err(res, 'Sin permisos para borrar este mensaje', 403);
      }
    }

    await pool.query(`UPDATE chat_mensajes SET deleted_at = NOW(), updated_at = NOW() WHERE id = $1`, [id]);
    // Si era una respuesta en hilo, el contador del mensaje principal cambia.
    await pool.query(`UPDATE chat_mensajes SET updated_at = NOW() WHERE id = (SELECT hilo_id FROM chat_mensajes WHERE id = $1)`, [id]);
    return ok(res, { id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Reacciones ────────────────────────────────────────────────────────────────

export async function toggleReaccion(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { emoji } = req.body;
  if (!emoji) return err(res, 'Emoji requerido', 400);
  try {
    if (!(await assertMensajeInOrg(id, (req as any).organizacionId))) return err(res, 'Mensaje no encontrado', 404);
    const existing = await pool.query(`SELECT id FROM chat_reacciones WHERE mensaje_id = $1 AND user_id = $2 AND emoji = $3`, [id, userId, emoji]);
    if (existing.rows.length) {
      await pool.query(`DELETE FROM chat_reacciones WHERE id = $1`, [existing.rows[0].id]);
      // Para que los demás vean el cambio (ver getCambiosMensajes).
      await pool.query(`UPDATE chat_mensajes SET updated_at = NOW() WHERE id = $1`, [id]);
      return ok(res, { action: 'removed', emoji });
    } else {
      await pool.query(`INSERT INTO chat_reacciones (mensaje_id, user_id, user_name, emoji) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [id, userId, userName, emoji]);
      await pool.query(`UPDATE chat_mensajes SET updated_at = NOW() WHERE id = $1`, [id]);
      return ok(res, { action: 'added', emoji });
    }
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Fijar mensajes ────────────────────────────────────────────────────────────

export async function getFijados(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    const { rows } = await pool.query(`
      SELECT f.*, m.user_id, m.contenido, m.user_name, m.avatar_url, m.gif_url, m.image_url, m.tipo, m.created_at AS msg_created_at
      FROM chat_fijados f JOIN chat_mensajes m ON m.id = f.mensaje_id
      WHERE f.canal_id = $1 AND m.deleted_at IS NULL ORDER BY f.fijado_at DESC
    `, [id]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function fijarMensaje(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id, mensajeId } = req.params;
  try {
    if (!(await puedeUsarCanal(id, (req as any).organizacionId, userId))) return err(res, 'Canal no encontrado', 404);
    // El mensaje tiene que ser de este canal (antes se podía fijar el de otro
    // canal u organización, y el panel de fijados mostraba su texto).
    const { rows: delCanal } = await pool.query(`SELECT 1 FROM chat_mensajes WHERE id = $1 AND canal_id = $2`, [mensajeId, id]);
    if (!delCanal.length) return err(res, 'Mensaje no encontrado', 404);
    // "Fijar" es compartido por todo el canal (cualquiera lo ve, no es como
    // los favoritos que son por usuario) -- por eso el toggle mira si YA hay
    // una fila, sin filtrar por quién lo fijó. El botón de la barra de un
    // mensaje llama siempre a este mismo endpoint (POST) para fijar/desfijar
    // indistintamente; el DELETE de abajo sigue existiendo aparte para el
    // botón "Desfijar" del panel de fijados.
    const existing = await pool.query(`SELECT 1 FROM chat_fijados WHERE canal_id = $1 AND mensaje_id = $2`, [id, mensajeId]);
    if (existing.rows.length) {
      await pool.query(`DELETE FROM chat_fijados WHERE canal_id = $1 AND mensaje_id = $2`, [id, mensajeId]);
      return ok(res, { action: 'removed', canal_id: id, mensaje_id: mensajeId });
    }
    await pool.query(`INSERT INTO chat_fijados (canal_id, mensaje_id, fijado_por) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [id, mensajeId, userId]);
    return ok(res, { action: 'added', canal_id: id, mensaje_id: mensajeId });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function desfijarMensaje(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id, mensajeId } = req.params;
  try {
    if (!(await assertCanalInOrg(id, (req as any).organizacionId))) return err(res, 'Canal no encontrado', 404);
    await pool.query(`DELETE FROM chat_fijados WHERE canal_id = $1 AND mensaje_id = $2`, [id, mensajeId]);
    return ok(res, { id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Búsqueda ──────────────────────────────────────────────────────────────────

export async function getFavoritos(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { canal_id } = req.query as Record<string, string>;
  try {
    const params: any[] = [userId, (req as any).organizacionId];
    let canalFilter = '';
    if (canal_id) { canalFilter = 'AND f.canal_id = $3'; params.push(canal_id); }
    const { rows } = await pool.query(`
      SELECT
        f.*,
        m.contenido,
        m.user_id,
        m.user_name,
        m.avatar_url,
        m.gif_url,
        m.image_url,
        m.tipo,
        m.created_at AS msg_created_at
      FROM chat_favoritos f
      JOIN chat_mensajes m ON m.id = f.mensaje_id
      JOIN chat_canales  c ON c.id = f.canal_id AND c.organizacion_id = $2
      WHERE f.user_id = $1 ${canalFilter}
      ORDER BY f.favorito_at DESC
    `, params);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function toggleFavorito(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    if (!(await assertMensajeInOrg(id, (req as any).organizacionId))) return err(res, 'Mensaje no encontrado', 404);
    const existing = await pool.query(
      `SELECT id FROM chat_favoritos WHERE user_id = $1 AND mensaje_id = $2`,
      [userId, id]
    );
    if (existing.rows.length) {
      await pool.query(`DELETE FROM chat_favoritos WHERE user_id = $1 AND mensaje_id = $2`, [userId, id]);
      return ok(res, { action: 'removed', mensaje_id: id });
    }

    const message = await pool.query(`SELECT canal_id FROM chat_mensajes WHERE id = $1 AND deleted_at IS NULL`, [id]);
    if (!message.rows.length) return err(res, 'Mensaje no encontrado', 404);

    const canalId = message.rows[0].canal_id;
    await pool.query(`
      INSERT INTO chat_favoritos (user_id, canal_id, mensaje_id)
      VALUES ($1, $2, $3)
      ON CONFLICT (user_id, mensaje_id) DO NOTHING
    `, [userId, canalId, id]);
    return ok(res, { action: 'added', mensaje_id: id, canal_id: canalId });
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function buscarMensajes(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { q, canal_id } = req.query as Record<string, string>;
  if (!q?.trim()) return ok(res, []);
  try {
    const params: any[] = [`%${q.trim()}%`, userId, (req as any).organizacionId];
    let canalFilter = '';
    if (canal_id) { canalFilter = `AND m.canal_id = $4`; params.push(canal_id); }
    const { rows } = await pool.query(`
      SELECT m.*, c.nombre AS canal_nombre
      FROM chat_mensajes m
      JOIN chat_canales  c  ON c.id = m.canal_id AND c.organizacion_id = $3
      JOIN chat_miembros mb ON mb.canal_id = c.id AND mb.user_id = $2
      WHERE m.contenido ILIKE $1 AND m.deleted_at IS NULL ${canalFilter}
      ORDER BY m.created_at DESC LIMIT 50
    `, params);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Usuarios / DMs ────────────────────────────────────────────────────────────

export async function getMiembrosGlobal(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (m.user_id) m.user_id, m.user_name, m.avatar_url, m.role_label, m.status
      FROM chat_miembros m
      JOIN chat_canales c ON c.id = m.canal_id AND c.organizacion_id = $2
      WHERE m.user_id != $1
      ORDER BY m.user_id, m.user_name ASC
    `, [userId, (req as any).organizacionId]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function getOrCreateDM(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  if (!userId) return err(res, 'No autenticado', 401);
  const { target_user_id, target_user_name, target_avatar_url } = req.body;
  if (!target_user_id) return err(res, 'target_user_id requerido', 400);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'Organización no resuelta', 400);

  // El "buscar si ya existe, si no crear" de aquí abajo NO es atómico por sí
  // solo: dos peticiones casi simultáneas (doble clic al abrir el DM, dos
  // pestañas, etc.) pueden pasar las dos por el SELECT sin ver nada todavía
  // y acabar creando DOS canales directos entre las mismas dos personas --
  // esto es justo lo que causaba conversaciones duplicadas en "Mensajes
  // Directos". Un bloqueo consultivo por pareja de usuarios (orden estable,
  // para que da igual quién de los dos lo pida) serializa esas peticiones.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // No se puede abrir un DM con alguien que no es miembro de la misma
    // organización activa -- si no, se filtrarían contactos/canales de un
    // despacho a otro (el chat era completamente global hasta ahora).
    const { rows: targetMember } = await client.query(
      `SELECT 1 FROM organizacion_miembros WHERE organizacion_id = $1 AND user_id = $2 LIMIT 1`,
      [organizacionId, target_user_id]
    );
    if (!targetMember.length) {
      await client.query('ROLLBACK');
      return err(res, 'Ese usuario no pertenece a esta organización', 403);
    }

    const [a, b] = [userId, target_user_id].sort();
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`dm:${organizacionId}:${a}:${b}`]);

    const { rows: existing } = await client.query(`
      SELECT c.* FROM chat_canales c
      WHERE c.tipo = 'directo' AND c.organizacion_id = $3
        AND EXISTS (SELECT 1 FROM chat_miembros m WHERE m.canal_id = c.id AND m.user_id = $1)
        AND EXISTS (SELECT 1 FROM chat_miembros m WHERE m.canal_id = c.id AND m.user_id = $2)
      ORDER BY c.created_at ASC LIMIT 1
    `, [userId, target_user_id, organizacionId]);
    if (existing.length) {
      await client.query('COMMIT');
      return ok(res, {
        ...existing[0],
        dm_target_user_id: target_user_id,
        dm_target_user_name: target_user_name || 'Sin nombre',
        dm_target_avatar_url: target_avatar_url || null,
      });
    }
    const nombre = [userName, target_user_name || 'Sin nombre'].sort().join(' · ');
    const { rows } = await client.query(`INSERT INTO chat_canales (nombre, tipo, created_by, organizacion_id) VALUES ($1, 'directo', $2, $3) RETURNING *`, [nombre, userId, organizacionId]);
    const canal = rows[0];
    await client.query(`
      INSERT INTO chat_miembros (canal_id, user_id, user_name, avatar_url, role, last_read_at)
      VALUES ($1, $2, $3, $4, 'admin', NOW()), ($1, $5, $6, $7, 'miembro', NOW())
      ON CONFLICT (canal_id, user_id) DO NOTHING
    `, [canal.id, userId, userName, avatarUrl, target_user_id, target_user_name || 'Sin nombre', target_avatar_url || null]);
    await client.query('COMMIT');
    return ok(res, {
      ...canal,
      dm_target_user_id: target_user_id,
      dm_target_user_name: target_user_name || 'Sin nombre',
      dm_target_avatar_url: target_avatar_url || null,
    }, 201);
  } catch (e: any) {
    await client.query('ROLLBACK').catch(() => {});
    return err(res, e.message);
  } finally {
    client.release();
  }
}

// ── Gestión de miembros del canal ─────────────────────────────────────────────

/** GET /api/chat/canales/disponibles — canales públicos a los que el user NO pertenece */
export async function getCanalesDisponibles(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(`
      SELECT c.id, c.nombre, c.descripcion, c.tipo, c.created_at,
        (SELECT COUNT(*) FROM chat_miembros WHERE canal_id = c.id)::int AS total_miembros
      FROM chat_canales c
      WHERE c.tipo = 'publico' AND c.archivado = false AND c.organizacion_id = $2
        AND NOT EXISTS (SELECT 1 FROM chat_miembros m WHERE m.canal_id = c.id AND m.user_id = $1)
      ORDER BY total_miembros DESC, c.nombre ASC
    `, [userId, (req as any).organizacionId]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** POST /api/chat/canales/:id/join — unirse a un canal público */
export async function joinCanal(req: Request, res: Response) {
  const userId   = (req as any).auth?.userId;
  const userName = resolveAuthDisplayName((req as any).auth);
  const avatarUrl = (req as any).auth?.sessionClaims?.picture || null;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const { rows: canal } = await pool.query(`SELECT * FROM chat_canales WHERE id = $1 AND organizacion_id = $2`, [id, (req as any).organizacionId]);
    if (!canal.length) return err(res, 'Canal no encontrado', 404);
    if (canal[0].tipo !== 'publico') return err(res, 'Solo puedes unirte a canales públicos directamente', 403);
    await pool.query(`
      INSERT INTO chat_miembros (canal_id, user_id, user_name, avatar_url, role, role_label, last_read_at)
      VALUES ($1, $2, $3, $4, 'miembro', 'Miembro', NOW())
      ON CONFLICT (canal_id, user_id) DO UPDATE SET user_name = EXCLUDED.user_name
    `, [id, userId, userName, avatarUrl]);
    return ok(res, { canal_id: id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** DELETE /api/chat/canales/:id/leave — salir de un canal */
export async function leaveCanal(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    await pool.query(`DELETE FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`, [id, userId]);
    return ok(res, { canal_id: id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** POST /api/chat/canales/:id/miembros — añadir miembro a canal (por admin) */
export async function addMiembro(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { target_user_id, target_user_name, target_avatar_url, role_label } = req.body;
  if (!target_user_id) return err(res, 'target_user_id requerido', 400);
  const organizacionId = (req as any).organizacionId;
  try {
    // Verificar que quien invita es miembro del canal
    const { rows: self } = await pool.query(
      `SELECT role FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`, [id, userId]
    );
    if (!self.length) return err(res, 'No eres miembro de este canal', 403);
    // El invitado tiene que pertenecer a la misma organización que el canal.
    const { rows: targetMember } = await pool.query(
      `SELECT 1 FROM organizacion_miembros WHERE organizacion_id = $1 AND user_id = $2 LIMIT 1`,
      [organizacionId, target_user_id]
    );
    if (!targetMember.length) return err(res, 'Ese usuario no pertenece a esta organización', 403);
    await pool.query(`
      INSERT INTO chat_miembros (canal_id, user_id, user_name, avatar_url, role, role_label, last_read_at)
      VALUES ($1, $2, $3, $4, 'miembro', $5, NOW())
      ON CONFLICT (canal_id, user_id) DO UPDATE SET user_name = EXCLUDED.user_name, role_label = COALESCE(EXCLUDED.role_label, chat_miembros.role_label)
    `, [id, target_user_id, target_user_name || 'Sin nombre', target_avatar_url || null, role_label || 'Miembro']);
    return ok(res, { canal_id: id, user_id: target_user_id });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** DELETE /api/chat/canales/:id/miembros/:uid — eliminar miembro del canal */
export async function removeMiembro(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id, uid } = req.params;
  try {
    const { rows: self } = await pool.query(
      `SELECT role FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`, [id, userId]
    );
    if (!self.length) return err(res, 'No eres miembro', 403);
    if (self[0].role !== 'admin' && uid !== userId) return err(res, 'Sin permisos', 403);
    await pool.query(`DELETE FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`, [id, uid]);
    return ok(res, { canal_id: id, user_id: uid });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** PUT /api/chat/canales/:id/miembros/:uid/role — cambiar rol en el canal */
export async function updateMiembroRole(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { id, uid } = req.params;
  const { role, role_label } = req.body;
  try {
    const { rows: self } = await pool.query(
      `SELECT role FROM chat_miembros WHERE canal_id = $1 AND user_id = $2`, [id, userId]
    );
    if (!self.length || self[0].role !== 'admin') return err(res, 'Sin permisos de admin', 403);
    await pool.query(
      `UPDATE chat_miembros SET role = COALESCE($1, role), role_label = COALESCE($2, role_label) WHERE canal_id = $3 AND user_id = $4`,
      [role || null, role_label || null, id, uid]
    );
    return ok(res, { ok: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Usuarios del sistema (Clerk) ──────────────────────────────────────────────
import { createClerkClient } from '@clerk/backend';
let _clerk2: ReturnType<typeof createClerkClient> | null = null;
function getClerk2() {
  if (!_clerk2) _clerk2 = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
  return _clerk2;
}

const _usersCache = { data: [] as any[], exp: 0 };

function mapClerkUserSummary(u: any) {
  return {
    user_id: u.id,
    user_name: [u.firstName, u.lastName].filter(Boolean).join(' ').trim() || u.emailAddresses?.[0]?.emailAddress || u.username || 'Sin nombre',
    avatar_url: u.imageUrl || null,
    email: u.emailAddresses?.[0]?.emailAddress || null,
    role_label: (u.publicMetadata?.role as string) || 'Colaborador',
  };
}

async function getCachedSystemUsers() {
  if (_usersCache.exp > Date.now()) return _usersCache.data;
  try {
    const list = await getClerk2().users.getUserList({ limit: 200 });
    const users = (list.data || []).map(mapClerkUserSummary);
    _usersCache.data = users;
    _usersCache.exp = Date.now() + 60_000;
    return users;
  } catch {
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (user_id) user_id, user_name, avatar_url, role_label
      FROM chat_miembros ORDER BY user_id, user_name ASC
    `);
    _usersCache.data = rows;
    _usersCache.exp = Date.now() + 30_000;
    return rows;
  }
}

/** GET /api/chat/usuarios — usuarios de Clerk que son miembros de la organización activa (caché 60s) */
export async function getSystemUsers(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  try {
    const allUsers = await getCachedSystemUsers();
    if (!organizacionId) return ok(res, allUsers);
    // getCachedSystemUsers() trae TODOS los usuarios de Clerk sin distinguir
    // organización (Clerk aquí es solo el proveedor de login, no sabe nada
    // de organizaciones de Dominica) -- se filtra aquí a quienes son miembros
    // de la organización activa, para no poder empezar un DM ni ver como
    // contacto a alguien de otro despacho.
    const { rows: miembros } = await pool.query(
      `SELECT user_id FROM organizacion_miembros WHERE organizacion_id = $1`,
      [organizacionId]
    );
    const orgUserIds = new Set(miembros.map((m: any) => m.user_id));
    return ok(res, allUsers.filter((u: any) => orgUserIds.has(u.user_id)));
  } catch (e: any) {
    // Fallback: devolver los usuarios conocidos desde chat_miembros de esta organización
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (m.user_id) m.user_id, m.user_name, m.avatar_url, m.role_label
      FROM chat_miembros m
      JOIN chat_canales c ON c.id = m.canal_id AND c.organizacion_id = $1
      ORDER BY m.user_id, m.user_name ASC
    `, [organizacionId]);
    return ok(res, rows);
  }
}

/** GET /api/chat/canales/disponibles?q=xxx — canales públicos no unidos + búsqueda */
export async function buscarCanalesDisponibles(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  const { q } = req.query as Record<string, string>;
  try {
    const params: any[] = [userId, (req as any).organizacionId];
    let filter = '';
    if (q?.trim()) { filter = `AND (c.nombre ILIKE $3 OR c.descripcion ILIKE $3)`; params.push(`%${q.trim()}%`); }
    const { rows } = await pool.query(`
      SELECT c.id, c.nombre, c.descripcion, c.tipo, c.created_at,
        (SELECT COUNT(*) FROM chat_miembros WHERE canal_id = c.id)::int AS total_miembros,
        EXISTS(SELECT 1 FROM chat_miembros WHERE canal_id = c.id AND user_id = $1) AS ya_unido
      FROM chat_canales c
      WHERE c.tipo = 'publico' AND c.archivado = false AND c.organizacion_id = $2 ${filter}
      ORDER BY total_miembros DESC, c.nombre ASC LIMIT 30
    `, params);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** GET /api/chat/unread — conteo ligero de no-leídos por canal (incluye tipo y target DM) */
export async function getUnreadCounts(req: Request, res: Response) {
  const userId = (req as any).auth?.userId;
  if (!userId) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(`
      SELECT c.id AS canal_id,
        c.tipo,
        m.silenciado,
        ${unreadCountExpr('$1')} AS no_leidos,
        (SELECT dm.user_id FROM chat_miembros dm
          WHERE dm.canal_id = c.id AND dm.user_id != $1
          LIMIT 1
        ) AS dm_target_user_id
      FROM chat_canales c
      JOIN chat_miembros m ON m.canal_id = c.id AND m.user_id = $1
      WHERE c.archivado = false AND c.organizacion_id = $2
    `, [userId, (req as any).organizacionId]);
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Vista previa de enlaces (estilo Slack) ──────────────────────────────────
// Cuando alguien pega un link en el chat, se pide aquí su og:title/og:image/
// og:description para pintar una tarjeta bajo el mensaje, en vez de dejar el
// link como texto plano. Cache en memoria (no hace falta persistirlo: si el
// backend se reinicia, se vuelve a pedir la próxima vez que alguien la vea).
const linkPreviewCache = new Map<string, { data: LinkPreviewData; expires: number }>();
const LINK_PREVIEW_TTL_MS = 60 * 60 * 1000; // 1h
const LINK_PREVIEW_MAX_BYTES = 300 * 1024; // el <head> con los meta tags va sobrado con esto

interface LinkPreviewData {
  url: string;
  title: string;
  description: string | null;
  image: string | null;
  siteName: string;
  favicon: string | null;
}

// Evita que el chat se use para sondear la red interna del propio servidor
// (localhost, IPs privadas, metadata de la nube, etc.) a través de un enlace
// pegado en un mensaje -- comprobación básica sobre la IP ya resuelta, no
// protege de un ataque de DNS rebinding sofisticado, pero cubre el caso real.
function isPrivateOrLocalIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  return lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd');
}

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(parseInt(d, 10)));
}

function extractMetaTag(html: string, prop: string): string | null {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i'),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m) return decodeHtmlEntities(m[1]).trim();
  }
  return null;
}

/** GET /api/chat/link-preview?url=... — metadatos (Open Graph) de un enlace para la tarjeta de vista previa */
export async function getLinkPreview(req: Request, res: Response) {
  const raw = String(req.query.url || '').trim();
  if (!raw) return err(res, 'Falta url.', 400);

  let target: URL;
  try {
    target = new URL(raw);
  } catch {
    return err(res, 'URL no válida.', 400);
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return err(res, 'Solo se admiten enlaces http/https.', 400);
  }

  const cacheKey = target.toString();
  const cached = linkPreviewCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return ok(res, cached.data);

  try {
    // Sigue las redirecciones a mano (máx. 3 saltos) en vez de dejar que
    // fetch las siga solo -- si no, la comprobación de IP privada de arriba
    // solo vale para la URL original: una página podría devolver un 302 a
    // http://169.254.169.254/... (metadatos de la nube) o a una IP interna
    // y fetch la seguiría sin volver a pasar por isPrivateOrLocalIp.
    let currentUrl = target;
    let resp: Awaited<ReturnType<typeof fetch>> | null = null;
    for (let hop = 0; hop < 4; hop++) {
      const { address } = await dns.lookup(currentUrl.hostname);
      if (isPrivateOrLocalIp(address)) return err(res, 'Ese dominio no está permitido.', 400);

      const hopController = new AbortController();
      const hopTimeout = setTimeout(() => hopController.abort(), 6000);
      try {
        resp = await fetch(currentUrl.toString(), {
          signal: hopController.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; VantiaLinkPreview/1.0)',
            'Accept': 'text/html,application/xhtml+xml',
          },
        });
      } finally {
        clearTimeout(hopTimeout);
      }
      if (resp.status >= 300 && resp.status < 400 && resp.headers.get('location')) {
        currentUrl = new URL(resp.headers.get('location')!, currentUrl);
        if (currentUrl.protocol !== 'http:' && currentUrl.protocol !== 'https:') {
          return err(res, 'Ese dominio no está permitido.', 400);
        }
        continue;
      }
      break;
    }
    if (!resp) return err(res, 'No se pudo obtener la vista previa de ese enlace.', 502);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    let html: string;
    try {
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('text/html')) throw new Error('No es una página HTML.');

      const reader = resp.body?.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      if (reader) {
        while (total < LINK_PREVIEW_MAX_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) { chunks.push(value); total += value.length; }
        }
        try { await reader.cancel(); } catch { /* */ }
      }
      html = Buffer.concat(chunks.map(c => Buffer.from(c))).toString('utf-8');
    } finally {
      clearTimeout(timeout);
    }

    const titleTagMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    const title = extractMetaTag(html, 'og:title') || (titleTagMatch ? decodeHtmlEntities(titleTagMatch[1]).trim() : null);
    const description = extractMetaTag(html, 'og:description') || extractMetaTag(html, 'description');
    let image = extractMetaTag(html, 'og:image');
    if (image) {
      try { image = new URL(image, target).toString(); } catch { image = null; }
    }
    const siteName = extractMetaTag(html, 'og:site_name') || target.hostname.replace(/^www\./, '');
    const iconMatch = html.match(/<link[^>]+rel=["'](?:shortcut icon|icon)["'][^>]*href=["']([^"']+)["']/i)
      || html.match(/<link[^>]+href=["']([^"']+)["'][^>]*rel=["'](?:shortcut icon|icon)["']/i);
    let favicon: string | null = null;
    if (iconMatch) {
      try { favicon = new URL(iconMatch[1], target).toString(); } catch { favicon = null; }
    }
    if (!favicon) favicon = `${target.protocol}//${target.host}/favicon.ico`;

    if (!title && !description && !image) {
      return err(res, 'No se encontró información para previsualizar ese enlace.', 404);
    }

    const data: LinkPreviewData = {
      url: target.toString(),
      title: title || target.hostname,
      description: description ? description.slice(0, 300) : null,
      image,
      siteName,
      favicon,
    };
    linkPreviewCache.set(cacheKey, { data, expires: Date.now() + LINK_PREVIEW_TTL_MS });
    if (linkPreviewCache.size > 500) {
      const oldestKey = linkPreviewCache.keys().next().value;
      if (oldestKey) linkPreviewCache.delete(oldestKey);
    }
    return ok(res, data);
  } catch (e: any) {
    return err(res, 'No se pudo obtener la vista previa de ese enlace.', 502);
  }
}
