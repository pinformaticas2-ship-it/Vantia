import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import ElfoRegalo from "./ElfoRegalo";
import { useAuth, useUser } from "@clerk/clerk-react";
import { apiFetch } from "../lib/api";
import { t } from "../lib/i18n";
import { useLocation } from "react-router-dom";
import { useFiestasActivas } from "../lib/preferencias";

// Decoración de Navidad del dashboard (2 dic → 6 ene, cada año, en hora de Madrid):
//  · 2–23 dic   Navidad: nieve, guirnalda de luces, gorro de Papá Noel en el
//               asistente y cuenta atrás para Nochebuena. Una vez al día entra un
//               elfo corriendo con un regalo (components/ElfoRegalo.tsx), hasta el 30 dic.
//  · 22 dic     Lotería de Navidad: además, bolas rodando y, junto al saludo, un bombo. Al hacer
//               clic gira rápido y suelta tu número de la suerte (fijo para cada
//               persona ese año), que se puede compartir en el chat para la porra.
//               El cartel va en directo durante el sorteo (9:00–14:00) con enlace a RTVE.
//  · 24 dic     Nochebuena: además, el trineo de Papá Noel cruza la cabecera.
//  · 25 dic     Navidad (día): como Nochebuena, con "¡Feliz Navidad!".
//  · 26–30 dic  Entre fiestas: nieve, luces y cuenta atrás para Nochevieja.
//  · 28 dic     Santos Inocentes: un monigote de papel pegado en el panel que
//               se despega con un clic (y ya no vuelve ese año).
//  · 31 dic     Nochevieja: luces doradas, fuegos artificiales, gorro de fiesta
//               y cuenta atrás hasta las campanadas. Desde las 23:45 salen las
//               12 uvas, y en el primer minuto del año se "comen" una por
//               campanada (cada 3 s).
//  · 1–5 ene    Año nuevo: confeti y "¡Feliz Año!" (fuegos solo el día 1).
//  · 6 ene      Reyes: estrella de Belén, los tres Reyes Magos en camello
//               cruzando la cabecera y corona en el asistente.
// Para previsualizar un día concreto: añadir ?fecha=2026-12-24 a la URL
// (y &hora=23:59:30 para probar las campanadas).

export type Fiesta = "navidad" | "loteria" | "inocentes" | "nochebuena" | "navidad-dia" | "entre-fiestas" | "nochevieja" | "anonuevo" | "reyes";

type Hoy = { y: number; m: number; d: number };

function hoyMadrid(): Hoy {
  try {
    const f = new URLSearchParams(window.location.search).get("fecha");
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) {
      const [y, m, d] = f.split("-").map(Number);
      return { y, m, d };
    }
  } catch { /* sin window */ }
  const [y, m, d] = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date()).split("-").map(Number);
  return { y, m, d };
}

// Hora en Madrid (segundos desde medianoche). Con ?hora=HH:MM[:SS] arranca en
// esa hora y avanza con el reloj, para probar las campanadas.
const relojMadrid = () => {
  const [h, m, s] = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .format(new Date()).split(":").map(Number);
  return h * 3600 + m * 60 + s;
};
let desfaseHora: number | null = null;
function segundosMadrid(): number {
  if (desfaseHora === null) {
    desfaseHora = 0;
    try {
      const h = new URLSearchParams(window.location.search).get("hora");
      if (h && /^\d{1,2}:\d{2}(:\d{2})?$/.test(h)) {
        const [hh, mm, ss = 0] = h.split(":").map(Number);
        desfaseHora = hh * 3600 + mm * 60 + ss - relojMadrid();
      }
    } catch { /* sin window */ }
  }
  return (((relojMadrid() + desfaseHora) % 86400) + 86400) % 86400;
}

export function getFiesta(hoy: Hoy = hoyMadrid()): Fiesta | null {
  const { m, d } = hoy;
  if (m === 12) {
    if (d === 22) return "loteria";
    if (d === 28) return "inocentes";
    if (d >= 2 && d <= 23) return "navidad";
    if (d === 24) return "nochebuena";
    if (d === 25) return "navidad-dia";
    if (d >= 26 && d <= 30) return "entre-fiestas";
    if (d === 31) return "nochevieja";
  }
  if (m === 1) {
    if (d >= 1 && d <= 5) return "anonuevo";
    if (d === 6) return "reyes";
  }
  return null;
}

const diasHasta = (hoy: Hoy, m: number, d: number) =>
  Math.round((Date.UTC(hoy.y, m - 1, d) - Date.UTC(hoy.y, hoy.m - 1, hoy.d)) / 86_400_000);

