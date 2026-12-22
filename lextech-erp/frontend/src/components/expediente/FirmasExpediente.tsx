import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { CheckCircle2, Clock, Copy, FileSignature, ListOrdered, Loader2, PenTool, Plus, Send, Trash2, Users, X, XCircle } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";

// ── Firma de documentos del expediente (01/12/2026) ─────────────────────────
// Se elige un documento del expediente (Word o PDF) y a quién se manda. Dominica
// genera un enlace personal (y lo envía por correo con la cuenta del despacho
// si se pide); quien firma lo lee y firma con el dedo o el ratón, y el PDF
// firmado —con su hoja de evidencias— aparece solo en los adjuntos.
// «Firmar aquí» (16/12/2026) abre ese mismo enlace en este equipo, para que la
// persona firme en el despacho con la tableta Wacom STU (o en la pantalla).
// Varios firmantes (18/12/2026): un envío puede ir a varias personas, a la vez
// o en orden; cuando firman todas, sale un único PDF con todas las firmas.
const firmarAqui = (enlace: string) => window.open(enlace, "_blank", "noopener");

const ESTADO: Record<string, { l: string; cls: string; icon: any }> = {
  pendiente: { l: "Esperando firma", cls: "bg-amber-50 text-amber-700 border-amber-200", icon: Clock },
  espera: { l: "Esperando su turno", cls: "bg-slate-50 text-slate-500 border-slate-200", icon: ListOrdered },
  firmado: { l: "Firmado", cls: "bg-emerald-50 text-emerald-700 border-emerald-200", icon: CheckCircle2 },
  anulado: { l: "Anulado", cls: "bg-slate-50 text-slate-500 border-slate-200", icon: XCircle },
  caducado: { l: "Caducado", cls: "bg-slate-50 text-slate-500 border-slate-200", icon: XCircle },
};
const dmyh = (v: string) => new Date(v).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const MAX_FIRMANTES = 10;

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

  // Un envío por grupo (los antiguos, uno por firma), en el orden en que llegan.
  const envios = useMemo(() => {
    const m = new Map<string, any[]>();
    for (const f of firmas || []) {
      const k = f.grupo_id || f.id;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(f);
    }
    return Array.from(m.values()).map((g) => g.sort((a, b) => (a.orden || 1) - (b.orden || 1)));
  }, [firmas]);

  const enlaceDe = (f: any) => `${base}/firmar/${f.token}${f.idioma === "en" ? "?lang=en" : ""}`;
  const copiar = async (f: any) => {
    try { await navigator.clipboard.writeText(enlaceDe(f)); aviso.ok(t("Enlace copiado")); } catch { aviso.error(t("No se pudo copiar el enlace.")); }
  };
  const anular = async (g: any[]) => {
    const varios = g.length > 1;
    if (!(await confirmar({
      titulo: varios ? t("¿Anular el envío a todos los firmantes?") : t("¿Anular la firma pendiente?"),
      mensaje: varios ? t("Los enlaces de todos dejarán de funcionar y las firmas ya hechas de este envío se descartan.") : t("El enlace dejará de funcionar."),
      confirmar: t("Anular"), peligro: true,
    }))) return;
    const pendiente = g.find((f) => f.estado === "pendiente");
    if (!pendiente) return;
    const r = await apiFetch(`/api/expedientes/${expediente.id}/firmas/${pendiente.id}`, { method: "DELETE", getToken }).catch((e) => ({ success: false, error: e?.message }));
    if (r?.success === false) aviso.error(r.error || t("No se pudo anular la firma."));
    await cargar(); onCambio?.();
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><FileSignature size={15} className="text-violet-600" />{t("Firmas")}</h3>
          <p className="text-xs text-slate-500 mt-0.5">{t("Manda un documento a firmar a una o varias personas, cada una con su enlace. El firmado vuelve solo a los adjuntos.")}</p>
        </div>
        {!locked && (
          <button type="button" onClick={() => setNueva(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-700"><Send size={12} />{t("Enviar a firmar")}</button>
        )}
      </div>
      {firmas === null ? <Loader2 size={16} className="animate-spin text-slate-300" /> : envios.length === 0 ? (
        <p className="text-xs text-slate-400">{t("Todavía no se ha enviado nada a firmar.")}</p>
      ) : (
        <ul className="space-y-2">
          {envios.map((g) => {
            const varios = g.length > 1;
            const firmados = g.filter((f) => f.estado === "firmado").length;
            const vivo = g.some((f) => f.estado === "pendiente");
            const enOrden = g[0].en_orden;
            // En orden, solo le toca al primero que falta.
            const turno = enOrden ? g.find((f) => f.estado !== "firmado")?.id : null;
            return (
              <li key={g[0].grupo_id || g[0].id} className="rounded-xl border border-slate-200">
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-slate-100 bg-slate-50/60 rounded-t-xl">
                  <p className="min-w-0 flex-1 text-sm font-semibold text-slate-800 truncate">{g[0].documento}</p>
                  {varios && (
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${firmados === g.length ? "bg-emerald-100 text-emerald-700" : "bg-violet-100 text-violet-700"}`}>
                      <Users size={11} />{t("{a} de {b} firmados", { a: firmados, b: g.length })}{enOrden ? ` · ${t("en orden")}` : ""}
                    </span>
                  )}
                  <span className="text-[11px] text-slate-400">{t("enviado el {f}", { f: dmyh(g[0].created_at) })}</span>
                  {vivo && !locked && (
                    <button type="button" onClick={() => void anular(g)} title={varios ? t("Anular el envío") : t("Anular")} className="peligro h-7 w-7 rounded-lg border border-slate-200 bg-white text-slate-400 hover:text-red-600 flex items-center justify-center"><X size={13} /></button>
                  )}
                </div>
                <ul className="divide-y divide-slate-100">
                  {g.map((f) => {
                    const espera = enOrden && f.estado === "pendiente" && turno !== f.id;
                    const e = ESTADO[espera ? "espera" : f.estado] || ESTADO.pendiente;
                    return (
                      <li key={f.id} className="flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-slate-700 truncate">
                            {varios && <span className="mr-1 font-mono text-[10px] text-slate-400">{f.orden}.</span>}
                            <span className="font-semibold">{f.firmante_nombre}</span>
                            {f.firmante_email ? <span className="text-slate-500"> · {f.firmante_email}</span> : ""}
                            {f.estado === "firmado" && f.firmado_at ? <span className="text-slate-500"> · {t("firmado el {f}", { f: dmyh(f.firmado_at) })}</span> : ""}
                            {espera && f.correo_pendiente ? <span className="text-slate-400"> · {t("su correo sale cuando le toque")}</span> : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${e.cls}`}><e.icon size={11} />{t(e.l)}</span>
                          {f.estado === "pendiente" && !espera && (
                            <button type="button" onClick={() => firmarAqui(enlaceDe(f))} title={t("Firmar aquí ahora, en este equipo (con la Wacom o en la pantalla)")}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-violet-200 bg-violet-50 px-2 text-[11px] font-bold text-violet-700 hover:bg-violet-100"><PenTool size={12} />{t("Firmar aquí")}</button>
                          )}
                          {f.estado === "pendiente" && (
                            <button type="button" onClick={() => void copiar(f)} title={t("Copiar enlace")} className="h-7 w-7 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center"><Copy size={13} /></button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {nueva && <NuevaFirma expediente={expediente} cliente={cliente} onClose={(hecho) => { setNueva(false); if (hecho) { void cargar(); onCambio?.(); } }} />}
    </section>
  );
}

type FilaFirmante = { nombre: string; email: string; nif: string };

function NuevaFirma({ expediente, cliente, onClose }: { expediente: any; cliente?: { nombre: string; email?: string | null; nif?: string | null } | null; onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const [archivos, setArchivos] = useState<any[] | null>(null);
  const [fileId, setFileId] = useState("");
  const [firmantes, setFirmantes] = useState<FilaFirmante[]>([{ nombre: cliente?.nombre || "", email: cliente?.email || "", nif: cliente?.nif || "" }]);
  const [enOrden, setEnOrden] = useState(false);
  const [enviarCorreo, setEnviarCorreo] = useState(Boolean(cliente?.email));
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState<any>(null);

  useEffect(() => {
    apiFetch(`/api/files/${expediente.id}`, { getToken })
      .then((r) => setArchivos((r?.data || []).filter((a: any) => /\.(pdf|docx?|odt|rtf)$/i.test(a.original_name || ""))))
      .catch(() => setArchivos([]));
  }, [expediente.id, getToken]);

  const algunCorreo = firmantes.some((x) => x.email.trim());
  const varios = firmantes.length > 1;
  const poner = (i: number, cambios: Partial<FilaFirmante>) => setFirmantes((l) => l.map((x, j) => (j === i ? { ...x, ...cambios } : x)));
  const listo = Boolean(fileId) && firmantes.every((x) => x.nombre.trim());

  const enviar = async () => {
    setEnviando(true);
    try {
      const r = await apiFetch(`/api/expedientes/${expediente.id}/firmas`, {
        method: "POST", getToken,
        body: JSON.stringify({
          fileId, firmantes: firmantes.map((x) => ({ nombre: x.nombre.trim(), email: x.email.trim(), nif: x.nif.trim() })),
          enOrden: varios && enOrden, enviar: enviarCorreo && algunCorreo, mensaje, enlaceBase: window.location.origin,
        }),
      });
      if (!r?.data) throw new Error(r?.error || t("No se pudo preparar el documento para firmar."));
      setHecho(r.data);
      const enviados = (r.data.firmantes || []).filter((x: any) => x.enviado).map((x: any) => x.enviado);
      if (enviados.length) aviso.ok(t("Enviado a {email}", { email: enviados.join(", ") }));
      if (r.data.avisoEnvio) aviso.error(t(r.data.avisoEnvio));
    } catch (e: any) { aviso.error(e?.message || t("No se pudo preparar el documento para firmar.")); } finally { setEnviando(false); }
  };

  const inp = "w-full rounded-lg border border-slate-200 px-3 py-2 text-sm";
  const lista: any[] = hecho?.firmantes || (hecho ? [hecho] : []);
  return createPortal(
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={() => onClose(Boolean(hecho))}>
      <div role="dialog" aria-modal="true" aria-labelledby="firma-titulo" className="w-full max-w-2xl max-h-[92vh] overflow-auto rounded-2xl bg-white border border-slate-200 shadow-2xl p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 id="firma-titulo" className="text-base font-bold text-slate-900">{t("Enviar a firmar")}</h2>
          <button type="button" onClick={() => onClose(Boolean(hecho))} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        {hecho ? (
          <div className="space-y-3">
            <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
              <CheckCircle2 size={15} />{lista.length > 1 ? t("Listo. Estos son los enlaces personales de cada firmante:") : t("Listo. Este es el enlace personal para firmar:")}
            </p>
            {lista.map((x: any) => (
              <div key={x.id} className="rounded-xl border border-slate-200 p-2.5 space-y-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  {lista.length > 1 && <span className="mr-1 font-mono text-slate-400">{x.orden}.</span>}{x.firmante_nombre}
                  {x.enviado ? <span className="font-normal text-emerald-700"> · {t("correo enviado")}</span> : x.correoCuandoToque ? <span className="font-normal text-slate-500"> · {t("su correo sale cuando le toque")}</span> : ""}
                </p>
                <div className="flex gap-1.5">
                  <input readOnly value={x.enlace} aria-label={t("Enlace")} className={inp + " font-mono text-[11px] py-1.5"} onFocus={(e) => e.target.select()} />
                  <button type="button" onClick={() => navigator.clipboard.writeText(x.enlace).then(() => aviso.ok(t("Enlace copiado")))} title={t("Copiar enlace")} className="rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50"><Copy size={13} /></button>
                  {(!hecho.enOrden || x.orden === 1) && (
                    <button type="button" onClick={() => firmarAqui(x.enlace)} title={t("Firmar aquí ahora, en este equipo (con la Wacom o en la pantalla)")} className="rounded-lg bg-violet-600 px-2.5 text-white hover:bg-violet-700"><PenTool size={13} /></button>
                  )}
                  <a href={`https://wa.me/?text=${encodeURIComponent(`${t("Hola, te envío este documento para que lo leas y lo firmes:")} ${x.enlace}`)}`} target="_blank" rel="noopener noreferrer"
                    title={t("Mandarlo por WhatsApp")} className="inline-flex items-center rounded-lg border border-emerald-200 px-2.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-50">WhatsApp</a>
                </div>
              </div>
            ))}
            <p className="text-xs text-slate-500">
              {lista.length > 1
                ? (hecho.enOrden ? t("Firmarán en orden: a cada uno le llega cuando firme el anterior. ") : "") + t("Caducan en 30 días. Cuando firmen todos, el PDF con todas las firmas aparecerá en Adjuntos y te llegará un aviso.")
                : t("Caduca en 30 días. Cuando lo firmen, el PDF firmado aparecerá en Adjuntos y te llegará un aviso.")}
            </p>
          </div>
        ) : (
          <>
            <div>
              <label className="block text-xs font-bold text-slate-500 mb-1" htmlFor="firma-doc">{t("Documento")}</label>
              {archivos === null ? <Loader2 size={16} className="animate-spin text-slate-300" /> : archivos.length === 0 ? (
                <p className="text-xs text-amber-700">{t("No hay documentos Word ni PDF en este expediente.")}</p>
              ) : (
                <select id="firma-doc" value={fileId} onChange={(e) => setFileId(e.target.value)} className={inp}>
                  <option value="">{t("Elige un documento…")}</option>
                  {archivos.map((a) => <option key={a.id} value={a.id}>{a.document_name || a.original_name}</option>)}
                </select>
              )}
              <p className="text-[11px] text-slate-500 mt-1">{t("Los Word se convierten a PDF; lo que se firma es esa versión, que ya no cambia.")}</p>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-500">{varios ? t("Quiénes firman") : t("Quién firma")}</p>
              {firmantes.map((x, i) => (
                <div key={i} className="grid grid-cols-1 sm:grid-cols-[auto_2fr_2fr_1fr_auto] gap-2 items-center">
                  <span className="hidden sm:block w-5 text-center font-mono text-[11px] text-slate-400">{varios ? `${i + 1}.` : ""}</span>
                  <input value={x.nombre} onChange={(e) => poner(i, { nombre: e.target.value })} placeholder={t("Nombre y apellidos")} aria-label={t("Nombre de quien firma")} className={inp} />
                  <input type="email" value={x.email} onChange={(e) => poner(i, { email: e.target.value })} placeholder={t("Correo")} aria-label={t("Correo")} className={inp} />
                  <input value={x.nif} onChange={(e) => poner(i, { nif: e.target.value })} placeholder={t("NIF (opcional)")} aria-label={t("NIF (opcional)")} className={inp} />
                  {varios ? (
                    <button type="button" onClick={() => setFirmantes((l) => l.filter((_, j) => j !== i))} title={t("Quitar firmante")} className="h-9 w-9 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center"><Trash2 size={14} /></button>
                  ) : <span className="hidden sm:block w-9" />}
                </div>
              ))}
              {firmantes.length < MAX_FIRMANTES && (
                <button type="button" onClick={() => setFirmantes((l) => [...l, { nombre: "", email: "", nif: "" }])} className="inline-flex items-center gap-1 text-xs font-bold text-violet-700 hover:underline">
                  <Plus size={12} />{t("Añadir otro firmante")}
                </button>
              )}
            </div>

            {varios && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[false, true].map((v) => (
                  <button key={String(v)} type="button" onClick={() => setEnOrden(v)}
                    className={`rounded-xl border px-3 py-2 text-left ${enOrden === v ? "border-violet-300 bg-violet-50" : "border-slate-200 hover:bg-slate-50"}`}>
                    <span className="flex items-center gap-1.5 text-sm font-bold text-slate-800">{v ? <ListOrdered size={14} /> : <Users size={14} />}{v ? t("En orden") : t("A la vez")}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{v ? t("Cada uno recibe el enlace cuando firme el anterior.") : t("Todos pueden firmar desde ya, en cualquier orden.")}</span>
                  </button>
                ))}
              </div>
            )}

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={enviarCorreo && algunCorreo} disabled={!algunCorreo} onChange={(e) => setEnviarCorreo(e.target.checked)} className="accent-violet-600" />
              {varios ? t("Enviárselo por correo a quien tenga correo, desde la cuenta del despacho") : t("Enviárselo por correo desde la cuenta del despacho")}
            </label>
            {enviarCorreo && algunCorreo && (
              <textarea rows={2} value={mensaje} onChange={(e) => setMensaje(e.target.value)} placeholder={t("Mensaje (opcional)")} aria-label={t("Mensaje")} className={inp + " resize-none"} />
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => onClose(false)} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
              <button type="button" onClick={() => void enviar()} disabled={enviando || !listo}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
                {enviando ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}{enviarCorreo && algunCorreo ? t("Preparar y enviar") : varios ? t("Preparar enlaces") : t("Preparar enlace")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
