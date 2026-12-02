import crypto from 'crypto';
import pool from '../config/database';
import { encryptPassword, decryptPassword } from './emailCrypto';

// ── Instagram (API de Instagram con inicio de sesión unificado) ────────────
// Meta ya no ofrece el "inicio de sesión de Instagram" a las apps nuevas: se
// entra con Facebook Login for Business y una configuración del caso de uso
// "API de Instagram". Todo va por graph.facebook.com; no hace falta página de
// Facebook. Una cuenta profesional (empresa o creador) por despacho.
// Hace falta en el entorno del backend:
//   META_APP_ID / META_APP_SECRET  (Meta → la app → Configuración de la app →
//     Básica; también valen INSTAGRAM_APP_ID / INSTAGRAM_APP_SECRET)
//   INSTAGRAM_CONFIG_ID  (identificador de la configuración creada en
//     "API setup with Unified login" → "Crear nueva configuración")
//   INSTAGRAM_REDIRECT_URI  (la URL de redirección de esa configuración; por
//     defecto la de producción)
//   INSTAGRAM_WEBHOOK_VERIFY_TOKEN  (el mismo texto que se pone al configurar
//     el webhook en Meta)
//   INSTAGRAM_PUBLIC_BASE_URL  (URL pública del backend desde la que Meta
//     descarga los vídeos e imágenes que se publican; por defecto producción)
// El token es de un usuario del sistema del portfolio del cliente: no caduca
// mientras no se quite la app o se cambie la cuenta de portfolio.

const API = 'https://graph.facebook.com';
export const IG_VERSION = 'v26.0';
export const INSTAGRAM_AUTHORIZE_URL = `https://www.facebook.com/${IG_VERSION}/dialog/oauth`;

const env = (k: string) => (process.env[k] || '').trim();
const appId = () => env('META_APP_ID') || env('INSTAGRAM_APP_ID');
const appSecret = () => env('META_APP_SECRET') || env('INSTAGRAM_APP_SECRET');

/** Lo que falta en el entorno para poder conectar (vacío = todo listo). */
export function instagramFaltaConfig(): string[] {
  const f: string[] = [];
  if (!appId()) f.push('META_APP_ID');
  if (!appSecret()) f.push('META_APP_SECRET');
  if (!env('INSTAGRAM_CONFIG_ID')) f.push('INSTAGRAM_CONFIG_ID');
  return f;
}
export function instagramConfigurado(): boolean {
  return instagramFaltaConfig().length === 0;
}
function requerido(v: string, nombre: string): string {
  if (!v) throw new InstagramError(`${nombre} no está configurado en el backend`, 'no_config', 503);
  return v;
}
export const instagramAppId = () => requerido(appId(), 'META_APP_ID');
const instagramAppSecret = () => requerido(appSecret(), 'META_APP_SECRET');
export const instagramConfigId = () => requerido(env('INSTAGRAM_CONFIG_ID'), 'INSTAGRAM_CONFIG_ID');
export function instagramRedirectUri(): string {
  return env('INSTAGRAM_REDIRECT_URI') || 'https://vantia.up.railway.app/api/instagram/callback';
}
export function instagramPublicBase(): string {
  return (env('INSTAGRAM_PUBLIC_BASE_URL') || 'https://vantia.up.railway.app').replace(/\/+$/, '');
}
export function instagramVerifyToken(): string {
  return env('INSTAGRAM_WEBHOOK_VERIFY_TOKEN');
}

export class InstagramError extends Error {
  constructor(message: string, public code?: string | number, public status = 502) { super(message); }
}

