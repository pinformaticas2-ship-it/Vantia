import { Request, Response } from 'express';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import pool from '../config/database';
import { saveExpedienteAttachmentFromBuffer } from './filesController';
import { ImapClient, ImapConfig, syncInbox, testImapConnection, fetchFolderEnvelopes, withTimeout, FolderServerState, esErrorDeAcceso, esConexionPerdida } from '../utils/imap';
import { detectarConfiguracion } from '../utils/mailAutoconfig';

// Límites para que un servidor lento o que deja de responder nunca cuelgue la
// sincronización (antes una sola cuenta así bloqueaba la de todas).
const FOLDER_TIMEOUT_MS = 90_000;
const LIST_TIMEOUT_MS = 60_000;
import { Pop3Config, syncPop3Inbox, testPop3Connection } from '../utils/pop3';
import { sendEmail, SmtpConfig, MailMessage, testSmtpConnection } from '../utils/smtp';
import { dispatchEmail, getSendingProvider, avisoEnvioDominio } from '../utils/mailer';
import { logActivityForReq } from './activityController';
import { emitEmailEvent } from '../utils/emailSSE';
import { avisarCorreosNuevos, CorreoNuevo } from '../utils/correoPush';
import MailComposer from 'nodemailer/lib/mail-composer';

// ── Helpers ───────────────────────────────────────────────────────────────────

const ENC_KEY = (process.env.EMAIL_ENC_KEY || 'lextech-default-enc-key-32-chars!!').slice(0, 32).padEnd(32, '!');
const ENC_IV  = (process.env.EMAIL_ENC_IV  || 'lextech-iv-16!!').slice(0, 16).padEnd(16, '!');

function encryptPassword(plain: string): string {
  const cipher = crypto.createCipheriv('aes-256-cbc', ENC_KEY, ENC_IV);
  return cipher.update(plain, 'utf8', 'base64') + cipher.final('base64');
}

function decryptPassword(enc: string): string {
  try {
    const decipher = crypto.createDecipheriv('aes-256-cbc', ENC_KEY, ENC_IV);
    return decipher.update(enc, 'base64', 'utf8') + decipher.final('utf8');
  } catch {
    return enc; // fallback si falla el decrypt
  }
}

const ok  = (res: Response, data: any)         => res.json({ success: true,  data });
const err = (res: Response, msg: string, s=500) => res.status(s).json({ success: false, error: msg });

// ── Gmail API helpers ─────────────────────────────────────────────────────────

async function gmailApiGet(path: string, accessToken: string): Promise<any> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as any)) as any;
    throw Object.assign(
      new Error(body?.error?.message || `Gmail API ${res.status}`),
      { code: res.status },
    );
  }
  return res.json();
}

async function gmailApiPost(path: string, accessToken: string, body: object): Promise<any> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const b = await res.json().catch(() => ({} as any)) as any;
    throw Object.assign(new Error(b?.error?.message || `Gmail API ${res.status}`), { code: res.status });
  }
  return res.json();
}

// Borrado permanente: la API de Gmail no tiene un endpoint POST .../delete
// como trash/untrash -- es el único que usa el verbo HTTP DELETE.
async function gmailApiDelete(path: string, accessToken: string): Promise<void> {
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me${path}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const b = await res.json().catch(() => ({} as any)) as any;
    throw Object.assign(new Error(b?.error?.message || `Gmail API ${res.status}`), { code: res.status });
  }
}

// ── OAuth de Google: canje de código y renovación de token ──────────────────
// El token de acceso de Gmail dura ~1h. Antes de esto no había forma de
// renovarlo sin que el propio navegador volviera a hacer una llamada en vivo
// a Gmail (lo que solo pasaba justo tras recargar la página) -- pasada esa
// hora, cualquier sincronización en segundo plano del perfil "con enlace" se
// quedaba fallando en silencio para siempre. Con un refresh_token de verdad
// (flujo de código de autorización, access_type=offline) el backend puede
// renovar el acceso él solo, sin depender de que el usuario tenga la app
// abierta con un token vivo.
const GOOGLE_TOKEN_ENDPOINT    = 'https://oauth2.googleapis.com/token';

interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope?: string;
  token_type?: string;
}

async function googleTokenRequest(params: Record<string, string>): Promise<GoogleTokenResponse> {
  const clientId     = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error('GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET no están configurados en el backend');
  }
  const body = new URLSearchParams({ ...params, client_id: clientId, client_secret: clientSecret });
  const res = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    // invalid_grant = el permiso ya no vale (retirado en la cuenta de Google,
    // contraseña cambiada, app sin verificar que caduca a los 7 días...).
    throw Object.assign(new Error(data.error_description || data.error || 'No se pudo comunicar con Google'), { googleError: data.error || null, status: res.status });
  }
  return data as GoogleTokenResponse;
}

async function exchangeGoogleCode(code: string): Promise<GoogleTokenResponse> {
  // 'postmessage' es el redirect_uri exacto que exige Google cuando el
  // código se obtuvo con initCodeClient en modo popup (sin redirección real).
  return googleTokenRequest({ code, redirect_uri: 'postmessage', grant_type: 'authorization_code' });
}

async function refreshGoogleAccessToken(refreshToken: string): Promise<GoogleTokenResponse> {
  return googleTokenRequest({ refresh_token: refreshToken, grant_type: 'refresh_token' });
}

// Si Google dice que el permiso ya no vale, no se le vuelve a preguntar en
// cada pasada de fondo durante un rato (la pantalla pide reconectar).
const REINTENTO_PERMISO_RETIRADO_MS = 6 * 60 * 60 * 1000;
// Varias peticiones a la vez (lista, contador, automatizaciones...) con el
// token caducado: UNA sola renovación por perfil, las demás esperan a esa.
const renovacionesEnCurso = new Map<string, Promise<{ token: string; expiry: Date }>>();

async function getGmailAccessTokenInfo(profileId: string, uid: string, organizacionId?: string, opts: { forzar?: boolean } = {}): Promise<{ token: string; expiry: Date }> {
  const { rows } = await pool.query(
    organizacionId
      ? `SELECT access_token_enc, token_expiry, refresh_token_enc, auth_error, auth_error_at FROM email_oauth_profiles WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`
      : `SELECT access_token_enc, token_expiry, refresh_token_enc, auth_error, auth_error_at FROM email_oauth_profiles WHERE id=$1 AND user_id=$2`,
    organizacionId ? [profileId, uid, organizacionId] : [profileId, uid],
  );
  if (!rows.length) throw Object.assign(new Error('Perfil Gmail no encontrado'), { code: 404 });
  const row = rows[0];

  // Margen de 60s para no usar un token que caduque a mitad de la petición.
  const isExpired = !row.token_expiry || new Date(row.token_expiry).getTime() <= Date.now() + 60_000;
  // forzar: el navegador acaba de recibir "no autorizado" con el acceso que
  // se creía vigente (p.ej. revocado) -- se pide uno nuevo a Google.
  if (!isExpired && row.access_token_enc && !opts.forzar) {
    return { token: decryptPassword(row.access_token_enc), expiry: new Date(row.token_expiry) };
  }
  if (!row.refresh_token_enc) {
    // Perfil conectado antes de tener refresh token -- se pide reconectar
    // una vez para "actualizarlo" y dejar de depender del navegador.
    throw Object.assign(new Error('El acceso a Gmail ha caducado. Vuelve a conectar la cuenta.'), { code: 401, reconectar: true });
  }
  if (!opts.forzar && row.auth_error && row.auth_error_at && Date.now() - new Date(row.auth_error_at).getTime() < REINTENTO_PERMISO_RETIRADO_MS) {
    throw Object.assign(new Error(row.auth_error), { code: 401, reconectar: true });
  }

  const enCurso = renovacionesEnCurso.get(profileId);
  if (enCurso) return enCurso;
  const p = (async () => {
    try {
      const tokenData = await refreshGoogleAccessToken(decryptPassword(row.refresh_token_enc));
      const expiry = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);
      await pool.query(
        `UPDATE email_oauth_profiles SET access_token_enc=$1, token_expiry=$2, auth_error=NULL, auth_error_at=NULL, updated_at=NOW() WHERE id=$3`,
        [encryptPassword(tokenData.access_token), expiry, profileId],
      );
      return { token: tokenData.access_token, expiry };
    } catch (e: any) {
      if (e?.googleError === 'invalid_grant' || e?.googleError === 'unauthorized_client') {
        const msg = 'Google ya no da permiso a Dominica para leer este Gmail (se retiró el acceso o cambió la contraseña). Vuelve a conectar la cuenta.';
        await pool.query(`UPDATE email_oauth_profiles SET auth_error=$2, auth_error_at=NOW() WHERE id=$1`, [profileId, msg]).catch(() => {});
        throw Object.assign(new Error(msg), { code: 401, reconectar: true });
      }
      // Google no responde / sin red: no es culpa del permiso, se reintenta luego.
      throw Object.assign(new Error('No se pudo contactar con Google para renovar el acceso a Gmail. Se reintentará en un momento.'), { code: 503 });
    } finally {
      renovacionesEnCurso.delete(profileId);
    }
  })();
  renovacionesEnCurso.set(profileId, p);
  return p;
}

async function getGmailAccessToken(profileId: string, uid: string, organizacionId?: string): Promise<string> {
  return (await getGmailAccessTokenInfo(profileId, uid, organizacionId)).token;
}

// POST /api/email/profiles/:id/token — acceso fresco a Gmail para el
// navegador. Antes, pasada la hora que dura el acceso, Correo enseñaba
// "Sesión de Gmail expirada" y había que volver a pasar por la ventana de
// Google, aunque el servidor ya tenía con qué renovarlo él solo.
export async function renovarTokenGmail(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  try {
    const { token, expiry } = await getGmailAccessTokenInfo(req.params.id, uid, (req as any).organizacionId, { forzar: req.body?.forzar === true });
    await pool.query(`UPDATE email_oauth_profiles SET last_used_at=NOW() WHERE id=$1`, [req.params.id]).catch(() => {});
    return ok(res, { access_token: token, expires_in: Math.max(60, Math.floor((expiry.getTime() - Date.now()) / 1000)) });
  } catch (e: any) {
    // 409 y no 401: el 401 lo reintenta el navegador como sesión de Dominica caducada.
    return res.status(e?.code === 404 ? 404 : e?.code === 503 ? 503 : 409)
      .json({ success: false, error: e.message, reconectar: Boolean(e?.reconectar) });
  }
}

// POST /api/email/profiles/google/exchange-code — canjea el "code" de
// initCodeClient (access_type=offline) por access+refresh token, guarda el
// perfil, y devuelve un access_token para que el navegador siga funcionando
// igual que hasta ahora (llamadas directas a la API de Gmail desde el
// cliente, p.ej. la carpeta de fijados).
export async function exchangeGoogleAuthCode(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  const code = String(req.body?.code || '');
  if (!code) return err(res, 'Falta el código de autorización de Google', 400);
  // El perfil de Gmail (users.getProfile) no devuelve nombre/foto -- si el
  // frontend los manda (los del usuario de Clerk que conecta la cuenta,
  // igual que hace upsertOAuthProfile), se guardan como referencia visual.
  const displayName = String(req.body?.display_name || '').trim() || null;
  const avatarUrl   = String(req.body?.avatar_url   || '').trim() || null;

  try {
    const tokenData = await exchangeGoogleCode(code);

    // El endpoint genérico de Google (oauth2/v2/userinfo) exige el scope
    // "email"/"profile", que no pedimos -- solo scopes de Gmail. El propio
    // endpoint de perfil de Gmail (users.getProfile) ya devuelve el email y
    // funciona con los scopes que sí tenemos, sin pedir permiso de más.
    const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile: any = await profileRes.json().catch(() => ({}));
    if (!profileRes.ok || !profile?.emailAddress) {
      return err(res, 'No se pudo obtener el email de la cuenta de Google');
    }
    const email = String(profile.emailAddress).trim().toLowerCase();

    // Mismo criterio de aislamiento por organización que upsertOAuthProfile.
    const { rows: existing } = await pool.query(
      `SELECT organizacion_id FROM email_oauth_profiles WHERE user_id=$1 AND provider='google' AND email=$2`,
      [uid, email],
    );
    if (existing.length && existing[0].organizacion_id !== organizacionId) {
      return err(res, 'Esta cuenta de Gmail ya está conectada en otra organización. Cambia a esa organización para usarla, o desconéctala primero.', 409);
    }

    const tokenExpiry     = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);
    const accessTokenEnc  = encryptPassword(tokenData.access_token);
    // Google solo manda refresh_token la primera vez (o si se fuerza el
    // consentimiento) -- si esta vez no viene, se conserva el que ya hubiera.
    const refreshTokenEnc = tokenData.refresh_token ? encryptPassword(tokenData.refresh_token) : null;

    const { rows } = await pool.query(
      `INSERT INTO email_oauth_profiles
         (user_id, provider, email, display_name, avatar_url, external_id,
          access_token_enc, token_expiry, refresh_token_enc, last_used_at, organizacion_id)
       VALUES ($1,'google',$2,$3,$4,$5,$6,$7,$8,NOW(),$9)
       ON CONFLICT (user_id, provider, email)
       DO UPDATE SET
         display_name      = COALESCE(EXCLUDED.display_name,  email_oauth_profiles.display_name),
         avatar_url        = COALESCE(EXCLUDED.avatar_url,    email_oauth_profiles.avatar_url),
         external_id       = COALESCE(EXCLUDED.external_id,   email_oauth_profiles.external_id),
         access_token_enc  = EXCLUDED.access_token_enc,
         token_expiry      = EXCLUDED.token_expiry,
         refresh_token_enc = COALESCE(EXCLUDED.refresh_token_enc, email_oauth_profiles.refresh_token_enc),
         auth_error        = NULL,
         auth_error_at     = NULL,
         last_used_at      = NOW(),
         updated_at        = NOW()
       RETURNING id, provider, email, display_name, avatar_url, external_id, last_used_at, created_at`,
      [
        uid, email, displayName, avatarUrl, null,
        accessTokenEnc, tokenExpiry, refreshTokenEnc, organizacionId,
      ],
    );

    return ok(res, {
      profile: rows[0],
      access_token: tokenData.access_token,
      expires_in: tokenData.expires_in,
    });
  } catch (e: any) {
    return err(res, e.message);
  }
}

function userId(req: Request): string {
  return (req as any).auth?.userId || '';
}

function explainMailConnectionError(error: any, proto: 'imap' | 'pop3' | 'smtp'): string {
  const message = [
    error?.responseText,
    error?.response,
    error?.serverResponseText,
    error?.serverResponse,
    error?.command && error?.responseStatus ? `${error.command} ${error.responseStatus}` : null,
    error?.code,
    error?.message,
  ]
    .filter(Boolean)
    .map((item) => String(item).trim())
    .filter(Boolean)
    .join(' | ')
    .trim() || String(error?.message || error || '').trim();
  const lower = message.toLowerCase();
  const label = proto === 'smtp' ? 'SMTP' : proto.toUpperCase();

  if (lower.includes('auth') || lower.includes('login') || lower.includes('invalid credentials')) {
    return `No se pudo iniciar sesión en ${label}. Revisa el usuario, la contraseña o la contraseña de aplicación.`;
  }
  if (lower.includes('econnrefused') || lower.includes('connection refused')) {
    return `El servidor ${label} rechazó la conexión. Revisa host, puerto y si ese servicio está habilitado.`;
  }
  if (lower.includes('enotfound') || lower.includes('getaddrinfo')) {
    return `No se pudo resolver el servidor ${label}. Comprueba que el host esté bien escrito.`;
  }
  if (lower.includes('certificate') || lower.includes('tls') || lower.includes('ssl')) {
    return `La conexión segura con ${label} falló. Revisa SSL/TLS y el puerto configurado.`;
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('required time') || lower.includes('tiempo de conexión agotado')) {
    return `El servidor ${label} tardó demasiado en responder. Comprueba host y puerto; si son correctos, puede que el servidor esté saturado: inténtalo en unos minutos.`;
  }
  if (lower.includes('aggregateerror') || lower.includes('ehostunreach') || lower.includes('enetunreach')) {
    return `No se pudo llegar al servidor ${label}. Comprueba que el host y el puerto son los que indica tu proveedor de correo.`;
  }
  if (lower.includes('wrong version number') || lower.includes('packet length too long')) {
    return `El puerto no coincide con el tipo de conexión segura. Prueba con SSL/TLS activado en el puerto ${proto === 'smtp' ? '465' : '993'}, o desactivado en el ${proto === 'smtp' ? '587' : '143'}.`;
  }

  if (lower.includes('command failed') || lower.includes('bad command') || lower.includes('no [')) {
    return `El servidor ${label} rechazó la operación. Suele deberse a usuario o contraseña incorrectos, SSL/TLS mal configurado o un host/puerto que no corresponde con ese proveedor.`;
  }

  return `No se pudo validar la conexión ${label}: ${message || 'error desconocido'}`;
}

