import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser, Loader2, PenTool, Plug, Unplug } from "lucide-react";
import { TabletaStu, elegirTableta, tabletaAutorizada, webHidDisponible, type PuntoStu } from "../lib/wacomStu";
import { pantallaConBotones, type BotonStu, type PantallaStu } from "../lib/pantallaStu";
import { aviso } from "../lib/avisos";
import { t } from "../lib/i18n";

// ── Panel de firma (03/12/2026) ─────────────────────────────────────────────
// Recoge una firma con una tableta Wacom STU (STU-430…) por WebHID o, si no
// hay tableta, con el dedo, el lápiz o el ratón sobre la pantalla. Lo que se
// firma en la tableta se ve a la vez aquí y en la pantalla de la tableta.
// El lienzo tiene la proporción de la STU-430 (320×200 → 1,6).
//
// Botones en la tableta (16/12/2026): con `enTableta`, en las tabletas de
// pantalla monocromo (STU-430) se dibuja en la propia tableta un texto, la
// línea de firma y los botones Borrar · Cancelar · Aceptar; tocarlos con el
// lápiz hace lo mismo que los botones de la pantalla del ordenador. Si la
// tableta no acepta la imagen, se sigue como antes (botones en el ordenador).

// Desde el 17/12/2026 los colores por defecto son los correctos para la
// STU-430; la clave nueva hace que nadie arrastre un «invertir» guardado antes.
const CLAVE_INVERTIR = "vantia.stu.invertir2";
const fechaHoraMadrid = () => new Date().toLocaleString("es-ES", {
  timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
}).replace(",", " ·");

/** La firma y con qué se hizo (18/12/2026: para dejarlo escrito junto a ella). */
export interface InfoFirma { png: string; aspecto: number; dispositivo: "wacom" | "pantalla"; tableta?: string }

export interface PanelFirmaRef {
  /** PNG recortado y con fondo transparente; null si no hay firma. */
  png: () => string | null;
  /** Igual que png(), con la proporción ancho/alto (para colocarla en un PDF). */
  firma: () => InfoFirma | null;
  borrar: () => void;
}
type Trazo = { x: number; y: number; p: number }[];

const ANCHO = 800, ALTO = 500; // píxeles internos del lienzo (1,6)
const TINTA = "#0b1f4d";

export interface EnTableta {
  /** Texto de arriba en la pantalla de la tableta. */
  titulo?: string;
  /** Segunda línea (p. ej. el nombre de quien firma). */
  subtitulo?: string;
  /** Botón «Aceptar» de la tableta (si no se da, no sale). */
  onAceptar?: () => void;
  /** Botón «Cancelar» de la tableta (si no se da, no sale). */
  onCancelar?: () => void;
}

