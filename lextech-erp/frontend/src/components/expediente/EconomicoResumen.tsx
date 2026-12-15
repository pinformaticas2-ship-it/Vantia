import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { AlertTriangle, Banknote, Clock, FileText, Loader2, Receipt, Wallet, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";
import { euros } from "./ResumenExpediente";

// ── Económico del expediente: resumen y «Facturar lo pendiente» (01/12/2026) ──
// Provisión de fondos recibida, gastos/suplidos, trabajo hecho (actuaciones
// con importe + apuntes de honorarios), facturado y cobrado, y el saldo. Si lo
// hecho supera lo recibido, aviso. Las actuaciones y honorarios sin facturar
// se pasan a una factura nueva ya rellena; al guardarla quedan marcados.

interface Pendiente { origen: "actuacion" | "apunte"; id: string; concepto: string; importe: number; horas: number | null; fecha: string }

export default function EconomicoResumen({ expediente, recarga }: { expediente: any; recarga: number }) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [d, setD] = useState<any>(null);
  const [facturar, setFacturar] = useState(false);
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/expedientes/${expediente.id}/economico`, { getToken }).catch(() => null);
    setD(r?.data || null);
  }, [expediente.id, getToken]);
  useEffect(() => { void cargar(); }, [cargar, recarga]);

  if (!d) return <div className="rounded-2xl border border-slate-200 bg-white p-6 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-300" /></div>;

  const pendientes: Pendiente[] = d.pendientes || [];
  const abrirFacturar = () => {
    setMarcados(Object.fromEntries(pendientes.map((p) => [p.id, true])));
    setFacturar(true);
  };
  const elegidos = pendientes.filter((p) => marcados[p.id]);
  const total = elegidos.reduce((s, p) => s + Number(p.importe || 0), 0);

  const irAFactura = () => {
    const ref = `${expediente.anio}/${expediente.num_exp}`;
    const lineas = elegidos.map((p) => `- ${p.concepto}${p.horas ? ` (${String(p.horas).replace(".", ",")} h)` : ""}: ${euros(p.importe)}`).join("\n");
    navigate("/dashboard/facturacion/facturas/nueva", {
      state: {
        prefill: {
          clientId: expediente.cliente_id || "",
          contacto: expediente.cliente_nombre || "",
          expedienteId: expediente.id,
          concepto: t("Honorarios expediente {ref}", { ref }) + (expediente.descripcion ? ` — ${expediente.descripcion}` : ""),
          notasExtra: lineas,
          baseUnitaria: String(Math.round(total * 100) / 100),
          cantidad: "1",
          total: String(Math.round(total * 1.21 * 100) / 100),
          vincular: { tareas: elegidos.filter((p) => p.origen === "actuacion").map((p) => p.id), apuntes: elegidos.filter((p) => p.origen === "apunte").map((p) => p.id) },
          volverA: `/dashboard/expedientes/${expediente.id}?tab=economico`,
        },
      },
    });
  };

  const tarjetas = [
    { l: t("Provisión recibida"), v: d.provision, icon: Wallet, cls: "text-emerald-600" },
    { l: t("Trabajo hecho"), v: d.trabajo, icon: Clock, cls: "text-slate-800", sub: d.actuaciones?.horas ? t("{h} h en actuaciones", { h: String(d.actuaciones.horas).replace(".", ",") }) : null },
    { l: t("Gastos y suplidos"), v: d.gastos, icon: Receipt, cls: "text-slate-800" },
    { l: t("Facturado"), v: d.facturado, icon: FileText, cls: "text-slate-800", sub: t("{c} cobrado", { c: euros(d.cobrado) }) },
  ];

  return (
    <div className="space-y-3">
      {d.superaProvision && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{t("El trabajo y los gastos superan lo recibido en {importe}", { importe: euros(-d.saldo) })}</p>
            <p className="text-xs mt-0.5">{t("Pide una provisión de fondos o factura lo pendiente antes de seguir.")}</p>
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {tarjetas.map((c) => (
          <div key={c.l} className="rounded-2xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"><c.icon size={12} />{c.l}</p>
            <p className={`mt-1 text-xl font-bold whitespace-nowrap tabular-nums ${c.cls}`}>{euros(c.v)}</p>
            {c.sub && <p className="text-xs text-slate-500 mt-0.5">{c.sub}</p>}
          </div>
        ))}
      </div>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className={`flex-1 flex items-center gap-2 text-sm font-bold ${d.saldo < 0 ? "text-red-700" : "text-emerald-700"}`}>
          <Banknote size={16} />
          {d.saldo < 0 ? t("Pendiente de cubrir: {importe}", { importe: euros(-d.saldo) }) : t("Saldo a favor del cliente: {importe}", { importe: euros(d.saldo) })}
          <span className="text-xs font-normal text-slate-500">({t("recibido − gastos − trabajo o facturado")})</span>
        </div>
        <button type="button" onClick={abrirFacturar} disabled={!pendientes.length}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:bg-slate-200 disabled:text-slate-500">
          <FileText size={14} />{pendientes.length ? t("Facturar lo pendiente ({importe})", { importe: euros(d.sinFacturar) }) : t("Nada pendiente de facturar")}
        </button>
      </div>

      {facturar && createPortal(
        <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/50 p-3" onClick={() => setFacturar(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="facturar-titulo" className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <h2 id="facturar-titulo" className="text-base font-bold text-slate-900">{t("Facturar lo pendiente")}</h2>
              <button type="button" onClick={() => setFacturar(false)} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
            </div>
            <div className="flex-1 overflow-auto p-5 space-y-2">
              {!expediente.cliente_id && <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">{t("El expediente no tiene cliente: elígelo en la factura.")}</p>}
              {pendientes.map((p) => (
                <label key={p.id} className="flex items-start gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <input type="checkbox" checked={Boolean(marcados[p.id])} onChange={(e) => setMarcados((m) => ({ ...m, [p.id]: e.target.checked }))} className="mt-0.5 accent-red-600" />
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-slate-800 truncate">{p.concepto}</span>
                    <span className="text-xs text-slate-500">{p.origen === "actuacion" ? t("Actuación") : t("Honorarios")} · {String(p.fecha).slice(0, 10).split("-").reverse().join("/")}{p.horas ? ` · ${String(p.horas).replace(".", ",")} h` : ""}</span>
                  </span>
                  <span className="font-bold text-slate-800">{euros(p.importe)}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
              <span className="text-sm text-slate-600">{t("Base:")} <strong>{euros(total)}</strong></span>
              <button type="button" disabled={!elegidos.length} onClick={irAFactura} className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">{t("Preparar la factura")}</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
