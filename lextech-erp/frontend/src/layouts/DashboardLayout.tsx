import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, createContext, useContext } from "react";

export const SidebarContext = createContext({ isCollapsed: false });
export function useSidebar() { return useContext(SidebarContext); }
import { Spinner } from "../components/Spinner";
import { CrearOrganizacionHost, abrirCrearOrganizacion } from '../components/CrearOrganizacionModal';
import { createPortal } from "react-dom";
import { Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { Clock,
  LayoutDashboard, Briefcase, Users, Settings,
  Menu, Search, X, Bell, Calendar,
  MessageCircle, Instagram, Bot, Send, ChevronRight, ChevronLeft, Loader2, History, CheckCircle2,
  MessageSquare, LogOut, Mail, Library, Receipt, Sparkles, ChevronsUpDown,
  MoreVertical, RotateCcw, Copy, Check, Crown, ShieldCheck, UserRound, ArrowRight,
  Pen, AlertTriangle, RefreshCw, Link2, Plus, Trash2, Scale, Gavel, ChevronDown,
  Wallet, CreditCard, Building2, BarChart3, FileText, Calculator, Square, BellRing, LifeBuoy, CalendarCheck, UserX, HeartHandshake, Database,
} from "lucide-react";
import { UserButton, useUser, useAuth, useClerk } from "@clerk/clerk-react";
import { getDeviceId, safeJson, waitForClientIp, resolveUploadUrl } from "../lib/api";
import { useOrganizacion } from "../lib/useOrganizacion";
import { PantallaSegura } from "../lib/errores";
import PaletaComandos, { abrirPaleta } from "../components/PaletaComandos";
import DriveConnectPrompt from "../components/DriveConnectPrompt";
import StorageStatusIcons from "../components/StorageStatusIcons";
import { AI_MODELS, MODEL_STORAGE_KEY, pickInitialModel, useVantiaUsageOnDemand, VantiaModelPickerPanel } from "../components/VantiaModelPicker";
import { useIsMobile } from "../lib/useIsMobile";
import { useChatUnread } from "../contexts/ChatUnreadContext";
import { useEmailUnread } from "../contexts/EmailUnreadContext";
import { useWhatsAppUnread, WA_LAST_SEEN_KEY } from "../contexts/WhatsAppUnreadContext";
import { useDocumentProcessing } from "../contexts/DocumentProcessingContext";
import { usePushNotifications, soltarPushDeEsteNavegador } from "../lib/usePushNotifications";
import { useVistasStatus } from "../lib/useVistasStatus";
import { useAparienciaClerk, useFiestasActivas } from "../lib/preferencias";
import { suscribirTiempoReal } from "../lib/realtime";
import { PumpkinShape, isHalloweenActive, HalloweenDecor } from "../components/HalloweenDecor";
import { GorroAsistente, NavidadDecor } from "../components/NavidadDecor";
import AvisoConectorEscritorio from "../components/AvisoConectorEscritorio";

// Días entre hoy y una fecha, contados en el calendario de Madrid (antes en
// la hora local del navegador y con redondeos: de noche decía "Vence hoy"
// cuando era mañana).
const ymdMadrid = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(d);
function diasHastaMadrid(fecha: string | Date): number {
  const a = Date.parse(ymdMadrid(new Date()) + "T00:00:00Z");
  const b = Date.parse(ymdMadrid(new Date(fecha)) + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}
// De qué fuente viene cada aviso de la campana (por el prefijo de su id).
const fuenteDeAviso = (id: string) =>
  id.startsWith("chat-") ? "chat" : id.startsWith("email-") ? "email" : id.startsWith("wa-") ? "wa"
  : id.startsWith("plazo-exp-") ? "exp" : id.startsWith("plazo-") ? "tareas" : id.startsWith("soporte-") ? "soporte"
  : id.startsWith("vista-") ? "vistas" : id.startsWith("auto-") ? "auto" : id.startsWith("ig-") ? "ig" : "otro";
import type { Modulo } from "../lib/useOrganizacion";
import { t, t as tr, tn, idioma, locale as localeApp } from '../lib/i18n';
import { aviso } from "../lib/avisos";
import { comprobarBorrado, comprobarRespuesta } from "../lib/useUndoDelete";
import { haceTiempo } from "../lib/haceTiempo";

// Qué módulo de la matriz de permisos (Configuración → Gestión de usuarios →
// Roles y permisos) gobierna cada entrada de navegación/búsqueda. Las que no
// aparecen aquí (Dashboard, Trazabilidad, Chat IA...) no están sujetas a esa
// matriz, se ven siempre.
const NAV_MODULE_MAP: Record<string, Modulo> = {
  Clientes: "clientes",
  CRM: "clientes",
  "Base de datos": "directorio",
  Procuradores: "directorio",
  Abogados: "directorio",
  "Partes contrarias": "directorio",
  Expedientes: "expedientes",
  Agenda: "agenda",
  Tareas: "tareas",
  Chat: "chat",
  "Comunicación Externa": "whatsapp",
  Correo: "correo",
  Documental: "documental",
  Documentos: "documental",
  // Todas las pestañas de Tesorería son en realidad la misma página --
  // comparten el mismo módulo de permisos.
  "Facturación": "facturacion",
  "Tesorería": "facturacion",
  "Resumen": "facturacion",
  "Por facturar": "facturacion",
  "Facturas y cobros": "facturacion",
  "Tarjetas": "facturacion",
  "Analítica": "facturacion",
  "Facturas": "facturacion",
  "Gastos": "facturacion",
  "Presupuestos": "facturacion",
  "Pagos y Cobros": "facturacion",
  "Contactos": "facturacion",
  "Cuentas": "facturacion",
  "Conexión Quipu": "facturacion",
};
function moduloForPath(path: string): Modulo | null {
  if (path.startsWith("/dashboard/clientes") || path.startsWith("/dashboard/crm")) return "clientes";
  if (path.startsWith("/dashboard/base-datos")) return "directorio";
  if (path.startsWith("/dashboard/procuradores") || path.startsWith("/dashboard/abogados") || path.startsWith("/dashboard/contrarios")) return "directorio";
  if (path.startsWith("/dashboard/expedientes")) return "expedientes";
  if (path.startsWith("/dashboard/agenda")) return "agenda";
  if (path.startsWith("/dashboard/tareas")) return "tareas";
  if (path.startsWith("/dashboard/chat-ia")) return null;
  if (path.startsWith("/dashboard/chat")) return "chat";
  if (path.startsWith("/dashboard/whatsapp")) return "whatsapp";
  if (path.startsWith("/dashboard/correo")) return "correo";
  if (path.startsWith("/dashboard/documental")) return "documental";
  if (path.startsWith("/dashboard/facturacion")) return "facturacion";
  return null;
}

// ── Módulos buscables ────────────────────────────────────────────────────────
const MODULES = [
  { name: "Dashboard",      path: "/dashboard",              icon: LayoutDashboard, desc: t("Panel de control") },
  { name: "Expedientes",    path: "/dashboard/expedientes",  icon: Briefcase,       desc: t("Gestión de expedientes") },
  { name: "Clientes",       path: "/dashboard/clientes",     icon: Users,           desc: t("Base de datos de clientes") },
  { name: "Nuevo Cliente",  path: "/dashboard/clientes/new", icon: Users,           desc: t("Alta de nuevo cliente") },
  { name: "CRM",            path: "/dashboard/crm",          icon: HeartHandshake,       desc: t("Clientes potenciales: oportunidades y seguimiento") },
  { name: "Base de datos",  path: "/dashboard/base-datos",   icon: Database,        desc: t("Fichas del despacho en árbol: trabajadores, contrarios, abogados, juzgados, notarías…") },
  { name: "Procuradores",   path: "/dashboard/procuradores", icon: Scale,           desc: t("Directorio de procuradores") },
  { name: "Abogados",       path: "/dashboard/abogados",     icon: Gavel,           desc: t("Directorio de abogados") },
  { name: "Partes contrarias", path: "/dashboard/contrarios", icon: UserX,         desc: t("Partes contrarias habituales: correo y datos básicos") },
  { name: "Trazabilidad",   path: "/dashboard/config?section=trazabilidad", icon: History, desc: t("Historial de accesos y acciones (en Configuración)") },
  { name: "Agenda",         path: "/dashboard/agenda",       icon: Calendar,        desc: t("Calendario y citas") },
  { name: "Tareas",         path: "/dashboard/tareas",       icon: CheckCircle2,    desc: t("Tareas y plazos del usuario") },
  { name: "Chat",           path: "/dashboard/chat",         icon: MessageSquare,   desc: t("Chat de equipo") },
  { name: "Comunicación Externa", path: "/dashboard/whatsapp", icon: MessageCircle, desc: t("Mensajería con clientes por los canales conectados (WhatsApp…)") },
  { name: "Correo",         path: "/dashboard/correo",       icon: Mail,            desc: t("Gestor de correo electrónico") },
  { name: "Vistas",         path: "/dashboard/vistas",       icon: CalendarCheck,   desc: t("Vistas recibidas por correo pendientes de confirmar") },
  { name: "Documentos",     path: "/dashboard/documentos",   icon: FileText,        desc: t("Editor de texto con IA: escritos, cartas y contratos") },
  { name: "Documental",     path: "/dashboard/documental",   icon: Library,         desc: t("Cendoj, BOE y Lexnet") },
  { name: "Calculadora",    path: "/dashboard/calculadora",  icon: Calculator,      desc: t("Honorarios, tasación de costas y jura de cuentas") },
  { name: "Tesorería",         path: "/dashboard/facturacion",                  icon: Receipt,  desc: t("Por facturar, por cobrar, vencido y cobrado") },
  { name: "Por facturar",      path: "/dashboard/facturacion?tab=por_facturar", icon: Wallet,   desc: t("Trabajo y honorarios sin facturar") },
  { name: "Facturas y cobros", path: "/dashboard/facturacion?tab=facturas",     icon: FileText, desc: t("Facturas emitidas y su estado de cobro") },
  { name: "Tarjetas",          path: "/dashboard/facturacion?tab=tarjetas",     icon: CreditCard, desc: t("Tarjetas del despacho y gastos pagados con ellas") },
  { name: "Conexión Quipu",    path: "/dashboard/facturacion?tab=config",       icon: Settings, desc: t("Configuración de la conexión con Quipu") },
  { name: "Chat IA",        path: "/dashboard/chat-ia",      icon: Sparkles,        desc: t("Asistente IA con herramientas e historial") },
  { name: "Centro de soporte", path: "/dashboard/soporte",   icon: LifeBuoy,        desc: t("Tickets de soporte técnico") },
  { name: "Configuración",  path: "/dashboard/config",       icon: Settings,        desc: t("Ajustes del sistema") },
];

type NavChild = { name: string; href: string; icon: React.ComponentType<{ className?: string }> };
type NavItem  = { name: string; href?: string; icon: React.ComponentType<{ className?: string }>; children?: NavChild[] };

const NAV_ITEMS: NavItem[] = [
  { name: "Dashboard",    href: "/dashboard",             icon: LayoutDashboard },
  { name: "Expedientes",  href: "/dashboard/expedientes", icon: Briefcase },
  { name: "CRM",          href: "/dashboard/crm",         icon: HeartHandshake },
  {
    name: "Directorio",
    icon: Users,
    children: [
      { name: "Base de datos", href: "/dashboard/base-datos",   icon: Database },
      { name: "Clientes",     href: "/dashboard/clientes",     icon: Users },
      { name: "Procuradores", href: "/dashboard/procuradores", icon: Scale },
      { name: "Abogados",     href: "/dashboard/abogados",     icon: Gavel },
      { name: "Partes contrarias", href: "/dashboard/contrarios", icon: UserX },
    ],
  },
  { name: "Trazabilidad", href: "/dashboard/trazabilidad", icon: History },
  { name: "Agenda",       href: "/dashboard/agenda",      icon: Calendar },
  { name: "Tareas",       href: "/dashboard/tareas",      icon: CheckCircle2 },
  { name: "Chat",         href: "/dashboard/chat",        icon: MessageSquare },
  { name: "Comunicación Externa", href: "/dashboard/whatsapp", icon: MessageCircle },
  { name: "Correo",       href: "/dashboard/correo",      icon: Mail },
  { name: "Vistas",       href: "/dashboard/vistas",      icon: CalendarCheck },
  { name: "Documentos",   href: "/dashboard/documentos",  icon: FileText },
  { name: "Documental",   href: "/dashboard/documental",  icon: Library },
  {
    name: "Tesorería",
    icon: Receipt,
    children: [
      // Reestructurada (21/12/2026): de 9 secciones a 4. Las antiguas siguen
      // abriendo por su enlace (?tab=gastos…) mientras se terminan de revisar.
      { name: "Resumen",           href: "/dashboard/facturacion",                  icon: Receipt },
      { name: "Por facturar",      href: "/dashboard/facturacion?tab=por_facturar", icon: Wallet },
      { name: "Facturas y cobros", href: "/dashboard/facturacion?tab=facturas",     icon: FileText },
      { name: "Tarjetas",          href: "/dashboard/facturacion?tab=tarjetas",     icon: CreditCard },
      { name: "Conexión Quipu",    href: "/dashboard/facturacion?tab=config",       icon: Settings },
    ],
  },
  { name: "Calculadora",  href: "/dashboard/calculadora", icon: Calculator },
  { name: "Chat IA",      href: "/dashboard/chat-ia",     icon: Sparkles },
];

const NAV_GROUPS = [
  {
    label: t("Principal"),
    items: ["Dashboard", "Expedientes", "CRM", "Directorio", "Agenda", "Tareas"],
  },
  {
    label: t("Comunicación"),
    items: ["Chat", "Correo", "Vistas", "Comunicación Externa"],
  },
  {
    label: t("Gestión"),
    // Trazabilidad está en Configuración (14/10/2026).
    items: ["Tesorería", "Calculadora", "Documentos", "Documental", "Chat IA"],
  },
];

// ── Contexto Dominica por módulo ───────────────────────────────────────────────
function getVantiaContext(pathname: string): string {
  const base = getVantiaContextoEs(pathname);
  return idioma() === "en" ? `${base}\n\nThe user is using the app in English: always answer in English.` : base;
}
function getVantiaContextoEs(pathname: string): string {
  if (pathname.startsWith("/dashboard/clientes"))
    return "Eres Dominica, especializado en gestión de clientes para despachos de abogados. Ayudas con altas de clientes, consultas de datos, LOPD, NIF/CIF, tipos de documentos y todo lo relacionado con la base de clientes del despacho. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/expedientes"))
    return "Eres Dominica, especializado en gestión de expedientes judiciales. Conoces el flujo de un expediente legal, plazos procesales, tipos de procedimientos y cómo gestionar casos en un despacho. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/agenda"))
    return "Eres Dominica, especializado en gestión de agenda y citas para un despacho legal. Ayudas con vistas, reuniones, plazos judiciales, y organización del tiempo. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/chat-ia"))
    return "Eres Dominica, asistente IA avanzado del despacho. Ayudas con consultas complejas, uso de herramientas, recuperación de historial y apoyo transversal a todos los módulos. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/chat"))
    return "Eres Dominica, asistente del despacho. En este momento el usuario está en el chat de equipo. Puedes ayudar a redactar mensajes, resumir conversaciones o resolver dudas jurídicas puntuales. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/whatsapp"))
    return "Eres Dominica, asistente de WhatsApp del despacho. Ayudas con mensajería comercial y operativa, respuestas rápidas, seguimiento de conversaciones y comunicación con clientes. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/correo"))
    return "Eres Dominica, asistente de correo del despacho. Ayudas a redactar emails profesionales, responder comunicaciones, resumir correos y organizar la bandeja de entrada. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/documental"))
    return "Eres Dominica, asistente documental del despacho. Ayudas con búsquedas en el BOE, resúmenes normativos y localización de documentación jurídica. CENDOJ y LexNET solo están disponibles como enlace directo al portal oficial, no tienes acceso a búsqueda automática sobre ellos. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/facturacion"))
    return "Eres Dominica, asistente de contabilidad y facturación del despacho. Ayudas con honorarios, facturas, cobros, vencimientos y control económico. Responde siempre en español.";
  if (pathname.startsWith("/dashboard/config"))
    return "Eres Dominica, asistente de configuración de DOMINICA Legis ERP. Ayudas con ajustes del sistema, usuarios, permisos y personalización. Responde siempre en español.";
  return "Eres Dominica, el asistente inteligente de DOMINICA Legis ERP, un ERP para despachos de abogados. Tienes conocimientos generales de derecho español, gestión de despachos, expedientes, clientes y documentación. Eres útil, conciso y profesional. Responde siempre en español.";
}

function getVantiaLabel(pathname: string): string {
  return t(getVantiaLabelEs(pathname));
}
function getVantiaLabelEs(pathname: string): string {
  if (pathname.startsWith("/dashboard/clientes"))    return "Especialista en Clientes";
  if (pathname.startsWith("/dashboard/expedientes")) return "Especialista en Expedientes";
  if (pathname.startsWith("/dashboard/agenda"))      return "Especialista en Agenda";
  if (pathname.startsWith("/dashboard/chat-ia"))      return "Asistente IA Avanzado";
  if (pathname.startsWith("/dashboard/chat"))         return "Asistente de Equipo";
  if (pathname.startsWith("/dashboard/whatsapp"))     return "Asistente de WhatsApp";
  if (pathname.startsWith("/dashboard/correo"))       return "Asistente de Correo";
  if (pathname.startsWith("/dashboard/documental"))   return "Asistente Documental";
  if (pathname.startsWith("/dashboard/facturacion"))  return "Asistente de Facturación";
  return "Asistente General";
}

// ── helpers ──────────────────────────────────────────────────────────────────
const timeAgo = (dateStr: string) => haceTiempo(dateStr);
function actionIcon(t: string) {
  const value = String(t || "").toLowerCase();
  if (value.includes("correo") || value.includes("email")) return "??";
  if (value.includes("cliente")) return "??";
  if (value.includes("expediente")) return "??";
  if (value.includes("documento")) return "??";
  return "?";
}

// ── Dominica flotante (siempre visible, contextual) ───────────────────────────
interface ToolEvent { name: string; label: string; done: boolean }
// Propuesta de gestión de archivo (borrar/renombrar/mover un documento de
// expediente) que Dominica deja pendiente de confirmación -- nunca se ejecuta
// sola. Ver preparar_borrado_archivo / preparar_renombrado_archivo /
// preparar_movimiento_archivo en el backend.
// El backend ya manda "titulo"/"detalle" en español listos para pintar --
// así una herramienta "preparar_..." nueva no necesita ningún cambio aquí,
// solo dar esos dos campos en su respuesta (ver vantiaController.ts).
interface ActionProposal {
  token: string;
  tipo: string;
  titulo: string;
  detalle: string;
  resolving?: boolean;
  resolved?: "confirmed" | "cancelled" | "error";
  errorMsg?: string;
}