// Mensajes en castellano para los errores que puede ver un usuario.
function mensajeError(code: any, subcode: any, msg: string): string {
  if (code === 190 || code === 102) return 'La conexión con Instagram ha caducado o se ha retirado. Vuelve a conectar la cuenta.';
  // Antes que el de permisos: comparte el código 10.
  if ((code === 10 && subcode === 2534022) || /outside of allowed window/i.test(msg)) {
    return 'Han pasado más de 24 horas desde el último mensaje de esta persona: Instagram no deja contestar hasta que vuelva a escribir.';
  }
  if (subcode === 2534041 || /disabled access to Instagram Direct/i.test(msg)) {
    return 'La cuenta de Instagram no deja leer los mensajes desde otras aplicaciones. Solo se cambia desde la app del móvil, con la sesión iniciada en esa cuenta: perfil → menú ☰ → Mensajes y respuestas a historias → Herramientas conectadas → activa «Permitir acceso a los mensajes». Si no lo encuentras, escribe «Herramientas conectadas» en el buscador de ese menú.';
  }
  if (code === 10 || code === 200) return 'Falta un permiso de Instagram. Vuelve a conectar la cuenta y acepta todos los permisos.';
  if (code === 4 || code === 17 || code === 32 || code === 613) return 'Instagram limita el número de peticiones. Espera un poco y vuelve a intentarlo.';
  if (code === 9 && subcode === 2207042) return 'Instagram no deja publicar más hoy desde esta cuenta (límite diario).';
  return msg || 'Error de Instagram';
}

async function igFetch(url: string, opts: { token?: string; method?: string; body?: any; form?: Record<string, string> } = {}) {
  const headers: Record<string, string> = {};
  let body: any;
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form);
  } else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(url, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  const data: any = await res.json().catch(() => ({}));
  const e = data?.error;
  if (!res.ok || e) {
    const code = e?.code ?? data?.code;
    const msg = e?.message || `Error de Instagram (${res.status})`;
    throw new InstagramError(mensajeError(code, e?.error_subcode, msg), code, code === 190 || code === 102 ? 401 : (res.status >= 500 ? 502 : 400));
  }
  return data;
}

const g = (path: string) => `${API}/${IG_VERSION}/${path.replace(/^\/+/, '')}`;

// ── Inicio de sesión ──────────────────────────────────────────────────────

export function urlAutorizacionInstagram(state: string): string {
  const q = new URLSearchParams({
    client_id: instagramAppId(),
    config_id: instagramConfigId(),
    redirect_uri: instagramRedirectUri(),
    response_type: 'code',
    state,
  });
  return `${INSTAGRAM_AUTHORIZE_URL}?${q.toString()}`;
}

/** code → token del usuario del sistema del portfolio del cliente. */
export async function canjearCodigoInstagram(code: string) {
  const q = new URLSearchParams({
    client_id: instagramAppId(),
    client_secret: instagramAppSecret(),
    redirect_uri: instagramRedirectUri(),
    code: code.replace(/#_$/, ''),
  });
  const d = await igFetch(g(`oauth/access_token?${q.toString()}`));
  if (!d?.access_token) throw new InstagramError('Meta no ha devuelto el token.');
  const expiresIn = Number(d.expires_in || 0);
  return { accessToken: String(d.access_token), expiresIn: expiresIn > 0 ? expiresIn : null };
}

/**
 * Token de usuario de corta duración (configuración de Facebook Login con
 * "token de acceso de usuario") → de 60 días. Los tokens de página que salen
 * de uno de larga duración no caducan.
 */
export async function tokenLargaDuracion(token: string) {
  const q = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: instagramAppId(),
    client_secret: instagramAppSecret(),
    fb_exchange_token: token,
  });
  const d = await igFetch(g(`oauth/access_token?${q.toString()}`));
  if (!d?.access_token) throw new InstagramError('Meta no ha devuelto el token.');
  const expiresIn = Number(d.expires_in || 0);
  return { accessToken: String(d.access_token), expiresIn: expiresIn > 0 ? expiresIn : null };
}

type CuentaCompartida ={ id: string; username?: string };

/** Permisos concedidos al token y, por permiso, a qué activos (debug_token). */
export async function permisosDelToken(token: string) {
  const app = `${instagramAppId()}|${instagramAppSecret()}`;
  const d = await igFetch(g(`debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(app)}`));
  const datos = d?.data || {};
  return {
    scopes: (datos.scopes || []).map(String) as string[],
    granular: (datos.granular_scopes || []) as { scope: string; target_ids?: string[] }[],
  };
}

