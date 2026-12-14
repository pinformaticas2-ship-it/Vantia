import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../lib/i18n";

// ── El elfo de los regalos (Navidad, 14/12/2026) ───────────────────────────
// Sustituye al elfo colgado de la guirnalda, que acababa siendo repetitivo.
// Una vez al día (por navegador) entra corriendo por la esquina de abajo con
// un paquete. Si lo abres: confeti y una frase de despacho con chispa (una
// de 40, al azar cada vez). Si no le haces caso, se queda dando
// golpecitos con el pie y soltando indirectas. Con la «x» se va ofendido y no
// vuelve hasta mañana. Solo ocupa su propio sitio: no tapa botones.
// Para probarlo: ?elfo=1 en la URL (sale aunque ya haya venido hoy).

const FRASES = [
  "Hoy no vence ningún plazo… o eso creemos. Mira LexNET, valiente. 😏",
  "Este regalo tiene cláusula suelo. Pero muy sexy.",
  "Aviso legal: este elfo no se hace responsable de lo que firmes bajo el muérdago. 💋",
  "Lo que pasa en la cena de empresa prescribe a los tres meses. Mínimo.",
  "Te dejo una provisión de fondos… de besos. No reembolsable.",
  "Vi lo que buscaste en Google a las 2 de la madrugada. Secreto profesional. 🤐",
  "Este paquete llega sin acuse de recibo. Como tus mensajes al ex.",
  "Este año has sido más bueno que una conformidad en un juicio rápido.",
  "Papá Noel quiere demandar a los renos por despido improcedente. Llevo yo el caso.",
  "Dentro venía un «estimamos íntegramente la demanda». Imprímelo y enmárcalo.",
  "Regalo del día: cinco minutos sin que nadie te pregunte «¿cómo va lo mío?».",
  "El procurador dice que te quiere. Notificado y todo.",
  "Recurro tu cara de lunes. Pido expresa condena en costas.",
  "«In dubio, pro turrón». Coge otro trozo, jurisprudencia consolidada.",
  "Firmado digitalmente con amor. Y con el certificado caducado, como siempre.",
  "Te has ganado una vista: con tu cuñado, en Nochebuena y sin procurador.",
  "Si te portas mal, te mando a mediación con el Grinch.",
  "Dicen que los abogados no tenéis corazón. Mentira: lo tenéis en un expediente archivado.",
  "Hoy tienes vía libre para el quinto café. Medida cautelarísima.",
  "Ojo con la cena de Navidad: todo lo que digas podrá ser utilizado en tu contra.",
  "Contenido del paquete: una prórroga… de paciencia. Úsala con el cliente de siempre.",
  "Tu toga y tú sois la pareja más estable del despacho. Ni una crisis.",
  "Me han pedido que te diga que esa minuta tan apretada te queda de maravilla.",
  "Esto no es un regalo: es una entrega a cuenta. La factura llega en enero. 😘",
  "Hoy toca otrosí: otrosí digo que estás guapísimo/a.",
  "Contenido del paquete: un «no ha lugar»… a que trabajes tanto. 😘",
  "Esta Navidad, la única demanda que quiero es la tuya. 💋",
  "Prueba documental de que eres lo mejor del despacho. Adjunto número 1.",
  "Me declaro culpable de haberte traído el regalo más bonito. Sin atenuantes.",
  "Este regalo es como tus honorarios: pequeño por fuera, sorprendente por dentro.",
  "Te traigo una medida cautelar: prohibido estresarse hasta el día 7.",
  "Lo nuestro es como un contrato de arras: si te echas atrás, pierdes el turrón.",
  "El Grinch ha pedido justicia gratuita. Denegada, por antipático.",
  "Que conste en acta: hoy estás para notificarte en mano. 😏",
  "Este paquete incluye un poder especial… para irte antes sin dar explicaciones.",
  "Te concedo la tutela de mi corazón. Con rendición de cuentas anual. 💘",
  "Lo que hay dentro no pasa el control de legalidad. Por eso mola.",
  "Si el turrón fuera delito, tú tendrías antecedentes. Y yo también.",
  "Te invito a una vista oral… en el bar de enfrente. Sin toga.",
  "Ni recurso ni apelación: este abrazo es firme y ejecutable. 🤗",
];

const ESPERANDO = [
  "Es para ti, no muerde… mucho. 😏",
  "¿Lo abres o lo deposito en el juzgado de guardia?",
  "Pesa más que un sumario, ¿eh?",
  "Llevo aquí más tiempo que un concurso de acreedores.",
  "Te lo dejo en plazo, pero el plazo corre…",
  "Vale, espero. Horas extra sin cotizar, como siempre.",
];