function parseAddressToken(raw: string): { email: string; name: string | null } | null {
  const value = String(raw || '').trim();
  if (!value) return null;

  const angled = value.match(/^(.*?)<([^>]+)>$/);
  const email = (angled ? angled[2] : value).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;

  const name = angled?.[1]?.trim().replace(/^"|"$/g, '') || null;
  return { email, name };
}

function extractContacts(input: unknown): Array<{ email: string; name: string | null }> {
  const parts = Array.isArray(input)
    ? input.flatMap((item) => String(item || '').split(/[;,]/))
    : String(input || '').split(/[;,]/);

  return parts
    .map(parseAddressToken)
    .filter((item): item is { email: string; name: string | null } => Boolean(item));
}

async function upsertEmailContacts(
  uid: string,
  contacts: Array<{ email: string; name?: string | null }>,
  source = 'gmail',
) {
  for (const contact of contacts) {
    await pool.query(
      `INSERT INTO email_contacts (user_id, email, name, source, usage_count, last_used_at)
       VALUES ($1,$2,$3,$4,1,NOW())
       ON CONFLICT (user_id, email)
       DO UPDATE SET
         name = COALESCE(EXCLUDED.name, email_contacts.name),
         source = EXCLUDED.source,
         usage_count = email_contacts.usage_count + 1,
         last_used_at = NOW(),
         updated_at = NOW()`,
      [uid, contact.email, contact.name || null, source],
    );
  }
}

async function getAccountForMessage(messageId: string, uid: string) {
  const { rows } = await pool.query(
    `SELECT e.id, e.uid, e.folder, e.user_id, e.gmail_profile_id, e.gmail_message_id,
            a.id AS account_id, a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc
       FROM emails e
       LEFT JOIN email_accounts a ON a.id=e.account_id
      WHERE e.id=$1 AND e.user_id=$2`,
    [messageId, uid],
  );
  return rows[0] || null;
}

// ── Cuentas ───────────────────────────────────────────────────────────────────

export async function getAccounts(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  try {
    const { rows } = await pool.query(
      `SELECT id, label, email, imap_host, imap_port, imap_secure,
              smtp_host, smtp_port, smtp_secure, username, active,
              COALESCE(protocol, 'imap') AS protocol,
              last_sync_at, created_at,
              CASE WHEN sync_warning_at > NOW() - interval '30 minutes' THEN sync_warning END AS sync_warning,
              auth_error, auth_error_at
       FROM email_accounts WHERE user_id=$1 AND organizacion_id=$2 ORDER BY created_at`,
      [uid, organizacionId],
    );
    // ¿Lo que se envíe desde esta cuenta llegará bien? (ver avisoEnvioDominio)
    for (const r of rows) r.envio_warning = await avisoEnvioDominio(r.email).catch(() => null);
    return ok(res, rows);
  } catch (e: any) { return err(res, e.message); }
}

export async function getOAuthProfiles(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const provider = String(req.query.provider || 'google').toLowerCase();

  try {
    const { rows } = await pool.query(
      `SELECT id, provider, email, display_name, avatar_url, external_id, last_used_at, created_at,
              auth_error, (refresh_token_enc IS NOT NULL) AS renovable
         FROM email_oauth_profiles
        WHERE user_id=$1 AND provider=$2 AND organizacion_id=$3
        ORDER BY last_used_at DESC, created_at DESC`,
      [uid, provider, organizacionId],
    );
    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function upsertOAuthProfile(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);

  const provider    = String(req.body?.provider || 'google').toLowerCase();
  const email       = String(req.body?.email || '').trim().toLowerCase();
  const displayName = String(req.body?.display_name || req.body?.displayName || '').trim() || null;
  const avatarUrl   = String(req.body?.avatar_url   || req.body?.avatarUrl   || '').trim() || null;
  const externalId  = String(req.body?.external_id  || req.body?.externalId  || '').trim() || null;
  const accessToken = req.body?.access_token as string | undefined;
  const expiresIn   = Number(req.body?.expires_in || 3600);

  if (!email) return err(res, 'Falta el email del perfil', 400);

  const tokenEnc  = accessToken ? encryptPassword(accessToken) : null;
  const tokenExpiry = accessToken ? new Date(Date.now() + expiresIn * 1000) : null;

  try {
    // Un mismo perfil (user_id+provider+email) pertenece a una única
    // organización -- si ya existe bajo otra distinta a la activa, no se
    // mueve solo, para no acabar mezclando el correo de las dos.
    const { rows: existing } = await pool.query(
      `SELECT organizacion_id FROM email_oauth_profiles WHERE user_id=$1 AND provider=$2 AND email=$3`,
      [uid, provider, email],
    );
    if (existing.length && existing[0].organizacion_id !== organizacionId) {
      return err(res, 'Esta cuenta de Gmail ya está conectada en otra organización. Cambia a esa organización para usarla, o desconéctala primero.', 409);
    }

    const { rows } = await pool.query(
      `INSERT INTO email_oauth_profiles
         (user_id, provider, email, display_name, avatar_url, external_id,
          access_token_enc, token_expiry, last_used_at, organizacion_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW(),$9)
       ON CONFLICT (user_id, provider, email)
       DO UPDATE SET
         display_name     = COALESCE(EXCLUDED.display_name,     email_oauth_profiles.display_name),
         avatar_url       = COALESCE(EXCLUDED.avatar_url,       email_oauth_profiles.avatar_url),
         external_id      = COALESCE(EXCLUDED.external_id,      email_oauth_profiles.external_id),
         access_token_enc = COALESCE(EXCLUDED.access_token_enc, email_oauth_profiles.access_token_enc),
         token_expiry     = COALESCE(EXCLUDED.token_expiry,     email_oauth_profiles.token_expiry),
         last_used_at     = NOW(),
         updated_at       = NOW()
       RETURNING id, provider, email, display_name, avatar_url, external_id, last_used_at, created_at`,
      [uid, provider, email, displayName, avatarUrl, externalId, tokenEnc, tokenExpiry, organizacionId],
    );
    return ok(res, rows[0]);
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Desconectar una cuenta sin perder lo que el despacho ha vinculado ───────
// Antes, al quitar una cuenta (IMAP o Gmail) la base de datos borraba en
// cascada TODOS sus correos, también los vinculados a un expediente o a un
// cliente, los de una vista pendiente y sus etiquetas. Ahora esos se quedan
// (con su texto guardado) y solo se borra el resto de la copia local.

const CONSERVAR_CORREO = `(e.expediente_id IS NOT NULL OR e.cliente_id IS NOT NULL
  OR EXISTS (SELECT 1 FROM vistas_solicitudes vs WHERE vs.email_id = e.id)
  OR EXISTS (SELECT 1 FROM exp_notificaciones nn WHERE nn.email_id = e.id))`;

/** GET /accounts/:id/impacto y /profiles/:id/impacto — qué pasa si se quita. */
export async function impactoQuitarCuenta(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const esGmail = req.path.includes('/profiles/');
  try {
    const { rows: cuenta } = await pool.query(
      esGmail
        ? `SELECT id FROM email_oauth_profiles WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`
        : `SELECT id FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
      [req.params.id, uid, organizacionId],
    );
    if (!cuenta.length) return err(res, 'Cuenta no encontrada', 404);
    const col = esGmail ? 'gmail_profile_id' : 'account_id';
    const { rows: [n] } = await pool.query(
      `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${CONSERVAR_CORREO})::int AS vinculados
         FROM emails e WHERE e.${col} = $1`,
      [req.params.id],
    );
    const { rows: vistas } = await pool.query(
      `SELECT 1 FROM organizaciones WHERE id=$1 AND vistas_auto_config->'mailbox'->>'id' = $2::text LIMIT 1`,
      [organizacionId, req.params.id],
    );
    return ok(res, { total: n.total, vinculados: n.vinculados, usadaEnVistas: vistas.length > 0 });
  } catch (e: any) { return err(res, e.message); }
}

function cuerpoDeGmail(full: any): { html: string; text: string } {
  let html = ''; let text = '';
  const dec = (d: string) => Buffer.from(d.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  const walk = (p: any) => {
    if (!p) return;
    if (p.mimeType === 'text/html' && p.body?.data && !html) html = dec(p.body.data);
    else if (p.mimeType === 'text/plain' && p.body?.data && !text) text = dec(p.body.data);
    (p.parts || []).forEach(walk);
  };
  walk(full?.payload);
  return { html, text };
}

/** Guarda el texto de los correos que se van a conservar y aún no lo tienen
 *  (normalmente se lee del servidor al abrirlos: sin cuenta ya no se podría).
 *  Con tope de tiempo y de cantidad: si no da tiempo, se quedan con el resumen. */
async function guardarTextoDeConservados(opts: { accountId?: string; acc?: any; profileId?: string; uid: string; organizacionId?: string }) {
  const col = opts.profileId ? 'gmail_profile_id' : 'account_id';
  const { rows } = await pool.query(
    `SELECT e.id, e.uid, e.folder, e.gmail_message_id FROM emails e
      WHERE e.${col} = $1 AND ${CONSERVAR_CORREO}
        AND COALESCE(e.body_html, '') = '' AND COALESCE(e.body_text, '') = ''
      ORDER BY e.sent_at DESC NULLS LAST LIMIT 300`,
    [opts.profileId || opts.accountId],
  );
  if (!rows.length) return;
  const hasta = Date.now() + 60_000;
  if (opts.profileId) {
    const token = await getGmailAccessToken(opts.profileId, opts.uid, opts.organizacionId).catch(() => null);
    if (!token) return;
    for (const r of rows) {
      if (Date.now() > hasta || !r.gmail_message_id) break;
      try {
        const full = await withTimeout(gmailApiGet(`/messages/${r.gmail_message_id}?format=full`, token), 15_000, 'mensaje de Gmail');
        const { html, text } = cuerpoDeGmail(full);
        if (html || text) await pool.query(`UPDATE emails SET body_html=$2, body_text=$3 WHERE id=$1`, [r.id, html, text]);
      } catch { /* se queda con el resumen */ }
    }
    return;
  }
  const acc = opts.acc;
  if (!acc || String(acc.protocol || 'imap').toLowerCase() !== 'imap') return;
  const client = new ImapClient({ host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure, user: acc.username, password: decryptPassword(acc.password_enc) });
  try {
    await client.connect();
    const porCarpeta = new Map<string, any[]>();
    for (const r of rows) if (r.uid) porCarpeta.set(r.folder, [...(porCarpeta.get(r.folder) || []), r]);
    for (const [carpeta, lista] of porCarpeta) {
      if (Date.now() > hasta || !client.isUsable()) break;
      try {
        await withTimeout(client.selectFolder(carpeta), 20_000, `carpeta ${carpeta}`);
        for (const r of lista) {
          if (Date.now() > hasta) break;
          const full = await withTimeout(client.fetchFullMessage(Number(r.uid)), 20_000, 'mensaje').catch(() => null);
          if (full && (full.bodyHtml || full.bodyText)) {
            await pool.query(
              `UPDATE emails SET body_html=$2, body_text=$3, attachments_json=COALESCE(attachments_json, $4) WHERE id=$1`,
              [r.id, full.bodyHtml || '', full.bodyText || '', JSON.stringify(full.attachments || [])],
            );
          }
        }
      } catch (e: any) {
        if (esConexionPerdida(e)) { client.forceClose(); break; }
      }
    }
  } catch { /* sin conexión: se quedan con el resumen */ } finally {
    await client.logout().catch(() => undefined);
  }
}

/** Revoca el permiso en Google, salvo que otro usuario de Dominica tenga
 *  conectado ese mismo Gmail: el permiso es de la cuenta de Google y
 *  revocarlo le desconectaría también a él. */
async function revocarPermisoGoogle(email: string, refreshTokenEnc: string | null, accessTokenEnc: string | null) {
  const { rows } = await pool.query(`SELECT 1 FROM email_oauth_profiles WHERE provider='google' AND LOWER(email)=LOWER($1) LIMIT 1`, [email]);
  if (rows.length) return;
  const token = refreshTokenEnc ? decryptPassword(refreshTokenEnc) : accessTokenEnc ? decryptPassword(accessTokenEnc) : null;
  if (!token) return;
  await withTimeout(fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
  }), 8_000, 'revocar permiso de Google').catch(() => undefined);
}

export async function deleteOAuthProfile(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;

  try {
    const { rows: [perfil] } = await pool.query(
      `SELECT id, email, refresh_token_enc, access_token_enc FROM email_oauth_profiles WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
      [id, uid, organizacionId],
    );
    if (!perfil) return err(res, 'Perfil no encontrado', 404);
    await guardarTextoDeConservados({ profileId: id, uid, organizacionId }).catch(() => undefined);
    const client = await pool.connect();
    let conservados = 0;
    try {
      await client.query('BEGIN');
      const r = await client.query(`UPDATE emails e SET gmail_profile_id = NULL WHERE e.gmail_profile_id = $1 AND ${CONSERVAR_CORREO}`, [id]);
      conservados = r.rowCount || 0;
      const { rowCount } = await client.query(`DELETE FROM email_oauth_profiles WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`, [id, uid, organizacionId]);
      if (!rowCount) { await client.query('ROLLBACK'); return err(res, 'Perfil no encontrado', 404); }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
    // Después de quitarlo de Dominica (si Google no responde, la cuenta ya está fuera igualmente).
    void revocarPermisoGoogle(perfil.email, perfil.refresh_token_enc, perfil.access_token_enc);
    return ok(res, { id, conservados });
  } catch (e: any) {
    return err(res, e.message);
  }
}

/** POST /api/email/autoconfig {email} — rellena servidores y puertos solos. */
export async function autoconfigCorreo(req: Request, res: Response) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err(res, 'Escribe una dirección de correo válida', 400);
  try {
    return ok(res, await detectarConfiguracion(email));
  } catch (e: any) { return err(res, e.message); }
}

export async function createAccount(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'No se pudo determinar la organización activa', 400);
  const {
    label = 'Mi cuenta', email,
    imap_host, imap_port, imap_secure = true,
    smtp_host, smtp_port = 587, smtp_secure = false,
    username, password,
    protocol = 'imap',   // 'imap' | 'pop3'
  } = req.body;

  const proto      = String(protocol).toLowerCase() === 'pop3' ? 'pop3' : 'imap';
  const defaultPort = proto === 'pop3' ? 995 : 993;
  const inPort     = Number(imap_port ?? defaultPort);

  if (!email || !imap_host || !smtp_host || !username || !password) {
    return err(res, 'Faltan campos obligatorios (email, servidor, usuario, contraseña)', 400);
  }

  try {
    const { rows: existingAccounts } = await pool.query(
      `SELECT id, label
         FROM email_accounts
        WHERE user_id=$1
          AND LOWER(email)=LOWER($2)
          AND LOWER(username)=LOWER($3)
          AND LOWER(imap_host)=LOWER($4)
          AND COALESCE(protocol, 'imap')=$5
          AND active=true
          AND organizacion_id=$6
        LIMIT 1`,
      [uid, email, username, imap_host, proto, organizacionId],
    );
    if (existingAccounts.length) {
      return err(res, 'Esa cuenta ya existe en el módulo de correo. Usa la cuenta ya creada o bórrala antes de crear otra igual.', 409);
    }

    const withTimeout = <T>(p: Promise<T>, ms: number, label: string): Promise<T> =>
      Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`Timeout (${label}): el servidor tardó demasiado en responder`)), ms))]);

    if (proto === 'pop3') {
      const pop3Cfg: Pop3Config = {
        host: String(imap_host),
        port: inPort,
        secure: Boolean(imap_secure),
        user: String(username),
        password: String(password),
        timeout: 12000,
      };
      await withTimeout(testPop3Connection(pop3Cfg), 20000, 'POP3').catch((e) => {
        throw new Error(explainMailConnectionError(e, 'pop3'));
      });
    } else {
      const imapCfg: ImapConfig = {
        host: String(imap_host),
        port: inPort,
        secure: Boolean(imap_secure),
        user: String(username),
        password: String(password),
      };
      await withTimeout(testImapConnection(imapCfg), 20000, 'IMAP').catch((e) => {
        throw new Error(explainMailConnectionError(e, 'imap'));
      });
    }

    const smtpCfg: SmtpConfig = {
      host: String(smtp_host),
      port: Number(smtp_port),
      secure: Boolean(smtp_secure),
      user: String(username),
      password: String(password),
    };
    let smtpWarning: string | null = null;
    const provider = getSendingProvider();
    if (provider === 'smtp' || provider === 'relay') {
      await withTimeout(testSmtpConnection(smtpCfg), 20000, 'SMTP').catch((e) => {
        smtpWarning = explainMailConnectionError(e, 'smtp');
      });
    }

    const enc = encryptPassword(password);
    const { rows } = await pool.query(
      `INSERT INTO email_accounts
         (user_id, label, email, imap_host, imap_port, imap_secure,
          smtp_host, smtp_port, smtp_secure, username, password_enc, protocol, organizacion_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id, label, email, imap_host, imap_port, imap_secure,
                 smtp_host, smtp_port, smtp_secure, username, active,
                 protocol, last_sync_at, created_at`,
      [uid, label, email, imap_host, inPort, Boolean(imap_secure),
       smtp_host, Number(smtp_port), Boolean(smtp_secure), username, enc, proto, organizacionId],
    );
    const created = rows[0];

    // Register with EmailEngine (fire-and-forget)
    if (proto === 'imap') {
      import('../utils/emailEngineClient').then(({ isEmailEngineEnabled, eeRegisterAccount }) => {
        if (!isEmailEngineEnabled()) return;
        eeRegisterAccount({
          account: created.id,
          name: created.label,
          email: created.email,
          imap: { host: String(imap_host), port: inPort, secure: Boolean(imap_secure), auth: { user: String(username), pass: String(password) } },
          smtp: { host: String(smtp_host), port: Number(smtp_port), secure: Boolean(smtp_secure), auth: { user: String(username), pass: String(password) } },
        }).catch(() => {});
      }).catch(() => {});
    }

    // Sondeo + carga inicial de TODAS las carpetas del buzón recién añadido,
    // en segundo plano (no hace esperar al usuario).
    if (proto === 'imap') {
      pool.query(`SELECT * FROM email_accounts WHERE id=$1`, [created.id])
        .then(({ rows }) => rows[0] && probeImapAccount(rows[0], { repair: true }))
        .then(() => emitEmailEvent(uid, { type: 'messageNew', accountId: created.id, folder: '*' }))
        .catch((e) => console.warn('[imap-probe] alta de cuenta:', e?.message || e));
    }
    return ok(res, { ...created, smtp_warning: smtpWarning });
  } catch (e: any) { return err(res, e.message); }
}

