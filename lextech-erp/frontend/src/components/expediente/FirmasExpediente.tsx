import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { CheckCircle2, Clock, Copy, FileSignature, Loader2, PenTool, Send, X, XCircle } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";

// ── Firma de documentos del expediente (01/12/2026) ─────────────────────────
// Se elige un documento del expediente (Word o PDF) y a quién se manda. Vantia
// genera un enlace personal (y lo envía por correo con la cuenta del despacho
// si se pide); quien firma lo lee y firma con el dedo o el ratón, y el PDF
// firmado —con su hoja de evidencias— aparece solo en los adjuntos.
// «Firmar aquí» (16/12/2026) abre ese mismo enlace en este equipo, para que la
// persona firme en el despacho con la tableta Wacom STU (o en la pantalla).
const firmarAqui = (enlace: string) => window.open(enlace, "_blank", "noopener");

const ESTADO: Record<string, { l: string; cls: string; icon: any }> = {
  pendiente: { l: "Esperando firma", cls: "bg-amber-50 text-amber-700 border-amber-200", icon: Clock },
  firmado: { l: "Firmado", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  anulado: { l: "Anulado", cls: "bg-slate-50 text-slate-500 border-slate-200", icon: XCircle },
  caducado: { l: "Caducado", cls: "bg-slate-50 text-slate-500 border-slate-200", icon: XCircle },
};
const dmyh = (v: string) => new Date(v).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export default function FirmasExpediente({ expediente, cliente, locked, onCambio }: {
  expediente: any;
  cliente?: { nombre: string; email?: string | null; nif?: string | null } | null;
  locked?: boolean;
  onCambio?: () => void;
}) {
  const { getToken } = useAuth();
  const [firmas, setFirmas] = useState<any[] | null>(null);
  const [nueva, setNueva] = useState(false);
  const base = typeof window !== "undefined" ? window.location.origin : "";

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expediente.id}/firmas`, { getToken }).catch(() => null);
    setFirmas(r?.data || []);
  }, [expediente.id, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const copiar = async (token: string) => {
    try { await navigator.clipboard.writeText(`${base}/firmar/${token}`); aviso.ok(t("Enlace copiado")); } catch { aviso.error(t("No se pudo copiar el enlace.")); }
  };
  const anular = async (f: any) => {
    if (!(await confirmar({ titulo: t("¿Anular la firma pendiente?"), mensaje: t("El enlace dejará de funcionar."), confirmar: t("Anular"), peligro: true }))) return;
    const r = await apiFetch(`/api/expedientes/${expediente.id}/firmas/${f.id}`, { method: "DELETE", getToken }).catch((e) => ({ success: false, error: e?.message }));
    if (r?.success === false) aviso.error(r.error || t("No se pudo anular la firma."));
    await cargar(); onCambio?.();
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><FileSignature size={15} className="text-violet-600" />{t("Firmas")}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{t("Manda un documento a firmar con un enlace personal. El firmado vuelve solo a los adjuntos.")}</p>
        </div>
        {!locked && (
          <button type="button" onClick={() => setNueva(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700"><Send size={12} />{t("Enviar a firmar")}</button>
        )}
      </div>
      {firmas === null ? <Loader2 size={16} className="animate-spin text-slate-300" /> : firmas.length === 0 ? (
        <p className="text-xs text-slate-400">{t("Todavía no se ha enviado nada a firmar.")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {firmas.map((f) => {
            const e = ESTADO[f.estado] || ESTADO.pendiente;
            return (
              <li key={f.id} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-slate-800 truncate">{f.documento}</p>
                  <p className="text-xs text-slate-500 truncate">{f.firmante_nombre}{f.firmante_email ? ` · ${f.firmante_email}` : ""} · {f.estado === "firmado" && f.firmado_at ? t("firmado el {f}", { f: dmyh(f.firmado_at) }) : t("enviado el {f}", { f: dmyh(f.created_at) })}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${e.cls}`}><e.icon size={11} />{t(e.l)}</span>
                  {f.estado === "pendiente" && (
                    <>
                      <button type="button" onClick={() => firmarAqui(`${base}/firmar/${f.token}`)} title={t("Firmar aquí ahora, en este equipo (con la Wacom o en la pantalla)")}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2 text-[11px] font-bold text-violet-700 hover:bg-violet-100"><PenTool size={12} />{t("Firmar aquí")}</button>
                      <button type="button" onClick={() => void copiar(f.token)} title={t("Copiar enlace")} className="h-7 w-7 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center"><Copy size={13} /></button>
                      {!locked && <button type="button" onClick={() => void anular(f)} title={t("Anular")} className="peligro h-7 w-7 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 flex items-center justify-center"><X size={13} /></button>}
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {nueva && <NuevaFirma expediente={expediente} cliente={cliente} onClose={(hecho) => { setNueva(false); if (hecho) { void cargar(); onCambio?.(); } }} />}
    </section>
  );
}