const DESPEDIDAS_ENFADADO = [
  "Tú te lo pierdes. Se lo doy a Contabilidad.",
  "Desistimiento aceptado. Mañana vuelvo con costas.",
  "Me voy, pero que conste en acta.",
];

const hoyClave = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());

function fraseAlAzar(): string {
  // Al azar cada vez; solo se evita repetir la última que salió.
  let ultima = -1;
  try { ultima = Number(localStorage.getItem("vantia-elfo-ultima") ?? -1); } catch { /* nada */ }
  let i = Math.floor(Math.random() * FRASES.length);
  if (i === ultima) i = (i + 1 + Math.floor(Math.random() * (FRASES.length - 1))) % FRASES.length;
  try { localStorage.setItem("vantia-elfo-ultima", String(i)); } catch { /* nada */ }
  return FRASES[i];
}

const ESTILOS = `
  @keyframes er-entrar { from { transform: translateX(calc(100vw + 120px)); } to { transform: translateX(0); } }
  @keyframes er-salir  { from { transform: translateX(0) scaleX(-1); } to { transform: translateX(calc(100vw + 120px)) scaleX(-1); } }
  @keyframes er-bote   { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
  @keyframes er-pierna { 0%, 100% { transform: rotate(28deg); } 50% { transform: rotate(-28deg); } }
  @keyframes er-pie    { 0%, 60%, 100% { transform: rotate(0); } 30% { transform: rotate(-22deg); } }
  @keyframes er-tapa   { to { transform: translate(-14px, -34px) rotate(-55deg); opacity: 0; } }
  @keyframes er-saltito { 0%, 100% { transform: translateY(0); } 40% { transform: translateY(-10px); } }
  @keyframes er-chispa {
    0%   { transform: rotate(var(--a)) translateY(0) scale(1); opacity: 1; }
    100% { transform: rotate(var(--a)) translateY(var(--r)) scale(.4); opacity: 0; }
  }
  @keyframes er-burbuja { from { transform: translateY(6px) scale(.92); opacity: 0; } to { transform: none; opacity: 1; } }
  .er-entrar  { animation: er-entrar 2.1s cubic-bezier(.2,.7,.3,1) both; }
  .er-salir   { animation: er-salir 1.5s ease-in both; }
  .er-bote    { animation: er-bote .26s ease-in-out infinite; }
  .er-pierna  { animation: er-pierna .26s linear infinite; transform-origin: 0 37px; transform-box: view-box; }
  .er-pie     { animation: er-pie 1.1s ease-in-out infinite; transform-origin: 4px 44px; transform-box: view-box; }
  .er-tapa    { animation: er-tapa .7s ease-out forwards; transform-origin: 16px 19px; transform-box: view-box; }
  .er-saltito { animation: er-saltito .6s ease-in-out 3; }
  .er-chispa  { animation: er-chispa 1.3s ease-out forwards; }
  .er-burbuja { animation: er-burbuja .25s ease-out both; }
  @media (prefers-reduced-motion: reduce) {
    .er-entrar, .er-salir, .er-bote, .er-pierna, .er-pie, .er-saltito, .er-chispa { animation-duration: .01s; animation-iteration-count: 1; }
  }
`;

type Fase = "fuera" | "entrando" | "esperando" | "abierto" | "saliendo" | "enfadado";

