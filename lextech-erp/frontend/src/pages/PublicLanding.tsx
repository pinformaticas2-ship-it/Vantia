import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { SignedIn, SignedOut, SignIn, SignUp } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import { createPortal } from "react-dom";
import { KeyRound, CalendarClock, Mail, FileText, type LucideIcon } from "lucide-react";
import VantiaBrand, { BrandMark, SERIF_MARCA } from "../components/VantiaBrand";
import { aviso } from "../lib/avisos";
import { t } from '../lib/i18n';

// Frases cortas y de autoría conocida (22/12/2026): antes había 19, casi todas
// sin tildes y alguna que no pegaba en un despacho; además ocupaban media pantalla.
const LEGAL_QUOTES: { quote: string; author: string }[] = [
  { quote: "La justicia es la voluntad constante y perpetua de dar a cada uno lo suyo.", author: "Ulpiano" },
  { quote: "La ley es la razón libre de toda pasión.", author: "Aristóteles" },
  { quote: "No hay peor tiranía que la que se ejerce a la sombra de las leyes y con apariencia de justicia.", author: "Montesquieu" },
  { quote: "La injusticia en cualquier lugar es una amenaza a la justicia en todas partes.", author: "Martin Luther King Jr." },
  { quote: "Es preferible que diez culpables escapen a que sufra un solo inocente.", author: "William Blackstone" },
  { quote: "Debemos ser un gobierno de leyes, y no de hombres.", author: "John Adams" },
  { quote: "Se dice que la luz del sol es el mejor de los desinfectantes.", author: "Louis D. Brandeis" },
];

