import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Route, Sparkles } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";

// ── Ruta de tramitación al crear un expediente (16/12/2026) ─────────────────
// Propone la ruta que encaja con el tipo, el procedimiento y la descripción
// que se van escribiendo. Con ruta, el expediente empieza en su primera etapa
// con sus tareas; sin ruta, sigue como antes (etapas generales de su tipo).

interface RutaMin { id: string; nombre: string; tipo: string | null; palabras: string[]; etapas: { nombre: string }[] }

export function puntuarRuta(r: RutaMin, tipo: string, texto: string): number {
  let p = 0;
  for (const w of r.palabras || []) if (w && texto.includes(w)) p += w.includes(" ") ? 3 : 2;
  if (r.tipo && r.tipo === tipo) p += 1;
  return p;
}

export function RutaAlCrear({ tipo, texto, value, onChange, className = "" }: {
  tipo: string; texto: string; value: string; onChange: (id: string) => void; className?: string;
}) {
  const { getToken } = useAuth();
  const [rutas, setRutas] = useState<RutaMin[] | null>(null);
  useEffect(() => {
    let vivo = true;
    void apiFetch("/api/expedientes/rutas", { getToken }).then((r) => { if (vivo) setRutas(r?.data?.rutas || []); }).catch(() => vivo && setRutas([]));
    return () => { vivo = false; };
  }, [getToken]);

  const textoBajo = texto.toLowerCase();
  const recomendadas = useMemo(() => (rutas || [])
    .map((r) => ({ r, p: puntuarRuta(r, tipo, textoBajo) }))
    .filter((x) => x.p > 1 || (x.p === 1 && !textoBajo.trim()))
    .sort((a, b) => b.p - a.p).slice(0, 4).map((x) => x.r), [rutas, tipo, textoBajo]);
  const resto = (rutas || []).filter((r) => !recomendadas.includes(r)).sort((a, b) => t(a.nombre).localeCompare(t(b.nombre)));
  const elegida = (rutas || []).find((r) => r.id === value);
  const mejor = recomendadas[0];

  if (rutas && rutas.length === 0) return null;
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor="ruta-al-crear" className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Route size={13} className="text-red-500" />{t("Ruta de tramitación")}</label>
      <select id="ruta-al-crear" value={value} onChange={(e) => onChange(e.target.value)} disabled={!rutas}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500/20">
        <option value="">{t("Sin ruta (etapas generales del tipo)")}</option>
        {recomendadas.length > 0 && (
          <optgroup label={t("Recomendadas")}>{recomendadas.map((r) => <option key={r.id} value={r.id}>{t(r.nombre)}</option>)}</optgroup>
        )}
        <optgroup label={t("Todas las rutas")}>{resto.map((r) => <option key={r.id} value={r.id}>{t(r.nombre)}</option>)}</optgroup>
      </select>
      {elegida ? (
        <p className="text-[11px] text-slate-500 break-words">{t("Empieza en «{etapa}» y sigue: {etapas}", { etapa: t(elegida.etapas[0]?.nombre || ""), etapas: elegida.etapas.slice(1).map((e) => t(e.nombre)).join(" → ") })}</p>
      ) : mejor ? (
        <button type="button" onClick={() => onChange(mejor.id)} className="self-start inline-flex max-w-full items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100">
          <Sparkles size={11} className="shrink-0" /><span className="truncate">{t("Usar «{nombre}»", { nombre: t(mejor.nombre) })}</span>
        </button>
      ) : (
        <p className="text-[11px] text-slate-400">{t("Cada procedimiento tiene sus etapas y tareas. Puedes elegirla también después, en la ficha.")}</p>
      )}
    </div>
  );
}