export async function deleteAccount(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;
  try {
    const { rows: [acc] } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
      [id, uid, organizacionId],
    );
    if (!acc) return err(res, 'Cuenta no encontrada', 404);
    if (!acc.auth_error) await guardarTextoDeConservados({ accountId: id, acc, uid }).catch(() => undefined);

    const client = await pool.connect();
    let conservados = 0;
    try {
      await client.query('BEGIN');
      const r = await client.query(`UPDATE emails e SET account_id = NULL WHERE e.account_id = $1 AND ${CONSERVAR_CORREO}`, [id]);
      conservados = r.rowCount || 0;
      const { rowCount } = await client.query(
        `DELETE FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
        [id, uid, organizacionId],
      );
      if (!rowCount) { await client.query('ROLLBACK'); return err(res, 'Cuenta no encontrada', 404); }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }

    // Quitarla también de EmailEngine (fire-and-forget)
    import('../utils/emailEngineClient').then(({ isEmailEngineEnabled, eeDeleteAccount }) => {
      if (isEmailEngineEnabled()) eeDeleteAccount(id).catch(() => {});
    }).catch(() => {});
    return ok(res, { id, conservados });
  } catch (e: any) { return err(res, e.message); }
}

export async function updateAccount(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;
  const {
    label, email,
    imap_host, imap_port, imap_secure,
    smtp_host, smtp_port, smtp_secure,
    username, password,
  } = req.body;

  try {
    const { rows: existing } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
      [id, uid, organizacionId],
    );
    if (!existing.length) return err(res, 'Cuenta no encontrada', 404);
    const acc = existing[0];

    const newPassword = password && String(password).trim() ? String(password).trim() : null;
    let encPassword = acc.password_enc;
    // Si cambia el servidor, el puerto, el cifrado o el usuario, también hay
    // que comprobar que se puede entrar (antes solo se probaba al cambiar la
    // contraseña y un host mal escrito se guardaba sin avisar).
    const cambiaServidor =
      (imap_host !== undefined && String(imap_host) !== String(acc.imap_host)) ||
      (imap_port !== undefined && Number(imap_port) !== Number(acc.imap_port)) ||
      (imap_secure !== undefined && Boolean(imap_secure) !== Boolean(acc.imap_secure)) ||
      (username !== undefined && String(username) !== String(acc.username));
    const passwordParaProbar = newPassword || (cambiaServidor ? decryptPassword(acc.password_enc) : null);

    if (passwordParaProbar) {
      const withTimeout = <T>(p: Promise<T>, ms: number, lbl: string): Promise<T> =>
        Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`Timeout (${lbl}): el servidor tardó demasiado en responder`)), ms))]);

      const proto = String(acc.protocol || 'imap').toLowerCase();
      const host  = String(imap_host ?? acc.imap_host);
      const port  = Number(imap_port ?? acc.imap_port);
      const secure = imap_secure !== undefined ? Boolean(imap_secure) : Boolean(acc.imap_secure);
      const user  = String(username ?? acc.username);

      if (proto === 'pop3') {
        const pop3Cfg: Pop3Config = { host, port, secure, user, password: passwordParaProbar, timeout: 12000 };
        await withTimeout(testPop3Connection(pop3Cfg), 20000, 'POP3').catch((e: any) => {
          throw new Error(explainMailConnectionError(e, 'pop3'));
        });
      } else {
        const imapCfg: ImapConfig = { host, port, secure, user, password: passwordParaProbar };
        await withTimeout(testImapConnection(imapCfg), 20000, 'IMAP').catch((e: any) => {
          throw new Error(explainMailConnectionError(e, 'imap'));
        });
      }
      if (newPassword) encPassword = encryptPassword(newPassword);
    }

    const { rows } = await pool.query(
      `UPDATE email_accounts
          SET label        = COALESCE($3, label),
              email        = COALESCE($4, email),
              imap_host    = COALESCE($5, imap_host),
              imap_port    = COALESCE($6, imap_port),
              imap_secure  = COALESCE($7, imap_secure),
              smtp_host    = COALESCE($8, smtp_host),
              smtp_port    = COALESCE($9, smtp_port),
              smtp_secure  = COALESCE($10, smtp_secure),
              username     = COALESCE($11, username),
              password_enc = $12,
              -- Se acaba de comprobar que se puede entrar: fuera el aviso.
              auth_error    = CASE WHEN $14::boolean THEN NULL ELSE auth_error END,
              auth_error_at = CASE WHEN $14::boolean THEN NULL ELSE auth_error_at END,
              sync_warning_at = CASE WHEN $14::boolean THEN NULL ELSE sync_warning_at END,
              updated_at   = NOW()
        WHERE id=$1 AND user_id=$2 AND organizacion_id=$13
        RETURNING id, label, email, imap_host, imap_port, imap_secure,
                  smtp_host, smtp_port, smtp_secure, username, active,
                  protocol, last_sync_at, created_at`,
      [
        id, uid,
        label       !== undefined ? String(label)       : null,
        email       !== undefined ? String(email)       : null,
        imap_host   !== undefined ? String(imap_host)   : null,
        imap_port   !== undefined ? Number(imap_port)   : null,
        imap_secure !== undefined ? Boolean(imap_secure): null,
        smtp_host   !== undefined ? String(smtp_host)   : null,
        smtp_port   !== undefined ? Number(smtp_port)   : null,
        smtp_secure !== undefined ? Boolean(smtp_secure): null,
        username    !== undefined ? String(username)    : null,
        encPassword,
        organizacionId,
        Boolean(passwordParaProbar),
      ],
    );
    // EmailEngine (producción) sigue con los datos viejos si no se le avisa.
    const upd = rows[0];
    if (upd && String(upd.protocol || 'imap') === 'imap' && (newPassword || cambiaServidor || smtp_host !== undefined || smtp_port !== undefined)) {
      const pass = decryptPassword(encPassword);
      import('../utils/emailEngineClient').then(({ isEmailEngineEnabled, eeUpdateAccount }) => {
        if (!isEmailEngineEnabled()) return;
        eeUpdateAccount(upd.id, {
          name: upd.label, email: upd.email,
          imap: { host: upd.imap_host, port: upd.imap_port, secure: upd.imap_secure, auth: { user: upd.username, pass } },
          smtp: { host: upd.smtp_host, port: upd.smtp_port, secure: upd.smtp_secure, auth: { user: upd.username, pass } },
        }).catch((e) => console.warn('[email-engine] actualizar cuenta:', e?.message || e));
      }).catch(() => {});
    }
    return ok(res, upd);
  } catch (e: any) { return err(res, e.message); }
}

export async function getAccountFolders(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;

  try {
    const { rows } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3 AND active=true`,
      [id, uid, organizacionId],
    );
    if (!rows.length) return err(res, 'Cuenta no encontrada', 404);

    const acc = rows[0];
    const proto = String(acc.protocol || 'imap').toLowerCase();
    if (proto === 'pop3') return ok(res, []);

    const password = decryptPassword(acc.password_enc);
    const cfg: ImapConfig = {
      host: acc.imap_host,
      port: acc.imap_port,
      secure: acc.imap_secure,
      user: acc.username,
      password,
    };

    const client = new ImapClient(cfg);
    try {
      await client.connect();
      await client.login();
      const folders = await client.listFolders();
      return ok(res, folders);
    } finally {
      await client.logout().catch(() => undefined);
    }
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function createAccountFolder(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;
  const name = String(req.body?.name || '').trim();

  if (!name) return err(res, 'Indica un nombre de carpeta', 400);

  try {
    const { rows } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3 AND active=true`,
      [id, uid, organizacionId],
    );
    if (!rows.length) return err(res, 'Cuenta no encontrada', 404);

    const acc = rows[0];
    const proto = String(acc.protocol || 'imap').toLowerCase();
    if (proto === 'pop3') return err(res, 'Las cuentas POP3 no permiten crear carpetas', 400);

    const password = decryptPassword(acc.password_enc);
    const cfg: ImapConfig = {
      host: acc.imap_host,
      port: acc.imap_port,
      secure: acc.imap_secure,
      user: acc.username,
      password,
    };

    const client = new ImapClient(cfg);
    try {
      await client.connect();
      await client.login();
      const existingFolders = await client.listFolders({ includeUnsubscribed: true });
      if (existingFolders.some((folder) => folder.path.toLowerCase() === name.toLowerCase())) {
        return err(res, 'Ya existe una carpeta con ese nombre', 409);
      }
      await client.createFolder(name);
      const folders = await client.listFolders();
      return ok(res, { created: name, folders });
    } finally {
      await client.logout().catch(() => undefined);
    }
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Sincronización IMAP / POP3 ────────────────────────────────────────────────

export async function syncAccount(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const { id } = req.params;
  const folder = (req.query.folder as string) || 'INBOX';
  const limit  = Math.min(Number(req.query.limit) || 50, 200);

  try {
    const { rows: accs } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3 AND active=true`,
      [id, uid, organizacionId],
    );
    if (!accs.length) return err(res, 'Cuenta no encontrada', 404);
    const result = await syncImapAccountRecord(accs[0], folder, limit, { forzar: true });
    return ok(res, { ...result, folder });
  } catch (e: any) {
    // 409 y no 401: el navegador reintenta los 401 y sería otro intento fallido contra el servidor.
    if (esErrorDeAcceso(e)) return res.status(409).json({ success: false, error: explainMailConnectionError(e, 'imap'), auth_error: true });
    return err(res, `Error de sincronización: ${e.message}`);
  }
}

// Sincroniza una cuenta IMAP/POP3 ya cargada de email_accounts. Separada del
// handler para que la automatización de vistas (services/vistasAutomation.ts)
// pueda sincronizar el buzón vigilado en segundo plano sin pasar por HTTP.
// ── Contraseña rechazada ─────────────────────────────────────────────────────
// Reintentar cada minuto con una contraseña que el servidor ya rechazó acaba
// con la cuenta bloqueada en el proveedor (y no arregla nada). Se apunta, se
// deja de intentar en segundo plano durante un rato y Correo pide actualizarla.
export const PAUSA_TRAS_ERROR_ACCESO_MS = 6 * 60 * 60 * 1000;

export function accesoEnPausa(acc: any): boolean {
  return Boolean(acc?.auth_error && acc?.auth_error_at && Date.now() - new Date(acc.auth_error_at).getTime() < PAUSA_TRAS_ERROR_ACCESO_MS);
}

export async function marcarErrorAcceso(acc: any, e: any) {
  const msg = explainMailConnectionError(e, 'imap');
  acc.auth_error = msg; acc.auth_error_at = new Date();
  await pool.query(`UPDATE email_accounts SET auth_error=$2, auth_error_at=NOW() WHERE id=$1`, [acc.id, msg]).catch(() => {});
}

async function limpiarErrorAcceso(acc: any) {
  if (!acc?.auth_error) return;
  acc.auth_error = null; acc.auth_error_at = null;
  await pool.query(`UPDATE email_accounts SET auth_error=NULL, auth_error_at=NULL WHERE id=$1`, [acc.id]).catch(() => {});
}

export async function syncImapAccountRecord(acc: any, folder = 'INBOX', limit = 50, opts: { forzar?: boolean } = {}) {
  if (!opts.forzar && accesoEnPausa(acc)) {
    throw Object.assign(new Error(acc.auth_error), { authenticationFailed: true });
  }
  const uid      = acc.user_id;
  const password = decryptPassword(acc.password_enc);
  const proto    = (acc.protocol || 'imap').toLowerCase();

  let inserted = 0;
  let synced   = 0;

  if (proto === 'pop3') {
    // ── POP3: descargar solo mensajes nuevos por UIDL ──────────────────────
    const { rows: known } = await pool.query(
      `SELECT message_id FROM emails WHERE account_id=$1 AND message_id IS NOT NULL`,
      [acc.id],
    );
    const knownUidls = new Set(known.map((r: any) => String(r.message_id)));

    const pop3Cfg: Pop3Config = {
      host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
      user: acc.username, password,
    };
    const messages = await syncPop3Inbox(pop3Cfg, knownUidls, limit);
    synced = messages.length;

    for (const msg of messages) {
      const sentAt = msg.date ? new Date(msg.date) : null;
      const { rowCount } = await pool.query(
        `INSERT INTO emails
           (account_id, user_id, message_id, folder, from_email, from_name,
            to_emails, subject, snippet, body_text, body_html, is_read,
            is_starred, size_bytes, sent_at)
         VALUES ($1,$2,$3,'INBOX',$4,$5,$6,$7,$8,$9,$10,false,false,$11,$12)
         ON CONFLICT DO NOTHING`,
        [
          acc.id, uid, msg.uidl,
          msg.from || null, msg.fromName || null, msg.to || null,
          msg.subject || '(Sin asunto)', msg.snippet || null,
          msg.bodyText || null, msg.bodyHtml || null,
          msg.size || 0, sentAt,
        ],
      );
      if (rowCount) inserted++;
    }
  } else {
    // ── IMAP ──────────────────────────────────────────────────────────────
    const imapCfg: ImapConfig = {
      host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
      user: acc.username, password,
    };
    // Antes se pedía "desde last_sync_at", que es UNA fecha para toda la
    // cuenta: como Recibidos se sincroniza cada pocos segundos, al abrir
    // Enviados u otra carpeta solo se pedía "desde ahora" y lo atrasado no
    // bajaba nunca (la carpeta se quedaba congelada). Ahora, por carpeta: se
    // listan los UID de los últimos 120 días (solo números, barato) y se
    // descargan los que aún no tenemos + los más recientes (para refrescar
    // leído/destacado). Cada pasada va rellenando los huecos que queden.
    const knownUids = await loadKnownImapUids(acc.id, folder);
    const warnings: string[] = [];
    let serverState: FolderServerState | null = null;
    let messages: any[];
    try {
      messages = await syncInbox(imapCfg, folder, limit, imapSyncSince(), knownUids, (w) => warnings.push(w), (st) => { serverState = st; });
    } catch (e: any) {
      if (esErrorDeAcceso(e)) await marcarErrorAcceso(acc, e);
      else await recordSyncWarning(acc, [`${folder}: ${e?.message || e}`]);
      throw e;
    }
    await limpiarErrorAcceso(acc);
    await recordSyncWarning(acc, warnings);
    synced = messages.length;
    inserted = (await saveImapEnvelopes(acc, folder, messages)).saved;
    await pruneVanishedImapEmails(acc.id, folder, serverState);
  }

  await pool.query(`UPDATE email_accounts SET last_sync_at=NOW() WHERE id=$1`, [acc.id]);

  return { synced, inserted, protocol: proto };
}

const IMAP_SYNC_WINDOW_MS = 120 * 24 * 60 * 60 * 1000;
const imapSyncSince = () => new Date(Date.now() - IMAP_SYNC_WINDOW_MS);

async function loadKnownImapUids(accountId: string, folder: string): Promise<Set<number>> {
  const { rows } = await pool.query(
    `SELECT uid FROM emails WHERE account_id = $1 AND folder = $2 AND uid IS NOT NULL`,
    [accountId, folder],
  );
  return new Set<number>(rows.map((r: any) => Number(r.uid)));
}

/** Quita de Dominica los correos de una carpeta que ya no están en el servidor
 *  (borrados o movidos a otra carpeta, que entrarán por esa otra), como hace
 *  Thunderbird. Solo con la lista completa y coherente de UID del servidor;
 *  nunca borra un correo vinculado a un expediente o a un cliente. */
async function pruneVanishedImapEmails(accountId: string, folder: string, state: FolderServerState | null) {
  if (!state || !state.allUids) return;
  await pool.query(
    `DELETE FROM emails
      WHERE account_id = $1 AND folder = $2 AND uid IS NOT NULL
        AND NOT (uid = ANY($3::bigint[]))
        AND expediente_id IS NULL AND cliente_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM vistas_solicitudes vs WHERE vs.email_id = emails.id AND vs.estado IN ('pendiente', 'procesando', 'error'))`,
    [accountId, folder, state.allUids],
  ).catch((e) => console.warn('[imap-sync] limpieza', folder, e?.message || e));
}

/** Guarda (o refresca leído/destacado de) los mensajes de una carpeta IMAP.
 *  `nuevos` cuenta solo los que no estaban antes en la BD. */
async function saveImapEnvelopes(acc: any, folder: string, messages: any[], knownUids?: Set<number>): Promise<{ saved: number; nuevos: number }> {
  let saved = 0;
  let nuevos = 0;
  // Push de correo nuevo: solo bandeja de entrada, solo inserciones reales
  // (xmax = 0), sin leer, y nunca en la primera carga de una cuenta recién
  // añadida (traería de golpe todo lo de las últimas horas).
  const esBandeja = folder.toUpperCase() === 'INBOX';
  const avisar: CorreoNuevo[] = [];
  for (const msg of messages) {
    const sentAt = msg.date ? new Date(msg.date) : null;
    const { rowCount, rows: filas } = await pool.query(
      `INSERT INTO emails
         (account_id, user_id, uid, message_id, folder, from_email, from_name,
          to_emails, subject, snippet, is_read, is_starred, has_attachments, size_bytes, sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (account_id, uid, folder) DO UPDATE SET
         is_read         = EXCLUDED.is_read,
         is_starred      = EXCLUDED.is_starred,
         has_attachments = EXCLUDED.has_attachments,
         snippet         = COALESCE(EXCLUDED.snippet, emails.snippet)
       RETURNING id, (xmax = 0) AS insertado`,
      [
        acc.id, acc.user_id,
        msg.uid > 0 ? msg.uid : null, msg.messageId || null,
        folder, msg.from || null, msg.fromName || null, msg.to || null,
        msg.subject || '(Sin asunto)', msg.snippet || null,
        msg.flags.includes('\\Seen'), msg.flags.includes('\\Flagged'), msg.hasAttachments,
        msg.size || 0, sentAt,
      ],
    );
    if (rowCount) saved++;
    if (knownUids && msg.uid > 0 && !knownUids.has(msg.uid)) nuevos++;
    if (esBandeja && acc.last_sync_at && filas[0]?.insertado && !msg.flags.includes('\\Seen')) {
      avisar.push({ id: filas[0].id, from_email: msg.from || null, from_name: msg.fromName || null, subject: msg.subject || null, sent_at: sentAt });
    }
  }
  if (avisar.length) void avisarCorreosNuevos(acc, avisar).catch(() => {});
  return { saved, nuevos };
}

/** Sincroniza TODAS las carpetas de una cuenta IMAP con un único login (las
 *  "contenedor" se saltan). La usa el programador de services/imapAutoSync.ts
 *  para que las carpetas se actualicen solas, como en Thunderbird, aunque
 *  nadie tenga abierta la página de Correo. */
export async function syncImapAccountAllFolders(acc: any, limitPerFolder = 200): Promise<{ folders: number; nuevos: number; errores: string[] }> {
  const nuevoCliente = () => new ImapClient({
    host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
    user: acc.username, password: decryptPassword(acc.password_enc),
  });
  let client = nuevoCliente();
  let folders = 0;
  let nuevos = 0;
  const errores: string[] = [];
  // Antes, si la conexión se cortaba en una carpeta, TODAS las siguientes
  // fallaban con "Connection not available" (decenas de errores y nada
  // sincronizado). Ahora se vuelve a conectar y se sigue; si se corta otra
  // vez, se deja el resto para la próxima pasada con un único aviso.
  let reconexiones = 0;
  const MAX_RECONEXIONES = 2;
  try {
    try {
      await client.connect();
    } catch (e: any) {
      if (esErrorDeAcceso(e)) await marcarErrorAcceso(acc, e);
      throw e;
    }
    await limpiarErrorAcceso(acc);
    const list = (await withTimeout(client.listFolders(), LIST_TIMEOUT_MS, 'listar carpetas')).filter((f) => !f.noSelect);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        const known = await loadKnownImapUids(acc.id, f.path);
        let serverState: FolderServerState | null = null;
        const messages = await withTimeout(
          fetchFolderEnvelopes(client, f.path, limitPerFolder, imapSyncSince(), known, (w) => errores.push(w), (st) => { serverState = st; }),
          FOLDER_TIMEOUT_MS, `carpeta ${f.path}`,
        );
        nuevos += (await saveImapEnvelopes(acc, f.path, messages, known)).nuevos;
        await pruneVanishedImapEmails(acc.id, f.path, serverState);
        folders++;
      } catch (e: any) {
        if (!esConexionPerdida(e) && client.isUsable()) { errores.push(`${f.path}: ${e?.message || e}`); continue; }
        // Conexión perdida o colgada: se cierra y se abre otra. Si la carpeta
        // tardó demasiado no se repite (volvería a tardar): se sigue con la siguiente.
        const colgada = /Tiempo agotado/.test(String(e?.message));
        if (colgada) errores.push(`${f.path}: ${e?.message || e}`);
        client.forceClose();
        if (reconexiones >= MAX_RECONEXIONES) {
          errores.push(`Se perdió la conexión con el servidor varias veces; quedan ${list.length - i} carpeta(s) para la próxima pasada.`);
          break;
        }
        reconexiones++;
        try {
          await new Promise((r) => setTimeout(r, 1_500));
          client = nuevoCliente();
          await client.connect();
          if (!colgada) i--; // se repite la misma carpeta con la conexión nueva
        } catch (e2: any) {
          errores.push(`Se perdió la conexión con el servidor y no se pudo recuperar (${e2?.message || e2}); quedan ${list.length - i} carpeta(s) para la próxima pasada.`);
          break;
        }
      }
    }
  } catch (e: any) {
    errores.push(`conexión: ${e?.message || e}`);
    if (!esErrorDeAcceso(e)) await recordSyncWarning(acc, errores);
    throw e;
  } finally {
    await client.logout().catch(() => undefined);
  }
  await pool.query(`UPDATE email_accounts SET last_sync_at=NOW() WHERE id=$1`, [acc.id]);
  await recordSyncWarning(acc, errores);
  return { folders, nuevos, errores };
}

