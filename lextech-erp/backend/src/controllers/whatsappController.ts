import { Request, Response } from 'express';
import pool from '../config/database';
import { resolveUserName } from './activityController';
import { sendPushToOrgModule } from '../utils/webPush';
import { encryptPassword, decryptPassword } from '../utils/emailCrypto';
import crypto from 'crypto';

type WhatsAppConfig = {
  accessToken: string;
  phoneNumberId: string;
  verifyToken: string;
  graphVersion: string;
  webhookBaseUrl: string;
  businessAccountId: string;
  source: 'database' | 'environment';
};

const DEFAULT_GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || 'v23.0';
const ENV_ACCESS_TOKEN = (process.env.WHATSAPP_ACCESS_TOKEN || '').trim();
const ENV_PHONE_NUMBER_ID = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
const ENV_VERIFY_TOKEN = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
const ENV_WEBHOOK_BASE_URL = (process.env.WHATSAPP_WEBHOOK_BASE_URL || process.env.PUBLIC_BACKEND_URL || '').trim();
const ENV_BUSINESS_ACCOUNT_ID = (process.env.WHATSAPP_BUSINESS_ACCOUNT_ID || '').trim();
// Cada despacho tiene su propia conexión de WhatsApp (tabla whatsapp_org_settings).
// Las variables WHATSAPP_* de entorno solo sirven de respaldo para UN despacho
// (el indicado en WHATSAPP_ENV_ORGANIZACION_ID); para el resto no cuentan, si no
// todos los despachos verían la misma conexión.
const ENV_ORGANIZACION_ID = (process.env.WHATSAPP_ENV_ORGANIZACION_ID || '').trim();

function userId(req: Request) {
  return (req as any).auth?.userId || 'SYSTEM';
}

function trimOrNull(value?: string | null) {
  const v = String(value || '').trim();
  return v || null;
}

function normalizePhone(value?: string | null) {
  const digits = String(value || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('34') && digits.length >= 11) return digits;
  if (digits.length === 9) return `34${digits}`;
  return digits;
}

function maskSecret(value?: string | null) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.length <= 8) return '••••';
  return `${raw.slice(0, 4)}••••${raw.slice(-4)}`;
}

function safeDecrypt(value?: string | null) {
  if (!value) return '';
  try { return decryptPassword(value); } catch { return ''; }
}

async function loadWhatsAppConfig(organizacionId: string | null | undefined): Promise<WhatsAppConfig> {
  const useEnv = Boolean(organizacionId) && organizacionId === ENV_ORGANIZACION_ID;
  const baseConfig = (): WhatsAppConfig => ({
    accessToken: useEnv ? ENV_ACCESS_TOKEN : '',
    phoneNumberId: useEnv ? ENV_PHONE_NUMBER_ID : '',
    verifyToken: useEnv ? ENV_VERIFY_TOKEN : '',
    graphVersion: DEFAULT_GRAPH_VERSION,
    webhookBaseUrl: ENV_WEBHOOK_BASE_URL,
    businessAccountId: useEnv ? ENV_BUSINESS_ACCOUNT_ID : '',
    source: 'environment',
  });
  if (!organizacionId) return baseConfig();
  try {
    const result = await pool.query(
      `SELECT access_token, phone_number_id, verify_token, graph_version, webhook_base_url, business_account_id
       FROM whatsapp_org_settings
       WHERE organizacion_id = $1
       LIMIT 1`,
      [organizacionId],
    );
    const row = result.rows[0];
    const base = baseConfig();
    const source = row && (trimOrNull(row?.access_token) || trimOrNull(row?.phone_number_id) || trimOrNull(row?.verify_token))
      ? 'database'
      : 'environment';
    return {
      accessToken: safeDecrypt(row?.access_token) || base.accessToken,
      phoneNumberId: trimOrNull(row?.phone_number_id) || base.phoneNumberId,
      verifyToken: trimOrNull(row?.verify_token) || base.verifyToken,
      graphVersion: trimOrNull(row?.graph_version) || base.graphVersion,
      webhookBaseUrl: trimOrNull(row?.webhook_base_url) || base.webhookBaseUrl,
      businessAccountId: trimOrNull(row?.business_account_id) || base.businessAccountId,
      source,
    };
  } catch {
    return baseConfig();
  }
}

