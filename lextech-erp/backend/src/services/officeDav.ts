// ── Abrir y guardar en Word/Excel/PowerPoint de escritorio sin instalar nada (09/12/2026) ──
// Office abre de serie enlaces «ms-word:ofe|u|https://…» y, si el servidor
// habla WebDAV, guarda ahí mismo al pulsar Guardar. Este módulo es ese WebDAV
// mínimo, solo para el archivo concreto que se abre:
//
//   /api/dav/<token>/<nombre.docx>
//
// · El token va firmado (HMAC) y lleva el archivo, quién lo abrió y hasta
//   cuándo vale: no depende de la memoria del servidor (sobrevive a un reinicio
//   o despliegue mientras el documento está abierto).
// · LOCK/UNLOCK: si otra persona ya lo tiene abierto para editar, Word lo abre
//   en solo lectura (423 Locked) en vez de pisarse los cambios.
// · PUT: sobrescribe el adjunto (disco + Drive/Dropbox) y lo apunta en el
//   historial a nombre de quien lo abrió.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { Router, Request, Response } from 'express';
import pool from '../config/database';
import { ensureFileOnDisk, overwriteClientFileContent } from '../controllers/filesController';
import { asegurarArchivoTareaEnDisco, subirArchivoTareaANube } from './archivosTareaNube';
import { logActivity, resolveUserName } from '../controllers/activityController';

const TTL_MS = 24 * 60 * 60 * 1000;
const LOCK_SEGUNDOS = 3600;

function secreto(): string {
  const s = process.env.OFFICE_DAV_SECRET || process.env.CLERK_SECRET_KEY || process.env.DATABASE_URL || '';
  return crypto.createHash('sha256').update(`vantia-office-dav:${s}`).digest('hex');
}
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const deB64url = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');

/** Qué archivo abre el token: un adjunto de cliente/expediente (c) o de una tarea (t). */
export interface DavObjetivo { k: 'c' | 't'; f: string; p: string; u: string; o: string; e: number }

export function firmarDav(obj: Omit<DavObjetivo, 'e'>): string {
  const datos = b64url(JSON.stringify({ ...obj, e: Date.now() + TTL_MS }));
  const firma = b64url(crypto.createHmac('sha256', secreto()).update(datos).digest());
  return `${datos}.${firma}`;
}
export function leerDav(token: string): DavObjetivo | null {
  const [datos, firma] = String(token || '').split('.');
  if (!datos || !firma) return null;
  const esperada = b64url(crypto.createHmac('sha256', secreto()).update(datos).digest());
  const a = Buffer.from(firma), b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const o = JSON.parse(deB64url(datos).toString('utf8')) as DavObjetivo;
    return o && o.e > Date.now() && (o.k === 'c' || o.k === 't') ? o : null;
  } catch { return null; }
}

