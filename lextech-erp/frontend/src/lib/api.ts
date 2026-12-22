import { t } from './i18n';
import { aviso, ultimoAvisoDeError } from './avisos';
let _clientIp: string | null = null;
let _ipPromise: Promise<string | null> | null = null;
const DEVICE_ID_KEY = 'lextech_device_id';
function ensureProtocol(url: string): string {
  if (!url || /^https?:\/\//i.test(url)) return url;
  return 'https://' + url;
}

const RAW_API_BASE_URL = ensureProtocol(import.meta.env.VITE_API_BASE_URL?.trim() || '');
const RAW_UPLOADS_BASE_URL = ensureProtocol(import.meta.env.VITE_UPLOADS_BASE_URL?.trim() || '');
const DEFAULT_PRODUCTION_BACKEND_BASE_URL = 'https://vantia.up.railway.app';

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function getHostedBackendFallback(): string {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname.toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
  return isLocal ? '' : DEFAULT_PRODUCTION_BACKEND_BASE_URL;
}

export function getApiBaseUrl(): string {
  const base = RAW_API_BASE_URL || getHostedBackendFallback();
  return stripTrailingSlash(base);
}

export function getUploadsBaseUrl(): string {
  const base = RAW_UPLOADS_BASE_URL || RAW_API_BASE_URL || getHostedBackendFallback();
  return stripTrailingSlash(base);
}

export function resolveApiUrl(input: string): string {
  if (!input.startsWith('/api/')) return input;
  const base = getApiBaseUrl();
  return base ? `${base}${input}` : input;
}

export function resolveUploadUrl(input: string | null | undefined): string | null {
  if (!input) return null;
  if (/^https?:\/\//i.test(input) || input.startsWith('blob:') || input.startsWith('data:')) {
    return input;
  }
  if (!input.startsWith('/uploads/')) return input;
  const base = getUploadsBaseUrl();
  return base ? `${base}${input}` : input;
}

function normalizeBackendPayload<T>(value: T): T {
  if (typeof value === 'string') {
    return resolveUploadUrl(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeBackendPayload(item)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, normalizeBackendPayload(item)])
    ) as T;
  }
  return value;
}

const ACTIVE_ORG_KEY = 'vantia_active_org_id';

// Clave de localStorage acotada por usuario de Clerk -- si dos personas
// comparten el mismo navegador (frecuente en despachos pequeños), sin esto
// la organización elegida por una se filtraría a la sesión de la otra
// (mismo tipo de bug ya corregido antes para WhatsApp/Email unread state).
// window.Clerk lo expone @clerk/clerk-react fuera de React, así que esto
// funciona aunque esta función no sea un hook.
function activeOrgStorageKey(): string {
  const userId = (window as any).Clerk?.user?.id;
  return userId ? `${ACTIVE_ORG_KEY}-${userId}` : ACTIVE_ORG_KEY;
}

// Organización activa elegida con el selector del sidebar ("Seleccionar
// empresa"). El backend (middleware resolveOrg) solo la respeta si el
// usuario es realmente miembro de esa organización -- esto es solo para
// indicar la preferencia, nunca es la barrera de seguridad real.
export function getActiveOrganizacionId(): string | null {
  if (typeof window === 'undefined') return null;
  return window.localStorage.getItem(activeOrgStorageKey());
}

export function setActiveOrganizacionId(id: string | null): void {
  if (typeof window === 'undefined') return;
  const key = activeOrgStorageKey();
  if (id) window.localStorage.setItem(key, id);
  else window.localStorage.removeItem(key);
}

function isApiUrl(url: string): boolean {
  return url.includes('/api/');
}

function withOrgHeader(init: RequestInit | undefined, url: string): RequestInit | undefined {
  const orgId = getActiveOrganizacionId();
  if (!orgId || !isApiUrl(url)) return init;

  const headers = new Headers(init?.headers);
  headers.set('X-Organizacion-Id', orgId);
  return { ...init, headers };
}

// ── Listas que traían lo recién borrado (17/12/2026) ─────────────────────────
// Si una lista se pide justo antes de borrar/guardar algo y su respuesta llega
// después, trae el estado de ANTES: lo borrado vuelve a aparecer (y lo nuevo
// desaparece) hasta el siguiente refresco. Ahora, si mientras se pedía una
// lista terminó un cambio en el servidor, se vuelve a pedir una vez.
let cambiosTerminados = 0;
/** Peticiones de fondo que no cambian nada que se vea en las listas. */
const SIN_EFECTO_EN_LISTAS = /\/(heartbeat|typing|escribiendo|presence|presencia|errores-cliente|ping|telemetr|leido|leidos|read|seen|visto|push\/subscribe)(\/|\?|$)/i;

function esCambio(method: string, url: string): boolean {
  return method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS' && !SIN_EFECTO_EN_LISTAS.test(url);
}

function metodoDe(input: RequestInfo | URL, init?: RequestInit): string {
  return String(init?.method || (input instanceof Request ? input.method : 'GET') || 'GET').toUpperCase();
}