// El webhook de Meta es una única URL para todos los despachos: se decide de
// quién es cada mensaje por el phone_number_id de la cuenta que lo recibe.
async function resolveOrganizacionByPhoneNumberId(phoneNumberId?: string | null): Promise<string | null> {
  const id = trimOrNull(phoneNumberId);
  if (!id) return null;
  try {
    const r = await pool.query(`SELECT organizacion_id FROM whatsapp_org_settings WHERE phone_number_id = $1 LIMIT 1`, [id]);
    if (r.rows[0]?.organizacion_id) return r.rows[0].organizacion_id;
  } catch { /* cae al respaldo de entorno */ }
  if (ENV_ORGANIZACION_ID && id === ENV_PHONE_NUMBER_ID) return ENV_ORGANIZACION_ID;
  return null;
}

function getConfigStatus(config: WhatsAppConfig) {
  const webhookUrl = config.webhookBaseUrl
    ? `${config.webhookBaseUrl.replace(/\/$/, '')}/api/whatsapp/webhook`
    : '';

  return {
    configured: Boolean(config.accessToken && config.phoneNumberId),
    phoneNumberIdConfigured: Boolean(config.phoneNumberId),
    accessTokenConfigured: Boolean(config.accessToken),
    verifyTokenConfigured: Boolean(config.verifyToken),
    businessAccountIdConfigured: Boolean(config.businessAccountId),
    webhookBaseUrlConfigured: Boolean(config.webhookBaseUrl),
    graphVersion: config.graphVersion,
    configSource: config.source,
    webhookUrl,
    phoneNumberIdPreview: maskSecret(config.phoneNumberId),
    verifyTokenPreview: maskSecret(config.verifyToken),
    businessAccountIdPreview: maskSecret(config.businessAccountId),
    mode: 'whatsapp-business-cloud-api',
  };
}

// Siempre dentro de un despacho: sin él no se busca (antes buscaba en todos y
// podía devolver el cliente de otra organización con el mismo teléfono).
async function resolveClientByPhone(phone: string | null | undefined, organizacionId: string | null | undefined) {
  const normalized = normalizePhone(phone);
  if (!normalized || !organizacionId) return null;
  const local = normalized.replace(/^34/, '');
  const candidates = Array.from(new Set([normalized, local]));

  const result = await pool.query(
    `SELECT id,
            internal_number,
            first_name,
            last_name,
            commercial_name,
            phone_mobile,
            phone_1,
            email,
            type,
            organizacion_id
     FROM entities
     WHERE organizacion_id = $2
       AND (regexp_replace(COALESCE(phone_mobile, ''), '\D', '', 'g') = ANY($1)
        OR regexp_replace(COALESCE(phone_1, ''), '\D', '', 'g') = ANY($1))
     ORDER BY updated_at DESC NULLS LAST, created_at DESC NULLS LAST
     LIMIT 1`,
    [candidates, organizacionId],
  );

  return result.rows[0] || null;
}

function clientLabel(client: any) {
  if (!client) return 'Sin cliente';
  const full = `${client.first_name || ''} ${client.last_name || ''}`.trim();
  return client.commercial_name || full || client.email || `Cliente ${client.internal_number || ''}`.trim();
}

