import crypto from 'crypto';
import fs from 'fs';
import { Request, Response } from 'express';
import pool from '../config/database';
import { resolveUserName } from './activityController';
import {
  InstagramError, instagramConfigurado, instagramFaltaConfig, urlAutorizacionInstagram, cuentasCompartidasInstagram,
  instagramPublicBase, instagramVerifyToken, canjearCodigoInstagram, perfilInstagram, suscribirWebhooksInstagram,
  guardarCuentaInstagram, cuentaInstagram, paginaDeInstagram, tokenLargaDuracion, firmaValida, perfilRemitente, enviarMensajeInstagram, listarMediosInstagram,
  crearContenedorInstagram, estadoContenedorInstagram, publicarContenedorInstagram, comentariosInstagram,
  responderComentarioInstagram, ocultarComentarioInstagram, borrarComentarioInstagram, borrarMedioInstagram, historiasInstagram, paginaFacebookInstagram, nombrePaginaFacebook, enlaceMedioInstagram, permisosDelToken, type FormatoInstagram,
  conversacionesInstagram, type ConversacionApiInstagram, VERSION_WEBHOOK_INSTAGRAM,
  enviarAdjuntoInstagram, reaccionarInstagram, marcarVistoInstagram, type TipoAdjuntoInstagram,
} from '../utils/instagram';
import { sendPushToOrgModule } from '../utils/webPush';
import { emitEmailEvent } from '../utils/emailSSE';

/** Aviso sin contenido a la gente del despacho: «ha cambiado Instagram» (para
 *  las burbujas de no leídos). Cada pantalla pide luego lo que le toca. */
const avisosPendientes = new Map<string, ReturnType<typeof setTimeout>>();
function avisarCambioInstagram(org: string): void {
  // Varios mensajes seguidos (una sincronización) → un solo aviso.
  if (avisosPendientes.has(org)) return;
  avisosPendientes.set(org, setTimeout(() => { avisosPendientes.delete(org); void enviarAvisoInstagram(org); }, 300));
}
async function enviarAvisoInstagram(org: string): Promise<void> {
  try {
    const { rows } = await pool.query(`SELECT user_id FROM organizacion_miembros WHERE organizacion_id = $1`, [org]);
    for (const r of rows) emitEmailEvent(r.user_id, { type: 'instagram', kind: 'cambio' });
  } catch (e: any) { console.warn('[instagram] aviso en tiempo real:', e?.message || e); }
}
import { configBot, laLlevaUnaPersona, programarRespuestaBot } from '../services/instagramBot';

// Comunicación Externa → Instagram. Conectar va por redirección completa
// (Dominica → Instagram → GET /api/instagram/callback → /dashboard/whatsapp?canal=instagram).
// Los mensajes llegan por el webhook (una URL para todos los despachos: se
// sabe de quién es cada uno por entry.id = cuenta de Instagram conectada) y,
// además, se piden a Meta al abrir la bandeja (sincronizarMensajesInstagram).

const STATE_TTL_MIN = 15;
const VENTANA_MS = 24 * 3600 * 1000;
// Pasadas 24 h, una persona puede contestar hasta 7 días con la etiqueta HUMAN_AGENT.
const VENTANA_AGENTE_MS = 7 * 24 * 3600 * 1000;

const ok = (res: Response, data: any) => res.json({ success: true, data });
function err(res: Response, e: any, fallback = 'Error con Instagram') {
  const status = e instanceof InstagramError ? e.status : 500;
  return res.status(status).json({ success: false, error: e?.message || fallback, code: e?.code });
}
const ctx = (req: Request) => ({
  org: (req as any).organizacionId as string,
  rol: (req as any).organizacionRol as string,
  userId: (req as any).auth?.userId as string,
});
const esGestor = (rol: string) => rol === 'propietario' || rol === 'admin';

/** Permisos que la persona concedió al conectar (se enseñan en el panel). No es grave si falla. */
async function guardarPermisos(org: string, tokenUsuario: string) {
  try {
    const p = await permisosDelToken(tokenUsuario);
    if (p.scopes.length) await pool.query(`UPDATE instagram_cuentas SET scopes=$1 WHERE organizacion_id=$2`, [p.scopes.join(','), org]);
  } catch (e: any) { console.warn('[instagram] permisos del token:', e?.message || e); }
}

// GET /api/instagram/status
export async function getInstagramStatus(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const configured = instagramConfigurado();
    const webhookUrl = `${instagramPublicBase()}/api/instagram/webhook`;
    const { rows } = await pool.query(
      `SELECT ig_user_id, username, name, profile_picture, scopes, token_expiry, webhook_ok, webhook_error, connected_at, webhook_campos
         FROM instagram_cuentas WHERE organizacion_id=$1`, [org],
    );
    // Cuentas conectadas antes de pedir el «visto» y las reacciones: se suscriben de nuevo, una vez.
    if (rows.length && !String(rows[0].webhook_campos || '').startsWith(VERSION_WEBHOOK_INSTAGRAM)) void renovarSuscripcion(org);
    const base = { configured, faltaConfig: instagramFaltaConfig(), webhookUrl, verifyTokenConfigurado: Boolean(instagramVerifyToken()) };
    if (!rows.length) return ok(res, { ...base, connected: false });
    const r = rows[0];
    let account: any = { username: r.username, name: r.name, picture: r.profile_picture };
    let accountError: string | null = null;
    let pagina: { id: string; nombre: string; enlace: string | null } | null = null;
    try {
      const c = await cuentaInstagram(org);
      const [p, pag] = await Promise.all([perfilInstagram(c.token, c.igUserId), nombrePaginaFacebook(c).catch(() => null)]);
      pagina = pag;
      account = {
        username: p.username, name: p.name, picture: p.profile_picture_url,
        bio: p.biography || null, website: p.website || null,
        followers: p.followers_count, follows: p.follows_count, media: p.media_count,
      };
      await pool.query(
        `UPDATE instagram_cuentas SET username=$1, name=$2, profile_picture=$3, updated_at=NOW() WHERE organizacion_id=$4`,
        [p.username || null, p.name || null, p.profile_picture_url || null, org],
      );
    } catch (e: any) {
      accountError = e?.message || 'No se pudo leer la cuenta de Instagram';
    }
    const { rows: nl } = await pool.query(`SELECT COALESCE(SUM(no_leidos),0)::int AS n FROM instagram_contactos WHERE organizacion_id=$1`, [org]);
    return ok(res, {
      ...base, connected: true, account, pagina, accountError, noLeidos: nl[0].n,
      webhookOk: r.webhook_ok, webhookError: r.webhook_error, tokenExpira: r.token_expiry, connectedAt: r.connected_at,
      scopes: String(r.scopes || '').split(',').filter(Boolean),
    });
  } catch (e) { return err(res, e); }
}

const renovando = new Set<string>();
/** Vuelve a pedir a Meta los avisos con los campos actuales (sin hacer esperar a nadie). */
async function renovarSuscripcion(org: string) {
  if (renovando.has(org)) return;
  renovando.add(org);
  try {
    // Lo marca antes de llamar a Meta: si dos personas abren a la vez, solo uno lo intenta.
    const { rowCount } = await pool.query(
      `UPDATE instagram_cuentas SET webhook_campos=$2 WHERE organizacion_id=$1 AND webhook_campos IS DISTINCT FROM $2`,
      [org, `${VERSION_WEBHOOK_INSTAGRAM}-pendiente`],
    );
    if (!rowCount) return;
    const c = await cuentaInstagram(org);
    const r = await suscribirWebhooksInstagram(c);
    await pool.query(`UPDATE instagram_cuentas SET webhook_campos=$2, webhook_ok=TRUE, webhook_error=NULL WHERE organizacion_id=$1`, [org, `${VERSION_WEBHOOK_INSTAGRAM}-${r}`]);
  } catch (e: any) {
    console.warn('[instagram] renovar suscripción:', e?.message || e);
    await pool.query(`UPDATE instagram_cuentas SET webhook_campos=$2 WHERE organizacion_id=$1`, [org, `${VERSION_WEBHOOK_INSTAGRAM}-error`]).catch(() => {});
  } finally { renovando.delete(org); }
}

