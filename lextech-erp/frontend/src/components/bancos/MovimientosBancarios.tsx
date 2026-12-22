import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  ArrowDownLeft, ArrowUpRight, Briefcase, Check, CheckCircle2, ChevronLeft, ChevronRight, EyeOff, FileSpreadsheet, Landmark, Loader2,
  Plus, Receipt, RotateCcw, Search, Sparkles, Tag, Trash2, Upload, X,
} from "lucide-react";
import { apiFetch } from "../../lib/api";
import { aviso, confirmar } from "../../lib/avisos";
import { t } from "../../lib/i18n";
import { Modal } from "../Modal";
import {
  CAMPOS_EXTRACTO, adivinarMapeo, filasImportables, leerTabla, leerTexto, pareceNorma43, type Mapeo, type TablaExtracto,
} from "../../lib/extractoBancario";

// ── Movimientos bancarios (09/12/2026) ──────────────────────────────────────
// Tesorería → Cuentas bancarias. Los movimientos de las cuentas del despacho,
// importados del extracto del banco (Norma 43 o Excel/CSV), y su gestión:
// a qué expediente o factura corresponden, categoría, notas y si ya están
// revisados. Cuando haya agregador PSD2 entrarán solos por el mismo sitio.

type Cuenta = { id: string; name: string; bank_name?: string | null; iban?: string | null; balance: number; saldo_fecha?: string | null; movimientos: number; pendientes: number; ultimo_movimiento?: string | null };
type Mov = any;

