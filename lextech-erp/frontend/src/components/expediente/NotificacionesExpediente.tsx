import React, { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  AlertTriangle, Calendar, Check, CheckCircle2, Clock, Edit3, Loader2, Mail, Paperclip, Plus, Settings2,
  Sparkles, Trash2, Upload, X,
} from "lucide-react";
import { apiFetch, resolveApiUrl } from "../../lib/api";
import { aviso } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { useUndoDelete, comprobarRespuesta } from "../../lib/useUndoDelete";
import { UndoToast } from "../UndoToast";
import FestivosModal from "./FestivosModal";

// ── Notificaciones judiciales del expediente (01/12/2026) ───────────────────
// Antes «Cronología». Ahora encadenada: al apuntar una notificación con su
// plazo, el servidor calcula el vencimiento (días hábiles con los festivos
// del despacho) y crea la tarea de plazo —con su evento de Agenda— para el
// responsable elegido. Se puede leer el documento con IA, que propone tipo,
// plazo y datos del procedimiento, y se avisa de los correos del juzgado
// que aún no se han apuntado.

export const NOTIF_TIPOS = [
  { value: "cedula_emplazamiento", label: "Cédula de emplazamiento" },
  { value: "providencia", label: "Providencia" },
  { value: "auto", label: "Auto" },
  { value: "sentencia", label: "Sentencia" },
  { value: "diligencia_ordenacion", label: "Diligencia de ordenación" },
  { value: "decreto", label: "Decreto" },
  { value: "citacion", label: "Citación" },
  { value: "requerimiento", label: "Requerimiento" },
  { value: "notificacion", label: "Notificación" },
  { value: "exhorto", label: "Exhorto" },
  { value: "otro", label: "Otro" },
];
const TIPO_COLOR: Record<string, string> = {
  cedula_emplazamiento: "bg-orange-100 text-orange-700 border-orange-200", providencia: "bg-blue-100 text-blue-700 border-blue-200",
  auto: "bg-purple-100 text-purple-700 border-purple-200", sentencia: "bg-emerald-100 text-emerald-700 border-emerald-200",
  diligencia_ordenacion: "bg-slate-100 text-slate-600 border-slate-200", decreto: "bg-slate-100 text-slate-600 border-slate-200",
  citacion: "bg-sky-100 text-sky-700 border-sky-200", requerimiento: "bg-red-100 text-red-700 border-red-200",
  notificacion: "bg-amber-100 text-amber-700 border-amber-200", exhorto: "bg-indigo-100 text-indigo-700 border-indigo-200",
  otro: "bg-slate-100 text-slate-500 border-slate-200",
};
const ESTADO: Record<string, { label: string; cls: string }> = {
  pendiente: { label: "Pendiente", cls: "bg-amber-100 text-amber-700" },
  respondida: { label: "Respondida", cls: "bg-emerald-100 text-emerald-700" },
  archivada: { label: "Archivada", cls: "bg-slate-100 text-slate-500" },
};
/** Plazo habitual que se propone (el mismo que el servidor; siempre editable). */
const PLAZO_TIPO: Record<string, { dias: number; accion: string } | undefined> = {
  cedula_emplazamiento: { dias: 20, accion: "Contestar a la demanda" },
  sentencia: { dias: 20, accion: "Recurso de apelación" },
  auto: { dias: 5, accion: "Recurso de reposición" },
  providencia: { dias: 5, accion: "Recurso de reposición" },
  diligencia_ordenacion: { dias: 5, accion: "Recurso de reposición" },
  decreto: { dias: 5, accion: "Recurso de revisión" },
  requerimiento: { dias: 10, accion: "Atender el requerimiento" },
};

