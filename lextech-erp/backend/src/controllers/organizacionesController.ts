import { Request, Response } from 'express';
import crypto from 'crypto';
import pool from '../config/database';
import { getClerk, resolveUserRole } from './activityController';
import { getFullMatrix, setPermissionOverride, getMemberMatrix, setMemberPermissionOverride, clearMemberPermissionOverrides, MODULOS, Modulo, NivelAcceso, OrgRol } from '../config/permissions';
import { exchangeGoogleDriveCode as exchangeGoogleDriveCodeToken } from '../utils/googleDrive';
import { exchangeDropboxCode as exchangeDropboxCodeToken } from '../utils/dropboxAuth';
import { encryptPassword } from '../utils/emailCrypto';
import { saveMiscUpload, deleteMiscUpload } from '../utils/miscUploads';
import { TIPOS_DE_SERIE, normalizarConfigTipos } from '../services/tiposExpediente';

const pgErr = (e: any) =>
  `${e?.message || String(e)}${e?.detail ? ' | detail: ' + e.detail : ''}${e?.code ? ' | code: ' + e.code : ''}`;

export type { OrgRol };

export interface OrgMembership {
  organizacionId: string;
  organizacionNombre: string;
  organizacionLogoUrl: string | null;
  rol: OrgRol;
}