const CATEGORIAS = ["Honorarios", "Provisión de fondos", "Suplidos", "Procurador", "Colaboradores", "Tasas", "Nóminas", "Seguros sociales", "Impuestos", "Alquiler", "Suministros", "Software", "Comisiones bancarias", "Traspaso entre cuentas", "Otros"];
const ESTADO_CLS: Record<string, string> = {
  pendiente: "bg-amber-50 text-amber-700 border-amber-200",
  revisado: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ignorado: "bg-slate-50 text-slate-500 border-slate-200",
};
const POR_PAGINA = 100;
const eur = (n: number) => `${Number(n || 0).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const dmy = (v?: string | null) => (v ? new Date(String(v).slice(0, 10) + "T12:00:00").toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" }) : "");
const refExp = (e: any) => e?.ref_expediente || e?.exp_ref || (e?.anio ? `${e.anio}/${e.num_exp}` : e?.exp_anio ? `${e.exp_anio}/${e.exp_num}` : "");

export default function MovimientosBancarios() {
  const { getToken } = useAuth();
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [cuenta, setCuenta] = useState<string>("");
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [tipo, setTipo] = useState<"" | "in" | "out">("");
  const [estado, setEstado] = useState<"" | "pendiente" | "revisado" | "ignorado">("pendiente");
  const [pagina, setPagina] = useState(0);
  const [movs, setMovs] = useState<Mov[] | null>(null);
  const [resumen, setResumen] = useState<any>(null);
  const [abierto, setAbierto] = useState<Mov | null>(null);
  const [importar, setImportar] = useState(false);
  const [nuevaCuenta, setNuevaCuenta] = useState(false);
  const [importaciones, setImportaciones] = useState(false);

  useEffect(() => { const h = setTimeout(() => setQDebounced(q), 300); return () => clearTimeout(h); }, [q]);
  useEffect(() => { setPagina(0); }, [cuenta, qDebounced, desde, hasta, tipo, estado]);

  const cargarCuentas = useCallback(async () => {
    const r = await apiFetch("/api/bancos/cuentas", { getToken }).catch(() => null);
    setCuentas(r?.data || []);
  }, [getToken]);

  const cargar = useCallback(async () => {
    const p = new URLSearchParams({ limit: String(POR_PAGINA), offset: String(pagina * POR_PAGINA) });
    if (cuenta) p.set("cuenta", cuenta);
    if (qDebounced.trim()) p.set("q", qDebounced.trim());
    if (desde) p.set("desde", desde);
    if (hasta) p.set("hasta", hasta);
    if (tipo) p.set("tipo", tipo);
    if (estado) p.set("estado", estado);
    const r = await apiFetch(`/api/bancos/movimientos?${p}`, { getToken }).catch((e) => ({ error: e?.message }));
    if (!r?.success) { aviso.error(r?.error || t("No se pudieron cargar los movimientos.")); setMovs([]); return; }
    setMovs(r.data);
    setResumen(r.resumen);
  }, [getToken, cuenta, qDebounced, desde, hasta, tipo, estado, pagina]);

  useEffect(() => { void cargarCuentas(); }, [cargarCuentas]);
  useEffect(() => { void cargar(); }, [cargar]);
  const recargar = useCallback(() => { void cargar(); void cargarCuentas(); }, [cargar, cargarCuentas]);

  const saldoTotal = (cuentas || []).reduce((s, c) => s + Number(c.balance || 0), 0);
  const pendientesTotal = (cuentas || []).reduce((s, c) => s + (c.pendientes || 0), 0);
  const total = resumen?.total || 0;

  const cambiarRapido = async (m: Mov, cambios: any) => {
    const r = await apiFetch(`/api/bancos/movimientos/${m.id}`, { method: "PATCH", getToken, body: JSON.stringify(cambios) }).catch((e) => ({ error: e?.message }));
    if (!r?.success) { aviso.error(r?.error || t("No se pudo guardar el movimiento.")); return; }
    recargar();
  };

  return (
    <div className="space-y-4">
      {/* Cuentas */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-bold text-slate-800">{t("Movimientos bancarios")}</h3>
          {pendientesTotal > 0 && <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">{t("{n} por revisar", { n: pendientesTotal })}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setImportaciones(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            <RotateCcw size={12} />{t("Importaciones")}
          </button>
          <button type="button" onClick={() => setNuevaCuenta(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
            <Plus size={12} />{t("Cuenta")}
          </button>
          <button type="button" onClick={() => setImportar(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-3 py-2 text-xs font-bold text-white hover:bg-red-800">
            <Upload size={12} />{t("Importar extracto")}
          </button>
        </div>
      </div>

      {cuentas === null ? (
        <Loader2 size={16} className="animate-spin text-slate-300" />
      ) : cuentas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
          <Landmark size={28} className="mx-auto text-slate-300" />
          <p className="mt-3 text-sm font-semibold text-slate-700">{t("Todavía no hay cuentas ni movimientos")}</p>
          <p className="mt-1 text-xs text-slate-500 max-w-md mx-auto">{t("Descarga los movimientos desde la banca online en formato Norma 43 (también llamado Cuaderno 43 o AEB43) o en Excel, e impórtalos aquí. Con Norma 43 la cuenta se crea sola.")}</p>
          <button type="button" onClick={() => setImportar(true)} className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800"><Upload size={12} />{t("Importar extracto")}</button>
        </div>
      ) : (
        <div className="flex gap-2 overflow-x-auto pb-1">
          <BotonCuenta activo={!cuenta} onClick={() => setCuenta("")} titulo={t("Todas las cuentas")} saldo={saldoTotal} pendientes={pendientesTotal} />
          {cuentas.map((c) => (
            <BotonCuenta key={c.id} activo={cuenta === c.id} onClick={() => setCuenta(c.id)} titulo={c.name}
              sub={[c.bank_name, c.iban ? `···${c.iban.replace(/\s/g, "").slice(-4)}` : null].filter(Boolean).join(" · ")}
              saldo={Number(c.balance)} fechaSaldo={c.saldo_fecha} pendientes={c.pendientes} />
          ))}
        </div>
      )}

      {cuentas && cuentas.length > 0 && (
        <>
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3">
            <div className="flex flex-1 min-w-[200px] items-center gap-2 rounded-xl border border-slate-200 px-3">
              <Search size={13} className="text-slate-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar concepto, importe, notas…")} aria-label={t("Buscar")} className="w-full py-2 text-sm focus:outline-none" />
            </div>
            <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} aria-label={t("Desde")} className="rounded-xl border border-slate-200 px-2 py-2 text-xs" />
            <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} aria-label={t("Hasta")} className="rounded-xl border border-slate-200 px-2 py-2 text-xs" />
            <Segmentos valor={tipo} onChange={(v) => setTipo(v as any)} opciones={[["", t("Todos")], ["in", t("Entradas")], ["out", t("Salidas")]]} />
            <Segmentos valor={estado} onChange={(v) => setEstado(v as any)} opciones={[["pendiente", t("Por revisar")], ["revisado", t("Revisados")], ["ignorado", t("Ignorados")], ["", t("Todos")]]} />
          </div>

          {resumen && (
            <div className="flex flex-wrap gap-4 px-1 text-xs text-slate-500">
              <span>{t("{n} movimientos", { n: total })}</span>
              <span>{t("Entradas")}: <b className="text-emerald-600">{eur(resumen.entradas)}</b></span>
              <span>{t("Salidas")}: <b className="text-red-600">{eur(resumen.salidas)}</b></span>
            </div>
          )}

          {/* Lista */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {movs === null ? (
              <div className="p-8 flex justify-center"><Loader2 size={18} className="animate-spin text-slate-300" /></div>
            ) : movs.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-400">{estado === "pendiente" ? t("No queda nada por revisar con estos filtros.") : t("No hay movimientos con estos filtros.")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <th className="px-4 py-2.5">{t("Fecha")}</th>
                      <th className="px-4 py-2.5">{t("Concepto")}</th>
                      <th className="px-4 py-2.5">{t("Asignado a")}</th>
                      <th className="px-4 py-2.5 text-right">{t("Importe")}</th>
                      <th className="px-4 py-2.5 text-right">{t("Saldo")}</th>
                      <th className="px-4 py-2.5" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {movs.map((m) => {
                      const entra = Number(m.importe) > 0;
                      return (
                        <tr key={m.id} onClick={() => setAbierto(m)} className={`group cursor-pointer hover:bg-slate-50 ${abierto?.id === m.id ? "bg-slate-50" : ""}`}>
                          <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">{dmy(m.fecha)}</td>
                          <td className="px-4 py-2.5 max-w-[420px]">
                            <p className="truncate text-sm text-slate-800" title={m.concepto}>{m.concepto || t("(sin concepto)")}</p>
                            <p className="truncate text-[11px] text-slate-400">
                              {!cuenta && m.cuenta_nombre}{m.categoria ? `${!cuenta ? " · " : ""}${m.categoria}` : ""}{m.notas ? ` · ${m.notas}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {m.expediente_id && <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700"><Briefcase size={10} />{refExp(m)}</span>}
                              {m.factura_id && <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700"><Receipt size={10} />{m.factura_num}</span>}
                              {!m.expediente_id && !m.factura_id && <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${ESTADO_CLS[m.estado]}`}>{t(m.estado === "pendiente" ? "Por revisar" : m.estado === "revisado" ? "Revisado" : "Ignorado")}</span>}
                            </div>
                          </td>
                          <td className={`px-4 py-2.5 text-right font-bold whitespace-nowrap ${entra ? "text-emerald-600" : "text-red-600"}`}>
                            <span className="inline-flex items-center gap-1">{entra ? <ArrowDownLeft size={12} /> : <ArrowUpRight size={12} />}{entra ? "+" : ""}{eur(m.importe)}</span>
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs text-slate-400 whitespace-nowrap">{m.saldo !== null && m.saldo !== undefined ? eur(m.saldo) : ""}</td>
                          <td className="px-2 py-2.5 whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                            {m.estado === "pendiente" && (
                              <>
                                <button type="button" onClick={() => void cambiarRapido(m, { estado: "revisado" })} title={t("Marcar revisado")} className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 opacity-0 group-hover:opacity-100"><Check size={13} /></button>
                                <button type="button" onClick={() => void cambiarRapido(m, { estado: "ignorado" })} title={t("Ignorar")} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 opacity-0 group-hover:opacity-100"><EyeOff size={13} /></button>
                              </>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {total > POR_PAGINA && (
              <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
                <span>{pagina * POR_PAGINA + 1}–{Math.min(total, (pagina + 1) * POR_PAGINA)} {t("de")} {total}</span>
                <button type="button" disabled={pagina === 0} onClick={() => setPagina((p) => p - 1)} aria-label={t("Anterior")} className="rounded-lg border border-slate-200 p-1 disabled:opacity-40"><ChevronLeft size={13} /></button>
                <button type="button" disabled={(pagina + 1) * POR_PAGINA >= total} onClick={() => setPagina((p) => p + 1)} aria-label={t("Siguiente")} className="rounded-lg border border-slate-200 p-1 disabled:opacity-40"><ChevronRight size={13} /></button>
              </div>
            )}
          </div>
        </>
      )}

      {abierto && <PanelMovimiento mov={abierto} onClose={() => setAbierto(null)} onGuardado={() => { setAbierto(null); recargar(); }} />}
      {importar && <ImportarExtracto cuentas={cuentas || []} onClose={(hecho) => { setImportar(false); if (hecho) recargar(); }} />}
      {nuevaCuenta && <NuevaCuenta onClose={(hecho) => { setNuevaCuenta(false); if (hecho) void cargarCuentas(); }} />}
      {importaciones && <Importaciones onClose={(hecho) => { setImportaciones(false); if (hecho) recargar(); }} />}
    </div>
  );
}

function BotonCuenta({ activo, onClick, titulo, sub, saldo, fechaSaldo, pendientes }: { activo: boolean; onClick: () => void; titulo: string; sub?: string; saldo: number; fechaSaldo?: string | null; pendientes: number }) {
  return (
    <button type="button" onClick={onClick} className={`min-w-[190px] shrink-0 rounded-2xl border px-4 py-3 text-left transition-colors ${activo ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 bg-white hover:bg-slate-50"}`}>
      <p className={`truncate text-xs font-bold ${activo ? "text-white" : "text-slate-700"}`}>{titulo}</p>
      {sub && <p className={`truncate text-[10px] ${activo ? "text-slate-300" : "text-slate-400"}`}>{sub}</p>}
      <p className={`mt-1 text-base font-bold ${activo ? "text-white" : saldo < 0 ? "text-red-600" : "text-slate-900"}`}>{eur(saldo)}</p>
      <p className={`text-[10px] ${activo ? "text-slate-300" : "text-slate-400"}`}>
        {fechaSaldo ? t("saldo a {f}", { f: dmy(fechaSaldo) }) : ""}{pendientes ? `${fechaSaldo ? " · " : ""}${t("{n} por revisar", { n: pendientes })}` : ""}
      </p>
    </button>
  );
}

function Segmentos({ valor, onChange, opciones }: { valor: string; onChange: (v: string) => void; opciones: [string, string][] }) {
  return (
    <div className="inline-flex rounded-xl border border-slate-200 p-0.5">
      {opciones.map(([v, l]) => (
        <button key={v || "todos"} type="button" onClick={() => onChange(v)} className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${valor === v ? "bg-slate-900 text-white" : "text-slate-500 hover:text-slate-800"}`}>{l}</button>
      ))}
    </div>
  );
}

// ── Gestionar un movimiento ──────────────────────────────────────────────────
function PanelMovimiento({ mov, onClose, onGuardado }: { mov: Mov; onClose: () => void; onGuardado: () => void }) {
  const { getToken } = useAuth();
  const entra = Number(mov.importe) > 0;
  const [sug, setSug] = useState<{ facturas: any[]; expedientes: any[] } | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [resultados, setResultados] = useState<{ facturas: any[]; expedientes: any[] } | null>(null);
  const [expediente, setExpediente] = useState<any>(mov.expediente_id ? { id: mov.expediente_id, exp_anio: mov.exp_anio, exp_num: mov.exp_num, exp_ref: mov.exp_ref, descripcion: mov.exp_descripcion, cliente_nombre: mov.exp_cliente } : null);
  const [factura, setFactura] = useState<any>(mov.factura_id ? { id: mov.factura_id, num: mov.factura_num, contacto: mov.factura_contacto, total: mov.factura_total, estado: mov.factura_estado } : null);
  const [categoria, setCategoria] = useState(mov.categoria || "");
  const [notas, setNotas] = useState(mov.notas || "");
  const [marcarCobrada, setMarcarCobrada] = useState(true);
  const [anotar, setAnotar] = useState(false);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    apiFetch(`/api/bancos/movimientos/${mov.id}/sugerencias`, { getToken }).then((r) => setSug(r?.data || { facturas: [], expedientes: [] })).catch(() => setSug({ facturas: [], expedientes: [] }));
  }, [mov.id, getToken]);
  useEffect(() => {
    if (busqueda.trim().length < 2) { setResultados(null); return; }
    const h = setTimeout(() => {
      apiFetch(`/api/bancos/buscar?q=${encodeURIComponent(busqueda.trim())}`, { getToken }).then((r) => setResultados(r?.data || null)).catch(() => {});
    }, 300);
    return () => clearTimeout(h);
  }, [busqueda, getToken]);

  const elegirFactura = (f: any) => {
    setFactura(f);
    // La factura trae su expediente si lo tiene y aún no hay uno elegido.
    if (f.expediente_id && !expediente) setExpediente({ id: f.expediente_id, desdeFactura: true });
    setBusqueda("");
  };

  const guardar = async (estado?: string) => {
    setGuardando(true);
    try {
      const body: any = { categoria, notas };
      if ((expediente?.id || null) !== (mov.expediente_id || null)) body.expedienteId = expediente?.id || null;
      if ((factura?.id || null) !== (mov.factura_id || null)) { body.facturaId = factura?.id || null; body.marcarCobrada = entra && marcarCobrada; }
      if (anotar && expediente?.id && !mov.apunte_id) body.anotarEnExpediente = true;
      if (estado) body.estado = estado;
      else if (mov.estado === "pendiente") body.estado = "revisado";
      const r = await apiFetch(`/api/bancos/movimientos/${mov.id}`, { method: "PATCH", getToken, body: JSON.stringify(body) });
      if (!r?.success) throw new Error(r?.error);
      const extra = [r.data?.facturaCobrada && t("factura marcada como cobrada"), r.data?.apunteCreado && t("anotado en el expediente")].filter(Boolean).join(", ");
      aviso.ok(extra ? t("Movimiento guardado: {x}", { x: extra }) : t("Movimiento guardado"));
      onGuardado();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo guardar el movimiento."));
    } finally { setGuardando(false); }
  };

  const borrar = async () => {
    if (!(await confirmar({ titulo: t("¿Borrar este movimiento?"), mensaje: t("Solo desaparece de Dominica, no del banco. Si vuelves a importar el extracto, volverá a aparecer."), confirmar: t("Borrar"), peligro: true }))) return;
    const r = await apiFetch(`/api/bancos/movimientos/${mov.id}`, { method: "DELETE", getToken }).catch(() => null);
    if (r?.success) onGuardado(); else aviso.error(t("No se pudo borrar el movimiento."));
  };

  const ItemExp = ({ e }: { e: any }) => (
    <button type="button" onClick={() => { setExpediente(e); setBusqueda(""); }} className={`w-full rounded-lg border px-3 py-2 text-left text-xs hover:bg-violet-50 ${expediente?.id === e.id ? "border-violet-300 bg-violet-50" : "border-slate-200"}`}>
      <span className="font-bold text-violet-700">{refExp(e)}</span> <span className="text-slate-600">{e.cliente_nombre || ""}</span>
      {e.descripcion && <span className="block truncate text-slate-400">{e.descripcion}</span>}
    </button>
  );
  const ItemFac = ({ f }: { f: any }) => (
    <button type="button" onClick={() => elegirFactura(f)} className={`w-full rounded-lg border px-3 py-2 text-left text-xs hover:bg-sky-50 ${factura?.id === f.id ? "border-sky-300 bg-sky-50" : "border-slate-200"}`}>
      <span className="flex items-center justify-between gap-2"><span className="font-bold text-sky-700">{f.num}</span><span className="font-bold text-slate-800">{eur(f.total)}</span></span>
      <span className="block truncate text-slate-500">{f.contacto} · {dmy(f.fecha)} · {f.estado}{f.mismo_importe ? ` · ${t("mismo importe")}` : ""}{f.num_en_concepto ? ` · ${t("nº en el concepto")}` : ""}</span>
    </button>
  );

  const haySug = sug && (sug.facturas.length > 0 || sug.expedientes.length > 0);
  return (
    <div className="fixed inset-0 z-[150] flex justify-end bg-slate-900/30" onClick={onClose}>
      <aside role="dialog" aria-modal="true" aria-label={t("Gestionar movimiento")} className="h-full w-full max-w-md overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-100 bg-white px-5 py-4">
          <div className="min-w-0">
            <p className={`text-xl font-bold ${entra ? "text-emerald-600" : "text-red-600"}`}>{entra ? "+" : ""}{eur(mov.importe)}</p>
            <p className="text-xs text-slate-500">{dmy(mov.fecha)}{mov.fecha_valor && mov.fecha_valor !== mov.fecha ? ` · ${t("valor")} ${dmy(mov.fecha_valor)}` : ""} · {mov.cuenta_nombre}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("Cerrar")} className="h-8 w-8 rounded-lg text-slate-400 hover:text-slate-700 flex items-center justify-center"><X size={16} /></button>
        </div>
        <div className="space-y-5 px-5 py-4">
          <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-800 break-words">
            {mov.concepto || t("(sin concepto)")}
            {(mov.referencia1 || mov.referencia2 || mov.documento) && (
              <p className="mt-1 text-[11px] text-slate-400">{[mov.referencia1, mov.referencia2, mov.documento].filter(Boolean).join(" · ")}</p>
            )}
          </div>

          {haySug && (
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-600"><Sparkles size={11} />{t("Puede ser…")}</p>
              {sug!.facturas.map((f) => <ItemFac key={f.id} f={f} />)}
              {sug!.expedientes.map((e) => <ItemExp key={e.id} e={e} />)}
            </div>
          )}

          <div className="space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Asignar a")}</p>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 px-3">
              <Search size={13} className="text-slate-400" />
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder={t("Buscar expediente, cliente o factura…")} aria-label={t("Buscar expediente o factura")} className="w-full py-2 text-sm focus:outline-none" />
            </div>
            {resultados && (
              <div className="space-y-1.5">
                {resultados.expedientes.map((e) => <ItemExp key={e.id} e={e} />)}
                {resultados.facturas.map((f) => <ItemFac key={f.id} f={f} />)}
                {!resultados.expedientes.length && !resultados.facturas.length && <p className="text-xs text-slate-400">{t("Nada coincide.")}</p>}
              </div>
            )}
            {expediente && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs">
                <span className="min-w-0 truncate"><Briefcase size={11} className="inline -mt-0.5 text-violet-600" /> <b className="text-violet-700">{expediente.desdeFactura ? t("Expediente de la factura") : refExp(expediente)}</b> {expediente.cliente_nombre || ""}</span>
                <button type="button" onClick={() => setExpediente(null)} aria-label={t("Quitar expediente")} className="text-violet-400 hover:text-violet-700"><X size={13} /></button>
              </div>
            )}
            {factura && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate"><Receipt size={11} className="inline -mt-0.5 text-sky-600" /> <b className="text-sky-700">{factura.num}</b> {factura.contacto} · {eur(factura.total)}</span>
                  <button type="button" onClick={() => setFactura(null)} aria-label={t("Quitar factura")} className="text-sky-400 hover:text-sky-700"><X size={13} /></button>
                </div>
                {entra && factura.estado !== "cobrada" && factura.id !== mov.factura_id && (
                  <label className="flex items-center gap-2 text-slate-700"><input type="checkbox" checked={marcarCobrada} onChange={(e) => setMarcarCobrada(e.target.checked)} className="accent-sky-600" />{t("Marcar la factura como cobrada")}</label>
                )}
                {Math.abs(Number(factura.total) - Math.abs(Number(mov.importe))) >= 0.01 && (
                  <p className="text-amber-700">{t("Ojo: la factura es de {a} y el movimiento de {b}.", { a: eur(factura.total), b: eur(Math.abs(Number(mov.importe))) })}</p>
                )}
              </div>
            )}
            {expediente?.id && !mov.apunte_id && (
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={anotar} onChange={(e) => setAnotar(e.target.checked)} className="mt-0.5 accent-red-600" />
                <span>{t("Anotarlo en el libro de apuntes del expediente")} <span className="text-slate-400">({entra ? t("como provisión de fondos") : t("como gasto del expediente")})</span></span>
              </label>
            )}
            {mov.apunte_id && <p className="text-[11px] text-slate-500"><CheckCircle2 size={11} className="inline -mt-0.5 text-emerald-600" /> {t("Ya está anotado en el libro de apuntes del expediente.")}</p>}
          </div>

          <div className="grid grid-cols-1 gap-3">
            <label className="block">
              <span className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-400"><Tag size={10} />{t("Categoría")}</span>
              <input list="bancos-categorias" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder={t("Ej: Honorarios, Suministros…")} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
              <datalist id="bancos-categorias">{CATEGORIAS.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Notas")}</span>
              <textarea rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} className="w-full resize-none rounded-xl border border-slate-200 px-3 py-2 text-sm" />
            </label>
          </div>

          {mov.gestionado_por && <p className="text-[11px] text-slate-400">{t("Última gestión: {p}, {f}", { p: mov.gestionado_por, f: dmy(mov.gestionado_at) })}</p>}
        </div>
        <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-slate-100 bg-white px-5 py-3">
          <button type="button" onClick={() => void borrar()} title={t("Borrar movimiento")} className="peligro rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"><Trash2 size={14} /></button>
          <div className="flex items-center gap-2">
            {mov.estado !== "ignorado" ? (
              <button type="button" disabled={guardando} onClick={() => void guardar("ignorado")} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">{t("Ignorar")}</button>
            ) : (
              <button type="button" disabled={guardando} onClick={() => void guardar("pendiente")} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">{t("Volver a por revisar")}</button>
            )}
            <button type="button" disabled={guardando} onClick={() => void guardar()} className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50">
              {guardando ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{t("Guardar")}
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}

// ── Importar extracto ────────────────────────────────────────────────────────
function ImportarExtracto({ cuentas, onClose }: { cuentas: Cuenta[]; onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [n43, setN43] = useState<string | null>(null);
  const [tabla, setTabla] = useState<TablaExtracto | null>(null);
  const [mapeo, setMapeo] = useState<Mapeo>({});
  const [cuentaId, setCuentaId] = useState(cuentas[0]?.id || "");
  const [leyendo, setLeyendo] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<any>(null);

  const elegir = async (f: File | undefined) => {
    if (!f) return;
    setArchivo(f); setN43(null); setTabla(null); setLeyendo(true);
    try {
      if (/\.(xlsx|xls|ods)$/i.test(f.name)) {
        const tb = await leerTabla(f);
        setTabla(tb); setMapeo(adivinarMapeo(tb.cabecera));
      } else {
        const texto = await leerTexto(f);
        if (pareceNorma43(texto)) setN43(texto);
        else { const tb = await leerTabla(f); setTabla(tb); setMapeo(adivinarMapeo(tb.cabecera)); }
      }
    } catch (e: any) {
      aviso.error(t("No se pudo leer el archivo: {e}", { e: e?.message || e }));
      setArchivo(null);
    } finally { setLeyendo(false); }
  };

  const vista = useMemo(() => (tabla ? filasImportables(tabla, mapeo) : null), [tabla, mapeo]);
  const mapeoOk = mapeo.fecha !== undefined && (mapeo.importe !== undefined || mapeo.cargo !== undefined || mapeo.abono !== undefined);

  const enviar = async () => {
    setEnviando(true);
    try {
      const body = n43 !== null
        ? { formato: "n43", archivo: archivo?.name, texto: n43 }
        : { formato: "tabla", archivo: archivo?.name, cuentaId, movimientos: vista?.filas || [] };
      const r = await apiFetch("/api/bancos/importar", { method: "POST", getToken, body: JSON.stringify(body) });
      if (!r?.success) throw new Error(r?.error);
      setResultado(r.data);
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo importar el extracto."));
    } finally { setEnviando(false); }
  };

  const sel = "rounded-lg border border-slate-200 px-2 py-1.5 text-xs bg-white";
  return (
    <Modal open onClose={() => onClose(Boolean(resultado))} title={t("Importar extracto bancario")} maxWidth="max-w-3xl"
      footer={resultado ? (
        <button type="button" onClick={() => onClose(true)} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-bold text-white">{t("Ver movimientos")}</button>
      ) : (
        <>
          <button type="button" onClick={() => onClose(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
          <button type="button" onClick={() => void enviar()} disabled={enviando || (!n43 && !(tabla && mapeoOk && cuentaId && vista?.filas.length))}
            className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50">
            {enviando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}
            {n43 ? t("Importar") : t("Importar {n} movimientos", { n: vista?.filas.length || 0 })}
          </button>
        </>
      )}>
      {resultado ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 size={15} />{t("{n} movimientos nuevos", { n: resultado.nuevos })}{resultado.duplicados ? ` · ${t("{n} ya estaban y no se repiten", { n: resultado.duplicados })}` : ""}
          </p>
          {resultado.cuentas.map((c: any) => (
            <div key={c.cuentaId} className="text-xs text-slate-600">
              <b>{c.cuenta}</b>{c.creada ? ` · ${t("cuenta nueva creada")}` : ""}: {t("{n} nuevos", { n: c.nuevos })}
              {c.avisos?.map((a: string, i: number) => <p key={i} className="text-amber-700">{a}</p>)}
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <button type="button" onClick={() => inputRef.current?.click()} className="w-full rounded-2xl border-2 border-dashed border-slate-300 px-4 py-6 text-center hover:bg-slate-50">
            {leyendo ? <Loader2 size={20} className="mx-auto animate-spin text-slate-400" /> : <FileSpreadsheet size={22} className="mx-auto text-slate-400" />}
            <p className="mt-2 text-sm font-semibold text-slate-700">{archivo ? archivo.name : t("Elegir archivo del banco")}</p>
            <p className="text-xs text-slate-400">{t("Norma 43 / Cuaderno 43 / AEB43 (.n43, .txt, .aeb), Excel (.xlsx, .xls) o CSV")}</p>
          </button>
          <input ref={inputRef} type="file" accept=".n43,.txt,.aeb,.q43,.csv,.xlsx,.xls,.ods" className="hidden" onChange={(e) => void elegir(e.target.files?.[0])} />

          {n43 !== null && (
            <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {t("Es un extracto Norma 43: la cuenta se reconoce sola (y se crea si no existe), con su saldo. Lo que ya estuviera importado no se repite.")}
            </p>
          )}

          {tabla && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-bold text-slate-500" htmlFor="imp-cuenta">{t("Cuenta")}</label>
                {cuentas.length ? (
                  <select id="imp-cuenta" value={cuentaId} onChange={(e) => setCuentaId(e.target.value)} className={sel}>
                    {cuentas.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                ) : <span className="text-xs text-amber-700">{t("Crea antes la cuenta con el botón «Cuenta».")}</span>}
              </div>
              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Columnas del archivo")}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CAMPOS_EXTRACTO.map((c) => (
                    <label key={c.k} className="block text-[11px] text-slate-500">
                      {t(c.l)}{c.obligatorio ? " *" : ""}
                      <select value={mapeo[c.k] ?? ""} onChange={(e) => setMapeo((m) => ({ ...m, [c.k]: e.target.value === "" ? undefined : Number(e.target.value) }))} className={sel + " mt-0.5 w-full"}>
                        <option value="">—</option>
                        {tabla.cabecera.map((h, i) => <option key={i} value={i}>{h}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{t("Usa «Importe» si el banco da una sola columna con signo, o «Cargo» y «Abono» si las separa.")}</p>
              </div>
              {!mapeoOk ? (
                <p className="text-xs text-amber-700">{t("Indica al menos la columna de fecha y la de importe (o cargo/abono).")}</p>
              ) : vista && (
                <div>
                  <p className="mb-1.5 text-xs text-slate-500">{t("{n} movimientos listos", { n: vista.filas.length })}{vista.descartadas ? ` · ${t("{n} filas sin fecha o importe se saltan", { n: vista.descartadas })}` : ""}</p>
                  <div className="max-h-56 overflow-auto rounded-xl border border-slate-200">
                    <table className="w-full text-xs">
                      <tbody className="divide-y divide-slate-50">
                        {vista.filas.slice(0, 8).map((f, i) => (
                          <tr key={i}>
                            <td className="px-3 py-1.5 text-slate-500 whitespace-nowrap">{dmy(f.fecha)}</td>
                            <td className="px-3 py-1.5 text-slate-700 max-w-[300px] truncate">{f.concepto}</td>
                            <td className={`px-3 py-1.5 text-right font-bold whitespace-nowrap ${f.importe > 0 ? "text-emerald-600" : "text-red-600"}`}>{eur(f.importe)}</td>
                            <td className="px-3 py-1.5 text-right text-slate-400 whitespace-nowrap">{f.saldo !== null ? eur(f.saldo) : ""}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function NuevaCuenta({ onClose }: { onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const [f, setF] = useState({ name: "", bank_name: "", iban: "" });
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await apiFetch("/api/facturacion/bank-accounts", { method: "POST", getToken, body: JSON.stringify({ ...f, iban: f.iban.replace(/\s/g, "").toUpperCase() || null, bank_name: f.bank_name || null, balance: 0 }) });
      if (!r?.success) throw new Error(r?.error);
      onClose(true);
    } catch (e: any) { aviso.error(e?.message || t("No se pudo crear la cuenta.")); } finally { setGuardando(false); }
  };
  const inp = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm";
  return (
    <Modal open onClose={() => onClose(false)} title={t("Nueva cuenta bancaria")} maxWidth="max-w-md"
      footer={<>
        <button type="button" onClick={() => onClose(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600">{t("Cancelar")}</button>
        <button type="button" onClick={() => void guardar()} disabled={guardando || !f.name.trim()} className="rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{t("Guardar")}</button>
      </>}>
      <div className="space-y-3">
        <label className="block text-xs font-bold text-slate-500">{t("Nombre *")}<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t("Ej: Cuenta corriente Sabadell")} className={inp + " mt-1"} /></label>
        <label className="block text-xs font-bold text-slate-500">{t("Banco")}<input value={f.bank_name} onChange={(e) => setF({ ...f, bank_name: e.target.value })} className={inp + " mt-1"} /></label>
        <label className="block text-xs font-bold text-slate-500">IBAN<input value={f.iban} onChange={(e) => setF({ ...f, iban: e.target.value })} placeholder="ES00 0000 0000 0000 0000 0000" className={inp + " mt-1 font-mono"} /></label>
        <p className="text-[11px] text-slate-400">{t("Con el IBAN, los extractos Norma 43 de esta cuenta se reconocen solos.")}</p>
      </div>
    </Modal>
  );
}

function Importaciones({ onClose }: { onClose: (hecho: boolean) => void }) {
  const { getToken } = useAuth();
  const [lista, setLista] = useState<any[] | null>(null);
  const [cambio, setCambio] = useState(false);
  const cargar = useCallback(() => {
    apiFetch("/api/bancos/importaciones", { getToken }).then((r) => setLista(r?.data || [])).catch(() => setLista([]));
  }, [getToken]);
  useEffect(() => { cargar(); }, [cargar]);
  const deshacer = async (i: any) => {
    if (!(await confirmar({ titulo: t("¿Deshacer esta importación?"), mensaje: t("Se quitan sus movimientos que sigan sin gestionar. Los que ya estén asignados o revisados se quedan."), confirmar: t("Deshacer"), peligro: true }))) return;
    const r = await apiFetch(`/api/bancos/importaciones/${i.id}`, { method: "DELETE", getToken }).catch(() => null);
    if (!r?.success) { aviso.error(t("No se pudo deshacer la importación.")); return; }
    aviso.ok(t("{n} movimientos quitados", { n: r.data.borrados }) + (r.data.conservados ? ` · ${t("{n} se conservan por estar gestionados", { n: r.data.conservados })}` : ""));
    setCambio(true); cargar();
  };
  return (
    <Modal open onClose={() => onClose(cambio)} title={t("Importaciones de extractos")} maxWidth="max-w-xl">
      {lista === null ? <Loader2 size={16} className="animate-spin text-slate-300" /> : lista.length === 0 ? (
        <p className="text-sm text-slate-400">{t("Todavía no se ha importado ningún extracto.")}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {lista.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-slate-800">{i.archivo || t("Extracto")}</p>
                <p className="text-[11px] text-slate-500">{new Date(i.created_at).toLocaleString("es-ES")} · {i.created_by_nombre} · {t("{n} nuevos", { n: i.nuevos })} · {t("{n} siguen", { n: i.quedan })}</p>
              </div>
              {i.quedan > 0 && <button type="button" onClick={() => void deshacer(i)} className="peligro shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-red-600">{t("Deshacer")}</button>}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