/** Deja constancia en la cuenta de cualquier anomalía de sincronización para
 *  que Correo la enseñe (caduca sola a los 30 min sin repetirse, ver
 *  getAccounts) -- que una carpeta deje de actualizarse nunca debe pasar en
 *  silencio. */
async function recordSyncWarning(acc: any, warnings: string[]) {
  if (!warnings.length) return;
  const text = warnings.join(' · ').slice(0, 1000);
  console.warn(`[imap-sync] ${acc.email}: ${text}`);
  await pool.query(
    `UPDATE email_accounts SET sync_warning = $2, sync_warning_at = NOW() WHERE id = $1`,
    [acc.id, text],
  ).catch(() => {});
}

// ── Sondeo completo del buzón ("Diagnosticar buzón") ─────────────────────────
// Recorre todas las carpetas del servidor, compara cada una con lo guardado en
// Dominica, repara al momento las que estén atrasadas (descarga por tandas hasta
// tener su último mensaje) y guarda el informe en email_accounts.probe_report.
// Se lanza al añadir una cuenta, al arrancar el servidor si no hay sondeo
// reciente, y a mano desde Correo.

export type FolderVerdict = 'ok' | 'cargando' | 'vacia' | 'pendiente' | 'reparada' | 'error' | 'contenedor' | 'oculta';

export async function probeImapAccount(acc: any, opts: { repair?: boolean } = {}) {
  const startedAt = Date.now();
  const client = new ImapClient({
    host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
    user: acc.username, password: decryptPassword(acc.password_enc),
  });
  const report: any = { startedAt: new Date(startedAt).toISOString(), server: `${acc.imap_host}:${acc.imap_port}`, ok: false, folders: [] as any[] };
  try {
    await client.connect();
    await client.login();
    const { capabilities, folders } = await withTimeout(client.probeAll(imapSyncSince()), 5 * 60_000, 'sondeo de carpetas')
      .catch((e) => { client.forceClose(); throw e; });
    report.capabilities = capabilities;
    // Carpetas que Dominica muestra/sincroniza (suscritas + sistema).
    const visibles = new Set((await withTimeout(client.listFolders(), LIST_TIMEOUT_MS, 'listar carpetas')).map((f) => f.path));

    for (const f of folders) {
      const row: any = {
        path: f.path, name: f.name, delimiter: f.delimiter, specialUse: f.specialUse, subscribed: f.subscribed,
        visible: visibles.has(f.path), serverMessages: f.exists ?? f.statusMessages, latestUid: f.latestUid,
        latestDate: f.latestDate, latestSubject: f.latestSubject, searchRejected: f.searchRejected, ms: f.ms,
        error: f.error, notes: [] as string[],
      };
      const { rows: [db] } = await pool.query(
        `SELECT COUNT(*)::int AS n, MAX(sent_at) AS ultimo, BOOL_OR(uid = $3) AS tiene_ultimo
           FROM emails WHERE account_id = $1 AND folder = $2 AND uid IS NOT NULL`,
        [acc.id, f.path, f.latestUid ?? -1],
      );
      row.dbMessages = db.n;
      row.dbLatestDate = db.ultimo;
      if (f.searchRejected) row.notes.push('El servidor rechaza la búsqueda por fecha (se usa el plan B por posición).');

      let verdict: FolderVerdict;
      if (f.noSelect) verdict = 'contenedor';
      else if (f.error) verdict = 'error';
      else if (!row.visible) verdict = 'oculta';
      else if (!f.exists) verdict = 'vacia';
      else if (db.tiene_ultimo) verdict = db.n < (f.exists || 0) ? 'cargando' : 'ok';
      else verdict = 'pendiente';

      // Reparación: bajar por tandas hasta tener el último mensaje del servidor.
      if (verdict === 'pendiente' && opts.repair) {
        try {
          for (let round = 0; round < 10; round++) {
            const known = await loadKnownImapUids(acc.id, f.path);
            if (f.latestUid && known.has(f.latestUid)) break;
            let serverState: FolderServerState | null = null;
            const messages = await withTimeout(
              fetchFolderEnvelopes(client, f.path, 100, imapSyncSince(), known, (w) => row.notes.push(w), (st) => { serverState = st; }),
              FOLDER_TIMEOUT_MS, `carpeta ${f.path}`,
            );
            await pruneVanishedImapEmails(acc.id, f.path, serverState);
            if (!messages.length) break;
            await saveImapEnvelopes(acc, f.path, messages, known);
          }
          const known = await loadKnownImapUids(acc.id, f.path);
          verdict = f.latestUid && known.has(f.latestUid) ? 'reparada' : 'pendiente';
          row.dbMessages = known.size;
          if (verdict === 'pendiente') row.notes.push('No se pudo descargar el último mensaje de esta carpeta.');
        } catch (e: any) {
          verdict = 'error';
          row.error = String(e?.message || e).slice(0, 300);
          if (/Tiempo agotado/.test(String(e?.message))) client.forceClose();
        }
      }
      row.verdict = verdict;
      report.folders.push(row);
    }
    report.ok = !report.folders.some((r: any) => r.verdict === 'error' || r.verdict === 'pendiente');
  } catch (e: any) {
    report.error = String(e?.responseText || e?.message || e).slice(0, 500);
    if (esErrorDeAcceso(e)) { report.authError = true; await marcarErrorAcceso(acc, e); }
  } finally {
    await client.logout().catch(() => undefined);
  }
  report.ms = Date.now() - startedAt;
  await pool.query(
    `UPDATE email_accounts SET probe_report = $2, probe_at = NOW() WHERE id = $1`,
    [acc.id, JSON.stringify(report)],
  ).catch(() => {});
  const problems = report.error ? [report.error] : report.folders.filter((r: any) => r.verdict === 'error' || r.verdict === 'pendiente').map((r: any) => `${r.path}: ${r.error || r.notes.join(' ') || r.verdict}`);
  if (problems.length) await recordSyncWarning(acc, problems);
  return report;
}

/** POST /api/email/accounts/:id/probe — "Diagnosticar buzón" (y reparar). */
export async function probeAccount(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(
      `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3 AND active=true`,
      [req.params.id, uid, (req as any).organizacionId],
    );
    if (!rows.length) return err(res, 'Cuenta no encontrada', 404);
    if (String(rows[0].protocol || 'imap').toLowerCase() !== 'imap') return err(res, 'El diagnóstico solo está disponible para cuentas IMAP', 400);
    const report = await probeImapAccount(rows[0], { repair: true });
    emitEmailEvent(uid, { type: 'messageNew', accountId: rows[0].id, folder: '*' });
    return ok(res, report);
  } catch (e: any) { return err(res, e.message); }
}