/**
 * Portfolio del cliente y cuentas de Instagram que ha compartido con la app.
 * La vía documentada es /me/assigned_instagram_accounts, pero devuelve [] si a
 * la configuración le falta business_management; entonces se prueba con los
 * activos del propio token, las cuentas del portfolio y las de sus páginas.
 */
export async function cuentasCompartidasInstagram(token: string) {
  // client_business_id solo existe en el usuario del sistema; con un token de usuario normal Meta da error.
  const yo = await igFetch(g('me?fields=id,client_business_id'), { token }).catch(() => igFetch(g('me?fields=id'), { token }));
  const clientBusinessId = yo?.client_business_id ? String(yo.client_business_id) : null;
  const lista = (d: any): CuentaCompartida[] => (d?.data || []).map((a: any) => ({ id: String(a.id), username: a.username }));
  const intentar = async (f: () => Promise<CuentaCompartida[]>) => { try { return await f(); } catch { return []; } };

  let cuentas = await intentar(async () => lista(await igFetch(g('me/assigned_instagram_accounts?fields=id,username'), { token })));
  let permisos: string[] = [];
  if (!cuentas.length) {
    const p = await permisosDelToken(token).catch(() => null);
    permisos = p?.scopes || [];
    const ids = new Set<string>();
    for (const s of p?.granular || []) if (s.scope.startsWith('instagram_')) for (const id of s.target_ids || []) ids.add(String(id));
    cuentas = [...ids].map((id) => ({ id }));
  }
  if (!cuentas.length && clientBusinessId) {
    cuentas = await intentar(async () => lista(await igFetch(g(`${clientBusinessId}/owned_instagram_accounts?fields=id,username`), { token })));
  }
  if (!cuentas.length) {
    cuentas = await intentar(async () => {
      const d = await igFetch(g('me/accounts?fields=instagram_business_account{id,username}'), { token });
      return (d?.data || []).filter((p: any) => p.instagram_business_account?.id)
        .map((p: any) => ({ id: String(p.instagram_business_account.id), username: p.instagram_business_account.username }));
    });
  }
  return { clientBusinessId, cuentas, permisos };
}

export async function perfilInstagram(token: string, igUserId: string) {
  return igFetch(g(`${igUserId}?fields=id,username,name,biography,website,profile_picture_url,followers_count,follows_count,media_count`), { token });
}

/**
 * Página de Facebook vinculada a la cuenta y su token. Con un token de usuario
 * (Facebook Login normal) los mensajes se mandan como la página; con el token
 * del usuario del sistema (Unified Login) no hay página y devuelve null.
 */
export async function paginaDeInstagram(token: string, igUserId: string): Promise<{ pageId: string; pageToken: string } | null> {
  try {
    const d = await igFetch(g('me/accounts?fields=id,access_token,instagram_business_account{id}&limit=100'), { token });
    const p = (d?.data || []).find((x: any) => String(x.instagram_business_account?.id || '') === igUserId && x.access_token);
    return p ? { pageId: String(p.id), pageToken: String(p.access_token) } : null;
  } catch { return null; }
}

/**
 * Versión de los avisos que se piden a Meta. Al cambiarla, las cuentas ya
 * conectadas se vuelven a suscribir solas (ver getInstagramStatus).
 * v2 (02/12/2026): además de mensajes y comentarios, el «visto»
 * (messaging_seen) y las reacciones (message_reactions); antes no se pedían
 * y por eso el «Visto» nunca llegaba.
 */
export const VERSION_WEBHOOK_INSTAGRAM = 'v2';
const CAMPOS_CUENTA = 'messages,comments,messaging_seen,message_reactions';
const CAMPOS_PAGINA = 'messages,feed,message_reads,message_reactions';

