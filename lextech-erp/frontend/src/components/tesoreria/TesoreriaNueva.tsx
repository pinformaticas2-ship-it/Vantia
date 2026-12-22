import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import { FileClock, Receipt, AlertTriangle, CheckCircle2, ChevronRight } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t, locale } from "../../lib/i18n";

// ── Tesorería reestructurada (21/12/2026) ────────────────────────────────────
// Cuatro cifras claras y lo pendiente de facturar. Las facturas vienen de Quipu
// (despachos conectados) o del propio Dominica; el estado de cobro es el real.

const eur = (n: any) => (Number(n) || 0).toLocaleString(locale(), { style: "currency", currency: "EUR" });
const hoy = () => new Date().toISOString().slice(0, 10);

interface FacturaLite { id: string; num?: string; contacto?: string; total: number; estado?: string; fecha?: string; vencimiento?: string; expedienteId?: string; clientId?: string }

export function usePorFacturar() {
  const { getToken } = useAuth();
  const [d, setD] = useState<{ filas: any[]; total: number } | null>(null);
  useEffect(() => { apiFetch("/api/facturacion/por-facturar", { getToken }).then((r) => r?.success && setD(r.data)).catch(() => {}); }, [getToken]);
  return d;
}

const vencida = (f: FacturaLite) => f.estado === "vencida" || (f.estado !== "cobrada" && !!f.vencimiento && String(f.vencimiento).slice(0, 10) < hoy());

function Cifra({ icono: Icono, titulo, valor, detalle, tono, onClick }: any) {
  const tonos: Record<string, string> = { ambar: "text-amber-600 bg-amber-50", azul: "text-sky-700 bg-sky-50", rojo: "text-rose-600 bg-rose-50", verde: "text-emerald-600 bg-emerald-50" };
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-slate-300">
      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tonos[tono]}`}><Icono size={18} /></span>
      <span className="min-w-0">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">{titulo}</span>
        <span className="block text-xl font-bold text-slate-800">{valor}</span>
        <span className="block truncate text-xs text-slate-500">{detalle}</span>
      </span>
    </button>
  );
}

export function TesoreriaResumen({ facturas, irA }: { facturas: FacturaLite[]; irA: (tab: string) => void }) {
  const pf = usePorFacturar();
  const navigate = useNavigate();
  const anio = String(new Date().getFullYear());
  const c = useMemo(() => {
    const noCobradas = facturas.filter((f) => f.estado !== "cobrada" && f.estado !== "anulada");
    const venc = noCobradas.filter(vencida);
    const cobradasAnio = facturas.filter((f) => f.estado === "cobrada" && String(f.fecha || "").startsWith(anio));
    const suma = (l: FacturaLite[]) => l.reduce((s, f) => s + Number(f.total || 0), 0);
    return { porCobrar: suma(noCobradas), nPorCobrar: noCobradas.length, vencido: suma(venc), venc, cobrado: suma(cobradasAnio), nCobradas: cobradasAnio.length };
  }, [facturas, anio]);

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Cifra icono={FileClock} tono="ambar" titulo={t("Por facturar")} valor={pf ? eur(pf.total) : "…"} detalle={pf ? t("{n} expedientes o clientes", { n: pf.filas.length }) : ""} onClick={() => irA("por_facturar")} />
        <Cifra icono={Receipt} tono="azul" titulo={t("Por cobrar")} valor={eur(c.porCobrar)} detalle={t("{n} facturas sin cobrar", { n: c.nPorCobrar })} onClick={() => irA("facturas")} />
        <Cifra icono={AlertTriangle} tono="rojo" titulo={t("Vencido")} valor={eur(c.vencido)} detalle={t("{n} facturas vencidas", { n: c.venc.length })} onClick={() => irA("facturas")} />
        <Cifra icono={CheckCircle2} tono="verde" titulo={t("Cobrado en {a}", { a: anio })} valor={eur(c.cobrado)} detalle={t("{n} facturas cobradas", { n: c.nCobradas })} onClick={() => irA("facturas")} />
      </div>
      {c.venc.length > 0 && (
        <section className="rounded-2xl border border-rose-100 bg-white">
          <h3 className="border-b border-rose-100 px-4 py-2.5 text-sm font-bold text-rose-700">{t("Facturas vencidas")}</h3>
          <ul className="divide-y divide-slate-50">
            {[...c.venc].sort((a, b) => String(a.vencimiento || "").localeCompare(String(b.vencimiento || ""))).slice(0, 8).map((f) => (
              <li key={f.id}>
                <button type="button" onClick={() => f.expedienteId ? navigate(`/dashboard/expedientes/${f.expedienteId}?tab=economico`) : irA("facturas")} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-slate-50">
                  <span className="w-24 shrink-0 text-xs text-slate-400">{f.vencimiento ? new Date(f.vencimiento).toLocaleDateString(locale()) : "—"}</span>
                  <span className="min-w-0 flex-1 truncate text-slate-700">{f.num} · {f.contacto}</span>
                  <span className="shrink-0 font-semibold text-rose-600">{eur(f.total)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function TesoreriaPorFacturar() {
  const pf = usePorFacturar();
  const navigate = useNavigate();
  if (!pf) return <p className="p-4 text-sm text-slate-400">{t("Cargando…")}</p>;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800">{t("Trabajo y honorarios sin facturar")}</h3>
          <p className="text-xs text-slate-500">{t("De cada expediente y de la cuenta general de cada cliente. Pulsa para verlo y facturarlo.")}</p>
        </div>
        <span className="text-lg font-bold text-amber-600">{eur(pf.total)}</span>
      </div>
      {pf.filas.length ? (
        <ul className="divide-y divide-slate-50">
          {pf.filas.map((x: any) => (
            <li key={x.tipo + x.id}>
              <button type="button" onClick={() => navigate(x.tipo === "cliente" ? `/dashboard/clientes/${x.id}?tab=economico` : `/dashboard/expedientes/${x.id}?tab=economico`)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-800">{x.tipo === "cliente" ? t("Cuenta del cliente") : `${x.ref} · ${x.descripcion || t("Sin descripción")}`}</span>
                  <span className="block truncate text-xs text-slate-500">{x.cliente || "—"}{x.estado && x.estado !== "abierto" ? ` · ${t(x.estado)}` : ""}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-amber-600">{eur(x.importe)}</span>
                <ChevronRight size={15} className="shrink-0 text-slate-300" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="p-4 text-sm text-slate-500">{t("No hay nada pendiente de facturar.")}</p>}
    </section>
  );
}