export default function PublicLanding() {
  return (
    // En escritorio la página mide exactamente la pantalla: el panel izquierdo no
    // se estira ni se mueve cuando el formulario de la derecha crece (registro).
    <div className="min-h-screen lg:h-screen flex font-sans bg-[#f4efe6]">
      <div className="hidden lg:flex lg:h-screen w-1/2 relative overflow-hidden flex-col justify-between px-16 py-14 text-white bg-[linear-gradient(160deg,#1b2638_0%,#16202f_100%)]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,_rgba(215,192,138,0.12),_transparent_40%)]" />

        <div className="relative z-10 max-w-xl">
          <VantiaBrand size={40} theme="dark" />
          <p className="mt-10 text-[42px] leading-[1.1] font-medium" style={{ fontFamily: SERIF_MARCA }}>
            {t("El despacho entero,")}<br /><em className="text-[#d7c08a]">{t("en un solo sitio.")}</em>
          </p>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-[#c9d2de]">
            {t("Expedientes, plazos, correo, documentos y facturación, conectados entre sí y con un asistente que conoce tus asuntos.")}
          </p>
        </div>

        <div className="relative z-10 max-w-xl space-y-4">
          <Funcion icon={CalendarClock} titulo={t("Ningún plazo se escapa")} texto={t("Los plazos se calculan con los festivos de cada partido judicial y avisan antes de vencer.")} />
          <Funcion icon={Mail} titulo={t("Cada correo en su expediente")} texto={t("Las notificaciones y correos llegan al expediente que toca, sin copiar ni pegar.")} />
          <Funcion icon={FileText} titulo={t("Escritos en minutos")} texto={t("Plantillas que se rellenan solas con los datos del cliente y del expediente.")} />
        </div>

        <div className="relative z-10 max-w-xl">
          <FraseRotativa />
          <div className="mt-8 flex items-center justify-between text-xs text-[#8d99a8]">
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
      <div className="relative w-full lg:w-1/2 lg:h-screen flex flex-col items-center overflow-x-hidden lg:overflow-y-auto bg-[linear-gradient(180deg,#fffdf8_0%,#f5efe4_100%)] px-5 pb-12 pt-14 sm:pt-[10vh]">

        <div className="relative z-10 w-full max-w-[400px] space-y-7">
          {/* Marca, pestañas y formulario: misma columna, mismo ancho, centrados. */}
          <div className="flex flex-col items-center gap-2.5">
            <BrandMark size={56} />
            <p className="text-[28px] leading-none text-[#1e2f45]" style={{ fontFamily: SERIF_MARCA }}>Dominica</p>
          </div>

          <SignedOut>
            <AccesoORegistro />
          </SignedOut>

          <SignedIn>
            <div className="text-center space-y-4">
              <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm font-bold text-blue-950 shadow-sm">{t("Sesion activa detectada.")}</div>
              <Link to="/dashboard">
                <button className="w-full rounded-2xl bg-[#b3924a] px-4 py-4 font-bold text-[#1e2f45] shadow-[0_18px_45px_rgba(179,146,74,0.2)] transition-all hover:bg-[#c19f58]">{t("Entrar al dashboard")}</button>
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
    colorPrimary: "#1e2f45",
    colorBackground: "#ffffff",
    borderRadius: "16px",
    fontFamily: "inherit",
  },
  elements: {
    // La tarjeta ocupa todo el ancho de la columna (Clerk la fija a 25rem):
    // así queda alineada con las pestañas de encima.
    rootBox: "w-full",
    cardBox: "w-full max-w-none rounded-2xl border border-[#1e2f45]/10 shadow-[0_1px_2px_rgba(30,47,69,0.06),0_24px_48px_-12px_rgba(30,47,69,0.18)]",
    card: "w-full shadow-none border-0",
    headerTitle: "text-[#1e2f45] font-black",
    headerSubtitle: "text-[#6b7280]",
    formButtonPrimary: "bg-[#1e2f45] hover:bg-[#243951] text-white font-bold rounded-xl",
    footerActionLink: "text-[#b3924a] hover:text-[#8a6e35]",
    // «¿No tienes cuenta? Regístrese»: ya están las pestañas de arriba
    footerAction: "hidden",
    identityPreviewText: "text-[#1e2f45]",
  },
};

// «Iniciar sesión» / «Crear cuenta». Se entra también con /#registro (enlace
// para mandar a alguien directamente al registro) y los enlaces del pie de
// cada formulario de Clerk («¿No tienes cuenta? Regístrate») cambian de uno a
// otro sin salir de la página. Tras registrarse, la app le ofrece crear su
// despacho o unirse al de su equipo con un código (components/SinDespacho).
function AccesoORegistro() {
  const leerHash = (): "entrar" | "registro" | null =>
    window.location.hash === "#registro" ? "registro" : window.location.hash === "#entrar" ? "entrar" : null;
  const [modo, setModo] = useState<"entrar" | "registro">(() => leerHash() || "entrar");
  useEffect(() => {
    const aplicar = () => {
      const m = leerHash();
      if (!m) return; // los pasos internos de Clerk (#/factor-one, #/verify…) no cambian el modo
      setModo(m);
      // Se limpia para que el enrutado por hash de Clerk empiece en su primer paso.
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    };
    aplicar();
    window.addEventListener("hashchange", aplicar);
    return () => window.removeEventListener("hashchange", aplicar);
  }, []);

  const [formulario, setFormulario] = useState<HTMLDivElement | null>(null);

  return (
    <div className="space-y-5">
      <style>{`
        @keyframes accesoEntrada { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      `}</style>
      {/* Pestañas con indicador que se desliza; mismo ancho que la tarjeta. */}
      <div role="tablist" aria-label={t("Acceso")} className="relative grid grid-cols-2 rounded-2xl bg-[#1e2f45]/[0.06] p-1 ring-1 ring-inset ring-[#1e2f45]/[0.06]">
        <span aria-hidden
          className="absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-xl bg-white shadow-[0_1px_2px_rgba(30,47,69,0.08),0_6px_16px_rgba(30,47,69,0.10)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{ transform: modo === "registro" ? "translateX(100%)" : "translateX(0)" }} />
        {([["entrar", "Iniciar sesión"], ["registro", "Crear cuenta"]] as const).map(([m, texto]) => (
          <button key={m} type="button" role="tab" aria-selected={modo === m} onClick={() => setModo(m)}
            className={`relative z-10 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors duration-300 ${modo === m ? "text-[#1e2f45]" : "text-[#1e2f45]/55 hover:text-[#1e2f45]/80"}`}>
            {texto}
          </button>
        ))}
      </div>
      <AlturaSuave clave={modo}>
        <div key={modo} ref={setFormulario} style={{ animation: "accesoEntrada 320ms cubic-bezier(0.22,1,0.36,1)" }}>
          <AyudasContrasena contenedor={formulario} modo={modo} />
          {modo === "entrar" ? (
            <SignIn routing="hash" signUpUrl="/#registro" appearance={APARIENCIA_ACCESO} />
          ) : (
            <>
              <SignUp routing="hash" signInUrl="/#entrar" appearance={APARIENCIA_ACCESO} />
              <p className="mt-4 px-2 text-center text-xs leading-relaxed text-[#1e2f45]/55">{t("Después de crear tu cuenta podrás dar de alta tu despacho o unirte al de tu equipo con el código que te den.")}</p>
            </>
          )}
        </div>
      </AlturaSuave>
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
      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[13px] font-semibold text-[#b3924a] transition-colors hover:bg-[#b3924a]/10 hover:text-[#8a6e35]">
      <KeyRound size={13} />{" "}{t("Generar segura")}</button>,
    hueco,
  );
}

/**
 * La altura sigue al contenido con una transición, en vez de cambiar de golpe
 * (el registro es más alto que la entrada, y Clerk pinta su tarjeta un instante
 * después de montarse). Mientras anima recorta el desborde; en reposo no, para
 * no cortar los desplegables de Clerk (prefijo de teléfono, etc.).
 */
function AlturaSuave({ clave, children }: { clave: string; children: React.ReactNode }) {
  const interior = useRef<HTMLDivElement>(null);
  const [alto, setAlto] = useState<number | null>(null);
  const [animando, setAnimando] = useState(false);
  const primera = useRef(true);
  // Al cambiar de formulario, Clerk monta el nuevo vacío un instante: durante
  // ese rato solo se deja crecer (si no, la caja se encoge y vuelve a estirarse).
  const soloCrecerHasta = useRef(0);
  const medirRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (primera.current) return;
    soloCrecerHasta.current = Date.now() + 700;
    const t = window.setTimeout(() => medirRef.current(), 720);
    return () => window.clearTimeout(t);
  }, [clave]);
  useLayoutEffect(() => {
    const el = interior.current; if (!el) return;
    const medir = () => {
      const h = el.offsetHeight;
      setAlto((prev) => {
        if (prev === h) return prev;
        if (prev !== null && h < prev && Date.now() < soloCrecerHasta.current) return prev;
        // La primera vez que hay contenido se coloca sin animar (aparece con el fundido).
        if (primera.current && h > 0) { primera.current = false; return h; }
        setAnimando(true);
        return h;
      });
    };
    medirRef.current = medir;
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    // El margen/relleno negativo deja sitio a la sombra de la tarjeta al recortar.
    <div className="-mx-6 -mb-10"
      onTransitionEnd={(e) => { if (e.target === e.currentTarget) setAnimando(false); }}
      style={{
        height: alto === null ? undefined : alto,
        overflow: animando ? "hidden" : "visible",
        transition: "height 380ms cubic-bezier(0.22,1,0.36,1)",
      }}>
      <div ref={interior} className="px-6 pb-10">{children}</div>
    </div>
  );
}

function Funcion({ icon: Icon, titulo, texto }: { icon: LucideIcon; titulo: string; texto: string }) {
  return (
    <div className="flex items-start gap-3.5">
      <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#d7c08a]/35">
        <Icon size={16} className="text-[#d7c08a]" />
      </span>
      <div>
        <p className="text-sm font-semibold text-white">{titulo}</p>
        <p className="mt-0.5 text-[13px] leading-relaxed text-[#aeb9c7]">{texto}</p>
      </div>
    </div>
  );
}

// Una frase pequeña abajo, que cambia sola cada pocos segundos.
function FraseRotativa() {
  const [i, setI] = useState(() => Math.floor(Math.random() * LEGAL_QUOTES.length));
  useEffect(() => {
    const tm = window.setTimeout(() => setI((n) => (n + 1) % LEGAL_QUOTES.length), 9000);
    return () => window.clearTimeout(tm);
  }, [i]);
  const q = LEGAL_QUOTES[i];
  return (
    <figure key={i} className="border-l-2 border-[#b3924a] pl-4" style={{ animation: "fraseEntra 600ms ease" }}>
      <style>{`@keyframes fraseEntra { from { opacity: 0; } to { opacity: 1; } }`}</style>
      <blockquote className="text-sm leading-relaxed text-[#d5dce6]">«{t(q.quote)}»</blockquote>
      <figcaption className="mt-1.5 text-xs tracking-wide text-[#d7c08a]">{q.author}</figcaption>
    </figure>
  );
}