/** GET /api/email/accounts/:id/probe — último informe guardado. */
export async function getAccountProbe(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { rows } = await pool.query(
    `SELECT probe_report, probe_at FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3`,
    [req.params.id, uid, (req as any).organizacionId],
  );
  if (!rows.length) return err(res, 'Cuenta no encontrada', 404);
  return ok(res, { report: rows[0].probe_report, probeAt: rows[0].probe_at });
}

// ── Sincronización Gmail ──────────────────────────────────────────────────────

export async function syncGmailProfile(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { profileId } = req.params;
  const folder = (req.query.folder as string) || 'INBOX';
  const limit  = Math.min(Number(req.query.limit) || 50, 200);

  try {
    const result = await syncGmailProfileRecord(profileId, uid, (req as any).organizacionId, folder, limit);
    return ok(res, { ...result, folder });
  } catch (e: any) {
    if (e?.reconectar) return res.status(409).json({ success: false, error: e.message, reconectar: true });
    return err(res, e.message, e?.code === 503 ? 503 : (e.code === 401 || e.code === 403) ? 401 : 500);
  }
}

// Igual que syncImapAccountRecord pero para perfiles de Gmail (API + refresh
// token), reutilizable desde la automatización de vistas en segundo plano.
export async function syncGmailProfileRecord(profileId: string, uid: string, organizacionId: string | undefined, folder = 'INBOX', limit = 50) {
  const accessToken = await getGmailAccessToken(profileId, uid, organizacionId);

  const LABEL_MAP: Record<string, string[]> = {
    INBOX: ['INBOX'], SENT: ['SENT'], DRAFTS: ['DRAFT'], DRAFT: ['DRAFT'],
    TRASH: ['TRASH'], SPAM: ['SPAM'], STARRED: ['STARRED'],
  };
  const labelIds = LABEL_MAP[folder.toUpperCase()] || [folder];

  const params = new URLSearchParams({ maxResults: String(limit) });
  labelIds.forEach(id => params.append('labelIds', id));
  const listRes = await gmailApiGet(`/messages?${params}`, accessToken);
  const messageIds: string[] = (listRes.messages || []).map((m: any) => String(m.id));

  if (!messageIds.length) return { synced: 0, inserted: 0 };

  let inserted = 0; let synced = 0;

  for (const msgId of messageIds) {
    const metaP = new URLSearchParams({ format: 'metadata' });
    ['From', 'To', 'Cc', 'Subject', 'Date', 'Message-ID'].forEach(h => metaP.append('metadataHeaders', h));
    const msg = await gmailApiGet(`/messages/${msgId}?${metaP}`, accessToken);
    synced++;

    const hdrs: { name: string; value: string }[] = msg.payload?.headers || [];
    const h = (name: string) => hdrs.find((x: any) => x.name.toLowerCase() === name.toLowerCase())?.value || '';

    const fromRaw   = h('From');
    const fromMatch = fromRaw.match(/^(?:"?([^"<]+)"?\s*)?<?([^>]+)>?$/);
    const fromName  = (fromMatch?.[1] || '').trim() || null;
    const fromEmail = (fromMatch?.[2] || fromRaw).trim().toLowerCase();

    const dateRaw = h('Date');
    const sentAt  = dateRaw ? new Date(dateRaw) : new Date(Number(msg.internalDate || 0));
    const labels  = msg.labelIds || [];

    let primaryFolder = folder;
    if (labels.includes('DRAFT'))        primaryFolder = 'DRAFTS';
    else if (labels.includes('SENT'))    primaryFolder = 'SENT';
    else if (labels.includes('TRASH'))   primaryFolder = 'TRASH';
    else if (labels.includes('SPAM'))    primaryFolder = 'SPAM';
    else if (labels.includes('INBOX'))   primaryFolder = 'INBOX';

    const isRead    = !labels.includes('UNREAD');
    const isStarred = labels.includes('STARRED');
    const isDraft   = labels.includes('DRAFT');
    const hasAtt    = (msg.payload?.parts || []).some((p: any) => p.filename && p.filename.length > 0);
    const msgId_    = h('Message-ID').replace(/[<>]/g, '') || null;

    const { rowCount } = await pool.query(
      `INSERT INTO emails
         (gmail_profile_id, user_id, gmail_message_id, message_id, folder,
          from_email, from_name, to_emails, cc_emails, subject, snippet,
          is_read, is_starred, is_draft, has_attachments, size_bytes, sent_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       ON CONFLICT (gmail_profile_id, gmail_message_id)
         WHERE gmail_profile_id IS NOT NULL
       DO UPDATE SET
         is_read    = EXCLUDED.is_read,
         is_starred = EXCLUDED.is_starred,
         folder     = EXCLUDED.folder,
         snippet    = COALESCE(EXCLUDED.snippet, emails.snippet)`,
      [
        profileId, uid, msgId, msgId_,
        primaryFolder, fromEmail, fromName, h('To') || null, h('Cc') || null,
        h('Subject') || '(Sin asunto)', (msg.snippet || '').slice(0, 200),
        isRead, isStarred, isDraft, hasAtt, msg.sizeEstimate || 0, sentAt,
      ],
    );
    if (rowCount) inserted++;
  }

  await pool.query(`UPDATE email_oauth_profiles SET last_used_at=NOW() WHERE id=$1`, [profileId]);
  return { synced, inserted };
}

// ── Mensajes ──────────────────────────────────────────────────────────────────

export async function getMessages(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;

  const accountId      = req.query.account_id       as string | undefined;
  const gmailProfileId = req.query.gmail_profile_id as string | undefined;
  const folder         = (req.query.folder as string) || 'INBOX';
  const search         = (req.query.q as string) || '';
  const onlyUnread     = req.query.unread   === '1';
  const onlyStarred    = req.query.starred  === '1';
  const page     = Math.max(1, Number(req.query.page)  || 1);
  const pageSize = Math.min(Number(req.query.limit) || 50, 200);
  const offset   = (page - 1) * pageSize;

  try {
    const params: any[] = [uid, organizacionId];
    // Siempre acotado a los buzones de la organización activa -- sin esto, la
    // lista sin cuenta concreta (widget del dashboard, campana) mezclaba los
    // correos de todas las organizaciones del usuario. Los borradores sueltos
    // (sin cuenta) son del propio usuario y se mantienen.
    const conditions: string[] = [
      'e.user_id=$1',
      '(e.account_id IN (SELECT id FROM email_accounts WHERE organizacion_id=$2) OR e.gmail_profile_id IN (SELECT id FROM email_oauth_profiles WHERE organizacion_id=$2) OR (e.account_id IS NULL AND e.gmail_profile_id IS NULL))',
    ];

    // account_id/gmail_profile_id llegan del selector del frontend, que ya
    // solo lista cuentas de la organización activa -- esta comprobación es
    // por si el id fuera de otra organización propia del mismo usuario
    // (varias organizaciones, misma persona) para no mezclar bandejas.
    if (accountId) {
      params.push(accountId);
      params.push(organizacionId);
      conditions.push(`e.account_id=$${params.length - 1} AND e.account_id IN (SELECT id FROM email_accounts WHERE organizacion_id=$${params.length})`);
    }
    if (gmailProfileId) {
      params.push(gmailProfileId);
      params.push(organizacionId);
      conditions.push(`e.gmail_profile_id=$${params.length - 1} AND e.gmail_profile_id IN (SELECT id FROM email_oauth_profiles WHERE organizacion_id=$${params.length})`);
    }

    if (folder.startsWith('ETQ:')) {
      // Etiqueta de Dominica (27/11/2026): los correos de este buzón que la llevan.
      // Solo etiquetas de esta persona y organización.
      params.push(folder.slice(4));
      conditions.push(`e.id IN (SELECT x.email_id FROM correo_etiquetas_emails x JOIN correo_etiquetas ce ON ce.id = x.etiqueta_id
                                 WHERE ce.id::text = $${params.length} AND ce.user_id = $1 AND ce.organizacion_id = $2)`);
    } else if (folder === 'PINNED') {
      // Pineados (27/11/2026): los ids que el usuario fijó en su navegador, de
      // cualquier carpeta de ese buzón (igual que en Gmail). Solo ids válidos.
      const ids = String(req.query.ids || '').split(',').map((x) => x.trim()).filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 500);
      params.push(ids); conditions.push(`e.id::text = ANY($${params.length}::text[])`);
    } else if (folder === 'STARRED') {
      conditions.push(`e.is_starred=true`);
    } else if (folder === 'UNREAD') {
      conditions.push(`e.is_read=false`);
    } else {
      params.push(folder); conditions.push(`e.folder=$${params.length}`);
    }

    if (onlyUnread)  conditions.push(`e.is_read=false`);
    if (onlyStarred) conditions.push(`e.is_starred=true`);

    if (search) {
      params.push(`%${search}%`);
      const p = params.length;
      conditions.push(`(e.subject ILIKE $${p} OR e.from_email ILIKE $${p} OR e.from_name ILIKE $${p} OR e.snippet ILIKE $${p})`);
    }

    const where = conditions.join(' AND ');
    params.push(pageSize, offset);
    const limitP  = params.length - 1;
    const offsetP = params.length;

    // Las dos consultas son independientes (mismo WHERE, proyección distinta)
    // -- antes se esperaba una y luego la otra, pagando dos viajes de ida y
    // vuelta a la BD en serie para cada carga de la bandeja.
    const [{ rows }, { rows: cnt }] = await Promise.all([
      pool.query(
        `SELECT e.id, e.uid, e.folder, e.from_email, e.from_name, e.to_emails,
                e.subject, e.snippet, e.is_read, e.is_starred, e.has_attachments,
                e.size_bytes, e.sent_at, e.account_id, e.gmail_profile_id, e.gmail_message_id,
                e.expediente_id, e.cliente_id,
                COALESCE(a.label, op.display_name, op.email) AS account_label,
                COALESCE(a.email, op.email)                  AS account_email
         FROM emails e
         LEFT JOIN email_accounts       a  ON a.id  = e.account_id
         LEFT JOIN email_oauth_profiles op ON op.id = e.gmail_profile_id
         WHERE ${where}
         ORDER BY e.sent_at DESC NULLS LAST
         LIMIT $${limitP} OFFSET $${offsetP}`,
        params,
      ),
      pool.query(
        `SELECT COUNT(*) FROM emails e WHERE ${where}`,
        params.slice(0, -2),
      ),
    ]);

    return ok(res, { emails: rows, total: parseInt(cnt[0].count), page, pageSize });
  } catch (e: any) { return err(res, e.message); }
}