const _membershipsCache = new Map<string, { memberships: OrgMembership[]; exp: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function invalidateUserCache(userId: string) {
  _membershipsCache.delete(userId);
}

async function fetchMemberships(userId: string): Promise<OrgMembership[]> {
  const { rows } = await pool.query(
    `SELECT m.organizacion_id, o.nombre, o.logo_url, m.rol
       FROM organizacion_miembros m
       JOIN organizaciones o ON o.id = m.organizacion_id
      WHERE m.user_id = $1
      ORDER BY m.created_at ASC`,
    [userId]
  );
  return rows.map((r) => ({
    organizacionId: r.organizacion_id,
    organizacionNombre: r.nombre,
    organizacionLogoUrl: r.logo_url || null,
    rol: r.rol as OrgRol,
  }));
}

// Un usuario nuevo NO entra en ninguna organización por su cuenta: antes se
// le metía en la primera de la BD y veía los datos de ese despacho. Ahora se
// queda sin organización (ver exigirOrganizacion en middleware/resolveOrg.ts)
// hasta que un propietario/admin lo añade o crea su propio despacho.
export async function resolveUserOrgMemberships(userId: string): Promise<OrgMembership[]> {
  const hit = _membershipsCache.get(userId);
  if (hit && hit.exp > Date.now()) return hit.memberships;

  const memberships = await fetchMemberships(userId);
  // Sin organización no se guarda en caché: en cuanto lo añadan, entra.
  if (memberships.length) _membershipsCache.set(userId, { memberships, exp: Date.now() + CACHE_TTL_MS });
  return memberships;
}

function ok(res: Response, data: any) {
  return res.json({ success: true, data });
}
function err(res: Response, message: string, status = 500) {
  return res.status(status).json({ success: false, error: message });
}

function nullIfEmpty(v: any): string | null {
  const s = String(v ?? '').trim();
  return s ? s : null;
}

function requireOrgContext(req: Request, res: Response): { organizacionId: string; organizacionRol: OrgRol } | null {
  const organizacionId = (req as any).organizacionId;
  const organizacionRol = (req as any).organizacionRol;
  if (!organizacionId) {
    err(res, 'No se pudo determinar la organización activa.', 400);
    return null;
  }
  return { organizacionId, organizacionRol };
}

// GET /api/organizacion — organización activa (con sus datos de personalización) + todas las del usuario
export async function getMyOrganizacion(req: Request, res: Response) {
  try {
    // Sin organización: el frontend muestra la pantalla de "aún no perteneces a ningún despacho".
    if ((req as any).sinOrganizacion) {
      return ok(res, { organizacion: null, rol: null, permisos: null, organizaciones: [], sinOrganizacion: true });
    }
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    const userId = (req as any).auth?.userId;
    const memberships = await resolveUserOrgMemberships(userId);
    const activa = memberships.find((m) => m.organizacionId === ctx.organizacionId) || memberships[0];

    // Los datos fiscales/legales (NIF, dirección, texto de facturas) solo
    // los puede VER (no solo editar) el propietario o un administrador --
    // un miembro normal no debe poder consultarlos ni por API directa.
    const canSeeCredenciales = activa?.rol === 'propietario' || activa?.rol === 'admin';

    let organizacion = null;
    if (activa) {
      const { rows } = await pool.query(
        `SELECT id, nombre, nif_cif, direccion_fiscal, logo_url, texto_legal_facturas, telefono, email_contacto, web,
                client_welcome_email_subject, client_welcome_email_body, client_welcome_email_signature,
                google_drive_refresh_token_enc, google_drive_email,
                google_drive_last_error, google_drive_last_error_at,
                dropbox_refresh_token_enc, dropbox_email,
                document_storage_mode, document_storage_default_provider
         FROM organizaciones WHERE id = $1`,
        [activa.organizacionId]
      );
      const org = rows[0];
      organizacion = org ? {
        id: org.id,
        nombre: org.nombre,
        logoUrl: org.logo_url,
        nifCif: canSeeCredenciales ? org.nif_cif : null,
        direccionFiscal: canSeeCredenciales ? org.direccion_fiscal : null,
        telefono: canSeeCredenciales ? org.telefono : null,
        emailContacto: canSeeCredenciales ? org.email_contacto : null,
        web: canSeeCredenciales ? org.web : null,
        textoLegalFacturas: canSeeCredenciales ? org.texto_legal_facturas : null,
        clientWelcomeEmailSubject: canSeeCredenciales ? org.client_welcome_email_subject : null,
        clientWelcomeEmailBody: canSeeCredenciales ? org.client_welcome_email_body : null,
        clientWelcomeEmailSignature: canSeeCredenciales ? org.client_welcome_email_signature : null,
        googleDriveConnected: Boolean(org.google_drive_refresh_token_enc),
        googleDriveEmail: canSeeCredenciales ? org.google_drive_email : null,
        // Error reciente (ultimos 10 min) con Drive vinculado -- la barra superior lo marca con una X.
        googleDriveHasError: Boolean(org.google_drive_refresh_token_enc && org.google_drive_last_error
          && org.google_drive_last_error_at && Date.now() - new Date(org.google_drive_last_error_at).getTime() < 10 * 60 * 1000),
        googleDriveErrorMessage: canSeeCredenciales && org.google_drive_refresh_token_enc && org.google_drive_last_error ? org.google_drive_last_error : null,
        dropboxConnected: Boolean(org.dropbox_refresh_token_enc),
        dropboxEmail: canSeeCredenciales ? org.dropbox_email : null,
        documentStorageMode: org.document_storage_mode || 'auto',
        documentStorageDefaultProvider: org.document_storage_default_provider || 'drive',
      } : { id: activa.organizacionId, nombre: activa.organizacionNombre };
    }

    const permisos = activa ? (await getMemberMatrix(activa.organizacionId, userId, activa.rol)).matriz : null;

    return ok(res, {
      organizacion,
      rol: activa?.rol || null,
      permisos,
      organizaciones: memberships.map((m) => ({ id: m.organizacionId, nombre: m.organizacionNombre, logoUrl: m.organizacionLogoUrl, rol: m.rol })),
    });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion — editar nombre + datos de personalización (propietario/admin)
export async function updateMyOrganizacion(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden editar la organización.', 403);
    }
    const nombre = String(req.body?.nombre || '').trim();
    if (!nombre) return err(res, 'El nombre de la organización no puede estar vacío.', 400);
    const nifCif = nullIfEmpty(req.body?.nifCif);
    const direccionFiscal = nullIfEmpty(req.body?.direccionFiscal);
    const textoLegalFacturas = nullIfEmpty(req.body?.textoLegalFacturas);
    // Contacto del despacho: si no se manda (versiones antiguas del frontend), se deja como estaba.
    const contacto = (k: string) => (k in (req.body || {}) ? nullIfEmpty(req.body[k]) : undefined);
    // El correo de bienvenida se edita en Ajustes → Automatizaciones (12/11/2026):
    // Mi Despacho ya no lo manda, y entonces no se toca.
    const clientWelcomeEmailSubject = contacto('clientWelcomeEmailSubject');
    const clientWelcomeEmailBody = contacto('clientWelcomeEmailBody');
    const clientWelcomeEmailSignature = contacto('clientWelcomeEmailSignature');
    const telefono = contacto('telefono'), emailContacto = contacto('emailContacto'), web = contacto('web');

    await pool.query(
      `UPDATE organizaciones
         SET nombre = $1, nif_cif = $2, direccion_fiscal = $3, texto_legal_facturas = $4,
             client_welcome_email_subject = CASE WHEN $15::boolean THEN $5 ELSE client_welcome_email_subject END,
             client_welcome_email_body = CASE WHEN $16::boolean THEN $6 ELSE client_welcome_email_body END,
             client_welcome_email_signature = CASE WHEN $17::boolean THEN $7 ELSE client_welcome_email_signature END,
             telefono = CASE WHEN $9::boolean THEN $10 ELSE telefono END,
             email_contacto = CASE WHEN $11::boolean THEN $12 ELSE email_contacto END,
             web = CASE WHEN $13::boolean THEN $14 ELSE web END,
             updated_at = NOW()
       WHERE id = $8`,
      [nombre, nifCif, direccionFiscal, textoLegalFacturas, clientWelcomeEmailSubject ?? null, clientWelcomeEmailBody ?? null, clientWelcomeEmailSignature ?? null, ctx.organizacionId,
        telefono !== undefined, telefono ?? null, emailContacto !== undefined, emailContacto ?? null, web !== undefined, web ?? null,
        clientWelcomeEmailSubject !== undefined, clientWelcomeEmailBody !== undefined, clientWelcomeEmailSignature !== undefined]
    );
    const userId = (req as any).auth?.userId;
    invalidateUserCache(userId);
    return ok(res, { id: ctx.organizacionId, nombre, nifCif, direccionFiscal, textoLegalFacturas, clientWelcomeEmailSubject, clientWelcomeEmailBody, clientWelcomeEmailSignature });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion/document-storage-settings -- a qué nube van los
// documentos nuevos de expedientes: 'auto' usa siempre document_storage_
// default_provider (si está conectada, si no la que sí lo esté); 'ask' hace
// que el frontend le pregunte al usuario en cada subida (Drive/Dropbox/
// OneDrive -- ver uploadFiles en filesController.ts).
export async function updateDocumentStorageSettings(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar este ajuste.', 403);
    }
    const mode = String(req.body?.mode || '');
    const defaultProvider = String(req.body?.defaultProvider || '');
    if (mode !== 'auto' && mode !== 'ask') return err(res, 'Modo no válido.', 400);
    if (defaultProvider !== 'drive' && defaultProvider !== 'dropbox') return err(res, 'Nube por defecto no válida.', 400);

    await pool.query(
      `UPDATE organizaciones SET document_storage_mode = $1, document_storage_default_provider = $2, updated_at = NOW() WHERE id = $3`,
      [mode, defaultProvider, ctx.organizacionId],
    );
    return ok(res, { mode, defaultProvider });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/drive/exchange-code — conecta Google Drive para la
// organización activa (propietario/admin). Canjea el "code" de
// initCodeClient (scope drive.file, access_type=offline) por access+refresh
// token, y los guarda en la organización -- el mismo Client ID/Secret que ya
// se usa para Gmail, solo cambia el scope pedido.
export async function exchangeGoogleDriveCode(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden conectar Google Drive.', 403);
    }
    const code = String(req.body?.code || '');
    if (!code) return err(res, 'Falta el código de autorización de Google', 400);

    const tokenData = await exchangeGoogleDriveCodeToken(code);

    // "about" identifica la cuenta de Google conectada (solo para mostrarla
    // en Configuración), sin necesitar ningún scope extra de perfil.
    const aboutRes = await fetch('https://www.googleapis.com/drive/v3/about?fields=user', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const about: any = await aboutRes.json().catch(() => ({}));
    const email = about?.user?.emailAddress || null;

    if (!tokenData.refresh_token) {
      return err(res, 'Google no ha devuelto permiso de renovación. Desconecta el acceso de esta app en tu cuenta de Google (myaccount.google.com/permissions) y vuelve a intentarlo.', 400);
    }

    // Si se vincula OTRA cuenta de Google distinta de la anterior, las carpetas
    // recordadas (despacho / Expedientes / cada expediente) y el cursor de
    // cambios pertenecen a la cuenta vieja y no existen para la nueva (scope
    // drive.file): hay que olvidarlos para que se creen de nuevo en la nueva.
    const prev = await pool.query(`SELECT google_drive_email FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    const prevEmail = prev.rows[0]?.google_drive_email || null;
    if (prevEmail && email && prevEmail.toLowerCase() !== String(email).toLowerCase()) {
      await pool.query(
        `UPDATE organizaciones SET google_drive_root_folder_id = NULL, google_drive_expedientes_folder_id = NULL, google_drive_changes_page_token = NULL WHERE id = $1`,
        [ctx.organizacionId],
      );
      await pool.query(`UPDATE expedientes SET google_drive_folder_id = NULL WHERE organizacion_id = $1`, [ctx.organizacionId]);
    }

    const tokenExpiry = new Date(Date.now() + (tokenData.expires_in || 3600) * 1000);
    await pool.query(
      `UPDATE organizaciones
         SET google_drive_access_token_enc = $1,
             google_drive_refresh_token_enc = $2,
             google_drive_token_expiry = $3,
             google_drive_email = $4,
             google_drive_scopes = $6,
             updated_at = NOW()
       WHERE id = $5`,
      [encryptPassword(tokenData.access_token), encryptPassword(tokenData.refresh_token), tokenExpiry, email, ctx.organizacionId, (tokenData as any).scope || null],
    );
    return ok(res, { connected: true, email });
  } catch (e: any) {
    return err(res, e.message || 'No se pudo conectar Google Drive');
  }
}

// DELETE /api/organizacion/drive — desconecta Google Drive (propietario/admin).
// Los documentos ya subidos a Drive se quedan donde están -- esto solo
// olvida las credenciales, no borra nada.
export async function disconnectGoogleDrive(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden desconectar Google Drive.', 403);
    }
    await pool.query(
      `UPDATE organizaciones
         SET google_drive_access_token_enc = NULL,
             google_drive_refresh_token_enc = NULL,
             google_drive_token_expiry = NULL,
             google_drive_email = NULL,
             updated_at = NOW()
       WHERE id = $1`,
      [ctx.organizacionId],
    );
    return ok(res, { connected: false });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/dropbox/exchange-code -- vincula Dropbox (fase 1,
// solo la conexión; todavía no se usa para guardar documentos). A diferencia
// de Google, aquí no hay SDK de popup: el frontend hace su propio flujo de
// redirect_uri (ver lib/dropboxConnect.ts) y nos manda el código + el
// redirect_uri exacto que usó, porque Dropbox exige que coincida al pedir el
// token.
export async function exchangeDropboxCode(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden conectar Dropbox.', 403);
    }
    const code = String(req.body?.code || '');
    const redirectUri = String(req.body?.redirectUri || '');
    if (!code || !redirectUri) return err(res, 'Falta el código de autorización o el redirect_uri', 400);

    const tokenData = await exchangeDropboxCodeToken(code, redirectUri);

    if (!tokenData.refresh_token) {
      return err(res, 'Dropbox no ha devuelto permiso de renovación. Desconecta el acceso de esta app en dropbox.com/account/connected_apps y vuelve a intentarlo.', 400);
    }

    // Identifica la cuenta conectada (solo para mostrarla en Configuración).
    let email: string | null = null;
    try {
      const accountRes = await fetch('https://api.dropboxapi.com/2/users/get_current_account', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const account: any = await accountRes.json().catch(() => ({}));
      email = account?.email || null;
    } catch { /* no bloquea la conexión si falla solo esto */ }

    const tokenExpiry = new Date(Date.now() + (tokenData.expires_in || 14400) * 1000);
    await pool.query(
      `UPDATE organizaciones
         SET dropbox_access_token_enc = $1,
             dropbox_refresh_token_enc = $2,
             dropbox_token_expiry = $3,
             dropbox_email = $4,
             dropbox_account_id = $5,
             updated_at = NOW()
       WHERE id = $6`,
      [encryptPassword(tokenData.access_token), encryptPassword(tokenData.refresh_token), tokenExpiry, email, tokenData.account_id || null, ctx.organizacionId],
    );
    return ok(res, { connected: true, email });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// DELETE /api/organizacion/dropbox -- desconecta Dropbox (propietario/admin).
export async function disconnectDropbox(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden desconectar Dropbox.', 403);
    }
    await pool.query(
      `UPDATE organizaciones
         SET dropbox_access_token_enc = NULL,
             dropbox_refresh_token_enc = NULL,
             dropbox_token_expiry = NULL,
             dropbox_email = NULL,
             dropbox_account_id = NULL,
             updated_at = NOW()
       WHERE id = $1`,
      [ctx.organizacionId],
    );
    return ok(res, { connected: false });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion — crear una organización nueva (el creador es propietario).
// Acepta ya de entrada los mismos datos de personalización que la edición
// (salvo el logo, que necesita que la organización exista primero para
// poder asociarle un fichero).
// ── Códigos para unirse a un despacho ──────────────────────────────────────
// Sin letras que se confundan (O/0, I/1/L). 8 caracteres de 31 posibles: ~8,5·10^11
// combinaciones, y cada usuario solo puede fallar CODIGO_MAX_FALLOS veces cada 10 min.
const CODIGO_ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODIGO_VIGENCIA_MIN = 10;
const CODIGO_MAX_FALLOS = 10;
const _fallosCodigo = new Map<string, { n: number; hasta: number }>();

const normalizarCodigo = (c: string) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const hashCodigo = (c: string) => crypto.createHash('sha256').update(normalizarCodigo(c)).digest('hex');

// POST /api/organizacion/codigos — genera un código de un solo uso (propietario/admin)
export async function crearCodigoUnion(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden generar códigos.', 403);
    }
    const userId = (req as any).auth?.userId;
    const codigo = Array.from({ length: 8 }, () => CODIGO_ALFABETO[crypto.randomInt(CODIGO_ALFABETO.length)]).join('');
    const expiraAt = new Date(Date.now() + CODIGO_VIGENCIA_MIN * 60 * 1000);
    await pool.query(`DELETE FROM organizacion_codigos WHERE expira_at < NOW() - INTERVAL '1 day'`);
    await pool.query(
      `INSERT INTO organizacion_codigos (organizacion_id, codigo_hash, creado_por, expira_at) VALUES ($1, $2, $3, $4)`,
      [ctx.organizacionId, hashCodigo(codigo), userId, expiraAt],
    );
    return ok(res, { codigo: `${codigo.slice(0, 4)}-${codigo.slice(4)}`, expiraAt: expiraAt.toISOString() });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/unirse { codigo } — entra como miembro en el despacho del código
export async function unirseConCodigo(req: Request, res: Response) {
  try {
    const userId = (req as any).auth?.userId;
    if (!userId) return err(res, 'No autenticado', 401);
    const f = _fallosCodigo.get(userId);
    if (f && f.hasta > Date.now() && f.n >= CODIGO_MAX_FALLOS) {
      return err(res, 'Demasiados intentos. Espera unos minutos y pide un código nuevo.', 429);
    }
    const codigo = normalizarCodigo(req.body?.codigo);
    if (codigo.length !== 8) return err(res, 'El código tiene 8 caracteres.', 400);

    // Se marca como usado en la misma sentencia: dos personas no pueden gastar el mismo código.
    const { rows } = await pool.query(
      `UPDATE organizacion_codigos SET usado_por = $2, usado_at = NOW()
        WHERE codigo_hash = $1 AND usado_por IS NULL AND expira_at > NOW()
        RETURNING organizacion_id`,
      [hashCodigo(codigo), userId],
    );
    if (!rows.length) {
      const prev = f && f.hasta > Date.now() ? f : { n: 0, hasta: Date.now() + CODIGO_VIGENCIA_MIN * 60 * 1000 };
      _fallosCodigo.set(userId, { n: prev.n + 1, hasta: prev.hasta });
      return err(res, 'Código no válido o caducado. Pide uno nuevo a tu despacho.', 400);
    }
    _fallosCodigo.delete(userId);
    const organizacionId = rows[0].organizacion_id;
    await pool.query(
      `INSERT INTO organizacion_miembros (organizacion_id, user_id, rol) VALUES ($1, $2, 'miembro')
       ON CONFLICT (organizacion_id, user_id) DO NOTHING`,
      [organizacionId, userId],
    );
    invalidateUserCache(userId);
    const { rows: org } = await pool.query(`SELECT nombre FROM organizaciones WHERE id = $1`, [organizacionId]);
    return ok(res, { organizacionId, nombre: org[0]?.nombre || null });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

export async function createOrganizacion(req: Request, res: Response) {
  try {
    const userId = (req as any).auth?.userId;
    if (!userId) return err(res, 'No autenticado', 401);
    const nombre = String(req.body?.nombre || '').trim();
    if (!nombre) return err(res, 'El nombre de la organización no puede estar vacío.', 400);
    const nifCif = nullIfEmpty(req.body?.nifCif);
    const direccionFiscal = nullIfEmpty(req.body?.direccionFiscal);
    const textoLegalFacturas = nullIfEmpty(req.body?.textoLegalFacturas);

    const { rows } = await pool.query(
      `INSERT INTO organizaciones (nombre, nif_cif, direccion_fiscal, texto_legal_facturas)
       VALUES ($1, $2, $3, $4)
       RETURNING id, nombre, nif_cif, direccion_fiscal, texto_legal_facturas`,
      [nombre, nifCif, direccionFiscal, textoLegalFacturas]
    );
    const org = rows[0];
    await pool.query(
      `INSERT INTO organizacion_miembros (organizacion_id, user_id, rol) VALUES ($1, $2, 'propietario')`,
      [org.id, userId]
    );
    invalidateUserCache(userId);
    return ok(res, {
      id: org.id, nombre: org.nombre, rol: 'propietario',
      nifCif: org.nif_cif, direccionFiscal: org.direccion_fiscal, textoLegalFacturas: org.texto_legal_facturas,
    });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/logo — subir/reemplazar el logotipo (propietario/admin)
export async function uploadOrganizacionLogo(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar el logotipo.', 403);
    }
    const file = (req as any).file;
    if (!file) return err(res, 'No se recibió ninguna imagen.', 400);

    const { rows } = await pool.query(`SELECT logo_url FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    const previousUrl = rows[0]?.logo_url as string | undefined;

    const filename = await saveMiscUpload(file, 'org_logo');
    const logoUrl = `/uploads/org-logos/${filename}`;
    await pool.query(
      `UPDATE organizaciones SET logo_url = $1, updated_at = NOW() WHERE id = $2`,
      [logoUrl, ctx.organizacionId]
    );

    // Borrar el logo anterior para no acumular blobs huérfanos
    if (previousUrl && previousUrl.startsWith('/uploads/org-logos/')) {
      await deleteMiscUpload(previousUrl.split('/').pop()!);
    }

    return ok(res, { logoUrl });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// DELETE /api/organizacion/logo — quita el logotipo actual (propietario/admin);
// vuelve a mostrarse el icono por defecto en el resto de la app.
export async function deleteOrganizacionLogo(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar el logotipo.', 403);
    }

    const { rows } = await pool.query(`SELECT logo_url FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    const previousUrl = rows[0]?.logo_url as string | undefined;

    await pool.query(
      `UPDATE organizaciones SET logo_url = NULL, updated_at = NOW() WHERE id = $1`,
      [ctx.organizacionId]
    );

    if (previousUrl && previousUrl.startsWith('/uploads/org-logos/')) {
      await deleteMiscUpload(previousUrl.split('/').pop()!);
    }

    return ok(res, { logoUrl: null });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// GET /api/organizacion/miembros
export async function getOrganizacionMiembros(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    const { rows } = await pool.query(
      `SELECT id, user_id, rol, created_at FROM organizacion_miembros
        WHERE organizacion_id = $1 ORDER BY created_at ASC`,
      [ctx.organizacionId]
    );

    const clerk = getClerk();
    const miembros = await Promise.all(rows.map(async (m) => {
      let nombre = m.user_id;
      let email: string | null = null;
      try {
        const user = await clerk.users.getUser(m.user_id);
        nombre = [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.emailAddresses?.[0]?.emailAddress || m.user_id;
        email = user.emailAddresses?.[0]?.emailAddress || null;
      } catch { /* usuario borrado en Clerk u otro fallo puntual */ }
      return { id: m.id, userId: m.user_id, nombre, email, rol: m.rol, createdAt: m.created_at };
    }));

    return ok(res, miembros);
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/miembros — añadir por email de Clerk (propietario/admin)
export async function addOrganizacionMiembro(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden añadir miembros.', 403);
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    // "propietario" no se puede dar de alta así -- solo hay uno por
    // organización, y se cede con una transferencia deliberada (ver
    // transferirPropiedad), nunca añadiendo a alguien nuevo directamente con
    // ese rol.
    const rol: OrgRol = ['admin', 'soporte'].includes(req.body?.rol) ? req.body.rol : 'miembro';
    if (!email) return err(res, 'Indica un email.', 400);

    const clerk = getClerk();
    const { data: users } = await clerk.users.getUserList({ emailAddress: [email] });
    if (!users || users.length === 0) {
      return err(res, 'No existe ningún usuario con ese email. Debe haber iniciado sesión al menos una vez en Dominica antes de poder añadirlo.', 404);
    }
    const targetUserId = users[0].id;

    const { rows } = await pool.query(
      `INSERT INTO organizacion_miembros (organizacion_id, user_id, rol)
       VALUES ($1, $2, $3)
       ON CONFLICT (organizacion_id, user_id) DO UPDATE SET rol = EXCLUDED.rol
       RETURNING id, user_id, rol`,
      [ctx.organizacionId, targetUserId, rol]
    );
    invalidateUserCache(targetUserId);
    return ok(res, { id: rows[0].id, userId: rows[0].user_id, rol: rows[0].rol, email });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PATCH /api/organizacion/miembros/:id — cambiar rol (solo propietario).
// "propietario" queda fuera de este endpoint por completo -- ni se puede
// ascender a alguien a propietario aquí, ni degradar al propietario actual:
// eso pasa siempre por transferirPropiedad, que hace las dos cosas a la vez
// dentro de una transacción (nunca hay un instante con dos propietarios ni
// con cero).
export async function updateOrganizacionMiembroRol(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario') {
      return err(res, 'Solo el propietario puede cambiar roles.', 403);
    }
    const rol: OrgRol = req.body?.rol;
    if (!['admin', 'miembro', 'soporte'].includes(rol)) {
      return err(res, 'Rol inválido. Para ceder la propiedad, usa "Transferir propiedad".', 400);
    }

    const { rows: current } = await pool.query(
      `SELECT rol FROM organizacion_miembros WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, ctx.organizacionId]
    );
    if (current.length === 0) return err(res, 'Miembro no encontrado.', 404);
    if (current[0].rol === 'propietario') {
      return err(res, 'Para dejar de ser propietario, transfiere antes la propiedad a otro miembro.', 400);
    }

    const { rows } = await pool.query(
      `UPDATE organizacion_miembros SET rol = $1
        WHERE id = $2 AND organizacion_id = $3
        RETURNING id, user_id, rol`,
      [rol, req.params.id, ctx.organizacionId]
    );
    invalidateUserCache(rows[0].user_id);
    return ok(res, { id: rows[0].id, userId: rows[0].user_id, rol: rows[0].rol });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// POST /api/organizacion/transferir-propiedad — cede la propiedad de la
// organización a otro miembro (solo el propietario actual puede hacerlo, y
// solo escribiendo el nombre exacto de la organización, igual que al
// eliminarla -- es la acción más importante que existe en Gestión de
// Usuarios, no un valor más de un desplegable). El propietario saliente
// pasa a admin: nunca se queda a mitad de camino sin acceso.
export async function transferirPropiedad(req: Request, res: Response) {
  const ctx = requireOrgContext(req, res);
  if (!ctx) return;
  if (ctx.organizacionRol !== 'propietario') {
    return err(res, 'Solo el propietario puede transferir la propiedad.', 403);
  }

  const client = await pool.connect();
  try {
    const { rows: orgRows } = await client.query(`SELECT nombre FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    if (!orgRows.length) return err(res, 'Organización no encontrada.', 404);
    const nombreReal = String(orgRows[0].nombre || '').trim();
    const confirmNombre = String(req.body?.confirmNombre || '').trim();
    if (confirmNombre !== nombreReal) {
      return err(res, 'El nombre escrito no coincide con el de la organización.', 400);
    }

    const toMemberId = req.body?.toMemberId;
    const currentUserId = (req as any).auth?.userId;
    const { rows: targetRows } = await client.query(
      `SELECT id, user_id, rol FROM organizacion_miembros WHERE id = $1 AND organizacion_id = $2`,
      [toMemberId, ctx.organizacionId]
    );
    if (!targetRows.length) return err(res, 'Miembro no encontrado.', 404);
    const target = targetRows[0];
    if (target.user_id === currentUserId) return err(res, 'Ya eres el propietario.', 400);

    await client.query('BEGIN');
    try {
      await client.query(
        `UPDATE organizacion_miembros SET rol = 'admin' WHERE organizacion_id = $1 AND user_id = $2`,
        [ctx.organizacionId, currentUserId]
      );
      await client.query(
        `UPDATE organizacion_miembros SET rol = 'propietario' WHERE id = $1`,
        [target.id]
      );
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    }

    invalidateUserCache(currentUserId);
    invalidateUserCache(target.user_id);
    return ok(res, { newOwnerId: target.id });
  } catch (e: any) {
    return err(res, pgErr(e));
  } finally {
    client.release();
  }
}

// DELETE /api/organizacion/miembros/:id — quitar miembro. Propietario puede
// quitar a cualquiera; admin solo puede quitar a miembro/soporte -- no a
// otro admin ni al propietario (antes un admin podía quitar a cualquiera,
// incluido otro admin o, si había más de uno, al propio propietario).
export async function removeOrganizacionMiembro(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden quitar miembros.', 403);
    }

    const { rows: target } = await pool.query(
      `SELECT user_id, rol FROM organizacion_miembros WHERE id = $1 AND organizacion_id = $2`,
      [req.params.id, ctx.organizacionId]
    );
    if (target.length === 0) return err(res, 'Miembro no encontrado.', 404);

    if (ctx.organizacionRol === 'admin' && (target[0].rol === 'propietario' || target[0].rol === 'admin')) {
      return err(res, 'Solo el propietario puede quitar a otro administrador o al propietario.', 403);
    }

    if (target[0].rol === 'propietario') {
      const { rows: otherOwners } = await pool.query(
        `SELECT 1 FROM organizacion_miembros WHERE organizacion_id = $1 AND rol = 'propietario' AND id <> $2`,
        [ctx.organizacionId, req.params.id]
      );
      if (otherOwners.length === 0) {
        return err(res, 'No puedes quitar al único propietario de la organización.', 400);
      }
    }

    await pool.query(`DELETE FROM organizacion_miembros WHERE id = $1`, [req.params.id]);
    invalidateUserCache(target[0].user_id);
    return ok(res, { removed: true });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// GET /api/organizacion/impacto-borrado — cuenta lo que se perdería al
// borrar la organización activa, para mostrar advertencias reales (no
// genéricas) antes de dejar confirmar el borrado.
export async function getOrganizacionDeletionImpact(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario') {
      return err(res, 'Solo el propietario puede eliminar la organización.', 403);
    }

    const [clientes, expedientes, miembros, totalOrgs] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS n FROM entities WHERE organizacion_id = $1`, [ctx.organizacionId]),
      pool.query(`SELECT COUNT(*)::int AS n FROM expedientes WHERE organizacion_id = $1`, [ctx.organizacionId]),
      pool.query(`SELECT COUNT(*)::int AS n FROM organizacion_miembros WHERE organizacion_id = $1 AND user_id <> $2`, [ctx.organizacionId, (req as any).auth?.userId]),
      pool.query(`SELECT COUNT(*)::int AS n FROM organizaciones`),
    ]);

    return ok(res, {
      clientes: clientes.rows[0].n,
      expedientes: expedientes.rows[0].n,
      otrosMiembros: miembros.rows[0].n,
      esLaUnica: totalOrgs.rows[0].n <= 1,
    });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// DELETE /api/organizacion — elimina la organización activa por completo:
// clientes, expedientes, lotes de importación y miembros. Solo el
// propietario, y solo si escribe el nombre exacto de la organización --
// no hay forma de deshacerlo.
export async function deleteOrganizacionActiva(req: Request, res: Response) {
  const ctx = requireOrgContext(req, res);
  if (!ctx) return;
  if (ctx.organizacionRol !== 'propietario') {
    return err(res, 'Solo el propietario puede eliminar la organización.', 403);
  }

  const client = await pool.connect();
  try {
    const { rows: orgRows } = await client.query(`SELECT nombre FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    if (!orgRows.length) return err(res, 'Organización no encontrada.', 404);
    const nombreReal = String(orgRows[0].nombre || '').trim();

    const confirmNombre = String(req.body?.confirmNombre || '').trim();
    if (!confirmNombre || confirmNombre !== nombreReal) {
      return err(res, 'El nombre no coincide. Escribe el nombre exacto de la organización para confirmar.', 400);
    }

    const { rows: totalOrgs } = await client.query(`SELECT COUNT(*)::int AS n FROM organizaciones`);
    if (totalOrgs[0].n <= 1) {
      return err(res, 'No puedes eliminar la única organización del sistema.', 400);
    }

    const { rows: memberRows } = await client.query(
      `SELECT user_id FROM organizacion_miembros WHERE organizacion_id = $1`,
      [ctx.organizacionId]
    );
    // client_invite_links se crea de forma perezosa (ver clientInviteController.ts) --
    // puede que todavía no exista, o que exista pero sin organizacion_id si nadie
    // ha usado "Alta con enlace" desde que se añadió esa columna (ensureTable()
    // solo la añade cuando alguien llama a esas rutas). Comprobar solo la tabla
    // no basta: hay que asegurar también la columna antes de filtrar por ella.
    const { rows: inviteTableRows } = await client.query(`SELECT to_regclass('client_invite_links') AS reg`);
    const hasInviteTable = Boolean(inviteTableRows[0]?.reg);
    if (hasInviteTable) {
      try {
        await client.query(`ALTER TABLE client_invite_links ADD COLUMN IF NOT EXISTS organizacion_id UUID REFERENCES organizaciones(id);`);
      } catch (_e: any) {}
    }

    await client.query('BEGIN');
    try {
      await client.query(`DELETE FROM entities WHERE organizacion_id = $1`, [ctx.organizacionId]);
      await client.query(`DELETE FROM expedientes WHERE organizacion_id = $1`, [ctx.organizacionId]);
      await client.query(`DELETE FROM entity_import_batches WHERE organizacion_id = $1`, [ctx.organizacionId]);
      await client.query(`DELETE FROM expediente_import_batches WHERE organizacion_id = $1`, [ctx.organizacionId]);
      if (hasInviteTable) {
        await client.query(`DELETE FROM client_invite_links WHERE organizacion_id = $1`, [ctx.organizacionId]);
      }
      // organizacion_miembros cae en cascada al borrar la organización (FK ON DELETE CASCADE)
      await client.query(`DELETE FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
      await client.query('COMMIT');
    } catch (txErr) {
      await client.query('ROLLBACK');
      throw txErr;
    }

    for (const m of memberRows) invalidateUserCache(m.user_id);

    return ok(res, { deleted: true });
  } catch (e: any) {
    return err(res, pgErr(e));
  } finally {
    client.release();
  }
}

// GET /api/organizacion/permisos — matriz completa rol × módulo (propietario/admin)
export async function getPermisosMatrix(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden ver los permisos.', 403);
    }
    const matriz = await getFullMatrix(ctx.organizacionId);
    return ok(res, { modulos: MODULOS, matriz });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion/permisos — cambia una celda (rol, módulo) de la matriz (solo propietario)
export async function updatePermiso(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario') {
      return err(res, 'Solo el propietario puede cambiar los permisos.', 403);
    }
    const rol: OrgRol = req.body?.rol;
    const modulo: Modulo = req.body?.modulo;
    const nivel: NivelAcceso = req.body?.nivel;
    if (rol === 'propietario') return err(res, 'El propietario siempre tiene acceso completo.', 400);
    if (!['admin', 'miembro', 'soporte'].includes(rol)) return err(res, 'Rol inválido.', 400);
    if (!MODULOS.some((m) => m.id === modulo)) return err(res, 'Módulo inválido.', 400);
    if (!['ninguno', 'lectura', 'edicion'].includes(nivel)) return err(res, 'Nivel inválido.', 400);

    await setPermissionOverride(ctx.organizacionId, rol, modulo, nivel);
    return ok(res, { rol, modulo, nivel });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// Busca el user_id/rol de un miembro por el id de su fila en
// organizacion_miembros (mismo :id que usa updateOrganizacionMiembroRol),
// compartido por los tres endpoints de permisos individuales de abajo.
async function findMiembroById(organizacionId: string, miembroId: string) {
  const { rows } = await pool.query(
    `SELECT user_id, rol FROM organizacion_miembros WHERE id = $1 AND organizacion_id = $2`,
    [miembroId, organizacionId],
  );
  return rows[0] as { user_id: string; rol: OrgRol } | undefined;
}

// GET /api/organizacion/miembros/:id/permisos — matriz efectiva de un
// miembro (lo que le da su rol + sus excepciones propias ya aplicadas)
export async function getMemberPermisos(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden ver los permisos.', 403);
    }
    const miembro = await findMiembroById(ctx.organizacionId, req.params.id);
    if (!miembro) return err(res, 'Miembro no encontrado.', 404);
    if (miembro.rol === 'propietario') {
      return err(res, 'El propietario siempre tiene acceso completo; no admite excepciones.', 400);
    }
    const { matriz, personalizados } = await getMemberMatrix(ctx.organizacionId, miembro.user_id, miembro.rol);
    return ok(res, { modulos: MODULOS, rol: miembro.rol, matriz, personalizados });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion/miembros/:id/permisos — cambia una excepción concreta
// de módulo para ESE miembro (solo propietario, igual que la matriz de roles)
export async function updateMemberPermiso(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario') {
      return err(res, 'Solo el propietario puede cambiar los permisos.', 403);
    }
    const modulo: Modulo = req.body?.modulo;
    const nivel: NivelAcceso = req.body?.nivel;
    if (!MODULOS.some((m) => m.id === modulo)) return err(res, 'Módulo inválido.', 400);
    if (!['ninguno', 'lectura', 'edicion'].includes(nivel)) return err(res, 'Nivel inválido.', 400);

    const miembro = await findMiembroById(ctx.organizacionId, req.params.id);
    if (!miembro) return err(res, 'Miembro no encontrado.', 404);
    if (miembro.rol === 'propietario') {
      return err(res, 'El propietario siempre tiene acceso completo; no admite excepciones.', 400);
    }

    await setMemberPermissionOverride(ctx.organizacionId, miembro.user_id, miembro.rol, modulo, nivel);
    invalidateUserCache(miembro.user_id);
    const { matriz, personalizados } = await getMemberMatrix(ctx.organizacionId, miembro.user_id, miembro.rol);
    return ok(res, { modulo, nivel, matriz, personalizados });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// DELETE /api/organizacion/miembros/:id/permisos — quita todas las
// excepciones de ese miembro, vuelve a heredar exactamente lo de su rol
export async function resetMemberPermisos(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario') {
      return err(res, 'Solo el propietario puede cambiar los permisos.', 403);
    }
    const miembro = await findMiembroById(ctx.organizacionId, req.params.id);
    if (!miembro) return err(res, 'Miembro no encontrado.', 404);

    await clearMemberPermissionOverrides(ctx.organizacionId, miembro.user_id);
    invalidateUserCache(miembro.user_id);
    const { matriz } = await getMemberMatrix(ctx.organizacionId, miembro.user_id, miembro.rol);
    return ok(res, { matriz, personalizados: [] });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// ── Escala de honorarios del despacho (Calculadora) ───────────────────
// Tramos acumulativos sobre la cuantía: [{ hasta: number|null, pct }],
// el último con hasta = null ("resto"). Cada despacho guarda la de su Colegio.
type TramoEscala = { hasta: number | null; pct: number };

function limpiarEscala(raw: any): { tramos: TramoEscala[]; minimo: number; nombre: string } | null {
  if (!raw || !Array.isArray(raw.tramos) || !raw.tramos.length || raw.tramos.length > 30) return null;
  const tramos: TramoEscala[] = [];
  let anterior = 0;
  for (let i = 0; i < raw.tramos.length; i++) {
    const t = raw.tramos[i];
    const pct = Number(t?.pct);
    const ultimo = i === raw.tramos.length - 1;
    const hasta = ultimo ? null : Number(t?.hasta);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
    if (!ultimo && (!Number.isFinite(hasta) || (hasta as number) <= anterior)) return null;
    tramos.push({ hasta, pct });
    if (hasta !== null) anterior = hasta;
  }
  const minimo = Math.max(0, Number(raw.minimo) || 0);
  const nombre = String(raw.nombre || '').trim().slice(0, 150);
  return { tramos, minimo, nombre };
}

// GET /api/organizacion/escala-honorarios
export async function getEscalaHonorarios(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    const { rows } = await pool.query(`SELECT escala_honorarios FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    return ok(res, { escala: rows[0]?.escala_honorarios || null, puedeEditar: ctx.organizacionRol === 'propietario' || ctx.organizacionRol === 'admin' });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion/escala-honorarios  { tramos, minimo, nombre }
export async function putEscalaHonorarios(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar la escala de honorarios.', 403);
    }
    const escala = limpiarEscala(req.body);
    if (!escala) return err(res, 'La escala no es válida: cada tramo necesita un límite mayor que el anterior y un porcentaje entre 0 y 100.', 400);
    await pool.query(`UPDATE organizaciones SET escala_honorarios = $2 WHERE id = $1`, [ctx.organizacionId, JSON.stringify(escala)]);
    return ok(res, { escala });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// ── Tipos de expediente del despacho (23/12/2026) ──────────────────────────
// GET /api/organizacion/tipos-expediente → { deSerie, ocultos, propios, version, puedeEditar }
export async function getTiposExpediente(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    const { rows } = await pool.query(`SELECT tipos_expediente_config FROM organizaciones WHERE id = $1`, [ctx.organizacionId]);
    const raw = rows[0]?.tipos_expediente_config || {};
    return ok(res, {
      deSerie: TIPOS_DE_SERIE, ...normalizarConfigTipos(raw), version: raw.version || null,
      puedeEditar: ctx.organizacionRol === 'propietario' || ctx.organizacionRol === 'admin',
    });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

// PUT /api/organizacion/tipos-expediente  { ocultos, propios, version }
// version = la que se leyó: si otra persona lo ha cambiado entretanto, 409.
export async function putTiposExpediente(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar los tipos de expediente.', 403);
    }
    const config = normalizarConfigTipos(req.body);
    const version = new Date().toISOString();
    const antes = req.body?.version ? String(req.body.version) : null;
    const { rowCount } = await pool.query(
      `UPDATE organizaciones SET tipos_expediente_config = $2::jsonb
        WHERE id = $1 AND COALESCE(tipos_expediente_config->>'version', '') = COALESCE($3, '')`,
      [ctx.organizacionId, JSON.stringify({ ...config, version }), antes],
    );
    if (!rowCount) return err(res, 'Otra persona ha cambiado los tipos de expediente mientras los editabas. Recarga para ver sus cambios.', 409);
    return ok(res, { deSerie: TIPOS_DE_SERIE, ...config, version, puedeEditar: true });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}


// ── Normas del despacho para expedientes (30/12/2026) ────────────────────────
// GET/PUT /api/organizaciones/normas-expedientes. Ver services/normasExpedientes.ts.
export async function getNormasExpedientes(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    const { normasDe, vistaPrevia } = await import('../services/normasExpedientes');
    const normas = await normasDe(ctx.organizacionId);
    // Lo que se crearía si se activara todo ahora (para avisar antes de activar).
    const previa = await vistaPrevia(ctx.organizacionId, { siempre_pendiente: true, revision_trimestral: true, nombres_mayusculas: true });
    return ok(res, { ...normas, previa, puedeEditar: ctx.organizacionRol === 'propietario' || ctx.organizacionRol === 'admin' });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}

export async function putNormasExpedientes(req: Request, res: Response) {
  try {
    const ctx = requireOrgContext(req, res);
    if (!ctx) return;
    if (ctx.organizacionRol !== 'propietario' && ctx.organizacionRol !== 'admin') {
      return err(res, 'Solo el propietario o un administrador pueden cambiar las normas del despacho.', 403);
    }
    const { guardarNormas, aplicarNormas } = await import('../services/normasExpedientes');
    const normas = await guardarNormas(ctx.organizacionId, req.body);
    // Al activar, se aplica ya (sin esperar a la pasada de cada hora). Si dos
    // personas lo activan a la vez, las marcas evitan tareas repetidas.
    const creadas = await aplicarNormas(ctx.organizacionId, normas);
    return ok(res, { ...normas, creadas });
  } catch (e: any) {
    return err(res, pgErr(e));
  }
}