function Elfo({ corriendo, golpecito, abierto }: { corriendo: boolean; golpecito: boolean; abierto: boolean }) {
  return (
    <svg width="78" height="86" viewBox="-30 -14 62 68" aria-hidden="true" style={{ overflow: "visible" }}>
      <g className={corriendo ? "er-bote" : undefined}>
        {/* Piernas (la de atrás y la de delante) */}
        <g className={corriendo ? "er-pierna" : undefined} style={corriendo ? { animationDelay: "-.13s" } : undefined}>
          <rect x="-6.5" y="37" width="4.5" height="8" fill="#fff" />
          <path d="M-6.5 39 h4.5 M-6.5 42 h4.5" stroke="#dc2626" strokeWidth="1.4" />
          <path d="M-2 45 L-7 45 Q-11 45 -11.5 41.5 Q-9 43.5 -6.5 43.5 L-2 43.5 Z" fill="#15803d" />
        </g>
        <g className={corriendo ? "er-pierna" : golpecito ? "er-pie" : undefined}>
          <rect x="2" y="37" width="4.5" height="8" fill="#fff" />
          <path d="M2 39 h4.5 M2 42 h4.5" stroke="#dc2626" strokeWidth="1.4" />
          <path d="M2 45 L7 45 Q11 45 11.5 41.5 Q9 43.5 6.5 43.5 L2 43.5 Z" fill="#15803d" />
        </g>
        {/* Cuerpo */}
        <path d="M-8 21 L8 21 L10.5 37 L-10.5 37 Z" fill="#16a34a" />
        <path d="M-8.5 21 L-5.7 24.5 L-2.8 21 L0 24.5 L2.8 21 L5.7 24.5 L8.5 21 Z" fill="#dc2626" />
        <rect x="-10" y="30" width="20" height="3" fill="#1c1917" />
        <rect x="-2" y="29.5" width="4" height="4" rx=".6" fill="none" stroke="#fbbf24" strokeWidth="1" />
        {/* Cabeza: gorro, orejas, cara con media sonrisa pícara */}
        <path d="M-9 7 Q-6 -4 2 -10 Q6 -12 9 -7 Q4 -6 5 -1 L9 7 Z" fill="#16a34a" />
        <circle cx="9.5" cy="-8" r="2.4" fill="#fbbf24" />
        <rect x="-10.5" y="4.5" width="21" height="4.5" rx="2.2" fill="#dc2626" />
        <path d="M-6.5 11 L-12.5 8 L-6.5 15.5 Z" fill="#f5c09a" />
        <path d="M6.5 11 L12.5 8 L6.5 15.5 Z" fill="#f5c09a" />
        <circle cx="0" cy="14" r="7" fill="#fcd9b6" />
        <path d="M-3.6 12.4 Q-2.6 11.6 -1.6 12.4" stroke="#1c1917" strokeWidth=".9" fill="none" strokeLinecap="round" />
        <circle cx="2.6" cy="12.8" r=".95" fill="#1c1917" />
        <path d="M1.4 10.8 L3.8 10.2" stroke="#78350f" strokeWidth=".7" strokeLinecap="round" />
        <circle cx="-4.2" cy="16" r="1.4" fill="#fb7185" opacity=".6" />
        <circle cx="4.2" cy="16" r="1.4" fill="#fb7185" opacity=".6" />
        <path d={abierto ? "M-2.6 16.6 Q0 20.5 2.6 16.6 Z" : "M-2.4 17.4 Q0.4 18.8 2.6 16.6"} stroke="#9a3412" strokeWidth=".9" fill={abierto ? "#9a3412" : "none"} strokeLinecap="round" />
        {/* Brazos sujetando el paquete */}
        <path d="M-7 23 L4 27" stroke="#16a34a" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M7 23 L12 26" stroke="#16a34a" strokeWidth="3.2" strokeLinecap="round" />
        {/* Paquete */}
        <g transform="translate(6 18)">
          <rect x="0" y="4" width="20" height="16" rx="1.6" fill="#dc2626" />
          <path d="M10 4 V20" stroke="#fbbf24" strokeWidth="2" />
          {!abierto ? (
            <g>
              <rect x="-1" y="1" width="22" height="4.5" rx="1.2" fill="#b91c1c" />
              <path d="M10 1 Q5 -5 4.5 0 Z M10 1 Q15 -5 15.5 0 Z" fill="#fbbf24" />
            </g>
          ) : (
            <g className="er-tapa">
              <rect x="-1" y="1" width="22" height="4.5" rx="1.2" fill="#b91c1c" />
              <path d="M10 1 Q5 -5 4.5 0 Z M10 1 Q15 -5 15.5 0 Z" fill="#fbbf24" />
            </g>
          )}
        </g>
      </g>
    </svg>
  );
}

function Confeti() {
  const piezas = useMemo(() => Array.from({ length: 26 }, (_, i) => ({
    a: (360 / 26) * i + (i % 3) * 7,
    r: -(55 + (i % 5) * 14),
    c: ["#ef4444", "#fbbf24", "#22c55e", "#3b82f6", "#a855f7", "#ec4899"][i % 6],
    d: (i % 4) * 0.05,
  })), []);
  return (
    <div className="pointer-events-none absolute left-[52px] top-[40px]" aria-hidden="true">
      {piezas.map((p, i) => (
        <span key={i} className="er-chispa absolute block h-2 w-1.5 rounded-sm"
          style={{ background: p.c, animationDelay: `${p.d}s`, ["--a" as string]: `${p.a}deg`, ["--r" as string]: `${p.r}px` }} />
      ))}
    </div>
  );
}