export async function getMessage(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;

  try {
    const { rows } = await pool.query(
      `SELECT e.*,
              a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc,
              COALESCE(a.email, op.email)                  AS account_email,
              COALESCE(a.label, op.display_name, op.email) AS account_label
       FROM emails e
       LEFT JOIN email_accounts       a  ON a.id  = e.account_id
       LEFT JOIN email_oauth_profiles op ON op.id = e.gmail_profile_id
       WHERE e.id=$1 AND e.user_id=$2`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Email no encontrado', 404);
    const row = rows[0];

    // attachments_json vale NULL solo si nunca se ha comprobado (mensajes cacheados
    // ANTES de que existiera esta funcionalidad); un mensaje sin adjuntos ya
    // comprobado guarda '[]', no NULL — así distinguimos "falta comprobar" de
    // "comprobado, no tiene". Esto permite que los correos ya abiertos antes de
    // este cambio se "reparen" solos la proxima vez que se abran.
    const attachmentsUnchecked = row.attachments_json == null;

    // Fetch body from Gmail API if falta el cuerpo o nunca se comprobaron adjuntos
    if (row.gmail_profile_id && row.gmail_message_id && ((!row.body_html && !row.body_text) || attachmentsUnchecked)) {
      try {
        const accessToken = await getGmailAccessToken(row.gmail_profile_id, uid, (req as any).organizacionId);
        const full = await gmailApiGet(`/messages/${row.gmail_message_id}?format=full`, accessToken);
        let bodyHtml = ''; let bodyText = '';
        const attachments: { attachmentId: string; filename: string; contentType: string; size: number }[] = [];
        const walkParts = (p: any) => {
          if (!p) return;
          const mt = p.mimeType || '';
          if (p.filename && p.body?.attachmentId) {
            attachments.push({
              attachmentId: p.body.attachmentId,
              filename: p.filename,
              contentType: mt || 'application/octet-stream',
              size: Number(p.body.size || 0),
            });
          } else if (mt === 'text/html'  && p.body?.data && !bodyHtml)
            bodyHtml = Buffer.from(p.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
          else if (mt === 'text/plain' && p.body?.data && !bodyText)
            bodyText = Buffer.from(p.body.data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
          if (p.parts) p.parts.forEach(walkParts);
        };
        walkParts(full.payload);
        // Si el cuerpo ya estaba cacheado y solo veniamos a comprobar adjuntos,
        // no pisar el body_html/body_text ya guardados con una version vacia.
        const nextBodyHtml = bodyHtml || row.body_html || '';
        const nextBodyText = bodyText || row.body_text || '';
        const snippet = row.snippet || (nextBodyText || nextBodyHtml.replace(/<[^>]+>/g, ' ')).slice(0, 200);
        const attachmentsJson = JSON.stringify(attachments);
        await pool.query(
          `UPDATE emails SET body_text=$1, body_html=$2, snippet=$3, attachments_json=$4, has_attachments=$5 WHERE id=$6`,
          [nextBodyText, nextBodyHtml, snippet, attachmentsJson, attachments.length > 0, id],
        );
        row.body_text = nextBodyText; row.body_html = nextBodyHtml; row.snippet = snippet;
        row.attachments_json = attachmentsJson; row.has_attachments = attachments.length > 0;
      } catch (_e) { /* best effort */ }
    }

    // Fetch body from IMAP SOLO si de verdad falta el cuerpo (o nunca se
    // comprobaron los adjuntos). Si ya está cacheado, no se abre ninguna
    // conexión IMAP antes de responder -- marcar como leído en el servidor
    // se hace luego, en segundo plano, sin que el usuario espere al handshake
    // TCP/TLS completo (era una de las causas de "abrir un correo va lento").
    // Sin cuenta (correo conservado al quitarla) no hay servidor al que pedirlo.
    const needsImapBody = !row.gmail_profile_id && row.uid && row.imap_host && ((!row.body_html && !row.body_text) || attachmentsUnchecked);
    let markedReadOnImap = false;
    if (needsImapBody) {
      const password = decryptPassword(row.password_enc);
      const cfg: ImapConfig = {
        host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
        user: row.username, password,
      };
      const client = new ImapClient(cfg);
      try {
        await client.connect();
        await client.login();
        await client.selectFolder(row.folder);

        const full = await client.fetchFullMessage(row.uid);
        if (full) {
          // No pisar un cuerpo ya cacheado con uno vacio si el re-parseo
          // (hecho solo para comprobar adjuntos) no encontrase texto/html.
          const nextBodyHtml = full.bodyHtml || row.body_html || '';
          const nextBodyText = full.bodyText || row.body_text || '';
          const snippet = full.snippet || row.snippet || '';
          const attachmentsJson = JSON.stringify(full.attachments);
          await pool.query(
            `UPDATE emails SET body_text=$1, body_html=$2, snippet=$3, attachments_json=$4, has_attachments=$5 WHERE id=$6`,
            [nextBodyText, nextBodyHtml, snippet, attachmentsJson, full.hasAttachments, id],
          );
          row.body_text = nextBodyText; row.body_html = nextBodyHtml; row.snippet = snippet;
          row.attachments_json = attachmentsJson; row.has_attachments = full.hasAttachments;
        }
        // Ya que la conexión está abierta, se aprovecha para marcar leído.
        if (!row.is_read) { await client.markRead(row.uid, true); markedReadOnImap = true; }
      } catch (_e) { /* best effort */ } finally {
        await client.logout().catch(() => undefined);
      }
    }

    // Marcar leído en la BD (rápido) y responder YA.
    const wasUnread = !row.is_read;
    if (wasUnread) {
      await pool.query(`UPDATE emails SET is_read=true WHERE id=$1`, [id]);
      row.is_read = true;
    }

    const { imap_host, imap_port, imap_secure, username, password_enc, ...safe } = row;
    ok(res, safe);

    // Propagar el "leído" al servidor remoto DESPUÉS de responder -- no hace
    // falta que el usuario espere a que Gmail/IMAP confirmen el cambio de flag.
    if (wasUnread) {
      if (row.gmail_profile_id && row.gmail_message_id) {
        getGmailAccessToken(row.gmail_profile_id, uid, (req as any).organizacionId)
          .then((token) => gmailApiPost(`/messages/${row.gmail_message_id}/modify`, token, { addLabelIds: [], removeLabelIds: ['UNREAD'] }))
          .catch(() => {});
      } else if (!markedReadOnImap && row.uid && row.imap_host) {
        (async () => {
          const client = new ImapClient({ host: row.imap_host, port: row.imap_port, secure: row.imap_secure, user: row.username, password: decryptPassword(row.password_enc) });
          try {
            await client.connect(); await client.selectFolder(row.folder);
            await client.markRead(row.uid, true);
          } catch (_e) { /* best effort */ } finally {
            await client.logout().catch(() => undefined);
          }
        })();
      }
    }
  } catch (e: any) { if (!res.headersSent) return err(res, e.message); }
}

export async function markRead(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { read = true } = req.body;
  try {
    const message = await getAccountForMessage(id, uid);
    if (!message) return err(res, 'Email no encontrado', 404);

    await pool.query(
      `UPDATE emails SET is_read=$1 WHERE id=$2 AND user_id=$3`,
      [Boolean(read), id, uid],
    );

    if (message.gmail_profile_id && message.gmail_message_id) {
      try {
        const token = await getGmailAccessToken(message.gmail_profile_id, uid, (req as any).organizacionId);
        await gmailApiPost(`/messages/${message.gmail_message_id}/modify`, token, {
          addLabelIds:    read ? [] : ['UNREAD'],
          removeLabelIds: read ? ['UNREAD'] : [],
        });
      } catch (_e) {}
    } else if (message.uid) {
      try {
        const password = decryptPassword(message.password_enc);
        const cfg: ImapConfig = {
          host: message.imap_host, port: message.imap_port, secure: message.imap_secure,
          user: message.username, password,
        };
        const client = new ImapClient(cfg);
        await client.connect(); await client.login();
        await client.selectFolder(message.folder);
        await client.markRead(Number(message.uid), Boolean(read));
        await client.logout();
      } catch (_e) {}
    }

    return ok(res, { id, is_read: Boolean(read) });
  } catch (e: any) { return err(res, e.message); }
}

export async function toggleStar(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const message = await getAccountForMessage(id, uid);
    if (!message) return err(res, 'Email no encontrado', 404);

    const { rows } = await pool.query(
      `UPDATE emails SET is_starred = NOT is_starred WHERE id=$1 AND user_id=$2
       RETURNING is_starred`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Email no encontrado', 404);
    const starred = Boolean(rows[0].is_starred);

    if (message.gmail_profile_id && message.gmail_message_id) {
      try {
        const token = await getGmailAccessToken(message.gmail_profile_id, uid, (req as any).organizacionId);
        await gmailApiPost(`/messages/${message.gmail_message_id}/modify`, token, {
          addLabelIds:    starred ? ['STARRED'] : [],
          removeLabelIds: starred ? [] : ['STARRED'],
        });
      } catch (_e) {}
    } else if (message.uid) {
      try {
        const password = decryptPassword(message.password_enc);
        const cfg: ImapConfig = {
          host: message.imap_host, port: message.imap_port, secure: message.imap_secure,
          user: message.username, password,
        };
        const client = new ImapClient(cfg);
        await client.connect(); await client.login();
        await client.selectFolder(message.folder);
        await client.markFlagged(Number(message.uid), starred);
        await client.logout();
      } catch (_e) {}
    }

    return ok(res, { id, is_starred: starred });
  } catch (e: any) { return err(res, e.message); }
}

export async function deleteMessage(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  let permanent = req.query.permanent === '1';

  try {
    // LEFT JOIN (no JOIN): un correo de Gmail no tiene account_id.
    const { rows } = await pool.query(
      `SELECT e.uid, e.folder, e.gmail_profile_id, e.gmail_message_id, e.account_id, e.message_id,
              ${CONSERVAR_CORREO} AS vinculado,
              a.id AS acc_id, a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc,
              a.auth_error, a.auth_error_at
       FROM emails e LEFT JOIN email_accounts a ON a.id=e.account_id
       WHERE e.id=$1 AND e.user_id=$2`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Email no encontrado', 404);
    const row = rows[0];

    // ── Borrar primero en el servidor de correo (17/12/2026) ──
    // Antes se marcaba como borrado en Dominica y el servidor se intentaba "si
    // se podía", callando el fallo: el correo seguía en la bandeja del
    // servidor y la siguiente sincronización lo volvía a traer. Además se
    // movía a una carpeta «Trash» fija que en muchos buzones no existe
    // («INBOX.Papelera», «Deleted Items»…). Ahora, si el servidor no lo borra,
    // Dominica tampoco y se dice por qué.
    if (row.gmail_profile_id && row.gmail_message_id) {
      try {
        const accessToken = await getGmailAccessToken(row.gmail_profile_id, uid, (req as any).organizacionId);
        if (permanent) await gmailApiDelete(`/messages/${row.gmail_message_id}`, accessToken);
        else await gmailApiPost(`/messages/${row.gmail_message_id}/trash`, accessToken, {});
      } catch (e: any) {
        return err(res, `Gmail no ha dejado borrarlo: ${e?.message || e}`, 502);
      }
      if (permanent) await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2`, [id, uid]);
      else await pool.query(`UPDATE emails SET folder='TRASH' WHERE id=$1 AND user_id=$2`, [id, uid]);
      return ok(res, { id, deleted: true, permanent });
    }

    if (row.uid && row.imap_host) {
      const acc = { id: row.acc_id, auth_error: row.auth_error, auth_error_at: row.auth_error_at };
      if (accesoEnPausa(acc)) {
        return err(res, 'El servidor de correo rechazó la contraseña de esta cuenta. Actualízala en Correo para poder borrar.', 409);
      }
      const client = new ImapClient({
        host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
        user: row.username, password: decryptPassword(row.password_enc),
      });
      let papelera: string | null = null;
      let nuevoUid: number | null = null;
      let yaNoEsta = false;
      try {
        try {
          await client.connect();
          await client.login();
        } catch (e: any) {
          if (esErrorDeAcceso(e)) await marcarErrorAcceso(acc, e);
          throw e;
        }
        if (!permanent) {
          papelera = await withTimeout(client.findTrashFolder(), LIST_TIMEOUT_MS, 'listar carpetas');
          // Borrar desde la propia papelera = borrar para siempre (como en
          // cualquier programa de correo).
          if (papelera && (papelera === row.folder || row.folder === 'Trash')) permanent = true;
          if (!papelera && !permanent) {
            return err(res, 'Este buzón no tiene carpeta «Papelera» en el servidor de correo. Créala desde el webmail y vuelve a intentarlo.', 409);
          }
        }
        await client.selectFolder(row.folder);
        // Solo si ese UID es de verdad ESTE correo (mismo Message-ID): filas
        // antiguas guardaban el UID de la bandeja tras moverlas, y en la
        // papelera ese número puede ser otro mensaje.
        const idServidor = await withTimeout(client.messageIdOf(Number(row.uid)), 30_000, 'comprobar el mensaje');
        const idLocal = String(row.message_id || '').replace(/[<>]/g, '').trim();
        yaNoEsta = idServidor === null || Boolean(idLocal && idServidor && idServidor !== idLocal);
        if (!yaNoEsta) {
          if (permanent) await client.deleteForever(Number(row.uid));
          else nuevoUid = await client.moveMessage(Number(row.uid), papelera!);
        }
      } catch (e: any) {
        return err(res, `El servidor de correo no ha dejado borrarlo: ${explainMailConnectionError(e, 'imap')}`, 502);
      } finally {
        await client.logout().catch(() => undefined);
      }

      if (yaNoEsta) {
        // En el servidor ya no está (lo borraron desde otro sitio): solo se
        // quita de aquí; uno vinculado a un expediente se conserva.
        if (row.vinculado) await pool.query(`UPDATE emails SET uid=NULL WHERE id=$1 AND user_id=$2`, [id, uid]);
        else await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2`, [id, uid]);
      } else if (permanent) {
        await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2`, [id, uid]);
      } else if (nuevoUid || row.vinculado) {
        // Con su UID nuevo en la papelera real: así se ve en «Papelera» y se
        // puede vaciar o restaurar. (Uno vinculado sin UID se conserva igual.)
        await pool.query(
          `UPDATE emails SET folder=$3, uid=$4 WHERE id=$1 AND user_id=$2`,
          [id, uid, papelera, nuevoUid],
        ).catch(async () => {
          // Si la papelera ya se sincronizó con ese UID, sobra esta fila.
          await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2 AND NOT ${CONSERVAR_CORREO.replace(/\be\./g, 'emails.')}`, [id, uid]);
        });
      } else {
        // El servidor no dice el UID nuevo: la papelera lo traerá al sincronizar.
        await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2`, [id, uid]);
      }
      return ok(res, { id, deleted: true, permanent, folder: permanent ? null : papelera });
    }

    // Copia interna sin servidor detrás (p. ej. enviado guardado solo en Dominica).
    if (permanent) await pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2`, [id, uid]);
    else await pool.query(`UPDATE emails SET folder='Trash' WHERE id=$1 AND user_id=$2`, [id, uid]);
    return ok(res, { id, deleted: true, permanent });
  } catch (e: any) { return err(res, e.message); }
}

// ── Vaciar papelera ───────────────────────────────────────────────────────────

export async function emptyTrash(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const accountId = req.query.account_id as string | undefined;
  if (!accountId) return err(res, 'Falta la cuenta de correo.', 400);

  try {
    const { rows: [acc] } = await pool.query(`SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2`, [accountId, uid]);
    if (!acc) return err(res, 'Cuenta no encontrada', 404);
    if (accesoEnPausa(acc)) {
      return err(res, 'El servidor de correo rechazó la contraseña de esta cuenta. Actualízala en Correo para poder vaciar la papelera.', 409);
    }

    // Antes solo se borraba en Dominica: la papelera del servidor seguía llena y
    // la siguiente sincronización la volvía a traer entera. Ahora se vacía en
    // el servidor, salvo los correos vinculados a un expediente, cliente o
    // vista, que se conservan (en Dominica y en el servidor).
    const client = new ImapClient({
      host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
      user: acc.username, password: decryptPassword(acc.password_enc),
    });
    let papelera: string | null = null;
    let enServidor = 0;
    try {
      try {
        await client.connect();
        await client.login();
      } catch (e: any) {
        if (esErrorDeAcceso(e)) await marcarErrorAcceso(acc, e);
        throw e;
      }
      papelera = await withTimeout(client.findTrashFolder(), LIST_TIMEOUT_MS, 'listar carpetas');
      if (papelera) {
        const { rows: vinc } = await pool.query(
          `SELECT e.uid, e.message_id, e.folder FROM emails e WHERE e.account_id=$1 AND e.folder IN ($2, 'Trash') AND ${CONSERVAR_CORREO}`,
          [accountId, papelera],
        );
        await client.selectFolder(papelera);
        // El UID solo vale si la fila es de esta carpeta (las antiguas en «Trash» guardaban el de la bandeja).
        const uidsVinc = new Set(vinc.filter((r: any) => r.uid != null && r.folder === papelera).map((r: any) => Number(r.uid)));
        const idsVinc = new Set<string>(vinc.map((r: any) => String(r.message_id || '').replace(/[<>]/g, '').trim()).filter(Boolean));
        enServidor = await withTimeout(client.deleteAllExcept(uidsVinc, idsVinc), 120_000, 'vaciar papelera');
      }
    } catch (e: any) {
      return err(res, `El servidor de correo no ha dejado vaciar la papelera: ${explainMailConnectionError(e, 'imap')}`, 502);
    } finally {
      await client.logout().catch(() => undefined);
    }

    const carpetas = Array.from(new Set(['Trash', papelera].filter(Boolean)));
    const { rowCount } = await pool.query(
      `DELETE FROM emails e WHERE e.user_id=$1 AND e.account_id=$2 AND e.folder = ANY($3::text[]) AND NOT ${CONSERVAR_CORREO}`,
      [uid, accountId, carpetas],
    );
    const { rows: [c] } = await pool.query(
      `SELECT COUNT(*)::int AS n FROM emails e WHERE e.account_id=$1 AND e.folder = ANY($2::text[])`, [accountId, carpetas]);
    return ok(res, { deleted: rowCount ?? 0, enServidor, conservados: c?.n || 0 });
  } catch (e: any) { return err(res, e.message); }
}

// ── Enviar ────────────────────────────────────────────────────────────────────

// Nombres habituales de la carpeta de enviados cuando el servidor no la marca
// como \Sent (Dovecot/cPanel en español, Outlook, etc.).
const NOMBRES_ENVIADOS = /^(inbox[./])?(sent|sent items|sent messages|sent mail|enviados|elementos enviados|mensajes enviados|correo enviado)$/i;

/** Guarda el mensaje en la carpeta de enviados del propio buzón. Devuelve su
 *  ruta, o null si el buzón no tiene ninguna reconocible. */
async function guardarEnEnviadosImap(acc: any, raw: Buffer): Promise<string | null> {
  const client = new ImapClient({
    host: acc.imap_host, port: acc.imap_port, secure: acc.imap_secure,
    user: acc.username, password: decryptPassword(acc.password_enc),
  });
  try {
    await client.connect();
    await client.login();
    const carpetas = (await withTimeout(client.listFolders({ includeUnsubscribed: true }), LIST_TIMEOUT_MS, 'listar carpetas'))
      .filter((f) => !f.noSelect);
    const enviados = carpetas.find((f) => /\\Sent/i.test(f.specialUse || ''))
      || carpetas.find((f) => NOMBRES_ENVIADOS.test(f.path) || NOMBRES_ENVIADOS.test(f.name));
    if (!enviados) return null;
    await withTimeout(client.appendMessage(enviados.path, raw, ['\\Seen']), 60_000, 'guardar en Enviados');
    return enviados.path;
  } finally {
    await client.logout().catch(() => undefined);
  }
}

/** Copia de lo enviado (13/10/2026): en la carpeta "Enviados" REAL del buzón
 *  (antes solo en una carpeta interna de Dominica: desde Outlook/webmail no se
 *  veía lo enviado). Luego se sincroniza esa carpeta para que aparezca ya en
 *  Dominica con su UID real, sin duplicados. Si no se puede (sin carpeta de
 *  enviados, servidor caído...), se guarda la copia interna como antes:
 *  nunca se pierde. */
