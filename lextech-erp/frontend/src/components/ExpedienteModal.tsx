import React, { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { Spinner } from "./Spinner";
import {
  FolderOpen, FolderPlus, Loader2, Paperclip, Activity, FileSpreadsheet,
  Users, ClipboardList, MoreHorizontal, Coins, Scale, ArrowLeft,
  Upload, Trash2, Eye, Download, ExternalLink, Maximize2, AlertTriangle,
  UserPlus, X as XIcon,
} from "lucide-react";
import AppSelect from "./AppSelect";
import { useAuth } from "@clerk/clerk-react";
import { pendientesDeCierre, resumenPendientes } from "./expediente/CerrarExpedienteModal";
import { safeJson } from "../lib/api";
import AdjuntosModal from "./AdjuntosModal";
import BackButton from "./BackButton";
import { ProfesionalInput } from "./ProfesionalInput";
import { UndoToast } from "./UndoToast";
import { Modal } from "./Modal";
import { useUndoDelete, sinBorrandose, comprobarBorrado } from "../lib/useUndoDelete";
import { loadJuzgadosEspana, getProvincias, getPartidosJudiciales, getJuzgadosDePartido, detectarUbicacion } from "../lib/juzgadosEspana";
import type { JuzgadoProvinciaData } from "../lib/juzgadosEspanaData";
import { t } from '../lib/i18n';
import { RutaAlCrear } from "./expediente/RutaAlCrear";
import { TIPOS, tiposParaElegir, useTiposExpediente } from "../lib/tiposExpediente";

// ── Constantes compartidas ────────────────────────────────────
// Los tipos viven en lib/tiposExpediente (de serie + los propios del despacho).
export { TIPOS } from "../lib/tiposExpediente";

export const ESTADOS: Record<string, { label: string; color: string }> = {
  abierto:    { label: "Abierto",    color: "bg-emerald-100 text-emerald-700" },
  cerrado:    { label: "Cerrado",    color: "bg-slate-100 text-slate-500" },
  suspendido: { label: "Suspendido", color: "bg-amber-100 text-amber-700" },
  archivado:  { label: "Archivado",  color: "bg-red-100 text-red-600" },
};

export const ETAPAS = ["", "Inicio", "Instrucción", "Juicio Oral", "Ejecución", "Apelación", "Casación", "Archivo"];

export const COLORES = [
  { value: "ninguno",  label: "□ Ninguno" },
  { value: "rojo",     label: "Rojo" },
  { value: "azul",     label: "Azul" },
  { value: "verde",    label: "Verde" },
  { value: "amarillo", label: "Amarillo" },
  { value: "naranja",  label: "Naranja" },
  { value: "morado",   label: "Morado" },
];

export const EXP_EMPTY = {
  anio: new Date().getFullYear(),
  ref_propia: "", ref_expediente: "", descripcion: "",
  tipo: "judicial", cliente_id: "", cliente_nombre: "",
  contrario: "", procurador: "", juzgado: "", tipo_proc: "",
  num_autos: "", nig: "", estado: "abierto", observaciones: "",
  fecha_inicio: new Date().toISOString().slice(0, 10), fecha_cierre: "",
  fecha_notificacion: "",
  importe: "",
  tipos_asunto: "", cuantia_principal: "", intereses: "", costas: "",
  cuantia_total: "", indeterminado: false as boolean | string, etapa: "",
  // Ruta de tramitación (solo al crear; después se cambia en la ficha).
  ruta_id: "",
  persona_contacto: "", contacto: "", centro: "", color: "ninguno",
  // Campos multi-parte (usados en la vista de verificación de importación)
  demandantes: [] as string[],
  demandados:  [] as string[],
  representacion_contraria: [] as Array<{ nombre: string; rol: string; colegiado: string }>,
  // Representación legal
  abogado_propio:        "",
  abogado_contrario:     "",
  procurador_contrario:  "",
  // Campos intermedios de extracción IA (calculan propio/contrario según representaA)
  abogado_demandante:    "",
  abogado_demandado:     "",
  procurador_demandante: "",
  procurador_demandado:  "",
};

const TIPOS_ASUNTO_GROUPS: Array<{ label: string; items: string[] }> = [
  {
    label: "General",
    items: [
      "CIVIL",
      "PENAL",
      "SOCIAL",
      "CONTENCIOSO - ADMINISTRATIVO",
      "EXTRAJUDICIAL",
      "MERCANTIL",
      "CONCURSAL",
    ],
  },
  {
    label: "Familia y persona",
    items: [
      "FAMILIA",
      "HERENCIA",
      "MENORES",
      "VIOLENCIA DE GENERO",
      "MEDIDAS DE APOYO A PERSONAS CON DISCAPACIDAD",
    ],
  },
  {
    label: "Administrativo y plazos",
    items: [
      "VIA ADMINISTRATIVA",
      "CONTESTACION A LA DEMANDA",
      "PLAZO_APELACION",
      "FECHA_FIN_PLAZO_CONTESTAR_DEMANDA",
    ],
  },
  {
    label: "Bancario y consumo",
    items: [
      "DERECHO BANCARIO",
      "USURA Y TRANSPARENCIA - MICROCREDITOS",
    ],
  },
  {
    label: "Demandas especiales",
    items: [
      "DEMANDA ODH",
      "DEMANDA UT",
    ],
  },
];

// ── Estilos de formulario ─────────────────────────────────────
export const lbl   = "text-xs font-bold text-slate-500 uppercase tracking-wider";
export const inp   = "w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-800 focus:outline-none focus:ring-1 focus:ring-red-500 focus:border-red-500 transition-colors";
export const inpRO = "w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-md text-sm text-slate-500 cursor-not-allowed font-medium";

// ── JuzgadoField ──────────────────────────────────────────────
// Selector de Provincia -> Partido Judicial -> Juzgado, con el listado
// oficial completo (CGPJ, via demarcacion.cgpe.es). Los datos se cargan de
// forma diferida solo cuando se monta este campo. Siempre se puede escribir
// manualmente por si el juzgado buscado no aparece en el listado.
function JuzgadoField({ value, onChange, sugerencias = [] }: { value: string; onChange: (v: string) => void; sugerencias?: string[] }) {
  const [data, setData] = useState<JuzgadoProvinciaData[] | null>(null);
  const [provincia, setProvincia] = useState("");
  const [partido, setPartido] = useState("");
  const [modoManual, setModoManual] = useState(true);

  useEffect(() => {
    let cancelled = false;
    loadJuzgadosEspana().then(d => {
      if (cancelled) return;
      setData(d);
      const detectado = detectarUbicacion(d, value);
      if (detectado) {
        setProvincia(detectado.provincia);
        setPartido(detectado.partido);
        setModoManual(false);
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const provincias  = data ? getProvincias(data) : [];
  const partidos    = data && provincia ? getPartidosJudiciales(data, provincia) : [];
  const juzgados    = data && provincia && partido ? getJuzgadosDePartido(data, provincia, partido) : [];
  const MANUAL = "__manual__";
  const juzgadoSeleccionado = juzgados.find(j => `${j} de ${partido}` === value) || MANUAL;

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-3 gap-2">
        <AppSelect
          value={provincia}
          onChange={e => { setProvincia(e.target.value); setPartido(""); setModoManual(true); onChange(""); }}
          disabled={!data}
          searchable
          searchPlaceholder="Buscar provincia...">
          <option value="">{data ? t("— Provincia —") : t("Cargando...")}</option>
          {provincias.map(p => <option key={p} value={p}>{p}</option>)}
        </AppSelect>
        <AppSelect
          value={partido}
          onChange={e => { setPartido(e.target.value); setModoManual(true); onChange(""); }}
          disabled={!provincia}
          searchable
          searchPlaceholder="Buscar partido judicial...">
          <option value="">{t("— Partido judicial —")}</option>
          {partidos.map(p => <option key={p} value={p}>{p}</option>)}
        </AppSelect>
        <AppSelect
          value={modoManual ? MANUAL : juzgadoSeleccionado}
          onChange={e => {
            if (e.target.value === MANUAL) { setModoManual(true); onChange(""); }
            else { setModoManual(false); onChange(`${e.target.value} de ${partido}`); }
          }}
          disabled={!partido}
          searchable
          searchPlaceholder="Buscar juzgado...">
          <option value={MANUAL}>{partido ? t("Escribir manualmente…") : t("Elige antes el partido")}</option>
          {juzgados.map(j => <option key={j} value={j}>{j}</option>)}
        </AppSelect>
      </div>
      {modoManual && (
        <>
          {/* Juzgados guardados en la Base de datos del despacho (03/12/2026). */}
          <input value={value} onChange={e => onChange(e.target.value)} list={sugerencias.length ? "dl-juzgados-bd" : undefined}
            placeholder={t("Juzgado de 1ª Inst. nº 3 de Madrid")} className={inp} />
          {sugerencias.length > 0 && <datalist id="dl-juzgados-bd">{sugerencias.map(j => <option key={j} value={j} />)}</datalist>}
        </>
      )}
      <p className="text-[10px] text-slate-400 leading-snug">{t("Listado oficial de partidos judiciales y juzgados de España (CGPJ) — si no encuentras el que buscas, escríbelo manualmente.")}</p>
    </div>
  );
}

// ── SecCard ───────────────────────────────────────────────────
export function SecCard({ title, icon: Icon, children, cols = 3 }: {
  title: string; icon: any; children: React.ReactNode; cols?: number;
}) {
  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="px-3 py-2 bg-slate-50 border-b border-slate-100 flex items-center gap-2">
        <Icon size={12} className="text-slate-400" />
        <span className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">{title}</span>
      </div>
      <div className={`p-3 grid gap-2 ${cols === 4 ? "grid-cols-2 md:grid-cols-4" : cols === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-2 md:grid-cols-3"}`}>
        {children}
      </div>
    </div>
  );
}

// ── Tab keys ──────────────────────────────────────────────────
export type TabKey = "notas" | "adjuntos" | "clientes" | "contrarios" | "juzgados" | "historial" | "tareas";

export const BOTTOM_TABS: { key: TabKey; label: string }[] = [
  { key: "notas",      label: "Notas" },
  { key: "adjuntos",   label: "Adjuntos" },
  { key: "clientes",   label: "Clientes" },
  { key: "contrarios", label: "Contrarios" },
  { key: "juzgados",   label: "Juzgados" },
  { key: "historial",  label: "Historial Expediente" },
  { key: "tareas",     label: "Tareas-Plazos" },
];

// ── helpers locales ──────────────────────────────────────────
function fmtSize(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}
function fileEmoji(mime: string, name: string) {
  const n = name.toLowerCase();
  if (mime.startsWith("image/")) return "🖼️";
  if (mime === "application/pdf") return "📄";
  if (mime.includes("word") || n.endsWith(".doc") || n.endsWith(".docx")) return "📝";
  if (mime.includes("excel") || mime.includes("spreadsheet") || n.endsWith(".xlsx") || n.endsWith(".xls")) return "📊";
  if (mime.startsWith("text/")) return "📃";
  return "📎";
}

// ── AdjuntosPanel — lista inline de adjuntos para el panel inferior ──
export function AdjuntosPanel({ entityId, entityName, onOpenFull }: {
  entityId: string;
  entityName: string;
  onOpenFull: () => void;
}) {
  const { getToken } = useAuth();
  const [files, setFiles]           = useState<any[]>([]);
  const [loading, setLoading]       = useState(true);
  const [uploading, setUploading]   = useState(false);
  const [error, setError]           = useState<string | null>(null);
  const [isDrag, setIsDrag]         = useState(false);
  const fileRef                     = useRef<HTMLInputElement>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const { pending: pendingFileDel, startDelete: startFileDel, undo: undoFileDel, dismiss: dismissFileDel } = useUndoDelete<any>({
    onDelete: async (fileId: string) => {
      const token = await getToken({ skipCache: true });
      await comprobarBorrado(await fetch(`/api/files/${entityId}/${fileId}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }));
      window.dispatchEvent(new CustomEvent("historial-changed"));
    },
    onError: () => { void load(); },
  });

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${entityId}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await safeJson(res);
      if (res.ok) setFiles(sinBorrandose(data.data || []));
      else setError(data?.error || t("Error al cargar"));
    } catch (e: any) { setError(e?.message || t("Error de conexión")); }
    finally { setLoading(false); }
  }, [entityId, getToken]);

  useEffect(() => { load(); }, [load]);

  const upload = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (!arr.length) return;
    setUploading(true);
    setError(null);
    try {
      const token = await getToken({ skipCache: true });
      const fd = new FormData();
      arr.forEach(f => fd.append("files", f));
      const res = await fetch(`/api/files/${entityId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d?.error || t("Error {status}", { status: res.status }));
      } else {
        await load();
        window.dispatchEvent(new CustomEvent("historial-changed"));
      }
    } catch (e: any) { setError(e?.message || t("Error al subir")); }
    finally { setUploading(false); }
  };

  const del = (fileId: string) => {
    const file = files.find(f => f.id === fileId);
    if (!file) return;
    setConfirmDeleteId(null);
    setFiles(p => p.filter(f => f.id !== fileId));
    startFileDel(fileId, file);
  };

  const handleUndoDel = () => {
    const item = undoFileDel();
    if (item) setFiles(p => [...p, item]);
  };

  const downloadFile = async (fileId: string, fileName: string) => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/files/${entityId}/${fileId}/download`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (_) {}
  };

  return (
    <div
      className="flex flex-col h-full"
      onDragOver={e => { e.preventDefault(); setIsDrag(true); }}
      onDragEnter={e => { e.preventDefault(); setIsDrag(true); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDrag(false); }}
      onDrop={e => { e.preventDefault(); setIsDrag(false); upload(e.dataTransfer.files); }}
    >
      {/* toolbar */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-100 shrink-0 bg-slate-50">
        <button
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg transition-colors"
        >
          {uploading ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}{t("Subir")}</button>
        <span className="text-[11px] text-slate-400">{loading ? t("Cargando…") : t("{length} archivo{v}", { length: files.length, v: files.length !== 1 ? "s" : "" })}</span>
        {error && <span className="peligro text-[11px] text-red-600 font-medium truncate flex-1">{error}</span>}
        <button
          onClick={onOpenFull}
          title={t("Abrir en ventana completa")}
          className="ml-auto flex items-center gap-1 px-2 py-1 text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-200 rounded-lg transition-colors"
        >
          <Maximize2 size={11} />{" "}{t("Ventana completa")}</button>
        <input ref={fileRef} type="file" multiple className="hidden"
          onChange={e => { if (e.target.files) { upload(e.target.files); e.target.value = ""; } }} />
      </div>

      {/* file list */}
      <div className="flex-1 overflow-y-auto relative">
        {isDrag && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-red-50/95 border-2 border-dashed border-red-400 rounded pointer-events-none">
            <Upload size={24} className="text-red-500 mb-1 animate-bounce" />
            <p className="text-xs font-bold text-red-600">{t("Suelta para subir")}</p>
          </div>
        )}
        {loading ? (
          <div className="flex items-center justify-center h-full"><Spinner size="sm" /></div>
        ) : files.length === 0 ? (
          <div
            onClick={() => fileRef.current?.click()}
            className="flex flex-col items-center justify-center h-full text-slate-300 gap-2 cursor-pointer hover:text-slate-400 transition-colors group"
          >
            <Upload size={24} className="group-hover:text-red-400 transition-colors" />
            <span className="text-xs font-medium">{t("Sin adjuntos — haz clic o arrastra archivos")}</span>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-100">
              <tr>
                <th className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Nombre")}</th>
                <th className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden sm:table-cell">{t("Tipo")}</th>
                <th className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Tamaño")}</th>
                <th className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-widest hidden md:table-cell">{t("Fecha")}</th>
                <th className="px-3 py-1.5 w-16"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {files.map((f: any) => (
                <tr key={f.id} className="bg-white hover:bg-slate-50/60 group transition-colors">
                  <td className="px-3 py-1.5 max-w-[180px]">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm shrink-0">{fileEmoji(f.mimetype, f.original_name)}</span>
                      <span className="text-xs font-medium text-slate-700 truncate" title={f.document_name || f.original_name}>
                        {f.document_name || f.original_name}
                      </span>
                    </div>
                  </td>
                  <td className="px-3 py-1.5 hidden sm:table-cell">
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                      {f.attachment_type || t("Sin clasificar")}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-[11px] text-slate-400 whitespace-nowrap hidden md:table-cell">{fmtSize(f.size_bytes)}</td>
                  <td className="px-3 py-1.5 text-[11px] text-slate-400 whitespace-nowrap hidden md:table-cell">
                    {new Date(f.created_at).toLocaleDateString("es-ES")}
                  </td>
                  <td className="px-3 py-1.5">
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => downloadFile(f.id, f.original_name)}
                        title={t("Descargar")}
                        className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded transition-colors"
                      ><Download size={12} /></button>
                      <button
                        onClick={() => setConfirmDeleteId(f.id)}
                        title={t("Eliminar")}
                        className="peligro p-1 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded transition-colors"
                      ><Trash2 size={12} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={!!confirmDeleteId}
        onClose={() => setConfirmDeleteId(null)}
        variant="confirm"
        icon={<AlertTriangle size={18} />}
        iconTone="danger"
        title={t("¿Eliminar este archivo?")}
        subtitle={t("Tendrás 15 segundos para deshacer.")}
        footer={
          <>
            <button onClick={() => setConfirmDeleteId(null)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
            <button onClick={() => del(confirmDeleteId!)} className="peligro px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg active:scale-95">{t("Eliminar")}</button>
          </>
        }
      />

      {pendingFileDel && (
        <UndoToast
          message="Archivo eliminado"
          startedAt={pendingFileDel.startedAt}
          onUndo={handleUndoDel}
          onDismiss={dismissFileDel}
        />
      )}
    </div>
  );
}

// ── Indicadores del expediente (mismos datos que el panel de la ficha) ──
function IndicadoresModal({ expedienteId }: { expedienteId: string }) {
  const { getToken } = useAuth();
  const [ind, setInd] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/tasks/indicators/expediente/${expedienteId}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await safeJson(res);
        if (!vivo) return;
        if (res.ok) setInd(data.data);
        else setError(data.error || t("Error"));
      } catch { if (vivo) setError(t("Error de conexión")); }
    })();
    return () => { vivo = false; };
  }, [expedienteId, getToken]);

  if (error) return <p className="peligro px-4 py-3 text-xs text-red-400">{error}</p>;
  if (!ind) return <div className="px-4 py-4 flex justify-center"><Spinner size="sm" /></div>;

  const euros = (v: number) => new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(v ?? 0);
  const filas: [string, string, string][] = [
    ["Días sin actuaciones", ind.dias_sin_actuacion == null ? "—" : t("{n} días", { n: ind.dias_sin_actuacion }),
      ind.dias_sin_actuacion > 30 ? "text-amber-600" : "text-slate-700"],
    ["Días abierto",         ind.dias_desde_apertura == null ? "—" : t("{n} días", { n: ind.dias_desde_apertura }), "text-slate-700"],
    ["Tareas pendientes",    String(ind.tareas_pendientes), ind.tareas_pendientes > 0 ? "text-amber-600" : "text-slate-700"],
    ["Tareas vencidas",      String(ind.tareas_vencidas), ind.tareas_vencidas > 0 ? "text-rose-600" : "text-slate-700"],
    ["Archivos",             String(ind.total_archivos), "text-slate-700"],
    ["Actuaciones",          String(ind.total_actuaciones), ind.total_actuaciones > 0 ? "text-blue-600" : "text-slate-700"],
    ["Total cobrado",        euros(ind.total_cobrado), "text-emerald-600"],
    ["Pendiente de cobro",   euros(ind.saldo), ind.saldo > 0 ? "text-amber-600" : "text-slate-700"],
  ];
  return (
    <div className="px-4 py-2">
      {filas.map(([label, value, color]) => (
        <div key={label} className="flex justify-between items-center py-2 border-b border-slate-100 last:border-0">
          <span className="text-xs text-slate-500">{label}</span>
          <span className={`text-xs font-bold ${color}`}>{value}</span>
        </div>
      ))}
    </div>
  );
}

// ── Modal de alta / edición ───────────────────────────────────
export function ExpedienteModal({ initial, editId, clientes, onSave, onClose, saving, onClienteCreated, error }: {
  initial: typeof EXP_EMPTY;
  editId?: string;
  clientes: any[];
  onSave: (d: typeof EXP_EMPTY) => void;
  onClose: () => void;
  saving: boolean;
  onClienteCreated?: (cliente: any) => void;
  error?: string | null;
}) {
  const { getToken } = useAuth();
  const tiposConfig = useTiposExpediente();
  const [form, setForm]       = useState(initial);
  // Al pasar a «Cerrado» un expediente que existe, avisar de lo que le queda pendiente.
  const [pendCierre, setPendCierre] = useState<string[]>([]);
  useEffect(() => {
    if (!editId || form.estado !== "cerrado" || initial.estado === "cerrado") { setPendCierre([]); return; }
    let vivo = true;
    void pendientesDeCierre(editId, getToken).then((d) => { if (vivo) setPendCierre(resumenPendientes(d)); });
    return () => { vivo = false; };
  }, [editId, form.estado, initial.estado, getToken]);
  const [tab, setTab]         = useState<TabKey>("notas");
  const [showAdj, setShowAdj] = useState(false);
  const set = (k: string, v: any) => setForm(p => ({ ...p, [k]: v }));

  // Sugerencias para autocompletar Parte Contraria / Procurador / Abogado
  // (propio y contrario): partes contrarias del Directorio (Directorio →
  // Partes contrarias) + contrarios ya usados en otros expedientes de la
  // organización, y procuradores/abogados ya dados de alta en el Directorio.
  const [contrarioSuggestions, setContrarioSuggestions] = useState<string[]>([]);
  const [procuradorSuggestions, setProcuradorSuggestions] = useState<string[]>([]);
  const [abogadoSuggestions, setAbogadoSuggestions] = useState<string[]>([]);
  const [juzgadoSuggestions, setJuzgadoSuggestions] = useState<string[]>([]);
  useEffect(() => {
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const r = await fetch("/api/directorio?tipo=JUZGADO", { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(r);
        if (r.ok) setJuzgadoSuggestions((d.data || []).map((p: any) => `${p.first_name || ""} ${p.last_name || ""}`.trim()).filter(Boolean));
      } catch { /* opcional */ }
    })();
  }, [getToken]);
  useEffect(() => {
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const headers = { Authorization: `Bearer ${token}` };
        const [contrariosRes, procuradoresRes, abogadosRes, dirContrariosRes] = await Promise.all([
          fetch("/api/expedientes/contrarios", { headers }),
          fetch("/api/directorio?tipo=PROCURADOR", { headers }),
          fetch("/api/directorio?tipo=ABOGADO", { headers }),
          fetch("/api/directorio?tipo=CONTRARIO", { headers }),
        ]);
        const [contrariosData, procuradoresData, abogadosData, dirContrariosData] = await Promise.all([
          safeJson(contrariosRes), safeJson(procuradoresRes), safeJson(abogadosRes), safeJson(dirContrariosRes),
        ]);
        const delDirectorio: string[] = dirContrariosRes.ok
          ? (dirContrariosData.data || []).map((p: any) => `${p.first_name || ""} ${p.last_name || ""}`.trim()).filter(Boolean)
          : [];
        const usados: string[] = contrariosRes.ok ? (contrariosData.data || []) : [];
        setContrarioSuggestions([...new Set([...delDirectorio, ...usados])]);
        if (procuradoresRes.ok) {
          setProcuradorSuggestions((procuradoresData.data || []).map((p: any) =>
            `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.despacho || ""
          ).filter(Boolean));
        }
        if (abogadosRes.ok) {
          setAbogadoSuggestions((abogadosData.data || []).map((p: any) =>
            `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.despacho || ""
          ).filter(Boolean));
        }
      } catch { /* autocompletar es un extra, no bloquea el formulario si falla */ }
    })();
  }, [getToken]);

  const handleClienteChange = (id: string) => {
    const c = clientes.find((x: any) => x.id === id);
    set("cliente_id", id);
    set("cliente_nombre", c ? `${c.first_name || ""} ${c.last_name || ""}`.trim() : "");
  };

  const missingFields: string[] = [];
  if (!form.descripcion.trim()) missingFields.push("la descripción");
  if (!form.cliente_id) missingFields.push("el cliente");

  // ── Alta rápida de cliente sin salir del formulario del expediente ──
  const [showNewCliente, setShowNewCliente]         = useState(false);
  const [newClienteNombre, setNewClienteNombre]     = useState("");
  const [newClienteApellidos, setNewClienteApellidos] = useState("");
  const [newClienteNif, setNewClienteNif]           = useState("");
  const [creatingCliente, setCreatingCliente]       = useState(false);
  const [newClienteError, setNewClienteError]       = useState("");

  const closeNewCliente = () => {
    setShowNewCliente(false);
    setNewClienteNombre(""); setNewClienteApellidos(""); setNewClienteNif(""); setNewClienteError("");
  };

  const createClienteRapido = async () => {
    if (!newClienteNombre.trim()) return;
    setCreatingCliente(true); setNewClienteError("");
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/entities", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          type: "CLIENTE",
          first_name: newClienteNombre.trim(),
          last_name: newClienteApellidos.trim(),
          nif_cif: newClienteNif.trim(),
        }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("No se pudo crear el cliente"));
      const cliente = d.data;
      onClienteCreated?.(cliente);
      set("cliente_id", cliente.id);
      set("cliente_nombre", `${cliente.first_name || ""} ${cliente.last_name || ""}`.trim());
      closeNewCliente();
    } catch (e: any) {
      setNewClienteError(e.message || t("No se pudo crear el cliente"));
    } finally {
      setCreatingCliente(false);
    }
  };

  const HeaderIcon = editId ? FolderOpen : FolderPlus;

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);

  const modal = (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white overflow-hidden overscroll-contain animate-modal-in" style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0 }}>

      {/* ── Cabecera ── */}
      <div className="px-6 sm:px-8 py-4 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0 animate-card-in">
        <div className="flex items-center gap-4">
          <div className="w-11 h-11 rounded-lg bg-red-50 text-red-600 flex items-center justify-center border border-red-100 flex-shrink-0">
            <HeaderIcon size={20} />
          </div>
          <div className="flex flex-col justify-center">
            <h1 className="text-lg font-extrabold text-slate-800 leading-none tracking-tight mb-1">
              {editId
                ? t("Expediente {anio}/{v}", { anio: form.anio, v: (form as any).num_exp || "—" })
                : t("Nuevo expediente")}
            </h1>
            <p className="text-xs font-medium text-slate-500">
              {form.descripcion || t("Rellena los datos del expediente")}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex flex-col items-start gap-1">
            <button
              onClick={() => onSave(form)}
              disabled={saving || missingFields.length > 0}
              title={missingFields.length > 0 ? t("Falta rellenar {join}", { join: missingFields.join(" y ") }) : undefined}
              className="flex items-center gap-2 px-5 py-2.5 text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 border border-red-700 rounded-md shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-red-500/50 active:scale-[0.98]"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              {editId ? t("Guardar cambios") : t("Crear expediente")}
            </button>
            {!saving && missingFields.length > 0 && (
              <p className="text-[11px] font-medium text-slate-400 whitespace-nowrap">{t("Falta rellenar")}{" "}{missingFields.join(" y ")}
              </p>
            )}
          </div>
          <button onClick={onClose}
            className="px-4 py-2.5 text-sm font-semibold text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-md shadow-sm transition-colors focus:outline-none">{t("Cancelar")}</button>

          <div className="w-px h-6 bg-slate-200 mx-1 hidden md:block" />

          <button
            onClick={() => editId && setShowAdj(true)}
            disabled={!editId}
            title={!editId ? t("Guarda el expediente primero") : t("Adjuntos")}
            className={`hidden md:flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md transition-colors ${
              editId ? "text-slate-600 hover:bg-slate-100" : "text-slate-400 opacity-50 cursor-not-allowed"
            }`}
          >
            <Paperclip size={12} />{" "}{t("Adjuntos")}</button>
          <button disabled className="hidden md:flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 opacity-50 cursor-not-allowed">
            <Activity size={12} />{" "}{t("Historial")}</button>
          <button disabled className="hidden md:flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 opacity-50 cursor-not-allowed">
            <FileSpreadsheet size={12} />{" "}{t("Económico")}</button>

          <div className="w-px h-6 bg-slate-200 mx-1 hidden lg:block" />

          <button onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-all shadow-sm flex items-center gap-1.5 focus:outline-none">
            <ArrowLeft size={12} />{" "}{t("Volver")}</button>
        </div>
      </div>

      {error && (
        <div className="px-6 sm:px-8 py-3 bg-red-50 border-b border-red-100 flex items-start gap-2.5 flex-shrink-0 animate-fade-in">
          <AlertTriangle size={15} className="peligro text-red-500 shrink-0 mt-0.5" />
          <p className="peligro text-sm text-red-700 font-medium">{error}</p>
        </div>
      )}

      {/* ── Cuerpo ── */}
      <main className="modules-scrollbar flex-1 min-h-0 overflow-y-auto overscroll-contain bg-white p-5 sm:p-7">
        <div className="max-w-[1600px] mx-auto flex flex-col xl:flex-row gap-8 lg:gap-10 xl:items-stretch">

          {/* ── Columna izquierda ── */}
          <div className="flex-1 flex flex-col gap-7 w-full xl:pr-10 xl:border-r border-slate-200 animate-card-in-1">

            {/* IDENTIFICACIÓN */}
            <div>
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <FolderOpen size={15} className="text-slate-400" />{" "}{t("Identificación")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-x-6 gap-y-5">
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Núm. Exp")}</label>
                  <input value={(form as any).num_exp || (editId ? "—" : "Auto")} readOnly className={inpRO} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Año")}</label>
                  <input type="number" value={form.anio}
                    onChange={e => set("anio", parseInt(e.target.value) || new Date().getFullYear())}
                    className={inp} min={2000} max={2100} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Fecha Alta")}</label>
                  <input type="date" value={form.fecha_inicio}
                    onChange={e => set("fecha_inicio", e.target.value)} className={inp} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Estado")}</label>
                  <AppSelect value={form.estado} onChange={e => set("estado", e.target.value)} searchable searchPlaceholder="Buscar estado...">
                    {Object.entries(ESTADOS).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </AppSelect>
                  {pendCierre.length > 0 && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-4 text-amber-900">
                      {t("Le queda pendiente:")}{" "}{pendCierre.join(" · ")}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className={lbl}>{t("Descripción Expediente")}{" "}<span className="text-red-500">*</span></label>
                  <input value={form.descripcion} onChange={e => set("descripcion", e.target.value)}
                    placeholder={t("Ej: Reclamación de cantidad contra BBVA")} className={inp} />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className={lbl}>{t("Tipo de Expediente")}</label>
                  <AppSelect value={form.tipo} onChange={e => set("tipo", e.target.value)} searchable searchPlaceholder="Buscar tipo...">
                    {tiposParaElegir(form.tipo).map(([k, v]) => (
                      <option key={k} value={k}>{t(v.label)}</option>
                    ))}
                  </AppSelect>
                  {tiposConfig.puedeEditar && (
                    <a href="/dashboard/config?section=despacho" target="_blank" rel="noreferrer" className="self-start text-[11px] font-semibold text-slate-400 hover:text-red-600 hover:underline">{t("Personalizar los tipos del despacho")}</a>
                  )}
                </div>

                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className={lbl}>{t("Tipos de Asunto")}</label>
                  <AppSelect value={form.tipos_asunto} onChange={e => set("tipos_asunto", e.target.value)} searchable searchPlaceholder="Buscar tipo de asunto...">
                    <option value="">{t("— Seleccionar —")}</option>
                    <option value="CIVIL">{t("CIVIL")}</option>
                    <option value="PENAL">{t("PENAL")}</option>
                    <option value="SOCIAL">{t("SOCIAL")}</option>
                    <option value="CONTENCIOSO - ADMINISTRATIVO">{t("CONTENCIOSO - ADMINISTRATIVO")}</option>
                    <option value="EXTRAJUDICIAL">{t("EXTRAJUDICIAL")}</option>
                    <option value="DERECHO BANCARIO">{t("DERECHO BANCARIO")}</option>
                    <option value="FAMILIA">{t("FAMILIA")}</option>
                    <option value="VÍA ADMINISTRATIVA">{t("VÍA ADMINISTRATIVA")}</option>
                    <option value="HERENCIA">{t("HERENCIA")}</option>
                    <option value="MENORES">{t("MENORES")}</option>
                    <option value="VIOLENCIA DE GÉNERO">{t("VIOLENCIA DE GÉNERO")}</option>
                    <option value="CONCURSAL">{t("CONCURSAL")}</option>
                    <option value="MERCANTIL">{t("MERCANTIL")}</option>
                    <option value="MEDIDAS DE APOYO A PERSONAS CON DISCAPACIDAD">{t("MEDIDAS DE APOYO A PERSONAS CON DISCAPACIDAD")}</option>
                    <option value="USURA Y TRANSPARENCIA - MICROCREDITOS">{t("USURA Y TRANSPARENCIA - MICROCREDITOS")}</option>
                    <option value="FECHA_FIN_PLAZO_CONTESTAR_DEMANDA">{t("FECHA_FIN_PLAZO_CONTESTAR_DEMANDA")}</option>
                    <option value="CONTESTACIÓN A LA DEMANDA">{t("CONTESTACIÓN A LA DEMANDA")}</option>
                    <option value="PLAZO_APELACION">{t("PLAZO_APELACION")}</option>
                    <option value="DEMANDA ODH">{t("DEMANDA ODH")}</option>
                    <option value="DEMANDA UT">{t("DEMANDA UT")}</option>
                  </AppSelect>
                  <p className="text-[11px] text-slate-400 mt-0.5">{t("Puedes escribir para filtrar y encontrar el asunto más rápido.")}</p>
                </div>
                {!editId && (
                  <RutaAlCrear className="md:col-span-2" tipo={form.tipo} asunto={form.tipos_asunto || ""} value={form.ruta_id || ""}
                    texto={`${form.tipo_proc || ""} ${form.descripcion || ""} ${form.tipos_asunto || ""}`}
                    onChange={(id) => { set("ruta_id", id); if (id !== "ninguna") set("etapa", ""); }} />
                )}
                {(editId || form.ruta_id === "ninguna") && (
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Etapa")}</label>
                  <AppSelect value={form.etapa} onChange={e => set("etapa", e.target.value)} searchable searchPlaceholder="Buscar etapa...">
                    {ETAPAS.map(et => <option key={et} value={et}>{et || t("— Seleccionar —")}</option>)}
                  </AppSelect>
                </div>
                )}
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Fecha Cierre")}</label>
                  <input type="date" value={form.fecha_cierre}
                    onChange={e => set("fecha_cierre", e.target.value)} className={inp} />
                </div>
              </div>
            </div>

            {/* PROCEDIMIENTO JUDICIAL */}
            <div className="pt-6 border-t border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Scale size={15} className="text-slate-400" />{" "}{t("Procedimiento Judicial")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-5">
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Tipo de Procedimiento")}</label>
                  <input value={form.tipo_proc} onChange={e => set("tipo_proc", e.target.value)}
                    placeholder={t("Monitorio, Ordinario…")} className={inp} />
                </div>
                <div className="flex flex-col gap-2 md:col-span-2">
                  <label className={lbl}>{t("Juzgado / Tribunal")}</label>
                  <JuzgadoField value={form.juzgado} onChange={v => set("juzgado", v)} sugerencias={juzgadoSuggestions} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>N.I.G.</label>
                  <input value={form.nig} onChange={e => set("nig", e.target.value)}
                    placeholder="2809042120240001302" className={`${inp} font-mono`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Núm. Autos")}</label>
                  <input value={form.num_autos} onChange={e => set("num_autos", e.target.value)}
                    placeholder="1302/2024" className={`${inp} font-mono`} />
                </div>
              </div>
            </div>

            {/* CUANTÍAS ECONÓMICAS */}
            <div className="pt-6 border-t border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Coins size={15} className="text-slate-400" />{" "}{t("Cuantías Económicas")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-x-6 gap-y-5">
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Cuantía Principal (€)")}</label>
                  <input type="number" value={form.cuantia_principal}
                    onChange={e => set("cuantia_principal", e.target.value)}
                    placeholder="0.00" step="0.01" className={`${inp} text-right`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Intereses (€)")}</label>
                  <input type="number" value={form.intereses}
                    onChange={e => set("intereses", e.target.value)}
                    placeholder="0.00" step="0.01" className={`${inp} text-right`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Costas (€)")}</label>
                  <input type="number" value={form.costas}
                    onChange={e => set("costas", e.target.value)}
                    placeholder="0.00" step="0.01" className={`${inp} text-right`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Cuantía Total (€)")}</label>
                  <input value={form.cuantia_total} readOnly
                    placeholder="0.00" className={`${inpRO} text-right font-bold`} />
                </div>

                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Importe (€)")}</label>
                  <input type="number" value={form.importe}
                    onChange={e => set("importe", e.target.value)}
                    placeholder="0.00" step="0.01" className={`${inp} text-right`} />
                </div>
                <div className="flex items-end pb-1 md:col-span-3">
                  <label className="flex items-center gap-2.5 cursor-pointer group w-max">
                    <input type="checkbox"
                      checked={form.indeterminado === true || form.indeterminado === "true"}
                      onChange={e => set("indeterminado", e.target.checked)}
                      className="w-4 h-4 border border-slate-300 rounded text-red-600 focus:ring-1 focus:ring-red-500 cursor-pointer" />
                    <span className="text-sm font-medium text-slate-600 group-hover:text-slate-900 transition-colors">{t("Cuantía indeterminada")}</span>
                  </label>
                </div>
              </div>
            </div>

            {/* REFERENCIAS Y DATOS INTERNOS */}
            <div className="pt-6 border-t border-slate-100">
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <MoreHorizontal size={15} className="text-slate-400" />{" "}{t("Referencias y Datos Internos")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-x-6 gap-y-5">
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Ref. Propia")}</label>
                  <input value={form.ref_propia} onChange={e => set("ref_propia", e.target.value)}
                    placeholder={t("2024-CIVIL-001")} className={`${inp} font-mono`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Ref. Expediente")}</label>
                  <input value={form.ref_expediente} onChange={e => set("ref_expediente", e.target.value)}
                    placeholder={t("REF-EXP-001")} className={`${inp} font-mono`} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Centro")}</label>
                  <input value={form.centro} onChange={e => set("centro", e.target.value)}
                    placeholder={t("Oficina / Centro")} className={inp} />
                </div>
                <div className="flex flex-col gap-2">
                  <label className={lbl}>{t("Color")}</label>
                  <AppSelect value={form.color} onChange={e => set("color", e.target.value)}>
                    {COLORES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </AppSelect>
                </div>
              </div>
            </div>

          </div>

          {/* ── Columna derecha: Partes ── */}
          <div className="w-full xl:w-[380px] flex-shrink-0 flex flex-col gap-7 animate-card-in-2">
            <div>
              <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 flex items-center gap-2">
                <Users size={15} className="text-slate-400" />{" "}{t("Partes Implicadas")}</h3>

              <div className="flex flex-col gap-6">

                {/* Cliente */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                      <label className={`${lbl} text-slate-700`}>{t("Cliente")}{" "}<span className="text-red-500">*</span></label>
                    </div>
                    {!showNewCliente && (
                      <button
                        type="button"
                        onClick={() => setShowNewCliente(true)}
                        className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800"
                      >
                        <UserPlus size={12} />{" "}{t("Nuevo cliente")}</button>
                    )}
                  </div>

                  {showNewCliente ? (
                    <div className="flex flex-col gap-2 rounded-md border border-emerald-200 bg-emerald-50/50 p-3">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider">{t("Alta rápida de cliente")}</span>
                        <button type="button" onClick={closeNewCliente} className="text-slate-400 hover:text-slate-600">
                          <XIcon size={13} />
                        </button>
                      </div>
                      <input
                        value={newClienteNombre}
                        onChange={e => setNewClienteNombre(e.target.value)}
                        placeholder={t("Nombre *")}
                        autoFocus
                        className={inp}
                      />
                      <input
                        value={newClienteApellidos}
                        onChange={e => setNewClienteApellidos(e.target.value)}
                        placeholder={t("Apellidos")}
                        className={inp}
                      />
                      <input
                        value={newClienteNif}
                        onChange={e => setNewClienteNif(e.target.value)}
                        placeholder={t("NIF/CIF (opcional)")}
                        className={inp}
                      />
                      {newClienteError && <p className="text-xs text-red-600">{newClienteError}</p>}
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={createClienteRapido}
                          disabled={creatingCliente || !newClienteNombre.trim()}
                          className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-md transition-colors"
                        >
                          {creatingCliente && <Loader2 size={12} className="animate-spin" />}{t("Crear y seleccionar")}</button>
                        <button type="button" onClick={closeNewCliente} className="px-3 py-2 text-xs text-slate-500 hover:text-slate-700">{t("Cancelar")}</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <AppSelect
                        value={form.cliente_id}
                        onChange={e => handleClienteChange(e.target.value)}
                        required
                        variant="emerald"
                        searchable
                        searchPlaceholder="Buscar cliente..."
                      >
                        <option value="" disabled>{t("— Selecciona un cliente —")}</option>
                        {clientes.map((c: any) => (
                          <option key={c.id} value={c.id}>
                            {`${c.first_name || ""} ${c.last_name || ""}`.trim() || c.commercial_name || c.nif_cif || t("Cliente sin nombre")}
                          </option>
                        ))}
                      </AppSelect>
                      {clientes.length === 0 && (
                        <p className="text-xs text-slate-400">{t("Todavía no hay clientes.")}{" "}
                          <button type="button" onClick={() => setShowNewCliente(true)} className="font-semibold text-emerald-700 hover:underline">{t("Crea el primero")}</button>.
                        </p>
                      )}
                    </>
                  )}
                </div>

                <div className="w-full h-px bg-slate-100" />

                {/* Parte Contraria */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-red-500" />
                    <label className={`${lbl} text-slate-700`}>{t("Parte Contraria")}</label>
                  </div>
                  <input value={form.contrario} onChange={e => set("contrario", e.target.value)}
                    placeholder={t("Nombre / Razón Social")} className={inp} list="dl-contrarios" />
                </div>

                <div className="w-full h-px bg-slate-100" />

                {/* Abogado propio */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                    <label className={`${lbl} text-slate-700`}>{t("Abogado")}</label>
                  </div>
                  <ProfesionalInput tipo="ABOGADO" value={(form as any).abogado_propio || ""} onChange={v => set("abogado_propio", v)}
                    options={abogadoSuggestions} onCreated={n => setAbogadoSuggestions(p => [...p, n])} placeholder={t("Nombre del abogado")} />
                </div>

                <div className="w-full h-px bg-slate-100" />

                {/* Procurador propio */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-purple-500" />
                    <label className={`${lbl} text-slate-700`}>{t("Procurador")}</label>
                  </div>
                  <ProfesionalInput tipo="PROCURADOR" value={form.procurador || ""} onChange={v => set("procurador", v)}
                    options={procuradorSuggestions} onCreated={n => setProcuradorSuggestions(p => [...p, n])} placeholder={t("Nombre del procurador")} />
                </div>

                <div className="w-full h-px bg-slate-100" />

                {/* Abogado contrario */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-orange-500" />
                    <label className={`${lbl} text-slate-700`}>{t("Abogado Contrario")}</label>
                  </div>
                  <ProfesionalInput tipo="ABOGADO" value={(form as any).abogado_contrario || ""} onChange={v => set("abogado_contrario", v)}
                    options={abogadoSuggestions} onCreated={n => setAbogadoSuggestions(p => [...p, n])} placeholder={t("Nombre del abogado contrario")} />
                </div>

                <div className="w-full h-px bg-slate-100" />

                {/* Procurador contrario */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full bg-teal-500" />
                    <label className={`${lbl} text-slate-700`}>{t("Procurador Contrario")}</label>
                  </div>
                  <ProfesionalInput tipo="PROCURADOR" value={(form as any).procurador_contrario || ""} onChange={v => set("procurador_contrario", v)}
                    options={procuradorSuggestions} onCreated={n => setProcuradorSuggestions(p => [...p, n])} placeholder={t("Nombre del procurador contrario")} />
                </div>

                <datalist id="dl-contrarios">
                  {contrarioSuggestions.map(v => <option key={v} value={v} />)}
                </datalist>

              </div>
            </div>

            {/* Observaciones */}
            <div className="flex-1 flex flex-col gap-2 min-h-[120px]">
              <div className="w-full h-px bg-slate-100" />
              <div className="pt-1 flex flex-col gap-2 flex-1">
                <label className={lbl}>{t("Observaciones / Notas")}</label>
                <textarea
                  value={form.observaciones}
                  onChange={e => set("observaciones", e.target.value)}
                  placeholder={t("Notas internas del expediente…")}
                  className="flex-1 w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-md text-sm text-slate-800 focus:outline-none focus:ring-1 focus:ring-red-500 focus:border-red-500 transition-colors resize-none placeholder:text-slate-400 min-h-[100px]"
                />
              </div>
            </div>

            {/* Indicadores (solo edición) */}
            {editId && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2">
                  <Activity size={13} className="text-slate-400" />
                  <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Indicadores")}</span>
                </div>
                <IndicadoresModal expedienteId={editId} />
              </div>
            )}
          </div>

        </div>
      </main>

      {/* ── Panel inferior (solo en edición) ── */}
      {editId && (
        <div className="border-t border-slate-200 shrink-0 bg-white flex flex-col" style={{ height: 240 }}>
          <div className="flex items-end overflow-x-auto shrink-0 border-b border-slate-100 bg-slate-50 px-2 pt-2 gap-0.5">
            {BOTTOM_TABS.map(t => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={`px-4 py-2 text-xs font-semibold whitespace-nowrap rounded-t-lg border border-b-0 transition-colors shrink-0
                  ${tab === t.key
                    ? "bg-white border-slate-200 text-red-700 shadow-sm"
                    : "border-transparent text-slate-500 hover:text-slate-700 hover:bg-white/70"}`}>
                {t.label}
              </button>
            ))}
            <div className="ml-auto flex items-center pr-1 pb-1">
              <span className="text-[10px] text-slate-400 italic">{t("Más pestañas próximamente")}</span>
            </div>
          </div>
          <div className={`flex-1 overflow-hidden bg-white ${tab !== "adjuntos" ? "overflow-y-auto p-4" : ""}`}>
            {tab === "notas" ? (
              <textarea
                value={form.observaciones}
                onChange={e => set("observaciones", e.target.value)}
                placeholder={t("Escribe aquí las notas internas del expediente…")}
                className="w-full h-full text-sm text-slate-700 border border-slate-200 rounded-lg px-3 py-2.5 focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500 resize-none placeholder:text-slate-300"
              />
            ) : tab === "adjuntos" ? (
              <AdjuntosPanel
                entityId={editId}
                entityName={form.descripcion || `Expediente ${form.anio}`}
                onOpenFull={() => setShowAdj(true)}
              />
            ) : (
              <div className="flex flex-col items-center justify-center h-full text-slate-300 gap-2">
                <FolderOpen size={28} className="opacity-20" />
                <span className="text-xs font-medium">{t("Sin datos por ahora")}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  return createPortal(modal, document.body);
}
