import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SignedIn, SignedOut, SignIn, SignUp } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { KeyRound, CalendarClock, Mail, FileText, type LucideIcon } from "lucide-react";
import VantiaBrand, { BrandMark } from "../components/VantiaBrand";
import { aviso } from "../lib/avisos";
import { t } from '../lib/i18n';

// Las frases de siempre, en la tarjeta grande de la izquierda (el usuario la
// prefiere así, 22/12/2026); ahora con sus tildes y en los colores de la app.
const LEGAL_QUOTES: { quote: string; author: string; years: string }[] = [
  { quote: "El tiempo y el consejo de un abogado son su stock comercial.", author: "Abraham Lincoln", years: "1809 - 1865" },
  { quote: "Luchen por las cosas que les importan, pero háganlo de una forma que lleve a otros a unirse a ustedes.", author: "Ruth Bader Ginsburg", years: "1933 - 2020" },
  { quote: "La ley es la razón suprema, implantada en la naturaleza, que ordena lo que debe hacerse y prohíbe lo contrario.", author: "Marco Tulio Cicerón", years: "106 a.C. - 43 a.C." },
  { quote: "El derecho de un hombre a balancear su puño termina donde comienza la nariz del otro hombre.", author: "Oliver Wendell Holmes Jr.", years: "1841 - 1935" },
  { quote: "La ley no se mantiene por sí misma; cada institución legal debe ser apoyada por la opinión pública y por la participación activa de los ciudadanos.", author: "Thurgood Marshall", years: "1908 - 1993" },
  { quote: "La justicia no tiene nada que ver con lo que sucede en una sala de audiencias; la justicia es lo que sale de ella.", author: "Clarence Darrow", years: "1857 - 1938" },
  { quote: "Para que toda pena no sea un acto de violencia de uno o de muchos contra un ciudadano particular, debe ser esencialmente pública, pronta, necesaria, la mínima de las posibles en las circunstancias dadas, proporcionada a los delitos y dictada por las leyes.", author: "Cesare Beccaria", years: "1738 - 1794" },
  { quote: "La ley de las naciones es el respeto a la verdad y a la justicia.", author: "Mahatma Gandhi", years: "1869 - 1948" },
  { quote: "Ningún poeta ha interpretado la naturaleza con tanta libertad como un abogado interpreta la verdad.", author: "Jean Giraudoux", years: "1882 - 1944" },
  { quote: "No hay peor tiranía que la que se ejerce a la sombra de las leyes y con apariencia de justicia.", author: "Montesquieu", years: "1689 - 1755" },
  { quote: "La injusticia en cualquier lugar es una amenaza a la justicia en todas partes.", author: "Martin Luther King Jr.", years: "1929 - 1968" },
  { quote: "Para ser libres no basta con romper las propias cadenas; hay que vivir de forma que se respete y se haga crecer la libertad de los demás.", author: "Nelson Mandela", years: "1918 - 2013" },
  { quote: "Es preferible que diez culpables escapen a que sufra un solo inocente.", author: "William Blackstone", years: "1723 - 1780" },
  { quote: "Debemos ser un gobierno de leyes, y no de hombres.", author: "John Adams", years: "1735 - 1826" },
  { quote: "La ley es la razón libre de toda pasión.", author: "Aristóteles", years: "384 a.C. - 322 a.C." },
  { quote: "La justicia es la voluntad constante y perpetua de dar a cada uno lo suyo.", author: "Ulpiano", years: "170 - 228" },
  { quote: "Se dice que la luz del sol es el mejor de los desinfectantes.", author: "Louis Brandeis", years: "1856 - 1941" },
  { quote: "La justicia retrasada es justicia denegada.", author: "William Gladstone", years: "1809 - 1898" },
  { quote: "Si eres neutral en situaciones de injusticia, has elegido el lado del opresor.", author: "Desmond Tutu", years: "1931 - 2021" },
];