// Pseudoaleatorio estable (misma nieve en cada render)
const rnd = (i: number, s: number) => {
  const x = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

const ESTILOS = `
  @keyframes vn-caer {
    0%   { transform: translate3d(0, -24px, 0) rotate(0deg); }
    100% { transform: translate3d(var(--dx), 320px, 0) rotate(var(--giro)); }
  }
  @keyframes vn-parpadeo {
    0%, 100% { opacity: 1; }
    50%      { opacity: .35; }
  }
  @keyframes vn-cruzar {
    0%        { transform: translateX(0); }
    60%, 100% { transform: translateX(calc(-100vw - 360px)); }
  }
  @keyframes vn-flotar {
    0%, 100% { transform: translateY(0); }
    50%      { transform: translateY(8px); }
  }
  @keyframes vn-paso {
    0%, 100% { transform: translateY(0) rotate(-1deg); }
    50%      { transform: translateY(-2px) rotate(1deg); }
  }
  @keyframes vn-estallido {
    0%        { transform: rotate(var(--a)) translateY(0) scale(1); opacity: 0; }
    6%        { opacity: 1; }
    55%       { transform: rotate(var(--a)) translateY(var(--r)) scale(.5); opacity: 0; }
    100%      { transform: rotate(var(--a)) translateY(var(--r)) scale(.5); opacity: 0; }
  }
  @keyframes vn-brillo {
    0%, 100% { transform: scale(1); opacity: .85; }
    50%      { transform: scale(1.18); opacity: 1; }
  }
  .vn-copo     { animation: vn-caer linear infinite; }
  .vn-bombilla { animation: vn-parpadeo 1.6s ease-in-out infinite; }
  .vn-cruzar   { animation: vn-cruzar linear infinite; }
  .vn-flotar   { animation: vn-flotar 1.8s ease-in-out infinite; }
  .vn-paso     { animation: vn-paso .9s ease-in-out infinite; transform-origin: bottom center; }
  .vn-chispa   { animation: vn-estallido 2.6s ease-out infinite; }
  @keyframes vn-girar { to { transform: rotate(360deg); } }
  @keyframes vn-despegar {
    0%   { transform: rotate(-8deg); opacity: 1; }
    20%  { transform: translate(-6px, -10px) rotate(-22deg); opacity: 1; }
    100% { transform: translate(40px, 520px) rotate(70deg); opacity: 0; }
  }
  .vn-girar    { animation: vn-girar 4s linear infinite; transform-origin: center; transform-box: fill-box; }
  .vn-rodar    { animation: vn-girar 1.4s linear infinite reverse; }
  @keyframes vn-bola-cae { 0% { transform: translateY(0) scale(.6); opacity: 0; } 25% { opacity: 1; } 70% { transform: translateY(34px) scale(1); } 85% { transform: translateY(26px); } 100% { transform: translateY(34px); } }
  .vn-bola-cae { animation: vn-bola-cae .8s ease-in forwards; }
  @keyframes vn-decimo { from { transform: translate(-50%, -6px); opacity: 0; } to { transform: translate(-50%, 0); opacity: 1; } }
  .vn-decimo { animation: vn-decimo .25s ease-out; }
  .vn-despegar { animation: vn-despegar 1.1s ease-in forwards; }
  /* Balanceo del elfo colgado (mismas clases que la araña de Halloween) */
  @keyframes vantia-spider-drop {
    0%, 100% { transform: translateY(0); }
    50%      { transform: translateY(26px); }
  }
  @keyframes vantia-spider-sway {
    0%, 100% { transform: rotate(-3deg); }
    50%      { transform: rotate(3deg); }
  }
  .vantia-spider-sway { animation: vantia-spider-sway 5s ease-in-out infinite; }
  .vantia-spider-drop { animation: vantia-spider-drop 4s ease-in-out infinite; }
  .vantia-spider { cursor: grab; touch-action: none; }
  .vantia-spider:active { cursor: grabbing; }
  .vn-brillo   { animation: vn-brillo 2.4s ease-in-out infinite; transform-origin: center; transform-box: fill-box; }
  @media (prefers-reduced-motion: reduce) {
    .vn-animado { display: none; }
    .vn-bombilla, .vn-brillo, .vn-girar, .vantia-spider-sway, .vantia-spider-drop { animation: none; }
  }
`;

const PALETAS: Record<"navidad" | "fiesta" | "reyes", string[]> = {
  navidad: ["#ef4444", "#fbbf24", "#22c55e", "#3b82f6"],
  fiesta: ["#fbbf24", "#e2e8f0", "#f59e0b", "#94a3b8"],
  reyes: ["#fbbf24", "#8b5cf6", "#f59e0b", "#0ea5e9"],
};

// Cada persona puede quitar la decoración en Ajustes → Apariencia (activada por defecto).
export function NavidadDecor() { return useFiestasActivas() ? <NavidadDecorInterno /> : null; }
export function FiestaCartel() { return useFiestasActivas() ? <FiestaCartelInterno /> : null; }
export function GorroAsistente(props: { className?: string }) { return useFiestasActivas() ? <GorroAsistenteInterno {...props} /> : null; }

function NavidadDecorInterno() {
  const fiesta = useMemo(() => getFiesta(), []);
  if (!fiesta) return null;

  const paleta = fiesta === "nochevieja" || fiesta === "anonuevo" ? PALETAS.fiesta : fiesta === "reyes" ? PALETAS.reyes : PALETAS.navidad;
  const nieve = fiesta === "navidad" || fiesta === "loteria" || fiesta === "nochebuena" || fiesta === "navidad-dia" || fiesta === "entre-fiestas" || fiesta === "inocentes";
  const trineo = fiesta === "nochebuena" || fiesta === "navidad-dia";
  const fuegos = fiesta === "nochevieja" || (fiesta === "anonuevo" && hoyMadrid().d === 1);
  const confeti = fiesta === "anonuevo";

  return (
    <>
      <style>{ESTILOS}</style>
      <Guirnalda colores={paleta} />
      {nieve && <Caida tipo="nieve" />}
      {confeti && <Caida tipo="confeti" />}
      {fuegos && <FuegosArtificiales intensos={fiesta === "nochevieja"} />}
      {trineo && <Trineo />}
      {fiesta === "reyes" && <ReyesMagos />}
      {fiesta !== "nochevieja" && fiesta !== "anonuevo" && fiesta !== "reyes" && <ElfoRegalo />}
      {fiesta === "loteria" && <Loteria />}
      {fiesta === "inocentes" && <Monigote />}
    </>
  );
}

// ── Guirnalda de luces pegada arriba del panel ──────────────────────────────
function Guirnalda({ colores }: { colores: string[] }) {
  // Se cuelga del panel con scroll para que quede pegada a su borde superior
  // aunque el dashboard tenga padding y ancho máximo.
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  useEffect(() => { setPanel(document.getElementById("dashboard-content")); }, []);

  const tramos = Array.from({ length: 32 }, (_, s) => (
    <svg key={s} width="120" height="38" viewBox="0 0 120 38" className="shrink-0" aria-hidden="true">
      <path d="M0 4 Q60 22 120 4" stroke="#14532d" strokeWidth="1.4" fill="none" />
      {[[24, 9.8], [60, 13], [96, 9.8]].map(([x, y], j) => {
        const k = s * 3 + j;
        const c = colores[k % colores.length];
        return (
          <g key={j}>
            <rect x={x - 2.2} y={y - 1} width="4.4" height="3.6" rx="1" fill="#334155" />
            <ellipse
              className="vn-bombilla"
              cx={x} cy={y + 8} rx="3.4" ry="5.4" fill={c}
              style={{ animationDelay: `${(k % 4) * 0.4}s`, filter: `drop-shadow(0 0 4px ${c})` }}
            />
            <ellipse cx={x - 1.1} cy={y + 6} rx=".9" ry="1.8" fill="#fff" opacity=".55" />
          </g>
        );
      })}
    </svg>
  ));

  const tira = (
    <div aria-hidden="true" style={{ marginTop: 0 }} className="pointer-events-none absolute inset-x-0 top-0 z-[15] flex h-10 select-none overflow-hidden">
      {tramos}
    </div>
  );
  return panel ? createPortal(tira, panel) : tira;
}

// ── Nieve / confeti cayendo por la cabecera ──────────────────────────────────
function Caida({ tipo }: { tipo: "nieve" | "confeti" }) {
  const piezas = useMemo(() => Array.from({ length: tipo === "nieve" ? 38 : 46 }, (_, i) => ({
    left: rnd(i, 1) * 100,
    tam: tipo === "nieve" ? 9 + rnd(i, 2) * 9 : 6 + rnd(i, 2) * 5,
    dur: (tipo === "nieve" ? 9 : 6) + rnd(i, 3) * 7,
    delay: -rnd(i, 4) * 16,
    dx: (rnd(i, 5) - 0.5) * 80,
    giro: (rnd(i, 6) - 0.5) * (tipo === "nieve" ? 360 : 1080),
    forma: Math.floor(rnd(i, 7) * 3),
    color: ["#ef4444", "#fbbf24", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"][Math.floor(rnd(i, 8) * 6)],
  })), [tipo]);

  return (
    <div
      aria-hidden="true"
      style={{ marginTop: 0, maskImage: "linear-gradient(to bottom, black 55%, transparent)", WebkitMaskImage: "linear-gradient(to bottom, black 55%, transparent)" }}
      className="vn-animado pointer-events-none absolute inset-x-0 top-0 z-10 h-80 select-none overflow-hidden"
    >
      {piezas.map((p, i) => (
        <span
          key={i}
          className="vn-copo absolute top-0"
          style={{
            left: `${p.left}%`,
            animationDuration: `${p.dur}s`,
            animationDelay: `${p.delay}s`,
            ["--dx" as string]: `${p.dx}px`,
            ["--giro" as string]: `${p.giro}deg`,
          }}
        >
          {tipo === "nieve" ? (
            <span className="block leading-none text-sky-300/80" style={{ fontSize: p.tam }}>{["❄", "❅", "❆"][p.forma]}</span>
          ) : (
            <span
              className="block"
              style={{
                width: p.forma === 2 ? p.tam : p.tam * 0.6,
                height: p.forma === 2 ? p.tam : p.tam * 1.4,
                borderRadius: p.forma === 2 ? 9999 : 1.5,
                background: p.color,
              }}
            />
          )}
        </span>
      ))}
    </div>
  );
}

// ── Fuegos artificiales ──────────────────────────────────────────────────────
function FuegosArtificiales({ intensos }: { intensos: boolean }) {
  const todos = [
    { left: 38, top: 40, color: "#fbbf24", delay: 0, r: -46 },
    { left: 62, top: 26, color: "#ef4444", delay: -0.9, r: -38 },
    { left: 50, top: 70, color: "#38bdf8", delay: -1.7, r: -34 },
    { left: 76, top: 56, color: "#a855f7", delay: -0.4, r: -42 },
    { left: 26, top: 80, color: "#22c55e", delay: -2.1, r: -30 },
  ];
  const estallidos = intensos ? todos : todos.slice(0, 2);
  return (
    <div aria-hidden="true" style={{ marginTop: 0 }} className="vn-animado pointer-events-none absolute inset-x-0 top-0 z-10 h-36 select-none overflow-hidden">
      {estallidos.map((e, i) => (
        <div key={i} className="absolute" style={{ left: `${e.left}%`, top: e.top }}>
          {Array.from({ length: 14 }, (_, j) => (
            <span
              key={j}
              className="vn-chispa absolute block h-1.5 w-1.5 rounded-full"
              style={{
                background: e.color,
                boxShadow: `0 0 6px ${e.color}`,
                animationDelay: `${e.delay}s`,
                ["--a" as string]: `${(360 / 14) * j}deg`,
                ["--r" as string]: `${e.r}px`,
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Trineo de Papá Noel cruzando la cabecera ─────────────────────────────────
function Reno({ x, rudolph = false, retraso }: { x: number; rudolph?: boolean; retraso: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <g className="vn-flotar" style={{ animationDelay: `${retraso}s` }}>
        {/* Cuernos */}
        <path d="M4 15 L5 8 M5 11 L8 9 M5 9.5 L3 6.5 M1.5 15 L0 9 M0.5 12 L-2.5 10" stroke="#78350f" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        {/* Patas al galope */}
        <path d="M8 33 L3 39 M11 34 L8 41 M21 33 L27 38 M24 33 L30 36" stroke="#78350f" strokeWidth="2" strokeLinecap="round" />
        {/* Cuerpo, cuello y cabeza */}
        <ellipse cx="15" cy="29" rx="11" ry="5.5" fill="#92400e" />
        <path d="M4 27 L1 18 L6 17 L10 26 Z" fill="#92400e" />
        <ellipse cx="2.5" cy="17.5" rx="5" ry="3.2" fill="#92400e" />
        <path d="M26 27 Q30 25 29 22" stroke="#92400e" strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="2.5" cy="16.5" r=".8" fill="#1c1917" />
        <circle cx="-2.3" cy="18" r={rudolph ? 2 : 1.3} fill={rudolph ? "#ef4444" : "#292524"} style={rudolph ? { filter: "drop-shadow(0 0 3px #ef4444)" } : undefined} />
        {/* Arnés */}
        <path d="M7 25 L12 33" stroke="#b91c1c" strokeWidth="1.6" />
      </g>
    </g>
  );
}

function Trineo() {
  return (
    <div aria-hidden="true" style={{ marginTop: 0 }} className="vn-animado pointer-events-none absolute inset-x-0 top-0 z-10 h-28 select-none overflow-hidden">
      <div className="vn-cruzar absolute left-full top-3" style={{ animationDuration: "30s", animationDelay: "-25s" }}>
        <svg width="260" height="64" viewBox="-6 0 266 64">
          {/* Riendas */}
          <path d="M6 26 Q60 34 98 27 Q140 34 176 30" stroke="#78350f" strokeWidth=".9" fill="none" />
          <Reno x={0} rudolph retraso={0} />
          <Reno x={46} retraso={-0.3} />
          <Reno x={92} retraso={-0.6} />
          <g className="vn-flotar" style={{ animationDelay: "-0.9s" }}>
            <g transform="translate(150 0)">
              {/* Saco de regalos */}
              <circle cx="50" cy="20" r="10" fill="#a16207" />
              <path d="M44 12 Q50 8 56 12" stroke="#78350f" strokeWidth="1.5" fill="none" />
              <rect x="40" y="6" width="7" height="7" rx="1" fill="#22c55e" />
              <rect x="50" y="4" width="6" height="8" rx="1" fill="#3b82f6" />
              {/* Papá Noel */}
              <path d="M18 34 Q20 18 30 18 Q40 18 41 34 Z" fill="#dc2626" />
              <circle cx="28" cy="12" r="5.5" fill="#fcd9b6" />
              <path d="M22.5 13 Q28 26 33.5 13 Q28 16 22.5 13 Z" fill="#fff" />
              <path d="M22.5 10 Q25 1 33 3 L38 8 L33.5 9.5 Z" fill="#dc2626" />
              <rect x="22" y="8.5" width="12" height="3" rx="1.5" fill="#fff" />
              <circle cx="38.5" cy="8.5" r="2.3" fill="#fff" />
              <path d="M20 24 L14 29" stroke="#dc2626" strokeWidth="3.5" strokeLinecap="round" />
              {/* Trineo */}
              <path d="M8 26 L64 24 Q68 24 66 31 L62 42 L18 42 Q8 42 8 33 Z" fill="#b91c1c" />
              <path d="M10 29 L64 27" stroke="#fbbf24" strokeWidth="1.6" />
              <path d="M22 42 L20 48 M52 42 L54 48" stroke="#fbbf24" strokeWidth="1.8" />
              <path d="M4 48 L62 48 Q70 48 68 40" stroke="#fbbf24" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              <path d="M4 48 Q0 48 1 44" stroke="#fbbf24" strokeWidth="2.2" fill="none" strokeLinecap="round" />
            </g>
          </g>
          {/* Estela de purpurina */}
          {[[224, 40, 1.8], [236, 34, 1.3], [246, 44, 1.1], [254, 37, .9]].map(([x, y, r], i) => (
            <circle key={i} cx={x} cy={y} r={r} fill="#fbbf24" className="vn-bombilla" style={{ animationDelay: `${-i * 0.3}s` }} />
          ))}
        </svg>
      </div>
    </div>
  );
}

// ── Reyes Magos en camello siguiendo la estrella ─────────────────────────────
const REYES = [
  { nombre: "Melchor", piel: "#f1c27d", barba: "#f8fafc", manto: "#7c3aed", regalo: "#fbbf24" },
  { nombre: "Gaspar", piel: "#f1c27d", barba: "#92400e", manto: "#16a34a", regalo: "#e11d48" },
  { nombre: "Baltasar", piel: "#7c4a2d", barba: "#1c1917", manto: "#dc2626", regalo: "#0ea5e9" },
];

function ReyEnCamello({ x, rey, retraso }: { x: number; rey: typeof REYES[number]; retraso: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <g className="vn-paso" style={{ animationDelay: `${retraso}s` }}>
        {/* Patas */}
        <path d="M22 44 L21 62 M30 44 L32 62 M44 44 L43 62 M50 44 L53 62" stroke="#a16207" strokeWidth="3" strokeLinecap="round" />
        {/* Camello: cabeza, cuello, cuerpo con dos jorobas y cola */}
        <ellipse cx="8" cy="20" rx="6.5" ry="3.6" fill="#b45309" />
        <path d="M10 21 Q16 23 18 36 L25 36 Q20 22 14 18 Z" fill="#b45309" />
        <path d="M18 36 Q19 28 27 28 Q31 18 36 27 Q41 20 47 28 Q55 29 55 37 Q55 44 48 44 L23 44 Q18 44 18 36 Z" fill="#b45309" />
        <path d="M55 33 Q59 37 57 43" stroke="#b45309" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <circle cx="5.5" cy="19" r=".8" fill="#1c1917" />
        {/* Manta de montar */}
        <path d="M27 31 L44 31 L45 40 L26 40 Z" fill={rey.manto} opacity=".85" />
        <path d="M26 40 L45 40" stroke="#fbbf24" strokeWidth="1.2" />
        {/* Rey */}
        <path d="M29 31 L42 31 L39 12 L32 12 Z" fill={rey.manto} />
        <path d="M33 12 L35.5 31 L38 12 Z" fill="#fbbf24" opacity=".7" />
        <circle cx="35.5" cy="8.5" r="3.8" fill={rey.piel} />
        <path d="M32 9.5 Q35.5 17 39 9.5 Q35.5 11 32 9.5 Z" fill={rey.barba} />
        <path d="M31.8 6 L32 1.5 L33.8 3.6 L35.5 0 L37.2 3.6 L39 1.5 L39.2 6 Z" fill="#fbbf24" />
        <circle cx="35.5" cy="4.5" r=".8" fill="#ef4444" />
        {/* Regalo en las manos */}
        <rect x="27" y="17" width="5" height="5" rx=".8" fill={rey.regalo} />
        <path d="M29.5 17 L29.5 22" stroke="#fff" strokeWidth=".7" />
      </g>
    </g>
  );
}

function ReyesMagos() {
  return (
    <>
      {/* Estrella de Belén */}
      <div aria-hidden="true" style={{ marginTop: 0 }} className="pointer-events-none absolute left-[46%] top-7 z-10 select-none">
        <svg width="90" height="60" viewBox="0 0 90 60">
          <defs>
            <linearGradient id="vn-cola" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#fbbf24" stopOpacity="0" />
              <stop offset="1" stopColor="#fbbf24" stopOpacity=".7" />
            </linearGradient>
          </defs>
          <path d="M8 40 Q40 30 66 22 L68 26 Q40 34 8 40 Z" fill="url(#vn-cola)" />
          <g className="vn-brillo" style={{ filter: "drop-shadow(0 0 6px #fbbf24)" }}>
            <path d="M68 6 L71 20 L84 23 L71 26 L68 40 L65 26 L52 23 L65 20 Z" fill="#fbbf24" />
            <circle cx="68" cy="23" r="2.5" fill="#fff" />
          </g>
        </svg>
      </div>
      <div aria-hidden="true" style={{ marginTop: 0 }} className="vn-animado pointer-events-none absolute inset-x-0 top-0 z-10 h-28 select-none overflow-hidden">
        <div className="vn-cruzar absolute left-full top-6" style={{ animationDuration: "70s", animationDelay: "-62s" }}>
          <svg width="230" height="66" viewBox="-2 0 232 66">
            {REYES.map((rey, i) => (
              <ReyEnCamello key={rey.nombre} x={i * 74} rey={rey} retraso={-i * 0.3} />
            ))}
          </svg>
        </div>
      </div>
    </>
  );
}

// ── Lotería de Navidad: bombo girando y bolas rodando ────────────────────────
function Bola({ n, tam }: { n: string; tam: number }) {
  return (
    <svg width={tam} height={tam} viewBox="0 0 24 24" className="vn-rodar">
      <circle cx="12" cy="12" r="11" fill="#fff" stroke="#d4a017" strokeWidth="1.5" />
      <circle cx="12" cy="12" r="7" fill="#fef3c7" />
      <text x="12" y="15.2" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#92400e" fontFamily="system-ui, sans-serif">{n}</text>
      <ellipse cx="8" cy="7" rx="3" ry="1.6" fill="#fff" opacity=".8" />
    </svg>
  );
}

// Número de la suerte de cada persona: 5 cifras, siempre el mismo para esa
// persona ese año (sale de su id), así cada uno tiene "su" número para la porra.
function numeroDeLaSuerte(userId: string, y: number): string {
  let h = 2166136261;
  for (const ch of `${userId}|${y}|loteria`) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return String((h >>> 0) % 100000).padStart(5, "0");
}

// Bombo pequeño junto al cartel del saludo (solo en el inicio, sin tapar nada).
function BomboLoteria() {
  const { user } = useUser();
  const { getToken } = useAuth();
  const y = hoyMadrid().y;
  const numero = useMemo(() => numeroDeLaSuerte(user?.id || "anonimo", y), [user?.id, y]);
  const [fase, setFase] = useState<"quieto" | "girando" | "cayendo" | "visto">("quieto");
  const [canales, setCanales] = useState<{ id: string; nombre: string }[] | null>(null);
  const [enviado, setEnviado] = useState<string>("");
  const [error, setError] = useState("");

  const girar = () => {
    if (fase === "girando" || fase === "cayendo") return;
    setEnviado(""); setError(""); setCanales(null);
    setFase("girando");
    setTimeout(() => setFase("cayendo"), 1700);
    setTimeout(() => setFase("visto"), 2500);
  };
  const elegirCanal = async () => {
    setError("");
    const r = await apiFetch("/api/chat/canales", { getToken }).catch(() => null);
    const lista: any[] = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : [];
    setCanales(lista
      .map((c) => ({ id: c.id, nombre: c.tipo === "directo" ? (c.dm_target_user_name || c.nombre) : `# ${c.nombre}`, dm: c.tipo === "directo" }))
      .sort((a, b) => Number(a.dm) - Number(b.dm))
      .slice(0, 12));
  };
  const compartir = async (c: { id: string; nombre: string }) => {
    setError("");
    const r = await apiFetch(`/api/chat/canales/${c.id}/mensajes`, {
      getToken, method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contenido: t("Mi número para la porra de la Lotería de Navidad es el {n}. ¡Suerte a todos!", { n: numero }) }),
    }).catch(() => null);
    if (r && r.success !== false && !r.error) { setEnviado(c.nombre); setCanales(null); }
    else setError(r?.error || t("No se pudo enviar el mensaje."));
  };

  return (
      <div className="relative z-30 shrink-0 select-none">
        <button type="button" onClick={girar} title={t("Gira el bombo")} aria-label={t("Gira el bombo y descubre tu número de la suerte")}
          className="group relative block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
          <svg width="34" height="36" viewBox="0 0 62 66" className="transition-transform group-hover:scale-110">
            {/* Soporte */}
            <path d="M14 62 L31 34 L48 62" stroke="#a16207" strokeWidth="3" fill="none" strokeLinecap="round" />
            <path d="M8 63 L54 63" stroke="#a16207" strokeWidth="3" strokeLinecap="round" />
            {/* Bombo dorado girando, con bolas dentro (rápido al hacer clic) */}
            <g className="vn-girar" style={fase === "girando" ? { animationDuration: ".35s" } : undefined}>
              <circle cx="31" cy="30" r="22" fill="#fef3c7" fillOpacity=".5" stroke="#d4a017" strokeWidth="2.5" />
              {[0, 30, 60, 90, 120, 150].map((a) => (
                <line key={a} x1="31" y1="8" x2="31" y2="52" stroke="#d4a017" strokeWidth="1.1" transform={`rotate(${a} 31 30)`} />
              ))}
              {[[24, 36], [36, 40], [30, 22], [40, 28], [22, 26]].map(([x, yy], i) => (
                <circle key={i} cx={x} cy={yy} r="3.2" fill="#fff" stroke="#d4a017" strokeWidth=".8" />
              ))}
            </g>
            <circle cx="31" cy="30" r="3" fill="#a16207" />
          </svg>
          {fase === "quieto" && (
            <span className="pointer-events-none absolute left-full top-1/2 ml-1.5 -translate-y-1/2 whitespace-nowrap rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 opacity-0 ring-1 ring-amber-200 transition-opacity group-hover:opacity-100">
              {t("¡Gíralo!")}
            </span>
          )}
        </button>
        {fase === "cayendo" && (
          <div className="vn-bola-cae pointer-events-none absolute left-[9px] top-[18px]"><Bola n="" tam={16} /></div>
        )}
        {fase === "visto" && (
          <div className="vn-decimo absolute left-1/2 top-[44px] w-64 -translate-x-1/2 rounded-xl border border-amber-300 bg-[#fffaf0] p-3 text-center shadow-lg">
            <button type="button" onClick={() => setFase("quieto")} className="absolute right-2 top-1.5 text-slate-400 hover:text-slate-700" aria-label={t("Cerrar")}>×</button>
            <p className="text-[11px] font-medium text-amber-700">{t("Tu número de la suerte")}</p>
            <p className="my-1 font-mono text-3xl font-bold tracking-[0.18em] text-amber-900">{numero}</p>
            <p className="text-[11px] leading-snug text-slate-500">{t("Es tuyo todo el año: el mismo cada vez que gires el bombo.")}</p>
            {enviado ? (
              <p className="mt-2 text-xs font-medium text-emerald-700">{t("Enviado a {c}", { c: enviado })}</p>
            ) : canales ? (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-white text-left">
                {canales.length === 0 && <p className="px-3 py-2 text-xs text-slate-500">{t("No tienes conversaciones en el chat.")}</p>}
                {canales.map((c) => (
                  <button key={c.id} type="button" onClick={() => void compartir(c)} className="block w-full truncate px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-amber-50">{c.nombre}</button>
                ))}
              </div>
            ) : (
              <button type="button" onClick={() => void elegirCanal()} className="mt-2 inline-flex items-center rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600">
                {t("Compartir en el chat para la porra")}
              </button>
            )}
            {error && <p className="peligro mt-1 text-xs text-red-600">{error}</p>}
          </div>
        )}
      </div>
  );
}

// Bolas de lotería que cruzan la cabecera (solo decoración y solo en el inicio,
// para no pasar por encima de las barras de botones de otras pantallas).
function Loteria() {
  const { pathname } = useLocation();
  if (pathname.replace(/\/+$/, "") !== "/dashboard") return null;
  return (
      <div aria-hidden="true" style={{ marginTop: 0 }} className="vn-animado pointer-events-none absolute inset-x-0 top-0 z-10 h-32 select-none overflow-hidden">
        <div className="vn-cruzar absolute left-full top-[16px] flex items-end gap-6" style={{ animationDuration: "24s", animationDelay: "-20s" }}>
          <Bola n="22" tam={18} />
          <Bola n="12" tam={16} />
          <Bola n="7" tam={17} />
        </div>
      </div>
  );
}

// Cartel del 22 de diciembre según la hora: antes, durante y después del sorteo.
function CartelLoteria({ base }: { base: string }) {
  const s = segundosMadrid();
  if (s < 9 * 3600) {
    return (
      <a href="https://www.rtve.es/play/videos/directo/canales-lineales/la-1/" target="_blank" rel="noopener noreferrer"
        className={`${base} bg-amber-50 text-amber-800 ring-1 ring-amber-300 hover:bg-amber-100`}>
        {t("Hoy a las 9:00, el Sorteo de Navidad")}
      </a>
    );
  }
  if (s < 14 * 3600) {
    return (
      <a href="https://www.rtve.es/play/videos/directo/canales-lineales/la-1/" target="_blank" rel="noopener noreferrer"
        className={`${base} bg-white text-slate-800 ring-1 ring-red-200 hover:bg-red-50`}>
        <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-60" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-600" /></span>
        <span className="text-red-600">{t("En directo")}</span>
        <span className="font-normal text-slate-600">{t("Sorteo de Navidad · verlo en RTVE")}</span>
      </a>
    );
  }
  return (
    <a href="https://www.rtve.es/loterias/loteria-navidad/" target="_blank" rel="noopener noreferrer"
      className={`${base} bg-gradient-to-r from-amber-100 to-yellow-50 text-amber-800 ring-1 ring-amber-300 hover:from-amber-200`}>
      {t("Ya ha salido el Gordo: ¿te ha tocado?")}
    </a>
  );
}

// ── Santos Inocentes: monigote de papel que se despega con un clic ───────────
function Monigote() {
  const clave = `vantia-monigote-${hoyMadrid().y}`;
  const [estado, setEstado] = useState<"pegado" | "cayendo" | "fuera">(() => {
    try { return localStorage.getItem(clave) ? "fuera" : "pegado"; } catch { return "pegado"; }
  });
  if (estado === "fuera") return null;
  const despegar = () => {
    if (estado !== "pegado") return;
    setEstado("cayendo");
    try { localStorage.setItem(clave, "1"); } catch { /* sin almacenamiento */ }
    setTimeout(() => setEstado("fuera"), 1200);
  };
  return (
    <button
      type="button"
      onClick={despegar}
      title="¡Inocente! Haz clic para despegarlo"
      aria-label="Monigote de los Santos Inocentes: haz clic para despegarlo"
      style={{ marginTop: 0, transform: "rotate(-8deg)" }}
      className={`absolute right-3 top-24 z-30 cursor-pointer select-none drop-shadow-md ${estado === "cayendo" ? "vn-despegar pointer-events-none" : ""}`}
    >
      <svg width="58" height="78" viewBox="0 -4 60 84">
        <path
          d="M22 24 L38 24 L38 30 L52 40 L48 45 L38 38 L38 52 L44 76 L37 77 L30 56 L23 77 L16 76 L22 52 L22 38 L12 45 L8 40 L22 30 Z"
          fill="#fff" stroke="#cbd5e1" strokeWidth="1.2" strokeLinejoin="round"
        />
        <circle cx="30" cy="14" r="10" fill="#fff" stroke="#cbd5e1" strokeWidth="1.2" />
        <circle cx="26.5" cy="12.5" r="1.2" fill="#334155" />
        <circle cx="33.5" cy="12.5" r="1.2" fill="#334155" />
        <path d="M25.5 17 Q30 21 34.5 17" stroke="#334155" strokeWidth="1.2" fill="none" strokeLinecap="round" />
        {/* Celo */}
        <rect x="17" y="-3" width="26" height="9" rx="1" fill="#fde68a" opacity=".75" transform="rotate(-6 30 1)" />
      </svg>
    </button>
  );
}

// ── Uvas de las campanadas ───────────────────────────────────────────────────
function Uvas({ comidas }: { comidas: number }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`${12 - comidas} uvas por comer`}>
      {Array.from({ length: 12 }, (_, i) => (
        <span
          key={i}
          className="block h-2.5 w-2.5 rounded-full bg-lime-400 shadow-[inset_-1px_-1px_0_rgba(0,0,0,.18)] transition-all duration-300"
          style={i < comidas ? { transform: "scale(0)", opacity: 0 } : undefined}
        />
      ))}
    </span>
  );
}

// Primeros segundos del año: una uva por campanada, cada 3 s; luego "¡Feliz Año!"
function Campanadas({ seg, y, base }: { seg: number; y: number; base: string }) {
  if (seg >= 40) {
    return (
      <div className={`${base} bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-900 shadow-sm`}>
        <span className="text-base leading-none">🎉</span> ¡Feliz Año {y}!
      </div>
    );
  }
  const comidas = Math.min(12, Math.floor(seg / 3) + 1);
  return (
    <div className={`${base} bg-slate-900 text-amber-300 shadow-sm`}>
      <span className="text-base leading-none">🔔</span>
      {comidas < 12 ? `¡Campanada ${comidas}!` : `¡Feliz Año ${y}!`}
      <Uvas comidas={comidas} />
    </div>
  );
}

// ── Cartel junto al saludo ───────────────────────────────────────────────────

function FiestaCartelInterno() {
  const hoy = useMemo(() => hoyMadrid(), []);
  const fiesta = getFiesta(hoy);
  const [, refrescar] = useState(0);
  useEffect(() => {
    // Cada segundo en Nochevieja y el 1 de enero, por la cuenta atrás y las uvas
    if (fiesta === "loteria") { const t2 = setInterval(() => refrescar((n) => n + 1), 30000); return () => clearInterval(t2); }
    if (fiesta !== "nochevieja" && !(fiesta === "anonuevo" && hoy.d === 1)) return;
    const t = setInterval(() => refrescar((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [fiesta, hoy.d]);
  if (!fiesta) return null;

  const base = "flex items-center gap-1.5 rounded-xl px-3 py-1 text-sm font-semibold select-none";
  switch (fiesta) {
    case "navidad": {
      const n = diasHasta(hoy, 12, 24);
      return (
        <div className={`${base} bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200`}>
          <span className="text-base leading-none">🎄</span>
          {n === 1 ? "¡Mañana es Nochebuena!" : <>Faltan <span className="text-red-600">{n} días</span> para Nochebuena</>}
        </div>
      );
    }
    case "loteria":
      return <div className="flex items-center gap-2"><CartelLoteria base={base} /><BomboLoteria /></div>;
    case "inocentes":
      return (
        <div className={`${base} bg-sky-50 text-sky-700 ring-1 ring-sky-200`}>
          <span className="text-base leading-none">🤪</span> ¡Inocente, inocente!
        </div>
      );
    case "nochebuena":
      return (
        <div className={`${base} bg-gradient-to-r from-indigo-950 to-blue-900 text-amber-300 shadow-sm`}>
          <span className="vn-bombilla text-base leading-none">⭐</span> ¡Feliz Nochebuena!
        </div>
      );
    case "navidad-dia":
      return (
        <div className={`${base} bg-gradient-to-r from-red-600 to-red-500 text-white shadow-sm`}>
          <span className="text-base leading-none">🎅</span> ¡Feliz Navidad!
        </div>
      );
    case "entre-fiestas": {
      const n = diasHasta(hoy, 12, 31);
      return (
        <div className={`${base} bg-amber-50 text-amber-800 ring-1 ring-amber-200`}>
          <span className="text-base leading-none">🥂</span>
          {n === 1 ? "¡Mañana es Nochevieja!" : <>Faltan {n} días para Nochevieja</>}
        </div>
      );
    }
    case "nochevieja": {
      // Con la página abierta desde el día 31, pasada la medianoche
      const seg = segundosMadrid();
      if (seg < 6 * 3600) return <Campanadas seg={seg} y={hoy.y + 1} base={base} />;
      const quedan = 86400 - seg;
      const min = Math.ceil(quedan / 60);
      const h = Math.floor(min / 60);
      if (quedan <= 15 * 60) {
        return (
          <div className={`${base} bg-slate-900 text-amber-300 shadow-sm`}>
            <span className="text-base leading-none">🍇</span> ¡Preparad las uvas!
            <Uvas comidas={0} />
            <span className="font-normal tabular-nums text-slate-300">
              {Math.floor(quedan / 60)}:{String(quedan % 60).padStart(2, "0")}
            </span>
          </div>
        );
      }
      return (
        <div className={`${base} bg-slate-900 text-amber-300 shadow-sm`}>
          <span className="text-base leading-none">🍇</span> ¡Feliz Nochevieja!
          <span className="hidden font-normal text-slate-300 sm:inline">
            · {h > 0 ? `${h} h ${min % 60} min` : `${min} min`} para {hoy.y + 1}
          </span>
        </div>
      );
    }
    case "anonuevo": {
      // Primer minuto del año: una uva por campanada, cada 3 segundos
      const seg = segundosMadrid();
      if (hoy.d === 1 && seg < 40) return <Campanadas seg={seg} y={hoy.y} base={base} />;
      return (
        <div className={`${base} bg-gradient-to-r from-amber-400 to-yellow-300 text-slate-900 shadow-sm`}>
          <span className="text-base leading-none">🎉</span> ¡Feliz Año {hoy.y}!
        </div>
      );
    }
    case "reyes":
      return (
        <div className={`${base} bg-gradient-to-r from-violet-700 to-purple-600 text-amber-200 shadow-sm`}>
          <span className="text-base leading-none">👑</span> ¡Felices Reyes Magos!
        </div>
      );
  }
}

// ── Gorro para el botón del asistente IA ─────────────────────────────────────
function GorroAsistenteInterno({ className = "" }: { className?: string }) {
  const fiesta = useMemo(() => getFiesta(), []);
  if (!fiesta) return null;

  if (fiesta === "reyes") {
    return (
      <svg aria-hidden="true" viewBox="0 0 44 32" className={`drop-shadow ${className}`}>
        <path d="M4 28 L6 8 L14 18 L22 3 L30 18 L38 8 L40 28 Z" fill="#fbbf24" stroke="#b45309" strokeWidth="1.2" strokeLinejoin="round" />
        <rect x="4" y="24" width="36" height="5" rx="1.5" fill="#f59e0b" />
        <circle cx="6" cy="7" r="2" fill="#fde68a" /><circle cx="22" cy="2.5" r="2" fill="#fde68a" /><circle cx="38" cy="7" r="2" fill="#fde68a" />
        <circle cx="13" cy="26.5" r="1.6" fill="#ef4444" /><circle cx="22" cy="26.5" r="1.6" fill="#3b82f6" /><circle cx="31" cy="26.5" r="1.6" fill="#22c55e" />
      </svg>
    );
  }
  if (fiesta === "nochevieja" || fiesta === "anonuevo") {
    return (
      <svg aria-hidden="true" viewBox="0 0 40 44" className={`drop-shadow ${className}`}>
        <path d="M8 40 L20 7 L32 40 Z" fill="#1e293b" />
        <path d="M11.5 30 L28.5 30 M14.6 22 L25.4 22 M17.5 14 L22.5 14" stroke="#fbbf24" strokeWidth="2.4" />
        <ellipse cx="20" cy="40" rx="12.5" ry="3" fill="#fbbf24" />
        <circle cx="20" cy="6" r="4" fill="#fbbf24" />
        <path d="M17 3 L14 0 M23 3 L26 0 M20 2 L20 -1" stroke="#fde68a" strokeWidth="1.2" strokeLinecap="round" />
      </svg>
    );
  }
  // Gorro de Papá Noel
  return (
    <svg aria-hidden="true" viewBox="0 0 48 40" className={`drop-shadow ${className}`}>
      <path d="M8 30 C9 15 21 3 33 7 C41 10 44 19 42 28 L37 27 C37 21 34 17 30 17 C24 18 21 24 21 30 Z" fill="#dc2626" />
      <path d="M14 22 C17 14 24 9 31 10" stroke="#fff" strokeOpacity=".25" strokeWidth="2" fill="none" strokeLinecap="round" />
      <rect x="4" y="27" width="30" height="9" rx="4.5" fill="#fff" stroke="#e2e8f0" />
      <circle cx="41" cy="30" r="5" fill="#fff" stroke="#e2e8f0" />
    </svg>
  );
}