export default function ElfoRegalo() {
  const forzar = useMemo(() => {
    try { return new URLSearchParams(window.location.search).get("elfo") === "1"; } catch { return false; }
  }, []);
  const clave = `vantia-elfo-regalo-${hoyClave()}`;
  const [fase, setFase] = useState<Fase>("fuera");
  const [bocadillo, setBocadillo] = useState<string | null>(null);
  const [frase, setFrase] = useState<string | null>(null);
  const indiceEspera = useRef(0);
  const temporizadores = useRef<number[]>([]);
  const despues = useCallback((ms: number, fn: () => void) => { temporizadores.current.push(window.setTimeout(fn, ms)); }, []);
  useEffect(() => () => temporizadores.current.forEach((x) => clearTimeout(x)), []);

  // Llega una vez al día, unos segundos después de entrar
  useEffect(() => {
    let visto = false;
    try { visto = !!localStorage.getItem(clave); } catch { /* sin almacenamiento */ }
    if (visto && !forzar) return;
    despues(forzar ? 800 : 9000, () => {
      setFase("entrando");
      despues(2150, () => { setFase("esperando"); setBocadillo(t("¡Un regalo para ti! Ábrelo, anda…")); });
    });
  }, [clave, forzar, despues]);

  // Si no se le hace caso, suelta indirectas cada poco
  useEffect(() => {
    if (fase !== "esperando") return;
    const id = window.setInterval(() => {
      setBocadillo(t(ESPERANDO[indiceEspera.current % ESPERANDO.length]));
      indiceEspera.current++;
    }, 14000);
    return () => clearInterval(id);
  }, [fase]);

  const marcar = (valor: string) => { try { localStorage.setItem(clave, valor); } catch { /* nada */ } };

  const abrir = () => {
    if (fase !== "esperando") return;
    marcar("abierto");
    setBocadillo(null);
    setFrase(t(fraseAlAzar()));
    setFase("abierto");
  };
  const irse = (enfadado: boolean) => {
    if (enfadado) {
      marcar("rechazado");
      setBocadillo(t(DESPEDIDAS_ENFADADO[Math.floor(Math.random() * DESPEDIDAS_ENFADADO.length)]));
      setFase("enfadado");
      despues(2200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
      return;
    }
    setFrase(null);
    setBocadillo(t("¡Hasta mañana! 😘"));
    despues(1200, () => { setBocadillo(null); setFase("saliendo"); despues(1600, () => setFase("fuera")); });
  };

  if (fase === "fuera") return null;
  const corriendo = fase === "entrando" || fase === "saliendo";

  return createPortal(
    <div className="fixed bottom-3 right-24 z-[60] select-none" style={{ pointerEvents: "none" }}>
      <style>{ESTILOS}</style>
      <div className={fase === "entrando" ? "er-entrar" : fase === "saliendo" ? "er-salir" : undefined} style={{ position: "relative" }}>
        {/* Bocadillo con lo que dice */}
        {bocadillo && !frase && (
          <div key={bocadillo} className="er-burbuja absolute bottom-[84px] right-0 w-56 rounded-2xl rounded-br-sm bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-lg ring-1 ring-slate-200"
            style={{ pointerEvents: "auto" }}>
            {bocadillo}
            {fase === "esperando" && (
              <button type="button" onClick={() => irse(true)} title={t("Ahora no")} aria-label={t("Ahora no")}
                className="absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-[11px] leading-none text-slate-600 hover:bg-slate-300">×</button>
            )}
          </div>
        )}
        {/* La sorpresa al abrirlo */}
        {frase && (
          <div className="er-burbuja absolute bottom-[90px] right-0 w-72 rounded-2xl bg-gradient-to-br from-red-600 to-rose-500 p-4 text-white shadow-2xl"
            style={{ pointerEvents: "auto" }}>
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-200">{t("Tu regalo de hoy")} 🎁</p>
            <p className="mt-1.5 text-sm font-semibold leading-snug">{frase}</p>
            <button type="button" onClick={() => irse(false)}
              className="mt-3 rounded-xl bg-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/30">{t("Jajaja, gracias, elfo")}</button>
          </div>
        )}
        {fase === "abierto" && <Confeti />}
        <button type="button" onClick={abrir} disabled={fase !== "esperando"}
          title={fase === "esperando" ? t("Abrir el regalo") : undefined} aria-label={t("Abrir el regalo")}
          className={`block ${fase === "esperando" ? "cursor-pointer" : "cursor-default"} ${fase === "abierto" ? "er-saltito" : ""}`}
          style={{ pointerEvents: fase === "esperando" ? "auto" : "none", background: "none", border: 0, padding: 0 }}>
          <Elfo corriendo={corriendo} golpecito={fase === "esperando" || fase === "enfadado"} abierto={fase === "abierto"} />
        </button>
      </div>
    </div>,
    document.body,
  );
}