export default function PublicLanding() {
  return (
    // En escritorio la página mide exactamente la pantalla: el panel izquierdo no
    // se estira ni se mueve cuando el formulario de la derecha crece (registro).
    <div className="min-h-screen lg:h-screen flex font-sans bg-[#f4f6f8]">
      <div className="hidden lg:flex lg:h-screen w-1/2 relative overflow-hidden flex-col justify-between px-16 py-14 text-white bg-slate-900">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(239,68,68,0.10),_transparent_45%)]" />

        <div className="relative z-10 w-full max-w-xl">
          <VantiaBrand size={40} theme="dark" />
          <div className="mt-10"><QuoteRotator /></div>
          <p className="mt-6 max-w-md text-[15px] leading-relaxed text-slate-300">
            {t("Expedientes, plazos, correo, documentos y facturación, conectados entre sí y con un asistente que conoce tus asuntos.")}
          </p>
        </div>

        <div className="relative z-10 w-full max-w-xl space-y-3.5">
          <Funcion icon={CalendarClock} titulo={t("Ningún plazo se escapa")} texto={t("Los plazos se calculan con los festivos de cada partido judicial y avisan antes de vencer.")} />
          <Funcion icon={Mail} titulo={t("Cada correo en su expediente")} texto={t("Las notificaciones y correos llegan al expediente que toca, sin copiar ni pegar.")} />
          <Funcion icon={FileText} titulo={t("Escritos en minutos")} texto={t("Plantillas que se rellenan solas con los datos del cliente y del expediente.")} />
        </div>

        <div className="relative z-10 w-full max-w-xl">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>© {new Date().getFullYear()} Dominica</span>
            <span className="flex gap-4">
              <Link to="/terminos" className="hover:text-white">{t("Términos")}</Link>
              <Link to="/privacidad" className="hover:text-white">{t("Privacidad")}</Link>
            </span>
          </div>
        </div>
      </div>

      {/* Columna anclada arriba (no centrada en vertical): al pasar de «Entrar»
          a «Crear cuenta», que es más alto, la marca y las pestañas no se mueven. */}
      <div className="relative w-full lg:w-1/2 lg:h-screen flex flex-col items-center overflow-x-hidden lg:overflow-y-auto bg-[#f4f6f8] px-5 pb-12 pt-14 sm:pt-[10vh]">

        <div className="relative z-10 w-full max-w-[400px] space-y-7">
          {/* Marca, pestañas y formulario: misma columna, mismo ancho, centrados. */}
          <div className="flex flex-col items-center gap-2.5">
            <BrandMark size={56} />
            <p className="text-2xl font-extrabold tracking-tight leading-none text-slate-900">Dominica</p>
          </div>

          <SignedOut>
            <AccesoORegistro />
          </SignedOut>

          <SignedIn>
            <div className="text-center space-y-4">
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-950 shadow-sm">{t("Sesion activa detectada.")}</div>
              <Link to="/dashboard">
                <button className="w-full rounded-xl bg-red-600 px-4 py-3.5 font-bold text-white shadow-sm transition-colors hover:bg-red-700">{t("Entrar al dashboard")}</button>
              </Link>
            </div>
          </SignedIn>
        </div>
      </div>
    </div>
  );
}

// Apariencia común del formulario de Clerk (entrar y crear cuenta).
const APARIENCIA_ACCESO = {
  variables: {
    colorPrimary: "#dc2626",
    colorBackground: "#ffffff",
    borderRadius: "16px",
    fontFamily: "inherit",
  },
  elements: {
    // La tarjeta ocupa todo el ancho de la columna (Clerk la fija a 25rem):
    // así queda alineada con las pestañas de encima.
    rootBox: "w-full",
    // El borde y la sombra los pone TarjetaAcceso (una sola tarjeta para los dos).
    cardBox: "w-full max-w-none rounded-2xl border-0 shadow-none bg-transparent",
    card: "w-full shadow-none border-0",
    headerTitle: "text-slate-900 font-extrabold",
    headerSubtitle: "text-[#6b7280]",
    formButtonPrimary: "bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg shadow-sm",
    footerActionLink: "text-red-600 hover:text-red-700",
    // «¿No tienes cuenta? Regístrese»: ya están las pestañas de arriba
    footerAction: "hidden",
    identityPreviewText: "text-slate-900",
  },
};

