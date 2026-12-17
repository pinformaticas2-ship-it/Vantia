import { promises as dns } from 'dns';
import * as net from 'net';
import * as tls from 'tls';

// ── Detección automática de servidores de correo ─────────────────────────────
// Al añadir una cuenta IMAP solo se sugería "imap.DOMINIO / smtp.DOMINIO", que
// en dominios de despacho casi nunca es lo correcto (el correo suele estar en
// el servidor del hosting: lin172.loading.es, imap.serviciodecorreo.es...). Se
// hace lo mismo que Thunderbird, de más fiable a menos:
//   1. proveedores conocidos por el dominio (gmail.com, outlook.com...)
//   2. a quién apuntan los registros MX (Google Workspace, Microsoft 365, IONOS, OVH...)
//   3. la base de datos pública de Thunderbird y el autoconfig del propio dominio
//   4. probar de verdad los nombres habituales (imap./mail./el del MX) y quedarse
//      con el que responde como servidor de correo.
// Nunca se conecta a direcciones internas (127.x, 10.x, 192.168.x...): el
// dominio lo escribe el usuario y no puede usarse para sondear la red privada.

export interface ConfigCorreo {
  imap_host: string; imap_port: number; imap_secure: boolean;
  smtp_host: string; smtp_port: number; smtp_secure: boolean;
  /** Cómo se ha encontrado: conocido | mx | thunderbird | dominio | probado | suposicion */
  fuente: string;
  proveedor: string | null;
  /** Algo que conviene saber antes de guardar (contraseña de aplicación, IMAP desactivado...). */
  aviso: string | null;
  /** true si se ha comprobado que el servidor de entrada responde. */
  comprobado: boolean;
}

type Base = Omit<ConfigCorreo, 'fuente' | 'comprobado'>;

const GMAIL: Base = {
  imap_host: 'imap.gmail.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.gmail.com', smtp_port: 587, smtp_secure: false,
  proveedor: 'Google',
  aviso: 'Con Gmail es mejor «Conectar con Google». Si prefieres IMAP, necesitas una contraseña de aplicación (Cuenta de Google → Seguridad → Verificación en 2 pasos → Contraseñas de aplicación).',
};
const MICROSOFT: Base = {
  imap_host: 'outlook.office365.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_secure: false,
  proveedor: 'Microsoft 365 / Outlook',
  aviso: 'Microsoft puede tener IMAP desactivado o no aceptar contraseñas normales. Si no deja entrar, el administrador debe activar IMAP y «SMTP autenticado» para este buzón, o usar una contraseña de aplicación.',
};

