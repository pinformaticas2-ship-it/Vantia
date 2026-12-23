import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  Archive, ArrowDown, ArrowLeft, ArrowUp, Check, Copy, ListChecks, Loader2, Plus, Route, Search, Sparkles, Tags, Trash2, Wand2, X,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { TIPOS } from "../ExpedienteModal";
import { tiposParaElegir, useTiposExpediente } from "../../lib/tiposExpediente";

// ── Rutas de tramitación (16/12/2026) ───────────────────────────────────────
// Cada procedimiento tiene sus etapas: un juicio ordinario no pasa por las
// mismas fases que una provisión de medidas de apoyo o un despido. Aquí se
// elige la ruta de un expediente (ElegirRutaModal) y el despacho edita sus
// rutas (RutasConfigModal). Las rutas de serie vienen en español y se
// muestran traducidas con t(); al editar se conserva el texto original si no
// se ha cambiado, para no romper las etapas de los expedientes que la siguen.

export interface TareaRuta { id?: string; titulo: string; tipo_tarea: string; dias: number | null; habiles: boolean; prioridad: string }
export interface EtapaRuta { nombre: string; tareas: TareaRuta[] }
export interface Ruta {
  id: string; clave: string | null; nombre: string; descripcion: string; tipo: string | null; palabras: string[];
  etapas: EtapaRuta[]; al_abrir: TareaRuta[]; archivada: boolean; updated_at: string; expedientes?: number;
}

export const TIPOS_TAREA = [
  { v: "otro", l: "Tarea" }, { v: "plazo_procesal", l: "Plazo Procesal" }, { v: "escrito", l: "Escrito" },
  { v: "gestion", l: "Gestión@@tarea" }, { v: "reunion", l: "Reunión" }, { v: "vista_juicio", l: "Vista / Juicio" },
  { v: "llamada", l: "Llamada" }, { v: "diligencia", l: "Diligencia" }, { v: "pago", l: "Pago / Factura" },
];

const nTareas = (r: Ruta) => (r.al_abrir?.length || 0) + (r.etapas || []).reduce((s, e) => s + (e.tareas?.length || 0), 0);
const areaDe = (r: Ruta) => (r.tipo && TIPOS[r.tipo] ? t(TIPOS[r.tipo].label) : t("Cualquier tipo"));

