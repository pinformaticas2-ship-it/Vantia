import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { AlertTriangle, CheckCircle2, Loader2, Lock, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";
import { euros } from "./ResumenExpediente";

// Antes de cerrar un expediente (01/12/2026): plazos y notificaciones sin
// terminar, documentos con datos por completar, firmas pendientes, facturas
// sin cobrar y trabajo sin facturar. Se puede cerrar igualmente.

const dmy = (v: any) => (v ? String(v).slice(0, 10).split("-").reverse().join("/") : "");

/** Lo pendiente de un expediente antes de cerrarlo ({ limpio: true } si falla la consulta). */
export async function pendientesDeCierre(expedienteId: string, getToken: any): Promise<any> {
  try {
    const r: any = await apiFetch(`/api/expedientes/${expedienteId}/antes-de-cerrar`, { getToken });
    return r?.data || { limpio: true };
  } catch { return { limpio: true }; }
}

/** Una línea corta por cada clase de pendiente, para avisos de una sola frase. */
export function resumenPendientes(d: any): string[] {
  if (!d || d.limpio) return [];
  const n = (x: any) => (Array.isArray(x) ? x.length : 0);
  const out: string[] = [];
  if (n(d.tareas)) out.push(t("Tareas o plazos sin terminar: {n}", { n: n(d.tareas) }));
  if (n(d.notificaciones)) out.push(t("Notificaciones sin responder: {n}", { n: n(d.notificaciones) }));
  if (n(d.documentos)) out.push(t("Documentos por completar: {n}", { n: n(d.documentos) }));
  if (n(d.firmas)) out.push(t("Firmas pendientes: {n}", { n: n(d.firmas) }));
  if (d.pendienteCobro > 0) out.push(t("Facturas sin cobrar: {importe}", { importe: euros(d.pendienteCobro) }));
  if (d.sinFacturar > 0) out.push(t("Trabajo sin facturar: {importe}", { importe: euros(d.sinFacturar) }));
  return out;
}

export default function CerrarExpedienteModal({ expedienteId, onCerrar, onClose, onIr }: {
  expedienteId: string;
  onCerrar: () => Promise<void> | void;
  onClose: () => void;
  onIr: (tab: string, sub?: string) => void;
}) {
  const { getToken } = useAuth();
  const [d, setD] = useState<any>(null);
  const [cerrando, setCerrando] = useState(false);
  useEffect(() => {
    let vivo = true;
    void pendientesDeCierre(expedienteId, getToken).then((x) => { if (vivo) setD(x); });
    return () => { vivo = false; };
  }, [expedienteId, getToken]);

  const cerrar = async () => { setCerrando(true); try { await onCerrar(); onClose(); } finally { setCerrando(false); } };
  const ir = (tab: string, sub?: string) => { onClose(); onIr(tab, sub); };

  const bloque = (titulo: string, items: string[], tab: string, sub?: string) => items.length ? (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-amber-900">{titulo}</p>
        <button type="button" onClick={() => ir(tab, sub)} className="text-xs font-bold text-amber-900 underline">{t("Ver")}</button>
      </div>
      <ul className="mt-1 list-disc pl-5 text-xs text-amber-900 space-y-0.5">
        {items.slice(0, 5).map((x, i) => <li key={i}>{x}</li>)}
        {items.length > 5 && <li>{t("y {n} más", { n: items.length - 5 })}</li>}
      </ul>
    </div>
  ) : null;

  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="cerrar-titulo" className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 id="cerrar-titulo" className="text-base font-bold text-slate-900 flex items-center gap-2"><Lock size={16} className="text-red-600" />{t("Cerrar el expediente")}</h2>
          <button type="button" onClick={onClose} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="flex-1 overflow-auto p-5 space-y-3">
          {!d ? <div className="flex justify-center py-6"><Loader2 size={18} className="animate-spin text-slate-300" /></div> : d.limpio ? (
            <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm font-semibold text-emerald-800">
              <CheckCircle2 size={16} />{t("Todo en orden: no queda nada pendiente.")}
            </p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-sm text-slate-700"><AlertTriangle size={15} className="text-amber-600" />{t("Antes de cerrarlo, revisa lo que queda pendiente:")}</p>
              {bloque(t("Tareas y plazos sin terminar"), (d.tareas || []).map((x: any) => `${x.titulo}${x.plazo ? ` (${dmy(x.plazo)})` : ""}`), "plazos", "tareas")}
              {bloque(t("Notificaciones sin responder"), (d.notificaciones || []).map((x: any) => `${x.titulo}${x.fecha_limite ? ` (${dmy(x.fecha_limite)})` : ""}`), "notificaciones")}
              {bloque(t("Documentos con datos por completar"), (d.documentos || []).map((x: any) => t(x.tipo === "lopd" ? "LOPD" : x.tipo === "hoja_encargo" ? "Hoja de encargo" : x.tipo === "toma_requisitos" ? "Informe de toma de requisitos" : x.tipo)), "documentos", "generados")}
              {bloque(t("Documentos esperando firma"), (d.firmas || []).map((x: any) => `${x.documento} — ${x.firmante_nombre}`), "documentos", "generados")}
              {bloque(t("Dinero"), [
                ...(d.pendienteCobro > 0 ? [t("Facturas sin cobrar: {importe}", { importe: euros(d.pendienteCobro) })] : []),
                ...(d.sinFacturar > 0 ? [t("Trabajo sin facturar: {importe}", { importe: euros(d.sinFacturar) })] : []),
              ], "economico")}
            </>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
          <button type="button" onClick={() => void cerrar()} disabled={!d || cerrando}
            className="peligro inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {cerrando && <Loader2 size={12} className="animate-spin" />}{d && !d.limpio ? t("Cerrar igualmente") : t("Cerrar expediente")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
