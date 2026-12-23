import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@clerk/clerk-react";
import { Check, ClipboardList, FolderOpen, Loader2, MoreHorizontal, Pencil, Scale, Users, X } from "lucide-react";
import { apiFetch } from "../../lib/api";
import { t } from "../../lib/i18n";
import { TIPOS, tiposParaElegir, useTiposExpediente } from "../../lib/tiposExpediente";

// ── Datos del expediente (01/12/2026) ───────────────────────────────────────
// Cada bloque se edita en su sitio (lápiz) y guarda solo lo suyo. Cliente y
// parte contraria ya no se repiten aquí: un resumen con enlace a «Partes».
// La cuantía total se calcula sola; juzgado, procurador, procedimiento y
// centro proponen los que ya usa el despacho; el NIG y los autos se validan.
// La etapa se cambia en «Resumen» (crea sus tareas).

type Campo = {
  k: string; l: string; tipo?: "texto" | "fecha" | "num" | "select" | "check" | "area";
  ancho?: boolean; mono?: boolean; sugerir?: string; opciones?: [string, string][]; solo?: boolean;
};

const COLORES: [string, string][] = [["ninguno", "Ninguno"], ["rojo", "Rojo"], ["azul", "Azul"], ["verde", "Verde"], ["amarillo", "Amarillo"], ["naranja", "Naranja"], ["morado", "Morado"]];

const BLOQUES: { id: string; titulo: string; icon: any; cols: string; campos: Campo[] }[] = [
  { id: "ident", titulo: "Identificación", icon: FolderOpen, cols: "sm:grid-cols-2 lg:grid-cols-4", campos: [
    { k: "_num", l: "Núm. expediente", solo: true, mono: true },
    { k: "fecha_inicio", l: "Fecha alta", tipo: "fecha" },
    { k: "fecha_cierre", l: "Fecha cierre", tipo: "fecha" },
    { k: "etapa", l: "Etapa", solo: true },
    { k: "descripcion", l: "Descripción", ancho: true },
    { k: "tipo", l: "Tipo", tipo: "select" },
    { k: "tipos_asunto", l: "Tipos de asunto", sugerir: "tipos_asunto" },
  ] },
  { id: "proc", titulo: "Procedimiento judicial", icon: Scale, cols: "sm:grid-cols-2 lg:grid-cols-3", campos: [
    { k: "tipo_proc", l: "Tipo de procedimiento", sugerir: "tipo_proc" },
    { k: "juzgado", l: "Juzgado / Tribunal", sugerir: "juzgado" },
    { k: "procurador", l: "Procurador propio", sugerir: "procurador" },
    { k: "nig", l: "N.I.G.", mono: true },
    { k: "num_autos", l: "Núm. autos", mono: true },
  ] },
  { id: "cuantia", titulo: "Cuantías económicas", icon: ClipboardList, cols: "sm:grid-cols-2 lg:grid-cols-4", campos: [
    { k: "cuantia_principal", l: "Cuantía principal", tipo: "num" },
    { k: "intereses", l: "Intereses", tipo: "num" },
    { k: "costas", l: "Costas", tipo: "num" },
    { k: "cuantia_total", l: "Cuantía total", tipo: "num", solo: true },
    { k: "importe", l: "Importe", tipo: "num" },
    { k: "indeterminado", l: "Indeterminada", tipo: "check" },
  ] },
  { id: "refs", titulo: "Contacto y referencias", icon: MoreHorizontal, cols: "sm:grid-cols-2 lg:grid-cols-4", campos: [
    { k: "persona_contacto", l: "Persona contacto" },
    { k: "contacto", l: "Contacto" },
    { k: "ref_propia", l: "Ref. propia", mono: true },
    { k: "ref_expediente", l: "Ref. expediente", mono: true },
    { k: "centro", l: "Centro", sugerir: "centro" },
    { k: "color", l: "Color", tipo: "select", opciones: COLORES },
  ] },
];

