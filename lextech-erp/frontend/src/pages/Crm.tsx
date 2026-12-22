import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  AlertTriangle, ArrowDown, ArrowUp, BarChart3, Bell, Download, CalendarClock, Check, ChevronLeft, ChevronRight, ExternalLink, Euro, HeartHandshake, LayoutGrid, List,
  Instagram, Loader2, Mail, MessageCircle, Phone, Plus, Search, Settings2, StickyNote, Tag, Trash2, TrendingUp, UserCheck, Users, X, XCircle, Zap,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso, confirmar } from "../lib/avisos";
import { useOrganizacion } from "../lib/useOrganizacion";
import { locale, t, tn } from '../lib/i18n';
import InformesCrm from "../components/crm/InformesCrm";

// ── CRM (23/10/2026) ─────────────────────────────────────────────────────────
// Misma estructura que el CRM de GoHighLevel del despacho: embudos con sus
// etapas (por defecto, el "Pipeline" de 13 etapas), estado aparte de la etapa
// (abierta, ganada, perdida, abandonada), etiquetas, cuestionario de captación
// y reglas por etapa. Backend: controllers/crmController.ts.

type Estado = "abierta" | "ganada" | "perdida" | "abandonada";
type TipoEtapa = "abierta" | "ganada" | "perdida";
interface Etapa {
  id: string; embudo_id?: string; nombre: string; orden: number; tipo: TipoEtapa; color: string | null;
  aviso_responsable: boolean; accion_texto: string | null; accion_horas: number | null; mover_horas: number | null; mover_a_etapa_id: string | null;
}
interface Embudo { id: string; nombre: string; etapas: Etapa[] }
interface Campo { id: string; nombre: string; tipo: "opcion" | "texto" | "fecha" | "numero"; opciones: string[] }
interface Config { embudos: Embudo[]; campos: Campo[] }
interface Oportunidad {
  id: string; nombre: string; telefono: string | null; email: string | null; origen: string; asunto: string | null; area: string | null;
  embudo_id: string | null; etapa_id: string | null; estado: Estado; valor_estimado: string | null;
  responsable_user_id: string | null; responsable_nombre: string | null; proxima_accion: string | null; proxima_accion_at: string | null;
  motivo_perdida: string | null; cliente_id: string | null; etiquetas: string[]; campos: Record<string, string>;
  created_at: string; updated_at: string; n_actividades?: number; actividades?: Actividad[];
  etapa_nombre?: string | null; instagram_igsid?: string | null; instagram?: { username: string | null; nombre: string | null } | null; cliente_nombre?: string | null;
}
interface Duplicados { oportunidades: { id: string; nombre: string; estado: Estado; etapa: string | null }[]; clientes: { id: string; nombre: string; estado: string | null }[] }
interface Actividad { id: string; tipo: string; texto: string; user_name: string | null; created_at: string }
interface Resumen { abiertas: number; valorAbierto: number; conversion90: number | null; ganadas90: number; perdidas90: number; seguimientosVencidos: number }
interface Miembro { userId: string; nombre: string }

const COLORES: Record<string, string> = {
  slate: "bg-slate-400", sky: "bg-sky-500", indigo: "bg-indigo-500", violet: "bg-violet-500", amber: "bg-amber-500",
  orange: "bg-orange-500", emerald: "bg-emerald-500", teal: "bg-teal-500", rose: "bg-rose-500",
};
const NOMBRE_COLOR: Record<string, string> = {
  slate: "Gris", sky: "Azul cielo", indigo: "Índigo", violet: "Violeta", amber: "Ámbar",
  orange: "Naranja", emerald: "Verde", teal: "Verde azulado", rose: "Rosa",
};
const ESTADOS: { id: Estado | "todas"; label: string }[] = [
  { id: "abierta", label: "Abiertas" }, { id: "ganada", label: "Ganadas" }, { id: "perdida", label: "Perdidas" },
  { id: "abandonada", label: "Abandonadas" }, { id: "todas", label: "Todas" },
];
const NOMBRE_ESTADO: Record<Estado, string> = { abierta: "Abierta", ganada: "Ganada", perdida: "Perdida", abandonada: "Abandonada" };
const nombreEstado = (e: Estado) => t(NOMBRE_ESTADO[e] || e);
const ESTILO_ESTADO: Record<Estado, string> = {
  abierta: "bg-sky-50 text-sky-700", ganada: "bg-emerald-50 text-emerald-700", perdida: "bg-rose-50 text-rose-700", abandonada: "bg-slate-100 text-slate-600",
};
const ORIGENES: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", formulario: "Formulario", web: "Web", telefono: "Teléfono", correo: "Correo",
  whatsapp: "WhatsApp", recomendacion: "Recomendación", presencial: "Presencial", otro: "Otro",
};
const TIPOS_ACTIVIDAD: Record<string, { label: string; Icon: any }> = {
  nota: { label: "Nota", Icon: StickyNote }, llamada: { label: "Llamada", Icon: Phone }, correo: { label: "Correo", Icon: Mail },
  whatsapp: { label: "WhatsApp", Icon: MessageCircle }, reunion: { label: "Reunión", Icon: Users }, etapa: { label: "Cambio", Icon: TrendingUp },
};

