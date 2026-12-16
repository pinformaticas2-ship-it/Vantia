import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Eraser, Loader2, PenTool, Plug, Unplug } from "lucide-react";
import { TabletaStu, elegirTableta, tabletaAutorizada, webHidDisponible, type PuntoStu } from "../lib/wacomStu";
import { aviso } from "../lib/avisos";
import { t } from "../lib/i18n";

// ── Panel de firma (03/12/2026) ─────────────────────────────────────────────
// Recoge una firma con una tableta Wacom STU (STU-430…) por WebHID o, si no
// hay tableta, con el dedo, el lápiz o el ratón sobre la pantalla. Lo que se
// firma en la tableta se ve a la vez aquí y en la pantalla de la tableta.
// El lienzo tiene la proporción de la STU-430 (320×200 → 1,6).

export interface PanelFirmaRef {
  /** PNG recortado y con fondo transparente; null si no hay firma. */
  png: () => string | null;
  /** Igual que png(), con la proporción ancho/alto (para colocarla en un PDF). */
  firma: () => { png: string; aspecto: number } | null;
  borrar: () => void;
}
type Trazo = { x: number; y: number; p: number }[];

const ANCHO = 800, ALTO = 500; // píxeles internos del lienzo (1,6)
const TINTA = "#0b1f4d";

const PanelFirma = forwardRef<PanelFirmaRef, {
  onCambio?: (hayFirma: boolean, dispositivo: "wacom" | "pantalla") => void;
  deshabilitado?: boolean;
}>(function PanelFirma({ onCambio, deshabilitado }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const trazos = useRef<Trazo[]>([]);
  const actual = useRef<Trazo | null>(null);
  const tableta = useRef<TabletaStu | null>(null);
  const usoWacom = useRef(false);
  const [estado, setEstado] = useState<"sin" | "conectando" | "conectada">("sin");
  const [nombreTableta, setNombreTableta] = useState("");
  const [hayFirma, setHayFirma] = useState(false);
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

  const borrar = useCallback(() => {
    limpiarLienzo();
    void tableta.current?.borrarPantalla().catch(() => {});
    avisar();
  }, [avisar, limpiarLienzo]);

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
    void tb.borrarPantalla().then(() => tb.tinta(!deshabilitado)).catch(() => {});
  }, [deshabilitado]);
  const alPuntoStu = useCallback((p: PuntoStu) => {
    if (p.abajo) usoWacom.current = true;
    puntoRef.current(p.x * ANCHO, p.y * ALTO, p.presion, p.abajo);
  }, []);

  const conectar = useCallback(async (device: any) => {
    setEstado("conectando");
    try {
      const tb = new TabletaStu(device, alPuntoStu);
      tb.onDesconectada = () => { tableta.current = null; setEstado("sin"); aviso.info(t("Se ha desconectado la tableta de firma.")); };
      await tb.abrir(!deshabilitadoRef.current);
      tableta.current = tb;
      setNombreTableta(tb.nombre);
      setEstado("conectada");
    } catch (e: any) {
      setEstado("sin");
      aviso.error(t("No se pudo abrir la tableta de firma. Cierra cualquier otro programa de Wacom que la esté usando y vuelve a intentarlo. ({e})", { e: e?.message || e }));
    }
  }, [alPuntoStu]);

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
    setEstado("sin");
    await tb?.cerrar();
  };

  // ── Dedo / lápiz / ratón sobre la pantalla ──
  const posicion = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * ANCHO, y: ((e.clientY - r.top) / r.height) * ALTO };
  };
  const presionPantalla = (e: React.PointerEvent) => (e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.45);

  const recortar = useCallback((): { png: string; aspecto: number } | null => {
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
      return { png: out.toDataURL("image/png"), aspecto: Math.max(0.5, w / h) };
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
        <div className="pointer-events-none absolute bottom-[22%] left-[8%] right-[8%] border-b border-slate-200" />
        {!hayFirma && (
          <p className="pointer-events-none absolute inset-x-0 bottom-[10%] text-center text-[11px] text-slate-300">{t("Firma aquí")}</p>
        )}
      </div>
      {!hid && (
        <p className="text-[11px] text-slate-400">{t("Para firmar con la tableta Wacom STU usa Chrome o Edge en el ordenador.")}</p>
      )}
    </div>
  );
});

export default PanelFirma;
