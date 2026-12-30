import { Request, Response } from 'express';
import pool from '../config/database';
import { randomBytes } from 'crypto';
import { sendClientWelcomeEmail } from '../utils/clientWelcomeEmail';
import { saveMiscUpload } from '../utils/miscUploads';
import { emitirConCliente, emitirEvento } from '../services/motorAutomatizaciones';
import { conNumeroDeCliente } from './entities';
import { sendPushToOrgModule } from '../utils/webPush';

function userId(req: Request) { return (req as any).auth?.userId || 'SYSTEM'; }
function userName(req: Request) { return (req as any).auth?.firstName || (req as any).auth?.name || 'Usuario'; }
const ok  = (res: Response, data: any) => res.json({ success: true, data });
const err = (res: Response, msg: string, s = 500) => res.status(s).json({ success: false, error: msg });

// 19/10/2026: una sola vez por arranque (antes, 4 consultas en cada visita
// al formulario, una de ellas bloqueando la tabla con ALTER TABLE).
let tablaLista: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  tablaLista ??= crearTabla().catch((e) => { tablaLista = null; throw e; });
  return tablaLista;
}

async function crearTabla() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS client_invite_links (
      id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      token       TEXT        UNIQUE NOT NULL,
      created_by  TEXT        NOT NULL,
      creator_name TEXT       NOT NULL DEFAULT '',
      label       TEXT        NOT NULL DEFAULT '',
      status      TEXT        NOT NULL DEFAULT 'pendiente'
                              CHECK (status IN ('pendiente','completado','expirado')),
      client_id   UUID        REFERENCES entities(id) ON DELETE SET NULL,
      expires_at  TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days',
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      used_at     TIMESTAMPTZ
    )
  `);
  // Esta tabla no pasa por migrations.ts (se crea perezosamente aquí), así
  // que la columna de organización se añade y respalda de la misma forma
  // que migrations.ts hace para entities/expedientes: nullable, backfill a
  // la organización más antigua, y luego NOT NULL.
  try {
    await pool.query(`ALTER TABLE client_invite_links ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
    await pool.query(`
      UPDATE client_invite_links SET organizacion_id = (SELECT id FROM organizaciones ORDER BY created_at LIMIT 1)
      WHERE organizacion_id IS NULL
    `);
    await pool.query(`ALTER TABLE client_invite_links ALTER COLUMN organizacion_id SET NOT NULL;`);
  } catch (_e: any) {}
  // 28/12/2026: los datos enviados esperan a que el despacho los revise.
  await pool.query(`ALTER TABLE client_invite_links ADD COLUMN IF NOT EXISTS datos JSONB`);
  await pool.query(`ALTER TABLE client_invite_links ADD COLUMN IF NOT EXISTS revisado_por TEXT`);
  await pool.query(`ALTER TABLE client_invite_links DROP CONSTRAINT IF EXISTS client_invite_links_status_check`);
  await pool.query(`ALTER TABLE client_invite_links ADD CONSTRAINT client_invite_links_status_check
                      CHECK (status IN ('pendiente','recibido','completado','descartado','expirado'))`);
}