/** Activa los avisos (webhook) para la cuenta. Devuelve si se pudieron pedir todos o solo los básicos. */
export async function suscribirWebhooksInstagram(c: { igUserId: string; token: string; pageId?: string | null }): Promise<'completo' | 'basico'> {
  let resultado: 'completo' | 'basico' = 'completo';
  try {
    await igFetch(g(`${c.igUserId}/subscribed_apps`), { token: c.token, form: { subscribed_fields: CAMPOS_CUENTA } });
  } catch (e: any) {
    // Si Meta no acepta algún campo nuevo, al menos mensajes y comentarios.
    console.warn('[instagram] suscripción completa rechazada, se piden los básicos:', e?.message || e);
    await igFetch(g(`${c.igUserId}/subscribed_apps`), { token: c.token, form: { subscribed_fields: 'messages,comments' } });
    resultado = 'basico';
  }
  // Por Facebook Login, Meta solo manda los avisos si la app está instalada en la página.
  // Pide pages_manage_metadata, que no siempre se puede añadir al ajuste: si falla, se sigue con la de la cuenta.
  if (c.pageId) {
    await igFetch(g(`${c.pageId}/subscribed_apps`), { token: c.token, form: { subscribed_fields: CAMPOS_PAGINA } })
      .catch(() => igFetch(g(`${c.pageId}/subscribed_apps`), { token: c.token, form: { subscribed_fields: 'messages,feed' } }))
      .catch((e) => console.warn('[instagram] no se pudo suscribir la página', c.pageId, e?.message || e));
  }
  return resultado;
}

export async function guardarCuentaInstagram(org: string, userId: string,
  t: { accessToken: string; expiresIn: number | null; clientBusinessId: string | null; pageId?: string | null }, perfil: any) {
  await pool.query(
    `INSERT INTO instagram_cuentas (organizacion_id, ig_user_id, username, name, profile_picture, client_business_id, page_id, access_token_enc,
                                    token_expiry, token_refreshed_at, connected_by, connected_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),$10,NOW(),NOW())
     ON CONFLICT (organizacion_id) DO UPDATE SET
       ig_user_id=EXCLUDED.ig_user_id, username=EXCLUDED.username, name=EXCLUDED.name, profile_picture=EXCLUDED.profile_picture,
       client_business_id=EXCLUDED.client_business_id, page_id=EXCLUDED.page_id, access_token_enc=EXCLUDED.access_token_enc,
       token_expiry=EXCLUDED.token_expiry, token_refreshed_at=NOW(), connected_by=EXCLUDED.connected_by, connected_at=NOW(), updated_at=NOW()`,
    [org, String(perfil.id), perfil.username || null, perfil.name || null, perfil.profile_picture_url || null,
      t.clientBusinessId, t.pageId || null, encryptPassword(t.accessToken), t.expiresIn ? new Date(Date.now() + t.expiresIn * 1000) : null, userId],
  );
}

export interface CuentaInstagram { igUserId: string; token: string; username: string | null; pageId: string | null }

export async function cuentaInstagram(org: string): Promise<CuentaInstagram> {
  const { rows } = await pool.query(
    `SELECT ig_user_id, username, page_id, access_token_enc, token_expiry FROM instagram_cuentas WHERE organizacion_id=$1`, [org],
  );
  if (!rows.length) throw new InstagramError('No hay ninguna cuenta de Instagram conectada.', 'not_connected', 404);
  if (rows[0].token_expiry && new Date(rows[0].token_expiry).getTime() < Date.now()) {
    throw new InstagramError('La conexión con Instagram ha caducado. Vuelve a conectar la cuenta.', 190, 401);
  }
  return { igUserId: rows[0].ig_user_id, token: decryptPassword(rows[0].access_token_enc), username: rows[0].username, pageId: rows[0].page_id || null };
}

// ── Webhook ────────────────────────────────────────────────────────────────

/** Firma X-Hub-Signature-256 (HMAC-SHA256 del cuerpo con el secreto de la app). */
export function firmaValida(cuerpo: Buffer, cabecera: string | undefined): boolean {
  if (!cabecera || !cabecera.startsWith('sha256=')) return false;
  // El secreto de la app de Meta (con cualquiera de los dos nombres).
  const secretos = [env('META_APP_SECRET'), env('INSTAGRAM_APP_SECRET')].filter(Boolean);
  const recibida = Buffer.from(cabecera.slice(7), 'hex');
  return secretos.some((s) => {
    const esperada = crypto.createHmac('sha256', s).update(cuerpo).digest();
    return esperada.length === recibida.length && crypto.timingSafeEqual(esperada, recibida);
  });
}