function ActionProposalCard({ proposal, onConfirm, onCancel }: {
  proposal: ActionProposal; onConfirm: () => void; onCancel: () => void;
}) {
  const boxCls = proposal.resolved === "confirmed" ? "border-emerald-200 bg-emerald-50"
    : proposal.resolved === "cancelled" ? "border-slate-200 bg-slate-50"
    : proposal.resolved === "error" ? "border-red-200 bg-red-50"
    : "border-amber-200 bg-amber-50";
  return (
    <div className={`rounded-xl border p-3 text-[12px] ${boxCls}`}>
      <p className="font-semibold text-slate-700">{proposal.titulo}</p>
      <p className="mt-0.5 text-slate-500">{proposal.detalle}</p>
      {proposal.resolved === "confirmed" && <p className="mt-1.5 flex items-center gap-1 font-semibold text-emerald-700"><Check size={12} />{" "}{t("Hecho")}</p>}
      {proposal.resolved === "cancelled" && <p className="mt-1.5 text-slate-400">{t("Cancelado.")}</p>}
      {proposal.resolved === "error" && <p className="peligro mt-1.5 text-red-600">{proposal.errorMsg || t("No se pudo completar.")}</p>}
      {!proposal.resolved && (
        <div className="mt-2 flex gap-2">
          <button type="button" disabled={proposal.resolving} onClick={onConfirm}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {proposal.resolving ? t("Aplicando…") : t("Confirmar")}
          </button>
          <button type="button" disabled={proposal.resolving} onClick={onCancel}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-50">{t("Cancelar")}</button>
        </div>
      )}
    </div>
  );
}

interface ChatMsg { role: "user" | "model"; text: string; toolEvents?: ToolEvent[]; actionProposals?: ActionProposal[] }

// Markdown ligero para las respuestas de Dominica: negrita, cursiva, código
// inline, listas con guion/asterisco y listas numeradas. No es un parser
// completo de Markdown (no hay tablas, enlaces ni bloques de código) — solo
// lo que el modelo usa realmente, para no arrastrar una librería entera.
function renderInlineMd(text: string, keyPrefix: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|(?<![\w*])\*([^*\n]+)\*(?!\w)/g;
  let lastIndex = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > lastIndex) parts.push(text.slice(lastIndex, m.index));
    if (m[1] !== undefined) parts.push(<strong key={`${keyPrefix}-${k++}`} className="font-semibold text-slate-900">{m[1]}</strong>);
    else if (m[2] !== undefined) parts.push(<code key={`${keyPrefix}-${k++}`} className="px-1.5 py-0.5 rounded-md bg-slate-100 text-[12px] font-mono text-red-700">{m[2]}</code>);
    else if (m[3] !== undefined) parts.push(<em key={`${keyPrefix}-${k++}`}>{m[3]}</em>);
    lastIndex = re.lastIndex;
  }
  if (lastIndex < text.length) parts.push(text.slice(lastIndex));
  return parts;
}

