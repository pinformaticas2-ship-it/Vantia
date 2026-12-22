import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  X, Loader2, MousePointer2, Type, Highlighter, PenLine, Check, PenTool, Undo2, Trash2, RotateCw,
  ZoomIn, ZoomOut, Save, Copy, Download, ExternalLink, ListChecks, AlertTriangle, Plus, Minus, UserPlus,
} from "lucide-react";
import { t } from "../lib/i18n";
import { confirmar } from "../lib/avisos";
import { useUser } from "@clerk/clerk-react";
import PanelFirma, { type PanelFirmaRef } from "./PanelFirma";

// ── Editor de PDF dentro de Dominica (09/12/2026) ─────────────────────────────
// Abrir un PDF sin instalar nada y: escribir texto, resaltar, dibujar a mano,
// poner marcas ✔, firmar, rellenar los campos del formulario y girar o quitar
// páginas. Todo se guarda en el propio PDF de Dominica (encima, con historial,
// o como copia). El dibujo se hace en coordenadas de la página tal como se ve
// (escala 1) y al guardar se pasa a coordenadas del PDF con pdf.js
// (convertToPdfPoint); el backend (services/pdfEditor) lo escribe con pdf-lib.

let pdfjsPromise: Promise<any> | null = null;
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerSrc = (worker as any).default;
    return pdfjs;
  });
  return pdfjsPromise;
}

type Herramienta = "mano" | "texto" | "resaltar" | "dibujar" | "marca" | "firma";
type Item =
  | { id: string; tipo: "texto"; pagina: number; x: number; y: number; tam: number; texto: string; color: string }
  | { id: string; tipo: "resaltado"; pagina: number; x: number; y: number; w: number; h: number }
  | { id: string; tipo: "trazo"; pagina: number; puntos: [number, number][]; grosor: number; color: string }
  | { id: string; tipo: "marca"; pagina: number; x: number; y: number; tam: number }
  | { id: string; tipo: "imagen"; pagina: number; x: number; y: number; w: number; h: number; png: string; firmante?: string };

// Firmantes del documento (18/12/2026): cada uno con su firma (y, si se pide,
// su nombre, DNI y la fecha debajo); se puede colocar cada firma las veces
// que haga falta y ajustar su tamaño.
interface Firmante { id: string; nombre: string; png: string; aspecto: number; conPie: boolean }

/** Tamaño inicial de una firma en el PDF según su forma (puntos de PDF). */
function tamFirma(aspecto: number, conPie = false) {
  // Con el pie de datos debajo, más ancha para que el texto se lea (≈ 10 pt).
  if (conPie) { const w = 230; return { w, h: w / aspecto }; }
  const alto = aspecto >= 2.2 ? 60 : aspecto >= 1.2 ? 75 : 90;
  let w = alto * aspecto;
  if (w > 230) w = 230;
  return { w, h: w / aspecto };
}

interface Campo { nombre: string; tipo: "texto" | "casilla" | "opciones" | "radio"; valor: string | boolean; opciones: string[]; soloLectura: boolean }
interface Pagina { ancho: number; alto: number; vp: any; page: any }

export interface EdicionPdf {
  anotaciones: any[];
  campos: Record<string, string | boolean>;
  rotar: Record<string, number>;
  quitar: number[];
}

const COLORES = ["#0f172a", "#1d4ed8", "#b91c1c"];
const nuevoId = () => Math.random().toString(36).slice(2);