// ── Mensajes ───────────────────────────────────────────────────────────────

export async function perfilRemitente(token: string, igsid: string) {
  return igFetch(g(`${igsid}?fields=name,username,profile_pic`), { token });
}

export async function enviarMensajeInstagram(c: CuentaInstagram, destino: { igsid?: string; commentId?: string }, texto: string,
  o: { agenteHumano?: boolean; respondeA?: string | null } = {}) {
  const recipient = destino.commentId ? { comment_id: destino.commentId } : { id: destino.igsid };
  const etiqueta = o.agenteHumano ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : {};
  // reply_to: responde a un mensaje concreto del chat (Message Replies API).
  const respuesta = o.respondeA ? { reply_to: { mid: o.respondeA } } : {};
  return igFetch(g(`${c.pageId || c.igUserId}/messages`), { token: c.token, body: { recipient, message: { text: texto }, ...respuesta, ...etiqueta } });
}

export type TipoAdjuntoInstagram = 'image' | 'video' | 'audio' | 'file';

/**
 * Manda un adjunto por mensaje directo (02/12/2026): foto o GIF, vídeo, audio,
 * PDF (Meta lo descarga de la URL pública) o el corazón «like_heart».
 */
export async function enviarAdjuntoInstagram(c: CuentaInstagram, igsid: string,
  adj: { tipo: TipoAdjuntoInstagram; url: string } | { tipo: 'like_heart' }, o: { agenteHumano?: boolean; respondeA?: string | null } = {}) {
  const etiqueta = {
    ...(o.agenteHumano ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : {}),
    ...(o.respondeA && adj.tipo !== 'like_heart' ? { reply_to: { mid: o.respondeA } } : {}),
  };
  const message = adj.tipo === 'like_heart'
    ? { attachment: { type: 'like_heart' } }
    : { attachment: { type: adj.tipo, payload: { url: adj.url } } };
  return igFetch(g(`${c.pageId || c.igUserId}/messages`), { token: c.token, body: { recipient: { id: igsid }, message, ...etiqueta } });
}

/** Reacciona (❤️) a un mensaje o quita la reacción. La API solo admite «love». */
export async function reaccionarInstagram(c: CuentaInstagram, igsid: string, mid: string, reaccionar: boolean) {
  return igFetch(g(`${c.pageId || c.igUserId}/messages`), {
    token: c.token,
    body: { recipient: { id: igsid }, sender_action: reaccionar ? 'react' : 'unreact', payload: { message_id: mid, ...(reaccionar ? { reaction: 'love' } : {}) } },
  });
}

/** «Visto» para quien escribió (mark_seen). Si Meta no lo acepta, no pasa nada. */
export async function marcarVistoInstagram(c: CuentaInstagram, igsid: string) {
  try {
    await igFetch(g(`${c.pageId || c.igUserId}/messages`), { token: c.token, body: { recipient: { id: igsid }, sender_action: 'mark_seen' } });
  } catch { /* opcional */ }
}

export interface MensajeApiInstagram {
  id: string; message?: string; created_time?: string;
  from?: { id?: string; username?: string };
  attachments?: { data?: { image_data?: { url?: string }; video_data?: { url?: string }; file_url?: string; mime_type?: string }[] };
  reply_to?: { mid?: string; is_self_reply?: boolean };
  /** Solo si Meta acepta el campo; el formato no está documentado del todo, se lee con cuidado. */
  reactions?: { data?: { reaction?: string; emoji?: string; users?: { id?: string; username?: string }[] }[] };
}
export interface ConversacionApiInstagram {
  id: string; updated_time?: string;
  participants?: { data?: { id?: string; username?: string }[] };
  messages?: { data?: MensajeApiInstagram[] };
}

/**
 * Últimas conversaciones de la cuenta, con sus mensajes más recientes
 * (01/12/2026). Así la bandeja no depende solo del webhook: si Meta no avisa
 * (app en revisión, «permitir acceso a los mensajes» desactivado...), los
 * mensajes se traen igualmente al abrir la bandeja. Por Facebook Login se
 * piden a la Página vinculada; sin Página, a la propia cuenta.
 */