const CONOCIDOS: Record<string, Base> = {
  'gmail.com': GMAIL, 'googlemail.com': GMAIL,
  'outlook.com': MICROSOFT, 'outlook.es': MICROSOFT, 'hotmail.com': MICROSOFT, 'hotmail.es': MICROSOFT, 'live.com': MICROSOFT, 'live.es': MICROSOFT, 'msn.com': MICROSOFT,
  'yahoo.com': { imap_host: 'imap.mail.yahoo.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_secure: true, proveedor: 'Yahoo', aviso: 'Yahoo exige una contraseña de aplicación (Seguridad de la cuenta → Generar contraseña de aplicación).' },
  'yahoo.es': { imap_host: 'imap.mail.yahoo.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_secure: true, proveedor: 'Yahoo', aviso: 'Yahoo exige una contraseña de aplicación (Seguridad de la cuenta → Generar contraseña de aplicación).' },
  'icloud.com': { imap_host: 'imap.mail.me.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_secure: false, proveedor: 'iCloud', aviso: 'iCloud exige una contraseña específica de app (appleid.apple.com → Inicio de sesión y seguridad).' },
  'me.com': { imap_host: 'imap.mail.me.com', imap_port: 993, imap_secure: true, smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_secure: false, proveedor: 'iCloud', aviso: 'iCloud exige una contraseña específica de app (appleid.apple.com → Inicio de sesión y seguridad).' },
  'gmx.es': { imap_host: 'imap.gmx.es', imap_port: 993, imap_secure: true, smtp_host: 'mail.gmx.es', smtp_port: 587, smtp_secure: false, proveedor: 'GMX', aviso: 'En GMX hay que activar el acceso POP3/IMAP en Ajustes del correo.' },
  'gmx.com': { imap_host: 'imap.gmx.com', imap_port: 993, imap_secure: true, smtp_host: 'mail.gmx.com', smtp_port: 587, smtp_secure: false, proveedor: 'GMX', aviso: 'En GMX hay que activar el acceso POP3/IMAP en Ajustes del correo.' },
  'zoho.com': { imap_host: 'imap.zoho.eu', imap_port: 993, imap_secure: true, smtp_host: 'smtp.zoho.eu', smtp_port: 465, smtp_secure: true, proveedor: 'Zoho', aviso: 'En Zoho hay que activar el acceso IMAP en Configuración → Correo → POP/IMAP.' },
};

// Por el servidor MX (el dominio del despacho con el correo en un proveedor).
const POR_MX: Array<{ patron: RegExp; base: Base }> = [
  { patron: /(^|\.)(google\.com|googlemail\.com)$/i, base: { ...GMAIL, proveedor: 'Google Workspace' } },
  { patron: /\.mail\.protection\.outlook\.com$/i, base: MICROSOFT },
  { patron: /(^|\.)ionos\.(es|com|de|fr|co\.uk)$|(^|\.)1and1\./i, base: { imap_host: 'imap.ionos.es', imap_port: 993, imap_secure: true, smtp_host: 'smtp.ionos.es', smtp_port: 587, smtp_secure: false, proveedor: 'IONOS', aviso: null } },
  { patron: /\.mail\.ovh\.(net|ca)$|(^|\.)ovh\.net$/i, base: { imap_host: 'ssl0.ovh.net', imap_port: 993, imap_secure: true, smtp_host: 'ssl0.ovh.net', smtp_port: 465, smtp_secure: true, proveedor: 'OVHcloud', aviso: null } },
  // Arsys (muy habitual en despachos españoles): el MX es mx.serviciodecorreo.es.
  { patron: /(^|\.)serviciodecorreo\.es$/i, base: { imap_host: 'imap.serviciodecorreo.es', imap_port: 993, imap_secure: true, smtp_host: 'smtp.serviciodecorreo.es', smtp_port: 465, smtp_secure: true, proveedor: 'Arsys', aviso: null } },
  { patron: /(^|\.)zoho\.(eu|com)$/i, base: { imap_host: 'imap.zoho.eu', imap_port: 993, imap_secure: true, smtp_host: 'smtp.zoho.eu', smtp_port: 465, smtp_secure: true, proveedor: 'Zoho', aviso: 'En Zoho hay que activar el acceso IMAP en Configuración → Correo → POP/IMAP.' } },
];

function ipPrivada(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:127.') || v.startsWith('::ffff:10.') || v.startsWith('::ffff:192.168.');
}

/** IP pública del nombre, o null si no existe o apunta a la red interna. */
async function resolverPublico(host: string): Promise<string | null> {
  try {
    const { address } = await dns.lookup(host);
    return ipPrivada(address) ? null : address;
  } catch { return null; }
}

/** ¿Responde un servidor IMAP/SMTP en ese host y puerto? (lee el saludo) */
async function responde(host: string, port: number, seguro: boolean, saludo: RegExp, ms = 4_000): Promise<boolean> {
  const ip = await resolverPublico(host);
  if (!ip) return false;
  return new Promise((resolve) => {
    let hecho = false;
    const fin = (ok: boolean) => { if (hecho) return; hecho = true; try { sock.destroy(); } catch { /* noop */ } resolve(ok); };
    const sock: net.Socket = seguro
      ? tls.connect({ host: ip, port, servername: host, rejectUnauthorized: false })
      : net.connect({ host: ip, port });
    sock.setTimeout(ms, () => fin(false));
    sock.on('error', () => fin(false));
    let buf = '';
    sock.on('data', (d) => { buf += d.toString('latin1'); if (saludo.test(buf)) fin(true); else if (buf.length > 2048) fin(false); });
  });
}
const imapResponde = (h: string, p = 993, s = true) => responde(h, p, s, /^\* (OK|PREAUTH)/m);
const smtpResponde = (h: string, p: number, s: boolean) => responde(h, p, s, /^220[ -]/m);

async function descargar(url: string, ms = 5_000): Promise<string | null> {
  try {
    const host = new URL(url).hostname;
    if (!(await resolverPublico(host))) return null;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal, redirect: 'error' });
      if (!res.ok) return null;
      const txt = await res.text();
      return txt.length > 200_000 ? null : txt;
    } finally { clearTimeout(t); }
  } catch { return null; }
}

