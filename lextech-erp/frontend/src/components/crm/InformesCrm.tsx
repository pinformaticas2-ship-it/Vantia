import { useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Loader2 } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { locale, t } from "../../lib/i18n";

// Informes del CRM (16/12/2026): de dónde llegan los clientes potenciales,
// cuántos se ganan, por qué se pierden y cómo va cada persona.
// Backend: GET /api/crm/informes (controllers/crmController.ts → informesCrm).

interface Fila { entradas: number; ganadas: number; perdidas: number; valor_ganado: number; conversion: number | null }
interface Informe {
  dias: number;
  totales: Fila & { dias_hasta_ganar: number | null };
  origenes: (Fila & { origen: string })[];
  motivos: { motivo: string; n: number }[];
  personas: (Fila & { responsable_user_id: string | null; nombre: string | null; abiertas: number; vencidas: number })[];
  etapas: { id: string; nombre: string; abiertas: number; valor: number }[];
  mensual: { mes: string; entradas: number; ganadas: number }[];
}

const ORIGENES: Record<string, string> = {
  facebook: "Facebook", instagram: "Instagram", formulario: "Formulario", web: "Web", telefono: "Teléfono", correo: "Correo",
  whatsapp: "WhatsApp", recomendacion: "Recomendación", presencial: "Presencial", otro: "Otro",
};
const PERIODOS = [[30, "Últimos 30 días"], [90, "Últimos 90 días"], [180, "Últimos 6 meses"], [365, "Último año"]] as const;