async function pedirSinDatosViejos(
  originalFetch: typeof window.fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  url: string,
): Promise<Response> {
  const method = metodoDe(input, init);
  if (!isApiUrl(url)) return originalFetch(input, init);
  if (esCambio(method, url)) {
    const inicio = Date.now();
    try {
      const res = await originalFetch(input, init);
      if (!res.ok) void vigilarFallo(res, method, url, inicio, init);
      return res;
    } catch (e: any) {
      if (e?.name !== 'AbortError') avisarSiNadieLoDice(inicio, t("Sin conexión con el servidor: no se ha guardado."), '', init);
      throw e;
    } finally { cambiosTerminados++; }
  }
  if (method !== 'GET' || input instanceof Request) return originalFetch(input, init);
  const antes = cambiosTerminados;
  const res = await originalFetch(input, init);
  if (cambiosTerminados === antes || !res.ok || init?.signal?.aborted) return res;
  // Solo listas/datos JSON (no descargas ni flujos en directo).
  if (!(res.headers.get('content-type') || '').includes('application/json')) return res;
  try {
    const otra = await originalFetch(input, init);
    if (otra.ok) { void res.body?.cancel().catch(() => {}); return otra; }
  } catch { /* sin conexión: vale la primera respuesta */ }
  return res;
}

// ── Guardados que fallaban en silencio (17/12/2026) ──────────────────────────
// Muchas pantallas guardaban sin mirar la respuesta: si el servidor decía que
// no, parecía guardado. Red de seguridad común: si un cambio falla y en 1,5 s
// la pantalla no ha enseñado ningún aviso de error ni el motivo, se avisa.
// Para no avisar en una petición concreta: cabecera 'x-sin-aviso: 1'.
/** Peticiones de fondo (sincronizar, renovar, consultar…): su fallo ya se ve de otra forma. */
const NO_ES_GUARDADO = /\/(sync|sincronizar|token|probe|refresh|renovar|autoconfig|preview|vista-previa|buscar|search|stream|analizar|leer|ocr)(\/|\?|$)/i;

function sinAviso(init?: RequestInit): boolean {
  try { return new Headers(init?.headers).get('x-sin-aviso') === '1'; } catch { return false; }
}

function avisarSiNadieLoDice(inicio: number, texto: string, motivo: string, init?: RequestInit) {
  if (sinAviso(init) || typeof document === 'undefined') return;
  setTimeout(() => {
    if (ultimoAvisoDeError() >= inicio) return;                 // la pantalla ya avisó
    const pagina = document.body?.innerText || '';
    if (motivo && (pagina.includes(motivo) || pagina.includes(t(motivo)))) return; // ya lo enseña
    aviso.error(texto);
  }, 1500);
}

async function vigilarFallo(res: Response, method: string, url: string, inicio: number, init?: RequestInit) {
  if (res.status === 401) return;                                // se reintenta con otro token
  if (NO_ES_GUARDADO.test(url)) return;                          // tareas de fondo, no guardados
  if (res.status === 404 && method === 'DELETE') return;         // ya no existía: hecho
  let datos: any = null;
  try { datos = await res.clone().json(); } catch { /* sin JSON */ }
  if (datos?.conflict || datos?.conflicto) return;                // lo gestiona el aviso de choque
  const motivo = String(datos?.error || datos?.message || '').trim();
  const texto = motivo
    ? t("No se ha guardado: {motivo}", { motivo: t(motivo) })
    : t("No se ha guardado (error {status} del servidor).", { status: res.status });
  void url;
  avisarSiNadieLoDice(inicio, texto, motivo, init);
}

export function installBackendFetchShim(): void {
  if (typeof window === 'undefined') return;
  const anyWindow = window as typeof window & { __vantiaFetchShimInstalled?: boolean };
  if (anyWindow.__vantiaFetchShimInstalled) return;

  const originalFetch = window.fetch.bind(window);

  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === 'string') {
      const resolved = resolveApiUrl(input);
      return pedirSinDatosViejos(originalFetch, resolved, withOrgHeader(init, resolved), resolved);
    }
    if (input instanceof URL) {
      const resolved = resolveApiUrl(input.toString());
      return pedirSinDatosViejos(originalFetch, new URL(resolved), withOrgHeader(init, resolved), resolved);
    }
    if (input instanceof Request) {
      const resolved = resolveApiUrl(input.url);
      const proxied = resolved === input.url ? input : new Request(resolved, input);
      const orgId = getActiveOrganizacionId();
      if (orgId && isApiUrl(resolved)) {
        const headers = new Headers(proxied.headers);
        headers.set('X-Organizacion-Id', orgId);
        return pedirSinDatosViejos(originalFetch, new Request(proxied, { headers }), init, resolved);
      }
      return pedirSinDatosViejos(originalFetch, proxied, init, resolved);
    }
    return originalFetch(input, init);
  }) as typeof window.fetch;

  anyWindow.__vantiaFetchShimInstalled = true;
}

