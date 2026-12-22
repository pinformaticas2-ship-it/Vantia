import { GoogleGenerativeAI } from '@google/generative-ai';
import pool from '../config/database';
import { tomarTurno, renovarTurno, soltarTurno } from '../utils/turnos';
import {
  syncImapAccountRecord,
  syncGmailProfileRecord,
  loadEmailContent,
  fetchEmailAttachmentBuffer,
} from '../controllers/emailController';
import { sendPushToUsers } from '../utils/webPush';
import { heartbeatStart, heartbeatEnd } from '../utils/heartbeat';

// ── Automatización de vistas por correo ──────────────────────────────────────
// Flujo (activable por organización desde Configuración → Automatizaciones):
//   1. Llega un correo al buzón vigilado          → este programador lo detecta
//   2. Se revisa el hueco en la Agenda del abogado → findAgendaConflicts
//   3. Se pregunta al abogado (push + campana + página Vistas)
//   4-8. Aceptar/rechazar, expediente, agenda, adjuntos y recordatorio se
//        ejecutan cuando el abogado decide -- ver controllers/vistasController.ts.
// Este fichero solo hace la parte automática (1-3) y el envío de los
// recordatorios (8) cuando llega su momento.

export interface VistasPlantilla { asunto: string; cuerpo: string }

/** Aspecto de los correos de respuesta (Configuración → Automatizaciones →
 *  Configurar correo). La firma se coloca donde la plantilla diga {firma}. */
export interface VistasCorreoFormato {
  fuente: string;
  tamano: 'pequeno' | 'normal' | 'grande';
  color: string;
  firma: string;
  /** Firma registrada en Correo → Firmas (HTML), copiada al elegirla. Si hay
   *  una, sustituye a la firma de texto y va al final del correo. */
  firmaHtml: string;
  firmaNombre: string;
  citarOriginal: boolean;
}

export const FUENTES_CORREO: Record<string, string> = {
  arial: 'Arial, Helvetica, sans-serif',
  calibri: 'Calibri, Carlito, Arial, sans-serif',
  verdana: 'Verdana, Geneva, sans-serif',
  georgia: 'Georgia, serif',
  times: '"Times New Roman", Times, serif',
};
const TAMANOS_CORREO = { pequeno: '13px', normal: '14px', grande: '16px' } as const;

export const DEFAULT_FIRMA = 'Un cordial saludo,\n{abogado}\n{despacho}';
export const DEFAULT_CORREO_FORMATO: VistasCorreoFormato = {
  fuente: 'arial', tamano: 'normal', color: '#1f2937', firma: DEFAULT_FIRMA, firmaHtml: '', firmaNombre: '', citarOriginal: false,
};

/** Limpieza básica del HTML de una firma antes de enviarlo: sin scripts,
 *  marcos, formularios, manejadores on* ni enlaces javascript:. */
export function sanitizeFirmaHtml(html: string): string {
  return String(html || '')
    .replace(/<\s*(script|style|iframe|object|embed|form|textarea|select)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|style|iframe|object|embed|form|input|button|textarea|select|link|meta|base)\b[^>]*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(href|src)\s*=\s*(["']?)\s*(?:javascript|vbscript|data:text\/html)[^"'\s>]*\2/gi, '$1="#"')
    .trim()
    .slice(0, 50000);
}

/** ¿Es código HTML (etiquetas de bloque o con estilos) y no texto normal? */
export function looksLikeHtml(s: string): boolean {
  return /<\s*(div|p|table|span|br|img|a|b|strong|font|td|tr)\b[^>]*>/i.test(String(s || ''));
}

function cleanCorreoFormato(v: any): VistasCorreoFormato {
  const d = DEFAULT_CORREO_FORMATO;
  let firma = v && typeof v.firma === 'string' ? v.firma.replace(/\r\n/g, '\n').trim() : d.firma;
  let firmaHtml = typeof v?.firmaHtml === 'string' ? v.firmaHtml : '';
  let firmaNombre = typeof v?.firmaNombre === 'string' ? v.firmaNombre.trim() : '';
  // HTML pegado en la firma "de texto" (07/10/2026: un aviso legal con
  // estilos salía como código y cortado): se trata como firma con formato.
  if (!firmaHtml && looksLikeHtml(firma)) {
    firmaHtml = firma;
    firmaNombre = firmaNombre || 'Pegada (HTML)';
    firma = d.firma;
  }
  firmaHtml = sanitizeFirmaHtml(firmaHtml);
  return {
    fuente: v?.fuente && FUENTES_CORREO[v.fuente] ? v.fuente : d.fuente,
    tamano: v?.tamano in TAMANOS_CORREO ? v.tamano : d.tamano,
    color: /^#[0-9a-f]{6}$/i.test(String(v?.color || '')) ? String(v.color) : d.color,
    // La firma puede quedar vacía a propósito (solo si se manda la clave).
    firma: firma.slice(0, 5000),
    firmaHtml,
    firmaNombre: firmaHtml ? firmaNombre.slice(0, 200) : '',
    citarOriginal: v?.citarOriginal === true,
  };
}

export interface VistasConfig {
  mailbox: { type: 'imap' | 'gmail'; id: string } | null;
  responsableUserId: string | null;
  duracionMin: number;
  recordatorioDias: number;
  recordatorioHora: string;
  palabrasClave: string[];
  remitentes: string[];
  guardarAdjuntos: boolean;
  /** Pasos del flujo que se pueden quitar (Ajustes → Automatizaciones, 12/11/2026). */
  responderAlAceptar: boolean;
  responderAlRechazar: boolean;
  recordatorioActivo: boolean;
  plantillaAceptar: VistasPlantilla;
  plantillaRechazar: VistasPlantilla;
  correo: VistasCorreoFormato;
  /** Dirección de la aplicación (para el enlace de los avisos por correo). */
  appUrl: string | null;
}

export const DEFAULT_PALABRAS_CLAVE = [
  'vista', 'señalamiento', 'señala', 'juicio', 'audiencia previa', 'comparecencia', 'citación', 'citacion',
];

export const DEFAULT_PLANTILLA_ACEPTAR: VistasPlantilla = {
  asunto: 'Re: {asunto_original}',
  cuerpo:
    'Buenos días,\n\n' +
    'Les confirmamos nuestra asistencia a la vista señalada para el {fecha} a las {hora}{juzgado_txt}{autos_txt}.\n\n' +
    '{mensaje}\n\n' +
    '{firma}',
};

export const DEFAULT_PLANTILLA_RECHAZAR: VistasPlantilla = {
  asunto: 'Re: {asunto_original}',
  cuerpo:
    'Buenos días,\n\n' +
    'Lamentamos comunicarles que no nos es posible asistir a la vista señalada para el {fecha} a las {hora}{juzgado_txt}{autos_txt}.\n\n' +
    '{mensaje}\n\n' +
    '{firma}',
};

function clampInt(v: any, min: number, max: number, def: number): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
}

function cleanList(v: any): string[] {
  const arr = Array.isArray(v) ? v : String(v || '').split(/[,;\n]/);
  return Array.from(new Set(arr.map((s) => String(s || '').trim().toLowerCase()).filter(Boolean))).slice(0, 50);
}

function cleanPlantilla(v: any, def: VistasPlantilla): VistasPlantilla {
  const asunto = String(v?.asunto ?? '').trim().slice(0, 300);
  let cuerpo = String(v?.cuerpo ?? '').replace(/\r\n/g, '\n').trim().slice(0, 5000);
  // Las plantillas guardadas antes de existir la firma terminaban con la
  // despedida escrita a mano: se pasa a {firma} para que la firma configurada
  // se aplique sin duplicarse.
  if (!cuerpo.includes('{firma}') && cuerpo.endsWith(DEFAULT_FIRMA)) {
    cuerpo = `${cuerpo.slice(0, -DEFAULT_FIRMA.length)}{firma}`;
  }
  return { asunto: asunto || def.asunto, cuerpo: cuerpo || def.cuerpo };
}

/** Normaliza lo que haya guardado en organizaciones.vistas_auto_config (o lo
 *  que mande el frontend) a una configuración completa con valores por defecto. */
export function normalizeVistasConfig(raw: any): VistasConfig {
  const mb = raw?.mailbox;
  const mailbox = mb && (mb.type === 'imap' || mb.type === 'gmail') && typeof mb.id === 'string' && mb.id
    ? { type: mb.type as 'imap' | 'gmail', id: mb.id }
    : null;
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(raw?.recordatorioHora || '')) ? String(raw.recordatorioHora) : '09:00';
  const palabras = cleanList(raw?.palabrasClave);
  return {
    mailbox,
    responsableUserId: raw?.responsableUserId ? String(raw.responsableUserId) : null,
    duracionMin: clampInt(raw?.duracionMin, 15, 600, 120),
    recordatorioDias: clampInt(raw?.recordatorioDias, 0, 30, 1),
    recordatorioHora: hora,
    palabrasClave: palabras.length ? palabras : DEFAULT_PALABRAS_CLAVE,
    remitentes: cleanList(raw?.remitentes),
    guardarAdjuntos: raw?.guardarAdjuntos !== false,
    responderAlAceptar: raw?.responderAlAceptar !== false,
    responderAlRechazar: raw?.responderAlRechazar !== false,
    recordatorioActivo: raw?.recordatorioActivo !== false,
    plantillaAceptar: cleanPlantilla(raw?.plantillaAceptar, DEFAULT_PLANTILLA_ACEPTAR),
    plantillaRechazar: cleanPlantilla(raw?.plantillaRechazar, DEFAULT_PLANTILLA_RECHAZAR),
    correo: cleanCorreoFormato(raw?.correo),
    appUrl: /^https?:\/\/\S+$/i.test(String(raw?.appUrl || '')) ? String(raw.appUrl).replace(/\/$/, '') : null,
  };
}

// ── Zona horaria ─────────────────────────────────────────────────────────────
// El servidor corre en UTC, pero "10:30" en un señalamiento es hora de Madrid
// (con su horario de verano). Sin librerías: se calcula el desfase real de esa
// fecha concreta con Intl.

function madridOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Madrid', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** 'YYYY-MM-DD' + 'HH:MM' en hora de Madrid → instante real (Date). */
export function madridLocalToDate(ymd: string, hm: string): Date | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  const tm = /^(\d{1,2}):(\d{2})$/.exec(hm);
  if (!dm || !tm) return null;
  const guess = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), Number(tm[1]), Number(tm[2]));
  let ts = guess - madridOffsetMinutes(new Date(guess)) * 60000;
  const off2 = madridOffsetMinutes(new Date(ts));
  ts = guess - off2 * 60000;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatMadrid(d: Date, opts: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...opts }).format(d);
}