function NuevaFirma({ expediente, cliente, onClose }: { expediente: any; cliente?: { nombre: string; email?: string | null; nif?: string | null } | null; onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const [archivos, setArchivos] = useState<any[] | null>(null);
  const [f, setF] = useState({ fileId: "", nombre: cliente?.nombre || "", email: cliente?.email || "", nif: cliente?.nif || "", enviar: Boolean(cliente?.email), mensaje: "" });
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState<any>(null);

  useEffect(() => {
    apiFetch(`/api/files/${expediente.id}`, { getToken })
      .then((r) => setArchivos((r?.data || []).filter((a: any) => /\.(pdf|docx?|odt|rtf)$/i.test(a.original_name || ""))))
      .catch(() => setArchivos([]));
  }, [expediente.id, getToken]);

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await apiFetch(`/api/expedientes/${expediente.id}/firmas`, {
        method: "POST", getToken,
        body: JSON.stringify({ ...f, enviar: f.enviar && Boolean(f.email), enlaceBase: window.location.origin }),
      });
      if (!r?.data) throw new Error(r?.error || t("No se pudo preparar el documento para firmar."));
      setHecho(r.data);
      if (r.data.enviado) aviso.ok(t("Enviado a {email}", { email: r.data.enviado }));
      else if (r.data.avisoEnvio) aviso.error(t(r.data.avisoEnvio));
    } catch (e: any) { aviso.error(e?.message || t("No se pudo preparar el documento para firmar.")); } finally { setEnviando(false); }
  };

  const inp = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm";
  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={() => onClose(Boolean(hecho))}>
      <div role="dialog" aria-modal="true" aria-labelledby="firma-titulo" className="w-full max-w-lg max-h-[92vh] overflow-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 id="firma-titulo" className="text-base font-bold text-slate-900">{t("Enviar a firmar")}</h2>
          <button type="button" onClick={() => onClose(Boolean(hecho))} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        {hecho ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800"><CheckCircle2 size={15} />{t("Listo. Este es el enlace personal para firmar:")}</p>
            <div className="flex gap-2">
              <input readOnly value={hecho.enlace} aria-label={t("Enlace")} className={inp + " font-mono text-xs"} onFocus={(e) => e.target.select()} />
              <button type="button" onClick={() => navigator.clipboard.writeText(hecho.enlace).then(() => aviso.ok(t("Enlace copiado")))} className="rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"><Copy size={13} /></button>
            </div>
            <button type="button" onClick={() => firmarAqui(hecho.enlace)}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700">
              <PenTool size={13} />{t("Firmar aquí ahora (Wacom o pantalla)")}
            </button>
            <a href={`https://wa.me/?text=${encodeURIComponent(`${t("Hola, te envío este documento para que lo leas y lo firmes:")} ${hecho.enlace}`)}`} target="_blank" rel="noopener noreferrer"
              className="inline-flex text-xs font-bold text-emerald-700 hover:underline">{t("Mandarlo por WhatsApp")}</a>
            <p className="text-xs text-slate-500">{t("Caduca en 30 días. Cuando lo firmen, el PDF firmado aparecerá en Adjuntos y te llegará un aviso.")}</p>
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1" htmlFor="firma-doc">{t("Documento")}</label>
              {archivos === null ? <Loader2 size={16} className="animate-spin text-slate-300" /> : archivos.length === 0 ? (
                <p className="text-xs text-amber-700">{t("No hay documentos Word ni PDF en este expediente.")}</p>
              ) : (
                <select id="firma-doc" value={f.fileId} onChange={(e) => setF({ ...f, fileId: e.target.value })} className={inp}>
                  <option value="">{t("Elige un documento…")}</option>
                  {archivos.map((a) => <option key={a.id} value={a.id}>{a.document_name || a.original_name}</option>)}
                </select>
              )}
              <p className="text-[11px] text-slate-500 mt-1">{t("Los Word se convierten a PDF; lo que se firma es esa versión, que ya no cambia.")}</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-500 mb-1" htmlFor="firma-nombre">{t("Quién firma")}</label>
                <input id="firma-nombre" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} className={inp} />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1" htmlFor="firma-email">{t("Correo")}</label>
                <input id="firma-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={inp} />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1" htmlFor="firma-nif">{t("NIF (opcional)")}</label>
                <input id="firma-nif" value={f.nif} onChange={(e) => setF({ ...f, nif: e.target.value })} className={inp} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={f.enviar && Boolean(f.email)} disabled={!f.email} onChange={(e) => setF({ ...f, enviar: e.target.checked })} className="accent-violet-600" />
              {t("Enviárselo por correo desde la cuenta del despacho")}
            </label>
            {f.enviar && f.email && (
              <textarea rows={2} value={f.mensaje} onChange={(e) => setF({ ...f, mensaje: e.target.value })} placeholder={t("Mensaje (opcional)")} aria-label={t("Mensaje")} className={inp + " resize-none"} />
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => onClose(false)} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
              <button type="button" onClick={() => void enviar()} disabled={enviando || !f.fileId || !f.nombre.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
                {enviando ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}{f.enviar && f.email ? t("Preparar y enviar") : t("Preparar enlace")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