async function guardarCopiaEnviada(acc: any, uid: string, m: {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string; html: string; text?: string;
  messageId: string; inReplyTo?: string;
  attachments?: { filename: string; contentType: string; content: string }[];
  expedienteId?: string | null;
}): Promise<void> {
  const cc = m.cc || [];
  const bcc = m.bcc || [];
  const adjuntos = m.attachments || [];
  let carpeta: string | null = null;
  if ((acc.protocol || 'imap').toLowerCase() === 'imap') {
    try {
      const raw = await new MailComposer({
        from: acc.label ? { name: acc.label, address: acc.email } : acc.email,
        to: m.to.join(', '), cc: cc.join(', ') || undefined, bcc: bcc.join(', ') || undefined,
        subject: m.subject, html: m.html, text: m.text,
        messageId: m.messageId, inReplyTo: m.inReplyTo, references: m.inReplyTo, date: new Date(),
        attachments: adjuntos.map((a) => ({ filename: a.filename, contentType: a.contentType, content: a.content, encoding: 'base64' })),
      }).compile().build();
      carpeta = await guardarEnEnviadosImap(acc, raw);
    } catch (e: any) {
      console.warn(`[correo] no se pudo guardar en Enviados (${acc.email}):`, e?.message || e);
    }
  }
  const mid = m.messageId.replace(/[<>]/g, '');
  if (carpeta) {
    await syncImapAccountRecord(acc, carpeta, 10).catch(() => undefined);
    if (m.expedienteId) {
      await pool.query(
        `UPDATE emails SET expediente_id = $3 WHERE account_id = $1 AND trim(both '<>' from message_id) = $2`,
        [acc.id, mid, m.expedienteId],
      ).catch(() => undefined);
    }
  } else {
    const plano = m.text || m.html.replace(/<[^>]+>/g, '');
    await pool.query(
      `INSERT INTO emails (account_id, user_id, folder, message_id, from_email, from_name,
        to_emails, cc_emails, subject, body_html, body_text, snippet, is_read, sent_at, expediente_id)
       VALUES ($1,$2,'Sent',$3,$4,$5,$6,$7,$8,$9,$10,$11,true,NOW(),$12)`,
      [acc.id, uid, mid, acc.email, acc.label, m.to.join(', '), cc.join(', '), m.subject, m.html, m.text || '', plano.slice(0, 200), m.expedienteId || null],
    );
  }
  emitEmailEvent(uid, { type: 'messageSent', accountId: acc.id, folder: carpeta || 'Sent' });
}

export async function sendMail(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { account_id, to, cc, bcc, subject, html, text, draft_id, expediente_id, attachments, reply_to_id } = req.body;
  let accountId = account_id as string | undefined;

  if (!to || !subject || !html) {
    return err(res, 'Faltan campos obligatorios (to, subject, html)', 400);
  }

  // Solo cuentas de la organización activa (13/10/2026): antes, sin cuenta
  // indicada se cogía la primera del usuario en CUALQUIER organización, y con
  // cuenta indicada no se comprobaba de cuál era.
  const organizacionId = (req as any).organizacionId;
  if (!organizacionId) return err(res, 'Organización no resuelta', 400);

  try {
    if (!accountId) {
      const { rows: firstAccountRows } = await pool.query(
        `SELECT id FROM email_accounts WHERE user_id=$1 AND organizacion_id=$2 AND active=true ORDER BY created_at ASC LIMIT 1`,
        [uid, organizacionId],
      );
      accountId = firstAccountRows[0]?.id;
    }
    if (!accountId) return err(res, 'No hay ninguna cuenta de correo activa en esta organización para enviar', 400);

    // La cuenta y (si es una respuesta) el Message-ID del original se piden a
    // la vez: cada consulta a la BD cuesta ~130 ms desde producción.
    const [{ rows }, { rows: orig }] = await Promise.all([
      pool.query(
        `SELECT * FROM email_accounts WHERE id=$1 AND user_id=$2 AND organizacion_id=$3 AND active=true`,
        [accountId, uid, organizacionId],
      ),
      reply_to_id
        ? pool.query(`SELECT message_id FROM emails WHERE id = $1 AND user_id = $2`, [reply_to_id, uid]).catch(() => ({ rows: [] as any[] }))
        : Promise.resolve({ rows: [] as any[] }),
    ]);
    if (!rows.length) return err(res, 'Cuenta no encontrada', 404);
    const acc = rows[0];
    const password = decryptPassword(acc.password_enc);

    const smtpCfg: SmtpConfig = {
      host: acc.smtp_host, port: acc.smtp_port, secure: acc.smtp_secure,
      user: acc.username, password,
    };

    // "a@x.es, b@y.es" llega como un único texto: se separa (Brevo lo
    // rechazaba como una sola dirección no válida).
    const separar = (v: any): string[] => (Array.isArray(v) ? v : v ? [v] : [])
      .flatMap((s: any) => String(s).split(/[,;]+/)).map((s) => s.trim()).filter(Boolean);
    const toList  = separar(to);
    const ccList  = separar(cc);
    const bccList = separar(bcc);
    if (!toList.length) return err(res, 'Falta el destinatario', 400);

    // Adjuntos: la pantalla manda { name, type, dataBase64 } (antes no se
    // enviaban siquiera con cuentas IMAP; se perdían sin avisar).
    const adjuntos = (Array.isArray(attachments) ? attachments : [])
      .map((a: any) => ({
        filename: String(a?.filename || a?.name || 'adjunto'),
        contentType: String(a?.contentType || a?.type || 'application/octet-stream'),
        content: String(a?.content || a?.dataBase64 || ''),
      }))
      .filter((a) => a.content);

    // Respuesta: se enlaza con el correo original (In-Reply-To/References)
    // para que el destinatario la vea dentro de la misma conversación.
    let inReplyTo: string | undefined;
    const midOriginal = String(orig[0]?.message_id || '').replace(/[<>]/g, '').trim();
    if (midOriginal) inReplyTo = `<${midOriginal}>`;
    // Message-ID propio: el mismo en lo enviado y en la copia de Enviados.
    const dominio = String(acc.email || '').split('@')[1] || 'vantia.app';
    const messageId = `<${crypto.randomUUID()}@${dominio}>`;

    const mailMsg: MailMessage = {
      from: acc.email, fromName: acc.label,
      to: toList, cc: ccList, bcc: bccList,
      subject, html, text,
      inReplyTo, messageId,
      attachments: adjuntos.length ? adjuntos : undefined,
    };

    await dispatchEmail(smtpCfg, mailMsg);

    // Enviado: se contesta YA. Lo demás (copia en Enviados por IMAP, que
    // conecta con el buzón y sincroniza la carpeta, varios segundos; borrar
    // el borrador; contactos; trazabilidad) sigue por detrás. Antes todo eso
    // iba antes de responder y la ventana de redactar se quedaba esperando.
    // La copia avisa sola a la pantalla (emitEmailEvent 'messageSent').
    ok(res, { sent: true });

    const cuentaId = accountId;
    void (async () => {
      const tarea = async (nombre: string, fn: () => Promise<unknown>) => {
        try { await fn(); } catch (e: any) { console.warn(`[correo] tras enviar (${nombre}):`, e?.message || e); }
      };
      await Promise.all([
        tarea('copia en Enviados', () => guardarCopiaEnviada(acc, uid, {
          to: toList, cc: ccList, bcc: bccList, subject, html, text,
          messageId, inReplyTo, attachments: adjuntos, expedienteId: expediente_id || null,
        })),
        draft_id ? tarea('borrador', () => pool.query(`DELETE FROM emails WHERE id=$1 AND user_id=$2 AND is_draft=true`, [draft_id, uid])) : null,
        tarea('contactos', () => upsertEmailContacts(uid, [
          ...extractContacts(to),
          ...extractContacts(cc),
          ...extractContacts(bcc),
        ], 'smtp')),
        tarea('trazabilidad', () => logActivityForReq(
          req,
          `Correo enviado: ${subject}`,
          'EMAIL',
          cuentaId,
          toList.join(', '),
          'CREATE',
        )),
      ]);
    })();
    return;
  } catch (e: any) { return err(res, `Error al enviar: ${e.message}`); }
}

export async function getEmailsByExpediente(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT e.id, e.folder, e.from_email, e.from_name, e.to_emails, e.cc_emails,
              e.subject, e.snippet, e.is_read, e.is_starred, e.has_attachments,
              e.sent_at, e.account_id, e.expediente_id,
              a.label AS account_label, a.email AS account_email
       FROM emails e
       JOIN email_accounts a ON a.id = e.account_id
       WHERE e.user_id = $1 AND e.expediente_id = $2 AND e.is_draft = false
       ORDER BY e.sent_at DESC NULLS LAST
       LIMIT 200`,
      [uid, id],
    );
    return ok(res, rows);
  } catch (e: any) { return err(res, e.message); }
}

export async function linkEmailToExpediente(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  const { expediente_id } = req.body;
  try {
    const result = await pool.query(
      `UPDATE emails SET expediente_id = $1 WHERE id = $2 AND user_id = $3 RETURNING id`,
      [expediente_id || null, id, uid],
    );
    if (!result.rows.length) return err(res, 'Email no encontrado', 404);
    return ok(res, { linked: true });
  } catch (e: any) { return err(res, e.message); }
}

export async function getRecipientSuggestions(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);

  const q = String(req.query.q || '').trim();
  const limit = Math.min(Math.max(Number(req.query.limit || 8), 1), 20);
  const like = `%${q}%`;
  // Los clientes sugeridos son solo los del despacho activo (antes salían los
  // de todos los despachos de la base de datos).
  const organizacionId = (req as any).organizacionId || null;

  try {
    const { rows } = await pool.query(
      `
      SELECT *
      FROM (
        SELECT
          ec.email,
          COALESCE(NULLIF(ec.name, ''), ec.email) AS name,
          ec.source,
          ec.usage_count,
          ec.last_used_at
        FROM email_contacts ec
        WHERE ec.user_id = $1
          AND ($2 = '' OR ec.email ILIKE $3 OR COALESCE(ec.name, '') ILIKE $3)

        UNION

        SELECT
          e.email,
          COALESCE(NULLIF(TRIM(CONCAT(COALESCE(e.first_name, ''), ' ', COALESCE(e.last_name, ''))), ''), e.commercial_name, e.email) AS name,
          'cliente' AS source,
          0 AS usage_count,
          NULL::timestamptz AS last_used_at
        FROM entities e
        WHERE e.organizacion_id = $5
          AND e.email IS NOT NULL
          AND e.email <> ''
          AND ($2 = '' OR e.email ILIKE $3 OR COALESCE(e.first_name, '') ILIKE $3 OR COALESCE(e.last_name, '') ILIKE $3 OR COALESCE(e.commercial_name, '') ILIKE $3)
      ) candidates
      ORDER BY usage_count DESC, last_used_at DESC NULLS LAST, name ASC
      LIMIT $4
      `,
      [uid, q, like, limit, organizacionId],
    );

    return ok(res, rows);
  } catch (e: any) {
    return err(res, e.message);
  }
}

export async function logGmailSent(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);

  const { to, cc, bcc, subject, snippet, has_attachments } = req.body || {};
  if (!to || !subject) return err(res, 'Faltan campos obligatorios (to, subject)', 400);

  try {
    const contacts = [
      ...extractContacts(to),
      ...extractContacts(cc),
      ...extractContacts(bcc),
    ];

    if (contacts.length) {
      await upsertEmailContacts(uid, contacts, 'gmail');
    }

    const recipientsText = contacts.map((contact) => contact.email).join(', ');
    const attachmentSuffix = has_attachments ? ' con adjuntos' : '';
    const summary = String(snippet || '').slice(0, 220);

    await logActivityForReq(
      req,
      `Correo Gmail enviado${attachmentSuffix}: ${subject}`,
      'EMAIL',
      undefined,
      recipientsText || subject,
      'CREATE',
    );

    return ok(res, {
      logged: true,
      contacts_saved: contacts.length,
      summary,
    });
  } catch (e: any) {
    return err(res, e.message);
  }
}

// ── Borradores ────────────────────────────────────────────────────────────────

export async function saveDraft(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id, account_id, to, cc, subject, html } = req.body;

  try {
    if (id) {
      const { rows } = await pool.query(
        `UPDATE emails SET to_emails=$1, cc_emails=$2, subject=$3, body_html=$4, sent_at=NOW()
         WHERE id=$5 AND user_id=$6 AND is_draft=true RETURNING id`,
        [to || '', cc || '', subject || '(Sin asunto)', html || '', id, uid],
      );
      return ok(res, rows[0] || { id });
    }

    const { rows } = await pool.query(
      `INSERT INTO emails (account_id, user_id, folder, to_emails, cc_emails,
        subject, body_html, is_draft, is_read, sent_at)
       VALUES ($1,$2,'Drafts',$3,$4,$5,$6,true,true,NOW())
       RETURNING id`,
      [account_id || null, uid, to || '', cc || '', subject || '(Sin asunto)', html || ''],
    );
    return ok(res, rows[0]);
  } catch (e: any) { return err(res, e.message); }
}

export async function getDrafts(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  try {
    const { rows } = await pool.query(
      `SELECT id, to_emails, cc_emails, subject, body_html, sent_at, account_id
       FROM emails WHERE user_id=$1 AND is_draft=true ORDER BY sent_at DESC`,
      [uid],
    );
    return ok(res, rows);
  } catch (e: any) { return err(res, e.message); }
}

// ── EmailEngine: body cache + attachment proxy ────────────────────────────────

export async function getMessageBodyFromEngine(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id } = req.params;
  try {
    const { rows } = await pool.query(
      `SELECT body_text, body_html, attachments_json, account_id, engine_msg_id
         FROM emails WHERE id=$1 AND user_id=$2`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Mensaje no encontrado', 404);
    const row = rows[0];

    let attachments: any[] = [];
    try { attachments = row.attachments_json ? JSON.parse(row.attachments_json) : []; } catch { /**/ }

    if (!row.body_html && !row.body_text && row.engine_msg_id && row.account_id) {
      const { isEmailEngineEnabled, eeGetMessage } = await import('../utils/emailEngineClient');
      if (isEmailEngineEnabled()) {
        try {
          const msg = await eeGetMessage(row.account_id, row.engine_msg_id);
          const bodyHtml = msg?.html || msg?.text || null;
          const bodyText = msg?.text || null;
          const newAttachments = msg?.attachments || [];
          await pool.query(
            `UPDATE emails SET body_html=$1, body_text=$2, attachments_json=$3 WHERE id=$4`,
            [bodyHtml, bodyText, newAttachments.length ? JSON.stringify(newAttachments) : null, id],
          );
          return ok(res, { body_html: bodyHtml, body_text: bodyText, attachments: newAttachments });
        } catch { /**/ }
      }
    }

    return ok(res, { body_html: row.body_html, body_text: row.body_text, attachments });
  } catch (e: any) { return err(res, e.message); }
}

/** GET /messages/:id/attachments/:index — descarga un adjunto real (IMAP o Gmail).
 *  :index es la posicion del adjunto dentro del array `attachments` que ya
 *  devuelve getMessage (0-based), no un ID opaco. */
export async function downloadMessageAttachment(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id, attachmentId } = req.params;
  const index = Number(attachmentId);

  try {
    const { rows } = await pool.query(
      `SELECT e.*, a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc
         FROM emails e
         LEFT JOIN email_accounts a ON a.id = e.account_id
        WHERE e.id=$1 AND e.user_id=$2`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Mensaje no encontrado', 404);
    const row = rows[0];

    let meta: any[] = [];
    try { meta = row.attachments_json ? JSON.parse(row.attachments_json) : []; } catch { /**/ }
    const entry = Number.isInteger(index) ? meta[index] : null;

    if (row.gmail_profile_id && row.gmail_message_id) {
      if (!entry?.attachmentId) return err(res, 'Adjunto no encontrado', 404);
      const accessToken = await getGmailAccessToken(row.gmail_profile_id, uid, (req as any).organizacionId);
      const part = await gmailApiGet(`/messages/${row.gmail_message_id}/attachments/${entry.attachmentId}`, accessToken);
      const buffer = Buffer.from(String(part.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(entry.filename || 'adjunto')}"`);
      res.setHeader('Content-Type', entry.contentType || 'application/octet-stream');
      res.setHeader('Content-Length', String(buffer.length));
      return res.send(buffer);
    }

    if (row.uid && !Number.isNaN(index)) {
      const password = decryptPassword(row.password_enc);
      const cfg: ImapConfig = {
        host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
        user: row.username, password,
      };
      const client = new ImapClient(cfg);
      try {
        await client.connect();
        await client.login();
        await client.selectFolder(row.folder);
        const att = await client.fetchAttachment(row.uid, index);
        if (!att) return err(res, 'Adjunto no encontrado', 404);
        res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(att.filename)}"`);
        res.setHeader('Content-Type', att.contentType);
        res.setHeader('Content-Length', String(att.content.length));
        return res.send(att.content);
      } finally {
        await client.logout().catch(() => undefined);
      }
    }

    // Fallback: cuentas via EmailEngine (dormant salvo que EMAIL_ENGINE_URL este configurado)
    if (row.account_id && row.engine_msg_id) {
      const { isEmailEngineEnabled, eeGetAttachment } = await import('../utils/emailEngineClient');
      if (isEmailEngineEnabled()) {
        const buffer = await eeGetAttachment(row.account_id, attachmentId);
        res.setHeader('Content-Disposition', `attachment; filename="${attachmentId}"`);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Length', String(buffer.length));
        return res.send(buffer);
      }
    }

    return err(res, 'Adjunto no disponible', 404);
  } catch (e: any) { return err(res, e.message); }
}

