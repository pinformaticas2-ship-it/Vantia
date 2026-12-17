import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { ArrowDownLeft, ArrowUpRight, Download, FileWarning, Loader2, Mail, Paperclip, Search, Trash2, Upload } from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso, confirmar } from "../lib/avisos";
import { t, tn, locale } from "../lib/i18n";
import { comprobarBorrado, comprobarRespuesta } from "../lib/useUndoDelete";
import { Modal } from "./Modal";

// ── Correos adjuntos (11/12/2026) ──────────────────────────────────────────
// Correos guardados en la ficha de un expediente o de un cliente: los traídos
// de MN Program y los que se suben como .eml. No son los del buzón conectado
// (eso es la pestaña «Correo»). Sus archivos adjuntos están también en
// «Adjuntos»; si un adjunto no venía en la copia, se ve su nombre con aviso.
// En la ficha del cliente salen también los de sus expedientes.

type Correo = {
  id: string; cliente_id: string | null; expediente_id: string | null; direccion: string;
  de: string | null; para: string | null; cc: string | null; cco?: string | null; asunto: string | null; fecha: string | null;
  resumen?: string | null; num_adjuntos?: number; origen: string; created_by_nombre: string | null; created_at: string;
  exp_anio?: number | null; exp_num?: number | null; exp_descripcion?: string | null;
  cuerpo_html?: string | null; cuerpo_texto?: string | null;
  adjuntos?: { nombre: string; file_id: string | null; propietario_id: string | null; tamano?: number; disponible: boolean; nota?: string | null }[];
};

