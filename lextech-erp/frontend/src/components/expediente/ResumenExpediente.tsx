import {
  AlertTriangle, Banknote, Calendar, CalendarClock, ChevronRight, ClipboardList, FileSignature, FileText, Gavel, Mail, Scale,
} from "lucide-react";
import { t } from "../../lib/i18n";
import { EtapaExpediente } from "./EtapaExpediente";

// ── Resumen del expediente (01/12/2026) ─────────────────────────────────────
// Portada de la ficha: etapa, lo próximo (plazos, citas, señalamientos), lo
// que falta (documentos, notificaciones, correos del juzgado, firmas), la
// última actuación y cómo va el dinero. Sustituye al panel de indicadores.

export interface Resumen {
  etapa: string | null;
  etapas: string[];
  ruta?: { id: string; nombre: string; archivada?: boolean } | null;
  tareas: { pendientes?: number; vencidas?: number; urgentes?: number; actuaciones?: number };
  notificaciones: { pendientes?: number; total?: number };
  ultimaActuacion: { id: string; titulo: string; fecha: string; created_by: string } | null;
  docsPorCompletar: number;
  adjuntos: number; notas: number; correos: number; correosJuzgado: number; correosAdjuntos?: number;
  firmas: { pendientes: number; firmados: number };
  relacionados: number;
  proximos: { origen: "tarea" | "agenda"; id: string; titulo: string; fecha: string; tipo: string; estado: string }[];
  economico: {
    provision: number; gastos: number; trabajo: number; facturado: number; cobrado: number; saldo: number;
    superaProvision: boolean; sinFacturar: number;
  } | null;
}

