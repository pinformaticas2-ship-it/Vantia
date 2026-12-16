import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  AlertTriangle, ArrowDownLeft, ArrowUpRight, Ban, Braces, CheckCircle2, FileText, Loader2, Plus, RotateCcw, Save, Search, Wallet, X,
} from "lucide-react";
import { apiFetch, resolveApiUrl } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import PanelFirma, { type PanelFirmaRef } from "../PanelFirma";
import {
  VARIABLES_RECIBO, documentoValido, eurosEnLetras, fechaCorta, fechaLarga, importeTexto, tipoDocumento, trozosPlantilla, type TipoRecibo,
} from "./efectivo";

// ── Pagos y cobros en efectivo del expediente (03/12/2026) ──────────────────
// Se elige a quién se paga (procurador, colaborador, abogado…) o a quién se
// cobra (normalmente el cliente), se pone el importe y el concepto, y al lado
// sale el recibo ya relleno. La persona lo firma en la Wacom STU (o en la
// pantalla) y el PDF firmado queda en el expediente y en el libro de apuntes.

const ORIGEN: Record<string, string> = {
  cliente: "Cliente", procurador: "Procurador", abogado: "Abogado", colaborador: "Colaborador", trabajador: "Trabajador", proveedor: "Proveedor",
  contrario: "Contrario", otro: "Otra persona",
};
const dmy = (v: string) => new Date(v).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
const LIMITE_EFECTIVO = 1000; // Ley 7/2012, art. 7 (redacción de la Ley 11/2021)