// POST /api/instagram/connect → URL de autorización de Instagram
export async function startInstagramConnect(req: Request, res: Response) {
  try {
    const { org, rol, userId } = ctx(req);
    if (!esGestor(rol)) return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden conectar Instagram.' });
    const returnOrigin = String(req.headers.origin || process.env.FRONTEND_URL || '').replace(/\/+$/, '');
    if (!returnOrigin) return res.status(400).json({ success: false, error: 'No se sabe a qué dirección de Dominica volver.' });
    const state = crypto.randomBytes(24).toString('hex');
    await pool.query(`DELETE FROM instagram_oauth_states WHERE created_at < NOW() - INTERVAL '${STATE_TTL_MIN} minutes'`);
    await pool.query(
      `INSERT INTO instagram_oauth_states (state, organizacion_id, user_id, return_origin) VALUES ($1,$2,$3,$4)`,
      [state, org, userId, returnOrigin],
    );
    const url = urlAutorizacionInstagram(state);
    return ok(res, { url });
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/callback — público: aquí vuelve el navegador desde Instagram.
export async function instagramCallback(req: Request, res: Response) {
  const state = String(req.query.state || '').replace(/#_$/, '');
  const { rows } = await pool.query(
    `DELETE FROM instagram_oauth_states WHERE state=$1 AND created_at > NOW() - INTERVAL '${STATE_TTL_MIN} minutes'
     RETURNING organizacion_id, user_id, return_origin`, [state],
  ).catch(() => ({ rows: [] as any[] }));
  const pending = rows[0];
  const fallbackOrigin = String(process.env.FRONTEND_URL || '').replace(/\/+$/, '');
  const back = (result: 'ok' | 'error', message?: string) => {
    const origin = pending?.return_origin || fallbackOrigin;
    const qs = new URLSearchParams({ canal: 'instagram', instagram: result });
    if (message) qs.set('mensaje', message);
    if (!origin) return res.status(result === 'ok' ? 200 : 400).send(message || 'Instagram conectado. Ya puedes volver a Dominica.');
    return res.redirect(`${origin}/dashboard/whatsapp?${qs.toString()}`);
  };
  if (!pending) return back('error', 'La conexión con Instagram ha caducado. Vuelve a intentarlo.');
  if (req.query.error) {
    return back('error', req.query.error === 'access_denied' ? 'Has cancelado la conexión con Instagram.' : String(req.query.error_description || req.query.error));
  }
  const code = String(req.query.code || '');
  if (!code) return back('error', 'Instagram no ha devuelto el código de autorización.');
  try {
    let t = await canjearCodigoInstagram(code);
    // Con una configuración de token de usuario llega uno que caduca: se alarga.
    if (t.expiresIn) t = await tokenLargaDuracion(t.accessToken).catch(() => t);
    const { clientBusinessId, cuentas, permisos } = await cuentasCompartidasInstagram(t.accessToken);
    if (!cuentas.length) {
      console.warn('[instagram] sin cuentas compartidas; portfolio', clientBusinessId, 'permisos', permisos.join(','));
      const falta = permisos.length && !permisos.includes('business_management') ? ' Falta el permiso business_management en la configuración de Meta (usa una configuración con «token de acceso de usuario» que incluya business_management y pages_show_list).' : '';
      throw new InstagramError(`Meta no ha compartido ninguna cuenta de Instagram con Dominica.${falta}`
        + (permisos.length ? ` Permisos concedidos: ${permisos.join(', ')}.` : ' Vuelve a conectar y, al entrar, elige la cuenta profesional del despacho.'));
    }
    // Si el portfolio comparte varias, la primera que no esté ya en otro despacho.
    const { rows: ocupadas } = await pool.query(
      `SELECT ig_user_id FROM instagram_cuentas WHERE ig_user_id = ANY($1) AND organizacion_id<>$2`, [cuentas.map((c) => c.id), pending.organizacion_id],
    );
    const elegida = cuentas.find((c) => !ocupadas.some((o: any) => o.ig_user_id === c.id)) || cuentas[0];
    const perfil = await perfilInstagram(t.accessToken, elegida.id).catch(() => ({ id: elegida.id, username: elegida.username }));
    perfil.id = elegida.id;
    // Una cuenta de Instagram solo puede estar en un despacho (los mensajes se reparten por ella).
    const { rows: otra } = await pool.query(
      `SELECT organizacion_id FROM instagram_cuentas WHERE ig_user_id=$1 AND organizacion_id<>$2`, [elegida.id, pending.organizacion_id],
    );
    if (otra.length) return back('error', 'Esa cuenta de Instagram ya está conectada en otro despacho de Dominica.');
    // Token de usuario: se guarda el de la página vinculada (no caduca).
    const pagina = await paginaDeInstagram(t.accessToken, elegida.id);
    const guardado = pagina ? { accessToken: pagina.pageToken, expiresIn: null } : t;
    await guardarCuentaInstagram(pending.organizacion_id, pending.user_id, { ...guardado, clientBusinessId, pageId: pagina?.pageId }, perfil);
    await guardarPermisos(pending.organizacion_id, t.accessToken);
    try {
      await suscribirWebhooksInstagram({ igUserId: elegida.id, token: guardado.accessToken, pageId: pagina?.pageId });
      await pool.query(`UPDATE instagram_cuentas SET webhook_ok=TRUE, webhook_error=NULL WHERE organizacion_id=$1`, [pending.organizacion_id]);
    } catch (e: any) {
      await pool.query(`UPDATE instagram_cuentas SET webhook_ok=FALSE, webhook_error=$1 WHERE organizacion_id=$2`, [e?.message || String(e), pending.organizacion_id]);
    }
    return back('ok');
  } catch (e: any) {
    console.error('Instagram callback:', e?.message || e);
    return back('error', e?.message || 'No se pudo conectar Instagram.');
  }
}

// POST /api/instagram/conectar-token { token, igUserId? } — vía de pruebas:
// conecta con un identificador generado en el panel de Meta ("API setup with
// Unified login" → generar identificador), sin pasar por la ventana de Facebook.
export async function conectarConToken(req: Request, res: Response) {
  try {
    const { org, rol, userId } = ctx(req);
    if (!esGestor(rol)) return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden conectar Instagram.' });
    const token = String(req.body?.token || '').trim();
    let igUserId = String(req.body?.igUserId || '').trim();
    if (token.length < 20) return res.status(400).json({ success: false, error: 'Pega el identificador de acceso completo.' });
    if (igUserId && !/^\d{5,25}$/.test(igUserId)) return res.status(400).json({ success: false, error: 'El ID de la cuenta de Instagram son solo números.' });

    let clientBusinessId: string | null = null;
    if (!igUserId) {
      const r = await cuentasCompartidasInstagram(token);
      clientBusinessId = r.clientBusinessId;
      if (!r.cuentas.length) {
        return res.status(400).json({ success: false, error: 'Con ese identificador no se ve ninguna cuenta de Instagram. Escribe también el ID de la cuenta.' });
      }
      igUserId = r.cuentas[0].id;
    }
    // Comprueba que el identificador da acceso de verdad a esa cuenta.
    const perfil = await perfilInstagram(token, igUserId);
    perfil.id = igUserId;
    const { rows: otra } = await pool.query(
      `SELECT 1 FROM instagram_cuentas WHERE ig_user_id=$1 AND organizacion_id<>$2`, [igUserId, org],
    );
    if (otra.length) return res.status(409).json({ success: false, error: 'Esa cuenta de Instagram ya está conectada en otro despacho de Dominica.' });
    // Con un token de usuario se guarda el de la página: no caduca si el de usuario era de larga duración.
    const pagina = await paginaDeInstagram(token, igUserId);
    const tokenCuenta = pagina?.pageToken || token;
    await guardarCuentaInstagram(org, userId, { accessToken: tokenCuenta, expiresIn: null, clientBusinessId, pageId: pagina?.pageId }, perfil);
    await guardarPermisos(org, token);
    let webhookError: string | null = null;
    try { await suscribirWebhooksInstagram({ igUserId, token: tokenCuenta, pageId: pagina?.pageId }); }
    catch (e: any) { webhookError = e?.message || String(e); }
    await pool.query(`UPDATE instagram_cuentas SET webhook_ok=$1, webhook_error=$2 WHERE organizacion_id=$3`, [!webhookError, webhookError, org]);
    return ok(res, { username: perfil.username || null, webhookOk: !webhookError, webhookError });
  } catch (e) { return err(res, e); }
}

// POST /api/instagram/webhook/reintentar — vuelve a activar los avisos de mensajes.
export async function reintentarWebhook(req: Request, res: Response) {
  try {
    const { org, rol } = ctx(req);
    if (!esGestor(rol)) return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador.' });
    const c = await cuentaInstagram(org);
    try {
      const r = await suscribirWebhooksInstagram(c);
      await pool.query(`UPDATE instagram_cuentas SET webhook_ok=TRUE, webhook_error=NULL, webhook_campos=$2 WHERE organizacion_id=$1`, [org, `${VERSION_WEBHOOK_INSTAGRAM}-${r}`]);
      return ok(res, { webhookOk: true });
    } catch (e: any) {
      await pool.query(`UPDATE instagram_cuentas SET webhook_ok=FALSE, webhook_error=$1 WHERE organizacion_id=$2`, [e?.message || String(e), org]);
      throw e;
    }
  } catch (e) { return err(res, e); }
}

// DELETE /api/instagram — desconecta (borra el token; los mensajes se conservan).
export async function disconnectInstagram(req: Request, res: Response) {
  try {
    const { org, rol } = ctx(req);
    if (!esGestor(rol)) return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden desconectar Instagram.' });
    await pool.query(`DELETE FROM instagram_cuentas WHERE organizacion_id=$1`, [org]);
    return ok(res, { connected: false });
  } catch (e) { return err(res, e); }
}

// ── Webhook (público) ─────────────────────────────────────────────────────

// GET /api/instagram/webhook — verificación de Meta al configurar el webhook.
export function verificarWebhook(req: Request, res: Response) {
  const esperado = instagramVerifyToken();
  if (req.query['hub.mode'] === 'subscribe' && esperado && req.query['hub.verify_token'] === esperado) {
    return res.status(200).send(String(req.query['hub.challenge'] || ''));
  }
  return res.sendStatus(403);
}

// POST /api/instagram/webhook — cuerpo en bruto (Buffer) para comprobar la firma.
export async function recibirWebhook(req: Request, res: Response) {
  const cuerpo: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  if (!firmaValida(cuerpo, req.headers['x-hub-signature-256'] as string | undefined)) return res.sendStatus(401);
  // Meta reintenta si no contestamos rápido: se responde ya y se procesa después.
  res.sendStatus(200);
  let datos: any;
  try { datos = JSON.parse(cuerpo.toString('utf8')); } catch { return; }
  procesarWebhook(datos).catch((e) => console.error('[instagram] webhook:', e?.message || e));
}

export async function procesarWebhook(datos: any): Promise<void> {
  if (datos?.object !== 'instagram') return;
  for (const entry of Array.isArray(datos.entry) ? datos.entry : []) {
    const { rows } = await pool.query(`SELECT organizacion_id FROM instagram_cuentas WHERE ig_user_id=$1`, [String(entry?.id || '')]);
    const org = rows[0]?.organizacion_id;
    if (!org) continue;
    for (const ev of Array.isArray(entry.messaging) ? entry.messaging : []) {
      // «Visto» de la otra persona (messaging_seen): hasta qué mensaje ha leído.
      if (ev?.read) {
        const quien = String(ev?.sender?.id || '');
        if (quien && quien !== String(entry.id)) {
          const hasta = ev.read.mid
            ? (await pool.query(`SELECT created_at FROM instagram_mensajes WHERE organizacion_id=$1 AND mid=$2`, [org, String(ev.read.mid)])).rows[0]?.created_at
            : null;
          const cuando = hasta || (ev.timestamp ? new Date(Number(ev.timestamp)) : new Date());
          await pool.query(`UPDATE instagram_contactos SET visto_at=GREATEST(COALESCE(visto_at, $3), $3) WHERE organizacion_id=$1 AND igsid=$2`, [org, quien, cuando]);
        }
        continue;
      }
      // Reacción a un mensaje (message_reactions).
      if (ev?.reaction?.mid) {
        const quien = String(ev?.sender?.id || '');
        const mia = quien === String(entry.id);
        const valor = ev.reaction.action === 'unreact' ? null : String(ev.reaction.emoji || (ev.reaction.reaction === 'love' ? '❤️' : ev.reaction.reaction || '❤️')).slice(0, 40);
        const { rows: r } = await pool.query(
          `UPDATE instagram_mensajes SET ${mia ? 'reaccion_nuestra' : 'reaccion_cliente'}=$3 WHERE organizacion_id=$1 AND mid=$2
             AND ${mia ? 'reaccion_nuestra' : 'reaccion_cliente'} IS DISTINCT FROM $3 RETURNING igsid`,
          [org, String(ev.reaction.mid), valor],
        );
        // Como en Instagram: «Ha reaccionado ❤️ a tu mensaje» en la lista y aviso.
        if (r.length && !mia && valor) await avisarReaccion(org, r[0].igsid, valor);
        continue;
      }
      const m = ev?.message;
      if (m?.mid && m.is_deleted) {
        // La persona anuló el mensaje en Instagram: aquí también deja de verse.
        const { rows: r } = await pool.query(
          `UPDATE instagram_mensajes SET texto=NULL, adjuntos=NULL, estado='anulado' WHERE organizacion_id=$1 AND mid=$2 AND estado<>'anulado' RETURNING igsid`,
          [org, String(m.mid)],
        );
        if (r.length) await recalcularUltimo(org, r[0].igsid);
        continue;
      }
      if (!m?.mid || m.is_unsupported) continue;
      const echo = Boolean(m.is_echo);
      const igsid = String(echo ? ev?.recipient?.id : ev?.sender?.id || '');
      if (!igsid || igsid === String(entry.id)) continue;
      const fecha = ev.timestamp ? new Date(Number(ev.timestamp)) : new Date();
      const texto = m.text ? String(m.text) : null;
      let adjuntos: Adjunto[] | null = Array.isArray(m.attachments) && m.attachments.length
        ? m.attachments.map((a: any) => ({ tipo: a?.type, url: a?.payload?.url || null })) : null;
      // Respuesta a una historia: se enseña la historia encima, como en Instagram.
      if (m.reply_to?.story?.url) adjuntos = [{ tipo: 'story_reply', url: String(m.reply_to.story.url) }, ...(adjuntos || [])];
      const respondeA = m.reply_to?.mid ? String(m.reply_to.mid) : null;
      const nuevo = await guardarMensajeRecibido(org, { igsid, mid: String(m.mid), saliente: echo, texto, adjuntos, fecha, contarNoLeido: !echo, respondeA });
      if (!nuevo) continue; // ya estaba (p. ej. el eco de un mensaje enviado desde Dominica)
      if (!echo) {
        await completarPerfil(org, igsid).catch(() => {});
        void avisarMensajeNuevo(org, igsid, texto, adjuntos);
        programarRespuestaBot(org, igsid);
      }
    }
  }
}

type Adjunto = { tipo: string; url: string | null; nombre?: string | null };

/** «[Imagen]», «[Vídeo]»… para la lista de conversaciones y los avisos. */
function resumenAdjunto(tipo?: string | null): string {
  switch (tipo) {
    case 'image': return '[Imagen]';
    case 'video': case 'ig_reel': case 'reel': return '[Vídeo]';
    case 'audio': return '[Audio]';
    case 'file': return '[Archivo]';
    case 'like_heart': return '❤️';
    case 'share': return '[Publicación compartida]';
    case 'story_mention': return '[Te ha mencionado en una historia]';
    case 'story_reply': return '[Ha respondido a tu historia]';
    default: return '[Adjunto]';
  }
}

/**
 * Aviso (push) a quien puede ver Comunicación Externa cuando llega un mensaje.
 * Solo se llama cuando el mensaje es nuevo de verdad (el INSERT no chocó), así
 * que aunque webhook y sincronización lo traigan a la vez, se avisa una vez.
 */
async function avisarMensajeNuevo(org: string, igsid: string, texto: string | null, adjuntos: Adjunto[] | null) {
  try {
    const { rows } = await pool.query(`SELECT name, username FROM instagram_contactos WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid]);
    const quien = rows[0]?.name || (rows[0]?.username ? `@${rows[0].username}` : 'Instagram');
    await sendPushToOrgModule(org, 'whatsapp', {
      title: `${quien} · Instagram`,
      body: (texto || resumenAdjunto(adjuntos?.[0]?.tipo)).slice(0, 180),
      url: `/dashboard/whatsapp?canal=instagram&ig=${encodeURIComponent(igsid)}`,
      tag: `instagram-${igsid}`,
      tipo: 'whatsapp',
    });
  } catch (e: any) { console.warn('[instagram] aviso:', e?.message || e); }
}

/** Una reacción del cliente: se ve en la lista de conversaciones y llega un aviso. */
async function avisarReaccion(org: string, igsid: string, emoji: string) {
  const texto = `Ha reaccionado ${emoji} a tu mensaje`;
  await pool.query(
    `UPDATE instagram_contactos SET last_message_at=GREATEST(COALESCE(last_message_at, NOW()), NOW()), last_message_text=$3 WHERE organizacion_id=$1 AND igsid=$2`,
    [org, igsid, texto],
  );
  void avisarMensajeNuevo(org, igsid, texto, null);
}

/** Tras borrar un mensaje, el último texto de la lista vuelve a ser el del último que queda. */
async function recalcularUltimo(org: string, igsid: string) {
  const { rows } = await pool.query(
    `SELECT texto, adjuntos FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid=$2 AND estado<>'anulado' ORDER BY created_at DESC LIMIT 1`,
    [org, igsid],
  );
  const u = rows[0];
  const resumen: string = u ? (u.texto || resumenAdjunto(u.adjuntos?.[0]?.tipo)) : '';
  await pool.query(`UPDATE instagram_contactos SET last_message_text=$3 WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid, resumen.slice(0, 300)]);
}

/**
 * Guarda un mensaje (del webhook o de la sincronización) y actualiza el
 * contacto. Devuelve false si ya estaba: el mid es único por despacho, así que
 * webhook y sincronización nunca lo duplican aunque lleguen a la vez.
 */
async function guardarMensajeRecibido(org: string, m: { igsid: string; mid: string; saliente: boolean; texto: string | null;
  adjuntos: Adjunto[] | null; fecha: Date; contarNoLeido: boolean; respondeA?: string | null }): Promise<boolean> {
  const ins = await pool.query(
    `INSERT INTO instagram_mensajes (organizacion_id, igsid, mid, direccion, texto, adjuntos, enviado_por, created_at, responde_a_mid)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (organizacion_id, mid) WHERE mid IS NOT NULL DO NOTHING RETURNING id`,
    [org, m.igsid, m.mid, m.saliente ? 'saliente' : 'entrante', m.texto, m.adjuntos ? JSON.stringify(m.adjuntos) : null,
      m.saliente ? 'Desde Instagram' : null, m.fecha, m.respondeA || null],
  );
  if (!ins.rowCount) return false;
  const a = m.adjuntos?.[0];
  const resumen = m.texto || (a ? resumenAdjunto(a.tipo) : '');
  await pool.query(
    `INSERT INTO instagram_contactos (organizacion_id, igsid, last_message_at, last_message_text, last_inbound_at, no_leidos)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (organizacion_id, igsid) DO UPDATE SET
       last_message_at = GREATEST(instagram_contactos.last_message_at, EXCLUDED.last_message_at),
       last_message_text = CASE WHEN EXCLUDED.last_message_at >= COALESCE(instagram_contactos.last_message_at, EXCLUDED.last_message_at) THEN EXCLUDED.last_message_text ELSE instagram_contactos.last_message_text END,
       last_inbound_at = COALESCE(GREATEST(instagram_contactos.last_inbound_at, EXCLUDED.last_inbound_at), instagram_contactos.last_inbound_at, EXCLUDED.last_inbound_at),
       no_leidos = instagram_contactos.no_leidos + EXCLUDED.no_leidos`,
    [org, m.igsid, m.fecha, resumen.slice(0, 300), m.saliente ? null : m.fecha, m.contarNoLeido ? 1 : 0],
  );
  if (m.contarNoLeido) avisarCambioInstagram(org);
  return true;
}

// ── Sincronización con la API de conversaciones (01/12/2026) ──────────────
// Los mensajes antes solo entraban por el webhook, y si Meta no lo manda la
// bandeja se quedaba vacía aunque en Instagram hubiera mensajes. Ahora, al
// abrir o refrescar la bandeja, se piden también las últimas conversaciones
// a Meta. Como mucho una vez cada SYNC_CADA_MS por despacho; si varias
// personas del despacho tienen la bandeja abierta, comparten la misma pasada.
const SYNC_CADA_MS = 8_000;
const NO_LEIDO_SI_RECIENTE_MS = 48 * 3600 * 1000; // la primera pasada no marca como no leído el historial antiguo
const syncEstado = new Map<string, { at: number; enCurso: Promise<void> | null; error: string | null }>();

export function errorSincronizacionInstagram(org: string): string | null {
  return syncEstado.get(org)?.error ?? null;
}

export async function sincronizarMensajesInstagram(org: string, o: { forzar?: boolean } = {}): Promise<void> {
  const e = syncEstado.get(org) || { at: 0, enCurso: null, error: null };
  syncEstado.set(org, e);
  if (e.enCurso) return e.enCurso;
  if (!o.forzar && Date.now() - e.at < SYNC_CADA_MS) return;
  e.at = Date.now();
  e.enCurso = (async () => {
    try {
      const cuenta = await cuentaInstagram(org);
      const { convs, completos } = await conversacionesInstagram(cuenta);
      for (const conv of convs) await guardarConversacion(org, cuenta, conv, completos);
      e.error = null;
    } catch (err: any) {
      e.error = err?.message || String(err);
      console.warn('[instagram] sincronización de mensajes', org, e.error);
    } finally {
      e.enCurso = null;
    }
  })();
  return e.enCurso;
}

/** «love» → ❤️; cualquier otro emoji tal cual. */
function emojiReaccion(r?: string | null): string | null {
  if (!r) return null;
  return (r === 'love' ? '❤️' : String(r)).slice(0, 40);
}

async function guardarConversacion(org: string, cuenta: { igUserId: string; username: string | null }, conv: ConversacionApiInstagram, completos = false) {
  const propia = (p?: { id?: string; username?: string }) =>
    Boolean(p && (String(p.id || '') === cuenta.igUserId || (cuenta.username && p.username === cuenta.username)));
  const otro = (conv.participants?.data || []).find((p) => p?.id && !propia(p));
  if (!otro?.id) return;
  const igsid = String(otro.id);
  // De más antiguo a más reciente, para que el último texto del contacto sea el correcto.
  const mensajes = [...(conv.messages?.data || [])].reverse();
  let algunoNuevo = false;
  // Lo que Meta ha devuelto, para poner al día respuestas/reacciones y ver qué se ha borrado.
  const vistos: { mid: string; respondeA: string | null; rc: string | null; rn: string | null }[] = [];
  for (const msg of mensajes) {
    if (!msg?.id) continue;
    {
      let rc: string | null = null; let rn: string | null = null;
      for (const r of msg.reactions?.data || []) {
        const emoji = emojiReaccion(r?.emoji || r?.reaction);
        if (!emoji) continue;
        const usuarios = r?.users?.length ? r.users : [{ id: '' }];
        for (const u of usuarios) {
          if (!u?.id || String(u.id) === igsid) rc = rc || emoji; else rn = rn || emoji;
        }
      }
      vistos.push({ mid: String(msg.id), respondeA: msg.reply_to?.mid ? String(msg.reply_to.mid) : null, rc, rn });
    }
    const saliente = String(msg.from?.id || '') !== igsid;
    const texto = msg.message ? String(msg.message) : null;
    const lista = msg.attachments?.data || [];
    const adjuntos: Adjunto[] | null = lista.length
      ? lista.map((x) => ({
        tipo: x.video_data ? 'video' : x.image_data ? 'image' : (x.mime_type || '').startsWith('audio') ? 'audio' : 'file',
        url: x.video_data?.url || x.image_data?.url || x.file_url || null,
      })) : null;
    if (!texto && !adjuntos) continue;
    const fecha = msg.created_time ? new Date(msg.created_time) : new Date();
    if (saliente && texto) {
      // Enviado desde Dominica: ya está guardado (con quién lo envió), aunque Meta lo identifique con otro id.
      const { rowCount } = await pool.query(
        `SELECT 1 FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid=$2 AND direccion='saliente' AND texto=$3
            AND created_at BETWEEN $4::timestamptz - INTERVAL '10 minutes' AND $4::timestamptz + INTERVAL '10 minutes' LIMIT 1`,
        [org, igsid, texto, fecha],
      );
      if (rowCount) continue;
    }
    if (saliente && !texto && adjuntos) {
      const { rowCount } = await pool.query(
        `SELECT 1 FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid=$2 AND direccion='saliente' AND texto IS NULL AND adjuntos IS NOT NULL
            AND created_at BETWEEN $3::timestamptz - INTERVAL '10 minutes' AND $3::timestamptz + INTERVAL '10 minutes' LIMIT 1`,
        [org, igsid, fecha],
      );
      if (rowCount) continue;
    }
    const nuevo = await guardarMensajeRecibido(org, {
      igsid, mid: String(msg.id), saliente, texto, adjuntos, fecha,
      contarNoLeido: !saliente && Date.now() - fecha.getTime() < NO_LEIDO_SI_RECIENTE_MS,
      respondeA: msg.reply_to?.mid ? String(msg.reply_to.mid) : null,
    });
    if (nuevo) algunoNuevo = true;
    if (nuevo && !saliente && Date.now() - fecha.getTime() < 10 * 60 * 1000) {
      void avisarMensajeNuevo(org, igsid, texto, adjuntos);
      programarRespuestaBot(org, igsid);
    }
  }
  if (vistos.length) {
    // Una sola consulta por conversación (no una por mensaje), y solo toca las filas que cambian.
    // Las reacciones solo se añaden aquí; quitarlas llega por el webhook (el formato de la API no es fiable para eso).
    await pool.query(
      `UPDATE instagram_mensajes m SET visto_en_sync=TRUE,
              responde_a_mid=COALESCE(m.responde_a_mid, v.r),
              reaccion_cliente=COALESCE(v.rc, m.reaccion_cliente),
              reaccion_nuestra=COALESCE(v.rn, m.reaccion_nuestra)
         FROM unnest($3::text[], $4::text[], $5::text[], $6::text[]) AS v(mid, r, rc, rn)
        WHERE m.organizacion_id=$1 AND m.igsid=$2 AND m.mid=v.mid
          AND (NOT m.visto_en_sync OR (m.responde_a_mid IS NULL AND v.r IS NOT NULL)
               OR (v.rc IS NOT NULL AND m.reaccion_cliente IS DISTINCT FROM v.rc)
               OR (v.rn IS NOT NULL AND m.reaccion_nuestra IS DISTINCT FROM v.rn))`,
      [org, igsid, vistos.map((x) => x.mid), vistos.map((x) => x.respondeA), vistos.map((x) => (completos ? x.rc : null)), vistos.map((x) => (completos ? x.rn : null))],
    );
    // Borrados: un mensaje que la sincronización ya había visto y que, dentro del
    // tramo que Meta ha devuelto, ya no aparece, se ha anulado en Instagram.
    // (Solo los vistos por la sincronización: los enviados desde Dominica pueden tener otro id en esta API.)
    const fechas = (conv.messages?.data || []).map((x) => (x.created_time ? new Date(x.created_time).getTime() : NaN)).filter((x) => !Number.isNaN(x));
    if (fechas.length) {
      const { rowCount } = await pool.query(
        `UPDATE instagram_mensajes SET texto=NULL, adjuntos=NULL, estado='anulado'
          WHERE organizacion_id=$1 AND igsid=$2 AND visto_en_sync AND estado<>'anulado' AND mid IS NOT NULL
            AND created_at >= $3 AND NOT (mid = ANY($4::text[]))`,
        [org, igsid, new Date(Math.min(...fechas)), vistos.map((x) => x.mid)],
      );
      if (rowCount) await recalcularUltimo(org, igsid);
    }
  }
  if (otro.username) {
    await pool.query(`UPDATE instagram_contactos SET username=COALESCE(username, $3) WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid, otro.username]);
  }
  if (algunoNuevo) await completarPerfil(org, igsid).catch(() => {});
}

/** Sincroniza antes de leer la bandeja, sin hacer esperar más de unos segundos. */
async function sincronizarAntesDeLeer(org: string) {
  if (process.env.INSTAGRAM_SYNC_AUTO === '0') return;
  // Lo que llegue más tarde se ve en la siguiente consulta (cada pocos segundos).
  await Promise.race([sincronizarMensajesInstagram(org).catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
}

/** Nombre, usuario y foto de quien escribe (una vez al día como mucho; si la
 *  foto ya ha caducado, cada hora como mucho). */
async function completarPerfil(org: string, igsid: string, fotoCaducada = false) {
  const { rows } = await pool.query(
    `SELECT perfil_leido_at FROM instagram_contactos WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid],
  );
  const leido = rows[0]?.perfil_leido_at;
  const espera = fotoCaducada ? 3600 * 1000 : 24 * 3600 * 1000;
  if (leido && Date.now() - new Date(leido).getTime() < espera) return;
  const c = await cuentaInstagram(org);
  const p = await perfilRemitente(c.token, igsid);
  // Con la foto caducada no se conserva el enlace viejo: no vuelve a funcionar.
  await pool.query(
    `UPDATE instagram_contactos SET username=COALESCE($3, username), name=COALESCE($4, name),
            profile_pic=CASE WHEN $6::boolean AND $5::text IS NULL THEN NULL ELSE COALESCE($5, profile_pic) END, perfil_leido_at=NOW()
      WHERE organizacion_id=$1 AND igsid=$2`,
    [org, igsid, p?.username || null, p?.name || null, p?.profile_pic || null, Boolean(fotoCaducada && p)],
  );
}

/** Las fotos de perfil de Instagram llegan con caducidad (el «oe=» del enlace,
 *  en hexadecimal) y a los pocos días dejan de cargar. ¿Ya ha caducado (o le
 *  quedan menos de 6 horas)? */
export function fotoInstagramCaducada(url: string | null | undefined, ahora = Date.now()): boolean {
  if (!url) return false;
  const m = /[?&]oe=([0-9A-Fa-f]+)/.exec(url);
  if (!m) return false;
  return parseInt(m[1], 16) * 1000 - ahora < 6 * 3600 * 1000;
}

// Renovación en segundo plano de las fotos caducadas al abrir la bandeja. Un
// juego por contacto a la vez, aunque haya varias personas con la bandeja
// abierta (y en el servidor, completarPerfil espera una hora entre intentos).
const renovandoFoto = new Set<string>();
function renovarFotosCaducadas(org: string, filas: { igsid: string; profile_pic: string | null }[]) {
  const pendientes = filas.filter((r) => fotoInstagramCaducada(r.profile_pic) && !renovandoFoto.has(`${org}:${r.igsid}`)).slice(0, 15);
  if (!pendientes.length) return;
  for (const r of pendientes) renovandoFoto.add(`${org}:${r.igsid}`);
  void (async () => {
    for (const r of pendientes) {
      try { await completarPerfil(org, r.igsid, true); } catch {
        // Instagram no la da: se vuelve a intentar dentro de una hora, no en
        // cada recarga de la bandeja (mientras tanto se ve el icono).
        await pool.query(`UPDATE instagram_contactos SET perfil_leido_at=NOW() WHERE organizacion_id=$1 AND igsid=$2`, [org, r.igsid]).catch(() => {});
      }
      finally { renovandoFoto.delete(`${org}:${r.igsid}`); }
    }
  })();
}

// ── Bandeja de mensajes ───────────────────────────────────────────────────

// GET /api/instagram/conversaciones
export async function listarConversaciones(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    await sincronizarAntesDeLeer(org);
    const { rows } = await pool.query(
      `SELECT c.igsid, c.username, c.name, c.profile_pic, c.client_id, c.last_message_at, c.last_message_text, c.no_leidos,
              c.last_inbound_at,
              e.first_name, e.last_name, e.commercial_name
         FROM instagram_contactos c
         LEFT JOIN entities e ON e.id = c.client_id AND e.organizacion_id = c.organizacion_id
        WHERE c.organizacion_id=$1
        ORDER BY c.last_message_at DESC NULLS LAST
        LIMIT 300`, [org],
    );
    renovarFotosCaducadas(org, rows);
    const conversaciones = rows.map((r) => ({
      igsid: r.igsid, username: r.username, nombre: r.name, foto: fotoInstagramCaducada(r.profile_pic) ? null : r.profile_pic, noLeidos: r.no_leidos,
      ultimoMensaje: r.last_message_text, ultimoMensajeAt: r.last_message_at,
      ventanaAbierta: Boolean(r.last_inbound_at && Date.now() - new Date(r.last_inbound_at).getTime() < VENTANA_AGENTE_MS),
      clienteId: r.client_id, cliente: r.client_id ? (r.commercial_name || `${r.first_name || ''} ${r.last_name || ''}`.trim()) : null,
    }));
    // ?conEstado=1 (la bandeja): también si falló la última consulta a Meta.
    if (req.query?.conEstado) return ok(res, { conversaciones, errorSincronizacion: errorSincronizacionInstagram(org) });
    return ok(res, conversaciones);
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/conversaciones/:igsid
export async function verConversacion(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const igsid = String(req.params.igsid);
    await sincronizarAntesDeLeer(org);
    const { rows: c } = await pool.query(`SELECT last_inbound_at, no_leidos, visto_at, bot_desactivado, bot_reactivado_at, abogado_turno FROM instagram_contactos WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid]);
    if (!c.length) return res.status(404).json({ success: false, error: 'Conversación no encontrada.' });
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT ${COLUMNAS_MENSAJE}
         FROM instagram_mensajes m WHERE m.organizacion_id=$1 AND m.igsid=$2 AND m.estado<>'anulado' ORDER BY m.created_at DESC LIMIT 500) x
        ORDER BY created_at ASC`, [org, igsid],
    );
    await pool.query(`UPDATE instagram_contactos SET no_leidos=0 WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid]);
    if (c[0].no_leidos > 0) avisarCambioInstagram(org);
    // Le llega el «visto» a la persona (como al abrir el chat en Instagram).
    if (c[0].no_leidos > 0) void cuentaInstagram(org).then((cu) => marcarVistoInstagram(cu, igsid)).catch(() => {});
    const ultimo = c[0].last_inbound_at ? new Date(c[0].last_inbound_at).getTime() : 0;
    const agenteHumano = Boolean(ultimo && Date.now() - ultimo >= VENTANA_MS);
    return ok(res, {
      mensajes: rows,
      ventanaAbierta: Boolean(ultimo && Date.now() - ultimo < VENTANA_AGENTE_MS),
      ventanaCierra: ultimo ? new Date(ultimo + (agenteHumano ? VENTANA_AGENTE_MS : VENTANA_MS)).toISOString() : null,
      agenteHumano,
      vistoHasta: c[0].visto_at || null,
      // Asistente con IA (03/12/2026): si está activo en el despacho y en esta conversación.
      asistente: await estadoAsistente(org, igsid, c[0]),
    });
  } catch (e) { return err(res, e); }
}

/**
 * Comprueba la ventana de Instagram (24 h, o 7 días con HUMAN_AGENT porque lo
 * envía una persona desde la bandeja). Devuelve null y ya ha respondido si no se puede.
 */
async function ventanaParaEnviar(res: Response, org: string, igsid: string): Promise<{ agenteHumano: boolean } | null> {
  const { rows: c } = await pool.query(`SELECT last_inbound_at FROM instagram_contactos WHERE organizacion_id=$1 AND igsid=$2`, [org, igsid]);
  if (!c.length) { res.status(404).json({ success: false, error: 'Conversación no encontrada.' }); return null; }
  const desde = c[0].last_inbound_at ? Date.now() - new Date(c[0].last_inbound_at).getTime() : Infinity;
  if (desde >= VENTANA_AGENTE_MS) {
    res.status(400).json({ success: false, error: 'Han pasado más de 7 días desde su último mensaje: Instagram no deja contestar hasta que vuelva a escribir.' });
    return null;
  }
  return { agenteHumano: desde >= VENTANA_MS };
}

/**
 * Columnas de un mensaje para el hilo; «responde_a» es la cita del mensaje al
 * que contesta (null si no contesta a ninguno; id null si ya no está aquí).
 */
const COLUMNAS_MENSAJE = `m.id, m.direccion, m.texto, m.adjuntos, m.enviado_por, m.estado, m.error, m.created_at, m.reaccion_cliente, m.reaccion_nuestra, m.automatico,
  (m.mid IS NOT NULL) AS reaccionable,
  CASE WHEN m.responde_a_mid IS NULL THEN NULL ELSE COALESCE(
    (SELECT json_build_object('id', o.id, 'direccion', o.direccion, 'texto', o.texto, 'tipo', o.adjuntos->0->>'tipo', 'anulado', o.estado='anulado')
       FROM instagram_mensajes o WHERE o.organizacion_id=m.organizacion_id AND o.igsid=m.igsid AND o.mid=m.responde_a_mid LIMIT 1),
    json_build_object('id', NULL)) END AS responde_a`;

/** Mira que el mensaje al que se contesta es de esta conversación y devuelve su mid (false: ya ha respondido con el error). */
async function midParaResponder(res: Response, org: string, igsid: string, id: unknown): Promise<string | null | false> {
  if (id === undefined || id === null || id === '') return null;
  const { rows } = await pool.query(
    `SELECT mid FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid=$2 AND id::text=$3 AND mid IS NOT NULL AND estado<>'anulado'`,
    [org, igsid, String(id)],
  );
  if (!rows.length) { res.status(400).json({ success: false, error: 'Ese mensaje ya no se puede responder.' }); return false; }
  return rows[0].mid;
}

async function estadoAsistente(org: string, igsid: string, c: { bot_desactivado?: boolean; bot_reactivado_at?: Date | null; abogado_turno?: string | null }) {
  const cfg = await configBot(org).catch(() => null);
  // «Lo lleváis vosotros»: ha contestado una persona del despacho y el asistente no se mete.
  const equipo = Boolean(cfg?.activo) && !c.bot_desactivado
    && await laLlevaUnaPersona(org, igsid, cfg!.pausaTrasHumanoHoras, c.bot_reactivado_at || null, new Date()).catch(() => false);
  return {
    disponible: Boolean(cfg?.activo),
    activo: Boolean(cfg?.activo) && !c.bot_desactivado && !equipo,
    pausadoAqui: Boolean(c.bot_desactivado),
    loLlevaElEquipo: equipo,
    abogado: c.abogado_turno ? await resolveUserName(c.abogado_turno).catch(() => null) : null,
  };
}

// PUT /api/instagram/conversaciones/:igsid/asistente { activo } → pausa o reactiva el asistente en esta conversación.
// Reactivar también le devuelve la conversación aunque la llevara una persona
// (cuenta desde ahora) y, si el último mensaje del cliente está sin contestar, lo contesta.
export async function cambiarAsistenteConversacion(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const igsid = String(req.params.igsid);
    const activo = req.body?.activo !== false;
    const { rows } = await pool.query(
      `UPDATE instagram_contactos SET bot_desactivado=$3, bot_reactivado_at = CASE WHEN $3 THEN bot_reactivado_at ELSE NOW() END
        WHERE organizacion_id=$1 AND igsid=$2 RETURNING bot_desactivado, bot_reactivado_at, abogado_turno`,
      [org, igsid, !activo],
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Conversación no encontrada.' });
    if (activo) programarRespuestaBot(org, igsid);
    return ok(res, await estadoAsistente(org, igsid, rows[0]));
  } catch (e) { return err(res, e); }
}

// POST /api/instagram/conversaciones/:igsid/escribiendo → alguien del despacho está escribiendo (el asistente espera).
export async function equipoEscribiendo(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    await pool.query(`UPDATE instagram_contactos SET equipo_escribiendo_at=NOW() WHERE organizacion_id=$1 AND igsid=$2`, [org, String(req.params.igsid)]);
    return ok(res, { ok: true });
  } catch (e) { return err(res, e); }
}

/** Para el asistente (services/instagramBot.ts): guarda su respuesta marcada como automática. */
export function guardarEnviadoInstagram(org: string, igsid: string, mid: string | null, texto: string | null, adjuntos: Adjunto[] | null,
  autor: string | null, respondeA: string | null, automatico: boolean) {
  return guardarEnviado(org, igsid, mid, texto, adjuntos, autor, respondeA, automatico);
}

/** Guarda lo enviado desde Dominica y pone al día la conversación. */
async function guardarEnviado(org: string, igsid: string, mid: string | null, texto: string | null, adjuntos: Adjunto[] | null, autor: string | null,
  respondeA: string | null = null, automatico = false) {
  // Si el eco del webhook llegó antes, la fila ya existe: se completa (y se marca automática si lo es).
  const { rows: ins } = await pool.query(
    `INSERT INTO instagram_mensajes (organizacion_id, igsid, mid, direccion, texto, adjuntos, enviado_por, responde_a_mid, automatico)
     VALUES ($1,$2,$3,'saliente',$4,$5,$6,$7,$8)
     ON CONFLICT (organizacion_id, mid) WHERE mid IS NOT NULL DO UPDATE SET enviado_por=EXCLUDED.enviado_por, adjuntos=COALESCE(instagram_mensajes.adjuntos, EXCLUDED.adjuntos),
       responde_a_mid=COALESCE(instagram_mensajes.responde_a_mid, EXCLUDED.responde_a_mid),
       automatico=instagram_mensajes.automatico OR EXCLUDED.automatico
     RETURNING id`,
    [org, igsid, mid, texto, adjuntos ? JSON.stringify(adjuntos) : null, autor, respondeA, automatico],
  );
  const { rows } = await pool.query(`SELECT ${COLUMNAS_MENSAJE} FROM instagram_mensajes m WHERE m.id=$1`, [ins[0].id]);
  await pool.query(
    `UPDATE instagram_contactos SET last_message_at=NOW(), last_message_text=$3 WHERE organizacion_id=$1 AND igsid=$2`,
    [org, igsid, (texto || resumenAdjunto(adjuntos?.[0]?.tipo)).slice(0, 300)],
  );
  return rows[0];
}

// POST /api/instagram/conversaciones/:igsid/mensajes { texto }
export async function enviarMensaje(req: Request, res: Response) {
  try {
    const { org, userId } = ctx(req);
    const igsid = String(req.params.igsid);
    const texto = String(req.body?.texto || '').trim();
    if (!texto) return res.status(400).json({ success: false, error: 'Escribe el mensaje.' });
    if (Buffer.byteLength(texto, 'utf8') > 1000) return res.status(400).json({ success: false, error: 'El mensaje es demasiado largo para Instagram (máx. ~1.000 caracteres).' });
    // La ventana se mira primero (solo base de datos); luego cuenta y autor a la vez.
    const v = await ventanaParaEnviar(res, org, igsid);
    if (!v) return;
    const respondeA = await midParaResponder(res, org, igsid, req.body?.respondeA);
    if (respondeA === false) return;
    const [cuenta, autor] = await Promise.all([cuentaInstagram(org), resolveUserName(userId).catch(() => null)]);
    const r = await enviarMensajeInstagram(cuenta, { igsid }, texto, { ...v, respondeA });
    return ok(res, await guardarEnviado(org, igsid, r?.message_id || null, texto, null, autor, respondeA));
  } catch (e) { return err(res, e); }
}

// Lo que Instagram admite por mensaje directo (02/12/2026).
const TIPOS_ADJUNTO: { re: RegExp; tipo: TipoAdjuntoInstagram; maxMb: number }[] = [
  { re: /^image\/(jpeg|png|gif)$/, tipo: 'image', maxMb: 8 },
  { re: /^video\/(mp4|quicktime|webm|ogg|x-msvideo)$/, tipo: 'video', maxMb: 25 },
  { re: /^audio\/(aac|mp4|x-m4a|m4a|wav|x-wav|wave)$/, tipo: 'audio', maxMb: 25 },
  { re: /^application\/pdf$/, tipo: 'file', maxMb: 25 },
];
export const ADJUNTO_MAX_BYTES = 25 * 1024 * 1024;

/**
 * POST /api/instagram/conversaciones/:igsid/adjunto
 *   multipart «archivo» (foto, GIF, vídeo, audio o PDF), o JSON { gifUrl } o { corazon: true }.
 * El archivo se guarda en la base de datos y se sirve en una URL pública con
 * un token imposible de adivinar: Meta lo descarga de ahí y en Dominica se sigue
 * viendo aunque se reinicie el servidor.
 */
export async function enviarAdjunto(req: Request, res: Response) {
  try {
    const { org, userId } = ctx(req);
    const igsid = String(req.params.igsid);
    const file = (req as any).file as Express.Multer.File | undefined;
    const gifUrl = String(req.body?.gifUrl || '').trim();
    const corazon = req.body?.corazon === true || req.body?.corazon === 'true';
    let adj: { tipo: TipoAdjuntoInstagram; url: string } | { tipo: 'like_heart' };
    let nombre: string | null = null;
    let guardar: (() => Promise<void>) | null = null;
    if (file) {
      const t = TIPOS_ADJUNTO.find((x) => x.re.test(file.mimetype));
      if (!t) return res.status(400).json({ success: false, error: 'Instagram no admite ese tipo de archivo. Fotos JPG, PNG o GIF; vídeo MP4 o MOV; audio M4A, AAC o WAV; o PDF.' });
      if (file.size > t.maxMb * 1024 * 1024) return res.status(400).json({ success: false, error: `El archivo es demasiado grande para Instagram (máx. ${t.maxMb} MB).` });
      const token = crypto.randomBytes(24).toString('hex');
      nombre = String(file.originalname || '').slice(0, 300) || null;
      adj = { tipo: t.tipo, url: `${instagramPublicBase()}/api/instagram/dm-archivo/${token}` };
      guardar = async () => {
        await pool.query(
          `INSERT INTO instagram_dm_archivos (token, organizacion_id, nombre, mimetype, tamano, datos, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [token, org, nombre, file.mimetype, file.size, file.buffer, userId],
        );
      };
    } else if (gifUrl) {
      if (!/^https:\/\/[^\s]+$/i.test(gifUrl) || gifUrl.length > 1000) return res.status(400).json({ success: false, error: 'GIF no válido.' });
      adj = { tipo: 'image', url: gifUrl };
    } else if (corazon) {
      adj = { tipo: 'like_heart' };
    } else {
      return res.status(400).json({ success: false, error: 'Falta el archivo.' });
    }
    const v = await ventanaParaEnviar(res, org, igsid);
    if (!v) return;
    const respondeA = adj.tipo === 'like_heart' ? null : await midParaResponder(res, org, igsid, req.body?.respondeA);
    if (respondeA === false) return;
    // Primero se guarda (Meta lo descarga en cuanto se le pide enviarlo).
    const [cuenta, autor] = await Promise.all([cuentaInstagram(org), resolveUserName(userId).catch(() => null), guardar ? guardar() : null]);
    const r = await enviarAdjuntoInstagram(cuenta, igsid, adj, { ...v, respondeA });
    const adjunto: Adjunto = adj.tipo === 'like_heart' ? { tipo: 'like_heart', url: null } : { tipo: adj.tipo, url: adj.url, nombre };
    return ok(res, await guardarEnviado(org, igsid, r?.message_id || null, null, [adjunto], autor, respondeA));
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/dm-archivo/:token — público: lo descarga Meta y lo enseña Dominica.
export async function servirArchivoMensaje(req: Request, res: Response) {
  const token = String(req.params.token || '');
  if (!/^[a-f0-9]{48}$/.test(token)) return res.sendStatus(404);
  const { rows } = await pool.query(`SELECT nombre, mimetype, datos FROM instagram_dm_archivos WHERE token=$1`, [token]).catch(() => ({ rows: [] as any[] }));
  const r = rows[0];
  if (!r) return res.sendStatus(404);
  res.setHeader('Content-Type', r.mimetype);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (r.nombre) res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(r.nombre)}`);
  return res.send(r.datos);
}

// POST /api/instagram/conversaciones/:igsid/mensajes/:id/reaccion { reaccionar }
export async function reaccionarMensaje(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const igsid = String(req.params.igsid);
    const reaccionar = req.body?.reaccionar !== false;
    const { rows } = await pool.query(
      `SELECT mid FROM instagram_mensajes WHERE organizacion_id=$1 AND igsid=$2 AND id::text=$3`, [org, igsid, String(req.params.id)],
    );
    if (!rows[0]?.mid) return res.status(404).json({ success: false, error: 'Mensaje no encontrado.' });
    const cuenta = await cuentaInstagram(org);
    await reaccionarInstagram(cuenta, igsid, rows[0].mid, reaccionar);
    await pool.query(`UPDATE instagram_mensajes SET reaccion_nuestra=$3 WHERE organizacion_id=$1 AND id::text=$2`, [org, String(req.params.id), reaccionar ? '❤️' : null]);
    return ok(res, { reaccion: reaccionar ? '❤️' : null });
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/avisos → conversaciones con mensajes sin leer (campana). Sin cuenta: lista vacía.
// GET /api/instagram/no-leidos — solo el número, para las burbujas (sin llamar a Meta).
export async function noLeidosInstagram(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const { rows } = await pool.query(
      `SELECT COALESCE(SUM(no_leidos),0)::int AS n FROM instagram_contactos
        WHERE organizacion_id=$1 AND EXISTS (SELECT 1 FROM instagram_cuentas WHERE organizacion_id=$1)`, [org],
    );
    return ok(res, { n: rows[0].n });
  } catch (e) { return err(res, e); }
}

export async function avisosInstagram(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const { rows } = await pool.query(
      `SELECT igsid, username, name, profile_pic, no_leidos, last_message_text, last_message_at
         FROM instagram_contactos
        WHERE organizacion_id=$1 AND no_leidos > 0 AND last_message_at > NOW() - INTERVAL '48 hours'
          AND EXISTS (SELECT 1 FROM instagram_cuentas WHERE organizacion_id=$1)
        ORDER BY last_message_at DESC LIMIT 30`, [org],
    );
    return ok(res, rows.map((r) => ({
      igsid: r.igsid, nombre: r.name || (r.username ? `@${r.username}` : null), foto: fotoInstagramCaducada(r.profile_pic) ? null : r.profile_pic,
      noLeidos: r.no_leidos, ultimoMensaje: r.last_message_text, ultimoMensajeAt: r.last_message_at,
    })));
  } catch (e) { return err(res, e); }
}

// ── Publicaciones ─────────────────────────────────────────────────────────

// GET /api/instagram/medios?after=
export async function listarMedios(req: Request, res: Response) {
  try {
    const c = await cuentaInstagram(ctx(req).org);
    return ok(res, await listarMediosInstagram(c, req.query.after ? String(req.query.after) : undefined));
  } catch (e) { return err(res, e); }
}

// DELETE /api/instagram/medios/:mediaId — borra la publicación en Instagram (no se puede deshacer).
export async function borrarMedio(req: Request, res: Response) {
  try {
    const { org, rol } = ctx(req);
    if (!esGestor(rol)) return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden borrar publicaciones de Instagram.' });
    const mediaId = String(req.params.mediaId);
    let c;
    try { c = await medioPropio(org, mediaId); } catch (e: any) {
      // Ya no existe (p. ej. la borró otra persona a la vez): no es un error para quien pulsa.
      if (e?.status === 404) return ok(res, { borrado: true, yaNoExistia: true });
      throw e;
    }
    await borrarMedioInstagram(c, mediaId);
    return ok(res, { borrado: true });
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/historias → historias activas (24 h). Si falla, lista vacía.
export async function listarHistorias(req: Request, res: Response) {
  try {
    const c = await cuentaInstagram(ctx(req).org);
    return ok(res, await historiasInstagram(c).catch(() => []));
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/pagina → Página de Facebook vinculada y sus últimas publicaciones.
export async function verPaginaFacebook(req: Request, res: Response) {
  try {
    const c = await cuentaInstagram(ctx(req).org);
    return ok(res, await paginaFacebookInstagram(c));
  } catch (e) { return err(res, e); }
}

// GET /api/instagram/archivo/:token — público: Meta descarga de aquí lo que se publica.
export async function servirArchivo(req: Request, res: Response) {
  const token = String(req.params.token || '');
  if (!/^[a-f0-9]{48}$/.test(token)) return res.sendStatus(404);
  const { rows } = await pool.query(
    `SELECT archivo, mimetype FROM instagram_subidas WHERE token=$1 AND estado IN ('subiendo','procesando') AND created_at > NOW() - INTERVAL '2 hours'`,
    [token],
  ).catch(() => ({ rows: [] as any[] }));
  const r = rows[0];
  if (!r || !fs.existsSync(r.archivo)) return res.sendStatus(404);
  res.setHeader('Content-Type', r.mimetype);
  return res.sendFile(r.archivo);
}

const FORMATOS: FormatoInstagram[] = ['REELS', 'IMAGE', 'STORIES'];

// POST /api/instagram/publicar (multipart: archivo + formato, caption, shareToFeed, thumbOffsetMs)
export async function publicar(req: Request, res: Response) {
  const file = (req as any).file as Express.Multer.File | undefined;
  try {
    const { org } = ctx(req);
    if (!file) return res.status(400).json({ success: false, error: 'Falta el archivo.' });
    const b = req.body || {};
    const formato = (FORMATOS.includes(b.formato) ? b.formato : 'REELS') as FormatoInstagram;
    const esVideo = file.mimetype.startsWith('video/');
    if (formato === 'REELS' && !esVideo) throw new InstagramError('Un reel tiene que ser un vídeo.', 'formato', 400);
    if (formato === 'IMAGE' && file.mimetype !== 'image/jpeg') throw new InstagramError('Instagram solo publica fotos en JPG.', 'formato', 400);
    const cuenta = await cuentaInstagram(org);
    const token = crypto.randomBytes(24).toString('hex');
    await pool.query(
      `INSERT INTO instagram_subidas (token, organizacion_id, archivo, mimetype) VALUES ($1,$2,$3,$4)`,
      [token, org, file.path, file.mimetype],
    );
    const url = `${instagramPublicBase()}/api/instagram/archivo/${token}`;
    const thumb = b.thumbOffsetMs !== undefined && b.thumbOffsetMs !== '' ? Number(b.thumbOffsetMs) : undefined;
    let containerId: string;
    try {
      containerId = await crearContenedorInstagram(cuenta, {
        formato, url, esVideo, caption: String(b.caption || ''),
        shareToFeed: b.shareToFeed === undefined ? true : String(b.shareToFeed) === 'true',
        thumbOffsetMs: Number.isFinite(thumb) ? thumb : undefined,
      });
    } catch (e) {
      await terminarSubida(token, 'error', (e as any)?.message);
      throw e;
    }
    await pool.query(`UPDATE instagram_subidas SET container_id=$1, estado='procesando' WHERE token=$2`, [containerId, token]);
    void seguirPublicacion(org, token, containerId);
    return ok(res, { publicacionId: token });
  } catch (e) {
    if (file?.path) fs.promises.unlink(file.path).catch(() => {});
    return err(res, e);
  }
}

async function terminarSubida(token: string, estado: string, error?: string | null, mediaId?: string | null) {
  const { rows } = await pool.query(
    `UPDATE instagram_subidas SET estado=$2, error=$3, media_id=COALESCE($4, media_id) WHERE token=$1 RETURNING archivo`,
    [token, estado, error || null, mediaId || null],
  );
  if (rows[0]?.archivo) fs.promises.unlink(rows[0].archivo).catch(() => {});
}

/** Espera a que Meta procese el archivo y lo publica (hasta ~10 min). */
async function seguirPublicacion(org: string, token: string, containerId: string) {
  try {
    const cuenta = await cuentaInstagram(org);
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, i < 6 ? 5000 : 10000));
      const { estado, detalle } = await estadoContenedorInstagram(cuenta, containerId);
      if (estado === 'FINISHED') {
        const mediaId = await publicarContenedorInstagram(cuenta, containerId);
        await terminarSubida(token, 'publicado', null, mediaId);
        return;
      }
      if (estado === 'ERROR' || estado === 'EXPIRED') {
        await terminarSubida(token, 'error', detalle || 'Instagram no ha podido procesar el archivo.');
        return;
      }
    }
    await terminarSubida(token, 'error', 'Instagram está tardando demasiado en procesar el archivo.');
  } catch (e: any) {
    await terminarSubida(token, 'error', e?.message || String(e));
  }
}

// GET /api/instagram/publicar/:token — estado de una publicación en curso.
export async function estadoPublicacion(req: Request, res: Response) {
  try {
    const { rows } = await pool.query(
      `SELECT estado, error, media_id FROM instagram_subidas WHERE token=$1 AND organizacion_id=$2`, [req.params.token, ctx(req).org],
    );
    if (!rows.length) return res.status(404).json({ success: false, error: 'Publicación no encontrada.' });
    let enlace: string | null = null;
    if (rows[0].estado === 'publicado' && rows[0].media_id) {
      enlace = await enlaceMedioInstagram(await cuentaInstagram(ctx(req).org), rows[0].media_id).catch(() => null);
    }
    return ok(res, { estado: rows[0].estado, error: rows[0].error, mediaId: rows[0].media_id, enlace });
  } catch (e) { return err(res, e); }
}

// ── Comentarios ───────────────────────────────────────────────────────────

/** El medio es de la cuenta conectada a este despacho. */
async function medioPropio(org: string, mediaId: string) {
  const c = await cuentaInstagram(org);
  const { igUserId } = c;
  const r = await fetch(`https://graph.facebook.com/v26.0/${encodeURIComponent(mediaId)}?fields=owner,username`, { headers: { Authorization: `Bearer ${c.token}` } });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok || (d?.owner?.id && String(d.owner.id) !== igUserId)) throw new InstagramError('Publicación no encontrada.', 'not_found', 404);
  return c;
}

// GET /api/instagram/medios/:mediaId/comentarios
export async function listarComentarios(req: Request, res: Response) {
  try {
    const c = await medioPropio(ctx(req).org, String(req.params.mediaId));
    return ok(res, await comentariosInstagram(c, String(req.params.mediaId)));
  } catch (e) { return err(res, e); }
}

// POST /api/instagram/comentarios/:id/responder { texto, privado? }
export async function responderComentario(req: Request, res: Response) {
  try {
    const { org } = ctx(req);
    const texto = String(req.body?.texto || '').trim();
    if (!texto) return res.status(400).json({ success: false, error: 'Escribe la respuesta.' });
    const c = await cuentaInstagram(org);
    const id = String(req.params.id);
    if (req.body?.privado) {
      // Respuesta privada: un mensaje directo a quien comentó (una sola vez, en los 7 días siguientes).
      return ok(res, await enviarMensajeInstagram(c, { commentId: id }, texto));
    }
    return ok(res, await responderComentarioInstagram(c, id, texto));
  } catch (e) { return err(res, e); }
}

// POST /api/instagram/comentarios/:id/ocultar { ocultar }
export async function ocultarComentario(req: Request, res: Response) {
  try {
    const c = await cuentaInstagram(ctx(req).org);
    return ok(res, await ocultarComentarioInstagram(c, String(req.params.id), req.body?.ocultar !== false));
  } catch (e) { return err(res, e); }
}

// DELETE /api/instagram/comentarios/:id
export async function borrarComentario(req: Request, res: Response) {
  try {
    const c = await cuentaInstagram(ctx(req).org);
    return ok(res, await borrarComentarioInstagram(c, String(req.params.id)));
  } catch (e) { return err(res, e); }
}
