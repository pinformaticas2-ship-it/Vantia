import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  Banknote, CalendarClock, CheckSquare, ClipboardList, FileSignature, FileText, Gavel, Loader2, Mail, Search, StickyNote,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { locale, t } from "../../lib/i18n";

// ── Cronología única del expediente (15/12/2026) ────────────────────────────
// Actuaciones, tareas, notificaciones, citas, correos, documentos, apuntes,
// notas y firmas en una sola línea de tiempo, con filtros y buscador. Cada
// fila lleva a su apartado. El «Registro de cambios» sigue aparte: es la
// auditoría de quién tocó qué.

type Parte = string | { t: string; v?: Record<string, string> };
type Item = { tipo: string; id: string; fecha: string; titulo: string; partes: Parte[]; autor: string | null; tab: string; sub?: string | null };
// Categorías de los apuntes (las frases fijas del servidor llegan como clave)
const APUNTE: Record<string, string> = { "apunte.provision": "Provisión de fondos", "apunte.honorario": "Honorarios", "apunte.gasto": "Gasto / suplido", "apunte.otro": "Otro" };
const textoParte = (p: Parte) => (typeof p === "string" ? t(p) : APUNTE[p.t] ? t(APUNTE[p.t]) : t(p.t, p.v));

const TIPOS: { k: string; l: string; icon: any; color: string }[] = [
  { k: "actuacion", l: "Actuaciones", icon: ClipboardList, color: "bg-violet-100 text-violet-700" },
  { k: "notificacion", l: "Notificaciones", icon: Gavel, color: "bg-amber-100 text-amber-700" },
  { k: "tarea", l: "Tareas", icon: CheckSquare, color: "bg-sky-100 text-sky-700" },
  { k: "cita", l: "Citas", icon: CalendarClock, color: "bg-indigo-100 text-indigo-700" },
  { k: "correo", l: "Correos", icon: Mail, color: "bg-rose-100 text-rose-700" },
  { k: "documento", l: "Documentos", icon: FileText, color: "bg-slate-200 text-slate-700" },
  { k: "apunte", l: "Apuntes", icon: Banknote, color: "bg-emerald-100 text-emerald-700" },
  { k: "nota", l: "Notas", icon: StickyNote, color: "bg-yellow-100 text-yellow-800" },
  { k: "firma", l: "Firmas", icon: FileSignature, color: "bg-fuchsia-100 text-fuchsia-700" },
];
const CONF = Object.fromEntries(TIPOS.map((x) => [x.k, x]));
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export default function CronologiaExpediente({ expedienteId, onIr }: { expedienteId: string; onIr: (tab: string, sub?: string) => void }) {
  const { getToken } = useAuth();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [activos, setActivos] = useState<Set<string>>(() => new Set(TIPOS.map((x) => x.k)));
  const [buscar, setBuscar] = useState("");

  useEffect(() => {
    let vivo = true;
    apiFetch(`/api/expedientes/${expedienteId}/cronologia`, { getToken })
      .then((r) => { if (vivo) setItems(r?.data || []); })
      .catch((e) => { if (vivo) { setError(e?.message || t("No se pudo cargar la cronología.")); setItems([]); } });
    return () => { vivo = false; };
  }, [expedienteId, getToken]);

  const cuenta = useMemo(() => {
    const m: Record<string, number> = {};
    for (const x of items || []) m[x.tipo] = (m[x.tipo] || 0) + 1;
    return m;
  }, [items]);

  const visibles = useMemo(() => {
    const q = norm(buscar.trim());
    return (items || []).filter((x) => activos.has(x.tipo) && (!q || norm(`${x.titulo} ${x.partes.map(textoParte).join(" ")} ${x.autor || ""}`).includes(q)));
  }, [items, activos, buscar]);

  // Agrupadas por mes
  const grupos = useMemo(() => {
    const out: { clave: string; titulo: string; items: Item[] }[] = [];
    const ahora = Date.now();
    for (const x of visibles) {
      const d = new Date(x.fecha);
      const futuro = d.getTime() > ahora;
      const clave = futuro ? "futuro" : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      let g = out.find((y) => y.clave === clave);
      if (!g) {
        const tit = futuro ? t("Próximamente") : d.toLocaleDateString(locale(), { month: "long", year: "numeric" });
        g = { clave, titulo: tit.charAt(0).toUpperCase() + tit.slice(1), items: [] };
        out.push(g);
      }
      g.items.push(x);
    }
    return out;
  }, [visibles]);

  const alternar = (k: string) => setActivos((s) => {
    const n = new Set(s);
    if (n.has(k)) n.delete(k); else n.add(k);
    return n.size ? n : new Set(TIPOS.map((x) => x.k));
  });
  const solo = (k: string) => setActivos(new Set([k]));

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-64">
            <h3 className="text-sm font-bold text-slate-800">{t("Cronología del expediente")}</h3>
            <p className="text-xs text-slate-500">{t("Todo lo que ha pasado, por fecha. Pulsa una fila para ir a su apartado; doble clic en un filtro para ver solo ese tipo.")}</p>
          </div>
          <label className="relative block w-full sm:w-64">
            <Search size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder={t("Buscar en la cronología…")} aria-label={t("Buscar en la cronología…")}
              className="w-full rounded-xl border border-slate-200 py-2 pl-8 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-red-400" />
          </label>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {TIPOS.filter((x) => cuenta[x.k]).map((x) => {
            const on = activos.has(x.k);
            const Icon = x.icon;
            return (
              <button key={x.k} type="button" onClick={() => alternar(x.k)} onDoubleClick={() => solo(x.k)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${on ? "border-slate-300 bg-white text-slate-700" : "border-slate-200 bg-slate-50 text-slate-400 line-through"}`}>
                <Icon size={12} />{t(x.l)}<span className="rounded-full bg-slate-100 px-1.5 text-[10px] font-bold text-slate-600">{cuenta[x.k]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {items === null ? (
        <div className="flex justify-center py-12"><Loader2 size={18} className="animate-spin text-slate-300" /></div>
      ) : error ? (
        <p className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
      ) : !visibles.length ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-12 text-center text-sm text-slate-400">
          {items.length ? t("Nada coincide con el filtro.") : t("Todavía no hay nada en este expediente.")}
        </div>
      ) : (
        <div className="space-y-5">
          {grupos.map((g) => (
            <section key={g.clave}>
              <h4 className="mb-2 text-[11px] font-extrabold uppercase tracking-widest text-slate-400">{g.titulo} · {g.items.length}</h4>
              <ol className="relative space-y-1.5 border-l-2 border-slate-100 pl-4">
                {g.items.map((x) => {
                  const c = CONF[x.tipo] || CONF.documento;
                  const Icon = c.icon;
                  const d = new Date(x.fecha);
                  return (
                    <li key={`${x.tipo}-${x.id}`} className="relative">
                      <span className={`absolute -left-[27px] top-2.5 flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-[#f4f6f8] ${c.color}`}><Icon size={11} /></span>
                      <button type="button" onClick={() => onIr(x.tab, x.sub || undefined)}
                        className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left hover:border-slate-300 hover:bg-slate-50">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{t(x.titulo)}</span>
                          <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-slate-400">
                            {d.toLocaleDateString(locale(), { day: "2-digit", month: "2-digit", year: "numeric" })}
                          </span>
                        </div>
                        {(x.partes.length > 0 || x.autor) && (
                          <p className="mt-0.5 truncate text-xs text-slate-500">
                            <span className={`mr-1.5 rounded px-1.5 py-px text-[10px] font-bold ${c.color}`}>{t(c.l)}</span>
                            {[...x.partes.map(textoParte), x.autor ? t(x.autor) : null].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