function sanitizeAttachmentFileName(fileName: string) {
  return String(fileName || 'adjunto').replace(/[^\w.\-]+/g, '_').slice(0, 180);
}

// Guarda un adjunto de correo directamente en los documentos de un expediente,
// reutilizando la misma logica de descarga que downloadMessageAttachment
// (Gmail API / IMAP / EmailEngine) pero escribiendo el archivo en disco en
// vez de enviarlo por HTTP.
export async function saveAttachmentToExpediente(req: any, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const { id, attachmentId } = req.params;
  const expedienteId = String(req.body?.expediente_id || '').trim();
  const index = Number(attachmentId);
  if (!expedienteId) return err(res, 'Falta expediente_id', 400);

  try {
    const expCheck = await pool.query(
      `SELECT id FROM expedientes WHERE id = $1 AND organizacion_id = $2`,
      [expedienteId, req.organizacionId],
    );
    if (!expCheck.rows.length) return err(res, 'Expediente no encontrado', 404);

    const { rows } = await pool.query(
      `SELECT e.*, a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc
         FROM emails e
         LEFT JOIN email_accounts a ON a.id = e.account_id
        WHERE e.id=$1 AND e.user_id=$2`,
      [id, uid],
    );
    if (!rows.length) return err(res, 'Mensaje no encontrado', 404);
    const row = rows[0];

    let meta: any[] = [];
    try { meta = row.attachments_json ? JSON.parse(row.attachments_json) : []; } catch { /**/ }
    const entry = Number.isInteger(index) ? meta[index] : null;

    let buffer: Buffer | null = null;
    let filename = entry?.filename || `adjunto_${attachmentId}`;
    let contentType = entry?.contentType || 'application/octet-stream';

    if (row.gmail_profile_id && row.gmail_message_id) {
      if (!entry?.attachmentId) return err(res, 'Adjunto no encontrado', 404);
      const accessToken = await getGmailAccessToken(row.gmail_profile_id, uid, (req as any).organizacionId);
      const part = await gmailApiGet(`/messages/${row.gmail_message_id}/attachments/${entry.attachmentId}`, accessToken);
      buffer = Buffer.from(String(part.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    } else if (row.uid && !Number.isNaN(index)) {
      const password = decryptPassword(row.password_enc);
      const cfg: ImapConfig = {
        host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
        user: row.username, password,
      };
      const client = new ImapClient(cfg);
      try {
        await client.connect();
        await client.login();
        await client.selectFolder(row.folder);
        const att = await client.fetchAttachment(row.uid, index);
        if (!att) return err(res, 'Adjunto no encontrado', 404);
        buffer = att.content;
        filename = att.filename;
        contentType = att.contentType;
      } finally {
        await client.logout().catch(() => undefined);
      }
    } else if (row.account_id && row.engine_msg_id) {
      const { isEmailEngineEnabled, eeGetAttachment } = await import('../utils/emailEngineClient');
      if (isEmailEngineEnabled()) {
        buffer = await eeGetAttachment(row.account_id, attachmentId);
      }
    }

    if (!buffer) return err(res, 'Adjunto no disponible', 404);

    // Igual que cualquier otra subida: disco, copia local y nube del despacho
    // (Drive/Dropbox) si la tiene conectada.
    const safeName = sanitizeAttachmentFileName(filename);
    const fila = await saveExpedienteAttachmentFromBuffer(expedienteId, buffer, filename || safeName, contentType, uid);
    const documentName = path.parse(safeName).name;
    if (documentName) await pool.query(`UPDATE client_files SET document_name = $1 WHERE id = $2`, [documentName, fila.id]);

    return ok(res, { saved: true });
  } catch (e: any) { return err(res, e.message); }
}

// ── Estadísticas rápidas ──────────────────────────────────────────────────────

export async function getStats(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  const accountId      = req.query.account_id       as string | undefined;
  const gmailProfileId = req.query.gmail_profile_id as string | undefined;

  try {
    const params: any[] = [uid, organizacionId];
    // Contadores siempre de la organización activa (ver getMessages).
    let accCond = `AND (account_id IN (SELECT id FROM email_accounts WHERE organizacion_id=$2) OR gmail_profile_id IN (SELECT id FROM email_oauth_profiles WHERE organizacion_id=$2) OR (account_id IS NULL AND gmail_profile_id IS NULL))`;
    if (accountId) {
      params.push(accountId);
      accCond += ` AND account_id=$3`;
    } else if (gmailProfileId) {
      params.push(gmailProfileId);
      accCond += ` AND gmail_profile_id=$3`;
    }

    const { rows } = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE is_read=false AND folder='INBOX' AND NOT is_draft) AS unread,
         COUNT(*) FILTER (WHERE is_starred AND NOT is_draft)                        AS starred,
         COUNT(*) FILTER (WHERE folder IN ('Drafts','DRAFTS') AND is_draft)         AS drafts,
         COUNT(*) FILTER (WHERE folder IN ('Sent','SENT')     AND NOT is_draft)     AS sent,
         COUNT(*) FILTER (WHERE folder IN ('Trash','TRASH')   AND NOT is_draft)     AS trash,
         COUNT(*) FILTER (WHERE folder='INBOX' AND NOT is_draft)                    AS inbox
       FROM emails WHERE user_id=$1 ${accCond}`,
      params,
    );
    return ok(res, rows[0]);
  } catch (e: any) { return err(res, e.message); }
}

// ── GET /api/email/folder-counts ─────────────────────────────────────────────
// No leídos por buzón y carpeta (27/11/2026), para la vista de árbol del correo
// (todos los buzones a la vez, al estilo MN Program). Solo del usuario y de la
// organización activa, igual que getStats; se cuenta en la base, sin IMAP.
export async function getFolderCounts(req: Request, res: Response) {
  const uid = userId(req);
  if (!uid) return err(res, 'No autenticado', 401);
  const organizacionId = (req as any).organizacionId;
  try {
    const { rows } = await pool.query(
      `SELECT account_id, gmail_profile_id, folder,
              COUNT(*) FILTER (WHERE is_read = false)::int AS unread,
              COUNT(*)::int AS total
         FROM emails
        WHERE user_id = $1 AND NOT is_draft
          AND (account_id IN (SELECT id FROM email_accounts WHERE organizacion_id = $2)
               OR gmail_profile_id IN (SELECT id FROM email_oauth_profiles WHERE organizacion_id = $2))
        GROUP BY account_id, gmail_profile_id, folder`,
      [uid, organizacionId],
    );
    return ok(res, rows);
  } catch (e: any) { return err(res, e.message); }
}

// ── Helpers reutilizables fuera de HTTP (automatización de vistas) ───────────

const EMAIL_ROW_WITH_ACCOUNT_SQL = `
  SELECT e.*, a.imap_host, a.imap_port, a.imap_secure, a.username, a.password_enc
    FROM emails e
    LEFT JOIN email_accounts a ON a.id = e.account_id
   WHERE e.id = $1`;

function decodeGmailBase64(data: string): Buffer {
  return Buffer.from(String(data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/** Devuelve el correo con cuerpo y lista de adjuntos cargados (y cacheados en
 *  la BD), descargándolos de Gmail/IMAP si aún no se habían pedido nunca.
 *  A diferencia de getMessage, NO marca el correo como leído -- lo usa un
 *  proceso automático, y el abogado debe seguir viéndolo como no leído. */
export async function loadEmailContent(emailId: string): Promise<any | null> {
  const { rows } = await pool.query(EMAIL_ROW_WITH_ACCOUNT_SQL, [emailId]);
  if (!rows.length) return null;
  const row = rows[0];
  const needsFetch = (!row.body_html && !row.body_text) || row.attachments_json == null;
  if (!needsFetch) return row;

  if (row.gmail_profile_id && row.gmail_message_id) {
    const accessToken = await getGmailAccessToken(row.gmail_profile_id, row.user_id);
    const full = await gmailApiGet(`/messages/${row.gmail_message_id}?format=full`, accessToken);
    let bodyHtml = ''; let bodyText = '';
    const attachments: { attachmentId: string; filename: string; contentType: string; size: number }[] = [];
    const walkParts = (p: any) => {
      if (!p) return;
      const mt = p.mimeType || '';
      if (p.filename && p.body?.attachmentId) {
        attachments.push({ attachmentId: p.body.attachmentId, filename: p.filename, contentType: mt || 'application/octet-stream', size: Number(p.body.size || 0) });
      } else if (mt === 'text/html' && p.body?.data && !bodyHtml) bodyHtml = decodeGmailBase64(p.body.data).toString('utf8');
      else if (mt === 'text/plain' && p.body?.data && !bodyText) bodyText = decodeGmailBase64(p.body.data).toString('utf8');
      if (p.parts) p.parts.forEach(walkParts);
    };
    walkParts(full.payload);
    row.body_html = bodyHtml || row.body_html || '';
    row.body_text = bodyText || row.body_text || '';
    row.attachments_json = JSON.stringify(attachments);
  } else if (row.uid && row.imap_host) {
    const client = new ImapClient({
      host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
      user: row.username, password: decryptPassword(row.password_enc),
    });
    try {
      await client.connect(); await client.login(); await client.selectFolder(row.folder);
      const full = await client.fetchFullMessage(Number(row.uid));
      if (full) {
        row.body_html = full.bodyHtml || row.body_html || '';
        row.body_text = full.bodyText || row.body_text || '';
        row.attachments_json = JSON.stringify(full.attachments);
      }
    } finally {
      await client.logout().catch(() => undefined);
    }
  } else {
    return row; // POP3 / EmailEngine: el cuerpo ya llega con la sincronización
  }

  let attachmentCount = 0;
  try { attachmentCount = JSON.parse(row.attachments_json || '[]').length; } catch { /**/ }
  await pool.query(
    `UPDATE emails SET body_text=$1, body_html=$2, attachments_json=$3,
            has_attachments = has_attachments OR $4,
            snippet = COALESCE(NULLIF(snippet, ''), $5)
      WHERE id=$6`,
    [
      row.body_text, row.body_html, row.attachments_json, attachmentCount > 0,
      (row.body_text || String(row.body_html || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim().slice(0, 200),
      emailId,
    ],
  );
  return row;
}

/** Descarga el contenido real de un adjunto (por su posición en attachments_json). */
export async function fetchEmailAttachmentBuffer(emailId: string, index: number): Promise<{ filename: string; contentType: string; content: Buffer } | null> {
  const { rows } = await pool.query(EMAIL_ROW_WITH_ACCOUNT_SQL, [emailId]);
  if (!rows.length) return null;
  const row = rows[0];
  let meta: any[] = [];
  try { meta = row.attachments_json ? JSON.parse(row.attachments_json) : []; } catch { /**/ }
  const entry = meta[index];

  if (row.gmail_profile_id && row.gmail_message_id) {
    if (!entry?.attachmentId) return null;
    const accessToken = await getGmailAccessToken(row.gmail_profile_id, row.user_id);
    const part = await gmailApiGet(`/messages/${row.gmail_message_id}/attachments/${entry.attachmentId}`, accessToken);
    return { filename: entry.filename || `adjunto_${index + 1}`, contentType: entry.contentType || 'application/octet-stream', content: decodeGmailBase64(part.data) };
  }
  if (row.uid && row.imap_host) {
    const client = new ImapClient({
      host: row.imap_host, port: row.imap_port, secure: row.imap_secure,
      user: row.username, password: decryptPassword(row.password_enc),
    });
    try {
      await client.connect(); await client.login(); await client.selectFolder(row.folder);
      return await client.fetchAttachment(Number(row.uid), index);
    } finally {
      await client.logout().catch(() => undefined);
    }
  }
  if (row.account_id && row.engine_msg_id && entry?.id) {
    const { isEmailEngineEnabled, eeGetAttachment } = await import('../utils/emailEngineClient');
    if (isEmailEngineEnabled()) {
      const content = await eeGetAttachment(row.account_id, entry.id);
      return { filename: entry.filename || `adjunto_${index + 1}`, contentType: entry.contentType || 'application/octet-stream', content };
    }
  }
  return null;
}

function mimeEncodeHeader(value: string): string {
  return /^[\x20-\x7E]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/** Envía un correo HTML desde un buzón concreto (cuenta IMAP/SMTP o perfil
 *  Gmail) en nombre de su propietario, como respuesta a otro si se indica
 *  inReplyTo. Las cuentas IMAP guardan copia en "Sent" igual que sendMail;
 *  Gmail ya la guarda él solo en su carpeta de enviados. */
export async function sendFromMailbox(opts: {
  accountId?: string | null;
  gmailProfileId?: string | null;
  to: string;
  subject: string;
  html: string;
  inReplyTo?: string | null;
  expedienteId?: string | null;
  /** Message-ID propio (p.ej. respuestas automáticas de vistas, para reconocerlas si vuelven). */
  messageId?: string | null;
}): Promise<void> {
  const text = opts.html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n').replace(/<[^>]+>/g, '').trim();
  const replyId = opts.inReplyTo ? `<${String(opts.inReplyTo).replace(/[<>]/g, '')}>` : null;

  if (opts.gmailProfileId) {
    const { rows } = await pool.query(`SELECT id, user_id, email, display_name FROM email_oauth_profiles WHERE id=$1`, [opts.gmailProfileId]);
    if (!rows.length) throw new Error('El perfil de Gmail del buzón vigilado ya no existe');
    const profile = rows[0];
    const accessToken = await getGmailAccessToken(profile.id, profile.user_id);
    const headers = [
      `From: ${profile.display_name ? `${mimeEncodeHeader(profile.display_name)} <${profile.email}>` : profile.email}`,
      `To: ${opts.to}`,
      `Subject: ${mimeEncodeHeader(opts.subject)}`,
      'MIME-Version: 1.0',
      ...(opts.messageId ? [`Message-ID: ${opts.messageId}`] : []),
      ...(replyId ? [`In-Reply-To: ${replyId}`, `References: ${replyId}`] : []),
      'Content-Type: text/html; charset="UTF-8"',
      'Content-Transfer-Encoding: base64',
    ];
    const bodyB64 = Buffer.from(opts.html, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
    const raw = Buffer.from(`${headers.join('\r\n')}\r\n\r\n${bodyB64}`, 'utf8')
      .toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    await gmailApiPost('/messages/send', accessToken, { raw });
    return;
  }

  if (!opts.accountId) throw new Error('No hay buzón configurado para enviar la respuesta');
  const { rows } = await pool.query(`SELECT * FROM email_accounts WHERE id=$1 AND active=true`, [opts.accountId]);
  if (!rows.length) throw new Error('La cuenta de correo del buzón vigilado no existe o está desactivada');
  const acc = rows[0];
  await dispatchEmail(
    { host: acc.smtp_host, port: acc.smtp_port, secure: acc.smtp_secure, user: acc.username, password: decryptPassword(acc.password_enc) },
    { from: acc.email, fromName: acc.label, to: [opts.to], subject: opts.subject, html: opts.html, text, inReplyTo: replyId || undefined, messageId: opts.messageId || undefined },
  );
  await guardarCopiaEnviada(acc, acc.user_id, {
    to: [opts.to], subject: opts.subject, html: opts.html, text,
    // Mismo Message-ID que lo enviado (si no lo trae, uno propio).
    messageId: opts.messageId || `<${crypto.randomUUID()}@${String(acc.email || '').split('@')[1] || 'vantia.app'}>`,
    inReplyTo: replyId || undefined, expedienteId: opts.expedienteId || null,
  });
}