async function graphRequest(config: WhatsAppConfig, path: string, init?: RequestInit) {
  const response = await fetch(`https://graph.facebook.com/${config.graphVersion}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${config.accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const text = await response.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  if (!response.ok) {
    const providerError = json?.error?.message || text || `HTTP ${response.status}`;
    throw new Error(providerError);
  }
  return json;
}

// ── Alta con Meta (Embedded Signup, 12/11/2026) ──────────────────────────
// En vez de pedir al despacho el access token, el phone number id y demás,
// se conecta con el botón de alta de WhatsApp de Meta (igual que Instagram).
// Hace falta en el entorno: META_APP_ID / META_APP_SECRET (los mismos que
// Instagram) y WHATSAPP_CONFIG_ID (configuración de Facebook Login for
// Business para «WhatsApp Embedded Signup»). El webhook de la app de Meta
// apunta a /api/whatsapp/webhook con WHATSAPP_VERIFY_TOKEN.
const envTrim = (k: string) => (process.env[k] || '').trim();
const metaAppId = () => envTrim('META_APP_ID') || envTrim('INSTAGRAM_APP_ID');
const metaAppSecret = () => envTrim('META_APP_SECRET') || envTrim('INSTAGRAM_APP_SECRET');
const waConfigId = () => envTrim('WHATSAPP_CONFIG_ID');
export function altaMetaDisponible(): boolean { return Boolean(metaAppId() && metaAppSecret() && waConfigId()); }

// Estado real de la conexión (¿el token sigue valiendo?), cacheado 5 minutos.
type SaludWhatsApp = { salud: 'ok' | 'caducado' | 'revisar'; numero?: string | null; nombre?: string | null; detalle?: string | null };
const saludCache = new Map<string, { at: number; v: SaludWhatsApp }>();
export function clasificarErrorWhatsApp(msg: string): 'caducado' | 'revisar' {
  return /expired|has been invalidated|Error validating access token|session is invalid|OAuthException|\b190\b/i.test(msg) ? 'caducado' : 'revisar';
}
async function saludWhatsApp(organizacionId: string, config: WhatsAppConfig): Promise<SaludWhatsApp | null> {
  if (!config.accessToken || !config.phoneNumberId) return null;
  const c = saludCache.get(organizacionId);
  if (c && Date.now() - c.at < 5 * 60_000) return c.v;
  let v: SaludWhatsApp;
  try {
    const p = await graphRequest(config, `${config.phoneNumberId}?fields=display_phone_number,verified_name`);
    v = { salud: 'ok', numero: p?.display_phone_number || null, nombre: p?.verified_name || null };
  } catch (e: any) {
    const detalle = String(e?.message || e);
    v = { salud: clasificarErrorWhatsApp(detalle), detalle };
  }
  saludCache.set(organizacionId, { at: Date.now(), v });
  return v;
}

export async function getWhatsAppStatus(req: Request, res: Response) {
  const org = (req as any).organizacionId;
  const config = await loadWhatsAppConfig(org);
  const salud = org ? await saludWhatsApp(org, config) : null;
  res.json({
    success: true,
    data: {
      ...getConfigStatus(config),
      salud: salud?.salud || null, numero: salud?.numero || null, nombreVerificado: salud?.nombre || null, saludDetalle: salud?.detalle || null,
      // Datos públicos para abrir el alta de Meta en el navegador.
      altaMeta: altaMetaDisponible() ? { appId: metaAppId(), configId: waConfigId(), graphVersion: DEFAULT_GRAPH_VERSION } : null,
    },
  });
}

/** POST /api/whatsapp/alta-meta { code, phoneNumberId, wabaId } — fin del alta de Meta. */
export async function whatsappAltaMeta(req: Request, res: Response) {
  const organizacionId = (req as any).organizacionId;
  const orgRol = (req as any).organizacionRol;
  if (!organizacionId) return res.status(400).json({ success: false, error: 'No se pudo determinar la organización activa' });
  if (orgRol !== 'propietario' && orgRol !== 'admin') {
    return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden conectar WhatsApp.' });
  }
  if (!altaMetaDisponible()) return res.status(503).json({ success: false, error: 'El alta con Meta no está configurada en el servidor (META_APP_ID, META_APP_SECRET y WHATSAPP_CONFIG_ID).' });
  const code = String(req.body?.code || '').trim();
  const phoneNumberId = String(req.body?.phoneNumberId || '').trim();
  const wabaId = String(req.body?.wabaId || '').trim();
  if (!code || !/^\d{5,30}$/.test(phoneNumberId) || !/^\d{5,30}$/.test(wabaId)) {
    return res.status(400).json({ success: false, error: 'Meta no ha devuelto los datos del número. Vuelve a intentarlo.' });
  }
  try {
    // 1 · code → token de la empresa del cliente.
    const q = new URLSearchParams({ client_id: metaAppId(), client_secret: metaAppSecret(), code });
    const r = await fetch(`https://graph.facebook.com/${DEFAULT_GRAPH_VERSION}/oauth/access_token?${q.toString()}`);
    const tok: any = await r.json().catch(() => ({}));
    if (!r.ok || !tok?.access_token) throw new Error(tok?.error?.message || 'Meta no ha devuelto el token.');
    const tmp: WhatsAppConfig = { accessToken: String(tok.access_token), phoneNumberId, verifyToken: '', graphVersion: DEFAULT_GRAPH_VERSION, webhookBaseUrl: ENV_WEBHOOK_BASE_URL, businessAccountId: wabaId, source: 'database' };
    // 2 · Que los mensajes de esa cuenta lleguen al webhook de la app.
    const avisos: string[] = [];
    await graphRequest(tmp, `${wabaId}/subscribed_apps`, { method: 'POST' }).catch((e: any) => { avisos.push(`No se pudo suscribir la cuenta a los mensajes: ${e?.message || e}`); });
    // 3 · Registrar el número para la API (si ya lo estaba, Meta lo dice y no pasa nada).
    const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    let pinNuevo: string | null = null;
    await graphRequest(tmp, `${phoneNumberId}/register`, { method: 'POST', body: JSON.stringify({ messaging_product: 'whatsapp', pin }) })
      .then(() => { pinNuevo = pin; })
      .catch(() => { /* ya registrado o con PIN propio */ });
    const info = await graphRequest(tmp, `${phoneNumberId}?fields=display_phone_number,verified_name`).catch(() => null);
    // 4 · Guardar (el verify token de siempre, o uno nuevo).
    const actual = await pool.query(`SELECT verify_token FROM whatsapp_org_settings WHERE organizacion_id = $1`, [organizacionId]);
    const verifyToken = trimOrNull(actual.rows[0]?.verify_token) || ENV_VERIFY_TOKEN || crypto.randomBytes(16).toString('hex');
    const uid = userId(req);
    await pool.query(
      `INSERT INTO whatsapp_org_settings
         (organizacion_id, access_token, phone_number_id, verify_token, graph_version, business_account_id, updated_by_user_id, updated_by_user_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (organizacion_id) DO UPDATE SET
         access_token = EXCLUDED.access_token, phone_number_id = EXCLUDED.phone_number_id, verify_token = EXCLUDED.verify_token,
         graph_version = EXCLUDED.graph_version, business_account_id = EXCLUDED.business_account_id,
         updated_by_user_id = EXCLUDED.updated_by_user_id, updated_by_user_name = EXCLUDED.updated_by_user_name, updated_at = NOW()`,
      [organizacionId, encryptPassword(tmp.accessToken), phoneNumberId, verifyToken, DEFAULT_GRAPH_VERSION, wabaId, uid, uid === 'SYSTEM' ? 'Sistema' : await resolveUserName(uid)],
    );
    saludCache.delete(organizacionId);
    res.json({ success: true, data: { numero: info?.display_phone_number || null, nombre: info?.verified_name || null, pin: pinNuevo, avisos } });
  } catch (error: any) {
    const duplicated = error?.code === '23505';
    res.status(duplicated ? 409 : 502).json({
      success: false,
      error: duplicated ? 'Ese número de WhatsApp ya está conectado a otro despacho.' : (error?.message || 'No se pudo conectar WhatsApp con Meta'),
    });
  }
}

