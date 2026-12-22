import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { CalendarDays, Loader2, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso } from "../../lib/avisos";
import { t } from "../../lib/i18n";

// Festivos autonómicos y locales del despacho, y si agosto y del 24 de
// diciembre al 6 de enero cuentan como inhábiles. Lo usan todos los cálculos
// de plazos (notificaciones y tareas de plantilla). Solo administradores
// pueden cambiarlo; el resto lo ve.

export default function FestivosModal({ onClose }: { onClose: () => void }) {
  const { getToken } = useAuth();
  const [cfg, setCfg] = useState<{ excluir_agosto: boolean; excluir_navidad: boolean; festivos: { fecha: string; nombre: string | null }[] } | null>(null);
  const [nueva, setNueva] = useState({ fecha: "", nombre: "" });
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    apiFetch("/api/expedientes/plazos/config", { getToken }).then((r) => setCfg(r?.data || null)).catch(() => setCfg(null));
  }, [getToken]);

  const guardar = async () => {
    if (!cfg) return;
    setGuardando(true);
    try {
      const r = await apiFetch("/api/expedientes/plazos/config", { method: "PUT", getToken, body: JSON.stringify(cfg) });
      if (!r?.data) throw new Error(r?.error || t("No se pudo guardar."));
      setCfg(r.data);
      aviso.ok(t("Festivos guardados"));
      onClose();
    } catch (e: any) { aviso.error(e?.message || t("No se pudo guardar.")); } finally { setGuardando(false); }
  };

  const anadir = () => {
    if (!cfg || !/^\d{4}-\d{2}-\d{2}$/.test(nueva.fecha)) return;
    if (cfg.festivos.some((f) => f.fecha === nueva.fecha)) return;
    setCfg({ ...cfg, festivos: [...cfg.festivos, { fecha: nueva.fecha, nombre: nueva.nombre.trim() || null }].sort((a, b) => a.fecha.localeCompare(b.fecha)) });
    setNueva({ fecha: "", nombre: "" });
  };

  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="festivos-titulo" className="w-full max-w-lg max-h-[90vh] overflow-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 id="festivos-titulo" className="text-base font-bold text-slate-900 flex items-center gap-2"><CalendarDays size={16} className="text-red-600" />{t("Días inhábiles para los plazos")}</h2>
          <button type="button" onClick={onClose} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        <p className="text-xs text-slate-500">{t("Dominica ya no cuenta sábados, domingos ni festivos nacionales. Añade aquí los festivos de tu comunidad y de tu localidad para que los plazos salgan bien.")}</p>
        {!cfg ? <Loader2 size={18} className="animate-spin text-slate-300" /> : (
          <>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={cfg.excluir_agosto} onChange={(e) => setCfg({ ...cfg, excluir_agosto: e.target.checked })} className="mt-1 accent-red-600" />
              <span>{t("Agosto es inhábil")}<span className="block text-xs text-slate-500">{t("Salvo actuaciones urgentes y algunos procedimientos (p. ej. penal o laboral en ciertos casos).")}</span></span>
            </label>
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={cfg.excluir_navidad} onChange={(e) => setCfg({ ...cfg, excluir_navidad: e.target.checked })} className="mt-1 accent-red-600" />
              <span>{t("Del 24 de diciembre al 6 de enero es inhábil")}<span className="block text-xs text-slate-500">{t("Art. 183 LOPJ desde la Ley Orgánica 1/2025.")}</span></span>
            </label>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">{t("Festivos autonómicos y locales")}</p>
              <div className="flex flex-wrap gap-2 mb-2">
                <input type="date" value={nueva.fecha} onChange={(e) => setNueva({ ...nueva, fecha: e.target.value })} aria-label={t("Fecha")} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                <input value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} placeholder={t("Nombre (opcional)")} aria-label={t("Nombre")} className="flex-1 min-w-[140px] rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />
                <button type="button" onClick={anadir} disabled={!nueva.fecha} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Plus size={12} />{t("Añadir")}</button>
              </div>
              {cfg.festivos.length === 0 ? <p className="text-xs text-slate-400">{t("Ninguno todavía.")}</p> : (
                <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {cfg.festivos.map((f) => (
                    <li key={f.fecha} className="flex items-center justify-between px-3 py-1.5 text-sm">
                      <span><span className="font-mono text-slate-700">{f.fecha.split("-").reverse().join("/")}</span>{f.nombre ? <span className="text-slate-500"> · {f.nombre}</span> : null}</span>
                      <button type="button" onClick={() => setCfg({ ...cfg, festivos: cfg.festivos.filter((x) => x.fecha !== f.fecha) })} aria-label={t("Quitar")} className="peligro p-1 text-slate-300 hover:text-red-500"><Trash2 size={13} /></button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
              <button type="button" onClick={() => void guardar()} disabled={guardando} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
                {guardando && <Loader2 size={12} className="animate-spin" />}{t("Guardar")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