async function abrirPdf(url: string, getToken: (o?: any) => Promise<string | null>) {
  // Se abre la pestaña ya (en el clic) para que el navegador no la bloquee.
  const ventana = window.open("", "_blank");
  try {
    const token = await getToken({ skipCache: true });
    const r = await fetch(resolveApiUrl(url), { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error();
    const blob = await r.blob();
    const href = URL.createObjectURL(blob);
    if (ventana) ventana.location.href = href; else window.open(href, "_blank");
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch {
    ventana?.close();
    aviso.error(t("No se pudo abrir el recibo."));
  }
}

export default function EfectivoExpediente({ expedienteId, locked, onCambio }: { expedienteId: string; locked?: boolean; onCambio?: () => void }) {
  const { getToken } = useAuth();
  const [recibos, setRecibos] = useState<any[] | null>(null);
  const [nuevo, setNuevo] = useState(false);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expedienteId}/efectivo`, { getToken }).catch(() => null);
    setRecibos(r?.data || []);
  }, [expedienteId, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const anular = async (r: any) => {
    if (!(await confirmar({
      titulo: t("¿Anular el recibo {n}?", { n: `RE-${r.anio}/${String(r.numero).padStart(4, "0")}` }),
      mensaje: t("El recibo queda anulado (no se borra, para no dejar huecos en la numeración) y se quita su apunte del libro si no se ha facturado."),
      confirmar: t("Anular recibo"), peligro: true,
    }))) return;
    const res = await apiFetch(`/api/expedientes/${expedienteId}/efectivo/${r.id}`, { method: "DELETE", getToken }).catch((e) => ({ error: e?.message }));
    if (!res?.success) { aviso.error(res?.error || t("No se pudo anular el recibo.")); return; }
    aviso.ok(t("Recibo anulado"));
    await cargar(); onCambio?.();
  };

  const activos = (recibos || []).filter((r) => r.estado !== "anulado");
  const pagado = activos.filter((r) => r.tipo === "pago").reduce((s, r) => s + Number(r.importe), 0);
  const cobrado = activos.filter((r) => r.tipo === "cobro").reduce((s, r) => s + Number(r.importe), 0);

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <Wallet size={14} className="text-slate-400 shrink-0" />
          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Pagos y cobros en efectivo")}</h3>
        </div>
        {!locked && (
          <button type="button" onClick={() => setNuevo(true)} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">
            <Plus size={12} />{t("Nuevo recibo en efectivo")}
          </button>
        )}
      </div>
      <div className="p-5">
        {recibos === null ? (
          <Loader2 size={16} className="animate-spin text-slate-300" />
        ) : recibos.length === 0 ? (
          <p className="text-xs text-slate-400">{t("Sin pagos ni cobros en efectivo. Cada uno lleva su recibo firmado por la persona que recibe o entrega el dinero.")}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-4 mb-3 text-xs">
              <span className="text-slate-500">{t("Pagado en efectivo")}: <b className="text-red-600">{importeTexto(pagado)}</b></span>
              <span className="text-slate-500">{t("Cobrado en efectivo")}: <b className="text-emerald-600">{importeTexto(cobrado)}</b></span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    <th className="pb-2 pr-3">{t("Nº")}</th>
                    <th className="pb-2 pr-3">{t("Fecha")}</th>
                    <th className="pb-2 pr-3">{t("Persona")}</th>
                    <th className="pb-2 pr-3">{t("Concepto")}</th>
                    <th className="pb-2 pr-3 text-right">{t("Importe")}</th>
                    <th className="pb-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {recibos.map((r) => {
                    const anulado = r.estado === "anulado";
                    return (
                      <tr key={r.id} className={`group ${anulado ? "opacity-50" : ""}`}>
                        <td className="py-2.5 pr-3 font-mono text-xs text-slate-600 whitespace-nowrap">RE-{r.anio}/{String(r.numero).padStart(4, "0")}</td>
                        <td className="py-2.5 pr-3 text-xs text-slate-500 whitespace-nowrap">{dmy(r.firmado_at)}</td>
                        <td className="py-2.5 pr-3">
                          <p className="text-sm font-medium text-slate-800">{r.persona_nombre}</p>
                          <p className="text-[11px] text-slate-400">{t(ORIGEN[r.persona_origen] || "Otra persona")}{r.persona_documento ? ` · ${r.persona_documento}` : ""}{r.dispositivo === "wacom" ? ` · ${t("firmado en Wacom")}` : ""}</p>
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-slate-600">
                          {r.concepto}
                          {anulado && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{t("Anulado")}</span>}
                        </td>
                        <td className={`py-2.5 pr-3 text-right font-bold whitespace-nowrap ${r.tipo === "pago" ? "text-red-600" : "text-emerald-600"}`}>
                          <span className="inline-flex items-center gap-1">
                            {r.tipo === "pago" ? <ArrowUpRight size={12} /> : <ArrowDownLeft size={12} />}
                            {r.tipo === "pago" ? "−" : "+"}{importeTexto(Number(r.importe))}
                          </span>
                        </td>
                        <td className="py-2.5 whitespace-nowrap text-right">
                          <button type="button" onClick={() => void abrirPdf(`/api/expedientes/${expedienteId}/efectivo/${r.id}/pdf`, getToken)} title={t("Ver recibo firmado")}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100"><FileText size={13} /></button>
                          {!anulado && !locked && (
                            <button type="button" onClick={() => void anular(r)} title={t("Anular recibo")}
                              className="peligro p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 opacity-0 group-hover:opacity-100"><Ban size={13} /></button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
      {nuevo && <NuevoRecibo expedienteId={expedienteId} onClose={(hecho) => { setNuevo(false); if (hecho) { void cargar(); onCambio?.(); } }} />}
    </section>
  );
}

type Persona = { origen: string; ref: string | null; nombre: string; documento: string; detalle?: string | null; delExpediente?: boolean };

function NuevoRecibo({ expedienteId, onClose }: { expedienteId: string; onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const firmaRef = useRef<PanelFirmaRef>(null);
  const [datos, setDatos] = useState<any>(null);
  const [tipo, setTipo] = useState<TipoRecibo>("pago");
  const [persona, setPersona] = useState<Persona | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [documento, setDocumento] = useState("");
  const [importe, setImporte] = useState("");
  const [concepto, setConcepto] = useState("");
  const [lugar, setLugar] = useState(() => { try { return localStorage.getItem("vantia.efectivo.lugar") || ""; } catch { return ""; } });
  const [anotar, setAnotar] = useState(true);
  const [plantillas, setPlantillas] = useState<Record<TipoRecibo, string> | null>(null);
  const [texto, setTexto] = useState<string | null>(null); // texto editado solo para este recibo
  const [editando, setEditando] = useState(false);
  const [firma, setFirma] = useState<{ hay: boolean; dispositivo: "wacom" | "pantalla" }>({ hay: false, dispositivo: "pantalla" });
  const [guardando, setGuardando] = useState(false);
  const [hecho, setHecho] = useState<any>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    apiFetch(`/api/expedientes/${expedienteId}/efectivo/personas`, { getToken })
      .then((r) => { if (!r?.data) throw new Error(r?.error); setDatos(r.data); setPlantillas(r.data.plantillas); })
      .catch((e) => { aviso.error(e?.message || t("No se pudieron cargar las personas.")); onCloseRef.current(false); });
  }, [expedienteId, getToken]);

  const elegir = (p: Persona) => {
    setPersona(p);
    setDocumento(p.documento || "");
    setBusqueda("");
    // Al cliente normalmente se le cobra; al resto se le paga.
    setTipo(p.origen === "cliente" ? "cobro" : "pago");
  };

  const plantilla = texto ?? plantillas?.[tipo] ?? "";
  const importeNum = Math.round(Number(String(importe).replace(",", ".")) * 100) / 100;
  const importeOk = Number.isFinite(importeNum) && importeNum > 0;
  const vars = useMemo<Record<string, string>>(() => ({
    nombre: persona?.nombre || "",
    documento: documento.trim().toUpperCase(),
    tipo_documento: tipoDocumento(documento),
    importe: importeOk ? importeTexto(importeNum) : "",
    importe_letras: importeOk ? eurosEnLetras(importeNum) : "",
    concepto: concepto.trim(),
    lugar: lugar.trim(),
    despacho: datos?.despacho?.nombre || "",
    cif_despacho: datos?.despacho?.cif || "",
    expediente: datos?.expediente?.ref || "",
    cliente: datos?.expediente?.cliente || "",
    fecha: fechaLarga(),
    fecha_corta: fechaCorta(),
    numero: t("(se numera al firmar)"),
  }), [persona, documento, importeOk, importeNum, concepto, lugar, datos]);

  const filtradas = useMemo(() => {
    const q = busqueda.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
    const lista: Persona[] = datos?.personas || [];
    return q ? lista.filter((p) => `${p.nombre} ${p.documento} ${p.detalle || ""} ${ORIGEN[p.origen]}`.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().includes(q)) : lista;
  }, [busqueda, datos]);

  const docValido = documentoValido(documento);
  const bloqueado = firma.hay || guardando; // con la firma puesta, el texto firmado no cambia
  const faltan = [
    !persona?.nombre.trim() && t("la persona"),
    !documento.trim() && t("el DNI/NIE"),
    !importeOk && t("el importe"),
    !concepto.trim() && t("el concepto"),
  ].filter(Boolean) as string[];

  const insertarVariable = (k: string) => {
    const ta = textareaRef.current;
    const v = `{{${k}}}`;
    if (!ta) { setTexto(plantilla + v); return; }
    const a = ta.selectionStart ?? plantilla.length, b = ta.selectionEnd ?? plantilla.length;
    const nuevo = plantilla.slice(0, a) + v + plantilla.slice(b);
    setTexto(nuevo);
    requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(a + v.length, a + v.length); });
  };

  const guardarPlantilla = async (restaurar = false) => {
    const r = await apiFetch(`/api/expedientes/${expedienteId}/efectivo/plantilla`, {
      method: "PUT", getToken, body: JSON.stringify({ tipo, texto: restaurar ? null : plantilla }),
    }).catch((e) => ({ error: e?.message }));
    if (!r?.data) { aviso.error(r?.error || t("No se pudo guardar el texto del recibo.")); return; }
    setPlantillas(r.data);
    setTexto(null);
    aviso.ok(restaurar ? t("Texto de serie restaurado") : t("Texto guardado para todos los recibos de {tipo} del despacho", { tipo: tipo === "pago" ? t("pago@@efectivo") : t("cobro@@efectivo") }));
  };

  const guardar = async () => {
    const png = firmaRef.current?.png();
    if (!png) { aviso.error(t("Falta la firma.")); return; }
    setGuardando(true);
    try {
      try { localStorage.setItem("vantia.efectivo.lugar", lugar.trim()); } catch { /* sin almacenamiento */ }
      const r = await apiFetch(`/api/expedientes/${expedienteId}/efectivo`, {
        method: "POST", getToken,
        body: JSON.stringify({
          tipo, persona: { ...persona, documento: documento.trim() }, importe: importeNum, concepto: concepto.trim(), lugar: lugar.trim(),
          plantilla, firma: png, dispositivo: firma.dispositivo, anotar,
        }),
      });
      if (!r?.data) throw new Error(r?.error || t("No se pudo guardar el recibo."));
      setHecho(r.data);
      aviso.ok(t("Recibo {n} firmado y guardado", { n: r.data.numero }));
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo guardar el recibo."));
    } finally { setGuardando(false); }
  };

  const inp = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-red-400 disabled:bg-slate-50 disabled:text-slate-500";
  const lbl = "block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1";

  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-2 sm:p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="efectivo-titulo" className="w-full max-w-6xl max-h-[96vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl">
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100">
          <h2 id="efectivo-titulo" className="text-base font-bold text-slate-900 flex items-center gap-2"><Wallet size={16} className="text-red-600" />{t("Pago o cobro en efectivo")}</h2>
          <button type="button" onClick={() => onClose(Boolean(hecho))} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>

        {!datos ? (
          <div className="p-10 flex justify-center"><Loader2 size={20} className="animate-spin text-slate-300" /></div>
        ) : hecho ? (
          <div className="p-8 flex flex-col items-center text-center gap-4">
            <CheckCircle2 size={40} className="text-emerald-500" />
            <div>
              <p className="text-lg font-bold text-slate-900">{t("Recibo {n} firmado", { n: hecho.numero })}</p>
              <p className="text-sm text-slate-500 mt-1">
                {hecho.fileId ? t("El PDF firmado está en los adjuntos del expediente.") : t("El PDF firmado está guardado en este apartado.")}
                {hecho.apunteId ? ` ${t("Se ha anotado en el libro de apuntes.")}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" onClick={() => void abrirPdf(`/api/expedientes/${expedienteId}/efectivo/${hecho.id}/pdf`, getToken)} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"><FileText size={13} />{t("Ver / imprimir recibo")}</button>
              <button type="button" onClick={() => onClose(true)} className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">{t("Cerrar")}</button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-auto grid grid-cols-1 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            {/* ── Izquierda: a quién, cuánto y por qué ── */}
            <div className="p-5 space-y-4 border-b lg:border-b-0 lg:border-r border-slate-100">
              <div className="grid grid-cols-2 gap-2">
                {(["pago", "cobro"] as TipoRecibo[]).map((k) => (
                  <button key={k} type="button" disabled={bloqueado} onClick={() => { setTipo(k); setTexto(null); }}
                    className={`rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60 ${tipo === k ? (k === "pago" ? "border-red-300 bg-red-50" : "border-emerald-300 bg-emerald-50") : "border-slate-200 hover:bg-slate-50"}`}>
                    <span className={`flex items-center gap-1.5 text-sm font-bold ${k === "pago" ? "text-red-700" : "text-emerald-700"}`}>
                      {k === "pago" ? <ArrowUpRight size={14} /> : <ArrowDownLeft size={14} />}{k === "pago" ? t("Pago@@efectivo") : t("Cobro@@efectivo")}
                    </span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{k === "pago" ? t("El despacho entrega el dinero") : t("El despacho recibe el dinero")}</span>
                  </button>
                ))}
              </div>

              <div>
                <label className={lbl} htmlFor="efectivo-persona">{tipo === "pago" ? t("A quién se paga *") : t("A quién se cobra *")}</label>
                {persona ? (
                  <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      {persona.origen === "otro" ? (
                        <input autoFocus value={persona.nombre} disabled={bloqueado} onChange={(e) => setPersona({ ...persona, nombre: e.target.value })} placeholder={t("Nombre y apellidos")} aria-label={t("Nombre y apellidos")} className="w-full bg-transparent text-sm font-semibold text-slate-800 focus:outline-none" />
                      ) : (
                        <p className="text-sm font-semibold text-slate-800 truncate">{persona.nombre}</p>
                      )}
                      <p className="text-[11px] text-slate-500">{t(ORIGEN[persona.origen] || "Otra persona")}{persona.detalle ? ` · ${persona.detalle}` : ""}</p>
                    </div>
                    {!bloqueado && <button type="button" onClick={() => { setPersona(null); setDocumento(""); }} className="text-xs font-bold text-red-600 hover:underline">{t("Cambiar")}</button>}
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200">
                    <div className="flex items-center gap-2 px-3 border-b border-slate-100">
                      <Search size={13} className="text-slate-400" />
                      <input id="efectivo-persona" autoFocus value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={t("Buscar procurador, colaborador, cliente…")} className="w-full py-2 text-sm focus:outline-none" />
                    </div>
                    <ul className="max-h-56 overflow-auto divide-y divide-slate-50">
                      {filtradas.map((p, i) => (
                        <li key={`${p.origen}-${p.ref || p.nombre}-${i}`}>
                          <button type="button" onClick={() => elegir(p)} className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm text-slate-800 truncate">{p.nombre}</span>
                              <span className="block text-[11px] text-slate-400 truncate">{p.documento || t("sin DNI/NIE en la ficha")}{p.detalle ? ` · ${p.detalle}` : ""}</span>
                            </span>
                            <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${p.delExpediente ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                              {t(ORIGEN[p.origen] || "Otra persona")}{p.delExpediente ? ` · ${t("del expediente")}` : ""}
                            </span>
                          </button>
                        </li>
                      ))}
                      {filtradas.length === 0 && <li className="px-3 py-2 text-xs text-slate-400">{t("Nadie coincide con la búsqueda.")}</li>}
                    </ul>
                    <button type="button" onClick={() => elegir({ origen: "otro", ref: null, nombre: busqueda.trim(), documento: "" })} className="w-full border-t border-slate-100 px-3 py-2 text-left text-xs font-bold text-red-600 hover:bg-red-50">
                      <Plus size={11} className="inline -mt-0.5" /> {t("Otra persona (escribir sus datos)")}
                    </button>
                  </div>
                )}
                <p className="text-[11px] text-slate-400 mt-1">{t("Los colaboradores, procuradores, trabajadores y proveedores se dan de alta en Directorio → Base de datos.")}</p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={lbl} htmlFor="efectivo-doc">{t("DNI / NIE *")}</label>
                  <input id="efectivo-doc" value={documento} disabled={bloqueado} onChange={(e) => setDocumento(e.target.value.toUpperCase())} placeholder="12345678Z" className={inp + " font-mono"} />
                  {documento && docValido === false && <p className="text-[11px] text-amber-700 mt-1">{t("La letra no cuadra con el número; revísalo.")}</p>}
                </div>
                <div>
                  <label className={lbl} htmlFor="efectivo-importe">{t("Importe (€) *")}</label>
                  <input id="efectivo-importe" type="number" min="0" step="0.01" inputMode="decimal" value={importe} disabled={bloqueado} onChange={(e) => setImporte(e.target.value)} placeholder="0,00" className={inp + " font-bold"} />
                </div>
              </div>
              {importeOk && importeNum >= LIMITE_EFECTIVO && (
                <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                  {t("Ojo: en España no se puede pagar en efectivo 1.000 € o más cuando una de las partes actúa como empresario o profesional (Ley 7/2012, art. 7).")}
                </p>
              )}
              <div>
                <label className={lbl} htmlFor="efectivo-concepto">{t("Concepto *")}</label>
                <input id="efectivo-concepto" value={concepto} disabled={bloqueado} onChange={(e) => setConcepto(e.target.value)} placeholder={tipo === "pago" ? t("Ej: derechos de procurador, honorarios de colaboración…") : t("Ej: provisión de fondos, pago a cuenta…")} className={inp} />
              </div>
              <div className="grid grid-cols-2 gap-3 items-end">
                <div>
                  <label className={lbl} htmlFor="efectivo-lugar">{t("Lugar")}</label>
                  <input id="efectivo-lugar" value={lugar} disabled={bloqueado} onChange={(e) => setLugar(e.target.value)} placeholder={t("Ej: Madrid")} className={inp} />
                </div>
                <div>
                  <p className={lbl}>{t("Fecha")}</p>
                  <p className="py-2 text-sm text-slate-600">{fechaCorta()} <span className="text-[11px] text-slate-400">({t("la del momento de firmar")})</span></p>
                </div>
              </div>
              <label className="flex items-start gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={anotar} disabled={bloqueado} onChange={(e) => setAnotar(e.target.checked)} className="mt-0.5 accent-red-600" />
                <span>{t("Anotarlo en el libro de apuntes")} <span className="text-[11px] text-slate-400">({tipo === "pago" ? t("como gasto del expediente") : t("como provisión de fondos")})</span></span>
              </label>
            </div>

            {/* ── Derecha: el recibo relleno y la firma ── */}
            <div className="p-5 space-y-4 bg-slate-50/60">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Recibo@@efectivo")}</p>
                {!bloqueado && (
                  <button type="button" onClick={() => setEditando((v) => !v)} className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 hover:text-slate-900">
                    <Braces size={12} />{editando ? t("Ver el recibo") : t("Editar texto y variables")}
                  </button>
                )}
              </div>

              {editando && !bloqueado ? (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                  <textarea ref={textareaRef} rows={8} maxLength={2000} value={plantilla} onChange={(e) => setTexto(e.target.value)} aria-label={t("Texto del recibo")} className="w-full rounded-lg border border-slate-200 p-2 text-sm font-mono leading-relaxed focus:outline-none focus:ring-1 focus:ring-red-400" />
                  <div className="flex flex-wrap gap-1">
                    {VARIABLES_RECIBO.map((v) => (
                      <button key={v.k} type="button" onClick={() => insertarVariable(v.k)} title={t(v.l)} className="rounded-md border border-violet-200 bg-violet-50 px-1.5 py-0.5 font-mono text-[10px] text-violet-700 hover:bg-violet-100">{`{{${v.k}}}`}</button>
                    ))}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button type="button" onClick={() => void guardarPlantilla(true)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-800"><RotateCcw size={11} />{t("Volver al texto de serie")}</button>
                    <button type="button" onClick={() => void guardarPlantilla()} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"><Save size={11} />{t("Guardar para todo el despacho")}</button>
                  </div>
                  <p className="text-[11px] text-slate-400">{t("Lo que cambies aquí vale para este recibo. «Guardar para todo el despacho» lo deja como texto de todos los recibos de {tipo}.", { tipo: tipo === "pago" ? t("pago@@efectivo") : t("cobro@@efectivo") })}</p>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-white shadow-sm px-6 py-5 text-[13px] leading-relaxed text-slate-800">
                  <div className="flex items-start justify-between gap-4 mb-4">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900">{datos.despacho?.nombre}</p>
                      {datos.despacho?.cif && <p className="text-[11px] text-slate-500">CIF/NIF: {datos.despacho.cif}</p>}
                    </div>
                    <p className="text-[11px] text-slate-500 text-right shrink-0">{t("Expediente")} {datos.expediente?.ref}</p>
                  </div>
                  <p className="text-base font-bold tracking-wide text-slate-900 mb-3">{tipo === "pago" ? t("RECIBO DE PAGO EN EFECTIVO") : t("RECIBO DE COBRO EN EFECTIVO")}</p>
                  <p className="mb-3 rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
                    <span className="text-lg font-bold">{importeOk ? importeTexto(importeNum) : "— €"}</span>
                    {importeOk && <span className="ml-2 text-xs text-slate-500">{eurosEnLetras(importeNum)}</span>}
                  </p>
                  <div className="whitespace-pre-wrap">
                    {trozosPlantilla(plantilla, vars).map((tr, i) => tr.variable ? (
                      <span key={i} className={tr.vacia ? "rounded bg-amber-100 px-1 text-amber-800" : "rounded bg-violet-50 px-0.5 font-semibold text-slate-900"}>{tr.t}</span>
                    ) : <span key={i}>{tr.t}</span>)}
                  </div>
                </div>
              )}

              <div>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1.5">
                  {t("Firma de {n}", { n: persona?.nombre || t("la persona") })}
                </p>
                <PanelFirma ref={firmaRef} deshabilitado={faltan.length > 0 || guardando} onCambio={(hay, dispositivo) => setFirma({ hay, dispositivo })}
                  enTableta={{
                    titulo: t("{n}: firme y pulse Aceptar", { n: persona?.nombre || t("Firma") }),
                    onAceptar: () => {
                      if (faltan.length > 0) { aviso.error(t("Antes de firmar falta: {f}.", { f: faltan.join(", ") })); return; }
                      if (!firma.hay) { aviso.error(t("Falta la firma.")); return; }
                      if (!guardando) void guardar();
                    },
                    onCancelar: () => onClose(false),
                  }} />
                {faltan.length > 0 ? (
                  <p className="text-[11px] text-amber-700 mt-1">{t("Antes de firmar falta: {f}.", { f: faltan.join(", ") })}</p>
                ) : firma.hay ? (
                  <p className="text-[11px] text-slate-500 mt-1">{t("Para cambiar algún dato, borra la firma: lo firmado no puede cambiar.")}</p>
                ) : null}
              </div>
            </div>
          </div>
        )}

        {datos && !hecho && (
          <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-100">
            <button type="button" onClick={() => onClose(false)} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando || faltan.length > 0 || !firma.hay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
              {guardando ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}{t("Guardar recibo firmado")}
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
