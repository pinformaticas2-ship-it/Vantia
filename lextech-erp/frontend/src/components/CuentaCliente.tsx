import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, Wallet, Pencil, X, Check } from "lucide-react";
import { apiFetch } from "../lib/api";
import { aviso, confirmar } from "../lib/avisos";
import { t, locale } from "../lib/i18n";

// ── Cuenta del cliente (21/12/2026) ──────────────────────────────────────────
// La cuenta general del cliente (lo que no es de un expediente concreto) y la
// de cada uno de sus expedientes, con el total de las dos: lo que debe o tiene
// a favor en conjunto, sin contar nada dos veces.

const eur = (n: any) => (Number(n) || 0).toLocaleString(locale(), { style: "currency", currency: "EUR" });
const CATS: Record<string, string> = { honorario: "Honorarios", gasto: "Gasto / suplido", provision: "Provisión de fondos", otro: "Otro" };
const VACIO = { concepto: "", categoria: "honorario", tipo: "cargo", importe: "", fecha: new Date().toISOString().slice(0, 10), notas: "" };

function Cifra({ saldo, sinFacturar }: { saldo: number; sinFacturar: number }) {
  return (
    <span className="text-right text-xs leading-tight">
      <span className={`block font-bold whitespace-nowrap ${saldo < -0.005 ? "text-rose-600" : saldo > 0.005 ? "text-emerald-600" : "text-slate-500"}`}>
        {saldo < -0.005 ? t("Debe {n}", { n: eur(-saldo) }) : saldo > 0.005 ? t("A favor {n}", { n: eur(saldo) }) : t("Al día")}
      </span>
      {sinFacturar > 0.005 && <span className="block text-amber-600 whitespace-nowrap">{t("{n} sin facturar", { n: eur(sinFacturar) })}</span>}
    </span>
  );
}

