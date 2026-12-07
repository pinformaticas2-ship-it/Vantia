import { useEffect, useState } from "react";
import { ScanLine } from "lucide-react";
import { t } from "../lib/i18n";

// ── Animación mientras se lee un DNI (07/12/2026) ───────────────────────────
// Va encima de la foto del anverso o del reverso: un haz recorre el documento,
// las esquinas se ajustan a la tarjeta y abajo se cuenta qué se está leyendo.
// En vez de una rueda de carga, se ve que el DNI se está escaneando de verdad.

const PASOS_ANVERSO = ["Localizando el documento…", "Leyendo nombre y apellidos…", "Leyendo el número del DNI…", "Comprobando fechas…"];
const PASOS_REVERSO = ["Localizando el documento…", "Leyendo el domicilio…", "Leyendo la zona de lectura mecánica…", "Comprobando los datos…"];

const ESTILOS = `
  @keyframes edni-barrido { 0% { top: 4%; } 50% { top: 92%; } 100% { top: 4%; } }
  @keyframes edni-estela  { 0%, 100% { opacity: .0; } 50% { opacity: .55; } }
  @keyframes edni-esquina { 0%, 100% { transform: scale(1); opacity: .9; } 50% { transform: scale(.94); opacity: 1; } }
  @keyframes edni-punto   { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
  @keyframes edni-aparece { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  .edni-haz    { animation: edni-barrido 2.6s cubic-bezier(.45,.05,.55,.95) infinite; }
  .edni-rejilla{ animation: edni-estela 2.6s ease-in-out infinite; }
  .edni-esq    { animation: edni-esquina 1.6s ease-in-out infinite; }
  .edni-texto  { animation: edni-aparece .35s ease-out; }
  .edni-p1 { animation: edni-punto 1.2s infinite; }
  .edni-p2 { animation: edni-punto 1.2s .2s infinite; }
  .edni-p3 { animation: edni-punto 1.2s .4s infinite; }
  @media (prefers-reduced-motion: reduce) {
    .edni-haz { animation: none; top: 50%; }
    .edni-rejilla, .edni-esq, .edni-p1, .edni-p2, .edni-p3 { animation: none; }
  }
`;

function Esquina({ pos }: { pos: "tl" | "tr" | "bl" | "br" }) {
  const lado = {
    tl: "left-[7%] top-[12%] border-l-[3px] border-t-[3px] rounded-tl-xl",
    tr: "right-[7%] top-[12%] border-r-[3px] border-t-[3px] rounded-tr-xl",
    bl: "left-[7%] bottom-[12%] border-l-[3px] border-b-[3px] rounded-bl-xl",
    br: "right-[7%] bottom-[12%] border-r-[3px] border-b-[3px] rounded-br-xl",
  }[pos];
  return <span className={`edni-esq absolute h-9 w-9 border-white drop-shadow-[0_0_6px_rgba(255,255,255,.7)] ${lado}`} />;
}

export default function EscaneoDni({ cara = "anverso" }: { cara?: "anverso" | "reverso" }) {
  const pasos = cara === "reverso" ? PASOS_REVERSO : PASOS_ANVERSO;
  const [paso, setPaso] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setPaso((p) => Math.min(p + 1, pasos.length - 1)), 1700);
    return () => window.clearInterval(id);
  }, [pasos.length]);

  return (
    <div className="absolute inset-0 z-10 overflow-hidden" role="status" aria-live="polite" onClick={(e) => e.stopPropagation()}>
      <style>{ESTILOS}</style>
      {/* Velo para que destaque el haz */}
      <div className="absolute inset-0 bg-slate-950/45" />
      {/* Rejilla de lectura que aparece al paso del haz */}
      <div
        className="edni-rejilla absolute inset-0"
        style={{
          backgroundImage: "linear-gradient(rgba(255,255,255,.14) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.14) 1px, transparent 1px)",
          backgroundSize: "22px 22px",
        }}
      />
      <Esquina pos="tl" /><Esquina pos="tr" /><Esquina pos="bl" /><Esquina pos="br" />
      {/* Haz de escaneo con su estela */}
      <div className="edni-haz absolute inset-x-[5%] h-0">
        <div className="absolute inset-x-0 -top-16 h-16 bg-gradient-to-b from-transparent to-[#ab0433]/35" />
        <div className="absolute inset-x-0 -top-[1.5px] h-[3px] rounded-full bg-[#ff3d6e] shadow-[0_0_14px_4px_rgba(255,61,110,.75)]" />
      </div>
      {/* Qué se está leyendo */}
      <div className="absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-gradient-to-t from-black/80 via-black/50 to-transparent px-4 pb-4 pt-10 text-white">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ab0433] shadow-lg shadow-black/30"><ScanLine size={16} /></span>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-white/70">
            {t("Escaneando")}{" "}{cara === "reverso" ? t("reverso") : t("anverso")}
            <span className="edni-p1">.</span><span className="edni-p2">.</span><span className="edni-p3">.</span>
          </p>
          <p key={paso} className="edni-texto truncate text-sm font-semibold">{t(pasos[paso])}</p>
        </div>
      </div>
    </div>
  );
}