export default function EditorPdf({ nombre, cargar, guardar, onCerrar, puedeCopia = false, descargar, abrirNavegador, abrirEscritorio }: {
  nombre: string;
  /** Bytes del PDF. */
  cargar: () => Promise<ArrayBuffer>;
  /** Guarda lo hecho (encima o como copia). */
  guardar: (e: EdicionPdf, copia: boolean) => Promise<void>;
  onCerrar: () => void;
  puedeCopia?: boolean;
  descargar?: () => void;
  abrirNavegador?: () => void;
  /** Solo en los equipos con el conector: abrir en PDF Studio. */
  abrirEscritorio?: () => void;
}) {
  const [paginas, setPaginas] = useState<Pagina[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [herramienta, setHerramienta] = useState<Herramienta>("mano");
  const [items, setItems] = useState<Item[]>([]);
  const historial = useRef<Item[][]>([]);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [tamTexto, setTamTexto] = useState(12);
  const [colorActual, setColorActual] = useState(COLORES[0]);
  const [campos, setCampos] = useState<Campo[]>([]);
  const [valores, setValores] = useState<Record<string, string | boolean>>({});
  const [verCampos, setVerCampos] = useState(false);
  const [rotar, setRotar] = useState<Record<number, number>>({});
  const [quitar, setQuitar] = useState<Set<number>>(new Set());
  const [firmantes, setFirmantes] = useState<Firmante[]>([]);
  const [firmaActual, setFirmaActual] = useState<string | null>(null);
  const firma = firmantes.find((f) => f.id === firmaActual) || null;
  const [pidiendoFirma, setPidiendoFirma] = useState(false);
  const [guardando, setGuardando] = useState<null | "encima" | "copia">(null);
  const contenedor = useRef<HTMLDivElement>(null);

  // ── Cargar el PDF ─────────────────────────────────────────────────────────
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const [pdfjs, datos] = await Promise.all([loadPdfjs(), cargar()]);
        const doc = await pdfjs.getDocument({ data: new Uint8Array(datos) }).promise;
        const lista: Pagina[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          const page = await doc.getPage(i);
          const vp = page.getViewport({ scale: 1 });
          lista.push({ ancho: vp.width, alto: vp.height, vp, page });
        }
        if (!vivo) return;
        setPaginas(lista);
        // Ajustar al ancho disponible.
        const ancho = (contenedor.current?.clientWidth || 900) - 48;
        setZoom(Math.max(0.5, Math.min(1.6, ancho / Math.max(...lista.map((p) => p.ancho)))));
        // Campos del formulario.
        const objetos = await doc.getFieldObjects().catch(() => null);
        if (objetos && vivo) {
          const cs: Campo[] = [];
          for (const [n, ws] of Object.entries<any[]>(objetos)) {
            const w = ws[0];
            if (!w || ["button", "signature"].includes(w.type)) continue;
            if (w.type === "text") cs.push({ nombre: n, tipo: "texto", valor: String(w.value ?? ""), opciones: [], soloLectura: !!w.readOnly });
            else if (w.type === "checkbox") cs.push({ nombre: n, tipo: "casilla", valor: !!w.value && w.value !== "Off", opciones: [], soloLectura: !!w.readOnly });
            else if (w.type === "radiobutton") cs.push({ nombre: n, tipo: "radio", valor: String(ws.find((x: any) => x.value && x.value !== "Off")?.value ?? ""), opciones: ws.map((x: any) => String(x.buttonValue ?? x.exportValues ?? "")).filter(Boolean), soloLectura: !!w.readOnly });
            else if (w.type === "combobox" || w.type === "listbox") cs.push({ nombre: n, tipo: "opciones", valor: String(Array.isArray(w.value) ? w.value[0] ?? "" : w.value ?? ""), opciones: (w.items || []).map((it: any) => String(it.exportValue ?? it.displayValue ?? "")), soloLectura: !!w.readOnly });
          }
          setCampos(cs);
          if (cs.length) setVerCampos(true);
        }
      } catch (e: any) {
        if (vivo) setError(/password/i.test(String(e?.name || e?.message)) ? t("El PDF está protegido con contraseña.") : t("No se pudo abrir el PDF."));
      }
    })();
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Historial y cambios ───────────────────────────────────────────────────
  const cambiar = useCallback((fn: (prev: Item[]) => Item[]) => {
    setItems((prev) => { historial.current.push(prev); if (historial.current.length > 100) historial.current.shift(); return fn(prev); });
  }, []);
  const deshacer = useCallback(() => { const p = historial.current.pop(); if (p) { setItems(p); setSeleccion(null); setEditando(null); } }, []);
  const borrarSel = useCallback(() => { if (seleccion) { cambiar((p) => p.filter((i) => i.id !== seleccion)); setSeleccion(null); setEditando(null); } }, [seleccion, cambiar]);
  const hayCambios = items.length > 0 || Object.keys(valores).length > 0 || Object.keys(rotar).length > 0 || quitar.size > 0;

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (editando || (e.target as HTMLElement)?.closest?.("input, textarea, select")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); deshacer(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && seleccion) { e.preventDefault(); borrarSel(); }
      else if (e.key === "Escape") { setSeleccion(null); setHerramienta("mano"); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [editando, seleccion, deshacer, borrarSel]);

  const cerrar = async () => {
    if (hayCambios && !(await confirmar({ titulo: t("Cerrar sin guardar"), mensaje: t("Hay cambios sin guardar en el PDF. Si cierras, se pierden."), confirmar: t("Cerrar sin guardar") }))) return;
    onCerrar();
  };

  // ── Guardar: de la página como se ve a coordenadas del PDF ───────────────
  const aEdicion = (): EdicionPdf => {
    const an: any[] = [];
    for (const it of items) {
      const pg = paginas[it.pagina];
      if (!pg) continue;
      const P = (x: number, y: number) => { const [px, py] = pg.vp.convertToPdfPoint(x, y); return [px, py] as [number, number]; };
      if (it.tipo === "texto") {
        it.texto.split("\n").forEach((linea, i) => {
          if (!linea.trim()) return;
          const [x, y] = P(it.x + 2, it.y + it.tam * (0.95 + i * 1.25));
          an.push({ tipo: "texto", pagina: it.pagina, x, y, tam: it.tam, texto: linea, color: it.color });
        });
      } else if (it.tipo === "resaltado") {
        const [x1, y1] = P(it.x, it.y); const [x2, y2] = P(it.x + it.w, it.y + it.h);
        an.push({ tipo: "resaltado", pagina: it.pagina, x1, y1, x2, y2 });
      } else if (it.tipo === "trazo") {
        an.push({ tipo: "trazo", pagina: it.pagina, puntos: it.puntos.map(([x, y]) => P(x, y)), grosor: it.grosor, color: it.color });
      } else if (it.tipo === "marca") {
        const [x, y] = P(it.x, it.y + it.tam * 0.9);
        an.push({ tipo: "marca", pagina: it.pagina, x, y, tam: it.tam });
      } else if (it.tipo === "imagen") {
        const [x, y] = P(it.x, it.y + it.h);
        an.push({ tipo: "imagen", pagina: it.pagina, x, y, w: it.w, h: it.h, png: it.png });
      }
    }
    return { anotaciones: an, campos: valores, rotar: Object.fromEntries(Object.entries(rotar).filter(([, g]) => g % 360)), quitar: [...quitar] };
  };
  const hacerGuardar = async (copia: boolean) => {
    if (quitar.size >= paginas.length) { setError(t("No se pueden quitar todas las páginas.")); return; }
    setGuardando(copia ? "copia" : "encima");
    try { await guardar(aEdicion(), copia); }
    catch (e: any) { setError(e?.message || t("No se pudo guardar el PDF.")); }
    finally { setGuardando(null); }
  };

  // ── Dibujo sobre cada página ──────────────────────────────────────────────
  const arrastre = useRef<null | { modo: "mover" | "resaltar" | "dibujar" | "escalar"; id: string; pagina: number; x0: number; y0: number; ox: number; oy: number }>(null);
  const local = (e: React.PointerEvent, el: HTMLElement) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / zoom, (e.clientY - r.top) / zoom] as [number, number]; };

  const alPulsarPagina = (e: React.PointerEvent<HTMLDivElement>, pagina: number) => {
    if ((e.target as HTMLElement).closest("[data-item]")) return;
    if (rotar[pagina] % 360 || quitar.has(pagina)) return;
    const [x, y] = local(e, e.currentTarget);
    setSeleccion(null);
    if (herramienta !== "mano") e.preventDefault();
    if (herramienta === "texto") {
      const id = nuevoId();
      cambiar((p) => [...p, { id, tipo: "texto", pagina, x, y: y - tamTexto * 0.7, tam: tamTexto, texto: "", color: colorActual }]);
      setSeleccion(id); setEditando(id);
    } else if (herramienta === "marca") {
      cambiar((p) => [...p, { id: nuevoId(), tipo: "marca", pagina, x: x - 7, y: y - 9, tam: 16 }]);
    } else if (herramienta === "firma") {
      if (!firma) { setPidiendoFirma(true); return; }
      const { w, h } = tamFirma(firma.aspecto, firma.conPie);
      const id = nuevoId();
      cambiar((p) => [...p, { id, tipo: "imagen", pagina, x: x - w / 2, y: y - h / 2, w, h, png: firma.png, firmante: firma.nombre }]);
      setSeleccion(id); setHerramienta("mano");
    } else if (herramienta === "resaltar" || herramienta === "dibujar") {
      e.currentTarget.setPointerCapture(e.pointerId);
      const id = nuevoId();
      if (herramienta === "resaltar") cambiar((p) => [...p, { id, tipo: "resaltado", pagina, x, y, w: 0, h: 0 }]);
      else cambiar((p) => [...p, { id, tipo: "trazo", pagina, puntos: [[x, y]], grosor: 1.6, color: colorActual }]);
      arrastre.current = { modo: herramienta, id, pagina, x0: x, y0: y, ox: 0, oy: 0 };
    }
  };
  const alMover = (e: React.PointerEvent<HTMLDivElement>) => {
    const a = arrastre.current;
    if (!a) return;
    const [x, y] = local(e, e.currentTarget);
    setItems((prev) => prev.map((it) => {
      if (it.id !== a.id) return it;
      if (a.modo === "resaltar" && it.tipo === "resaltado") return { ...it, x: Math.min(a.x0, x), y: Math.min(a.y0, y), w: Math.abs(x - a.x0), h: Math.abs(y - a.y0) };
      if (a.modo === "dibujar" && it.tipo === "trazo") return { ...it, puntos: [...it.puntos, [x, y]] };
      if (a.modo === "mover" && "x" in it) return { ...it, x: x - a.ox, y: y - a.oy };
      // Escalar una firma desde la esquina: mantiene la proporción (ox/oy = ancho/alto al empezar).
      if (a.modo === "escalar" && it.tipo === "imagen") {
        const w = Math.max(24, Math.min(560, a.ox + Math.max(x - a.x0, (y - a.y0) * (a.ox / a.oy))));
        return { ...it, w, h: w * (a.oy / a.ox) };
      }
      return it;
    }));
  };
  const alSoltar = () => {
    const a = arrastre.current;
    arrastre.current = null;
    if (!a) return;
    // Un clic sin arrastrar no deja un resaltado vacío ni un punto suelto.
    setItems((prev) => prev.filter((it) => it.id !== a.id || !((it.tipo === "resaltado" && (it.w < 3 || it.h < 3)) || (it.tipo === "trazo" && it.puntos.length < 2))));
  };
  const empezarMover = (e: React.PointerEvent, it: Item) => {
    e.stopPropagation();
    setSeleccion(it.id);
    if (herramienta !== "mano" || !("x" in it) || editando === it.id) return;
    const pagEl = (e.currentTarget as HTMLElement).closest("[data-pagina]") as HTMLElement;
    pagEl.setPointerCapture(e.pointerId);
    const [x, y] = local(e as any, pagEl);
    historial.current.push(items);
    arrastre.current = { modo: "mover", id: it.id, pagina: it.pagina, x0: x, y0: y, ox: x - it.x, oy: y - it.y };
  };

  const empezarEscalar = (e: React.PointerEvent, it: Item) => {
    e.stopPropagation();
    if (it.tipo !== "imagen") return;
    const pagEl = (e.currentTarget as HTMLElement).closest("[data-pagina]") as HTMLElement;
    pagEl.setPointerCapture(e.pointerId);
    const [x, y] = local(e as any, pagEl);
    historial.current.push(items);
    setSeleccion(it.id);
    arrastre.current = { modo: "escalar", id: it.id, pagina: it.pagina, x0: x, y0: y, ox: it.w, oy: it.h };
  };
  /** Agrandar o achicar la firma seleccionada un 15 %, sin moverle el centro. */
  const escalarSel = (factor: number) => cambiar((p) => p.map((it) => {
    if (it.id !== seleccion || it.tipo !== "imagen") return it;
    const w = Math.max(24, Math.min(560, it.w * factor)), h = w * (it.h / it.w);
    return { ...it, x: it.x + (it.w - w) / 2, y: it.y + (it.h - h) / 2, w, h };
  }));

  const botonH = (h: Herramienta, Icono: any, etiqueta: string) => (
    <button type="button" onClick={() => { setHerramienta(h); setSeleccion(null); if (h === "firma" && !firma) setPidiendoFirma(true); }} title={etiqueta}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${herramienta === h ? "bg-red-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
      <Icono size={15} /><span className="hidden lg:inline">{etiqueta}</span>
    </button>
  );

  const cursor = herramienta === "texto" ? "text" : herramienta === "mano" ? "default" : "crosshair";

  return createPortal(
    <div className="fixed inset-0 z-[10040] flex flex-col bg-slate-100">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-slate-900">{nombre}</p>
          <p className="text-[11px] text-slate-500">{paginas.length ? `${paginas.length} ${paginas.length === 1 ? t("página") : t("páginas")}` : t("Cargando…")}{hayCambios && <span className="ml-1 font-semibold text-amber-600">· {t("cambios sin guardar")}</span>}</p>
        </div>
        {abrirEscritorio && <button type="button" onClick={abrirEscritorio} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" title={t("Abrir con PDF Studio")}><ExternalLink size={14} /><span className="hidden md:inline">PDF Studio</span></button>}
        {abrirNavegador && <button type="button" onClick={abrirNavegador} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" title={t("Abrir en el navegador")}><ExternalLink size={14} /><span className="hidden md:inline">{t("Navegador")}</span></button>}
        {descargar && <button type="button" onClick={descargar} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50" title={t("Descargar")}><Download size={14} /><span className="hidden md:inline">{t("Descargar")}</span></button>}
        {puedeCopia && (
          <button type="button" disabled={!hayCambios || !!guardando} onClick={() => void hacerGuardar(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            {guardando === "copia" ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />}{t("Guardar como copia")}</button>
        )}
        <button type="button" disabled={!hayCambios || !!guardando} onClick={() => void hacerGuardar(false)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
          {guardando === "encima" ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{t("Guardar")}</button>
        <button type="button" onClick={() => void cerrar()} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label={t("Cerrar")}><X size={18} /></button>
      </div>

      {/* Herramientas */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-white px-3 py-1.5">
        {botonH("mano", MousePointer2, t("Seleccionar"))}
        {botonH("texto", Type, t("Texto"))}
        {botonH("resaltar", Highlighter, t("Resaltar"))}
        {botonH("dibujar", PenLine, t("Dibujar"))}
        {botonH("marca", Check, t("Marca"))}
        {botonH("firma", PenTool, t("Firma"))}
        <span className="mx-1 h-5 w-px bg-slate-200" />
        {(herramienta === "texto" || herramienta === "dibujar") && (
          <div className="flex items-center gap-1">
            {COLORES.map((c) => <button key={c} type="button" onClick={() => setColorActual(c)} className={`h-5 w-5 rounded-full border-2 ${colorActual === c ? "border-red-500" : "border-white"} shadow`} style={{ background: c }} aria-label={c} />)}
          </div>
        )}
        {herramienta === "texto" && (
          <select value={tamTexto} onChange={(e) => setTamTexto(Number(e.target.value))} className="ml-1 rounded-md border border-slate-200 px-1.5 py-1 text-xs">
            {[9, 10, 11, 12, 14, 16, 20, 24].map((n) => <option key={n} value={n}>{n} pt</option>)}
          </select>
        )}
        {herramienta === "firma" && (
          <div className="flex flex-wrap items-center gap-1">
            {firmantes.map((f, i) => (
              <button key={f.id} type="button" onClick={() => setFirmaActual(f.id)} title={t("Pulsa en el PDF para colocar esta firma")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs font-semibold ${firmaActual === f.id ? "border-red-500 bg-red-50 text-red-700" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                <img src={f.png} alt="" className="h-4 max-w-[48px] object-contain" />{f.nombre || t("Firmante {n}", { n: i + 1 })}
              </button>
            ))}
            <button type="button" onClick={() => setPidiendoFirma(true)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-800">
              <UserPlus size={13} />{firmantes.length ? t("Añadir firmante") : t("Firmar")}
            </button>
          </div>
        )}
        <span className="flex-1" />
        <button type="button" onClick={deshacer} title={t("Deshacer (Ctrl+Z)")} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><Undo2 size={15} /></button>
        <button type="button" onClick={borrarSel} disabled={!seleccion} title={t("Quitar lo seleccionado (Supr)")} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40"><Trash2 size={15} /></button>
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <button type="button" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t("Alejar")}><ZoomOut size={15} /></button>
        <span className="w-10 text-center text-xs tabular-nums text-slate-500">{Math.round(zoom * 100)}%</span>
        <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t("Acercar")}><ZoomIn size={15} /></button>
        {campos.length > 0 && (
          <button type="button" onClick={() => setVerCampos((v) => !v)} className={`ml-1 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold ${verCampos ? "bg-slate-800 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
            <ListChecks size={15} />{t("Formulario")} ({campos.length})</button>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          <AlertTriangle size={15} />{error}<button type="button" onClick={() => setError(null)} className="ml-auto text-xs font-semibold">{t("Cerrar")}</button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* Páginas */}
        <div ref={contenedor} className="min-w-0 flex-1 overflow-auto px-6 py-6" onPointerDown={(e) => { if (e.target === e.currentTarget) setSeleccion(null); }}>
          {!paginas.length && !error && <div className="flex h-full items-center justify-center text-slate-400"><Loader2 className="animate-spin" /></div>}
          <div className="mx-auto flex w-fit flex-col items-center gap-6">
            {paginas.map((pg, i) => (
              <PaginaPdf key={i} pg={pg} indice={i} zoom={zoom} cursor={cursor} items={items.filter((it) => it.pagina === i)}
                seleccion={seleccion} editando={editando} rotacion={rotar[i] || 0} quitada={quitar.has(i)}
                onPulsar={(e) => alPulsarPagina(e, i)} onMover={alMover} onSoltar={alSoltar}
                onItem={empezarMover} onEscalar={empezarEscalar} onMas={() => escalarSel(1.15)} onMenos={() => escalarSel(1 / 1.15)} onBorrar={borrarSel}
                onTexto={(id, texto) => setItems((p) => p.map((it) => (it.id === id && it.tipo === "texto" ? { ...it, texto } : it)))}
                onEditar={(id) => { setEditando(id); setSeleccion(id); }}
                onFinTexto={(id) => { setEditando(null); setItems((p) => p.filter((it) => it.id !== id || it.tipo !== "texto" || it.texto.trim())); }}
                onRotar={() => setRotar((r) => ({ ...r, [i]: ((r[i] || 0) + 90) % 360 }))}
                onQuitar={() => setQuitar((q) => { const n = new Set(q); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
              />
            ))}
          </div>
        </div>

        {/* Formulario */}
        {verCampos && campos.length > 0 && (
          <aside className="w-80 shrink-0 overflow-y-auto border-l border-slate-200 bg-white p-4">
            <p className="text-sm font-bold text-slate-900">{t("Campos del formulario")}</p>
            <p className="mb-3 mt-0.5 text-xs text-slate-500">{t("Lo que escribas aquí se guarda en los campos del PDF.")}</p>
            <div className="space-y-3">
              {campos.map((c) => {
                const v = valores[c.nombre] ?? c.valor;
                const poner = (x: string | boolean) => setValores((p) => ({ ...p, [c.nombre]: x }));
                return (
                  <label key={c.nombre} className="block">
                    <span className="mb-1 block truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500" title={c.nombre}>{c.nombre}</span>
                    {c.tipo === "texto" && <input value={String(v)} disabled={c.soloLectura} onChange={(e) => poner(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm" />}
                    {c.tipo === "casilla" && <input type="checkbox" checked={!!v} disabled={c.soloLectura} onChange={(e) => poner(e.target.checked)} className="h-4 w-4 accent-red-600" />}
                    {(c.tipo === "opciones" || c.tipo === "radio") && (
                      <select value={String(v)} disabled={c.soloLectura} onChange={(e) => poner(e.target.value)} className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
                        <option value="">—</option>
                        {c.opciones.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    )}
                  </label>
                );
              })}
            </div>
          </aside>
        )}
      </div>

      {pidiendoFirma && (
        <PedirFirma numero={firmantes.length + 1} documento={nombre} onCancelar={() => { setPidiendoFirma(false); if (!firma) setHerramienta("mano"); }}
          onListo={(png, aspecto, nombre, conPie) => {
            const id = nuevoId();
            setFirmantes((l) => [...l, { id, png, aspecto, nombre, conPie }]);
            setFirmaActual(id); setPidiendoFirma(false); setHerramienta("firma");
          }} />
      )}
    </div>,
    document.body,
  );
}

// ── Una página: lienzo de pdf.js + capa de anotaciones ──────────────────────
function PaginaPdf({ pg, indice, zoom, cursor, items, seleccion, editando, rotacion, quitada, onPulsar, onMover, onSoltar, onItem, onEscalar, onMas, onMenos, onBorrar, onTexto, onEditar, onFinTexto, onRotar, onQuitar }: {
  pg: Pagina; indice: number; zoom: number; cursor: string; items: Item[]; seleccion: string | null; editando: string | null;
  rotacion: number; quitada: boolean;
  onPulsar: (e: React.PointerEvent<HTMLDivElement>) => void; onMover: (e: React.PointerEvent<HTMLDivElement>) => void; onSoltar: () => void;
  onItem: (e: React.PointerEvent, it: Item) => void; onTexto: (id: string, texto: string) => void; onEditar: (id: string) => void; onFinTexto: (id: string) => void;
  onEscalar: (e: React.PointerEvent, it: Item) => void; onMas: () => void; onMenos: () => void; onBorrar: () => void;
  onRotar: () => void; onQuitar: () => void;
}) {
  const lienzo = useRef<HTMLCanvasElement>(null);
  const visible = useRef<HTMLDivElement>(null);
  const [verla, setVerla] = useState(indice < 3);
  // Solo se pinta cuando se acerca a la vista (PDF largos).
  useEffect(() => {
    if (verla || !visible.current) return;
    const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) setVerla(true); }, { rootMargin: "800px" });
    io.observe(visible.current);
    return () => io.disconnect();
  }, [verla]);
  // Un solo pintado a la vez en el mismo lienzo (si no, pdf.js cancela y la página sale en blanco).
  const pintando = useRef<any>(null);
  useEffect(() => {
    if (!verla || !lienzo.current) return;
    let anulado = false;
    (async () => {
      const pdfjs = await loadPdfjs();
      const previo = pintando.current;
      if (previo) { try { previo.cancel(); } catch { /* */ } await previo.promise.catch(() => {}); }
      if (anulado || !lienzo.current) return;
      const dpr = window.devicePixelRatio || 1;
      const vp = pg.page.getViewport({ scale: zoom * dpr });
      const c = lienzo.current;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      // ENABLE: los campos del formulario se pintan con su valor actual.
      const tarea = pg.page.render({ canvasContext: c.getContext("2d")!, viewport: vp, annotationMode: pdfjs.AnnotationMode.ENABLE });
      pintando.current = tarea;
      await tarea.promise.catch(() => {});
      if (pintando.current === tarea) pintando.current = null;
    })();
    return () => { anulado = true; };
  }, [verla, zoom, pg]);

  const w = pg.ancho * zoom, h = pg.alto * zoom;
  const bloqueada = rotacion % 360 !== 0 || quitada;
  return (
    <div ref={visible} className="relative" style={{ width: rotacion % 180 ? h : w, height: rotacion % 180 ? w : h }}>
      <div className="absolute -top-5 left-0 right-0 flex items-center justify-between text-[11px] text-slate-400">
        <span>{t("Página")} {indice + 1}</span>
        <span className="flex gap-1">
          <button type="button" onClick={onRotar} title={t("Girar la página")} className="rounded p-0.5 hover:bg-white hover:text-slate-700"><RotateCw size={12} /></button>
          <button type="button" onClick={onQuitar} title={quitada ? t("Recuperar la página") : t("Quitar la página")} className={`rounded p-0.5 hover:bg-white ${quitada ? "text-red-600" : "hover:text-red-600"}`}><Trash2 size={12} /></button>
        </span>
      </div>
      <div data-pagina={indice} className="absolute left-1/2 top-1/2 select-none bg-white shadow-md"
        style={{ width: w, height: h, transform: `translate(-50%, -50%) rotate(${rotacion}deg)`, cursor: bloqueada ? "not-allowed" : cursor, touchAction: "none" }}
        onPointerDown={onPulsar} onPointerMove={onMover} onPointerUp={onSoltar} onPointerCancel={onSoltar}>
        <canvas ref={lienzo} style={{ width: w, height: h }} className="block" />
        <svg className="pointer-events-none absolute inset-0" width={w} height={h}>
          {items.map((it) => it.tipo === "resaltado" ? (
            <rect key={it.id} x={it.x * zoom} y={it.y * zoom} width={it.w * zoom} height={it.h * zoom} fill="#facc15" opacity={0.38} style={{ mixBlendMode: "multiply" }}
              stroke={seleccion === it.id ? "#dc2626" : "none"} strokeDasharray="4 3" />
          ) : it.tipo === "trazo" ? (
            <polyline key={it.id} points={it.puntos.map(([x, y]) => `${x * zoom},${y * zoom}`).join(" ")} fill="none" stroke={it.color} strokeWidth={it.grosor * zoom}
              strokeLinecap="round" strokeLinejoin="round" opacity={seleccion === it.id ? 0.6 : 1} />
          ) : null)}
        </svg>
        {/* Para poder seleccionar resaltados y trazos con la herramienta de selección */}
        {items.filter((it) => it.tipo === "resaltado").map((it: any) => (
          <div key={`s-${it.id}`} data-item onPointerDown={(e) => onItem(e, it)} className="absolute" style={{ left: it.x * zoom, top: it.y * zoom, width: it.w * zoom, height: it.h * zoom, cursor: "move" }} />
        ))}
        {items.map((it) => {
          if (it.tipo === "texto") {
            const estilo = { left: it.x * zoom, top: it.y * zoom, fontSize: it.tam * zoom, color: it.color, lineHeight: 1.25, fontFamily: "Helvetica, Arial, sans-serif" };
            return editando === it.id ? (
              <textarea key={it.id} data-item autoFocus value={it.texto} onChange={(e) => onTexto(it.id, e.target.value)} onBlur={() => onFinTexto(it.id)}
                onPointerDown={(e) => e.stopPropagation()} placeholder={t("Escribe aquí")}
                className="absolute resize-none overflow-hidden whitespace-pre border border-dashed border-red-400 bg-white/70 p-0.5 outline-none"
                style={{ ...estilo, width: Math.max(120, Math.max(...it.texto.split("\n").map((l) => l.length), 8) * it.tam * zoom * 0.68 + 24), height: (it.texto.split("\n").length * 1.25 + 0.4) * it.tam * zoom }} />
            ) : (
              <div key={it.id} data-item onPointerDown={(e) => onItem(e, it)} onDoubleClick={() => onEditar(it.id)}
                className={`absolute whitespace-pre p-0.5 ${seleccion === it.id ? "outline outline-1 outline-dashed outline-red-500" : ""}`} style={{ ...estilo, cursor: "move" }}>{it.texto}</div>
            );
          }
          if (it.tipo === "marca") return (
            <div key={it.id} data-item onPointerDown={(e) => onItem(e, it)} className={`absolute font-bold leading-none text-slate-900 ${seleccion === it.id ? "outline outline-1 outline-dashed outline-red-500" : ""}`}
              style={{ left: it.x * zoom, top: it.y * zoom, fontSize: it.tam * zoom, cursor: "move" }}>✔</div>
          );
          if (it.tipo === "imagen") {
            const sel = seleccion === it.id;
            const boton = "flex h-6 w-6 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100";
            return (
              <React.Fragment key={it.id}>
                <img data-item src={it.png} alt="" draggable={false} onPointerDown={(e) => onItem(e, it)} title={it.firmante || undefined}
                  className={`absolute ${sel ? "outline outline-1 outline-dashed outline-red-500" : "hover:outline hover:outline-1 hover:outline-dashed hover:outline-slate-300"}`}
                  style={{ left: it.x * zoom, top: it.y * zoom, width: it.w * zoom, height: it.h * zoom, cursor: "move" }} />
                {sel && (
                  <>
                    {/* Tirador de la esquina: arrastrar para cambiar el tamaño */}
                    <div data-item onPointerDown={(e) => onEscalar(e, it)} title={t("Arrastra para cambiar el tamaño")}
                      className="absolute h-3.5 w-3.5 rounded-sm border-2 border-white bg-red-500 shadow"
                      style={{ left: (it.x + it.w) * zoom - 7, top: (it.y + it.h) * zoom - 7, cursor: "nwse-resize" }} />
                    <div data-item onPointerDown={(e) => e.stopPropagation()}
                      className="absolute flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-md"
                      style={{ left: it.x * zoom, top: Math.max(0, it.y * zoom - 32) }}>
                      <button type="button" onClick={onMenos} title={t("Más pequeña")} className={boton}><Minus size={13} /></button>
                      <button type="button" onClick={onMas} title={t("Más grande")} className={boton}><Plus size={13} /></button>
                      <button type="button" onClick={onBorrar} title={t("Quitar esta firma")} className={`${boton} hover:text-red-600`}><Trash2 size={13} /></button>
                      {it.firmante && <span className="px-1.5 text-[10px] font-semibold text-slate-500">{it.firmante}</span>}
                    </div>
                  </>
                )}
              </React.Fragment>
            );
          }
          return null;
        })}
        {bloqueada && (
          <div className={`absolute inset-0 flex items-center justify-center ${quitada ? "bg-red-50/80" : "bg-slate-900/5"}`}>
            <span className="rounded-lg bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-600 shadow" style={{ transform: `rotate(${-rotacion}deg)` }}>
              {quitada ? t("Se quitará al guardar") : t("Girada: se guarda así")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Firma a mano ────────────────────────────────────────────────────────────
// Con la tableta Wacom STU (si está conectada) o con el ratón, el lápiz o el
// dedo: el mismo panel que los recibos en efectivo (16/12/2026). Cada firma es
// de un firmante; opcionalmente lleva debajo su nombre, DNI/NIE y la fecha
// (18/12/2026), dibujados en la misma imagen para que escalen con ella.
// Fecha y hora con segundos, en hora de Madrid (la del equipo en el que se firma).
const fechaHoraMadrid = () => new Date().toLocaleString("es-ES", {
  timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit",
}).replace(",", " a las") + " (hora de Madrid)";
/** Referencia corta y única de cada firma, para poder citarla. */
const refFirma = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
const corto = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

async function firmaConPie(png: string, lineas: string[]): Promise<{ png: string; aspecto: number }> {
  const img = await new Promise<HTMLImageElement>((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = png; });
  const tam = Math.max(20, Math.round(img.height * 0.11));
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d")!;
  ctx.font = `${tam}px Helvetica, Arial, sans-serif`;
  const anchoTexto = Math.max(0, ...lineas.map((l) => ctx.measureText(l).width));
  c.width = Math.ceil(Math.max(img.width, anchoTexto + 8));
  c.height = Math.ceil(img.height + lineas.length * tam * 1.3 + tam * 0.4);
  ctx.drawImage(img, (c.width - img.width) / 2, 0);
  ctx.font = `${tam}px Helvetica, Arial, sans-serif`;
  ctx.fillStyle = "#334155";
  ctx.textBaseline = "top";
  ctx.textAlign = "center";
  lineas.forEach((l, i) => ctx.fillText(l, c.width / 2, img.height + tam * 0.2 + i * tam * 1.3));
  return { png: c.toDataURL("image/png"), aspecto: c.width / c.height };
}

function PedirFirma({ numero, documento, onCancelar, onListo }: { numero: number; documento: string; onCancelar: () => void; onListo: (png: string, aspecto: number, nombre: string, conPie: boolean) => void }) {
  const { user } = useUser();
  const panel = useRef<PanelFirmaRef>(null);
  const [vacia, setVacia] = useState(true);
  const [nombre, setNombre] = useState("");
  const [dni, setDni] = useState("");
  const [pie, setPie] = useState(true);
  const listo = async () => {
    const f = panel.current?.firma();
    if (!f) return;
    const n = nombre.trim(), d = dni.trim().toUpperCase();
    // Pie con todo lo que se sabe en el momento de firmar (18/12/2026).
    const registra = user?.fullName || user?.primaryEmailAddress?.emailAddress || "";
    const lineas = pie ? [
      n && `Firmado por ${n}`,
      d && `DNI/NIE ${d}`,
      `Fecha: ${fechaHoraMadrid()}`,
      `Firmado con ${f.dispositivo === "wacom" ? `tableta ${f.tableta || "Wacom STU"}` : "la pantalla del equipo"}`,
      registra && `Registrado en Dominica por ${registra}`,
      documento && `Documento: ${corto(documento, 48)}`,
      `Ref. ${refFirma()}`,
    ].filter(Boolean) as string[] : [];
    const final = lineas.length ? await firmaConPie(f.png, lineas).catch(() => f) : f;
    onListo(final.png, final.aspecto, n, lineas.length > 0);
  };
  const listoRef = useRef(listo);
  listoRef.current = listo;
  const inp = "w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm";
  return (
    <div className="fixed inset-0 z-[10045] flex items-center justify-center bg-slate-900/40 p-4" onPointerDown={onCancelar}>
      <div className="w-full max-w-xl rounded-2xl bg-white p-5 shadow-2xl" onPointerDown={(e) => e.stopPropagation()}>
        <p className="text-sm font-bold text-slate-900">{numero > 1 ? t("Firmante {n}", { n: numero }) : t("Tu firma")}</p>
        <p className="mb-3 mt-0.5 text-xs text-slate-500">{t("Firma en la tableta Wacom, con el ratón o con el dedo. Después pulsa en el PDF donde quieras ponerla.")}</p>
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-[2fr_1fr]">
          <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder={t("Nombre de quien firma (opcional)")} aria-label={t("Nombre de quien firma")} className={inp} />
          <input value={dni} onChange={(e) => setDni(e.target.value)} placeholder={t("DNI/NIE (opcional)")} aria-label={t("DNI/NIE")} className={inp + " font-mono"} />
        </div>
        <PanelFirma ref={panel} onCambio={(hay) => setVacia(!hay)}
          enTableta={{ titulo: nombre.trim() ? t("{n}: firme y pulse Aceptar", { n: nombre.trim() }) : t("Firme y pulse Aceptar"), onAceptar: () => void listoRef.current(), onCancelar }} />
        <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={pie} onChange={(e) => setPie(e.target.checked)} className="accent-red-600" />
          {t("Poner debajo de la firma el nombre, el DNI/NIE, la fecha y hora y los datos de la firma")}
        </label>
        <div className="mt-3 flex items-center justify-end gap-2">
          <button type="button" onClick={onCancelar} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{t("Cancelar")}</button>
          <button type="button" disabled={vacia} onClick={() => void listo()} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">{t("Usar esta firma")}</button>
        </div>
      </div>
    </div>
  );
}

/** ¿Se puede abrir en el editor? */
export const esPdf = (f: { original_name?: string; mimetype?: string }) => f.mimetype === "application/pdf" || /\.pdf$/i.test(f.original_name || "");
