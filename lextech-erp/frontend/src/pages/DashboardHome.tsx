import { useEffect, useState, useCallback, useRef, useMemo, ReactNode } from "react";
import { Spinner } from "../components/Spinner";
import { FiestaCartel } from "../components/NavidadDecor";
import { createPortal } from "react-dom";
import { useUser, useAuth } from "@clerk/clerk-react";
import {
  Clock, Plus, CheckCircle2, Loader2, RefreshCw,
  ChevronRight, Calendar, MapPin, Video, Phone,
  ChevronDown, FileSpreadsheet, ClipboardList,
  ScanLine, ExternalLink, MoreHorizontal, LayoutGrid, X, GripVertical,
  History, MessageSquare, MessageCircle, Mail,
  Receipt, Reply, MailOpen, ArrowRight, Check, Trash2, AlertTriangle, HeartHandshake,
} from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { safeJson } from "../lib/api";
import { useAutoRefresh } from "../lib/useAutoRefresh";
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors,
  DragEndEvent, DragStartEvent, DragOverEvent, DragOverlay, useDroppable,
} from "@dnd-kit/core";
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { t, locale } from '../lib/i18n';
import { haceTiempo } from "../lib/haceTiempo";
import { aviso } from "../lib/avisos";
import { traducirActividad } from "../lib/actividad";

// ── Saludo por hora ───────────────────────────────────────────────────────────
/** El registro de actividad llega del servidor en español: se traducen las
 *  frases conocidas (con su dato variable) y el resto sale tal cual. */
const textoActividad = (s?: string | null) => traducirActividad(s);

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 6 && h < 12) return t("Buenos días");
  if (h >= 12 && h < 20) return t("Buenas tardes");
  return t("Buenas noches");
}

// ── Clima ─────────────────────────────────────────────────────────────────────
const WMO_EMOJI: Record<number, string> = {
  0:"☀️",1:"🌤️",2:"⛅",3:"☁️",45:"🌫️",48:"🌫️",
  51:"🌦️",53:"🌦️",55:"🌧️",61:"🌧️",63:"🌧️",65:"🌧️",
  71:"🌨️",73:"🌨️",75:"❄️",77:"❄️",80:"🌦️",81:"🌧️",82:"⛈️",
  85:"🌨️",86:"❄️",95:"⛈️",96:"⛈️",99:"⛈️",
};
function wmoEmoji(c: number) { return WMO_EMOJI[c] ?? "🌡️"; }
type WeatherState = { emoji: string; temp: number; city: string } | null;
function useWeather(): WeatherState {
  const [w, setW] = useState<WeatherState>(null);
  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(async ({ coords: { latitude: lat, longitude: lon } }) => {
      try {
        const r  = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weathercode&timezone=auto`);
        const d  = await r.json();
        const gr = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json`, { headers: { "Accept-Language": "es" } });
        const gd = await gr.json();
        setW({ emoji: wmoEmoji(d?.current?.weathercode ?? 0), temp: Math.round(d?.current?.temperature_2m ?? 0), city: gd?.address?.city || gd?.address?.town || gd?.address?.village || "" });
      } catch { /* sin clima */ }
    }, () => {/* sin permiso */});
  }, []);
  return w;
}

// ── helpers ───────────────────────────────────────────────────────────────────
const timeAgo = (dateStr: string) => haceTiempo(dateStr);
function actionIcon(type: string) {
  if (type.toLowerCase().includes("cliente"))    return "👤";
  if (type.toLowerCase().includes("expediente")) return "📁";
  if (type.toLowerCase().includes("documento"))  return "📄";
  if (type.toLowerCase().includes("sesión"))     return "🔐";
  return "⚡";
}
function fmtEur(n: number) {
  return n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

// ── Agenda helpers ────────────────────────────────────────────────────────────
const EVENT_BADGE: Record<string, { label: string; color: string; dot: string }> = {
  cita:    { label: "Confirmada",  color: "bg-blue-50 text-blue-600 border border-blue-100",     dot: "bg-blue-400" },
  reunion: { label: "Reunión",     color: "bg-violet-50 text-violet-600 border border-violet-100", dot: "bg-violet-400" },
  llamada: { label: "Llamada",     color: "bg-green-50 text-green-600 border border-green-100",  dot: "bg-green-400" },
  vista:   { label: "Importante",  color: "bg-red-50 text-red-600 border border-red-100",        dot: "bg-red-400" },
  plazo:   { label: "Plazo",       color: "bg-amber-50 text-amber-600 border border-amber-100",  dot: "bg-amber-400" },
  video:   { label: "Videollamada",color: "bg-cyan-50 text-cyan-600 border border-cyan-100",     dot: "bg-cyan-400" },
  otro:    { label: "Evento",      color: "bg-slate-100 text-slate-500 border border-slate-200", dot: "bg-slate-400" },
};
/** «Martes, 15 de diciembre de 2026» (o en inglés): solo la primera letra en mayúscula. */
function fechaCabecera() {
  const s = new Date().toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function fmtTime(s: string) { return new Date(s).toLocaleTimeString("es-ES", { hour:"2-digit", minute:"2-digit" }); }

// ── Widget picker ─────────────────────────────────────────────────────────────
const ALL_WIDGETS = [
  { id:"indicadores", label:"Indicadores",       desc:"Expedientes abiertos, clientes, plazos y notificaciones de un vistazo", icon:"📊" },
  { id:"plazos",      label:"Plazos que vencen", desc:"Plazos procesales y notificaciones con fecha límite",           icon:"⏳" },
  { id:"revisar",     label:"Pendiente de revisar", desc:"Notificaciones del juzgado, firmas y vistas por aceptar",      icon:"📥" },
  { id:"parados",     label:"Expedientes parados", desc:"Abiertos y sin movimiento en 60 días o más",                    icon:"💤" },
  { id:"cobros",      label:"Pendiente de cobro",  desc:"Expedientes con trabajo sin facturar o provisión superada (administración)", icon:"💶" },
  { id:"crm",         label:"Seguimientos del CRM", desc:"Tus oportunidades con la próxima acción vencida o para hoy", icon:"🤝" },
  { id:"agenda",      label:"Agenda",            desc:"Próximas citas, vistas y calendario inmediato",        icon:"📅" },
  { id:"tareas",      label:"Tareas",            desc:"Urgentes, vencidas y pendientes del usuario",          icon:"✅" },
  { id:"actividad",   label:"Actividad reciente", desc:"Tus últimas acciones en el ERP",                      icon:"⚡" },
  { id:"chat",        label:"Chat interno",      desc:"Canales, mensajes pendientes y conversación reciente", icon:"💬" },
  { id:"whatsapp",    label:"WhatsApp",          desc:"Estado del canal y mensajes programados",              icon:"📱" },
  { id:"correo",      label:"Correo",            desc:"No leídos y últimos mensajes de tu bandeja",           icon:"✉️" },
  { id:"facturacion", label:"Facturación",       desc:"Totales facturados, cobrados y pendientes",            icon:"💶" },
];
const STORAGE_KEY = "dashboard_visible_widgets";
const DEFAULT_VISIBLE = ["indicadores", "plazos", "agenda", "tareas", "revisar", "crm", "parados", "cobros", "correo", "actividad"];
const DEFAULT_ORDER   = [
  "indicadores", "plazos", "agenda", "tareas", "revisar", "crm", "parados", "cobros", "correo", "actividad",
  "chat", "whatsapp", "facturacion",
];
// Widgets nuevos (15/12/2026): a quien ya tenía su selección guardada se le
// añaden una sola vez, para que los vea sin tener que ir a buscarlos.
const NUEVOS_KEY = "dashboard_widgets_nuevos_2026_12";
const WIDGETS_NUEVOS = ["indicadores", "plazos", "revisar"];
// Segunda tanda (15/12/2026, tarde): parados y cobros, también una sola vez.
const NUEVOS_KEY_2 = "dashboard_widgets_nuevos_2026_12b";
const WIDGETS_NUEVOS_2 = ["parados", "cobros"];
// Tercera (16/12/2026): seguimientos del CRM. Sin permiso de Clientes no se pinta.
const NUEVOS_KEY_3 = "dashboard_widgets_nuevos_2026_12c";
const WIDGETS_NUEVOS_3 = ["crm"];
const VALID_WIDGET_IDS = new Set(ALL_WIDGETS.map((widget) => widget.id));
function sanitizeWidgetIds(ids: string[], fallback: string[]) {
  const filtered = ids.filter((id, index) => VALID_WIDGET_IDS.has(id) && ids.indexOf(id) === index);
  return filtered.length ? filtered : fallback;
}
function loadVisible(): string[]  {
  try {
    const r = localStorage.getItem(STORAGE_KEY);
    if (r) {
      let ids = sanitizeWidgetIds(JSON.parse(r), DEFAULT_VISIBLE);
      if (!localStorage.getItem(NUEVOS_KEY)) {
        ids = [...WIDGETS_NUEVOS.filter((id) => !ids.includes(id)), ...ids];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
        localStorage.setItem(NUEVOS_KEY, "1");
      }
      if (!localStorage.getItem(NUEVOS_KEY_2)) {
        ids = [...ids, ...WIDGETS_NUEVOS_2.filter((id) => !ids.includes(id))];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
        localStorage.setItem(NUEVOS_KEY_2, "1");
      }
      if (!localStorage.getItem(NUEVOS_KEY_3)) {
        ids = [...ids, ...WIDGETS_NUEVOS_3.filter((id) => !ids.includes(id))];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
        localStorage.setItem(NUEVOS_KEY_3, "1");
      }
      return ids;
    }
    localStorage.setItem(NUEVOS_KEY, "1");
    localStorage.setItem(NUEVOS_KEY_2, "1");
    localStorage.setItem(NUEVOS_KEY_3, "1");
  } catch {/**/}
  return DEFAULT_VISIBLE;
}

// ── Masonry: cada columna apila sus tarjetas por su cuenta, sin esperar a
// que las otras columnas terminen su fila -- así una tarjeta corta no deja
// un hueco vacío debajo solo porque su vecina es más alta (lo que pasaba
// con una rejilla CSS normal, donde toda la fila se estira a la altura de
// la más alta). El precio es que el reordenar-arrastrando ahora tiene que
// saber mover tarjetas ENTRE columnas, no solo dentro de una lista plana.
const COLUMNS_KEY = "dashboard_widget_columns";
// Columnas según el ancho real del panel (15/12/2026). Antes eran siempre 3:
// en una pantalla media solo cabían 2 y la tercera bajaba debajo dejando un
// hueco enorme, y en una muy ancha se estiraban sin aprovechar el sitio.
// Cada número de columnas guarda su propio orden (lo que el usuario arrastra).
function columnasPara(ancho: number) {
  return ancho < 700 ? 1 : ancho < 1120 ? 2 : ancho < 1650 ? 3 : 4;
}
// Altura aproximada de cada widget, para repartirlos sin que una columna
// quede mucho más larga que las demás.
const PESO: Record<string, number> = {
  plazos: 4, agenda: 3.5, tareas: 4, revisar: 3, crm: 3, parados: 3, cobros: 3, correo: 5, actividad: 4, facturacion: 6, chat: 2.5, whatsapp: 3,
};
const peso = (id: string, alturas?: Record<string, number>) => alturas?.[id] ?? (PESO[id] ?? 3) * 80;
const claveColumnas = (n: number) => `${COLUMNS_KEY}_${n}`;
// La franja de indicadores va arriba a lo ancho, no en una columna.
const FUERA_DE_COLUMNAS = new Set(["indicadores"]);

function masLigera(cols: string[][], alturas?: Record<string, number>) {
  let i = 0, min = Infinity;
  cols.forEach((c, k) => { const h = c.reduce((s, id) => s + peso(id, alturas) + 16, 0); if (h < min) { min = h; i = k; } });
  return i;
}

function reconcileColumns(cols: string[][], visible: string[], alturas?: Record<string, number>): string[][] {
  const validSet = new Set(visible);
  const placed = new Set<string>();
  const next = cols.map((col) => col.filter((id) => {
    if (!validSet.has(id) || placed.has(id)) return false;
    placed.add(id);
    return true;
  }));
  for (const id of visible) {
    if (placed.has(id)) continue;
    next[masLigera(next, alturas)].push(id);
    placed.add(id);
  }
  return next;
}

/** Orden puesto a mano (arrastrando) para este número de columnas, si lo hay. */
function columnasManuales(n: number): string[][] | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(claveColumnas(n)) || "null");
    if (Array.isArray(parsed) && parsed.length === n && parsed.every((c) => Array.isArray(c))) return parsed as string[][];
  } catch {/**/}
  return null;
}

