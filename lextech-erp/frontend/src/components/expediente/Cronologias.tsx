import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Calendar, CheckCircle2, Circle, Loader2, Mail, MessageSquare, Mic, Scale, StickyNote } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso } from "../../lib/avisos";
import { t } from "../../lib/i18n";

// ── Vistas unificadas de la ficha (01/12/2026) ──────────────────────────────
// «Plazos y agenda»: tareas, plazos y citas del expediente en una sola lista
// por fechas (de todo el equipo). «Comunicaciones»: correos, conversaciones
// internas y notas (también las de Plaud) en una sola línea de tiempo.

const hoyIso = () => new Date().toISOString().slice(0, 10);
const diaLocal = (v: any) => {
  if (!v) return "";
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  return isNaN(d.getTime()) ? s.slice(0, 10) : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const dmy = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "");

export function PlazosYAgenda({ expedienteId, agendaEventos, locked, miembros, onCambio, onIr }: {
  expedienteId: string;
  agendaEventos: any[] | null;
  locked?: boolean;
  miembros: { userId: string; nombre: string }[];
  onCambio?: () => void;
  onIr: (sub: "tareas" | "agenda") => void;
}) {
  const { getToken } = useAuth();
  const [tareas, setTareas] = useState<any[] | null>(null);
  const [filtro, setFiltro] = useState<"pendiente" | "todo" | "plazos" | "citas">("pendiente");

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/tasks/expediente/${expedienteId}`, { getToken }).catch(() => null);
    setTareas((r?.data || []).filter((x: any) => x.tipo !== "actuacion"));
  }, [expedienteId, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const items = useMemo(() => {
    const ts = (tareas || []).map((x) => ({
      key: `t-${x.id}`, origen: "tarea" as const, id: x.id, titulo: x.titulo, fecha: diaLocal(x.plazo), hora: "",
      tipo: x.tipo, hecho: x.estado === "completada", urgente: x.estado === "urgente" || x.prioridad === "alta",
      quien: miembros.find((m) => m.userId === x.user_id)?.nombre || x.created_by || "",
    }));
    const es = (agendaEventos || []).filter((e) => e.expediente_id === expedienteId && !e.task_id).map((e) => ({
      key: `a-${e.id}`, origen: "agenda" as const, id: e.id, titulo: e.title, fecha: diaLocal(e.start_at),
      hora: e.all_day ? "" : new Date(e.start_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }),
      tipo: e.type, hecho: e.status === "completado" || e.status === "cancelado", urgente: false, quien: e.user_name || "",
    }));
    let todo = [...ts, ...es];
    if (filtro === "pendiente") todo = todo.filter((x) => !x.hecho);
    if (filtro === "plazos") todo = todo.filter((x) => x.origen === "tarea");
    if (filtro === "citas") todo = todo.filter((x) => x.origen === "agenda");
    return todo.sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999") || a.hora.localeCompare(b.hora));
  }, [tareas, agendaEventos, expedienteId, filtro, miembros]);

  const hoy = hoyIso();
  const finSemana = (() => { const d = new Date(); d.setDate(d.getDate() + 7); return d.toISOString().slice(0, 10); })();
  const grupo = (f: string, hecho: boolean) => !f ? t("Sin fecha") : hecho ? t("Hechas") : f < hoy ? t("Vencido") : f === hoy ? t("Hoy") : f <= finSemana ? t("Próximos 7 días") : t("Más adelante");
  const ORDEN = [t("Vencido"), t("Hoy"), t("Próximos 7 días"), t("Más adelante"), t("Sin fecha"), t("Hechas")];
  const grupos = ORDEN.map((g) => ({ g, xs: items.filter((x) => grupo(x.fecha, x.hecho) === g) })).filter((x) => x.xs.length);

  const completar = async (x: any) => {
    const r = await apiFetch(`/api/tasks/${x.id}/estado`, { method: "PATCH", getToken, body: JSON.stringify({ estado: x.hecho ? "pendiente" : "completada" }) }).catch(() => null);
    if (!r?.data) { aviso.error(t("No se pudo cambiar la tarea.")); return; }
    await cargar(); onCambio?.();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Filtrar")}>
          {([["pendiente", "Pendiente"], ["todo", "Todo"], ["plazos", "Tareas y plazos"], ["citas", "Citas y señalamientos"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFiltro(k)} aria-pressed={filtro === k}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${filtro === k ? "border-red-600 bg-red-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>{t(l)}</button>
          ))}
        </div>
        {!locked && (
          <div className="flex gap-2">
            <button type="button" onClick={() => onIr("tareas")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{t("+ Tarea o plazo")}</button>
            <button type="button" onClick={() => onIr("agenda")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{t("+ Cita")}</button>
          </div>
        )}
      </div>
      {tareas === null ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-300" /></div> : grupos.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">{t("Nada por aquí.")}</p>
      ) : grupos.map(({ g, xs }) => (
        <section key={g} className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <h4 className={`px-4 py-2 text-[11px] font-bold uppercase tracking-wider border-b border-slate-100 ${g === t("Vencido") ? "bg-red-50 text-red-700" : g === t("Hoy") ? "bg-amber-50 text-amber-800" : "bg-slate-50 text-slate-500"}`}>{g} · {xs.length}</h4>
          <ul className="divide-y divide-slate-100">
            {xs.map((x) => (
              <li key={x.key} className="flex items-center gap-3 px-4 py-2.5">
                {x.origen === "tarea" ? (
                  <button type="button" disabled={locked} onClick={() => void completar(x)} aria-label={x.hecho ? t("Marcar como pendiente") : t("Marcar como hecha")}
                    className={`shrink-0 ${x.hecho ? "text-emerald-500" : "text-slate-300 hover:text-emerald-500"}`}>
                    {x.hecho ? <CheckCircle2 size={18} /> : <Circle size={18} />}
                  </button>
                ) : <Calendar size={18} className="shrink-0 text-sky-500" />}
                <div className="min-w-0 flex-1">
                  <p className={`text-sm font-semibold truncate ${x.hecho ? "text-slate-400 line-through" : "text-slate-800"}`}>
                    {x.tipo === "plazo_procesal" && <Scale size={12} className="inline mr-1 -mt-0.5 text-red-500" />}{x.titulo}
                  </p>
                  <p className="text-xs text-slate-500">{x.fecha ? dmy(x.fecha) : t("Sin fecha")}{x.hora ? ` · ${x.hora}` : ""}{x.quien ? ` · ${x.quien}` : ""}</p>
                </div>
                {x.urgente && !x.hecho && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">{t("Alta@@prioridad")}</span>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function Comunicaciones({ expedienteId, onIr }: { expedienteId: string; onIr: (sub: "correo" | "conversaciones" | "notas") => void }) {
  const { getToken } = useAuth();
  const [datos, setDatos] = useState<{ correos: any[]; notas: any[]; convs: any[] } | null>(null);
  const [filtro, setFiltro] = useState<"todo" | "correo" | "conversaciones" | "notas">("todo");

  useEffect(() => {
    (async () => {
      const [c, n, v] = await Promise.all([
        apiFetch(`/api/expedientes/${expedienteId}/emails`, { getToken }).catch(() => null),
        apiFetch(`/api/expedientes/${expedienteId}/notes`, { getToken }).catch(() => null),
        apiFetch(`/api/expedientes/${expedienteId}/conversaciones`, { getToken }).catch(() => null),
      ]);
      setDatos({ correos: c?.data || [], notas: n?.data || n?.notes || [], convs: v?.data || [] });
    })();
  }, [expedienteId, getToken]);

  const items = useMemo(() => {
    if (!datos) return [];
    const xs = [
      ...datos.correos.map((e) => ({ k: `c-${e.id}`, tipo: "correo" as const, fecha: e.sent_at, titulo: e.subject || t("(sin asunto)"), texto: e.snippet || "", quien: e.from_name || e.from_email || "" })),
      ...datos.notas.map((n) => ({ k: `n-${n.id}`, tipo: "notas" as const, fecha: n.created_at, titulo: /plaud/i.test(`${n.category} ${n.content?.slice(0, 80)}`) ? t("Grabación de Plaud") : t("Nota"), texto: String(n.content || "").replace(/<[^>]+>/g, " ").slice(0, 280), quien: n.created_by || "", plaud: /plaud/i.test(`${n.category} ${n.content?.slice(0, 80)}`) })),
      ...datos.convs.map((s) => ({ k: `v-${s.id}`, tipo: "conversaciones" as const, fecha: s.iniciado_at || s.created_at, titulo: s.canal_nombre || t("Conversación"), texto: (s.mensajes || []).slice(-1)[0]?.contenido || '', quien: t('{n} mensajes · iniciada por {q}', { n: s.total_mensajes || 0, q: s.iniciado_por_nombre || '' }) })),
    ];
    return xs.filter((x) => filtro === "todo" || x.tipo === filtro).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  }, [datos, filtro]);

  const ICON = { correo: Mail, notas: StickyNote, conversaciones: MessageSquare };
  const COLOR = { correo: "bg-sky-50 text-sky-600", notas: "bg-amber-50 text-amber-600", conversaciones: "bg-violet-50 text-violet-600" };
  const n = (k: "correo" | "conversaciones" | "notas") => datos ? (k === "correo" ? datos.correos.length : k === "notas" ? datos.notas.length : datos.convs.length) : 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("Filtrar")}>
          {([["todo", "Todo"], ["correo", "Correos"], ["conversaciones", "Conversaciones"], ["notas", "Notas"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setFiltro(k)} aria-pressed={filtro === k}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${filtro === k ? "border-red-600 bg-red-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
              {t(l)}{k !== "todo" && datos ? ` · ${n(k)}` : ""}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => onIr("correo")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{t("Correo")}</button>
          <button type="button" onClick={() => onIr("notas")} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">{t("+ Nota")}</button>
        </div>
      </div>
      {!datos ? <div className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-300" /></div> : items.length === 0 ? (
        <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">{t("Todavía no hay comunicaciones en este expediente.")}</p>
      ) : (
        <ol className="space-y-2">
          {items.map((x) => {
            const I = (x as any).plaud ? Mic : ICON[x.tipo];
            return (
              <li key={x.k}>
                <button type="button" onClick={() => onIr(x.tipo)} className="w-full text-left flex gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:bg-slate-50">
                  <span className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center ${COLOR[x.tipo]}`}><I size={15} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-800 truncate">{x.titulo}</span>
                      <span className="shrink-0 text-[11px] text-slate-400">{x.fecha ? new Date(x.fecha).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""}</span>
                    </span>
                    {x.quien && <span className="block text-xs text-slate-500 truncate">{x.quien}</span>}
                    {x.texto && <span className="block text-xs text-slate-600 mt-0.5 line-clamp-2">{x.texto}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}