/** Lee un fichero de autoconfiguración de Thunderbird (config-v1.1.xml). */
function leerAutoconfig(xml: string, email: string): Base | null {
  const [local, dominio] = email.split('@');
  const sust = (v: string) => v.replace(/%EMAILDOMAIN%/g, dominio).replace(/%EMAILLOCALPART%/g, local).replace(/%EMAILADDRESS%/g, email);
  const servidor = (tipo: 'incomingServer' | 'outgoingServer', proto: string) => {
    const re = new RegExp(`<${tipo}[^>]*type="${proto}"[^>]*>([\\s\\S]*?)</${tipo}>`, 'gi');
    const encontrados: Array<{ host: string; port: number; secure: boolean }> = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml))) {
      const cuerpo = m[1];
      const host = /<hostname>\s*([^<\s]+)\s*<\/hostname>/i.exec(cuerpo)?.[1];
      const port = Number(/<port>\s*(\d+)\s*<\/port>/i.exec(cuerpo)?.[1]);
      const socket = (/<socketType>\s*([^<\s]+)\s*<\/socketType>/i.exec(cuerpo)?.[1] || '').toUpperCase();
      if (host && port) encontrados.push({ host: sust(host), port, secure: socket === 'SSL' });
    }
    // Preferir el cifrado directo (SSL) y descartar los que van sin cifrar.
    return encontrados.find((s) => s.secure) || encontrados[0] || null;
  };
  const imap = servidor('incomingServer', 'imap');
  const smtp = servidor('outgoingServer', 'smtp');
  if (!imap || !smtp) return null;
  const nombre = /<displayName>\s*([^<]+?)\s*<\/displayName>/i.exec(xml)?.[1] || null;
  return {
    imap_host: imap.host, imap_port: imap.port, imap_secure: imap.secure,
    smtp_host: smtp.host, smtp_port: smtp.port, smtp_secure: smtp.secure,
    proveedor: nombre, aviso: null,
  };
}

/** MX con el DNS del sistema y, si no contesta (pasa en algunos Windows y
 *  redes de oficina), con DNS públicos. */
async function resolverMx(dominio: string) {
  try {
    return await dns.resolveMx(dominio);
  } catch (e: any) {
    if (e?.code === 'ENODATA' || e?.code === 'ENOTFOUND') throw e; // el dominio de verdad no tiene MX
    const r = new dns.Resolver({ timeout: 3_000, tries: 1 });
    r.setServers(['1.1.1.1', '8.8.8.8']);
    return r.resolveMx(dominio);
  }
}

const cache = new Map<string, { at: number; cfg: ConfigCorreo }>();