export const MENSAJES_POR_CONVERSACION = 20;
// Con respuestas y reacciones (02/12/2026). Si Meta rechaza alguno de esos
// campos, se vuelve a los básicos y no se insiste durante un rato.
const CAMPOS_MENSAJE_BASICOS = 'id,message,from,created_time,attachments{image_data,video_data,file_url,mime_type}';
const CAMPOS_MENSAJE_COMPLETOS = `${CAMPOS_MENSAJE_BASICOS},reply_to,reactions`;
let completosRechazadosHasta = 0;

export async function conversacionesInstagram(c: CuentaInstagram, limite = 25): Promise<{ convs: ConversacionApiInstagram[]; completos: boolean }> {
  const base = c.pageId || c.igUserId;
  const pedir = async (camposMensaje: string) => {
    const campos = `id,updated_time,participants,messages.limit(${MENSAJES_POR_CONVERSACION}){${camposMensaje}}`;
    const d = await igFetch(g(`${base}/conversations?platform=instagram&fields=${encodeURIComponent(campos)}&limit=${limite}`), { token: c.token });
    return (d?.data || []) as ConversacionApiInstagram[];
  };
  if (Date.now() >= completosRechazadosHasta) {
    try { return { convs: await pedir(CAMPOS_MENSAJE_COMPLETOS), completos: true }; } catch (e: any) {
      // Solo se dejan de pedir si con los básicos sí funciona (si no, el fallo era otro: permisos, red...).
      const convs = await pedir(CAMPOS_MENSAJE_BASICOS);
      console.warn('[instagram] conversaciones sin respuestas/reacciones:', e?.message || e);
      completosRechazadosHasta = Date.now() + 6 * 3600 * 1000;
      return { convs, completos: false };
    }
  }
  return { convs: await pedir(CAMPOS_MENSAJE_BASICOS), completos: false };
}

// ── Publicaciones ──────────────────────────────────────────────────────────

const MEDIA_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{id,media_type,media_url,thumbnail_url}';

export async function listarMediosInstagram(c: CuentaInstagram, after?: string) {
  const d = await igFetch(g(`${c.igUserId}/media?fields=${MEDIA_FIELDS}&limit=24${after ? `&after=${encodeURIComponent(after)}` : ''}`), { token: c.token });
  return { medios: d?.data || [], siguiente: d?.paging?.next ? d?.paging?.cursors?.after || null : null };
}

/**
 * La Página de Facebook vinculada a la cuenta de Instagram y sus últimas
 * publicaciones (23/11/2026). Usa pages_read_engagement con el token de la
 * Página (el que se guarda al conectar): es lo que pide ver Meta en la
 * revisión de la app («Page identity» + contenido de la Página en la UI).
 */
export async function paginaFacebookInstagram(c: CuentaInstagram) {
  if (!c.pageId) return null;
  const id = encodeURIComponent(c.pageId);
  const [pagina, posts] = await Promise.all([
    igFetch(g(`${id}?fields=id,name,category,link,fan_count,followers_count,picture.type(large){url}`), { token: c.token }),
    igFetch(g(`${id}/posts?fields=id,message,created_time,full_picture,permalink_url&limit=12`), { token: c.token }),
  ]);
  return {
    pagina: {
      id: String(pagina?.id || c.pageId), nombre: pagina?.name || '', categoria: pagina?.category || null, enlace: pagina?.link || null,
      seguidores: pagina?.followers_count ?? pagina?.fan_count ?? null, foto: pagina?.picture?.data?.url || null,
    },
    publicaciones: (posts?.data || []).map((p: any) => ({
      id: String(p.id), texto: p.message || '', fecha: p.created_time || null, imagen: p.full_picture || null, enlace: p.permalink_url || null,
    })),
  };
}

/** Nombre y enlace de la Página de Facebook vinculada (para mostrarla junto a la cuenta). */
export async function nombrePaginaFacebook(c: CuentaInstagram) {
  if (!c.pageId) return null;
  const p = await igFetch(g(`${encodeURIComponent(c.pageId)}?fields=id,name,link`), { token: c.token });
  return { id: String(p?.id || c.pageId), nombre: p?.name || '', enlace: p?.link || null };
}