const EXT_WORD = ['doc', 'docx', 'docm', 'dot', 'dotx', 'odt', 'rtf'];
const EXT_EXCEL = ['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'csv'];
const EXT_PPT = ['ppt', 'pptx', 'pptm', 'odp'];
/** Esquema de Office para la extensión, o null si no se abre con Office. */
export function esquemaOffice(nombre: string): 'ms-word' | 'ms-excel' | 'ms-powerpoint' | null {
  const ext = (nombre.split('.').pop() || '').toLowerCase();
  if (EXT_WORD.includes(ext)) return 'ms-word';
  if (EXT_EXCEL.includes(ext)) return 'ms-excel';
  if (EXT_PPT.includes(ext)) return 'ms-powerpoint';
  return null;
}

/** URL pública del backend a la que llegará Word. */
export function baseBackend(req: Request): string {
  const conf = (process.env.PUBLIC_BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (conf) return conf;
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol).split(',')[0];
  const host = String(req.headers['x-forwarded-host'] || req.get('host'));
  return `${proto}://${host}`;
}

// ── El archivo detrás del token ─────────────────────────────────────────────
export interface Archivo { ruta: string; nombre: string; mime: string; tam: number; mtime: Date }

export async function archivoDe(o: DavObjetivo): Promise<Archivo | null> {
  if (o.k === 'c') {
    const { rows } = await pool.query(
      `SELECT cf.stored_name, cf.original_name, cf.mimetype, cf.client_id, cf.storage_provider, cf.drive_file_id, cf.dropbox_file_id
         FROM client_files cf
        WHERE cf.id::text = $1 AND cf.client_id::text = $2
          AND (EXISTS (SELECT 1 FROM entities e WHERE e.id::text = cf.client_id::text AND e.organizacion_id = $3)
            OR EXISTS (SELECT 1 FROM expedientes x WHERE x.id::text = cf.client_id::text AND x.organizacion_id = $3))
        LIMIT 1`, [o.f, o.p, o.o]);
    const r = rows[0];
    if (!r) return null;
    const ruta = await ensureFileOnDisk(r.client_id, r.stored_name, r.storage_provider, r.drive_file_id, r.dropbox_file_id);
    if (!fs.existsSync(ruta)) return null;
    const st = fs.statSync(ruta);
    return { ruta, nombre: r.original_name, mime: r.mimetype || 'application/octet-stream', tam: st.size, mtime: st.mtime };
  }
  const { rows } = await pool.query(
    `SELECT tf.stored_name, tf.original_name, tf.mimetype FROM task_files tf JOIN client_tasks t ON t.id = tf.task_id
      WHERE tf.id::text = $1 AND tf.task_id::text = $2 AND t.organizacion_id = $3 LIMIT 1`, [o.f, o.p, o.o]);
  const r = rows[0];
  if (!r) return null;
  const ruta = await asegurarArchivoTareaEnDisco(o.p, r.stored_name);
  if (!fs.existsSync(ruta)) return null;
  const st = fs.statSync(ruta);
  return { ruta, nombre: r.original_name, mime: r.mimetype || 'application/octet-stream', tam: st.size, mtime: st.mtime };
}

export async function guardar(o: DavObjetivo, cuerpo: Buffer, origen = 'Office de escritorio'): Promise<number> {
  if (o.k === 'c') {
    const r = await overwriteClientFileContent(o.f, o.p, cuerpo, { userId: o.u, userName: await nombreDe(o.u), label: origen });
    return r.status;
  }
  const a = await archivoDe(o);
  if (!a) return 404;
  fs.writeFileSync(a.ruta, cuerpo);
  void subirArchivoTareaANube(o.p, path.basename(a.ruta));
  await pool.query(`UPDATE task_files SET size_bytes = $1, updated_at = NOW() WHERE id = $2 AND task_id = $3`, [cuerpo.length, o.f, o.p]);
  await logActivity(o.u, await nombreDe(o.u), `Adjunto actualizado desde ${origen}: ${a.nombre}`, 'TASK', o.p, a.nombre, { eventType: 'UPDATE' }).catch(() => {});
  return 200;
}

const nombreDe = (u: string) => resolveUserName(u).catch(() => u);

// ── Bloqueos: una persona editando a la vez ─────────────────────────────────
const bloqueos = new Map<string, { id: string; usuario: string; nombre: string; hasta: number }>();
const claveArchivo = (o: DavObjetivo) => `${o.k}:${o.f}`;
function bloqueoVivo(o: DavObjetivo) {
  const b = bloqueos.get(claveArchivo(o));
  if (b && b.hasta < Date.now()) { bloqueos.delete(claveArchivo(o)); return null; }
  return b || null;
}
const tokenDeCabecera = (req: Request) => (String(req.headers['lock-token'] || req.headers['if'] || '').match(/opaquelocktoken:[0-9a-f-]+/i) || [])[0] || null;

// ── Respuestas WebDAV ───────────────────────────────────────────────────────
const xml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!));
const etag = (a: Archivo) => `"${a.tam.toString(16)}-${a.mtime.getTime().toString(16)}"`;

