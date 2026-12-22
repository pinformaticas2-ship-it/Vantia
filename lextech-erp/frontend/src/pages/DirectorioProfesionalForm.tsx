import React, { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  ChevronLeft, Scale, Gavel, UserX, X, CheckCircle2, AlertTriangle, Loader2, Save,
  BadgeCheck, Building2, Phone, StickyNote, FolderOpen,
} from "lucide-react";
import { Spinner } from "../components/Spinner";
import { safeJson } from "../lib/api";
import AppSelect from "../components/AppSelect";
import { loadColegiosAbogados, getProvincias as getProvinciasAbogados, getColegiosDeProvincia, detectarProvinciaDeColegio } from "../lib/colegiosAbogados";
import type { ColegioAbogadosProvinciaData } from "../lib/colegiosAbogadosData";
import { loadColegiosProcuradores } from "../lib/colegiosProcuradores";
import { t } from '../lib/i18n';
import { AvisoChoqueFicha, juntar, type Choque, type Valores } from "../components/AvisoChoqueFicha";
import ExpedientesDeFicha from "../components/directorio/ExpedientesDeFicha";
import { formatearIban, ibanValido } from "../lib/iban";

// Para comparar nombres: sin tildes, mayúsculas ni espacios de más
const clave = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.,;]+/g, " ").replace(/\s+/g, " ").trim();

const EMPTY_FORM = {
  first_name: "", last_name: "", nif_cif: "", estado: "Alta",
  colegio: "", num_colegiado: "",
  despacho: "", address_street: "", address_cp: "", address_town: "", address_province: "", address_country: "España",
  email: "", website: "", phone_1: "", phone_2: "", phone_3: "", mobile: "", fax: "",
  notes: "",
  cuenta_consignaciones: "", codigo_repre: "", especialidad: "", turno_oficio: false,
};

// Ficha de la base de datos → valores del formulario
function aFormulario(p: any): typeof EMPTY_FORM {
  return {
    first_name: p.first_name || "", last_name: p.last_name || "", nif_cif: p.nif_cif || "", estado: p.estado || "Alta",
    colegio: p.colegio || "", num_colegiado: p.num_colegiado || "",
    despacho: p.despacho || "", address_street: p.address_street || "", address_cp: p.address_cp || "",
    address_town: p.address_town || "", address_province: p.address_province || "", address_country: p.address_country || "España",
    email: p.email || "", website: p.website || "",
    phone_1: p.phone_1 || "", phone_2: p.phone_2 || "", phone_3: p.phone_3 || "", mobile: p.mobile || "", fax: p.fax || "",
    notes: p.notes || "",
    cuenta_consignaciones: p.cuenta_consignaciones || "", codigo_repre: p.codigo_repre || "",
    especialidad: p.especialidad || "", turno_oficio: !!p.turno_oficio,
  };
}
// Para comparar en el aviso de choque, todo como texto
const aValores = (f: typeof EMPTY_FORM): Valores =>
  Object.fromEntries(Object.entries(f).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "true" : "false") : String(v ?? "")]));
const deValores = (v: Valores): typeof EMPTY_FORM => ({ ...aFormulario({ ...v, turno_oficio: v.turno_oficio === "true" }) });
const ETIQUETAS: Record<string, string> = {
  first_name: "Nombre", last_name: "Apellidos", nif_cif: "NIF / CIF", estado: "Estado", colegio: "Colegio", num_colegiado: "Nº Colegiado",
  despacho: "Despacho / Bufete", address_street: "Dirección", address_cp: "Código Postal", address_town: "Población",
  address_province: "Provincia", address_country: "País", email: "Correo Electrónico", website: "Página web",
  phone_1: "Teléfono 1", phone_2: "Teléfono 2", phone_3: "Teléfono 3", mobile: "Móvil", fax: "Fax", notes: "Notas",
  cuenta_consignaciones: "Cuenta de consignaciones", codigo_repre: "Código REPRE", especialidad: "Especialidad", turno_oficio: "Turno de oficio",
};

const lbl = "text-xs font-bold text-slate-500 uppercase tracking-wider";
const inputCls = "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-red-500 focus:border-red-500 transition-colors";