export async function detectarConfiguracion(email: string): Promise<ConfigCorreo> {
  const dominio = email.split('@')[1].toLowerCase().replace(/\.$/, '');
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(dominio)) throw new Error('El dominio del correo no es válido');
  const enCache = cache.get(dominio);
  if (enCache && Date.now() - enCache.at < 60 * 60 * 1000) return enCache.cfg;
  const listo = (base: Base, fuente: string, comprobado = false): ConfigCorreo => {
    const cfg = { ...base, fuente, comprobado };
    cache.set(dominio, { at: Date.now(), cfg });
    return cfg;
  };

  // 1. Proveedor conocido por el dominio.
  if (CONOCIDOS[dominio]) return listo(CONOCIDOS[dominio], 'conocido', true);

  // 2. Registros MX.
  let mx: string[] = [];
  try {
    mx = (await Promise.race([
      resolverMx(dominio),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('mx')), 5_000)),
    ])).sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase().replace(/\.$/, ''));
  } catch { /* sin MX: se sigue con lo demás */ }
  for (const host of mx) {
    const p = POR_MX.find((x) => x.patron.test(host));
    if (p) return listo(p.base, 'mx', true);
  }

  // 3. Base de datos de Thunderbird (por el dominio y por el del MX) y el
  //    autoconfig publicado por el propio dominio.
  const dominiosMx = Array.from(new Set(mx.map((h) => h.split('.').slice(-2).join('.')).filter((d) => d !== dominio)));
  const urls = [
    `https://autoconfig.thunderbird.net/v1.1/${dominio}`,
    `https://autoconfig.${dominio}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`,
    ...dominiosMx.map((d) => `https://autoconfig.thunderbird.net/v1.1/${d}`),
  ];
  for (const url of urls) {
    const xml = await descargar(url);
    const cfg = xml ? leerAutoconfig(xml, email) : null;
    if (cfg) {
      const ok = await imapResponde(cfg.imap_host, cfg.imap_port, cfg.imap_secure);
      if (ok) return listo(cfg, url.includes('thunderbird') ? 'thunderbird' : 'dominio', true);
    }
  }

  // 4. Probar los nombres habituales y el propio servidor MX.
  const candidatos = Array.from(new Set([`imap.${dominio}`, `mail.${dominio}`, ...mx.slice(0, 2), dominio]));
  // En paralelo (cada prueba puede tardar hasta 4 s), quedándose con el
  // primero de la lista que responda.
  const vivos = await Promise.all(candidatos.map((h) => imapResponde(h)));
  const imapHost = candidatos.find((_, i) => vivos[i]) || null;
  if (imapHost) {
    const smtpCands = Array.from(new Set([`smtp.${dominio}`, imapHost, `mail.${dominio}`]))
      .flatMap((h) => [{ h, port: 465, secure: true }, { h, port: 587, secure: false }]);
    const smtpVivos = await Promise.all(smtpCands.map((c) => smtpResponde(c.h, c.port, c.secure)));
    const smtp = smtpCands.find((_, i) => smtpVivos[i]);
    if (smtp) return listo({ imap_host: imapHost, imap_port: 993, imap_secure: true, smtp_host: smtp.h, smtp_port: smtp.port, smtp_secure: smtp.secure, proveedor: null, aviso: null }, 'probado', true);
    return listo({ imap_host: imapHost, imap_port: 993, imap_secure: true, smtp_host: imapHost, smtp_port: 587, smtp_secure: false, proveedor: null, aviso: 'No se ha podido comprobar el servidor de envío (SMTP): revísalo con los datos de tu proveedor.' }, 'probado', true);
  }

  // Nada ha respondido: la suposición de siempre, avisando.
  const cfg: ConfigCorreo = {
    imap_host: `imap.${dominio}`, imap_port: 993, imap_secure: true, smtp_host: `smtp.${dominio}`, smtp_port: 587, smtp_secure: false,
    proveedor: null, fuente: 'suposicion', comprobado: false,
    aviso: 'No se ha encontrado la configuración de este dominio. Pide a tu proveedor de correo o de hosting los servidores IMAP y SMTP.',
  };
  return cfg; // sin caché: puede que en un rato responda
}
