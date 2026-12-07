import { useEffect, useState } from "react";
import { ScanLine } from "lucide-react";
import { t } from "../lib/i18n";

// ── Animación mientras se lee un DNI (07/12/2026) ───────────────────────────
// Va encima de la foto del anverso o del reverso, con el estilo de la app:
// una banda suave recorre el documento, unas esquinas finas lo encuadran y
// abajo una tarjeta blanca cuenta qué se está leyendo, con su progreso.

const PASOS_ANVERSO = ["Localizando el documento…", "Leyendo nombre y apellidos…", "Leyendo el número del DNI…", "Comprobando fechas…"];
const PASOS_REVERSO = ["Localizando el documento…", "Leyendo el domicilio…", "Leyendo la zona de lectura mecánica…", "Comprobando los datos…"];

const ESTILOS = `
  @keyframes edni-barrido { 0% { transform: translateY(-30%); } 100% { transform: translateY(330%); } }
  @keyframes edni-entra   { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes edni-texto   { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
  .edni-banda { animation: edni-barrido 2.4s cubic-bezier(.4,0,.2,1) infinite; }
  .edni-tarjeta { animation: edni-entra .3s ease-out both; }
  .edni-paso { animation: edni-texto .3s ease-out both; }
  @media (prefers-reduced-motion: reduce) {
    .edni-banda { animation: none; transform: translateY(120%); }
    .edni-tarjeta, .edni-paso { animation: none; }
  }
`;

function Esquina({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const lado = {
    tl: "left-0 top-0 border-l-2 border-t-2 rounded-tl-lg",
    tr: "right-0 top-0 border-r-2 border-t-2 rounded-tr-lg",
    bl: "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-lg",
    br: "right-0 bottom-0 border-r-2 border-b-2 rounded-br-lg",
  }[pos];
  return <span className={`absolute h-6 w-6 border-white ${lado}`} />;
}

export default function EscaneoDni({ cara = "anverso" }: { cara?: "anverso" | "reverso" }) {
  const pasos = cara === "reverso" ? PASOS_REVERSO : PASOS_ANVERSO;
  const [paso, setPaso] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setPaso((p) => Math.min(p + 1, pasos.length - 1)), 1800);
    return () => window.clearInterval(id);
  }, [pasos.length]);

  return (
    <div className="absolute inset-0 z-10 overflow-hidden" role="status" aria-live="polite" onClick={(e) => e.stopPropagation()}>
      <style>{ESTILOS}</style>
      <div className="absolute inset-0 bg-slate-900/20" />

      {/* La foto (mismo hueco que ocupa en la tarjeta): esquinas finas y una banda suave que la recorre */}
      <div className="absolute inset-x-4 bottom-4 top-16">
        <Esquina pos="tl" /><Esquina pos="tr" /><Esquina pos="bl" /><Esquina pos="br" />
        <div className="absolute inset-1 overflow-hidden rounded-lg">
          <div className="edni-banda absolute inset-x-0 top-0 h-1/3">
            <div className="h-full bg-gradient-to-b from-transparent via-white/10 to-white/30" />
            <div className="h-0.5 rounded-full bg-white shadow-[0_0_10px_2px_rgba(255,255,255,.85)]" />
          </div>
        </div>
      </div>

      {/* Qué se está leyendo: arriba, en el sitio de las etiquetas, sin tapar el documento */}
      <div className="edni-tarjeta absolute inset-x-3 top-3 overflow-hidden rounded-xl border border-white/60 bg-white/95 shadow-md shadow-slate-900/20 backdrop-blur">
        <div className="flex items-center gap-2.5 px-3 py-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600">
            <ScanLine size={15} className="animate-pulse" />
          </span>
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {cara === "reverso" ? t("Leyendo el reverso") : t("Leyendo el anverso")}
            </p>
            <p key={paso} className="edni-paso truncate text-[13px] font-semibold text-slate-800">{t(pasos[paso])}</p>
          </div>
          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-slate-400">{paso + 1}/{pasos.length}</span>
        </div>
        <div className="flex h-1 gap-px bg-slate-100">
          {pasos.map((_, i) => (
            <span key={i} className="relative flex-1 overflow-hidden">
              <span className="absolute inset-y-0 left-0 bg-red-600 transition-all duration-700 ease-out"
                style={{ width: i < paso ? "100%" : i === paso ? "60%" : "0%" }} />
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
