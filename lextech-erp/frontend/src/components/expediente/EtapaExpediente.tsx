import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { ArrowDown, ArrowUp, Check, ChevronRight, ListChecks, Loader2, Plus, Settings2, Trash2, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { TIPOS } from "../ExpedienteModal";

// ── Etapa del expediente (01/12/2026) ───────────────────────────────────────
// Antes un texto libre que casi nadie rellenaba. Ahora una lista por tipo de
// expediente; al pasar a una etapa, Vantia crea sus tareas de plantilla (y
// las automatizaciones pueden reaccionar con «Un expediente cambia de etapa»).

export interface PlantillaTarea { etapa: string | null; titulo: string; tipo_tarea: string; dias: number | null; habiles: boolean; prioridad: string }

export function EtapaExpediente({ expediente, etapas, locked, onCambio }: {
  expediente: any;
  etapas: string[];
  locked?: boolean;
  onCambio: (etapa: string | null) => void;
}) {
  const { getToken } = useAuth();
  const [guardando, setGuardando] = useState<string | null>(null);
  const [config, setConfig] = useState(false);
  const actual = expediente.etapa || null;
  const idx = actual ? etapas.findIndex((e) => e.toLowerCase() === String(actual).toLowerCase()) : -1;

  const cambiar = async (etapa: string | null) => {
    if (locked || etapa === actual) return;
    setGuardando(etapa || "-");
    try {
      const r = await apiFetch(`/api/expedientes/${expediente.id}/etapa`, { method: "PATCH", getToken, body: JSON.stringify({ etapa }) });
      if (!r?.data) throw new Error(r?.error || t("No se pudo cambiar la etapa."));
      const n = r.data.tareas?.length || 0;
      aviso.ok(n ? t("Etapa «{etapa}»: {n} tareas creadas", { etapa: t(etapa || ""), n }) : t("Etapa cambiada a «{etapa}»", { etapa: etapa ? t(etapa) : t("sin etapa") }));
      onCambio(r.data.etapa);
    } catch (e: any) { aviso.error(e?.message || t("No se pudo cambiar la etapa.")); } finally { setGuardando(null); }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800">{t("Etapa del expediente")}</h3>
          <p className="text-xs text-slate-500">{t("Al pasar a una etapa se crean sus tareas de plantilla.")}</p>
        </div>
        <button type="button" onClick={() => setConfig(true)} title={t("Configurar etapas y tareas")}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"><Settings2 size={13} />{t("Configurar")}</button>
      </div>
      {/* Pasos: en pantallas estrechas se desplazan en horizontal dentro de la tarjeta. */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 modules-scrollbar" role="list">
        {etapas.map((e, i) => {
          const hecha = idx >= 0 && i < idx;
          const activa = i === idx;
          return (
            <button key={e} type="button" role="listitem" disabled={locked || Boolean(guardando)} onClick={() => void cambiar(e)}
              aria-current={activa ? "step" : undefined}
              className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-default
                ${activa ? "border-red-600 bg-red-600 text-white" : hecha ? "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
              {guardando === e ? <Loader2 size={12} className="animate-spin" /> : hecha ? <Check size={12} /> : <span className="text-[10px] opacity-70">{i + 1}</span>}
              {e}
            </button>
          );
        })}
      </div>
      {actual && idx < 0 && (
        <p className="mt-2 text-xs text-amber-700">{t("Etapa actual: «{etapa}» (no está en la lista de este tipo de expediente).", { etapa: actual })}</p>
      )}
      {idx >= 0 && idx < etapas.length - 1 && !locked && (
        <button type="button" onClick={() => void cambiar(etapas[idx + 1])} disabled={Boolean(guardando)}
          className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline disabled:opacity-50">
          {t("Pasar a «{etapa}»", { etapa: t(etapas[idx + 1]) })}<ChevronRight size={12} />
        </button>
      )}
      {config && <ConfigEtapasModal tipo={expediente.tipo || "judicial"} onClose={(cambio) => { setConfig(false); if (cambio) onCambio(actual); }} />}
    </div>
  );
}

const TIPOS_TAREA = [
  { v: "otro", l: "Tarea" }, { v: "plazo_procesal", l: "Plazo Procesal" }, { v: "escrito", l: "Escrito" },
  { v: "gestion", l: "Gestión@@tarea" }, { v: "reunion", l: "Reunión" }, { v: "vista_juicio", l: "Vista / Juicio" },
  { v: "llamada", l: "Llamada" }, { v: "diligencia", l: "Diligencia" }, { v: "pago", l: "Pago / Factura" },
];

export function ConfigEtapasModal({ tipo: tipoInicial, onClose }: { tipo: string; onClose: (cambio: boolean) => void }) {
  const { getToken } = useAuth();
  const [tipo, setTipo] = useState(tipoInicial);
  const [etapas, setEtapas] = useState<string[]>([]);
  const [plantillas, setPlantillas] = useState<PlantillaTarea[]>([]);
  const [puedeEditar, setPuedeEditar] = useState(false);
  const [porDefecto, setPorDefecto] = useState<string[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [nueva, setNueva] = useState("");

  const cargar = useCallback(async (tp: string) => {
    setCargando(true);
    const r = await apiFetch(`/api/expedientes/etapas?tipo=${encodeURIComponent(tp)}`, { getToken }).catch(() => null);
    setEtapas(r?.data?.etapas || []);
    setPlantillas((r?.data?.plantillas || []).map((p: any) => ({ ...p })));
    setPuedeEditar(Boolean(r?.data?.puedeEditar));
    setPorDefecto(r?.data?.porDefecto || []);
    setCargando(false);
  }, [getToken]);
  useEffect(() => { void cargar(tipo); }, [tipo, cargar]);

  const mover = (i: number, d: number) => setEtapas((es) => { const c = [...es]; const j = i + d; if (j < 0 || j >= c.length) return es; [c[i], c[j]] = [c[j], c[i]]; return c; });
  const renombrar = (i: number, v: string) => {
    const antes = etapas[i];
    setEtapas((es) => es.map((x, k) => (k === i ? v : x)));
    setPlantillas((ps) => ps.map((p) => (p.etapa === antes ? { ...p, etapa: v } : p)));
  };
  const quitar = (i: number) => {
    const e = etapas[i];
    setEtapas((es) => es.filter((_, k) => k !== i));
    setPlantillas((ps) => ps.filter((p) => p.etapa !== e));
  };
  const addTarea = (etapa: string | null) => setPlantillas((ps) => [...ps, { etapa, titulo: "", tipo_tarea: "otro", dias: null, habiles: true, prioridad: "media" }]);
  const setTarea = (i: number, k: keyof PlantillaTarea, v: any) => setPlantillas((ps) => ps.map((p, j) => (j === i ? { ...p, [k]: v } : p)));

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await apiFetch("/api/expedientes/etapas", { method: "PUT", getToken, body: JSON.stringify({ tipo, etapas: etapas.map((e) => e.trim()).filter(Boolean), plantillas: plantillas.filter((p) => p.titulo.trim()) }) });
      if (!r?.data) throw new Error(r?.error || t("No se pudo guardar."));
      aviso.ok(t("Etapas y tareas guardadas"));
      onClose(true);
    } catch (e: any) { aviso.error(e?.message || t("No se pudo guardar.")); } finally { setGuardando(false); }
  };

  const bloque = (etapa: string | null, titulo: string) => {
    const filas = plantillas.map((p, i) => ({ p, i })).filter(({ p }) => p.etapa === etapa);
    return (
      <div key={etapa ?? "__abrir"} className="rounded-xl border border-slate-200 p-3 space-y-2">
        <p className="text-xs font-bold text-slate-700 flex items-center gap-1.5"><ListChecks size={13} className="text-slate-400" />{titulo}</p>
        {filas.length === 0 && <p className="text-[11px] text-slate-400">{t("Sin tareas.")}</p>}
        {filas.map(({ p, i }) => (
          <div key={i} className="grid grid-cols-12 gap-1.5 items-center">
            <input value={p.titulo} disabled={!puedeEditar} onChange={(e) => setTarea(i, "titulo", e.target.value)} placeholder={t("Título de la tarea")} aria-label={t("Título de la tarea")}
              className="col-span-12 sm:col-span-5 rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
            <select value={p.tipo_tarea} disabled={!puedeEditar} onChange={(e) => setTarea(i, "tipo_tarea", e.target.value)} aria-label={t("Tipo")} className="col-span-5 sm:col-span-2 rounded-lg border border-slate-200 px-1.5 py-1.5 text-xs">
              {TIPOS_TAREA.map((x) => <option key={x.v} value={x.v}>{t(x.l)}</option>)}
            </select>
            <input type="number" min={0} value={p.dias ?? ""} disabled={!puedeEditar} onChange={(e) => setTarea(i, "dias", e.target.value === "" ? null : Number(e.target.value))}
              placeholder={t("días")} aria-label={t("Plazo en días")} className="col-span-3 sm:col-span-1 rounded-lg border border-slate-200 px-1.5 py-1.5 text-xs" />
            <select value={p.habiles ? "h" : "n"} disabled={!puedeEditar} onChange={(e) => setTarea(i, "habiles", e.target.value === "h")} aria-label={t("Tipo de días")} className="col-span-4 sm:col-span-2 rounded-lg border border-slate-200 px-1.5 py-1.5 text-xs">
              <option value="h">{t("hábiles")}</option><option value="n">{t("naturales")}</option>
            </select>
            <select value={p.prioridad} disabled={!puedeEditar} onChange={(e) => setTarea(i, "prioridad", e.target.value)} aria-label={t("Prioridad")} className="col-span-10 sm:col-span-1 rounded-lg border border-slate-200 px-1 py-1.5 text-xs">
              <option value="alta">{t("Alta@@prioridad")}</option><option value="media">{t("Media")}</option><option value="baja">{t("Baja")}</option>
            </select>
            {puedeEditar && <button type="button" onClick={() => setPlantillas((ps) => ps.filter((_, j) => j !== i))} aria-label={t("Quitar")} className="col-span-2 sm:col-span-1 peligro p-1 text-slate-300 hover:text-red-500 justify-self-center"><Trash2 size={13} /></button>}
          </div>
        ))}
        {puedeEditar && <button type="button" onClick={() => addTarea(etapa)} className="inline-flex items-center gap-1 text-[11px] font-bold text-red-600 hover:underline"><Plus size={11} />{t("Añadir tarea")}</button>}
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={() => onClose(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="etapas-titulo" className="w-full max-w-3xl max-h-[92vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 id="etapas-titulo" className="text-base font-bold text-slate-900">{t("Etapas y tareas de plantilla")}</h2>
            <p className="text-xs text-slate-500">{t("Para todo el despacho. Las tareas se crean al abrir un expediente o al pasar a esa etapa, con su plazo desde ese día.")}</p>
          </div>
          <button type="button" onClick={() => onClose(false)} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-auto p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="etapas-tipo" className="text-xs font-bold text-slate-500">{t("Tipo de expediente")}</label>
            <select id="etapas-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
              {Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{t(v.label)}</option>)}
            </select>
            {!puedeEditar && !cargando && <span className="text-xs text-amber-700">{t("Solo un administrador del despacho puede cambiarlas.")}</span>}
          </div>
          {cargando ? <Loader2 size={18} className="animate-spin text-slate-300" /> : (
            <>
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t("Etapas, en orden")}</p>
                <ol className="space-y-1.5">
                  {etapas.map((e, i) => (
                    <li key={i} className="flex items-center gap-1.5">
                      <span className="w-5 text-right text-xs text-slate-400">{i + 1}</span>
                      <input value={e} disabled={!puedeEditar} onChange={(ev) => renombrar(i, ev.target.value)} aria-label={t("Nombre de la etapa")} className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                      {puedeEditar && (
                        <>
                          <button type="button" onClick={() => mover(i, -1)} disabled={i === 0} aria-label={t("Subir")} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowUp size={13} /></button>
                          <button type="button" onClick={() => mover(i, 1)} disabled={i === etapas.length - 1} aria-label={t("Bajar")} className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ArrowDown size={13} /></button>
                          <button type="button" onClick={() => quitar(i)} aria-label={t("Quitar")} className="peligro p-1 text-slate-300 hover:text-red-500"><Trash2 size={13} /></button>
                        </>
                      )}
                    </li>
                  ))}
                </ol>
                {puedeEditar && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <input value={nueva} onChange={(e) => setNueva(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && nueva.trim()) { setEtapas((es) => [...es, nueva.trim()]); setNueva(""); } }}
                      placeholder={t("Nueva etapa")} aria-label={t("Nueva etapa")} className="flex-1 min-w-[160px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                    <button type="button" disabled={!nueva.trim()} onClick={() => { setEtapas((es) => [...es, nueva.trim()]); setNueva(""); }} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Plus size={12} />{t("Añadir")}</button>
                    <button type="button" onClick={() => setEtapas(porDefecto)} className="text-xs font-semibold text-slate-500 hover:underline">{t("Volver a las de serie")}</button>
                  </div>
                )}
              </div>
              <div className="space-y-3">
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Tareas que se crean solas")}</p>
                {bloque(null, t("Al abrir el expediente"))}
                {etapas.filter((e) => e.trim()).map((e) => bloque(e, t("Al pasar a «{etapa}»", { etapa: e })))}
              </div>
            </>
          )}
        </div>
        {puedeEditar && (
          <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
            <button type="button" onClick={() => onClose(false)} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando || !etapas.some((e) => e.trim())} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
              {guardando && <Loader2 size={12} className="animate-spin" />}{t("Guardar")}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