// ── Selector de Colegio de la Abogacía (Provincia → Colegio), con listado
// oficial (abogacia.es); si no se encuentra el colegio se puede escribir a mano.
function ColegioAbogadoField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [data, setData] = useState<ColegioAbogadosProvinciaData[] | null>(null);
  const [provincia, setProvincia] = useState("");
  const [modoManual, setModoManual] = useState(true);

  useEffect(() => {
    let cancelled = false;
    loadColegiosAbogados().then(d => {
      if (cancelled) return;
      setData(d);
      const detectado = detectarProvinciaDeColegio(d, value);
      if (detectado) { setProvincia(detectado.provincia); setModoManual(false); }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const provincias = data ? getProvinciasAbogados(data) : [];
  const colegios = data && provincia ? getColegiosDeProvincia(data, provincia) : [];
  const MANUAL = "__manual__";
  const colegioSeleccionado = colegios.includes(value) ? value : MANUAL;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        <AppSelect
          value={provincia}
          onChange={e => { setProvincia(e.target.value); setModoManual(true); onChange(""); }}
          disabled={!data}
          searchable
          searchPlaceholder="Buscar provincia..."
        >
          <option value="">{data ? t("— Provincia —") : t("Cargando...")}</option>
          {provincias.map(p => <option key={p} value={p}>{p}</option>)}
        </AppSelect>
        <AppSelect
          value={modoManual ? MANUAL : colegioSeleccionado}
          onChange={e => {
            if (e.target.value === MANUAL) { setModoManual(true); onChange(""); }
            else { setModoManual(false); onChange(e.target.value); }
          }}
          disabled={!provincia}
          searchable
          searchPlaceholder="Buscar colegio..."
        >
          <option value={MANUAL}>{provincia ? t("Escribir manualmente…") : t("Elige antes la provincia")}</option>
          {colegios.map(c => <option key={c} value={c}>{c}</option>)}
        </AppSelect>
      </div>
      {modoManual && (
        <input value={value} onChange={e => onChange(e.target.value)} placeholder={t("Nombre del colegio")} className={inputCls} />
      )}
      <p className="text-[10px] text-slate-400 leading-snug">{t("Listado oficial de Colegios de la Abogacía de España — si no encuentras el tuyo, escríbelo manualmente.")}</p>
    </div>
  );
}

// ── Selector de Colegio de Procuradores, con listado oficial (cgpe.es); la
// fuente no agrupa por provincia, así que es un único buscador con todos.
function ColegioProcuradorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [data, setData] = useState<string[] | null>(null);
  const [modoManual, setModoManual] = useState(true);
  const MANUAL = "__manual__";

  useEffect(() => {
    let cancelled = false;
    loadColegiosProcuradores().then(d => {
      if (cancelled) return;
      setData(d);
      if (d.includes(value)) setModoManual(false);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const colegioSeleccionado = data?.includes(value) ? value : MANUAL;

  return (
    <div className="flex flex-col gap-2">
      <AppSelect
        value={modoManual ? MANUAL : colegioSeleccionado}
        onChange={e => {
          if (e.target.value === MANUAL) { setModoManual(true); onChange(""); }
          else { setModoManual(false); onChange(e.target.value); }
        }}
        disabled={!data}
        searchable
        searchPlaceholder="Buscar colegio..."
      >
        <option value={MANUAL}>{data ? t("Escribir manualmente…") : t("Cargando...")}</option>
        {(data || []).map(c => <option key={c} value={c}>{c}</option>)}
      </AppSelect>
      {modoManual && (
        <input value={value} onChange={e => onChange(e.target.value)} placeholder={t("Nombre del colegio")} className={inputCls} />
      )}
      <p className="text-[10px] text-slate-400 leading-snug">{t("Listado oficial de Colegios de Procuradores de España — si no encuentras el tuyo, escríbelo manualmente.")}</p>
    </div>
  );
}

export default function DirectorioProfesionalForm({ tipo, singular }: {
  tipo: "PROCURADOR" | "ABOGADO" | "CONTRARIO";
  singular: string;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = !!id;
  const base = tipo === "PROCURADOR" ? "procuradores" : tipo === "CONTRARIO" ? "contrarios" : "abogados";
  const Icon = tipo === "PROCURADOR" ? Scale : tipo === "CONTRARIO" ? UserX : Gavel;
  // Las partes contrarias no son profesionales: sin colegiación ni despacho.
  const esContrario = tipo === "CONTRARIO";
  const backTo = `/dashboard/${base}`;

  // «Duplicar» en la lista: nueva ficha con el despacho, la dirección y el contacto de otra
  const location = useLocation();
  const copiaDe = !isEdit ? (location.state as any)?.copiaDe : null;
  const [form, setForm]           = useState(() => copiaDe
    ? { ...aFormulario(copiaDe), first_name: "", last_name: "", nif_cif: "", num_colegiado: "", codigo_repre: "", notes: "", estado: "Alta", mobile: "" }
    : EMPTY_FORM);
  const [loadingData, setLoadingData] = useState(isEdit);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState("");
  const [showSuccess, setShowSuccess] = useState(false);
  // Aviso de choque: la ficha tal como se abrió y cuándo se guardó por última vez
  const [cargada, setCargada] = useState<typeof EMPTY_FORM>(EMPTY_FORM);
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | null>(null);
  const [choque, setChoque] = useState<Choque | null>(null);

  useEffect(() => {
    if (!isEdit) return;
    let cancelled = false;
    (async () => {
      setLoadingData(true);
      setLoadError("");
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/directorio/${id}`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(res);
        if (!res.ok) throw new Error(d.error || t("No se pudo cargar el registro"));
        const p = d.data;
        if (!cancelled) {
          const valores = aFormulario(p);
          setForm(valores);
          setCargada(valores);
          setBaseUpdatedAt(p.updated_at || null);
        }
      } catch (e: any) {
        if (!cancelled) setLoadError(e.message || t("No se pudo cargar el registro"));
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isEdit, getToken]);

  // Fichas que ya existen, para avisar si se va a crear una repetida
  const [otras, setOtras] = useState<any[]>([]);
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/directorio?tipo=${tipo}`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(res);
        if (res.ok && !cancelado) setOtras((d.data || []).filter((p: any) => p.id !== id));
      } catch { /* sin aviso de repetidas */ }
    })();
    return () => { cancelado = true; };
  }, [getToken, tipo, id]);
  const repetida = useMemo(() => {
    const n = clave(`${form.first_name} ${form.last_name}`);
    const col = form.num_colegiado.trim();
    const nif = form.nif_cif.trim().toUpperCase();
    return otras.find(p =>
      (n.length > 3 && clave(`${p.first_name || ""} ${p.last_name || ""}`) === n)
      || (col && p.num_colegiado && String(p.num_colegiado).trim() === col && clave(p.colegio || "") === clave(form.colegio || ""))
      || (nif.length > 5 && String(p.nif_cif || "").trim().toUpperCase() === nif)) || null;
  }, [otras, form.first_name, form.last_name, form.num_colegiado, form.colegio, form.nif_cif]);
  const ibanOk = ibanValido(form.cuenta_consignaciones);
  const [nExp, setNExp] = useState<number | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const guardar = async (valores: typeof EMPTY_FORM, esperado: string | null) => {
    if (!valores.first_name.trim()) { setError(t("El nombre es obligatorio")); return; }
    setSaving(true);
    setError("");
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(isEdit ? `/api/directorio/${id}` : "/api/directorio", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...valores, tipo, ...(isEdit && esperado ? { expectedUpdatedAt: esperado } : {}) }),
      });
      const d = await safeJson(res);
      // Otra persona la guardó mientras tanto: preguntar en vez de pisar
      if (res.status === 409 && d?.conflict) { setChoque({ current: d.current, quien: d.quien, cuando: d.cuando, papelera: d.papelera }); return; }
      if (!res.ok) throw new Error(d.error || t("No se pudo guardar"));
      setShowSuccess(true);
      setTimeout(() => navigate(backTo), 700);
    } catch (e: any) {
      setError(e.message || t("No se pudo guardar"));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => { e.preventDefault(); void guardar(form, baseUpdatedAt); };

  // Respuestas al aviso de choque
  const suyos = choque && !choque.papelera ? aFormulario(choque.current) : null;
  const alJuntar = (ganan: "mios" | "suyos") => {
    if (!choque || !suyos) return;
    const juntos = deValores(juntar(aValores(cargada), aValores(form), aValores(suyos), ganan));
    const nuevaBase = choque.current.updated_at || null;
    setChoque(null); setForm(juntos); setCargada(suyos); setBaseUpdatedAt(nuevaBase);
    void guardar(juntos, nuevaBase);
  };
  const alVerSuyos = () => {
    if (!choque || !suyos) return;
    setForm(suyos); setCargada(suyos); setBaseUpdatedAt(choque.current.updated_at || null); setChoque(null);
  };

  if (loadingData) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <Spinner size="xl" label={t("Cargando {toLowerCase}...", { toLowerCase: t(singular).toLowerCase() })} />
    </div>
  );

  if (loadError) return (
    <div className="space-y-4 p-8">
      <Link to={backTo}>
        <button type="button" className="flex items-center gap-1.5 text-slate-500 hover:text-slate-800 text-xs font-semibold px-3 py-2 rounded-md bg-white border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all">
          <ChevronLeft size={13} />{" "}{t("Volver")}</button>
      </Link>
      <div className="peligro flex items-center gap-3 p-5 bg-red-50 border border-red-200 rounded-xl text-red-700">
        <AlertTriangle size={20} className="shrink-0" />
        <span className="text-sm">{loadError}</span>
      </div>
    </div>
  );

  return (
    <form onSubmit={handleSubmit} className="h-full flex flex-col overflow-hidden animate-page-in">
      {choque && (
        <AvisoChoqueFicha choque={choque} base={aValores(cargada)} mios={aValores(form)} suyos={suyos ? aValores(suyos) : {}}
          etiqueta={(k) => t(ETIQUETAS[k] || k)} onJuntar={alJuntar} onVerSuyos={alVerSuyos}
          onCerrar={() => { setChoque(null); if (choque.papelera) navigate(backTo); }} />
      )}

      {/* HEADER */}
      <div className="px-6 sm:px-8 py-5 bg-white border-b border-slate-200 flex-shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 animate-card-in">
        <div className="flex items-center gap-4">
          <Link to={backTo} className="shrink-0">
            <button type="button" className="flex items-center gap-1.5 text-slate-500 hover:text-slate-800 text-xs font-semibold px-3 py-2 rounded-md bg-white border border-transparent hover:border-slate-200 hover:bg-slate-50 transition-all">
              <ChevronLeft size={13} />{" "}{t("Volver")}</button>
          </Link>
          <div className="h-8 w-px bg-slate-200 hidden sm:block" />
          <div className="w-10 h-10 rounded-lg bg-red-50 text-red-600 flex items-center justify-center border border-red-100 flex-shrink-0">
            <Icon size={18} />
          </div>
          <div className="flex flex-col justify-center">
            <h1 className="text-xl font-extrabold text-slate-800 leading-none tracking-tight mb-0.5">
              {isEdit ? t("Editar {toLowerCase}", { toLowerCase: t(singular).toLowerCase() }) : (esContrario ? t("Nueva {x}", { x: t(singular).toLowerCase() }) : t("Nuevo {x}", { x: t(singular).toLowerCase() }))}
            </h1>
            <p className="text-[11px] font-medium text-slate-500">
              {copiaDe ? t("Copia del despacho y el contacto de {n}: escribe el nombre y revisa el resto", { n: `${copiaDe.first_name || ""} ${copiaDe.last_name || ""}`.trim() }) : isEdit ? t("Modifica los datos y pulsa Guardar cambios") : (esContrario ? t("Rellena la ficha de alta de la {x}", { x: t(singular).toLowerCase() }) : t("Rellena la ficha de alta del {x}", { x: t(singular).toLowerCase() }))}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {showSuccess && (
            <span className="flex items-center gap-1.5 text-emerald-600 text-xs font-semibold">
              <CheckCircle2 size={14} /> {isEdit ? t("¡Cambios guardados!") : t("¡Registrado!")}
            </span>
          )}
          {error && (
            <span className="peligro max-w-xs truncate flex items-center gap-1.5 text-red-600 text-xs">
              <AlertTriangle size={14} className="shrink-0" /> {error}
            </span>
          )}
          <Link to={backTo}>
            <button type="button" className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-md shadow-sm transition-colors">
              <X size={14} className="text-slate-400" />{" "}{t("Cancelar")}</button>
          </Link>
          <button type="submit" disabled={saving || showSuccess}
            className="flex items-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 border border-red-700 rounded-md shadow-sm transition-all active:scale-[0.98]">
            {saving
              ? <><Loader2 size={13} className="animate-spin" />{" "}{t("Guardando...")}</>
              : <><Save size={13} /> {isEdit ? t("Guardar cambios") : t("Guardar")}</>}
          </button>
        </div>
      </div>

      {/* BODY */}
      <main className="flex-1 min-h-0 overflow-y-auto p-6 sm:p-10 lg:p-12 bg-white animate-card-in-1">
        <div className="max-w-[900px] mx-auto flex flex-col gap-10">

          {/* IDENTIFICACIÓN */}
          <div>
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
              <Icon size={16} className="text-slate-400" />{" "}{t("Identificación")}</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6">
              <div className="flex flex-col gap-2">
                <label className={lbl}>{esContrario ? t("Nombre / Razón social *") : t("Nombre *")}</label>
                <input name="first_name" value={form.first_name} onChange={handleChange} className={inputCls} autoFocus />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Apellidos")}</label>
                <input name="last_name" value={form.last_name} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("NIF / CIF")}</label>
                <input name="nif_cif" value={form.nif_cif} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Estado")}</label>
                <select name="estado" value={form.estado} onChange={handleChange} className={inputCls}>
                  <option value="Alta">{t("Alta")}</option>
                  <option value="Baja">{t("Baja")}</option>
                </select>
              </div>
            </div>
            {repetida && (
              <p className="mt-4 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2 flex items-center gap-2">
                <AlertTriangle size={13} className="shrink-0" />
                <span>{t("Ya hay una ficha que parece la misma:")}{" "}<strong>{`${repetida.first_name || ""} ${repetida.last_name || ""}`.trim()}</strong>
                  {repetida.num_colegiado ? ` · ${t("Nº")} ${repetida.num_colegiado}` : ""}{repetida.estado === "Baja" ? ` (${t("Baja")})` : ""}.</span>
                <Link to={`/dashboard/${base}/${repetida.id}/edit`} className="ml-auto font-semibold underline whitespace-nowrap">{t("Abrir esa ficha")}</Link>
              </p>
            )}
          </div>

          {/* COLEGIACIÓN */}
          {!esContrario && (
          <div className="pt-8 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
              <BadgeCheck size={16} className="text-slate-400" />{" "}{t("Colegiación")}</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6">
              <div className="flex flex-col gap-2 md:col-span-2">
                <label className={lbl}>{t("Colegio")}</label>
                {tipo === "ABOGADO" ? (
                  <ColegioAbogadoField value={form.colegio} onChange={v => setForm(prev => ({ ...prev, colegio: v }))} />
                ) : (
                  <ColegioProcuradorField value={form.colegio} onChange={v => setForm(prev => ({ ...prev, colegio: v }))} />
                )}
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Nº Colegiado")}</label>
                <input name="num_colegiado" value={form.num_colegiado} onChange={handleChange} className={inputCls} />
              </div>
              {tipo === "PROCURADOR" ? (
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Código REPRE")}</label>
                  <input name="codigo_repre" value={form.codigo_repre} onChange={handleChange} placeholder={t("Identificador LexNET")} className={inputCls} />
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Especialidad")}</label>
                  <input name="especialidad" value={form.especialidad} onChange={handleChange} placeholder={t("Ej. Civil, Penal, Laboral...")} className={inputCls} />
                </div>
              )}
              {tipo === "PROCURADOR" ? (
                <div className="flex flex-col gap-2 md:col-span-3">
                  <label className={lbl}>{t("Cuenta de consignaciones (IBAN)")}</label>
                  <input name="cuenta_consignaciones" value={form.cuenta_consignaciones} onChange={handleChange}
                    onBlur={() => { if (ibanOk) setForm(prev => ({ ...prev, cuenta_consignaciones: formatearIban(prev.cuenta_consignaciones) })); }}
                    placeholder={t("ES00 0000 0000 0000 0000 0000")}
                    className={`${inputCls} font-mono ${ibanOk === false ? "border-amber-400 focus:border-amber-500 focus:ring-amber-400" : ""}`} />
                  {ibanOk === false && <p className="text-[11px] text-amber-700">{t("El IBAN no parece correcto: revisa los dígitos.")}</p>}
                  {ibanOk === true && <p className="text-[11px] text-emerald-700">{t("IBAN correcto")}</p>}
                </div>
              ) : (
                <div className="flex items-center gap-2 md:col-span-3 pt-1">
                  <input
                    type="checkbox"
                    id="turno_oficio"
                    checked={form.turno_oficio}
                    onChange={e => setForm(prev => ({ ...prev, turno_oficio: e.target.checked }))}
                    className="w-4 h-4 accent-red-600 cursor-pointer"
                  />
                  <label htmlFor="turno_oficio" className="text-sm text-slate-700 font-medium cursor-pointer select-none">{t("Está en turno de oficio")}</label>
                </div>
              )}
            </div>
          </div>
          )}

          {/* DIRECCIÓN */}
          <div className="pt-8 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
              <Building2 size={16} className="text-slate-400" /> {esContrario ? t("Dirección") : t("Despacho y dirección")}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6">
              {!esContrario && (
              <div className="flex flex-col gap-2 md:col-span-3">
                <label className={lbl}>{t("Despacho / Bufete")}</label>
                <input name="despacho" value={form.despacho} onChange={handleChange} className={inputCls} />
              </div>
              )}
              <div className="flex flex-col gap-2 md:col-span-3">
                <label className={lbl}>{t("Dirección")}</label>
                <input name="address_street" value={form.address_street} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Código Postal")}</label>
                <input name="address_cp" value={form.address_cp} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Población")}</label>
                <input name="address_town" value={form.address_town} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Provincia")}</label>
                <input name="address_province" value={form.address_province} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("País")}</label>
                <input name="address_country" value={form.address_country} onChange={handleChange} className={inputCls} />
              </div>
            </div>
          </div>

          {/* CONTACTO */}
          <div className="pt-8 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
              <Phone size={16} className="text-slate-400" />{" "}{t("Contacto")}</h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-x-8 gap-y-6">
              <div className="flex flex-col gap-2 md:col-span-2">
                <label className={lbl}>{t("Correo electrónico")}</label>
                <input type="email" name="email" value={form.email} onChange={handleChange} placeholder={t("nombre@despacho.com")} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Página web")}</label>
                <input name="website" value={form.website} onChange={handleChange} placeholder={t("www.despacho.com")} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Teléfono 1")}</label>
                <input name="phone_1" value={form.phone_1} onChange={handleChange} placeholder="900 000 000" className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Teléfono 2")}</label>
                <input name="phone_2" value={form.phone_2} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Teléfono 3")}</label>
                <input name="phone_3" value={form.phone_3} onChange={handleChange} className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Móvil")}</label>
                <input name="mobile" value={form.mobile} onChange={handleChange} placeholder="600 000 000" className={inputCls} />
              </div>
              <div className="flex flex-col gap-2">
                <label className={lbl}>{t("Fax")}</label>
                <input name="fax" value={form.fax} onChange={handleChange} className={inputCls} />
              </div>
            </div>
          </div>

          {/* NOTAS */}
          <div className="pt-8 border-t border-slate-100">
            <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-6 flex items-center gap-2">
              <StickyNote size={16} className="text-slate-400" />{" "}{t("Notas")}</h3>
            <div className="flex flex-col gap-2">
              <textarea name="notes" value={form.notes} onChange={handleChange} rows={3} className={inputCls} />
            </div>
          </div>

          {/* EXPEDIENTES DONDE APARECE */}
          {isEdit && id && (
            <div className="pt-8 border-t border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-2 flex items-center gap-2">
                <FolderOpen size={16} className="text-slate-400" />{" "}{t("Expedientes")}{nExp ? <span className="text-slate-400 font-semibold normal-case tracking-normal">· {nExp}</span> : null}</h3>
              <p className="text-[11px] text-slate-400 mb-4">{t("Expedientes en los que aparece con este nombre, y con qué papel.")}</p>
              <ExpedientesDeFicha fichaId={id} onCargados={setNExp} />
            </div>
          )}

        </div>
      </main>
    </form>
  );
}