/** Texto por WhatsApp desde una automatización. Solo funciona dentro de las
 *  24 h desde el último mensaje del cliente (fuera de eso Meta exige plantillas). */
export async function enviarWhatsAppTexto(org: string, telefono: string, texto: string, clientId?: string | null): Promise<string> {
  const to = normalizePhone(telefono);
  if (!to) throw new Error('No hay un teléfono válido.');
  const config = await loadWhatsAppConfig(org);
  if (!getConfigStatus(config).configured) throw new Error('WhatsApp no está conectado en Integraciones.');
  try {
    const provider = await graphRequest(config, `${config.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { preview_url: false, body: texto.slice(0, 4000) } }),
    });
    await pool.query(
      `INSERT INTO whatsapp_messages (wa_message_id, client_id, direction, message_type, to_phone, body, status, sent_by_user_id, sent_by_user_name, organizacion_id, channel)
       VALUES ($1,$2,'outbound','text',$3,$4,'sent','vantia-automatizaciones','Dominica · Automatización',$5,'whatsapp')`,
      [provider?.messages?.[0]?.id || null, clientId || null, to, texto, org],
    ).catch(() => {});
    return to;
  } catch (e: any) {
    const m = String(e?.message || e);
    if (/131047|re-engagement|24 hours|outside the allowed window/i.test(m)) throw new Error('Han pasado más de 24 h desde el último mensaje del cliente: WhatsApp solo deja escribir primero con plantillas aprobadas.');
    throw new Error(m);
  }
}

export async function getWhatsAppConfig(req: Request, res: Response) {
  const config = await loadWhatsAppConfig((req as any).organizacionId);
  res.json({
    success: true,
    data: {
      graphVersion: config.graphVersion,
      phoneNumberId: config.phoneNumberId,
      verifyToken: config.verifyToken,
      webhookBaseUrl: config.webhookBaseUrl,
      businessAccountId: config.businessAccountId,
      hasAccessToken: Boolean(config.accessToken),
      accessTokenPreview: maskSecret(config.accessToken),
      ...getConfigStatus(config),
    },
  });
}

export async function saveWhatsAppConfig(req: Request, res: Response) {
  const uid = userId(req);
  const userName = uid === 'SYSTEM' ? 'Sistema' : await resolveUserName(uid);

  const accessToken = trimOrNull(req.body?.accessToken);
  const phoneNumberId = trimOrNull(req.body?.phoneNumberId);
  const verifyToken = trimOrNull(req.body?.verifyToken);
  const graphVersion = trimOrNull(req.body?.graphVersion) || DEFAULT_GRAPH_VERSION;
  const webhookBaseUrl = trimOrNull(req.body?.webhookBaseUrl);
  const businessAccountId = trimOrNull(req.body?.businessAccountId);

  const organizacionId = (req as any).organizacionId;
  const orgRol = (req as any).organizacionRol;
  if (!organizacionId) return res.status(400).json({ success: false, error: 'No se pudo determinar la organización activa' });
  if (orgRol !== 'propietario' && orgRol !== 'admin') {
    return res.status(403).json({ success: false, error: 'Solo el propietario o un administrador pueden configurar WhatsApp.' });
  }

  try {
    await pool.query(
      `INSERT INTO whatsapp_org_settings
         (organizacion_id, access_token, phone_number_id, verify_token, graph_version, webhook_base_url, business_account_id, updated_by_user_id, updated_by_user_name)
       VALUES
         ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (organizacion_id) DO UPDATE SET
         access_token = COALESCE(EXCLUDED.access_token, whatsapp_org_settings.access_token),
         phone_number_id = COALESCE(EXCLUDED.phone_number_id, whatsapp_org_settings.phone_number_id),
         verify_token = COALESCE(EXCLUDED.verify_token, whatsapp_org_settings.verify_token),
         graph_version = COALESCE(EXCLUDED.graph_version, whatsapp_org_settings.graph_version),
         webhook_base_url = COALESCE(EXCLUDED.webhook_base_url, whatsapp_org_settings.webhook_base_url),
         business_account_id = COALESCE(EXCLUDED.business_account_id, whatsapp_org_settings.business_account_id),
         updated_by_user_id = EXCLUDED.updated_by_user_id,
         updated_by_user_name = EXCLUDED.updated_by_user_name,
         updated_at = NOW()`,
      [organizacionId, accessToken ? encryptPassword(accessToken) : null, phoneNumberId, verifyToken, graphVersion, webhookBaseUrl, businessAccountId, uid, userName],
    );

    const config = await loadWhatsAppConfig(organizacionId);
    saludCache.delete(organizacionId);
    res.json({ success: true, data: getConfigStatus(config) });
  } catch (error: any) {
    const duplicated = error?.code === '23505';
    res.status(duplicated ? 409 : 500).json({
      success: false,
      error: duplicated ? 'Ese phone number id ya está conectado a otro despacho.' : (error?.message || 'No se pudo guardar la configuración de WhatsApp'),
    });
  }
}

export async function testWhatsAppConfig(req: Request, res: Response) {
  const config = await loadWhatsAppConfig((req as any).organizacionId);
  if (!config.accessToken || !config.phoneNumberId) {
    return res.status(400).json({ success: false, error: 'Faltan access token o phone number id para probar la conexión' });
  }

  try {
    const phoneData = await graphRequest(config, config.phoneNumberId);
    res.json({
      success: true,
      data: {
        displayPhoneNumber: phoneData?.display_phone_number || null,
        verifiedName: phoneData?.verified_name || null,
        qualityRating: phoneData?.quality_rating || null,
      },
    });
  } catch (error: any) {
    res.status(502).json({ success: false, error: error?.message || 'No se pudo validar la conexión con WhatsApp Business' });
  }
}

export async function getWhatsAppContacts(req: any, res: Response) {
  try {
    // WhatsApp comparte un único número de Business API entre organizaciones
    // (ver migración de whatsapp_messages), así que el aislamiento aquí se
    // consigue a través del propio contacto (entities SÍ está aislado por
    // organización desde Fase 1) en vez de por el mensaje.
    //
    // JOIN (no LEFT JOIN) con "latest" a propósito: esta es la bandeja de
    // Comunicación Externa, no el listado de Clientes -- solo debe aparecer
    // quien de verdad tiene una conversación de WhatsApp registrada, no
    // cualquier cliente con teléfono (que es justo lo que hacía antes).
    const result = await pool.query(
      `WITH latest AS (
         SELECT DISTINCT ON (wm.client_id)
           wm.client_id,
           wm.body,
           wm.created_at,
           wm.status,
           wm.direction
         FROM whatsapp_messages wm
         WHERE wm.client_id IS NOT NULL AND wm.channel = 'whatsapp'
         ORDER BY wm.client_id, wm.created_at DESC
       )
       SELECT
         e.id,
         e.internal_number,
         e.first_name,
         e.last_name,
         e.commercial_name,
         e.phone_mobile,
         e.phone_1,
         e.email,
         e.photo_url,
         e.type,
         l.body           AS last_message_body,
         l.created_at     AS last_message_at,
         l.status         AS last_message_status,
         l.direction      AS last_message_direction,
         COALESCE((
           SELECT COUNT(*)::int
           FROM whatsapp_messages wm2
           WHERE wm2.client_id = e.id AND wm2.channel = 'whatsapp'
         ), 0)            AS message_count
       FROM entities e
       JOIN latest l ON l.client_id = e.id
       WHERE e.organizacion_id = $1
         AND COALESCE(NULLIF(regexp_replace(COALESCE(e.phone_mobile, e.phone_1, ''), '\D', '', 'g'), ''), '') <> ''
       ORDER BY l.created_at DESC`,
      [req.organizacionId],
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'No se pudieron cargar los contactos de WhatsApp' });
  }
}

export async function getConversationByClient(req: any, res: Response) {
  const { clientId } = req.params;
  try {
    const clientRes = await pool.query(
      `SELECT id, internal_number, first_name, last_name, commercial_name, phone_mobile, phone_1, email, photo_url, type
       FROM entities WHERE id = $1 AND organizacion_id = $2 LIMIT 1`,
      [clientId, req.organizacionId],
    );
    if (clientRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
    }

    const messagesRes = await pool.query(
      `SELECT *
       FROM whatsapp_messages
       WHERE client_id = $1 AND channel = 'whatsapp'
       ORDER BY created_at ASC`,
      [clientId],
    );

    res.json({
      success: true,
      data: {
        client: clientRes.rows[0],
        messages: messagesRes.rows,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'No se pudo cargar la conversación' });
  }
}

export async function getConversationByPhone(req: any, res: Response) {
  const phone = normalizePhone(req.params.phone);
  if (!phone) return res.status(400).json({ success: false, error: 'Teléfono inválido' });

  try {
    // Solo los mensajes de este despacho. Antes también los que no tenían
    // organización, que veía cualquier despacho (05/11/2026); ahora el
    // webhook los asigna siempre por el número de WhatsApp que los recibe.
    const messagesRes = await pool.query(
      `SELECT *
       FROM whatsapp_messages
       WHERE (from_phone = $1 OR to_phone = $1) AND channel = 'whatsapp'
         AND organizacion_id = $2
       ORDER BY created_at ASC`,
      [phone, req.organizacionId],
    );

    const client = await resolveClientByPhone(phone, req.organizacionId);
    res.json({ success: true, data: { client, messages: messagesRes.rows } });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'No se pudo cargar la conversación' });
  }
}

export async function sendWhatsAppMessage(req: any, res: Response) {
  const uid = userId(req);
  const userName = uid === 'SYSTEM' ? 'Sistema' : await resolveUserName(uid);
  const { clientId, to, body } = req.body || {};
  const text = String(body || '').trim();
  const normalizedPhone = normalizePhone(to);
  const config = await loadWhatsAppConfig(req.organizacionId);

  if (!text) return res.status(400).json({ success: false, error: 'El mensaje es obligatorio' });
  if (!normalizedPhone) return res.status(400).json({ success: false, error: 'Falta un teléfono válido' });
  if (!getConfigStatus(config).configured) {
    return res.status(400).json({
      success: false,
      error: 'Falta configurar WhatsApp Business Cloud API en el módulo',
    });
  }
  // Si se indica un cliente, tiene que ser de la organización activa -- no
  // se deja enviar "en nombre de" un cliente de otro despacho.
  if (clientId) {
    const ownCheck = await pool.query(`SELECT 1 FROM entities WHERE id = $1 AND organizacion_id = $2`, [clientId, req.organizacionId]);
    if (!ownCheck.rows.length) return res.status(404).json({ success: false, error: 'Cliente no encontrado' });
  }

  try {
    const provider = await graphRequest(config, `${config.phoneNumberId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedPhone,
        type: 'text',
        text: {
          preview_url: false,
          body: text,
        },
      }),
    });

    const waMessageId = provider?.messages?.[0]?.id || null;
    const inserted = await pool.query(
      `INSERT INTO whatsapp_messages
         (wa_message_id, client_id, direction, message_type, from_phone, to_phone, contact_name, body, status, sent_by_user_id, sent_by_user_name, raw_payload, organizacion_id, channel)
       VALUES ($1,$2,'outbound','text',NULL,$3,$4,$5,'sent',$6,$7,$8,$9,'whatsapp')
       RETURNING *`,
      [
        waMessageId,
        clientId || null,
        normalizedPhone,
        clientId ? null : normalizedPhone,
        text,
        uid,
        userName,
        JSON.stringify(provider),
        req.organizacionId,
      ],
    );

    res.status(201).json({ success: true, data: inserted.rows[0] });
  } catch (error: any) {
    res.status(502).json({
      success: false,
      error: error?.message || 'No se pudo enviar el mensaje por WhatsApp Business',
    });
  }
}