export default function CuentaCliente({ clienteId }: { clienteId: string }) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [d, setD] = useState<any>(null);
  const [form, setForm] = useState<any>(null); // null = cerrado; { ...apunte } = editando/creando
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/entities/${clienteId}/cuenta`, { getToken }).catch(() => null);
    if (r?.success) setD(r.data);
  }, [clienteId, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const guardar = async () => {
    if (!form?.concepto?.trim()) { aviso.error(t("El concepto es obligatorio.")); return; }
    setGuardando(true);
    const r = await apiFetch(form.id ? `/api/entities/${clienteId}/apuntes/${form.id}` : `/api/entities/${clienteId}/apuntes`, {
      method: form.id ? "PUT" : "POST", getToken, body: JSON.stringify(form),
    }).catch((e) => ({ success: false, error: e?.message }));
    setGuardando(false);
    if (r?.success === false) { aviso.error(r.error || t("No se pudo guardar.")); return; }
    setForm(null); void cargar();
  };
  const borrar = async (a: any) => {
    if (!(await confirmar({ titulo: t("¿Eliminar el apunte «{c}»?", { c: a.concepto }), confirmar: t("Eliminar"), peligro: true }))) return;
    const r = await apiFetch(`/api/entities/${clienteId}/apuntes/${a.id}`, { method: "DELETE", getToken }).catch((e) => ({ success: false, error: e?.message }));
    if (r?.success === false) { aviso.error(r.error || t("No se pudo eliminar.")); return; }
    void cargar();
  };

  if (!d) return null;
  const general = { saldo: Number(d.cuenta?.saldo || 0), sinFacturar: Number(d.cuenta?.sinFacturar || 0) };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <Wallet size={16} className="text-slate-400" />
          <div>
            <h3 className="text-sm font-bold text-slate-800">{t("Cuenta del cliente")}</h3>
            <p className="text-xs text-slate-500">{t("La general y la de cada expediente, en conjunto.")}</p>
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 px-4 py-2">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{t("Total")}</p>
          <Cifra saldo={Number(d.total?.saldo || 0)} sinFacturar={Number(d.total?.sin_facturar || 0)} />
        </div>
      </div>

      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
        <li className="flex items-center gap-3 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm font-semibold text-slate-800">{t("Cuenta general")}<span className="ml-2 text-xs font-normal text-slate-400">{t("sin expediente")}</span></span>
          <Cifra saldo={general.saldo} sinFacturar={general.sinFacturar} />
        </li>
        {(d.expedientes || []).map((e: any) => (
          <li key={e.id}>
            <button type="button" onClick={() => navigate(`/dashboard/expedientes/${e.id}?tab=economico`)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50">
              <span className="min-w-0 flex-1 truncate text-sm text-slate-700">{e.ref} · {e.descripcion || t("Sin descripción")}</span>
              <Cifra saldo={Number(e.saldo)} sinFacturar={Number(e.sin_facturar)} />
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-5 flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("Apuntes de la cuenta general")}</h4>
        {!form && <button type="button" onClick={() => setForm({ ...VACIO })} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"><Plus size={13} />{t("Añadir apunte")}</button>}
      </div>

      {form && (
        <div className="mt-2 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-6">
          <input className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm sm:col-span-2" placeholder={t("Concepto")} value={form.concepto} onChange={(e) => setForm({ ...form, concepto: e.target.value })} />
          <select className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })}>
            {Object.entries(CATS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select>
          {form.categoria === "otro" ? (
            <select className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
              <option value="cargo">{t("Cargo")}</option><option value="abono">{t("Abono")}</option>
            </select>
          ) : <span />}
          <input className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" inputMode="decimal" placeholder={t("Importe")} value={form.importe} onChange={(e) => setForm({ ...form, importe: e.target.value })} />
          <input type="date" className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm" value={String(form.fecha || "").slice(0, 10)} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
          <div className="flex justify-end gap-2 sm:col-span-6">
            <button type="button" onClick={() => setForm(null)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600"><X size={13} />{t("Cancelar")}</button>
            <button type="button" disabled={guardando} onClick={() => void guardar()} className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"><Check size={13} />{t("Guardar")}</button>
          </div>
        </div>
      )}

      {(d.apuntes || []).length ? (
        <ul className="mt-2 divide-y divide-slate-100">
          {d.apuntes.map((a: any) => (
            <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
              <span className="w-24 shrink-0 text-xs text-slate-400">{new Date(a.fecha).toLocaleDateString(locale())}</span>
              <span className="min-w-0 flex-1 truncate text-slate-700">{a.concepto}<span className="ml-2 text-xs text-slate-400">{t(CATS[a.categoria] || a.categoria)}</span></span>
              <span className={`shrink-0 font-semibold ${a.tipo === "abono" ? "text-emerald-600" : "text-slate-800"}`}>{a.tipo === "abono" ? "+" : "−"}{eur(a.importe)}</span>
              <button type="button" title={t("Editar")} onClick={() => setForm({ ...a, importe: String(a.importe), fecha: String(a.fecha).slice(0, 10) })} className="rounded p-1 text-slate-400 hover:text-slate-700"><Pencil size={13} /></button>
              <button type="button" title={t("Eliminar")} onClick={() => void borrar(a)} className="rounded p-1 text-slate-400 hover:text-rose-600"><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
      ) : !form && <p className="mt-2 text-xs text-slate-400">{t("No hay apuntes en la cuenta general.")}</p>}
    </section>
  );
}

/** En el económico de un expediente: la cuenta general de su cliente, si tiene algo. */
export function AvisoCuentaGeneral({ clienteId }: { clienteId?: string | null }) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [c, setC] = useState<any>(null);
  useEffect(() => {
    if (!clienteId) return;
    apiFetch(`/api/entities/${clienteId}/cuenta`, { getToken }).then((r) => r?.success && setC(r.data)).catch(() => {});
  }, [clienteId, getToken]);
  const saldo = Number(c?.cuenta?.saldo || 0), sf = Number(c?.cuenta?.sinFacturar || 0);
  if (!c || (Math.abs(saldo) < 0.005 && sf < 0.005)) return null;
  return (
    <button type="button" onClick={() => navigate(`/dashboard/clientes/${clienteId}?tab=economico`)}
      className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left hover:bg-amber-100">
      <Wallet size={16} className="shrink-0 text-amber-600" />
      <span className="min-w-0 flex-1 text-sm text-amber-900">
        <b>{t("Cuenta general del cliente")}</b>
        <span className="block text-xs text-amber-800">{t("Además de este expediente. Total del cliente: {n}", { n: Number(c.total?.saldo || 0) < 0 ? t("debe {x}", { x: eur(-c.total.saldo) }) : eur(c.total?.saldo || 0) })}</span>
      </span>
      <Cifra saldo={saldo} sinFacturar={sf} />
    </button>
  );
}