const fechaHora = (v: string | null) => {
  if (!v) return "—";
  const d = new Date(v);
  return isNaN(d.getTime()) ? v : d.toLocaleString(locale(), { dateStyle: "short", timeStyle: "short" });
};
const tamano = (n?: number) => (!n ? "" : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`);
const ORIGEN: Record<string, string> = { mn: "MN Program", eml: "Archivo .eml", migracion: "Migración", manual: "Manual" };

/** Documento HTML del correo para un iframe aislado (sin scripts, enlaces en pestaña nueva). */
function documentoCorreo(c: Correo): string {
  const base = `<base target="_blank"><style>body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:14px;color:#1e293b;margin:12px;word-wrap:break-word}img{max-width:100%;height:auto}pre{white-space:pre-wrap;font-family:inherit}</style>`;
  if (c.cuerpo_html) return `<!doctype html><html><head><meta charset="utf-8">${base}</head><body>${c.cuerpo_html}</body></html>`;
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<!doctype html><html><head><meta charset="utf-8">${base}</head><body><pre>${esc(c.cuerpo_texto || "")}</pre></body></html>`;
}

export default function CorreosAdjuntos({ expedienteId, clienteId, locked = false }: { expedienteId?: string; clienteId?: string; locked?: boolean }) {
  const { getToken } = useAuth();
  const [lista, setLista] = useState<Correo[] | null>(null);
  const [busca, setBusca] = useState("");
  const [abierto, setAbierto] = useState<Correo | null>(null);
  const [cargandoUno, setCargandoUno] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const qs = expedienteId ? `expedienteId=${encodeURIComponent(expedienteId)}` : `clienteId=${encodeURIComponent(clienteId || "")}`;

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch(`/api/correos-adjuntos?${qs}`, { getToken });
      setLista(r?.data || []);
    } catch (e: any) {
      setLista([]);
      aviso.error(e?.message || t("No se pudieron cargar los correos."));
    }
  }, [qs, getToken]);
  useEffect(() => { cargar(); }, [cargar]);

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!lista) return [];
    if (!q) return lista;
    return lista.filter((c) => [c.asunto, c.de, c.para, c.resumen].some((x) => (x || "").toLowerCase().includes(q)));
  }, [lista, busca]);

  const abrir = async (c: Correo) => {
    setCargandoUno(true);
    try {
      const r = await apiFetch(`/api/correos-adjuntos/${c.id}`, { getToken });
      setAbierto(r?.data || null);
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo abrir el correo."));
    } finally {
      setCargandoUno(false);
    }
  };

  const descargar = async (a: NonNullable<Correo["adjuntos"]>[number]) => {
    if (!a.file_id || !a.propietario_id) return;
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${a.propietario_id}/${a.file_id}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(t("No se pudo descargar el adjunto."));
      const url = URL.createObjectURL(await res.blob());
      const enlace = document.createElement("a");
      enlace.href = url; enlace.download = a.nombre || "adjunto";
      document.body.appendChild(enlace); enlace.click(); enlace.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo descargar el adjunto."));
    }
  };

  const subir = async (archivos: FileList | null) => {
    if (!archivos?.length) return;
    setSubiendo(true);
    let bien = 0;
    try {
      for (const f of Array.from(archivos)) {
        const fd = new FormData();
        fd.append("archivo", f);
        if (expedienteId) fd.append("expedienteId", expedienteId); else fd.append("clienteId", clienteId || "");
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/correos-adjuntos/eml`, { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) { aviso.error(`${f.name}: ${j?.error || t("no se pudo adjuntar")}`); continue; }
        bien++;
      }
      if (bien) aviso.ok(tn(bien, "Correo adjuntado.", "{n} correos adjuntados."));
      await cargar();
    } finally {
      setSubiendo(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const quitar = async (c: Correo) => {
    const ok = await confirmar({
      titulo: t("¿Quitar este correo?"),
      mensaje: t("Se quita de la lista. Sus archivos adjuntos siguen en «Adjuntos»."),
      confirmar: t("Quitar"), peligro: true,
    });
    if (!ok) return;
    try {
      comprobarRespuesta(await apiFetch(`/api/correos-adjuntos/${c.id}`, { method: "DELETE", getToken }));
      setAbierto(null);
      await cargar();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo quitar el correo."));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800">{t("Correos adjuntos")}</h3>
          <p className="mt-0.5 text-xs text-slate-400">
            {lista ? tn(lista.length, "{n} correo guardado", "{n} correos guardados") : t("Cargando…")}
            {!expedienteId ? ` · ${t("incluye los de sus expedientes")}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("Buscar en asunto, remitente…")}
              className="w-56 rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-slate-400" />
          </label>
          {!locked && (
            <>
              <input ref={inputRef} type="file" accept=".eml,message/rfc822" multiple className="hidden" onChange={(e) => subir(e.target.files)} />
              <button type="button" disabled={subiendo} onClick={() => inputRef.current?.click()}
                title={t("Sube correos guardados como .eml (en Outlook: «Guardar como»)")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700 disabled:opacity-60">
                {subiendo ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />}{" "}{t("Adjuntar correo (.eml)")}
              </button>
            </>
          )}
        </div>
      </div>

      {lista === null ? (
        <div className="flex items-center gap-2 py-10 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />{" "}{t("Cargando…")}</div>
      ) : filtrados.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-400">
          <Mail size={22} className="mx-auto mb-2 text-slate-300" />
          {lista.length ? t("Ningún correo coincide con la búsqueda.") : t("Todavía no hay correos adjuntos.")}
        </div>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {filtrados.map((c) => {
            const enviado = c.direccion === "enviado";
            return (
              <li key={c.id}>
                <button type="button" onClick={() => abrir(c)} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50">
                  <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${enviado ? "bg-blue-50 text-blue-600" : "bg-emerald-50 text-emerald-600"}`}
                    title={enviado ? t("Enviado") : t("Recibido")}>
                    {enviado ? <ArrowUpRight size={14} /> : <ArrowDownLeft size={14} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-semibold text-slate-800">{c.asunto || t("(sin asunto)")}</span>
                      <span className="shrink-0 text-[11px] text-slate-400">{fechaHora(c.fecha)}</span>
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {enviado ? `${t("Para")}: ${c.para || "—"}` : `${t("De")}: ${c.de || "—"}`}
                    </span>
                    {c.resumen && <span className="mt-0.5 block truncate text-xs text-slate-400">{c.resumen.replace(/\s+/g, " ").trim()}</span>}
                    <span className="mt-1 flex flex-wrap items-center gap-1.5">
                      {!!c.num_adjuntos && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                          <Paperclip size={10} />{c.num_adjuntos}
                        </span>
                      )}
                      {c.origen !== "manual" && (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">{t(ORIGEN[c.origen] || c.origen)}</span>
                      )}
                      {!expedienteId && c.expediente_id && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                          {t("Expediente")} {c.exp_anio}/{c.exp_num}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {cargandoUno && <div className="text-xs text-slate-400"><Loader2 size={12} className="inline animate-spin" />{" "}{t("Abriendo…")}</div>}

      <Modal open={!!abierto} onClose={() => setAbierto(null)} maxWidth="max-w-4xl"
        icon={<Mail size={18} />} title={abierto?.asunto || t("(sin asunto)")}
        footer={abierto && !locked ? (
          <div className="flex w-full justify-between">
            <button type="button" onClick={() => quitar(abierto)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50">
              <Trash2 size={13} />{" "}{t("Quitar")}
            </button>
            <button type="button" onClick={() => setAbierto(null)} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white">{t("Cerrar")}</button>
          </div>
        ) : undefined}>
        {abierto && (
          <div className="space-y-3">
            <dl className="grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 rounded-xl bg-slate-50 px-4 py-3 text-xs">
              <dt className="font-semibold text-slate-500">{t("De")}</dt><dd className="break-all text-slate-800">{abierto.de || "—"}</dd>
              <dt className="font-semibold text-slate-500">{t("Para")}</dt><dd className="break-all text-slate-800">{abierto.para || "—"}</dd>
              {abierto.cc && <><dt className="font-semibold text-slate-500">CC</dt><dd className="break-all text-slate-800">{abierto.cc}</dd></>}
              {abierto.cco && <><dt className="font-semibold text-slate-500">CCO</dt><dd className="break-all text-slate-800">{abierto.cco}</dd></>}
              <dt className="font-semibold text-slate-500">{t("Fecha")}</dt><dd className="text-slate-800">{fechaHora(abierto.fecha)}</dd>
              <dt className="font-semibold text-slate-500">{t("Origen")}</dt>
              <dd className="text-slate-800">{t(ORIGEN[abierto.origen] || abierto.origen)} · {t("guardado por {n} el {f}", { n: abierto.created_by_nombre || "—", f: fechaHora(abierto.created_at) })}</dd>
            </dl>
            {!!abierto.adjuntos?.length && (
              <div className="flex flex-wrap gap-2">
                {abierto.adjuntos.map((a, i) => a.disponible && a.file_id ? (
                  <button key={i} type="button" onClick={() => descargar(a)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-slate-300">
                    <Download size={12} />{a.nombre}{a.tamano ? <span className="font-normal text-slate-400">{tamano(a.tamano)}</span> : null}
                  </button>
                ) : (
                  <span key={i} title={a.nota || t("El archivo no está disponible.")}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-800">
                    <FileWarning size={12} />{a.nombre}<span className="text-amber-600">· {t("no disponible")}</span>
                  </span>
                ))}
              </div>
            )}
            <iframe title={t("Contenido del correo")} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={documentoCorreo(abierto)}
              className="h-[55vh] w-full rounded-xl border border-slate-200 bg-white" />
          </div>
        )}
      </Modal>
    </div>
  );
}
