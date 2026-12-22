import React, { useContext, useEffect, useState, useRef, useCallback, useMemo } from "react";
import OportunidadesCliente from "../components/OportunidadesCliente";
import CorreosAdjuntos from "../components/CorreosAdjuntos";
import { IDIOMAS, nombreIdioma } from "../lib/idiomas";
import { createPortal } from "react-dom";
import { useParams, Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import { SidebarContext } from "../layouts/DashboardLayout";
import { Landmark,
  Edit3, Loader2, AlertCircle,
  Mail, Phone, MapPin, User, Briefcase,
  Calendar, Hash, FileText, Shield, StickyNote,
  Paperclip, Clock, AlertTriangle, CheckCircle2,
  Upload, Plus, Trash2, ChevronRight, Gavel,
  FolderOpen, Eye, Download, X, Check, Sparkles, ExternalLink,
  ScrollText, Receipt, Scale, UserCheck,
  MessageSquare, FileSignature, ShieldAlert, FilePlus,
  FilePlus2, Search, ChevronDown, ChevronRight as ChevronR,
  Banknote, TrendingUp, TrendingDown, BadgeEuro, Link2, Calculator,
} from "lucide-react";
import { safeJson, resolveApiUrl, resolveUploadUrl } from "../lib/api";
import { useAutoRefresh } from "../lib/useAutoRefresh";
import { FilesTabPanel } from "../components/FilesTabPanel";
import { EtapaSelect } from "../components/EtapaSelect";
import BackButton from "../components/BackButton";
import { Spinner } from "../components/Spinner";
import { aviso, confirmar } from "../lib/avisos";
import { useAvisoSalida } from "../lib/borradores";
import { t, t as tr, tn } from '../lib/i18n';
import { formatearIban, ibanValido } from '../lib/iban';
import { estadoCliente } from '../lib/estadoCliente';
import { traducirActividad } from "../lib/actividad";
import { AvisoChoqueFicha, aTexto, juntarObjetos, type Choque } from "../components/AvisoChoqueFicha";
import CuentaCliente from "../components/CuentaCliente";

// Cliente de la base de datos → valores del formulario de edición
const formDesdeCliente = (c: any): Record<string, any> => ({
    first_name: c.first_name || "",
    last_name: c.last_name || "",
    commercial_name: c.commercial_name || "",
    type: c.type || "CLIENTE",
    client_status: c.client_status || "Alta",
    document_type: c.document_type || "DNI",
    nif_cif: c.nif_cif || "",
    legal_nature: c.legal_nature || "",
    gender: c.gender || "",
    birth_date: c.birth_date ? c.birth_date.slice(0, 10) : "",
    nationality: c.nationality || "",
    expedition_country: c.expedition_country || "",
    address_street: c.address_street || "",
    address_town: c.address_town || "",
    address_cp: c.address_cp || "",
    address_province: c.address_province || "",
    address_country: c.address_country || "",
    email: c.email || "",
    phone_1: c.phone_1 || "",
    phone_mobile: c.phone_mobile || "",
    phone_2: c.phone_2 || "",
    phone_3: c.phone_3 || "",
    phone_fax: c.phone_fax || "",
    website: c.website || "",
    date_alta: c.date_alta ? c.date_alta.slice(0, 10) : "",
    date_baja: c.date_baja ? c.date_baja.slice(0, 10) : "",
    lopd: c.lopd || "",
    commercial_communications: c.commercial_communications || "",
    idioma: c.idioma || "es",
    center: c.center || "",
    iban: c.iban || "",
    bic: c.bic || "",
    mandato_numero: c.mandato_numero || "",
    mandato_fecha: c.mandato_fecha ? String(c.mandato_fecha).slice(0, 10) : "",
    referencia_cliente: c.referencia_cliente || "",
  });
// Nombres de los campos para el aviso de «otra persona lo ha cambiado»
const ETIQUETAS_CLIENTE: Record<string, string> = {
  first_name: "Nombre", last_name: "Apellidos", commercial_name: "Nombre comercial", type: "Tipo", client_status: "Estado",
  document_type: "Tipo de documento", nif_cif: "NIF / CIF", legal_nature: "Naturaleza jurídica", gender: "Sexo",
  birth_date: "Fecha de nacimiento", nationality: "Nacionalidad", expedition_country: "País de expedición",
  address_street: "Dirección", address_town: "Población", address_cp: "Código Postal", address_province: "Provincia",
  address_country: "País", email: "Correo Electrónico", phone_1: "Teléfono 1", phone_mobile: "Móvil", phone_2: "Teléfono 2",
  phone_3: "Teléfono 3", phone_fax: "Fax", website: "Página web", date_alta: "Fecha de alta", date_baja: "Fecha de baja",
  lopd: "LOPD", commercial_communications: "Comunicaciones comerciales", idioma: "Idioma", center: "Centro",
  iban: "IBAN", bic: "BIC", mandato_numero: "Nº de mandato", mandato_fecha: "Fecha del mandato", referencia_cliente: "Referencia del cliente",
};

// ── helpers ───────────────────────────────────────────────────
const statusColor: Record<string, string> = {
  Alta:       "bg-emerald-100 text-emerald-700",
  Baja:       "bg-red-100 text-red-700",
  Suspendido: "bg-amber-100 text-amber-700",
  Potencial:  "bg-blue-100 text-blue-700",
};
const typeColor: Record<string, string> = {
  CLIENTE:   "bg-slate-100 text-slate-700",
  CONTRARIO: "bg-red-100 text-red-700",
  JUZGADO:   "bg-blue-100 text-blue-700",
  PERITO:    "bg-purple-100 text-purple-700",
  PROVEEDOR: "bg-amber-100 text-amber-700",
};

const Section = ({ title, icon: Icon, children }: any) => (
  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
      <Icon size={14} className="text-slate-400" />
      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{title}</h3>
    </div>
    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
      {children}
    </div>
  </div>
);

const Field = ({ label, value, mono = false }: { label: string; value?: string | null; mono?: boolean }) => (
  <div>
    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">{label}</p>
    <p className={`text-sm text-slate-700 font-medium ${mono ? "font-mono" : ""}`}>
      {value || <span className="text-slate-300 font-normal">—</span>}
    </p>
  </div>
);

const EI = "w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm text-slate-700 bg-white focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100";

const EF = ({ label, children }: { label: string; mono?: boolean; children: React.ReactNode }) => (
  <div>
    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">{label}</p>
    {children}
  </div>
);

const Indicador = ({ label, value, color = "text-slate-700" }: any) => (
  <div className="flex justify-between items-center py-1.5 border-b border-slate-100 last:border-0">
    <span className="text-xs text-slate-500">{label}</span>
    <span className={`text-xs font-bold ${color}`}>{value}</span>
  </div>
);

function launchOfficeUrl(url: string) {
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function encodeVantiaPayload(payload: unknown) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

// ── Tabs ──────────────────────────────────────────────────────
const TABS = [
  { id: "perfil",      label: "Perfil",         icon: User },
  { id: "expedientes", label: "Expedientes",     icon: Briefcase },
  { id: "adjuntos",    label: "Adjuntos",        icon: Paperclip },
  { id: "correos",     label: "Correos adjuntos", icon: Mail },
  { id: "agenda",      label: "Agenda",          icon: Calendar },
  { id: "tareas",      label: "Tareas / Plazos", icon: AlertTriangle },
  { id: "economico",   label: "Económico",       icon: Banknote },
  { id: "notas",       label: "Notas",           icon: StickyNote },
  { id: "historial",   label: "Historial",       icon: Clock },
];

// ── Tab: Perfil ───────────────────────────────────────────────
function TabPerfil({ client, formatDate, age }: any) {
  return (
    <div className="space-y-4">
      <Section title={t("Identificación")} icon={User}>
        <Field label={t("Tipo documento")}      value={client.document_type} />
        <Field label={t("NIF / CIF")}           value={client.nif_cif} mono />
        <Field label={t("Naturaleza jurídica")} value={client.legal_nature} />
        <Field label={t("Sexo")}                value={client.gender === "M" ? "Masculino" : client.gender === "F" ? "Femenino" : client.gender} />
        <Field label={t("Fecha nacimiento")}    value={formatDate(client.birth_date)} />
        <Field label={t("Edad")}                value={age !== null ? t("{n} años", { n: age }) : null} />
        <Field label={t("Nacionalidad")}        value={client.nationality} />
        <Field label={t("País expedición")}     value={client.expedition_country} />
        {client.dni_image_url && (
          <div className="col-span-2 md:col-span-3">
            <p className="text-xs font-medium text-slate-500 mb-1.5">{t("Foto del documento")}</p>
            <a
              href={resolveUploadUrl(client.dni_image_url) || undefined}
              target="_blank"
              rel="noreferrer"
              title={t("Ver a tamaño completo")}
              className="inline-block rounded-xl overflow-hidden border border-slate-200 shadow-sm hover:shadow-md transition-shadow"
            >
              <img src={resolveUploadUrl(client.dni_image_url) || undefined} alt={t("Documento de identidad")} className="h-28 w-auto object-cover" />
            </a>
          </div>
        )}
      </Section>

      <Section title={t("Dirección")} icon={MapPin}>
        <div className="col-span-2 md:col-span-3">
          <Field label={t("Dirección")} value={client.address_street} />
        </div>
        <Field label={t("Población")}     value={client.address_town} />
        <Field label={t("Código postal")} value={client.address_cp} />
        <Field label={t("Provincia")}     value={client.address_province} />
        <Field label={t("País")}          value={client.address_country} />
      </Section>

      <Section title={t("Contacto")} icon={Phone}>
        <div className="col-span-2 md:col-span-3">
          <Field label={t("Correo electrónico")} value={client.email} />
        </div>
        <Field label={t("Teléfono")}   value={client.phone_1} />
        <Field label={t("Móvil")}      value={client.phone_mobile} />
        <Field label={t("Teléfono 2")} value={client.phone_2} />
        <Field label={t("Teléfono 3")} value={client.phone_3} />
        <Field label={t("Fax")}        value={client.phone_fax} />
        <Field label={t("Web")}        value={client.website} />
      </Section>

      <Section title={t("Datos bancarios y referencia")} icon={Landmark}>
        <Field label={t("IBAN")}                       value={client.iban} />
        <Field label={t("BIC / SWIFT")}                value={client.bic} />
        <Field label={t("Nº mandato SEPA")}            value={client.mandato_numero} />
        <Field label={t("Fecha mandato")}              value={formatDate(client.mandato_fecha)} />
        <Field label={t("Referencia del cliente")}     value={client.referencia_cliente} />
      </Section>

      <Section title={t("Administración")} icon={Shield}>
        <Field label={t("Estado")}                     value={client.client_status ? estadoCliente(client.client_status) : client.client_status} />
        <Field label={t("Fecha alta")}                 value={formatDate(client.date_alta)} />
        <Field label={t("Fecha baja")}                 value={formatDate(client.date_baja)} />
        <Field label={t("LOPD")}                       value={client.lopd} />
        <Field label={t("Comunicaciones comerciales")} value={client.commercial_communications} />
        <Field label={t("Idioma de comunicación")}     value={nombreIdioma(client.idioma)} />
        <Field label={t("Centro")}                     value={client.center} />
        <Field label={t("Alta por")}                   value={client.created_by} />
        <Field label={t("Fecha registro")}             value={formatDate(client.created_at)} />
      </Section>
    </div>
  );
}

// ── Tab: Expedientes ──────────────────────────────────────────
const ESTADO_COLOR: Record<string, string> = {
  abierto:    "bg-emerald-100 text-emerald-700",
  cerrado:    "bg-slate-100   text-slate-500",
  suspendido: "bg-amber-100   text-amber-700",
  archivado:  "bg-red-100     text-red-600",
};
const TIPO_SHORT: Record<string, string> = {
  judicial:         "JUDICIAL",
  extrajudicial:    "EXTRAJUDICIAL",
  monitorio:        "MONITORIO",
  obligacion_hacer: "OBLIG. HACER",
  prejudicial:      "PREJUDICIAL",
  diligencias:      "DILIGENCIAS",
  penal:            "PENAL",
  laboral:          "LABORAL",
  contencioso:      "CONTENCIOSO",
  otro:             "OTRO",
};

function TabExpedientes({ clientId, clientName }: { clientId: string; clientName?: string }) {
  const { getToken } = useAuth();
  const navigate     = useNavigate();
  const [expedientes, setExpedientes] = useState<any[]>([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState<string | null>(null);
  const [showLinkModal, setShowLinkModal] = useState(false);

  const loadExpedientes = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes?clienteId=${clientId}&limit=200`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(t("Error {status}", { status: res.status }));
      const data = await res.json();
      setExpedientes(data.data || []);
    } catch (e: any) {
      if (!silent) setError(e?.message || t("Error al cargar expedientes"));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [clientId, getToken]);

  useEffect(() => { loadExpedientes(); }, [loadExpedientes]);

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <Spinner size="xl" />
    </div>
  );

  if (error) return (
    <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 text-center text-rose-700 text-sm">{error}</div>
  );

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <p className="text-sm text-slate-500">
          {expedientes.length}{" "}{t("expediente")}{expedientes.length !== 1 ? "s" : ""}{" "}{t("vinculado")}{expedientes.length !== 1 ? "s" : ""}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-sm active:scale-95 transition-all"
          >
            <Link2 size={15} />{" "}{t("Vincular expediente")}</button>
          <Link
            to="/dashboard/expedientes?nuevo=1"
            className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm active:scale-95 transition-all"
          >
            <Plus size={15} />{" "}{t("Nuevo expediente")}</Link>
        </div>
      </div>

      {expedientes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-16 flex flex-col items-center gap-3 text-slate-400">
          <Gavel size={40} className="opacity-20" />
          <p className="font-medium text-sm">{t("No hay expedientes vinculados")}</p>
          <p className="text-xs text-slate-300">{t("Crea un expediente nuevo o vincula uno ya existente")}</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-left">
            <thead className="bg-slate-50 border-b border-slate-100">
              <tr>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Referencia")}</th>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Asunto")}</th>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Tipo")}</th>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Estado")}</th>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden lg:table-cell">{t("Contrario")}</th>
                <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden lg:table-cell">{t("Apertura")}</th>
                <th className="px-4 py-3 w-8"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {expedientes.map((exp: any) => (
                <tr
                  key={exp.id}
                  onClick={() => window.open(`/dashboard/expedientes/${exp.id}`, "_blank")}
                  className="hover:bg-slate-50/70 transition-colors cursor-pointer group"
                >
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs font-bold text-red-700">
                      {exp.anio}/{String(exp.num_exp).padStart(3, "0")}
                    </span>
                    {exp.ref_propia && (
                      <span className="block text-[10px] text-slate-400 font-normal">{exp.ref_propia}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 max-w-[220px]">
                    <span className="text-sm font-medium text-slate-800 line-clamp-1">{exp.descripcion || "—"}</span>
                    {exp.vinculo_rol && (
                      <span className="mt-0.5 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700" title={t("Este cliente interviene en el expediente; el titular es {n}", { n: exp.cliente_nombre || "—" })}>
                        {t(exp.vinculo_rol)} · {t("titular: {n}", { n: exp.cliente_nombre || "—" })}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                      {TIPO_SHORT[exp.tipo] || exp.tipo || "—"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ESTADO_COLOR[exp.estado] || "bg-slate-100 text-slate-500"}`}>
                      {exp.estado?.charAt(0).toUpperCase() + exp.estado?.slice(1)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500 hidden lg:table-cell max-w-[160px]">
                    <span className="truncate block">{exp.contrario || <span className="text-slate-300">—</span>}</span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-400 whitespace-nowrap hidden lg:table-cell">
                    {exp.fecha_inicio ? new Date(exp.fecha_inicio).toLocaleDateString("es-ES") : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <ChevronRight size={14} className="text-slate-300 group-hover:text-red-400 transition-colors inline" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showLinkModal && (
        <LinkExpedienteModal
          clientId={clientId}
          clientName={clientName}
          linkedIds={new Set(expedientes.map((e: any) => e.id))}
          onClose={() => setShowLinkModal(false)}
          onLinked={() => { setShowLinkModal(false); loadExpedientes(true); }}
        />
      )}
    </div>
  );
}

// ── Modal: vincular un expediente ya existente a este cliente ──────────
function LinkExpedienteModal({
  clientId, clientName, linkedIds, onClose, onLinked,
}: {
  clientId: string;
  clientName?: string;
  linkedIds: Set<string>;
  onClose: () => void;
  onLinked: () => void;
}) {
  const { getToken } = useAuth();
  const [query, setQuery]             = useState("");
  const [searching, setSearching]     = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchError, setSearchError] = useState("");
  const [linkError, setLinkError]     = useState("");
  const [savingId, setSavingId]       = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const searchExpedientes = useCallback(async (term: string) => {
    try {
      setSearching(true);
      setSearchError("");
      const token = await getToken({ skipCache: true });
      const url = term.trim()
        ? `/api/expedientes?limit=100&q=${encodeURIComponent(term.trim())}`
        : `/api/expedientes?limit=100`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudieron buscar expedientes"));
      setSearchResults((data.data || []).filter((item: any) => !linkedIds.has(item.id)));
    } catch (e: any) {
      setSearchResults([]);
      setSearchError(e?.message || t("No se pudieron buscar expedientes"));
    } finally {
      setSearching(false);
    }
  }, [getToken, linkedIds]);

  useEffect(() => {
    setHasSearched(true);
    searchExpedientes("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setHasSearched(true);
      searchExpedientes(query);
    }, 380);
    return () => { if (debounceRef.current) clearTimeout(debounceRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prevOverflow; };
  }, []);

  const handleLink = async (expedienteId: string) => {
    try {
      setSavingId(expedienteId);
      setLinkError("");
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/${expedienteId}/cliente`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ cliente_id: clientId }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudo vincular el expediente"));
      onLinked();
    } catch (e: any) {
      setLinkError(e?.message || t("No se pudo vincular el expediente"));
    } finally {
      setSavingId(null);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/40 backdrop-blur-sm px-4" onClick={onClose}>
      <div className="w-full max-w-2xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">{t("Vincular expediente")}</p>
            <h3 className="text-lg font-bold text-slate-900">{t("Asociar un expediente a")}{" "}{clientName || t("este cliente")}</h3>
          </div>
          <button type="button" onClick={onClose} className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-colors">
            <X size={16} />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="relative">
            <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={t("Buscar por referencia, descripción, NIG, juzgado...")}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-11 pr-4 py-3 text-sm text-slate-700 placeholder:text-slate-400 outline-none transition-colors focus:border-slate-300 focus:bg-white"
            />
          </div>

          {searchError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{searchError}</div>
          )}
          {linkError && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{linkError}</div>
          )}

          <div className="rounded-2xl border border-slate-200 overflow-hidden">
            {!hasSearched || searching ? (
              <div className="flex items-center justify-center px-5 py-12 bg-slate-50/60">
                <Spinner size="sm" muted label={t("Buscando expedientes...")} />
              </div>
            ) : searchResults.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 bg-slate-50/60 text-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-300">
                  <AlertCircle size={20} />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-600">{t("Sin resultados")}</p>
                  <p className="mt-0.5 text-xs text-slate-400">{t("Prueba con otra búsqueda o revisa si ya están vinculados.")}</p>
                </div>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 border-b border-slate-200">
                  <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                    {searchResults.length} {searchResults.length === 1 ? t("expediente encontrado") : t("expedientes encontrados")}
                  </span>
                </div>
                <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
                  {searchResults.map((item: any) => {
                    const ref = item.ref_expediente || `${item.anio}/${item.num_exp}`;
                    const meta = [item.tipo_proc, item.juzgado].filter(Boolean).join(" · ");
                    const hasOtherClient = item.cliente_id && item.cliente_id !== clientId;
                    return (
                      <div key={item.id} className="group flex items-center gap-4 px-4 py-3.5 hover:bg-blue-50/40 transition-colors bg-white">
                        <div className="shrink-0 h-9 w-9 rounded-xl bg-slate-100 group-hover:bg-white group-hover:border group-hover:border-slate-200 flex items-center justify-center text-slate-400 transition-all">
                          <Scale size={15} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[11px] font-bold bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">{ref}</span>
                            <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase ${ESTADO_COLOR[item.estado] || "bg-slate-100 text-slate-500"}`}>
                              {item.estado || t("abierto")}
                            </span>
                          </div>
                          {item.descripcion && (
                            <p className="mt-1 text-sm font-semibold text-slate-800 truncate">{item.descripcion}</p>
                          )}
                          {meta && <p className="mt-0.5 text-[11px] text-slate-400 truncate">{meta}</p>}
                          {hasOtherClient && (
                            <p className="mt-1 text-[11px] font-semibold text-amber-600 flex items-center gap-1">
                              <AlertTriangle size={10} />{" "}{t("Ya vinculado a")}{" "}{item.cliente_nombre || t("otro cliente")}{" "}{t("— se reasignará")}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLink(item.id)}
                          disabled={savingId === item.id}
                          className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
                        >
                          {savingId === item.id ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}{t("Vincular")}</button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Tab: Historial ────────────────────────────────────────────
interface ActividadEntry {
  id: string;
  user_id: string;
  user_name: string;
  avatar_url?: string | null;
  action_type: string;
  created_at: string;
}

const activityAvatarUrl = (url?: string | null) => {
  if (!url) return null;
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) return url;
  return url.startsWith("/") ? url : `/${url}`;
};

function activityInitials(name?: string | null) {
  const safeName = name && !/^user_[A-Za-z0-9]+$/.test(name) ? name : "Usuario";
  return safeName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("") || "U";
}

// Ícono y color según tipo de movimiento
function actividadMeta(action: string): { dot: string; badge: string; label: string; detail: string } {
  const lower = action.toLowerCase();
  const colonIdx = action.indexOf(":");
  const label  = colonIdx >= 0 ? action.slice(0, colonIdx).trim() : action;
  const detail = colonIdx >= 0 ? action.slice(colonIdx + 1).trim() : "";

  if (lower.startsWith("nuevo cliente"))     return { dot: "bg-emerald-500", badge: "bg-emerald-100 text-emerald-700", label, detail };
  if (lower.startsWith("datos del cliente")) return { dot: "bg-sky-500",     badge: "bg-sky-100 text-sky-700",         label, detail };
  if (lower.startsWith("archivo subido"))    return { dot: "bg-blue-500",    badge: "bg-blue-100 text-blue-700",        label, detail };
  if (lower.startsWith("archivo eliminado")) return { dot: "bg-red-400",     badge: "bg-red-100 text-red-600",          label, detail };
  if (lower.startsWith("documento creado"))  return { dot: "bg-indigo-500",  badge: "bg-indigo-100 text-indigo-700",    label, detail };
  if (lower.startsWith("nota añadida"))      return { dot: "bg-amber-500",   badge: "bg-amber-100 text-amber-700",      label, detail };
  if (lower.startsWith("nota eliminada"))    return { dot: "bg-orange-400",  badge: "bg-orange-100 text-orange-700",    label, detail };
  return                                            { dot: "bg-slate-400",   badge: "bg-slate-100 text-slate-600",      label, detail };
}

function TabHistorial({ clientId }: { clientId: string }) {
  const { getToken } = useAuth();
  const [actividades, setActividades] = useState<ActividadEntry[]>([]);
  const [loading, setLoading]         = useState(true);
  const [refreshing, setRefreshing]   = useState(false);
  const [error, setError]             = useState<string | null>(null);
  const lastFetchRef                  = useRef<number>(0);

  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" })
      + " · " + d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  };

  // Carga silenciosa (sin mostrar spinner) para polling
  const fetchActividades = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/activity/client/${clientId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (data.success) {
        setActividades(data.data);
        lastFetchRef.current = Date.now();
      } else {
        setError(data.error || t("Error al cargar el historial"));
      }
    } catch (e: any) {
      setError(e.message || t("Error de red"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [clientId, getToken]);

  // Carga inicial
  useEffect(() => { fetchActividades(true); }, [fetchActividades]);

  // Polling cada 10 segundos como fallback
  useEffect(() => {
    const id = setInterval(() => fetchActividades(false), 10000);
    return () => clearInterval(id);
  }, [fetchActividades]);

  // Actualización instantánea cuando se hace una acción en la página
  useEffect(() => {
    const handler = () => fetchActividades(false);
    window.addEventListener('historial-changed', handler);
    return () => window.removeEventListener('historial-changed', handler);
  }, [fetchActividades]);

  // Refresh al recuperar foco de ventana
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - lastFetchRef.current > 10000) fetchActividades(false);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [fetchActividades]);

  return (
    <div className="space-y-3">
      {/* Cabecera */}
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">
          {loading ? t("Cargando…") : t("{length} movimiento{v} registrado{v2}", { length: actividades.length, v: actividades.length !== 1 ? "s" : "", v2: actividades.length !== 1 ? "s" : "" })}
        </p>
        <button
          onClick={() => fetchActividades(false)}
          disabled={loading || refreshing}
          className="text-xs text-slate-400 hover:text-slate-600 flex items-center gap-1 transition-colors disabled:opacity-50"
        >
          <Loader2 size={12} className={(loading || refreshing) ? "animate-spin" : ""} />{" "}{t("Actualizar")}</button>
      </div>

      {/* Línea de tiempo */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-14 flex flex-col items-center gap-3 text-slate-400">
            <Spinner size="lg" muted />
            <p className="text-sm">{t("Cargando historial…")}</p>
          </div>
        ) : error ? (
          <div className="p-10 flex flex-col items-center gap-2 text-red-400">
            <AlertCircle size={26} className="opacity-60" />
            <p className="text-sm font-medium">{error}</p>
            <button onClick={() => fetchActividades(true)} className="peligro text-xs text-red-500 underline mt-1">{t("Reintentar")}</button>
          </div>
        ) : actividades.length === 0 ? (
          <div className="p-14 flex flex-col items-center gap-3 text-slate-300">
            <Clock size={36} className="opacity-60" />
            <p className="text-sm font-medium text-slate-400">{t("Sin movimientos registrados")}</p>
            <p className="text-xs text-slate-400">{t("Los movimientos aparecerán aquí automáticamente")}</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-50">
            {actividades.map((a, idx) => {
              const { dot, badge, label, detail } = actividadMeta(a.action_type);
              const displayName = a.user_name && !/^user_[A-Za-z0-9]+$/.test(a.user_name) ? a.user_name : "Usuario";
              const avatarUrl = activityAvatarUrl(a.avatar_url);
              return (
                <div key={a.id} className="flex items-start gap-4 px-5 py-3.5 hover:bg-slate-50/60 transition-colors">
                  {/* Línea vertical + punto */}
                  <div className="flex flex-col items-center pt-1 shrink-0">
                    <span className={`w-2.5 h-2.5 rounded-full ${dot} shrink-0`} />
                    {idx < actividades.length - 1 && (
                      <span className="w-px flex-1 bg-slate-100 mt-1" style={{ minHeight: 16 }} />
                    )}
                  </div>
                  {/* Contenido */}
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${badge}`}>{traducirActividad(label)}</span>
                      {detail && <span className="text-sm text-slate-700 truncate">{detail}</span>}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">{fmtDate(a.created_at)}</p>
                  </div>
                  {/* Usuario */}
                  <div className="hidden md:flex items-center gap-2 shrink-0 pt-0.5">
                    {avatarUrl ? (
                      <img src={avatarUrl} alt={displayName} className="h-7 w-7 rounded-full object-cover border border-slate-200" />
                    ) : (
                      <div className="h-7 w-7 rounded-full bg-red-100 text-red-700 text-[10px] font-bold flex items-center justify-center border border-red-200">
                        {activityInitials(displayName)}
                      </div>
                    )}
                    <span className="text-[11px] text-slate-400">
                      {displayName}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Tab: Notas ────────────────────────────────────────────────
// ── Tab: Notas ─────────────────────────────────────────────────
interface Nota {
  id: string;
  content: string;
  category: string;
  priority: string;
  color: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

function TabNotas({ clientId }: { clientId: string }) {
  const { getToken } = useAuth();
  const [notas, setNotas] = useState<Nota[]>([]);
  const [nueva, setNueva] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [categoria, setCategoria] = useState("general");
  const [prioridad, setPrioridad] = useState("normal");
  const [color, setColor] = useState("#FCD34D");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Helper: cabeceras con token JWT de Clerk
  const authHeaders = async (): Promise<Record<string, string>> => {
    const token = await getToken({ skipCache: true });
    return {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    };
  };

  // Colores disponibles para las notas
  const colores = [
    { nombre: "Amarillo", valor: "#FCD34D" },
    { nombre: "Rojo", valor: "#FECACA" },
    { nombre: "Verde", valor: "#BBFBCC" },
    { nombre: "Azul", valor: "#BFDBFE" },
    { nombre: "Rosa", valor: "#FBCFE8" },
    { nombre: "Púrpura", valor: "#E9D5FF" },
  ];

  const categorias = [
    { nombre: "General", valor: "general" },
    { nombre: "Urgente", valor: "urgente" },
    { nombre: "Seguimiento", valor: "seguimiento" },
    { nombre: "Recordatorio", valor: "recordatorio" },
    { nombre: "Comercial", valor: "comercial" },
    { nombre: "Legal", valor: "legal" },
    { nombre: "Otro", valor: "otro" },
  ];

  const prioridades = [
    { nombre: "Baja", valor: "baja" },
    { nombre: "Normal", valor: "normal" },
    { nombre: "Alta", valor: "alta" },
    { nombre: "Urgente", valor: "urgente" },
  ];

  // Cargar notas
  const cargarNotas = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const headers = await authHeaders();
      const response = await fetch(`/api/entities/${clientId}/notes`, { headers });
      if (response.ok) {
        const data = await response.json();
        setNotas(data.data || []);
      } else if (!silent) {
        console.error("Error cargando notas:", response.statusText);
      }
    } catch (error) {
      if (!silent) console.error("Error cargando notas:", error);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    if (clientId) cargarNotas();
  }, [clientId, cargarNotas]);

  // Auto-refrescar notas cada 30s
  useAutoRefresh(() => cargarNotas(true), { intervalMs: 30_000, enabled: !!clientId });

  // Agregar nueva nota
  const addNota = async () => {
    if (!nueva.trim()) return;
    setSaving(true);
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/entities/${clientId}/notes`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          content: nueva.trim(),
          category: categoria,
          priority: prioridad,
          color: color,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        setNotas(prev => [data.data, ...prev]);
        window.dispatchEvent(new CustomEvent('historial-changed'));
        setNueva("");
        setCategoria("general");
        setPrioridad("normal");
        setColor("#FCD34D");
      } else {
        console.error("Error guardando nota:", response.statusText);
      }
    } catch (error) {
      console.error("Error guardando nota:", error);
    } finally {
      setSaving(false);
    }
  };

  // Editar nota
  const startEdit = (nota: Nota) => {
    setEditingId(nota.id);
    setEditContent(nota.content);
  };

  const saveEdit = async (notaId: string) => {
    if (!editContent.trim()) return;
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/entities/${clientId}/notes/${notaId}`, {
        method: "PUT",
        headers,
        body: JSON.stringify({ content: editContent.trim() }),
      });

      if (response.ok) {
        const data = await response.json();
        setNotas(prev => prev.map(n => n.id === notaId ? data.data : n));
        setEditingId(null);
        setEditContent("");
      }
    } catch (error) {
      console.error("Error editando nota:", error);
    }
  };

  // Eliminar nota — muestra modal de confirmación
  const deleteNota = (notaId: string) => setConfirmDeleteId(notaId);

  const confirmDeleteNota = async () => {
    if (!confirmDeleteId) return;
    const notaId = confirmDeleteId;
    setConfirmDeleteId(null);
    try {
      const headers = await authHeaders();
      const response = await fetch(`/api/entities/${clientId}/notes/${notaId}`, {
        method: "DELETE",
        headers,
      });
      if (response.ok) {
        setNotas(prev => prev.filter(n => n.id !== notaId));
        window.dispatchEvent(new CustomEvent('historial-changed'));
      }
    } catch (error) {
      console.error("Error eliminando nota:", error);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Spinner size="xl" muted />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Nueva nota */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Nueva nota")}</p>
        <textarea
          value={nueva}
          onChange={e => setNueva(e.target.value)}
          placeholder={t("Escribe una nota sobre este cliente…")}
          rows={3}
          className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100"
        />

        {/* Opciones de personalización */}
        <div className="grid grid-cols-3 gap-3">
          {/* Categoría */}
          <div>
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">{t("Categoría")}</label>
            <select
              value={categoria}
              onChange={e => setCategoria(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:border-red-400"
            >
              {categorias.map(c => <option key={c.valor} value={c.valor}>{c.nombre}</option>)}
            </select>
          </div>

          {/* Prioridad */}
          <div>
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">{t("Prioridad")}</label>
            <select
              value={prioridad}
              onChange={e => setPrioridad(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs bg-white focus:outline-none focus:border-red-400"
            >
              {prioridades.map(p => <option key={p.valor} value={p.valor}>{p.nombre}</option>)}
            </select>
          </div>

          {/* Color */}
          <div>
            <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1">{t("Color")}</label>
            <div className="flex gap-1">
              {colores.map(c => (
                <button
                  key={c.valor}
                  onClick={() => setColor(c.valor)}
                  className={`h-8 w-8 rounded-lg border-2 transition-all ${color === c.valor ? "border-slate-900" : "border-transparent"}`}
                  style={{ backgroundColor: c.valor }}
                  title={c.nombre}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            onClick={addNota}
            disabled={saving || !nueva.trim()}
            className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 rounded-xl active:scale-95 transition-all"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}{t("Guardar nota")}</button>
        </div>
      </div>

      {/* Lista notas */}
      {notas.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center gap-3 text-slate-400">
          <StickyNote size={36} className="opacity-20" />
          <p className="text-sm font-medium">{t("No hay notas todavía")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notas.map(n => (
            <div key={n.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden" style={{ borderLeft: `4px solid ${n.color}` }}>
              <div className="p-4 space-y-2">
                {/* Badges */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                    {categorias.find(c => c.valor === n.category)?.nombre || n.category}
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    n.priority === "urgente" ? "bg-rose-100 text-rose-600" :
                    n.priority === "alta" ? "bg-orange-100 text-orange-600" :
                    n.priority === "normal" ? "bg-blue-100 text-blue-600" :
                    "bg-slate-100 text-slate-600"
                  }`}>
                    {prioridades.find(p => p.valor === n.priority)?.nombre || n.priority}
                  </span>
                </div>

                {/* Contenido */}
                {editingId === n.id ? (
                  <textarea
                    value={editContent}
                    onChange={e => setEditContent(e.target.value)}
                    className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-red-400"
                    rows={3}
                  />
                ) : (
                  <p className="text-sm text-slate-800 leading-relaxed">{n.content}</p>
                )}

                {/* Meta */}
                <p className="text-[10px] text-slate-400">
                  {n.created_by && !/^user_[A-Za-z0-9]+$/.test(n.created_by) ? n.created_by : t("Usuario")} · {new Date(n.created_at).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                </p>

                {/* Acciones */}
                <div className="flex gap-2 justify-end pt-2">
                  {editingId === n.id ? (
                    <>
                      <button
                        onClick={() => saveEdit(n.id)}
                        className="px-3 py-1 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg transition-all"
                      >{t("Guardar")}</button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1 text-xs font-bold text-slate-600 hover:text-slate-900 transition-all"
                      >{t("Cancelar")}</button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => startEdit(n)}
                        className="p-1 text-neutral-300 hover:text-red-600 transition-colors"
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        onClick={() => deleteNota(n.id)}
                        className="peligro p-1 text-slate-300 hover:text-red-500 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ── Modal confirmación borrar nota ── */}
      {confirmDeleteId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
          onClick={() => setConfirmDeleteId(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                  <Trash2 size={18} className="peligro text-red-600" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">{t("Eliminar nota")}</h3>
                  <p className="text-sm text-slate-500 mt-0.5">{t("Esta acción no se puede deshacer.")}</p>
                </div>
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => setConfirmDeleteId(null)}
                  className="flex-1 px-4 py-2 text-sm font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >{t("Cancelar")}</button>
                <button
                  onClick={confirmDeleteNota}
                  className="flex-1 px-4 py-2 text-sm font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors"
                >{t("Eliminar")}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Tab: Tareas / Plazos ──────────────────────────────────────
// ── Formulario inline de nueva tarea ──────────────────────────
interface TareaForm {
  titulo: string; descripcion: string; plazo: string; fecha_aviso: string;
  estado: string; prioridad: string; expediente: string;
  tipo: string; juzgado: string; num_proc: string;
  importe: string; notas: string; etapa: string;
}
const TAREA_EMPTY: TareaForm = {
  titulo: "", descripcion: "", plazo: "", fecha_aviso: "",
  estado: "pendiente", prioridad: "media", expediente: "",
  tipo: "otro", juzgado: "", num_proc: "",
  importe: "", notas: "", etapa: "",
};

const TIPO_CONFIG: Record<string, { label: string; color: string }> = {
  plazo_procesal: { label: "Plazo Procesal",  color: "bg-red-100 text-red-700" },
  vista_juicio:   { label: "Vista / Juicio",  color: "bg-purple-100 text-purple-700" },
  notificacion:   { label: "Notificación",    color: "bg-blue-100 text-blue-700" },
  reunion:        { label: "Reunión",         color: "bg-green-100 text-green-700" },
  escrito:        { label: "Escrito",         color: "bg-indigo-100 text-indigo-700" },
  gestion:        { label: "Gestión",         color: "bg-amber-100 text-amber-700" },
  pago:           { label: "Pago / Factura",  color: "bg-emerald-100 text-emerald-700" },
  llamada:        { label: "Llamada",         color: "bg-teal-100 text-teal-700" },
  diligencia:     { label: "Diligencia",      color: "bg-orange-100 text-orange-700" },
  otro:           { label: "Otro",            color: "bg-slate-100 text-slate-500" },
};

function TabTareas({ clientId, autoOpen = false, initialTaskType = "" }: { clientId: string; autoOpen?: boolean; initialTaskType?: string }) {
  const { getToken } = useAuth();
  const [tareas, setTareas]       = useState<any[]>([]);
  const [loading, setLoading]     = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [showForm, setShowForm]   = useState(false);
  const [form, setForm]           = useState<TareaForm>(TAREA_EMPTY);
  const [saving, setSaving]       = useState(false);
  const [editId, setEditId]       = useState<string | null>(null);
  const [editForm, setEditForm]   = useState<TareaForm>(TAREA_EMPTY);
  const [filter, setFilter]       = useState<"todas"|"pendiente"|"urgente"|"completada">("todas");
  const [filterTipo, setFilterTipo]     = useState("");
  const [filterPrio, setFilterPrio]     = useState("");
  const [filterVencidas, setFilterVencidas] = useState(false);
  const [search, setSearch]             = useState("");
  const [confirmDeleteTareaId, setConfirmDeleteTareaId] = useState<string | null>(null);

  useEffect(() => {
    if (!autoOpen) return;
    setShowForm(true);
    setEditId(null);
    setForm(prev => ({
      ...TAREA_EMPTY,
      tipo: initialTaskType || prev.tipo || "otro",
    }));
  }, [autoOpen, initialTaskType]);

  const estadoStyle: Record<string, string> = {
    pendiente:  "bg-amber-100 text-amber-700",
    urgente:    "bg-rose-100 text-rose-700",
    completada: "bg-emerald-100 text-emerald-700",
  };
  const estadoLabel: Record<string, string> = {
    pendiente: "Pendiente", urgente: "Urgente", completada: "Completada",
  };
  const prioridadStyle: Record<string, string> = {
    alta: "text-red-500", media: "text-amber-500", baja: "text-slate-400",
  };

  const fetchTareas = useCallback(async () => {
    setFetchError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/tasks/client/${clientId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await safeJson(res);
      if (res.ok) setTareas(data.data || []);
      else setFetchError(data.error || t("Error al cargar tareas"));
    } catch (e: any) {
      setFetchError(e.message || t("Error de conexión con el servidor"));
    } finally { setLoading(false); }
  }, [clientId, getToken]);

  useEffect(() => { fetchTareas(); }, [fetchTareas]);

  const handleCreate = async () => {
    if (!form.titulo.trim()) return;
    setSaving(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/tasks/client/${clientId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
      });
      const data = await safeJson(res);
      if (res.ok) {
        setTareas(prev => [data.data, ...prev]);
        setForm(TAREA_EMPTY);
        setShowForm(false);
        window.dispatchEvent(new CustomEvent('historial-changed'));
      }
    } finally { setSaving(false); }
  };

  const handleToggleEstado = async (t: any) => {
    const nuevoEstado = t.estado === "completada" ? "pendiente" : "completada";
    setTareas(prev => prev.map(x => x.id === t.id ? { ...x, estado: nuevoEstado } : x));
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/tasks/${t.id}/estado`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ estado: nuevoEstado }),
      });
      if (!res.ok) throw new Error();
      window.dispatchEvent(new CustomEvent('historial-changed'));
    } catch {
      setTareas(prev => prev.map(x => x.id === t.id ? { ...x, estado: t.estado } : x));
    }
  };

  const handleDelete = (id: string) => setConfirmDeleteTareaId(id);

  const confirmDeleteTarea = async () => {
    if (!confirmDeleteTareaId) return;
    const id = confirmDeleteTareaId;
    setConfirmDeleteTareaId(null);
    const token = await getToken({ skipCache: true });
    const res = await fetch(`/api/tasks/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) {
      setTareas(prev => prev.filter(x => x.id !== id));
      window.dispatchEvent(new CustomEvent('historial-changed'));
    }
  };

  const startEdit = (t: any) => {
    setEditId(t.id);
    setEditForm({
      titulo:      t.titulo || "",
      descripcion: t.descripcion || "",
      plazo:       t.plazo ? t.plazo.slice(0, 10) : "",
      fecha_aviso: t.fecha_aviso ? t.fecha_aviso.slice(0, 10) : "",
      estado:      t.estado,
      prioridad:   t.prioridad,
      expediente:  t.expediente || "",
      tipo:        t.tipo || "otro",
      juzgado:     t.juzgado || "",
      num_proc:    t.num_proc || "",
      importe:     t.importe != null ? String(t.importe) : "",
      notas:       t.notas || "",
      etapa:       t.etapa || "",
    });
  };

  const saveEdit = async () => {
    if (!editId || !editForm.titulo.trim()) return;
    setSaving(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/tasks/${editId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(editForm),
      });
      const data = await safeJson(res);
      if (res.ok) {
        setTareas(prev => prev.map(x => x.id === editId ? data.data : x));
        setEditId(null);
      }
    } finally { setSaving(false); }
  };

  // Compara solo fechas de calendario (no el instante exacto): así una tarea con
  // vencimiento "hoy" no aparece vencida horas antes de que el día termine.
  const todayYMD = () => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  };
  const isVencida = (t: any) => t.plazo && t.estado !== "completada" && String(t.plazo).slice(0, 10) < todayYMD();
  const fmtPlazo = (d: string) => {
    if (!d) return null;
    return new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" });
  };
  const visible = tareas.filter(t => {
    if (filter !== "todas" && t.estado !== filter) return false;
    if (filterTipo && t.tipo !== filterTipo) return false;
    if (filterPrio && t.prioridad !== filterPrio) return false;
    if (filterVencidas && !isVencida(t)) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = [t.titulo, t.descripcion, t.expediente, t.juzgado, t.num_proc, t.created_by]
        .filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (loading) return (
    <div className="flex items-center justify-center py-16">
      <Spinner size="md" muted />
    </div>
  );

  if (fetchError) return (
    <div className="bg-red-50 border border-red-200 rounded-xl p-6 flex flex-col items-center gap-3 text-center">
      <AlertCircle size={28} className="text-red-400" />
      <div>
        <p className="text-sm font-semibold text-red-700">{t("No se pudieron cargar las tareas")}</p>
        <p className="text-xs text-red-500 mt-1">{fetchError}</p>
      </div>
      <button onClick={fetchTareas}
        className="mt-1 px-4 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors">{t("Reintentar")}</button>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Cabecera */}
      <div className="space-y-2">
        {/* Fila 1: estado + botón nueva */}
        <div className="flex flex-wrap justify-between items-center gap-3">
          <div className="flex gap-1 bg-slate-100 rounded-xl p-1 text-xs">
            {(["todas","pendiente","urgente","completada"] as const).map(f => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1.5 rounded-lg font-semibold capitalize transition-colors ${filter === f ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                {f === "todas"      ? t("Todas ({length})", { length: tareas.length }) :
                 f === "pendiente"  ? t("Pendientes ({length})", { length: tareas.filter(x => x.estado === "pendiente").length }) :
                 f === "urgente"    ? t("Urgentes ({length})", { length: tareas.filter(x => x.estado === "urgente").length }) :
                                     t("Completadas ({length})", { length: tareas.filter(x => x.estado === "completada").length })}
              </button>
            ))}
          </div>
          <button onClick={() => { setShowForm(v => !v); setForm(TAREA_EMPTY); }}
            className="flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-red-700 hover:bg-red-800 rounded-xl shadow-sm active:scale-95 transition-all">
            <Plus size={15} />{" "}{t("Nueva tarea")}</button>
        </div>

        {/* Fila 2: búsqueda + tipo + prioridad + vencidas */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Búsqueda */}
          <div className="relative flex-1 min-w-[160px]">
            <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={search} onChange={e => setSearch(e.target.value)}
              placeholder={t("Buscar tarea…")}
              className="w-full pl-7 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-red-400 bg-white"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500">
                <X size={11} />
              </button>
            )}
          </div>

          {/* Tipo */}
          <select value={filterTipo} onChange={e => setFilterTipo(e.target.value)}
            className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 focus:outline-none focus:border-red-400 bg-white text-slate-600">
            <option value="">{t("Todos los tipos")}</option>
            {Object.entries(TIPO_CONFIG).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>

          {/* Prioridad */}
          <div className="flex gap-1">
            {[["", "Todas"], ["alta", "Alta"], ["media", "Media"], ["baja", "Baja"]].map(([val, label]) => (
              <button key={val} onClick={() => setFilterPrio(val)}
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                  filterPrio === val
                    ? val === "alta"  ? "bg-red-600 text-white"
                    : val === "media" ? "bg-amber-500 text-white"
                    : val === "baja"  ? "bg-slate-500 text-white"
                    : "bg-slate-700 text-white"
                    : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                }`}>
                {label}
              </button>
            ))}
          </div>

          {/* Vencidas */}
          <button onClick={() => setFilterVencidas(v => !v)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
              filterVencidas ? "bg-red-100 text-red-700 border border-red-200" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
            }`}>
            <AlertTriangle size={11} />{" "}{t("Vencidas")}</button>

          {/* Limpiar filtros */}
          {(filterTipo || filterPrio || filterVencidas || search) && (
            <button onClick={() => { setFilterTipo(""); setFilterPrio(""); setFilterVencidas(false); setSearch(""); }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors">
              <X size={11} />{" "}{t("Limpiar")}</button>
          )}
        </div>
      </div>

      {/* Formulario nueva tarea */}
      {showForm && (
        <div className="bg-white border border-red-200 rounded-xl p-5 space-y-4 shadow-sm">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Nueva tarea / plazo")}</p>

          {/* Título */}
          <input value={form.titulo} onChange={e => setForm(p => ({ ...p, titulo: e.target.value }))}
            placeholder={t("Título de la tarea *")} autoFocus
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />

          {/* Descripción */}
          <textarea value={form.descripcion} onChange={e => setForm(p => ({ ...p, descripcion: e.target.value }))}
            placeholder={t("Descripción / instrucciones (opcional)")} rows={2}
            className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100" />

          {/* Fila 1: Tipo + Fecha límite + Estado + Prioridad */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="col-span-2 md:col-span-1">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Tipo de tarea")}</label>
              <select value={form.tipo} onChange={e => setForm(p => ({ ...p, tipo: e.target.value }))}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5">
                {Object.entries(TIPO_CONFIG).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Fecha límite")}</label>
              <input type="date" value={form.plazo} onChange={e => setForm(p => ({ ...p, plazo: e.target.value }))}
                min={new Date().toISOString().split('T')[0]}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Estado")}</label>
              <select value={form.estado} onChange={e => setForm(p => ({ ...p, estado: e.target.value }))}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5">
                <option value="pendiente">{t("Pendiente")}</option>
                <option value="urgente">{t("Urgente")}</option>
                <option value="completada">{t("Completada")}</option>
              </select>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Prioridad")}</label>
              <select value={form.prioridad} onChange={e => setForm(p => ({ ...p, prioridad: e.target.value }))}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5">
                <option value="alta">{t("Alta@@prioridad")}</option>
                <option value="media">{t("Media@@prioridad")}</option>
                <option value="baja">{t("Baja@@prioridad")}</option>
              </select>
            </div>
          </div>

          {/* Fila 2: Expediente + Juzgado/Tribunal + Nº Procedimiento */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Expediente")}</label>
              <input value={form.expediente} onChange={e => setForm(p => ({ ...p, expediente: e.target.value }))}
                placeholder={t("EXP-2024-001")}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Juzgado / Tribunal")}</label>
              <input value={form.juzgado} onChange={e => setForm(p => ({ ...p, juzgado: e.target.value }))}
                placeholder={t("Juzgado de 1ª Instancia nº 3")}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("Nº Procedimiento")}</label>
              <input value={form.num_proc} onChange={e => setForm(p => ({ ...p, num_proc: e.target.value }))}
                placeholder="123/2024"
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
            </div>
          </div>

          {/* Fila 3: Fecha aviso + Importe */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("🔔 Fecha de aviso")}</label>
              <input type="date" value={form.fecha_aviso} onChange={e => setForm(p => ({ ...p, fecha_aviso: e.target.value }))}
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
              <p className="text-[10px] text-slate-400 mt-0.5">{t("Recordatorio antes del plazo límite")}</p>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("💶 Importe (€)")}</label>
              <input type="number" step="0.01" min="0" value={form.importe}
                onChange={e => setForm(p => ({ ...p, importe: e.target.value }))}
                placeholder="0,00"
                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-red-400 mt-0.5" />
              <p className="text-[10px] text-slate-400 mt-0.5">{t("Para pagos, honorarios, tasas...")}</p>
            </div>
          </div>

          {/* Fila 4: Etapa + Notas internas */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("🏷️ Etapa")}</label>
              <EtapaSelect value={form.etapa} onChange={v => setForm(p => ({ ...p, etapa: v }))} getToken={getToken} />
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{t("📝 Notas internas")}</label>
              <textarea value={form.notas} onChange={e => setForm(p => ({ ...p, notas: e.target.value }))}
                rows={2} placeholder={t("Observaciones internas, apuntes del letrado...")}
                className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm resize-none focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 mt-0.5" />
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <button onClick={() => setShowForm(false)}
              className="px-4 py-1.5 text-sm font-semibold text-slate-500 hover:text-slate-700 transition-colors">{t("Cancelar")}</button>
            <button onClick={handleCreate} disabled={saving || !form.titulo.trim()}
              className="flex items-center gap-2 px-5 py-1.5 text-sm font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg active:scale-95 transition-all">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}{" "}{t("Guardar tarea")}</button>
          </div>
        </div>
      )}

      {/* Lista de tareas */}
      {visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-14 flex flex-col items-center gap-3 text-slate-400">
          <CheckCircle2 size={36} className="opacity-20" />
          <p className="font-medium text-sm">
            {(search || filterTipo || filterPrio || filterVencidas) ? t("No hay tareas con esos filtros") : filter !== "todas" ? t("Sin tareas en estado \"{filter}\"", { filter: filter }) : t("Sin tareas")}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map(t => (
            <div key={t.id}
              className={`bg-white border rounded-xl p-4 flex items-start gap-3 transition-colors ${
                t.estado === "completada" ? "border-slate-100 opacity-60" :
                isVencida(t) ? "border-red-200 bg-red-50/30" : "border-slate-200 hover:border-slate-300"
              }`}>

              {/* Checkbox */}
              <button onClick={() => handleToggleEstado(t)}
                className={`mt-0.5 h-4 w-4 rounded border-2 shrink-0 flex items-center justify-center transition-colors ${
                  t.estado === "completada" ? "bg-emerald-500 border-emerald-500" : "border-slate-300 hover:border-red-400"
                }`}>
                {t.estado === "completada" && <CheckCircle2 size={10} className="text-white" />}
              </button>

              {/* Contenido */}
              {editId === t.id ? (
                <div className="flex-1 space-y-3">
                  {/* Título */}
                  <input value={editForm.titulo} onChange={e => setEditForm(p => ({ ...p, titulo: e.target.value }))}
                    placeholder={tr("Título *")}
                    className="w-full border border-slate-200 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-red-400" />
                  {/* Descripción */}
                  <textarea value={editForm.descripcion} onChange={e => setEditForm(p => ({ ...p, descripcion: e.target.value }))}
                    rows={2} placeholder={tr("Descripción")}
                    className="w-full border border-slate-200 rounded-lg px-3 py-1.5 text-sm resize-none focus:outline-none focus:border-red-400" />
                  {/* Fila 1 */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Tipo")}</p>
                      <select value={editForm.tipo} onChange={e => setEditForm(p => ({ ...p, tipo: e.target.value }))}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400">
                        {Object.entries(TIPO_CONFIG).map(([k, v]) => (
                          <option key={k} value={k}>{v.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Fecha límite")}</p>
                      <input type="date" value={editForm.plazo} onChange={e => setEditForm(p => ({ ...p, plazo: e.target.value }))}
                        min={new Date().toISOString().split('T')[0]}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Estado")}</p>
                      <select value={editForm.estado} onChange={e => setEditForm(p => ({ ...p, estado: e.target.value }))}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400">
                        <option value="pendiente">{tr("Pendiente")}</option>
                        <option value="urgente">{tr("Urgente")}</option>
                        <option value="completada">{tr("Completada")}</option>
                      </select>
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Prioridad")}</p>
                      <select value={editForm.prioridad} onChange={e => setEditForm(p => ({ ...p, prioridad: e.target.value }))}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400">
                        <option value="alta">{tr("Alta@@prioridad")}</option>
                        <option value="media">{tr("Media@@prioridad")}</option>
                        <option value="baja">{tr("Baja@@prioridad")}</option>
                      </select>
                    </div>
                  </div>
                  {/* Fila 2 */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Expediente")}</p>
                      <input value={editForm.expediente} onChange={e => setEditForm(p => ({ ...p, expediente: e.target.value }))}
                        placeholder={tr("EXP-2024-001")}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Juzgado / Tribunal")}</p>
                      <input value={editForm.juzgado} onChange={e => setEditForm(p => ({ ...p, juzgado: e.target.value }))}
                        placeholder={tr("Juzgado de 1ª Instancia nº 3")}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("Nº Procedimiento")}</p>
                      <input value={editForm.num_proc} onChange={e => setEditForm(p => ({ ...p, num_proc: e.target.value }))}
                        placeholder="123/2024"
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                  </div>
                  {/* Fila 3: Aviso + Importe */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("🔔 Fecha de aviso")}</p>
                      <input type="date" value={editForm.fecha_aviso} onChange={e => setEditForm(p => ({ ...p, fecha_aviso: e.target.value }))}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("💶 Importe (€)")}</p>
                      <input type="number" step="0.01" min="0" value={editForm.importe}
                        onChange={e => setEditForm(p => ({ ...p, importe: e.target.value }))}
                        placeholder="0,00"
                        className="w-full border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:border-red-400" />
                    </div>
                  </div>
                  {/* Etapa + Notas internas */}
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("🏷️ Etapa")}</p>
                      <EtapaSelect value={editForm.etapa} onChange={v => setEditForm(p => ({ ...p, etapa: v }))} getToken={getToken} />
                    </div>
                    <div>
                      <p className="text-[9px] font-bold text-slate-400 uppercase mb-0.5">{tr("📝 Notas internas")}</p>
                      <textarea value={editForm.notas} onChange={e => setEditForm(p => ({ ...p, notas: e.target.value }))}
                        rows={2} placeholder={tr("Observaciones internas...")}
                        className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs resize-none focus:outline-none focus:border-red-400" />
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setEditId(null)} className="px-3 py-1 text-xs text-slate-500 hover:text-slate-700">{tr("Cancelar")}</button>
                    <button onClick={saveEdit} disabled={saving}
                      className="px-4 py-1 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg disabled:opacity-50">
                      {saving ? tr("Guardando…") : tr("Guardar")}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex-1 min-w-0">
                  {/* Título */}
                  <p className={`text-sm font-semibold mb-1.5 ${t.estado === "completada" ? "line-through text-slate-400" : "text-slate-800"}`}>
                    {t.titulo}
                  </p>

                  {/* Descripción */}
                  {t.descripcion && (
                    <p className="text-xs text-slate-500 mb-2 line-clamp-2 leading-relaxed">{t.descripcion}</p>
                  )}

                  {/* Badges de tipo + estado + prioridad */}
                  <div className="flex flex-wrap items-center gap-1.5 mb-2">
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                      TIPO_CONFIG[t.tipo]?.color || "bg-slate-100 text-slate-500 border-slate-200"
                    }`}>
                      {TIPO_CONFIG[t.tipo]?.label || tr("Otro")}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${estadoStyle[t.estado]}`}>
                      {estadoLabel[t.estado]}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                      t.prioridad === "alta"  ? "bg-red-50 text-red-600 border-red-200" :
                      t.prioridad === "media" ? "bg-amber-50 text-amber-600 border-amber-200" :
                                               "bg-slate-50 text-slate-400 border-slate-200"
                    }`}>
                      ↑ {t.prioridad}
                    </span>
                  </div>

                  {/* Metadatos */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px]">
                    {/* Fecha límite — siempre visible */}
                    <span className={`flex items-center gap-1 font-medium ${isVencida(t) ? "text-red-600" : t.plazo ? "text-slate-400" : "text-slate-300"}`}>
                      <Calendar size={10} />
                      {t.plazo ? (
                        <>{fmtPlazo(t.plazo)}{isVencida(t) && <span className="font-bold text-red-600 ml-1">{tr("VENCIDA")}</span>}</>
                      ) : tr("Sin fecha límite")}
                    </span>
                    {/* Fecha de creación */}
                    <span className="flex items-center gap-1 text-slate-300">
                      <Clock size={10} />{" "}{tr("Creada")}{" "}{new Date(t.created_at).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })}
                    </span>
                    {t.expediente && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <Briefcase size={10} /> {t.expediente}
                      </span>
                    )}
                    {t.num_proc && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <Hash size={10} /> {t.num_proc}
                      </span>
                    )}
                    {t.juzgado && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <Gavel size={10} /> {t.juzgado}
                      </span>
                    )}
                    {t.fecha_aviso && (
                      <span className={`flex items-center gap-1 font-medium ${new Date(t.fecha_aviso) < new Date() && t.estado !== 'completada' ? 'text-amber-600' : 'text-slate-400'}`}>{tr("🔔 Aviso:")}{" "}{fmtPlazo(t.fecha_aviso)}
                      </span>
                    )}
                    {t.importe != null && Number(t.importe) > 0 && (
                      <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                        💶 {Number(t.importe).toLocaleString('es-ES', { minimumFractionDigits: 2 })} €
                      </span>
                    )}
                    {t.etapa && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-100">
                        🏷️ {t.etapa}
                      </span>
                    )}
                    {t.created_by && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <User size={10} /> {/^user_[A-Za-z0-9]+$/.test(t.created_by) ? tr("Usuario") : t.created_by}
                      </span>
                    )}
                  </div>
                  {/* Notas internas */}
                  {t.notas && (
                    <div className="mt-2 px-2 py-1.5 bg-amber-50 border border-amber-100 rounded-lg text-[11px] text-amber-800 leading-relaxed">
                      <span className="font-bold">{tr("📝 Nota:")}{" "}</span>{t.notas}
                    </div>
                  )}
                </div>
              )}

              {/* Acciones — siempre visibles */}
              {editId !== t.id && (
                <div className="flex flex-col items-end gap-1.5 shrink-0 ml-2">
                  <button onClick={() => startEdit(t)}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors">
                    <Edit3 size={12} />{" "}{tr("Editar")}</button>
                  <button onClick={() => handleDelete(t.id)}
                    className="peligro flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors">
                    <Trash2 size={12} />{" "}{tr("Borrar")}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── Modal confirmación borrar tarea ── */}
      {confirmDeleteTareaId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
          onClick={() => setConfirmDeleteTareaId(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4 overflow-hidden"
            onClick={e => e.stopPropagation()}>
            <div className="p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                  <Trash2 size={18} className="peligro text-red-600" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900">{t("Eliminar tarea")}</h3>
                  <p className="text-sm text-slate-500">{t("Esta acción no se puede deshacer.")}</p>
                </div>
              </div>
            </div>
            <div className="flex gap-2 px-6 pb-6">
              <button onClick={() => setConfirmDeleteTareaId(null)}
                className="flex-1 px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors">{t("Cancelar")}</button>
              <button onClick={confirmDeleteTarea}
                className="peligro flex-1 px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl transition-colors">{t("Eliminar")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


// ── Tab: Adjuntos ─────────────────────────────────────────────
// Delegates entirely to the shared FilesTabPanel component so all features
// (copy/paste, bulk upload, templates, etc.) are available in both modules.
function TabAdjuntos({ clientId, client }: { clientId: string; client: any }) {
  return <FilesTabPanel entityId={clientId} entity={client} />;
}

// ── Panel lateral de indicadores con datos reales ────────────
function PanelIndicadores({ clientId, onTabChange }: { clientId: string; onTabChange: (tab: string) => void }) {
  const { getToken } = useAuth();
  const [ind, setInd]         = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [indError, setIndError] = useState<string | null>(null);

  const fetchIndicators = useCallback(async () => {
    setIndError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/tasks/indicators/${clientId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await safeJson(res);
      if (res.ok) setInd(data.data);
      else setIndError(data.error || t("Error al cargar indicadores"));
    } catch (e: any) {
      setIndError(e.message || t("Error de conexión"));
    } finally { setLoading(false); }
  }, [clientId, getToken]);

  useEffect(() => { fetchIndicators(); }, [fetchIndicators]);

  // Refrescar cuando cambia algo en el cliente (tareas, notas, archivos...)
  useEffect(() => {
    const handler = () => fetchIndicators();
    window.addEventListener('historial-changed', handler);
    return () => window.removeEventListener('historial-changed', handler);
  }, [fetchIndicators]);

  // Usa == null para capturar tanto null como undefined
  const fmt = (n: number | null | undefined, suffix = "") =>
    n == null ? "—" : `${n}${suffix}`;

  return (
    <aside className="w-full shrink-0 flex flex-col min-h-0">
      <div className="bg-white border border-slate-200 rounded-xl overflow-y-auto flex-1 min-h-0">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Indicadores")}</h3>
          {loading && <Spinner size="sm" muted />}
        </div>

        <div className="px-4 py-3">
          {indError && (
            <div className="mb-3 p-2 bg-red-50 border border-red-200 rounded-lg text-[10px] text-red-600 leading-snug">
              {indError}
              <button onClick={fetchIndicators} className="block mt-1 font-bold underline">{t("Reintentar")}</button>
            </div>
          )}
          {/* Tareas */}
          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">{t("Tareas")}</p>
          <Indicador label={t("Total tareas")}      value={fmt(ind?.total_tareas)} />
          <Indicador label={t("Pendientes")}        value={fmt(ind?.tareas_pendientes)}
            color={ind?.tareas_pendientes > 0 ? "text-amber-600" : "text-slate-700"} />
          <Indicador label={t("Urgentes")}          value={fmt(ind?.tareas_urgentes)}
            color={ind?.tareas_urgentes > 0 ? "text-rose-600" : "text-slate-700"} />
          <Indicador label={t("Vencidas")}          value={fmt(ind?.tareas_vencidas)}
            color={ind?.tareas_vencidas > 0 ? "text-rose-700 font-bold" : "text-slate-700"} />
          <Indicador label={t("Completadas")}       value={fmt(ind?.tareas_completadas)}
            color={ind?.tareas_completadas > 0 ? "text-emerald-600" : "text-slate-700"} />

          {/* Documentación */}
          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-3 mb-1.5">{t("Documentación")}</p>
          <Indicador label={t("Archivos")}          value={fmt(ind?.total_archivos)} />
          <Indicador label={t("Notas")}             value={fmt(ind?.total_notas)} />

          {/* Actividad */}
          <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-3 mb-1.5">{t("Actividad")}</p>
          <Indicador label={t("Actuaciones")}        value={fmt(ind?.total_actuaciones)}
            color={ind?.total_actuaciones > 0 ? "text-blue-600" : "text-slate-700"} />
          <Indicador label={t("Expedientes")}        value={fmt(ind?.total_expedientes)}
            color={ind?.total_expedientes > 0 ? "text-indigo-600" : "text-slate-700"} />
          <Indicador label={t("Días sin actuac.")}  value={fmt(ind?.dias_sin_actuacion, ` ${t("días")}`)}
            color={ind?.dias_sin_actuacion > 30 ? "text-amber-600" : "text-slate-700"} />
          <Indicador label={t("Días desde alta")}   value={fmt(ind?.dias_desde_alta, ` ${t("días")}`)} />
          <Indicador label={t("Estado")}            value={ind?.client_status ? estadoCliente(ind.client_status) : "—"}
            color={ind?.client_status === "Alta" ? "text-emerald-600" :
                   ind?.client_status === "Baja" ? "text-red-600" : "text-slate-700"} />
          <Indicador label={t("Domicilio")}
            value={ind?.tiene_domicilio ? "Sí" : "No"}
            color={ind?.tiene_domicilio ? "text-emerald-600" : "text-red-500"} />
        </div>

      </div>
    </aside>
  );
}

// ── Tab: Económico ────────────────────────────────────────────
function TabEconomico({ clientId }: { clientId: string }) {
  const { getToken } = useAuth();
  const [billing, setBilling] = useState<{ facturas: any[]; gastos: any[] } | null>(null);
  const [loading, setLoading] = useState(true);

  function fmtMoney(v: any) {
    if (v == null || v === "") return "—";
    return Number(v).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
  }
  function fmtDate(d: string | null | undefined) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });
  }

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch("/api/facturacion/bootstrap", { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          const d = await res.json();
          const data = d.data || d;
          setBilling({ facturas: data.facturas || [], gastos: data.gastos || [] });
        }
      } catch { /* */ } finally { setLoading(false); }
    })();
  }, [clientId, getToken]);

  const ESTADO_BADGE: Record<string, string> = {
    cobrada:  "bg-emerald-100 text-emerald-700",
    pendiente:"bg-amber-100 text-amber-700",
    vencida:  "bg-rose-100 text-rose-700",
  };

  const clientFacturas = (billing?.facturas || []).filter((f: any) => f.client_id === clientId);
  const totalFacturado = clientFacturas.reduce((s: number, f: any) => s + Number(f.total || 0), 0);
  const totalCobrado   = clientFacturas.filter((f: any) => f.estado === "cobrada").reduce((s: number, f: any) => s + Number(f.total || 0), 0);
  const totalPendiente = clientFacturas.filter((f: any) => f.estado !== "cobrada").reduce((s: number, f: any) => s + Number(f.total || 0), 0);

  return (
    <div className="space-y-5">
      <CuentaCliente clienteId={clientId} />
      <div className="grid grid-cols-3 gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 mb-3">
            <BadgeEuro size={15} className="text-slate-400" />
            <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("Facturado")}</p>
          </div>
          <p className="text-2xl font-bold text-slate-800">{fmtMoney(totalFacturado)}</p>
          <p className="text-xs text-slate-400 mt-1">{clientFacturas.length}{" "}{t("factura")}{clientFacturas.length !== 1 ? "s" : ""}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingUp size={15} className="text-emerald-500" />
            <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("Cobrado")}</p>
          </div>
          <p className="text-2xl font-bold text-emerald-600">{fmtMoney(totalCobrado)}</p>
          <p className="text-xs text-slate-400 mt-1">{t("facturas cobradas")}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2 mb-3">
            <TrendingDown size={15} className="text-amber-500" />
            <p className="text-[11px] font-bold uppercase tracking-widest text-slate-400">{t("Pendiente")}</p>
          </div>
          <p className="text-2xl font-bold text-amber-600">{fmtMoney(totalPendiente)}</p>
          <p className="text-xs text-slate-400 mt-1">{t("por cobrar")}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Banknote size={14} className="text-slate-400" />
            <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Facturas del cliente")}</h3>
          </div>
          <Link to="/dashboard/facturacion" className="text-xs font-bold text-red-600 hover:underline flex items-center gap-1">{t("Ir a facturación")}{" "}<ChevronRight size={11} />
          </Link>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Spinner size="sm" muted />
          </div>
        ) : clientFacturas.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-300">
            <Banknote size={28} className="opacity-30" />
            <p className="text-sm font-medium">{t("Sin facturas vinculadas a este cliente")}</p>
            <Link to="/dashboard/facturacion" className="mt-1 text-xs font-bold text-red-500 hover:underline">{t("Crear factura")}</Link>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Núm.")}</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Expediente")}</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Fecha")}</th>
                <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Vencimiento")}</th>
                <th className="px-5 py-3 text-right text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Total")}</th>
                <th className="px-5 py-3 text-center text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Estado")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {clientFacturas.map((f: any) => (
                <tr key={f.id} className="hover:bg-slate-50 transition-colors">
                  <td className="px-5 py-3 font-mono text-xs text-slate-700 font-semibold">{f.num}</td>
                  <td className="px-5 py-3 text-xs text-slate-500 max-w-[200px] truncate">{f.expediente_ref || "—"}</td>
                  <td className="px-5 py-3 text-xs text-slate-500">{fmtDate(f.fecha)}</td>
                  <td className="px-5 py-3 text-xs text-slate-500">{fmtDate(f.vencimiento)}</td>
                  <td className="px-5 py-3 text-xs font-bold text-slate-800 text-right">{fmtMoney(f.total)}</td>
                  <td className="px-5 py-3 text-center">
                    <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold capitalize ${ESTADO_BADGE[f.estado] || "bg-slate-100 text-slate-600"}`}>
                      {f.estado}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── Tab: Agenda ───────────────────────────────────────────────
function TabAgenda({ clientId }: { clientId: string }) {
  const { getToken } = useAuth();
  const [events, setEvents] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(true);

  function fmtDate(d: string | null | undefined) {
    if (!d) return "—";
    return new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" });
  }

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch("/api/agenda?limit=500", { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          const d = await res.json();
          setEvents((d.data || d) as any[]);
        }
      } catch { /* */ } finally { setLoading(false); }
    })();
  }, [clientId, getToken]);

  const TYPE_BADGE: Record<string, string> = {
    cita:    "bg-blue-100 text-blue-700",
    plazo:   "bg-red-100 text-red-700",
    reunion: "bg-purple-100 text-purple-700",
    juicio:  "bg-orange-100 text-orange-700",
    otro:    "bg-slate-100 text-slate-600",
  };
  const STATUS_BADGE: Record<string, string> = {
    pendiente:  "bg-amber-100 text-amber-700",
    completado: "bg-emerald-100 text-emerald-700",
    cancelado:  "bg-slate-100 text-slate-500",
  };

  const clientEvents = (events || []).filter((e: any) => e.cliente_id === clientId);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar size={14} className="text-slate-400" />
          <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Eventos de agenda")}</h3>
        </div>
        <Link to="/dashboard/agenda" className="text-xs font-bold text-red-600 hover:underline flex items-center gap-1">{t("Ir a agenda")}{" "}<ChevronRight size={11} />
        </Link>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Spinner size="sm" muted />
        </div>
      ) : clientEvents.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 gap-2 text-slate-300">
          <Calendar size={28} className="opacity-30" />
          <p className="text-sm font-medium">{t("Sin eventos vinculados a este cliente")}</p>
          <Link to="/dashboard/agenda" className="mt-1 text-xs font-bold text-red-500 hover:underline">{t("Crear evento")}</Link>
        </div>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-100">
              <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Título")}</th>
              <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Tipo")}</th>
              <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Fecha inicio")}</th>
              <th className="px-5 py-3 text-left text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Fecha fin")}</th>
              <th className="px-5 py-3 text-center text-[11px] font-bold text-slate-400 uppercase tracking-wider">{t("Estado")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {clientEvents.map((e: any) => (
              <tr key={e.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-5 py-3 text-xs text-slate-700 font-medium">{e.title}</td>
                <td className="px-5 py-3">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold capitalize ${TYPE_BADGE[e.type] || "bg-slate-100 text-slate-600"}`}>
                    {e.type || "—"}
                  </span>
                </td>
                <td className="px-5 py-3 text-xs text-slate-500">{fmtDate(e.start_at)}</td>
                <td className="px-5 py-3 text-xs text-slate-500">{e.end_at ? fmtDate(e.end_at) : "—"}</td>
                <td className="px-5 py-3 text-center">
                  <span className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold capitalize ${STATUS_BADGE[e.status] || "bg-slate-100 text-slate-600"}`}>
                    {e.status || "—"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────
export default function ClientDetail() {
  const { id } = useParams<{ id: string }>();
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const { isCollapsed } = useContext(SidebarContext);
  const [searchParams, setSearchParams] = useSearchParams();
  const [client, setClient] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError]   = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>(null);
  // Si se cierra o recarga la pestaña en plena edición, el navegador pregunta antes.
  useAvisoSalida(editing);
  const [saving, setSaving] = useState(false);
  const setEF = (key: string, val: any) => setEditForm((prev: any) => ({ ...prev, [key]: val }));
  const initialTab = searchParams.get("tab") || "perfil";
  const [activeTab, setActiveTab] = useState(initialTab);
  const [photoZoom, setPhotoZoom] = useState(false);
  // Lazy-mount: tabs mount the first time they're visited and stay mounted (hidden via CSS)
  const [mountedTabs, setMountedTabs] = useState<Set<string>>(new Set(["perfil", initialTab]));
  const handleTabChange = (tabId: string) => {
    setActiveTab(tabId);
    setMountedTabs(prev => { const s = new Set(prev); s.add(tabId); return s; });
  };

  useEffect(() => {
    const requestedTab = searchParams.get("tab");
    if (requestedTab && requestedTab !== activeTab) {
      setActiveTab(requestedTab);
      setMountedTabs(prev => { const s = new Set(prev); s.add(requestedTab); return s; });
    }
  }, [searchParams, activeTab]);

  useEffect(() => {
    if (searchParams.get("openTask") !== "new") return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("openTask");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const fetchClient = useCallback(async (silent = false) => {
    if (!id) return;
    try {
      if (!silent) setLoading(true);
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/entities/${id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await safeJson(res);
      if (res.ok) setClient(result.data);
      else if (!silent) throw new Error(result.error || t("Cliente no encontrado"));
    } catch (err: any) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id, getToken]);

  useEffect(() => { fetchClient(); }, [fetchClient]);

  // Auto-refrescar datos del cliente: cada 30s, al volver a pestaña
  useAutoRefresh(() => fetchClient(true), { intervalMs: 30_000, enabled: !!id });

  // Cómo estaba el cliente al empezar a editar (se recarga solo cada 30 s:
  // comparar con el último cargado dejaba pasar en silencio los cambios ajenos).
  const baseEdicion = useRef<{ form: Record<string, any>; updatedAt: string | null } | null>(null);
  const [choqueCli, setChoqueCli] = useState<{ choque: Choque; suyos: Record<string, any> } | null>(null);

  // Auto-start inline edit when navigated with ?edit=1
  const autoEditRef = useRef(false);
  useEffect(() => {
    if (searchParams.get("edit") !== "1" || !client || autoEditRef.current) return;
    autoEditRef.current = true;
    setEditForm(formDesdeCliente(client));
    baseEdicion.current = { form: formDesdeCliente(client), updatedAt: client.updated_at || null };
    setEditing(true);
    setActiveTab("perfil");
    const next = new URLSearchParams(searchParams);
    next.delete("edit");
    setSearchParams(next, { replace: true });
  }, [client]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <Spinner size="xl" label={t("Cargando ficha...")} />
    </div>
  );

  if (error || !client) return (
    <div className="space-y-4">
      <Link to="/dashboard/clientes">
        <BackButton />
      </Link>
      <div className="peligro flex items-center gap-3 p-5 bg-red-50 border border-red-200 rounded-xl text-red-700">
        <AlertCircle size={20} className="shrink-0" />
        <span className="text-sm">{error || t("Cliente no encontrado")}</span>
      </div>
    </div>
  );

  const initials = [(client.first_name || ""), (client.last_name || "")]
    .map((s: string) => s.charAt(0).toUpperCase()).join("") || "?";

  const formatDate = (d: string) =>
    d ? new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" }) : null;

  const age = client.birth_date
    ? Math.floor((Date.now() - new Date(client.birth_date).getTime()) / (1000 * 60 * 60 * 24 * 365.25))
    : null;

  const startEdit = () => {
    setEditForm(formDesdeCliente(client));
    baseEdicion.current = { form: formDesdeCliente(client), updatedAt: client.updated_at || null };
    setEditing(true);
    setActiveTab("perfil");
  };

  const guardarCliente = async (valores: Record<string, any>, esperado: string | null) => {
    if (!valores?.first_name?.trim() && !valores?.commercial_name?.trim()) return;
    setSaving(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/entities/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...valores, ...(esperado ? { expectedUpdatedAt: esperado } : {}) }),
      });
      const d = await safeJson(res);
      if (!res.ok) {
        // Otra persona guardó mientras se editaba: aviso con qué cambió cada uno
        if (res.status === 409 && d.conflict) {
          setChoqueCli({ choque: { current: d.current, quien: d.quien, cuando: d.cuando }, suyos: formDesdeCliente(d.current || {}) });
          return;
        }
        aviso(d.error || t("Error al guardar"));
        return;
      }
      baseEdicion.current = null;
      setEditing(false);
      setEditForm(null);
      await fetchClient();
    } catch (e: any) {
      aviso(e.message);
    } finally {
      setSaving(false);
    }
  };
  const handleSaveClient = () => guardarCliente(editForm, baseEdicion.current?.updatedAt ?? client?.updated_at ?? null);
  const clavesCliente = Object.keys(ETIQUETAS_CLIENTE);
  const alJuntarCliente = (ganan: "mios" | "suyos") => {
    if (!choqueCli || !baseEdicion.current) return;
    const juntos = { ...editForm, ...juntarObjetos(baseEdicion.current.form, editForm, choqueCli.suyos, clavesCliente, ganan) };
    const nueva = choqueCli.choque.current?.updated_at || null;
    baseEdicion.current = { form: choqueCli.suyos, updatedAt: nueva };
    setChoqueCli(null); setEditForm(juntos);
    void guardarCliente(juntos, nueva);
  };
  const alVerSuyosCliente = () => {
    if (!choqueCli) return;
    baseEdicion.current = { form: choqueCli.suyos, updatedAt: choqueCli.choque.current?.updated_at || null };
    setEditForm({ ...editForm, ...choqueCli.suyos }); setChoqueCli(null);
    void fetchClient(true);
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {choqueCli && baseEdicion.current && (
        <AvisoChoqueFicha choque={choqueCli.choque} base={aTexto(baseEdicion.current.form, clavesCliente)} mios={aTexto(editForm, clavesCliente)}
          suyos={aTexto(choqueCli.suyos, clavesCliente)} etiqueta={(k) => t(ETIQUETAS_CLIENTE[k] || k)}
          onJuntar={alJuntarCliente} onVerSuyos={alVerSuyosCliente} onCerrar={() => setChoqueCli(null)} />
      )}

      {/* ── Sticky header ── */}
      <div className="anim-fade-up px-6 sm:px-8 py-4 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0 shadow-sm z-20">
        <div className="flex items-center gap-4 min-w-0">
          {client.photo_url
            ? (
              <button
                onClick={() => setPhotoZoom(true)}
                className="shrink-0 rounded-xl overflow-hidden shadow focus:outline-none focus:ring-2 focus:ring-red-400 cursor-zoom-in"
                title={t("Ver foto ampliada")}
              >
                <img src={client.photo_url} alt={t("Foto")} className="h-12 w-12 object-cover hover:scale-105 transition-transform duration-200" />
              </button>
            )
            : (
              <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-red-500 to-red-600 text-white flex items-center justify-center shadow-md shadow-red-500/20 flex-shrink-0 font-bold text-lg">
                {initials}
              </div>
            )
          }

          {/* Lightbox foto */}
          {photoZoom && client.photo_url && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
              onClick={() => setPhotoZoom(false)}
            >
              <div className="relative max-w-2xl w-full mx-4" onClick={e => e.stopPropagation()}>
                <img
                  src={client.photo_url}
                  alt={t("Foto ampliada")}
                  className="w-full rounded-2xl shadow-2xl object-contain max-h-[90vh]"
                />
                <button
                  onClick={() => setPhotoZoom(false)}
                  className="absolute -top-3 -right-3 bg-white rounded-full p-1.5 shadow-lg text-slate-500 hover:text-slate-800 transition-colors"
                >
                  <X size={16} />
                </button>
                <p className="text-center text-white/70 text-xs mt-3">
                  {client.first_name} {client.last_name}
                </p>
              </div>
            </div>
          )}

          <div className="flex flex-col justify-center min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <h1 className="text-xl font-extrabold text-slate-800 leading-none tracking-tight truncate">
                {client.first_name} {client.last_name}
              </h1>
              <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-widest leading-none ${statusColor[client.client_status] || "bg-slate-100 text-slate-600"}`}>
                {estadoCliente(client.client_status || "Alta")}
              </span>
              <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-widest leading-none ${typeColor[client.type] || "bg-slate-100 text-slate-600"}`}>
                {client.type || t("Cliente")}
              </span>
            </div>
            <div className="flex items-center gap-4 text-[11px] font-medium text-slate-500 flex-wrap">
              {client.commercial_name && <span className="font-bold text-slate-700 tracking-wide uppercase">{client.commercial_name}</span>}
              {client.nif_cif && (
                <span className="flex items-center gap-1.5 font-mono"><Hash size={11} className="text-slate-400" />{client.nif_cif}</span>
              )}
              {client.internal_number && (
                <span className="flex items-center gap-1.5">Nº {client.internal_number}</span>
              )}
              {client.date_alta && (
                <span className="flex items-center gap-1.5"><Calendar size={11} className="text-slate-400" />{" "}{t("Alta:")}{" "}{formatDate(client.date_alta)}</span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => navigate(`/dashboard/calculadora?cliente=${client.id}`)}
            title={t("Tasación de costas y jura de cuentas con los datos de este cliente y sus expedientes")}
            className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-sm active:scale-95 transition-all"
          >
            <Calculator size={14} className="text-slate-400" />{" "}{t("Costas")}</button>
          <BackButton onClick={() => navigate("/dashboard/clientes")} />
          {editing ? (
            <>
              <button onClick={() => { setEditing(false); setEditForm(null); }} className="flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl shadow-sm active:scale-95 transition-all">
                <X size={14} />{" "}{t("Cancelar")}</button>
              <button onClick={handleSaveClient} disabled={saving || (!editForm?.first_name?.trim() && !editForm?.commercial_name?.trim())} className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-xl shadow-sm active:scale-95 transition-all ml-1">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{" "}{t("Guardar cambios")}</button>
            </>
          ) : (
            <button onClick={startEdit} className="flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white bg-red-600 border border-red-700 hover:bg-red-700 rounded-xl shadow-sm active:scale-95 transition-all ml-1">
              <Edit3 size={14} />{" "}{t("Editar")}</button>
          )}
        </div>
      </div>

      {/* ── 3-column body ── */}
      <div className="flex-1 overflow-auto bg-[#f4f6f8]">
        <div className="w-full p-4 sm:p-6 lg:p-8 flex flex-col gap-6 lg:gap-8 items-start lg:flex-row lg:flex-wrap xl:flex-nowrap">

          {/* Columna 1: Nav vertical */}
          <div className="anim-fade-up w-full flex-shrink-0 lg:w-56 lg:sticky lg:top-6" style={{ animationDelay: '60ms' }}>
            <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-3 mb-3">{t("Secciones del Cliente")}</h3>
            <nav className="flex gap-1.5 overflow-x-auto pb-1 modules-scrollbar lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
              {TABS.map(tabItem => {
                const Icon = tabItem.icon;
                const active = activeTab === tabItem.id;
                return (
                  <button key={tabItem.id} onClick={() => handleTabChange(tabItem.id)}
                    className={`shrink-0 rounded-xl px-4 py-2.5 flex items-center gap-2 lg:gap-3 text-sm whitespace-nowrap transition-all text-left ${active ? "bg-white text-red-600 shadow-sm ring-1 ring-slate-200/50 font-semibold" : "text-slate-600 hover:bg-white hover:shadow-sm hover:text-slate-900 font-medium"}`}
                  >
                    <Icon size={14} className={active ? "text-red-500 shrink-0" : "text-slate-400 shrink-0"} />
                    {tabItem.label}
                    {active && <div className="hidden lg:block w-1.5 h-1.5 rounded-full bg-red-500 ml-auto shrink-0 shadow-[0_0_6px_rgba(var(--accent-glow),0.7)]" />}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Columna 2: Contenido principal */}
          <div className="anim-fade-up flex-1 min-w-0 flex flex-col gap-6 w-full" style={{ animationDelay: '130ms' }}>
            <div style={{ display: activeTab === "perfil" ? "block" : "none" }}>
              {!editing && <TabPerfil client={client} formatDate={formatDate} age={age} />}
              {!editing && <OportunidadesCliente clientId={id!} />}
              {editing && editForm && (
                <div className="space-y-4">
                  {/* Datos principales */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <User size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Datos principales")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <EF label={t("Nombre")}><input value={editForm.first_name} onChange={e => setEF("first_name", e.target.value)} className={EI} placeholder={t("Nombre")} /></EF>
                      <EF label={t("Apellidos")}><input value={editForm.last_name} onChange={e => setEF("last_name", e.target.value)} className={EI} placeholder={t("Apellidos")} /></EF>
                      <EF label={t("Nombre comercial")}><input value={editForm.commercial_name} onChange={e => setEF("commercial_name", e.target.value)} className={EI} placeholder={t("Nombre comercial / empresa")} /></EF>
                      <EF label={t("Tipo")}>
                        <select value={editForm.type} onChange={e => setEF("type", e.target.value)} className={EI}>
                          {["CLIENTE","CONTRARIO","JUZGADO","PERITO","PROVEEDOR"].map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </EF>
                      <EF label={t("Estado")}>
                        <select value={editForm.client_status} onChange={e => setEF("client_status", e.target.value)} className={EI}>
                          {["Alta","Baja","Suspendido","Potencial"].map(s => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </EF>
                    </div>
                  </div>

                  {/* Identificación */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <FileText size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Identificación")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <EF label={t("Tipo documento")}>
                        <select value={editForm.document_type} onChange={e => setEF("document_type", e.target.value)} className={EI}>
                          {["DNI","NIE","NIF","CIF","Pasaporte","Otro"].map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                      </EF>
                      <EF label={t("NIF / CIF")}><input value={editForm.nif_cif} onChange={e => setEF("nif_cif", e.target.value)} className={EI + " font-mono"} placeholder="00000000A" /></EF>
                      <EF label={t("Naturaleza jurídica")}><input value={editForm.legal_nature} onChange={e => setEF("legal_nature", e.target.value)} className={EI} /></EF>
                      <EF label={t("Sexo")}>
                        <select value={editForm.gender} onChange={e => setEF("gender", e.target.value)} className={EI}>
                          <option value="">—</option>
                          <option value="M">{t("Masculino")}</option>
                          <option value="F">{t("Femenino")}</option>
                          <option value="Otro">{t("Otro")}</option>
                        </select>
                      </EF>
                      <EF label={t("Fecha nacimiento")}><input type="date" value={editForm.birth_date} onChange={e => setEF("birth_date", e.target.value)} className={EI} /></EF>
                      <EF label={t("Nacionalidad")}><input value={editForm.nationality} onChange={e => setEF("nationality", e.target.value)} className={EI} /></EF>
                      <EF label={t("País expedición")}><input value={editForm.expedition_country} onChange={e => setEF("expedition_country", e.target.value)} className={EI} /></EF>
                    </div>
                  </div>

                  {/* Dirección */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <MapPin size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Dirección")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <div className="col-span-2 md:col-span-3">
                        <EF label={t("Dirección")}><input value={editForm.address_street} onChange={e => setEF("address_street", e.target.value)} className={EI} placeholder={t("Calle, número, piso…")} /></EF>
                      </div>
                      <EF label={t("Población")}><input value={editForm.address_town} onChange={e => setEF("address_town", e.target.value)} className={EI} /></EF>
                      <EF label={t("Código postal")}><input value={editForm.address_cp} onChange={e => setEF("address_cp", e.target.value)} className={EI} /></EF>
                      <EF label={t("Provincia")}><input value={editForm.address_province} onChange={e => setEF("address_province", e.target.value)} className={EI} /></EF>
                      <EF label={t("País")}><input value={editForm.address_country} onChange={e => setEF("address_country", e.target.value)} className={EI} /></EF>
                    </div>
                  </div>

                  {/* Contacto */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <Phone size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Contacto")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <div className="col-span-2 md:col-span-3">
                        <EF label={t("Correo electrónico")}><input type="email" value={editForm.email} onChange={e => setEF("email", e.target.value)} className={EI} placeholder={t("correo@ejemplo.com")} /></EF>
                      </div>
                      <EF label={t("Teléfono")}><input value={editForm.phone_1} onChange={e => setEF("phone_1", e.target.value)} className={EI} /></EF>
                      <EF label={t("Móvil")}><input value={editForm.phone_mobile} onChange={e => setEF("phone_mobile", e.target.value)} className={EI} /></EF>
                      <EF label={t("Teléfono 2")}><input value={editForm.phone_2} onChange={e => setEF("phone_2", e.target.value)} className={EI} /></EF>
                      <EF label={t("Teléfono 3")}><input value={editForm.phone_3} onChange={e => setEF("phone_3", e.target.value)} className={EI} /></EF>
                      <EF label={t("Fax")}><input value={editForm.phone_fax} onChange={e => setEF("phone_fax", e.target.value)} className={EI} /></EF>
                      <EF label={t("Web")}><input value={editForm.website} onChange={e => setEF("website", e.target.value)} className={EI} placeholder={t("https://…")} /></EF>
                    </div>
                  </div>

                  {/* Datos bancarios y referencia (salen en las plantillas) */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <Landmark size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Datos bancarios y referencia")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <EF label={t("IBAN")}>
                        <input value={editForm.iban} onChange={e => setEF("iban", e.target.value)} placeholder={t("ES00 0000 0000 0000 0000 0000")} className={`${EI} font-mono`}
                          onBlur={() => { if (ibanValido(editForm.iban)) setEF("iban", formatearIban(editForm.iban)); }} />
                        {ibanValido(editForm.iban) === false && <p className="mt-1 text-[11px] text-amber-700">{t("El IBAN no parece correcto: revisa los dígitos.")}</p>}
                        {ibanValido(editForm.iban) === true && <p className="mt-1 text-[11px] text-emerald-700">{t("IBAN correcto")}</p>}
                      </EF>
                      <EF label={t("BIC / SWIFT")}><input value={editForm.bic} onChange={e => setEF("bic", e.target.value)} className={EI} /></EF>
                      <EF label={t("Referencia del cliente")}><input value={editForm.referencia_cliente} onChange={e => setEF("referencia_cliente", e.target.value)} className={EI} /></EF>
                      <EF label={t("Nº mandato SEPA")}><input value={editForm.mandato_numero} onChange={e => setEF("mandato_numero", e.target.value)} className={EI} /></EF>
                      <EF label={t("Fecha mandato")}><input type="date" value={editForm.mandato_fecha} onChange={e => setEF("mandato_fecha", e.target.value)} className={EI} /></EF>
                    </div>
                  </div>

                  {/* Administración */}
                  <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
                      <Shield size={14} className="text-slate-400" />
                      <h3 className="text-[11px] font-bold text-slate-500 uppercase tracking-widest">{t("Administración")}</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 md:grid-cols-3 gap-4">
                      <EF label={t("Fecha alta")}><input type="date" value={editForm.date_alta} onChange={e => setEF("date_alta", e.target.value)} className={EI} /></EF>
                      <EF label={t("Fecha baja")}><input type="date" value={editForm.date_baja} onChange={e => setEF("date_baja", e.target.value)} className={EI} /></EF>
                      <EF label={t("LOPD")}><input value={editForm.lopd} onChange={e => setEF("lopd", e.target.value)} className={EI} /></EF>
                      <EF label={t("Comunicaciones comerciales")}><input value={editForm.commercial_communications} onChange={e => setEF("commercial_communications", e.target.value)} className={EI} /></EF>
                      <EF label={t("Idioma de comunicación")}>
                        <select value={editForm.idioma} onChange={e => setEF("idioma", e.target.value)} className={EI}>
                          {IDIOMAS.map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre}</option>)}
                        </select>
                      </EF>
                      <EF label={t("Centro")}><input value={editForm.center} onChange={e => setEF("center", e.target.value)} className={EI} /></EF>
                    </div>
                  </div>
                </div>
              )}
            </div>
            {mountedTabs.has("expedientes") && (
              <div style={{ display: activeTab === "expedientes" ? "block" : "none" }}>
                <TabExpedientes clientId={id!} clientName={`${client.first_name} ${client.last_name || ""}`.trim()} />
              </div>
            )}
            {mountedTabs.has("economico") && (
              <div style={{ display: activeTab === "economico" ? "block" : "none" }}>
                <TabEconomico clientId={id!} />
              </div>
            )}
            {mountedTabs.has("agenda") && (
              <div style={{ display: activeTab === "agenda" ? "block" : "none" }}>
                <TabAgenda clientId={id!} />
              </div>
            )}
            {mountedTabs.has("historial") && (
              <div style={{ display: activeTab === "historial" ? "block" : "none" }}>
                <TabHistorial clientId={id!} />
              </div>
            )}
            {mountedTabs.has("notas") && (
              <div style={{ display: activeTab === "notas" ? "block" : "none" }}>
                <TabNotas clientId={id!} />
              </div>
            )}
            {mountedTabs.has("tareas") && (
              <div style={{ display: activeTab === "tareas" ? "block" : "none" }}>
                <TabTareas
                  clientId={id!}
                  autoOpen={searchParams.get("openTask") === "new"}
                  initialTaskType={searchParams.get("taskType") || ""}
                />
              </div>
            )}
            {mountedTabs.has("correos") && (
              <div style={{ display: activeTab === "correos" ? "block" : "none" }}>
                <CorreosAdjuntos clienteId={id!} />
              </div>
            )}
            {mountedTabs.has("adjuntos") && (
              <div style={{ display: activeTab === "adjuntos" ? "block" : "none" }}>
                <TabAdjuntos clientId={id!} client={client} />
              </div>
            )}
          </div>

          {/* Columna 3: Panel indicadores */}
          <div className="anim-fade-up w-full flex-shrink-0 xl:w-[280px] 2xl:w-[300px] xl:sticky xl:top-6" style={{ animationDelay: '200ms' }}>
            <PanelIndicadores clientId={id!} onTabChange={handleTabChange} />
          </div>

        </div>
      </div>
    </div>
  );
}


