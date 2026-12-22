import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { CreditCard, Plus, Pencil, Trash2, ChevronLeft, ChevronRight, Receipt, Briefcase, Building2, FileWarning, X, Check, Loader2 } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t, locale } from "../../lib/i18n";
import type { OpcionExpediente } from "./FacturasSimple";

// ── Tarjetas del despacho (21/12/2026) ───────────────────────────────────────
// Las tarjetas con las que paga el despacho y lo que se carga en ellas cada mes.
// Cada cargo es del despacho o de un cliente: si es de un cliente, va a la
// cuenta de su expediente como gasto/suplido para cobrárselo después.
// Del número de la tarjeta solo se guardan los 4 últimos dígitos.

const eur = (n: any) => (Number(n) || 0).toLocaleString(locale(), { style: "currency", currency: "EUR" });
const hoyISO = () => new Date().toISOString().slice(0, 10);
const mesActual = () => hoyISO().slice(0, 7);
const moverMes = (m: string, d: number) => { const [y, mm] = m.split("-").map(Number); const f = new Date(y, mm - 1 + d, 1); return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, "0")}`; };
const nombreMes = (m: string) => { const [y, mm] = m.split("-").map(Number); const s = new Date(y, mm - 1, 1).toLocaleDateString(locale(), { month: "long", year: "numeric" }); return s.charAt(0).toUpperCase() + s.slice(1); };
const fmtFecha = (f: string) => { const [y, m, d] = String(f).slice(0, 10).split("-"); return `${d}/${m}/${y}`; };

interface Tarjeta { id: string; nombre: string; banco?: string; ultimos4?: string; titular?: string; tipo: "credito" | "debito"; limite?: number | null; dia_cargo?: number | null; activa: boolean; notas?: string; gastado_mes: number; sin_justificante: number; updated_at: string }
interface Cargo { id: string; tarjeta_id: string; fecha: string; concepto: string; importe: number; categoria: "despacho" | "expediente"; expediente_id?: string | null; expediente_ref?: string; expediente_desc?: string; apunte_factura_id?: string | null; justificante: boolean; notas?: string; updated_at: string }

const inp = "w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-slate-400";
const lbl = "mb-1 block text-xs font-medium text-slate-500";

export function TarjetasDespacho({ expedientes }: { expedientes: OpcionExpediente[] }) {
  const { getToken } = useAuth();
  const [mes, setMes] = useState(mesActual());
  const [datos, setDatos] = useState<{ tarjetas: Tarjeta[]; cargos: Cargo[]; resumen: any } | null>(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<string>("");          // id de tarjeta o ""
  const [editTarjeta, setEditTarjeta] = useState<Partial<Tarjeta> | null>(null);
  const [editCargo, setEditCargo] = useState<Partial<Cargo> | null>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch(`/api/facturacion/tarjetas?mes=${mes}`, { getToken }).catch(() => null);
    if (r?.success) { setDatos(r); setError(""); } else setError(r?.error || t("No se pudieron cargar las tarjetas."));
  }, [mes, getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const tarjetas = datos?.tarjetas ?? [];
  const activas = tarjetas.filter((x) => x.activa);
  const cargos = useMemo(() => (datos?.cargos ?? []).filter((c) => !filtro || c.tarjeta_id === filtro), [datos, filtro]);
  const porId = useMemo(() => Object.fromEntries(tarjetas.map((x) => [x.id, x])), [tarjetas]);

  const borrarCargo = async (c: Cargo) => {
    if (!(await confirmar({ titulo: t("¿Borrar «{c}»?", { c: c.concepto }), mensaje: t("Si estaba en la cuenta de un expediente, se quita también de allí."), peligro: true }))) return;
    const r = await apiFetch(`/api/facturacion/tarjetas/cargos/${c.id}`, { getToken, method: "DELETE" }).catch(() => null);
    if (!r?.success) { setError(r?.error || t("No se pudo borrar el cargo.")); return; }
    void cargar();
  };
  const marcarTicket = async (c: Cargo) => {
    const r = await apiFetch(`/api/facturacion/tarjetas/cargos/${c.id}`, { getToken, method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...c, justificante: !c.justificante, expectedUpdatedAt: c.updated_at }) }).catch(() => null);
    if (!r?.success) { setError(r?.error || t("No se pudo guardar el cargo.")); }
    void cargar();
  };

  if (!datos && !error) return <div className="flex items-center gap-2 px-1 py-8 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />{t("Cargando tarjetas…")}</div>;

  return (
    <div className="space-y-5">
      {error && <div className="peligro rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div>}

      {/* Mes y acciones */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white">
          <button type="button" onClick={() => setMes(moverMes(mes, -1))} className="px-2 py-2 text-slate-500 hover:text-slate-800" aria-label={t("Mes anterior")}><ChevronLeft size={16} /></button>
          <span className="min-w-[150px] text-center text-sm font-medium text-slate-800">{nombreMes(mes)}</span>
          <button type="button" onClick={() => setMes(moverMes(mes, 1))} className="px-2 py-2 text-slate-500 hover:text-slate-800" aria-label={t("Mes siguiente")}><ChevronRight size={16} /></button>
        </div>
        {mes !== mesActual() && <button type="button" onClick={() => setMes(mesActual())} className="text-xs font-medium text-slate-500 hover:text-slate-800">{t("Ir al mes actual")}</button>}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={() => setEditTarjeta({ tipo: "credito", activa: true })} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><CreditCard size={15} />{t("Añadir tarjeta")}</button>
          <button type="button" disabled={!activas.length} onClick={() => setEditCargo({ tarjeta_id: filtro || activas[0]?.id, fecha: hoyISO(), categoria: "despacho", justificante: false })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"><Plus size={15} />{t("Apuntar gasto")}</button>
        </div>
      </div>

      {tarjetas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <CreditCard size={26} className="mx-auto text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-800">{t("Aún no hay tarjetas")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{t("Añade las tarjetas del despacho para apuntar lo que se paga con ellas y pasar a cada cliente los gastos que son suyos.")}</p>
          <button type="button" onClick={() => setEditTarjeta({ tipo: "credito", activa: true })} className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700"><Plus size={15} />{t("Añadir tarjeta")}</button>
        </div>
      ) : (
        <>
          {/* Cifras del mes */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              { i: Receipt, ti: t("Gastado en el mes"), v: eur(datos!.resumen.total), d: t("{n} cargos", { n: datos!.cargos.length }) },
              { i: Briefcase, ti: t("A cargo de clientes"), v: eur(datos!.resumen.a_clientes), d: t("Pasado a sus expedientes") },
              { i: Building2, ti: t("Gasto del despacho"), v: eur(datos!.resumen.despacho), d: t("No se repercute") },
              { i: FileWarning, ti: t("Sin ticket"), v: String(datos!.resumen.sin_justificante), d: t("Cargos sin justificante"), alerta: datos!.resumen.sin_justificante > 0 },
            ].map((k) => (
              <div key={k.ti} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center gap-2 text-xs text-slate-500"><k.i size={14} className="text-slate-400" />{k.ti}</div>
                <div className={`mt-1.5 text-xl font-semibold tabular-nums ${k.alerta ? "text-amber-600" : "text-slate-900"}`}>{k.v}</div>
                <div className="text-xs text-slate-400">{k.d}</div>
              </div>
            ))}
          </div>

          {/* Tarjetas */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {tarjetas.map((x) => {
              const uso = x.limite ? Math.min(100, Math.round((x.gastado_mes / Number(x.limite)) * 100)) : null;
              const sel = filtro === x.id;
              return (
                <div key={x.id} onClick={() => setFiltro(sel ? "" : x.id)} role="button"
                  className={`cursor-pointer rounded-xl border bg-white p-4 transition-colors ${sel ? "border-slate-800" : "border-slate-200 hover:border-slate-300"} ${x.activa ? "" : "opacity-60"}`}>
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-md bg-slate-800 text-white"><CreditCard size={17} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{x.nombre}</p>
                      <p className="truncate text-xs text-slate-500">
                        {[x.banco, x.ultimos4 ? `···· ${x.ultimos4}` : null, x.tipo === "debito" ? t("Débito") : t("Crédito")].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                    <button type="button" onClick={(e) => { e.stopPropagation(); setEditTarjeta(x); }} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title={t("Editar tarjeta")}><Pencil size={14} /></button>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between text-sm">
                    <span className="font-semibold tabular-nums text-slate-900">{eur(x.gastado_mes)}</span>
                    {x.limite ? <span className="text-xs text-slate-400">{t("de {l}", { l: eur(x.limite) })}</span> : <span className="text-xs text-slate-400">{t("este mes")}</span>}
                  </div>
                  {uso != null && (
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${uso >= 90 ? "bg-red-500" : uso >= 70 ? "bg-amber-500" : "bg-slate-700"}`} style={{ width: `${uso}%` }} />
                    </div>
                  )}
                  <p className="mt-2 text-xs text-slate-400">
                    {[x.titular, x.dia_cargo ? t("Se carga el día {d}", { d: x.dia_cargo }) : null, !x.activa ? t("Desactivada") : null].filter(Boolean).join(" · ") || "\u00a0"}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Cargos del mes */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-900">{t("Gastos con tarjeta")}</h3>
              <span className="text-xs text-slate-400">{filtro ? porId[filtro]?.nombre : t("Todas las tarjetas")}</span>
              {filtro && <button type="button" onClick={() => setFiltro("")} className="text-xs font-medium text-slate-500 hover:text-slate-800">{t("Ver todas")}</button>}
            </div>
            {cargos.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-slate-400">{t("No hay gastos apuntados en {m}.", { m: nombreMes(mes).toLowerCase() })}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-400">
                    <th className="px-4 py-2 font-medium">{t("Fecha")}</th><th className="px-4 py-2 font-medium">{t("Concepto")}</th>
                    <th className="px-4 py-2 font-medium">{t("Tarjeta")}</th><th className="px-4 py-2 font-medium">{t("A cargo de")}</th>
                    <th className="px-4 py-2 font-medium">{t("Ticket")}</th><th className="px-4 py-2 text-right font-medium">{t("Importe")}</th><th className="w-20" />
                  </tr></thead>
                  <tbody>
                    {cargos.map((c) => (
                      <tr key={c.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-500">{fmtFecha(c.fecha)}</td>
                        <td className="max-w-[280px] truncate px-4 py-2.5 font-medium text-slate-800" title={c.notas || c.concepto}>{c.concepto}</td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">{porId[c.tarjeta_id]?.nombre}{porId[c.tarjeta_id]?.ultimos4 ? ` ···· ${porId[c.tarjeta_id]?.ultimos4}` : ""}</td>
                        <td className="max-w-[220px] truncate px-4 py-2.5">
                          {c.categoria === "expediente"
                            ? <span className="text-slate-800" title={c.expediente_desc}>{t("Exp.")} {c.expediente_ref}{c.apunte_factura_id ? <span className="ml-1.5 text-xs text-emerald-700">{t("facturado")}</span> : null}</span>
                            : <span className="text-slate-500">{t("Despacho")}</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          <button type="button" onClick={() => void marcarTicket(c)} title={c.justificante ? t("Tiene ticket") : t("Falta el ticket")}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${c.justificante ? "border-slate-200 text-slate-600" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                            {c.justificante ? <><Check size={12} />{t("Sí")}</> : t("Falta")}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2.5 text-right font-semibold tabular-nums text-slate-900">{eur(c.importe)}</td>
                        <td className="whitespace-nowrap px-2 py-2.5 text-right">
                          <button type="button" onClick={() => setEditCargo(c)} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" title={t("Editar")}><Pencil size={14} /></button>
                          {!c.apunte_factura_id && <button type="button" onClick={() => void borrarCargo(c)} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title={t("Borrar")}><Trash2 size={14} /></button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {editTarjeta && <FormTarjeta inicial={editTarjeta} onCerrar={() => setEditTarjeta(null)} onHecho={() => { setEditTarjeta(null); void cargar(); }} />}
      {editCargo && <FormCargo inicial={editCargo} tarjetas={tarjetas.filter((x) => x.activa || x.id === editCargo.tarjeta_id)} expedientes={expedientes} onCerrar={() => setEditCargo(null)} onHecho={() => { setEditCargo(null); void cargar(); }} />}
    </div>
  );
}

function Modal({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:items-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-lg">
        <div className="flex items-center border-b border-slate-100 px-5 py-3.5">
          <h3 className="text-sm font-semibold text-slate-900">{titulo}</h3>
          <button type="button" onClick={onCerrar} className="ml-auto rounded-md p-1 text-slate-400 hover:text-slate-700" aria-label={t("Cerrar")}><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Pie({ guardando, error, onCerrar, extra }: { guardando: boolean; error: string; onCerrar: () => void; extra?: React.ReactNode }) {
  return (
    <div className="border-t border-slate-100 px-5 py-3.5">
      {error && <p className="peligro mb-2 text-sm text-red-600">{error}</p>}
      <div className="flex items-center gap-2">
        {extra}
        <button type="button" onClick={onCerrar} className="ml-auto rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
        <button type="submit" disabled={guardando} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60">
          {guardando && <Loader2 size={14} className="animate-spin" />}{t("Guardar")}</button>
      </div>
    </div>
  );
}

function FormTarjeta({ inicial, onCerrar, onHecho }: { inicial: Partial<Tarjeta>; onCerrar: () => void; onHecho: () => void }) {
  const { getToken } = useAuth();
  const [f, setF] = useState<any>({ ...inicial, limite: inicial.limite ?? "", dia_cargo: inicial.dia_cargo ?? "" });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!String(f.nombre || "").trim()) { setError(t("Ponle un nombre a la tarjeta.")); return; }
    setGuardando(true); setError("");
    const r = await apiFetch(inicial.id ? `/api/facturacion/tarjetas/${inicial.id}` : "/api/facturacion/tarjetas", {
      getToken, method: inicial.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, expectedUpdatedAt: inicial.updated_at }) }).catch(() => null);
    setGuardando(false);
    if (r?.success) onHecho(); else setError(r?.error || t("No se pudo guardar la tarjeta."));
  };
  const borrar = async () => {
    if (!(await confirmar({ titulo: t("¿Borrar la tarjeta «{n}»?", { n: inicial.nombre || "" }), mensaje: t("Se borran también sus gastos apuntados."), peligro: true }))) return;
    const r = await apiFetch(`/api/facturacion/tarjetas/${inicial.id}`, { getToken, method: "DELETE" }).catch(() => null);
    if (!r?.success) { setError(r?.error || t("No se pudo borrar la tarjeta.")); return; }
    if (r.desactivada) aviso(t("Tiene gastos ya facturados a clientes: se ha desactivado en lugar de borrarla."));
    onHecho();
  };

  return (
    <Modal titulo={inicial.id ? t("Editar tarjeta") : t("Añadir tarjeta")} onCerrar={onCerrar}>
      <form onSubmit={guardar}>
        <div className="grid grid-cols-2 gap-3 px-5 py-4">
          <div className="col-span-2"><label className={lbl}>{t("Nombre")}</label><input autoFocus className={inp} value={f.nombre || ""} onChange={(e) => set("nombre", e.target.value)} placeholder={t("Ej.: Visa del despacho")} /></div>
          <div><label className={lbl}>{t("Banco")}</label><input className={inp} value={f.banco || ""} onChange={(e) => set("banco", e.target.value)} /></div>
          <div><label className={lbl}>{t("4 últimos dígitos")}</label><input className={inp} inputMode="numeric" maxLength={4} value={f.ultimos4 || ""} onChange={(e) => set("ultimos4", e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder="1234" /></div>
          <div><label className={lbl}>{t("Titular")}</label><input className={inp} value={f.titular || ""} onChange={(e) => set("titular", e.target.value)} /></div>
          <div><label className={lbl}>{t("Tipo")}</label>
            <select className={inp} value={f.tipo || "credito"} onChange={(e) => set("tipo", e.target.value)}><option value="credito">{t("Crédito")}</option><option value="debito">{t("Débito")}</option></select></div>
          <div><label className={lbl}>{t("Límite mensual (€)")}</label><input className={inp} type="number" min="0" step="0.01" value={f.limite} onChange={(e) => set("limite", e.target.value)} /></div>
          <div><label className={lbl}>{t("Día en que se carga")}</label><input className={inp} type="number" min="1" max="31" value={f.dia_cargo} onChange={(e) => set("dia_cargo", e.target.value)} /></div>
          {inicial.id && <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={f.activa !== false} onChange={(e) => set("activa", e.target.checked)} />{t("En uso")}</label>}
          <p className="col-span-2 text-xs text-slate-400">{t("Por seguridad, Dominica nunca guarda el número completo de la tarjeta: solo los 4 últimos dígitos para reconocerla.")}</p>
        </div>
        <Pie guardando={guardando} error={error} onCerrar={onCerrar}
          extra={inicial.id ? <button type="button" onClick={() => void borrar()} className="peligro inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-red-600 hover:bg-red-50"><Trash2 size={14} />{t("Borrar")}</button> : undefined} />
      </form>
    </Modal>
  );
}

function FormCargo({ inicial, tarjetas, expedientes, onCerrar, onHecho }: { inicial: Partial<Cargo>; tarjetas: Tarjeta[]; expedientes: OpcionExpediente[]; onCerrar: () => void; onHecho: () => void }) {
  const { getToken } = useAuth();
  const [f, setF] = useState<any>({ ...inicial, importe: inicial.importe ?? "" });
  const [busca, setBusca] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const set = (k: string, v: any) => setF((p: any) => ({ ...p, [k]: v }));
  const facturado = !!inicial.apunte_factura_id;
  const expSel = expedientes.find((x) => x.id === f.expediente_id);
  const opciones = useMemo(() => {
    const q = busca.trim().toLowerCase();
    if (!q) return [];
    return expedientes.filter((x) => `${x.label} ${x.description || ""} ${(x as any).clientLabel || ""}`.toLowerCase().includes(q)).slice(0, 8);
  }, [busca, expedientes]);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (f.categoria === "expediente" && !f.expediente_id) { setError(t("Elige el expediente del cliente.")); return; }
    setGuardando(true); setError("");
    const r = await apiFetch(inicial.id ? `/api/facturacion/tarjetas/cargos/${inicial.id}` : `/api/facturacion/tarjetas/${f.tarjeta_id}/cargos`, {
      getToken, method: inicial.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, expectedUpdatedAt: inicial.updated_at }) }).catch(() => null);
    setGuardando(false);
    if (r?.success) onHecho(); else setError(r?.error || t("No se pudo guardar el cargo."));
  };

  return (
    <Modal titulo={inicial.id ? t("Editar gasto") : t("Apuntar gasto con tarjeta")} onCerrar={onCerrar}>
      <form onSubmit={guardar}>
        <div className="grid grid-cols-2 gap-3 px-5 py-4">
          {facturado && <p className="col-span-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">{t("Este gasto ya está facturado al cliente: solo puedes marcar el ticket o cambiar las notas.")}</p>}
          <div className="col-span-2"><label className={lbl}>{t("Tarjeta")}</label>
            <select className={inp} value={f.tarjeta_id || ""} disabled={!!inicial.id} onChange={(e) => set("tarjeta_id", e.target.value)}>
              {tarjetas.map((x) => <option key={x.id} value={x.id}>{x.nombre}{x.ultimos4 ? ` ···· ${x.ultimos4}` : ""}</option>)}
            </select></div>
          <div className="col-span-2"><label className={lbl}>{t("Concepto")}</label><input autoFocus className={inp} disabled={facturado} value={f.concepto || ""} onChange={(e) => set("concepto", e.target.value)} placeholder={t("Ej.: Tasa judicial, notaría, registro, desplazamiento…")} /></div>
          <div><label className={lbl}>{t("Fecha")}</label><input className={inp} type="date" disabled={facturado} value={f.fecha || ""} onChange={(e) => set("fecha", e.target.value)} /></div>
          <div><label className={lbl}>{t("Importe (€)")}</label><input className={inp} type="number" min="0" step="0.01" disabled={facturado} value={f.importe} onChange={(e) => set("importe", e.target.value)} /></div>

          <div className="col-span-2">
            <label className={lbl}>{t("¿De quién es el gasto?")}</label>
            <div className="grid grid-cols-2 gap-2">
              {[{ v: "despacho", ti: t("Del despacho"), d: t("Gasto propio, no se cobra") }, { v: "expediente", ti: t("De un cliente"), d: t("Va a la cuenta de su expediente") }].map((o) => (
                <button key={o.v} type="button" disabled={facturado} onClick={() => set("categoria", o.v)}
                  className={`rounded-lg border px-3 py-2 text-left ${f.categoria === o.v ? "border-slate-800 bg-slate-50" : "border-slate-200 hover:border-slate-300"} disabled:cursor-not-allowed`}>
                  <span className="block text-sm font-medium text-slate-800">{o.ti}</span><span className="block text-xs text-slate-500">{o.d}</span>
                </button>
              ))}
            </div>
          </div>
          {f.categoria === "expediente" && (
            <div className="col-span-2">
              <label className={lbl}>{t("Expediente")}</label>
              {expSel ? (
                <div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <span className="font-medium text-slate-800">{expSel.label}</span>
                  <span className="truncate text-slate-500">{expSel.description}</span>
                  {!facturado && <button type="button" onClick={() => set("expediente_id", null)} className="ml-auto text-xs font-medium text-slate-500 hover:text-slate-800">{t("Cambiar")}</button>}
                </div>
              ) : (
                <div className="relative">
                  <input className={inp} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder={t("Busca por número, cliente o asunto")} />
                  {opciones.length > 0 && (
                    <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-md">
                      {opciones.map((x) => (
                        <button key={x.id} type="button" onClick={() => { set("expediente_id", x.id); setBusca(""); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">
                          <span className="font-medium text-slate-800">{x.label}</span> <span className="text-slate-500">{(x as any).clientLabel} · {x.description}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={!!f.justificante} onChange={(e) => set("justificante", e.target.checked)} />{t("Tengo el ticket o la factura")}</label>
          <div className="col-span-2"><label className={lbl}>{t("Notas")}</label><input className={inp} value={f.notas || ""} onChange={(e) => set("notas", e.target.value)} /></div>
        </div>
        <Pie guardando={guardando} error={error} onCerrar={onCerrar} />
      </form>
    </Modal>
  );
}
