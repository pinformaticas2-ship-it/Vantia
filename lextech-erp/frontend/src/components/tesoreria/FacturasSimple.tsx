import { useMemo, useState } from "react";
import { Plus, Trash2, Search, CheckCircle2, Pencil, ExternalLink, ArrowLeft } from "lucide-react";
import { t, locale } from "../../lib/i18n";

// ── Facturas sencillas (21/12/2026) ──────────────────────────────────────────
// Formulario y lista de facturas pensados para entenderse a la primera:
// cliente, (expediente), conceptos con su importe, IVA/IRPF y el total se
// calcula solo. Las facturas que vienen de Quipu se ven, pero se cambian en Quipu.

const eur = (n: any) => (Number(n) || 0).toLocaleString(locale(), { style: "currency", currency: "EUR" });
const hoy = () => new Date().toISOString().slice(0, 10);
const enDias = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
const num = (v: any) => { const n = parseFloat(String(v ?? "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface OpcionCliente { id: string; label: string }
export interface OpcionExpediente { id: string; clientId: string; label: string; description?: string }

/** Siguiente número de una serie (el mayor número + 1). */
export function siguienteNumero(facturas: any[], serie: string): string {
  const nums = facturas.filter((f) => String(f.serie || "") === serie).map((f) => parseInt(String(f.num || "").replace(/\D+/g, "").slice(-6), 10)).filter(Number.isFinite);
  return String((nums.length ? Math.max(...nums) : 0) + 1);
}

const estadoDe = (f: any): { clave: string; texto: string; clase: string } => {
  if (f.estado === "cobrada") return { clave: "cobrada", texto: t("Cobrada"), clase: "bg-emerald-100 text-emerald-700" };
  if (f.estado === "anulada") return { clave: "anulada", texto: t("Anulada"), clase: "bg-slate-100 text-slate-500" };
  if (f.estado === "vencida" || (f.vencimiento && String(f.vencimiento).slice(0, 10) < hoy())) return { clave: "vencida", texto: t("Vencida"), clase: "bg-rose-100 text-rose-700" };
  return { clave: "pendiente", texto: t("Por cobrar"), clase: "bg-amber-100 text-amber-700" };
};

// ── Formulario ───────────────────────────────────────────────────────────────
export function FacturaSimpleForm({ clientes, expedientes, facturas, inicial, guardando, onGuardar, onCancelar }: {
  clientes: OpcionCliente[]; expedientes: OpcionExpediente[]; facturas: any[]; inicial?: any; guardando?: boolean;
  onGuardar: (payload: any) => void; onCancelar: () => void;
}) {
  const editando = !!inicial?.id;
  const deQuipu = !!inicial?.quipuId;
  const serie0 = inicial?.serie || facturas.find((f) => !f.quipuId)?.serie || "F";
  const [clienteId, setClienteId] = useState<string>(inicial?.clientId || "");
  const [busca, setBusca] = useState<string>(clientes.find((c) => c.id === inicial?.clientId)?.label || inicial?.contacto || "");
  const [abierto, setAbierto] = useState(false);
  const [expId, setExpId] = useState<string>(inicial?.expedienteId || "");
  const [lineas, setLineas] = useState<{ texto: string; importe: string }[]>(() => {
    if (inicial?.baseUnitaria) return [{ texto: inicial.concepto || "", importe: String(r2(num(inicial.baseUnitaria) * (num(inicial.cantidad) || 1))) }];
    return [{ texto: inicial?.concepto || "", importe: "" }];
  });
  const [iva, setIva] = useState<number>(inicial?.ivaPct != null && inicial?.ivaPct !== "" ? num(inicial.ivaPct) : 21);
  const [irpf, setIrpf] = useState<number>(inicial?.irpfPct != null && inicial?.irpfPct !== "" ? num(inicial.irpfPct) : 0);
  const [fecha, setFecha] = useState<string>(String(inicial?.fecha || hoy()).slice(0, 10));
  const [vence, setVence] = useState<string>(String(inicial?.vencimiento || enDias(30)).slice(0, 10));
  const [serie, setSerie] = useState<string>(serie0);
  const [numero, setNumero] = useState<string>(inicial?.num ? String(inicial.num).replace(new RegExp(`^${serie0}[-/ ]?`), "") : siguienteNumero(facturas, serie0));
  const [cobrada, setCobrada] = useState<boolean>(inicial?.estado === "cobrada");
  const [notas, setNotas] = useState<string>([inicial?.notas, inicial?.notasExtra].filter(Boolean).join("\n"));

  const coinciden = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return (q ? clientes.filter((c) => c.label.toLowerCase().includes(q)) : clientes).slice(0, 8);
  }, [busca, clientes]);
  const expsCliente = expedientes.filter((e) => e.clientId === clienteId);
  const base = r2(lineas.reduce((s, l) => s + num(l.importe), 0));
  const cuotaIva = r2(base * iva / 100), cuotaIrpf = r2(base * irpf / 100);
  const total = r2(base + cuotaIva - cuotaIrpf);
  const falta = [!clienteId && t("el cliente"), !lineas.some((l) => l.texto.trim() && num(l.importe) > 0) && t("un concepto con importe"), !numero.trim() && t("el número")].filter(Boolean) as string[];

  const guardar = () => {
    if (falta.length) return;
    const validas = lineas.filter((l) => l.texto.trim() || num(l.importe));
    const concepto = validas.length === 1 ? validas[0].texto.trim() : validas.map((l) => `${l.texto.trim()}: ${eur(num(l.importe))}`).join("\n");
    onGuardar({
      ...(inicial || {}),
      num: `${serie}-${numero.trim()}`.replace(/^-/, ""), serie, contacto: clientes.find((c) => c.id === clienteId)?.label || busca,
      clientId: clienteId, expedienteId: expId || "", fecha, vencimiento: vence, concepto, notas,
      baseUnitaria: String(base), cantidad: "1", descuentoPct: "0", ivaPct: String(iva), irpfPct: String(irpf), total: String(total),
      estado: cobrada ? "cobrada" : (inicial?.estado && inicial.estado !== "cobrada" ? inicial.estado : "pendiente"),
      area: inicial?.area || "procesal", responsable: inicial?.responsable || "Despacho", formaPago: inicial?.formaPago || "transferencia", tipoCliente: inicial?.tipoCliente || "particular",
    });
  };

  const caja = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-slate-400 focus:outline-none";
  const etiqueta = "mb-1 block text-xs font-semibold text-slate-600";

  if (deQuipu) return (
    <div className="mx-auto max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
      <button type="button" onClick={onCancelar} className="inline-flex items-center gap-1 text-sm text-slate-500"><ArrowLeft size={14} />{t("Volver")}</button>
      <h2 className="text-lg font-bold text-slate-800">{t("Factura {n}", { n: inicial.num })}</h2>
      <p className="text-sm text-slate-600">{t("Esta factura viene de Quipu. Para cambiarla o marcarla cobrada, hazlo en Quipu: aquí se actualiza al sincronizar.")}</p>
      <p className="text-sm">{inicial.contacto} · {eur(inicial.total)} · {estadoDe(inicial).texto}</p>
    </div>
  );

  return (
    <div className="mx-auto grid max-w-5xl gap-5 lg:grid-cols-[1fr_300px]">
      <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
        <div>
          <button type="button" onClick={onCancelar} className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"><ArrowLeft size={14} />{t("Volver a facturas")}</button>
          <h2 className="text-xl font-bold text-slate-800">{editando ? t("Editar factura") : t("Nueva factura")}</h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="relative">
            <label className={etiqueta}>{t("Cliente")}</label>
            <input className={caja} placeholder={t("Escribe para buscar…")} value={busca}
              onChange={(e) => { setBusca(e.target.value); setClienteId(""); setExpId(""); setAbierto(true); }} onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)} />
            {abierto && coinciden.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-slate-200 bg-white shadow-lg">
                {coinciden.map((c) => <li key={c.id}><button type="button" onMouseDown={() => { setClienteId(c.id); setBusca(c.label); setAbierto(false); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-50">{c.label}</button></li>)}
              </ul>
            )}
          </div>
          <div>
            <label className={etiqueta}>{t("Expediente (opcional)")}</label>
            <select className={caja} value={expId} onChange={(e) => setExpId(e.target.value)} disabled={!clienteId}>
              <option value="">{clienteId ? t("Sin expediente") : t("Elige antes el cliente")}</option>
              {expsCliente.map((e) => <option key={e.id} value={e.id}>{e.label}{e.description ? ` · ${e.description}` : ""}</option>)}
            </select>
          </div>
        </div>

        <div>
          <label className={etiqueta}>{t("Conceptos")}</label>
          <div className="space-y-2">
            {lineas.map((l, i) => (
              <div key={i} className="flex gap-2">
                <input className={caja} placeholder={t("Ej.: Honorarios procedimiento de medidas de apoyo")} value={l.texto} onChange={(e) => setLineas(lineas.map((x, j) => j === i ? { ...x, texto: e.target.value } : x))} />
                <input className={`${caja} w-32 text-right`} inputMode="decimal" placeholder={t("Importe")} value={l.importe} onChange={(e) => setLineas(lineas.map((x, j) => j === i ? { ...x, importe: e.target.value } : x))} />
                {lineas.length > 1 && <button type="button" title={t("Quitar")} onClick={() => setLineas(lineas.filter((_, j) => j !== i))} className="rounded-lg px-2 text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button>}
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setLineas([...lineas, { texto: "", importe: "" }])} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"><Plus size={13} />{t("Añadir otro concepto")}</button>
          <p className="mt-1 text-xs text-slate-400">{t("Importes sin IVA.")}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div><label className={etiqueta}>{t("IVA")}</label><select className={caja} value={iva} onChange={(e) => setIva(Number(e.target.value))}>{[21, 10, 4, 0].map((v) => <option key={v} value={v}>{v} %</option>)}</select></div>
          <div><label className={etiqueta}>{t("Retención IRPF")}</label><select className={caja} value={irpf} onChange={(e) => setIrpf(Number(e.target.value))}>{[0, 15, 7].map((v) => <option key={v} value={v}>{v ? `${v} %` : t("Sin retención")}</option>)}</select></div>
          <div><label className={etiqueta}>{t("Fecha")}</label><input type="date" className={caja} value={fecha} onChange={(e) => setFecha(e.target.value)} /></div>
          <div><label className={etiqueta}>{t("Vence")}</label><input type="date" className={caja} value={vence} onChange={(e) => setVence(e.target.value)} /></div>
        </div>

        <div className="grid gap-4 sm:grid-cols-4">
          <div><label className={etiqueta}>{t("Serie")}</label><input className={caja} value={serie} onChange={(e) => { setSerie(e.target.value.toUpperCase()); if (!editando) setNumero(siguienteNumero(facturas, e.target.value.toUpperCase())); }} /></div>
          <div><label className={etiqueta}>{t("Número")}</label><input className={caja} value={numero} onChange={(e) => setNumero(e.target.value)} /></div>
          <div className="sm:col-span-2"><label className={etiqueta}>{t("Notas (opcional)")}</label><input className={caja} value={notas} onChange={(e) => setNotas(e.target.value)} /></div>
        </div>

        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={cobrada} onChange={(e) => setCobrada(e.target.checked)} />{t("Ya está cobrada")}
        </label>
      </div>

      <aside className="h-fit space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-4">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{t("Total de la factura")}</p>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between"><dt className="text-slate-500">{t("Base")}</dt><dd>{eur(base)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-500">{t("IVA {p} %", { p: iva })}</dt><dd>+{eur(cuotaIva)}</dd></div>
          {irpf > 0 && <div className="flex justify-between"><dt className="text-slate-500">{t("IRPF {p} %", { p: irpf })}</dt><dd>−{eur(cuotaIrpf)}</dd></div>}
          <div className="flex justify-between border-t border-slate-100 pt-2 text-lg font-bold text-slate-800"><dt>{t("Total")}</dt><dd>{eur(total)}</dd></div>
        </dl>
        {falta.length > 0 && <p className="text-xs text-amber-700">{t("Falta: {c}.", { c: falta.join(", ") })}</p>}
        <button type="button" disabled={!!falta.length || guardando} onClick={guardar} className="w-full rounded-xl bg-slate-800 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{guardando ? t("Guardando…") : editando ? t("Guardar cambios") : t("Crear factura")}</button>
        <button type="button" onClick={onCancelar} className="w-full rounded-xl border border-slate-200 px-4 py-2 text-sm text-slate-600">{t("Cancelar")}</button>
      </aside>
    </div>
  );
}

// ── Lista ────────────────────────────────────────────────────────────────────
type Filtro = "todas" | "pendiente" | "vencida" | "cobrada";

export function FacturasLista({ facturas, onNueva, onEditar, onCobrada }: {
  facturas: any[]; onNueva: () => void; onEditar: (f: any) => void; onCobrada: (f: any, cobrada: boolean) => void;
}) {
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [q, setQ] = useState("");
  const conEstado = useMemo(() => facturas.map((f) => ({ f, e: estadoDe(f) })), [facturas]);
  const cuenta = (k: Filtro) => (k === "todas" ? conEstado.length : conEstado.filter((x) => x.e.clave === k).length);
  const visibles = conEstado
    .filter((x) => filtro === "todas" || x.e.clave === filtro)
    .filter((x) => { const s = q.trim().toLowerCase(); return !s || `${x.f.num} ${x.f.contacto} ${x.f.expedienteRef || ""} ${x.f.concepto || ""}`.toLowerCase().includes(s); })
    .sort((a, b) => String(b.f.fecha || "").localeCompare(String(a.f.fecha || "")));
  const FILTROS: [Filtro, string][] = [["todas", t("Todas")], ["pendiente", t("Por cobrar")], ["vencida", t("Vencidas")], ["cobrada", t("Cobradas")]];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        {FILTROS.map(([k, txt]) => (
          <button key={k} type="button" onClick={() => setFiltro(k)} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filtro === k ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            {txt} <span className="opacity-70">{cuenta(k)}</span>
          </button>
        ))}
        <div className="relative ml-auto">
          <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar cliente, número…")} className="w-56 rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-sm" />
        </div>
        <button type="button" onClick={onNueva} className="inline-flex items-center gap-1 rounded-xl bg-slate-800 px-3 py-1.5 text-sm font-bold text-white"><Plus size={14} />{t("Nueva factura")}</button>
      </div>
      {visibles.length ? (
        <ul className="divide-y divide-slate-50">
          {visibles.slice(0, 300).map(({ f, e }) => (
            <li key={f.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-28 shrink-0 font-mono text-xs text-slate-500">{f.num}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-slate-800">{f.contacto || "—"}</span>
                <span className="block truncate text-xs text-slate-400">{[f.expedienteRef, f.fecha && new Date(f.fecha).toLocaleDateString(locale()), f.vencimiento && t("vence {d}", { d: new Date(f.vencimiento).toLocaleDateString(locale()) })].filter(Boolean).join(" · ")}</span>
              </span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${e.clase}`}>{e.texto}</span>
              <span className="w-24 shrink-0 text-right font-semibold text-slate-800">{eur(f.total)}</span>
              {f.quipuId ? (
                <span title={t("Viene de Quipu: se cambia en Quipu")} className="w-28 shrink-0 text-right text-[11px] text-slate-400"><ExternalLink size={12} className="mr-1 inline" />Quipu</span>
              ) : (
                <span className="flex w-28 shrink-0 justify-end gap-1">
                  {e.clave !== "cobrada" && e.clave !== "anulada"
                    ? <button type="button" onClick={() => onCobrada(f, true)} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"><CheckCircle2 size={12} />{t("Cobrada")}</button>
                    : <button type="button" onClick={() => onCobrada(f, false)} className="rounded-lg px-2 py-1 text-[11px] text-slate-400 hover:text-slate-700">{t("Deshacer")}</button>}
                  <button type="button" title={t("Editar")} onClick={() => onEditar(f)} className="rounded-lg p-1 text-slate-400 hover:text-slate-700"><Pencil size={13} /></button>
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : <p className="p-6 text-center text-sm text-slate-500">{t("No hay facturas aquí.")}</p>}
    </section>
  );
}