const num = (v: any) => { const n = parseFloat(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const euros = (v: any) => (v === null || v === undefined || v === "" ? "—" : Number(v).toLocaleString("es-ES", { style: "currency", currency: "EUR" }));
const fecha = (v: any) => {
  if (!v) return "—";
  const d = new Date(String(v).length === 10 ? `${v}T00:00:00` : v);
  return isNaN(d.getTime()) ? "—" : d.toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });
};
export const nigValido = (v: string) => !v.trim() || v.replace(/[\s.\-/]/g, "").length === 19 && /^\d+$/.test(v.replace(/[\s.\-/]/g, ""));
export const autosRaros = (v: string) => Boolean(v.trim()) && !/^\s*\d{1,7}\s*\/\s*\d{2,4}\s*$/.test(v);

/** Datos de contacto del cliente, los mismos que se ven en «Resumen». */
export type ContactoCliente = { nombre?: string | null; telefono?: string | null; email?: string | null };

export default function DatosExpediente({ exp, locked, editarTodo, onEditando, onPatch, onIrPartes, cliente }: {
  exp: any;
  /** Si el expediente no tiene contacto propio, se enseña el del cliente. */
  cliente?: ContactoCliente | null;
  locked?: boolean;
  /** Con el botón «Editar» de la cabecera: todos los bloques a la vez. */
  editarTodo?: number;
  onEditando: (si: boolean) => void;
  onPatch: (campos: Record<string, any>) => Promise<boolean>;
  onIrPartes: () => void;
}) {
  const { getToken } = useAuth();
  const [abiertos, setAbiertos] = useState<string[]>([]);
  const [form, setForm] = useState<Record<string, any>>({});
  const [guardando, setGuardando] = useState(false);
  const [sug, setSug] = useState<Record<string, string[]>>({});

  useEffect(() => { if (editarTodo && editarTodo > 0 && !locked) abrir(BLOQUES.map((b) => b.id)); }, [editarTodo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onEditando(abiertos.length > 0); }, [abiertos.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sugerencias del despacho, solo al empezar a editar.
  useEffect(() => {
    if (!abiertos.length) return;
    const campos = [...new Set(BLOQUES.filter((b) => abiertos.includes(b.id)).flatMap((b) => b.campos.map((c) => c.sugerir).filter(Boolean)))] as string[];
    campos.filter((c) => !sug[c]).forEach((c) => {
      apiFetch(`/api/expedientes/sugerencias?campo=${c}`, { getToken })
        .then((r) => setSug((s) => ({ ...s, [c]: (r?.data || []).map((x: any) => x.valor) }))).catch(() => {});
    });
  }, [abiertos.join(","), getToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const valor = (k: string) => {
    if (k === "_num") return `${exp.anio}/${exp.num_exp}`;
    const v = exp[k];
    if (k.startsWith("fecha_")) return v ? String(v).slice(0, 10) : "";
    if (["cuantia_principal", "intereses", "costas", "cuantia_total", "importe"].includes(k)) return v === null || v === undefined ? "" : String(v);
    if (k === "indeterminado") return Boolean(v);
    if (k === "color") return v || "ninguno";
    return v ?? "";
  };
  function abrir(ids: string[]) {
    setForm((f) => {
      const n = { ...f };
      BLOQUES.filter((b) => ids.includes(b.id)).forEach((b) => b.campos.forEach((c) => { if (!c.solo) n[c.k] = valor(c.k); }));
      return n;
    });
    setAbiertos((a) => [...new Set([...a, ...ids])]);
  }
  const cerrar = (id: string) => setAbiertos((a) => a.filter((x) => x !== id));
  const set = (k: string, v: any) => setForm((f) => ({ ...f, [k]: v }));

  const totalCalculado = useMemo(() => num(form.cuantia_principal ?? exp.cuantia_principal) + num(form.intereses ?? exp.intereses) + num(form.costas ?? exp.costas), [form, exp]);
  const errores = (ids: string[]) => {
    const e: Record<string, string> = {};
    if (ids.includes("proc") && !nigValido(String(form.nig || ""))) e.nig = t("El NIG tiene 19 dígitos.");
    if (ids.includes("ident") && !String(form.descripcion || "").trim()) e.descripcion = t("La descripción es obligatoria.");
    return e;
  };

  const guardar = async (ids: string[]) => {
    if (Object.keys(errores(ids)).length) return;
    const campos: Record<string, any> = {};
    BLOQUES.filter((b) => ids.includes(b.id)).forEach((b) => b.campos.forEach((c) => {
      if (c.solo) return;
      let v = form[c.k];
      if (c.tipo === "num") v = v === "" || v == null ? null : num(v);
      if (c.k === "nig" && v) v = String(v).replace(/[\s.\-/]/g, "");
      campos[c.k] = v;
    }));
    if (ids.includes("cuantia")) campos.cuantia_total = totalCalculado || null;
    setGuardando(true);
    const ok = await onPatch(campos);
    setGuardando(false);
    if (ok) setAbiertos((a) => a.filter((x) => !ids.includes(x)));
  };

  const inp = "w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100";
  const verValor = (c: Campo) => {
    if (c.k === "_num") return `${exp.anio}/${exp.num_exp}`;
    const v = exp[c.k];
    if (c.tipo === "fecha") return fecha(v);
    if (c.k === "cuantia_total" && (v === null || v === undefined || v === "")) { const s = num(exp.cuantia_principal) + num(exp.intereses) + num(exp.costas); return s ? euros(s) : "—"; }
    if (c.tipo === "num") return euros(v);
    if (c.tipo === "check") return v ? t("Sí") : t("No");
    if (c.k === "tipo") return v ? t(TIPOS[v]?.label || v) : "—";
    if (c.k === "color") return v && v !== "ninguno" ? t(COLORES.find(([k]) => k === v)?.[1] || v) : "—";
    return v || "—";
  };

  // «Persona contacto» y «Contacto» vacíos: los del cliente (como en «Resumen»).
  const verContacto = (c: Campo) => {
    if (!cliente || (c.k !== "persona_contacto" && c.k !== "contacto") || String(exp[c.k] || "").trim()) return null;
    const delCliente = <span className="ml-1.5 text-[10px] font-medium text-slate-400">{t("del cliente")}</span>;
    if (c.k === "persona_contacto") return cliente.nombre ? <p className="text-sm text-slate-800">{cliente.nombre}{delCliente}</p> : null;
    if (!cliente.telefono && !cliente.email) return null;
    return (
      <div className="space-y-0.5 text-sm">
        {cliente.telefono && <a href={`tel:${String(cliente.telefono).replace(/\s+/g, "")}`} className="block text-slate-800 hover:text-red-600">{cliente.telefono}{delCliente}</a>}
        {cliente.email && <a href={`mailto:${cliente.email}`} className="block truncate text-slate-800 hover:text-red-600" title={cliente.email}>{cliente.email}</a>}
      </div>
    );
  };

  const editarCampo = (c: Campo) => {
    const id = `exp-${c.k}`;
    if (c.solo) {
      if (c.k === "cuantia_total") return <p className="text-sm font-semibold text-slate-800 py-1.5">{euros(totalCalculado)} <span className="text-[11px] font-normal text-slate-400">({t("se calcula sola")})</span></p>;
      return <p className={`text-sm text-slate-600 py-1.5 ${c.mono ? "font-mono" : ""}`}>{c.k === "etapa" ? (exp.etapa || "—") : verValor(c)}</p>;
    }
    if (c.tipo === "select") return (
      <select id={id} value={form[c.k] ?? ""} onChange={(e) => set(c.k, e.target.value)} className={inp}>
        {(c.k === "tipo" ? tiposParaElegir(form.tipo).map(([k, v]) => [k, v.label] as [string, string]) : c.opciones || []).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
      </select>
    );
    if (c.tipo === "check") return (
      <label className="flex items-center gap-2 py-1.5 text-sm text-slate-600"><input id={id} type="checkbox" checked={Boolean(form[c.k])} onChange={(e) => set(c.k, e.target.checked)} className="accent-red-600" />{form[c.k] ? t("Sí") : t("No")}</label>
    );
    return (
      <>
        <input id={id} type={c.tipo === "fecha" ? "date" : c.tipo === "num" ? "number" : "text"} step={c.tipo === "num" ? "0.01" : undefined}
          value={form[c.k] ?? ""} onChange={(e) => set(c.k, e.target.value)} list={c.sugerir && sug[c.sugerir]?.length ? `sug-${c.k}` : undefined}
          placeholder={c.k === "persona_contacto" ? (cliente?.nombre || undefined) : c.k === "contacto" ? ([cliente?.telefono, cliente?.email].filter(Boolean).join(" · ") || undefined) : undefined}
          inputMode={c.k === "nig" ? "numeric" : undefined}
          className={`${inp} ${c.mono ? "font-mono" : ""}`} aria-invalid={Boolean(errores(["proc", "ident"])[c.k])} />
        {c.sugerir && sug[c.sugerir]?.length ? <datalist id={`sug-${c.k}`}>{sug[c.sugerir].map((s) => <option key={s} value={s} />)}</datalist> : null}
      </>
    );
  };

  return (
    <div className="space-y-4">
      {BLOQUES.map((b) => {
        const abierto = abiertos.includes(b.id);
        const errs = abierto ? errores([b.id]) : {};
        return (
          <section key={b.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
              <b.icon size={14} className="text-slate-400" />
              <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest flex-1">{t(b.titulo)}</h3>
              {!locked && !abierto && (
                <button type="button" onClick={() => abrir([b.id])} className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline" aria-label={t("Editar {bloque}", { bloque: t(b.titulo) })}>
                  <Pencil size={12} />{t("Editar")}
                </button>
              )}
            </div>
            <div className={`p-4 grid grid-cols-1 ${b.cols} gap-4`}>
              {b.campos.map((c) => (
                <div key={c.k} className={c.ancho ? "sm:col-span-2 lg:col-span-3" : ""}>
                  <label htmlFor={`exp-${c.k}`} className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{t(c.l)}</label>
                  {abierto ? editarCampo(c) : verContacto(c) ?? (
                    <p className={`text-sm text-slate-800 ${c.mono ? "font-mono" : ""} ${verValor(c) === "—" ? "text-slate-300" : ""}`}>{verValor(c)}</p>
                  )}
                  {abierto && errs[c.k] && <p className="mt-1 text-[11px] font-semibold text-red-600">{errs[c.k]}</p>}
                  {abierto && c.k === "num_autos" && autosRaros(String(form.num_autos || "")) && <p className="mt-1 text-[11px] text-amber-700">{t("Normalmente es número/año, p. ej. 1260/2026.")}</p>}
                  {!abierto && c.k === "nig" && exp.nig && !nigValido(String(exp.nig)) && <p className="mt-1 text-[11px] text-amber-700">{t("Revisa el NIG: debería tener 19 dígitos.")}</p>}
                </div>
              ))}
            </div>
            {abierto && (
              <div className="flex justify-end gap-2 border-t border-slate-100 px-4 py-2.5 bg-slate-50/60">
                <button type="button" onClick={() => cerrar(b.id)} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-slate-500 hover:text-slate-700"><X size={12} />{t("Cancelar")}</button>
                <button type="button" onClick={() => void guardar([b.id])} disabled={guardando || Object.keys(errs).length > 0}
                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50">
                  {guardando ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}{t("Guardar")}
                </button>
              </div>
            )}
          </section>
        );
      })}

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
          <Users size={14} className="text-slate-400" />
          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest flex-1">{t("Partes")}</h3>
          <button type="button" onClick={onIrPartes} className="text-xs font-bold text-red-600 hover:underline">{t("Ver y editar en Partes")}</button>
        </div>
        <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{t("Cliente")}</p>
            <p className="text-sm text-slate-800">{exp.cliente_nombre || <span className="text-slate-300">—</span>}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{t("Parte contraria")}</p>
            <p className="text-sm text-slate-800">{exp.contrario || <span className="text-slate-300">—</span>}</p>
          </div>
        </div>
      </section>

      {abiertos.length > 1 && (
        <div className="sticky bottom-3 z-10 flex justify-end">
          <button type="button" onClick={() => void guardar(abiertos)} disabled={guardando || Object.keys(errores(abiertos)).length > 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-bold text-white shadow-lg hover:bg-red-700 disabled:opacity-50">
            {guardando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{t("Guardar todo")}
          </button>
        </div>
      )}
    </div>
  );
}