const euros = (v: any) => Number(v || 0).toLocaleString(locale(), { style: "currency", currency: "EUR" });
const fechaCorta = (v: string) => new Date(v).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** La próxima acción solo cuenta mientras la oportunidad sigue abierta. */
const textoAccion = (o: Oportunidad) => (o.estado === "abierta" && o.proxima_accion ? `${o.proxima_accion}${o.proxima_accion_at ? ` · ${fechaCorta(o.proxima_accion_at)}` : ""}` : "");
/** Exporta la lista tal como se ve (filtros incluidos) a CSV para Excel. */
function exportarCsv(lista: Oportunidad[], nombreEtapa: (id: string | null) => string) {
  const cab = ["Oportunidad", "Etapa", "Estado", "Valor", "Fuente", "Propietario", "Teléfono", "Correo", "Qué necesita", "Etiquetas", "Próxima acción", "Creada", "Motivo"].map((h) => t(h));
  const filas = lista.map((o) => [
    o.nombre, t(o.etapa_nombre || nombreEtapa(o.etapa_id)), nombreEstado(o.estado), String(Number(o.valor_estimado || 0)).replace(".", locale() === "es-ES" ? "," : "."),
    t(ORIGENES[o.origen] || o.origen), o.responsable_nombre || "", o.telefono || "", o.email || "", o.asunto || "", (o.etiquetas || []).join(", "),
    textoAccion(o), new Date(o.created_at).toLocaleDateString(locale()), o.motivo_perdida || "",
  ]);
  const celda = (v: string) => (/[";\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const csv = "\ufeff" + [cab, ...filas].map((f) => f.map((v) => celda(String(v ?? ""))).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${t("oportunidades")}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const aInputFecha = (v: string | null) => {
  if (!v) return "";
  const d = new Date(v);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
/** Los mensajes del servidor vienen en español: se traducen los conocidos. */
const errorApi = (e: any) => {
  const m = String(e || "");
  const tiene = /^Tiene (\d+) oportunidades\. Muévelas a otro embudo o bórralas antes\.$/.exec(m);
  return tiene ? t("Tiene {n} oportunidades. Muévelas a otro embudo o bórralas antes.", { n: tiene[1] }) : t(m);
};
const vencida = (v: string | null) => !!v && new Date(v) < new Date();
/** Enlace de WhatsApp (wa.me) para un teléfono español o con prefijo. */
const enlaceWhatsApp = (tel: string | null) => {
  const d = String(tel || "").replace(/\D/g, "");
  if (d.length < 9) return null;
  return `https://wa.me/${d.length === 9 ? `34${d}` : d.replace(/^00/, "")}`;
};
/**
 * El historial lo escribe el servidor en español («Nuevo lead → Reunión
 * agendada. Motivo: …»): con la app en inglés se traduce lo que es de Dominica
 * (etapas, estados, frases) y se deja tal cual lo que escribió el despacho.
 */
function traducirHistorial(texto: string): string {
  const fijas: [RegExp, string, number[]][] = [
    [/^Oportunidad creada en «(.+)» \(origen: (.+)\)\.$/, "Oportunidad creada en «{a}» (origen: {b}).", [1, 2]],
    [/^Oportunidad creada al reservar una cita \((.+)\) en «(.+)»\.$/, "Oportunidad creada al reservar una cita ({a}) en «{b}».", [2]],
    [/^Automático: sin cambios en «(.+)» → (.+)$/, "Automático: sin cambios en «{a}» → {b}", [1, 2]],
    [/^Automatización: (.+) → (.+)$/, "Automatización: {a} → {b}", [1, 2]],
  ];
  const reserva = /^Ha reservado una cita: (.+?)\.(\n[\s\S]*)?$/.exec(texto);
  if (reserva) return t("Ha reservado una cita: {a}.", { a: reserva[1] }) + (reserva[2] || "");
  for (const [re, clave, traducir] of fijas) {
    const m = re.exec(texto);
    if (!m) continue;
    const v: Record<string, string> = {};
    m.slice(1).forEach((x, i) => { v["ab"[i]] = traducir.includes(i + 1) ? t(ORIGENES[x] || x) : x; });
    return t(clave, v);
  }
  const corte = texto.indexOf(". Motivo: ");
  const cabeza = corte >= 0 ? texto.slice(0, corte) : texto;
  const partes = cabeza.split(". ").map((p) => {
    const estado = /^Estado: (\w+)$/.exec(p);
    if (estado) return `${t("Estado")}: ${nombreEstado(estado[1] as Estado)}`;
    const paso = /^(.+) → (.+)$/.exec(p);
    if (paso) return `${t(paso[1])} → ${t(paso[2])}`;
    return t(p) !== p ? t(p) : t(`${p}.`) !== `${p}.` ? t(`${p}.`).replace(/\.$/, "") : p;
  });
  return partes.join(". ") + (corte >= 0 ? `. ${t("Motivo")}: ${texto.slice(corte + 10)}` : "");
}
const iniciales = (n: string | null) => (n || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
const valorEditable = (v: any) => (v == null || v === "" ? "" : String(Number(v)).replace(".", ","));

const campo = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-red-300";
const etiqueta = "mb-1 block text-xs font-semibold text-slate-600";
const botonSec = "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40";
const botonPri = "inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-40";

export default function Crm() {
  const { getToken } = useAuth();
  const { puede } = useOrganizacion();
  const editable = puede("clientes", "edicion");
  const [params, setParams] = useSearchParams();
  const [pestana, setPestana] = useState<"oportunidades" | "informes" | "configuracion">("oportunidades");
  const [config, setConfig] = useState<Config | null>(null);
  const [embudoId, setEmbudoId] = useState<string>("");
  const [lista, setLista] = useState<Oportunidad[]>([]);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [q, setQ] = useState("");
  const [mias, setMias] = useState(false);
  const [estado, setEstado] = useState<Estado | "todas">("abierta");
  const [vista, setVista] = useState<"tablero" | "lista">(() => (typeof window !== "undefined" && window.innerWidth < 768 ? "lista" : "tablero"));
  const [miembros, setMiembros] = useState<Miembro[]>([]);
  const [nueva, setNueva] = useState(false);
  const [arrastrando, setArrastrando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [perder, setPerder] = useState<{ o: Oportunidad; etapaId?: string; estado?: Estado } | null>(null);
  const abierta = params.get("o");
  // ?nueva=1&nombre=…&origen=…&instagram_igsid=… (desde Comunicación Externa → «Añadir al CRM»): abre el alta ya rellena.
  const [inicialNueva, setInicialNueva] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    if (params.get("nueva") !== "1" || !editable) return;
    const claves = ["nombre", "telefono", "email", "origen", "asunto", "instagram_igsid"];
    const ini: Record<string, string> = {};
    for (const k of claves) { const v = params.get(k); if (v) ini[k] = v; }
    setInicialNueva(ini);
    setNueva(true);
    setParams((p) => { const n = new URLSearchParams(p); n.delete("nueva"); for (const k of claves) n.delete(k); return n; }, { replace: true });
  }, [params, editable, setParams]);
  const abrir = (id: string | null) => setParams((p) => { const n = new URLSearchParams(p); if (id) n.set("o", id); else n.delete("o"); return n; }, { replace: true });

  const cargarConfig = useCallback(async () => {
    const r = await apiFetch("/api/crm/config", { getToken });
    if (r?.success === false || !r?.data) { aviso.error(r?.error || t("No se pudo cargar el CRM")); return; }
    setConfig(r.data);
    setEmbudoId((id) => (id && r.data.embudos.some((e: Embudo) => e.id === id) ? id : r.data.embudos[0]?.id || ""));
  }, [getToken]);

  const cargar = useCallback(async () => {
    if (!embudoId) return;
    try {
      const p = new URLSearchParams({ embudo: embudoId, estado });
      if (q.trim()) p.set("q", q.trim());
      if (mias) p.set("mias", "1");
      const [l, r] = await Promise.all([
        apiFetch(`/api/crm/oportunidades?${p}`, { getToken }),
        apiFetch(`/api/crm/resumen?embudo=${embudoId}`, { getToken }),
      ]);
      if (l?.success === false) throw new Error(l.error);
      setLista(l?.data || []);
      setResumen(r?.data || null);
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo cargar el CRM"));
    } finally {
      setCargando(false);
    }
  }, [getToken, embudoId, estado, q, mias]);

  useEffect(() => { void cargarConfig(); }, [cargarConfig]);
  useEffect(() => { const t = window.setTimeout(() => void cargar(), q ? 300 : 0); return () => window.clearTimeout(t); }, [cargar, q]);
  useEffect(() => {
    apiFetch("/api/organizacion/miembros", { getToken }).then((r) => setMiembros((r?.data || []).map((m: any) => ({ userId: m.userId, nombre: m.nombre })))).catch(() => {});
  }, [getToken]);

  const embudo = config?.embudos.find((e) => e.id === embudoId);
  const etapas = useMemo(() => embudo?.etapas || [], [embudo]);
  const porEtapa = useMemo(() => {
    const m = new Map<string, Oportunidad[]>(etapas.map((e) => [e.id, []]));
    for (const o of lista) if (o.etapa_id) m.get(o.etapa_id)?.push(o);
    return m;
  }, [lista, etapas]);

  const mover = async (o: Oportunidad, destino: Etapa) => {
    if (o.etapa_id === destino.id || !editable) return;
    if (destino.tipo === "perdida") { setPerder({ o, etapaId: destino.id }); return; }
    setLista((prev) => prev.map((x) => (x.id === o.id ? { ...x, etapa_id: destino.id } : x)));
    const r = await apiFetch(`/api/crm/oportunidades/${o.id}`, { method: "PUT", getToken, body: JSON.stringify({ etapa_id: destino.id }) });
    if (r?.success === false) { aviso.error(errorApi(r.error)); void cargar(); return; }
    if (destino.tipo === "ganada" && !o.cliente_id && await confirmar({
      titulo: t("¿Dar de alta a «{nombre}» como cliente?", { nombre: o.nombre }),
      mensaje: t("Se crea su ficha de cliente con el nombre, el teléfono y el correo de la oportunidad."),
      confirmar: t("Sí, crear el cliente"), cancelar: t("Ahora no"),
    })) {
      const c = await apiFetch(`/api/crm/oportunidades/${o.id}/convertir`, { method: "POST", getToken, body: "{}" });
      if (c?.success === false) aviso.error(c.error); else aviso.ok(t("«{nombre}» ya es cliente", { nombre: o.nombre }));
    }
    void cargar();
  };

  const nombreEtapa = (id: string | null) => etapas.find((e) => e.id === id)?.nombre || "—";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white"><HeartHandshake size={19} className="text-red-600" /></div>
          <h1 className="text-xl font-extrabold text-slate-900">{t("CRM")}</h1>
          <nav className="flex max-w-full gap-1 overflow-x-auto">
            {[["oportunidades", t("Oportunidades"), ""], ["informes", t("Informes"), ""], ...(editable ? [["configuracion", t("Embudos y cuestionario"), t("Ajustes")]] : [])].map(([id, label, corto]) => (
              <button key={id} onClick={() => setPestana(id as any)} aria-current={pestana === id ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold ${pestana === id ? "bg-red-50 text-red-700" : "text-slate-500 hover:text-slate-800"}`}>
                {corto ? <><span className="sm:hidden">{corto}</span><span className="hidden sm:inline">{label}</span></> : label}
              </button>
            ))}
          </nav>
        </div>
        {pestana === "oportunidades" && editable && (
          <button onClick={() => setNueva(true)} className={botonPri}><Plus size={16} />{" "}{t("Añadir oportunidad")}</button>
        )}
      </div>

      {pestana === "informes" && config ? (
        <InformesCrm embudos={config.embudos} embudoId={embudoId} setEmbudoId={setEmbudoId} />
      ) : pestana === "configuracion" && config ? (
        <ConfiguracionCrm config={config} embudoId={embudoId} setEmbudoId={setEmbudoId} onGuardado={() => { void cargarConfig(); void cargar(); }} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select id="crm-embudo" value={embudoId} onChange={(e) => setEmbudoId(e.target.value)} className="min-w-[220px] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-red-300" aria-label={t("Embudo")}>
              {config?.embudos.map((e) => <option key={e.id} value={e.id}>{t(e.nombre)}</option>)}
            </select>
            <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-bold text-sky-700">{tn(lista.length, "{n} oportunidad", "{n} oportunidades")}</span>
            <button onClick={() => exportarCsv(lista, nombreEtapa)} disabled={!lista.length} className={`${botonSec} ml-auto`} title={t("Exportar la lista a Excel (CSV)")}>
              <Download size={14} />{" "}<span className="hidden sm:inline">{t("Exportar")}</span></button>
            <div className="flex overflow-hidden rounded-lg border border-slate-200">
              {([["tablero", LayoutGrid], ["lista", List]] as const).map(([v, Icon]) => (
                <button key={v} onClick={() => setVista(v)} aria-label={v === "tablero" ? t("Vista de tablero") : t("Vista de lista")} aria-pressed={vista === v}
                  className={`px-2.5 py-2 ${vista === v ? "bg-red-50 text-red-600" : "bg-white text-slate-500 hover:bg-slate-50"}`}><Icon size={15} /></button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: t("Abiertas"), valor: resumen ? String(resumen.abiertas) : "—", Icon: HeartHandshake, pie: "", alerta: false },
              { label: t("Valor en curso"), valor: resumen ? euros(resumen.valorAbierto) : "—", Icon: Euro, pie: "", alerta: false },
              { label: t("Conversión (90 días)"), valor: resumen?.conversion90 != null ? `${resumen.conversion90} %` : "—", Icon: TrendingUp, alerta: false,
                pie: resumen ? t("{g} ganadas · {p} perdidas o abandonadas", { g: resumen.ganadas90, p: resumen.perdidas90 }) : "" },
              { label: t("Seguimientos vencidos"), valor: resumen ? String(resumen.seguimientosVencidos) : "—", Icon: CalendarClock, pie: "", alerta: !!resumen?.seguimientosVencidos },
            ].map((k) => (
              <div key={k.label} className={`rounded-2xl border bg-white p-3.5 ${k.alerta ? "border-rose-200" : "border-slate-200"}`}>
                <div className="flex items-center justify-between"><span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{k.label}</span><k.Icon size={15} className={k.alerta ? "text-rose-500" : "text-slate-400"} /></div>
                <p className={`mt-1 text-xl font-extrabold tabular-nums ${k.alerta ? "text-rose-600" : "text-slate-900"}`}>{k.valor}</p>
                {k.pie && <p className="text-[11px] text-slate-500">{k.pie}</p>}
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-0.5">
              {ESTADOS.map((e) => (
                <button key={e.id} onClick={() => setEstado(e.id)} aria-pressed={estado === e.id}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold ${estado === e.id ? "bg-red-50 text-red-700" : "text-slate-500 hover:text-slate-800"}`}>{t(e.label)}</button>
              ))}
            </div>
            <button onClick={() => setMias((v) => !v)} aria-pressed={mias}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold ${mias ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{t("Solo las mías")}</button>
            <label className="relative ml-auto min-w-[220px] flex-1 sm:max-w-xs">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input id="crm-buscar" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar oportunidades o etiquetas")} className={`${campo} pl-9`} />
            </label>
          </div>

          {cargando || !config ? (
            <div className="flex items-center gap-2 py-16 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{" "}{t("Cargando oportunidades…")}</div>
          ) : vista === "lista" ? (
            <>
            <div className="space-y-2 sm:hidden">
              {lista.map((o) => (
                <button key={o.id} type="button" onClick={() => abrir(o.id)}
                  className={`grid w-full gap-1 rounded-xl border bg-white p-3 text-left ${vencida(o.proxima_accion_at) && o.estado === "abierta" ? "border-rose-200" : "border-slate-200"}`}>
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate text-sm font-bold text-slate-800">{o.nombre}</span>
                    <span className="shrink-0 tabular-nums text-sm font-semibold text-slate-700">{euros(o.valor_estimado)}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-[12px] text-slate-500">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTILO_ESTADO[o.estado]}`}>{nombreEstado(o.estado)}</span>
                    <span>{t(o.etapa_nombre || nombreEtapa(o.etapa_id))}</span><span>·</span><span>{t(ORIGENES[o.origen] || o.origen)}</span>
                  </span>
                  {textoAccion(o) && (
                    <span className={`flex items-start gap-1 text-[11px] ${vencida(o.proxima_accion_at) ? "peligro font-semibold text-rose-600" : "text-slate-500"}`}>
                      <CalendarClock size={12} className="mt-px shrink-0" />{textoAccion(o)}</span>
                  )}
                </button>
              ))}
              {!lista.length && <p className="py-10 text-center text-sm text-slate-400">{t("No hay oportunidades con estos filtros")}</p>}
            </div>
            <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 bg-white sm:block">
              <table className="w-full min-w-[880px] text-sm">
                <thead><tr className="border-b border-slate-200 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  {["Oportunidad", "Etapa", "Estado", "Valor", "Fuente", "Propietario", "Próxima acción"].map((h) => <th key={h} className="px-3 py-2.5">{t(h)}</th>)}
                </tr></thead>
                <tbody>
                  {lista.map((o) => (
                    <tr key={o.id} onClick={() => abrir(o.id)} className="cursor-pointer border-b border-slate-100 last:border-0 hover:bg-slate-50">
                      <td className="px-3 py-2.5 font-semibold text-slate-800">{o.nombre}</td>
                      <td className="px-3 py-2.5 text-slate-600">{t(o.etapa_nombre || nombreEtapa(o.etapa_id))}</td>
                      <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${ESTILO_ESTADO[o.estado]}`}>{nombreEstado(o.estado)}</span></td>
                      <td className="px-3 py-2.5 tabular-nums text-slate-700">{euros(o.valor_estimado)}</td>
                      <td className="px-3 py-2.5 text-slate-600">{t(ORIGENES[o.origen] || o.origen)}</td>
                      <td className="px-3 py-2.5 text-slate-600">{o.responsable_nombre || "—"}</td>
                      <td className={`px-3 py-2.5 ${vencida(o.proxima_accion_at) && o.estado === "abierta" ? "peligro font-semibold text-rose-600" : "text-slate-500"}`}>
                        {textoAccion(o) || "—"}
                      </td>
                    </tr>
                  ))}
                  {!lista.length && <tr><td colSpan={7} className="px-3 py-10 text-center text-sm text-slate-400">{t("No hay oportunidades con estos filtros")}</td></tr>}
                </tbody>
              </table>
            </div>
            </>
          ) : (
            <Desplazable>
              <div className="flex w-max min-w-full gap-3">
                {etapas.map((e) => {
                  const items = porEtapa.get(e.id) || [];
                  const total = items.reduce((s, o) => s + Number(o.valor_estimado || 0), 0);
                  const reglas = [e.aviso_responsable && t("aviso al propietario"), e.accion_texto && t("próxima acción: {accion}", { accion: t(e.accion_texto) }),
                    e.mover_horas && e.mover_a_etapa_id && t("tras {h} h → {etapa}", { h: e.mover_horas, etapa: t(nombreEtapa(e.mover_a_etapa_id)) })].filter(Boolean);
                  return (
                    <div key={e.id}
                      onDragOver={(ev) => { if (arrastrando) { ev.preventDefault(); setSobre(e.id); } }}
                      onDragLeave={() => setSobre((s) => (s === e.id ? null : s))}
                      onDrop={(ev) => { ev.preventDefault(); setSobre(null); const o = lista.find((x) => x.id === arrastrando); setArrastrando(null); if (o) void mover(o, e); }}
                      className={`flex grow shrink-0 basis-[15.5rem] max-w-[24rem] flex-col gap-2 rounded-2xl border p-2.5 transition-colors ${sobre === e.id ? "border-red-300 bg-red-50" : "border-slate-200 bg-slate-50"}`}>
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                        <div className="flex items-start gap-2">
                          <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${COLORES[e.color || "slate"] || COLORES.slate}`} />
                          <span className="min-w-0 line-clamp-2 break-words text-sm font-bold leading-snug text-slate-800" title={t(e.nombre)}>{t(e.nombre)}</span>
                          {reglas.length > 0 && <span title={t("Reglas: {join}", { join: reglas.join(" · ") })} className="ml-auto"><Zap size={13} className="text-amber-500" /></span>}
                        </div>
                        <p className="mt-0.5 text-[11px] tabular-nums text-slate-500">{items.length}{" "}{t("oportunidades ·")}{" "}<b className="text-slate-700">{euros(total)}</b></p>
                      </div>
                      <div className="flex max-h-[calc(100dvh-360px)] min-h-[200px] flex-col gap-2 overflow-y-auto">
                        {items.map((o) => (
                          <button key={o.id} type="button" draggable={editable}
                            onDragStart={(ev) => { setArrastrando(o.id); ev.dataTransfer.effectAllowed = "move"; }}
                            onDragEnd={() => { setArrastrando(null); setSobre(null); }}
                            onClick={() => abrir(o.id)}
                            className={`grid gap-1.5 rounded-xl border bg-white p-3 text-left shadow-sm hover:border-slate-300 ${arrastrando === o.id ? "opacity-50" : ""} ${vencida(o.proxima_accion_at) && o.estado === "abierta" ? "border-rose-200" : "border-slate-200"}`}>
                            <span className="flex items-start justify-between gap-2">
                              <span className="text-sm font-bold text-slate-800">{o.nombre}</span>
                              <span title={o.responsable_nombre || t("Sin asignar")} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">{iniciales(o.responsable_nombre)}</span>
                            </span>
                            <span className="grid grid-cols-[56px_1fr] gap-y-0.5 text-[12px]">
                              <span className="text-slate-500">{t("Fuente:")}</span><span className="text-slate-700">{t(ORIGENES[o.origen] || o.origen)}</span>
                              <span className="text-slate-500">{t("Valor:")}</span><span className="tabular-nums text-slate-700">{euros(o.valor_estimado)}</span>
                            </span>
                            {o.estado !== "abierta" && <span className={`w-fit rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTILO_ESTADO[o.estado]}`}>{nombreEstado(o.estado)}</span>}
                            {o.etiquetas?.length > 0 && (
                              <span className="flex flex-wrap gap-1">{o.etiquetas.map((et) => <span key={et} className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">{et}</span>)}</span>
                            )}
                            {o.proxima_accion && o.estado === "abierta" && (
                              <span className={`flex items-start gap-1 text-[11px] ${vencida(o.proxima_accion_at) ? "peligro font-semibold text-rose-600" : "text-slate-500"}`}>
                                <CalendarClock size={12} className="mt-px shrink-0" /><span>{o.proxima_accion}{o.proxima_accion_at ? ` · ${fechaCorta(o.proxima_accion_at)}` : ""}</span>
                              </span>
                            )}
                            <span className="flex items-center gap-3 border-t border-slate-100 pt-1.5 text-slate-400">
                              {o.telefono && <Phone size={13} />}{o.email && <Mail size={13} />}{o.instagram_igsid && <Instagram size={13} />}
                              <span className="flex items-center gap-0.5 text-[11px]"><StickyNote size={13} /> {o.n_actividades || 0}</span>
                              {o.cliente_id && <UserCheck size={13} className="ml-auto text-emerald-600" />}
                            </span>
                          </button>
                        ))}
                        {!items.length && <p className="py-6 text-center text-xs text-slate-400">{t("Ninguna")}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Desplazable>
          )}
        </>
      )}

      {nueva && config && <NuevaOportunidad config={config} embudoId={embudoId} miembros={miembros} inicial={inicialNueva}
        onClose={() => { setNueva(false); setInicialNueva(null); }}
        onAbrir={(id) => { setNueva(false); setInicialNueva(null); abrir(id); }}
        onCreada={(id) => { setNueva(false); setInicialNueva(null); void cargar(); abrir(id); }} />}
      {abierta && config && (
        <FichaOportunidad id={abierta} config={config} editable={editable} miembros={miembros} onClose={() => abrir(null)} onCambio={() => void cargar()}
          onPerder={(o, etapaId, est) => setPerder({ o, etapaId, estado: est })} />
      )}
      {perder && <MotivoPerdida {...perder} onClose={() => setPerder(null)} onHecho={() => { setPerder(null); void cargar(); }} />}
    </div>
  );
}

// ── Ventanas (fuera de la página animada) ───────────────────────────────────
function Capa({ children, onClose, lateral = false }: { children: React.ReactNode; onClose: () => void; lateral?: boolean }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return createPortal(
    <div className={`fixed inset-0 z-[60] flex bg-slate-900/40 ${lateral ? "justify-end" : "items-center justify-center p-4"}`} onClick={onClose}>
      <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        className={lateral ? "flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl" : "flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function CamposDatos({ v, set, miembros }: { v: any; set: (k: string, val: any) => void; miembros: Miembro[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2"><span className={etiqueta}>{t("Nombre de la oportunidad *")}</span>
        <input id="crm-nombre" value={v.nombre || ""} onChange={(e) => set("nombre", e.target.value)} placeholder={t("Persona o empresa")} className={campo} /></label>
      <label><span className={etiqueta}>{t("Teléfono")}</span><input id="crm-telefono" value={v.telefono || ""} onChange={(e) => set("telefono", e.target.value)} className={campo} /></label>
      <label><span className={etiqueta}>{t("Correo")}</span><input id="crm-email" type="email" value={v.email || ""} onChange={(e) => set("email", e.target.value)} className={campo} /></label>
      <label><span className={etiqueta}>{t("Fuente")}</span>
        <select id="crm-origen" value={v.origen || "otro"} onChange={(e) => set("origen", e.target.value)} className={campo}>
          {Object.entries(ORIGENES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select></label>
      <label><span className={etiqueta}>{t("Valor (€)")}</span>
        <input id="crm-valor" inputMode="decimal" value={v.valor_estimado ?? ""} onChange={(e) => set("valor_estimado", e.target.value)} placeholder="0" className={campo} /></label>
      <label><span className={etiqueta}>{t("Propietario")}</span>
        <select id="crm-responsable" value={v.responsable_user_id || ""} onChange={(e) => set("responsable_user_id", e.target.value)} className={campo}>
          <option value="">{t("Yo")}</option>
          {miembros.map((m) => <option key={m.userId} value={m.userId}>{m.nombre}</option>)}
        </select></label>
      <label><span className={etiqueta}>{t("Área")}</span><input id="crm-area" value={v.area || ""} onChange={(e) => set("area", e.target.value)} placeholder={t("Medidas de apoyo…")} className={campo} /></label>
      <label className="sm:col-span-2"><span className={etiqueta}>{t("Qué necesita")}</span>
        <textarea id="crm-asunto" value={v.asunto || ""} onChange={(e) => set("asunto", e.target.value)} rows={2} className={campo} /></label>
      <label className="sm:col-span-2"><span className={etiqueta}>{t("Etiquetas (separadas por comas)")}</span>
        <input id="crm-etiquetas" value={Array.isArray(v.etiquetas) ? v.etiquetas.join(", ") : v.etiquetas || ""} onChange={(e) => set("etiquetas", e.target.value)} placeholder={t("urgente, curatela…")} className={campo} /></label>
      <label><span className={etiqueta}>{t("Próxima acción")}</span>
        <input id="crm-accion" value={v.proxima_accion || ""} onChange={(e) => set("proxima_accion", e.target.value)} className={campo} /></label>
      <label><span className={etiqueta}>{t("Cuándo")}</span>
        <input id="crm-accion-fecha" type="datetime-local" value={aInputFecha(v.proxima_accion_at)} onChange={(e) => set("proxima_accion_at", e.target.value ? new Date(e.target.value).toISOString() : null)} className={campo} /></label>
    </div>
  );
}

function Cuestionario({ campos, valores, set, disabled }: { campos: Campo[]; valores: Record<string, string>; set: (id: string, v: string) => void; disabled?: boolean }) {
  if (!campos.length) return null;
  return (
    <div className="space-y-3">
      {campos.map((c) => (
        <div key={c.id}>
          <p className={etiqueta}>{c.nombre}</p>
          {c.tipo === "opcion" ? (
            <div className="flex flex-wrap gap-1.5">
              {c.opciones.map((op) => (
                <button key={op} type="button" disabled={disabled} onClick={() => set(c.id, valores[c.id] === op ? "" : op)} aria-pressed={valores[c.id] === op}
                  className={`rounded-lg border px-2.5 py-1.5 text-left text-xs ${valores[c.id] === op ? "border-red-300 bg-red-50 font-semibold text-red-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{op}</button>
              ))}
            </div>
          ) : (
            <input id={`crm-campo-${c.id}`} disabled={disabled} type={c.tipo === "fecha" ? "date" : c.tipo === "numero" ? "number" : "text"}
              value={valores[c.id] || ""} onChange={(e) => set(c.id, e.target.value)} className={campo} />
          )}
        </div>
      ))}
    </div>
  );
}

function NuevaOportunidad({ config, embudoId, miembros, inicial, onClose, onCreada, onAbrir }: {
  config: Config; embudoId: string; miembros: Miembro[]; inicial?: Record<string, string> | null;
  onClose: () => void; onCreada: (id: string) => void; onAbrir: (id: string) => void;
}) {
  const { getToken } = useAuth();
  const etapas = config.embudos.find((e) => e.id === embudoId)?.etapas || [];
  const [v, setV] = useState<any>(() => ({ origen: "telefono", etapa_id: etapas[0]?.id, campos: {}, ...(inicial || {}) }));
  const [guardando, setGuardando] = useState(false);
  // Ya existe con ese correo, teléfono o conversación: se avisa mientras se escribe.
  const [dup, setDup] = useState<Duplicados | null>(null);
  useEffect(() => {
    const p = new URLSearchParams();
    if (String(v.email || "").includes("@")) p.set("email", v.email);
    if (String(v.telefono || "").replace(/\D/g, "").length >= 9) p.set("telefono", v.telefono);
    if (v.instagram_igsid) p.set("igsid", v.instagram_igsid);
    if (![...p.keys()].length) { setDup(null); return; }
    const tm = window.setTimeout(() => {
      apiFetch(`/api/crm/duplicados?${p}`, { getToken }).then((r) => setDup(r?.data || null)).catch(() => {});
    }, 400);
    return () => window.clearTimeout(tm);
  }, [v.email, v.telefono, v.instagram_igsid, getToken]);
  const hayDup = !!dup && (dup.oportunidades.length > 0 || dup.clientes.length > 0);
  const crear = async (forzar = false) => {
    if (!String(v.nombre || "").trim()) { aviso.error(t("Escribe el nombre de la persona o empresa")); return; }
    setGuardando(true);
    const cuerpo = { ...v, forzar };
    if (!cuerpo.responsable_user_id) delete cuerpo.responsable_user_id;
    const r = await apiFetch("/api/crm/oportunidades", { method: "POST", getToken, body: JSON.stringify(cuerpo) });
    setGuardando(false);
    if (r?.duplicados) { setDup(r.duplicados); aviso.error(t(r.error)); return; }
    if (r?.success === false || !r?.data) { aviso.error(r?.error ? errorApi(r.error) : t("No se pudo crear")); return; }
    aviso.ok(t("Oportunidad creada"));
    onCreada(r.data.id);
  };
  return (
    <Capa onClose={onClose}>
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <h2 className="text-base font-extrabold text-slate-900">{t("Añadir oportunidad")}</h2>
        <button onClick={onClose} aria-label={t("Cerrar")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        <label className="block"><span className={etiqueta}>{t("Etapa")}</span>
          <select id="crm-nueva-etapa" value={v.etapa_id || ""} onChange={(e) => setV((p: any) => ({ ...p, etapa_id: e.target.value }))} className={campo}>
            {etapas.filter((e) => e.tipo === "abierta").map((e) => <option key={e.id} value={e.id}>{t(e.nombre)}</option>)}
          </select></label>
        <CamposDatos v={v} set={(k, val) => setV((p: any) => ({ ...p, [k]: val }))} miembros={miembros} />
        {v.instagram_igsid && (
          <p className="flex items-center gap-1.5 rounded-lg bg-pink-50 px-3 py-2 text-xs text-pink-700"><Instagram size={13} />{" "}{t("Queda enlazada con su conversación de Instagram.")}</p>
        )}
        {hayDup && dup && (
          <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <p className="flex items-center gap-1.5 font-bold"><AlertTriangle size={13} />{" "}{t("Puede que ya exista")}</p>
            {dup.oportunidades.map((d) => (
              <button key={d.id} type="button" onClick={() => onAbrir(d.id)} className="flex w-full items-center gap-2 rounded-lg bg-white/70 px-2 py-1.5 text-left hover:bg-white">
                <HeartHandshake size={12} className="shrink-0" /><span className="min-w-0 flex-1 truncate font-semibold">{d.nombre}</span>
                <span className="shrink-0">{d.etapa ? `${t(d.etapa)} · ` : ""}{nombreEstado(d.estado)}</span>
              </button>
            ))}
            {dup.clientes.map((d) => (
              <Link key={d.id} to={`/dashboard/clientes/${d.id}`} className="flex items-center gap-2 rounded-lg bg-white/70 px-2 py-1.5 hover:bg-white">
                <UserCheck size={12} className="shrink-0" /><span className="min-w-0 flex-1 truncate font-semibold">{d.nombre}</span>
                <span className="shrink-0">{t("Ya es cliente")}</span>
              </Link>
            ))}
          </div>
        )}
        {config.campos.length > 0 && (
          <details className="rounded-xl border border-slate-200 p-3">
            <summary className="cursor-pointer text-sm font-semibold text-slate-700">{t("Cuestionario (")}{config.campos.length}{" "}{t("preguntas)")}</summary>
            <div className="mt-3"><Cuestionario campos={config.campos} valores={v.campos} set={(id, val) => setV((p: any) => ({ ...p, campos: { ...p.campos, [id]: val } }))} /></div>
          </details>
        )}
      </div>
      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
        <button onClick={onClose} className={botonSec}>{t("Cancelar")}</button>
        <button onClick={() => void crear(hayDup)} disabled={guardando} className={botonPri}>{guardando && <Loader2 size={14} className="animate-spin" />}{" "}{hayDup ? t("Crear igualmente") : t("Crear")}</button>
      </div>
    </Capa>
  );
}

function FichaOportunidad({ id, config, editable, miembros, onClose, onCambio, onPerder }: {
  id: string; config: Config; editable: boolean; miembros: Miembro[]; onClose: () => void; onCambio: () => void;
  onPerder: (o: Oportunidad, etapaId?: string, estado?: Estado) => void;
}) {
  const { getToken } = useAuth();
  const [o, setO] = useState<Oportunidad | null>(null);
  const [v, setV] = useState<any>({});
  const [guardando, setGuardando] = useState(false);
  const [tipo, setTipo] = useState("llamada");
  const [nota, setNota] = useState("");
  const [siguiente, setSiguiente] = useState<number | null>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/crm/oportunidades/${id}`, { getToken });
    if (r?.success === false || !r?.data) { aviso.error(r?.error || t("No se pudo abrir")); onClose(); return; }
    const datos = { ...r.data, valor_estimado: valorEditable(r.data.valor_estimado), campos: r.data.campos || {} };
    setO(datos); setV(datos);
  }, [getToken, id, onClose]);
  useEffect(() => { void cargar(); }, [cargar]);

  const etapas = config.embudos.find((e) => e.id === o?.embudo_id)?.etapas || config.embudos[0]?.etapas || [];
  const CLAVES = ["nombre", "telefono", "email", "origen", "area", "asunto", "valor_estimado", "responsable_user_id", "proxima_accion", "proxima_accion_at"];
  const etiquetasDe = (x: any) => (Array.isArray(x) ? x : String(x || "").split(",")).map((t: string) => String(t).trim()).filter(Boolean).join(",");
  const cambiado = !!o && (CLAVES.some((k) => String(v[k] ?? "") !== String((o as any)[k] ?? ""))
    || etiquetasDe(v.etiquetas) !== etiquetasDe(o.etiquetas)
    || JSON.stringify(v.campos || {}) !== JSON.stringify(o.campos || {}));

  const enviar = async (cuerpo: any, mensaje = t("Guardado")) => {
    setGuardando(true);
    const r = await apiFetch(`/api/crm/oportunidades/${id}`, { method: "PUT", getToken, body: JSON.stringify(cuerpo) });
    setGuardando(false);
    if (r?.conflicto) {
      const recargar = await confirmar({
        titulo: t("Otra persona ha cambiado esta oportunidad"),
        mensaje: r.quien ? t("{quien} la ha modificado mientras la editabas. Si la recargas verás sus cambios, pero perderás los tuyos sin guardar.", { quien: r.quien })
          : t("Alguien la ha modificado mientras la editabas. Si la recargas verás sus cambios, pero perderás los tuyos sin guardar."),
        confirmar: t("Recargar"), cancelar: t("Seguir editando"),
      });
      if (recargar) { await cargar(); onCambio(); }
      return false;
    }
    if (r?.success === false) { aviso.error(errorApi(r.error)); return false; }
    aviso.ok(mensaje); await cargar(); onCambio();
    return true;
  };
  const guardar = () => {
    const cuerpo: any = {};
    for (const k of CLAVES) cuerpo[k] = v[k];
    cuerpo.etiquetas = v.etiquetas; cuerpo.campos = v.campos;
    if (!cuerpo.responsable_user_id) delete cuerpo.responsable_user_id;
    cuerpo.version = o?.updated_at;
    return enviar(cuerpo);
  };
  const cambiarEtapa = (etapaId: string) => {
    const destino = etapas.find((e) => e.id === etapaId);
    if (!o || !destino) return;
    if (destino.tipo === "perdida") onPerder(o, etapaId);
    else void enviar({ etapa_id: etapaId }, t("Movida a «{etapa}»", { etapa: destino.nombre }));
  };
  const cambiarEstado = (est: Estado) => {
    if (!o) return;
    if (est === "perdida" || est === "abandonada") onPerder(o, undefined, est);
    else void enviar({ estado: est }, t("Estado cambiado"));
  };
  const convertir = async () => {
    if (!o || !(await confirmar({ titulo: t("¿Dar de alta a «{nombre}» como cliente?", { nombre: o.nombre }), mensaje: t("Se crea su ficha de cliente y la oportunidad queda ganada."), confirmar: t("Sí, es cliente") }))) return;
    const r = await apiFetch(`/api/crm/oportunidades/${id}/convertir`, { method: "POST", getToken, body: "{}" });
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(r.data?.enlazado ? t("«{nombre}» enlazada con su ficha de cliente, que ya existía", { nombre: o.nombre }) : t("«{nombre}» ya es cliente", { nombre: o.nombre }));
    await cargar(); onCambio();
  };
  const borrar = async () => {
    if (!o || !(await confirmar({ titulo: t("¿Eliminar la oportunidad «{nombre}»?", { nombre: o.nombre }), mensaje: t("Se borra con todo su historial. Si no salió adelante, mejor márcala como perdida o abandonada."), confirmar: t("Eliminar"), peligro: true }))) return;
    const r = await apiFetch(`/api/crm/oportunidades/${id}`, { method: "DELETE", getToken });
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(t("Oportunidad eliminada")); onCambio(); onClose();
  };
  const anadir = async () => {
    if (!nota.trim()) return;
    const r = await apiFetch(`/api/crm/oportunidades/${id}/actividades`, { method: "POST", getToken, body: JSON.stringify({ tipo, texto: nota }) });
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    if (siguiente && o?.estado === "abierta") {
      // A las 10:00 del día elegido (hora del navegador).
      const d = new Date(); d.setDate(d.getDate() + siguiente); d.setHours(10, 0, 0, 0);
      const s = await apiFetch(`/api/crm/oportunidades/${id}`, { method: "PUT", getToken,
        body: JSON.stringify({ ...(o.proxima_accion ? {} : { proxima_accion: t("Seguimiento") }), proxima_accion_at: d.toISOString() }) });
      if (s?.success === false) aviso.error(s.error);
    }
    setNota(""); setSiguiente(null); await cargar(); onCambio();
  };

  return (
    <Capa onClose={onClose} lateral>
      <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div className="min-w-0 space-y-2">
          <h2 className="truncate text-base font-extrabold text-slate-900">{o?.nombre || "…"}</h2>
          {o && (
            <div className="flex flex-wrap items-center gap-2">
              <select id="crm-etapa" value={o.etapa_id || ""} disabled={!editable || guardando} onChange={(e) => cambiarEtapa(e.target.value)} aria-label={t("Etapa")}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700">
                {etapas.map((e) => <option key={e.id} value={e.id}>{t(e.nombre)}</option>)}
              </select>
              <select id="crm-estado" value={o.estado} disabled={!editable || guardando} onChange={(e) => cambiarEstado(e.target.value as Estado)} aria-label={t("Estado")}
                className={`rounded-lg border-0 px-2.5 py-1.5 text-xs font-bold ${ESTILO_ESTADO[o.estado]}`}>
                {(["abierta", "ganada", "perdida", "abandonada"] as Estado[]).map((s) => <option key={s} value={s}>{nombreEstado(s)}</option>)}
              </select>
              {o.cliente_id && <Link to={`/dashboard/clientes/${o.cliente_id}`} className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:underline"><ExternalLink size={12} />{" "}{o.cliente_nombre ? t("Cliente: {nombre}", { nombre: o.cliente_nombre }) : t("Ficha del cliente")}</Link>}
            </div>
          )}
          {o && (o.telefono || o.email || o.instagram_igsid || (editable && o.estado === "abierta")) && (
            <div className="flex flex-wrap gap-1.5">
              {o.telefono && <a href={`tel:${o.telefono.replace(/\s/g, "")}`} className={botonSec}><Phone size={13} />{" "}{t("Llamar")}</a>}
              {enlaceWhatsApp(o.telefono) && <a href={enlaceWhatsApp(o.telefono)!} target="_blank" rel="noreferrer" className={botonSec}><MessageCircle size={13} />{" "}{t("WhatsApp")}</a>}
              {o.email && <a href={`mailto:${o.email}`} className={botonSec}><Mail size={13} />{" "}{t("Correo")}</a>}
              {o.instagram_igsid && (
                <Link to={`/dashboard/whatsapp?canal=instagram&ig=${encodeURIComponent(o.instagram_igsid)}`} className={botonSec}>
                  <Instagram size={13} />{" "}{o.instagram?.username ? `@${o.instagram.username}` : t("Conversación de Instagram")}</Link>
              )}
              {editable && o.estado === "abierta" && (
                <Link to={`/dashboard/agenda?nuevo=1&titulo=${encodeURIComponent(t("Reunión con {nombre}", { nombre: o.nombre }))}${o.email ? `&invitado=${encodeURIComponent(o.email)}` : ""}`} className={botonSec}>
                  <CalendarClock size={13} />{" "}{t("Agendar reunión")}</Link>
              )}
            </div>
          )}
        </div>
        <button onClick={onClose} aria-label={t("Cerrar")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
      </div>

      {!o ? (
        <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{" "}{t("Cargando…")}</div>
      ) : (
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {(o.estado === "perdida" || o.estado === "abandonada") && o.motivo_perdida && (
            <p className="peligro flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"><XCircle size={16} className="mt-0.5 shrink-0" /> {o.estado === "perdida" ? t("Perdida") : t("Abandonada")}: {o.motivo_perdida}</p>
          )}
          <fieldset disabled={!editable}>
            <CamposDatos v={v} set={(k, val) => setV((p: any) => ({ ...p, [k]: val }))} miembros={miembros} />
          </fieldset>
          {config.campos.length > 0 && (
            <section className="space-y-3 rounded-xl border border-slate-200 p-4">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("Cuestionario")}</h3>
              <Cuestionario campos={config.campos} valores={v.campos || {}} disabled={!editable} set={(cid, val) => setV((p: any) => ({ ...p, campos: { ...p.campos, [cid]: val } }))} />
            </section>
          )}
          {editable && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void guardar()} disabled={!cambiado || guardando} className={botonPri}>
                {guardando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{" "}{t("Guardar")}</button>
              {!o.cliente_id && (
                <button onClick={() => void convertir()} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-100"><UserCheck size={14} />{" "}{t("Convertir en cliente")}</button>
              )}
              <button onClick={() => void borrar()} className="peligro ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50"><Trash2 size={14} />{" "}{t("Eliminar")}</button>
            </div>
          )}

          <section className="space-y-3 border-t border-slate-200 pt-4">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("Historial")}</h3>
            {editable && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap gap-1">
                  {["llamada", "nota", "correo", "whatsapp", "reunion"].map((tp) => {
                    const T = TIPOS_ACTIVIDAD[tp];
                    return (
                      <button key={tp} onClick={() => setTipo(tp)} aria-pressed={tipo === tp}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${tipo === tp ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" : "text-slate-500 hover:text-slate-700"}`}>
                        <T.Icon size={12} /> {t(T.label)}
                      </button>
                    );
                  })}
                </div>
                <textarea id="crm-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} placeholder={t("¿Qué se ha hablado?")} className={campo} />
                <div className="flex flex-wrap items-center gap-1.5">
                  <button onClick={() => void anadir()} disabled={!nota.trim()} className={botonSec}>{t("Añadir al historial")}</button>
                  {o.estado === "abierta" && (
                    <>
                      <span className="ml-1 text-[11px] text-slate-500">{t("Siguiente seguimiento:")}</span>
                      {[[1, t("mañana")], [3, t("en 3 días")], [7, t("en una semana")]].map(([d, l]) => (
                        <button key={d} type="button" onClick={() => setSiguiente((x) => (x === d ? null : (d as number)))} aria-pressed={siguiente === d}
                          className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${siguiente === d ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{l}</button>
                      ))}
                    </>
                  )}
                </div>
              </div>
            )}
            <ol className="space-y-3">
              {(o.actividades || []).map((a) => {
                const T = TIPOS_ACTIVIDAD[a.tipo] || TIPOS_ACTIVIDAD.nota;
                return (
                  <li key={a.id} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100"><T.Icon size={13} className="text-slate-500" /></span>
                    <div className="min-w-0">
                      <p className="whitespace-pre-wrap text-sm text-slate-700">{a.tipo === "etapa" || (a.user_name === "Dominica" || a.user_name === "Vantia") ? traducirHistorial(a.texto) : a.texto}</p>
                      <p className="text-[11px] text-slate-400">{t(T.label)} · {a.user_name || "—"} · {fechaCorta(a.created_at)}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      )}
    </Capa>
  );
}

function MotivoPerdida({ o, etapaId, estado, onClose, onHecho }: { o: Oportunidad; etapaId?: string; estado?: Estado; onClose: () => void; onHecho: () => void }) {
  const { getToken } = useAuth();
  const [motivo, setMotivo] = useState("");
  const [guardando, setGuardando] = useState(false);
  const abandono = estado === "abandonada";
  const RAPIDOS = abandono
    ? ["No contesta", "Dejó de responder tras la reunión", "Datos de contacto erróneos"]
    : ["Le parece caro", "Se va con otro despacho", "No tiene caso", "Lo resuelve por su cuenta", "No interesado"];
  const guardar = async () => {
    if (!motivo.trim()) return;
    setGuardando(true);
    const cuerpo: any = { motivo_perdida: motivo };
    if (etapaId) cuerpo.etapa_id = etapaId; else cuerpo.estado = estado || "perdida";
    const r = await apiFetch(`/api/crm/oportunidades/${o.id}`, { method: "PUT", getToken, body: JSON.stringify(cuerpo) });
    setGuardando(false);
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(abandono ? t("«{nombre}» marcada como abandonada", { nombre: o.nombre }) : t("«{nombre}» marcada como perdida", { nombre: o.nombre }));
    onHecho();
  };
  return (
    <Capa onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50"><AlertTriangle size={18} className="text-rose-600" /></span>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">{abandono ? t("¿Por qué se abandona") : t("¿Por qué se ha perdido")} «{o.nombre}»?</h2>
            <p className="text-xs text-slate-500">{t("El motivo sirve para ver después por qué no salen adelante.")}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {RAPIDOS.map((m) => (
            <button key={m} onClick={() => setMotivo(t(m))} className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${motivo === t(m) ? "border-red-200 bg-red-50 text-red-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{t(m)}</button>
          ))}
        </div>
        <textarea id="crm-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder={t("Otro motivo…")} className={campo} />
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className={botonSec}>{t("Cancelar")}</button>
          <button onClick={() => void guardar()} disabled={!motivo.trim() || guardando} className={botonPri}>{guardando && <Loader2 size={14} className="animate-spin" />}{" "}{t("Confirmar")}</button>
        </div>
      </div>
    </Capa>
  );
}

// ── Configuración: embudos, etapas con reglas y cuestionario ────────────────
function ConfiguracionCrm({ config, embudoId, setEmbudoId, onGuardado }: { config: Config; embudoId: string; setEmbudoId: (id: string) => void; onGuardado: () => void }) {
  const { getToken } = useAuth();
  const embudo = config.embudos.find((e) => e.id === embudoId) || config.embudos[0];
  const [nombre, setNombre] = useState(embudo?.nombre || "");
  const [etapas, setEtapas] = useState<any[]>(() => (embudo?.etapas || []).map((e) => ({ ...e })));
  const [campos, setCampos] = useState<any[]>(() => config.campos.map((c) => ({ ...c, opcionesTexto: c.opciones.join("\n") })));
  const [guardando, setGuardando] = useState<"" | "embudo" | "campos">("");
  useEffect(() => { setNombre(embudo?.nombre || ""); setEtapas((embudo?.etapas || []).map((e) => ({ ...e }))); }, [embudo]);
  useEffect(() => { setCampos(config.campos.map((c) => ({ ...c, opcionesTexto: c.opciones.join("\n") }))); }, [config.campos]);

  const setEtapa = (i: number, k: string, val: any) => setEtapas((p) => p.map((e, j) => (j === i ? { ...e, [k]: val } : e)));
  const moverEtapa = (i: number, d: number) => setEtapas((p) => { const n = [...p]; const j = i + d; if (j < 0 || j >= n.length) return p; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const guardarEmbudo = async () => {
    setGuardando("embudo");
    const r = await apiFetch(`/api/crm/embudos/${embudo.id}`, { method: "PUT", getToken, body: JSON.stringify({ nombre, etapas }) });
    setGuardando("");
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(t("Embudo guardado")); onGuardado();
  };
  const nuevoEmbudo = async () => {
    const r = await apiFetch("/api/crm/embudos", { method: "POST", getToken, body: JSON.stringify({ nombre: `Embudo ${config.embudos.length + 1}` }) });
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(t("Embudo creado: ponle nombre y sus etapas")); setEmbudoId(r.data.id); onGuardado();
  };
  const borrarEmbudo = async () => {
    if (!(await confirmar({ titulo: t("¿Eliminar el embudo «{nombre}»?", { nombre: embudo.nombre }), mensaje: t("Solo se puede si no tiene oportunidades. Se borran también sus etapas."), confirmar: t("Eliminar"), peligro: true }))) return;
    const r = await apiFetch(`/api/crm/embudos/${embudo.id}`, { method: "DELETE", getToken });
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(t("Embudo eliminado")); setEmbudoId(config.embudos.find((e) => e.id !== embudo.id)?.id || ""); onGuardado();
  };
  const guardarCampos = async () => {
    setGuardando("campos");
    const lista = campos.map((c) => ({ id: c.id, nombre: c.nombre, tipo: c.tipo, opciones: String(c.opcionesTexto || "").split("\n").map((s: string) => s.trim()).filter(Boolean) }));
    const r = await apiFetch("/api/crm/campos", { method: "PUT", getToken, body: JSON.stringify({ campos: lista }) });
    setGuardando("");
    if (r?.success === false) { aviso.error(errorApi(r.error)); return; }
    aviso.ok(t("Cuestionario guardado")); onGuardado();
  };

  if (!embudo) return null;
  const mini = "rounded-md border border-slate-200 bg-white px-2 py-1 text-xs";
  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
        <div className="flex flex-wrap items-end gap-3">
          <label className="w-full min-w-0 sm:w-auto"><span className={etiqueta}>{t("Embudo")}</span>
            <select id="crm-cfg-embudo" value={embudo.id} onChange={(e) => setEmbudoId(e.target.value)} className={`${campo} min-w-0 sm:min-w-[200px]`}>
              {config.embudos.map((e) => <option key={e.id} value={e.id}>{t(e.nombre)}</option>)}
            </select></label>
          <label className="min-w-0 basis-[13rem] flex-1"><span className={etiqueta}>{t("Nombre")}</span>
            <input id="crm-cfg-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className={campo} /></label>
          <button onClick={() => void nuevoEmbudo()} className={botonSec}><Plus size={14} />{" "}{t("Nuevo embudo")}</button>
          {config.embudos.length > 1 && (
            <button onClick={() => void borrarEmbudo()} className={`${botonSec} peligro text-red-600`}><Trash2 size={14} />{" "}{t("Eliminar embudo")}</button>
          )}
        </div>
        <p className="text-xs text-slate-500">{t("Cada etapa puede tener reglas:")}{" "}<b>{t("avisar al propietario")}</b>{" "}{t("cuando una oportunidad entra, poner una")}{" "}<b>{t("próxima acción")}</b>{" "}{t("automática y, si sigue sin moverse unas horas,")}{" "}<b>{t("pasarla a otra etapa")}</b>{" "}{t("(por ejemplo, «No respondió» → «No respondió (48h)»). Las de tipo Ganada o Perdida cambian el estado.")}</p>
        <div className="space-y-2">
          {etapas.map((e, i) => (
            <div key={e.id || i} className="grid min-w-0 grid-cols-2 gap-2 rounded-xl border border-slate-200 p-3 lg:grid-cols-[auto_minmax(0,1.4fr)_minmax(0,11rem)_minmax(0,10rem)_auto]">
              <div className="flex items-center gap-1 lg:col-span-1">
                <button onClick={() => moverEtapa(i, -1)} disabled={i === 0} aria-label={t("Subir")} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={14} /></button>
                <button onClick={() => moverEtapa(i, 1)} disabled={i === etapas.length - 1} aria-label={t("Bajar")} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={14} /></button>
                <span className="w-5 text-center text-xs font-bold text-slate-400">{i + 1}</span>
              </div>
              <input id={`crm-etapa-${i}`} value={e.nombre} onChange={(ev) => setEtapa(i, "nombre", ev.target.value)} aria-label={t("Nombre de la etapa")} className={`${campo} col-span-2 min-w-0 lg:col-span-1`} />
              <select value={e.tipo} onChange={(ev) => setEtapa(i, "tipo", ev.target.value)} aria-label={t("Tipo")} className={`${campo} min-w-0`}>
                <option value="abierta">{t("En curso")}</option><option value="ganada">{t("Ganada")}</option><option value="perdida">{t("Perdida")}</option>
              </select>
              <select value={e.color || "slate"} onChange={(ev) => setEtapa(i, "color", ev.target.value)} aria-label={t("Color")} className={`${campo} min-w-0`}>
                {Object.keys(COLORES).map((c) => <option key={c} value={c}>{t(NOMBRE_COLOR[c] || c)}</option>)}
              </select>
              <div className="col-start-2 row-start-1 flex items-center justify-end lg:col-start-auto lg:row-start-auto">
                <button onClick={() => setEtapas((p) => p.filter((_, j) => j !== i))} aria-label={t("Quitar etapa")} className="peligro rounded p-1.5 text-red-500 hover:bg-red-50"><Trash2 size={14} /></button>
              </div>
              <div className="col-span-2 flex min-w-0 flex-wrap items-center gap-2 text-xs text-slate-600 lg:col-span-5">
                <Zap size={13} className="text-amber-500" />
                <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={!!e.aviso_responsable} onChange={(ev) => setEtapa(i, "aviso_responsable", ev.target.checked)} className="accent-red-600" /><Bell size={12} />{" "}{t("Avisar al propietario")}</label>
                <span className="text-slate-300">·</span>
                <span>{t("Próxima acción")}</span>
                <input value={e.accion_texto || ""} onChange={(ev) => setEtapa(i, "accion_texto", ev.target.value)} placeholder={t("ninguna")} className={`${mini} w-52 max-w-full`} aria-label={t("Próxima acción automática")} />
                <span>{t("en")}</span>
                <input type="number" min={0} value={e.accion_horas ?? ""} onChange={(ev) => setEtapa(i, "accion_horas", ev.target.value === "" ? null : Number(ev.target.value))} className={`${mini} w-16`} aria-label={t("Horas para la próxima acción")} />
                <span>h</span>
                <span className="text-slate-300">·</span>
                <span>{t("Si sigue")}</span>
                <input type="number" min={1} value={e.mover_horas ?? ""} onChange={(ev) => setEtapa(i, "mover_horas", ev.target.value === "" ? null : Number(ev.target.value))} className={`${mini} w-16`} aria-label={t("Horas sin moverse")} />
                <span>{t("h, pasar a")}</span>
                <select value={e.mover_a_etapa_id || ""} onChange={(ev) => setEtapa(i, "mover_a_etapa_id", ev.target.value || null)} className={`${mini} max-w-full`} aria-label={t("Etapa destino")}>
                  <option value="">—</option>
                  {etapas.filter((x) => x !== e && x.id).map((x) => <option key={x.id} value={x.id}>{t(x.nombre)}</option>)}
                </select>
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setEtapas((p) => [...p, { id: `nueva-${Date.now()}`, nombre: "Nueva etapa", tipo: "abierta", color: "slate" }])} className={botonSec}><Plus size={14} />{" "}{t("Añadir etapa")}</button>
          <button onClick={() => void guardarEmbudo()} disabled={guardando === "embudo"} className={`${botonPri} ml-auto`}>{guardando === "embudo" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{" "}{t("Guardar embudo")}</button>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-3 sm:p-5">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900"><Settings2 size={15} />{" "}{t("Cuestionario de captación")}</h2>
          <p className="mt-1 text-xs text-slate-500">{t("Las preguntas que se rellenan en cada oportunidad. Para las de opción única, una opción por línea.")}</p>
        </div>
        {campos.map((c, i) => (
          <div key={c.id || i} className="grid gap-2 rounded-xl border border-slate-200 p-3 min-w-0 sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <input value={c.nombre} onChange={(ev) => setCampos((p) => p.map((x, j) => (j === i ? { ...x, nombre: ev.target.value } : x)))} aria-label={t("Pregunta")} className={campo} />
            <select value={c.tipo} onChange={(ev) => setCampos((p) => p.map((x, j) => (j === i ? { ...x, tipo: ev.target.value } : x)))} aria-label={t("Tipo de respuesta")} className={campo}>
              <option value="opcion">{t("Opción única")}</option><option value="texto">{t("Texto")}</option><option value="fecha">{t("Fecha")}</option><option value="numero">{t("Número")}</option>
            </select>
            <button onClick={() => setCampos((p) => p.filter((_, j) => j !== i))} aria-label={t("Quitar pregunta")} className="peligro rounded p-1.5 text-red-500 hover:bg-red-50"><Trash2 size={14} /></button>
            {c.tipo === "opcion" && (
              <textarea value={c.opcionesTexto} onChange={(ev) => setCampos((p) => p.map((x, j) => (j === i ? { ...x, opcionesTexto: ev.target.value } : x)))}
                rows={Math.max(2, String(c.opcionesTexto || "").split("\n").length)} aria-label={t("Opciones")} className={`${campo} sm:col-span-3`} />
            )}
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setCampos((p) => [...p, { nombre: "Nueva pregunta", tipo: "opcion", opcionesTexto: "Sí\nNo" }])} className={botonSec}><Tag size={14} />{" "}{t("Añadir pregunta")}</button>
          <button onClick={() => void guardarCampos()} disabled={guardando === "campos"} className={`${botonPri} ml-auto`}>{guardando === "campos" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{" "}{t("Guardar cuestionario")}</button>
        </div>
      </section>
    </div>
  );
}

/**
 * Contenedor con desplazamiento horizontal y flechas a los lados cuando hay
 * más contenido del que cabe (tablero con muchas etapas en pantallas medianas).
 * En pantallas táctiles se desliza con el dedo; las flechas solo desde md.
 */
function Desplazable({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [lados, setLados] = useState({ izq: false, der: false });
  const medir = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setLados({ izq: el.scrollLeft > 4, der: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, [medir]);
  const mover = (d: number) => ref.current?.scrollBy({ left: d * Math.max(260, (ref.current?.clientWidth || 600) * 0.8), behavior: "smooth" });
  const flecha = "absolute top-3 z-10 hidden h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-600 shadow-md hover:text-slate-900 md:flex";
  return (
    <div className="relative">
      <div ref={ref} onScroll={medir} className="overflow-x-auto pb-3">{children}</div>
      {lados.izq && <button type="button" onClick={() => mover(-1)} aria-label={t("Ver etapas anteriores")} className={`${flecha} -left-3`}><ChevronLeft size={18} /></button>}
      {lados.der && <button type="button" onClick={() => mover(1)} aria-label={t("Ver más etapas")} className={`${flecha} -right-3`}><ChevronRight size={18} /></button>}
    </div>
  );
}