export async function getSchedules(req: Request, res: Response) {
  try {
    // Solo los de clientes de la organización activa (los programados sin
    // cliente vinculado siguen visibles, mismo criterio que whatsapp_messages).
    const result = await pool.query(
      `SELECT ws.*
       FROM whatsapp_schedules ws
       WHERE ws.client_id IS NULL
          OR ws.client_id IN (SELECT id FROM entities WHERE organizacion_id = $1)
       ORDER BY ws.scheduled_for ASC, ws.created_at DESC`,
      [(req as any).organizacionId],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'No se pudieron cargar los programados' });
  }
}

export async function createSchedule(req: Request, res: Response) {
  const uid = userId(req);
  const userName = uid === 'SYSTEM' ? 'Sistema' : await resolveUserName(uid);
  const { clientId, phone, body, scheduledFor } = req.body || {};
  const normalizedPhone = normalizePhone(phone);

  if (!normalizedPhone) return res.status(400).json({ success: false, error: 'Falta un teléfono válido' });
  if (!trimOrNull(body)) return res.status(400).json({ success: false, error: 'El mensaje es obligatorio' });
  if (!trimOrNull(scheduledFor)) return res.status(400).json({ success: false, error: 'La fecha programada es obligatoria' });

  try {
    const result = await pool.query(
      `INSERT INTO whatsapp_schedules
         (client_id, phone, body, scheduled_for, status, created_by_user_id, created_by_user_name)
       VALUES ($1,$2,$3,$4,'pending',$5,$6)
       RETURNING *`,
      [clientId || null, normalizedPhone, String(body).trim(), scheduledFor, uid, userName],
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'No se pudo programar el mensaje' });
  }
}