// «Iniciar sesión» / «Crear cuenta». Se entra también con /#registro (enlace
// para mandar a alguien directamente al registro) o /#entrar. Tras registrarse, la app le ofrece crear su
// despacho o unirse al de su equipo con un código (components/SinDespacho).
function AccesoORegistro() {
  const leerHash = (): "entrar" | "registro" | null =>
    window.location.hash === "#registro" ? "registro" : window.location.hash === "#entrar" ? "entrar" : null;
  const [modo, setModo] = useState<"entrar" | "registro">(() => leerHash() || "entrar");
  useEffect(() => {
    const aplicar = () => {
      const m = leerHash();
      if (!m) return;
      setModo(m);
      // Se limpia para que la dirección quede como «/».
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    aplicar();
    window.addEventListener("hashchange", aplicar);
    return () => window.removeEventListener("hashchange", aplicar);
  }, []);

  return (
    <div className="space-y-5">
      {/* Pestañas con indicador que se desliza; mismo ancho que la tarjeta. */}
      <div role="tablist" aria-label={t("Acceso")} className="relative grid grid-cols-2 rounded-xl bg-slate-200/70 p-1">
        <span aria-hidden
          className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: modo === "registro" ? "translateX(100%)" : "translateX(0)" }} />
        {([["entrar", "Iniciar sesión"], ["registro", "Crear cuenta"]] as const).map(([m, texto]) => (
          <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => setModo(m)}
            className={`relative z-10 rounded-lg px-4 py-2 text-sm font-semibold transition-colors duration-300 ${modo === m ? "text-slate-900" : "text-slate-500 hover:text-slate-700"}`}>
            {t(texto)}
          </button>
        ))}
      </div>
      {/* Los dos formularios están montados desde el principio, uno encima del
          otro, dentro de una sola tarjeta: al cambiar de pestaña no se vuelve a
          cargar nada, solo cambia el contenido con un fundido y la tarjeta se
          estira o encoge con suavidad. Por eso usan «routing virtual» (cada uno
          lleva sus pasos en memoria y no se pelean por la URL). */}
      <TarjetaAcceso modo={modo} />
      <p className="px-2 text-center text-xs leading-relaxed text-slate-500 transition-opacity duration-300"
        style={{ opacity: modo === "registro" ? 1 : 0 }} aria-hidden={modo !== "registro"}>
        {t("Después de crear tu cuenta podrás dar de alta tu despacho o unirte al de tu equipo con el código que te den.")}
      </p>
    </div>
  );
}

function TarjetaAcceso({ modo }: { modo: "entrar" | "registro" }) {
  const [entrar, setEntrar] = useState<HTMLDivElement | null>(null);
  const [registro, setRegistro] = useState<HTMLDivElement | null>(null);
  const [alto, setAlto] = useState<number | null>(null);
  const [animando, setAnimando] = useState(false);

  // La tarjeta mide lo que mide el formulario visible (el otro va superpuesto).
  const activo = modo === "entrar" ? entrar : registro;
  const yaMedido = useRef(false);
  useLayoutEffect(() => {
    if (!activo) return;
    const medir = () => {
      const h = activo.offsetHeight;
      if (h < 120) return; // Clerk aún no ha pintado: no se encoge a nada
      setAlto((prev) => {
        if (prev === h) return prev;
        if (yaMedido.current) setAnimando(true);
        yaMedido.current = true;
        return h;
      });
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(activo);
    return () => ro.disconnect();
  }, [activo]);

  // El formulario oculto no se puede enfocar ni tabular, ni lo lee el lector de pantalla.
  useEffect(() => {
    entrar?.toggleAttribute("inert", modo !== "entrar");
    registro?.toggleAttribute("inert", modo !== "registro");
  }, [modo, entrar, registro]);

  const capa = (m: "entrar" | "registro") => {
    const visible = modo === m;
    return {
      // El visible ocupa su sitio; el otro queda encima, recortado a la tarjeta y transparente.
      className: visible ? "relative" : "pointer-events-none absolute inset-0 overflow-hidden",
      style: {
        opacity: visible ? 1 : 0,
        transition: `opacity ${visible ? "260ms ease-out 80ms" : "160ms ease-in"}`,
      } as React.CSSProperties,
      "aria-hidden": !visible,
    };
  };

  return (
    <div
      onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === "height") setAnimando(false); }}
      className="relative rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05),0_20px_40px_-16px_rgba(15,23,42,0.15)]"
      style={{
        height: alto ?? undefined,
        minHeight: alto === null ? 420 : undefined,
        // Mientras cambia de alto se recorta; en reposo no, para no cortar los
        // desplegables de Clerk (prefijo de teléfono, etc.).
        overflow: animando || alto === null ? "hidden" : "visible",
        transition: "height 360ms cubic-bezier(0.22,1,0.36,1)",
      }}>
      <div {...capa("entrar")}>
        <div ref={setEntrar}>
          <AyudasContrasena contenedor={entrar} modo="entrar" />
          <SignIn routing="virtual" appearance={APARIENCIA_ACCESO} />
        </div>
      </div>
      <div {...capa("registro")}>
        <div ref={setRegistro}>
          <AyudasContrasena contenedor={registro} modo="registro" />
          <SignUp routing="virtual" appearance={APARIENCIA_ACCESO} />
        </div>
      </div>
    </div>
  );
}