const PanelFirma = forwardRef<PanelFirmaRef, {
  onCambio?: (hayFirma: boolean, dispositivo: "wacom" | "pantalla") => void;
  deshabilitado?: boolean;
  enTableta?: EnTableta;
}>(function PanelFirma({ onCambio, deshabilitado, enTableta }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trazos = useRef<Trazo[]>([]);
  const actual = useRef<Trazo | null>(null);
  const tableta = useRef<TabletaStu | null>(null);
  const usoWacom = useRef(false);
  const [estado, setEstado] = useState<"sin" | "conectando" | "conectada">("sin");
  const [nombreTableta, setNombreTableta] = useState("");
  const [hayFirma, setHayFirma] = useState(false);
  const [botonesTableta, setBotonesTableta] = useState(false);
  const pantalla = useRef<PantallaStu | null>(null);
  const fechaPintada = useRef("");
  const pulsado = useRef<BotonStu | null>(null);
  const enTabletaRef = useRef(enTableta);
  enTabletaRef.current = enTableta;
  const hid = webHidDisponible();

  const pintarSegmento = useCallback((a: { x: number; y: number; p: number }, b: { x: number; y: number; p: number }) => {
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    ctx.strokeStyle = TINTA;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = 1.6 + 3.2 * ((a.p + b.p) / 2);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }, []);

  const avisar = useCallback(() => {
    const hay = trazos.current.some((tr) => tr.length > 1);
    setHayFirma(hay);
    onCambio?.(hay, usoWacom.current ? "wacom" : "pantalla");
  }, [onCambio]);

  const limpiarLienzo = useCallback(() => {
    const c = canvasRef.current;
    c?.getContext("2d")?.clearRect(0, 0, ANCHO, ALTO);
    trazos.current = [];
    actual.current = null;
    usoWacom.current = false;
  }, []);

  // Pantalla de la tableta: con botones (si los admite) o en blanco.
  const pintarTableta = useCallback(async (tb: TabletaStu): Promise<boolean> => {
    const et = enTabletaRef.current;
    if (!et || !tb.monocromo) { pantalla.current = null; setBotonesTableta(false); await tb.borrarPantalla(); return false; }
    const botones: BotonStu[] = ["borrar", ...(et.onCancelar ? ["cancelar" as const] : []), ...(et.onAceptar ? ["aceptar" as const] : [])];
    let invertir = false;
    try { invertir = localStorage.getItem(CLAVE_INVERTIR) === "1"; } catch { /* sin almacenamiento */ }
    fechaPintada.current = fechaHoraMadrid();
    const p = pantallaConBotones(tb.capacidad.pantallaAncho, tb.capacidad.pantallaAlto, { titulo: et.titulo, subtitulo: et.subtitulo, fechaHora: fechaPintada.current, botones, invertir });
    const ok = await tb.mostrarImagen1Bit(p.bits);
    pantalla.current = ok ? p : null;
    setBotonesTableta(ok);
    return ok;
  }, []);

  const borrar = useCallback(() => {
    limpiarLienzo();
    const tb = tableta.current;
    if (tb) void (pantalla.current ? pintarTableta(tb) : tb.borrarPantalla()).catch(() => {});
    avisar();
  }, [avisar, limpiarLienzo, pintarTableta]);
  const borrarRef = useRef(borrar);
  borrarRef.current = borrar;

  // Añade un punto (en píxeles del lienzo) al trazo en curso.
  const punto = useCallback((x: number, y: number, p: number, abajo: boolean) => {
    if (deshabilitado) return;
    if (!abajo) {
      if (actual.current) { actual.current = null; avisar(); }
      return;
    }
    const pt = { x, y, p };
    if (!actual.current) {
      actual.current = [pt];
      trazos.current.push(actual.current);
      pintarSegmento(pt, { ...pt, x: pt.x + 0.1 });
      return;
    }
    const ult = actual.current[actual.current.length - 1];
    if (Math.abs(ult.x - x) + Math.abs(ult.y - y) < 0.8) return;
    actual.current.push(pt);
    pintarSegmento(ult, pt);
  }, [avisar, deshabilitado, pintarSegmento]);

  // ── Tableta Wacom ──
  // La conexión vive mientras el panel esté abierto: lo que cambia en cada
  // render (punto, onCambio…) se lee de una ref para no reconectar.
  const puntoRef = useRef(punto);
  puntoRef.current = punto;
  const deshabilitadoRef = useRef(deshabilitado);
  deshabilitadoRef.current = deshabilitado;
  // Mientras no se pueda firmar, la tableta tampoco pinta tinta.
  useEffect(() => {
    const tb = tableta.current;
    if (!tb) return;
    void (async () => {
      if (pantalla.current) await pintarTableta(tb); else await tb.borrarPantalla();
      await tb.tinta(!deshabilitado);
    })().catch(() => {});
  }, [deshabilitado, pintarTableta]);

  // La hora de la tableta se pone al día cada minuto mientras nadie firma
  // (repintar la pantalla borraría una firma a medias).
  useEffect(() => {
    const id = window.setInterval(() => {
      const tb = tableta.current;
      if (!tb || !pantalla.current || actual.current || trazos.current.length || fechaHoraMadrid() === fechaPintada.current) return;
      void pintarTableta(tb).then((ok) => (ok && deshabilitadoRef.current ? tb.tinta(false) : undefined)).catch(() => {});
    }, 15000);
    return () => window.clearInterval(id);
  }, [pintarTableta]);

  // Si cambia el texto de la tableta (p. ej. se escribe el nombre del
  // firmante) y aún no se ha firmado, se repinta con el texto nuevo.
  const tituloTableta = `${enTableta?.titulo || ""}|${enTableta?.subtitulo || ""}`;
  useEffect(() => {
    const tb = tableta.current;
    if (!tb || !pantalla.current || actual.current || trazos.current.length) return;
    const h = window.setTimeout(() => {
      void pintarTableta(tb).then((ok) => (ok && deshabilitadoRef.current ? tb.tinta(false) : undefined)).catch(() => {});
    }, 600);
    return () => window.clearTimeout(h);
  }, [tituloTableta, pintarTableta]);

  const pulsarBoton = useCallback((b: BotonStu) => {
    if (b === "borrar") borrarRef.current();
    else if (b === "aceptar") enTabletaRef.current?.onAceptar?.();
    else enTabletaRef.current?.onCancelar?.();
  }, []);

  const alPuntoStu = useCallback((p: PuntoStu) => {
    const pt = pantalla.current;
    if (pt) {
      // Franja de botones: se pulsa al levantar el lápiz sobre el mismo botón.
      if (p.y >= pt.yBotones) {
        const b = pt.botones.find((z) => p.x >= z.x0 && p.x < z.x1)?.id || null;
        if (p.abajo) {
          if (!pulsado.current && !actual.current) pulsado.current = b;
          puntoRef.current(0, 0, 0, false); // si venía firmando, el trazo acaba aquí
        } else if (pulsado.current) {
          const pul = pulsado.current;
          pulsado.current = null;
          if (pul === b) pulsarBoton(pul);
        }
        return;
      }
      if (pulsado.current) {
        if (!p.abajo) pulsado.current = null; // se levantó fuera del botón: no cuenta
        return;
      }
    }
    if (p.abajo) usoWacom.current = true;
    puntoRef.current(p.x * ANCHO, p.y * ALTO, p.presion, p.abajo);
  }, [pulsarBoton]);

  const conectar = useCallback(async (device: any) => {
    setEstado("conectando");
    try {
      const tb = new TabletaStu(device, alPuntoStu);
      tb.onDesconectada = () => { tableta.current = null; setEstado("sin"); aviso.info(t("Se ha desconectado la tableta de firma.")); };
      await tb.abrir(!deshabilitadoRef.current);
      tableta.current = tb;
      setNombreTableta(tb.nombre);
      setEstado("conectada");
      if (enTabletaRef.current && (await pintarTableta(tb)) && deshabilitadoRef.current) await tb.tinta(false);
    } catch (e: any) {
      setEstado("sin");
      aviso.error(t("No se pudo abrir la tableta de firma. Cierra cualquier otro programa de Wacom que la esté usando y vuelve a intentarlo. ({e})", { e: e?.message || e }));
    }
  }, [alPuntoStu, pintarTableta]);

  // Si ya se autorizó antes en este navegador, se conecta sola.
  useEffect(() => {
    let vivo = true;
    void tabletaAutorizada().then((d) => { if (vivo && d) void conectar(d); });
    return () => {
      vivo = false;
      const tb = tableta.current;
      tableta.current = null;
      void tb?.cerrar();
    };
  }, [conectar]);

  const elegir = async () => {
    try {
      const d = await elegirTableta();
      if (d) await conectar(d);
    } catch (e: any) {
      if (e?.name !== "NotFoundError") aviso.error(e?.message || t("No se pudo conectar la tableta."));
    }
  };
  const desconectar = async () => {
    const tb = tableta.current;
    tableta.current = null;
    pantalla.current = null;
    setBotonesTableta(false);
    setEstado("sin");
    await tb?.cerrar();
  };
  const invertirTableta = async () => {
    try { localStorage.setItem(CLAVE_INVERTIR, localStorage.getItem(CLAVE_INVERTIR) === "1" ? "0" : "1"); } catch { /* sin almacenamiento */ }
    const tb = tableta.current;
    if (tb) { await pintarTableta(tb); await tb.tinta(!deshabilitadoRef.current); }
  };

  // ── Dedo / lápiz / ratón sobre la pantalla ──
  const posicion = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * ANCHO, y: ((e.clientY - r.top) / r.height) * ALTO };
  };
  const presionPantalla = (e: React.PointerEvent) => (e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.45);

  const recortar = useCallback((): InfoFirma | null => {
      const validos = trazos.current.filter((tr) => tr.length > 1);
      if (!validos.length) return null;
      // Recorta al contorno de la firma con un margen.
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const tr of validos) for (const p of tr) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      const m = 12;
      x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(ANCHO, x1 + m); y1 = Math.min(ALTO, y1 + m);
      const w = Math.max(20, Math.round(x1 - x0)), h = Math.max(20, Math.round(y1 - y0));
      const out = document.createElement("canvas");
      out.width = w * 2; out.height = h * 2; // al doble, para que se vea nítida en el PDF
      out.getContext("2d")?.drawImage(canvasRef.current!, x0, y0, w, h, 0, 0, w * 2, h * 2);
      return {
        png: out.toDataURL("image/png"), aspecto: Math.max(0.5, w / h),
        dispositivo: usoWacom.current ? "wacom" : "pantalla",
        tableta: usoWacom.current ? tableta.current?.nombre : undefined,
      };
  }, []);

  useImperativeHandle(ref, () => ({
    borrar,
    png: () => recortar()?.png ?? null,
    firma: recortar,
  }), [borrar, recortar]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          {estado === "conectada" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-bold text-emerald-700">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{t("{n} conectada: firme en la tableta", { n: nombreTableta })}
            </span>
          ) : estado === "conectando" ? (
            <span className="inline-flex items-center gap-1.5 text-slate-500"><Loader2 size={12} className="animate-spin" />{t("Conectando con la tableta…")}</span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-slate-500"><PenTool size={12} />{t("Firme en el recuadro con el dedo, lápiz o ratón")}</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {hid && estado === "sin" && (
            <button type="button" onClick={() => void elegir()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
              <Plug size={12} />{t("Conectar Wacom STU")}
            </button>
          )}
          {estado === "conectada" && (
            <button type="button" onClick={() => void desconectar()} title={t("Desconectar la tableta")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800">
              <Unplug size={12} />
            </button>
          )}
          <button type="button" onClick={borrar} disabled={!hayFirma} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40">
            <Eraser size={12} />{t("Borrar firma")}
          </button>
        </div>
      </div>
      <div className="relative rounded-xl border-2 border-dashed border-slate-300 bg-white" style={{ aspectRatio: "1.6" }}>
        <canvas
          ref={canvasRef}
          width={ANCHO}
          height={ALTO}
          aria-label={t("Recuadro de firma")}
          className="absolute inset-0 h-full w-full touch-none cursor-crosshair rounded-xl"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const p = posicion(e); punto(p.x, p.y, presionPantalla(e), true); }}
          onPointerMove={(e) => { if (!actual.current || e.buttons === 0) return; const p = posicion(e); punto(p.x, p.y, presionPantalla(e), true); }}
          onPointerUp={() => punto(0, 0, 0, false)}
          onPointerCancel={() => punto(0, 0, 0, false)}
        />
        <div className={`pointer-events-none absolute left-[8%] right-[8%] border-b border-slate-200 ${botonesTableta ? "bottom-[28%]" : "bottom-[22%]"}`} />
        {!hayFirma && (
          <p className={`pointer-events-none absolute inset-x-0 text-center text-[11px] text-slate-300 ${botonesTableta ? "bottom-[17%]" : "bottom-[10%]"}`}>{t("Firma aquí")}</p>
        )}
        {botonesTableta && pantalla.current && (
          // La misma franja que en la tableta (último séptimo): se puede pulsar aquí también.
          <div className="absolute inset-x-0 bottom-0 flex border-t border-slate-200" style={{ height: `${(1 - pantalla.current.yBotones) * 100}%` }}>
            {pantalla.current.botones.map((b) => (
              <button key={b.id} type="button" onClick={() => pulsarBoton(b.id)} disabled={b.id === "borrar" && !hayFirma}
                className="flex-1 border-r border-slate-200 last:border-r-0 text-[11px] font-bold text-slate-600 hover:bg-slate-50 disabled:text-slate-300">
                {b.id === "borrar" ? t("Borrar") : b.id === "cancelar" ? t("Cancelar") : t("Aceptar")}
              </button>
            ))}
          </div>
        )}
      </div>
      {botonesTableta && (
        <p className="text-[11px] text-slate-400">
          {t("Los botones también están en la pantalla de la tableta.")}{" "}
          <button type="button" onClick={() => void invertirTableta()} className="font-semibold text-slate-500 underline hover:text-slate-800">{t("¿Se ve en negativo? Invertir")}</button>
        </p>
      )}
      {!hid && (
        <p className="text-[11px] text-slate-400">{t("Para firmar con la tableta Wacom STU usa Chrome o Edge en el ordenador.")}</p>
      )}
    </div>
  );
});

export default PanelFirma;
