import React, { useContext, useEffect, useState, useRef, useCallback, useMemo } from "react";
import { BotonAnadirPlantilla } from '../components/AnadirPlantilla';
import OportunidadesCliente from "../components/OportunidadesCliente";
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
import { estadoCliente } from '../lib/estadoCliente';
import { traducirActividad } from "../lib/actividad";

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

// ── Plantillas de documentos para despacho de abogados ────────
const PLANTILLAS = [
  {
    id: "encargo",
    label: "Hoja de Encargo",
    desc: "Encargo profesional obligatorio (Ley 34/2006)",
    icon: ScrollText,
    color: "bg-blue-50 text-blue-600 border-blue-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Hoja de Encargo — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.6}
h1{font-size:18px;text-align:center;margin-bottom:4px}h2{font-size:13px;text-align:center;color:#555;margin-top:0}
.datos{border:1px solid #ccc;padding:16px;border-radius:4px;margin:20px 0}
.fila{display:grid;grid-template-columns:160px 1fr;gap:4px;margin-bottom:6px}
.etiq{font-weight:bold;color:#444}.firma{margin-top:60px;display:flex;justify-content:space-between}
.bloque-firma{text-align:center;width:45%}.linea{border-top:1px solid #333;margin-top:40px;padding-top:6px}
p{margin:8px 0}</style></head><body>
<h1>HOJA DE ENCARGO PROFESIONAL</h1>
<h2>Despacho de Abogados</h2>
<div class="datos">
  <div class="fila"><span class="etiq">Cliente:</span><span>${c.first_name} ${c.last_name || ""}</span></div>
  <div class="fila"><span class="etiq">NIF/CIF:</span><span>${c.nif_cif || "—"}</span></div>
  <div class="fila"><span class="etiq">Domicilio:</span><span>${c.address_street || "—"}, ${c.address_town || ""} ${c.address_cp || ""}</span></div>
  <div class="fila"><span class="etiq">Teléfono:</span><span>${c.phone_1 || c.phone_mobile || "—"}</span></div>
  <div class="fila"><span class="etiq">Email:</span><span>${c.email || "—"}</span></div>
</div>
<p><strong>Objeto del encargo:</strong></p>
<p>_______________________________________________________________________________________________________________</p>
<p>_______________________________________________________________________________________________________________</p>
<p><strong>Honorarios estimados:</strong> __________ € + IVA</p>
<p><strong>Forma de pago:</strong> ____________________________________________</p>
<p><strong>Provisión de fondos:</strong> __________ €</p>
<p>El cliente declara haber sido informado de los derechos que le asisten conforme a la Ley 34/2006, así como de la posibilidad de recurrir al Colegio de Abogados en caso de discrepancia sobre honorarios.</p>
<div class="firma">
  <div class="bloque-firma"><div class="linea">El Letrado/a</div></div>
  <div class="bloque-firma"><div class="linea">El Cliente</div></div>
</div>
<p style="text-align:center;margin-top:30px;font-size:11px;color:#999">Fecha: ${new Date().toLocaleDateString("es-ES")}</p>
</body></html>`,
  },
  {
    id: "contrato",
    label: "Contrato de Servicios",
    desc: "Contrato de prestación de servicios jurídicos",
    icon: FileSignature,
    color: "bg-indigo-50 text-indigo-600 border-indigo-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Contrato de Servicios — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
h1{font-size:17px;text-align:center}h2{font-size:13px;margin-top:20px;text-transform:uppercase;color:#333}
.firma{margin-top:60px;display:flex;justify-content:space-between}
.bloque-firma{text-align:center;width:45%}.linea{border-top:1px solid #333;margin-top:40px;padding-top:6px}
p{margin:6px 0}</style></head><body>
<h1>CONTRATO DE PRESTACIÓN DE SERVICIOS JURÍDICOS</h1>
<p>En _______________, a ${new Date().toLocaleDateString("es-ES")}.</p>
<h2>REUNIDOS</h2>
<p><strong>De una parte:</strong> D./Dña. _______________________, Letrado/a colegiado/a nº _______, con domicilio profesional en _________________________.</p>
<p><strong>De otra parte:</strong> D./Dña. <strong>${c.first_name} ${c.last_name || ""}</strong>, con NIF <strong>${c.nif_cif || "—"}</strong>, domiciliado/a en ${c.address_street || "—"}, ${c.address_town || ""} (en adelante, "el Cliente").</p>
<h2>ACUERDAN</h2>
<p><strong>PRIMERO. Objeto.</strong> El Letrado/a se compromete a prestar al Cliente los servicios jurídicos consistentes en: _______________________________________________.</p>
<p><strong>SEGUNDO. Duración.</strong> El presente contrato tendrá vigencia desde la fecha de su firma hasta la finalización del asunto objeto del encargo.</p>
<p><strong>TERCERO. Honorarios.</strong> Los honorarios profesionales se fijan en __________ €, más el IVA correspondiente.</p>
<p><strong>CUARTO. Confidencialidad.</strong> El Letrado/a queda obligado al secreto profesional respecto de toda información que le sea revelada por el Cliente.</p>
<p><strong>QUINTO. Legislación aplicable.</strong> El presente contrato se rige por la legislación española vigente.</p>
<div class="firma">
  <div class="bloque-firma"><div class="linea">El Letrado/a</div></div>
  <div class="bloque-firma"><div class="linea">El Cliente</div></div>
</div>
</body></html>`,
  },
  {
    id: "factura",
    label: "Factura de Honorarios",
    desc: "Factura de honorarios profesionales",
    icon: Receipt,
    color: "bg-emerald-50 text-emerald-600 border-emerald-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Factura — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222}
.cabecera{display:flex;justify-content:space-between;margin-bottom:30px}
.titulo{font-size:28px;font-weight:bold;color:#c0392b}
table{width:100%;border-collapse:collapse;margin:20px 0}
th{background:#f5f5f5;padding:10px;text-align:left;border:1px solid #ddd;font-size:12px}
td{padding:10px;border:1px solid #ddd;font-size:13px}
.total{font-size:16px;font-weight:bold;text-align:right;margin-top:10px}
.pie{margin-top:40px;font-size:11px;color:#888;text-align:center}</style></head><body>
<div class="cabecera">
  <div><div class="titulo">FACTURA</div><p>Nº: _____ / ${new Date().getFullYear()}<br>Fecha: ${new Date().toLocaleDateString("es-ES")}</p></div>
  <div style="text-align:right"><strong>Despacho de Abogados</strong><br>___________________________<br>CIF: ___________<br>Tel: ___________</div>
</div>
<p><strong>Facturado a:</strong><br>${c.first_name} ${c.last_name || ""}<br>NIF: ${c.nif_cif || "—"}<br>${c.address_street || ""}, ${c.address_town || ""}</p>
<table>
  <thead><tr><th>Descripción</th><th style="width:100px;text-align:right">Importe</th></tr></thead>
  <tbody>
    <tr><td>Honorarios profesionales por _________________________</td><td style="text-align:right">__________ €</td></tr>
    <tr><td>Suplidos y gastos</td><td style="text-align:right">__________ €</td></tr>
    <tr><td style="text-align:right"><strong>Base imponible</strong></td><td style="text-align:right">__________ €</td></tr>
    <tr><td style="text-align:right">IVA (21%)</td><td style="text-align:right">__________ €</td></tr>
    <tr><td style="text-align:right"><strong>TOTAL</strong></td><td style="text-align:right"><strong>__________ €</strong></td></tr>
  </tbody>
</table>
<p><strong>Forma de pago:</strong> _________________________ | <strong>IBAN:</strong> ES__ ____ ____ ____ ____ ____</p>
<div class="pie">Documento emitido el ${new Date().toLocaleDateString("es-ES")} · Conservar a efectos fiscales</div>
</body></html>`,
  },
  {
    id: "poder",
    label: "Poder de Representación",
    desc: "Apoderamiento para actuaciones judiciales",
    icon: Scale,
    color: "bg-amber-50 text-amber-600 border-amber-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Poder de Representación — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
h1{font-size:16px;text-align:center;text-transform:uppercase}
.firma{margin-top:80px;display:flex;justify-content:center}
.bloque-firma{text-align:center;width:50%}.linea{border-top:1px solid #333;margin-top:60px;padding-top:6px}</style></head><body>
<h1>PODER DE REPRESENTACIÓN APUD ACTA</h1>
<p>Don/Doña <strong>${c.first_name} ${c.last_name || ""}</strong>, mayor de edad, con NIF <strong>${c.nif_cif || "—"}</strong>, domiciliado/a en <strong>${c.address_street || "—"}, ${c.address_town || ""}</strong>,</p>
<p><strong>OTORGA PODER</strong> a favor del/la Letrado/a _______________________, colegiado/a nº _______, para que en su nombre y representación:</p>
<p>— Intervenga en el procedimiento relativo a _______________________________________________</p>
<p>— Realice cuantos actos y gestiones sean necesarios para la defensa de sus intereses.</p>
<p>— Pueda interponer recursos, firmar escritos y comparecer ante cualquier órgano judicial o administrativo.</p>
<p>El presente apoderamiento se entiende conferido con carácter general para el asunto indicado.</p>
<p>En _______________, a ${new Date().toLocaleDateString("es-ES")}.</p>
<div class="firma"><div class="bloque-firma"><div class="linea">Firma del poderdante<br><small>${c.first_name} ${c.last_name || ""}</small></div></div></div>
</body></html>`,
  },
  {
    id: "carta",
    label: "Carta al Cliente",
    desc: "Comunicación formal al cliente",
    icon: MessageSquare,
    color: "bg-slate-50 text-slate-600 border-slate-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Carta — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
.membrete{text-align:right;margin-bottom:30px;font-size:12px}
.destinatario{margin:20px 0}.asunto{font-weight:bold;margin:20px 0}
.firma{margin-top:60px}</style></head><body>
<div class="membrete">
  <strong>Despacho de Abogados</strong><br>
  ___________________________<br>
  Tel: ___________ | Email: ___________<br>
  Fecha: ${new Date().toLocaleDateString("es-ES")}
</div>
<div class="destinatario">
  <strong>${c.first_name} ${c.last_name || ""}</strong><br>
  ${c.address_street || "—"}<br>
  ${c.address_cp || ""} ${c.address_town || ""}<br>
  ${c.email || ""}
</div>
<div class="asunto">ASUNTO: _______________________________________________</div>
<p>Estimado/a cliente:</p>
<p>_______________________________________________________________________________________________________________</p>
<p>_______________________________________________________________________________________________________________</p>
<p>_______________________________________________________________________________________________________________</p>
<p>Quedamos a su disposición para cualquier consulta.</p>
<div class="firma">
  <p>Atentamente,</p>
  <p>___________________________<br>Letrado/a</p>
</div>
</body></html>`,
  },
  {
    id: "nda",
    label: "Acuerdo de Confidencialidad",
    desc: "NDA entre despacho y cliente",
    icon: ShieldAlert,
    color: "bg-purple-50 text-purple-600 border-purple-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>NDA — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
h1{font-size:16px;text-align:center;text-transform:uppercase}
h2{font-size:13px;margin-top:16px;text-transform:uppercase}
.firma{margin-top:60px;display:flex;justify-content:space-between}
.bloque-firma{text-align:center;width:45%}.linea{border-top:1px solid #333;margin-top:40px;padding-top:6px}</style></head><body>
<h1>ACUERDO DE CONFIDENCIALIDAD</h1>
<p>En _______________, a ${new Date().toLocaleDateString("es-ES")}.</p>
<h2>PARTES</h2>
<p><strong>El Despacho:</strong> _______________________, con CIF ___________, con domicilio en ___________________________.</p>
<p><strong>El Cliente:</strong> ${c.first_name} ${c.last_name || ""}, con NIF ${c.nif_cif || "—"}, con domicilio en ${c.address_street || "—"}, ${c.address_town || ""}.</p>
<h2>OBJETO</h2>
<p>Ambas partes acuerdan mantener la más estricta confidencialidad sobre toda la información intercambiada en el marco de la relación profesional, incluyendo datos personales, documentación aportada y estrategia jurídica.</p>
<h2>DURACIÓN</h2>
<p>El presente acuerdo tendrá vigencia durante toda la relación profesional y subsistirá durante un período de 5 años tras su finalización.</p>
<div class="firma">
  <div class="bloque-firma"><div class="linea">El Despacho</div></div>
  <div class="bloque-firma"><div class="linea">El Cliente</div></div>
</div>
</body></html>`,
  },
  {
    id: "lopd",
    label: "Consentimiento RGPD",
    desc: "Cláusula de protección de datos",
    icon: UserCheck,
    color: "bg-teal-50 text-teal-600 border-teal-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>RGPD — ${c.first_name} ${c.last_name || ""}</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
h1{font-size:16px;text-align:center}h2{font-size:12px;text-transform:uppercase;margin-top:14px}
.firma{margin-top:50px;display:flex;justify-content:center}
.bloque-firma{text-align:center;width:50%}.linea{border-top:1px solid #333;margin-top:40px;padding-top:6px}
small{font-size:10px;color:#888}</style></head><body>
<h1>CLÁUSULA DE PROTECCIÓN DE DATOS PERSONALES (RGPD)</h1>
<p>En cumplimiento del Reglamento (UE) 2016/679 (RGPD) y la Ley Orgánica 3/2018 (LOPDGDD), le informamos:</p>
<h2>Responsable del Tratamiento</h2>
<p>Despacho de Abogados ___________________________, CIF: ___________, Domicilio: ___________________________.</p>
<h2>Finalidad</h2>
<p>La gestión de la relación profesional, defensa de sus intereses ante organismos judiciales y administrativos, así como el cumplimiento de obligaciones legales.</p>
<h2>Legitimación</h2>
<p>Ejecución de contrato de prestación de servicios jurídicos y cumplimiento de obligaciones legales.</p>
<h2>Destinatarios</h2>
<p>Sus datos no serán cedidos a terceros salvo obligación legal o requerimiento judicial.</p>
<h2>Derechos</h2>
<p>Puede ejercer sus derechos de acceso, rectificación, supresión, limitación, portabilidad y oposición dirigiéndose al correo: ___________</p>
<p><strong>DECLARO</strong> haber sido informado/a de los anteriores extremos y <strong>CONSIENTO</strong> el tratamiento de mis datos personales para las finalidades indicadas.</p>
<p>Nombre: <strong>${c.first_name} ${c.last_name || ""}</strong> · NIF: <strong>${c.nif_cif || "—"}</strong></p>
<div class="firma"><div class="bloque-firma"><div class="linea">Firma<br><small>${new Date().toLocaleDateString("es-ES")}</small></div></div></div>
</body></html>`,
  },
  {
    id: "reclamacion",
    label: "Carta de Reclamación",
    desc: "Requerimiento previo a demanda",
    icon: FilePlus,
    color: "bg-orange-50 text-orange-600 border-orange-200",
    generate: (c: any) => `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8">
<title>Carta de Reclamación</title>
<style>body{font-family:Arial,sans-serif;max-width:800px;margin:40px auto;color:#222;line-height:1.7}
.ref{font-size:11px;color:#888;margin-bottom:20px}h1{font-size:15px;text-align:center;text-transform:uppercase}
.firma{margin-top:60px}</style></head><body>
<h1>REQUERIMIENTO PREVIO — CARTA DE RECLAMACIÓN</h1>
<p class="ref">Fecha: ${new Date().toLocaleDateString("es-ES")} | Ref: ___________</p>
<p><strong>Dirigido a:</strong> ___________________________<br>Domicilio: ___________________________</p>
<p>En nombre y representación de D./Dña. <strong>${c.first_name} ${c.last_name || ""}</strong>, con NIF <strong>${c.nif_cif || "—"}</strong>, me dirijo a Ud. con el fin de:</p>
<p><strong>PRIMERO.</strong> Exponer que _______________________________________________________________________________________________________________</p>
<p><strong>SEGUNDO.</strong> Requerir formalmente a Ud. para que en el plazo de ___ días hábiles desde la recepción de la presente: _______________________________________________</p>
<p><strong>TERCERO.</strong> Advertir que, de no atenderse el presente requerimiento en el plazo indicado, mi representado/a se verá obligado/a a ejercitar las acciones judiciales que en Derecho correspondan.</p>
<div class="firma">
  <p>Letrado/a<br>___________________________</p>
</div>
</body></html>`,
  },
];

// ── Helpers de archivos ────────────────────────────────────────
function fileIcon(mime: string, name: string) {
  const n = name.toLowerCase();
  // Imágenes
  if (mime.startsWith("image/"))
    return { icon: "🖼️", color: "bg-emerald-100 text-emerald-600", label: "Imagen" };
  // PDF
  if (mime === "application/pdf")
    return { icon: "📄", color: "bg-red-100 text-red-600", label: "PDF" };
  // Word
  if (mime.includes("word") || n.endsWith(".doc") || n.endsWith(".docx"))
    return { icon: "📝", color: "bg-blue-100 text-blue-600", label: "Word" };
  // Excel
  if (mime.includes("excel") || mime.includes("spreadsheet") || n.endsWith(".xlsx") || n.endsWith(".xls") || n.endsWith(".csv"))
    return { icon: "📊", color: "bg-green-100 text-green-600", label: "Excel" };
  // PowerPoint
  if (mime.includes("presentation") || mime.includes("powerpoint") || n.endsWith(".pptx") || n.endsWith(".ppt"))
    return { icon: "📑", color: "bg-orange-100 text-orange-600", label: "PPT" };
  // Audio
  if (mime.startsWith("audio/"))
    return { icon: "🎵", color: "bg-purple-100 text-purple-600", label: "Audio" };
  // Video
  if (mime.startsWith("video/"))
    return { icon: "🎬", color: "bg-pink-100 text-pink-600", label: "Video" };
  // ZIP / comprimidos
  if (mime.includes("zip") || mime.includes("rar") || mime.includes("compress") || n.endsWith(".zip") || n.endsWith(".rar") || n.endsWith(".7z"))
    return { icon: "🗜️", color: "bg-amber-100 text-amber-600", label: "ZIP" };
  // Email
  if (n.endsWith(".eml") || n.endsWith(".msg"))
    return { icon: "✉️", color: "bg-cyan-100 text-cyan-600", label: "Email" };
  // Texto plano
  if (mime.startsWith("text/"))
    return { icon: "📃", color: "bg-slate-100 text-slate-600", label: "Texto" };
  // XML / JSON
  if (mime.includes("xml") || mime.includes("json"))
    return { icon: "📋", color: "bg-indigo-100 text-indigo-600", label: "Datos" };
  return { icon: "📎", color: "bg-slate-100 text-slate-500", label: "Archivo" };
}

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function fmtDateTime(value?: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleString("es-ES");
}

function isPreviewable(mime: string) {
  return mime === "application/pdf" || mime.startsWith("image/") || mime.startsWith("text/");
}

function isPdfFile(mime: string, name: string) {
  const n = (name || "").toLowerCase();
  return mime === "application/pdf" || n.endsWith(".pdf");
}

function isWordFile(mime: string, name: string) {
  const n = name.toLowerCase();
  return mime.includes("word") || mime.includes("officedocument.wordprocessingml") || mime.includes("opendocument.text") ||
    ['.doc','.docx','.odt','.rtf','.dot','.dotx'].some(e => n.endsWith(e));
}

function isExcelFile(mime: string, name: string) {
  const n = name.toLowerCase();
  return (
    mime.includes("excel") ||
    mime.includes("spreadsheetml") ||
    mime.includes("spreadsheet") ||
    n.endsWith(".xlsx") ||
    n.endsWith(".xls") ||
    n.endsWith(".xlsm") ||
    n.endsWith(".xlsb") ||
    n.endsWith(".csv")
  );
}

// ── Tab: Adjuntos ─────────────────────────────────────────────
// Delegates entirely to the shared FilesTabPanel component so all features
// (copy/paste, bulk upload, templates, etc.) are available in both modules.
function TabAdjuntos({ clientId, client }: { clientId: string; client: any }) {
  return <FilesTabPanel entityId={clientId} entity={client} />;
}

function _TabAdjuntosOld({ clientId, client }: { clientId: string; client: any }) {
  const { getToken } = useAuth();

  const [files, setFiles]           = useState<any[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [uploading, setUploading]   = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [preview, setPreview]       = useState<{ url: string; name: string; mime: string; fileId?: string; appType?: 'word' | 'excel' } | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [genLoading, setGenLoading] = useState<string | null>(null);
  // DocPlant templates
  const [docPlantFolders, setDocPlantFolders] = useState<{ name: string; files: { name: string; path: string; ext: string }[] }[]>([]);
  const [docPlantLoading, setDocPlantLoading] = useState(false);
  const [docPlantError, setDocPlantError]     = useState<string | null>(null);
  const [templateTab, setTemplateTab] = useState<'docplant' | 'generated'>('docplant');
  const [templateSearch, setTemplateSearch] = useState('');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  // Preview panel de plantillas
  const [selectedTpl, setSelectedTpl] = useState<{ path: string; name: string; ext: string } | null>(null);
  const [tplPreviewHtml, setTplPreviewHtml] = useState<string | null>(null);
  const [tplPreviewUrl, setTplPreviewUrl] = useState<string | null>(null);
  const [tplPreviewMime, setTplPreviewMime] = useState<string | null>(null);
  const [tplPreviewLoading, setTplPreviewLoading] = useState(false);
  // Thumbnails de imágenes (blobURL por fileId)
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const loadingThumbIds = useRef<Set<string>>(new Set());
  const previewBlobUrl  = useRef<string | null>(null);
  const tplPreviewBlobUrl = useRef<string | null>(null);
  const tplPreviewAbort  = useRef<AbortController | null>(null);
  const openUrlCache     = useRef<Map<string, string>>(new Map());
  // Cache de vistas previas: evita re-fetch del mismo archivo
  const previewCache = useRef<Map<string, { url: string; name: string; mime: string; appType?: 'word' | 'excel' }>>(new Map());
  const fileInputRef   = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  // Modal para editar nombre y tipo de adjunto
  const [editingFile, setEditingFile] = useState<{ id: string; document_name: string; attachment_type: string } | null>(null);
  const [editDocName, setEditDocName] = useState('');
  const [editAttachmentType, setEditAttachmentType] = useState('Sin clasificar');
  const [savingMetadata, setSavingMetadata] = useState(false);
  const [pdfOpenMenu, setPdfOpenMenu] = useState<{ file: any; x: number; y: number } | null>(null);
  const [openingMessage, setOpeningMessage] = useState<string | null>(null);
  // Plantilla pendiente de guardar
  const [pendingTemplate, setPendingTemplate] = useState<{ filePath: string; fileName: string } | null>(null);
  // Cola de archivos pendientes de adjuntar (mostrar modal uno a uno)
  const [uploadQueue, setUploadQueue]       = useState<File[]>([]);
  const [uploadQueueTotal, setUploadQueueTotal] = useState(0);
  const pendingUploadFile = useRef<File | null>(null);
  const openingMessageTimer = useRef<number | null>(null);
  // Vista previa de Word
  const [wordPreview, setWordPreview] = useState<{ id: string; name: string; mime: string } | null>(null);

  const revokePreviewEntry = useCallback((fileId: string) => {
    const cached = previewCache.current.get(fileId);
    if (cached?.url?.startsWith('blob:')) {
      try { URL.revokeObjectURL(cached.url); } catch (_) {}
    }
    previewCache.current.delete(fileId);
    if (previewBlobUrl.current === cached?.url) {
      previewBlobUrl.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      for (const entry of previewCache.current.values()) {
        if (entry.url?.startsWith('blob:')) {
          try { URL.revokeObjectURL(entry.url); } catch (_) {}
        }
      }
      previewCache.current.clear();
      if (previewBlobUrl.current) {
        try { URL.revokeObjectURL(previewBlobUrl.current); } catch (_) {}
        previewBlobUrl.current = null;
      }
    };
  }, []);

  const showOpeningMessage = useCallback((message: string) => {
    setOpeningMessage(message);
    if (openingMessageTimer.current) window.clearTimeout(openingMessageTimer.current);
    openingMessageTimer.current = window.setTimeout(() => {
      setOpeningMessage(null);
      openingMessageTimer.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    if (!pdfOpenMenu) return;
    const closeMenu = () => setPdfOpenMenu(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPdfOpenMenu(null);
    };
    window.addEventListener('click', closeMenu);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('click', closeMenu);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [pdfOpenMenu]);

  // ── Cargar thumbnails de imágenes ─────────────────────────────
  const loadThumb = useCallback(async (fileId: string) => {
    if (loadingThumbIds.current.has(fileId)) return;
    loadingThumbIds.current.add(fileId);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}/${fileId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setThumbs(prev => ({ ...prev, [fileId]: url }));
    } catch (_e) {
      loadingThumbIds.current.delete(fileId);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);

  // ── Descargar archivo con autenticación ──────────────────────
  const downloadWithAuth = useCallback(async (fileId: string, fileName: string) => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}/${fileId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        aviso(t("Error al descargar: {v}", { v: err.error || res.status }));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (_e) {
      aviso(t("Error al descargar el archivo"));
    }
  }, [clientId, getToken]);

  const getTempOpenUrl = useCallback(async (fileId: string) => {
    const cached = openUrlCache.current.get(fileId);
    if (cached) return cached;

    const token = await getToken({ skipCache: true });
    const res = await fetch(`/api/files/${clientId}/${fileId}/temp-token`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await safeJson(res);
    if (!res.ok || !data?.token) {
      throw new Error(data?.error || t("No se pudo generar el acceso temporal."));
    }

    const resolved = resolveApiUrl(`/api/files/dl/${data.token}`);
    const absoluteUrl = /^https?:\/\//i.test(resolved) ? resolved : `${window.location.origin}${resolved}`;
    openUrlCache.current.set(fileId, absoluteUrl);
    return absoluteUrl;
  }, [clientId, getToken]);

  const openPdfInBrowser = useCallback(async (file: any) => {
    try {
      showOpeningMessage('Abriendo con navegador...');
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}/${file.id}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        aviso(t("Error al abrir PDF: {v}", { v: err.error || res.status }));
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (_e) {
      setOpeningMessage(null);
      aviso(t("No se pudo abrir el PDF en el navegador."));
    }
  }, [clientId, getToken, showOpeningMessage]);

  const openPdfWithPdfStudio = useCallback(async (file: any) => {
    try {
      showOpeningMessage('Abriendo con PDF Studio...');
      const tempUrl = await getTempOpenUrl(file.id);
      const b64 = encodeVantiaPayload({
        url: tempUrl,
        syncUrl: `${tempUrl}/sync`,
        name: file.original_name || 'documento.pdf',
        preferredApp: 'pdfstudio',
      });
      window.location.href = `vantia:${b64}`;
    } catch (error: any) {
      setOpeningMessage(null);
      aviso(error?.message || t("No se pudo abrir el PDF en PDF Studio."));
    }
  }, [getTempOpenUrl, showOpeningMessage]);

  const showPdfOpenMenu = useCallback((event: React.MouseEvent, file: any) => {
    event.preventDefault();
    event.stopPropagation();
    setPdfOpenMenu({ file, x: event.clientX, y: event.clientY });
  }, []);

  // ── Cargar archivos ──────────────────────────────────────────
  // silent=true: refresco en segundo plano — no muestra spinner
  const loadFiles = useCallback(async (silent = false) => {
    if (!silent) setLoadingFiles(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await safeJson(res);
      if (res.ok) {
        const fileList: any[] = data.data || [];
        setFiles(fileList);
        for (const f of fileList) {
          if (f.mimetype?.startsWith('image/')) loadThumb(f.id);
          if (f.open_token) {
            const resolved = resolveApiUrl(`/api/files/dl/${f.open_token}`);
            const abs = /^https?:\/\//i.test(resolved) ? resolved : `${window.location.origin}${resolved}`;
            openUrlCache.current.set(f.id, abs);
          }
        }
      }
    } catch (_e) {}
    finally { if (!silent) setLoadingFiles(false); }
  }, [clientId, loadThumb]);

  useEffect(() => { loadFiles(); }, [loadFiles]);

  // Auto-refrescar adjuntos cada 45s y al volver a la pestaña — silencioso (sin spinner)
  useAutoRefresh(() => loadFiles(true), { intervalMs: 45_000, enabled: !!clientId });

  // ── Abrir modal para el primer archivo de la cola ────────────
  const openNextUploadModal = useCallback((file: File, queue: File[], total: number) => {
    pendingUploadFile.current = file;
    setUploadQueue(queue);
    setUploadQueueTotal(total);
    const baseName = file.name.replace(/\.[^/.]+$/, '');
    setEditDocName(baseName);
    setEditAttachmentType('Sin clasificar');
    setEditingFile({ id: 'PENDING_UPLOAD', document_name: baseName, attachment_type: 'Sin clasificar' });
  }, []);

  // ── Interceptar selección: mostrar modal en lugar de subir directo ──
  const enqueueFiles = useCallback((fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (!arr.length) return;
    const [first, ...rest] = arr;
    openNextUploadModal(first, rest, arr.length);
  }, [openNextUploadModal]);

  // ── Subir UN archivo con nombre y tipo ya confirmados ────────
  const uploadSingleFile = async () => {
    const file = pendingUploadFile.current;
    if (!file) return;
    setSavingMetadata(true);
    try {
      const token = await getToken({ skipCache: true });
      const fd = new FormData();
      fd.append('files', file);
      const res = await fetch(`/api/files/${clientId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (res.ok) {
        const data = await res.json();
        const fileId = data.data?.[0]?.id;
        if (fileId) {
          // Aplicar nombre y tipo seleccionados
          await fetch(`/api/files/${clientId}/${fileId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({
              document_name: editDocName.trim() || null,
              attachment_type: editAttachmentType,
            }),
          });
        }
        await loadFiles();
        window.dispatchEvent(new CustomEvent('historial-changed'));
      }
    } catch (_e) {}
    finally {
      setSavingMetadata(false);
      setEditingFile(null);
      pendingUploadFile.current = null;
      // Procesar siguiente archivo de la cola
      if (uploadQueue.length > 0) {
        const [next, ...rest] = uploadQueue;
        openNextUploadModal(next, rest, uploadQueueTotal);
      } else {
        setUploadQueueTotal(0);
      }
    }
  };

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); setIsDragOver(false);
    const items = e.dataTransfer.items;
    const fileArr: File[] = [];
    for (const item of Array.from(items)) {
      const f = item.getAsFile();
      if (f) fileArr.push(f);
    }
    enqueueFiles(fileArr);
  }, [enqueueFiles]);

  // ── Borrar archivo ───────────────────────────────────────────
  const handleDelete = async (fileId: string) => {
    const token = await getToken({ skipCache: true });
    await fetch(`/api/files/${clientId}/${fileId}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    setFiles(prev => prev.filter(f => f.id !== fileId));
    revokePreviewEntry(fileId);
    if (preview?.fileId === fileId) setPreview(null);
    window.dispatchEvent(new CustomEvent('historial-changed'));
  };

  const openWithApp = useCallback(async (f: any) => {
    const ext = (f.original_name || '').split('.').pop()?.toLowerCase() ?? '';
    const wordExts  = ['doc','docx','odt','rtf','dot','dotx'];
    const excelExts = ['xls','xlsx','xlsm','xlsb','ods','csv'];
    const pptExts   = ['ppt','pptx','odp'];
    const isOffice  = wordExts.includes(ext) || excelExts.includes(ext) || pptExts.includes(ext);

    if (isOffice) {
      const tempUrl = openUrlCache.current.get(f.id);
      openUrlCache.current.delete(f.id);
      void loadFiles(true);

      if (tempUrl) {
        const b64 = encodeVantiaPayload({
          url: tempUrl,
          syncUrl: `${tempUrl}/sync`,
          name: f.original_name || `documento.${ext || 'bin'}`,
        });
        window.location.href = `vantia:${b64}`;
        return;
      }
      await downloadWithAuth(f.id, f.original_name);
      return;
    }

    await downloadWithAuth(f.id, f.original_name);
  }, [downloadWithAuth, loadFiles]);

  const openInWord = openWithApp;

  // ── Vista previa ─────────────────────────────────────────────
  const openPreview = async (f: any) => {
    // Servir desde caché si ya fue cargado antes
    const cached = previewCache.current.get(f.id);
    if (cached) {
      setPreview(cached);
      return;
    }

    const token = await getToken({ skipCache: true });

    // Para cualquier tipo no PDF/imagen: intentar conversión a PDF via LibreOffice
    const isPdf = f.mimetype === 'application/pdf';
    const isImage = f.mimetype?.startsWith('image/');
    if (!isPdf && !isImage) {
      const pdfRes = await fetch(`/api/files/${clientId}/${f.id}/preview-pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const contentType = pdfRes.headers.get('content-type') || '';
      if (pdfRes.ok && contentType.includes('application/pdf')) {
        const blob = await pdfRes.blob();
        const url = URL.createObjectURL(blob);
        previewBlobUrl.current = url;
        const entry = { url, name: f.original_name, mime: 'application/pdf', fileId: f.id };
        previewCache.current.set(f.id, entry);
        setPreview(entry);
        return;
      }
      setPreview({ url: '', name: f.original_name, mime: 'unsupported', fileId: f.id });
      return;
    }

    const endpoint = `/api/files/${clientId}/${f.id}/download`;

    const res = await fetch(endpoint, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) {
      setPreview({ url: '', name: f.original_name, mime: 'error', fileId: f.id });
      return;
    }

    if (isExcelFile(f.mimetype || '', f.original_name || '')) {
      const html = await res.text();
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      previewBlobUrl.current = url;
      const entry = { url, name: f.original_name, mime: 'text/html', fileId: f.id, appType: 'excel' as const };
      previewCache.current.set(f.id, entry);
      setPreview(entry);
    } else {
      const mime = f.mimetype || 'application/octet-stream';
      const previewable = mime === 'application/pdf' || mime.startsWith('image/') || mime.startsWith('text/');
      if (!previewable) {
        setPreview({ url: '', name: f.original_name, mime: 'unsupported', fileId: f.id });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      previewBlobUrl.current = url;
      const entry = { url, name: f.original_name, mime, fileId: f.id };
      previewCache.current.set(f.id, entry);
      setPreview(entry);
    }
  };

  // ── Mostrar modal para crear documento en blanco ──────────────
  const showCreateBlankModal = () => {
    setEditingFile({ id: 'NEW_BLANK', document_name: '', attachment_type: 'Sin clasificar' });
    setEditDocName('');
    setEditAttachmentType('Sin clasificar');
  };

  // ── Documento en blanco (después de ingresar nombre y tipo) ────
  const createBlankDoc = async () => {
    if (!editingFile || editingFile.id !== 'NEW_BLANK') return;
    setSavingMetadata(true);
    const token = await getToken({ skipCache: true });
    try {
      // POST a nueva ruta que guarda directamente en BD con metadatos
      const res = await fetch(`/api/files/${clientId}/create-blank`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          document_name: editDocName,
          attachment_type: editAttachmentType,
        }),
      });
      if (!res.ok) throw new Error(t("Error: {status}", { status: res.status }));
      const data = await res.json();
      if (data.success && data.data) {
        setEditingFile(null);
        await loadFiles();
      }
    } catch (_e) {
      // Error al crear documento
    } finally {
      setSavingMetadata(false);
    }
  };

  // ── Cargar preview de una plantilla en el panel derecho ───────
  const loadTplPreview = async (file: { path: string; name: string; ext: string }) => {
    if (tplPreviewAbort.current) tplPreviewAbort.current.abort();
    const abort = new AbortController();
    tplPreviewAbort.current = abort;

    setSelectedTpl(file);
    setTplPreviewHtml(null);
    if (tplPreviewBlobUrl.current) {
      URL.revokeObjectURL(tplPreviewBlobUrl.current);
      tplPreviewBlobUrl.current = null;
    }
    setTplPreviewUrl(null);
    setTplPreviewMime(null);
    setTplPreviewLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      if (abort.signal.aborted) return;
      const isWordTemplate = file.ext === '.doc' || file.ext === '.docx';

      if (isWordTemplate) {
        const pdfRes = await fetch(`/api/files/templates/preview-pdf?path=${encodeURIComponent(file.path)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: abort.signal,
        });
        const contentType = pdfRes.headers.get('content-type') || '';
        if (pdfRes.ok && contentType.includes('application/pdf')) {
          const blob = await pdfRes.blob();
          if (abort.signal.aborted) return;
          const url = URL.createObjectURL(blob);
          tplPreviewBlobUrl.current = url;
          setTplPreviewUrl(url);
          setTplPreviewMime('application/pdf');
          return;
        }
      }

      const res = await fetch(`/api/files/templates/preview?path=${encodeURIComponent(file.path)}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: abort.signal,
      });
      const html = await res.text();
      if (abort.signal.aborted) return;
      setTplPreviewHtml(html);
      setTplPreviewMime('text/html');
    } catch (e: any) {
      if (e.name === 'AbortError') return;
      setTplPreviewHtml(`<html><body style="padding:20px;font-family:sans-serif;color:#dc2626"><p>${t("Error al cargar vista previa")}</p><p style="font-size:11px;color:#999">${e.message}</p></body></html>`);
      setTplPreviewMime('text/html');
    } finally {
      if (!abort.signal.aborted) setTplPreviewLoading(false);
    }
  };

  // ── Abrir modal plantillas y cargar DocPlant ──────────────────
  const openTemplatesModal = async (forceReload = false) => {
    setShowTemplates(true);
    setTemplateTab('docplant');
    setTemplateSearch('');
    setSelectedTpl(null);
    setTplPreviewHtml(null);
    if (tplPreviewBlobUrl.current) {
      URL.revokeObjectURL(tplPreviewBlobUrl.current);
      tplPreviewBlobUrl.current = null;
    }
    setTplPreviewUrl(null);
    setTplPreviewMime(null);
    if (docPlantFolders.length > 0 && !forceReload) return; // ya cargado
    setDocPlantLoading(true);
    setDocPlantError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch('/api/files/templates', { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(t("Error {status}: {statusText}", { status: res.status, statusText: res.statusText }));
      const data = await res.json();
      if (data.success) {
        setDocPlantFolders(data.data || []);
        if (data.data && data.data.length > 0) {
          setExpandedFolders(new Set([data.data[0].name]));
        } else {
          setDocPlantError(data.warning || t("No se encontraron plantillas en la carpeta DocPlant."));
        }
      } else {
        setDocPlantError(data.error || t("Error al cargar plantillas."));
      }
    } catch (e: any) {
      setDocPlantError(e.message || t("Error de conexión al cargar plantillas."));
    } finally {
      setDocPlantLoading(false);
    }
  };

  // ── Mostrar modal para adjuntar plantilla ──────────────────────
  const showTemplateModal = (filePath: string, fileName: string) => {
    setPendingTemplate({ filePath, fileName });
    // Extraer nombre sin extensión para usar como nombre de documento
    const baseName = fileName.replace(/\.[^/.]+$/, '');
    setEditingFile({ id: 'PENDING_TEMPLATE', document_name: '', attachment_type: 'Sin clasificar' });
    setEditDocName(baseName);
    setEditAttachmentType('Sin clasificar');
  };

  // ── Adjuntar plantilla de DocPlant (después de ingresar nombre y tipo) ────
  const downloadDocPlantTemplate = async () => {
    if (!pendingTemplate) return;
    setSavingMetadata(true);
    const token = await getToken({ skipCache: true });
    try {
      const res = await fetch(`/api/files/templates/download?path=${encodeURIComponent(pendingTemplate.filePath)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const blob = await res.blob();
      // Usar documento_name si se proporcionó, si no usar fileName
      const finalFileName = editDocName.trim() ? `${editDocName}.${pendingTemplate.fileName.split('.').pop()}` : pendingTemplate.fileName;
      const file = new File([blob], finalFileName, { type: blob.type });
      const fd = new FormData();
      fd.append('files', file);
      const uploadRes = await fetch(`/api/files/${clientId}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (uploadRes.ok) {
        const data = await uploadRes.json();
        const fileId = data.data?.[0]?.id;
        if (fileId) {
          // Actualizar metadatos si se proporcionó nombre diferente
          if (editDocName.trim() || editAttachmentType !== 'Sin clasificar') {
            await fetch(`/api/files/${clientId}/${fileId}`, {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                document_name: editDocName.trim() || null,
                attachment_type: editAttachmentType,
              }),
            });
          }
          await loadFiles();
        }
        setShowTemplates(false);
        setEditingFile(null);
        setPendingTemplate(null);
      }
    } catch (_e) {
      // Error al descargar plantilla
    } finally {
      setSavingMetadata(false);
    }
  };

  // ── Guardar metadatos del archivo (nombre y tipo) ──────────────
  const saveFileMetadata = async () => {
    if (!editingFile) return;
    setSavingMetadata(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}/${editingFile.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          document_name: editDocName,
          attachment_type: editAttachmentType,
        }),
      });
      if (res.ok) {
        previewCache.current.delete(editingFile.id); // invalidar caché (nombre puede haber cambiado)
        await loadFiles(); // Recargar lista
        setEditingFile(null);
      }
    } catch (_e) {}
    finally { setSavingMetadata(false); }
  };

  // ── Generar documento desde plantilla — guardar como adjunto ──
  const generateDoc = async (plantilla: typeof PLANTILLAS[0]) => {
    setGenLoading(plantilla.id);
    try {
      const html = plantilla.generate(client);
      const fileName = `${plantilla.id}_${client.first_name}_${client.last_name || ""}_${new Date().toISOString().split("T")[0]}.html`;
      const file = new File([new Blob([html], { type: "text/html;charset=utf-8" })], fileName, { type: "text/html" });
      const fd = new FormData();
      fd.append("files", file);
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${clientId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (res.ok) await loadFiles();
      setShowTemplates(false);
    } catch (_e) {
    } finally {
      setGenLoading(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de acciones */}
      <div className="flex flex-wrap gap-2 justify-between items-center">
        <p className="text-sm text-slate-500">
          {loadingFiles ? t("Cargando…") : tn(files.length, "{n} archivo", "{n} archivos")}
        </p>
        <div className="flex flex-wrap gap-2">
          {/* Importar carpeta */}
          <button
            onClick={() => folderInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-xl transition-all"
          >
            <FolderOpen size={13} />{" "}{t("Importar carpeta")}</button>
          {/* Subir archivos */}
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-xl transition-all"
          >
            <Upload size={13} />{" "}{t("Subir archivo")}</button>
          {/* Nuevo documento en blanco */}
          <button
            onClick={showCreateBlankModal}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-xl transition-all"
          >
            <FilePlus2 size={13} />{" "}{t("Nuevo")}</button>
          {/* Crear desde plantilla */}
          <button
            onClick={() => openTemplatesModal()}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm active:scale-95 transition-all"
          >
            <Sparkles size={13} />{" "}{t("Usar plantilla")}</button>
        </div>
      </div>

      {/* Inputs ocultos */}
      <input
        ref={fileInputRef} type="file" multiple className="hidden"
        onChange={e => { if (e.target.files) { enqueueFiles(e.target.files); e.target.value = ''; } }}
      />
      <input
        ref={folderInputRef} type="file" multiple className="hidden"
        {...({ webkitdirectory: "true", directory: "true" } as any)}
        onChange={e => { if (e.target.files) { enqueueFiles(e.target.files); e.target.value = ''; } }}
      />

      {/* Drop zone */}
      <div
        onDrop={onDrop}
        onDragOver={e => { e.preventDefault(); setIsDragOver(true); }}
        onDragLeave={() => setIsDragOver(false)}
        onClick={() => fileInputRef.current?.click()}
        className={`border-2 border-dashed rounded-xl p-8 flex flex-col items-center gap-2 cursor-pointer transition-all
          ${isDragOver ? "border-red-400 bg-red-50/50 scale-[1.01]" : "border-slate-200 hover:border-red-300 hover:bg-red-50/20"}`}
      >
        {uploading
          ? <><Spinner size="md" /><p className="text-sm font-medium text-red-600">{t("Subiendo archivos…")}</p></>
          : <><Upload size={26} className={isDragOver ? "text-red-500" : "text-slate-400"} />
              <p className={`text-sm font-medium ${isDragOver ? "text-red-600" : "text-slate-500"}`}>{t("Arrastra archivos o carpetas aquí")}</p>
              <p className="text-xs text-slate-400">{t("PDF, Word, Excel, imágenes — máx. 50 MB por archivo")}</p></>
        }
      </div>

      {/* Layout: lista + preview */}
      <div className="flex gap-3 items-start">
        {/* Lista de archivos */}
        <div className={`${preview ? "w-[42%] shrink-0" : "w-full"} transition-all duration-300`}>
          {loadingFiles ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 flex items-center justify-center">
              <Spinner size="md" />
            </div>
          ) : files.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 flex flex-col items-center gap-2 text-slate-400">
              <FileText size={36} className="opacity-20" />
              <p className="text-sm font-medium">{t("No hay documentos adjuntos")}</p>
              <p className="text-xs text-slate-300">{t("Sube archivos o crea documentos con las plantillas")}</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-slate-50 border-b border-slate-100">
                  <tr>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Archivo")}</th>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden lg:table-cell">{t("Documento")}</th>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Tipo")}</th>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Tamaño")}</th>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Fecha")}</th>
                    <th className="px-4 py-3 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden xl:table-cell">{t("Modificado")}</th>
                    <th className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {files.map((f: any) => {
                    const fi = fileIcon(f.mimetype, f.original_name);
                    const canPreview = isPreviewable(f.mimetype);
                    const canWord    = isWordFile(f.mimetype, f.original_name);
                    const canExcel   = isExcelFile(f.mimetype, f.original_name);
                    const isPdf      = isPdfFile(f.mimetype, f.original_name);
                    const handleNameClick = canWord || canExcel
                      ? () => openWithApp(f)
                      : isPdf
                        ? undefined
                      : canPreview
                        ? () => openPreview(f)
                        : undefined;
                    return (
                      <tr key={f.id} className="hover:bg-slate-50/60 transition-colors group">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            {/* Thumbnail para imágenes, icono con color para el resto */}
                            {f.mimetype?.startsWith('image/') && thumbs[f.id]
                              ? (
                                <img
                                  src={thumbs[f.id]}
                                  alt=""
                                  className="h-10 w-10 rounded-lg object-cover shrink-0 border border-slate-100 shadow-sm cursor-pointer hover:scale-105 transition-transform"
                                  onClick={handleNameClick}
                                />
                              ) : (
                                <span
                                  className={`h-10 w-10 rounded-lg flex items-center justify-center text-lg shrink-0 ${fi.color} ${f.mimetype?.startsWith('image/') ? 'animate-pulse' : ''} cursor-pointer hover:scale-105 transition-transform`}
                                  onClick={(event) => {
                                    if (f.mimetype?.startsWith('image/')) loadThumb(f.id);
                                    else if (isPdf) showPdfOpenMenu(event, f);
                                    else if (canPreview || canWord || canExcel) handleNameClick?.();
                                  }}
                                >
                                  {fi.icon}
                                </span>
                              )
                            }
                            <div className="min-w-0">
                              <button
                                onClick={isPdf ? (event) => showPdfOpenMenu(event, f) : handleNameClick}
                                className={`text-sm font-medium text-slate-700 text-left truncate block max-w-[180px] ${(canPreview || canWord || canExcel) ? "hover:text-red-600 hover:underline cursor-pointer" : ""}`}
                                title={canWord ? t("Abrir en Word") : canExcel ? t("Abrir en Excel") : isPdf ? t("Abrir PDF") : f.original_name}
                            >
                              {f.original_name}
                            </button>
                              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${fi.color}`}>
                                {fi.label}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 hidden lg:table-cell max-w-[150px] truncate" title={f.document_name || t("Sin nombre")}>
                          {f.document_name || <span className="text-slate-400 italic">{t("Sin nombre")}</span>}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 hidden md:table-cell">
                          <span className={`px-2 py-1 rounded text-[10px] font-medium ${fi.color}`}>
                            {f.attachment_type || t("Sin clasificar")}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-400 hidden md:table-cell">{fmtSize(f.size_bytes)}</td>
                        <td className="px-4 py-3 text-xs text-slate-400 hidden md:table-cell">
                          {fmtDateTime(f.created_at)}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-400 hidden xl:table-cell">
                          {f.updated_at && f.updated_at !== f.created_at
                            ? fmtDateTime(f.updated_at)
                            : <span className="text-slate-300">—</span>}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1 justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                            {/* Vista previa — no se toca */}
                            {(canPreview || canWord || canExcel) && (
                              <button onClick={() => openPreview(f)} title={t("Vista previa")}
                                className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors">
                                <Eye size={14} />
                              </button>
                            )}
                            {/* Editar metadatos */}
                            <button
                              title={t("Editar")}
                              className="p-1.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-lg transition-colors"
                              onClick={() => {
                                setEditingFile({ id: f.id, document_name: f.document_name || '', attachment_type: f.attachment_type || 'Sin clasificar' });
                                setEditDocName(f.document_name || '');
                                setEditAttachmentType(f.attachment_type || 'Sin clasificar');
                              }}
                            >
                              <Edit3 size={14} />
                            </button>
                            {/* Abrir / descargar */}
                            <button
                              title={canWord ? t("Abrir en Word") : canExcel ? t("Abrir en Excel") : isPdf ? t("Abrir PDF") : t("Descargar")}
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors"
                              onClick={isPdf ? (event) => showPdfOpenMenu(event, f) : () => openWithApp(f)}
                            >
                              <ExternalLink size={14} />
                            </button>
                            <button onClick={() => handleDelete(f.id)} title={t("Eliminar")}
                              className="peligro p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ── Panel de vista previa ── */}
        {preview && (
          <div
            className="flex-1 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col shadow-lg"
            style={{ position: "sticky", top: 16, height: "calc(100vh - 200px)" }}
          >
            {/* Cabecera del panel */}
            <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 border-b border-slate-100 shrink-0 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {/* Icono según tipo */}
                <span className="text-base shrink-0">
                  {preview.mime === "application/pdf" ? "📄"
                    : preview.mime.startsWith("image/") ? "🖼️"
                    : preview.appType === 'excel' ? "📊"
                    : "📝"}
                </span>
                <p className="text-xs font-bold text-slate-700 truncate" title={preview.name}>
                  {preview.name}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {/* Abrir / descargar */}
                {preview.fileId && (
                  <button
                    onClick={(event) => {
                      const sourceFile = files.find((item) => item.id === preview.fileId);
                      if (sourceFile && isPdfFile(sourceFile.mimetype || "", sourceFile.original_name || "")) {
                        showPdfOpenMenu(event, sourceFile);
                        return;
                      }
                      void openWithApp({ id: preview.fileId!, original_name: preview.name });
                    }}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-neutral-700 hover:text-neutral-900 hover:bg-neutral-100 px-2 py-1 rounded-lg transition-colors border border-neutral-200"
                  >
                    <ExternalLink size={11} />{" "}{t("Abrir")}{" "}{(() => {
                      const sourceFile = files.find((item) => item.id === preview.fileId);
                      return sourceFile && isPdfFile(sourceFile.mimetype || "", sourceFile.original_name || "") ? <ChevronDown size={11} /> : null;
                    })()}
                  </button>
                )}
                {/* Abrir en pestaña nueva */}
                <a
                  href={preview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                  title={t("Abrir en nueva pestaña")}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                </a>
                {/* Cerrar */}
                <button
                  onClick={() => {
                    setPreview(null);
                  }}
                  className="peligro p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                  title={t("Cerrar vista previa")}
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {/* Contenido de la preview */}
            <div className="flex-1 overflow-hidden relative">

              {/* ── PDF: visor nativo completo con zoom y páginas ── */}
              {preview.mime === "application/pdf" && (
                <iframe
                  src={`${preview.url}#toolbar=1&navpanes=1&scrollbar=1&view=FitH`}
                  className="w-full h-full border-0"
                  title={preview.name}
                  style={{ minHeight: 0 }}
                />
              )}

              {/* ── Imágenes: visor con fondo oscuro y tamaño completo ── */}
              {preview.mime.startsWith("image/") && (
                <div className="w-full h-full flex items-center justify-center bg-slate-800 overflow-auto p-3">
                  <img
                    src={preview.url}
                    alt={preview.name}
                    className="max-w-full max-h-full object-contain rounded shadow-2xl"
                    style={{ maxHeight: "calc(100vh - 260px)" }}
                  />
                </div>
              )}

              {/* ── Word / HTML: iframe con estilos completos ── */}
              {preview.mime === "text/html" && (
                <iframe
                  src={preview.url}
                  className="w-full h-full border-0 bg-white"
                  title={preview.name}
                  sandbox="allow-same-origin allow-scripts"
                  style={{ minHeight: 0 }}
                />
              )}

              {/* ── Texto plano ── */}
              {preview.mime.startsWith("text/") && preview.mime !== "text/html" && (
                <iframe
                  src={preview.url}
                  className="w-full h-full border-0 bg-white"
                  title={preview.name}
                  style={{ minHeight: 0 }}
                />
              )}

              {/* ── Error / Sin preview ── */}
              {(preview.mime === "error" || preview.mime === "unsupported") && (
                <div className="flex flex-col items-center justify-center h-full gap-4 text-slate-400 p-8">
                  <span className="text-5xl">📎</span>
                  <div className="text-center">
                    <p className="text-sm font-semibold text-slate-600 mb-1">{t("Vista previa no disponible")}</p>
                    <p className="text-xs text-slate-400">{t("Este formato no se puede mostrar directamente.")}</p>
                  </div>
                  {preview.fileId && (
                    <button
                      onClick={() => downloadWithAuth(preview.fileId!, preview.name)}
                      className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white text-sm font-semibold rounded-lg hover:bg-red-700 transition-colors"
                    >
                      <Download size={14} />{t("Descargar archivo")}</button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal plantillas */}
      {showTemplates && createPortal(
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40" onClick={() => {
          if (tplPreviewBlobUrl.current) {
            URL.revokeObjectURL(tplPreviewBlobUrl.current);
            tplPreviewBlobUrl.current = null;
          }
          setTplPreviewUrl(null);
          setTplPreviewMime(null);
          setShowTemplates(false);
        }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl mx-4 overflow-hidden flex flex-col" style={{ height: '88vh' }} onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-3 border-b border-slate-100 shrink-0 bg-slate-50">
              <div className="flex items-center gap-3">
                <Sparkles size={16} className="text-red-600" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">{t("Plantillas del despacho")}</h2>
                  <p className="text-[11px] text-slate-400">{t("Selecciona una plantilla para previsualizarla")}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {/* Tabs inline en el header */}
                <button
                  onClick={() => setTemplateTab('docplant')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${templateTab === 'docplant' ? 'bg-red-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
                >{t("📁 Plantillas")}</button>
                <button
                  onClick={() => setTemplateTab('generated')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${templateTab === 'generated' ? 'bg-red-600 text-white' : 'text-slate-500 hover:bg-slate-100'}`}
                >{t("✨ Generar")}</button>
                <div className="w-px h-5 bg-slate-200 mx-1" />
                <button onClick={() => {
                  if (tplPreviewBlobUrl.current) {
                    URL.revokeObjectURL(tplPreviewBlobUrl.current);
                    tplPreviewBlobUrl.current = null;
                  }
                  setTplPreviewUrl(null);
                  setTplPreviewMime(null);
                  setShowTemplates(false);
                }} className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg transition-colors">
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Tab: DocPlant — split layout */}
            {templateTab === 'docplant' && (
              <div className="flex flex-1 flex-col md:flex-row overflow-hidden">

                {/* LEFT: árbol de carpetas/archivos */}
                <div className="w-full md:w-72 max-h-56 md:max-h-none shrink-0 border-b md:border-b-0 md:border-r border-slate-100 flex flex-col overflow-hidden bg-white">
                  {/* Search */}
                  <div className="px-3 py-2.5 border-b border-slate-100 shrink-0">
                    <div className="relative">
                      <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        value={templateSearch}
                        onChange={e => setTemplateSearch(e.target.value)}
                        placeholder={t("Buscar plantilla…")}
                        className="w-full pl-7 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-400 focus:border-transparent"
                      />
                    </div>
                  </div>

                  {/* Añadir una plantilla que no está (03/12/2026) */}
                  <div className="px-3 pb-2.5 border-b border-slate-100 shrink-0">
                    <BotonAnadirPlantilla compacto onAnadidas={() => void openTemplatesModal(true)} />
                  </div>
                  {/* File tree */}
                  <div className="flex-1 overflow-y-auto p-2 space-y-1">
                    {docPlantLoading ? (
                      <div className="flex flex-col items-center justify-center py-12 gap-3 text-slate-400">
                        <Spinner size="md" />
                        <p className="text-xs">{t("Cargando plantillas…")}</p>
                      </div>
                    ) : docPlantError ? (
                      <div className="p-3">
                        <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-center">
                          <p className="text-xs font-bold text-amber-700 mb-1">{t("Error al cargar")}</p>
                          <p className="text-[11px] text-amber-600">{docPlantError}</p>
                        </div>
                        <button
                          onClick={() => openTemplatesModal(true)}
                          className="mt-2 w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg transition-all"
                        >
                          <Loader2 size={11} />{" "}{t("Reintentar")}</button>
                      </div>
                    ) : docPlantFolders.length === 0 ? (
                      <p className="text-center text-xs text-slate-400 py-8">{t("No se encontraron plantillas")}</p>
                    ) : (() => {
                      const q = templateSearch.toLowerCase().trim();
                      const filteredFolders = docPlantFolders.map(folder => ({
                        ...folder,
                        files: q ? folder.files.filter(f => f.name.toLowerCase().includes(q)) : folder.files,
                      })).filter(f => f.files.length > 0);

                      if (filteredFolders.length === 0) return <p className="text-center text-xs text-slate-400 py-6">{t("Sin resultados")}</p>;

                      return filteredFolders.map(folder => {
                        const isOpen = q ? true : expandedFolders.has(folder.name);
                        return (
                          <div key={folder.name}>
                            {/* Folder header */}
                            <button
                              onClick={() => {
                                setExpandedFolders(prev => {
                                  const next = new Set(prev);
                                  if (next.has(folder.name)) next.delete(folder.name);
                                  else next.add(folder.name);
                                  return next;
                                });
                              }}
                              className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-slate-50 transition-colors text-left"
                            >
                              <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                                <FolderOpen size={13} className="text-amber-500 shrink-0" />
                                <span className="truncate">{folder.name}</span>
                                <span className="text-[10px] font-normal text-slate-400 shrink-0">({folder.files.length})</span>
                              </span>
                              {isOpen ? <ChevronDown size={12} className="text-slate-400 shrink-0" /> : <ChevronR size={12} className="text-slate-400 shrink-0" />}
                            </button>
                            {/* Files */}
                            {isOpen && (
                              <div className="ml-3 border-l border-slate-100 pl-2 space-y-0.5 mt-0.5 mb-1">
                                {folder.files.map(f => {
                                  const isSelected = selectedTpl?.path === f.path;
                                  return (
                                    <button
                                      key={f.path}
                                      onClick={() => loadTplPreview(f)}
                                      className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${isSelected ? 'bg-red-50 text-red-700' : 'hover:bg-neutral-50 text-neutral-600'}`}
                                    >
                                      <span className="shrink-0 text-xs">{f.ext === '.docx' ? '📝' : '📄'}</span>
                                      <span className="text-xs truncate flex-1" title={f.name}>{f.name.replace(/\.[^.]+$/, '')}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </div>
                </div>

                {/* RIGHT: preview panel */}
                <div className="flex-1 flex flex-col overflow-hidden bg-slate-50">
                  {!selectedTpl ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-3">
                      <svg width="48" height="48" viewBox="0 0 48 48" fill="none" className="opacity-30"><rect x="8" y="4" width="32" height="40" rx="3" fill="#94a3b8"/><rect x="13" y="14" width="22" height="2" rx="1" fill="white"/><rect x="13" y="20" width="22" height="2" rx="1" fill="white"/><rect x="13" y="26" width="14" height="2" rx="1" fill="white"/></svg>
                      <p className="text-sm">{t("Selecciona una plantilla para previsualizar")}</p>
                    </div>
                  ) : (
                    <>
                      {/* Preview toolbar */}
                      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 bg-white shrink-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm">{selectedTpl.ext === '.docx' ? '📝' : '📄'}</span>
                          <span className="text-xs font-semibold text-slate-700 truncate">{selectedTpl.name}</span>
                          <span className="text-[10px] text-slate-400 font-mono uppercase shrink-0">{selectedTpl.ext}</span>
                        </div>
                        <button
                          onClick={() => showTemplateModal(selectedTpl.path, selectedTpl.name)}
                          className="shrink-0 ml-3 flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg active:scale-95 transition-all"
                        >
                          <Download size={12} />{" "}{t("Seleccionar")}</button>
                      </div>
                      {/* Preview content */}
                      <div className="flex-1 overflow-hidden relative">
                        {tplPreviewLoading ? (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-400">
                            <Spinner size="lg" />
                            <p className="text-sm">{t("Cargando vista previa…")}</p>
                          </div>
                        ) : tplPreviewMime === 'application/pdf' && tplPreviewUrl ? (
                          <iframe
                            key={tplPreviewUrl}
                            src={`${tplPreviewUrl}#toolbar=1&navpanes=1&scrollbar=1&view=FitH`}
                            className="w-full h-full border-0"
                            title={t("Vista previa de plantilla")}
                          />
                        ) : tplPreviewHtml ? (
                          <iframe
                            key={selectedTpl?.path}
                            srcDoc={tplPreviewHtml}
                            className="w-full h-full border-0"
                            title={t("Vista previa de plantilla")}
                            sandbox="allow-same-origin"
                          />
                        ) : null}
                      </div>
                    </>
                  )}
                </div>

              </div>
            )}

            {/* Tab: Generated */}
            {templateTab === 'generated' && (
              <div className="flex-1 overflow-y-auto">
                <div className="p-5 grid grid-cols-2 gap-3">
                  {PLANTILLAS.map(p => {
                    const Icon = p.icon;
                    return (
                      <button
                        key={p.id}
                        onClick={() => generateDoc(p)}
                        disabled={genLoading === p.id}
                        className={`flex items-start gap-3 p-4 border rounded-xl text-left hover:shadow-md active:scale-[0.98] transition-all ${p.color} hover:opacity-90`}
                      >
                        <div className="shrink-0 mt-0.5">
                          {genLoading === p.id ? <Loader2 size={18} className="animate-spin" /> : <Icon size={18} />}
                        </div>
                        <div>
                          <p className="text-sm font-bold leading-snug">{p.label}</p>
                          <p className="text-[11px] opacity-70 mt-0.5">{p.desc}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="px-6 py-3 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-400">{t("Documentos pre-rellenados con datos de")}{" "}<strong>{client.first_name} {client.last_name || ""}</strong>{" "}{t("· Se generan como HTML apto para Word")}</div>
              </div>
            )}

          </div>
        </div>,
        document.body
      )}

      {openingMessage && (
        <div className="fixed right-5 top-5 z-[10004] rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700 shadow-2xl">
          {openingMessage}
        </div>
      )}

      {pdfOpenMenu && createPortal(
        <div
          className="fixed z-[10003] min-w-[220px] rounded-xl border border-slate-200 bg-white p-1 shadow-2xl"
          style={{ left: Math.min(pdfOpenMenu.x, window.innerWidth - 236), top: Math.min(pdfOpenMenu.y + 8, window.innerHeight - 120) }}
          onClick={(event) => event.stopPropagation()}
        >
          <button
            onClick={() => {
              void openPdfInBrowser(pdfOpenMenu.file);
              setPdfOpenMenu(null);
            }}
            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
          >{t("Abrir en navegador")}</button>
          <button
            onClick={() => {
              void openPdfWithPdfStudio(pdfOpenMenu.file);
              setPdfOpenMenu(null);
            }}
            className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100"
          >{t("Abrir con PDF Studio")}</button>
        </div>,
        document.body
      )}

      {/* Modal vista previa de Word */}
      {wordPreview && createPortal(
        <div className="fixed inset-0 z-[10001] flex items-center justify-center bg-black/40" onClick={() => setWordPreview(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50">
              <div className="flex items-center gap-3">
                <FileText size={20} className="text-neutral-700" />
                <div>
                  <p className="text-sm font-bold text-slate-900">{t("Vista previa")}</p>
                  <p className="text-xs text-slate-500 mt-0.5 truncate max-w-xs">{wordPreview.name}</p>
                </div>
              </div>
              <button onClick={() => setWordPreview(null)} className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors">
                <X size={16} />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600">{t("Este es un documento Word. Vamos a intentar abrirlo directamente en Microsoft Word.")}</p>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setWordPreview(null);
                    openInWord({ id: wordPreview.id, original_name: wordPreview.name });
                  }}
                  className="flex-1 px-4 py-2.5 bg-red-700 text-white font-medium text-sm rounded-lg hover:bg-red-800 transition-colors flex items-center justify-center gap-2"
                >
                  <ExternalLink size={14} />{t("Abrir en Word")}</button>
                <button
                  onClick={() => setWordPreview(null)}
                  className="flex-1 px-4 py-2.5 bg-slate-100 text-slate-700 font-medium text-sm rounded-lg hover:bg-slate-200 transition-colors"
                >{t("Cerrar")}</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal editar metadatos del archivo */}
      {editingFile && createPortal(
        <div className="fixed inset-0 z-[10002] flex items-center justify-center bg-black/40" onClick={() => setEditingFile(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden" onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {editingFile.id === 'NEW_BLANK'
                    ? t("Nuevo documento")
                    : editingFile.id === 'PENDING_TEMPLATE'
                    ? t("Usar plantilla")
                    : editingFile.id === 'PENDING_UPLOAD'
                    ? t("Adjuntar archivo")
                    : t("Editar documento")}
                </h2>
                {editingFile.id === 'PENDING_UPLOAD' && uploadQueueTotal > 1 && (
                  <p className="text-[11px] text-slate-400 mt-0.5">{t("Archivo")}{" "}{uploadQueueTotal - uploadQueue.length}{" "}{t("de")}{" "}{uploadQueueTotal}
                  </p>
                )}
              </div>
              <button
                onClick={() => {
                  setEditingFile(null);
                  if (editingFile.id === 'PENDING_UPLOAD') {
                    setUploadQueue([]); setUploadQueueTotal(0); pendingUploadFile.current = null;
                  }
                }}
                className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Contenido */}
            <div className="p-6 space-y-4">
              {/* Nombre del documento */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">{t("Nombre del documento")}</label>
                <input
                  type="text"
                  value={editDocName}
                  onChange={(e) => setEditDocName(e.target.value)}
                  placeholder={t("Ej: 1. - Consentimiento")}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500"
                  autoFocus
                />
                {editingFile.id === 'PENDING_UPLOAD' && pendingUploadFile.current && (
                  <p className="text-[11px] text-slate-400 mt-1">{t("Archivo:")}{" "}<span className="font-medium text-slate-500">{pendingUploadFile.current.name}</span>
                  </p>
                )}
              </div>

              {/* Tipo de adjunto */}
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">{t("Tipo de adjunto")}</label>
                <select
                  value={editAttachmentType}
                  onChange={(e) => setEditAttachmentType(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500"
                >
                  <option value="Sin clasificar">{t("Sin clasificar")}</option>
                  <option value="AUTO">{t("AUTO")}</option>
                  <option value="ESCRITO PROCESAL">{t("ESCRITO PROCESAL")}</option>
                  <option value="FACTURAS">{t("FACTURAS")}</option>
                  <option value="PODER">{t("PODER")}</option>
                  <option value="EVIDENCIA">{t("EVIDENCIA")}</option>
                </select>
              </div>
            </div>

            {/* Footer */}
            <div className="flex gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50">
              <button
                onClick={() => {
                  setEditingFile(null);
                  if (editingFile.id === 'PENDING_UPLOAD') {
                    setUploadQueue([]); setUploadQueueTotal(0); pendingUploadFile.current = null;
                  }
                }}
                className="flex-1 px-4 py-2 text-sm font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
              >
                {editingFile.id === 'PENDING_UPLOAD' && uploadQueueTotal > 1 ? t("Cancelar todo") : t("Cancelar")}
              </button>
              <button
                onClick={() => {
                  if (editingFile.id === 'NEW_BLANK') createBlankDoc();
                  else if (editingFile.id === 'PENDING_TEMPLATE') downloadDocPlantTemplate();
                  else if (editingFile.id === 'PENDING_UPLOAD') uploadSingleFile();
                  else saveFileMetadata();
                }}
                disabled={savingMetadata || (editingFile.id !== 'PENDING_UPLOAD' && !editDocName.trim())}
                className="flex-1 px-4 py-2 text-sm font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 transition-colors"
              >
                {savingMetadata
                  ? t("Subiendo...")
                  : editingFile.id === 'NEW_BLANK'
                  ? t("Crear")
                  : editingFile.id === 'PENDING_TEMPLATE'
                  ? t("Usar")
                  : editingFile.id === 'PENDING_UPLOAD'
                  ? (uploadQueue.length > 0 ? t("Adjuntar ({v}/{uploadQueueTotal})", { v: uploadQueueTotal - uploadQueue.length, uploadQueueTotal: uploadQueueTotal }) : t("Adjuntar"))
                  : t("Guardar")}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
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

  // Auto-start inline edit when navigated with ?edit=1
  const autoEditRef = useRef(false);
  useEffect(() => {
    if (searchParams.get("edit") !== "1" || !client || autoEditRef.current) return;
    autoEditRef.current = true;
    setEditForm({
      first_name: client.first_name || "",
      last_name: client.last_name || "",
      commercial_name: client.commercial_name || "",
      type: client.type || "CLIENTE",
      client_status: client.client_status || "Alta",
      document_type: client.document_type || "DNI",
      nif_cif: client.nif_cif || "",
      legal_nature: client.legal_nature || "",
      gender: client.gender || "",
      birth_date: client.birth_date ? client.birth_date.slice(0, 10) : "",
      nationality: client.nationality || "",
      expedition_country: client.expedition_country || "",
      address_street: client.address_street || "",
      address_town: client.address_town || "",
      address_cp: client.address_cp || "",
      address_province: client.address_province || "",
      address_country: client.address_country || "",
      email: client.email || "",
      phone_1: client.phone_1 || "",
      phone_mobile: client.phone_mobile || "",
      phone_2: client.phone_2 || "",
      phone_3: client.phone_3 || "",
      phone_fax: client.phone_fax || "",
      website: client.website || "",
      date_alta: client.date_alta ? client.date_alta.slice(0, 10) : "",
      date_baja: client.date_baja ? client.date_baja.slice(0, 10) : "",
      lopd: client.lopd || "",
      commercial_communications: client.commercial_communications || "",
      idioma: client.idioma || "es",
      center: client.center || "",
      iban: client.iban || "",
      bic: client.bic || "",
      mandato_numero: client.mandato_numero || "",
      mandato_fecha: client.mandato_fecha ? String(client.mandato_fecha).slice(0, 10) : "",
      referencia_cliente: client.referencia_cliente || "",
    });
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
    setEditForm({
      first_name: client.first_name || "",
      last_name: client.last_name || "",
      commercial_name: client.commercial_name || "",
      type: client.type || "CLIENTE",
      client_status: client.client_status || "Alta",
      document_type: client.document_type || "DNI",
      nif_cif: client.nif_cif || "",
      legal_nature: client.legal_nature || "",
      gender: client.gender || "",
      birth_date: client.birth_date ? client.birth_date.slice(0, 10) : "",
      nationality: client.nationality || "",
      expedition_country: client.expedition_country || "",
      address_street: client.address_street || "",
      address_town: client.address_town || "",
      address_cp: client.address_cp || "",
      address_province: client.address_province || "",
      address_country: client.address_country || "",
      email: client.email || "",
      phone_1: client.phone_1 || "",
      phone_mobile: client.phone_mobile || "",
      phone_2: client.phone_2 || "",
      phone_3: client.phone_3 || "",
      phone_fax: client.phone_fax || "",
      website: client.website || "",
      date_alta: client.date_alta ? client.date_alta.slice(0, 10) : "",
      date_baja: client.date_baja ? client.date_baja.slice(0, 10) : "",
      lopd: client.lopd || "",
      commercial_communications: client.commercial_communications || "",
      idioma: client.idioma || "es",
      center: client.center || "",
      iban: client.iban || "",
      bic: client.bic || "",
      mandato_numero: client.mandato_numero || "",
      mandato_fecha: client.mandato_fecha ? String(client.mandato_fecha).slice(0, 10) : "",
      referencia_cliente: client.referencia_cliente || "",
    });
    setEditing(true);
    setActiveTab("perfil");
  };

  const handleSaveClient = async () => {
    if (!editForm?.first_name?.trim() && !editForm?.commercial_name?.trim()) return;
    setSaving(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/entities/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...editForm, expectedUpdatedAt: client?.updated_at }),
      });
      const d = await safeJson(res);
      if (!res.ok) {
        // Si alguien más guardó un cambio mientras este cliente estaba abierto en
        // edición, el backend responde 409 con conflict:true en vez de
        // sobreescribir en silencio -- se ofrece recargar en vez de un simple
        // "error al guardar" que no explica qué pasó.
        if (res.status === 409 && d.conflict) {
          if (await confirmar({ titulo: t("Alguien ha cambiado este cliente mientras lo editabas"), mensaje: t("{error}\n\n¿Recargar el cliente ahora? Perderás los cambios que no hayas guardado.", { error: d.error }), confirmar: t("Recargar") })) {
            setEditing(false);
            setEditForm(null);
            await fetchClient();
          }
          return;
        }
        aviso(d.error || t("Error al guardar"));
        return;
      }
      setEditing(false);
      setEditForm(null);
      await fetchClient();
    } catch (e: any) {
      aviso(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">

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
                      <EF label={t("IBAN")}><input value={editForm.iban} onChange={e => setEF("iban", e.target.value)} placeholder={t("ES00 0000 0000 0000 0000 0000")} className={EI} /></EF>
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