/** Fecha 'YYYY-MM-DD' de un instante, vista en Madrid. */
export function madridYmd(d: Date): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return p; // en-CA ya da YYYY-MM-DD
}

function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Momento del recordatorio "preparar vista": N días antes de la fecha de
 *  preparación indicada en el correo (si la hay) o, si no, de la propia vista,
 *  a la hora configurada. Si ese momento ya pasó, se avisa en la próxima pasada. */
export function computeRecordatorioAt(fechaVista: Date, fechaPreparacionYmd: string | null, cfg: VistasConfig): Date | null {
  const base = fechaPreparacionYmd && /^\d{4}-\d{2}-\d{2}$/.test(fechaPreparacionYmd) ? fechaPreparacionYmd : madridYmd(fechaVista);
  return madridLocalToDate(addDaysYmd(base, -cfg.recordatorioDias), cfg.recordatorioHora);
}

// ── Detección: palabras clave ────────────────────────────────────────────────

export function fold(s: string): string {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function htmlToText(html: string): string {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

export function emailPlainText(row: any): string {
  const t = String(row?.body_text || '').trim();
  return (t || htmlToText(row?.body_html || '')).slice(0, 30000);
}

function parseAttachments(row: any): { filename: string; contentType: string; size: number }[] {
  try { return JSON.parse(row?.attachments_json || '[]') || []; } catch { return []; }
}

/** Adjuntos de verdad (escritos, resoluciones, escaneos...): sin los logos e
 *  iconos de las firmas (image001.png de Outlook, imágenes pequeñas), que
 *  también llegan como adjuntos. */
export function adjuntosReales(row: any): { filename: string; contentType: string; size: number }[] {
  return parseAttachments(row).filter((a) => {
    const tipo = String(a?.contentType || '').toLowerCase();
    const nombre = String(a?.filename || '');
    const esImagen = tipo.startsWith('image/') || /\.(png|jpe?g|gif|bmp|webp)$/i.test(nombre);
    if (!esImagen) return true;
    const firma = /^(image|img|outlook|logo|firma|signature)[-_ ]?[0-9a-f-]*\./i.test(nombre);
    return !firma && Number(a?.size || 0) >= 60 * 1024;
  });
}

function matchesKeywords(text: string, palabras: string[]): boolean {
  const t = fold(text);
  return palabras.some((p) => {
    const k = fold(p).trim();
    if (!k) return false;
    // Palabra completa: "vista" no debe disparar con "revista" ni "entrevista".
    const re = new RegExp(`(^|[^a-z0-9])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
    return re.test(t);
  });
}

/** Correos de herramientas de IA (ChatGPT, Claude, Gemini...): resúmenes,
 *  conversaciones compartidas o tareas programadas que pueden hablar de una
 *  vista con sus autos y su fecha, pero nunca son un señalamiento (30/11/2026:
 *  dos correos de ChatGPT entraron como vistas). */
const DOMINIOS_IA = ['openai.com', 'chatgpt.com', 'anthropic.com', 'claude.ai', 'claude.com', 'perplexity.ai', 'gemini.google.com', 'deepseek.com', 'mistral.ai'];
const NOMBRES_IA = /\b(chatgpt|openai|claude|anthropic|gemini|copilot|perplexity|deepseek)\b/i;
export function esRemitenteIA(fromEmail: string | null | undefined, fromName?: string | null): boolean {
  const f = String(fromEmail || '').trim().toLowerCase();
  const dominio = f.split('@')[1] || '';
  if (DOMINIOS_IA.some((d) => dominio === d || dominio.endsWith(`.${d}`))) return true;
  // "ChatGPT <noreply@...>" desde otro dominio de envío; una persona que se
  // llame así no escribe desde un noreply.
  return NOMBRES_IA.test(String(fromName || '')) && /^(no-?reply|noreply|notifications?|updates?|mail|hello|team)\b/.test(f);
}

function matchesSender(fromEmail: string, remitentes: string[]): boolean {
  if (!remitentes.length) return true;
  const f = String(fromEmail || '').toLowerCase();
  return remitentes.some((r) => (r.includes('@') ? f === r : f.endsWith(`@${r.replace(/^@/, '')}`) || f.endsWith(`.${r.replace(/^@/, '')}`)));
}

// ── Extracción de datos ──────────────────────────────────────────────────────

export interface VistaDatos {
  es_vista: boolean;
  tipo_acto: string | null;
  fecha_vista: string | null;   // YYYY-MM-DD (Madrid)
  hora_vista: string | null;    // HH:MM (Madrid)
  duracion_min: number | null;
  juzgado: string | null;
  sala: string | null;
  direccion: string | null;
  /** Municipio de la sede (o la provincia deducida del NIG). */
  localidad: string | null;
  /** El correo comunica que un señalamiento se suspende / cancela / queda sin efecto. */
  cancelada: boolean;
  /** El correo comunica que la vista CAMBIA de fecha/hora (aunque no diga la nueva). */
  cambio_fecha: boolean;
  num_autos: string | null;
  nig: string | null;
  tipo_procedimiento: string | null;
  partes: string | null;
  cliente: string | null;
  contrario: string | null;
  fecha_preparacion: string | null;
  modalidad: string | null;
  enlace_telematico: string | null;
  resumen: string | null;
  /** Por qué la IA dice que es (o no) una vista. */
  motivo?: string | null;
  /** 0-100: lo segura que está la IA de que es un señalamiento. */
  confianza?: number | null;
}

const EMPTY_DATOS: VistaDatos = {
  es_vista: false, tipo_acto: null, fecha_vista: null, hora_vista: null, duracion_min: null,
  juzgado: null, sala: null, direccion: null, localidad: null, cancelada: false, cambio_fecha: false, num_autos: null, nig: null, tipo_procedimiento: null,
  partes: null, cliente: null, contrario: null, fecha_preparacion: null, modalidad: null,
  enlace_telematico: null, resumen: null,
};

// 30/11/2026: 2.0-flash y 1.5-flash ya no existen (404); con la cuota gratuita
// agotada en 2.5-flash se caía siempre a los patrones. Los mismos que idiomas.ts.
const GEMINI_MODELS = ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const MAX_INLINE_BYTES = 12 * 1024 * 1024;

// Google emite claves con el formato antiguo (AIzaSy…) y con el nuevo (AQ.…):
// basta con que haya una. Si no vale, la llamada falla y se usa el respaldo
// por patrones igualmente.
export function geminiAvailable(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim());
}

function str(v: any, max = 500): string | null {
  const s = v == null ? '' : String(v).trim();
  return s && s.toLowerCase() !== 'null' ? s.slice(0, max) : null;
}

function normYmd(v: any): string | null {
  const s = str(v, 20);
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

function normHm(v: any): string | null {
  const m = /^(\d{1,2})[:.h](\d{2})/.exec(String(v ?? '').trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function sanitizeDatos(raw: any): VistaDatos {
  return {
    es_vista: raw?.es_vista === true || raw?.es_vista === 'true',
    tipo_acto: str(raw?.tipo_acto, 120),
    fecha_vista: normYmd(raw?.fecha_vista),
    hora_vista: normHm(raw?.hora_vista),
    duracion_min: Number.isFinite(Number(raw?.duracion_min)) && Number(raw.duracion_min) > 0 ? Math.min(600, Math.round(Number(raw.duracion_min))) : null,
    juzgado: str(raw?.juzgado, 300),
    sala: str(raw?.sala, 120),
    direccion: str(raw?.direccion, 300),
    localidad: str(raw?.localidad, 120),
    cancelada: raw?.cancelada === true || raw?.cancelada === 'true',
    cambio_fecha: raw?.cambio_fecha === true || raw?.cambio_fecha === 'true',
    num_autos: str(raw?.num_autos, 120),
    nig: str(raw?.nig, 60),
    tipo_procedimiento: str(raw?.tipo_procedimiento, 200),
    partes: str(raw?.partes, 500),
    cliente: str(raw?.cliente, 200),
    contrario: str(raw?.contrario, 200),
    fecha_preparacion: normYmd(raw?.fecha_preparacion),
    modalidad: str(raw?.modalidad, 40),
    enlace_telematico: str(raw?.enlace_telematico, 500),
    resumen: str(raw?.resumen, 1500),
    motivo: str(raw?.motivo, 500),
    confianza: Number.isFinite(Number(raw?.confianza)) ? Math.max(0, Math.min(100, Math.round(Number(raw.confianza)))) : null,
  };
}

async function extractWithGemini(
  subject: string, from: string, text: string, adjuntos: string[],
  pdfs: { filename: string; contentType: string; content: Buffer }[],
): Promise<VistaDatos | null> {
  if (!geminiAvailable()) return null;
  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '');
  const hoy = madridYmd(new Date());
  const prompt = `Eres el asistente de un despacho de abogados en España. Hoy es ${hoy}.
Analiza el correo siguiente (y los PDF adjuntos, si los hay) y decide si comunica el SEÑALAMIENTO
de una vista, juicio, audiencia previa, comparecencia u otro acto procesal con fecha y hora al que
deba asistir un abogado del despacho. Boletines, publicidad, facturas o correos que solo mencionan
la palabra "vista" sin señalar un acto concreto NO son una vista.

LEE EL CONTEXTO, no solo las palabras: quién lo envía, a quién y para qué.
- SÍ es vista: lo comunica quien puede comunicarla: el juzgado o tribunal (cédula, diligencia,
  providencia, LexNET), el procurador, el colegio o un compañero/cliente que reenvía o avisa de un
  señalamiento real de un procedimiento concreto.
- NO es vista (es_vista = false), aunque cite autos, fechas y la palabra "vista":
  · correos de herramientas de IA o de programas (ChatGPT, OpenAI, Claude, Gemini, Copilot...):
    respuestas, resúmenes, conversaciones compartidas, tareas programadas, borradores generados;
  · notificaciones automáticas de aplicaciones, plataformas, CRM o agendas que no son del juzgado;
  · boletines, cursos, formación, casos prácticos, ejemplos o plantillas;
  · borradores, escritos o resúmenes que alguien prepara o comenta, sin comunicar un señalamiento.
- En la duda, si el remitente no es un órgano judicial, un procurador o una persona que comunica
  el señalamiento, es_vista = false.
Explica en "motivo" (una frase) por qué es o no es una vista. Si no estás segura, es_vista = false.

Devuelve SOLO este JSON (sin markdown), con null en lo que no aparezca:
{"es_vista": true|false,
 "motivo": "por qué es o no es una vista, según quién lo envía y qué comunica",
 "confianza": número de 0 a 100 (lo segura que estás de que comunica un señalamiento real),
 "tipo_acto": "vista|juicio oral|audiencia previa|comparecencia|...",
 "fecha_vista": "YYYY-MM-DD", "hora_vista": "HH:MM", "duracion_min": número|null,
 "juzgado": "órgano judicial COMPLETO: tipo, número/sección/plaza y localidad",
 "sala": "sala de vistas o despacho",
 "direccion": "dirección de la sede (calle y número, o edificio: Ciudad de la Justicia, Palacio de Justicia...)",
 "localidad": "municipio donde está la sede",
 "cancelada": true|false,
 "cambio_fecha": true|false,
 "num_autos": "número de procedimiento, p.ej. 123/2026", "nig": "NIG",
 "tipo_procedimiento": "p.ej. Juicio verbal", "partes": "demandante contra demandado",
 "cliente": "parte a la que representa el despacho si se deduce", "contrario": "parte contraria",
 "fecha_preparacion": "YYYY-MM-DD solo si el correo indica expresamente cuándo preparar la vista o un plazo para prepararla",
 "modalidad": "presencial|telematica", "enlace_telematico": "url si la hay",
 "resumen": "1-2 frases en español"}

DÓNDE SE CELEBRA (pon especial cuidado, el abogado tiene que saber a qué sede ir):
- "juzgado" debe ser el órgano completo, p.ej. "Juzgado de Primera Instancia nº 3 de Murcia",
  "Tribunal de Instancia de Orihuela, Sección Civil, Plaza nº 2", "Audiencia Provincial de Alicante, Sección 9ª".
- Búscalo en TODO: asunto, cuerpo, membrete y pie de los PDF, sello, firma del Letrado de la
  Administración de Justicia, encabezado de la cédula o diligencia de ordenación.
- Abreviaturas habituales: "PLAZA 16 MURCIA" = "Tribunal de Instancia de Murcia, Plaza nº 16";
  "JPI 3" = "Juzgado de Primera Instancia nº 3"; "JS" = Juzgado de lo Social; "JCA" = Contencioso-Administrativo.
- "direccion" y "localidad": de la sede del órgano (pie de página de las resoluciones, "Sede:", "Domicilio:").
- No inventes: si no aparece, null.

"cancelada" = true SOLO si el correo comunica que un señalamiento ya hecho se SUSPENDE, se CANCELA,
se ANULA o queda SIN EFECTO, sin hablar de moverlo a otro día.
"cambio_fecha" = true si comunica que la vista CAMBIA de fecha u hora (cambio de fecha, aplazamiento,
traslado, reprogramación, se adelanta, se retrasa, nuevo señalamiento), AUNQUE no diga la fecha nueva.
Un cambio de fecha NUNCA es "cancelada".
"fecha_vista" = la fecha NUEVA del acto. Si el correo solo menciona la fecha antigua (la que se
cambia o se cancela) y no da la nueva, "fecha_vista" = null.

Remitente: ${from}
Asunto: ${subject}
Adjuntos: ${adjuntos.length ? adjuntos.join(', ').slice(0, 1000) : 'ninguno'}
Cuerpo:
${text.slice(0, 20000)}`;

  const parts: any[] = [{ text: prompt }];
  let inlineBytes = 0;
  for (const pdf of pdfs) {
    if (inlineBytes + pdf.content.length > MAX_INLINE_BYTES) break;
    inlineBytes += pdf.content.length;
    parts.push({ inlineData: { mimeType: 'application/pdf', data: pdf.content.toString('base64') } });
  }

  for (const modelName of GEMINI_MODELS) {
    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await model.generateContent({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' },
      } as any);
      const raw = result.response.text().trim().replace(/^```json?\s*/i, '').replace(/```\s*$/i, '').trim();
      return sanitizeDatos(JSON.parse(raw));
    } catch { /* siguiente modelo */ }
  }
  return null;
}

const MESES: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7,
  agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

/** Mes por nombre completo o abreviado ("nov", "nov.", "sept", "noviembre"). */
function mesDe(token: string | undefined): number | null {
  const t = fold(String(token || '')).replace(/\.$/, '');
  if (!t) return null;
  if (MESES[t]) return MESES[t];
  const abrev: Record<string, number> = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, set: 9, oct: 10, nov: 11, dic: 12 };
  return abrev[t] || null;
}

function fechaValida(y: number, m: number, d: number): string | null {
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // 31 de noviembre, etc.
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** Año de una fecha sin año: la próxima vez que llegue (hoy incluido). */
function anioProximo(hoyYmd: string, mes: number, dia: number): number {
  const [y] = hoyYmd.split('-').map(Number);
  const md = `${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
  return md >= hoyYmd.slice(5) ? y : y + 1;
}

/** Fecha NUEVA en un correo de cambio de fecha, aunque venga incompleta:
 *  "del día 3 de nov al 4 a la misma hora", "del 03/11 al 04/11 a las 11:00",
 *  "se traslada al día 4", "pasa al 4 de noviembre". Lo que falte (mes, año,
 *  hora) se toma de la vista actual. 08/10/2026: sin IA, "Del dia 3 de nov al
 *  4 a la misma hora" se quedaba sin fecha. */
export function extraerNuevaFecha(texto: string, anterior: Date | null): { ymd: string; hm: string | null } | null {
  const f = fold(texto);
  const hoy = madridYmd(new Date());
  const [ay, am, ad] = (anterior ? madridYmd(anterior) : hoy).split('-').map(Number);
  const horaAnterior = anterior ? formatMadrid(anterior, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : null;
  const horaTras = (idx: number): string | null => {
    const cola = f.slice(idx, idx + 70);
    if (/misma hora/.test(cola)) return horaAnterior;
    const m = /(?:a\s+las|a\s+la|las|,)?\s*(\d{1,2})[:.h](\d{2})/.exec(cola);
    return m ? normHm(`${m[1]}:${m[2]}`) : horaAnterior;
  };
  const DIA = String.raw`(?:dia\s+)?(\d{1,2})(?:\s*[/.-]\s*(\d{1,2})(?:\s*[/.-]\s*(\d{2,4}))?|\s+de\s+([a-z]+)\.?(?:\s+(?:de|del)\s+(\d{4}))?)?`;
  const construir = (d: string, mNum?: string, yNum?: string, mTxt?: string, yTxt?: string, mesDefecto?: number, anioDefecto?: number) => {
    const mes = mNum ? Number(mNum) : mTxt ? mesDe(mTxt) : (mesDefecto || null);
    if (!mes) return null;
    let anio = yNum ? Number(yNum.length === 2 ? `20${yNum}` : yNum) : yTxt ? Number(yTxt) : (anioDefecto || anioProximo(hoy, mes, Number(d)));
    return fechaValida(anio, mes, Number(d));
  };

  // 1) "del X ... al Y": la nueva es la segunda.
  const reDelAl = new RegExp(String.raw`\bdel?\s+${DIA}\s+(?:al|a|para el|hasta el)\s+${DIA}`, 'g');
  for (let m; (m = reDelAl.exec(f));) {
    const mesX = m[2] ? Number(m[2]) : mesDe(m[4]) || am;
    const anioX = m[3] ? Number(m[3].length === 2 ? `20${m[3]}` : m[3]) : m[5] ? Number(m[5]) : ay;
    // Si Y no dice el mes: el de X (o el siguiente si Y < X: "del 30 al 2").
    let mesY = m[7] ? Number(m[7]) : mesDe(m[9]) || mesX;
    let anioY = m[8] ? Number(m[8].length === 2 ? `20${m[8]}` : m[8]) : m[10] ? Number(m[10]) : anioX;
    if (!m[7] && !m[9] && Number(m[6]) < Number(m[1])) { mesY += 1; if (mesY > 12) { mesY = 1; anioY += 1; } }
    const ymd = fechaValida(anioY, mesY, Number(m[6]));
    if (ymd) return { ymd, hm: horaTras(m.index + m[0].length) };
  }
  // 2) "se traslada / pasa / se aplaza / nueva fecha ... (al|para el) Y".
  const reNueva = new RegExp(String.raw`\b(?:traslad\w*|pasa\w*|aplaz\w*|cambi\w*|resenal\w*|senal\w*|nueva fecha|reprogram\w*)\b[^.\n]{0,60}?\b(?:al|para el|el)\s+${DIA}`, 'g');
  for (let m; (m = reNueva.exec(f));) {
    const ymd = construir(m[1], m[2], m[3], m[4], m[5], am, ay);
    // No vale la propia fecha antigua ("la vista del día 3...").
    if (ymd && !(anterior && ymd === madridYmd(anterior))) return { ymd, hm: horaTras(m.index + m[0].length) };
  }
  void ad;
  return null;
}

/** Respaldo sin IA (Gemini no configurado o caído): busca la primera fecha
 *  futura acompañada de una hora, más autos/NIG/juzgado por patrones típicos
 *  de las cédulas de citación. Menos fino que la IA, pero el abogado siempre
 *  revisa y puede corregir los datos antes de aceptar. */
export function extractWithPatterns(subject: string, text: string): VistaDatos {
  const src = `${subject}\n${text}`;
  const f = fold(src);
  const today = madridYmd(new Date());
  const candidates: { ymd: string; hm: string | null; idx: number }[] = [];

  const timeAfter = (idx: number): string | null => {
    const tail = f.slice(idx, idx + 60);
    const m = /(?:a\s+las|las|,)?\s*(\d{1,2})[:.h](\d{2})\s*(?:h|horas|hrs)?/.exec(tail);
    return m ? normHm(`${m[1]}:${m[2]}`) : null;
  };

  const reNum = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g;
  for (let m; (m = reNum.exec(f));) {
    const ymd = normYmd(`${m[1]}/${m[2]}/${m[3]}`);
    if (ymd) candidates.push({ ymd, hm: timeAfter(m.index + m[0].length), idx: m.index });
  }
  // "3 de noviembre de 2026", "3 de nov.", "3 de noviembre" (sin año: la próxima vez que llegue esa fecha).
  const reTxt = /\b(\d{1,2})\s+de\s+([a-z]+)\.?(?:\s+(?:de|del)\s+(\d{4}))?/g;
  for (let m; (m = reTxt.exec(f));) {
    const mes = mesDe(m[2]);
    if (!mes) continue;
    const anio = m[3] ? Number(m[3]) : anioProximo(today, mes, Number(m[1]));
    const ymd = fechaValida(anio, mes, Number(m[1]));
    if (ymd) candidates.push({ ymd, hm: timeAfter(m.index + m[0].length), idx: m.index });
  }

  const futuras = candidates.filter((c) => c.ymd >= today).sort((a, b) => (Number(!!b.hm) - Number(!!a.hm)) || a.idx - b.idx);
  const best = futuras[0] || null;

  const autos = /(?:autos|procedimiento|p\.?\s?o\.?|juicio verbal|ejecuci[oó]n|n[ºo°]\s*proc\.?)[^0-9]{0,25}(\d{1,6}\s*\/\s*\d{2,4})/i.exec(src);
  const nig = /\bNIG[:.\s]*([0-9A-Z]{8,25})/i.exec(src);
  const lugar = extraerLugar(src);

  // Sin IA no se entiende el contexto: además de fecha futura, hace falta la
  // hora y algo propio de un juzgado (órgano o NIG). Un texto que solo cita
  // unos autos y una fecha (p.ej. un resumen hecho con ChatGPT) no basta.
  return {
    ...EMPTY_DATOS,
    es_vista: Boolean(best?.hm && (lugar.juzgado || nig)),
    tipo_acto: /audiencia previa/.test(f) ? 'audiencia previa' : /\bvista\b/.test(f) ? 'vista' : /juicio/.test(f) ? 'juicio' : /comparecencia/.test(f) ? 'comparecencia' : 'vista',
    fecha_vista: best?.ymd || null,
    hora_vista: best?.hm || null,
    juzgado: lugar.juzgado,
    sala: lugar.sala,
    direccion: lugar.direccion,
    localidad: lugar.localidad,
    cancelada: esTextoDeCancelacion(src),
    num_autos: autos ? autos[1].replace(/\s+/g, '') : null,
    nig: nig ? nig[1] : null,
  };
}

// ── Dónde se celebra ─────────────────────────────────────────────────────────

/** Provincia según el NIG: sus dos primeras cifras son el código INE de la
 *  provincia del órgano (p.ej. 30030… → Murcia). */
const PROVINCIAS_INE: Record<string, string> = {
  '01': 'Álava', '02': 'Albacete', '03': 'Alicante', '04': 'Almería', '05': 'Ávila', '06': 'Badajoz',
  '07': 'Illes Balears', '08': 'Barcelona', '09': 'Burgos', '10': 'Cáceres', '11': 'Cádiz', '12': 'Castellón',
  '13': 'Ciudad Real', '14': 'Córdoba', '15': 'A Coruña', '16': 'Cuenca', '17': 'Girona', '18': 'Granada',
  '19': 'Guadalajara', '20': 'Gipuzkoa', '21': 'Huelva', '22': 'Huesca', '23': 'Jaén', '24': 'León',
  '25': 'Lleida', '26': 'La Rioja', '27': 'Lugo', '28': 'Madrid', '29': 'Málaga', '30': 'Murcia',
  '31': 'Navarra', '32': 'Ourense', '33': 'Asturias', '34': 'Palencia', '35': 'Las Palmas', '36': 'Pontevedra',
  '37': 'Salamanca', '38': 'Santa Cruz de Tenerife', '39': 'Cantabria', '40': 'Segovia', '41': 'Sevilla',
  '42': 'Soria', '43': 'Tarragona', '44': 'Teruel', '45': 'Toledo', '46': 'Valencia', '47': 'Valladolid',
  '48': 'Bizkaia', '49': 'Zamora', '50': 'Zaragoza', '51': 'Ceuta', '52': 'Melilla',
};

export function provinciaPorNig(nig: string | null | undefined): string | null {
  const n = normalizeNig(nig);
  if (!n || !/^\d{2}/.test(n)) return null;
  const p = PROVINCIAS_INE[n.slice(0, 2)];
  return p ? `Provincia de ${p} (según el NIG)` : null;
}

const capitalizar = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase())
  .replace(/\b(De|Del|La|Las|Los|El|Y|E)\b/g, (w) => w.toLowerCase()).replace(/^./, (c) => c.toUpperCase());

// Palabras que siguen a la ciudad en asuntos tipo "PLAZA 16 MURCIA AUTOS 945/2023".
const NO_CIUDAD = new Set(['AUTOS', 'NIG', 'VISTA', 'VISTAS', 'PROCEDIMIENTO', 'JUICIO', 'SALA', 'A', 'LAS', 'DIA', 'DÍA', 'EL', 'HORA', 'HORAS', 'EXP', 'EXPEDIENTE', 'SECCION', 'SECCIÓN', 'CIVIL', 'PENAL', 'SOCIAL', 'NUM', 'NÚM']);

/** Localidad al final del nombre de un órgano: "... nº 3 de Murcia" → Murcia. */
export function localidadDeJuzgado(juzgado: string | null | undefined): string | null {
  const partes = String(juzgado || '').split(',')[0].split(/\s+de\s+/i);
  if (partes.length < 2) return null;
  const ult = partes[partes.length - 1].trim().replace(/[.;:]+$/, '');
  if (!ult || /\d/.test(ult) || ult.length > 40) return null;
  if (/^(primera|lo|la|instancia|instrucci|violencia|menores|vigilancia|paz|guardia)/i.test(ult)) return null;
  return capitalizar(ult);
}

/** Juzgado, sala, dirección y localidad por patrones (sin IA). */
export function extraerLugar(src: string): { juzgado: string | null; sala: string | null; direccion: string | null; localidad: string | null } {
  let juzgado: string | null = null;

  // "Tribunal de Instancia de Orihuela, Sección Civil, Plaza nº 2" (Ley 1/2025).
  const ti = /Tribunal\s+de\s+Instancia\s+de\s+([A-Za-zÁÉÍÓÚÑáéíóúñ'’ -]{2,40}?)(?=\s*[,.\n]|\s+Secci|\s+Plaza|$)(?:[,.]?\s*Secci[oó]n\s+(?:de\s+)?([A-Za-zÁÉÍÓÚÑáéíóúñ ]{2,40}?)(?=\s*[,.\n]|\s+Plaza|$))?(?:[,.]?\s*Plaza\s+n?[ºo°.]*\s*(\d{1,3}))?/i.exec(src);
  if (ti) {
    juzgado = `Tribunal de Instancia de ${capitalizar(ti[1].trim())}${ti[2] ? `, Sección ${capitalizar(ti[2].trim())}` : ''}${ti[3] ? `, Plaza nº ${ti[3]}` : ''}`;
  }
  // Abreviatura del asunto: "PLAZA 16 MURCIA" = Plaza nº 16 del Tribunal de Instancia de Murcia.
  if (!juzgado) {
    const pz = /\bPLAZA\s+(?:N[ºO°.]*\s*)?(\d{1,3})\s+(?:DE\s+)?((?:[A-ZÁÉÍÓÚÑ]{2,}\s*){1,3})/.exec(src);
    if (pz) {
      const ciudad = pz[2].trim().split(/\s+/).filter((w, i, arr) => !arr.slice(0, i + 1).some((x) => NO_CIUDAD.has(x)));
      if (ciudad.length) juzgado = `Tribunal de Instancia de ${capitalizar(ciudad.join(' '))}, Plaza nº ${pz[1]}`;
    }
  }
  // Juzgado / Audiencia / Tribunal Superior: el punto corta salvo en "n.º 2", y
  // la coma solo si no sigue "Sección".
  if (!juzgado) {
    const jz = /((?:Juzgado|Tribunal\s+Superior|Audiencia\s+Provincial|Audiencia\s+Nacional)\s+(?:[^\n.;,]|\.(?=\s*[º°ª0-9])|,(?=\s*Secci))*)/i.exec(src);
    if (jz && jz[1].trim().length > 10) juzgado = jz[1].trim().replace(/\s+/g, ' ').slice(0, 300);
  }
  // Siglas: "JPI 3 de Murcia", "JPII nº 2 Orihuela".
  if (!juzgado) {
    const sig = /\b(JPII|JPI|JI|JS|JCA|JM|JVM)\s*(?:n[ºo°.]*\s*)?(\d{1,3})(?:\s+(?:de\s+)?([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}))?/.exec(src);
    if (sig) {
      const tipos: Record<string, string> = {
        JPII: 'Juzgado de Primera Instancia e Instrucción', JPI: 'Juzgado de Primera Instancia', JI: 'Juzgado de Instrucción',
        JS: 'Juzgado de lo Social', JCA: 'Juzgado de lo Contencioso-Administrativo', JM: 'Juzgado de lo Mercantil', JVM: 'Juzgado de Violencia sobre la Mujer',
      };
      const ciudad = sig[3] && !NO_CIUDAD.has(sig[3].toUpperCase()) ? ` de ${capitalizar(sig[3])}` : '';
      juzgado = `${tipos[sig[1]]} nº ${sig[2]}${ciudad}`;
    }
  }

  const sala = /\b(Sala\s+(?:de\s+vistas\s+)?(?:n[ºo°.]*\s*)?[0-9A-Z]{1,4})\b/i.exec(src);

  // Sede: edificio conocido o calle con número.
  const edificio = /((?:Ciudad|Palacio)\s+de\s+(?:la\s+)?Justicia(?:\s+de\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/i.exec(src);
  const calle = /\b((?:C\/|Calle|Avda\.?|Avenida|Paseo|P[ºo]\.?|Ronda|Gran\s+V[ií]a|Plaza\s+de|Pza\.?\s+de|Carretera|Ctra\.?)\s*[A-Za-zÁÉÍÓÚÑáéíóúñ0-9ºª.,'’ -]{3,80}?\d{1,4}[A-Za-z]?(?:[,\s-]+\d{5}\s+[A-Za-zÁÉÍÓÚÑáéíóúñ ]{2,30})?)/.exec(src);
  const direccion = [edificio?.[1], calle?.[1]].filter(Boolean).map((s) => s!.trim().replace(/[,\s]+$/, '')).join(', ') || null;

  // Localidad: del nombre del órgano, o del código postal ("03300 - ORIHUELA").
  let localidad = localidadDeJuzgado(juzgado);
  if (!localidad) {
    const cp = /\b(?:0[1-9]|[1-4]\d|5[0-2])\d{3}\s*[-–]?\s*([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]{2,}(?:\s+(?:de\s+)?[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ]{2,})?)/.exec(src);
    if (cp && !NO_CIUDAD.has(cp[1].toUpperCase())) localidad = capitalizar(cp[1]);
  }

  return { juzgado, sala: sala ? sala[1].trim() : null, direccion: direccion ? direccion.slice(0, 300) : null, localidad };
}

// ── Cancelaciones ────────────────────────────────────────────────────────────

/** Dónde se celebra, por orden: lo que lea la IA, los patrones del correo, el
 *  juzgado de la vista anterior o del expediente con esos autos, y como mínimo
 *  la provincia del NIG. */
export function completarLugar(datos: VistaDatos, texto: string, relacion: Relacion | null): void {
  const p = extraerLugar(texto);
  datos.juzgado = datos.juzgado || p.juzgado || relacion?.vista?.juzgado || relacion?.expediente?.juzgado || null;
  datos.sala = datos.sala || p.sala;
  datos.direccion = datos.direccion || p.direccion;
  datos.localidad = datos.localidad || p.localidad || localidadDeJuzgado(datos.juzgado) || provinciaPorNig(datos.nig);
}

/** El texto comunica que la vista cambia de fecha u hora, aunque no diga la
 *  nueva (08/10/2026: "Cambiamos de fecha la vista del 3 de nov" se tomó por
 *  una cancelación). */
export function esTextoDeCambioFecha(texto: string): boolean {
  const f = fold(texto);
  return /\b(cambi\w*\s+(de\s+)?(la\s+)?(fecha|hora|dia)|cambio de (fecha|hora|dia|senalamiento)|nueva (fecha|hora)|nuevo senalamiento|aplaza\w*|aplazamiento|traslad\w*\s+(la\s+|el\s+)?(vista|juicio|senalamiento|acto)|reprogram\w*|resenala\w*|se (vuelve a )?senala (nuevamente|de nuevo)|adelant\w*\s+(la\s+)?(vista|hora|fecha)|retras\w*\s+(la\s+)?(vista|hora|fecha)|modific\w*\s+(la\s+|el\s+)?(fecha|hora|senalamiento))\b/.test(f);
}

/** El texto comunica que un señalamiento se suspende, cancela o queda sin
 *  efecto (y NO que cambia de fecha). */
export function esTextoDeCancelacion(texto: string): boolean {
  const f = fold(texto);
  if (esTextoDeCambioFecha(texto)) return false;
  const cancel = /\b(suspend\w*|suspension\w*|sin efecto|desconvoca\w*|cancela\w*|anula\w*|se deja sin|queda sin)\b/;
  const acto = /\b(vista|senalamiento|senalad\w*|juicio|audiencia|comparecencia|acto)\b/;
  const m = cancel.exec(f);
  if (!m) return false;
  // La palabra de cancelación tiene que ir cerca del acto ("se suspende la vista", "vista ... queda sin efecto").
  const zona = f.slice(Math.max(0, m.index - 120), m.index + 120);
  if (!acto.test(zona)) return false;
  // "...y se señala nuevamente para el día 20/11" → es un cambio de fecha, no una cancelación.
  if (/\b(nuevo senalamiento|nueva fecha|se (vuelve a )?senala (nuevamente|de nuevo|para)|nuevamente senalad\w*|queda(ndo)? senalad\w* para|se resenala)\b/.test(f)) return false;
  // "se aplaza la vista del 12/10 al 20/11" → también es un cambio de fecha.
  if (/\baplaza\w*[^.]{0,100}?\b(al|para el|hasta el)\s+(dia\s+)?\d{1,2}(\s+de\s+[a-z]+|[/.-]\d{1,2})/.test(f)) return false;
  return true;
}

/** ¿Este correo cancela la vista ya aceptada de esos autos? Mismo día (si el
 *  correo trae fecha) — si trae otra fecha, es un cambio o una vista distinta. */
export function cancelaVista(datos: VistaDatos, texto: string, vista: { fecha_vista: string } | null | undefined): boolean {
  if (!vista) return false;
  // Si habla de cambiar la fecha, es un cambio aunque la IA diga "cancelada".
  if (datos.cambio_fecha || esTextoDeCambioFecha(texto)) return false;
  if (!datos.cancelada && !esTextoDeCancelacion(texto)) return false;
  if (!datos.fecha_vista) return true;
  return madridYmd(new Date(vista.fecha_vista)) === datos.fecha_vista;
}

// ── Hueco en la agenda ───────────────────────────────────────────────────────

export interface AgendaConflict {
  id: string;
  title: string;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
  type: string;
}

/** Eventos de la Agenda del abogado (propios o en los que figura como
 *  usuario relacionado) que se solapan con la franja de la vista. Los de
 *  "todo el día" cuentan si caen ese mismo día en Madrid (vacaciones, fuera
 *  de la oficina...). */
export async function findAgendaConflicts(
  organizacionId: string, userId: string | null, start: Date, duracionMin: number, excludeEventIds: string[] = [],
): Promise<AgendaConflict[]> {
  if (!userId) return [];
  const end = new Date(start.getTime() + duracionMin * 60000);
  const { rows } = await pool.query(
    `SELECT id, title, start_at, end_at, all_day, type
       FROM agenda_events
      WHERE organizacion_id = $1
        AND (user_id = $2 OR related_user_id = $2)
        AND status <> 'cancelado'
        AND NOT (id = ANY($6::uuid[]))
        AND (
          (NOT all_day AND start_at < $4 AND COALESCE(end_at, start_at + interval '1 hour') > $3)
          OR (all_day AND (start_at AT TIME ZONE 'Europe/Madrid')::date <= $5::date
                      AND (COALESCE(end_at, start_at) AT TIME ZONE 'Europe/Madrid')::date >= $5::date)
        )
      ORDER BY start_at ASC
      LIMIT 20`,
    [organizacionId, userId, start, end, madridYmd(start), excludeEventIds],
  );
  return rows.map((r: any) => ({
    id: r.id, title: r.title, start_at: r.start_at, end_at: r.end_at, all_day: r.all_day, type: r.type,
  }));
}

// ── Plantillas de correo ─────────────────────────────────────────────────────

function escapeHtml(s: string): string {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface PlantillaVars {
  asunto_original: string;
  fecha: string;
  hora: string;
  juzgado: string;
  autos: string;
  abogado: string;
  despacho: string;
  mensaje: string;
}

function fillTemplate(tpl: string, vars: PlantillaVars, firma = DEFAULT_FIRMA): string {
  const map: Record<string, string> = {
    ...vars,
    juzgado_txt: vars.juzgado ? ` en ${vars.juzgado}` : '',
    autos_txt: vars.autos ? ` (autos ${vars.autos})` : '',
  };
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (all, key) => (key in map ? map[key] : all));
  // La firma admite a su vez {abogado}, {despacho}...
  map.firma = fill(firma);
  return fill(tpl);
}

export function renderPlantilla(tpl: VistasPlantilla, vars: PlantillaVars, formato: VistasCorreoFormato = DEFAULT_CORREO_FORMATO): { asunto: string; html: string; texto: string } {
  const asunto = fillTemplate(tpl.asunto, vars).replace(/\s+/g, ' ').trim().slice(0, 900);
  // Un {mensaje} o una firma vacíos no deben dejar huecos de párrafos en blanco.
  // Con firma registrada (HTML), {firma} queda vacía en el texto y la firma se
  // añade al final del HTML (buildRespuestaHtml).
  const texto = fillTemplate(tpl.cuerpo, vars, formato.firmaHtml ? '' : formato.firma).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return { asunto, html: buildRespuestaHtml(texto, formato), texto };
}

export interface CorreoOriginal { from: string; fecha: Date | null; texto: string }

/** HTML final del correo de respuesta: el texto (ya revisado por el abogado)
 *  con la fuente, tamaño y color configurados y, si se pidió, el correo
 *  original citado debajo, como hace cualquier cliente de correo. */
export function buildRespuestaHtml(texto: string, formato: VistasCorreoFormato = DEFAULT_CORREO_FORMATO, original?: CorreoOriginal | null): string {
  const style = `font-family:${FUENTES_CORREO[formato.fuente] || FUENTES_CORREO.arial};font-size:${TAMANOS_CORREO[formato.tamano] || '14px'};color:${formato.color};line-height:1.5`;
  const parrafos = String(texto || '').replace(/\r\n/g, '\n').trim().split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`).join('\n');
  let cita = '';
  if (formato.citarOriginal && original && original.texto.trim()) {
    const cuando = original.fecha ? `El ${formatMadrid(original.fecha, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}, ` : '';
    const cuerpo = escapeHtml(original.texto.replace(/\r\n/g, '\n').trim().slice(0, 20000)).replace(/\n/g, '<br>');
    cita = `\n<p style="margin:16px 0 6px;color:#6b7280">${escapeHtml(`${cuando}${original.from} escribió:`)}</p>` +
      `\n<blockquote style="margin:0;padding-left:12px;border-left:3px solid #d1d5db;color:#6b7280">${cuerpo}</blockquote>`;
  }
  const firma = formato.firmaHtml ? `\n<div style="margin-top:12px">${formato.firmaHtml}</div>` : '';
  // Marca invisible de "respuesta automática de Dominica" (ver esRespuestaAutomatica).
  return `<!--${MARCA_RESPUESTA_AUTO}--><div data-${MARCA_RESPUESTA_AUTO}="1" style="${style}">\n${parrafos}${firma}${cita}\n</div>`;
}

// ── Destinatarios de los avisos ──────────────────────────────────────────────

/** Quién debe enterarse de una vista: el abogado responsable y, si no hay
 *  ninguno, el dueño del buzón que la recibió -- los únicos que pueden verla
 *  (ver canSeeVistas en vistasController.ts). */
function avisoDestinatarios(responsableUserId: string | null, mailboxOwner: string | null): string[] {
  return Array.from(new Set([responsableUserId || mailboxOwner].filter(Boolean) as string[]));
}

// ── Procesado de una organización ────────────────────────────────────────────

const MAX_EMAILS_PER_TICK = 15;

async function syncMailbox(organizacionId: string, cfg: VistasConfig): Promise<{ accountId: string | null; gmailProfileId: string | null; ownerUserId: string | null; syncError: string | null }> {
  const mb = cfg.mailbox!;
  if (mb.type === 'imap') {
    const { rows } = await pool.query(
      `SELECT * FROM email_accounts WHERE id = $1 AND organizacion_id = $2 AND active = true`,
      [mb.id, organizacionId],
    );
    if (!rows.length) throw new Error('La cuenta de correo configurada ya no existe, está desactivada o no pertenece a esta organización.');
    let syncError: string | null = null;
    try { await syncImapAccountRecord(rows[0], 'INBOX', 50); } catch (e: any) { syncError = e?.message || String(e); }
    return { accountId: rows[0].id, gmailProfileId: null, ownerUserId: rows[0].user_id, syncError };
  }
  const { rows } = await pool.query(
    `SELECT id, user_id FROM email_oauth_profiles WHERE id = $1 AND organizacion_id = $2`,
    [mb.id, organizacionId],
  );
  if (!rows.length) throw new Error('El perfil de Gmail configurado ya no existe o no pertenece a esta organización.');
  let syncError: string | null = null;
  try { await syncGmailProfileRecord(rows[0].id, rows[0].user_id, organizacionId, 'INBOX', 15); } catch (e: any) { syncError = e?.message || String(e); }
  return { accountId: null, gmailProfileId: rows[0].id, ownerUserId: rows[0].user_id, syncError };
}

// ── Procedimientos ya conocidos (mismo nº de autos o NIG) ────────────────────

/** "000945/2023", "945 / 2023", "945/23" → "945/2023". */
export function normalizeAutos(s?: string | null): string | null {
  const m = /(\d{1,7})\s*\/\s*(\d{2,4})/.exec(String(s || ''));
  if (!m) return null;
  const year = m[2].length === 2 ? `20${m[2]}` : m[2];
  if (year.length !== 4) return null;
  return `${parseInt(m[1], 10)}/${year}`;
}

export function normalizeNig(s?: string | null): string | null {
  // Sin la etiqueta: "NIG: 3003…" y "3003…" son el mismo NIG.
  const t = String(s || '').replace(/^\s*NIG\b[:.\s]*/i, '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return t.length >= 10 ? t : null;
}

/** Números de autos y NIG que aparecen en un texto. Las fechas (06/10/2026)
 *  no cuentan: el número no puede ir pegado a otra barra o cifra. */
export function extractProcedureRefs(text: string): { autos: string[]; nigs: string[] } {
  const autos = new Set<string>();
  const re = /(?<![\d/])(\d{1,7})\s*\/\s*(\d{4})(?![\d/])/g;
  for (let m; (m = re.exec(text));) {
    const y = Number(m[2]);
    if (y >= 1990 && y <= 2100) autos.add(`${parseInt(m[1], 10)}/${m[2]}`);
  }
  const nigs = new Set<string>();
  for (const m of text.matchAll(/\bNIG[:.\s]*([0-9A-Z]{10,25})/gi)) { const n = normalizeNig(m[1]); if (n) nigs.add(n); }
  for (const m of text.matchAll(/\b(\d{19})\b/g)) nigs.add(m[1]);
  return { autos: [...autos], nigs: [...nigs] };
}

export interface Relacion {
  autos: string | null;
  nig: string | null;
  expediente: { id: string; anio: number; num_exp: number; descripcion: string | null; num_autos: string | null; cliente_nombre: string | null; juzgado?: string | null } | null;
  vista: { id: string; fecha_vista: string; agenda_event_id: string | null; juzgado: string | null } | null;
}

/** Expediente de la organización con esos autos/NIG y, si la hay, su vista ya
 *  aceptada todavía por celebrar. */
export async function findRelacion(organizacionId: string, autosList: string[], nigs: string[]): Promise<Relacion | null> {
  const autos = [...new Set(autosList.map(normalizeAutos).filter(Boolean) as string[])];
  const nigSet = [...new Set(nigs.map(normalizeNig).filter(Boolean) as string[])];
  if (!autos.length && !nigSet.length) return null;

  const { rows: exps } = await pool.query(
    `SELECT id, anio, num_exp, descripcion, num_autos, nig, cliente_nombre, juzgado
       FROM expedientes
      WHERE organizacion_id = $1 AND (num_autos IS NOT NULL OR nig IS NOT NULL)
      ORDER BY updated_at DESC NULLS LAST
      LIMIT 5000`,
    [organizacionId],
  );
  const exp = exps.find((r: any) => autos.includes(normalizeAutos(r.num_autos) || '') || nigSet.includes(normalizeNig(r.nig) || '')) || null;

  const { rows: vistas } = await pool.query(
    `SELECT id, fecha_vista, agenda_event_id, expediente_id, datos->>'num_autos' AS autos, datos->>'juzgado' AS juzgado
       FROM vistas_solicitudes
      WHERE organizacion_id = $1 AND estado = 'aceptada' AND tipo = 'vista'
        AND fecha_vista > NOW() - interval '1 day'
      ORDER BY fecha_vista ASC`,
    [organizacionId],
  );
  const vista = vistas.find((v: any) => (exp && v.expediente_id === exp.id) || autos.includes(normalizeAutos(v.autos) || '')) || null;
  if (!exp && !vista) return null;
  return {
    autos: autos[0] || null,
    nig: nigSet[0] || null,
    expediente: exp ? { id: exp.id, anio: exp.anio, num_exp: exp.num_exp, descripcion: exp.descripcion, num_autos: exp.num_autos, cliente_nombre: exp.cliente_nombre, juzgado: exp.juzgado || null } : null,
    vista: vista ? { id: vista.id, fecha_vista: vista.fecha_vista, agenda_event_id: vista.agenda_event_id, juzgado: vista.juzgado } : null,
  };
}

/** Prefijo de los avisos que manda Dominica: si llegan al buzón vigilado no se
 *  vuelven a analizar (evita un bucle de avisos sobre avisos). */
export const AVISO_SUBJECT_PREFIX = '[Dominica]';

/** Marca de los correos que Dominica envía solo (ver buildRespuestaHtml y
 *  enviarRespuesta en vistasController.ts). */
export const MARCA_RESPUESTA_AUTO = 'vantia-auto-respuesta';
export const PREFIJO_MESSAGE_ID_AUTO = 'vantia-vistas-';

/** ¿Es una respuesta automática de Dominica que ha vuelto al buzón? Por su
 *  Message-ID, o porque la envía el propio buzón vigilado y lleva la marca en
 *  el HTML (Brevo, que es por donde salen en producción, pone su propio
 *  Message-ID). La marca dentro de una CITA de otro remitente no cuenta: la
 *  respuesta de un procurador que cita nuestro correo sí se analiza. */
export async function esRespuestaAutomatica(row: any): Promise<boolean> {
  const mid = String(row?.message_id || '').replace(/[<>]/g, '').toLowerCase();
  if (mid.startsWith(PREFIJO_MESSAGE_ID_AUTO)) return true;
  // La marca tiene que estar AL PRINCIPIO del correo (es nuestro propio
  // mensaje), no más abajo dentro de una cita de una respuesta escrita a mano.
  const inicio = String(row?.body_html || '')
    .replace(/<head[\s\S]*?<\/head>/i, '').replace(/<!doctype[^>]*>/i, '').replace(/<\/?(html|body)[^>]*>/gi, '')
    .trimStart();
  const pos = inicio.indexOf(MARCA_RESPUESTA_AUTO);
  if (pos < 0 || pos > 200) return false;
  const from = String(row?.from_email || '').trim().toLowerCase();
  if (!from) return false;
  const propio = row?.account_id
    ? (await pool.query(`SELECT 1 FROM email_accounts WHERE id = $1 AND lower(email) = $2`, [row.account_id, from])).rows.length > 0
    : row?.gmail_profile_id
      ? (await pool.query(`SELECT 1 FROM email_oauth_profiles WHERE id = $1 AND lower(email) = $2`, [row.gmail_profile_id, from])).rows.length > 0
      : false;
  return propio;
}

const CONFIANZA_MINIMA = 70;
const HORAS_ESPERA_IA = 24;
const MINUTOS_ENTRE_REINTENTOS = 30;
/** Correos que la IA no pudo leer: cuándo volver a intentarlo. */
const iaReintentos = new Map<string, number>();
function reintentarIaMasTarde(emailId: string) {
  iaReintentos.set(emailId, Date.now() + MINUTOS_ENTRE_REINTENTOS * 60_000);
}
/** Correos que todavía esperan a la IA (no se cogen en esta pasada). */
export function correosEsperandoIa(): string[] {
  const ahora = Date.now();
  return [...iaReintentos].filter(([, t]) => t > ahora).map(([id]) => id);
}
/** Tras HORAS_ESPERA_IA desde que llegó sin poder usar la IA: se decide sin ella. */
function iaAgotadaPara(emailId: string, row: any): boolean {
  const llegada = new Date(row?.created_at || row?.sent_at || Date.now()).getTime();
  const agotada = Date.now() - llegada > HORAS_ESPERA_IA * 3600_000;
  if (agotada) iaReintentos.delete(emailId);
  return agotada;
}

async function analyzeEmail(emailId: string, cfg: VistasConfig, organizacionId: string) {
  const row = await loadEmailContent(emailId);
  if (!row) return null;
  const text = emailPlainText(row);
  const attachments = parseAttachments(row);
  const haystack = `${row.subject || ''}\n${text}\n${attachments.map((a) => a.filename).join('\n')}`;
  const ignorar = { row, text, datos: null as VistaDatos | null, origen: 'filtro' as const, relacion: null as Relacion | null };

  // Los avisos de Dominica y sus respuestas/reenvíos ("Re: [Dominica] Vista por
  // confirmar...", 07/10/2026) nunca son vistas nuevas.
  if (String(row.subject || '').toLowerCase().includes(AVISO_SUBJECT_PREFIX.toLowerCase())) return ignorar;

  // Las respuestas automáticas de Dominica (aceptar / rechazar / cambio de fecha)
  // que vuelven al propio buzón tampoco: si no, se reprocesaban como una vista
  // y se volvía a mandar otra confirmación (09/10/2026).
  if (await esRespuestaAutomatica(row)) return ignorar;

  // Correos de herramientas de IA (ChatGPT...): nunca son un señalamiento.
  if (esRemitenteIA(row.from_email, row.from_name)) return ignorar;

  // Además de los correos "de vistas" (palabras clave), cualquier correo que
  // cite los autos o el NIG de un expediente de la organización: remisiones de
  // documentos, notificaciones, cambios de señalamiento...
  const refs = extractProcedureRefs(haystack);
  let relacion = await findRelacion(organizacionId, refs.autos, refs.nigs);
  const porPalabras = matchesSender(row.from_email, cfg.remitentes) && matchesKeywords(haystack, cfg.palabrasClave);
  if (!porPalabras && !relacion?.expediente) return ignorar;

  const pdfs: { filename: string; contentType: string; content: Buffer }[] = [];
  if (geminiAvailable()) {
    for (let i = 0; i < attachments.length && pdfs.length < 4; i++) {
      const a = attachments[i];
      const isPdf = /pdf/i.test(a.contentType || '') || /\.pdf$/i.test(a.filename || '');
      if (!isPdf || (a.size && a.size > MAX_INLINE_BYTES)) continue;
      try {
        const buf = await fetchEmailAttachmentBuffer(emailId, i);
        if (buf) pdfs.push(buf);
      } catch { /* adjunto ilegible: se analiza solo el cuerpo */ }
    }
  }

  let ia = await extractWithGemini(row.subject || '', `${row.from_name || ''} <${row.from_email || ''}>`, text, attachments.map((a) => a.filename).filter(Boolean), pdfs);
  if (!ia && geminiAvailable() && !iaAgotadaPara(emailId, row)) {
    // 30/11/2026: la IA no ha podido leerlo (cuota, caída...). Antes se decidía
    // por patrones y se colaba cualquier correo con "vista", autos y una fecha.
    // Ahora se espera y se vuelve a intentar; solo tras HORAS_ESPERA_IA horas sin IA
    // se usan los patrones (estrictos).
    reintentarIaMasTarde(emailId);
    return null;
  }
  iaReintentos.delete(emailId);
  // Solo es vista lo que la IA, entendiendo el correo, da por señalamiento seguro.
  if (ia && ia.es_vista && ia.confianza != null && ia.confianza < CONFIANZA_MINIMA) ia = { ...ia, es_vista: false };
  const datos = ia || extractWithPatterns(row.subject || '', text);
  // Los autos/NIG que lea la IA (p.ej. de un PDF adjunto) también cuentan.
  if (!relacion?.expediente && (datos.num_autos || datos.nig)) {
    relacion = (await findRelacion(organizacionId, [datos.num_autos || ''], [datos.nig || ''])) || relacion;
  }
  completarLugar(datos, `${row.subject || ''}\n${text}`, relacion);
  return { row, text, datos, origen: (ia ? 'ia' : 'patrones') as 'ia' | 'patrones', relacion };
}

/** Qué es el correo:
 *  - 'vista': señalamiento nuevo.
 *  - 'cambio': mismo procedimiento que una vista ya aceptada, con otra fecha.
 *  - 'documentacion': correo de un procedimiento con expediente (o el mismo
 *    señalamiento repetido): para añadir su documentación.
 *  - null: nada que hacer. */
/** Regla para proponer una vista (nueva o cambio de fecha): el correo tiene
 *  que contener la palabra "vista" Y un número de autos (en el texto o leído
 *  por la IA, p.ej. de un PDF). Así no se confunde con correos que solo
 *  comentan algo o que no son de un procedimiento concreto. */
export function cumpleReglaVista(texto: string, numAutosIA?: string | null): { ok: boolean; palabraVista: boolean; autos: string | null } {
  const palabraVista = matchesKeywords(texto, ['vista']);
  const autos = extractProcedureRefs(texto).autos[0] || normalizeAutos(numAutosIA);
  return { ok: palabraVista && Boolean(autos), palabraVista, autos };
}

export type TipoSolicitud = 'vista' | 'cambio' | 'documentacion' | 'cancelacion';

export function clasificarSolicitud(esVista: boolean, fechaVista: Date | null, relacion: Relacion | null): 'vista' | 'cambio' | 'documentacion' | null {
  if (esVista && fechaVista) {
    if (relacion?.vista) {
      const misma = Math.abs(new Date(relacion.vista.fecha_vista).getTime() - fechaVista.getTime()) < 60_000;
      return misma ? 'documentacion' : 'cambio';
    }
    return 'vista';
  }
  return relacion?.expediente ? 'documentacion' : null;
}

const TITULO_AVISO: Record<TipoSolicitud, string> = {
  cancelacion: 'Vista cancelada o suspendida',
  vista: 'Vista por confirmar',
  cambio: 'Cambio en una vista ya aceptada',
  documentacion: 'Nueva documentación de un procedimiento',
};

/** Aviso de una solicitud nueva: notificación push al abogado responsable (o,
 *  si no hay, al dueño del buzón) y campana (por la propia solicitud). */
/** Avisos ya enviados por correo recibido y persona ("messageId|userId"), por
 *  si dos organizaciones procesan el mismo correo a la vez. */
const avisosRecientes = new Map<string, number>();

/** Quién ya recibió aviso de ESTE correo desde otra solicitud (normalmente de
 *  otra organización que vigila el mismo buzón): 07/10/2026, el mismo buzón
 *  vigilado en Avalentia y en PRUEBA mandaba dos avisos de cada vista. */
export async function yaAvisados(solicitudId: string): Promise<{ messageId: string | null; usuarios: Set<string> }> {
  const { rows } = await pool.query(
    `SELECT me.message_id,
            ARRAY(SELECT DISTINCT COALESCE(o.responsable_user_id, o.mailbox_user_id)
                    FROM vistas_solicitudes o
                   WHERE o.message_id = me.message_id AND o.id <> me.id
                     AND o.created_at <= me.created_at AND o.estado <> 'ignorada') AS usuarios
       FROM vistas_solicitudes me WHERE me.id = $1`,
    [solicitudId],
  );
  const messageId = rows[0]?.message_id || null;
  return { messageId, usuarios: new Set(messageId ? (rows[0].usuarios || []).filter(Boolean) : []) };
}

async function avisarSolicitud(
  org: { id: string; nombre: string }, cfg: VistasConfig, solicitudId: string,
  tipo: TipoSolicitud, datos: VistaDatos, fechaVista: Date | null,
  conflictos: AgendaConflict[], relacion: Relacion | null, email: { subject: string | null; from: string | null; mailboxOwner: string | null },
) {
  const previos = await yaAvisados(solicitudId);
  const ahora = Date.now();
  for (const [k, t] of avisosRecientes) if (ahora - t > 15 * 60_000) avisosRecientes.delete(k);
  const destinatarios = avisoDestinatarios(cfg.responsableUserId, email.mailboxOwner).filter((u) => {
    if (previos.usuarios.has(u)) return false;
    if (!previos.messageId) return true;
    const k = `${previos.messageId}|${u}`;
    if (avisosRecientes.has(k)) return false;
    avisosRecientes.set(k, ahora);
    return true;
  });
  // La solicitud queda igualmente en Vistas (y en la campana) de esta organización.
  if (!destinatarios.length) return;
  const cuando = fechaVista ? `${formatMadrid(fechaVista, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : '';
  const procedimiento = relacion?.expediente
    ? `expediente ${relacion.expediente.anio}/${relacion.expediente.num_exp}${relacion.expediente.num_autos ? ` (autos ${relacion.expediente.num_autos})` : ''}`
    : (datos.num_autos ? `autos ${datos.num_autos}` : '');
  const titulo = tipo === 'vista' && conflictos.length ? `${TITULO_AVISO.vista} (choca con tu agenda)` : TITULO_AVISO[tipo];
  const resumen = tipo === 'cancelacion' && relacion?.vista
    ? `Se cancela la vista del ${formatMadrid(new Date(relacion.vista.fecha_vista), { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}${procedimiento ? ` (${procedimiento})` : ''}`
    : tipo === 'cambio' && relacion?.vista
    ? `La vista del ${formatMadrid(new Date(relacion.vista.fecha_vista), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })} pasaría al ${cuando}`
    : [cuando, datos.juzgado, procedimiento].filter(Boolean).join(' · ');

  await sendPushToUsers(destinatarios, {
    title: `${tipo === 'cancelacion' ? '🚫' : tipo === 'documentacion' ? '📎' : tipo === 'cambio' ? '🔁' : '⚖️'} ${titulo}`,
    body: resumen || (email.subject || ''),
    url: `/dashboard/vistas?id=${solicitudId}`,
    tag: `vista-${solicitudId}`,
    tipo: 'vista',
  });

  // 07/10/2026: el correo "[Dominica] Vista por confirmar" ya no se envía (lo pidió
  // el usuario): basta con la notificación y la campana / página Vistas.
}

async function processOrganizacion(org: { id: string; nombre: string; vistas_auto_config: any; vistas_auto_activated_at: Date }): Promise<string | null> {
  const cfg = normalizeVistasConfig(org.vistas_auto_config);
  if (!cfg.mailbox) return 'No hay ningún buzón configurado para vigilar.';

  const mb = await syncMailbox(org.id, cfg);
  const mailboxCond = mb.accountId ? 'e.account_id = $1' : 'e.gmail_profile_id = $1';

  const { rows: candidatos } = await pool.query(
    `SELECT e.id
       FROM emails e
      WHERE ${mailboxCond}
        AND e.folder = 'INBOX'
        AND NOT e.is_draft
        -- "Nuevo" = guardado en Dominica después de activar (created_at) y con
        -- fecha de envío como mucho 1 h anterior (correos entregados con
        -- retraso). Antes solo contaba la fecha del remitente, y un correo
        -- fechado un minuto antes de activar pero entregado después se perdía.
        -- La fecha de envío sigue excluyendo el histórico que la sincronización
        -- automática de carpetas va bajando (correos de hace semanas).
        AND e.created_at >= $2
        AND COALESCE(e.sent_at, e.created_at) >= $2::timestamptz - interval '1 hour'
        AND NOT EXISTS (SELECT 1 FROM vistas_solicitudes vs WHERE vs.email_id = e.id)
        AND NOT (e.id = ANY($3::uuid[]))
      ORDER BY COALESCE(e.sent_at, e.created_at) ASC
      LIMIT ${MAX_EMAILS_PER_TICK}`,
    [mb.accountId || mb.gmailProfileId, org.vistas_auto_activated_at, correosEsperandoIa()],
  );

  for (const { id: emailId } of candidatos) {
    let analysis: Awaited<ReturnType<typeof analyzeEmail>> = null;
    try {
      analysis = await analyzeEmail(emailId, cfg, org.id);
    } catch (e: any) {
      // No se pudo ni leer el correo (credenciales, red...): se reintentará en
      // la siguiente pasada, no se marca como procesado.
      console.warn('[vistas] no se pudo analizar el correo', emailId, e?.message || e);
      continue;
    }
    if (!analysis) continue;
    const { row, text, datos, origen, relacion } = analysis;

    const base = [
      org.id, emailId, mb.accountId, mb.gmailProfileId, mb.ownerUserId,
      row.from_email || null, row.from_name || null, row.subject || null, row.message_id || null,
      row.sent_at || row.created_at || null,
    ];

    // Ni remitente ni palabras clave: no es una vista. Se registra sin cuerpo
    // solo para no volver a analizarlo en cada pasada.
    if (!datos) {
      await pool.query(
        `INSERT INTO vistas_solicitudes
           (organizacion_id, email_id, account_id, gmail_profile_id, mailbox_user_id,
            from_email, from_name, subject, message_id, received_at, estado, extraccion_origen)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ignorada','filtro')
         ON CONFLICT (email_id) DO NOTHING`,
        base,
      );
      continue;
    }

    const duracion = datos.duracion_min || cfg.duracionMin;
    let fechaVista = datos.fecha_vista ? madridLocalToDate(datos.fecha_vista, datos.hora_vista || '09:00') : null;
    let tipo: TipoSolicitud | null = clasificarSolicitud(Boolean(datos.es_vista), fechaVista, relacion);
    const textoAsunto = `${row.subject || ''}\n${text}`;
    if (relacion?.vista && cancelaVista(datos, textoAsunto, relacion.vista)) {
      // Cancelación o suspensión de la vista ya aceptada de esos autos (mismo día).
      tipo = 'cancelacion';
    } else if (relacion?.vista && (datos.cambio_fecha || esTextoDeCambioFecha(textoAsunto))) {
      // Cambio de fecha de la vista aceptada. Si la única fecha del correo es la
      // antigua, no hay fecha nueva todavía: la pone el abogado al aplicar el cambio.
      tipo = 'cambio';
      const anterior = new Date(relacion.vista.fecha_vista);
      if (fechaVista && madridYmd(fechaVista) === madridYmd(anterior)) {
        fechaVista = null;
        (datos as any).fecha_anterior = datos.fecha_vista;
        datos.fecha_vista = null; datos.hora_vista = null;
      }
      // Fecha nueva incompleta ("del día 3 de nov al 4 a la misma hora"): se
      // completa con el mes, año y hora de la vista actual.
      if (!fechaVista) {
        const nueva = extraerNuevaFecha(textoAsunto, anterior);
        if (nueva) {
          datos.fecha_vista = nueva.ymd;
          datos.hora_vista = nueva.hm;
          fechaVista = madridLocalToDate(nueva.ymd, nueva.hm || '09:00');
          (datos as any).fecha_anterior = (datos as any).fecha_anterior || madridYmd(anterior);
        }
      }
    }
    // Regla: solo se avisa de una vista si el correo dice "vista" y trae nº de
    // autos. Si no, nada de vista: como mucho documentación de un expediente
    // con esos mismos autos.
    if (tipo === 'vista' || tipo === 'cambio') {
      const textoCorreo = `${row.subject || ''}\n${text}\n${parseAttachments(row).map((a) => a.filename).join('\n')}`;
      const regla = cumpleReglaVista(textoCorreo, datos.num_autos);
      (datos as any).regla_vista = { palabra_vista: regla.palabraVista, autos: regla.autos };
      if (!regla.ok) tipo = relacion?.expediente ? 'documentacion' : null;
    }
    // Mismo procedimiento (y misma vista) sin nada nuevo que guardar: si no trae
    // adjuntos de verdad, ni se muestra (08/10/2026). Con adjuntos, se ofrece
    // añadirlos al expediente.
    let ignoradaSinAdjuntos = false;
    if (tipo === 'documentacion' && !adjuntosReales(row).length) {
      tipo = null;
      ignoradaSinAdjuntos = true;
    }
    // Hueco en la agenda para una vista nueva o para la nueva fecha de un
    // cambio (sin contar el propio evento de la vista que se cambiaría).
    const conflictos = (tipo === 'vista' || tipo === 'cambio') && fechaVista
      ? await findAgendaConflicts(org.id, cfg.responsableUserId, fechaVista, duracion, relacion?.vista?.agenda_event_id ? [relacion.vista.agenda_event_id] : [])
      : [];
    let responsableNombre: string | null = null;
    if (cfg.responsableUserId) {
      const { resolveUserName } = await import('../controllers/activityController');
      responsableNombre = await resolveUserName(cfg.responsableUserId);
    }

    const { rows: inserted } = await pool.query(
      `INSERT INTO vistas_solicitudes
         (organizacion_id, email_id, account_id, gmail_profile_id, mailbox_user_id,
          from_email, from_name, subject, message_id, received_at,
          estado, extraccion_origen, body_text, datos, fecha_vista, duracion_min,
          responsable_user_id, responsable_nombre, conflictos, tipo, relacion)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (email_id) DO NOTHING
       RETURNING id`,
      [
        ...base,
        tipo ? 'pendiente' : (ignoradaSinAdjuntos ? 'ignorada' : 'descartada'), origen, text.slice(0, 20000), JSON.stringify(datos),
        fechaVista, duracion, cfg.responsableUserId, responsableNombre, JSON.stringify(conflictos),
        tipo || 'vista', relacion ? JSON.stringify(relacion) : null,
      ],
    );

    if (tipo && inserted.length) {
      await avisarSolicitud(org, cfg, inserted[0].id, tipo, datos, fechaVista, conflictos, relacion, {
        subject: row.subject || null, from: row.from_name ? `${row.from_name} <${row.from_email || ''}>` : (row.from_email || null),
        mailboxOwner: mb.ownerUserId,
      }).catch((e) => console.warn('[vistas] aviso:', e?.message || e));
    }
  }

  return mb.syncError ? `Sincronización del buzón: ${mb.syncError}` : null;
}

// ── Recordatorios "preparar vista" ───────────────────────────────────────────

async function sendDueReminders(): Promise<void> {
  const { rows } = await pool.query(
    `SELECT vs.id, vs.organizacion_id, vs.responsable_user_id, vs.mailbox_user_id, vs.fecha_vista, vs.datos
       FROM vistas_solicitudes vs
       JOIN organizaciones o ON o.id = vs.organizacion_id
      WHERE vs.estado = 'aceptada'
        AND o.vistas_auto_enabled = true
        AND vs.recordatorio_at IS NOT NULL
        AND vs.recordatorio_at <= NOW()
        AND vs.recordatorio_enviado_at IS NULL
        AND vs.fecha_vista > NOW()
      LIMIT 50`,
  );
  for (const r of rows) {
    const datos = r.datos || {};
    const fecha = new Date(r.fecha_vista);
    const destinatarios = avisoDestinatarios(r.responsable_user_id, r.mailbox_user_id);
    await sendPushToUsers(destinatarios, {
      title: '📚 Preparar vista',
      body: `${formatMadrid(fecha, { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}${datos.juzgado ? ' · ' + datos.juzgado : ''}`,
      url: `/dashboard/vistas?id=${r.id}`,
      tag: `vista-recordatorio-${r.id}`,
      tipo: 'vista',
    });
    await pool.query(`UPDATE vistas_solicitudes SET recordatorio_enviado_at = NOW(), updated_at = NOW() WHERE id = $1`, [r.id]);
  }
}

// ── Programador ──────────────────────────────────────────────────────────────

// Turno (utils/turnos.ts): si hay más de una instancia del backend, solo una
// procesa a la vez y nunca se crean dos solicitudes ni se avisa dos veces.
// 19/10/2026: antes era pg_try_advisory_lock, que retenía una conexión del
// pool durante toda la pasada (y el pool de Supabase es pequeño).
const TURNO = 'vistas';
const TURNO_MS = 5 * 60 * 1000;
let running = false;
// Organizaciones con correo nuevo avisado (IMAP IDLE) mientras ya había una
// pasada en marcha: se procesan justo al terminarla, sin esperar al minuto.
const pendingOrgs = new Set<string>();

/** Revisión inmediata de una organización (la llama vistasIdle.ts en cuanto
 *  el servidor de correo avisa de un mensaje nuevo). */
export function requestVistasCheck(organizacionId: string): void {
  pendingOrgs.add(organizacionId);
  if (!running) void runVistasTick([...pendingOrgs]);
}

export async function runVistasTick(onlyOrgIds?: string[]): Promise<void> {
  if (running) return;
  running = true;
  for (const id of onlyOrgIds || []) pendingOrgs.delete(id);
  if (!onlyOrgIds) pendingOrgs.clear();
  await heartbeatStart('vistas');
  let hbOrgs = 0;
  try {
    if (!(await tomarTurno(TURNO, TURNO_MS))) return;
    try {
      const { rows: orgs } = await pool.query(
        `SELECT id, nombre, vistas_auto_config, vistas_auto_activated_at
           FROM organizaciones
          WHERE vistas_auto_enabled = true AND vistas_auto_activated_at IS NOT NULL
            AND ($1::uuid[] IS NULL OR id = ANY($1::uuid[]))`,
        [onlyOrgIds && onlyOrgIds.length ? onlyOrgIds : null],
      );
      hbOrgs = orgs.length;
      for (const org of orgs) {
        await renovarTurno(TURNO, TURNO_MS);
        let lastError: string | null = null;
        try {
          lastError = await processOrganizacion(org);
        } catch (e: any) {
          lastError = e?.message || String(e);
          console.error('[vistas] organización', org.id, lastError);
        }
        await pool.query(
          `UPDATE organizaciones SET vistas_auto_last_run_at = NOW(), vistas_auto_last_error = $2 WHERE id = $1`,
          [org.id, lastError],
        ).catch(() => {});
      }
      await sendDueReminders();
    } finally {
      await soltarTurno(TURNO);
    }
  } catch (e) {
    console.error('[vistas] runVistasTick:', e);
  } finally {
    running = false;
    await heartbeatEnd('vistas', { organizaciones: hbOrgs, soloOrgs: onlyOrgIds?.length || null });
    if (pendingOrgs.size) setImmediate(() => void runVistasTick([...pendingOrgs]));
  }
}

export function startVistasScheduler(): void {
  // Red de seguridad cada minuto (Gmail, o si se cae la conexión IDLE); lo
  // habitual es que el aviso inmediato de vistasIdle.ts llegue antes.
  setTimeout(() => {
    void runVistasTick();
    setInterval(() => void runVistasTick(), 60 * 1000);
  }, 30_000);
}

// ── Buscador del módulo Vistas ───────────────────────────────────────────────

/** ¿La solicitud coincide con lo buscado? Todas las palabras tienen que
 *  aparecer (sin tildes ni mayúsculas) en: asunto, remitente, autos (también
 *  normalizados: "945/23" = "000945/2023"), NIG, juzgado, lugar, partes,
 *  expediente, quién la decidió y la fecha de la vista ("1 de noviembre",
 *  "01/11/2026"). */
export function coincideBusqueda(row: any, q: string): boolean {
  // Cada palabra vale tal cual o, si tiene forma de autos ("945/23") o de NIG,
  // también normalizada. Una fecha "01/11/2026" no es un número de autos.
  const terms = fold(q).split(/\s+/).filter(Boolean).map((t) => [t,
    /^\d{1,6}\/\d{2,4}$/.test(t) ? normalizeAutos(t) : null,
    /^\d{10,}$/.test(t) ? normalizeNig(t) : null,
  ].filter(Boolean) as string[]);
  if (!terms.length) return true;
  const d = row.datos || {};
  const fv = row.fecha_vista ? new Date(row.fecha_vista) : null;
  const campos = [
    row.subject, row.from_email, row.from_name, row.expediente_ref, row.responsable_nombre, row.decidido_por_nombre,
    d.num_autos, normalizeAutos(d.num_autos), d.nig, normalizeNig(d.nig), d.juzgado, d.sala, d.localidad, d.direccion,
    d.cliente, d.contrario, d.partes, d.tipo_procedimiento, d.tipo_acto, row.relacion?.autos,
    fv ? formatMadrid(fv, { day: 'numeric', month: 'long', year: 'numeric' }) : '',
    fv ? formatMadrid(fv, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '',
    fv ? formatMadrid(fv, { weekday: 'long' }) : '',
  ];
  const hay = fold(campos.filter(Boolean).join(' \n '));
  return terms.every((variantes) => variantes.some((t) => hay.includes(t)));
}