// Si el usuario no ha colocado los widgets a mano para este ancho, se
// reparten solos en el orden de prioridad, cada uno en la columna que va más
// corta según la altura REAL de cada widget (medida en pantalla): así no
// queda una columna larguísima al lado de otra casi vacía.
function loadColumns(visible: string[], n: number, alturas: Record<string, number>): string[][] {
  const manuales = columnasManuales(n);
  if (manuales) return reconcileColumns(manuales, visible, alturas);
  const orden = [...new Set([...DEFAULT_ORDER.filter((id) => visible.includes(id)), ...visible])];
  return reconcileColumns(Array.from({ length: n }, () => [] as string[]), orden, alturas);
}

function MasonryColumn({ id, items, children }: { id: string; items: string[]; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id });
  return (
    <SortableContext items={items} strategy={verticalListSortingStrategy}>
      <div ref={setNodeRef} className="flex flex-col gap-4 min-h-[40px]">
        {children}
      </div>
    </SortableContext>
  );
}

function WidgetPickerModal({ visible, isAdmin, onClose, onSave }: { visible: string[]; isAdmin: boolean; onClose: () => void; onSave: (ids: string[]) => void }) {
  const [sel, setSel] = useState<string[]>(visible);
  const toggle = (id: string) => setSel(cur => cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
  const availableWidgets = ALL_WIDGETS.filter(w => w.id !== "facturacion" || isAdmin);

  useEffect(() => {
    const scrollEl = document.getElementById("dashboard-content") as HTMLElement | null;
    const prevScroll = scrollEl?.style.overflow ?? "";
    if (scrollEl) scrollEl.style.overflow = "hidden";
    return () => {
      if (scrollEl) scrollEl.style.overflow = prevScroll;
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-transparent px-4 pb-8 pt-[10vh]">
      <div className="flex max-h-[76vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <div className="shrink-0 flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-slate-400">{t("Dashboard")}</p>
            <h3 className="mt-1 text-xl font-bold text-slate-900">{t("Elegir elementos")}</h3>
          </div>
          <button onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          {availableWidgets.map(w => (
            <label key={w.id} className="flex cursor-pointer items-center gap-4 border-b border-slate-100 py-3 last:border-b-0">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-xl">{w.icon}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800">{t(w.label)}</p>
                <p className="mt-0.5 text-xs text-slate-500">{t(w.desc)}</p>
              </div>
              <div className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${sel.includes(w.id) ? "bg-red-600" : "bg-slate-200"}`}>
                <input type="checkbox" className="sr-only" checked={sel.includes(w.id)} onChange={() => toggle(w.id)} />
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${sel.includes(w.id) ? "translate-x-5" : "translate-x-0.5"}`} />
              </div>
            </label>
          ))}
        </div>
        <div className="shrink-0 flex items-center justify-end gap-3 border-t border-slate-200 px-5 py-4">
          <button onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
          <button onClick={() => { onSave(sel); onClose(); }} className="rounded-lg bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700">{t("Guardar")}</button>
        </div>
      </div>
    </div>
  );
}

// ── Vista previa de correo (widget "Correo" del dashboard) ────────────────────
// Cuerpo renderizado en un iframe con sandbox, igual que el lector completo de
// Email.tsx -- así un HTML de correo con <script>/estilos raros no puede tocar
// el resto de la página, sin necesidad de sanitizar el HTML a mano.
function linkifyPlainTextDash(escapedText: string): string {
  return escapedText
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/([\w.+-]+@[\w-]+\.[\w.-]+)(?![^<]*>)/g, '<a href="mailto:$1">$1</a>');
}
function buildEmailPreviewDoc(bodyHtml?: string | null, bodyText?: string | null): string {
  const looksLikeHtml = bodyText && /<[a-z][\s\S]*>/i.test(bodyText);
  const html = bodyHtml || (looksLikeHtml ? bodyText : null);
  const content = html
    || (bodyText
      ? `<pre style="font-family:inherit;white-space:pre-wrap;word-break:break-word;margin:0;padding:0">${linkifyPlainTextDash(bodyText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'))}</pre>`
      : '<p style="color:#9ca3af;font-style:italic;margin:0">Sin contenido</p>');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">
<style>
  html,body{margin:0;padding:0}
  body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:14px;color:#1f2937;line-height:1.7;background:#fff;word-break:break-word;overflow-wrap:break-word;padding:16px}
  a{color:#2563eb}a:hover{text-decoration:underline}
  img{max-width:100%!important;height:auto}
  *{box-sizing:border-box}
  blockquote{border-left:3px solid #e2e8f0;margin:8px 0;padding:4px 14px;color:#64748b}
  table{max-width:100%!important;border-collapse:collapse}
  pre{white-space:pre-wrap;word-break:break-word;font-family:inherit}
  p{margin:0 0 6px}
</style></head><body>${content}</body></html>`;
}

function EmailPreviewModal({
  data, loading, deleting, onClose, onReply, onOpenFull, onDelete,
}: {
  data: any | null;
  loading: boolean;
  deleting: boolean;
  onClose: () => void;
  onReply: () => void;
  onOpenFull: () => void;
  onDelete: () => void;
}) {
  useEffect(() => {
    const scrollEl = document.getElementById("dashboard-content") as HTMLElement | null;
    const prevScroll = scrollEl?.style.overflow ?? "";
    if (scrollEl) scrollEl.style.overflow = "hidden";
    return () => { if (scrollEl) scrollEl.style.overflow = prevScroll; };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-slate-900/40 px-4 pb-8 pt-[8vh]" onClick={onClose}>
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          {loading || !data ? (
            <div className="flex items-center gap-2 text-sm text-slate-400"><Spinner size="sm" muted />{" "}{t("Cargando…")}</div>
          ) : (
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">{data.subject || t("(Sin asunto)")}</h3>
              <p className="mt-1 text-xs text-slate-500 truncate">
                <span className="font-semibold text-slate-700">{data.from_name || data.from_email || t("Desconocido")}</span>
                {data.from_name && data.from_email ? ` · ${data.from_email}` : ""}
                {data.sent_at ? ` · ${new Date(data.sent_at).toLocaleString("es-ES")}` : ""}
              </p>
            </div>
          )}
          <button onClick={onClose} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50"><X size={16} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {loading || !data ? (
            <div className="flex items-center justify-center py-16"><Spinner muted /></div>
          ) : (
            <iframe
              srcDoc={buildEmailPreviewDoc(data.body_html, data.body_text)}
              title={t("Vista previa del correo")}
              sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
              className="block w-full border-0"
              style={{ height: "50vh" }}
            />
          )}
        </div>
        <div className="shrink-0 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-5 py-3">
          <button
            onClick={onDelete}
            disabled={deleting || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
          >
            {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}{" "}{t("Eliminar")}</button>
          <button
            onClick={onReply}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Reply size={13} />{" "}{t("Responder")}</button>
          <button
            onClick={onOpenFull}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-900 disabled:opacity-50"
          >
            <ExternalLink size={13} />{" "}{t("Abrir completo")}</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Piezas comunes de los widgets (15/12/2026) ───────────────────────────────
// Misma cabecera en todos: asa para arrastrar, icono, título, contador y
// enlace «ver todo» a la derecha.
function CabeceraWidget({ handle, icon, titulo, to, contador, contadorRojo, extra }: {
  handle: ReactNode; icon: ReactNode; titulo: string; to?: string; contador?: number; contadorRojo?: boolean; extra?: ReactNode;
}) {
  return (
    <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
      <div className="flex items-center gap-2 min-w-0">
        {handle}
        <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0 text-[#ab0433]">{icon}</div>
        <h3 className="font-semibold text-slate-800 text-base truncate">{titulo}</h3>
        {!!contador && (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${contadorRojo ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{contador}</span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {extra}
        {to && (
          <Link to={to} onClick={(e) => e.stopPropagation()} className="shrink-0 text-xs font-semibold text-slate-400 hover:text-red-600 flex items-center gap-0.5">
            {t("Ver todo")}<ChevronRight size={12} />
          </Link>
        )}
      </div>
    </div>
  );
}

const diasEntre = (desde: string, hasta: string) =>
  Math.round((Date.parse(hasta + "T12:00:00Z") - Date.parse(desde + "T12:00:00Z")) / 86_400_000);

/** Chip de fecha de un plazo: rojo si ha vencido, ámbar hoy y mañana. */
function ChipPlazo({ fecha, hoy }: { fecha: string | null; hoy: string }) {
  if (!fecha) return <span className="w-[58px] shrink-0 rounded-md bg-rose-50 py-1.5 text-center text-[10px] font-bold uppercase text-rose-600">{t("Urgente")}</span>;
  const d = diasEntre(hoy, fecha);
  const [y, m, dd] = fecha.split("-").map(Number);
  const mes = new Date(y, m - 1, dd).toLocaleDateString(locale(), { month: "short" }).replace(".", "").toUpperCase();
  const tono = d < 0 ? "bg-rose-600 text-white" : d <= 1 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600";
  const nota = d < 0 ? t("hace {n} d", { n: -d }) : d === 0 ? t("Hoy") : d === 1 ? t("Mañana") : t("en {n} d", { n: d });
  return (
    <span className={`flex w-[58px] shrink-0 flex-col items-center rounded-md py-1 leading-tight ${tono}`}>
      <span className="text-[9px] font-bold">{mes}</span>
      <span className="text-base font-bold">{dd}</span>
      <span className="text-[9px] font-semibold opacity-80">{nota}</span>
    </span>
  );
}

/** ✓ hecha y aplazar (mañana, +3 días, +1 semana) sin salir del Dashboard. */
function AccionesTarea({ onHecha, onAplazar }: { onHecha: () => void; onAplazar: (dias: number) => void }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <span className="relative flex shrink-0 items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <button type="button" title={t("Marcar como hecha")} aria-label={t("Marcar como hecha")} onClick={onHecha}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-600">
        <Check size={13} />
      </button>
      <button type="button" title={t("Aplazar")} aria-label={t("Aplazar")} onClick={() => setAbierto((v) => !v)}
        className="flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50 hover:text-slate-700">
        <Clock size={12} />
      </button>
      {abierto && (
        <span className="absolute right-0 top-8 z-20 w-36 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
          {[[1, "Mañana"], [3, "+3 días"], [7, "+1 semana"]].map(([d, l]) => (
            <button key={String(d)} type="button" onClick={() => { setAbierto(false); onAplazar(Number(d)); }}
              className="block w-full px-3 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50">{t(String(l))}</button>
          ))}
        </span>
      )}
    </span>
  );
}

/** «Mío / Despacho» para propietario y administradores. */
function SelectorAmbito({ ambito, onCambio }: { ambito: string; onCambio: (a: "mio" | "despacho") => void }) {
  return (
    <span className="inline-flex rounded-lg border border-slate-200 p-0.5 text-[11px] font-semibold" onClick={(e) => e.stopPropagation()}>
      {(["mio", "despacho"] as const).map((a) => (
        <button key={a} type="button" onClick={() => onCambio(a)}
          className={`rounded-md px-2 py-0.5 ${ambito === a ? "bg-red-600 text-white" : "text-slate-500 hover:text-slate-800"}`}>
          {a === "mio" ? t("Mío") : t("Despacho")}
        </button>
      ))}
    </span>
  );
}

function VacioWidget({ icono, texto }: { icono: string; texto: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-8 text-center">
      <span className="text-2xl opacity-60">{icono}</span>
      <p className="text-sm font-medium text-slate-500">{texto}</p>
    </div>
  );
}

// ── Sortable wrapper ──────────────────────────────────────────────────────────
function SortableWidget({ id, children, className, animDelay = 0, onAltura }: { id: string; children: (handle: ReactNode) => ReactNode; className?: string; animDelay?: number; onAltura?: (id: string, h: number) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const medido = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = medido.current;
    if (!el || !onAltura || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => onAltura(id, e.contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, onAltura]);
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.85 : 1,
    boxShadow: isDragging ? "0 8px 24px rgba(15,23,42,0.12)" : undefined,
    zIndex: isDragging ? 50 : undefined,
    cursor: isDragging ? "grabbing" : undefined,
    animationDelay: `${animDelay}ms`,
  };
  const handle = (
    <button
      {...listeners} {...attributes}
      className="p-1 rounded text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing touch-none"
      title={t("Arrastrar para reordenar")}
    >
      <GripVertical size={14} />
    </button>
  );
  return <div ref={(el) => { setNodeRef(el); medido.current = el; }} style={style} className={`anim-fade-up ${className ?? ''}`}>{children(handle)}</div>;
}

// ── Billing period selector ───────────────────────────────────────────────────
const PERIODS = [
  { id: "all", label: "Todo el año" },
  { id: "q1",  label: "Trimestre 1" },
  { id: "q2",  label: "Trimestre 2" },
  { id: "q3",  label: "Trimestre 3" },
  { id: "q4",  label: "Trimestre 4" },
  { id: "m0",  label: "Enero" },
  { id: "m1",  label: "Febrero" },
  { id: "m2",  label: "Marzo" },
  { id: "m3",  label: "Abril" },
  { id: "m4",  label: "Mayo" },
  { id: "m5",  label: "Junio" },
  { id: "m6",  label: "Julio" },
  { id: "m7",  label: "Agosto" },
  { id: "m8",  label: "Septiembre" },
  { id: "m9",  label: "Octubre" },
  { id: "m10", label: "Noviembre" },
  { id: "m11", label: "Diciembre" },
];
const PERIOD_MONTHS: Record<string, number[]> = {
  q1:[0,1,2], q2:[3,4,5], q3:[6,7,8], q4:[9,10,11],
  m0:[0],m1:[1],m2:[2],m3:[3],m4:[4],m5:[5],m6:[6],m7:[7],m8:[8],m9:[9],m10:[10],m11:[11],
};

function StyledDropdown({ selected, label, options, onSelect }: {
  selected: string; label: string;
  options: { id: string; label: string }[];
  onSelect: (id: string) => void;
}) {
  const [open, setOpen]   = useState(false);
  const [pos,  setPos]    = useState({ top: 0, left: 0 });
  const btnRef            = useRef<HTMLButtonElement>(null);
  const menuRef           = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (
        menuRef.current && !menuRef.current.contains(e.target as Node) &&
        btnRef.current  && !btnRef.current.contains(e.target as Node)
      ) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  function handleOpen(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + window.scrollY + 4, left: r.left + window.scrollX });
    }
    setOpen(v => !v);
  }

  return (
    <>
      <button
        ref={btnRef}
        onClick={handleOpen}
        className="flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors shadow-sm"
      >
        {label} <ChevronDown size={11} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          style={{ position: "absolute", top: pos.top, left: pos.left, zIndex: 9999 }}
          className="w-44 overflow-y-auto max-h-72 rounded-2xl border border-slate-200 bg-white shadow-2xl py-1"
        >
          {options.map(o => (
            <button
              key={o.id}
              onClick={e => { e.preventDefault(); e.stopPropagation(); onSelect(o.id); setOpen(false); }}
              className={`flex w-full items-center gap-2 px-4 py-2 text-left text-sm transition-colors ${
                o.id === selected
                  ? "text-teal-600 font-semibold hover:bg-teal-50"
                  : "text-slate-700 font-normal hover:bg-slate-50"
              }`}
            >
              <span className="w-4 shrink-0 text-teal-500">{o.id === selected ? "✓" : ""}</span>
              {o.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}

// ── DashboardHome ─────────────────────────────────────────────────────────────
interface Hoy {
  hoy: string;
  tareas: { vencidas: number; semana: number; urgentes: number; pendientes: number; hechas: number; lista: any[] };
  plazos: any[];
  notificaciones: any[];
  firmas: any[];
  indicadores: { expedientes: { abiertos: number; nuevos_mes: number } | null; clientes: { total: number; nuevos_mes: number } | null };
  ambito?: "mio" | "despacho";
  puedeVerDespacho?: boolean;
  correosJuzgado?: any[];
  parados?: any[];
  cobros?: { lista: any[]; total_pendiente: number; total_sin_facturar: number } | null;
}

export default function DashboardHome() {
  const { user }     = useUser();
  const { getToken } = useAuth();
  const navigate     = useNavigate();
  // Tesorería (widget "Facturación") es solo para administradores.
  const isAdmin = (user?.publicMetadata as any)?.role === "admin";
  const weather      = useWeather();
  const greeting     = getGreeting();

  const [showAltaMenu,     setShowAltaMenu]     = useState(false);
  const [showClienteMenu,  setShowClienteMenu]  = useState(false);
  const [showDotsMenu,     setShowDotsMenu]      = useState(false);
  const [showWidgetPicker, setShowWidgetPicker]  = useState(false);
  const [visibleWidgets,   setVisibleWidgets]    = useState<string[]>(loadVisible);
  const [numCols,          setNumCols]           = useState(() => columnasPara(typeof window !== "undefined" ? window.innerWidth - 300 : 1200));
  const [columns,          setColumns]           = useState<string[][]>(() => [[]]);
  const panelRef = useRef<HTMLDivElement>(null);
  const [activeId,         setActiveId]          = useState<string | null>(null);


  const altaMenuRef    = useRef<HTMLDivElement>(null);
  const clienteMenuRef = useRef<HTMLDivElement>(null);
  const dotsMenuRef    = useRef<HTMLDivElement>(null);
  const wasDragging    = useRef(false);

  // Medir el panel (no la ventana): con la barra lateral abierta o plegada
  // cabe un número distinto de columnas.
  useEffect(() => {
    const el = panelRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setNumCols(columnasPara(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);


  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (altaMenuRef.current    && !altaMenuRef.current.contains(e.target as Node))    setShowAltaMenu(false);
      if (clienteMenuRef.current && !clienteMenuRef.current.contains(e.target as Node)) setShowClienteMenu(false);
      if (dotsMenuRef.current    && !dotsMenuRef.current.contains(e.target as Node))    setShowDotsMenu(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const [activity,      setActivity]      = useState<any[]>([]);
  const [actLoading,    setActLoading]    = useState(true);
  const [agendaEvents,  setAgendaEvents]  = useState<any[]>([]);
  const [agendaLoading, setAgendaLoading] = useState(true);
  // Plazos, tareas, pendientes de revisar e indicadores: GET /api/dashboard/hoy
  const [hoy,           setHoy]           = useState<Hoy | null>(null);
  // Seguimientos del CRM: null = cargando, false = sin permiso (no se pinta).
  const [crmSeg,        setCrmSeg]        = useState<any[] | false | null>(null);
  // «Mío» o «Despacho» (solo propietario/admin; el servidor lo vuelve a comprobar)
  const [ambito, setAmbitoState] = useState<"mio" | "despacho">(() => (localStorage.getItem("dashboard_ambito") === "despacho" ? "despacho" : "mio"));
  const ambitoRef = useRef(ambito);
  ambitoRef.current = ambito;
  const [vistasPend,    setVistasPend]    = useState<any[]>([]);
  const taskStats = {
    vencidas: hoy?.tareas.vencidas ?? 0, proximas: hoy?.tareas.semana ?? 0, urgentes: hoy?.tareas.urgentes ?? 0,
    pendientes: hoy?.tareas.pendientes ?? 0, completadas: hoy?.tareas.hechas ?? 0,
  };
  const [billingRaw,    setBillingRaw]    = useState<{ facturas: any[]; gastos: any[]; organizaciones: { id: string; nombre: string }[] } | null>(null);
  const [billingError,  setBillingError]  = useState(false);
  const [billingRetrying, setBillingRetrying] = useState(false);
  const [activityTotal, setActivityTotal] = useState(0);
  const [chatStats,     setChatStats]     = useState({ canales: 0, noLeidos: 0, directos: 0, conActividad: 0 });
  const [waStats,       setWaStats]       = useState({ configurado: false, webhook: false, programados: 0, origen: t("Sin configurar") });
  const [emailStats,    setEmailStats]    = useState({ cuentas: 0, inbox: 0, unread: 0, drafts: 0 });
  // Cuentas IMAP y perfiles de Gmail se guardan por separado y se combinan
  // con useMemo -- antes se mezclaban a mano dentro de fetchData(), así que
  // si esa petición conjunta (14 fetches en paralelo) fallaba o tardaba, el
  // selector se quedaba vacío sin ninguna pista de por qué. Ahora el Gmail
  // se pide aparte, de forma aislada, y si falla no arrastra a nada más.
  const [imapAccountsRaw, setImapAccountsRaw] = useState<any[]>([]);
  const [gmailProfilesRaw, setGmailProfilesRaw] = useState<any[]>([]);
  // Si la última comprobación de los perfiles de Gmail falló de verdad (no
  // "no hay ninguno", sino que no se pudo ni preguntar), no tiene sentido
  // seguir listando esa cuenta como si funcionara -- mejor no mostrarla y
  // pedir reconectar que dar una falsa sensación de que todo está bien.
  const [gmailProfilesFetchFailed, setGmailProfilesFetchFailed] = useState(false);
  const emailAccounts = useMemo(() => [
    ...imapAccountsRaw.map((a: any) => ({
      id: a.id, type: 'imap' as const,
      label: a.username || a.email || a.label || 'Cuenta',
    })),
    ...(gmailProfilesFetchFailed ? [] : gmailProfilesRaw.map((p: any) => ({
      id: p.id, type: 'gmail' as const,
      label: p.email || p.display_name || 'Gmail',
    }))),
  ], [imapAccountsRaw, gmailProfilesRaw, gmailProfilesFetchFailed]);
  const [emailMessages,    setEmailMessages]    = useState<any[]>([]);
  const [emailMsgLoading,  setEmailMsgLoading]  = useState(false);
  const [selectedEmailAccountId, setSelectedEmailAccountId] = useState<string>("");
  const [emailAccountMenuOpen, setEmailAccountMenuOpen] = useState(false);
  const emailAccountMenuRef = useRef<HTMLDivElement | null>(null);
  const [previewEmailId,   setPreviewEmailId]   = useState<string | null>(null);
  const [previewEmailData, setPreviewEmailData] = useState<any | null>(null);
  const [previewLoading,   setPreviewLoading]   = useState(false);
  const [deletingEmailId,  setDeletingEmailId]  = useState<string | null>(null);

  // Billing period state
  const thisYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: thisYear - 2010 + 2 }, (_, i) => ({ id: String(thisYear + 1 - i), label: String(thisYear + 1 - i) }));
  const [billingYear, setBillingYear] = useState(String(thisYear));
  const [billingQtr,  setBillingQtr]  = useState("all");

  // Solo se pide lo de los widgets visibles (antes se pedían los 14 bloques
  // -- incluida toda la facturación y 500 clientes -- en cada refresco).
  const visiblesRef = useRef<string[]>(visibleWidgets);
  visiblesRef.current = visibleWidgets;
  const fetchData = useCallback(async (silent = false) => {
    const ver = (id: string) => visiblesRef.current.includes(id);
    if (!silent) { setActLoading(true); setAgendaLoading(true); }
    try {
      const token = await getToken({ skipCache: true });
      const headers = { Authorization: `Bearer ${token}` };
      // Cada petición va blindada por separado: si una falla (red, 502...)
      // no impide que se actualicen los demás widgets.
      const pedir = async (url: string): Promise<{ ok: boolean; d: any }> => {
        try {
          const r = await fetch(url, { headers });
          return { ok: r.ok, d: await safeJson(r).catch(() => ({})) };
        } catch { return { ok: false, d: {} }; }
      };
      const nada = Promise.resolve(null);
      const necesitaHoy = ["indicadores", "plazos", "tareas", "revisar", "parados", "cobros"].some(ver);
      const [hoyR, actR, agendaR, billingR, chatR, chatUnreadR, waStatusR, waSchedR, emailStatsR, emailAccR, emailMsgsR, vistasR, crmR] = await Promise.all([
        necesitaHoy ? pedir(`/api/dashboard/hoy${ambitoRef.current === "despacho" ? "?ambito=despacho" : ""}`) : nada,
        ver("actividad") ? pedir("/api/activity/me?limit=10&sin_sesiones=1") : nada,
        ver("agenda") ? pedir("/api/agenda/upcoming?limit=4") : nada,
        ver("facturacion") && isAdmin ? pedir("/api/facturacion/bootstrap") : nada,
        ver("chat") ? pedir("/api/chat/canales") : nada,
        ver("chat") ? pedir("/api/chat/unread") : nada,
        ver("whatsapp") ? pedir("/api/whatsapp/status") : nada,
        ver("whatsapp") ? pedir("/api/whatsapp/schedules") : nada,
        ver("correo") ? pedir("/api/email/stats") : nada,
        ver("correo") ? pedir("/api/email/accounts") : nada,
        ver("correo") ? pedir("/api/email/messages?folder=INBOX&limit=5") : nada,
        ver("revisar") || ver("indicadores") ? pedir("/api/vistas/avisos") : nada,
        ver("crm") ? pedir("/api/crm/seguimientos") : nada,
      ]);
      if (crmR) setCrmSeg(crmR.ok ? crmR.d.data || [] : false);
      if (hoyR?.ok) setHoy(hoyR.d.data || null);
      if (vistasR?.ok) setVistasPend((vistasR.d.data || []).filter((v: any) => v.estado === "pendiente"));
      if (actR?.ok) {
        setActivity(actR.d.data || []);
        setActivityTotal(Number(actR.d.total || (actR.d.data || []).length || 0));
      }
      if (agendaR?.ok) setAgendaEvents(agendaR.d.data || []);
      if (billingR) {
        if (billingR.ok) {
          const d = billingR.d.data || billingR.d;
          setBillingRaw({ facturas: d.facturas || [], gastos: d.gastos || [], organizaciones: d.organizaciones || [] });
          setBillingError(false);
        } else setBillingError(true);
      }
      if (chatR?.ok || chatUnreadR?.ok) {
        const canales: any[] = chatR?.d.data || [];
        const unreadRows: any[] = chatUnreadR?.d.data || [];
        setChatStats({
          canales: canales.length,
          noLeidos: unreadRows.reduce((sum, row) => sum + Number(row.no_leidos || 0), 0),
          directos: canales.filter((row) => row.tipo === "dm").length,
          conActividad: canales.filter((row) => Boolean(row.ultimo_mensaje_at)).length,
        });
      }
      if (waStatusR?.ok || waSchedR?.ok) {
        const status = waStatusR?.d.data || {};
        const schedules: any[] = waSchedR?.d.data || [];
        setWaStats({
          configurado: Boolean(status.configured),
          webhook: Boolean(status.webhookBaseUrlConfigured),
          programados: schedules.length,
          origen: status.configSource === "database" ? t("Configurado") : status.configSource === "environment" ? t("Entorno") : t("Sin configurar"),
        });
      }
      if (emailStatsR?.ok || emailAccR?.ok) {
        const stats = emailStatsR?.d.data || {};
        setEmailStats(prev => ({ ...prev, inbox: Number(stats.inbox || 0), unread: Number(stats.unread || 0), drafts: Number(stats.drafts || 0) }));
        if (emailAccR?.ok) setImapAccountsRaw(emailAccR.d.data || []);
      }
      if (emailMsgsR?.ok) setEmailMessages(emailMsgsR.d.data?.emails || emailMsgsR.d.data || []);
    } finally {
      if (!silent) { setActLoading(false); setAgendaLoading(false); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getToken, isAdmin]);

  // Reintento aislado del bloque de Facturación: evita re-pedir las otras 13
  // llamadas de fetchData() solo para recuperarse de un fallo puntual de esta.
  const retryBilling = useCallback(async () => {
    setBillingRetrying(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/facturacion/bootstrap", { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) {
        const data = d.data || d;
        setBillingRaw({ facturas: data.facturas || [], gastos: data.gastos || [], organizaciones: data.organizaciones || [] });
        setBillingError(false);
      } else {
        setBillingError(true);
      }
    } catch {
      setBillingError(true);
    } finally {
      setBillingRetrying(false);
    }
  }, [getToken]);

  const saveVisible = (ids: string[]) => {
    const next = sanitizeWidgetIds(ids, DEFAULT_VISIBLE);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setVisibleWidgets(next);
  };

  // Cada cuenta del selector puede ser una cuenta IMAP o un perfil de Gmail
  // -- el backend distingue una de otra por un parámetro de query distinto
  // (account_id vs gmail_profile_id), así que hay que mirar el tipo antes
  // de pedir nada.
  const emailAccountQueryParam = useCallback((accountId: string) => {
    if (!accountId) return '';
    const acc = emailAccounts.find((a: any) => a.id === accountId);
    if (!acc) return '';
    return acc.type === 'gmail' ? `gmail_profile_id=${accountId}` : `account_id=${accountId}`;
  }, [emailAccounts]);

  const fetchEmailMessages = useCallback(async (accountId: string) => {
    setEmailMsgLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      const param = emailAccountQueryParam(accountId);
      const url = `/api/email/messages?folder=INBOX&limit=5${param ? `&${param}` : ""}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) setEmailMessages(d.data?.emails || d.data || []);
    } catch {/* */} finally {
      setEmailMsgLoading(false);
    }
  }, [getToken, emailAccountQueryParam]);

  // Contador de "no leídos" de la cuenta seleccionada -- antes el badge de
  // "Correo" siempre mostraba el total mezclando todas las cuentas, así que
  // elegir una cuenta en el selector no cambiaba si parecía que "había
  // recibido algo" o no.
  const fetchEmailStatsForAccount = useCallback(async (accountId: string) => {
    try {
      const token = await getToken({ skipCache: true });
      const param = emailAccountQueryParam(accountId);
      const url = `/api/email/stats${param ? `?${param}` : ''}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) {
        const stats = d.data || {};
        setEmailStats(prev => ({
          ...prev,
          inbox: Number(stats.inbox || 0),
          unread: Number(stats.unread || 0),
          drafts: Number(stats.drafts || 0),
        }));
      }
    } catch {/* */}
  }, [getToken, emailAccountQueryParam]);

  // Al elegir una cuenta en el selector (o al resolverse la selección por
  // defecto tras cargar), refrescar el contador de no-leídos de esa cuenta
  // en concreto.
  useEffect(() => {
    if (!selectedEmailAccountId) return;
    void fetchEmailStatsForAccount(selectedEmailAccountId);
  }, [selectedEmailAccountId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Perfiles de Gmail para el selector -- petición propia e independiente
  // del resto de fetchData() (14 llamadas en paralelo): si esa petición
  // conjunta tarda, falla o se reintenta, esto no depende de ella para
  // aparecer, y si esta en concreto falla no arrastra a nada más.
  const [gmailProfilesDebug, setGmailProfilesDebug] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;

    const attempt = async (retry: boolean): Promise<void> => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch('/api/email/profiles?provider=google', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const d = await safeJson(res);
        if (cancelled) return;
        if (res.ok) {
          setGmailProfilesRaw(Array.isArray(d.data) ? d.data : []);
          setGmailProfilesFetchFailed(false);
          setGmailProfilesDebug(Array.isArray(d.data) && d.data.length === 0 ? t('La cuenta respondió pero sin ninguna cuenta de Gmail para esta organización.') : null);
        } else {
          // Visible directamente en el widget -- así se ve el motivo real sin
          // tener que abrir herramientas de desarrollador.
          setGmailProfilesFetchFailed(true);
          setGmailProfilesDebug(t('No se pudo cargar Gmail (HTTP {status}): {detalle}', { status: res.status, detalle: d?.error || t('sin detalle') }));
        }
      } catch (e: any) {
        // "Failed to fetch" suele ser un hiccup puntual de red -- se
        // reintenta una vez a los 2s antes de darlo por perdido.
        if (cancelled) return;
        if (retry) { setTimeout(() => void attempt(false), 2000); return; }
        setGmailProfilesFetchFailed(true);
        setGmailProfilesDebug(t('No se pudo cargar Gmail: {detalle}', { detalle: e?.message || t('error de red') }));
      }
    };

    void attempt(true);
    return () => { cancelled = true; };
  }, [getToken]);

  // Selección por defecto (la primera cuenta disponible, sea IMAP o Gmail)
  // en cuanto se resuelve el listado combinado -- ya no depende de en qué
  // orden lleguen las dos peticiones (IMAP vs Gmail).
  useEffect(() => {
    const stillExists = emailAccounts.some(a => a.id === selectedEmailAccountId);
    if ((!selectedEmailAccountId || !stillExists) && emailAccounts.length > 0) {
      setSelectedEmailAccountId(emailAccounts[0].id);
    } else if (selectedEmailAccountId && !stillExists && emailAccounts.length === 0) {
      setSelectedEmailAccountId("");
    }
  }, [emailAccounts, selectedEmailAccountId]);

  useEffect(() => {
    setEmailStats(prev => ({ ...prev, cuentas: emailAccounts.length }));
  }, [emailAccounts.length]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (emailAccountMenuRef.current && !emailAccountMenuRef.current.contains(e.target as Node)) {
        setEmailAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const markEmailRead = useCallback(async (msgId: string) => {
    try {
      const token = await getToken({ skipCache: true });
      await fetch(`/api/email/messages/${msgId}/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ read: true }),
      });
      setEmailMessages(prev => prev.map(m => m.id === msgId ? { ...m, is_read: true } : m));
      setEmailStats(prev => ({ ...prev, unread: Math.max(0, prev.unread - 1) }));
    } catch {/* */}
  }, [getToken]);

  // Vista previa sin salir del dashboard -- GET /messages/:id ya marca el
  // correo como leído en servidor (igual que abrirlo en la bandeja normal),
  // así que se replica ese efecto en el estado local de la tarjeta.
  const openEmailPreview = useCallback(async (msg: any) => {
    setPreviewEmailId(msg.id);
    setPreviewEmailData(null);
    setPreviewLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/email/messages/${msg.id}`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) {
        setPreviewEmailData(d.data);
        if (!msg.is_read) {
          setEmailMessages(prev => prev.map(m => m.id === msg.id ? { ...m, is_read: true } : m));
          setEmailStats(prev => ({ ...prev, unread: Math.max(0, prev.unread - 1) }));
        }
      }
    } catch {/* */} finally {
      setPreviewLoading(false);
    }
  }, [getToken]);

  const closeEmailPreview = useCallback(() => {
    setPreviewEmailId(null);
    setPreviewEmailData(null);
  }, []);

  const deleteEmailMsg = useCallback(async (msg: any) => {
    setDeletingEmailId(msg.id);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/email/messages/${msg.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setEmailMessages(prev => prev.filter(m => m.id !== msg.id));
        setEmailStats(prev => ({
          ...prev,
          inbox: Math.max(0, prev.inbox - 1),
          unread: msg.is_read ? prev.unread : Math.max(0, prev.unread - 1),
        }));
        setPreviewEmailId(cur => cur === msg.id ? null : cur);
        setPreviewEmailData((cur: any) => cur?.id === msg.id ? null : cur);
      }
    } catch {/* */} finally {
      setDeletingEmailId(null);
    }
  }, [getToken]);

  const setAmbito = (a: "mio" | "despacho") => { setAmbitoState(a); ambitoRef.current = a; localStorage.setItem("dashboard_ambito", a); void fetchData(true); };
  // Acciones rápidas de tareas (las mismas rutas que el módulo de Tareas)
  const completarTarea = async (id: string) => {
    setHoy((h) => (h ? { ...h, tareas: { ...h.tareas, lista: h.tareas.lista.filter((x) => x.id !== id) }, plazos: h.plazos.filter((x) => !(x.origen === "tarea" && x.id === id)) } : h));
    try {
      const token = await getToken({ skipCache: true });
      const r = await fetch(`/api/tasks/${id}/estado`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ estado: "completada" }) });
      if (!r.ok) throw new Error();
      aviso.ok(t("Tarea completada"));
    } catch { aviso.error(t("No se pudo completar la tarea.")); }
    void fetchData(true);
  };
  const aplazarTarea = async (id: string, plazo: string | null, dias: number) => {
    const base = plazo && hoy && plazo > hoy.hoy ? plazo : hoy?.hoy || new Date().toISOString().slice(0, 10);
    const [y, m, d] = base.split("-").map(Number);
    const nueva = new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
    try {
      const token = await getToken({ skipCache: true });
      const r = await fetch(`/api/tasks/${id}/plazo`, { method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ plazo: nueva }) });
      if (!r.ok) throw new Error();
      aviso.ok(t("Aplazada al {f}", { f: nueva.split("-").reverse().join("/") }));
    } catch { aviso.error(t("No se pudo aplazar la tarea.")); }
    void fetchData(true);
  };
  const visiblesKey = visibleWidgets.join(",");
  useEffect(() => { fetchData(); }, [fetchData, visiblesKey]);
  useAutoRefresh(() => fetchData(true), { intervalMs: 60_000 });

  // Tesorería (widget "Facturación") solo cuenta como "visible" para el
  // reparto en columnas si el usuario es admin -- igual que antes.
  const effectiveVisible = useMemo(
    () => visibleWidgets.filter(id => (id !== "facturacion" || isAdmin) && (id !== "cobros" || !hoy || !!hoy.cobros) && !FUERA_DE_COLUMNAS.has(id)),
    [visibleWidgets, isAdmin, hoy],
  );
  const effectiveVisibleKey = effectiveVisible.join(",");
  // Nunca más columnas que widgets: con 2 widgets, 2 columnas anchas y no 4 con huecos.
  const colsUsadas = Math.max(1, Math.min(numCols, effectiveVisible.length || 1));
  // Altura de cada widget en pantalla (redondeada, para no recolocar por 1 px).
  const [alturas, setAlturas] = useState<Record<string, number>>({});
  const anotarAltura = useCallback((id: string, h: number) => {
    const r = Math.round(h / 40) * 40;
    setAlturas((prev) => (prev[id] === r ? prev : { ...prev, [id]: r }));
  }, []);
  const alturasKey = JSON.stringify(alturas);
  useEffect(() => {
    if (activeId) return; // mientras se arrastra, no recolocar
    setColumns(loadColumns(effectiveVisible, colsUsadas, alturas));
    // effectiveVisible se recalcula cada render -- se compara por su
    // contenido (la key) para no reconciliar en bucle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveVisibleKey, colsUsadas, alturasKey]);

  // ── DnD (masonry: reordenar dentro de una columna y mover entre columnas) ──
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  function findColumnIndex(id: string, cols: string[][]): number {
    return cols.findIndex(col => col.includes(id));
  }

  function handleDragStart(e: DragStartEvent) {
    wasDragging.current = false;
    setActiveId(e.active.id as string);
  }

  function handleDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const activeId_ = active.id as string;
    const overId = over.id as string;
    if (activeId_ === overId) return;

    setColumns(prev => {
      const fromCol = findColumnIndex(activeId_, prev);
      let toCol = findColumnIndex(overId, prev);
      if (toCol === -1) {
        // El cursor está sobre una columna vacía (o el hueco tras su última
        // tarjeta), no sobre otra tarjeta -- over.id es entonces el id de la
        // propia columna (ver MasonryColumn).
        const idx = prev.findIndex((_, i) => `col-${i}` === overId);
        toCol = idx;
      }
      if (fromCol === -1 || toCol === -1 || fromCol === toCol) return prev;

      const next = prev.map(col => [...col]);
      next[fromCol].splice(next[fromCol].indexOf(activeId_), 1);
      const overIndexInCol = next[toCol].indexOf(overId);
      next[toCol].splice(overIndexInCol >= 0 ? overIndexInCol : next[toCol].length, 0, activeId_);
      return next;
    });
  }

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    setActiveId(null);
    if (!over) return;
    const activeId_ = active.id as string;
    const overId = over.id as string;
    if (activeId_ === overId) return;

    wasDragging.current = true;
    setColumns(prev => {
      const fromCol = findColumnIndex(activeId_, prev);
      const toCol = findColumnIndex(overId, prev);
      let next = prev;
      if (fromCol !== -1 && toCol === fromCol) {
        const col = prev[fromCol];
        next = prev.map((c, i) => i === fromCol
          ? arrayMove(col, col.indexOf(activeId_), col.indexOf(overId))
          : c);
      }
      localStorage.setItem(claveColumnas(colsUsadas), JSON.stringify(next));
      return next;
    });
    setTimeout(() => { wasDragging.current = false; }, 200);
  }

  function goTo(path: string) { if (!wasDragging.current) navigate(path); }

  const orderedVisible = effectiveVisible;
  // Para pantallas < 768px, un único carril con todas las tarjetas en el
  // mismo orden en que aparecen las columnas -- ahí no hace falta (ni se
  // ofrece) arrastrar para reordenar, ver comentario en isDesktopMasonry.
  const flatMobileOrder = columns.flat().filter(id => effectiveVisible.includes(id));

  // ── Billing calcs ─────────────────────────────────────────────────────────
  const billingCalc = (() => {
    if (!billingRaw) return null;
    const yr = Number(billingYear);
    const allowedMonths = billingQtr === "all" ? null : PERIOD_MONTHS[billingQtr];
    const inRange = (fecha: string) => {
      if (!fecha) return false;
      const d = new Date(fecha);
      if (d.getFullYear() !== yr) return false;
      if (allowedMonths && !allowedMonths.includes(d.getMonth())) return false;
      return true;
    };
    const facturas = billingRaw.facturas.filter((f:any) => inRange(f.fecha));
    const gastos   = billingRaw.gastos.filter((g:any) => inRange(g.fecha));
    const ingresos    = facturas.reduce((s:number, f:any) => s + Number(f.total||0), 0);
    const gastosTot   = gastos.reduce((s:number, g:any) => s + Number(g.total||0), 0);
    const total       = ingresos - gastosTot;
    const ivaIng      = ingresos * 0.21;
    const ivaGas      = gastosTot * 0.21;
    const ivaLiq      = ivaIng - ivaGas;
    const cobrado         = facturas.filter((f:any) => f.estado === "cobrada").reduce((s:number, f:any) => s + Number(f.total||0), 0);
    const pendienteCobro  = ingresos - cobrado;
    const facturasVencidas = facturas.filter((f:any) => f.estado === "vencida").length;
    const numFacturas    = facturas.length;
    const numGastos      = gastos.length;

    // Solo la organización activa: cada despacho ve únicamente su facturación
    // (el bootstrap ya viene filtrado por organización).
    return { ingresos, gastosTot, total, ivaIng, ivaGas, ivaLiq, cobrado, pendienteCobro, facturasVencidas, numFacturas, numGastos };
  })();

  // ── Widget renderers ──────────────────────────────────────────────────────
  function renderWidget(id: string, handle: ReactNode) {
    switch (id) {

      case "agenda": return (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <CabeceraWidget handle={handle} icon={<Calendar size={15} />} titulo={t("Próximas citas")} to="/dashboard/agenda" />
          {agendaLoading ? (
            <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
          ) : agendaEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 gap-2 text-slate-300">
              <Calendar size={28} className="opacity-30" />
              <p className="text-sm font-medium text-slate-500">{t("Sin próximas citas")}</p>
              <Link to="/dashboard/agenda" className="text-xs font-bold text-indigo-500 hover:underline">{t("+ Crear evento")}</Link>
            </div>
          ) : (
            <div className="p-4 space-y-2">
              {agendaEvents.map((ev: any, idx: number) => {
                const badge = EVENT_BADGE[ev.type] || EVENT_BADGE.otro;
                const d = new Date(ev.start_at);
                const month = d.toLocaleDateString(locale(), { month: "short" }).toUpperCase().replace(".", "");
                const day = d.getDate();
                const timeStr = ev.all_day
                  ? t("Todo el día")
                  : ev.end_at
                    ? `${fmtTime(ev.start_at)} - ${fmtTime(ev.end_at)}`
                    : fmtTime(ev.start_at);
                const isFirst = idx === 0;
                return (
                  <div key={ev.id} onClick={() => goTo("/dashboard/agenda")} className="flex items-start gap-4 p-3 rounded-lg hover:bg-slate-50 cursor-pointer transition-colors border border-transparent hover:border-slate-100">
                    <div className={`flex-none min-w-[56px] py-2 rounded-md flex flex-col items-center justify-center ${isFirst ? "bg-indigo-50 text-indigo-700" : "bg-slate-100 text-slate-600"}`}>
                      <span className="text-[9px] font-bold uppercase leading-none">{month}</span>
                      <span className="text-base font-bold leading-tight mt-0.5">{day}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-800 truncate">{ev.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate flex items-center gap-1">
                        ⏰ {timeStr}{ev.location ? ` · ${ev.location}` : ""}
                      </p>
                    </div>
                    <span className={`shrink-0 text-[10px] font-semibold px-2.5 py-1 rounded-full ${badge.color}`}>{badge.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );

      case "indicadores": {
        const ie = hoy?.indicadores.expedientes, ic = hoy?.indicadores.clientes;
        const notifs = (hoy?.notificaciones.length ?? 0) + vistasPend.length + (hoy?.firmas.length ?? 0);
        const fichas = [
          ie && { k: "exp", etiqueta: t("Expedientes abiertos"), valor: ie.abiertos, nota: ie.nuevos_mes ? t("+{n} este mes", { n: ie.nuevos_mes }) : t("ninguno nuevo este mes"), to: "/dashboard/expedientes", tono: "text-slate-900" },
          ic && { k: "cli", etiqueta: t("Clientes"), valor: ic.total, nota: ic.nuevos_mes ? t("+{n} este mes", { n: ic.nuevos_mes }) : t("ninguno nuevo este mes"), to: "/dashboard/clientes", tono: "text-slate-900" },
          { k: "venc", etiqueta: t("Tareas vencidas"), valor: taskStats.vencidas, nota: taskStats.vencidas ? t("revisar hoy") : t("todo al día"), to: "/dashboard/tareas", tono: taskStats.vencidas ? "text-rose-600" : "text-emerald-600" },
          { k: "sem", etiqueta: t("Vencen esta semana"), valor: taskStats.proximas, nota: t("tareas y plazos"), to: "/dashboard/tareas", tono: taskStats.proximas ? "text-amber-600" : "text-slate-900" },
          { k: "rev", etiqueta: t("Por revisar"), valor: notifs, nota: t("notificaciones, firmas y vistas"), to: "", tono: notifs ? "text-violet-700" : "text-slate-900" },
        ].filter(Boolean) as { k: string; etiqueta: string; valor: number; nota: string; to: string; tono: string }[];
        return (
          <div className="flex flex-wrap gap-3">
            {fichas.map((f) => (
              <button key={f.k} type="button" onClick={() => f.to && goTo(f.to)}
                className={`min-w-0 flex-[1_1_130px] rounded-xl border border-slate-200 bg-white px-4 py-3 text-left transition-colors ${f.to ? "hover:border-slate-300" : "cursor-default"}`}>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{f.etiqueta}</p>
                <p className={`mt-1 text-2xl font-bold ${f.tono}`}>{hoy ? f.valor : "—"}</p>
                <p className="mt-0.5 truncate text-[11px] text-slate-400">{f.nota}</p>
              </button>
            ))}
          </div>
        );
      }

      case "plazos": {
        const lista = hoy?.plazos || [];
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<Clock size={15} />} titulo={t("Plazos que vencen")} to="/dashboard/tareas"
              contador={lista.length} contadorRojo={lista.some((x) => x.fecha < (hoy?.hoy || ""))}
              extra={hoy?.ambito === "despacho" ? <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-600">{t("Despacho")}</span> : undefined} />
            {!hoy ? <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
              : lista.length === 0 ? <VacioWidget icono="🎉" texto={t("Ningún plazo en los próximos días")} />
              : (
                <ul className="divide-y divide-slate-50 max-h-[360px] overflow-y-auto">
                  {lista.map((x: any) => (
                    <li key={x.origen + x.id} className="flex items-center gap-2 pr-3 hover:bg-slate-50">
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left"
                        onClick={() => goTo(x.expediente_id ? `/dashboard/expedientes/${x.expediente_id}?tab=${x.origen === "notificacion" ? "notificaciones" : "plazos"}` : "/dashboard/tareas")}>
                        <ChipPlazo fecha={x.fecha} hoy={hoy.hoy} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold text-slate-800">{x.titulo}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {x.origen === "notificacion" ? t("Notificación") : t("Plazo")}
                            {x.expediente_ref ? ` · ${x.expediente_ref}` : ""}{x.expediente_desc ? ` · ${x.expediente_desc}` : x.cliente ? ` · ${x.cliente}` : ""}
                            {x.responsable ? ` · ${x.responsable}` : ""}
                          </span>
                        </span>
                      </button>
                      {x.origen === "tarea" && <AccionesTarea onHecha={() => void completarTarea(x.id)} onAplazar={(d) => void aplazarTarea(x.id, x.plazo, d)} />}
                    </li>
                  ))}
                </ul>
              )}
          </div>
        );
      }

      case "revisar": {
        const notifs = hoy?.notificaciones || [], firmas = hoy?.firmas || [], cj = hoy?.correosJuzgado || [];
        const total = notifs.length + firmas.length + vistasPend.length + cj.length;
        const Grupo = ({ titulo, n, children }: { titulo: string; n: number; children: ReactNode }) => n ? (
          <div className="px-4 py-2.5">
            <p className="mb-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">{titulo} · {n}</p>
            <div className="space-y-0.5">{children}</div>
          </div>
        ) : null;
        const Fila = ({ texto, sub, onClick }: { texto: string; sub?: string; onClick: () => void }) => (
          <button type="button" onClick={onClick} className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
            <span className="block truncate text-sm font-medium text-slate-800">{texto}</span>
            {sub && <span className="block truncate text-[11px] text-slate-500">{sub}</span>}
          </button>
        );
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<ClipboardList size={15} />} titulo={t("Pendiente de revisar")} contador={total} />
            {!hoy ? <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
              : total === 0 ? <VacioWidget icono="✅" texto={t("Nada pendiente de revisar")} />
              : (
                <div className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto">
                  <Grupo titulo={t("Notificaciones del juzgado")} n={notifs.length}>
                    {notifs.slice(0, 4).map((n: any) => (
                      <Fila key={n.id} texto={n.titulo} sub={[n.expediente_ref, n.fecha_limite ? t("límite {f}", { f: n.fecha_limite.split("-").reverse().join("/") }) : null].filter(Boolean).join(" · ")}
                        onClick={() => goTo(`/dashboard/expedientes/${n.expediente_id}?tab=notificaciones`)} />
                    ))}
                  </Grupo>
                  <Grupo titulo={t("Correos del juzgado sin apuntar")} n={cj.length}>
                    {cj.slice(0, 4).map((m: any) => (
                      <Fila key={m.id} texto={m.subject || t("(sin asunto)")} sub={[m.from_name || m.from_email, m.expediente_ref].filter(Boolean).join(" · ")}
                        onClick={() => goTo(m.expediente_id ? `/dashboard/expedientes/${m.expediente_id}?tab=notificaciones` : `/dashboard/correo?openEmail=${m.id}`)} />
                    ))}
                  </Grupo>
                  <Grupo titulo={t("Vistas por aceptar")} n={vistasPend.length}>
                    {vistasPend.slice(0, 3).map((v: any) => (
                      <Fila key={v.id} texto={v.subject || t("Señalamiento")} sub={v.juzgado || undefined} onClick={() => goTo("/dashboard/vistas")} />
                    ))}
                  </Grupo>
                  <Grupo titulo={t("Firmas pendientes")} n={firmas.length}>
                    {firmas.slice(0, 3).map((f: any) => (
                      <Fila key={f.id} texto={f.documento} sub={[f.firmante_nombre, f.expediente_ref].filter(Boolean).join(" · ")}
                        onClick={() => goTo(`/dashboard/expedientes/${f.expediente_id}?tab=documentos`)} />
                    ))}
                  </Grupo>
                </div>
              )}
          </div>
        );
      }

      case "crm": {
        if (crmSeg === false) return null; // sin permiso de Clientes
        const lista = crmSeg || [];
        const finHoy = new Date(); finHoy.setHours(0, 0, 0, 0);
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<HeartHandshake size={14} />} titulo={t("Seguimientos")} to="/dashboard/crm" contador={lista.length} />
            {crmSeg === null ? <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
              : lista.length === 0 ? <VacioWidget icono="🤝" texto={t("Ningún seguimiento pendiente para hoy")} />
              : (
                <ul className="divide-y divide-slate-50">
                  {lista.map((o: any) => {
                    const at = new Date(o.proxima_accion_at);
                    const vencido = at < new Date();
                    return (
                      <li key={o.id}>
                        <button type="button" onClick={() => goTo(`/dashboard/crm?o=${o.id}`)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                          <span className={`w-[58px] shrink-0 rounded-md py-1 text-center text-[11px] font-bold leading-tight ${vencido ? "peligro bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-700"}`}>
                            {at < finHoy ? at.toLocaleDateString(locale(), { day: "numeric", month: "short" }) : at.toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" })}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{o.nombre}</span>
                            <span className="block truncate text-[11px] text-slate-500">{[o.proxima_accion, o.etapa_nombre ? t(o.etapa_nombre) : null].filter(Boolean).join(" · ")}</span>
                          </span>
                          {o.telefono && <a href={`tel:${String(o.telefono).replace(/\s/g, "")}`} onClick={(e) => e.stopPropagation()} aria-label={t("Llamar")} className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Phone size={13} /></a>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
          </div>
        );
      }

      case "parados": {
        const lista = hoy?.parados || [];
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<History size={14} />} titulo={t("Expedientes parados")} to="/dashboard/expedientes" contador={lista.length} />
            {!hoy ? <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
              : lista.length === 0 ? <VacioWidget icono="🏃" texto={t("Todos los expedientes abiertos se han movido en los últimos 60 días")} />
              : (
                <ul className="divide-y divide-slate-50">
                  {lista.map((x: any) => (
                    <li key={x.id}>
                      <button type="button" onClick={() => goTo(`/dashboard/expedientes/${x.id}?tab=linea_tiempo`)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                        <span className="w-[58px] shrink-0 rounded-md bg-slate-100 py-1 text-center leading-tight text-slate-600">
                          <span className="block text-base font-bold">{x.dias}</span><span className="block text-[9px] font-semibold">{t("días")}</span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-800">{x.ref} · {x.descripcion || t("Sin descripción")}</span>
                          <span className="block truncate text-[11px] text-slate-500">{[x.cliente, x.abogado, x.ultima_actividad ? t("último movimiento {f}", { f: String(x.ultima_actividad).split("-").reverse().join("/") }) : null].filter(Boolean).join(" · ")}</span>
                        </span>
                        {x.mio && <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">{t("tuyo")}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        );
      }

      case "cobros": {
        const c = hoy?.cobros;
        if (hoy && !c) return null; // sin permiso: no se pinta
        const eur = (n: number) => `${Number(n || 0).toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<Receipt size={14} />} titulo={t("Pendiente de cobro")} to="/dashboard/facturacion" contador={c?.lista.length} />
            {!c ? <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
              : c.lista.length === 0 ? <VacioWidget icono="💶" texto={t("Nada pendiente de cobrar ni de facturar")} />
              : (
                <>
                  <div className="grid grid-cols-2 border-b border-slate-100 text-center">
                    <div className="px-2 py-2.5"><p className="text-base font-bold text-rose-600 whitespace-nowrap">{eur(c.total_pendiente)}</p><p className="text-[10px] font-semibold text-slate-400">{t("por cubrir")}</p></div>
                    <div className="px-2 py-2.5"><p className="text-base font-bold text-amber-600 whitespace-nowrap">{eur(c.total_sin_facturar)}</p><p className="text-[10px] font-semibold text-slate-400">{t("sin facturar")}</p></div>
                  </div>
                  <ul className="divide-y divide-slate-50">
                    {c.lista.map((x: any) => (
                      <li key={(x.es_cliente ? "cli-" : "") + x.id}>
                        <button type="button" onClick={() => goTo(x.es_cliente ? `/dashboard/clientes/${x.id}?tab=economico` : `/dashboard/expedientes/${x.id}?tab=economico`)} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-slate-50">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-slate-800">{x.es_cliente ? `${t("Cuenta del cliente")} · ${t("general, sin expediente")}` : `${x.ref} · ${x.descripcion || t("Sin descripción")}`}</span>
                            <span className="block truncate text-[11px] text-slate-500">{x.cliente || "—"}</span>
                          </span>
                          <span className="shrink-0 text-right text-[11px] leading-tight">
                            {Number(x.saldo) < 0 && <span className="block font-bold text-rose-600 whitespace-nowrap">{eur(-x.saldo)}</span>}
                            {Number(x.sin_facturar) > 0 && <span className="block text-amber-600 whitespace-nowrap">{t("{n} sin facturar", { n: eur(x.sin_facturar) })}</span>}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}
          </div>
        );
      }

      case "tareas": {
        const lista = (hoy?.tareas.lista || []).slice(0, 6);
        return (
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <CabeceraWidget handle={handle} icon={<CheckCircle2 size={14} />} titulo={t("Tareas")} to="/dashboard/tareas"
              extra={hoy?.puedeVerDespacho ? <SelectorAmbito ambito={ambito} onCambio={setAmbito} /> : undefined} />
            <div className="grid grid-cols-5 border-b border-slate-100 text-center">
              {[
                { n: taskStats.vencidas, l: t("Vencidas"), c: taskStats.vencidas ? "text-rose-600" : "text-slate-300" },
                { n: taskStats.proximas, l: t("Semana"), c: taskStats.proximas ? "text-amber-600" : "text-slate-300" },
                { n: taskStats.urgentes, l: t("Urgentes"), c: "text-slate-700" },
                { n: taskStats.pendientes, l: t("Pendientes"), c: "text-slate-700" },
                { n: taskStats.completadas, l: t("Hechas"), c: "text-emerald-600" },
              ].map((x, i) => (
                <div key={i} className="px-1 py-2.5">
                  <p className={`text-lg font-bold leading-none ${x.c}`}>{x.n}</p>
                  <p className="mt-1 truncate text-[10px] font-semibold text-slate-400">{x.l}</p>
                </div>
              ))}
            </div>
            {!hoy ? <div className="flex items-center justify-center py-6"><Spinner size="sm" muted /></div>
              : lista.length === 0 ? <VacioWidget icono="👌" texto={t("Nada vencido ni para esta semana")} />
              : (
                <ul className="divide-y divide-slate-50">
                  {lista.map((x: any) => (
                    <li key={x.id} className="flex items-center gap-2 pr-3 hover:bg-slate-50">
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-left"
                        onClick={() => goTo(x.expediente_id ? `/dashboard/expedientes/${x.expediente_id}?tab=plazos` : "/dashboard/tareas")}>
                        <ChipPlazo fecha={x.plazo} hoy={hoy.hoy} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-800">{x.titulo}</span>
                          <span className="block truncate text-[11px] text-slate-500">{[x.expediente_ref, x.cliente, x.responsable].filter(Boolean).join(" · ") || t("Sin expediente")}</span>
                        </span>
                      </button>
                      <AccionesTarea onHecha={() => void completarTarea(x.id)} onAplazar={(d) => void aplazarTarea(x.id, x.plazo, d)} />
                    </li>
                  ))}
                </ul>
              )}
          </div>
        );
      }

      case "actividad": return (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <CabeceraWidget handle={handle} icon={<RefreshCw size={13} />} titulo={t("Actividad reciente")} to="/dashboard/config?section=trazabilidad" />
          {actLoading ? (
            <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
          ) : activity.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 px-8 gap-3 text-center">
              <div className="w-16 h-16 rounded-full bg-slate-50 flex items-center justify-center">
                <History size={24} className="text-slate-300" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-700">{t("No hay actividad reciente")}</p>
                <p className="text-xs text-slate-400 mt-1 max-w-sm">{t("Los movimientos de tus expedientes, tareas completadas y nuevos documentos aparecerán aquí.")}</p>
              </div>
              <button onClick={() => goTo("/dashboard/trazabilidad")} className="mt-1 px-4 py-2 text-sm font-medium text-blue-600 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors">{t("Ver historial completo")}</button>
            </div>
          ) : (
            <>
            <div className="grid grid-cols-2 border-b border-slate-100">
              <div className="px-5 py-4 border-r border-slate-100">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Movimientos")}</p>
                <p className="mt-1 text-xl font-bold text-slate-800">{activityTotal}</p>
              </div>
              <div className="px-5 py-4">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Ultimo registro")}</p>
                <p className="mt-1 text-sm font-bold text-slate-800">{activity[0]?.created_at ? timeAgo(activity[0].created_at) : t("Sin datos")}</p>
                <p className="mt-1 text-[10px] text-slate-400 truncate">{activity[0]?.action_type ? textoActividad(activity[0].action_type) : t("Actividad")}</p>
              </div>
            </div>
            <ul className="divide-y divide-slate-50 max-h-44 overflow-y-auto">
              {activity.slice(0,10).map((item:any, i:number) => (
                <li key={i} className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50 transition-colors">
                  <span className="text-base mt-0.5 shrink-0">{actionIcon(item.action_type||"")}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-700 leading-snug line-clamp-2">{textoActividad(item.description || item.action_type)}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{timeAgo(item.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
            </>
          )}
        </div>
      );

      case "chat": return (
        <div onClick={() => goTo("/dashboard/chat")} className="cursor-pointer group bg-white rounded-xl border border-slate-200 overflow-hidden hover:border-slate-300 transition-colors">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              {handle}
              <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
                <MessageSquare size={14} className="text-[#ab0433]" />
              </div>
              <h3 className="font-semibold text-slate-800 text-base">{t("Chat interno")}</h3>
            </div>
            <ChevronRight size={14} className="text-slate-300 group-hover:text-red-500 transition-colors" />
          </div>
          <div className="grid grid-cols-3">
            <div className="px-5 py-4 border-r border-slate-100">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Canales")}</p>
              <p className="mt-1 text-xl font-bold text-slate-800">{chatStats.canales}</p>
            </div>
            <div className="px-5 py-4 border-r border-slate-100 bg-violet-50/50">
              <p className="text-[10px] font-bold uppercase tracking-widest text-violet-500">{t("No leídos")}</p>
              <p className="mt-1 text-xl font-bold text-violet-700">{chatStats.noLeidos}</p>
            </div>
            <div className="px-5 py-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("DM")}</p>
              <p className="mt-1 text-xl font-bold text-slate-700">{chatStats.directos}</p>
            </div>
          </div>
        </div>
      );

      case "whatsapp": return (
        <div onClick={() => goTo("/dashboard/whatsapp")} className="cursor-pointer group bg-white rounded-xl border border-slate-200 overflow-hidden hover:border-slate-300 transition-colors">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              {handle}
              <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
                <MessageCircle size={14} className="text-[#ab0433]" />
              </div>
              <h3 className="font-semibold text-slate-800 text-base">{t("WhatsApp")}</h3>
            </div>
            <ChevronRight size={14} className="text-slate-300 group-hover:text-red-500 transition-colors" />
          </div>
          <div className="px-5 py-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Estado")}</p>
                <p className={`mt-1 text-sm font-bold ${waStats.configurado ? "text-emerald-600" : "text-slate-500"}`}>
                  {waStats.configurado ? t("Configurado") : t("Pendiente")}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${waStats.webhook ? "bg-emerald-50 text-emerald-600" : "bg-amber-50 text-amber-600"}`}>
                {waStats.webhook ? t("Webhook listo") : t("Webhook pendiente")}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Programados")}</p>
                <p className="mt-1 text-lg font-bold text-slate-800">{waStats.programados}</p>
              </div>
              <div className="rounded-2xl bg-slate-50 px-4 py-3">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Origen")}</p>
                <p className="mt-1 text-sm font-bold text-slate-700">{waStats.origen}</p>
              </div>
            </div>
          </div>
        </div>
      );

      case "correo": return (
        <div className="group bg-white rounded-xl border border-slate-200 hover:border-slate-300 transition-colors overflow-hidden flex flex-col">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {handle}
              <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
                <Mail size={14} className="text-[#ab0433]" />
              </div>
              <h3 className="font-semibold text-slate-800 text-base shrink-0">{t("Correo")}</h3>
              {emailStats.unread > 0 && (
                <span className="shrink-0 rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white leading-none">
                  {emailStats.unread}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {emailAccounts.length > 0 ? (
                <div className="relative" ref={emailAccountMenuRef} onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    onClick={() => setEmailAccountMenuOpen((v) => !v)}
                    className="bg-white border border-slate-200 hover:border-slate-300 rounded-full px-3 py-1 flex items-center gap-1.5 transition-colors"
                  >
                    <span className="text-[10px] font-medium text-slate-600 truncate max-w-[130px]">
                      {emailAccounts.find((a: any) => a.id === selectedEmailAccountId)?.label || t("Cuenta")}
                    </span>
                    <ChevronDown size={9} className={`text-slate-400 transition-transform ${emailAccountMenuOpen ? "rotate-180" : ""}`} />
                  </button>

                  {emailAccountMenuOpen && (
                    <div className="absolute right-0 top-full mt-1.5 w-56 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl z-30 py-1.5">
                      {emailAccounts.map((acc: any) => {
                        const label = acc.label || "Cuenta";
                        const active = acc.id === selectedEmailAccountId;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => {
                              setSelectedEmailAccountId(acc.id);
                              fetchEmailMessages(acc.id);
                              setEmailAccountMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs transition-colors ${
                              active ? "text-blue-700 font-semibold bg-blue-50/60" : "text-slate-600 hover:bg-slate-50 font-medium"
                            }`}
                          >
                            <span className="truncate">{label}</span>
                            {active && <Check size={13} className="shrink-0 text-blue-600" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : gmailProfilesFetchFailed ? (
                // No hay ninguna cuenta que listar (la de Gmail no se pudo ni
                // comprobar) -- en vez de un selector con una cuenta que quizá
                // ya no esté vinculada, se pide reconectar directamente.
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); goTo("/dashboard/correo"); }}
                  className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[10px] font-bold text-amber-700 transition-colors hover:bg-amber-100"
                >{t("Conectar cuenta")}</button>
              ) : null}
              <ChevronRight size={14} onClick={() => goTo("/dashboard/correo")} className="cursor-pointer text-slate-300 group-hover:text-red-500 transition-colors" />
            </div>
          </div>
          {gmailProfilesDebug && !gmailProfilesFetchFailed && emailAccounts.length === 0 && (
            <p className="px-4 py-1.5 text-[10px] text-amber-600 bg-amber-50 border-b border-amber-100">
              {gmailProfilesDebug}
            </p>
          )}
          {emailMsgLoading ? (
            <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
          ) : emailMessages.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">{t("Sin mensajes recientes")}</p>
          ) : (
            <div className="flex flex-col divide-y divide-slate-100/80">
              {emailMessages.slice(0, 5).map((msg: any, i: number) => (
                <div
                  key={i}
                  className={`group relative flex cursor-pointer items-start gap-3.5 p-4 hover:bg-slate-50 transition-colors ${!msg.is_read ? "bg-blue-50/20" : ""} ${deletingEmailId === msg.id ? "opacity-40 pointer-events-none" : ""}`}
                  onClick={() => openEmailPreview(msg)}
                >
                  {!msg.is_read && <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-blue-500" />}
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${!msg.is_read ? "bg-blue-500 shadow-sm shadow-blue-500/30" : "bg-slate-200 border border-slate-300"}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 mb-0.5">
                      <h4 className={`truncate text-[13px] pr-2 ${!msg.is_read ? "font-bold text-slate-900" : "font-semibold text-slate-700"}`}>
                        {msg.from_name || msg.from_email || t("Desconocido")}
                      </h4>
                      {/* Iconos de acción directos al pasar el ratón -- antes había
                          que abrir un menú de "···" para marcar leído o eliminar. */}
                      <span className="flex shrink-0 items-center gap-0.5">
                        <span className={`whitespace-nowrap text-[10px] transition-opacity group-hover:opacity-0 ${!msg.is_read ? "font-bold text-blue-600" : "font-medium text-slate-400"}`}>
                          {msg.sent_at ? timeAgo(msg.sent_at) : ""}
                        </span>
                        <span className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                          {!msg.is_read && (
                            <button
                              type="button"
                              title={t("Marcar como leído")}
                              onClick={(e) => { e.stopPropagation(); markEmailRead(msg.id); }}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-blue-50 hover:text-blue-600 transition-colors"
                            >
                              <MailOpen size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            title={t("Eliminar")}
                            onClick={(e) => { e.stopPropagation(); deleteEmailMsg(msg); }}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                          >
                            <Trash2 size={14} />
                          </button>
                        </span>
                      </span>
                    </div>
                    <p className={`truncate text-xs ${!msg.is_read ? "font-medium text-slate-800" : "text-slate-500"}`}>
                      {msg.subject || t("(Sin asunto)")}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
          <button
            onClick={() => goTo("/dashboard/correo")}
            className="mt-auto px-4 py-2.5 bg-slate-50 border-t border-slate-100 flex items-center justify-center gap-1.5 text-[11px] font-bold text-slate-500 hover:text-blue-600 uppercase tracking-wider transition-colors"
          >{t("Abrir bandeja de entrada")}{" "}<ArrowRight size={11} />
          </button>
        </div>
      );

      case "facturacion": return (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          {/* Header */}
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 shrink-0">
              {handle}
              <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center shrink-0">
                <Receipt size={14} className="text-[#ab0433]" />
              </div>
              <h3 className="font-semibold text-slate-800 text-base">{t("Facturación")}</h3>
            </div>
            <div className="flex items-center gap-1.5 justify-end">
              <StyledDropdown
                selected={billingYear}
                label={billingYear}
                options={yearOptions}
                onSelect={setBillingYear}
              />
              <StyledDropdown
                selected={billingQtr}
                label={PERIODS.find(p => p.id === billingQtr)?.label ?? t("Todo el año")}
                options={PERIODS}
                onSelect={setBillingQtr}
              />
              <button
                onClick={() => goTo("/dashboard/facturacion")}
                className="flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-600 px-2 py-1 text-[11px] font-bold text-slate-600 transition-colors"
              >{t("Ver")}{" "}<ChevronRight size={11} />
              </button>
            </div>
          </div>
          {/* Body */}
          {billingError ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <p className="text-xs text-slate-500">{t("No se pudieron cargar los datos de facturación.")}</p>
              <button
                onClick={retryBilling}
                disabled={billingRetrying}
                className="flex items-center gap-1.5 rounded-lg bg-slate-100 hover:bg-red-50 hover:text-red-600 px-3 py-1.5 text-[11px] font-bold text-slate-600 transition-colors disabled:opacity-50"
              >
                {billingRetrying ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}{t("Reintentar")}</button>
            </div>
          ) : !billingCalc ? (
            <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
          ) : (
            <div className="p-4">
              {/* Total destacado */}
              <div className={`flex items-center justify-between rounded-2xl px-4 py-3 mb-3 ${billingCalc.total>=0 ? "bg-emerald-50" : "bg-red-50"}`}>
                <div>
                  <p className={`text-[10px] font-bold uppercase tracking-wider ${billingCalc.total>=0 ? "text-emerald-600" : "text-red-500"}`}>{t("Total del periodo")}</p>
                  <p className={`text-2xl font-extrabold leading-tight ${billingCalc.total>=0 ? "text-emerald-700" : "text-red-600"}`}>{fmtEur(billingCalc.total)}</p>
                </div>
                {billingCalc.facturasVencidas > 0 && (
                  <div className="peligro flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-red-600 shadow-sm">
                    <AlertTriangle size={11} />
                    {billingCalc.facturasVencidas}{" "}{t("vencida")}{billingCalc.facturasVencidas === 1 ? "" : "s"}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 mb-3">
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-[10px] font-semibold text-slate-500 mb-0.5">{t("Ingresos")}{" "}<span className="text-slate-400 font-normal">({billingCalc.numFacturas})</span></p>
                  <p className="text-sm font-bold text-emerald-600 leading-tight">{fmtEur(billingCalc.ingresos)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-[10px] font-semibold text-slate-500 mb-0.5">{t("Gastos")}{" "}<span className="text-slate-400 font-normal">({billingCalc.numGastos})</span></p>
                  <p className="text-sm font-bold text-red-500 leading-tight">{fmtEur(billingCalc.gastosTot)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-[10px] font-semibold text-slate-500 mb-0.5">{t("Cobrado")}</p>
                  <p className="text-sm font-bold text-emerald-600 leading-tight">{fmtEur(billingCalc.cobrado)}</p>
                </div>
                <div className="rounded-xl bg-slate-50 px-3 py-2">
                  <p className="text-[10px] font-semibold text-slate-500 mb-0.5">{t("Pendiente de cobro")}</p>
                  <p className="text-sm font-bold text-amber-600 leading-tight">{fmtEur(billingCalc.pendienteCobro)}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 -mx-4 -mb-4 px-4 pb-4 bg-slate-50 rounded-b-2xl">
                <div>
                  <p className="text-[10px] text-slate-400">{t("IVA a liquidar")}</p>
                  <p className="text-sm font-bold text-slate-700">{fmtEur(billingCalc.ivaLiq)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-400">{t("IRPF a liquidar")}</p>
                  <p className="text-sm font-bold text-slate-700">0,00 €</p>
                </div>
              </div>
            </div>
          )}
        </div>
      );

      default: return null;
    }
  }

  return (
    <div className="relative space-y-6">

      {/* CABECERA */}
      <div className="relative z-20 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 anim-fade-up">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold text-slate-900">
              {greeting}, <span className="text-red-600">{user?.firstName || t("usuario")}</span>
            </h1>
            {weather && (
              <div className="flex items-center gap-1.5 rounded-xl bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-600">
                <span className="text-base leading-none">{weather.emoji}</span>
                <span>{weather.temp}°C</span>
                {weather.city && <span className="text-slate-400 font-normal hidden sm:inline">· {weather.city}</span>}
              </div>
            )}
            <FiestaCartel />
          </div>
          <p className="text-sm text-slate-500 mt-1">{fechaCabecera()}</p>
        </div>
        <div className="flex flex-wrap gap-2 items-center">

          {/* Nuevo Cliente */}
          <div className="relative" ref={clienteMenuRef}>
            <button onClick={() => setShowClienteMenu(v => !v)} className={`flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-lg font-semibold text-sm shadow-sm border transition-all select-none ${showClienteMenu?"bg-slate-100 text-slate-800 border-slate-300":"bg-white border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
              <Plus size={15} />{" "}{t("Nuevo Cliente")}{" "}<ChevronDown size={13} className={`transition-transform ${showClienteMenu?"rotate-180":""}`} />
            </button>
            {showClienteMenu && (
              <div className="absolute left-0 top-full z-50 mt-2 w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-300/40">
                <div className="border-b border-slate-100 px-5 py-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-slate-400">{t("Alta de clientes")}</p>
                  <h3 className="mt-1 text-sm font-semibold text-slate-900">{t("Elige cómo quieres agregar clientes")}</h3>
                </div>
                <div className="px-3 py-3">
                  {[
                    { label:"Crear manualmente", desc:"Crea un cliente desde cero introduciendo sus datos manualmente.", icon:<Plus size={17}/>, cls:"bg-emerald-100 text-emerald-600", to:"/dashboard/clientes/new" },
                    { label:"Con DNI", desc:"Sube anverso y reverso del DNI para rellenar la ficha automáticamente.", icon:<ScanLine size={17}/>, cls:"bg-blue-100 text-blue-600", to:"/dashboard/clientes/new?mode=dni" },
                    { label:"Con enlace", desc:"Genera un enlace para que el cliente rellene sus datos directamente.", icon:<ExternalLink size={17}/>, cls:"bg-amber-100 text-amber-600", to:"/dashboard/clientes/invitar" },
                    { label:"Importar CSV", desc:"Sube un archivo CSV con múltiples clientes a la vez.", icon:<FileSpreadsheet size={17}/>, cls:"bg-sky-100 text-sky-700", to:"/dashboard/clientes/importar-csv" },
                  ].map(item => (
                    <button key={item.label} onClick={() => { setShowClienteMenu(false); navigate(item.to); }} className="flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left hover:bg-slate-50 transition-colors">
                      <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${item.cls}`}>{item.icon}</div>
                      <div><p className="text-base font-bold text-slate-800">{t(item.label)}</p><p className="mt-1 text-sm leading-6 text-slate-500">{t(item.desc)}</p></div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Nuevo Expediente */}
          <div className="relative -mr-1" ref={altaMenuRef}>
            <button onClick={() => setShowAltaMenu(v => !v)} className={`flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-lg font-semibold text-sm shadow-md shadow-red-200 transition-all select-none ${showAltaMenu?"bg-red-800 text-white":"bg-red-600 hover:bg-red-700 text-white"}`}>
              <Plus size={15} />{" "}{t("Nuevo Expediente")}{" "}<ChevronDown size={13} className={`transition-transform ${showAltaMenu?"rotate-180":""}`} />
            </button>
            {showAltaMenu && (
              <div className="absolute right-0 top-full z-50 mt-2 w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-300/40">
                <div className="border-b border-slate-100 px-5 py-4">
                  <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-slate-400">{t("Alta de expedientes")}</p>
                  <h3 className="mt-1 text-sm font-semibold text-slate-900">{t("Elige cómo quieres agregar expedientes")}</h3>
                </div>
                <div className="px-3 py-3">
                  {[
                    { label:"Crear manualmente", desc:"Crea un expediente desde cero introduciendo los datos manualmente.", icon:<Plus size={17}/>, cls:"bg-emerald-100 text-emerald-600", to:"/dashboard/expedientes?nuevo=1" },
                    { label:"Importar desde CSV", desc:"Sube un archivo CSV con múltiples expedientes a la vez.", icon:<FileSpreadsheet size={17}/>, cls:"bg-blue-100 text-blue-600", to:"/dashboard/expedientes?mode=csv" },
                    { label:"Desde documentos", desc:"Procesa documentos para crear expedientes automáticamente.", icon:<ClipboardList size={17}/>, cls:"bg-amber-100 text-amber-700", to:"/dashboard/expedientes?mode=docs" },
                  ].map(item => (
                    <button key={item.label} onClick={() => { setShowAltaMenu(false); navigate(item.to); }} className="flex w-full items-start gap-3 rounded-2xl px-3 py-3 text-left hover:bg-slate-50 transition-colors">
                      <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${item.cls}`}>{item.icon}</div>
                      <div><p className="text-base font-bold text-slate-800">{t(item.label)}</p><p className="mt-1 text-sm leading-6 text-slate-500">{t(item.desc)}</p></div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Dots */}
          <div className="relative" ref={dotsMenuRef}>
            <button onClick={() => setShowDotsMenu(v => !v)} title={t("Más opciones")} className={`flex items-center justify-center h-9 w-9 rounded-lg border transition-all ${showDotsMenu?"bg-slate-100 border-slate-300 text-slate-800":"bg-white border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
              <MoreHorizontal size={16} />
            </button>
            {showDotsMenu && (
              <div className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                <button onClick={() => { setShowDotsMenu(false); setShowWidgetPicker(true); }} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors">
                  <LayoutGrid size={14} className="text-slate-400" />{" "}{t("Elegir elementos")}</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* INDICADORES: franja a lo ancho */}
      {visibleWidgets.includes("indicadores") && <div className="anim-fade-up">{renderWidget("indicadores", null)}</div>}

      {/* WIDGETS */}
      <div ref={panelRef}>
      {orderedVisible.length === 0 ? (visibleWidgets.includes("indicadores") ? null :
        <div className="flex flex-col items-center justify-center py-16 text-slate-400 gap-3">
          <LayoutGrid size={32} className="opacity-20" />
          <p className="text-sm">{t("Sin elementos visibles. Pulsa")}{" "}<strong>···</strong>{" "}{t("para elegir qué mostrar.")}</p>
        </div>
      ) : colsUsadas === 1 ? (
        // < 768px: un solo carril, sin drag-and-drop (con una única columna
        // no hay huecos que evitar ni filas que desalinear).
        <div className="flex flex-col gap-4">
          {flatMobileOrder.map((id, idx) => (
            <div key={id} className="anim-fade-up" style={{ animationDelay: `${Math.min(idx, 8) * 70}ms` }}>
              {renderWidget(id, null)}
            </div>
          ))}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} autoScroll={false}>
          <div className="grid gap-4 items-start" style={{ gridTemplateColumns: `repeat(${colsUsadas}, minmax(0, 1fr))` }}>
            {columns.map((col, colIdx) => (
              <MasonryColumn key={`col-${colIdx}`} id={`col-${colIdx}`} items={col}>
                {col.map((id, idx) => (
                  <SortableWidget key={id} id={id} animDelay={Math.min(colIdx + idx, 8) * 70} onAltura={anotarAltura}>
                    {(handle) => renderWidget(id, handle)}
                  </SortableWidget>
                ))}
              </MasonryColumn>
            ))}
          </div>
          <DragOverlay>
            {activeId ? (
              <div className="rounded-xl shadow-2xl shadow-slate-900/20 rotate-1">
                {renderWidget(activeId, null)}
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
      </div>

      {showWidgetPicker && (
        <WidgetPickerModal visible={visibleWidgets} isAdmin={isAdmin} onClose={() => setShowWidgetPicker(false)} onSave={saveVisible} />
      )}

      {previewEmailId && (
        <EmailPreviewModal
          data={previewEmailData}
          loading={previewLoading}
          deleting={deletingEmailId === previewEmailId}
          onClose={closeEmailPreview}
          onReply={() => { const id = previewEmailId; closeEmailPreview(); navigate(`/dashboard/correo?openEmail=${id}&reply=1`); }}
          onOpenFull={() => { const id = previewEmailId; closeEmailPreview(); navigate(`/dashboard/correo?openEmail=${id}`); }}
          onDelete={() => deleteEmailMsg({ id: previewEmailId, is_read: true })}
        />
      )}
    </div>
  );
}