// ── Contraseñas ─────────────────────────────────────────────────────────────
// 1) Los campos de Clerk no llevan «autocomplete»: sin él, Chrome/Google no
//    ofrece «Sugerir contraseña segura» al registrarse ni la rellena al entrar.
//    Se les pone el que corresponde en cuanto Clerk los pinta.
// 2) Botón propio «Generar» junto a la etiqueta «Contraseña» del registro:
//    crea una contraseña fuerte, la escribe en el campo, la muestra y la copia.

const AUTOCOMPLETE: Record<"entrar" | "registro", Record<string, string>> = {
  entrar: { "identifier-field": "username", "password-field": "current-password" },
  registro: {
    "password-field": "new-password", "emailAddress-field": "email", "username-field": "username",
    "firstName-field": "given-name", "lastName-field": "family-name", "phoneNumber-field": "tel",
  },
};

/** Contraseña aleatoria fuerte (crypto), sin caracteres que se confunden (0/O, 1/l/I). */
export function generarContrasena(largo = 16): string {
  const grupos = ["ABCDEFGHJKLMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789", "!@#$%&*?-_=+"];
  const todos = grupos.join("");
  const azar = (n: number) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
  const letras = grupos.map((g) => g[azar(g.length)]); // al menos una de cada tipo
  while (letras.length < largo) letras.push(todos[azar(todos.length)]);
  for (let i = letras.length - 1; i > 0; i--) { const j = azar(i + 1); [letras[i], letras[j]] = [letras[j], letras[i]]; }
  return letras.join("");
}

function AyudasContrasena({ contenedor, modo }: { contenedor: HTMLElement | null; modo: "entrar" | "registro" }) {
  const [hueco, setHueco] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!contenedor) return;
    const revisar = () => {
      for (const [id, valor] of Object.entries(AUTOCOMPLETE[modo])) {
        const el = contenedor.querySelector<HTMLInputElement>(`input#${id}`);
        if (el && el.getAttribute("autocomplete") !== valor) el.setAttribute("autocomplete", valor);
      }
      if (modo !== "registro") return;
      // Hueco para el botón en la fila de la etiqueta «Contraseña» (Clerk puede rehacerla).
      const fila = contenedor.querySelector<HTMLElement>(".cl-formFieldLabelRow__password");
      let span = fila?.querySelector<HTMLElement>("[data-vantia-generar]") || null;
      if (fila && !span) {
        span = document.createElement("span");
        span.setAttribute("data-vantia-generar", "");
        span.style.marginLeft = "auto";
        fila.appendChild(span);
      }
      setHueco((prev) => (prev === span ? prev : span));
    };
    revisar();
    const mo = new MutationObserver(revisar);
    mo.observe(contenedor, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [contenedor, modo]);

  const generar = async () => {
    const campo = contenedor?.querySelector<HTMLInputElement>("input#password-field");
    if (!campo) return;
    const clave = generarContrasena();
    // El campo es de React (Clerk): hay que pasar por el «setter» nativo y avisar con un evento.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, clave);
    campo.dispatchEvent(new Event("input", { bubbles: true }));
    campo.dispatchEvent(new Event("change", { bubbles: true }));
    if (campo.type === "password") {
      campo.closest(".cl-formFieldInputGroup, .cl-formField")?.querySelector<HTMLButtonElement>(".cl-formFieldInputShowPasswordButton")?.click();
    }
    let copiada = false;
    try { await navigator.clipboard.writeText(clave); copiada = true; } catch { /* sin permiso: se ve en el campo */ }
    aviso.ok(copiada ? t("Contraseña segura generada y copiada. Guárdala en tu gestor de contraseñas.") : t("Contraseña segura generada: cópiala y guárdala en tu gestor de contraseñas."), { duracion: 7000 });
  };

  if (!hueco) return null;
  return createPortal(
    <button type="button" onClick={generar} title={t("Crear una contraseña segura al azar, rellenarla y copiarla")}
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] font-semibold text-red-600 transition-colors hover:bg-red-50 hover:text-red-700">
      <KeyRound size={13} />{" "}{t("Generar segura")}</button>,
    hueco,
  );
}