/** Enlace público (permalink) de una publicación de Instagram. */
export async function enlaceMedioInstagram(c: CuentaInstagram, mediaId: string): Promise<string | null> {
  const d = await igFetch(g(`${encodeURIComponent(mediaId)}?fields=permalink`), { token: c.token });
  return d?.permalink || null;
}

export type FormatoInstagram = 'REELS' | 'IMAGE' | 'STORIES';

export async function crearContenedorInstagram(c: CuentaInstagram, o: {
  formato: FormatoInstagram; url: string; esVideo: boolean; caption?: string; shareToFeed?: boolean; thumbOffsetMs?: number;
}) {
  const body: Record<string, any> = {};
  if (o.formato === 'REELS') {
    Object.assign(body, { media_type: 'REELS', video_url: o.url, share_to_feed: o.shareToFeed !== false });
    if (typeof o.thumbOffsetMs === 'number' && o.thumbOffsetMs >= 0) body.thumb_offset = Math.round(o.thumbOffsetMs);
  } else if (o.formato === 'STORIES') {
    Object.assign(body, { media_type: 'STORIES', [o.esVideo ? 'video_url' : 'image_url']: o.url });
  } else {
    body.image_url = o.url;
  }
  if (o.caption && o.formato !== 'STORIES') body.caption = o.caption.slice(0, 2200);
  const d = await igFetch(g(`${c.igUserId}/media`), { token: c.token, body });
  if (!d?.id) throw new InstagramError('Instagram no ha creado la publicación.');
  return String(d.id);
}

export async function estadoContenedorInstagram(c: CuentaInstagram, containerId: string) {
  const d = await igFetch(g(`${containerId}?fields=status_code,status`), { token: c.token });
  return { estado: String(d?.status_code || ''), detalle: d?.status || null };
}

export async function publicarContenedorInstagram(c: CuentaInstagram, containerId: string) {
  const d = await igFetch(g(`${c.igUserId}/media_publish`), { token: c.token, body: { creation_id: containerId } });
  return String(d?.id || '');
}

// ── Comentarios ────────────────────────────────────────────────────────────

export async function comentariosInstagram(c: CuentaInstagram, mediaId: string) {
  const d = await igFetch(g(`${mediaId}/comments?fields=id,text,timestamp,username,from,like_count,hidden,replies{id,text,timestamp,username,from}&limit=50`), { token: c.token });
  return d?.data || [];
}
export async function responderComentarioInstagram(c: CuentaInstagram, commentId: string, texto: string) {
  return igFetch(g(`${commentId}/replies`), { token: c.token, body: { message: texto } });
}
export async function ocultarComentarioInstagram(c: CuentaInstagram, commentId: string, ocultar: boolean) {
  return igFetch(g(`${commentId}?hide=${ocultar ? 'true' : 'false'}`), { token: c.token, method: 'POST' });
}
export async function borrarComentarioInstagram(c: CuentaInstagram, commentId: string) {
  return igFetch(g(commentId), { token: c.token, method: 'DELETE' });
}

/**
 * Borra una publicación, reel o historia de la cuenta (IG Media Deleting API,
 * dic. 2025; solo cuentas conectadas con Facebook Login, como las nuestras).
 * No se puede deshacer.
 */
export async function borrarMedioInstagram(c: CuentaInstagram, mediaId: string) {
  try {
    return await igFetch(g(mediaId), { token: c.token, method: 'DELETE' });
  } catch (e: any) {
    // Si otra persona del despacho ya la borró, Meta dice que no existe: es lo que se quería.
    if (/does not exist|Unsupported delete request|cannot be loaded/i.test(String(e?.message)) && e?.code === 100) return { success: true, yaNoExistia: true };
    throw e;
  }
}

/** Historias activas (últimas 24 h) de la cuenta, para el anillo del perfil. */
export async function historiasInstagram(c: CuentaInstagram) {
  const d = await igFetch(g(`${c.igUserId}/stories?fields=id,media_type,media_url,thumbnail_url,permalink,timestamp&limit=30`), { token: c.token });
  return (d?.data || []) as any[];
}