function createDeviceId(): string {
  const suffix = Math.random().toString(36).slice(2, 10);
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `web-${crypto.randomUUID()}`;
  }
  return `web-${Date.now().toString(36)}-${suffix}`;
}

export function getDeviceId(): string {
  const existing = window.localStorage.getItem(DEVICE_ID_KEY);
  if (existing) return existing;
  const next = createDeviceId();
  window.localStorage.setItem(DEVICE_ID_KEY, next);
  return next;
}

function getLocalNetworkIp(): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const pc = new RTCPeerConnection({ iceServers: [] });
      pc.createDataChannel('');
      const found: string[] = [];

      pc.onicecandidate = (e) => {
        if (!e.candidate) {
          pc.close();
          const priv = found.find((ip) =>
            ip.startsWith('192.168.') ||
            ip.startsWith('10.') ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
          );
          resolve(priv ?? found[0] ?? null);
          return;
        }

        const match = /(\d{1,3}(?:\.\d{1,3}){3})/.exec(e.candidate.candidate);
        if (match && !match[1].startsWith('127.') && !found.includes(match[1])) {
          found.push(match[1]);
        }
      };

      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch(() => {
          pc.close();
          resolve(null);
        });

      setTimeout(() => {
        pc.close();
        resolve(found[0] ?? null);
      }, 3000);
    } catch {
      resolve(null);
    }
  });
}

export function initClientIp(): void {
  _ipPromise = Promise.all([
    getLocalNetworkIp(),
    fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(5000) })
      .then((r) => r.json())
      .then((d): string | null => d?.ip ?? null)
      .catch((): null => null),
  ])
    .then(([localIp, publicIp]): string | null => {
      _clientIp = localIp ?? publicIp ?? null;
      return _clientIp;
    })
    .catch((): null => null);
}

export async function waitForClientIp(): Promise<string | null> {
  if (_clientIp) return _clientIp;
  if (_ipPromise) return _ipPromise;
  return null;
}

export function getClientIp(): string | null {
  return _clientIp;
}

export async function safeJson(response: Response, options?: { authRetried?: boolean }) {
  if (response.status === 401) {
    throw new Error(
      options?.authRetried
        ? t("Sesion no valida o expirada. El backend no ha aceptado la autenticacion.")
        : t("Sesion no valida o expirada; reintentando con un token renovado..."),
    );
  }

  const contentType = response.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    const simplifiedUrl = response.url || 'ruta desconocida';
    const statusMsg =
      response.status === 404
        ? t("Ruta no encontrada (404): {url}", { url: simplifiedUrl })
        : response.status === 405
          ? t("Método no permitido (405): {url}", { url: simplifiedUrl })
        : response.status === 502 || response.status === 503 || response.status === 0
          ? t("Servidor no disponible: {url}", { url: simplifiedUrl })
          : t("Error del servidor ({status}) en {url}", { status: response.status, url: simplifiedUrl }) + ` [content-type=${contentType || '?'}]`;

    throw new Error(statusMsg);
  }

  const data = await response.json();
  return normalizeBackendPayload(data);
}

const inflightGET = new Map<string, Promise<any>>();

export async function apiFetch(
  url: string,
  {
    getToken,
    ...init
  }: RequestInit & { getToken: (opts?: { skipCache?: boolean }) => Promise<string | null> }
): Promise<any> {
  const method = (init.method || 'GET').toUpperCase();

  if (method === 'GET' && inflightGET.has(url)) {
    return inflightGET.get(url)!;
  }

  const doFetch = async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await getToken({ skipCache: attempt > 0 });

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      if (_clientIp) headers['x-client-ip'] = _clientIp;
      headers['x-device-id'] = getDeviceId();

      const extra = init.headers;
      if (extra) {
        if (extra instanceof Headers) {
          extra.forEach((v, k) => {
            headers[k] = v;
          });
        } else if (Array.isArray(extra)) {
          (extra as [string, string][]).forEach(([k, v]) => {
            headers[k] = v;
          });
        } else {
          Object.assign(headers, extra as Record<string, string>);
        }
      }

      let res: Response;
      try {
        res = await fetch(resolveApiUrl(url), { ...init, headers });
      } catch (e: any) {
        if (e?.name === 'AbortError') throw e;
        // Sin respuesta (servidor actualizándose, sin conexión…). El navegador
        // solo dice «Failed to fetch»: una consulta se reintenta una vez; lo
        // que cambia datos no, para no hacerlo dos veces.
        if (method === 'GET' && attempt === 0) {
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        throw new Error(t("No se ha podido conectar con el servidor de Dominica. Si se está actualizando, vuelve a intentarlo en un minuto."));
      }

      if (res.status === 401 && attempt === 0) continue;

      return safeJson(res, { authRetried: attempt > 0 });
    }
  };

  const promise = doFetch();

  if (method === 'GET') {
    inflightGET.set(url, promise);
    promise.finally(() => inflightGET.delete(url));
  }

  return promise;
}