function renderMarkdownLite(text: string): React.ReactNode {
  const lines = text.split("\n");
  const blocks: React.ReactNode[] = [];
  const isBullet = (l: string) => /^\s*[-*]\s+/.test(l);
  const isNumbered = (l: string) => /^\s*\d+[.)]\s+/.test(l);
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") { i++; continue; }
    if (isBullet(line)) {
      const items: string[] = [];
      while (i < lines.length && isBullet(lines[i])) { items.push(lines[i].replace(/^\s*[-*]\s+/, "")); i++; }
      blocks.push(
        <ul key={`b-${key++}`} className="list-disc pl-5 space-y-1 my-1.5">
          {items.map((it, idx) => <li key={idx}>{renderInlineMd(it, `u${key}-${idx}`)}</li>)}
        </ul>
      );
      continue;
    }
    if (isNumbered(line)) {
      const items: string[] = [];
      while (i < lines.length && isNumbered(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, "")); i++; }
      blocks.push(
        <ol key={`b-${key++}`} className="list-decimal pl-5 space-y-1 my-1.5">
          {items.map((it, idx) => <li key={idx}>{renderInlineMd(it, `o${key}-${idx}`)}</li>)}
        </ol>
      );
      continue;
    }
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== "" && !isBullet(lines[i]) && !isNumbered(lines[i])) { paraLines.push(lines[i]); i++; }
    blocks.push(
      <p key={`b-${key++}`} className="mb-2 last:mb-0">
        {paraLines.map((l, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInlineMd(l, `p${key}-${idx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }
  return <>{blocks}</>;
}

// Traduce mensajes de error técnicos (los que llegan tal cual del fetch/red,
// como "Failed to fetch") a algo que un usuario sin conocimientos técnicos
// entienda. El resto de mensajes (los que ya vienen del propio backend, como
// "Dominica no está configurada...") se dejan tal cual porque ya son claros.
function friendlyVantiaError(raw: string): string {
  const msg = (raw || "").toLowerCase();
  if (msg.includes("failed to fetch") || msg.includes("networkerror") || msg.includes("load failed") || msg.includes("network request failed")) {
    return t("No se ha podido conectar con el servidor. Comprueba tu conexión e inténtalo de nuevo.");
  }
  if (msg.includes("timeout") || msg.includes("timed out")) {
    return t("El servidor está tardando demasiado en responder. Inténtalo de nuevo en unos segundos.");
  }
  return raw?.trim() || t("Ha ocurrido un error inesperado.");
}

function VantiaWidget({ pathname, getToken }: { pathname: string; getToken: (opts?: { skipCache?: boolean }) => Promise<string | null> }) {
  const [open, setOpen] = useState(false);
  const fiestasActivas = useFiestasActivas();
  const halloween = fiestasActivas && isHalloweenActive();
  const [everOpened, setEverOpened] = useState(false);
  // "Brillito" que avisa de una respuesta lista mientras el chat está
  // cerrado -- openRef existe porque send()/retryLast()/regenerate() son
  // async y pueden tardar más que un cierre del panel a mitad de camino;
  // leer el state "open" directamente ahí capturaría el valor de cuando se
  // lanzó la petición, no el actual.
  const [hasUnseenResponse, setHasUnseenResponse] = useState(false);
  const openRef = useRef(open);
  useEffect(() => { openRef.current = open; }, [open]);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [retryText, setRetryText] = useState("");
  const [showMenu, setShowMenu] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [regeneratingIdx, setRegeneratingIdx] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  // Selector de modelo/agente de IA -- mismo panel que la página Chat IA.
  const [selectedModel, setSelectedModel] = useState<string>(pickInitialModel);
  const [showModelPicker, setShowModelPicker] = useState(false);
  const modelPickerRef = useRef<HTMLDivElement>(null);
  const activeModel = AI_MODELS.find((m) => m.id === selectedModel) || AI_MODELS[0];
  const modelUsage = useVantiaUsageOnDemand(getToken);
  const chooseModel = (id: string) => {
    const opt = AI_MODELS.find((m) => m.id === id);
    if (!opt || !opt.available) return;
    setSelectedModel(id);
    localStorage.setItem(MODEL_STORAGE_KEY, id);
    setShowModelPicker(false);
  };
  useEffect(() => {
    if (!showModelPicker) return;
    modelUsage.load();
    const h = (e: MouseEvent) => { if (modelPickerRef.current && !modelPickerRef.current.contains(e.target as Node)) setShowModelPicker(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showModelPicker]);

  useEffect(() => {
    if (open) { setEverOpened(true); setHasUnseenResponse(false); }
  }, [open]);

  // Streaming real: consume el SSE de /api/vantia/chat/stream y va
  // actualizando en vivo el mensaje en `targetIdx` -- texto según llega
  // token a token, y una pill por cada herramienta que Dominica use mientras
  // consulta datos reales del despacho (igual que en la página Chat IA).
  const streamChat = async (text: string, history: ChatMsg[], targetIdx: number): Promise<string> => {
    const token = await getToken({ skipCache: true });
    const historyForApi = history.length === 1 && history[0].role === "model" ? [] : history;
    const controller = new AbortController();
    streamAbortRef.current = controller;

    const res = await fetch("/api/vantia/chat/stream", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message: text, history: historyForApi, moduleId: pathname, model: selectedModel }),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      const data = await safeJson(res);
      throw new Error(data.error || t("Error en la API de Dominica"));
    }

    // Revelado suave: Gemini no manda el texto letra a letra, sino en trozos
    // de tamaño variable (a veces frases enteras de golpe), lo que se veía
    // como saltos bruscos. El texto que llega se guarda en un buffer y un
    // intervalo aparte lo va soltando poco a poco, desacoplando "cuándo
    // llega del servidor" de "cuándo se ve en pantalla".
    let pending = "";
    let networkDone = false;
    let revealTimer: ReturnType<typeof setInterval> | null = null;
    let resolveReveal: () => void = () => {};
    const revealFinished = new Promise<void>((resolve) => { resolveReveal = resolve; });
    revealTimer = setInterval(() => {
      if (pending.length > 0) {
        const take = pending.slice(0, 3);
        pending = pending.slice(3);
        setMessages((prev) => prev.map((m, i) => (i === targetIdx ? { ...m, text: m.text + take } : m)));
      } else if (networkDone) {
        resolveReveal();
      }
    }, 18);

    try {
      const reader  = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";
      let finalReply = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) !== -1) {
          const rawEvent = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          const dataLine = rawEvent.split("\n").find((l) => l.startsWith("data:"));
          if (!dataLine) continue;
          const jsonStr = dataLine.slice(5).trim();
          if (!jsonStr) continue;
          let evt: any;
          try { evt = JSON.parse(jsonStr); } catch { continue; }

          if (evt.type === "text") {
            pending += evt.delta;
          } else if (evt.type === "tool_start") {
            setMessages((prev) => prev.map((m, i) => (i === targetIdx
              ? { ...m, toolEvents: [...(m.toolEvents || []), { name: evt.name, label: evt.label, done: false }] }
              : m)));
          } else if (evt.type === "tool_end") {
            setMessages((prev) => prev.map((m, i) => (i === targetIdx
              ? { ...m, toolEvents: (m.toolEvents || []).map((te) => (te.name === evt.name && !te.done ? { ...te, done: true } : te)) }
              : m)));
          } else if (evt.type === "action_proposal") {
            const { type: _t, ...proposal } = evt;
            setMessages((prev) => prev.map((m, i) => (i === targetIdx
              ? { ...m, actionProposals: [...(m.actionProposals || []), proposal as ActionProposal] }
              : m)));
          } else if (evt.type === "done") {
            finalReply = evt.reply;
          } else if (evt.type === "error") {
            throw new Error(evt.message || t("Error al generar la respuesta."));
          }
        }
      }
      networkDone = true;
      await revealFinished;
      return finalReply;
    } finally {
      if (revealTimer) clearInterval(revealTimer);
    }
  };

  const abortStreaming = () => streamAbortRef.current?.abort();

  // Confirma o cancela una propuesta de gestión de archivo -- este fetch es
  // el único sitio donde una acción del chat llega a ejecutarse de verdad.
  const resolveAction = async (msgIdx: number, actionToken: string, decision: "confirm" | "cancel") => {
    setMessages((prev) => prev.map((m, i) => (i !== msgIdx ? m : {
      ...m, actionProposals: m.actionProposals?.map((a) => (a.token === actionToken ? { ...a, resolving: true } : a)),
    })));
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/vantia/actions/${actionToken}/${decision}`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeJson(res);
      if (!res.ok || data?.success === false) throw new Error(data?.error || t("No se pudo completar la acción."));
      setMessages((prev) => prev.map((m, i) => (i !== msgIdx ? m : {
        ...m, actionProposals: m.actionProposals?.map((a) => (a.token === actionToken
          ? { ...a, resolving: false, resolved: decision === "confirm" ? "confirmed" : "cancelled" } : a)),
      })));
    } catch (e: any) {
      setMessages((prev) => prev.map((m, i) => (i !== msgIdx ? m : {
        ...m, actionProposals: m.actionProposals?.map((a) => (a.token === actionToken
          ? { ...a, resolving: false, resolved: "error", errorMsg: e.message } : a)),
      })));
    }
  };

  useEffect(() => {
    if (!showMenu) return;
    const h = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setShowMenu(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [showMenu]);

  const greeting = (): ChatMsg => ({ role: "model", text: t("¡Hola! Soy Dominica — {quien}. ¿En qué puedo ayudarte?", { quien: getVantiaLabel(pathname) }) });

  useEffect(() => {
    if (!open) return;
    const fetchHistory = async () => {
      setLoading(true);
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/vantia/chat/history?moduleId=${pathname}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await safeJson(res);
        if (res.ok && data.history && data.history.length > 0) {
          setMessages(data.history);
        } else {
          setMessages([greeting()]);
        }
      } catch (err) {
        setMessages([{ role: "model", text: `❌ ${t("No pude cargar el historial.")} ${err instanceof Error ? friendlyVantiaError(err.message) : ""}` }]);
      } finally {
        setLoading(false);
      }
    };
    fetchHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pathname, getToken]);

  useEffect(() => {
    if (open) requestAnimationFrame(() => textareaRef.current?.focus());
  }, [open]);

  useEffect(() => {
    // "auto" (instantáneo) en vez de "smooth": con la revelación tipo máquina
    // de escribir el contenido crece varias veces por segundo y un scroll
    // suave repetido se nota a tirones.
    bottomRef.current?.scrollIntoView({ behavior: "auto" });
  }, [messages, loading]);

  const autoResize = (el: HTMLTextAreaElement) => {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 100)}px`;
  };

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    if (textareaRef.current) { textareaRef.current.style.height = "44px"; }

    // Si el intento anterior falló y el usuario escribe uno nuevo sin pulsar
    // "Reintentar", se quita esa tarjeta de error vieja del historial en vez
    // de dejarla ahí -- si no, cada fallo apila otra tarjeta roja debajo de
    // la anterior y la conversación se vuelve confusa con dos, tres, cuatro...
    // Como mucho se ve un error a la vez: el más reciente.
    const lastMsg = messages[messages.length - 1];
    const cleanMessages = lastMsg?.role === "model" && lastMsg.text.startsWith("❌")
      ? messages.slice(0, -2)
      : messages;

    const baseHistory = cleanMessages;
    const newHistory: ChatMsg[] = [...cleanMessages, { role: "user", text }];
    const targetIdx = newHistory.length;
    setMessages([...newHistory, { role: "model", text: "", toolEvents: [] }]);
    setLoading(true);
    try {
      const reply = await streamChat(text, baseHistory, targetIdx);
      setLoading(false);
      if (reply) setMessages((prev) => prev.map((m, i) => (i === targetIdx ? { ...m, text: reply } : m)));
      setRetryText("");
      if (!openRef.current) setHasUnseenResponse(true);
    } catch (err: any) {
      setLoading(false);
      if (err?.name === "AbortError") return; // detenido a mano: se deja el texto parcial tal cual
      setRetryText(text);
      setMessages((prev) => prev.map((m, i) => (i === targetIdx ? { ...m, text: `❌ ${friendlyVantiaError(err.message)}`, toolEvents: [] } : m)));
      if (!openRef.current) setHasUnseenResponse(true);
    }
  };

  const retryLast = async () => {
    if (!retryText || loading) return;
    const text = retryText;
    const prevMessages = messages.slice(0, -2);
    const withUser: ChatMsg[] = [...prevMessages, { role: "user", text }];
    const targetIdx = withUser.length;
    setMessages([...withUser, { role: "model", text: "", toolEvents: [] }]);
    setLoading(true);
    setRetryText("");
    try {
      const reply = await streamChat(text, prevMessages, targetIdx);
      setLoading(false);
      if (reply) setMessages((prev) => prev.map((m, i) => (i === targetIdx ? { ...m, text: reply } : m)));
      if (!openRef.current) setHasUnseenResponse(true);
    } catch (err: any) {
      setLoading(false);
      if (err?.name === "AbortError") return;
      setRetryText(text);
      setMessages((prev) => prev.map((m, i) => (i === targetIdx ? { ...m, text: `❌ ${friendlyVantiaError(err.message)}`, toolEvents: [] } : m)));
      if (!openRef.current) setHasUnseenResponse(true);
    }
  };

  // Regenera una respuesta concreta del asistente: reenvía el mensaje de
  // usuario justo anterior y sustituye solo esa respuesta.
  const regenerate = async (idx: number) => {
    if (loading || regeneratingIdx !== null) return;
    const userMsg = messages[idx - 1];
    if (!userMsg || userMsg.role !== "user") return;
    const prevMessages = messages.slice(0, idx - 1);
    setMessages((prev) => prev.map((m, i) => (i === idx ? { role: "model", text: "", toolEvents: [] } : m)));
    setRegeneratingIdx(idx);
    try {
      const reply = await streamChat(userMsg.text, prevMessages, idx);
      setRegeneratingIdx(null);
      if (reply) setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, text: reply } : m)));
    } catch (err: any) {
      setRegeneratingIdx(null);
      if (err?.name === "AbortError") return;
      setMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, text: `❌ ${friendlyVantiaError(err.message)}`, toolEvents: [] } : m)));
    }
  };

  const copyMessage = (idx: number, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx((v) => (v === idx ? null : v)), 1500);
  };

  const clearConversation = async () => {
    if (clearing) return;
    setClearing(true);
    setShowMenu(false);
    try {
      const token = await getToken({ skipCache: true });
      await comprobarBorrado(await fetch(`/api/vantia/chat/history?moduleId=${pathname}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      }));
      setMessages([greeting()]);
      setRetryText("");
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo borrar la conversación."));
    } finally {
      setClearing(false);
    }
  };

  return (
    <>

      {/* Panel de chat — se mantiene montado tras abrirse la primera vez, para
          poder animar también el cierre en vez de desaparecer de golpe. Va en
          su propio contenedor fijo (el botón ya no vive en el mismo flex de
          antes, porque ahora el botón se ancla al borde y el panel no). */}
      {everOpened && (
        <div className="fixed bottom-24 right-6 z-50">
        <div
          className={`w-[360px] max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-[0_10px_40px_-10px_rgba(0,0,0,0.18)] flex flex-col overflow-hidden border border-slate-200/60 origin-bottom-right transition-all duration-200 ease-out ${
            open ? "opacity-100 scale-100 translate-y-0" : "opacity-0 scale-95 translate-y-3 pointer-events-none"
          }`}
          style={{ height: "min(580px, calc(100vh - 140px))" }}
        >

          {/* Header */}
          <div className="bg-gradient-to-r from-red-700 to-red-600 px-5 py-4 flex items-center justify-between shrink-0 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center backdrop-blur-sm">
                  <Bot size={18} className="text-white" />
                </div>
                <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-emerald-400 border-2 border-red-600 rounded-full" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-white leading-tight">{t("Dominica")}</h2>
                <div className="relative" ref={modelPickerRef}>
                  <button
                    type="button"
                    onClick={() => setShowModelPicker((v) => !v)}
                    className="flex items-center gap-1 text-[11px] text-red-100 font-medium tracking-wide hover:text-white transition-colors"
                  >
                    {getVantiaLabel(pathname)} · {activeModel.label}
                    <ChevronDown size={10} className={`transition-transform ${showModelPicker ? "rotate-180" : ""}`} />
                  </button>
                  {showModelPicker && (
                    <div className="absolute left-0 top-6 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-20 animate-fade-in">
                      <VantiaModelPickerPanel
                        selectedModel={selectedModel}
                        onSelect={chooseModel}
                        usage={modelUsage.usage}
                        usageLoading={modelUsage.loading}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <div className="relative" ref={menuRef}>
                <button onClick={() => setShowMenu((v) => !v)} className="w-8 h-8 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors focus:outline-none">
                  <MoreVertical size={14} />
                </button>
                {showMenu && (
                  <div className="absolute right-0 top-10 w-48 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-10 animate-fade-in">
                    <button
                      onClick={clearConversation}
                      disabled={clearing}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-red-700 transition-colors disabled:opacity-50"
                    >
                      {clearing ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} className="rotate-45" />}{t("Nueva conversación")}</button>
                  </div>
                )}
              </div>
              <button onClick={() => setOpen(false)} className="w-8 h-8 flex items-center justify-center rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors focus:outline-none">
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Mensajes */}
          <div
            className="flex-1 overflow-y-auto p-5 flex flex-col gap-5 bg-[#f8fafc]"
            style={{ scrollbarWidth: "thin", scrollbarColor: "#cbd5e1 transparent" }}
          >
            <div className="flex justify-center">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest bg-slate-100/80 px-3 py-1 rounded-full border border-slate-200/50">{t("Hoy")}</span>
            </div>

            {messages.map((msg, i) => {
              const isError = msg.text.startsWith("❌");

              if (msg.role === "model" && isError) {
                return (
                  <div key={i} className="flex justify-center animate-fade-in">
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-3 shadow-sm max-w-[95%]">
                      <AlertTriangle size={14} className="peligro text-red-500 mt-0.5 shrink-0" />
                      <div className="flex flex-col gap-1.5">
                        <p className="peligro text-xs font-semibold text-red-800 leading-snug">{t("Error al conectar con el motor de IA.")}</p>
                        <p className="peligro text-[10px] text-red-600/80 leading-snug">{msg.text.replace(/^❌\s*/, "")}</p>
                        {retryText && (
                          <button
                            onClick={retryLast}
                            className="mt-1 w-max text-[10px] font-bold uppercase tracking-wider text-red-600 hover:text-red-800 bg-white border border-red-200 hover:border-red-300 px-3 py-1.5 rounded-md shadow-sm transition-all focus:outline-none flex items-center gap-1.5"
                          >
                            <RefreshCw size={10} />{" "}{t("Reintentar")}</button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              }

              if (msg.role === "model") {
                const isRegenerating = regeneratingIdx === i;
                return (
                  <div key={i} className="flex items-start gap-3 group animate-fade-in">
                    <div className="w-7 h-7 rounded-full bg-gradient-to-br from-red-500 to-red-700 text-white flex items-center justify-center shrink-0 mt-0.5 shadow-sm">
                      <Bot size={13} />
                    </div>
                    <div className="flex-1 flex flex-col gap-1.5 min-w-0 pt-0.5">
                      <div className={`text-slate-700 text-[13px] leading-relaxed break-words transition-opacity ${isRegenerating ? "opacity-40" : ""}`}>
                        {msg.toolEvents && msg.toolEvents.length > 0 && (
                          <div className="flex flex-col gap-1.5 mb-2">
                            {msg.toolEvents.map((te, ti) => (
                              <div key={ti} title={te.name} className={`inline-flex items-center gap-1.5 text-[10.5px] font-medium rounded-full px-2.5 py-1 w-fit cursor-help transition-colors duration-300 ${
                                te.done ? "bg-emerald-50 text-emerald-600" : "bg-red-50 text-red-500"
                              }`}>
                                {te.done ? <Check size={11} /> : <Loader2 size={11} className="animate-spin" />}
                                {te.label}
                              </div>
                            ))}
                          </div>
                        )}
                        {msg.text ? renderMarkdownLite(msg.text) : (
                          loading && i === messages.length - 1 ? (
                            <span className="inline-flex items-center gap-1 py-1">
                              {[0, 1, 2].map((d) => (
                                <span key={d} className="h-1.5 w-1.5 rounded-full bg-red-300 animate-bounce" style={{ animationDelay: `${d * 0.15}s` }} />
                              ))}
                            </span>
                          ) : null
                        )}
                        {msg.actionProposals && msg.actionProposals.length > 0 && (
                          <div className="mt-2 flex flex-col gap-2">
                            {msg.actionProposals.map((a) => (
                              <ActionProposalCard key={a.token} proposal={a}
                                onConfirm={() => resolveAction(i, a.token, "confirm")}
                                onCancel={() => resolveAction(i, a.token, "cancel")} />
                            ))}
                          </div>
                        )}
                      </div>
                      <div className={`flex items-center gap-3.5 transition-opacity duration-200 ${isRegenerating ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}>
                        <button
                          onClick={() => regenerate(i)}
                          disabled={isRegenerating || loading}
                          className="text-slate-400 hover:text-slate-700 transition-colors focus:outline-none disabled:opacity-60"
                          title={t("Regenerar respuesta")}
                        >
                          <RotateCcw size={11} className={isRegenerating ? "animate-spin" : ""} />
                        </button>
                        <button onClick={() => copyMessage(i, msg.text)} className="text-slate-400 hover:text-slate-700 transition-colors focus:outline-none" title={t("Copiar")}>
                          {copiedIdx === i ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div key={i} className="flex flex-col items-end gap-1.5 max-w-[85%] self-end group animate-fade-in">
                  <div className="bg-red-600 text-white px-4 py-2.5 rounded-[20px] shadow-md shadow-red-500/20 text-[13px] font-medium whitespace-pre-wrap break-words">
                    {msg.text}
                  </div>
                  <div className="flex items-center gap-3.5 mr-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <button onClick={() => copyMessage(i, msg.text)} className="text-slate-400 hover:text-slate-700 transition-colors focus:outline-none" title={t("Copiar")}>
                      {copiedIdx === i ? <Check size={11} className="text-emerald-500" /> : <Copy size={11} />}
                    </button>
                  </div>
                </div>
              );
            })}

            <div ref={bottomRef} />
          </div>

          {/* Footer / Input */}
          <div className="bg-white px-4 py-4 border-t border-slate-200/80 shrink-0 shadow-[0_-4px_10px_rgba(0,0,0,0.02)]">
            <div className="flex items-end gap-3">
              <div className="flex-1 bg-slate-50 border border-slate-200 rounded-2xl transition-all duration-150 focus-within:border-red-300 focus-within:ring-1 focus-within:ring-red-200 focus-within:bg-white shadow-sm">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => { setInput(e.target.value); autoResize(e.target); }}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                  placeholder={t("Escribe tu consulta...")}
                  className="w-full bg-transparent text-[13px] text-slate-800 placeholder-slate-400 px-4 py-3 focus:outline-none focus:shadow-none resize-none overflow-hidden"
                  style={{ minHeight: "44px", maxHeight: "100px" }}
                />
              </div>
              <button
                onClick={loading ? abortStreaming : send}
                disabled={!loading && !input.trim()}
                title={loading ? t("Detener") : t("Enviar")}
                className={`w-10 h-10 rounded-full disabled:opacity-40 text-white flex items-center justify-center shrink-0 shadow-md transition-all mb-0.5 active:scale-95 focus:outline-none ${
                  loading ? "bg-slate-700 hover:bg-slate-800 shadow-slate-500/20" : "bg-red-600 hover:bg-red-700 shadow-red-500/20"
                }`}
              >
                {loading ? <Square size={12} /> : <Send size={13} className="-translate-x-[1px] translate-y-[1px]" />}
              </button>
            </div>
            <p className="text-center text-[9px] text-slate-400 font-medium mt-3">{t("La IA puede cometer errores. Verifica la información.")}</p>
          </div>
        </div>
        </div>
      )}

      {/* Botón flotante Dominica — en reposo vive "pegado" al borde derecho
          como una pastilla que solo asoma una esquina; al pasar el ratón (o
          en cuanto hay una respuesta en curso) sale entero y se redondea en
          círculo. El pulso rojo solo se muestra mientras está trabajando; el
          punto verde de la esquina avisa de una respuesta lista que aún no
          se ha visto.
          — El área de hover es más grande que el propio botón (el div que
            envuelve, no el botón), para no depender de acertar justo en la
            porción visible de 34px cuando está pegado al borde.
          — El radio de la forma "abierta" se fija en 28px (mitad de 56px)
            en vez de usar rounded-full (9999px): con un valor tan grande,
            el navegador interpola linealmente hacia 9999 pero el radio
            renderizado se clampa a la mitad de la caja casi al instante,
            así que la transición de forma se veía como un salto en vez de
            un morph gradual. */}
      {/* pointer-events-none en el contenedor: el área de hover es más grande
          que el botón a propósito (ver comentario arriba), pero al ser un div
          normal esa zona "vacía" también capturaba los clics -- tapaba la
          paginación de cualquier tabla que cayera en esa esquina. Se
          reactivan los clics solo sobre el botón en sí. */}
      <div className="group pointer-events-none fixed bottom-2 right-0 z-50 h-24 w-28 flex items-end justify-end pb-4">
        <button
          onClick={() => setOpen((v) => !v)}
          title={t("Dominica — Asistente IA")}
          className={`pointer-events-auto relative h-14 w-14 shadow-xl flex items-center justify-center transition-all duration-300 ease-out active:scale-90 ${
            open || loading
              ? "-translate-x-6 rounded-[28px]"
              : "translate-x-[22px] rounded-2xl group-hover:-translate-x-6 group-hover:rounded-[28px]"
          } ${
            open
              ? "bg-neutral-800 shadow-neutral-900/30 rotate-90"
              : halloween
                ? "bg-transparent shadow-none"
                : "bg-red-600 shadow-red-700/30 group-hover:shadow-red-700/50"
          }`}
        >
          {/* Puente invisible entre el botón y el borde de la pantalla: al
              asomar, el botón se aparta 46px hacia la izquierda y el cursor,
              que entró por la franja del borde, se quedaba fuera; el botón
              volvía a esconderse y así sin parar (23/12/2026). Con esto el
              ratón sigue «encima» hasta el borde, y también un poco por
              arriba, por abajo y por la izquierda, sin huecos. */}
          {!open && <span aria-hidden="true" className="absolute -top-4 -bottom-4 -left-3 -right-12" />}
          {!open && loading && (
            <span className="absolute inset-0 rounded-[28px] bg-red-500/40 animate-ping [animation-duration:1.2s]" />
          )}

          {!open && hasUnseenResponse && (
            <span className="absolute -top-1 -left-1 flex h-3.5 w-3.5">
              <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75 animate-ping" />
              <span className="relative inline-flex h-3.5 w-3.5 rounded-full bg-emerald-400 border-2 border-white" />
            </span>
          )}

          {!open && halloween && <PumpkinShape className="absolute -inset-1 h-16 w-16" />}

          {!open && <GorroAsistente className="pointer-events-none absolute -top-5 -right-3 h-9 w-10 rotate-[18deg]" />}

          <span className={`relative transition-transform duration-200 ${open ? "-rotate-90" : ""} ${!open && halloween ? "translate-y-1" : ""}`}>
            {open ? <X size={18} className="text-white" /> : <Bot size={22} className="text-white" />}
          </span>
        </button>
      </div>
    </>
  );
}

// ── WhatsApp mini popup ──────────────────────────────────────────────────────
function WhatsAppWidget() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const openChat = () => {
    navigate("/dashboard/whatsapp");
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        title={t("WhatsApp")}
        className="flex flex-col items-center gap-1 p-2.5 rounded-xl bg-slate-800/60 hover:bg-[#25D366]/20 border border-slate-700 hover:border-[#25D366]/50 transition-all group w-full"
      >
        <div className="h-7 w-7 bg-[#25D366]/10 group-hover:bg-[#25D366]/20 rounded-lg flex items-center justify-center">
          <MessageCircle size={15} className="text-[#25D366]" />
        </div>
        <span className="text-[10px] font-bold text-slate-400 group-hover:text-[#25D366]">{t("WhatsApp")}</span>
      </button>

      {open && (
        <div className="absolute bottom-full left-0 mb-2 w-64 bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden z-50">
          {/* Header WhatsApp */}
          <div className="bg-[#25D366] px-4 py-3 flex items-center gap-3">
            <div className="h-9 w-9 bg-white/20 rounded-xl flex items-center justify-center">
              <MessageCircle size={18} className="text-white" />
            </div>
            <div>
              <p className="text-white font-bold text-sm leading-none">{t("Despacho Dominica")}</p>
              <p className="text-white/80 text-[11px] mt-0.5">{t("Normalmente responde en minutos")}</p>
            </div>
          </div>

          {/* Body */}
          <div className="p-4 space-y-3">
            <div className="bg-[#f0f2f5] rounded-xl rounded-tl-sm px-3 py-2">
              <p className="text-xs text-slate-700">{t("👋 ¡Hola! ¿En qué podemos ayudarte?")}</p>
              <p className="text-[10px] text-slate-400 mt-1 text-right">09:00 ✓✓</p>
            </div>
            <p className="text-[11px] text-slate-500 text-center">{t("Continúa la conversación en WhatsApp")}</p>
            <button
              onClick={openChat}
              className="w-full flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#1ebe5d] text-white text-sm font-bold py-2.5 rounded-xl transition-colors"
            >
              <MessageCircle size={15} />{t("Abrir módulo")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Notifications Panel ──────────────────────────────────────────────────────
type UnifiedNotification = {
  id: string;
  kind: "chat" | "email" | "whatsapp" | "instagram" | "plazo" | "soporte" | "vista" | "auto";
  title: string;
  subtitle?: string;
  meta?: string;
  count?: number;
  created_at: string;
  onClick?: () => void;
  /** Adónde lleva (para poder guardarlo: los avisos se conservan hasta «Marcar como leído»). */
  url?: string;
  /** Identifica «lo mismo» aunque cambie el id (p. ej. un canal de chat con mensajes nuevos). */
  clave?: string;
  /** Su origen ya no lo trae (el correo ya se leyó, el chat se abrió…): se enseña más apagado. */
  leida?: boolean;
  /** Lo que agrupa este aviso (los correos sin leer de ese remitente), para verlos uno a uno. */
  children?: { id: string; title: string; subtitle?: string; created_at: string; url?: string; onClick?: () => void }[];
};

// 27/11/2026: iconos de verdad (los emoji salían como dibujos raros en Windows),
// el texto entero (antes todo cortado con «…»), agrupadas por tipo y sin el
// tope de 10 avisos (lo demás desaparecía sin decir nada).
const TIPOS_AVISO: Record<UnifiedNotification["kind"], { label: string; icono: React.ComponentType<{ className?: string }>; color: string }> = {
  vista:    { label: "Vistas",           icono: Gavel,         color: "bg-rose-50 text-rose-600 ring-rose-100" },
  plazo:    { label: "Plazos",           icono: Clock,         color: "bg-amber-50 text-amber-600 ring-amber-100" },
  chat:     { label: "Chat",             icono: MessageSquare, color: "bg-violet-50 text-violet-600 ring-violet-100" },
  whatsapp: { label: "WhatsApp",         icono: MessageCircle, color: "bg-emerald-50 text-emerald-600 ring-emerald-100" },
  instagram: { label: "Instagram",        icono: Instagram,     color: "bg-pink-50 text-pink-600 ring-pink-100" },
  email:    { label: "Correo",           icono: Mail,          color: "bg-sky-50 text-sky-600 ring-sky-100" },
  auto:     { label: "Automatizaciones", icono: Sparkles,      color: "bg-indigo-50 text-indigo-600 ring-indigo-100" },
  soporte:  { label: "Soporte",          icono: LifeBuoy,      color: "bg-slate-100 text-slate-600 ring-slate-200" },
};
/** Días que se conserva un aviso que su origen ya no trae, si nadie lo marca como leído. */
const AVISOS_GUARDADOS_DIAS = 30;
/** Cuántos avisos de cada grupo se ven antes de «Ver todos». */
const AVISOS_POR_GRUPO = 4;

function NotificationsPanel({ notifs, nuevos, loading, onClose, onDismiss, onDismissAll, push }: {
  notifs: UnifiedNotification[];
  /** Ids que no se habían visto al abrir la campana (llevan el punto rojo). */
  nuevos: Set<string>;
  loading: boolean;
  onClose: () => void;
  onDismiss: (id: string) => void;
  onDismissAll: (ids?: string[]) => void;
  push: ReturnType<typeof usePushNotifications>;
}) {
  const [pushJustEnabled, setPushJustEnabled] = useState(false);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [desplegados, setDesplegados] = useState<Set<string>>(new Set());
  const alternar = (set: React.Dispatch<React.SetStateAction<Set<string>>>, k: string) =>
    set((p) => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  // Grupos por tipo; primero el grupo con lo más reciente (los avisos ya llegan ordenados).
  const grupos = useMemo(() => {
    const m = new Map<UnifiedNotification["kind"], UnifiedNotification[]>();
    for (const n of notifs) { const l = m.get(n.kind); if (l) l.push(n); else m.set(n.kind, [n]); }
    return [...m.entries()];
  }, [notifs]);

  return (
    <div className="absolute right-0 top-14 w-[calc(100vw-1.5rem)] max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
        <h3 className="font-bold text-slate-800 text-sm">{t("Notificaciones")}{notifs.length > 0 && <span className="ml-1.5 text-slate-400 font-semibold">{notifs.length}</span>}</h3>
        <div className="flex items-center gap-3 shrink-0">
          {notifs.length > 0 && (
            <button type="button" onClick={() => onDismissAll()} className="flex items-center gap-1 text-[11px] font-semibold text-slate-400 hover:text-slate-600">
              <CheckCircle2 size={13} />{" "}{t("Marcar todas como leídas")}</button>
          )}
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={14} /></button>
        </div>
      </div>
      {push.canOffer && (
        <button
          type="button"
          disabled={push.busy}
          onClick={async () => { const okd = await push.subscribe(); if (okd) setPushJustEnabled(true); }}
          className="w-full flex items-center gap-3 px-4 py-2.5 border-b border-slate-100 bg-red-50/60 hover:bg-red-50 text-left transition-colors disabled:opacity-60"
        >
          <BellRing className="h-4 w-4 text-red-500 shrink-0" />
          <span className="flex-1 text-xs text-slate-700">
            <span className="font-semibold">{t("Activar avisos push")}</span>{" "}{t("— entérate aunque tengas la pestaña cerrada")}</span>
        </button>
      )}
      {pushJustEnabled && (
        <div className="px-4 py-2 text-[11px] text-emerald-700 bg-emerald-50 border-b border-emerald-100">{t("Avisos activados en este dispositivo ✓")}</div>
      )}
      <div className="max-h-[min(70vh,560px)] overflow-y-auto">
        {loading && notifs.length === 0 ? (
          <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
        ) : notifs.length === 0 ? (
          <div className="py-10 text-center text-slate-400 text-xs">
            <CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-400" />{t("Sin mensajes pendientes")}</div>
        ) : grupos.map(([kind, lista]) => {
          const tipo = TIPOS_AVISO[kind];
          const Icono = tipo.icono;
          const todos = abiertos.has(kind);
          const visibles = todos ? lista : lista.slice(0, AVISOS_POR_GRUPO);
          return (
            <section key={kind} className="border-b border-slate-100 last:border-b-0">
              <div className="sticky top-0 z-[1] flex items-center gap-2 bg-slate-50/95 backdrop-blur px-4 py-1.5">
                <Icono className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t(tipo.label)}</span>
                <span className="rounded-full bg-white px-1.5 text-[10px] font-bold text-slate-500 ring-1 ring-slate-200">{lista.length}</span>
                <button type="button" onClick={() => onDismissAll(lista.map((n) => n.id))}
                  className="ml-auto text-[10px] font-semibold text-slate-400 hover:text-slate-700">{t("Marcar como leídas")}</button>
              </div>
              <ul className="divide-y divide-slate-50">
                {visibles.map((n) => {
                  const hijos = n.children || [];
                  const desplegado = desplegados.has(n.id);
                  return (
                    <li key={n.id} className="group relative">
                      <button
                        type="button"
                        // 27/11/2026: abrirlo ya no lo quita de la lista; solo «Marcar como leído».
                        onClick={() => { n.onClick?.(); onClose(); }}
                        className="w-full flex items-start gap-3 px-4 py-2.5 pr-10 hover:bg-slate-50 text-left">
                        <span className={`relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ${tipo.color} ${n.leida ? "opacity-50" : ""}`}><Icono className="h-4 w-4" />
                          {nuevos.has(n.id) && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white" title={t("Nuevo")} />}
                        </span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline gap-2">
                            <p className={`min-w-0 flex-1 text-[13px] leading-snug break-words ${n.leida ? "font-medium text-slate-500" : "font-semibold text-slate-800"}`}>{n.title}</p>
                            {n.kind !== "plazo" && <span className="shrink-0 text-[10px] text-slate-400">{timeAgo(n.created_at)}</span>}
                          </div>
                          {n.subtitle && <p className="text-xs leading-snug text-slate-600 break-words">{n.subtitle}</p>}
                          {n.meta && <p className="mt-0.5 text-[11px] leading-snug text-slate-400 break-words line-clamp-3">{n.meta}</p>}
                        </div>
                        {!!n.count && n.count > 1 && (
                          <span className="mt-0.5 min-w-[20px] h-5 shrink-0 bg-slate-100 text-slate-600 text-[10px] font-bold rounded-full flex items-center justify-center px-1.5">
                            {n.count > 99 ? "99+" : n.count}
                          </span>
                        )}
                      </button>
                      {hijos.length > 1 && (
                        <div className="pl-[60px] pr-4 pb-2 -mt-1">
                          <button type="button" onClick={() => alternar(setDesplegados, n.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-slate-800">
                            <ChevronDown className={`h-3 w-3 transition-transform ${desplegado ? "rotate-180" : ""}`} />
                            {desplegado ? t("Ocultar") : t("Ver los {n}", { n: hijos.length })}
                          </button>
                          {desplegado && (
                            <ul className="mt-1 space-y-0.5 border-l-2 border-slate-100 pl-2">
                              {hijos.map((h) => (
                                <li key={h.id}>
                                  <button type="button" onClick={() => { h.onClick?.(); onClose(); }}
                                    className="w-full rounded-md px-2 py-1 text-left hover:bg-slate-50">
                                    <span className="flex items-baseline gap-2">
                                      <span className="min-w-0 flex-1 text-xs font-medium text-slate-700 break-words">{h.title}</span>
                                      <span className="shrink-0 text-[10px] text-slate-400">{timeAgo(h.created_at)}</span>
                                    </span>
                                    {h.subtitle && <span className="block text-[11px] text-slate-400 break-words line-clamp-2">{h.subtitle}</span>}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        title={t("Marcar como leído")}
                        onClick={(e) => { e.stopPropagation(); onDismiss(n.id); }}
                        className="absolute right-2.5 top-3 rounded-full p-1.5 text-slate-300 opacity-0 transition-opacity hover:bg-emerald-50 hover:text-emerald-600 group-hover:opacity-100 focus:opacity-100"
                      >
                        <Check size={13} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {lista.length > AVISOS_POR_GRUPO && (
                <button type="button" onClick={() => alternar(setAbiertos, kind)}
                  className="w-full px-4 py-1.5 text-left text-[11px] font-semibold text-red-600 hover:bg-red-50/50">
                  {todos ? t("Ver menos") : t("Ver todas ({n})", { n: lista.length })}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ── Links de interés (por usuario) ────────────────────────────────────────────
interface QuickLink { id: string; label: string; url: string; sort_order: number; created_at: string; }

function QuickLinksPanel({ getToken, onClose }: { getToken: () => Promise<string | null | undefined>; onClose: () => void }) {
  const [links, setLinks]         = useState<QuickLink[]>([]);
  const [loading, setLoading]     = useState(true);
  const [showForm, setShowForm]   = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [label, setLabel]         = useState("");
  const [url, setUrl]             = useState("");
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const token = await getToken();
      const res = await fetch("/api/quick-links", { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) setLinks(d.data || []);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { load(); }, [load]);

  const resetForm = () => { setShowForm(false); setEditingId(null); setLabel(""); setUrl(""); setError(""); };
  const openNewForm = () => { setEditingId(null); setLabel(""); setUrl(""); setError(""); setShowForm(true); };
  const startEdit = (l: QuickLink) => { setEditingId(l.id); setLabel(l.label); setUrl(l.url); setError(""); setShowForm(true); };

  const handleSave = async () => {
    if (!label.trim() || !url.trim()) { setError(t("Nombre y URL son obligatorios")); return; }
    setSaving(true);
    setError("");
    try {
      const token = await getToken();
      const res = await fetch(editingId ? `/api/quick-links/${editingId}` : "/api/quick-links", {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ label: label.trim(), url: url.trim() }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("No se pudo guardar el enlace"));
      resetForm();
      load();
    } catch (e: any) {
      setError(e.message || t("No se pudo guardar el enlace"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      const token = await getToken();
      await comprobarBorrado(await fetch(`/api/quick-links/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }));
      setLinks(prev => prev.filter(l => l.id !== id));
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo eliminar."));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="absolute right-0 top-14 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
        <h3 className="font-bold text-slate-800 text-sm">{t("Links de interés")}</h3>
        <div className="flex items-center gap-1">
          <button onClick={showForm ? resetForm : openNewForm} className="text-slate-400 hover:text-red-600 p-1 rounded-lg hover:bg-red-50 transition-colors" title={t("Añadir enlace")}>
            <Plus size={14} className={`transition-transform ${showForm ? "rotate-45" : ""}`} />
          </button>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1"><X size={14} /></button>
        </div>
      </div>

      {showForm && (
        <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 space-y-2">
          <input
            value={label}
            onChange={e => setLabel(e.target.value)}
            placeholder={t("Nombre (ej. Portal LexNET)")}
            autoFocus
            className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-red-500"
          />
          <input
            value={url}
            onChange={e => setUrl(e.target.value)}
            placeholder={t("URL (ej. lexnet.justicia.es)")}
            className="w-full text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-red-500"
          />
          {error && <p className="peligro text-[11px] text-red-600">{error}</p>}
          <div className="flex justify-end gap-1.5 pt-0.5">
            <button onClick={resetForm} className="px-2.5 py-1 text-[11px] font-semibold text-slate-500 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
            <button onClick={handleSave} disabled={saving} className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg disabled:opacity-60">
              {saving && <Loader2 size={10} className="animate-spin" />} {editingId ? t("Guardar") : t("Añadir")}
            </button>
          </div>
        </div>
      )}

      <div className="max-h-72 overflow-y-auto divide-y divide-slate-50">
        {loading ? (
          <div className="flex items-center justify-center py-8"><Spinner size="sm" muted /></div>
        ) : links.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-xs px-6">{t("Aún no tienes enlaces guardados. Pulsa")}{" "}<Plus size={10} className="inline" />{" "}{t("para añadir uno.")}</div>
        ) : links.map(l => (
          <div key={l.id} className="group flex items-center gap-2 px-4 py-2.5 hover:bg-slate-50">
            <a href={l.url} target="_blank" rel="noreferrer" className="flex-1 min-w-0 flex items-center gap-2.5">
              <Link2 size={13} className="text-slate-300 shrink-0" />
              <span className="text-xs font-semibold text-slate-700 truncate group-hover:text-red-700">{l.label}</span>
            </a>
            <button onClick={() => startEdit(l)} className="opacity-0 group-hover:opacity-100 text-slate-300 hover:text-slate-600 p-1 transition-opacity shrink-0" title={t("Editar")}>
              <Pen size={11} />
            </button>
            <button onClick={() => handleDelete(l.id)} disabled={deletingId === l.id} className="peligro opacity-0 group-hover:opacity-100 text-slate-300 hover:text-red-600 p-1 transition-opacity shrink-0" title={t("Eliminar")}>
              {deletingId === l.id ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Search Dropdown ──────────────────────────────────────────────────────────
// Compara la ruta actual (pathname + query) contra un href de nav que puede
// llevar su propio query string (p.ej. "/dashboard/facturacion?tab=gastos"),
// para que cada sub-opción con el mismo pathname pero distinto tab se
// resalte solo cuando corresponde exactamente.
function hrefMatches(pathname: string, search: string, href: string): boolean {
  const [hrefPath, hrefQuery = ""] = href.split("?");
  if (pathname !== hrefPath && !pathname.startsWith(hrefPath + "/")) return false;
  const currentQuery = search.startsWith("?") ? search.slice(1) : search;
  return currentQuery === hrefQuery;
}

// ── Avatar de organización (fallback cuando no hay logo) ──────────────────────
const ORG_AVATAR_PALETTE = [
  "from-red-500 to-rose-600", "from-violet-500 to-purple-600", "from-blue-500 to-indigo-600",
  "from-teal-500 to-cyan-600", "from-emerald-500 to-green-600", "from-orange-500 to-amber-600",
  "from-pink-500 to-fuchsia-600", "from-sky-500 to-blue-600",
];
function orgAvatarGradient(id: string) {
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) % ORG_AVATAR_PALETTE.length;
  return ORG_AVATAR_PALETTE[Math.abs(h) % ORG_AVATAR_PALETTE.length];
}
function orgInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : (parts[0][0] + parts[1][0]).toUpperCase();
}
const ORG_ROL_LABEL: Record<string, string> = { propietario: "Propietario", admin: "Administrador", miembro: "Miembro", soporte: "Soporte técnico" };

// ── Texto que se desplaza al pasar el ratón, si no cabe entero ─────────────
// Antes se cortaba con "..." (truncate) y no había forma de leer el resto
// sin ensanchar la barra lateral. Al pasar el ratón, si el contenido no cabe
// en su hueco, se desliza hasta mostrar el final y vuelve a su sitio al
// quitar el ratón. Si cabe entero, no hace nada (no hay overflow que medir).
// Máscara de difuminado en el borde derecho: sin esto, un texto truncado
// (p.ej. "2 orga...") se cortaba en seco a media palabra, como si estuviera
// roto. Se calcula si de verdad hay overflow (no solo al pasar el ratón,
// también al montar y si cambia de tamaño) para no difuminar innecesariamente
// un texto que ya cabe entero.
const FADE_MASK = "linear-gradient(to right, black calc(100% - 14px), transparent)";

function HoverScrollText({ children, className }: { children: React.ReactNode; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLSpanElement>(null);
  const [offset, setOffset] = useState(0);
  const [duration, setDuration] = useState(0);
  const [hasOverflow, setHasOverflow] = useState(false);

  const checkOverflow = useCallback(() => {
    const container = containerRef.current;
    const inner = innerRef.current;
    if (!container || !inner) return;
    setHasOverflow(inner.scrollWidth - container.clientWidth > 1);
  }, []);

  useLayoutEffect(() => {
    checkOverflow();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(checkOverflow);
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkOverflow, children]);

  const handleEnter = () => {
    const container = containerRef.current;
    const inner = innerRef.current;
    if (!container || !inner) return;
    const overflow = inner.scrollWidth - container.clientWidth;
    if (overflow <= 0) return;
    setDuration(Math.max(0.6, overflow / 40)); // velocidad constante (~40px/s), con un mínimo para que no sea un salto brusco
    setOffset(-overflow);
  };
  const handleLeave = () => setOffset(0);

  return (
    <div
      ref={containerRef}
      className="min-w-0 overflow-hidden"
      style={hasOverflow ? { WebkitMaskImage: FADE_MASK, maskImage: FADE_MASK } : undefined}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
    >
      <span
        ref={innerRef}
        className={`inline-flex items-center whitespace-nowrap will-change-transform ${className || ""}`}
        style={{ transform: `translateX(${offset}px)`, transition: `transform ${duration}s linear` }}
      >
        {children}
      </span>
    </div>
  );
}

// Avatar de organización con fallback a iniciales -- no solo cuando no hay
// logoUrl, también cuando el archivo apuntado ya no existe (pasa con algún
// logo subido a Railway, cuyo almacenamiento es efímero y a veces lo pierde).
// Sin el onError, esos casos mostraban el icono de "imagen rota" en vez de
// caer a las iniciales como hace el resto de sitios donde se pinta el logo.
function OrgLogoBadge({ nombre, logoUrl, className, fallbackClassName = "bg-[#ab0433]", imgClassName = "object-cover" }: {
  nombre: string; logoUrl?: string | null; className: string; fallbackClassName?: string; imgClassName?: string;
}) {
  const [broken, setBroken] = useState(false);
  const showImg = !!logoUrl && !broken;
  return (
    <div className={`${className} overflow-hidden flex items-center justify-center font-bold shrink-0 ${showImg ? "" : `${fallbackClassName} text-white`}`} title={nombre}>
      {showImg ? (
        <img src={resolveUploadUrl(logoUrl!) || undefined} alt={nombre} className={`h-full w-full ${imgClassName}`} onError={() => setBroken(true)} />
      ) : (
        orgInitials(nombre)
      )}
    </div>
  );
}

// Item de grupo (con submenú) cuando el sidebar está colapsado: el icono y,
// al pasar el ratón, un desplegable lateral con los hijos -- antes al colapsar
// solo quedaba el icono y no había forma de llegar a las subopciones que no
// fueran la primera.
function CollapsedGroupItem({ item, childActive, pathname, currentSearch, onClose }: {
  item: NavItem; childActive: boolean; pathname: string; currentSearch: string; onClose?: () => void;
}) {
  const [flyoutPos, setFlyoutPos] = useState<{ top: number; left: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const GroupIcon = item.icon;

  const open = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null; }
    const r = wrapRef.current?.getBoundingClientRect();
    if (r) setFlyoutPos({ top: r.top, left: r.right + 8 });
  };
  const scheduleClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setFlyoutPos(null), 120);
  };

  return (
    <div ref={wrapRef} onMouseEnter={open} onMouseLeave={scheduleClose} className="relative">
      <Link
        to={item.children![0].href}
        onClick={onClose}
        title={t(item.name)}
        className={`relative flex items-center justify-center h-10 w-10 mx-auto rounded-lg transition-colors border-l-4 ${
          childActive ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500"
                     : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
        }`}>
        <GroupIcon className={`h-5 w-5 ${childActive ? "text-red-400" : "text-slate-500"}`} />
      </Link>
      {flyoutPos && createPortal(
        <div
          onMouseEnter={open}
          onMouseLeave={scheduleClose}
          style={{ position: "fixed", top: flyoutPos.top, left: flyoutPos.left, zIndex: 999 }}
          className="animate-fade-in min-w-[190px] rounded-xl border border-slate-700 bg-slate-800 py-1.5 shadow-xl shadow-black/30">
          <p className="px-3 pb-1 pt-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-500">{t(item.name)}</p>
          {item.children!.map((child) => {
            const isChildActive = hrefMatches(pathname, currentSearch, child.href);
            const ChildIcon = child.icon;
            return (
              <Link key={child.name} to={child.href} onClick={() => { setFlyoutPos(null); onClose?.(); }}
                className={`flex items-center gap-2.5 px-3 py-2 text-[12px] font-medium transition-colors ${
                  isChildActive ? "bg-red-500/10 text-white" : "text-slate-300 hover:bg-slate-700/60 hover:text-white"
                }`}>
                <ChildIcon className={`h-3.5 w-3.5 shrink-0 ${isChildActive ? "text-red-400" : "text-slate-500"}`} />
                <span className="truncate">{t(child.name)}</span>
              </Link>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}

// ── Sidebar ──────────────────────────────────────────────────────────────────
// ── Selector de organización (16/10/2026) ──────────────────────────────────
// Un único menú para la barra expandida y la colapsada, pintado en un portal
// (el sidebar tiene overflow-hidden y lo recortaba). Usa las clases normales
// de la app (bg-white, text-slate-*, red-*) para heredar sin más el color del
// tema y el modo oscuro.
const ORG_ROL_ICON: Record<string, typeof Crown> = {
  propietario: Crown, admin: ShieldCheck, miembro: UserRound, soporte: LifeBuoy,
};

function OrgRolChip({ rol, className = "" }: { rol?: string | null; className?: string }) {
  if (!rol) return null;
  const Icon = ORG_ROL_ICON[rol] || UserRound;
  return (
    <span className={`inline-flex items-center gap-1 ${className}`}>
      <Icon size={10} className="shrink-0" />
      {t(ORG_ROL_LABEL[rol] || rol)}
    </span>
  );
}

// Pendientes de cada organización (backend: GET /api/organizacion/pendientes).
type PendientesOrg = { total: number; chat: number; vistas: number; plazos: number; tareas: number };
function textoPendientes(p?: PendientesOrg): string {
  if (!p || !p.total) return "";
  const partes: string[] = [];
  if (p.chat) partes.push(`${p.chat} mensaje${p.chat === 1 ? "" : "s"}`);
  if (p.vistas) partes.push(tn(p.vistas, "{n} vista por confirmar", "{n} vistas por confirmar"));
  if (p.plazos) partes.push(tn(p.plazos, "{n} plazo próximo", "{n} plazos próximos"));
  if (p.tareas) partes.push(tn(p.tareas, "{n} tarea próxima", "{n} tareas próximas"));
  return partes.join(" · ");
}

function OrgSwitcherMenu({ menuRef, pos, organizaciones, activaId, rolActivo, onSwitch, onClose, pendientes = {} }: {
  menuRef: React.RefObject<HTMLDivElement>;
  pos: { top: number; left: number; width: number };
  organizaciones: { id: string; nombre: string; logoUrl?: string | null; rol: string }[];
  activaId?: string;
  rolActivo?: string | null;
  onSwitch: (id: string) => void;
  pendientes?: Record<string, PendientesOrg>;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [cambiando, setCambiando] = useState<string | null>(null);
  const conBuscador = organizaciones.length > 5;
  // La activa siempre arriba; el resto, por orden alfabético.
  const lista = useMemo(() => {
    const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const t = norm(q.trim());
    return [...organizaciones]
      .filter((o) => !t || norm(o.nombre).includes(t))
      .sort((a, b) => (a.id === activaId ? -1 : b.id === activaId ? 1 : a.nombre.localeCompare(b.nombre, "es")));
  }, [organizaciones, activaId, q]);
  const [foco, setFoco] = useState(0);
  useEffect(() => { setFoco(0); }, [q]);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  useEffect(() => { itemsRef.current[foco]?.scrollIntoView({ block: "nearest" }); }, [foco]);

  const elegir = (id: string) => {
    if (id === activaId) { onClose(); return; }
    setCambiando(id);
    onSwitch(id);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setFoco((f) => Math.min(f + 1, lista.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setFoco((f) => Math.max(f - 1, 0)); }
    else if (e.key === "Enter" && lista[foco]) { e.preventDefault(); elegir(lista[foco].id); }
  };

  // Sin buscador, el foco va al propio menú para que funcionen las flechas.
  useEffect(() => { if (!conBuscador) menuRef.current?.focus(); }, [conBuscador, menuRef]);

  const gestiona = rolActivo === "propietario" || rolActivo === "admin";

  return createPortal(
    <div
      ref={menuRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      role="menu"
      aria-label={t("Cambiar de organización")}
      style={{ position: "fixed", top: pos.top, left: pos.left, width: pos.width }}
      className="erp-org-menu z-[999] rounded-2xl border shadow-2xl outline-none overflow-hidden"
    >
      <div className="px-3.5 pt-3 pb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold om-t1">{t("Organizaciones")}</p>
          <p className="text-[11px] om-t3">
            {organizaciones.length > 1 ? t("Elige en cuál quieres trabajar") : t("Solo perteneces a esta")}
          </p>
        </div>
        <span className="shrink-0 rounded-full om-chip px-2 py-0.5 text-[11px] font-semibold tabular-nums">
          {organizaciones.length}
        </span>
      </div>

      {conBuscador && (
        <div className="px-3 pb-2">
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 om-t4 pointer-events-none" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t("Buscar organización…")}
              className="w-full h-8 om-input rounded-lg border pl-8 pr-2 text-xs outline-none"
            />
          </div>
        </div>
      )}

      <div className="max-h-[min(60vh,360px)] overflow-y-auto px-1.5 pb-1.5 space-y-0.5">
        {lista.length === 0 && (
          <p className="px-3 py-6 text-center text-xs om-t3">{t("Ninguna organización coincide con «")}{q}».</p>
        )}
        {lista.map((o, i) => {
          const activa = o.id === activaId;
          const enFoco = i === foco;
          return (
            <button
              key={o.id}
              ref={(el) => { itemsRef.current[i] = el; }}
              type="button"
              role="menuitem"
              title={o.nombre}
              disabled={!!cambiando}
              onMouseEnter={() => setFoco(i)}
              onClick={() => elegir(o.id)}
              className={`group w-full flex items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors border ${
                activa
                  ? "erp-org-activa"
                  : enFoco ? "om-foco" : "border-transparent"
              }`}
            >
              <div className={`w-9 h-9 rounded-lg bg-white border om-logo flex items-center justify-center shrink-0 overflow-hidden`}>
                <OrgLogoBadge
                  nombre={o.nombre}
                  logoUrl={o.logoUrl}
                  className="h-full w-full text-[11px]"
                  fallbackClassName={`bg-gradient-to-br ${orgAvatarGradient(o.id)}`}
                  imgClassName="object-contain p-0.5"
                />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-[13px] leading-snug font-semibold line-clamp-2 break-words om-t1`}>{o.nombre}</p>
                <OrgRolChip rol={o.rol} className="mt-0.5 text-[11px] om-t3" />
                {!activa && pendientes[o.id]?.total ? (
                  <p className="erp-org-pendiente mt-0.5 text-[11px] font-medium truncate">{textoPendientes(pendientes[o.id])}</p>
                ) : null}
              </div>
              {cambiando === o.id ? (
                <Loader2 size={16} className="shrink-0 animate-spin text-red-600" />
              ) : activa ? (
                <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                  <Check size={11} strokeWidth={3} />{" "}{t("Actual")}</span>
              ) : pendientes[o.id]?.total ? (
                <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-red-600 text-[11px] font-bold text-white flex items-center justify-center tabular-nums" title={textoPendientes(pendientes[o.id])}>
                  {pendientes[o.id].total > 99 ? "99+" : pendientes[o.id].total}
                </span>
              ) : (
                <ArrowRight size={15} className={`shrink-0 om-t3 transition-all ${enFoco ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-1"}`} />
              )}
            </button>
          );
        })}
      </div>

      <div className="om-pie border-t px-1.5 py-1.5">
        {gestiona && (
          <button
            type="button"
            onClick={() => { onClose(); navigate("/dashboard/config?section=despacho"); }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium om-accion transition-colors"
          >
            <Settings size={14} className="om-t4" />{" "}{t("Ajustes del despacho")}</button>
        )}
        {gestiona && (
          <button
            type="button"
            onClick={() => { onClose(); navigate("/dashboard/config?section=usuarios"); }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium om-accion transition-colors"
          >
            <Users size={14} className="om-t4" />{" "}{t("Gestionar miembros")}</button>
        )}
        {/* 12/11/2026: crear organización, antes al final de Mi Despacho. */}
        <button
          type="button"
          onClick={() => { onClose(); abrirCrearOrganizacion(); }}
          className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium om-accion transition-colors"
        >
          <Plus size={14} className="om-t4" />{" "}{t("Crear organización")}</button>
        {organizaciones.length > 1 && (
          <p className="hidden [@media(hover:hover)]:block px-2.5 pt-1 pb-0.5 text-[10px] om-t4">
            <kbd className="font-sans">↑</kbd> <kbd className="font-sans">↓</kbd>{" "}{t("para moverte ·")}{" "}<kbd className="font-sans">{t("Intro")}</kbd>{" "}{t("para entrar")}</p>
        )}
      </div>
    </div>,
    document.body
  );
}

// ── "+ Nuevo" de la barra superior (16/10/2026) ────────────────────────────
// Crear lo más habitual desde cualquier página. Ocupa el hueco que antes
// llenaba el logo de la organización (repetido: ya sale en la barra lateral).
const ACCIONES_NUEVO: { label: string; desc: string; to: string; modulo: Modulo; icon: typeof Plus }[] = [
  { label: t("Cliente"),    desc: t("Ficha de un cliente nuevo"),       to: "/dashboard/clientes/new",     modulo: "clientes",    icon: Users },
  { label: t("Expediente"), desc: t("Abrir un expediente"),             to: "/dashboard/expedientes?nuevo=1", modulo: "expedientes", icon: Briefcase },
  { label: t("Tarea"),      desc: t("Tarea o plazo con fecha límite"),  to: "/dashboard/tareas?open=new",  modulo: "tareas",      icon: CheckCircle2 },
  { label: t("Evento"),     desc: t("Cita, vista o reunión en la agenda"), to: "/dashboard/agenda?nuevo=1", modulo: "agenda",    icon: Calendar },
];

function BotonNuevo({ puede }: { puede: (m: Modulo) => boolean }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const acciones = ACCIONES_NUEVO.filter((a) => puede(a.modulo));
  useEffect(() => {
    if (!open) return;
    const fuera = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (!acciones.length) return null;
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("Crear nuevo")}
        className={`flex items-center gap-1.5 h-10 px-3 sm:px-3.5 rounded-lg text-sm font-semibold text-white shadow-sm transition-colors ${open ? "bg-red-700" : "bg-red-600 hover:bg-red-700"}`}
      >
        <Plus size={16} strokeWidth={2.5} />
        <span className="hidden sm:inline">{t("Nuevo")}</span>
        <ChevronDown size={14} className={`hidden sm:block opacity-80 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 sm:right-auto sm:left-0 top-full mt-2 w-64 max-w-[calc(100vw-24px)] z-50 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl shadow-slate-900/10">
          {acciones.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.label}
                type="button"
                role="menuitem"
                onClick={() => { setOpen(false); navigate(a.to); }}
                className="group w-full flex items-center gap-3 rounded-lg px-2.5 py-2 text-left hover:bg-slate-50 transition-colors"
              >
                <span className="h-8 w-8 shrink-0 rounded-lg bg-red-50 flex items-center justify-center">
                  <Icon size={15} className="text-red-600" />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-slate-800">{t(a.label)}</span>
                  <span className="block text-[11px] text-slate-500 truncate">{t(a.desc)}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SidebarContent({ pathname, search, onClose, onSignOut, collapsed, onToggleCollapse }: {
  pathname: string;
  search?: string;
  onClose?: () => void;
  onSignOut?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const { user } = useUser();
  const aparienciaClerk = useAparienciaClerk();
  const { totalUnread } = useChatUnread();
  const { unreadCount: emailUnreadCount } = useEmailUnread();
  const { unreadCount: waSoloUnread, instagramUnread } = useWhatsAppUnread();
  // Comunicación Externa: WhatsApp e Instagram juntos en la misma burbuja.
  const waUnreadCount = waSoloUnread + instagramUnread;
  const { isProcessing: isDocProcessing } = useDocumentProcessing();
  const { visible: vistasVisible, pendientes: vistasPendientes } = useVistasStatus();
  const { organizacion, organizaciones, rol: orgRol, puede, switchOrganizacion, isLoaded: orgLoaded } = useOrganizacion();
  const [orgMenuOpen, setOrgMenuOpen] = useState(false);
  // Lo pendiente en las OTRAS organizaciones (la campana ya cuenta lo de esta).
  const { getToken: getTokenSidebar } = useAuth();
  const [pendientesOrgs, setPendientesOrgs] = useState<Record<string, PendientesOrg>>({});
  useEffect(() => {
    if (organizaciones.length < 2) return;
    let vivo = true;
    const cargar = async () => {
      try {
        const token = await getTokenSidebar();
        if (!token) return;
        const res = await fetch("/api/organizacion/pendientes", { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(res);
        if (vivo && res.ok && Array.isArray(d?.data)) setPendientesOrgs(Object.fromEntries(d.data.map((x: any) => [x.organizacionId, x])));
      } catch { /* sin conexión: se reintenta en el siguiente ciclo */ }
    };
    void cargar();
    const t = window.setInterval(cargar, 60_000);
    const alVolver = () => { if (document.visibilityState === "visible") void cargar(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { vivo = false; window.clearInterval(t); document.removeEventListener("visibilitychange", alVolver); };
  }, [organizaciones.length, getTokenSidebar]);
  const pendientesOtras = organizaciones.filter((o) => o.id !== organizacion?.id).reduce((a, o) => a + (pendientesOrgs[o.id]?.total || 0), 0);
  const avisoOtras = pendientesOtras > 0
    ? tn(pendientesOtras, "{n} aviso pendiente en tus otras organizaciones", "{n} avisos pendientes en tus otras organizaciones")
    : "";
  const orgMenuRef = useRef<HTMLDivElement>(null);
  // El desplegable de la vista colapsada se pinta en un portal (ver más abajo,
  // "erp-company-icon-collapsed") porque el contenedor del sidebar tiene
  // overflow-hidden y lo recortaba -- se abría pero no se veía. Al vivir fuera
  // del árbol del sidebar, el click-fuera necesita comprobar también esta ref.
  const orgMenuPortalRef = useRef<HTMLDivElement>(null);
  const [orgMenuPos, setOrgMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const orgBtnRef = useRef<HTMLButtonElement>(null);
  const toggleOrgMenu = () => {
    if (orgMenuOpen) { setOrgMenuOpen(false); return; }
    const r = orgBtnRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 300;
    // Expandida: debajo del botón. Colapsada: a su derecha.
    const left = Math.min(collapsed ? r.right + 10 : r.left, window.innerWidth - width - 8);
    const top = collapsed ? r.top : r.bottom + 8;
    setOrgMenuPos({ top, left: Math.max(8, left), width });
    setOrgMenuOpen(true);
  };
  const closeOrgMenu = useCallback(() => {
    setOrgMenuOpen(false);
    orgBtnRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!orgMenuOpen) return;
    const h = (e: MouseEvent) => {
      const target = e.target as Node;
      if (orgMenuRef.current?.contains(target)) return;
      if (orgMenuPortalRef.current?.contains(target)) return;
      setOrgMenuOpen(false);
    };
    // Al cambiar el tamaño de la ventana la posición fija ya no vale.
    const cerrar = () => setOrgMenuOpen(false);
    document.addEventListener("mousedown", h);
    window.addEventListener("resize", cerrar);
    return () => { document.removeEventListener("mousedown", h); window.removeEventListener("resize", cerrar); };
  }, [orgMenuOpen]);
  useEffect(() => { setOrgMenuOpen(false); }, [collapsed]);
  const currentSearch = search || "";

  const isGroupActive = useCallback((item: NavItem) =>
    !!item.children?.some((c) => hrefMatches(pathname, currentSearch, c.href)),
  [pathname, currentSearch]);

  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    NAV_ITEMS.forEach((item) => { if (isGroupActive(item)) initial.add(item.name); });
    return initial;
  });
  useEffect(() => {
    NAV_ITEMS.forEach((item) => {
      if (isGroupActive(item)) setOpenGroups((prev) => (prev.has(item.name) ? prev : new Set(prev).add(item.name)));
    });
  }, [pathname, isGroupActive]);
  // Al pasar el ratón: abrir/cerrar con un poco de «intención». Antes se abría y
  // cerraba al instante, y al bajar por el menú los grupos se desplegaban solos
  // y todo lo de debajo daba saltos.
  const temporizadores = useRef(new Map<string, number>());
  const cancelar = (name: string) => { window.clearTimeout(temporizadores.current.get(name)); temporizadores.current.delete(name); };
  const programarGrupo = (name: string, abrir: boolean) => {
    cancelar(name);
    temporizadores.current.set(name, window.setTimeout(() => {
      temporizadores.current.delete(name);
      setOpenGroups((prev) => {
        if (prev.has(name) === abrir) return prev;
        const next = new Set(prev);
        abrir ? next.add(name) : next.delete(name);
        return next;
      });
    }, abrir ? 150 : 350));
  };
  useEffect(() => () => { temporizadores.current.forEach((id) => window.clearTimeout(id)); }, []);
  const toggleGroup = (name: string) => { cancelar(name); setOpenGroups((prev) => {
    const next = new Set(prev);
    next.has(name) ? next.delete(name) : next.add(name);
    return next;
  }); };

  return (
    <div className="erp-sidebar flex flex-col h-full bg-slate-900 border-r border-slate-800 overflow-hidden">

      {/* Logo / selector empresa */}
      <div className={`erp-sidebar-logo-border border-b border-slate-800 shrink-0 transition-all duration-300 ${collapsed ? "px-2 py-3" : "px-3 py-3"}`}>
        {collapsed ? (
          <div className="relative flex flex-col items-center gap-2" ref={orgMenuRef}>
            <button
              type="button"
              onClick={onToggleCollapse}
              title={t("Expandir menú")}
              className="h-7 w-7 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-colors"
            >
              <ChevronRight size={16} />
            </button>
            <button
              ref={orgBtnRef}
              type="button"
              title={organizacion?.nombre ? `${organizacion.nombre} · ${t("cambiar de organización")}${avisoOtras ? ` (${avisoOtras})` : ""}` : t("Dominica Legis")}
              aria-haspopup="menu"
              aria-expanded={orgMenuOpen}
              onClick={toggleOrgMenu}
              className={`erp-company-icon relative w-10 h-10 rounded-xl border border-slate-700/60 bg-slate-800/50 flex items-center justify-center cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 ${orgMenuOpen ? "erp-company-open" : ""}`}
            >
              <span className="h-full w-full rounded-[10px] overflow-hidden flex items-center justify-center">
                {organizacion?.nombre ? (
                  <OrgLogoBadge
                    nombre={organizacion.nombre}
                    logoUrl={organizacion.logoUrl}
                    className="h-full w-full text-[11px]"
                    fallbackClassName={`bg-gradient-to-br ${orgAvatarGradient(organizacion.id)}`}
                    imgClassName="object-contain p-1.5"
                  />
                ) : !orgLoaded ? (
                  // Cargando: nada de logos (antes salía el de Avalentia, que es lo
                  // que contiene vantia-sidebar-slate.png, en cualquier organización).
                  <span className="h-6 w-6 rounded-md bg-slate-700/60 animate-pulse" />
                ) : (
                  <img src="/dominica-mark-96.png" alt={t("Dominica Legis")} className="h-6 w-6 object-contain" />
                )}
              </span>
              {pendientesOtras > 0 && (
                <span title={avisoOtras} className="erp-company-count absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-bold leading-4 text-center tabular-nums">
                  {pendientesOtras > 99 ? "99+" : pendientesOtras}
                </span>
              )}
            </button>
          </div>
        ) : (
          <div className={`flex items-center gap-1.5 ${onToggleCollapse ? "" : "pr-9"}`}>
          <div className="relative flex-1 min-w-0" ref={orgMenuRef}>
            <button
              ref={orgBtnRef}
              type="button"
              title={organizacion?.nombre ? `${organizacion.nombre} · ${t("cambiar de organización")}${avisoOtras ? ` (${avisoOtras})` : ""}` : t("Organización")}
              aria-haspopup="menu"
              aria-expanded={orgMenuOpen}
              onClick={toggleOrgMenu}
              className={`erp-company-btn w-full flex items-center gap-3 p-2 rounded-2xl border transition-all duration-200 active:scale-[0.98] group ${
                orgMenuOpen ? "erp-company-open border-slate-600 bg-slate-700/50" : "border-slate-700/60 bg-slate-800/40 hover:bg-slate-700/50 hover:border-slate-600"
              }`}
            >
              <div className="erp-company-logo w-10 h-10 rounded-xl bg-slate-800 border border-slate-700/50 flex items-center justify-center shrink-0 overflow-hidden">
                {organizacion?.nombre ? (
                  <OrgLogoBadge
                    nombre={organizacion.nombre}
                    logoUrl={organizacion.logoUrl}
                    className="h-full w-full text-xs"
                    fallbackClassName={`bg-gradient-to-br ${orgAvatarGradient(organizacion.id)}`}
                    imgClassName="object-contain p-1"
                  />
                ) : !orgLoaded ? (
                  <span className="h-7 w-7 rounded-md bg-slate-700/60 animate-pulse" />
                ) : (
                  <img src="/dominica-mark-96.png" alt={t("Dominica Legis")} className="h-7 w-7 object-contain" />
                )}
              </div>
              <div className="flex-1 min-w-0 text-left">
                {orgLoaded ? (
                  <p className="erp-company-name text-[13px] font-semibold text-slate-100 leading-[1.2] line-clamp-2 break-words">
                    {organizacion?.nombre || t("Dominica Legis")}
                  </p>
                ) : (
                  <span className="block h-3 w-28 rounded bg-slate-700/60 animate-pulse" />
                )}
                <div className="erp-company-sub mt-1 flex items-center gap-1.5 text-[11px] text-slate-400 min-w-0">
                  {orgRol && <OrgRolChip rol={orgRol} className={`erp-company-role erp-company-role-${orgRol} shrink-0 rounded-md px-1.5 py-px font-medium`} />}
                </div>
              </div>
              {pendientesOtras > 0 ? (
                <span title={avisoOtras} className="erp-company-count shrink-0 min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {pendientesOtras > 99 ? "99+" : pendientesOtras}
                </span>
              ) : (
                <span className="erp-company-chevron shrink-0 h-6 w-6 flex items-center justify-center rounded-lg text-slate-500 group-hover:text-slate-300 transition-colors">
                  <ChevronsUpDown size={14} />
                </span>
              )}
            </button>
          </div>
          {onToggleCollapse && <button
            type="button"
            onClick={onToggleCollapse}
            title={t("Colapsar menú")}
            className="shrink-0 h-8 w-8 flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <ChevronLeft size={16} />
          </button>}
          </div>
        )}
        {orgMenuOpen && orgMenuPos && (
          <OrgSwitcherMenu
            menuRef={orgMenuPortalRef}
            pos={orgMenuPos}
            organizaciones={organizaciones}
            activaId={organizacion?.id}
            rolActivo={orgRol}
            onSwitch={switchOrganizacion}
            pendientes={pendientesOrgs}
            onClose={closeOrgMenu}
          />
        )}
      </div>

      {/* Nav */}
      {/* El hueco de la barra de desplazamiento está siempre reservado: así, al
          abrir un desplegable (Directorio, Tesorería…) y aparecer la barra, el
          menú no cambia de ancho. Plegado, a los dos lados, para que los iconos
          sigan centrados. */}
      <nav className={`modules-scrollbar flex-1 overflow-y-auto transition-all duration-300 ${collapsed ? "px-2 pt-2 [scrollbar-gutter:stable_both-edges]" : "px-3 pt-2 [scrollbar-gutter:stable]"}`}>
        {NAV_GROUPS.map((group) => {
          const items = group.items
            .map((name) => NAV_ITEMS.find((item) => item.name === name))
            .filter((item): item is (typeof NAV_ITEMS)[number] => !!item)
            // "Vistas" solo existe si la organización tiene activada la
            // automatización de vistas por correo y este usuario participa.
            .filter((item) => item.name !== "Vistas" || vistasVisible)
            // Poda por la matriz de permisos: un grupo (p.ej. "Directorio" o
            // "Tesorería") se queda solo con los hijos a los que el rol tiene
            // acceso, y desaparece del todo si se queda sin ninguno.
            .map((item) => item.children
              ? { ...item, children: item.children.filter((c) => { const mod = NAV_MODULE_MAP[c.name]; return !mod || puede(mod); }) }
              : item)
            .filter((item) => item.children ? item.children.length > 0 : (() => { const mod = NAV_MODULE_MAP[item.name]; return !mod || puede(mod); })());
          if (!items.length) return null;
          return (
            <div key={group.label} className="mb-3">
              {!collapsed && (
                <p className="erp-sidebar-group-label px-2.5 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-600">
                  {t(group.label)}
                </p>
              )}
              {collapsed && <div className="erp-sidebar-divider h-px bg-slate-800 mb-2 mx-1" />}
              <div className="space-y-1">
                {items.map((item) => {
                  if (item.children) {
                    const childActive = isGroupActive(item);
                    const GroupIcon = item.icon;

                    if (collapsed) {
                      return (
                        <CollapsedGroupItem
                          key={item.name}
                          item={item}
                          childActive={childActive}
                          pathname={pathname}
                          currentSearch={currentSearch}
                          onClose={onClose}
                        />
                      );
                    }

                    // Si hay una sub-opción activa (estás dentro de ese grupo), se queda
                    // desplegado aunque el ratón se vaya, para no perder el sitio al navegar.
                    const isOpen = openGroups.has(item.name) || childActive;
                    return (
                      <div
                        key={item.name}
                        onMouseEnter={() => programarGrupo(item.name, true)}
                        onMouseLeave={() => programarGrupo(item.name, false)}
                      >
                        <button
                          type="button"
                          onClick={() => toggleGroup(item.name)}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-4 ${
                            childActive ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500"
                                     : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
                          }`}
                        >
                          <GroupIcon className={`h-4 w-4 shrink-0 ${childActive ? "text-red-400" : "text-slate-500"}`} />
                          <span className="flex-1 truncate text-left">{t(item.name)}</span>
                          <ChevronDown size={13} className={`shrink-0 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isOpen ? "rotate-180" : ""} ${childActive ? "text-red-400" : "text-slate-500"}`} />
                        </button>
                        <div
                          className={`grid ${isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`}
                          style={{ transition: isOpen
                            ? "grid-template-rows 340ms cubic-bezier(0.22,1,0.36,1), opacity 200ms ease-out"
                            : "grid-template-rows 260ms cubic-bezier(0.4,0,0.2,1), opacity 160ms ease-in 60ms" }}
                        >
                          <div className="overflow-hidden">
                            <div className="mt-1 ml-4 pl-3 border-l border-slate-800 space-y-1 pb-0.5">
                              {item.children.map((child, i) => {
                                const isChildActive = hrefMatches(pathname, currentSearch, child.href);
                                const ChildIcon = child.icon;
                                return (
                                  // Cada opción entra un instante después de la anterior (en cascada).
                                  <div key={child.name}
                                    className={`transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${isOpen ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-1"}`}
                                    style={{ transitionDelay: isOpen ? `${60 + i * 35}ms` : "0ms" }}>
                                  <Link to={child.href} onClick={onClose}
                                    className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12px] font-medium transition-colors ${
                                      isChildActive ? "bg-red-500/10 text-white" : "text-slate-400 hover:bg-slate-800/50 hover:text-white"
                                    }`}
                                  >
                                    <ChildIcon className={`h-3.5 w-3.5 shrink-0 ${isChildActive ? "text-red-400" : "text-slate-500"}`} />
                                    <span className="flex-1 truncate">{t(child.name)}</span>
                                  </Link>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  const href = item.href!;
                  const isActive = pathname === href || (href !== "/dashboard" && pathname.startsWith(href + '/'));
                  const Icon = item.icon;
                  const isChat        = href === "/dashboard/chat";
                  const isEmail       = href === "/dashboard/correo";
                  const isWA          = href === "/dashboard/whatsapp";
                  const isExpedientes = href === "/dashboard/expedientes";
                  const chatBadge  = isChat  && !isActive && totalUnread > 0;
                  const emailBadge = isEmail && !isActive && emailUnreadCount > 0;
                  const waBadge    = isWA    && !isActive && waUnreadCount > 0;
                  const vistasBadge = href === "/dashboard/vistas" && vistasPendientes > 0;
                  const badgeCount = chatBadge ? totalUnread : emailBadge ? emailUnreadCount : waBadge ? waUnreadCount : vistasPendientes;
                  const hasBadge   = chatBadge || emailBadge || waBadge || vistasBadge;
                  // Qué cuenta el número (al pasar el ratón y para lectores de pantalla).
                  // Vistas es "pendiente de decidir" (ámbar + reloj); el resto, "sin leer".
                  const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
                  const badgeTitulo = chatBadge ? plural(badgeCount, t("mensaje sin leer en el chat"), t("mensajes sin leer en el chat"))
                    : emailBadge ? plural(badgeCount, t("correo sin leer"), t("correos sin leer"))
                    : waBadge ? (instagramUnread === 0 ? plural(badgeCount, t("mensaje de WhatsApp sin leer"), t("mensajes de WhatsApp sin leer"))
                      : waSoloUnread === 0 ? plural(badgeCount, t("mensaje de Instagram sin leer"), t("mensajes de Instagram sin leer"))
                      : plural(badgeCount, t("mensaje sin leer"), t("mensajes sin leer")))
                    : vistasBadge ? plural(badgeCount, t("vista por confirmar"), t("vistas por confirmar")) : "";
                  const badgeAccion = vistasBadge && !chatBadge && !emailBadge && !waBadge;
                  const badgeTexto = badgeCount > 99 ? "99+" : String(badgeCount);
                  // Expedientes: mientras se procesa un ZIP de documentos (cédula ->
                  // expediente) en segundo plano, el icono muestra un spinner para que
                  // quede claro que hay algo trabajando, se esté viendo esa pantalla o no.
                  const showProcessingSpinner = isExpedientes && isDocProcessing;

                  if (collapsed) {
                    return (
                      <Link key={item.name} to={href} onClick={onClose} title={showProcessingSpinner ? t("{name} — procesando documentos…", { name: item.name }) : hasBadge ? `${item.name} — ${badgeTitulo}` : item.name}
                        className={`relative flex items-center justify-center h-10 w-10 mx-auto rounded-lg transition-colors border-l-4 ${
                          isActive ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500"
                                   : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
                        }`}>
                        <Icon className={`erp-sidebar-icon-${isActive ? "active" : "inactive"} h-5 w-5 ${isActive ? "text-red-400" : "text-slate-500"}`} />
                        {showProcessingSpinner && (
                          <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-slate-900 ring-1 ring-slate-900">
                            <Loader2 size={10} className="text-red-400 animate-spin" />
                          </span>
                        )}
                        {!showProcessingSpinner && hasBadge && (
                          <span aria-label={badgeTitulo}
                            className={`absolute -top-1 -right-1.5 min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center text-[9px] font-bold leading-none ring-2 ring-slate-900 ${badgeAccion ? "bg-amber-400 text-slate-900" : "erp-sidebar-badge bg-red-600 text-white"}`}>
                            {badgeTexto}
                          </span>
                        )}
                      </Link>
                    );
                  }

                  return (
                    <Link key={item.name} to={href} onClick={onClose}
                      title={showProcessingSpinner ? t("Procesando documentos en segundo plano…") : undefined}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-4 ${
                        isActive ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500"
                                 : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
                      }`}>
                      <span className="relative shrink-0 flex items-center justify-center h-4 w-4">
                        <Icon className={`erp-sidebar-icon-${isActive ? "active" : "inactive"} h-4 w-4 ${isActive ? "text-red-400" : "text-slate-500"} ${showProcessingSpinner ? "opacity-0" : ""}`} />
                        {showProcessingSpinner && (
                          <Loader2 size={14} className="absolute inset-0 m-auto text-red-400 animate-spin" />
                        )}
                      </span>
                      <span className="flex-1 truncate">{t(item.name)}</span>
                      {showProcessingSpinner && (
                        <span className="text-[9px] font-bold uppercase tracking-wider text-red-400/80 shrink-0">{t("Procesando")}</span>
                      )}
                      {!showProcessingSpinner && hasBadge && (
                        <span title={badgeTitulo} aria-label={badgeTitulo}
                          className={`ml-auto min-w-[20px] h-5 text-[10px] font-bold rounded-full flex items-center justify-center gap-0.5 px-1.5 ${badgeAccion ? "bg-amber-400 text-slate-900" : "erp-sidebar-badge bg-red-600 text-white"}`}>
                          {badgeAccion && <Clock size={10} strokeWidth={2.5} />}
                          {badgeTexto}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="mx-3 border-t border-slate-800/70" />

      {/* Centro de soporte + Configuración */}
      <div className={`transition-all duration-300 pt-2 space-y-0.5 ${collapsed ? "px-2 pb-2" : "px-3 pb-2"}`}>
        {collapsed ? (
          <Link to="/dashboard/soporte" onClick={onClose} title={t("Centro de soporte")}
            className={`flex items-center justify-center h-10 w-10 mx-auto rounded-lg transition-colors border-l-4 ${
              pathname === "/dashboard/soporte" ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500" : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
            }`}>
            <LifeBuoy className="erp-sidebar-icon-inactive h-5 w-5 text-slate-500" />
          </Link>
        ) : (
          <Link to="/dashboard/soporte" onClick={onClose}
            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-4 ${
              pathname === "/dashboard/soporte" ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500" : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
            }`}>
            <LifeBuoy className="erp-sidebar-icon-inactive h-4 w-4 shrink-0 text-slate-500" />{" "}{t("Centro de soporte")}</Link>
        )}
        {collapsed ? (
          <Link to="/dashboard/config" onClick={onClose} title={t("Configuración")}
            className={`flex items-center justify-center h-10 w-10 mx-auto rounded-lg transition-colors border-l-4 ${
              pathname === "/dashboard/config" ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500" : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
            }`}>
            <Settings className="erp-sidebar-icon-inactive h-5 w-5 text-slate-500" />
          </Link>
        ) : (
          <Link to="/dashboard/config" onClick={onClose}
            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors border-l-4 ${
              pathname === "/dashboard/config" ? "erp-sidebar-nav-active bg-red-500/10 text-white border-red-500" : "erp-sidebar-nav-inactive text-slate-400 hover:bg-slate-800/50 hover:text-white border-transparent"
            }`}>
            <Settings className="erp-sidebar-icon-inactive h-4 w-4 shrink-0 text-slate-500" />{" "}{t("Configuración")}</Link>
        )}
      </div>

      {/* Usuario */}
      <div className={`transition-all duration-300 ${collapsed ? "px-2 pb-3" : "px-3 pb-3"}`}>
        {collapsed ? (
          <div className="flex justify-center">
            <UserButton afterSignOutUrl="/" appearance={aparienciaClerk} userProfileProps={{ appearance: aparienciaClerk }} />
          </div>
        ) : (
          <div className="erp-sidebar-user flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-slate-800/50 border border-slate-700/50 cursor-pointer hover:bg-slate-800 transition-colors">
            <UserButton afterSignOutUrl="/" appearance={aparienciaClerk} userProfileProps={{ appearance: aparienciaClerk }} />
            <div className="flex-1 min-w-0">
              <p className="erp-sidebar-username text-[13px] font-bold text-slate-200 truncate leading-tight">{user?.fullName || user?.firstName || t("Usuario")}</p>
              <p className="text-[10px] text-slate-500 truncate">{user?.primaryEmailAddress?.emailAddress || ""}</p>
            </div>
            {onSignOut && (
              <button onClick={onSignOut} title={t("Cerrar sesión")}
                className="p-1.5 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-400/10 transition-colors shrink-0">
                <LogOut size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ── LAYOUT PRINCIPAL ─────────────────────────────────────────────────────────
export default function DashboardLayout() {
  const location     = useLocation();
  const navigate     = useNavigate();
  const { user }     = useUser();
  const { getToken } = useAuth();
  const clerk        = useClerk();
  const { unreadCount: emailUnreadCount, latestUnread, clearLatestUnread } = useEmailUnread();
  const { totalUnread: chatTotalUnread } = useChatUnread();
  const { latestToast: latestWaToast, clearToast: clearWaToast, markSeen: markWaSeen, markAllSeen: markAllWaSeen } = useWhatsAppUnread();
  const { organizacion, rol: orgRolMain, puede: puedeMain } = useOrganizacion();
  const { visible: vistasVisibleMain } = useVistasStatus();
  const modulosPaleta = useMemo(() => MODULES
    .filter((m) => !m.path.endsWith("/new") && (m.path !== "/dashboard/vistas" || vistasVisibleMain))
    .map((m) => ({ ...m, modulo: moduloForPath(m.path) })), [vistasVisibleMain]);

  const isMobile = useIsMobile();
  const pushNotifications = usePushNotifications();
  const [isMobileOpen,    setIsMobileOpen]    = useState(false);
  // Preferencia guardada (pantallas grandes). En pantallas medianas (tablet,
  // portátil pequeño: < 1280px) el menú va plegado por defecto para dejar sitio
  // al contenido; se puede desplegar a mano, sin cambiar la preferencia.
  const [colapsadoPref,   setColapsadoPref]   = useState(() => localStorage.getItem("sidebar_collapsed") === "1");
  const [pantallaMedia,   setPantallaMedia]   = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 1279px)").matches);
  const [abiertoEnMedia,  setAbiertoEnMedia]  = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1279px)");
    const onChange = () => { setPantallaMedia(mq.matches); setAbiertoEnMedia(false); };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const isCollapsed = pantallaMedia ? !abiertoEnMedia : colapsadoPref;
  const [isNotifOpen,     setIsNotifOpen]     = useState(false);
  const [isLinksOpen,     setIsLinksOpen]     = useState(false);
  const [notifications,   setNotifications]   = useState<UnifiedNotification[]>([]);
  const [notifLoading,    setNotifLoading]    = useState(false);

  const notifRef           = useRef<HTMLDivElement>(null);
  const linksRef           = useRef<HTMLDivElement>(null);
  const loginFiredRef      = useRef<string | null>(null);
  const notifBusyRef       = useRef(false);
  const dismissedNotifIdsRef = useRef<Set<string>>(new Set());
  const activeUserIdRef    = useRef<string | null>(null);

  // Notificaciones marcadas como leídas: se guardan en localStorage (por
  // usuario, para no mezclarlas si comparten navegador) para que sigan
  // descartadas tras recargar la página, no solo en memoria de esta sesión.
  const dismissedNotifStorageKey = user?.id ? `vantia.notifs.dismissed.${user.id}` : null;
  useEffect(() => {
    if (!dismissedNotifStorageKey) return;
    try {
      const raw = localStorage.getItem(dismissedNotifStorageKey);
      const ids: string[] = raw ? JSON.parse(raw) : [];
      dismissedNotifIdsRef.current = new Set(ids);
    } catch { /* localStorage no disponible o dato corrupto -- se ignora */ }
    // Lo descartado en otro equipo (13/10/2026: antes solo valía en este navegador).
    void (async () => {
      try {
        const token = await getToken();
        if (!token) return;
        const res = await fetch("/api/push/descartados", { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(res);
        if (!res.ok || !Array.isArray(d?.data)) return;
        for (const id of d.data) dismissedNotifIdsRef.current.add(String(id));
        setNotifications((prev) => prev.filter((n) => !dismissedNotifIdsRef.current.has(n.id)));
      } catch { /* sin conexión: queda lo de este navegador */ }
    })();
  }, [dismissedNotifStorageKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Avisos conservados y avisos ya vistos (27/11/2026), por usuario y en este navegador.
  const guardadasKey = user?.id ? `vantia.notifs.guardadas.${user.id}` : null;
  const vistasKey = user?.id ? `vantia.notifs.vistas.${user.id}` : null;
  const leerAvisosGuardados = (): Map<string, any> => {
    try { return new Map(guardadasKey ? JSON.parse(localStorage.getItem(guardadasKey) || "[]") : []); } catch { return new Map(); }
  };
  const escribirAvisosGuardados = (m: Map<string, any>) => {
    if (!guardadasKey) return;
    // Los más recientes primero; tope para no crecer sin fin.
    const lista = [...m.entries()].sort((a, b) => new Date(b[1].created_at).getTime() - new Date(a[1].created_at).getTime()).slice(0, 150);
    try { localStorage.setItem(guardadasKey, JSON.stringify(lista)); } catch { /* lleno o sin acceso */ }
  };
  const quitarDeGuardados = (ids: string[]) => {
    const quitar = new Set(ids);
    const m = leerAvisosGuardados();
    for (const [k, g] of m) if (quitar.has(g.id)) m.delete(k);
    escribirAvisosGuardados(m);
  };
  const [vistos, setVistos] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!vistasKey) return;
    try { setVistos(new Set(JSON.parse(localStorage.getItem(vistasKey) || "[]"))); } catch { setVistos(new Set()); }
  }, [vistasKey]);
  const syncDescartados = useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const token = await getToken();
      if (!token) return;
      await fetch("/api/push/descartados", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
    } catch { /* se queda al menos en este navegador */ }
  }, [getToken]);
  const persistDismissedNotifIds = useCallback(() => {
    if (!dismissedNotifStorageKey) return;
    try {
      // Se limita a las últimas 500 para no crecer sin límite con el tiempo.
      const ids = Array.from(dismissedNotifIdsRef.current).slice(-500);
      localStorage.setItem(dismissedNotifStorageKey, JSON.stringify(ids));
    } catch { /* localStorage lleno o no disponible -- se ignora */ }
  }, [dismissedNotifStorageKey]);

  const getModuleBase = (p: string) => {
    const parts = p.split('/').filter(Boolean);
    return parts.length >= 2 ? `/${parts[0]}/${parts[1]}` : p;
  };

  // Al cambiar de módulo se empieza arriba: el contenedor con scroll es el
  // mismo para todos, y sin esto el módulo nuevo aparecía a media altura (la
  // del anterior). Dentro del mismo módulo (p. ej. lista → ficha) se respeta.
  const moduloActual = getModuleBase(location.pathname);
  useLayoutEffect(() => {
    const el = document.getElementById('dashboard-content');
    if (el) el.scrollTop = 0;
  }, [moduloActual]);

  // ── Detectar cambio de sesión Clerk (mismo navegador, cuentas distintas) ──
  useEffect(() => {
    if (!user?.id) return;
    if (activeUserIdRef.current && activeUserIdRef.current !== user.id) {
      // La sesión cambió a otro usuario — resetear al dashboard
      navigate("/dashboard", { replace: true });
    }
    activeUserIdRef.current = user.id;
  }, [user?.id, navigate]);

  // ── Registrar LOGIN en trazabilidad cuando el usuario se autentica ──────
  useEffect(() => {
    if (!user?.id) return;
    if (loginFiredRef.current === user.id) return;
    loginFiredRef.current = user.id;

    (async () => {
      try {
        // Esperar a que ipify responda (máx 5s) para tener la IP real
        const [token, ip] = await Promise.all([
          getToken({ skipCache: true }),
          waitForClientIp(),
        ]);
        if (!token) return;
        await fetch('/api/activity/login', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(ip ? { 'x-client-ip': ip } : {}),
            'x-device-id': getDeviceId(),
          },
          body: JSON.stringify({ publicIp: ip }),
        });
      } catch (_e) { /* silencioso */ }
    })();
  }, [user?.id, getToken]);

  // ── Sign-out con registro de LOGOUT en trazabilidad ─────────────────────
  const handleSignOut = useCallback(async () => {
    try {
      // Esperar IP antes de cerrar sesión (ipify responde en < 1s normalmente)
      const [token, ip] = await Promise.all([
        getToken({ skipCache: true }),
        waitForClientIp(),
      ]);
      if (token) {
        await fetch('/api/activity/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
            ...(ip ? { 'x-client-ip': ip } : {}),
            'x-device-id': getDeviceId(),
          },
          body: JSON.stringify({ publicIp: ip }),
        });
      }
    } catch (_e) { /* silencioso */ } finally {
      // Que este navegador deje de recibir sus avisos push (con token: se
      // borra ya también en el servidor).
      try { await soltarPushDeEsteNavegador(await getToken().catch(() => null)); } catch { /* noop */ }
      clerk.signOut({ redirectUrl: '/' });
    }
  }, [getToken, clerk]);

  const toggleSidebar = useCallback(() => {
    if (pantallaMedia) { setAbiertoEnMedia((v) => !v); return; }
    setColapsadoPref(prev => {
      const next = !prev;
      localStorage.setItem("sidebar_collapsed", next ? "1" : "0");
      return next;
    });
  }, [pantallaMedia]);

  // Cerrar paneles al clicar fuera
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setIsNotifOpen(false);
      if (linksRef.current && !linksRef.current.contains(e.target as Node)) setIsLinksOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const hiddenKinds = useMemo(() => {
    const hidden = new Set<UnifiedNotification["kind"]>();
    if (location.pathname.startsWith("/dashboard/correo")) hidden.add("email");
    if (location.pathname.startsWith("/dashboard/chat")) hidden.add("chat");
    if (location.pathname.startsWith("/dashboard/whatsapp")) hidden.add("whatsapp");
    if (location.pathname.startsWith("/dashboard/tareas")) hidden.add("plazo");
    if (location.pathname.startsWith("/dashboard/vistas")) hidden.add("vista");
    return hidden;
  }, [location.pathname]);

  // Ventana de aviso para plazos próximos a vencer en la campana de notificaciones.
  const PLAZO_ALERT_DAYS = 3;

  const fetchNotifications = useCallback(async (showLoader = false) => {
    if (notifBusyRef.current) return;
    notifBusyRef.current = true;
    if (showLoader) setNotifLoading(true);
    try {
      // Sin skipCache: antes pedía a Clerk un token nuevo en CADA consulta.
      const token = await getToken();
      if (!token) return;
      const headers = { Authorization: `Bearer ${token}` };
      const [chatRes, emailRes, waRes, tasksRes, expNotifRes, soporteRes, vistasRes, autoRes, igRes] = await Promise.all([
        fetch("/api/chat/canales", { headers }),
        fetch("/api/email/messages?folder=INBOX&unread=1&page=1&pageSize=50", { headers }),
        fetch("/api/whatsapp/contacts", { headers }),
        fetch("/api/tasks/me", { headers }),
        fetch("/api/expedientes/notificaciones/pendientes", { headers }),
        fetch("/api/soporte/notificaciones", { headers }),
        fetch("/api/vistas/avisos", { headers }),
        fetch("/api/automatizaciones/avisos", { headers }),
        // Instagram (02/12/2026): conversaciones con mensajes sin leer.
        fetch("/api/instagram/avisos", { headers }).catch(() => null),
      ]);

      const [chatData, emailData, waData, tasksData, expNotifData, soporteData, vistasData, autoData, igData] = await Promise.all([
        safeJson(chatRes),
        safeJson(emailRes),
        safeJson(waRes),
        safeJson(tasksRes),
        safeJson(expNotifRes),
        safeJson(soporteRes),
        vistasRes.ok ? safeJson(vistasRes) : Promise.resolve(null),
        autoRes.ok ? safeJson(autoRes) : Promise.resolve(null),
        igRes?.ok ? safeJson(igRes) : Promise.resolve(null),
      ]);

      const next: UnifiedNotification[] = [];
      const inicioDeHoyIso = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); })();
      // Fuentes que han respondido bien en esta consulta: solo de esas se
      // pueden olvidar los descartados que ya no aparecen (antes un fallo
      // momentáneo de una fuente hacía reaparecer todo lo descartado).
      const fuentesOk = new Set<string>([
        chatRes.ok && "chat", emailRes.ok && "email", waRes.ok && "wa", tasksRes.ok && "tareas",
        expNotifRes.ok && "exp", soporteRes.ok && "soporte", vistasRes.ok && "vistas", autoRes.ok && "auto", igRes?.ok && "ig",
      ].filter(Boolean) as string[]);

      if (igRes?.ok) {
        for (const c of Array.isArray(igData?.data) ? igData.data : []) {
          if (!c?.igsid || !c?.ultimoMensajeAt) continue;
          const url = `/dashboard/whatsapp?canal=instagram&ig=${encodeURIComponent(c.igsid)}`;
          next.push({
            id: `ig-${c.igsid}-${c.ultimoMensajeAt}`,
            clave: `ig-${c.igsid}`,
            kind: "instagram",
            title: c.nombre || t("Usuario de Instagram"),
            subtitle: t("Mensaje recibido por Instagram"),
            meta: c.ultimoMensaje ? t(c.ultimoMensaje) : undefined,
            count: Number(c.noLeidos || 1),
            created_at: c.ultimoMensajeAt,
            url,
            onClick: () => navigate(url),
          });
        }
      }

      if (chatRes.ok) {
        const chatItems = Array.isArray(chatData?.data) ? chatData.data : [];
        for (const item of chatItems) {
          const unread = Number(item?.no_leidos || 0);
          if (unread <= 0) continue;
          const isDM = item?.tipo === "directo";
          const channelLabel = isDM
            ? (item?.dm_target_user_name || t("Chat directo"))
            : `#${item?.nombre || "canal"}`;
          next.push({
            // Con la hora del último mensaje: si llegan más tras marcarlo como leído, vuelve a salir.
            id: `chat-${item.id}-${item?.ultimo_mensaje_at || ""}`,
            clave: `chat-${item.id}`,
            kind: "chat",
            title: channelLabel,
            subtitle: isDM
              ? tn(unread, "{n} mensaje directo sin leer", "{n} mensajes directos sin leer")
              : tn(unread, "{n} mensaje sin leer", "{n} mensajes sin leer"),
            meta: item?.ultimo_mensaje || undefined,
            count: unread,
            created_at: item?.ultimo_mensaje_at || item?.created_at || new Date().toISOString(),
            url: `/dashboard/chat?canal=${encodeURIComponent(item.id)}`,
          });
        }
      }

      if (emailRes.ok) {
        const emailItems = Array.isArray(emailData?.data?.emails) ? emailData.data.emails : [];
        const groupedEmails = new Map<string, { from: string; subject: string; snippet: string; count: number; created_at: string; id: string; items: { id: string; subject: string; snippet: string; created_at: string }[] }>();
        for (const item of emailItems) {
          const key = String(item?.from_email || item?.from_name || item?.id || "");
          if (!key) continue;
          const existing = groupedEmails.get(key);
          const createdAt = item?.sent_at || new Date().toISOString();
          const uno = { id: String(item?.id || ""), subject: item?.subject || t("(Sin asunto)"), snippet: item?.snippet || "", created_at: createdAt };
          if (!existing) {
            groupedEmails.set(key, {
              from: item?.from_name || item?.from_email || t("Nuevo correo"),
              subject: item?.subject || "(Sin asunto)",
              snippet: item?.snippet || "",
              count: 1,
              created_at: createdAt,
              id: item?.id,
              items: [uno],
            });
          } else {
            existing.count += 1;
            existing.items.push(uno);
            if (new Date(createdAt).getTime() > new Date(existing.created_at).getTime()) {
              existing.created_at = createdAt;
              existing.subject = item?.subject || existing.subject;
              existing.snippet = item?.snippet || existing.snippet;
              existing.id = item?.id || existing.id;
              existing.from = item?.from_name || item?.from_email || existing.from;
            }
          }
        }

        for (const grouped of groupedEmails.values()) {
          next.push({
            id: `email-${grouped.id}`,
            clave: `email-de-${grouped.from}`,
            kind: "email",
            title: grouped.from,
            subtitle: grouped.count > 1 ? t("{count} correos sin leer", { count: grouped.count }) : grouped.subject,
            meta: grouped.count > 1 ? grouped.subject : grouped.snippet,
            count: grouped.count,
            created_at: grouped.created_at,
            url: `/dashboard/correo?openEmail=${encodeURIComponent(grouped.id)}`,
            children: grouped.count > 1
              ? grouped.items
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .map((m) => ({ id: m.id, title: m.subject, subtitle: m.snippet || undefined, created_at: m.created_at,
                  url: `/dashboard/correo?openEmail=${encodeURIComponent(m.id)}` }))
              : undefined,
          });
        }
      }

      if (waRes.ok) {
        const waItems = Array.isArray(waData?.data) ? waData.data : [];
        const waLastSeenKey = user?.id ? `${WA_LAST_SEEN_KEY}-${user.id}` : WA_LAST_SEEN_KEY;
        const waLastSeen: Record<string, string> = (() => {
          try { return JSON.parse(localStorage.getItem(waLastSeenKey) || "{}"); } catch { return {}; }
        })();
        for (const item of waItems) {
          if (String(item?.last_message_direction || "") !== "inbound") continue;
          if (!item?.last_message_at || !item?.id) continue;
          const msgTime = new Date(item.last_message_at).getTime();
          if (Date.now() - msgTime > 48 * 60 * 60 * 1000) continue; // skip if older than 48h
          const seenAt = waLastSeen[item.id];
          if (seenAt && msgTime <= new Date(seenAt).getTime()) continue;
          const contactName = item?.commercial_name || `${item?.first_name || ""} ${item?.last_name || ""}`.trim() || item?.email || "WhatsApp";
          next.push({
            id: `wa-${item.id}-${item.last_message_at}`,
            clave: `wa-${item.id}`,
            kind: "whatsapp",
            title: contactName,
            subtitle: t("Mensaje recibido por WhatsApp"),
            meta: item?.last_message_body || undefined,
            count: 1,
            created_at: item?.last_message_at,
            url: `/dashboard/whatsapp?clientId=${encodeURIComponent(item.id)}&mode=thread`,
            onClick: () => {
              markWaSeen(item.id);
              navigate(`/dashboard/whatsapp?clientId=${encodeURIComponent(item.id)}&mode=thread`);
            },
          });
        }
      }

      if (tasksRes.ok) {
        const taskItems = Array.isArray(tasksData?.data) ? tasksData.data : [];
        // Los plazos no son "de ahora mismo": van con fecha de hoy a primera
        // hora, para no tapar lo que acaba de llegar (antes salían arriba siempre).
        const nowIso = inicioDeHoyIso;
        for (const t of taskItems) {
          if (!t?.plazo || t?.estado === "completada") continue;
          if (Number.isNaN(new Date(t.plazo).getTime())) continue;
          const diffDays = diasHastaMadrid(t.plazo);
          if (diffDays > PLAZO_ALERT_DAYS) continue;
          const subtitle =
            diffDays < 0  ? tn(Math.abs(diffDays), "Vencida hace {n} día", "Vencida hace {n} días") :
            diffDays === 0 ? t("Vence hoy") :
            diffDays === 1 ? t("Vence mañana") :
            tn(diffDays, "Vence en {n} día", "Vence en {n} días");
          next.push({
            id: `plazo-${t.id}`,
            kind: "plazo",
            title: t.titulo || tr("Tarea sin título"),
            subtitle,
            meta: t.expediente || t.client_name_resolved || undefined,
            created_at: nowIso,
            onClick: () => {
              if (t.expediente_id) navigate(`/dashboard/expedientes/${t.expediente_id}?tab=tareas`);
              else navigate("/dashboard/tareas");
            },
          });
        }
      }

      if (expNotifRes.ok) {
        const expItems = Array.isArray(expNotifData?.data) ? expNotifData.data : [];
        const nowIso = inicioDeHoyIso;
        for (const n of expItems) {
          if (!n?.fecha_limite) continue;
          if (Number.isNaN(new Date(n.fecha_limite).getTime())) continue;
          const diffDays = diasHastaMadrid(n.fecha_limite);
          if (diffDays > PLAZO_ALERT_DAYS) continue;
          const subtitle =
            diffDays < 0  ? tn(Math.abs(diffDays), "Vencida hace {n} día", "Vencida hace {n} días") :
            diffDays === 0 ? t("Vence hoy") :
            diffDays === 1 ? t("Vence mañana") :
            tn(diffDays, "Vence en {n} día", "Vence en {n} días");
          next.push({
            id: `plazo-exp-${n.id}`,
            kind: "plazo",
            title: n.titulo || t("Recordatorio de expediente"),
            subtitle,
            meta: `Exp. ${n.anio}/${n.num_exp}${n.cliente_nombre ? " · " + n.cliente_nombre : ""}`,
            created_at: nowIso,
            url: `/dashboard/expedientes/${n.expediente_id}?tab=cronologia`,
          });
        }
      }

      // Centro de soporte: respuestas o cambios de estado de soporte en los
      // tickets que ha abierto el usuario y que aún no ha visto. El id lleva
      // la fecha de la actualización para que, si se descarta y luego llega
      // otra respuesta, vuelva a aparecer.
      if (soporteRes.ok) {
        const soporteItems = Array.isArray(soporteData?.data) ? soporteData.data : [];
        for (const s of soporteItems) {
          if (!s?.ticketId) continue;
          next.push({
            id: `soporte-${s.ticketId}-${s.actualizadoAt}`,
            kind: "soporte",
            title: t("Centro de soporte · Ticket {referencia}", { referencia: s.referencia }),
            subtitle: s.asunto || undefined,
            meta: s.resumen || `Estado: ${s.estadoLabel}`,
            created_at: s.actualizadoAt || new Date().toISOString(),
            url: `/dashboard/soporte?ticket=${encodeURIComponent(s.ticketId)}`,
          });
        }
      }

      // Avisos de las automatizaciones («Avisar al equipo»), 16/11/2026: llegan
      // aquí aunque la persona no tenga activadas las notificaciones push.
      if (autoRes.ok) {
        for (const a of (Array.isArray(autoData?.data) ? autoData.data : [])) {
          if (!a?.id) continue;
          next.push({
            id: `auto-${a.id}`,
            kind: "auto",
            title: a.titulo,
            subtitle: a.cuerpo || undefined,
            created_at: a.created_at || new Date().toISOString(),
            url: typeof a.url === "string" && a.url.startsWith("/") ? a.url : "/dashboard",
          });
        }
      }

      // Vistas recibidas por correo: pendientes de confirmar y recordatorios
      // de "preparar vista" ya vencidos (automatización por organización).
      if (vistasRes.ok) {
        const vistaItems = Array.isArray(vistasData?.data) ? vistasData.data : [];
        for (const v of vistaItems) {
          if (!v?.id) continue;
          const cuando = v.fecha_vista
            ? new Date(v.fecha_vista).toLocaleString(localeApp(), { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
            : t("Fecha por confirmar");
          const pendiente = v.estado === "pendiente";
          next.push({
            id: `vista-${v.estado}-${v.id}`,
            kind: "vista",
            title: !pendiente ? t("Preparar vista")
              : v.tipo === "cancelacion" ? t("Vista cancelada o suspendida")
              : v.tipo === "cambio" ? t("Cambio en una vista aceptada")
              : v.tipo === "documentacion" ? t("Nueva documentación de un procedimiento")
              : t("Vista por confirmar"),
            subtitle: `${cuando}${v.juzgado ? " · " + v.juzgado : ""}`,
            meta: pendiente && Number(v.num_conflictos) > 0 ? `⚠️ ${t("Choca con tu agenda")}` : (v.subject || undefined),
            created_at: (pendiente ? v.created_at : v.recordatorio_at) || new Date().toISOString(),
            url: `/dashboard/vistas?id=${encodeURIComponent(v.id)}`,
          });
        }
      }

      // Los avisos que el usuario ya cerró a mano (dismissNotification) no
      // deben resucitar solos en el próximo sondeo -- se filtran aquí. A la
      // vez, se olvida la marca de "descartado" en cuanto el propio origen
      // deja de mandar ese id (p.ej. el mensaje ya se leyó de verdad), para
      // no acumular ids para siempre.
      // Copia antes de olvidar descartados: un aviso conservado que se marcó como leído no debe volver.
      const descartadosAntes = new Set(dismissedNotifIdsRef.current);
      const freshIds = new Set(next.map((n) => n.id));
      for (const id of dismissedNotifIdsRef.current) {
        if (!freshIds.has(id) && fuentesOk.has(fuenteDeAviso(id))) dismissedNotifIdsRef.current.delete(id);
      }
      const frescos = next.filter((n) => !dismissedNotifIdsRef.current.has(n.id));

      // 27/11/2026: lo que su origen ya no trae (el correo se leyó, el chat se
      // abrió…) sigue en la campana, más apagado, hasta «Marcar como leído».
      // Los plazos no: son un estado vivo (si la tarea se completa, sobra).
      const guardadas = leerAvisosGuardados();
      const claveDe = (n: UnifiedNotification) => n.clave || n.id;
      const clavesFrescas = new Set(frescos.map(claveDe));
      const ahora = Date.now();
      for (const n of frescos) {
        if (n.kind === "plazo") continue;
        const { onClick: _o, leida: _l, children, ...resto } = n;
        guardadas.set(claveDe(n), { ...resto, children: children?.map(({ onClick: _c, ...h }) => h), guardada_at: ahora });
      }
      const conservadas: UnifiedNotification[] = [];
      for (const [k, g] of guardadas) {
        if (clavesFrescas.has(k)) continue;
        if (descartadosAntes.has(g.id) || ahora - (g.guardada_at || 0) > AVISOS_GUARDADOS_DIAS * 86400000 || (g.kind === "plazo")) { guardadas.delete(k); continue; }
        conservadas.push({ ...g, leida: true });
      }
      escribirAvisosGuardados(guardadas);
      const filtered = [...frescos, ...conservadas].map((n) => ({
        ...n,
        onClick: n.onClick || (n.url ? () => navigate(n.url!) : undefined),
        children: n.children?.map((h) => ({ ...h, onClick: h.onClick || (h.url ? () => navigate(h.url!) : undefined) })),
      }));

      filtered.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setNotifications(filtered.slice(0, 200));
    } catch (_e) {
    } finally {
      notifBusyRef.current = false;
      if (showLoader) setNotifLoading(false);
    }
  }, [getToken, navigate, markWaSeen, guardadasKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Los que no se habían visto al abrir la campana (llevan el punto rojo mientras está abierta).
  const [nuevosAlAbrir, setNuevosAlAbrir] = useState<Set<string>>(new Set());
  const marcarVistos = useCallback((ids: string[]) => {
    setVistos((prev) => {
      if (ids.every((id) => prev.has(id))) return prev;
      const n = new Set(prev); for (const id of ids) n.add(id);
      if (vistasKey) { try { localStorage.setItem(vistasKey, JSON.stringify([...n].slice(-600))); } catch { /* noop */ } }
      return n;
    });
  }, [vistasKey]);
  const openNotifications = useCallback(async () => {
    setIsNotifOpen(true);
    await fetchNotifications(true);
  }, [fetchNotifications]);

  const dismissNotification = useCallback((id: string) => {
    dismissedNotifIdsRef.current.add(id);
    persistDismissedNotifIds();
    void syncDescartados([id]);
    quitarDeGuardados([id]);
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  }, [persistDismissedNotifIds, syncDescartados]);

  const dismissAllNotifications = useCallback((ids?: string[]) => {
    setNotifications((prev) => {
      const quitar = ids ? new Set(ids) : null;
      const marcadas = quitar ? prev.filter((n) => quitar.has(n.id)) : prev;
      for (const n of marcadas) dismissedNotifIdsRef.current.add(n.id);
      void syncDescartados(marcadas.map((n) => n.id));
      quitarDeGuardados(marcadas.map((n) => n.id));
      return quitar ? prev.filter((n) => !quitar.has(n.id)) : [];
    });
    persistDismissedNotifIds();
  }, [persistDismissedNotifIds, syncDescartados]);

  useEffect(() => {
    let interval: number | null = null;

    const handleRefresh = () => {
      void fetchNotifications(false);
    };
    const handleVisibilityChange = () => {
      handleRefresh();
      startPolling();
    };

    // 13/10/2026: antes 7 consultas cada 3 s por usuario (lo más pesado de
    // la app). Ahora cada minuto de respaldo, y al momento cuando el tiempo
    // real avisa de un mensaje de chat o un correo nuevo.
    const startPolling = () => {
      if (interval) window.clearInterval(interval);
      interval = window.setInterval(
        handleRefresh,
        document.visibilityState === "visible" ? 60_000 : 180_000,
      );
    };
    let pendiente: number | null = null;
    const offTiempoReal = suscribirTiempoReal((ev) => {
      const util = (ev?.type === "chat" && ev.kind !== "typing" && ev.kind !== "presencia") || ev?.type === "messageNew";
      if (!util || pendiente) return;
      pendiente = window.setTimeout(() => { pendiente = null; handleRefresh(); }, 600);
    });

    handleRefresh();
    startPolling();
    window.addEventListener("focus", handleRefresh);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      if (interval) window.clearInterval(interval);
      if (pendiente) window.clearTimeout(pendiente);
      offTiempoReal();
      window.removeEventListener("focus", handleRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchNotifications]);

  // Marcar WA como visto al entrar en la página de WhatsApp
  useEffect(() => {
    if (!location.pathname.startsWith("/dashboard/whatsapp")) return;
    const waItems = notifications.filter(n => n.kind === "whatsapp");
    if (waItems.length > 0) {
      markAllWaSeen(waItems.map(n => n.id.replace("wa-", "")));
    }
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const visibleNotifications = useMemo(
    () => notifications.filter((item) => !hiddenKinds.has(item.kind)),
    [hiddenKinds, notifications],
  );

  // 27/11/2026: la burbuja cuenta solo lo que aún no has visto; al abrir la
  // campana se va, pero los avisos siguen ahí hasta «Marcar como leído».
  const totalBadge = visibleNotifications.filter((n) => !n.leida && !vistos.has(n.id)).length;
  useEffect(() => {
    if (!isNotifOpen) return;
    const ids = visibleNotifications.map((n) => n.id);
    setNuevosAlAbrir((prev) => {
      const n = new Set(prev);
      for (const id of ids) if (!vistos.has(id)) n.add(id);
      return n;
    });
    marcarVistos(ids);
  }, [isNotifOpen, visibleNotifications]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!isNotifOpen) setNuevosAlAbrir(new Set()); }, [isNotifOpen]);

  const isFullPage = useMemo(() => (
    [
      '/dashboard/correo',
      '/dashboard/calculadora',
      '/dashboard/clientes',
      '/dashboard/expedientes',
      '/dashboard/procuradores',
      '/dashboard/base-datos',
      '/dashboard/abogados',
      '/dashboard/contrarios',
      '/dashboard/trazabilidad',
      '/dashboard/agenda',
      '/dashboard/chat',
      '/dashboard/chat-ia',
      '/dashboard/whatsapp',
      '/dashboard/config',
      '/dashboard/soporte',
      '/dashboard/vistas',
    ].includes(location.pathname) ||
    location.pathname.startsWith('/dashboard/facturacion') ||
    location.pathname.startsWith('/dashboard/documentos') ||
    location.pathname.startsWith('/dashboard/expedientes/') ||
    location.pathname.startsWith('/dashboard/clientes/') ||
    location.pathname.startsWith('/dashboard/procuradores/') ||
    location.pathname.startsWith('/dashboard/abogados/') ||
    location.pathname.startsWith('/dashboard/contrarios/')
  ), [location.pathname]);

  return (
    <SidebarContext.Provider value={{ isCollapsed }}>
    <div className="erp-shell flex h-screen overflow-hidden font-sans antialiased text-neutral-900">

      <DriveConnectPrompt />

      {latestUnread && !location.pathname.startsWith("/dashboard/correo") && (
        <EmailToast
          email={latestUnread}
          onClose={clearLatestUnread}
          onOpen={() => {
            navigate(`/dashboard/correo?openEmail=${encodeURIComponent(latestUnread.id)}`);
            clearLatestUnread();
          }}
        />
      )}

      {latestWaToast && !location.pathname.startsWith("/dashboard/whatsapp") && (
        <WaToast
          name={latestWaToast.name}
          message={latestWaToast.message}
          onClose={clearWaToast}
          onOpen={() => {
            markWaSeen(latestWaToast.contactId);
            navigate(`/dashboard/whatsapp?clientId=${encodeURIComponent(latestWaToast.contactId)}&mode=thread`);
            clearWaToast();
          }}
        />
      )}

      {/* Dominica flotante — oculto en módulos con su propio chat o con controles fijos en la esquina inferior (Correo: barra de "Responder a..."; Centro de soporte: botón de enviar respuesta del ticket) */}
      {!location.pathname.startsWith('/dashboard/chat') && !location.pathname.startsWith('/dashboard/correo') && !location.pathname.startsWith('/dashboard/soporte') && (
        <VantiaWidget pathname={location.pathname} getToken={getToken} />
      )}

      {/* Sidebar Desktop */}
      <aside className={`hidden md:flex flex-col fixed inset-y-0 z-30 transition-all duration-300 ${isCollapsed ? "w-16" : "w-64"}`}>
        <SidebarContent pathname={location.pathname} search={location.search} onSignOut={handleSignOut} collapsed={isCollapsed} onToggleCollapse={toggleSidebar} />
      </aside>

      {/* Menú Móvil */}
      <div
        className={`fixed inset-0 z-50 flex md:hidden transition-opacity duration-300 ${
          isMobileOpen ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
        }`}
        aria-hidden={!isMobileOpen}
      >
        <div className="fixed inset-0 bg-slate-900/80" onClick={() => setIsMobileOpen(false)} />
        <div
          className={`relative w-72 max-w-[85vw] h-full shadow-2xl transition-transform duration-300 ease-out ${
            isMobileOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <button onClick={() => setIsMobileOpen(false)} className="absolute right-4 top-6 text-slate-400 hover:text-white z-10">
            <X className="h-6 w-6" />
          </button>
          <SidebarContent pathname={location.pathname} search={location.search} onClose={() => setIsMobileOpen(false)} onSignOut={handleSignOut} />
        </div>
      </div>

      {/* Contenedor principal */}
      <main className={`relative flex-1 flex flex-col min-w-0 overflow-hidden transition-all duration-300 ${isCollapsed ? "md:pl-16" : "md:pl-64"}`}>

        {/* Topbar */}
        <header className="h-16 border-b border-slate-200 bg-white shadow-sm flex items-center gap-2 sm:gap-4 px-3 sm:px-5 md:px-8 sticky top-0 z-20">
          <button className="md:hidden p-2 rounded-lg hover:bg-slate-100 text-slate-600 shrink-0" onClick={() => setIsMobileOpen(true)}>
            <Menu className="h-5 w-5" />
          </button>

          {/* Búsqueda: abre la paleta de comandos (Ctrl+K), que busca de verdad
              clientes y expedientes además de módulos, ajustes y acciones. */}
          <button
            type="button"
            data-buscador-global
            onClick={() => abrirPaleta()}
            title={t("Buscar (Ctrl+K o /)")}
            className="group relative flex-1 min-w-0 max-w-4xl h-10 flex items-center gap-2.5 pl-3.5 pr-2.5 rounded-lg border border-slate-200 bg-slate-50 text-left text-sm text-slate-400 hover:bg-white hover:border-slate-300 transition-colors"
          >
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <span className="flex-1 min-w-0 truncate">{isMobile ? t("Buscar...") : t("Buscar clientes, expedientes, módulos o acciones...")}</span>
            <kbd className="hidden sm:inline-flex shrink-0 h-6 px-1.5 items-center rounded-md border border-slate-200 bg-white text-[11px] font-sans font-semibold text-slate-400">Ctrl K</kbd>
          </button>
          <PaletaComandos modulos={modulosPaleta} puede={puedeMain} />
          <CrearOrganizacionHost />

          {/* + Nuevo (16/10/2026: sustituye al logo de la organización, que ya
              sale en la barra lateral). El hueco hasta los iconos lo absorbe el
              buscador, más ancho. */}
          <BotonNuevo puede={puedeMain} />

          <div className="ml-auto" />
          {organizacion && (
            <StorageStatusIcons
              driveConnected={!!organizacion.googleDriveConnected}
              driveEmail={organizacion.googleDriveEmail}
              driveHasError={!!organizacion.googleDriveHasError}
              driveErrorMessage={organizacion.googleDriveErrorMessage}
              dropboxConnected={!!organizacion.dropboxConnected}
              dropboxEmail={organizacion.dropboxEmail}
              canConnect={orgRolMain === "propietario" || orgRolMain === "admin"}
            />
          )}

          {/* Links de interés (por usuario) — se oculta en móviles muy estrechos para dejar sitio al buscador y las notificaciones */}
          <div ref={linksRef} className="relative shrink-0 hidden sm:block">
            <button
              onClick={() => setIsLinksOpen(v => !v)}
              className="relative p-2.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
              title={t("Links de interés")}
            >
              <Link2 className="h-5 w-5" />
            </button>
            {isLinksOpen && (
              <QuickLinksPanel getToken={getToken} onClose={() => setIsLinksOpen(false)} />
            )}
          </div>

          {/* Notificaciones */}
          <div ref={notifRef} className="relative shrink-0">
            <button
              onClick={isNotifOpen ? () => setIsNotifOpen(false) : openNotifications}
              className="relative p-2.5 rounded-full hover:bg-slate-100 text-slate-500 transition-colors"
            >
              <Bell className="h-5 w-5" />
              {totalBadge > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center ring-2 ring-white">
                  {totalBadge > 99 ? "99+" : totalBadge}
                </span>
              )}
            </button>
            {isNotifOpen && (
              <NotificationsPanel
                notifs={visibleNotifications}
                nuevos={nuevosAlAbrir}
                loading={notifLoading}
                onClose={() => setIsNotifOpen(false)}
                onDismiss={dismissNotification}
                onDismissAll={dismissAllNotifications}
                push={pushNotifications}
              />
            )}
          </div>
        </header>

        {/* Contenido */}
        <div id="dashboard-content" className={`relative z-10 flex-1 min-h-0 erp-content-glow-bg ${isFullPage ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          {/* Decoración de las fechas señaladas (Navidad, Fin de Año, Reyes, Halloween): en todas las páginas */}
          <HalloweenDecor />
          <NavidadDecor />
          {/* Aviso si falta el conector para abrir archivos con el programa del equipo */}
          <AvisoConectorEscritorio />
          <div
            key={getModuleBase(location.pathname)}
            className={
              isFullPage ? 'h-full min-h-0 w-full module-page'
              : location.pathname === '/dashboard/tareas' ? 'w-full p-4 md:p-8 module-page'
              // El Dashboard reparte sus widgets en tantas columnas como quepan: en
              // pantallas muy anchas se le deja más sitio (hasta 4 columnas).
              : location.pathname === '/dashboard' ? 'max-w-[2400px] mx-auto p-4 md:p-8 module-page'
              : 'max-w-[1600px] mx-auto p-4 md:p-8 module-page'
            }>
            {/* Documentos cambia de documento sin desmontar la pantalla (antes parpadeaba entera). */}
            <PantallaSegura clave={location.pathname.startsWith('/dashboard/documentos') ? '/dashboard/documentos' : location.pathname} reinicio={location.pathname}><React.Suspense fallback={<div className="flex min-h-[50vh] items-center justify-center"><Spinner /></div>}><Outlet /></React.Suspense></PantallaSegura>
          </div>
        </div>
      </main>
    </div>

    </SidebarContext.Provider>
  );
}

function EmailToast({
  email,
  onOpen,
  onClose,
}: {
  email: { subject: string; from: string; snippet: string };
  onOpen: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed bottom-28 right-4 sm:bottom-6 sm:right-24 z-50 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-red-100 bg-white shadow-2xl overflow-hidden">
      <div className="flex items-start gap-3 px-4 py-4 bg-gradient-to-r from-red-50 to-white">
        <div className="h-10 w-10 rounded-2xl bg-[#ab0433] text-white flex items-center justify-center shrink-0">
          <Mail className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold tracking-[0.18em] uppercase text-[#ab0433]">{t("Nuevo correo")}</p>
          <p className="text-sm font-semibold text-slate-800 truncate">{email.subject}</p>
          <p className="text-xs text-slate-500 truncate">{email.from}</p>
          {email.snippet && <p className="text-xs text-slate-400 mt-1 line-clamp-2">{email.snippet}</p>}
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700">
          <X size={14} />
        </button>
      </div>
      <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
        <button
          onClick={onClose}
          className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100"
        >{t("Cerrar")}</button>
        <button
          onClick={onOpen}
          className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#ab0433] text-white hover:bg-[#8f022a]"
        >{t("Abrir correo")}</button>
      </div>
    </div>
  );
}

function WaToast({ name, message, onOpen, onClose }: { name: string; message: string; onOpen: () => void; onClose: () => void }) {
  useEffect(() => {
    const t = setTimeout(onClose, 10_000);
    return () => clearTimeout(t);
  }, [onClose]);

  return (
    <div className="fixed bottom-28 right-4 sm:bottom-6 sm:right-24 z-50 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-green-100 bg-white shadow-2xl overflow-hidden">
      <div className="flex items-start gap-3 px-4 py-4 bg-gradient-to-r from-green-50 to-white">
        <div className="h-10 w-10 rounded-2xl bg-[#25D366] text-white flex items-center justify-center shrink-0">
          <MessageCircle className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold tracking-[0.18em] uppercase text-[#1a9e4f]">{t("WhatsApp")}</p>
          <p className="text-sm font-semibold text-slate-800 truncate">{name}</p>
          <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{message}</p>
        </div>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-700"><X size={14} /></button>
      </div>
      <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-end gap-2">
        <button onClick={onClose} className="px-3 py-2 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100">{t("Cerrar")}</button>
        <button onClick={onOpen} className="px-3 py-2 rounded-xl text-xs font-semibold bg-[#25D366] text-white hover:bg-[#1ebe5d]">{t("Ver conversación")}</button>
      </div>
    </div>
  );
}