export async function verifyWebhook(req: Request, res: Response) {
  const mode = String(req.query['hub.mode'] || '');
  const token = String(req.query['hub.verify_token'] || '');
  const challenge = String(req.query['hub.challenge'] || '');

  // Una sola URL de webhook para todos los despachos: vale el verify token de
  // cualquiera de ellos (o el de respaldo de entorno).
  let valid = Boolean(token) && Boolean(ENV_VERIFY_TOKEN) && token === ENV_VERIFY_TOKEN;
  if (!valid && token) {
    try {
      const r = await pool.query(`SELECT 1 FROM whatsapp_org_settings WHERE verify_token = $1 LIMIT 1`, [token]);
      valid = r.rows.length > 0;
    } catch { /* se rechaza */ }
  }
  if (mode === 'subscribe' && valid) return res.status(200).send(challenge);
  return res.sendStatus(403);
}

export async function receiveWebhook(req: Request, res: Response) {
  try {
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value || {};
        const metadataPhone = normalizePhone(value?.metadata?.display_phone_number || '');
        const webhookOrgId = await resolveOrganizacionByPhoneNumberId(value?.metadata?.phone_number_id);
        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const messages = Array.isArray(value?.messages) ? value.messages : [];
        const statuses = Array.isArray(value?.statuses) ? value.statuses : [];

        for (const status of statuses) {
          const waMessageId = status?.id;
          if (!waMessageId) continue;
          await pool.query(
            `UPDATE whatsapp_messages
             SET status = $1,
                 raw_payload = COALESCE(raw_payload, '{}'::jsonb) || $2::jsonb,
                 updated_at = NOW()
             WHERE wa_message_id = $3`,
            [
              status?.status || 'updated',
              JSON.stringify({ status }),
              waMessageId,
            ],
          );
        }

        for (const message of messages) {
          const fromPhone = normalizePhone(message?.from || '');
          const body =
            message?.text?.body
            || message?.button?.text
            || message?.interactive?.button_reply?.title
            || message?.interactive?.list_reply?.title
            || null;
          // El cliente se busca solo en el despacho dueño del número que recibe el mensaje.
          const client = await resolveClientByPhone(fromPhone, webhookOrgId);
          const contact = contacts.find((item: any) => normalizePhone(item?.wa_id || '') === fromPhone);
          const contactName = contact?.profile?.name || clientLabel(client);

          await pool.query(
            `INSERT INTO whatsapp_messages
               (wa_message_id, client_id, direction, message_type, from_phone, to_phone, contact_name, body, status, raw_payload, organizacion_id, channel)
             VALUES ($1,$2,'inbound',$3,$4,$5,$6,$7,'received',$8,$9,'whatsapp')
             ON CONFLICT (wa_message_id)
             DO UPDATE SET
               client_id = EXCLUDED.client_id,
               contact_name = EXCLUDED.contact_name,
               body = EXCLUDED.body,
               status = EXCLUDED.status,
               raw_payload = EXCLUDED.raw_payload,
               organizacion_id = COALESCE(whatsapp_messages.organizacion_id, EXCLUDED.organizacion_id),
               updated_at = NOW()`,
            [
              message?.id || null,
              client?.id || null,
              message?.type || 'text',
              fromPhone || null,
              metadataPhone || null,
              contactName,
              body,
              JSON.stringify({ message, contact, metadata: value?.metadata || null }),
              webhookOrgId || null,
            ],
          );

          // El push va solo a quien, en la organización del mensaje (la del
          // número de WhatsApp o la del cliente vinculado), puede ver
          // Comunicación externa. Sin organización conocida no se avisa a
          // nadie por push (13/10/2026: antes se mandaba a TODOS los usuarios
          // de TODAS las organizaciones, con el nombre y el texto); el
          // mensaje sigue guardado y se ve en la bandeja de WhatsApp.
          const pushPayload = {
            title: contactName || 'WhatsApp',
            body: body || 'Mensaje recibido',
            url: client?.id ? `/dashboard/whatsapp?clientId=${client.id}&mode=thread` : '/dashboard/whatsapp',
            tag: `whatsapp-${fromPhone}`,
            tipo: 'whatsapp' as const,
          };
          const messageOrgId = webhookOrgId;
          if (messageOrgId) void sendPushToOrgModule(messageOrgId, 'whatsapp', pushPayload);
        }
      }
    }

    res.sendStatus(200);
  } catch (error) {
    console.error('[whatsapp webhook] error:', error);
    res.sendStatus(500);
  }
}
