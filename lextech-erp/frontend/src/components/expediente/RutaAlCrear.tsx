import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Route, Sparkles } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";

// ── Ruta de tramitación al crear un expediente (16/12/2026) ─────────────────
// Por defecto «Automática»: la ruta que el despacho tiene asignada a su tipo
// de asunto (o de expediente), en Configurar → Ruta por tipo de asunto
// (17/12/2026). Se puede elegir otra a mano o ninguna («ninguna»). Con ruta,
// el expediente empieza en su primera etapa con sus tareas.

interface RutaMin { id: string; nombre: string; tipo: string | null; palabras: string[]; etapas: { nombre: string }[] }

export function puntuarRuta(r: RutaMin, tipo: string, texto: string): number {
  let p = 0;
  for (const w of r.palabras || []) if (w && texto.includes(w)) p += w.includes(" ") ? 3 : 2;
  if (r.tipo && r.tipo === tipo) p += 1;
  return p;
}

export function RutaAlCrear({ tipo, asunto, texto, value, onChange, className = "" }: {
  tipo: string; asunto: string; texto: string; value: string; onChange: (id: string) => void; className?: string;
}) {
  const { getToken } = useAuth();
  const [rutas, setRutas] = useState<RutaMin[] | null>(null);
  const [automatica, setAutomatica] = useState<string | null>(null);
  // Rutas y la automática para el tipo/asunto elegidos (se recalcula al cambiarlos).
  useEffect(() => {
    let vivo = true;
    const q = `?tipo=${encodeURIComponent(tipo || "")}&asunto=${encodeURIComponent(asunto || "")}`;
    void apiFetch(`/api/expedientes/rutas${q}`, { getToken })
      .then((r) => { if (!vivo) return; setRutas(r?.data?.rutas || []); setAutomatica(r?.data?.automatica || null); })
      .catch(() => { if (vivo) { setRutas((x) => x || []); setAutomatica(null); } });
    return () => { vivo = false; };
  }, [getToken, tipo, asunto]);

  const textoBajo = texto.toLowerCase();
  const recomendadas = useMemo(() => (rutas || [])
    .filter((r) => r.id !== automatica)
    .map((r) => ({ r, p: puntuarRuta(r, tipo, textoBajo) }))
    .filter((x) => x.p > 1)
    .sort((a, b) => b.p - a.p).slice(0, 3).map((x) => x.r), [rutas, tipo, textoBajo, automatica]);
  const resto = (rutas || []).filter((r) => !recomendadas.includes(r)).sort((a, b) => t(a.nombre).localeCompare(t(b.nombre)));
  const auto = (rutas || []).find((r) => r.id === automatica) || null;
  const elegida = value === "" ? auto : (rutas || []).find((r) => r.id === value) || null;
  const mejor = !auto && value === "" ? recomendadas[0] : null;

  if (rutas && rutas.length === 0) return null;
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <label htmlFor="ruta-al-crear" className="text-xs font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1.5"><Route size={13} className="text-red-500" />{t("Ruta de tramitación")}</label>
      <select id="ruta-al-crear" value={value} onChange={(e) => onChange(e.target.value)} disabled={!rutas}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500/20">
        <option value="">{auto ? t("Automática: {nombre}", { nombre: t(auto.nombre) }) : t("Automática (este tipo de asunto aún no tiene ruta)")}</option>
        {auto && <option value="ninguna">{t("Sin ruta (etapas generales del tipo)")}</option>}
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
        <p className="text-[11px] text-slate-400">{t("Cada tipo de asunto puede tener su ruta (Configurar → Ruta por tipo de asunto). También se puede elegir después, en la ficha.")}</p>
      )}
    </div>
  );
}
