import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Spinner } from "../components/Spinner";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  Library, Landmark, Scale, ShieldCheck, Search, Loader2, ExternalLink,
  FileText, BookOpen, AlertCircle, CheckCircle2, X, ChevronDown, ChevronRight, ChevronLeft,
  Copy, Check, BookmarkPlus, Clock, Briefcase, Info,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { t, tn, locale } from '../lib/i18n';

// ── Búsquedas recientes (localStorage) ──────────────────────────────────────
// Puramente local: no hay endpoint de "historial de búsquedas" en el backend,
// y no hace falta uno para algo tan ligero -- guardamos las últimas consultas
// BOE vistas para no obligar a repetir la búsqueda cada vez que se vuelve al
// módulo.
const BOE_RECENT_KEY = "vantia_boe_recientes_v1";
const BOE_RECENT_MAX = 8;
interface BoeRecentItem { id: string; titulo: string | null; viewedAt: string }
function loadBoeRecent(): BoeRecentItem[] {
  try {
    const raw = localStorage.getItem(BOE_RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}
function pushBoeRecent(item: BoeRecentItem) {
  try {
    const current = loadBoeRecent().filter((entry) => entry.id !== item.id);
    const next = [item, ...current].slice(0, BOE_RECENT_MAX);
    localStorage.setItem(BOE_RECENT_KEY, JSON.stringify(next));
    return next;
  } catch { return loadBoeRecent(); }
}

interface ProviderInfo {
  key: string;
  name: string;
  status: string;
  mode: string;
  docsUrl: string;
  searchUrl: string;
  supports: string[];
  note: string;
  configured?: boolean;
  requiresCertificate?: boolean;
}

interface BoeDocumentResponse {
  id: string;
  titulo: string | null;
  rango: string | null;
  fecha_publicacion: string | null;
  fecha_disposicion: string | null;
  departamento: string | null;
  estado_consolidacion: string | null;
  materias: string[];
  urlHtml: string;
  urlPdf: string;
  blocks: Array<{
    id: string | null;
    titulo: string | null;
    fecha_actualizacion: string | null;
    url: string | null;
  }>;
}

interface BoeBlockResponse {
  documentId: string;
  id: string | null;
  tipo: string | null;
  titulo: string | null;
  idNorma: string | null;
  fechaPublicacion: string | null;
  fechaVigencia: string | null;
  paragraphs: string[];
  quotes: string[];
  rawXml: string;
  sourceUrl: string;
  htmlUrl: string;
}

interface BoeSearchResult {
  identificador: string | null;
  titulo: string | null;
  numero_oficial: string | null;
  fecha_publicacion: string | null;
  fecha_disposicion: string | null;
  departamento: string | null;
  rango: string | null;
  estado_consolidacion: string | null;
  url_html_consolidada: string | null;
}

interface BoeAdvancedFilters {
  title: string;
  texto: string;
  rango: string;
  departamento: string;
  materia: string;
  yearFrom: string;
  yearTo: string;
}

interface ExpedienteOption {
  id: string;
  anio: number;
  num_exp: number;
  descripcion: string | null;
  cliente_nombre: string | null;
}

// ── Guardar una referencia (documento o bloque) como nota del expediente ────
// Reutiliza POST /api/expedientes/:id/notes (categoría "legal", ya existente
// para cualquier nota) en vez de montar una tabla/endpoint nuevo solo para
// esto -- es justo lo que esa categoría ya está pensada para guardar.
function GuardarEnExpedienteModal({ content, onClose, getToken }: {
  content: { titulo: string; cuerpo: string };
  onClose: (saved: boolean) => void;
  getToken: (opts?: { skipCache?: boolean }) => Promise<string | null>;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExpedienteOption[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<ExpedienteOption | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const handle = setTimeout(async () => {
      setSearching(true);
      try {
        const data = await apiFetch(`/api/expedientes?limit=8${query.trim() ? `&q=${encodeURIComponent(query.trim())}` : ""}`, { getToken });
        setResults(data?.data || []);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(handle);
  }, [query, getToken]);

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    try {
      const data = await apiFetch(`/api/expedientes/${selected.id}/notes`, {
        getToken,
        method: "POST",
        body: JSON.stringify({ content: content.cuerpo, category: "legal" }),
      });
      if (data?.success === false) throw new Error(data.error || t("No se pudo guardar la referencia."));
      setSaved(true);
      setTimeout(() => onClose(true), 900);
    } catch (e: any) {
      setError(e.message || t("No se pudo guardar la referencia."));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] bg-black/30 backdrop-blur-sm flex items-center justify-center px-4" onClick={() => onClose(false)}>
      <div className="w-full max-w-md overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#ab0433]">{t("Guardar en expediente")}</p>
            <h3 className="mt-1 truncate text-sm font-semibold text-slate-900">{content.titulo}</h3>
          </div>
          <button type="button" onClick={() => onClose(false)} className="shrink-0 rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors">
            <X size={15} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {saved ? (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
              <CheckCircle2 size={16} />{" "}{t("Guardado como nota del expediente.")}</div>
          ) : (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 focus-within:border-emerald-300 focus-within:bg-white transition-colors">
                <Search size={13} className="text-slate-400 shrink-0" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => { setQuery(e.target.value); setSelected(null); }}
                  placeholder={t("Buscar expediente por referencia, cliente...")}
                  className="w-full bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
                />
                {searching && <Loader2 size={13} className="animate-spin text-slate-400 shrink-0" />}
              </div>

              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                {results.length === 0 && !searching && (
                  <p className="px-1 py-2 text-xs text-slate-400">
                    {query.trim() ? t("Sin expedientes con esa búsqueda.") : t("Escribe para buscar o elige de los más recientes.")}
                  </p>
                )}
                {results.map((exp) => (
                  <button
                    key={exp.id}
                    type="button"
                    onClick={() => setSelected(exp)}
                    className={`w-full flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      selected?.id === exp.id ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <Briefcase size={13} className="shrink-0 text-slate-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-slate-700">{exp.anio}/{exp.num_exp}</p>
                      <p className="truncate text-xs text-slate-500">{exp.descripcion || exp.cliente_nombre || t("Sin descripción")}</p>
                    </div>
                    {selected?.id === exp.id && <Check size={14} className="shrink-0 text-emerald-600" />}
                  </button>
                ))}
              </div>

              {error && (
                <div className="peligro flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
                  <AlertCircle size={13} className="shrink-0" /> {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleSave}
                disabled={!selected || saving}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#ab0433] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#92042c] disabled:opacity-50 transition-colors"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <BookmarkPlus size={14} />}{t("Guardar como nota")}</button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Ayudas de lectura (09/12/2026) ──────────────────────────────────────────
// El BOE devuelve las fechas como «20181206» y los apartados con códigos
// («a1», «ti», «[preambulo]»). Aquí se pasan a algo que se lee de un vistazo.
function fechaLegible(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const m = String(valor).match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (!m) return String(valor);
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(d.getTime())) return String(valor);
  return d.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" });
}
const numFecha = (v: string | null | undefined) => Number(String(v || "").replace(/\D/g, "").slice(0, 8)) || 0;

// Apartados sin título en el BOE: se nombran por su código.
const APARTADOS_SIN_TITULO: Record<string, string> = {
  preambulo: "Preámbulo", firma: "Firma", fi: "Fórmula inicial", no: "Nota inicial", encabezamiento: "Encabezamiento",
};
function nombreApartado(titulo: string | null, id?: string | null): string {
  const s = (titulo || "").trim();
  if (!s && id) {
    const conocido = APARTADOS_SIN_TITULO[id.toLowerCase()];
    if (conocido) return t(conocido);
  }
  const corchetes = s.match(/^\[(.+)\]$/);
  if (corchetes) {
    const x = corchetes[1].replace(/preambulo/i, "preámbulo");
    return t(x.charAt(0).toUpperCase() + x.slice(1));
  }
  return s || t("Apartado");
}
const esEncabezado = (titulo: string | null) =>
  /^\s*(LIBRO|T[IÍ]TULO|CAP[IÍ]TULO|SECCI[OÓ]N|SUBSECCI[OÓ]N|PARTE)\b/i.test(titulo || "");
const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Solo se avisa de cambios recientes: en el Código Civil casi todo cambió alguna vez
// y marcarlo todo no ayuda. «Reciente» = en los últimos 3 años.
function desdeReciente(): number {
  const d = new Date();
  return (d.getFullYear() - 3) * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

// Normas que más se consultan en un despacho: un clic y se abren, sin saber el código.
const NORMAS_FRECUENTES: Array<{ id: string; nombre: string }> = [
  { id: "BOE-A-1889-4763", nombre: "Código Civil" },
  { id: "BOE-A-2000-323", nombre: "Ley de Enjuiciamiento Civil" },
  { id: "BOE-A-1995-25444", nombre: "Código Penal" },
  { id: "BOE-A-1882-6036", nombre: "Ley de Enjuiciamiento Criminal" },
  { id: "BOE-A-2015-11430", nombre: "Estatuto de los Trabajadores" },
  { id: "BOE-A-2015-10565", nombre: "Procedimiento Administrativo (Ley 39/2015)" },
  { id: "BOE-A-2018-16673", nombre: "Protección de Datos (LO 3/2018)" },
];

const POR_PAGINA = 20;
const INDICE_INICIAL = 40;

type Fuente = "boe" | "cendoj" | "lexnet";

export default function Documental() {
  const { getToken } = useAuth();
  const [providers, setProviders] = useState<Record<string, ProviderInfo> | null>(null);

  const [boeId, setBoeId] = useState("");
  const [boeDocument, setBoeDocument] = useState<BoeDocumentResponse | null>(null);
  const [boeLoading, setBoeLoading] = useState(false);
  const [boeError, setBoeError] = useState<string | null>(null);
  const [boeSearchResults, setBoeSearchResults] = useState<BoeSearchResult[]>([]);
  const [boeSearchMode, setBoeSearchMode] = useState<"id" | "search" | null>(null);
  const [visibles, setVisibles] = useState(POR_PAGINA);
  const [verIndiceEntero, setVerIndiceEntero] = useState(false);
  const [filtroIndice, setFiltroIndice] = useState("");
  const [boeAdvanced, setBoeAdvanced] = useState<BoeAdvancedFilters>({
    title: "", texto: "", rango: "", departamento: "", materia: "", yearFrom: "", yearTo: "",
  });
  const [selectedBlock, setSelectedBlock] = useState<BoeBlockResponse | null>(null);
  const [selectedBlockLoading, setSelectedBlockLoading] = useState(false);
  const [selectedBlockError, setSelectedBlockError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<Fuente>("boe");
  const [showBoeAdvanced, setShowBoeAdvanced] = useState(false);

  const [boeRecent, setBoeRecent] = useState<BoeRecentItem[]>(() => loadBoeRecent());
  const [copiedCitation, setCopiedCitation] = useState<string | null>(null);
  const [saveTarget, setSaveTarget] = useState<{ titulo: string; cuerpo: string } | null>(null);

  // Sentencias (CENDOJ): preparar la búsqueda y guardar la referencia encontrada.
  const [terminosSentencia, setTerminosSentencia] = useState("");
  const [cendojAbierto, setCendojAbierto] = useState(false);
  const [sentencia, setSentencia] = useState({ referencia: "", tribunal: "", resumen: "", enlace: "" });

  const copyToClipboard = useCallback(async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCitation(key);
      setTimeout(() => setCopiedCitation((k) => (k === key ? null : k)), 1600);
    } catch { /* portapapeles no disponible (permiso denegado, http sin TLS...) */ }
  }, []);

  const documentCitation = useMemo(() => {
    if (!boeDocument) return "";
    const titulo = boeDocument.titulo || t("Norma BOE");
    const meta = [
      boeDocument.rango,
      boeDocument.id,
      boeDocument.fecha_publicacion ? t("BOE de {fecha}", { fecha: fechaLegible(boeDocument.fecha_publicacion) }) : null,
    ].filter(Boolean).join(", ");
    return `${titulo}${meta ? ` (${meta})` : ""}. ${boeDocument.urlHtml}`;
  }, [boeDocument]);

  const fetchProviders = useCallback(async () => {
    try {
      const data = await apiFetch("/api/documental/providers", { getToken });
      if (data?.success !== false) setProviders(data.data || null);
    } catch { /* sin datos: se usan los enlaces oficiales por defecto */ }
  }, [getToken]);

  const fetchBoeDocument = useCallback(async (id: string) => {
    try {
      setBoeLoading(true);
      setBoeError(null);
      setVerIndiceEntero(false);
      setFiltroIndice("");
      const data = await apiFetch(`/api/documental/boe/document/${encodeURIComponent(id.trim())}`, { getToken });
      if (data?.success === false) throw new Error(data.error || t("No se pudo consultar el BOE."));
      setBoeDocument(data.data || null);
      if (data.data?.id) {
        setBoeRecent(pushBoeRecent({ id: data.data.id, titulo: data.data.titulo, viewedAt: new Date().toISOString() }));
      }
    } catch (e: any) {
      setBoeDocument(null);
      setBoeError(e.message || t("No se pudo consultar el BOE."));
    } finally {
      setBoeLoading(false);
    }
  }, [getToken]);

  const fetchBoeBlock = useCallback(async (documentId: string, blockId: string) => {
    try {
      setSelectedBlockLoading(true);
      setSelectedBlockError(null);
      const data = await apiFetch(`/api/documental/boe/document/${encodeURIComponent(documentId)}/block/${encodeURIComponent(blockId)}`, { getToken });
      if (data?.success === false) throw new Error(data.error || t("No se pudo consultar el bloque del BOE."));
      setSelectedBlock(data.data || null);
    } catch (e: any) {
      setSelectedBlock(null);
      setSelectedBlockError(e.message || t("No se pudo consultar el bloque del BOE."));
    } finally {
      setSelectedBlockLoading(false);
    }
  }, [getToken]);

  useEffect(() => { void fetchProviders(); }, [fetchProviders]);

  useEffect(() => {
    if (!(selectedBlockLoading || selectedBlock || selectedBlockError)) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const alPulsar = (e: KeyboardEvent) => { if (e.key === "Escape") { setSelectedBlock(null); setSelectedBlockError(null); } };
    window.addEventListener("keydown", alPulsar);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", alPulsar); };
  }, [selectedBlock, selectedBlockError, selectedBlockLoading]);

  const lexnetProvider = providers?.lexnet;
  const cendojProvider = providers?.cendoj;
  const urlCendoj = cendojProvider?.searchUrl || "https://www.poderjudicial.es/search/indexAN.jsp";
  const urlLexnet = lexnetProvider?.searchUrl || "https://sedejudicial.justicia.es/-/lexnet";
  const showBlockModal = selectedBlockLoading || selectedBlock || selectedBlockError;

  // desdeResultados: se conserva la lista para poder volver a ella.
  const abrirNorma = useCallback((id: string, desdeResultados = false) => {
    if (!desdeResultados) setBoeSearchResults([]);
    setBoeSearchMode(desdeResultados ? "search" : "id");
    setBoeError(null);
    void fetchBoeDocument(id);
  }, [fetchBoeDocument]);

  const handleBoeLookup = useCallback(async () => {
    const value = boeId.trim();
    const hasAdvanced = Object.values(boeAdvanced).some((item) => item.trim());
    if (!value && !hasAdvanced) {
      setBoeError(t("Escribe el nombre de una ley, su número o unas palabras clave."));
      setBoeDocument(null);
      setBoeSearchMode(null);
      return;
    }

    if (value && /^BOE-[A-Z]-\d{4}-\d+$/i.test(value)) {
      abrirNorma(value.toUpperCase());
      return;
    }

    try {
      setBoeLoading(true);
      setBoeError(null);
      setBoeDocument(null);
      setBoeSearchMode("search");
      setVisibles(POR_PAGINA);
      const params = new URLSearchParams();
      if (value) params.set("q", value);
      if (boeAdvanced.title.trim()) params.set("title", boeAdvanced.title.trim());
      if (boeAdvanced.texto.trim()) params.set("texto", boeAdvanced.texto.trim());
      if (boeAdvanced.rango.trim()) params.set("rango", boeAdvanced.rango.trim());
      if (boeAdvanced.departamento.trim()) params.set("departamento", boeAdvanced.departamento.trim());
      if (boeAdvanced.materia.trim()) params.set("materia", boeAdvanced.materia.trim());
      if (boeAdvanced.yearFrom.trim()) params.set("year_from", boeAdvanced.yearFrom.trim());
      if (boeAdvanced.yearTo.trim()) params.set("year_to", boeAdvanced.yearTo.trim());
      params.set("limit", "1000");
      const data = await apiFetch(`/api/documental/boe/search?${params.toString()}`, { getToken });
      if (data?.success === false) throw new Error(data.error || t("No se pudo buscar en el BOE."));
      setBoeSearchResults(data.data?.results || []);
    } catch (e: any) {
      setBoeSearchResults([]);
      setBoeError(e.message || t("No se pudo buscar en el BOE."));
    } finally {
      setBoeLoading(false);
    }
  }, [abrirNorma, boeAdvanced, boeId, getToken]);

  // Índice de la norma: encabezados (Título, Capítulo…) como separadores y los
  // artículos debajo. Con el buscador del índice se salta a «Artículo 17».
  const indice = useMemo(() => {
    if (!boeDocument) return [];
    const q = sinTildes(filtroIndice.trim());
    if (!q) return boeDocument.blocks;
    const soloNumero = /^\d+(\s*bis|\s*ter)?$/.test(q);
    return boeDocument.blocks.filter((b) => {
      const titulo = sinTildes(b.titulo || "");
      if (soloNumero) return new RegExp(`^(articulo|art\\.?)\\s+${q.replace(/\s+/g, "\\s*")}\\b`).test(titulo);
      return titulo.includes(q) || sinTildes(nombreApartado(b.titulo, b.id)).includes(q);
    });
  }, [boeDocument, filtroIndice]);
  const indiceVisible = filtroIndice.trim() || verIndiceEntero ? indice : indice.slice(0, INDICE_INICIAL);
  const pubNorma = numFecha(boeDocument?.fecha_publicacion);
  const limiteReciente = Math.max(pubNorma, desdeReciente());
  const modificados = useMemo(
    () => (boeDocument?.blocks || []).filter((b) => !esEncabezado(b.titulo) && numFecha(b.fecha_actualizacion) > limiteReciente).length,
    [boeDocument, limiteReciente],
  );

  const fuentes: Array<{ key: Fuente; icono: typeof Landmark; titulo: string; desc: string; origen: string }> = [
    { key: "boe", icono: Landmark, titulo: t("Leyes y normas"), desc: t("Lee el texto vigente de cualquier ley y guarda artículos en tus expedientes."), origen: t("Boletín Oficial del Estado (BOE)") },
    { key: "cendoj", icono: Scale, titulo: t("Sentencias"), desc: t("Busca jurisprudencia de los tribunales y guarda la referencia en el expediente."), origen: t("Poder Judicial (CENDOJ)") },
    { key: "lexnet", icono: ShieldCheck, titulo: t("Notificaciones judiciales"), desc: t("Recibe notificaciones de los juzgados y presenta escritos."), origen: t("Ministerio de Justicia (LexNET)") },
  ];

  const inputCls = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:border-[#ab0433]/40";
  const botonSecundario = "inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors";
  const etiqueta = "mb-1.5 block text-xs font-semibold text-slate-600";

  const paso = (n: number, titulo: string, texto: ReactNode) => (
    <li className="flex gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#ab0433]/10 text-sm font-bold text-[#ab0433]">{n}</span>
      <div className="min-w-0 pt-0.5">
        <p className="text-sm font-semibold text-slate-800">{titulo}</p>
        <div className="mt-0.5 text-sm leading-6 text-slate-500">{texto}</div>
      </div>
    </li>
  );

  const resultadosVisibles = boeSearchResults.slice(0, visibles);
  const hayResultados = boeSearchResults.length > 0;

  return (
    <>
    <div className="flex flex-col gap-5 max-w-5xl mx-auto w-full">

      {/* ── Cabecera ────────────────────────────────────────────── */}
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-2xl bg-[#ab0433]/10 flex items-center justify-center shrink-0">
          <Library size={18} className="text-[#ab0433]" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-slate-900">{t("Documental")}</h1>
          <p className="text-sm text-slate-500">{t("Leyes, sentencias y notificaciones judiciales en un solo sitio.")}</p>
        </div>
      </div>

      {/* ── Las tres fuentes ────────────────────────────────────── */}
      <div role="tablist" className="grid gap-3 sm:grid-cols-3">
        {fuentes.map(({ key, icono: Icono, titulo, desc, origen }) => {
          const activa = activeTab === key;
          return (
            <button
              key={key}
              role="tab"
              aria-selected={activa}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`flex items-start gap-3 rounded-2xl border p-4 text-left transition-all ${
                activa ? "border-[#ab0433]/40 bg-white shadow-sm ring-2 ring-[#ab0433]/15" : "border-slate-200 bg-white/60 hover:border-slate-300 hover:bg-white"
              }`}
            >
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${activa ? "bg-[#ab0433] text-white" : "bg-slate-100 text-slate-500"}`}>
                <Icono size={19} />
              </span>
              <span className="min-w-0">
                <span className={`block text-sm font-bold ${activa ? "text-slate-900" : "text-slate-700"}`}>{titulo}</span>
                <span className="mt-0.5 hidden sm:block text-xs leading-5 text-slate-500">{desc}</span>
                <span className="mt-0.5 sm:mt-1.5 block text-[11px] font-medium text-slate-400">{origen}</span>
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Leyes y normas (BOE) ────────────────────────────────── */}
      {activeTab === "boe" && (
        <div className="rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <label htmlFor="buscador-boe" className="mb-2 block text-sm font-semibold text-slate-800">{t("¿Qué ley buscas?")}</label>
          <div className="flex flex-wrap gap-2.5">
            <div className="flex-1 min-w-[240px] flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 focus-within:border-[#ab0433]/40 focus-within:bg-white transition-colors">
              <Search size={16} className="text-slate-400 shrink-0" />
              <input
                id="buscador-boe"
                value={boeId}
                onChange={(e) => setBoeId(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleBoeLookup(); } }}
                placeholder={t("Nombre, número (Ley 39/2015) o palabras clave")}
                className="w-full bg-transparent text-[15px] text-slate-700 outline-none placeholder:text-slate-400"
              />
              {boeId && <button type="button" aria-label={t("Borrar")} onClick={() => { setBoeId(""); setBoeSearchResults([]); setBoeSearchMode(null); setBoeDocument(null); setBoeError(null); }} className="text-slate-300 hover:text-slate-500"><X size={14} /></button>}
            </div>
            <button
              type="button"
              onClick={() => void handleBoeLookup()}
              disabled={boeLoading}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#ab0433] px-6 py-3 text-sm font-bold text-white hover:bg-[#92042c] disabled:opacity-60 transition-colors"
            >
              {boeLoading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}{t("Buscar")}</button>
            <button
              type="button"
              onClick={() => setShowBoeAdvanced((v) => !v)}
              aria-expanded={showBoeAdvanced}
              className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-semibold transition-colors ${
                showBoeAdvanced ? "border-[#ab0433]/30 bg-red-50/60 text-[#ab0433]" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              <ChevronDown size={14} className={`transition-transform ${showBoeAdvanced ? "rotate-180" : ""}`} />{t("Más filtros")}</button>
          </div>

          {showBoeAdvanced && (
            <div className="mt-4 grid gap-3 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              {[
                { label: t("En el título"), key: "title" as const, placeholder: t("Ley Orgánica 3/2018") },
                { label: t("En el texto"), key: "texto" as const, placeholder: t("protección de datos") },
                { label: t("Tipo de norma"), key: "rango" as const, placeholder: t("Ley, Real Decreto...") },
                { label: t("Organismo que la publica"), key: "departamento" as const, placeholder: t("Ministerio de Justicia") },
                { label: t("Materia"), key: "materia" as const, placeholder: t("procedimiento administrativo") },
              ].map(({ label, key, placeholder }) => (
                <div key={key}>
                  <label className={etiqueta}>{label}</label>
                  <input value={boeAdvanced[key]} onChange={(e) => setBoeAdvanced((c) => ({ ...c, [key]: e.target.value }))} placeholder={placeholder} className={inputCls} />
                </div>
              ))}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={etiqueta}>{t("Desde el año")}</label>
                  <input inputMode="numeric" value={boeAdvanced.yearFrom} onChange={(e) => setBoeAdvanced((c) => ({ ...c, yearFrom: e.target.value.replace(/[^\d]/g, "").slice(0, 4) }))} placeholder="2015" className={inputCls} />
                </div>
                <div>
                  <label className={etiqueta}>{t("Hasta el año")}</label>
                  <input inputMode="numeric" value={boeAdvanced.yearTo} onChange={(e) => setBoeAdvanced((c) => ({ ...c, yearTo: e.target.value.replace(/[^\d]/g, "").slice(0, 4) }))} placeholder="2024" className={inputCls} />
                </div>
              </div>
            </div>
          )}

          {boeError && (
            <div className="peligro mt-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <AlertCircle size={15} className="shrink-0" /> {boeError}
            </div>
          )}

          {boeLoading && (
            <div className="mt-6 flex items-center gap-3 text-sm text-slate-500">
              <Spinner size="sm" muted />{" "}{boeSearchMode === "search" ? t("Buscando en el BOE...") : t("Abriendo la norma...")}</div>
          )}

          {/* Punto de partida: normas habituales y las últimas abiertas */}
          {!boeDocument && !boeLoading && boeSearchMode !== "search" && (
            <div className="mt-6 space-y-5">
              <div>
                <p className="mb-2.5 text-sm font-semibold text-slate-700">{t("Las más consultadas")}</p>
                <div className="flex flex-wrap gap-2">
                  {NORMAS_FRECUENTES.map((n) => (
                    <button key={n.id} type="button" onClick={() => abrirNorma(n.id)} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm text-slate-700 hover:border-[#ab0433]/30 hover:bg-red-50/40 transition-colors">
                      <BookOpen size={13} className="text-slate-400" />{t(n.nombre)}
                    </button>
                  ))}
                </div>
              </div>
              {boeRecent.length > 0 && (
                <div>
                  <p className="mb-2.5 flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Clock size={13} className="text-slate-400" />{t("Abiertas hace poco")}</p>
                  <div className="space-y-1.5">
                    {boeRecent.map((item) => (
                      <button key={item.id} type="button" onClick={() => abrirNorma(item.id)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 transition-colors">
                        <FileText size={14} className="shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1 truncate">{item.titulo || item.id}</span>
                        <ChevronRight size={14} className="shrink-0 text-slate-300" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <p className="rounded-2xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500">
                {t("Consejo: escribe el número («Ley 39/2015») para ir directo, o unas palabras («despido», «arrendamientos urbanos») para ver todas las normas que las mencionan.")}
              </p>
            </div>
          )}

          {/* Resultados */}
          {boeSearchMode === "search" && !boeDocument && !boeLoading && !boeError && (
            <div className="mt-6">
              {boeSearchResults.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
                  <Landmark size={26} className="text-slate-300" />
                  <p className="text-sm font-semibold text-slate-600">{t("No hay normas con esa búsqueda")}</p>
                  <p className="text-xs text-slate-400">{t("Prueba con menos palabras o con el número de la ley.")}</p>
                </div>
              ) : (
                <>
                  <p className="mb-3 text-sm text-slate-500">
                    {boeSearchResults.length >= 1000
                      ? t("Más de 1.000 normas. Añade palabras o usa «Más filtros» para acotar.")
                      : tn(boeSearchResults.length, "1 norma encontrada", "{n} normas encontradas", { n: boeSearchResults.length.toLocaleString(locale()) })}
                  </p>
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                    {resultadosVisibles.map((item) => (
                      <button
                        key={`${item.identificador}-${item.titulo}`}
                        type="button"
                        onClick={() => item.identificador && abrirNorma(item.identificador, true)}
                        className="group flex w-full items-center gap-4 bg-white px-5 py-4 text-left transition-colors hover:bg-red-50/40"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold leading-snug text-slate-900 line-clamp-2">{item.titulo || t("Norma BOE")}</p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                            {item.rango && <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">{item.rango}</span>}
                            {item.fecha_publicacion && <span>{t("Publicada el {fecha}", { fecha: fechaLegible(item.fecha_publicacion) })}</span>}
                            {item.departamento && <span className="truncate">{item.departamento}</span>}
                          </div>
                        </div>
                        <ChevronRight size={16} className="shrink-0 text-slate-300 group-hover:text-[#ab0433]" />
                      </button>
                    ))}
                  </div>
                  {visibles < boeSearchResults.length && (
                    <button type="button" onClick={() => setVisibles((v) => v + POR_PAGINA)} className={`${botonSecundario} mt-3 w-full justify-center`}>
                      {t("Ver más ({mostradas} de {total})", { mostradas: resultadosVisibles.length, total: boeSearchResults.length.toLocaleString(locale()) })}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Norma abierta */}
          {boeDocument && !boeLoading && (
            <div className="mt-6 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                {hayResultados ? (
                  <button type="button" onClick={() => { setBoeDocument(null); setBoeSearchMode("search"); }} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-[#ab0433]">
                    <ChevronLeft size={15} />{t("Volver a los resultados")}</button>
                ) : (
                  <button type="button" onClick={() => { setBoeDocument(null); setBoeSearchMode(null); setBoeId(""); }} className="inline-flex items-center gap-1 text-sm font-semibold text-slate-500 hover:text-[#ab0433]">
                    <ChevronLeft size={15} />{t("Volver")}</button>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {boeDocument.rango && <span className="rounded-md bg-[#ab0433]/10 px-2 py-0.5 font-bold text-[#ab0433]">{boeDocument.rango}</span>}
                  {boeDocument.fecha_publicacion && <span className="text-slate-500">{t("Publicada el {fecha}", { fecha: fechaLegible(boeDocument.fecha_publicacion) })}</span>}
                  {boeDocument.estado_consolidacion && <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={12} />{boeDocument.estado_consolidacion}</span>}
                </div>
                <h2 className="mt-2 text-base sm:text-lg font-bold leading-snug text-slate-900">{boeDocument.titulo || t("Norma BOE")}</h2>
                {boeDocument.departamento && <p className="mt-1 text-sm text-slate-500">{boeDocument.departamento}</p>}
                {boeDocument.materias.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {boeDocument.materias.slice(0, 8).map((m) => <span key={m} className="rounded-full bg-white px-2.5 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">{m}</span>)}
                    {boeDocument.materias.length > 8 && <span className="px-1 text-xs text-slate-400">+{boeDocument.materias.length - 8}</span>}
                  </div>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <a href={boeDocument.urlHtml} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-[#ab0433] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#92042c] transition-colors">
                    <ExternalLink size={14} />{t("Leer entera en el BOE")}</a>
                  <a href={boeDocument.urlPdf} target="_blank" rel="noreferrer" className={botonSecundario}>
                    <FileText size={14} />{t("PDF")}</a>
                  <button type="button" onClick={() => void copyToClipboard(documentCitation, "document")} className={botonSecundario}>
                    {copiedCitation === "document" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                    {copiedCitation === "document" ? t("Copiada") : t("Copiar cita")}
                  </button>
                  <button type="button" onClick={() => setSaveTarget({ titulo: boeDocument.titulo || boeDocument.id, cuerpo: `📚 ${documentCitation}` })} className={botonSecundario}>
                    <BookmarkPlus size={14} />{t("Guardar en expediente")}</button>
                </div>
                <p className="mt-3 text-[11px] text-slate-400">{t("Código BOE: {id}", { id: boeDocument.id })}</p>
              </div>

              <div>
                <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-slate-800">{t("Índice")}</p>
                    <p className="text-xs text-slate-500">
                      {t("Pulsa un artículo para leerlo aquí.")}
                      {modificados > 0 && <> {tn(modificados, "1 apartado ha cambiado en los últimos 3 años (marcado abajo).", "{n} apartados han cambiado en los últimos 3 años (marcados abajo).", { n: modificados })}</>}
                    </p>
                  </div>
                  {boeDocument.blocks.length > 8 && (
                    <div className="flex w-full sm:w-64 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 focus-within:border-[#ab0433]/40">
                      <Search size={13} className="shrink-0 text-slate-400" />
                      <input value={filtroIndice} onChange={(e) => setFiltroIndice(e.target.value)} placeholder={t("Ir al artículo… (p. ej. 17)")} className="w-full bg-transparent text-sm outline-none placeholder:text-slate-400" />
                      {filtroIndice && <button type="button" aria-label={t("Borrar")} onClick={() => setFiltroIndice("")} className="text-slate-300 hover:text-slate-500"><X size={13} /></button>}
                    </div>
                  )}
                </div>

                {boeDocument.blocks.length === 0 ? (
                  <p className="text-sm text-slate-400">{t("Esta norma no tiene índice disponible. Ábrela entera en el BOE.")}</p>
                ) : indice.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">{t("Ningún apartado coincide con «{q}».", { q: filtroIndice })}</p>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-slate-200">
                    {indiceVisible.map((block, i) => {
                      const cabecera = esEncabezado(block.titulo);
                      const cambiado = !cabecera && numFecha(block.fecha_actualizacion) > limiteReciente;
                      return (
                        <button
                          key={`${block.id}-${i}`}
                          type="button"
                          disabled={!block.id}
                          onClick={() => block.id && void fetchBoeBlock(boeDocument.id, block.id)}
                          className={`flex w-full items-center gap-3 border-t border-slate-100 px-4 text-left transition-colors first:border-t-0 hover:bg-red-50/40 ${
                            cabecera ? "bg-slate-50 py-2.5" : "bg-white py-2"
                          }`}
                        >
                          <span className={`min-w-0 flex-1 truncate ${cabecera ? "text-xs font-bold uppercase tracking-wide text-slate-500" : "pl-3 text-sm text-slate-800"}`}>
                            {nombreApartado(block.titulo, block.id)}
                          </span>
                          {cambiado && (
                            <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">
                              {t("Cambiado el {fecha}", { fecha: fechaLegible(block.fecha_actualizacion) })}
                            </span>
                          )}
                          {!cabecera && <ChevronRight size={14} className="shrink-0 text-slate-300" />}
                        </button>
                      );
                    })}
                  </div>
                )}
                {!filtroIndice.trim() && indice.length > INDICE_INICIAL && (
                  <button type="button" onClick={() => setVerIndiceEntero((v) => !v)} className={`${botonSecundario} mt-3 w-full justify-center`}>
                    {verIndiceEntero ? t("Ver menos") : t("Ver el índice completo ({n} apartados)", { n: indice.length })}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Sentencias (CENDOJ) ─────────────────────────────────── */}
      {activeTab === "cendoj" && (
        <div className="space-y-5">
          <div className="rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <h2 className="text-base font-bold text-slate-900">{t("Buscar sentencias")}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">{t("Las sentencias se consultan en el buscador oficial del Poder Judicial, que no deja que otros programas busquen por ti. Escribe aquí lo que buscas y Dominica te lo deja listo para pegar allí.")}</p>

            <label htmlFor="terminos-sentencia" className="mt-5 mb-2 block text-sm font-semibold text-slate-800">{t("¿Qué buscas?")}</label>
            <div className="flex flex-wrap gap-2.5">
              <input
                id="terminos-sentencia"
                value={terminosSentencia}
                onChange={(e) => { setTerminosSentencia(e.target.value); setCendojAbierto(false); }}
                onKeyDown={(e) => { if (e.key === "Enter" && terminosSentencia.trim()) { e.preventDefault(); (document.getElementById("abrir-cendoj") as HTMLAnchorElement | null)?.click(); } }}
                placeholder={t("p. ej. despido improcedente horas extra")}
                className="flex-1 min-w-[240px] rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-[15px] text-slate-700 outline-none placeholder:text-slate-400 focus:border-[#ab0433]/40 focus:bg-white"
              />
              <a
                id="abrir-cendoj"
                href={urlCendoj}
                target="_blank"
                rel="noreferrer"
                onClick={() => { if (terminosSentencia.trim()) void copyToClipboard(terminosSentencia.trim(), "cendoj"); setCendojAbierto(true); }}
                className="inline-flex items-center gap-2 rounded-2xl bg-[#ab0433] px-6 py-3 text-sm font-bold text-white hover:bg-[#92042c] transition-colors"
              >
                <ExternalLink size={15} />{terminosSentencia.trim() ? t("Copiar y abrir el buscador") : t("Abrir el buscador")}</a>
            </div>
            {cendojAbierto && terminosSentencia.trim() && (
              <p className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
                <CheckCircle2 size={15} className="shrink-0" />{t("Copiado. En el buscador, haz clic en «Texto libre» y pega con Ctrl+V.")}</p>
            )}

            <ol className="mt-6 space-y-4 border-t border-slate-100 pt-5">
              {paso(1, t("Escribe lo que buscas"), t("Palabras clave, un artículo («art. 1902 CC») o el número de la sentencia."))}
              {paso(2, t("Pega en «Texto libre»"), t("Se abre el buscador oficial en otra pestaña. Pega lo que copiaste y, si quieres, elige tribunal y fechas."))}
              {paso(3, t("Guarda la que te sirva"), t("Copia su referencia (ROJ o ECLI) y apúntala abajo en el expediente para tenerla a mano."))}
            </ol>
          </div>

          <div className="rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><BookmarkPlus size={17} className="text-[#ab0433]" />{t("Guardar una sentencia en un expediente")}</h2>
            <p className="mt-1 text-sm text-slate-500">{t("Queda como nota jurídica del expediente, con su enlace.")}</p>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div>
                <label className={etiqueta}>{t("Referencia")} <span className="text-[#ab0433]">*</span></label>
                <input value={sentencia.referencia} onChange={(e) => setSentencia((s) => ({ ...s, referencia: e.target.value }))} placeholder={t("ROJ: STS 1234/2023 o ECLI:ES:TS:2023:1234")} className={inputCls} />
              </div>
              <div>
                <label className={etiqueta}>{t("Tribunal y fecha")}</label>
                <input value={sentencia.tribunal} onChange={(e) => setSentencia((s) => ({ ...s, tribunal: e.target.value }))} placeholder={t("Tribunal Supremo, Sala 1.ª, 15/03/2023")} className={inputCls} />
              </div>
              <div className="sm:col-span-2">
                <label className={etiqueta}>{t("Qué dice (en pocas palabras)")}</label>
                <textarea rows={2} value={sentencia.resumen} onChange={(e) => setSentencia((s) => ({ ...s, resumen: e.target.value }))} placeholder={t("p. ej. El plazo para reclamar empieza cuando se conoce el daño.")} className={`${inputCls} resize-y`} />
              </div>
              <div className="sm:col-span-2">
                <label className={etiqueta}>{t("Enlace (opcional)")}</label>
                <input value={sentencia.enlace} onChange={(e) => setSentencia((s) => ({ ...s, enlace: e.target.value }))} placeholder="https://www.poderjudicial.es/search/..." className={inputCls} />
              </div>
            </div>
            <button
              type="button"
              disabled={!sentencia.referencia.trim()}
              onClick={() => {
                const cuerpo = [
                  `⚖️ ${sentencia.referencia.trim()}${sentencia.tribunal.trim() ? ` — ${sentencia.tribunal.trim()}` : ""}`,
                  sentencia.resumen.trim() || null,
                  sentencia.enlace.trim() || null,
                ].filter(Boolean).join("\n\n");
                setSaveTarget({ titulo: sentencia.referencia.trim(), cuerpo });
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#ab0433] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#92042c] disabled:opacity-50 transition-colors"
            >
              <Briefcase size={14} />{t("Elegir expediente y guardar")}</button>
          </div>
        </div>
      )}

      {/* ── Notificaciones judiciales (LexNET) ──────────────────── */}
      {activeTab === "lexnet" && (
        <div className="rounded-[24px] border border-slate-200 bg-white p-5 sm:p-6 shadow-sm">
          <h2 className="text-base font-bold text-slate-900">{t("Notificaciones de los juzgados")}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">{t("LexNET es la plataforma del Ministerio de Justicia por la que los juzgados te notifican y por la que presentas escritos. Se entra con el certificado digital del abogado.")}</p>

          <div className={`mt-5 flex items-start gap-3 rounded-2xl px-4 py-3.5 ${lexnetProvider?.configured ? "bg-emerald-50 text-emerald-800" : "bg-slate-50 text-slate-700"}`}>
            {lexnetProvider?.configured ? <CheckCircle2 size={17} className="mt-0.5 shrink-0" /> : <Info size={17} className="mt-0.5 shrink-0 text-slate-400" />}
            <p className="text-sm leading-6">
              {lexnetProvider?.configured
                ? t("La conexión con LexNET está preparada para tu despacho.")
                : t("Por ahora Dominica no recibe tus notificaciones de LexNET: se consultan en el portal oficial. Desde aquí entras directo y te recordamos qué hacer después.")}
            </p>
          </div>

          <a href={urlLexnet} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-[#ab0433] px-6 py-3 text-sm font-bold text-white hover:bg-[#92042c] transition-colors">
            <ExternalLink size={15} />{t("Entrar en LexNET")}</a>

          <ol className="mt-6 space-y-4 border-t border-slate-100 pt-5">
            {paso(1, t("Ten a mano tu certificado"), t("El certificado digital o la tarjeta ACA del abogado, instalados en este ordenador."))}
            {paso(2, t("Revisa las notificaciones nuevas"), t("Al abrir una notificación empieza a contar el plazo desde el día siguiente. Si no la abres en 3 días hábiles, se da por notificada igualmente."))}
            {paso(3, t("Pásala al expediente"), <>
              {t("Sube el documento al expediente y apunta el plazo en la agenda para que nadie lo pierda.")}{" "}
              <Link to="/dashboard/expedientes" className="font-semibold text-[#ab0433] hover:underline">{t("Ir a expedientes")}</Link>
            </>)}
          </ol>
        </div>
      )}

    </div>

    {showBlockModal && typeof document !== "undefined" && createPortal(
      <div className="fixed inset-0 z-[100] bg-black/30 backdrop-blur-sm flex items-center justify-center px-4 py-6" onClick={() => { if (!selectedBlockLoading) { setSelectedBlock(null); setSelectedBlockError(null); } }}>
        <div className="w-full max-w-3xl overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-2xl max-h-[calc(100vh-3rem)] flex flex-col" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-5 shrink-0">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-500">{boeDocument?.titulo || t("Norma BOE")}</p>
              <h3 className="mt-1 text-lg font-bold text-slate-900">
                {selectedBlock ? nombreApartado(selectedBlock.titulo, selectedBlock.id) : t("Cargando…")}
              </h3>
              {selectedBlock && (selectedBlock.fechaPublicacion || selectedBlock.fechaVigencia) && (
                <p className="mt-0.5 text-xs text-slate-500">
                  {[
                    selectedBlock.fechaPublicacion ? t("Publicado el {fecha}", { fecha: fechaLegible(selectedBlock.fechaPublicacion) }) : null,
                    selectedBlock.fechaVigencia ? t("en vigor desde el {fecha}", { fecha: fechaLegible(selectedBlock.fechaVigencia) }) : null,
                  ].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label={t("Cerrar")}
              onClick={() => { setSelectedBlock(null); setSelectedBlockError(null); }}
              className="h-9 w-9 flex items-center justify-center rounded-full border border-slate-200 text-slate-500 hover:bg-slate-50 transition-colors shrink-0"
            >
              <X size={16} />
            </button>
          </div>

          <div className="overflow-y-auto px-6 py-5 flex-1">
            {selectedBlockLoading ? (
              <div className="flex items-center gap-3 text-sm text-slate-500">
                <Spinner size="sm" muted />{" "}{t("Cargando el texto...")}</div>
            ) : selectedBlockError ? (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{selectedBlockError}</div>
            ) : selectedBlock ? (
              <div className="space-y-3 text-[15px] leading-7 text-slate-700">
                {selectedBlock.paragraphs.map((p, i) => <p key={`p-${i}`}>{p}</p>)}
                {selectedBlock.quotes.map((q, i) => (
                  <blockquote key={`q-${i}`} className="border-l-4 border-slate-200 pl-4 text-slate-600">
                    {q.split("\n").map((line, li) => <p key={`ql-${li}`}>{line}</p>)}
                  </blockquote>
                ))}
                {selectedBlock.paragraphs.length === 0 && selectedBlock.quotes.length === 0 && (
                  <p className="text-sm text-slate-400">{t("Este apartado no se puede mostrar aquí. Ábrelo en el BOE.")}</p>
                )}
              </div>
            ) : null}
          </div>

          {selectedBlock && (
            <div className="flex flex-wrap gap-2 border-t border-slate-100 px-6 py-4 shrink-0">
              <button
                type="button"
                onClick={() => {
                  const cita = `${nombreApartado(selectedBlock.titulo, selectedBlock.id)} — ${boeDocument?.titulo || selectedBlock.documentId}. ${selectedBlock.htmlUrl}`;
                  void copyToClipboard(cita, "block");
                }}
                className={botonSecundario}
              >
                {copiedCitation === "block" ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                {copiedCitation === "block" ? t("Copiada") : t("Copiar cita")}
              </button>
              <button
                type="button"
                onClick={() => {
                  const nombre = nombreApartado(selectedBlock.titulo, selectedBlock.id);
                  const cuerpo = [
                    `📚 ${nombre} — ${boeDocument?.titulo || selectedBlock.documentId}`,
                    selectedBlock.paragraphs[0] || null,
                    selectedBlock.htmlUrl,
                  ].filter(Boolean).join("\n\n");
                  setSaveTarget({ titulo: nombre, cuerpo });
                }}
                className={botonSecundario}
              >
                <BookmarkPlus size={14} />{t("Guardar en expediente")}</button>
              <a href={selectedBlock.htmlUrl} target="_blank" rel="noreferrer" className={botonSecundario}>
                <ExternalLink size={14} />{t("Abrir en BOE")}</a>
            </div>
          )}
        </div>
      </div>,
      document.body
    )}

    {saveTarget && (
      <GuardarEnExpedienteModal
        content={saveTarget}
        getToken={getToken}
        onClose={(saved) => { setSaveTarget(null); if (saved && activeTab === "cendoj") setSentencia({ referencia: "", tribunal: "", resumen: "", enlace: "" }); }}
      />
    )}
    </>
  );
}