function propArchivo(href: string, a: Archivo, bloqueo: string) {
  return `<D:response><D:href>${xml(href)}</D:href><D:propstat><D:prop>
<D:displayname>${xml(a.nombre)}</D:displayname><D:getcontentlength>${a.tam}</D:getcontentlength>
<D:getcontenttype>${xml(a.mime)}</D:getcontenttype><D:getlastmodified>${a.mtime.toUTCString()}</D:getlastmodified>
<D:creationdate>${a.mtime.toISOString()}</D:creationdate><D:getetag>${etag(a)}</D:getetag><D:resourcetype/>
<D:supportedlock><D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry></D:supportedlock>
<D:lockdiscovery>${bloqueo}</D:lockdiscovery>
</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
}
function activo(id: string, quien: string, href: string) {
  return `<D:activelock><D:locktype><D:write/></D:locktype><D:lockscope><D:exclusive/></D:lockscope><D:depth>0</D:depth>
<D:owner>${xml(quien)}</D:owner><D:timeout>Second-${LOCK_SEGUNDOS}</D:timeout><D:locktoken><D:href>${id}</D:href></D:locktoken>
<D:lockroot><D:href>${xml(href)}</D:href></D:lockroot></D:activelock>`;
}

// ── Emitir el enlace (rutas autenticadas) ───────────────────────────────────
async function emitir(req: any, res: Response, k: 'c' | 't', padre: string, fileId: string) {
  try {
    const userId = req.auth?.userId as string;
    const o = { k, f: String(fileId), p: String(padre), u: userId, o: req.organizacionId as string };
    // Comprueba que el archivo es de ese cliente/expediente/tarea y de este despacho.
    const a = await archivoDe({ ...o, e: Date.now() + 1000 });
    if (!a) return res.status(404).json({ success: false, error: 'Archivo no encontrado.' });
    const url = `${baseBackend(req)}/api/dav/${firmarDav(o)}/${encodeURIComponent(a.nombre)}`;
    res.json({ success: true, url, esquema: esquemaOffice(a.nombre), nombre: a.nombre });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e?.message || 'No se pudo preparar el documento.' });
  }
}
/** POST /api/files/:clientId/:fileId/office */
export const emitirDavCliente = (req: any, res: Response) => emitir(req, res, 'c', req.params.clientId, req.params.fileId);
/** POST /api/tasks/:id/files/:fileId/office */
export const emitirDavTarea = (req: any, res: Response) => emitir(req, res, 't', req.params.id, req.params.fileId);

const router = Router();
// El cuerpo de PUT llega tal cual (Word manda el documento entero).
router.use(express.raw({ type: () => true, limit: '200mb' }));

router.use('/:token', async (req: Request, res: Response) => {
  res.setHeader('DAV', '1, 2');
  res.setHeader('MS-Author-Via', 'DAV');
  res.setHeader('Allow', 'OPTIONS, GET, HEAD, PUT, PROPFIND, PROPPATCH, LOCK, UNLOCK');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const o = leerDav(req.params.token);
  if (!o) return res.status(404).end();
  const a = await archivoDe(o).catch(() => null);
  if (!a) return res.status(404).end();
  const href = req.originalUrl.split('?')[0];
  const esCarpeta = !req.path.replace(/^\/+/, '');

  try {
    switch (req.method) {
      case 'HEAD':
      case 'GET': {
        res.setHeader('Content-Type', a.mime);
        res.setHeader('Content-Length', String(a.tam));
        res.setHeader('Last-Modified', a.mtime.toUTCString());
        res.setHeader('ETag', etag(a));
        if (req.method === 'HEAD') return res.status(200).end();
        return fs.createReadStream(a.ruta).pipe(res);
      }
      case 'PROPFIND': {
        const b = bloqueoVivo(o);
        const lock = b ? activo(b.id, b.nombre, href) : '';
        let cuerpo: string;
        if (esCarpeta) {
          const base = href.endsWith('/') ? href : `${href}/`;
          cuerpo = `<D:response><D:href>${xml(base)}</D:href><D:propstat><D:prop><D:resourcetype><D:collection/></D:resourcetype>
<D:displayname>Dominica</D:displayname><D:getlastmodified>${a.mtime.toUTCString()}</D:getlastmodified></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>`;
          if (String(req.headers.depth || '1') !== '0') cuerpo += propArchivo(`${base}${encodeURIComponent(a.nombre)}`, a, lock);
        } else cuerpo = propArchivo(href, a, lock);
        res.status(207).type('application/xml; charset=utf-8');
        return res.send(`<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${cuerpo}</D:multistatus>`);
      }
      case 'PROPPATCH':
        res.status(207).type('application/xml; charset=utf-8');
        return res.send(`<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:"><D:response><D:href>${xml(href)}</D:href><D:propstat><D:prop/><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response></D:multistatus>`);
      case 'LOCK': {
        const b = bloqueoVivo(o);
        const propio = tokenDeCabecera(req);
        // Renovación del bloqueo que ya tiene.
        if (b && propio && propio === b.id) {
          b.hasta = Date.now() + LOCK_SEGUNDOS * 1000;
        } else if (b && b.usuario !== o.u) {
          // Otra persona lo está editando: Word lo ofrece en solo lectura.
          return res.status(423).end();
        } else {
          const id = `opaquelocktoken:${crypto.randomUUID()}`;
          bloqueos.set(claveArchivo(o), { id, usuario: o.u, nombre: await nombreDe(o.u), hasta: Date.now() + LOCK_SEGUNDOS * 1000 });
        }
        const actual = bloqueoVivo(o)!;
        res.setHeader('Lock-Token', `<${actual.id}>`);
        res.status(200).type('application/xml; charset=utf-8');
        return res.send(`<?xml version="1.0" encoding="utf-8"?><D:prop xmlns:D="DAV:"><D:lockdiscovery>${activo(actual.id, actual.nombre, href)}</D:lockdiscovery></D:prop>`);
      }
      case 'UNLOCK': {
        const b = bloqueoVivo(o);
        if (b && (tokenDeCabecera(req) === b.id || b.usuario === o.u)) bloqueos.delete(claveArchivo(o));
        return res.status(204).end();
      }
      case 'PUT': {
        const b = bloqueoVivo(o);
        if (b && b.usuario !== o.u && tokenDeCabecera(req) !== b.id) return res.status(423).end();
        const cuerpo = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        // Word a veces crea el archivo vacío antes de escribirlo: no se pisa el documento con nada.
        if (!cuerpo.length) return res.status(204).end();
        const st = await guardar(o, cuerpo);
        return res.status(st === 200 ? 204 : st).end();
      }
      default:
        return res.status(405).end();
    }
  } catch (e: any) {
    console.error('[office-dav]', req.method, e?.message);
    return res.status(500).end();
  }
});

export default router;