// POST /api/clientes/invites  — genera un nuevo enlace
export async function createInvite(req: Request, res: Response) {
  const uid  = userId(req);
  const organizacionId = (req as any).organizacionId;
  if (!uid) return err(res, 'No autenticado', 401);
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  try {
    await ensureTable();
    const token  = randomBytes(18).toString('base64url');
    const label  = (req.body?.label || '').trim();
    const uname  = userName(req);
    await pool.query(
      `INSERT INTO client_invite_links (token, created_by, creator_name, label, organizacion_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [token, uid, uname, label, organizacionId],
    );
    return ok(res, { token });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// GET /api/clientes/invites  — lista los enlaces de la organización activa
export async function listInvites(req: Request, res: Response) {
  const uid = userId(req);
  const organizacionId = (req as any).organizacionId;
  if (!uid) return err(res, 'No autenticado', 401);
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT l.*, e.first_name || COALESCE(' ' || e.last_name, '') AS client_name
       FROM client_invite_links l
       LEFT JOIN entities e ON e.id = l.client_id
       WHERE l.organizacion_id = $1
       ORDER BY l.created_at DESC
       LIMIT 100`,
      [organizacionId],
    );
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// DELETE /api/clientes/invites/:id
export async function deleteInvite(req: Request, res: Response) {
  const uid = userId(req);
  const organizacionId = (req as any).organizacionId;
  if (!uid) return err(res, 'No autenticado', 401);
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  try {
    await pool.query(
      `DELETE FROM client_invite_links WHERE id=$1 AND organizacion_id=$2`,
      [req.params.id, organizacionId],
    );
    return ok(res, { deleted: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// GET /api/public/cliente-form/:token  — comprueba el token (público)
export async function getPublicForm(req: Request, res: Response) {
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT id, status, label, creator_name, expires_at FROM client_invite_links WHERE token=$1`,
      [req.params.token],
    );
    if (!rows.length) return err(res, 'Enlace no válido', 404);
    const link = rows[0];
    if (link.status !== 'pendiente') return err(res, 'Este enlace ya ha sido utilizado', 410);
    if (new Date(link.expires_at) < new Date()) return err(res, 'Este enlace ha expirado', 410);
    return ok(res, { label: link.label, creator_name: link.creator_name });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// POST /api/public/cliente-form/:token  — envía el formulario (público)
//
// 28/12/2026: ya no crea el cliente. Los datos quedan «por revisar» en Alta
// con enlace y alguien del despacho los acepta (creando el cliente, con los
// datos corregidos si hace falta) o los descarta. El enlace se marca de forma
// atómica: dos envíos a la vez del mismo enlace no dejan dos solicitudes.
export async function submitPublicForm(req: Request, res: Response) {
  try {
    await ensureTable();
    const { first_name, last_name, email, telefono, nif_cif, observaciones } = req.body;
    if (!String(first_name || '').trim()) return err(res, 'El nombre es obligatorio', 400);
    const limpio = (v: any, max = 200) => String(v ?? '').trim().slice(0, max) || null;
    const datos: Record<string, any> = {
      first_name: limpio(first_name, 120), last_name: limpio(last_name, 160), email: limpio(email, 200),
      telefono: limpio(telefono, 40), nif_cif: limpio(nif_cif, 30), observaciones: limpio(observaciones, 4000),
    };

    const { rows } = await pool.query(
      `UPDATE client_invite_links SET status='recibido', datos=$2::jsonb, used_at=NOW()
        WHERE token=$1 AND status='pendiente' AND expires_at > NOW()
        RETURNING id, organizacion_id, label`,
      [req.params.token, JSON.stringify(datos)],
    );
    if (!rows.length) {
      const { rows: l } = await pool.query(`SELECT status, expires_at FROM client_invite_links WHERE token=$1`, [req.params.token]);
      if (!l.length) return err(res, 'Enlace no válido', 404);
      if (l[0].status !== 'pendiente') return err(res, 'Este enlace ya ha sido utilizado', 410);
      return err(res, 'Este enlace ha expirado', 410);
    }
    const link = rows[0];

    // Foto del DNI, si la adjuntó (opcional): se guarda con la solicitud.
    const dniFile = (req as any).file as { originalname: string; mimetype: string; size: number; buffer: Buffer } | undefined;
    if (dniFile) {
      try {
        const filename = await saveMiscUpload(dniFile, 'dni');
        await pool.query(
          `UPDATE client_invite_links SET datos = datos || jsonb_build_object('dni_image_url', $2::text) WHERE id=$1`,
          [link.id, `/uploads/dnis/${filename}`],
        );
      } catch (_e) { /* best effort */ }
    }

    const nombre = [datos.first_name, datos.last_name].filter(Boolean).join(' ');
    void sendPushToOrgModule(link.organizacion_id, 'clientes', {
      title: 'Datos de un cliente por revisar',
      body: `${nombre}${link.label ? ` · ${link.label}` : ''} ha rellenado el formulario de alta.`,
      url: '/dashboard/clientes/invitar',
      tag: `alta-enlace-${link.id}`,
    });
    return ok(res, { message: 'Datos recibidos correctamente' });
  } catch (e: any) {
    console.error('❌ submitPublicForm:', e);
    return err(res, 'No se pudo enviar el formulario. Inténtalo de nuevo o contacta con el despacho.', 500);
  }
}

// POST /api/clientes/invites/:id/aceptar  { first_name, last_name, email, telefono, nif_cif, observaciones }
// Crea el cliente con los datos revisados (los que llegan; si no, los enviados).
export async function aceptarSolicitud(req: Request, res: Response) {
  const uid = userId(req);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  try {
    await ensureTable();
    // Se reserva la solicitud: si dos personas la aceptan a la vez, solo una crea el cliente.
    const { rows } = await pool.query(
      `UPDATE client_invite_links SET status='completado', revisado_por=$3
        WHERE id=$1 AND organizacion_id=$2 AND status='recibido'
        RETURNING id, datos, created_by`,
      [req.params.id, organizacionId, uid],
    );
    if (!rows.length) {
      const { rows: l } = await pool.query(`SELECT status FROM client_invite_links WHERE id=$1 AND organizacion_id=$2`, [req.params.id, organizacionId]);
      if (!l.length) return err(res, 'Esta solicitud ya no existe.', 404);
      return err(res, l[0].status === 'completado' ? 'Otra persona ya ha creado este cliente.' : 'Esta solicitud ya se ha descartado.', 409);
    }
    const sol = rows[0];
    const d = { ...(sol.datos || {}), ...(req.body || {}) };
    const v = (x: any, max = 200) => String(x ?? '').trim().slice(0, max) || null;
    // Norma del despacho (30/12/2026): el nombre que escribe el cliente, en mayúsculas.
    const { normasDe, enMayusculas } = await import('../services/normasExpedientes');
    const mayus = (await normasDe(organizacionId).catch(() => null))?.nombres_mayusculas === true;
    const nombre = mayus ? enMayusculas(v(d.first_name, 120)) : v(d.first_name, 120);
    const apellidos = mayus ? enMayusculas(v(d.last_name, 160)) : v(d.last_name, 160);
    const volver = () => pool.query(`UPDATE client_invite_links SET status='recibido', revisado_por=NULL WHERE id=$1`, [sol.id]).catch(() => {});
    if (!nombre) { await volver(); return err(res, 'El nombre es obligatorio', 400); }
    const nif = v(d.nif_cif, 30);

    let clientId: string;
    try {
      const { rows: ent } = await conNumeroDeCliente(organizacionId, (db, numero) => db.query(
        `INSERT INTO entities (first_name, last_name, email, phone_1, nif_cif, type, created_by, organizacion_id, internal_number, dni_image_url)
         VALUES ($1,$2,$3,$4,$5,'CLIENTE',$6,$7,$8,$9) RETURNING id`,
        [nombre, apellidos, v(d.email), v(d.telefono, 40), nif, uid, organizacionId, numero, v(sol.datos?.dni_image_url, 300)],
      ));
      clientId = ent[0].id;
    } catch (e: any) {
      await volver();
      if (e.code === '23505' && nif) {
        const { rows: ya } = await pool.query(
          `SELECT id, first_name, last_name FROM entities WHERE organizacion_id=$1 AND nif_cif=$2 LIMIT 1`, [organizacionId, nif]);
        const quien = ya[0] ? [ya[0].first_name, ya[0].last_name].filter(Boolean).join(' ') : '';
        return err(res, `Ya hay un cliente con el NIF ${nif}${quien ? ` (${quien})` : ''}. Corrige el NIF o descarta la solicitud.`, 409);
      }
      throw e;
    }

    const obs = v(d.observaciones, 4000);
    if (obs) {
      await pool.query(`INSERT INTO notes (client_id, content, category, created_by) VALUES ($1, $2, 'general', $3)`, [clientId, obs, uid]).catch(() => {});
    }
    await pool.query(`UPDATE client_invite_links SET client_id=$1 WHERE id=$2`, [clientId, sol.id]);

    void sendClientWelcomeEmail(organizacionId, { email: v(d.email), first_name: nombre, last_name: apellidos });
    emitirConCliente(organizacionId, 'cliente.creado', {}, { clienteId: clientId });
    return ok(res, { client_id: clientId });
  } catch (e: any) {
    console.error('❌ aceptarSolicitud:', e);
    return err(res, 'No se pudo crear el cliente. Inténtalo de nuevo.', 500);
  }
}

// POST /api/clientes/invites/:id/descartar
export async function descartarSolicitud(req: Request, res: Response) {
  const uid = userId(req);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  try {
    await ensureTable();
    const { rowCount } = await pool.query(
      `UPDATE client_invite_links SET status='descartado', revisado_por=$3
        WHERE id=$1 AND organizacion_id=$2 AND status='recibido'`,
      [req.params.id, organizacionId, uid],
    );
    if (!rowCount) return err(res, 'Esta solicitud ya se ha revisado.', 409);
    return ok(res, { descartado: true });
  } catch (e: any) {
    return err(res, e.message);
  }
}