const euros = (v: number) => Number(v || 0).toLocaleString(locale(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const pct = (v: number | null) => (v == null ? "—" : `${v} %`);

function Barra({ valor, max, tono = "bg-sky-500" }: { valor: number; max: number; tono?: string }) {
  return (
    <span className="block h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <span className={`block h-full rounded-full ${tono}`} style={{ width: `${max ? Math.max(2, (valor / max) * 100) : 0}%` }} />
    </span>
  );
}

function Tarjeta({ titulo, children, className = "" }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-4 ${className}`}>
      <h3 className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">{titulo}</h3>
      {children}
    </section>
  );
}

const Vacio = () => <p className="py-6 text-center text-xs text-slate-400">{t("Sin datos en este periodo")}</p>;

export default function InformesCrm({ embudos, embudoId, setEmbudoId }: {
  embudos: { id: string; nombre: string }[]; embudoId: string; setEmbudoId: (id: string) => void;
}) {
  const { getToken } = useAuth();
  const [dias, setDias] = useState(90);
  const [datos, setDatos] = useState<Informe | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    setDatos(null); setError("");
    apiFetch(`/api/crm/informes?dias=${dias}${embudoId ? `&embudo=${embudoId}` : ""}`, { getToken })
      .then((r) => { if (!vivo) return; if (r?.success === false || !r?.data) setError(r?.error || t("No se pudieron cargar los informes")); else setDatos(r.data); })
      .catch(() => vivo && setError(t("No se pudieron cargar los informes")));
    return () => { vivo = false; };
  }, [getToken, dias, embudoId]);

  const sel = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-800 outline-none focus:border-red-300";
  const nombreMes = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString(locale(), { month: "short" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select id="crm-inf-embudo" value={embudoId} onChange={(e) => setEmbudoId(e.target.value)} className={`${sel} min-w-[200px]`} aria-label={t("Embudo")}>
          {embudos.map((e) => <option key={e.id} value={e.id}>{t(e.nombre)}</option>)}
        </select>
        <select id="crm-inf-periodo" value={dias} onChange={(e) => setDias(Number(e.target.value))} className={sel} aria-label={t("Periodo")}>
          {PERIODOS.map(([d, l]) => <option key={d} value={d}>{t(l)}</option>)}
        </select>
      </div>

      {error ? <p className="peligro rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</p>
        : !datos ? <div className="flex items-center gap-2 py-16 text-sm text-slate-500"><Loader2 size={16} className="animate-spin" />{" "}{t("Cargando…")}</div>
        : (
          <>
            {/* Se reparten cada fila entera: sin huecos al final a ningún ancho. */}
            <div className="flex flex-wrap gap-3">
              {[
                [t("Nuevas"), String(datos.totales.entradas), t("oportunidades nuevas")],
                [t("Ganadas"), String(datos.totales.ganadas), euros(datos.totales.valor_ganado)],
                [t("Perdidas o abandonadas"), String(datos.totales.perdidas), ""],
                [t("Conversión"), pct(datos.totales.conversion), t("de las cerradas en el periodo")],
                [t("Tiempo hasta ganar"), datos.totales.dias_hasta_ganar == null ? "—" : t("{n} días", { n: datos.totales.dias_hasta_ganar }), t("de media")],
              ].map(([l, v, pie]) => (
                <div key={l} className="min-w-0 flex-1 basis-[9.5rem] rounded-2xl border border-slate-200 bg-white p-3.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{l}</p>
                  <p className="mt-1 text-xl font-extrabold tabular-nums text-slate-900">{v}</p>
                  {pie && <p className="text-[11px] text-slate-500">{pie}</p>}
                </div>
              ))}
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              <Tarjeta titulo={t("Por fuente")}>
                {!datos.origenes.length ? <Vacio /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] text-sm">
                      <thead><tr className="text-left text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="pb-2">{t("Fuente")}</th><th className="pb-2 text-right">{t("Nuevas")}</th><th className="pb-2 text-right">{t("Ganadas")}</th>
                        <th className="pb-2 text-right">{t("Conversión")}</th><th className="pb-2 text-right">{t("Valor ganado")}</th>
                      </tr></thead>
                      <tbody>
                        {datos.origenes.map((o) => {
                          const max = Math.max(...datos.origenes.map((x) => x.entradas));
                          return (
                            <tr key={o.origen} className="border-t border-slate-100">
                              <td className="py-2 pr-3"><span className="block font-semibold text-slate-700">{t(ORIGENES[o.origen] || o.origen)}</span><Barra valor={o.entradas} max={max} /></td>
                              <td className="py-2 text-right tabular-nums">{o.entradas}</td>
                              <td className="py-2 text-right tabular-nums">{o.ganadas}</td>
                              <td className="py-2 text-right tabular-nums">{pct(o.conversion)}</td>
                              <td className="py-2 text-right tabular-nums">{euros(o.valor_ganado)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </Tarjeta>

              <Tarjeta titulo={t("Por qué se pierden")}>
                {!datos.motivos.length ? <Vacio /> : (
                  <ul className="space-y-2.5">
                    {datos.motivos.map((m) => (
                      <li key={m.motivo}>
                        <span className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate text-slate-700" title={m.motivo}>{m.motivo === "—" ? t("Sin motivo") : m.motivo}</span><b className="tabular-nums text-slate-800">{m.n}</b></span>
                        <Barra valor={m.n} max={datos.motivos[0].n} tono="bg-rose-400" />
                      </li>
                    ))}
                  </ul>
                )}
              </Tarjeta>

              <Tarjeta titulo={t("Por persona")}>
                {!datos.personas.length ? <Vacio /> : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[460px] text-sm">
                      <thead><tr className="text-left text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        <th className="pb-2">{t("Propietario")}</th><th className="pb-2 text-right">{t("Abiertas")}</th><th className="pb-2 text-right">{t("Vencidas")}</th>
                        <th className="pb-2 text-right">{t("Ganadas")}</th><th className="pb-2 text-right">{t("Conversión")}</th><th className="pb-2 text-right">{t("Valor ganado")}</th>
                      </tr></thead>
                      <tbody>
                        {datos.personas.map((p) => (
                          <tr key={p.responsable_user_id || "-"} className="border-t border-slate-100">
                            <td className="py-2 pr-3 font-semibold text-slate-700">{p.nombre || t("Sin asignar")}</td>
                            <td className="py-2 text-right tabular-nums">{p.abiertas}</td>
                            <td className={`py-2 text-right tabular-nums ${p.vencidas ? "peligro font-bold text-rose-600" : ""}`}>{p.vencidas}</td>
                            <td className="py-2 text-right tabular-nums">{p.ganadas}</td>
                            <td className="py-2 text-right tabular-nums">{pct(p.conversion)}</td>
                            <td className="py-2 text-right tabular-nums">{euros(p.valor_ganado)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Tarjeta>

              <Tarjeta titulo={t("Abiertas por etapa (hoy)")}>
                {!datos.etapas.some((e) => e.abiertas) ? <Vacio /> : (
                  <ul className="space-y-2.5">
                    {datos.etapas.map((e) => (
                      <li key={e.id}>
                        <span className="flex justify-between gap-3 text-sm">
                          <span className="min-w-0 truncate text-slate-700">{t(e.nombre)}</span>
                          <span className="shrink-0 tabular-nums text-slate-500"><b className="text-slate-800">{e.abiertas}</b> · {euros(e.valor)}</span>
                        </span>
                        <Barra valor={e.abiertas} max={Math.max(...datos.etapas.map((x) => x.abiertas))} tono="bg-indigo-400" />
                      </li>
                    ))}
                  </ul>
                )}
              </Tarjeta>
            </div>

            <Tarjeta titulo={t("Últimos 6 meses")}>
              <div className="grid grid-cols-6 items-end gap-2">
                {datos.mensual.map((m) => {
                  const max = Math.max(1, ...datos.mensual.map((x) => x.entradas));
                  return (
                    <div key={m.mes} className="flex flex-col items-center gap-1" title={t("{e} nuevas · {g} ganadas", { e: m.entradas, g: m.ganadas })}>
                      <div className="flex h-28 w-full items-end justify-center gap-1">
                        <span className="w-1/3 max-w-[22px] rounded-t bg-sky-400" style={{ height: `${(m.entradas / max) * 100}%` }} />
                        <span className="w-1/3 max-w-[22px] rounded-t bg-emerald-500" style={{ height: `${(m.ganadas / max) * 100}%` }} />
                      </div>
                      <span className="text-[11px] tabular-nums text-slate-600">{m.entradas} / {m.ganadas}</span>
                      <span className="text-[11px] font-semibold capitalize text-slate-500">{nombreMes(m.mes)}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-3 flex flex-wrap gap-4 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-sky-400" />{t("Nuevas")}</span>
                <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-500" />{t("Ganadas")}</span>
              </p>
            </Tarjeta>
          </>
        )}
    </div>
  );
}