function Marco({ titulo, subtitulo, onClose, children, pie, ancho = "max-w-4xl", etiqueta }: {
  titulo: string; subtitulo?: string; onClose: () => void; children: React.ReactNode; pie?: React.ReactNode; ancho?: string; etiqueta: string;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return createPortal(
    // En móvil ocupa toda la pantalla; desde sm es un diálogo centrado.
    <div className="fixed inset-0 z-[160] flex items-stretch sm:items-center justify-center bg-slate-900/50 sm:p-3" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={etiqueta}
        className={`w-full ${ancho} h-full sm:h-auto sm:max-h-[92vh] flex flex-col bg-white sm:rounded-2xl sm:border border-slate-200 shadow-2xl min-w-0`}
        onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 sm:px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={etiqueta} className="text-base font-bold text-slate-900 flex items-center gap-2"><Route size={16} className="text-red-600 shrink-0" /><span className="truncate">{titulo}</span></h2>
            {subtitulo && <p className="text-xs text-slate-500 mt-0.5">{subtitulo}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t("Cerrar")} className="h-8 w-8 shrink-0 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-50 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="flex-1 min-h-0 overflow-auto">{children}</div>
        {pie && <div className="border-t border-slate-100 px-4 sm:px-5 py-3 flex flex-wrap items-center justify-end gap-2">{pie}</div>}
      </div>
    </div>,
    document.body,
  );
}

function useRutas(expedienteId?: string) {
  const { getToken } = useAuth();
  const [datos, setDatos] = useState<{ rutas: Ruta[]; sugeridas: string[]; puedeEditar: boolean } | null>(null);
  const cargar = useCallback(async () => {
    const q = expedienteId ? `?expediente=${encodeURIComponent(expedienteId)}` : "";
    const r = await apiFetch(`/api/expedientes/rutas${q}`, { getToken }).catch(() => null);
    setDatos(r?.data ? { rutas: r.data.rutas || [], sugeridas: r.data.sugeridas || [], puedeEditar: Boolean(r.data.puedeEditar) } : { rutas: [], sugeridas: [], puedeEditar: false });
  }, [getToken, expedienteId]);
  useEffect(() => { void cargar(); }, [cargar]);
  return { datos, cargar };
}

/** Lista de etapas numeradas de una ruta (vista previa). */
function PasosRuta({ ruta, marcada }: { ruta: Ruta; marcada?: string | null }) {
  return (
    <ol className="space-y-1">
      {ruta.al_abrir?.length > 0 && (
        <li className="flex items-start gap-2 text-xs text-slate-500"><Sparkles size={12} className="mt-0.5 shrink-0 text-amber-500" />
          <span>{t("Al abrir")}: {ruta.al_abrir.map((x) => t(x.titulo)).join(" · ")}</span></li>
      )}
      {ruta.etapas.map((e, i) => (
        <li key={e.nombre} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${marcada && marcada.toLowerCase() === e.nombre.toLowerCase() ? "bg-red-50 ring-1 ring-red-200" : ""}`}>
          <span className="mt-0.5 h-5 w-5 shrink-0 rounded-full bg-slate-100 text-[10px] font-bold text-slate-500 flex items-center justify-center">{i + 1}</span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-800 break-words">{t(e.nombre)}</p>
            {e.tareas.length > 0 && <p className="text-[11px] text-slate-500 break-words">{e.tareas.map((x) => t(x.titulo)).join(" · ")}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

// ── Elegir la ruta de un expediente ─────────────────────────────────────────
export function ElegirRutaModal({ expediente, onClose, onHecho }: { expediente: any; onClose: () => void; onHecho: () => void }) {
  const { getToken } = useAuth();
  const { datos } = useRutas(expediente.id);
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string | null>(expediente.ruta_id || null);
  const [etapa, setEtapa] = useState<string>("");
  const [iniciales, setIniciales] = useState(!expediente.ruta_id);
  const [guardando, setGuardando] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false); // móvil: lista ↔ detalle

  const rutas = datos?.rutas || [];
  const elegida = rutas.find((r) => r.id === sel) || null;
  // Sin ruta: se deja marcada la más recomendada para ver ya sus etapas.
  useEffect(() => { if (!sel && datos?.sugeridas?.[0]) setSel(datos.sugeridas[0]); }, [datos]); // eslint-disable-line react-hooks/exhaustive-deps
  // Al elegir una ruta: la etapa actual si existe en ella, si no la primera.
  useEffect(() => {
    if (!elegida) return;
    const actual = String(expediente.etapa || "").toLowerCase();
    setEtapa(elegida.etapas.find((e) => e.nombre.toLowerCase() === actual)?.nombre || elegida.etapas[0]?.nombre || "");
  }, [elegida, expediente.etapa]);

  const filtro = busca.trim().toLowerCase();
  const coincide = (r: Ruta) => !filtro || `${r.nombre} ${t(r.nombre)} ${r.descripcion} ${t(r.descripcion)} ${(r.palabras || []).join(" ")}`.toLowerCase().includes(filtro);
  const sugeridas = (datos?.sugeridas || []).map((id) => rutas.find((r) => r.id === id)).filter((r): r is Ruta => Boolean(r) && coincide(r!));
  const grupos = useMemo(() => {
    const g = new Map<string, Ruta[]>();
    for (const r of rutas) if (coincide(r)) { const k = areaDe(r); g.set(k, [...(g.get(k) || []), r]); }
    return [...g.entries()];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutas, filtro]);

  const aplicar = async (rutaId: string | null) => {
    setGuardando(true);
    try {
      const body = rutaId ? { ruta_id: rutaId, etapa: etapa || null, tareas_iniciales: iniciales } : { ruta_id: null };
      const r = await apiFetch(`/api/expedientes/${expediente.id}/ruta`, { method: "PATCH", getToken, body: JSON.stringify(body) });
      if (!r?.data) throw new Error(r?.error || t("No se pudo cambiar la ruta."));
      const n = r.data.tareas?.length || 0;
      aviso.ok(rutaId
        ? (n ? t("Ruta aplicada: {n} tareas creadas", { n }) : t("Ruta aplicada"))
        : t("El expediente vuelve a las etapas generales de su tipo"));
      onHecho();
    } catch (e: any) { aviso.error(t(e?.message || "No se pudo cambiar la ruta.")); } finally { setGuardando(false); }
  };

  const fila = (r: Ruta) => (
    <button key={r.id} type="button" onClick={() => { setSel(r.id); setVerDetalle(true); }}
      aria-pressed={sel === r.id}
      className={`w-full text-left rounded-xl border px-3 py-2.5 transition-colors ${sel === r.id ? "border-red-300 bg-red-50" : "border-slate-200 hover:bg-slate-50"}`}>
      <span className="flex items-start gap-2">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-800 break-words">{t(r.nombre)}</span>
          {r.descripcion && <span className="block text-[11px] text-slate-500 line-clamp-2">{t(r.descripcion)}</span>}
          <span className="block text-[11px] text-slate-400 mt-0.5">{t("{n} etapas", { n: r.etapas.length })} · {t("{n} tareas", { n: nTareas(r) })}</span>
        </span>
        {expediente.ruta_id === r.id && <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{t("Actual")}</span>}
      </span>
    </button>
  );

  const detalle = elegida && (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-slate-900 break-words">{t(elegida.nombre)}</h3>
        {elegida.descripcion && <p className="text-xs text-slate-500 mt-0.5">{t(elegida.descripcion)}</p>}
      </div>
      <PasosRuta ruta={elegida} marcada={etapa} />
      <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
        <label className="block">
          <span className="text-xs font-bold text-slate-600">{t("Empezar en la etapa")}</span>
          <select value={etapa} onChange={(e) => setEtapa(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm">
            {elegida.etapas.map((e, i) => <option key={e.nombre} value={e.nombre}>{i + 1}. {t(e.nombre)}</option>)}
          </select>
        </label>
        <label className="flex items-start gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={iniciales} onChange={(e) => setIniciales(e.target.checked)} className="mt-0.5 accent-red-600" />
          <span>{t("Crear también las tareas «al abrir» de la ruta")} <span className="text-slate-400">{t("(no se repiten las que ya existan)")}</span></span>
        </label>
        <p className="text-[11px] text-slate-500">{t("Se crean las tareas de la etapa elegida. Las tareas que ya tiene el expediente no se tocan.")}</p>
      </div>
    </div>
  );

  return (
    <Marco etiqueta="elegir-ruta" onClose={onClose} titulo={t("Ruta de tramitación")}
      subtitulo={t("Elige el procedimiento: el expediente tendrá sus etapas y sus tareas propias.")}
      pie={<>
        {expediente.ruta_id && <button type="button" disabled={guardando} onClick={() => void aplicar(null)} className="mr-auto text-xs font-semibold text-slate-500 hover:text-red-600 hover:underline">{t("Quitar la ruta")}</button>}
        <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
        <button type="button" disabled={!elegida || guardando} onClick={() => void aplicar(elegida!.id)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
          {guardando ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{t("Aplicar ruta")}
        </button>
      </>}>
      {!datos ? <div className="p-8 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-300" /></div> : (
        <div className="grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-h-full">
          <div className={`p-4 space-y-3 md:border-r border-slate-100 ${verDetalle && elegida ? "hidden md:block" : ""}`}>
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("Buscar procedimiento…")} aria-label={t("Buscar procedimiento…")}
                className="w-full rounded-lg border border-slate-200 pl-8 pr-2.5 py-2 text-sm" />
            </div>
            {sugeridas.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-amber-600 flex items-center gap-1"><Sparkles size={11} />{t("Recomendadas para este expediente")}</p>
                {sugeridas.map(fila)}
              </div>
            )}
            {grupos.map(([area, lista]) => (
              <div key={area} className="space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{area}</p>
                {lista.map(fila)}
              </div>
            ))}
            {grupos.length === 0 && <p className="text-sm text-slate-400 py-6 text-center">{t("Ninguna ruta coincide con la búsqueda.")}</p>}
          </div>
          <div className={`p-4 ${verDetalle && elegida ? "" : "hidden md:block"}`}>
            {elegida && <button type="button" onClick={() => setVerDetalle(false)} className="md:hidden mb-3 inline-flex items-center gap-1 text-xs font-bold text-slate-600"><ArrowLeft size={13} />{t("Todas las rutas")}</button>}
            {detalle || <p className="text-sm text-slate-400 py-10 text-center">{t("Elige una ruta para ver sus etapas.")}</p>}
          </div>
        </div>
      )}
    </Marco>
  );
}

// ── Editar las rutas del despacho ───────────────────────────────────────────
// Lo que se edita: textos ya traducidos para mostrar, con el original guardado
// para devolverlo tal cual si no se ha cambiado.
interface TareaEd extends TareaRuta { _orig?: string }
interface EtapaEd { nombre: string; _orig?: string; tareas: TareaEd[] }
interface RutaEd { id: string | null; nombre: string; _nombre?: string; descripcion: string; _desc?: string; tipo: string; palabras: string; etapas: EtapaEd[]; al_abrir: TareaEd[]; updated_at?: string; expedientes?: number; clave?: string | null }

const aEdicion = (r: Ruta): RutaEd => ({
  id: r.id, clave: r.clave, nombre: t(r.nombre), _nombre: r.nombre, descripcion: t(r.descripcion || ""), _desc: r.descripcion || "",
  tipo: r.tipo || "", palabras: (r.palabras || []).join(", "), updated_at: r.updated_at, expedientes: r.expedientes,
  al_abrir: (r.al_abrir || []).map((x) => ({ ...x, titulo: t(x.titulo), _orig: x.titulo })),
  etapas: (r.etapas || []).map((e) => ({ nombre: t(e.nombre), _orig: e.nombre, tareas: e.tareas.map((x) => ({ ...x, titulo: t(x.titulo), _orig: x.titulo })) })),
});
const original = (shown: string, orig?: string) => (orig != null && shown.trim() === t(orig) ? orig : shown.trim());
const tareaPayload = (x: TareaEd) => ({ id: x.id, titulo: original(x.titulo, x._orig), tipo_tarea: x.tipo_tarea, dias: x.dias, habiles: x.habiles, prioridad: x.prioridad });
const aPayload = (r: RutaEd) => ({
  nombre: original(r.nombre, r._nombre), descripcion: original(r.descripcion, r._desc), tipo: r.tipo || null,
  palabras: r.palabras.split(",").map((p) => p.trim()).filter(Boolean),
  al_abrir: r.al_abrir.filter((x) => x.titulo.trim()).map(tareaPayload),
  etapas: r.etapas.filter((e) => e.nombre.trim()).map((e) => ({ nombre: original(e.nombre, e._orig), antes: e._orig, tareas: e.tareas.filter((x) => x.titulo.trim()).map(tareaPayload) })),
  version: r.updated_at,
});
const nuevaTarea = (): TareaEd => ({ titulo: "", tipo_tarea: "otro", dias: null, habiles: true, prioridad: "media" });

function FilaTarea({ x, editable, onChange, onQuitar }: { x: TareaEd; editable: boolean; onChange: (x: TareaEd) => void; onQuitar: () => void }) {
  const c = "rounded-lg border border-slate-200 px-2 py-1.5 text-xs min-w-0 bg-white disabled:bg-slate-50";
  return (
    // Una fila que se reparte en dos líneas en pantallas estrechas.
    <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 items-center pb-1.5 border-b border-slate-100 last:border-0 sm:pb-0 sm:border-0">
      <input value={x.titulo} disabled={!editable} onChange={(e) => onChange({ ...x, titulo: e.target.value })} placeholder={t("Título de la tarea")} aria-label={t("Título de la tarea")} className={`${c} col-span-6 sm:col-span-4`} />
      <select value={x.tipo_tarea} disabled={!editable} onChange={(e) => onChange({ ...x, tipo_tarea: e.target.value })} aria-label={t("Tipo")} className={`${c} col-span-3 sm:col-span-2`}>
        {TIPOS_TAREA.map((o) => <option key={o.v} value={o.v}>{t(o.l)}</option>)}
      </select>
      <input type="number" min={0} max={3650} value={x.dias ?? ""} disabled={!editable} onChange={(e) => onChange({ ...x, dias: e.target.value === "" ? null : Number(e.target.value) })} placeholder={t("días")} aria-label={t("Plazo en días")} className={`${c} col-span-1 sm:col-span-1`} />
      <select value={x.habiles ? "h" : "n"} disabled={!editable} onChange={(e) => onChange({ ...x, habiles: e.target.value === "h" })} aria-label={t("Tipo de días")} className={`${c} col-span-2 sm:col-span-2`}>
        <option value="h">{t("hábiles")}</option><option value="n">{t("naturales")}</option>
      </select>
      <select value={x.prioridad} disabled={!editable} onChange={(e) => onChange({ ...x, prioridad: e.target.value })} aria-label={t("Prioridad")} className={`${c} col-span-5 sm:col-span-2`}>
        <option value="alta">{t("Alta@@prioridad")}</option><option value="media">{t("Media")}</option><option value="baja">{t("Baja")}</option>
      </select>
      {editable
        ? <button type="button" onClick={onQuitar} aria-label={t("Quitar")} className="peligro col-span-1 justify-self-center p-1 text-slate-300 hover:text-red-500"><Trash2 size={13} /></button>
        : <span className="col-span-1" />}
    </div>
  );
}

export function RutasConfigModal({ inicial, vistaInicial = "rutas", onClose }: { inicial?: string | null; vistaInicial?: "rutas" | "asignacion"; onClose: (cambio: boolean) => void }) {
  const { getToken } = useAuth();
  useTiposExpediente();
  const { datos, cargar } = useRutas();
  const [vista, setVista] = useState<"rutas" | "asignacion">(vistaInicial);
  const [selId, setSelId] = useState<string | null>(inicial || null);
  const [ed, setEd] = useState<RutaEd | null>(null);
  const [sucio, setSucio] = useState(false);
  const [busca, setBusca] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [cambio, setCambio] = useState(false);
  const [nuevaEtapa, setNuevaEtapa] = useState("");
  const editable = Boolean(datos?.puedeEditar);
  const rutas = datos?.rutas || [];

  // Abrir una ruta en el editor (avisando si hay cambios sin guardar).
  const abrir = async (r: Ruta | null, forzar = false) => {
    if (sucio && !forzar && !(await confirmar({ titulo: t("¿Descartar los cambios sin guardar?"), confirmar: t("Descartar"), peligro: true }))) return;
    setSelId(r?.id || null); setEd(r ? aEdicion(r) : null); setSucio(false);
  };
  useEffect(() => {
    if (!datos || ed) return;
    const r = rutas.find((x) => x.id === selId);
    if (r) setEd(aEdicion(r));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datos]);

  const set = (f: (r: RutaEd) => RutaEd) => { setEd((r) => (r ? f(r) : r)); setSucio(true); };
  const setEtapa = (i: number, f: (e: EtapaEd) => EtapaEd) => set((r) => ({ ...r, etapas: r.etapas.map((e, k) => (k === i ? f(e) : e)) }));
  const mover = (i: number, d: number) => set((r) => { const c = [...r.etapas]; const j = i + d; if (j < 0 || j >= c.length) return r; [c[i], c[j]] = [c[j], c[i]]; return { ...r, etapas: c }; });

  const crearNueva = async () => {
    if (sucio && !(await confirmar({ titulo: t("¿Descartar los cambios sin guardar?"), confirmar: t("Descartar"), peligro: true }))) return;
    setSelId(null); setSucio(true);
    setEd({ id: null, nombre: "", descripcion: "", tipo: "", palabras: "", al_abrir: [], etapas: [{ nombre: t("Estudio y encargo"), tareas: [] }, { nombre: t("Cierre y archivo"), tareas: [] }] });
  };
  const duplicar = () => ed && (setSelId(null), setSucio(true), setEd({
    ...ed, id: null, clave: null, updated_at: undefined, expedientes: 0, nombre: t("{nombre} (copia)", { nombre: ed.nombre }), _nombre: undefined,
    al_abrir: ed.al_abrir.map((x) => ({ ...x, id: undefined })),
    etapas: ed.etapas.map((e) => ({ ...e, _orig: undefined, tareas: e.tareas.map((x) => ({ ...x, id: undefined })) })),
  }));

  const guardar = async () => {
    if (!ed) return;
    if (!ed.nombre.trim()) { aviso.error(t("Ponle un nombre a la ruta.")); return; }
    if (!ed.etapas.some((e) => e.nombre.trim())) { aviso.error(t("Pon al menos una etapa.")); return; }
    const nombres = ed.etapas.map((e) => e.nombre.trim().toLowerCase()).filter(Boolean);
    if (new Set(nombres).size !== nombres.length) { aviso.error(t("Hay dos etapas con el mismo nombre.")); return; }
    setGuardando(true);
    try {
      const body = JSON.stringify(aPayload(ed));
      const r = ed.id
        ? await apiFetch(`/api/expedientes/rutas/${ed.id}`, { method: "PUT", getToken, body })
        : await apiFetch(`/api/expedientes/rutas`, { method: "POST", getToken, body });
      if (r?.conflicto) {
        if (await confirmar({ titulo: t("Otra persona ha cambiado esta ruta mientras la editabas."), mensaje: t("Recarga para ver sus cambios. Si sigues editando, tus cambios no se guardarán hasta recargar."), confirmar: t("Recargar"), cancelar: t("Seguir editando") })) {
          await cargar(); setEd(null); setSucio(false);
        }
        return;
      }
      if (!r?.data) throw new Error(r?.error || "No se pudo guardar.");
      aviso.ok(t("Ruta guardada"));
      setCambio(true); setSucio(false); setSelId(r.data.id); setEd(aEdicion(r.data));
      await cargar();
    } catch (e: any) { aviso.error(t(e?.message || "No se pudo guardar.")); } finally { setGuardando(false); }
  };

  const archivar = async () => {
    if (!ed?.id) return;
    const n = ed.expedientes || 0;
    if (!(await confirmar({
      titulo: t("¿Archivar la ruta «{nombre}»?", { nombre: ed.nombre }),
      mensaje: n ? t("Ya no se ofrecerá para otros expedientes. Los {n} expedientes que la siguen conservan sus etapas.", { n }) : t("Ya no se ofrecerá para otros expedientes."),
      confirmar: t("Archivar"), peligro: true,
    }))) return;
    const r = await apiFetch(`/api/expedientes/rutas/${ed.id}`, { method: "DELETE", getToken }).catch(() => null);
    if (!r?.data) { aviso.error(t(r?.error || "No se pudo archivar.")); return; }
    aviso.ok(t("Ruta archivada")); setCambio(true); setEd(null); setSelId(null); setSucio(false);
    await cargar();
  };

  const cerrar = async () => {
    if (sucio && !(await confirmar({ titulo: t("¿Descartar los cambios sin guardar?"), confirmar: t("Descartar"), peligro: true }))) return;
    onClose(cambio);
  };

  const filtro = busca.trim().toLowerCase();
  const visibles = rutas.filter((r) => !filtro || `${r.nombre} ${t(r.nombre)}`.toLowerCase().includes(filtro));

  const bloqueTareas = (titulo: string, lista: TareaEd[], cambiar: (l: TareaEd[]) => void) => (
    <div className="space-y-1.5">
      <p className="text-[11px] font-bold text-slate-500 flex items-center gap-1"><ListChecks size={12} className="text-slate-400" />{titulo}</p>
      {lista.length === 0 && <p className="text-[11px] text-slate-400">{t("Sin tareas.")}</p>}
      {lista.map((x, i) => <FilaTarea key={i} x={x} editable={editable} onChange={(n) => cambiar(lista.map((y, k) => (k === i ? n : y)))} onQuitar={() => cambiar(lista.filter((_, k) => k !== i))} />)}
      {editable && <button type="button" onClick={() => cambiar([...lista, nuevaTarea()])} className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:underline"><Plus size={11} />{t("Añadir tarea")}</button>}
    </div>
  );

  return (
    <Marco etiqueta="rutas-config" ancho="max-w-6xl" onClose={() => void cerrar()} titulo={t("Rutas de tramitación")}
      subtitulo={t("Las etapas y tareas de cada procedimiento, para todo el despacho. Los plazos se cuentan desde el día en que el expediente entra en la etapa.")}
      pie={vista === "rutas" && ed ? <>
        {ed.id && editable && <button type="button" onClick={() => void archivar()} className="peligro mr-auto inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-red-600"><Archive size={13} />{t("Archivar")}</button>}
        {editable && <button type="button" onClick={duplicar} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"><Copy size={12} />{t("Duplicar")}</button>}
        {editable && <button type="button" disabled={guardando || !sucio} onClick={() => void guardar()} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
          {guardando && <Loader2 size={12} className="animate-spin" />}{t("Guardar")}</button>}
      </> : undefined}>
      {/* Dos vistas: las rutas y qué ruta se pone sola a cada tipo de asunto. */}
      <div className="flex gap-1 border-b border-slate-100 px-3 sm:px-4 pt-2 overflow-x-auto">
        {([["rutas", t("Rutas y etapas"), Route], ["asignacion", t("Ruta por tipo de asunto"), Tags]] as const).map(([k, l, Icono]) => (
          <button key={k} type="button" aria-current={vista === k ? "page" : undefined}
            onClick={async () => {
              if (k === vista) return;
              if (sucio && !(await confirmar({ titulo: t("¿Descartar los cambios sin guardar?"), confirmar: t("Descartar"), peligro: true }))) return;
              setSucio(false); setVista(k);
            }}
            className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-bold ${vista === k ? "border-red-600 text-red-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            <Icono size={13} />{l}
          </button>
        ))}
      </div>
      {vista === "asignacion" ? <AsignacionPorAsunto rutas={rutas.filter((r) => !r.archivada)} onCambio={() => setCambio(true)} /> : !datos ? <div className="p-8 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-300" /></div> : (
        <div className="grid md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)] min-h-full">
          {/* Lista: en móvil se oculta mientras se edita una ruta. */}
          <div className={`p-3 space-y-2 md:border-r border-slate-100 ${ed ? "hidden md:block" : ""}`}>
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("Buscar…")} aria-label={t("Buscar…")} className="w-full rounded-lg border border-slate-200 pl-8 pr-2 py-2 text-sm" />
              </div>
              {editable && <button type="button" onClick={() => void crearNueva()} className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700"><Plus size={12} />{t("Nueva")}</button>}
            </div>
            {!editable && <p className="text-[11px] text-amber-700">{t("Solo un administrador del despacho puede cambiarlas.")}</p>}
            <div className="space-y-1">
              {visibles.map((r) => (
                <button key={r.id} type="button" onClick={() => void abrir(r)} aria-pressed={selId === r.id}
                  className={`w-full text-left rounded-lg px-3 py-2 ${selId === r.id ? "bg-red-50 ring-1 ring-red-200" : "hover:bg-slate-50"}`}>
                  <span className="block text-sm font-semibold text-slate-800 break-words">{t(r.nombre)}</span>
                  <span className="block text-[11px] text-slate-400">{areaDe(r)} · {t("{n} etapas", { n: r.etapas.length })}{r.expedientes ? ` · ${r.expedientes === 1 ? t("1 expediente") : t("{n} expedientes", { n: r.expedientes })}` : ""}</span>
                </button>
              ))}
            </div>
          </div>
          <div className={`p-4 space-y-4 min-w-0 ${ed ? "" : "hidden md:block"}`}>
            {!ed ? <p className="text-sm text-slate-400 py-12 text-center">{t("Elige una ruta para verla o cambiarla.")}</p> : (
              <>
                <button type="button" onClick={() => void abrir(null)} className="md:hidden inline-flex items-center gap-1 text-xs font-bold text-slate-600"><ArrowLeft size={13} />{t("Todas las rutas")}</button>
                {(ed.expedientes || 0) > 0 && (
                  <p className="rounded-lg bg-sky-50 border border-sky-100 px-3 py-2 text-xs text-sky-800">
                    {t(ed.expedientes === 1 ? "La sigue 1 expediente. Los cambios valen para las próximas etapas; las tareas ya creadas no cambian. Si renombras una etapa, los expedientes que estén en ella pasan al nombre nuevo." : "La siguen {n} expedientes. Los cambios valen para las próximas etapas; las tareas ya creadas no cambian. Si renombras una etapa, los expedientes que estén en ella pasan al nombre nuevo.", { n: ed.expedientes })}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block sm:col-span-2">
                    <span className="text-xs font-bold text-slate-600">{t("Nombre del procedimiento")}</span>
                    <input value={ed.nombre} disabled={!editable} onChange={(e) => set((r) => ({ ...r, nombre: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm" />
                  </label>
                  <label className="block sm:col-span-2">
                    <span className="text-xs font-bold text-slate-600">{t("Descripción")}</span>
                    <textarea value={ed.descripcion} disabled={!editable} rows={2} onChange={(e) => set((r) => ({ ...r, descripcion: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm" />
                  </label>
                  <label className="block">
                    <span className="text-xs font-bold text-slate-600">{t("Tipo de expediente")}</span>
                    <select value={ed.tipo} disabled={!editable} onChange={(e) => set((r) => ({ ...r, tipo: e.target.value }))} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm">
                      <option value="">{t("Cualquier tipo")}</option>
                      {tiposParaElegir(ed.tipo).map(([k, v]) => <option key={k} value={k}>{t(v.label)}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-xs font-bold text-slate-600">{t("Palabras para recomendarla")}</span>
                    <input value={ed.palabras} disabled={!editable} onChange={(e) => set((r) => ({ ...r, palabras: e.target.value }))} placeholder={t("separadas por comas")} className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-sm" />
                  </label>
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3">
                  {bloqueTareas(t("Al abrir el expediente"), ed.al_abrir, (l) => set((r) => ({ ...r, al_abrir: l })))}
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Etapas, en orden")}</p>
                  {ed.etapas.map((e, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 p-3 space-y-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="h-6 w-6 shrink-0 rounded-full bg-slate-100 text-[11px] font-bold text-slate-500 flex items-center justify-center">{i + 1}</span>
                        <input value={e.nombre} disabled={!editable} onChange={(ev) => setEtapa(i, (x) => ({ ...x, nombre: ev.target.value }))} aria-label={t("Nombre de la etapa")}
                          className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-semibold" />
                        {editable && (
                          <>
                            <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={t("Subir")} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowUp size={14} /></button>
                            <button type="button" onClick={() => mover(i, 1)} disabled={i === ed.etapas.length - 1} aria-label={t("Bajar")} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowDown size={14} /></button>
                            <button type="button" onClick={() => set((r) => ({ ...r, etapas: r.etapas.filter((_, k) => k !== i) }))} aria-label={t("Quitar")} className="peligro p-1 text-slate-300 hover:text-red-500"><Trash2 size={14} /></button>
                          </>
                        )}
                      </div>
                      {bloqueTareas(t("Al pasar a esta etapa"), e.tareas, (l) => setEtapa(i, (x) => ({ ...x, tareas: l })))}
                    </div>
                  ))}
                  {editable && (
                    <div className="flex flex-wrap gap-2">
                      <input value={nuevaEtapa} onChange={(e) => setNuevaEtapa(e.target.value)}
                        onKeyDown={(e) => { if (e.key === "Enter" && nuevaEtapa.trim()) { set((r) => ({ ...r, etapas: [...r.etapas, { nombre: nuevaEtapa.trim(), tareas: [] }] })); setNuevaEtapa(""); } }}
                        placeholder={t("Nueva etapa")} aria-label={t("Nueva etapa")} className="flex-1 min-w-[10rem] rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                      <button type="button" disabled={!nuevaEtapa.trim()} onClick={() => { set((r) => ({ ...r, etapas: [...r.etapas, { nombre: nuevaEtapa.trim(), tareas: [] }] })); setNuevaEtapa(""); }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Plus size={12} />{t("Añadir etapa")}</button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Marco>
  );
}

// ── Ruta por tipo de asunto (17/12/2026) ────────────────────────────────────
// Qué ruta se pone sola a cada expediente según su tipo de asunto (y, si no
// tiene asunto, según su tipo de expediente). Se guarda solo lo que cambia,
// para no pisar lo que otra persona del despacho haya cambiado en otra fila.
interface FilaAsig { clave: string; nombre: string; ruta_id: string | null; expedientes: number; sin_ruta: number }

function AsignacionPorAsunto({ rutas, onCambio }: { rutas: Ruta[]; onCambio: () => void }) {
  const { getToken } = useAuth();
  const [datos, setDatos] = useState<{ asuntos: FilaAsig[]; tipos: FilaAsig[]; puedeEditar: boolean } | null>(null);
  const [cambios, setCambios] = useState<Record<string, string | null>>({});
  const [guardando, setGuardando] = useState(false);
  const [aplicando, setAplicando] = useState(false);

  const cargar = useCallback(async () => {
    const r = await apiFetch("/api/expedientes/rutas/asignacion", { getToken }).catch(() => null);
    setDatos(r?.data ? { asuntos: r.data.asuntos || [], tipos: r.data.tipos || [], puedeEditar: Boolean(r.data.puedeEditar) } : { asuntos: [], tipos: [], puedeEditar: false });
  }, [getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const valor = (f: FilaAsig) => (f.clave in cambios ? cambios[f.clave] : f.ruta_id) || "";
  const hayCambios = Object.keys(cambios).length > 0;
  const editable = Boolean(datos?.puedeEditar);
  const pendientes = datos ? [...datos.asuntos, ...datos.tipos].filter((f) => f.ruta_id).reduce((s, f) => s + f.sin_ruta, 0) : 0;

  const guardar = async () => {
    setGuardando(true);
    try {
      const items = Object.entries(cambios).map(([clave, ruta_id]) => ({ clave, ruta_id }));
      const r = await apiFetch("/api/expedientes/rutas/asignacion", { method: "PUT", getToken, body: JSON.stringify({ items }) });
      if (!r?.data) throw new Error(r?.error || "No se pudo guardar.");
      setDatos({ asuntos: r.data.asuntos, tipos: r.data.tipos, puedeEditar: true });
      setCambios({}); onCambio();
      aviso.ok(t("Guardado: los expedientes nuevos tomarán su ruta solos"));
    } catch (e: any) { aviso.error(t(e?.message || "No se pudo guardar.")); } finally { setGuardando(false); }
  };

  const aplicar = async () => {
    if (!(await confirmar({
      titulo: t("¿Poner su ruta a los expedientes abiertos que no tienen?"),
      mensaje: t("Se asigna según su tipo de asunto. No se cambia la etapa en la que están ni se crean tareas: son expedientes ya en marcha. Los que ya tienen ruta no se tocan."),
      confirmar: t("Asignar rutas"),
    }))) return;
    setAplicando(true);
    try {
      const r = await apiFetch("/api/expedientes/rutas/asignacion/aplicar", { method: "POST", getToken });
      if (!r?.data) throw new Error(r?.error || "No se pudo asignar.");
      aviso.ok(r.data.hechos === 1 ? t("1 expediente con su ruta") : t("{n} expedientes con su ruta", { n: r.data.hechos }));
      onCambio(); await cargar();
    } catch (e: any) { aviso.error(t(e?.message || "No se pudo asignar.")); } finally { setAplicando(false); }
  };

  if (!datos) return <div className="p-8 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-300" /></div>;

  const fila = (f: FilaAsig, nombre: string) => (
    <div key={f.clave} className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] items-center gap-x-4 gap-y-1.5 py-2.5 border-b border-slate-100 last:border-0">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-800 break-words">{nombre}</p>
        {f.expedientes > 0 && (
          <p className="text-[11px] text-slate-400">
            {f.expedientes === 1 ? t("1 expediente abierto") : t("{n} expedientes abiertos", { n: f.expedientes })}
            {f.sin_ruta > 0 && <> · <span className="text-amber-700">{t("{n} sin ruta", { n: f.sin_ruta })}</span></>}
          </p>
        )}
      </div>
      <select value={valor(f)} disabled={!editable} aria-label={t("Ruta para {tipo}", { tipo: nombre })}
        onChange={(e) => setCambios((c) => {
          const v = e.target.value || null;
          const n = { ...c };
          if (v === (f.ruta_id || null)) delete n[f.clave]; else n[f.clave] = v;
          return n;
        })}
        className={`w-full min-w-0 rounded-lg border px-2.5 py-2 text-sm ${valor(f) ? "border-red-200 bg-red-50/40 font-semibold text-slate-800" : "border-slate-200 bg-white text-slate-500"}`}>
        <option value="">{t("— Sin ruta automática —")}</option>
        {rutas.map((r) => <option key={r.id} value={r.id}>{t(r.nombre)}</option>)}
      </select>
    </div>
  );

  // Primero los asuntos que se usan; luego el resto de la lista.
  const asuntos = [...datos.asuntos].sort((a, b) => b.expedientes - a.expedientes || t(a.nombre).localeCompare(t(b.nombre)));
  return (
    <div className="p-4 sm:p-5 space-y-5">
      <div className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2.5 text-xs text-sky-900">
        {t("Al crear un expediente, o al cambiarle el tipo de asunto, se le pone sola la ruta de su tipo y empieza en su primera etapa con sus tareas. Si alguien elige otra ruta a mano en un expediente, esa se respeta.")}
      </div>
      {!editable && <p className="text-xs text-amber-700">{t("Solo un administrador del despacho puede cambiarlas.")}</p>}

      <section>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">{t("Por tipo de asunto")}</h3>
        <div>{asuntos.map((f) => fila(f, t(f.nombre)))}</div>
      </section>
      <section>
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Si no tiene tipo de asunto: por tipo de expediente")}</h3>
        <div>{datos.tipos.map((f) => fila(f, TIPOS[f.nombre] ? t(TIPOS[f.nombre].label) : f.nombre))}</div>
      </section>

      {editable && (
        <div className="sticky bottom-0 -mx-4 sm:-mx-5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 sm:px-5 py-3">
          {pendientes > 0 && !hayCambios && (
            <button type="button" disabled={aplicando} onClick={() => void aplicar()}
              className="mr-auto inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              {aplicando ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />}
              {pendientes === 1 ? t("Poner su ruta a 1 expediente abierto sin ruta") : t("Poner su ruta a {n} expedientes abiertos sin ruta", { n: pendientes })}
            </button>
          )}
          {hayCambios && <button type="button" onClick={() => setCambios({})} className="px-3 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Deshacer cambios")}</button>}
          <button type="button" disabled={!hayCambios || guardando} onClick={() => void guardar()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {guardando && <Loader2 size={12} className="animate-spin" />}{t("Guardar")}
          </button>
        </div>
      )}
    </div>
  );
}