function Funcion({ icon: Icon, titulo, texto }: { icon: LucideIcon; titulo: string; texto: string }) {
  return (
    <div className="flex items-start gap-3.5">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-800/60">
        <Icon size={16} className="text-red-400" />
      </span>
      <div>
        <p className="text-sm font-semibold text-white">{titulo}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-slate-400">{texto}</p>
      </div>
    </div>
  );
}

// Más tiempo para las frases largas, para que dé tiempo a leerlas.
function quoteDurationMs(quote: string): number {
  return Math.min(9000, Math.max(4500, 3200 + quote.length * 24));
}

// Tarjeta grande con la frase, el autor y sus años; se pausa con el ratón
// encima y los puntos de abajo dejan saltar a cualquier frase.
function QuoteRotator() {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => (current + 1) % LEGAL_QUOTES.length);
    }, quoteDurationMs(t(LEGAL_QUOTES[index].quote)));
    return () => window.clearTimeout(timer);
  }, [index, paused]);

  const actual = LEGAL_QUOTES[index];
  const frase = t(actual.quote);
  const tamano =
    frase.length > 260 ? "text-lg xl:text-xl"
      : frase.length > 190 ? "text-xl xl:text-2xl"
        : frase.length > 130 ? "text-2xl xl:text-[28px]"
          : "text-[28px] xl:text-[34px]";

  return (
    <div className="w-full">
      <style>{`
        @keyframes quoteFadeSlide {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
      `}</style>
      <div
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="relative flex h-[300px] flex-col justify-between overflow-hidden rounded-[28px] border border-white/10 bg-white/[0.04] p-8"
      >
        {/* Comilla decorativa de fondo: carácter tipográfico, sin SVG */}
        <span aria-hidden
          className="pointer-events-none absolute -top-10 left-4 select-none text-[220px] font-black leading-none text-red-500/10">
          "
        </span>
        <p key={index} className={`relative font-extrabold leading-tight tracking-tight text-white ${tamano}`}
          style={{ animation: "quoteFadeSlide 700ms ease" }}>
          «{frase}»
        </p>
        <div key={`${index}-autor`} className="relative mt-6" style={{ animation: "quoteFadeSlide 700ms ease" }}>
          <p className="text-lg font-bold text-red-400">{actual.author}</p>
          <p className="mt-1 text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">
            {actual.years.replace(/a\.C\./g, t("a.C."))}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-1.5">
        {LEGAL_QUOTES.map((_, i) => (
          <button key={i} type="button" onClick={() => setIndex(i)}
            aria-label={t("Ver frase {v} de {length}", { v: i + 1, length: LEGAL_QUOTES.length })}
            aria-current={i === index}
            className={`h-1.5 rounded-full transition-all duration-300 ${i === index ? "w-6 bg-red-500" : "w-1.5 bg-white/20 hover:bg-white/35"}`} />
        ))}
      </div>
    </div>
  );
}