export const euros = (v: number) => (Number(v) || 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" });
const hoy = () => new Date().toISOString().slice(0, 10);
const cuando = (fecha: string) => {
  const d = String(fecha).slice(0, 10);
  const dias = Math.round((new Date(`${d}T00:00:00`).getTime() - new Date(`${hoy()}T00:00:00`).getTime()) / 86400000);
  if (dias < 0) return { txt: dias === -1 ? t("venció ayer") : t("venció hace {n} días", { n: -dias }), cls: "text-red-600" };
  if (dias === 0) return { txt: t("hoy"), cls: "text-red-600" };
  if (dias === 1) return { txt: t("mañana"), cls: "text-amber-700" };
  return { txt: t("en {n} días", { n: dias }), cls: dias <= 5 ? "text-amber-700" : "text-slate-500" };
};
const dmy = (iso: string) => String(iso).slice(0, 10).split("-").reverse().join("/");

export default function ResumenExpediente({ expediente, resumen, locked, onIr, onEtapa }: {
  expediente: any;
  resumen: Resumen | null;
  locked?: boolean;
  onIr: (tab: string, sub?: string) => void;
  onEtapa: (etapa: string | null) => void;
}) {
  if (!resumen) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">{t("Cargando resumen…")}</div>;
  }
  const r = resumen;
  const eco = r.economico;
  const avisos: { icon: any; texto: string; tab: string; sub?: string; tono: string }[] = [];
  if (r.tareas.vencidas) avisos.push({ icon: AlertTriangle, texto: r.tareas.vencidas === 1 ? t("1 tarea vencida") : t("{n} tareas vencidas", { n: r.tareas.vencidas }), tab: "plazos", sub: "tareas", tono: "red" });
  if (r.correosJuzgado) avisos.push({ icon: Mail, texto: r.correosJuzgado === 1 ? t("1 correo del juzgado sin apuntar") : t("{n} correos del juzgado sin apuntar", { n: r.correosJuzgado }), tab: "notificaciones", tono: "sky" });
  if (r.notificaciones.pendientes) avisos.push({ icon: Gavel, texto: r.notificaciones.pendientes === 1 ? t("1 notificación pendiente de responder") : t("{n} notificaciones pendientes de responder", { n: r.notificaciones.pendientes }), tab: "notificaciones", tono: "amber" });
  if (r.docsPorCompletar) avisos.push({ icon: FileText, texto: r.docsPorCompletar === 1 ? t("1 documento con datos por completar") : t("{n} documentos con datos por completar", { n: r.docsPorCompletar }), tab: "documentos", sub: "generados", tono: "amber" });
  if (r.firmas.pendientes) avisos.push({ icon: FileSignature, texto: r.firmas.pendientes === 1 ? t("1 documento esperando firma") : t("{n} documentos esperando firma", { n: r.firmas.pendientes }), tab: "documentos", sub: "generados", tono: "violet" });
  if (eco?.superaProvision) avisos.push({ icon: Banknote, texto: t("El trabajo y los gastos superan lo recibido en {importe}", { importe: euros(-eco.saldo) }), tab: "economico", tono: "red" });
  const TONO: Record<string, string> = {
    red: "border-red-200 bg-red-50 text-red-800", amber: "border-amber-200 bg-amber-50 text-amber-800",
    sky: "border-sky-200 bg-sky-50 text-sky-800", violet: "border-violet-200 bg-violet-50 text-violet-800",
  };

  return (
    <div className="space-y-4">
      <EtapaExpediente expediente={{ ...expediente, etapa: r.etapa }} etapas={r.etapas} ruta={r.ruta || null} locked={locked} onCambio={onEtapa} />

      {avisos.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {avisos.map((a, i) => (
            <button key={i} type="button" onClick={() => onIr(a.tab, a.sub)}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold hover:brightness-95 ${TONO[a.tono]}`}>
              <a.icon size={15} className="shrink-0" /><span className="flex-1">{a.texto}</span><ChevronRight size={14} className="shrink-0 opacity-60" />
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><CalendarClock size={15} className="text-red-600" />{t("Lo próximo")}</h3>
            <button type="button" onClick={() => onIr("plazos")} className="text-xs font-bold text-red-600 hover:underline">{t("Ver todo")}</button>
          </div>
          {r.proximos.length === 0 ? <p className="text-sm text-slate-400">{t("Nada pendiente con fecha.")}</p> : (
            <ul className="space-y-2">
              {r.proximos.map((p) => {
                const c = cuando(p.fecha);
                return (
                  <li key={`${p.origen}-${p.id}`} className="flex items-start gap-2.5">
                    <span className={`mt-0.5 h-7 w-7 shrink-0 rounded-lg flex items-center justify-center ${p.origen === "agenda" ? "bg-sky-50 text-sky-600" : p.tipo === "plazo_procesal" ? "bg-red-50 text-red-600" : "bg-slate-100 text-slate-500"}`}>
                      {p.origen === "agenda" ? <Calendar size={13} /> : p.tipo === "plazo_procesal" ? <Scale size={13} /> : <ClipboardList size={13} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-800 truncate">{p.titulo}</p>
                      <p className="text-xs"><span className="text-slate-500">{dmy(p.fecha)}</span> · <span className={`font-semibold ${c.cls}`}>{c.txt}</span></p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><Banknote size={15} className="text-emerald-600" />{t("Económico")}</h3>
            <button type="button" onClick={() => onIr("economico")} className="text-xs font-bold text-red-600 hover:underline">{t("Ver detalle")}</button>
          </div>
          {!eco ? <p className="text-sm text-slate-400">—</p> : (
            <>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-500">{t("Provisión recibida")}</dt><dd className="text-right font-semibold text-slate-800">{euros(eco.provision)}</dd>
                <dt className="text-slate-500">{t("Trabajo hecho")}</dt><dd className="text-right font-semibold text-slate-800">{euros(eco.trabajo)}</dd>
                <dt className="text-slate-500">{t("Gastos")}</dt><dd className="text-right font-semibold text-slate-800">{euros(eco.gastos)}</dd>
                <dt className="text-slate-500">{t("Facturado / cobrado")}</dt><dd className="text-right font-semibold text-slate-800">{euros(eco.facturado)} / {euros(eco.cobrado)}</dd>
              </dl>
              <div className={`mt-3 rounded-xl px-3 py-2 text-sm font-bold flex items-center justify-between ${eco.saldo < 0 ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
                <span>{eco.saldo < 0 ? t("Pendiente de cubrir") : t("Saldo a favor del cliente")}</span><span>{euros(Math.abs(eco.saldo))}</span>
              </div>
              {eco.sinFacturar > 0 && (
                <button type="button" onClick={() => onIr("economico")} className="mt-2 text-xs font-bold text-red-600 hover:underline">
                  {t("{importe} de trabajo sin facturar", { importe: euros(eco.sinFacturar) })}
                </button>
              )}
            </>
          )}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-bold text-slate-800 flex items-center gap-1.5"><ClipboardList size={15} className="text-fuchsia-600" />{t("Última actuación")}</h3>
            <button type="button" onClick={() => onIr("actuacion")} className="text-xs font-bold text-red-600 hover:underline">{t("Actuaciones")} ({r.tareas.actuaciones || 0})</button>
          </div>
          {r.ultimaActuacion ? (
            <>
              <p className="text-sm font-semibold text-slate-800">{r.ultimaActuacion.titulo}</p>
              <p className="text-xs text-slate-500">{dmy(r.ultimaActuacion.fecha)}{r.ultimaActuacion.created_by ? ` · ${r.ultimaActuacion.created_by}` : ""}</p>
            </>
          ) : <p className="text-sm text-slate-400">{t("Todavía no hay actuaciones.")}</p>}
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h3 className="text-sm font-bold text-slate-800 mb-3">{t("En el expediente")}</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {[
              { l: t("Tareas pendientes"), n: r.tareas.pendientes || 0, tab: "plazos", sub: "tareas" },
              { l: t("Notificaciones"), n: r.notificaciones.total || 0, tab: "notificaciones" },
              { l: t("Adjuntos"), n: r.adjuntos, tab: "documentos" },
              // Los de la bandeja enlazados al expediente y los guardados en «Correos adjuntos»
              { l: t("Correos"), n: (r.correos || 0) + (r.correosAdjuntos || 0), tab: r.correosAdjuntos ? "correos" : "comunicaciones", sub: r.correosAdjuntos ? undefined : "correo" },
              { l: t("Notas"), n: r.notas, tab: "comunicaciones", sub: "notas" },
              { l: t("Relacionados"), n: r.relacionados, tab: "relacionados" },
            ].map((x) => (
              <button key={x.l} type="button" onClick={() => onIr(x.tab, x.sub)} className="rounded-xl border border-slate-200 px-3 py-2 text-left hover:bg-slate-50">
                <p className="text-lg font-extrabold text-slate-800 leading-none">{x.n}</p>
                <p className="text-[11px] text-slate-500 mt-1">{x.l}</p>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