const hoy = () => new Date().toISOString().slice(0, 10);
const dmy = (iso?: string | null) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const fechaLocal = (v: any) => {
  if (!v) return "";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? s.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const VACIO = {
  tipo: "notificacion", titulo: "", descripcion: "", fecha_recepcion: hoy(), fecha_limite: "", estado: "pendiente",
  plazo_dias: "" as string, plazo_unidad: "habiles", accion: "", crear_tarea: true, responsable_id: "", email_id: "" as string,
  manual: false,
};
type Form = typeof VACIO;

const lbl = "block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1";
const inp = "w-full text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-1 focus:ring-red-400";

export interface LecturaIA {
  tipo: string; titulo: string; resumen: string | null; fecha_notificacion: string | null; plazo_dias: number | null;
  plazo_unidad: "habiles" | "naturales"; accion: string | null; vence: string | null; desde: string;
  senalamiento: { fecha: string; hora: string | null; que: string | null } | null;
  datos: Record<string, string | null>;
}

const CAMPOS_EXP: Record<string, string> = {
  juzgado: "Juzgado / Tribunal", num_autos: "Núm. autos", nig: "N.I.G.", tipo_proc: "Tipo de procedimiento",
  contrario: "Parte contraria", procurador_contrario: "Procurador contrario", abogado_contrario: "Abogado contrario",
};

export default function NotificacionesExpediente({ expediente, locked = false, onPatch, onCambio }: {
  expediente: any;
  locked?: boolean;
  onPatch: (campos: Record<string, any>) => Promise<boolean>;
  /** Algo cambió (tareas, agenda, contadores): la ficha recarga lo suyo. */
  onCambio?: () => void;
}) {
  const { getToken, userId } = useAuth();
  const expedienteId = expediente.id as string;
  const [lista, setLista] = useState<any[] | null>(null);
  const [miembros, setMiembros] = useState<{ userId: string; nombre: string }[]>([]);
  const [correos, setCorreos] = useState<any[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [calc, setCalc] = useState<{ vence: string | null; aviso: string | null; excluirAgosto: boolean; excluirNavidad: boolean } | null>(null);
  const [filtro, setFiltro] = useState("todas");
  const [leyendo, setLeyendo] = useState<string | null>(null);
  const [lectura, setLectura] = useState<LecturaIA | null>(null);
  const [aplicar, setAplicar] = useState<Record<string, boolean>>({});
  const [crearSenal, setCrearSenal] = useState(true);
  const [festivos, setFestivos] = useState(false);
  const [quitadas, setQuitadas] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expedienteId}/notificaciones`, { getToken }).catch(() => null);
    setLista(r?.data || []);
    const c = await apiFetch(`/api/expedientes/${expedienteId}/correos-juzgado`, { getToken }).catch(() => null);
    setCorreos(c?.data || []);
  }, [expedienteId, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    apiFetch("/api/organizacion/miembros", { getToken })
      .then((r) => setMiembros((r?.data || []).map((m: any) => ({ userId: m.userId, nombre: m.nombre || m.email || m.userId }))))
      .catch(() => {});
  }, [getToken]);

  // Vencimiento calculado en el servidor (mismos festivos que al guardar).
  useEffect(() => {
    if (!form || form.manual || !form.plazo_dias || !form.fecha_recepcion) { setCalc(null); return; }
    const tmr = setTimeout(() => {
      apiFetch(`/api/expedientes/plazos/calcular?desde=${form.fecha_recepcion}&dias=${encodeURIComponent(form.plazo_dias)}&unidad=${form.plazo_unidad}`, { getToken })
        .then((r) => setCalc(r?.data || null)).catch(() => setCalc(null));
    }, 250);
    return () => clearTimeout(tmr);
  }, [form?.fecha_recepcion, form?.plazo_dias, form?.plazo_unidad, form?.manual, getToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof Form, v: any) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const nueva = (extra: Partial<Form> = {}) => {
    setEditId(null);
    setForm({ ...VACIO, fecha_recepcion: hoy(), responsable_id: userId || "", ...extra });
  };
  const cambiarTipo = (tipo: string) => setForm((f) => {
    if (!f) return f;
    const sug = PLAZO_TIPO[tipo];
    const tocado = f.plazo_dias && PLAZO_TIPO[f.tipo] && String(PLAZO_TIPO[f.tipo]!.dias) !== f.plazo_dias;
    return { ...f, tipo, ...(sug && !tocado ? { plazo_dias: String(sug.dias), accion: f.accion && !Object.values(PLAZO_TIPO).some((p) => p?.accion === f.accion) ? f.accion : t(sug.accion) } : {}) };
  });

  const guardar = async () => {
    if (!form || !form.titulo.trim() || !form.fecha_recepcion) return;
    setGuardando(true);
    try {
      const body: any = {
        tipo: form.tipo, titulo: form.titulo.trim(), descripcion: form.descripcion || null, fecha_recepcion: form.fecha_recepcion,
        estado: form.estado,
      };
      if (editId) {
        body.fecha_limite = form.fecha_limite || null;
      } else if (form.manual || !form.plazo_dias) {
        body.fecha_limite = form.fecha_limite || null;
        body.crear_tarea = form.crear_tarea && Boolean(form.fecha_limite);
      } else {
        Object.assign(body, { plazo_dias: Number(form.plazo_dias), plazo_unidad: form.plazo_unidad, crear_tarea: form.crear_tarea });
      }
      if (!editId) {
        // Título y descripción de la tarea del plazo, ya en el idioma de la app.
        const tipoTxt = t(NOTIF_TIPOS.find((x) => x.value === form.tipo)?.label || form.tipo);
        const dias = !form.manual && form.plazo_dias ? ` · ${form.plazo_unidad === "naturales" ? t("{n} días naturales", { n: form.plazo_dias }) : t("{n} días hábiles", { n: form.plazo_dias })}` : "";
        Object.assign(body, {
          accion: form.accion.trim() || t("Plazo: {titulo}", { titulo: form.titulo.trim() }),
          tarea_descripcion: `${t("{tipo} notificada el {fecha}", { tipo: tipoTxt, fecha: dmy(form.fecha_recepcion) })}${dias}.`,
          responsable_id: form.responsable_id || null, email_id: form.email_id || null,
        });
      }
      const r = await apiFetch(editId ? `/api/expedientes/${expedienteId}/notificaciones/${editId}` : `/api/expedientes/${expedienteId}/notificaciones`, {
        method: editId ? "PUT" : "POST", getToken, body: JSON.stringify(body),
      });
      if (!r?.data) throw new Error(r?.error || t("No se pudo guardar la notificación."));
      if (!editId && r.data.tarea) {
        aviso.ok(t("Notificación apuntada. Plazo hasta el {fecha}: tarea creada y puesta en la Agenda.", { fecha: dmy(fechaLocal(r.data.fecha_limite)) }));
      } else aviso.ok(t("Notificación guardada"));
      // Señalamiento que trajo la lectura con IA → evento en la Agenda.
      if (!editId && lectura?.senalamiento && crearSenal) {
        const s = lectura.senalamiento;
        const inicio = s.hora ? `${s.fecha}T${s.hora.padStart(5, "0")}:00` : `${s.fecha}T00:00:00`;
        await apiFetch("/api/agenda", {
          method: "POST", getToken, body: JSON.stringify({
            title: `${s.que ? s.que.charAt(0).toUpperCase() + s.que.slice(1) : t("Señalamiento")} · ${expediente.anio}/${expediente.num_exp}`,
            type: "vista", start_at: inicio, end_at: null, all_day: !s.hora, status: "pendiente",
            description: [expediente.juzgado, expediente.num_autos].filter(Boolean).join(" · ") || null,
            expediente_id: expedienteId, source: "manual",
          }),
        }).then((x) => { if (x?.data) aviso.ok(t("Señalamiento añadido a la Agenda")); }).catch(() => {});
      }
      // Datos del procedimiento que leyó la IA y se marcaron para guardar.
      if (!editId && lectura) {
        const campos: Record<string, any> = {};
        for (const [k, v] of Object.entries(lectura.datos)) if (v && aplicar[k]) campos[k] = v;
        if (Object.keys(campos).length) await onPatch(campos);
      }
      setForm(null); setEditId(null); setLectura(null);
      await cargar();
      onCambio?.();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo guardar la notificación."));
    } finally { setGuardando(false); }
  };

  const editar = (n: any) => {
    setLectura(null);
    setEditId(n.id);
    setForm({ ...VACIO, tipo: n.tipo, titulo: n.titulo, descripcion: n.descripcion || "", fecha_recepcion: fechaLocal(n.fecha_recepcion),
      fecha_limite: fechaLocal(n.fecha_limite), estado: n.estado, manual: true });
  };

  const { pending, startDelete, undo, dismiss } = useUndoDelete<any>({
    onDelete: async (nid: string) => {
      comprobarRespuesta(await apiFetch(`/api/expedientes/${expedienteId}/notificaciones/${nid}`, { method: "DELETE", getToken }));
      await cargar();
    },
    // No se ha borrado: vuelve a verse.
    onError: (nid) => { setQuitadas((q) => q.filter((x) => x !== nid)); },
  });

  // ── Leer con IA ──
  const leer = async (archivo: Blob, nombre: string, extra: Partial<Form> = {}) => {
    setLeyendo(nombre);
    try {
      const fd = new FormData();
      fd.append("archivo", archivo, nombre);
      const token = await getToken({ skipCache: true });
      const res = await fetch(resolveApiUrl(`/api/expedientes/${expedienteId}/notificaciones/leer`), { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: fd });
      const r = await res.json().catch(() => ({}));
      if (!res.ok || !r?.data) throw new Error(t(r?.error || "No se pudo leer el documento."));
      const l: LecturaIA = r.data;
      setLectura(l);
      // Marcados por defecto: los datos que el expediente no tiene.
      const marcar: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(l.datos)) if (v && !String(expediente[k] || "").trim()) marcar[k] = true;
      setAplicar(marcar);
      setCrearSenal(true);
      setEditId(null);
      setForm({
        ...VACIO, responsable_id: userId || "", ...extra,
        tipo: l.tipo, titulo: l.titulo, descripcion: l.resumen || "",
        fecha_recepcion: l.fecha_notificacion || extra.fecha_recepcion || hoy(),
        plazo_dias: l.plazo_dias ? String(l.plazo_dias) : "", plazo_unidad: l.plazo_unidad, accion: l.accion || "",
      });
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo leer el documento."));
    } finally { setLeyendo(null); }
  };

  const leerAdjuntoCorreo = async (c: any, a: any) => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(resolveApiUrl(`/api/email/messages/${c.id}/attachments/${a.index}`), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(t("No se pudo descargar el adjunto."));
      await leer(await res.blob(), a.nombre, { email_id: c.id, fecha_recepcion: fechaLocal(c.sent_at) });
    } catch (e: any) { aviso.error(e?.message || t("No se pudo descargar el adjunto.")); }
  };

  const visibles = (lista || []).filter((n) => (filtro === "todas" || n.estado === filtro) && !quitadas.includes(n.id));
  const nombreMiembro = (uid?: string | null) => miembros.find((m) => m.userId === uid)?.nombre || "";

  return (
    <div className="space-y-4">
      {locked && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-semibold text-amber-800">
          <AlertTriangle size={13} className="shrink-0" />{t("Expediente cerrado — no se pueden añadir ni modificar notificaciones.")}
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="min-w-0 flex-1 basis-64">
          <h3 className="text-sm font-bold text-slate-800">{t("Notificaciones judiciales")}</h3>
          <p className="text-xs text-slate-500">{t("Al apuntar una con su plazo, Dominica calcula el vencimiento en días hábiles y crea la tarea y el aviso en la Agenda.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label={t("Filtrar por estado")}
            className="text-xs border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-600 bg-white focus:outline-none focus:ring-1 focus:ring-red-400">
            <option value="todas">{t("Todas")}</option>
            <option value="pendiente">{t("Pendientes")}</option>
            <option value="respondida">{t("Respondidas")}</option>
            <option value="archivada">{t("Archivadas")}</option>
          </select>
          <button type="button" onClick={() => setFestivos(true)} title={t("Festivos y días inhábiles del despacho")}
            className="h-8 w-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-800 flex items-center justify-center"><Settings2 size={14} /></button>
          {!locked && (
            <>
              <input ref={fileRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx" className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void leer(f, f.name); }} />
              <button type="button" onClick={() => fileRef.current?.click()} disabled={Boolean(leyendo)}
                className="flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-3 py-1.5 text-xs font-bold text-violet-700 hover:bg-violet-100 disabled:opacity-60">
                {leyendo ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
                {leyendo ? t("Leyendo…") : t("Leer documento con IA")}
              </button>
              <button type="button" onClick={() => { setLectura(null); nueva(); }}
                className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700"><Plus size={12} />{t("Nueva")}</button>
            </>
          )}
        </div>
      </div>

      {/* Correos del juzgado que aún no se han apuntado */}
      {!locked && correos.length > 0 && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 space-y-2">
          <p className="text-xs font-bold text-sky-900 flex items-center gap-1.5"><Mail size={13} />
            {correos.length === 1 ? t("Hay 1 correo del juzgado de este expediente sin apuntar") : t("Hay {n} correos del juzgado de este expediente sin apuntar", { n: correos.length })}
          </p>
          {correos.slice(0, 5).map((c) => (
            <div key={c.id} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-lg bg-white border border-sky-100 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-800 truncate">{c.subject || t("(sin asunto)")}</p>
                <p className="text-[11px] text-slate-500 truncate">{c.from_name || c.from_email} · {dmy(fechaLocal(c.sent_at))}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(c.adjuntos || []).filter((a: any) => /\.(pdf|png|jpe?g|docx?)$/i.test(a.nombre)).slice(0, 3).map((a: any) => (
                  <button key={a.index} type="button" disabled={Boolean(leyendo)} onClick={() => void leerAdjuntoCorreo(c, a)}
                    title={t("Leer este adjunto con IA")}
                    className="inline-flex items-center gap-1 rounded-md border border-violet-200 bg-violet-50 px-2 py-1 text-[11px] font-semibold text-violet-700 hover:bg-violet-100 disabled:opacity-60 max-w-[200px]">
                    <Paperclip size={11} /><span className="truncate">{a.nombre}</span>
                  </button>
                ))}
                <button type="button" onClick={() => { setLectura(null); nueva({ titulo: c.subject || "", fecha_recepcion: fechaLocal(c.sent_at), email_id: c.id }); }}
                  className="rounded-md bg-sky-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-sky-700">{t("Apuntar")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Formulario */}
      {form && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{editId ? t("Editar notificación") : t("Nueva notificación")}</h4>
            <button type="button" onClick={() => { setForm(null); setLectura(null); }} aria-label={t("Cerrar")} className="text-slate-400 hover:text-slate-700"><X size={15} /></button>
          </div>

          {lectura && (
            <div className="rounded-xl border border-violet-200 bg-white p-3 space-y-2">
              <p className="text-xs font-bold text-violet-800 flex items-center gap-1.5"><Sparkles size={12} />{t("Leído con IA: revisa los datos antes de guardar")}</p>
              {lectura.resumen && <p className="text-xs text-slate-600 leading-relaxed">{lectura.resumen}</p>}
              {Object.entries(lectura.datos).some(([, v]) => v) && (
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold text-slate-500">{t("Datos del procedimiento que trae el documento (los marcados se guardan en el expediente):")}</p>
                  {Object.entries(lectura.datos).filter(([, v]) => v).map(([k, v]) => {
                    const actual = String(expediente[k] || "").trim();
                    const igual = actual.toLowerCase() === String(v).toLowerCase();
                    return (
                      <label key={k} className={`flex items-start gap-2 text-xs ${igual ? "text-slate-400" : "text-slate-700"}`}>
                        <input type="checkbox" disabled={igual} checked={!igual && Boolean(aplicar[k])} onChange={(e) => setAplicar((a) => ({ ...a, [k]: e.target.checked }))} className="mt-0.5 accent-violet-600" />
                        <span><strong>{t(CAMPOS_EXP[k] || k)}:</strong> {v}
                          {igual ? <span className="ml-1">({t("ya está")})</span> : actual ? <span className="ml-1 text-amber-700">({t("ahora:")} {actual})</span> : null}</span>
                      </label>
                    );
                  })}
                </div>
              )}
              {lectura.senalamiento && (
                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" checked={crearSenal} onChange={(e) => setCrearSenal(e.target.checked)} className="accent-violet-600" />
                  <Calendar size={12} className="text-violet-600" />
                  {t("Añadir a la Agenda el señalamiento del {fecha}{hora}", { fecha: dmy(lectura.senalamiento.fecha), hora: lectura.senalamiento.hora ? ` ${t("a las")} ${lectura.senalamiento.hora}` : "" })}
                  {lectura.senalamiento.que ? ` (${lectura.senalamiento.que})` : ""}
                </label>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={lbl} htmlFor="notif-tipo">{t("Qué se notifica *")}</label>
              <select id="notif-tipo" value={form.tipo} onChange={(e) => cambiarTipo(e.target.value)} className={inp}>
                {NOTIF_TIPOS.map((x) => <option key={x.value} value={x.value}>{t(x.label)}</option>)}
              </select>
            </div>
            <div>
              <label className={lbl} htmlFor="notif-fecha">{t("Fecha de notificación *")}</label>
              <input id="notif-fecha" type="date" value={form.fecha_recepcion} onChange={(e) => set("fecha_recepcion", e.target.value)} className={inp} />
            </div>
            <div className="sm:col-span-2">
              <label className={lbl} htmlFor="notif-titulo">{t("Título *")}</label>
              <input id="notif-titulo" value={form.titulo} onChange={(e) => set("titulo", e.target.value)} className={inp}
                placeholder={t("Ej. Cédula de emplazamiento — Juicio Ordinario 673/25")} />
            </div>

            {editId ? (
              <>
                <div>
                  <label className={lbl} htmlFor="notif-limite">{t("Fecha límite")}</label>
                  <input id="notif-limite" type="date" value={form.fecha_limite} onChange={(e) => set("fecha_limite", e.target.value)} className={inp} />
                </div>
                <div>
                  <label className={lbl} htmlFor="notif-estado">{t("Estado")}</label>
                  <select id="notif-estado" value={form.estado} onChange={(e) => set("estado", e.target.value)} className={inp}>
                    {Object.entries(ESTADO).map(([k, v]) => <option key={k} value={k}>{t(v.label)}</option>)}
                  </select>
                </div>
              </>
            ) : (
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-white p-3 space-y-3">
                <div className="flex flex-wrap items-end gap-3">
                  {form.manual ? (
                    <div>
                      <label className={lbl} htmlFor="notif-limite">{t("Fecha límite")}</label>
                      <input id="notif-limite" type="date" value={form.fecha_limite} onChange={(e) => set("fecha_limite", e.target.value)} className={inp} />
                    </div>
                  ) : (
                    <>
                      <div className="w-24">
                        <label className={lbl} htmlFor="notif-dias">{t("Plazo")}</label>
                        <input id="notif-dias" type="number" min={0} max={400} value={form.plazo_dias} onChange={(e) => set("plazo_dias", e.target.value)} className={inp} placeholder="20" />
                      </div>
                      <div>
                        <label className={lbl} htmlFor="notif-unidad">{t("Días")}</label>
                        <select id="notif-unidad" value={form.plazo_unidad} onChange={(e) => set("plazo_unidad", e.target.value)} className={inp}>
                          <option value="habiles">{t("hábiles")}</option>
                          <option value="naturales">{t("naturales")}</option>
                        </select>
                      </div>
                      <div className="pb-2 text-sm">
                        {calc?.vence ? (
                          <span className="font-bold text-slate-800">{t("Vence el {fecha}", { fecha: dmy(calc.vence) })}</span>
                        ) : form.plazo_dias ? <Loader2 size={14} className="animate-spin text-slate-400" /> : <span className="text-slate-400 text-xs">{t("Sin plazo")}</span>}
                      </div>
                    </>
                  )}
                  <button type="button" onClick={() => set("manual", !form.manual)} className="pb-2 text-xs font-semibold text-red-600 hover:underline">
                    {form.manual ? t("Calcular por días") : t("Poner la fecha a mano")}
                  </button>
                </div>
                {!form.manual && calc?.vence && (
                  <p className="text-[11px] text-slate-500">
                    {t("Cuenta desde el día siguiente a la notificación, sin sábados, domingos ni festivos")}
                    {calc.excluirAgosto ? t(", sin agosto") : ""}{calc.excluirNavidad ? t(" ni del 24 de diciembre al 6 de enero") : ""}.{" "}
                    {t("Compruébalo siempre con el calendario del juzgado.")}
                  </p>
                )}
                {(form.manual ? form.fecha_limite : form.plazo_dias) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="sm:col-span-2 flex items-center gap-2 text-xs font-semibold text-slate-700">
                      <input type="checkbox" checked={form.crear_tarea} onChange={(e) => set("crear_tarea", e.target.checked)} className="accent-red-600" />
                      {t("Crear la tarea del plazo (con aviso 3 días hábiles antes y en la Agenda)")}
                    </label>
                    {form.crear_tarea && (
                      <>
                        <div>
                          <label className={lbl} htmlFor="notif-accion">{t("Qué hay que hacer")}</label>
                          <input id="notif-accion" value={form.accion} onChange={(e) => set("accion", e.target.value)} className={inp} placeholder={t("Ej. Presentar recurso de apelación")} />
                        </div>
                        <div>
                          <label className={lbl} htmlFor="notif-resp">{t("Responsable")}</label>
                          <select id="notif-resp" value={form.responsable_id} onChange={(e) => set("responsable_id", e.target.value)} className={inp}>
                            {miembros.length === 0 && <option value="">{t("Yo")}</option>}
                            {miembros.map((m) => <option key={m.userId} value={m.userId}>{m.userId === userId ? `${m.nombre} (${t("yo")})` : m.nombre}</option>)}
                          </select>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="sm:col-span-2">
              <label className={lbl} htmlFor="notif-desc">{t("Descripción / observaciones")}</label>
              <textarea id="notif-desc" rows={2} value={form.descripcion} onChange={(e) => set("descripcion", e.target.value)} className={inp + " resize-none"}
                placeholder={t("Detalles adicionales de la notificación...")} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { setForm(null); setLectura(null); }} className="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando || !form.titulo.trim() || !form.fecha_recepcion}
              className="flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
              {guardando ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{editId ? t("Guardar cambios") : t("Apuntar notificación")}
            </button>
          </div>
        </div>
      )}

      {/* Línea de tiempo */}
      {lista === null ? (
        <div className="flex items-center justify-center py-14"><Loader2 size={18} className="animate-spin text-slate-300" /></div>
      ) : visibles.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 gap-2 text-slate-400 rounded-2xl border border-dashed border-slate-200 bg-white">
          <Clock size={30} className="opacity-30" />
          <p className="text-sm font-medium">{t("Sin notificaciones registradas")}</p>
          {!locked && (
            <div className="flex gap-3">
              <button type="button" onClick={() => nueva()} className="text-xs font-bold text-red-600 hover:underline">{t("Apuntar una a mano")}</button>
              <button type="button" onClick={() => fileRef.current?.click()} className="text-xs font-bold text-violet-700 hover:underline inline-flex items-center gap-1"><Upload size={11} />{t("o leerla de un PDF")}</button>
            </div>
          )}
        </div>
      ) : (
        <ol className="relative space-y-3 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
          {visibles.map((n) => {
            const limite = fechaLocal(n.fecha_limite);
            const vencida = limite && limite < hoy() && n.estado === "pendiente";
            return (
              <li key={n.id} className="relative pl-6">
                <span className={`absolute left-0 top-4 h-[15px] w-[15px] rounded-full border-2 border-white shadow ${n.estado === "pendiente" ? (vencida ? "bg-red-500" : "bg-amber-400") : "bg-emerald-400"}`} />
                <div className={`rounded-xl border bg-white px-4 py-3 ${vencida ? "border-red-200" : "border-slate-200"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${TIPO_COLOR[n.tipo] || TIPO_COLOR.otro}`}>
                          {t(NOTIF_TIPOS.find((x) => x.value === n.tipo)?.label || n.tipo)}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${ESTADO[n.estado]?.cls || "bg-slate-100 text-slate-500"}`}>{t(ESTADO[n.estado]?.label || n.estado)}</span>
                        {n.email_id && <span title={t("Apuntada desde un correo")} className="text-sky-600"><Mail size={12} /></span>}
                      </div>
                      <p className="text-sm font-bold text-slate-800 leading-snug">{n.titulo}</p>
                      {n.descripcion && <p className="text-xs text-slate-500 mt-1 leading-relaxed whitespace-pre-line">{n.descripcion}</p>}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        {limite && (
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold ${vencida ? "bg-red-50 border-red-200 text-red-600" : n.estado === "pendiente" ? "bg-amber-50 border-amber-200 text-amber-700" : "bg-slate-50 border-slate-200 text-slate-500"}`}>
                            <Calendar size={11} />{t("Vence el {fecha}", { fecha: dmy(limite) })}
                            {n.plazo_dias != null && <span className="font-normal opacity-75">· {n.plazo_dias} {n.plazo_unidad === "naturales" ? t("días naturales") : t("días hábiles")}</span>}
                            {vencida && <span className="ml-1">— {t("VENCIDA")}</span>}
                          </span>
                        )}
                        {n.task_id && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                            <CheckCircle2 size={11} className={n.tarea_estado === "completada" ? "text-emerald-500" : "text-slate-400"} />
                            {t("Tarea:")} {n.tarea_titulo || "—"}{n.tarea_responsable_id ? ` · ${nombreMiembro(n.tarea_responsable_id)}` : ""}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <span className="text-xs font-semibold text-slate-400 whitespace-nowrap">{dmy(fechaLocal(n.fecha_recepcion))}</span>
                      {!locked && (
                        <div className="flex items-center gap-0.5">
                          {n.estado === "pendiente" && (
                            <button type="button" title={t("Marcar como respondida")} onClick={async () => {
                              await apiFetch(`/api/expedientes/${expedienteId}/notificaciones/${n.id}`, { method: "PUT", getToken, body: JSON.stringify({ ...n, fecha_recepcion: fechaLocal(n.fecha_recepcion), fecha_limite: limite || null, estado: "respondida" }) });
                              await cargar(); onCambio?.();
                            }} className="p-1 rounded text-slate-300 hover:text-emerald-600"><Check size={13} /></button>
                          )}
                          <button type="button" title={t("Editar")} onClick={() => editar(n)} className="p-1 rounded text-slate-300 hover:text-slate-600"><Edit3 size={12} /></button>
                          <button type="button" title={t("Eliminar")} onClick={() => { setQuitadas((q) => [...q, n.id]); startDelete(n.id, n); }}
                            className="peligro p-1 rounded text-slate-300 hover:text-red-500"><Trash2 size={12} /></button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {pending && (
        <UndoToast message="Notificación eliminada" startedAt={pending.startedAt}
          onUndo={() => { const it = undo(); if (it) setQuitadas((q) => q.filter((x) => x !== it.id)); }} onDismiss={dismiss} />
      )}
      {festivos && <FestivosModal onClose={() => setFestivos(false)} />}
    </div>
  );
}
