import React, {
  useEffect, useState, useCallback, useMemo, useRef,
} from "react";
import { Spinner } from "../components/Spinner";
import { ConnectionErrorBanner } from "../components/ConnectionErrorBanner";
import { createPortal } from "react-dom";
import { useAuth } from "@clerk/clerk-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  FolderOpen, Plus, Loader2, AlertCircle, RefreshCw,
  X, ChevronUp, ChevronDown, ListFilter, ExternalLink,
  Edit3, Trash2, FileSpreadsheet, MoreHorizontal,
  Users, Activity, Mail, MessageSquare, MessageCircle, Paperclip,
  AlertTriangle, ClipboardList, ChevronRight, ChevronLeft, Star,
  Palette, Zap, Bell, Copy, GitMerge, Smartphone,
  Bug, History, TrendingUp, UserMinus, Pencil, PenLine, Bookmark,
  AlignJustify, LayoutList, ListChecks, Upload, Eye, Settings2, SlidersHorizontal, Check, Search, CheckCircle2,
  Download, FileCode2, FileText, ArrowRight, ArrowLeft, ChevronsRight, ChevronsLeft,
  Scale, Link2, Lock, Unlock, Hash,
} from "lucide-react";
import AdjuntosModal from "../components/AdjuntosModal";
import ColumnVisibilityModal from "../components/ColumnVisibilityModal";
import { Modal } from "../components/Modal";
import { ProfesionalInput } from "../components/ProfesionalInput";
import { useIsMobile } from "../lib/useIsMobile";
import BackButton from "../components/BackButton";
import { UndoToast } from "../components/UndoToast";
import { useUndoDelete, sinBorrandose, comprobarBorrado } from "../lib/useUndoDelete";
import { guardarSinPisar } from "../lib/guardarSinPisar";
import { ETIQUETAS_EXP } from "../lib/etiquetasCampos";
import { useDocumentProcessing } from "../contexts/DocumentProcessingContext";

type ViewMode = "list" | "detail" | "multiselect" | "csvImport" | "csvImportConfigure" | "csvImportReview" | "csvImportComplete" | "csvImportHistory" | "csvImportErrorDetail" | "documentImport" | "documentImportVerify" | "documentImportHistory";
import { safeJson, resolveApiUrl, resolveUploadUrl, getActiveOrganizacionId } from "../lib/api";
import { useAutoRefresh } from "../lib/useAutoRefresh";
import { TIPOS, ESTADOS, EXP_EMPTY, ExpedienteModal, lbl, inp } from "../components/ExpedienteModal";
import AppSelect from "../components/AppSelect";
import { aviso, proximamente, confirmar } from "../lib/avisos";
import { ACEPTA_HOJAS, leerTabla } from "../lib/hojaCalculo";
import { t, locale as localeApp } from '../lib/i18n';

type SortKey = "anio" | "num_exp" | "descripcion" | "tipo" | "cliente_nombre" | "contrario" | "juzgado" | "estado" | "fecha_inicio" | "proximo_plazo" | "ultima_actividad" | "saldo";
type SortDir = "asc" | "desc";

interface ActiveFilter { id: number; field: string; value: string; }
let nextId = 1;

interface ImportBatch {
  id: string;
  file_name: string;
  status: string;
  total_count: number;
  completed_count: number;
  error_count: number;
  pending_count: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  user_id: string;
  user_name: string;
}

interface DocumentImportItem {
  id: string;
  row_number: number;
  reference: string | null;
  status: string;
  error_message: string | null;
  payload?: {
    fileName?: string;
    extractedData?: Record<string, unknown>;
    draft?: Record<string, unknown>;
    previewUrl?: string;
    mimeType?: string;
    textPreview?: string;
    userError?: string | null;
    developerError?: string | null;
    draftEditedAt?: string;
  } | null;
  created_expediente_id?: string | null;
  anio?: number | null;
  num_exp?: number | null;
  descripcion?: string | null;
  tipo?: string | null;
  cliente_nombre?: string | null;
}

interface CsvFieldMapping {
  id: string;
  label: string;
  help: string;
  required?: boolean;
  selected: string;
  sample: string;
}

type CsvPreviewRow = Record<string, string>;

interface CsvFieldDefinition {
  id: string;
  label: string;
  help: string;
  required?: boolean;
  aliases: string[];
}

interface CsvImportIssue {
  rowNumber: number;
  fieldId: string;
  fieldLabel: string;
  message: string;
}

interface CsvImportSummary {
  totalProcessed: number;
  successCount: number;
  errorCount: number;
  successRate: number;
  issues: CsvImportIssue[];
}

interface CsvRowImportResult {
  rowNumber: number;
  status: "completed" | "failed";
  reference: string | null;
  error_message: string | null;
  payload: Record<string, unknown>;
  created_expediente_id?: string | null;
}

const CSV_UNASSIGNED = "Sin asignar";

const CSV_FIELD_DEFINITIONS: CsvFieldDefinition[] = [
  { id: "anio",             label: "Año",                    help: "Año del expediente",                                         aliases: ["año", "anio", "ejercicio"] },
  { id: "ref_propia",       label: "Referencia interna",     help: "Código único del caso (ID interno del despacho)",            aliases: ["referencia", "ref. propia", "ref propia", "referencia propia", "id expediente", "id del expediente", "expediente", "ref"] },
  { id: "num_proc",         label: "Nº Procedimiento",       help: "Número del procedimiento judicial (num. autos)",             aliases: ["num.", "numero", "numero procedimiento", "n procedimiento", "procedimiento", "num procedimiento", "num. autos", "num autos", "autos", "numero autos"] },
  { id: "descripcion",      label: "Descripción",            help: "Resumen o asunto del expediente",                            aliases: ["descripcion", "descripción", "detalle", "asunto", "observacion", "observación", "concepto"] },
  { id: "tipo_procedimiento", label: "Tipo de Procedimiento", help: "Tipo de procedimiento (ej: Procedimiento ordinario)",       aliases: ["tipo", "tipo proc.", "tipo proc", "tipo procedimiento", "procedimiento tipo", "clase procedimiento"] },
  { id: "juzgado",          label: "Juzgado / Tribunal",     help: "Nombre completo del juzgado o tribunal (texto libre)",       aliases: ["juzgado", "tribunal", "organo judicial", "sede", "organo", "juzgado tribunal"] },
  { id: "tipo_juzgado",     label: "Tipo de Juzgado",        help: "Tipo de órgano judicial si viene en columna separada",       aliases: ["tipo juzgado", "clase juzgado", "tipo organo"] },
  { id: "numero_juzgado",   label: "Nº Juzgado",             help: "Número del juzgado si viene en columna separada",            aliases: ["numero juzgado", "n juzgado", "num juzgado", "numero del juzgado"] },
  { id: "poblacion",        label: "Población",              help: "Municipio/sede del juzgado si viene en columna separada",    aliases: ["poblacion", "población", "municipio", "localidad", "partido judicial", "ciudad"] },
  { id: "cliente",          label: "Cliente",                help: "Nombre del cliente asociado",                                aliases: ["cliente", "demandante", "parte actora", "actor"] },
  { id: "contrario",        label: "Parte contraria",        help: "Nombre del demandado o parte contraria",                     aliases: ["contrario", "demandado", "parte contraria", "demandados"] },
  { id: "procurador",       label: "Procurador",             help: "Procurador vinculado al asunto",                             aliases: ["procurador"] },
  { id: "nig",              label: "NIG",                    help: "Número de identificación general",                           aliases: ["nig", "numero identificacion general", "n.i.g"] },
  { id: "estado",           label: "Estado",                 help: "Estado del expediente (abierto/cerrado/suspendido)",         aliases: ["estado", "situacion", "situación", "status"] },
  { id: "fecha_inicio",     label: "Fecha de alta",          help: "Fecha de alta del expediente (DD/MM/YYYY o YYYY-MM-DD)",     aliases: ["fecha inicio", "fecha alta", "fecha apertura", "inicio", "fecha", "alta"] },
  { id: "observaciones",    label: "Observaciones",          help: "Notas adicionales",                                          aliases: ["observaciones", "notas", "comentarios", "nota"] },
];

function normalizeCsvHeader(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buildCsvMappings(headers: string[], rows: CsvPreviewRow[]) {
  const normalizedHeaders = headers.map((header) => ({
    original: header,
    normalized: normalizeCsvHeader(header),
  }));
  const firstRow = rows[0] || {};
  const usedHeaders = new Set<string>();

  return CSV_FIELD_DEFINITIONS.map((field) => {
    const matchedHeader = normalizedHeaders.find((header) => (
      field.aliases.some((alias) => {
        const normalizedAlias = normalizeCsvHeader(alias);
        // Contenido uno en otro solo con textos de 3+ letras: «N», «Nº» o «Tel»
        // encajaban con casi cualquier campo y se asignaban mal.
        return header.normalized === normalizedAlias
          || (header.normalized.length >= 3 && normalizedAlias.length >= 3
            && (header.normalized.includes(normalizedAlias) || normalizedAlias.includes(header.normalized)));
      })
    ) && !usedHeaders.has(header.original));

    const selected = matchedHeader?.original || CSV_UNASSIGNED;
    if (matchedHeader) usedHeaders.add(matchedHeader.original);

    return {
      id: field.id,
      label: field.label,
      help: field.help,
      required: field.required,
      selected,
      sample: selected === CSV_UNASSIGNED ? "Sin detectar" : (firstRow[selected] || "Sin valor"),
    };
  });
}

function validateCsvImport(mappings: CsvFieldMapping[], rows: CsvPreviewRow[]): CsvImportSummary {
  const issues: CsvImportIssue[] = [];

  // Only warn about duplicate ref_propia within the CSV (informational, doesn't block)
  const refMapping = mappings.find(m => m.id === "ref_propia");
  if (refMapping && refMapping.selected !== CSV_UNASSIGNED) {
    const seen = new Map<string, number>();
    rows.forEach((row, index) => {
      const val = (row[refMapping.selected] || "").trim().toLowerCase();
      if (!val) return;
      if (seen.has(val)) {
        issues.push({
          rowNumber: index + 1,
          fieldId: "ref_propia",
          fieldLabel: "Referencia interna",
          message: t("Referencia duplicada en el CSV (ya aparece en fila {fila})", { fila: seen.get(val) }),
        });
      } else {
        seen.set(val, index + 1);
      }
    });
  }

  return {
    totalProcessed: rows.length,
    successCount: rows.length,
    errorCount: 0,
    successRate: 100,
    issues,
  };
}

function buildCsvSummary(totalProcessed: number, issues: CsvImportIssue[]): CsvImportSummary {
  const rowsWithErrors = new Set(issues.map((issue) => issue.rowNumber));
  const errorCount = rowsWithErrors.size;
  const successCount = Math.max(totalProcessed - errorCount, 0);
  const successRate = totalProcessed > 0 ? Math.round((successCount / totalProcessed) * 100) : 0;

  return {
    totalProcessed,
    successCount,
    errorCount,
    successRate,
    issues,
  };
}

function getCsvMappedValue(row: CsvPreviewRow, mappings: CsvFieldMapping[], fieldId: string) {
  const mapping = mappings.find((item) => item.id === fieldId);
  if (!mapping || mapping.selected === CSV_UNASSIGNED) return "";
  return (row[mapping.selected] || "").trim();
}

function normalizeExpedienteEstado(value: string) {
  const normalized = normalizeCsvHeader(value);
  if (normalized.includes("cerr")) return "cerrado";
  if (normalized.includes("suspend")) return "suspendido";
  if (normalized.includes("archiv")) return "archivado";
  return "abierto";
}

function inferExpedienteTipo(value: string) {
  const normalized = normalizeCsvHeader(value);
  if (normalized.includes("monitor")) return "monitorio";
  if (normalized.includes("obligacion")) return "obligacion_hacer";
  if (normalized.includes("prejud")) return "prejudicial";
  if (normalized.includes("dilig")) return "diligencias";
  if (normalized.includes("penal")) return "penal";
  if (normalized.includes("labor")) return "laboral";
  if (normalized.includes("contenc")) return "contencioso";
  if (normalized.includes("extrajud")) return "extrajudicial";
  return "judicial";
}

function parseCsvDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  // YYYY-MM-DD already
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}`;
  // MM/DD/YYYY
  const mdyMatch = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (mdyMatch) return `${mdyMatch[3]}-${mdyMatch[1].padStart(2, "0")}-${mdyMatch[2].padStart(2, "0")}`;
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function buildExpedientePayload(row: CsvPreviewRow, mappings: CsvFieldMapping[]) {
  const anioRaw = getCsvMappedValue(row, mappings, "anio");
  const referencia = getCsvMappedValue(row, mappings, "ref_propia");
  const numeroProcedimiento = getCsvMappedValue(row, mappings, "num_proc");
  const tipoJuzgado = getCsvMappedValue(row, mappings, "tipo_juzgado");
  const numeroJuzgado = getCsvMappedValue(row, mappings, "numero_juzgado");
  const poblacion = getCsvMappedValue(row, mappings, "poblacion");
  const tipoProcedimiento = getCsvMappedValue(row, mappings, "tipo_procedimiento");
  const juzgadoDireto = getCsvMappedValue(row, mappings, "juzgado");
  const descripcionRaw = getCsvMappedValue(row, mappings, "descripcion");
  const cliente = getCsvMappedValue(row, mappings, "cliente");
  const contrario = getCsvMappedValue(row, mappings, "contrario");
  const procurador = getCsvMappedValue(row, mappings, "procurador");
  const nig = getCsvMappedValue(row, mappings, "nig");
  const estado = normalizeExpedienteEstado(getCsvMappedValue(row, mappings, "estado"));
  const observaciones = getCsvMappedValue(row, mappings, "observaciones");
  const fechaInicioRaw = getCsvMappedValue(row, mappings, "fecha_inicio");

  // Juzgado: prefer direct column, fallback to assembled parts
  const juzgadoAssembled = [tipoJuzgado, numeroJuzgado ? `Nº ${numeroJuzgado}` : "", poblacion].filter(Boolean).join(" · ");
  const juzgado = juzgadoDireto || juzgadoAssembled || null;

  // Descripción: CSV value → "tipoProcedimiento – ref/num" → generic
  const descripcion = descripcionRaw
    || (tipoProcedimiento ? `${tipoProcedimiento}${referencia ? ` — ${referencia}` : ""}` : null)
    || (referencia || numeroProcedimiento || "Expediente importado");

  const parsedYear = Number.parseInt(anioRaw, 10);
  const today = new Date().toISOString().slice(0, 10);

  // Si la referencia tiene el patrón "YYYY/NNN", extraer año y número de expediente
  let numExpFromRef: number | null = null;
  let anioFromRef: number | null = null;
  if (referencia) {
    const m = referencia.trim().match(/^(\d{4})[\/\-](\d+)$/);
    if (m) {
      anioFromRef = Number.parseInt(m[1], 10);
      numExpFromRef = Number.parseInt(m[2], 10);
    }
  }

  const finalAnio = anioFromRef ?? (Number.isFinite(parsedYear) ? parsedYear : new Date().getFullYear());

  return {
    anio: finalAnio,
    num_exp: numExpFromRef ?? undefined,
    ref_propia: referencia || null,
    descripcion,
    tipo: inferExpedienteTipo(tipoProcedimiento),
    cliente_nombre: cliente || null,
    contrario: contrario || null,
    procurador: procurador || null,
    juzgado,
    tipo_proc: tipoProcedimiento || null,
    num_autos: numeroProcedimiento || null,
    nig: nig || null,
    estado,
    observaciones: observaciones || null,
    fecha_inicio: parseCsvDate(fechaInicioRaw) ?? today,
    color: "ninguno",
  };
}

const FILTER_FIELDS = [
  { value: "any",          label: "Cualquier criterio" },
  { value: "descripcion",  label: "Descripción" },
  { value: "cliente",      label: "Cliente" },
  { value: "contrario",    label: "Parte contraria" },
  { value: "juzgado",      label: "Juzgado / Tribunal" },
  { value: "tipo",         label: "Tipo de expediente" },
  { value: "estado",       label: "Estado" },
  { value: "nig",          label: "NIG" },
  { value: "num_autos",    label: "Núm. Autos" },
  { value: "ref_propia",   label: "Ref. Propia" },
  { value: "anio",         label: "Año" },
];

function matchesFilter(e: any, field: string, value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v) return true;
  switch (field) {
    case "any":
      return (
        (e.descripcion     || "").toLowerCase().includes(v) ||
        (e.cliente_nombre  || "").toLowerCase().includes(v) ||
        (e.contrario       || "").toLowerCase().includes(v) ||
        (e.juzgado         || "").toLowerCase().includes(v) ||
        (e.nig             || "").toLowerCase().includes(v) ||
        (e.num_autos       || "").toLowerCase().includes(v) ||
        (e.ref_propia      || "").toLowerCase().includes(v) ||
        (e.tipo_proc       || "").toLowerCase().includes(v) ||
        String(e.num_exp   || "").includes(v) ||
        String(e.anio      || "").includes(v)
      );
    case "descripcion": return (e.descripcion   || "").toLowerCase().includes(v);
    case "cliente":     return (e.cliente_nombre|| "").toLowerCase().includes(v);
    case "contrario":   return (e.contrario     || "").toLowerCase().includes(v);
    case "juzgado":     return (e.juzgado       || "").toLowerCase().includes(v);
    case "tipo":        return (e.tipo          || "").toLowerCase().includes(v) || (TIPOS[e.tipo]?.label || "").toLowerCase().includes(v);
    case "estado":      return (e.estado        || "").toLowerCase().includes(v);
    case "nig":         return (e.nig           || "").toLowerCase().includes(v);
    case "num_autos":   return (e.num_autos     || "").toLowerCase().includes(v);
    case "ref_propia":  return (e.ref_propia    || "").toLowerCase().includes(v);
    case "anio":        return String(e.anio    || "").includes(v);
    default: return true;
  }
}

function fmtDate(d: string | null) {
  if (!d) return "?";
  return new Date(d).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtDateTime(d: string | null) {
  if (!d) return "?";
  return new Date(d).toLocaleString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function importStatusMeta(status: string) {
  switch (status) {
    case "completed":
      return { label: "Completada", className: "bg-emerald-100 text-emerald-700" };
    case "failed":
      return { label: "Con errores", className: "bg-red-100 text-red-700" };
    case "processing":
      return { label: "Procesando", className: "bg-amber-100 text-amber-700" };
    case "reviewing":
      return { label: "Revisando", className: "bg-blue-100 text-blue-700" };
    case "configuring":
      return { label: "Configurando", className: "bg-violet-100 text-violet-700" };
    default:
      return { label: "Subido", className: "bg-slate-100 text-slate-700" };
  }
}

type ExportFormat = "excel" | "xml" | "word";
type ExportFieldDef = { id: string; label: string; getValue: (row: any) => string };
type ExportTemplate = { id: string; name: string; format: ExportFormat; fields: string[]; builtIn?: boolean };

const EXPEDIENTE_EXPORT_STORAGE_KEY = "expedientes-export-templates-v1";

const EXPEDIENTE_EXPORT_FIELDS: ExportFieldDef[] = [
  { id: "abogado_propio", label: "Abogado Propio", getValue: (row) => row.procurador || "" },
  { id: "estado", label: "Estado", getValue: (row) => ESTADOS[row.estado]?.label || row.estado || "" },
  { id: "num_exp", label: "Núm. Exp", getValue: (row) => String(row.num_exp || "") },
  { id: "anio", label: "Año", getValue: (row) => String(row.anio || "") },
  { id: "ref_propia", label: "Ref. Propia", getValue: (row) => row.ref_propia || "" },
  { id: "ref_expediente", label: "Ref. Expediente", getValue: (row) => row.ref_expediente || "" },
  { id: "tipo_expediente", label: "Tipo de Expediente", getValue: (row) => TIPOS[row.tipo]?.label || row.tipo || "" },
  { id: "descripcion", label: "Descripción Expediente", getValue: (row) => row.descripcion || "" },
  { id: "cliente", label: "Cliente", getValue: (row) => row.cliente_nombre || "" },
  { id: "contrario", label: "Contrario", getValue: (row) => row.contrario || "" },
  { id: "juzgado", label: "Juzgado Principal", getValue: (row) => row.juzgado || "" },
  { id: "nig", label: "NIG", getValue: (row) => row.nig || "" },
  { id: "num_autos", label: "Núm. Autos", getValue: (row) => row.num_autos || "" },
  { id: "tipo_proc", label: "Tipo de Procedimiento", getValue: (row) => row.tipo_proc || "" },
  { id: "fecha_alta", label: "Fecha Alta", getValue: (row) => row.fecha_inicio ? fmtDate(row.fecha_inicio) : "" },
  { id: "fecha_cierre", label: "Fecha Cierre", getValue: (row) => row.fecha_cierre ? fmtDate(row.fecha_cierre) : "" },
  { id: "importe", label: "Importe", getValue: (row) => row.importe != null ? String(row.importe) : "" },
  { id: "cuantia_principal", label: "Imp. Cobros Vencidos Pdtes.", getValue: (row) => row.cuantia_principal != null ? String(row.cuantia_principal) : "" },
  { id: "intereses", label: "Intereses", getValue: (row) => row.intereses != null ? String(row.intereses) : "" },
  { id: "costas", label: "Costas", getValue: (row) => row.costas != null ? String(row.costas) : "" },
  { id: "usuario", label: "Usuario", getValue: (row) => row.created_by || "" },
  { id: "observaciones", label: "Descripción Última Act. Rzda.", getValue: (row) => row.observaciones || "" },
];

const CURRENT_EXPEDIENTE_LIST_EXPORT_FIELDS = [
  "anio",
  "num_exp",
  "ref_propia",
  "descripcion",
  "tipo_expediente",
  "cliente",
  "contrario",
  "abogado_propio",
  "juzgado",
  "tipo_proc",
  "num_autos",
  "nig",
  "estado",
] as const;

const DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE: ExportTemplate = {
  id: "default-excel",
  name: "Listado actual",
  format: "excel",
  builtIn: true,
  fields: [...CURRENT_EXPEDIENTE_LIST_EXPORT_FIELDS],
};

const EXPEDIENTE_LIST_COLUMNS = [
  { key: "anio", label: "Año", defaultVisible: true },
  { key: "num_exp", label: "Núm. Exp", defaultVisible: true },
  { key: "ref_propia", label: "Ref. Propia", defaultVisible: true },
  { key: "ref_expediente", label: "Ref. expediente", defaultVisible: false },
  { key: "descripcion", label: "Descripción Expediente", defaultVisible: true },
  { key: "tipo", label: "Tipo de Expediente", defaultVisible: true },
  { key: "cliente_nombre", label: "Cliente", defaultVisible: true },
  { key: "contrario", label: "Contrario", defaultVisible: true },
  { key: "procurador", label: "Procurador Propio", defaultVisible: true },
  { key: "juzgado", label: "Juzgado Principal", defaultVisible: true },
  { key: "tipo_proc", label: "Tipo Procedimiento", defaultVisible: true },
  { key: "num_autos", label: "Núm. Autos", defaultVisible: true },
  { key: "nig", label: "NIG", defaultVisible: true },
  { key: "estado", label: "Estado", defaultVisible: true },
  { key: "observaciones", label: "Observaciones", defaultVisible: false },
  { key: "fecha_inicio", label: "Fecha alta", defaultVisible: false },
  { key: "fecha_cierre", label: "Fecha cierre", defaultVisible: false },
  { key: "fecha_notificacion", label: "Fecha notificación", defaultVisible: false },
  { key: "importe", label: "Importe", defaultVisible: false },
  { key: "tipos_asunto", label: "Tipo de asunto", defaultVisible: false },
  { key: "cuantia_principal", label: "Cuantía principal", defaultVisible: false },
  { key: "intereses", label: "Intereses", defaultVisible: false },
  { key: "costas", label: "Costas", defaultVisible: false },
  { key: "cuantia_total", label: "Cuantía total", defaultVisible: false },
  { key: "indeterminado", label: "Indeterminado", defaultVisible: false },
  { key: "etapa", label: "Etapa", defaultVisible: false },
  { key: "persona_contacto", label: "Persona contacto", defaultVisible: false },
  { key: "contacto", label: "Contacto", defaultVisible: false },
  { key: "centro", label: "Centro", defaultVisible: false },
  // 15/12/2026: cifras de cada expediente (GET /api/expedientes/indicadores)
  { key: "abogado_propio", label: "Abogado responsable", defaultVisible: false },
  { key: "proximo_plazo", label: "Próximo plazo", defaultVisible: true },
  { key: "ultima_actividad", label: "Última actividad", defaultVisible: false },
  { key: "saldo", label: "Saldo", defaultVisible: false },
] as const;

// Columnas que la tabla dibuja una a una; el resto (las «extra» del selector de
// columnas) se dibujan con valorColumnaExtra. Antes esas extra se podían activar
// pero no salían en la tabla.
const COLUMNAS_FIJAS = new Set(["anio", "num_exp", "ref_propia", "descripcion", "tipo", "cliente_nombre", "contrario", "procurador", "juzgado", "tipo_proc", "num_autos", "nig", "estado"]);
const COLUMNAS_FECHA = new Set(["fecha_inicio", "fecha_cierre", "fecha_notificacion", "ultima_actividad"]);
const COLUMNAS_DINERO = new Set(["importe", "cuantia_principal", "intereses", "costas", "cuantia_total", "saldo"]);
const hoyMadrid = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" }).format(new Date());
const diasHasta = (ymd: string) => Math.round((Date.parse(ymd + "T12:00:00Z") - Date.parse(hoyMadrid() + "T12:00:00Z")) / 86_400_000);
const fechaCortaLista = (v: any) => {
  const s = String(v || "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").reverse().join("/") : "";
};
function valorColumnaExtra(key: string, e: any): React.ReactNode {
  const v = e[key];
  if (key === "proximo_plazo") {
    if (!v) return <span className="text-slate-200">—</span>;
    const d = diasHasta(String(v).slice(0, 10));
    const tono = d < 0 ? "bg-rose-600 text-white" : d <= 7 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600";
    return <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${tono}`}>{fechaCortaLista(v)}</span>;
  }
  if (v === null || v === undefined || v === "") return <span className="text-slate-200">—</span>;
  if (COLUMNAS_FECHA.has(key)) return <span className="whitespace-nowrap">{fechaCortaLista(v)}</span>;
  if (COLUMNAS_DINERO.has(key)) {
    const n = Number(v);
    if (!Number.isFinite(n)) return String(v);
    return <span className={`whitespace-nowrap tabular-nums ${key === "saldo" ? (n < 0 ? "font-bold text-rose-600" : "text-emerald-700") : ""}`}>{n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €</span>;
  }
  if (key === "indeterminado") return v === true || v === "true" ? t("Sí") : t("No");
  return <span title={String(v)} className="block max-w-[220px] truncate">{String(v)}</span>;
}

// Vistas rápidas de la lista (15/12/2026)
const VISTAS_RAPIDAS = [
  { k: "todos", l: "Todos" },
  { k: "mios", l: "Mis expedientes" },
  { k: "plazo_semana", l: "Con plazo esta semana" },
  { k: "vencidos", l: "Plazo vencido" },
  { k: "dormidos", l: "Sin movimiento en 60 días" },
  { k: "cobrar", l: "Pendiente de cobrar" },
] as const;
type VistaRapida = typeof VISTAS_RAPIDAS[number]["k"];
function cumpleVista(e: any, vista: VistaRapida, yo: string | null | undefined): boolean {
  switch (vista) {
    case "mios": return !!yo && e.abogado_user_id === yo;
    case "plazo_semana": { if (!e.proximo_plazo) return false; const d = diasHasta(String(e.proximo_plazo)); return d >= 0 && d <= 7; }
    case "vencidos": return !!e.proximo_plazo && diasHasta(String(e.proximo_plazo)) < 0;
    case "dormidos": return e.estado === "abierto" && Number(e.dias_sin_movimiento) >= 60;
    case "cobrar": return Number(e.sin_facturar) > 0.005 || Number(e.saldo) < -0.005;
    default: return true;
  }
}

type ExpedienteListColumnKey = typeof EXPEDIENTE_LIST_COLUMNS[number]["key"];

const DEFAULT_VISIBLE_EXPEDIENTE_COLUMNS: Record<ExpedienteListColumnKey, boolean> = EXPEDIENTE_LIST_COLUMNS.reduce((acc, column) => {
  acc[column.key] = column.defaultVisible;
  return acc;
}, {} as Record<ExpedienteListColumnKey, boolean>);

const EXPEDIENTE_ROW_COLOR_STYLES: Record<string, {
  row: string;
  rowSelected: string;
  year: string;
  yearSelected: string;
  number: string;
  numberSelected: string;
  descriptionSelected: string;
  card: string;
  cardSelected: string;
  cardNumber: string;
  cardNumberSelected: string;
  cardDescriptionSelected: string;
}> = {
  ninguno: {
    row: "hover:bg-slate-50/80",
    rowSelected: "bg-red-50 border-l-2 border-l-red-500",
    year: "text-slate-400",
    yearSelected: "text-red-400",
    number: "text-red-600",
    numberSelected: "text-red-700",
    descriptionSelected: "text-red-700",
    card: "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm",
    cardSelected: "border-red-300 bg-red-50 shadow-sm",
    cardNumber: "text-red-500",
    cardNumberSelected: "text-red-600",
    cardDescriptionSelected: "text-red-800",
  },
  azul: {
    row: "bg-sky-50 border-l-2 border-l-sky-400 hover:bg-sky-100/70",
    rowSelected: "bg-sky-100 border-l-2 border-l-sky-500",
    year: "text-sky-500",
    yearSelected: "text-sky-700",
    number: "text-sky-700",
    numberSelected: "text-sky-800",
    descriptionSelected: "text-sky-900",
    card: "border-sky-200 bg-sky-50/60 hover:border-sky-300 hover:shadow-sm",
    cardSelected: "border-sky-400 bg-sky-100 shadow-sm",
    cardNumber: "text-sky-600",
    cardNumberSelected: "text-sky-800",
    cardDescriptionSelected: "text-sky-950",
  },
  verde: {
    row: "bg-emerald-50 border-l-2 border-l-emerald-400 hover:bg-emerald-100/70",
    rowSelected: "bg-emerald-100 border-l-2 border-l-emerald-500",
    year: "text-emerald-500",
    yearSelected: "text-emerald-700",
    number: "text-emerald-700",
    numberSelected: "text-emerald-800",
    descriptionSelected: "text-emerald-900",
    card: "border-emerald-200 bg-emerald-50/60 hover:border-emerald-300 hover:shadow-sm",
    cardSelected: "border-emerald-400 bg-emerald-100 shadow-sm",
    cardNumber: "text-emerald-600",
    cardNumberSelected: "text-emerald-800",
    cardDescriptionSelected: "text-emerald-950",
  },
  amarillo: {
    row: "bg-amber-50 border-l-2 border-l-amber-400 hover:bg-amber-100/70",
    rowSelected: "bg-amber-100 border-l-2 border-l-amber-500",
    year: "text-amber-500",
    yearSelected: "text-amber-700",
    number: "text-amber-700",
    numberSelected: "text-amber-800",
    descriptionSelected: "text-amber-900",
    card: "border-amber-200 bg-amber-50/60 hover:border-amber-300 hover:shadow-sm",
    cardSelected: "border-amber-400 bg-amber-100 shadow-sm",
    cardNumber: "text-amber-600",
    cardNumberSelected: "text-amber-800",
    cardDescriptionSelected: "text-amber-950",
  },
  naranja: {
    row: "bg-orange-50 border-l-2 border-l-orange-400 hover:bg-orange-100/70",
    rowSelected: "bg-orange-100 border-l-2 border-l-orange-500",
    year: "text-orange-500",
    yearSelected: "text-orange-700",
    number: "text-orange-700",
    numberSelected: "text-orange-800",
    descriptionSelected: "text-orange-900",
    card: "border-orange-200 bg-orange-50/60 hover:border-orange-300 hover:shadow-sm",
    cardSelected: "border-orange-400 bg-orange-100 shadow-sm",
    cardNumber: "text-orange-600",
    cardNumberSelected: "text-orange-800",
    cardDescriptionSelected: "text-orange-950",
  },
  rojo: {
    row: "bg-rose-50 border-l-2 border-l-rose-400 hover:bg-rose-100/70",
    rowSelected: "bg-rose-100 border-l-2 border-l-rose-500",
    year: "text-rose-500",
    yearSelected: "text-rose-700",
    number: "text-rose-700",
    numberSelected: "text-rose-800",
    descriptionSelected: "text-rose-900",
    card: "border-rose-200 bg-rose-50/60 hover:border-rose-300 hover:shadow-sm",
    cardSelected: "border-rose-400 bg-rose-100 shadow-sm",
    cardNumber: "text-rose-600",
    cardNumberSelected: "text-rose-800",
    cardDescriptionSelected: "text-rose-950",
  },
  morado: {
    row: "bg-violet-50 border-l-2 border-l-violet-400 hover:bg-violet-100/70",
    rowSelected: "bg-violet-100 border-l-2 border-l-violet-500",
    year: "text-violet-500",
    yearSelected: "text-violet-700",
    number: "text-violet-700",
    numberSelected: "text-violet-800",
    descriptionSelected: "text-violet-900",
    card: "border-violet-200 bg-violet-50/60 hover:border-violet-300 hover:shadow-sm",
    cardSelected: "border-violet-400 bg-violet-100 shadow-sm",
    cardNumber: "text-violet-600",
    cardNumberSelected: "text-violet-800",
    cardDescriptionSelected: "text-violet-950",
  },
};

function getExportFieldLabel(fieldId: string) {
  return EXPEDIENTE_EXPORT_FIELDS.find((field) => field.id === fieldId)?.label || fieldId;
}

function loadStoredExpedienteExportTemplates(): ExportTemplate[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(EXPEDIENTE_EXPORT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && item.id && item.name && Array.isArray(item.fields));
  } catch {
    return [];
  }
}

function saveStoredExpedienteExportTemplates(templates: ExportTemplate[]) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(EXPEDIENTE_EXPORT_STORAGE_KEY, JSON.stringify(templates));
}

function downloadTextFile(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function toExcelColumnLabel(index: number) {
  let n = index + 1;
  let label = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    label = String.fromCharCode(65 + rem) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

function buildExcelLikeHtml(headers: string[], rows: string[][], title: string) {
  const columnLetters = headers.map((_, index) => `<th class="col-letter">${toExcelColumnLabel(index)}</th>`).join("");
  const headerCells = headers.map((header) => `<th>${escapeXml(header)}</th>`).join("");
  const bodyRows = rows.map((row, rowIndex) => `<tr><th class="row-number">${rowIndex + 1}</th>${row.map((cell) => `<td>${escapeXml(cell)}</td>`).join("")}</tr>`).join("");
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${escapeXml(title)}</title>
    <style>
      body { font-family: Calibri, Arial, sans-serif; background: #f3f6fb; margin: 0; padding: 18px; }
      .sheet { background: #ffffff; border: 1px solid #cfd8e3; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.08); overflow: hidden; }
      table { border-collapse: collapse; width: 100%; table-layout: fixed; }
      th, td { border: 1px solid #d9e1ea; padding: 6px 8px; font-size: 11px; color: #111827; vertical-align: top; word-wrap: break-word; line-height: 1.35; }
      .corner, .col-letter, .row-number { background: #eef2f6; color: #5b6878; font-weight: 700; text-align: center; }
      .corner, .row-number { width: 44px; }
      .col-letter { padding: 5px 0; }
      thead .header-title { background: #dbe5f1; font-weight: 700; text-align: center; color: #233247; }
      tbody tr:nth-child(even) td { background: #fbfcfe; }
    </style>
  </head>
  <body>
    <div class="sheet">
      <table>
        <thead>
          <tr><th class="corner"></th>${columnLetters}</tr>
          <tr><th class="row-number">1</th>${headerCells.replace(/<th>/g, '<th class="header-title">')}</tr>
        </thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
  </body>
</html>`;
}

function exportFormatMeta(format: ExportFormat) {
  switch (format) {
    case "xml":
      return {
        label: "XML",
        icon: FileCode2,
        description: "Estructurado para integraciones y otros sistemas.",
        iconColor: "text-amber-500",
        labelColor: "text-amber-700",
        activeBorder: "border-amber-300",
        activeBg: "bg-[#fffdf5]",
        inactiveBorder: "border-amber-100",
        inactiveBg: "bg-[#fffdf5]",
      };
    case "word":
      return {
        label: "Word",
        icon: FileText,
        description: "Documento editable con apariencia de tabla.",
        iconColor: "text-blue-500",
        labelColor: "text-blue-700",
        activeBorder: "border-blue-300",
        activeBg: "bg-[#f5f9ff]",
        inactiveBorder: "border-blue-100",
        inactiveBg: "bg-[#f5f9ff]",
      };
    default:
      return {
        label: "Excel",
        icon: FileSpreadsheet,
        description: "Listado tipo hoja de cálculo con la plantilla por defecto.",
        iconColor: "text-green-600",
        labelColor: "text-green-700",
        activeBorder: "border-green-300",
        activeBg: "bg-[#f4fcf5]",
        inactiveBorder: "border-green-100",
        inactiveBg: "bg-[#f4fcf5]",
      };
  }
}

// ── Botón de toolbar ──────────────────────────────────────────
function ToolBtn({
  icon: Icon, label, onClick, disabled = false, primary = false, danger = false,
}: {
  icon: any; label: string; onClick?: () => void;
  disabled?: boolean; primary?: boolean; danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`
        flex items-center gap-1.5 whitespace-nowrap px-2.5 py-1.5 rounded-lg text-[11px] font-semibold
        transition-all active:scale-[0.98] shadow-sm
        ${disabled
          ? "text-slate-300 cursor-not-allowed bg-white border border-slate-100"
          : primary
            ? "bg-red-600 text-white hover:bg-red-700 border border-red-600 shadow-red-100"
            : danger
              ? "text-red-600 bg-white hover:bg-red-50 border border-red-200"
              : "text-slate-600 bg-white hover:bg-slate-50 border border-slate-200"
        }
      `}
    >
      <Icon size={13} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function DropdownToolBtn({
  icon: Icon,
  label,
  disabled = false,
  items,
}: {
  icon: any;
  label: string;
  disabled?: boolean;
  items: {
    label: string;
    icon?: any;
    onClick?: () => void;
    divider?: boolean;
    children?: { label: string; icon?: any; onClick: () => void }[];
  }[];
}) {
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const openMenu = () => {
    if (disabled || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    setMenuPos({ top: r.bottom + 4, left: r.left });
    setOpen(v => !v);
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        menuRef.current && !menuRef.current.contains(e.target as Node)
      ) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const menu = (
    <div
      ref={menuRef}
      style={{ position: "fixed", top: menuPos.top, left: menuPos.left, zIndex: 9999 }}
      className="min-w-[220px] max-w-[280px] rounded-xl border border-slate-200 bg-white py-1 shadow-xl"
    >
      {items.map((item, index) =>
        item.divider ? (
          <div key={`divider-${index}`} className="my-1 h-px bg-slate-100" />
        ) : item.children?.length ? (
          <div key={`${item.label}-${index}`} className="group relative">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <span className="flex items-center gap-2.5">
                {item.icon && <item.icon size={13} className="shrink-0 text-slate-400" />}
                {item.label}
              </span>
              <ChevronRight size={11} className="text-slate-300" />
            </button>
            <div className="invisible absolute left-full top-0 ml-1 min-w-[180px] rounded-xl border border-slate-200 bg-white py-1 opacity-0 shadow-xl transition-all group-hover:visible group-hover:opacity-100">
              {item.children.map((child, childIndex) => (
                <button
                  key={`${child.label}-${childIndex}`}
                  type="button"
                  onClick={() => { child.onClick(); setOpen(false); }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
                >
                  {child.icon && <child.icon size={13} className="shrink-0 text-slate-400" />}
                  {child.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <button
            key={`${item.label}-${index}`}
            type="button"
            onClick={() => { item.onClick?.(); setOpen(false); }}
            className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
          >
            {item.icon && <item.icon size={13} className="shrink-0 text-slate-400" />}
            {item.label}
          </button>
        )
      )}
    </div>
  );

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={openMenu}
        disabled={disabled}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors border shadow-sm active:scale-[0.98]
          ${open && !disabled ? "bg-red-50 border-red-300 text-red-700" : ""}
          ${disabled ? "text-slate-300 cursor-not-allowed border-slate-100 bg-white" : !open ? "text-slate-600 bg-white hover:bg-slate-100 border-slate-200" : ""}
        `}
      >
        <Icon size={13} />
        <span className="hidden sm:inline whitespace-nowrap">{label}</span>
        <ChevronDown size={10} />
      </button>
      {open && typeof document !== "undefined" && createPortal(menu, document.body)}
    </div>
  );
}

// ── Cabecera columna ordenable ─────────────────────────────────
function AltaOption({
  icon: Icon,
  title,
  description,
  iconClassName,
  onClick,
}: {
  icon: any;
  title: string;
  description: string;
  iconClassName: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-slate-50"
    >
      <div className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${iconClassName}`}>
        <Icon size={15} />
      </div>
      <div>
        <p className="text-[15px] font-semibold text-slate-800">{title}</p>
        <p className="mt-0.5 text-sm leading-6 text-slate-500">{description}</p>
      </div>
    </button>
  );
}

function PrettyAssignSelect({
  label,
  placeholder,
  value,
  options,
  emptyMessage,
  searchablePlaceholder,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  options: { value: string; label: string; meta?: string }[];
  emptyMessage: string;
  searchablePlaceholder: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setOpen(false);
        setSearch("");
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const selectedOption = options.find((option) => option.value === value);
  const filteredOptions = options.filter((option) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return (
      option.label.toLowerCase().includes(query)
      || option.value.toLowerCase().includes(query)
      || (option.meta || "").toLowerCase().includes(query)
    );
  });

  return (
    <div className="relative" ref={ref}>
      <span className="mb-2 block text-[15px] font-semibold text-slate-900">{label}</span>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`flex h-11 w-full items-center justify-between rounded-2xl border bg-white px-4 text-left text-[15px] shadow-sm outline-none transition-all ${
          open
            ? "border-[#ab0433]/35 ring-4 ring-[#ab0433]/10"
            : "border-slate-200 hover:border-slate-300"
        }`}
      >
        <span className={selectedOption ? "text-slate-700" : "text-slate-400"}>
          {selectedOption?.label || placeholder}
        </span>
        <ChevronDown size={16} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_20px_50px_-24px_rgba(15,23,42,0.22)]">
          <div className="border-b border-slate-100 p-3">
            <div className="relative">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={searchablePlaceholder}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-700 outline-none transition-all focus:border-[#ab0433]/35 focus:bg-white focus:ring-4 focus:ring-[#ab0433]/10"
                autoFocus
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto py-2">
            {!filteredOptions.length ? (
              <div className="px-4 py-6 text-center text-sm text-slate-400">{emptyMessage}</div>
            ) : (
              filteredOptions.map((option) => {
                const isSelected = value === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                      setSearch("");
                    }}
                    className={`mx-2 flex w-[calc(100%-16px)] items-center justify-between rounded-xl px-3 py-3 text-left transition-colors ${
                      isSelected ? "bg-amber-100/80" : "hover:bg-slate-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className={`truncate text-sm font-semibold ${isSelected ? "text-slate-900" : "text-slate-700"}`}>
                        {option.label}
                      </p>
                      {option.meta && (
                        <p className="mt-0.5 truncate text-xs text-slate-400">{option.meta}</p>
                      )}
                    </div>
                    {isSelected ? <Check size={16} className="ml-3 shrink-0 text-slate-700" /> : <span className="ml-3 w-4 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function downloadCsvTemplate(type: "basica" | "completa") {
  const SEP = ";";
  const BOM = "﻿";

  type TemplateRow = { header: string; s1: string; s2: string; s3: string };

  const fields: TemplateRow[] = [
    { header: "Referencia",              s1: "2026/001",                      s2: "2026/002",               s3: "2026/003" },
    { header: "Número de procedimiento", s1: "123/2026",                      s2: "456/2026",               s3: "789/2026" },
    { header: "Tipo de juzgado",         s1: "Juzgado de Primera Instancia",  s2: "Juzgado de lo Social",   s3: "Audiencia Provincial" },
    { header: "Nº Juzgado",             s1: "1",                             s2: "3",                      s3: "2" },
    { header: "Población",              s1: "Madrid",                        s2: "Barcelona",              s3: "Valencia" },
    { header: "Tipo de procedimiento",  s1: "Procedimiento Ordinario",       s2: "Verbal",                 s3: "Monitorio" },
    { header: "Cliente",                s1: "Juan García López",             s2: "Empresa S.L.",           s3: "María Fernández" },
    { header: "Parte contraria",        s1: "Pedro Martínez",                s2: "Otra Empresa S.A.",      s3: "Carlos Ruiz" },
    { header: "Fecha de alta",          s1: "01/01/2026",                    s2: "15/02/2026",             s3: "10/03/2026" },
  ];

  const extraFields: TemplateRow[] = [
    { header: "Año",            s1: "2026",                               s2: "2026",                         s3: "2026" },
    { header: "Descripción",    s1: "Reclamación de cantidad por impago", s2: "Despido improcedente",         s3: "Reclamación de herencia" },
    { header: "Juzgado completo", s1: "",                                 s2: "",                             s3: "" },
    { header: "Procurador",     s1: "Ana Sánchez Pérez",                  s2: "",                             s3: "Luis Torres" },
    { header: "NIG",            s1: "28079-41-1-2026-0001234",            s2: "",                             s3: "" },
    { header: "Estado",         s1: "abierto",                            s2: "abierto",                      s3: "abierto" },
    { header: "Observaciones",  s1: "Asunto urgente",                     s2: "",                             s3: "Pendiente documentación" },
  ];

  const all = type === "basica" ? fields : [...fields, ...extraFields];
  const header = all.map(f => f.header).join(SEP);
  const row1   = all.map(f => f.s1).join(SEP);
  const row2   = all.map(f => f.s2).join(SEP);
  const row3   = all.map(f => f.s3).join(SEP);

  const csv = BOM + [header, row1, row2, row3].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `plantilla_expedientes_${type}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function CsvImportView({
  fileName,
  onBack,
  onOpenHistory,
  onOpenSettings,
  onSelectFile,
  onFileChange,
  inputRef,
  clientes,
  onSaveNew,
  savingNew,
  onClienteCreated,
}: {
  fileName: string | null;
  onBack: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onSelectFile: () => void;
  onFileChange: (file?: File | null) => void;
  inputRef: React.RefObject<HTMLInputElement>;
  clientes: any[];
  onSaveNew: (form: typeof EXP_EMPTY) => Promise<void>;
  savingNew: boolean;
  onClienteCreated: (cliente: any) => void;
}) {
  const [showNewModal, setShowNewModal] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden animate-page-in">
      <input
        ref={inputRef}
        type="file"
        accept={ACEPTA_HOJAS}
        className="hidden"
        onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
      />

      {/* Module header */}
      <div className="px-6 sm:px-8 py-5 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-lg bg-red-50 text-red-600 flex items-center justify-center border border-red-100 flex-shrink-0">
            <FileSpreadsheet size={22} />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-800 leading-none tracking-tight mb-1">{t("Importar expedientes")}</h1>
            <p className="text-xs font-medium text-slate-500">{t("Carga masiva desde Excel o CSV (Paso 1 de 3)")}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={onOpenHistory}
            className="px-4 py-2.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-all shadow-sm flex items-center gap-2"
          >
            <History size={13} className="text-slate-400" />{" "}{t("Historial")}</button>
          <button
            onClick={onBack}
            className="px-4 py-2.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-all shadow-sm flex items-center gap-2"
          >
            <ArrowLeft size={13} />{" "}{t("Volver")}</button>
        </div>
      </div>

      {/* Stepper */}
      <div className="bg-white border-b border-slate-200 py-4 flex-shrink-0 shadow-sm">
        <div className="flex items-center justify-between relative max-w-3xl mx-auto px-10">
          <div className="absolute left-10 right-10 top-1/2 -translate-y-1/2 h-0.5 bg-slate-100 z-0" />
          <ImportStep step={1} label={t("Subir archivo")} active first />
          <ImportStep step={2} label={t("Configurar columnas")} />
          <ImportStep step={3} label={t("Revisar e Importar")} last />
        </div>
      </div>

      {/* Scrollable content */}
      <div className="modules-scrollbar flex-1 min-h-0 overflow-auto p-4 sm:p-6 lg:p-8">
        <div className="max-w-[1500px] mx-auto w-full flex flex-col xl:flex-row gap-6 items-stretch">

          {/* LEFT: Dropzone card */}
          <div className="flex-1 flex flex-col bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden min-h-[400px] animate-card-in-1">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2 bg-slate-50/80">
              <Upload size={14} className="text-slate-400" />
              <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">{t("Cargar Archivo de Datos")}</h3>
            </div>
            <div className="flex-1 p-6 flex items-center justify-center">
              <div
                onClick={onSelectFile}
                onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragEnter={(e) => { e.preventDefault(); setIsDragging(true); }}
                onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragging(false); }}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files[0];
                  if (file) onFileChange(file);
                }}
                className={`relative flex flex-col items-center justify-center w-full h-full min-h-[300px] border-2 border-dashed rounded-lg cursor-pointer transition-colors group ${
                  isDragging
                    ? "border-red-400 bg-red-50/50"
                    : fileName
                    ? "border-emerald-300 bg-emerald-50/20"
                    : "border-slate-300 bg-slate-50 hover:border-red-300 hover:bg-red-50/40"
                }`}
              >
                <div className={`w-20 h-20 mb-6 rounded-full bg-white shadow-sm flex items-center justify-center border border-slate-100 transition-all group-hover:scale-110 ${
                  fileName ? "text-emerald-500" : "text-red-500 group-hover:text-red-600"
                }`}>
                  <FileSpreadsheet size={32} />
                </div>
                <h3 className="mb-2 text-xl font-bold text-slate-800 text-center">
                  {fileName ? fileName : t("Selecciona o arrastra aquí tu Excel o CSV")}
                </h3>
                <p className="text-sm text-slate-500 text-center max-w-md">{t("El archivo no debe superar los 10MB. Asegúrate de haber rellenado los datos utilizando alguna de nuestras plantillas.")}</p>
                {!fileName && (
                  <div className="mt-8 px-6 py-2 bg-white border border-slate-200 rounded-md text-sm font-semibold text-slate-700 shadow-sm group-hover:border-red-300 group-hover:text-red-600 transition-colors">{t("Explorar archivos")}</div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: Templates + Format */}
          <div className="w-full xl:w-[450px] flex flex-col gap-6 flex-shrink-0">

            {/* Plantillas */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden animate-card-in-2">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2 bg-slate-50/80">
                <FileSpreadsheet size={14} className="text-emerald-600" />
                <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">{t("Plantillas para Excel")}</h3>
              </div>
              <div className="p-6 flex flex-col gap-4">
                <p className="text-xs text-slate-500">{t("Descarga, rellena en Excel y sube el archivo en el panel izquierdo. Borra las filas de ejemplo antes de importar.")}</p>
                <button
                  onClick={() => downloadCsvTemplate("basica")}
                  className="group flex items-start gap-4 p-4 rounded-lg border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/30 transition-all shadow-sm text-left"
                >
                  <div className="w-10 h-10 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0 group-hover:bg-emerald-200 transition-colors">
                    <Download size={16} />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-800 group-hover:text-emerald-700 transition-colors">{t("Plantilla básica")}</span>
                    <span className="text-[11px] text-slate-500 mt-1 leading-relaxed">{t("Campos esenciales: ref., juzgado, procedimiento, cliente, contrario.")}</span>
                  </div>
                </button>
                <button
                  onClick={() => downloadCsvTemplate("completa")}
                  className="group flex items-start gap-4 p-4 rounded-lg border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/30 transition-all shadow-sm text-left"
                >
                  <div className="w-10 h-10 rounded-md bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0 group-hover:bg-emerald-200 transition-colors">
                    <Download size={16} />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-800 group-hover:text-emerald-700 transition-colors">{t("Plantilla completa")}</span>
                    <span className="text-[11px] text-slate-500 mt-1 leading-relaxed">{t("Todos los campos disponibles del expediente listos para importar.")}</span>
                  </div>
                </button>
              </div>
            </div>

            {/* Formato Esperado */}
            <div className="bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden flex-1 animate-card-in-3">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2 bg-slate-50/80">
                <ListChecks size={14} className="text-slate-400" />
                <h3 className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">{t("Formato Esperado")}</h3>
              </div>
              <div className="p-6 flex flex-col gap-4">
                <p className="text-xs text-slate-600 leading-relaxed">{t("El separador de columnas puede ser coma")}{" "}
                  <code className="bg-slate-100 border border-slate-200 px-1 rounded text-slate-800 font-bold">,</code>{" "}{t("o punto y coma")}{" "}
                  <code className="bg-slate-100 border border-slate-200 px-1 rounded text-slate-800 font-bold">;</code>.
                </p>
                <ul className="flex flex-col gap-3 text-xs text-slate-600">
                  <li className="flex items-center gap-2.5"><Check size={10} className="text-emerald-500 shrink-0" /> <strong>{t("Referencia")}</strong>{" "}{t("(ID interno)")}</li>
                  <li className="flex items-center gap-2.5"><Check size={10} className="text-emerald-500 shrink-0" />{" "}{t("Número de procedimiento")}</li>
                  <li className="flex items-center gap-2.5"><Check size={10} className="text-emerald-500 shrink-0" />{" "}{t("Tipo y Número de juzgado")}</li>
                  <li className="flex items-center gap-2.5"><Check size={10} className="text-emerald-500 shrink-0" />{" "}{t("Población / Municipio")}</li>
                </ul>
                <div className="mt-2 p-3 bg-blue-50 border border-blue-100 rounded-md flex items-start gap-2.5">
                  <AlertCircle size={12} className="text-blue-500 mt-0.5 shrink-0" />
                  <p className="text-[11px] text-blue-700 leading-snug">{t("Podrás revisar y vincular las columnas manualmente en el")}{" "}<strong>{t("Paso 2")}</strong>.</p>
                </div>
              </div>
            </div>

          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="bg-white border-t border-slate-200 px-6 sm:px-10 py-4 flex items-center justify-between flex-shrink-0 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.02)]">
        <button
          onClick={onBack}
          className="px-5 py-2.5 text-sm font-semibold text-slate-400 bg-slate-50 border border-slate-200 rounded-md hover:bg-slate-100 transition-colors"
        >{t("Cancelar")}</button>
        <button
          disabled={!fileName}
          onClick={onSelectFile}
          className="px-6 py-2.5 text-sm font-bold text-white bg-slate-800 hover:bg-black rounded-md shadow-sm transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
        >{t("Siguiente paso: Configurar")}{" "}<ArrowRight size={13} />
        </button>
      </div>

      {showNewModal && (
        <ExpedienteModal
          initial={EXP_EMPTY}
          clientes={clientes}
          onSave={async (form) => { await onSaveNew(form); setShowNewModal(false); }}
          onClose={() => setShowNewModal(false)}
          saving={savingNew}
          onClienteCreated={onClienteCreated}
        />
      )}
    </div>
  );
}

function CsvImportHistoryView({
  rows,
  loading,
  error,
  onBack,
  onReload,
}: {
  rows: ImportBatch[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onReload: () => void;
}) {
  const PAGE_SIZE = 15;
  const [page, setPage] = useState(1);
  const tableRef = useRef<HTMLDivElement>(null);
  const goToPage = (p: number) => { setPage(p); tableRef.current?.scrollTo({ top: 0, behavior: "smooth" }); };
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const from = rows.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const to = Math.min(page * PAGE_SIZE, rows.length);

  const statusBadge = (row: ImportBatch) => {
    const hasErrors = row.error_count > 0;
    if (hasErrors && row.completed_count > 0) return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
        <div className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />{" "}{t("Parcial")}</span>
    );
    if (hasErrors) return (
      <span className="peligro inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
        <div className="peligro w-1.5 h-1.5 rounded-full bg-red-500" />{" "}{t("Con errores")}</span>
    );
    if (row.status === "processing" || row.status === "reviewing" || row.status === "configuring") return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-100">
        <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" /> {importStatusMeta(row.status).label}
      </span>
    );
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-100">
        <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />{" "}{t("Completada")}</span>
    );
  };

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden animate-page-in">

      {/* Header */}
      <div className="px-6 lg:px-8 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 flex-shrink-0 border-b border-slate-200 animate-card-in">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-800 leading-tight">{t("Historial de importaciones")}</h1>
          <p className="text-sm text-slate-500 mt-1">{t("Historial de todas las importaciones de expedientes realizadas")}</p>
        </div>
        <button
          onClick={onBack}
          className="w-max px-5 py-2.5 text-sm font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 hover:text-slate-900 transition-all shadow-sm flex items-center gap-2"
        >
          <ArrowLeft size={14} />{" "}{t("Volver")}</button>
      </div>

      {/* Toolbar */}
      <div className="px-6 lg:px-8 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/80 flex-shrink-0 animate-card-in-1">
        <h3 className="text-sm font-bold text-slate-800">{t("Importaciones recientes")}</h3>
        <button
          onClick={onReload}
          className="px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-all shadow-sm flex items-center gap-2"
        >
          <RefreshCw size={13} className="text-slate-400" />{" "}{t("Actualizar")}</button>
      </div>

      {error && (
        <div className="peligro px-6 lg:px-8 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700 flex-shrink-0">
          {error}
        </div>
      )}

      {/* Table */}
      <div ref={tableRef} className="modules-scrollbar flex-1 min-h-0 overflow-auto animate-card-in-2">
        <table className="w-full min-w-[1000px] text-left border-collapse">
          <thead className="sticky top-0 bg-white border-b border-slate-200 z-10 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
            <tr>
              <th className="pl-6 lg:pl-8 pr-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Fecha")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("ID")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Estado")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Total")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Completados")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Errores")}</th>
              <th className="px-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Pendientes")}</th>
              <th className="pr-6 lg:pr-8 pl-6 py-4 text-xs font-bold text-slate-500 uppercase tracking-wider">{t("Acciones")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-6 py-20 text-center text-slate-400">
                  <div className="flex items-center justify-center gap-3">
                    <Loader2 size={18} className="animate-spin" />
                    <span>{t("Cargando importaciones...")}</span>
                  </div>
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-6 py-20 text-center text-slate-400">{t("No hay importaciones registradas")}</td>
              </tr>
            ) : (
              pageRows.map((row) => {
                const hasErrors = row.error_count > 0;
                return (
                  <tr key={row.id} className={`group transition-colors ${
                    hasErrors ? "bg-rose-50/30 hover:bg-rose-50/50" : "hover:bg-slate-50/80"
                  }`}>
                    <td className="pl-6 lg:pl-8 pr-6 py-4 whitespace-nowrap text-[13px] text-slate-700 font-medium">
                      {fmtDateTime(row.created_at)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-[13px] text-slate-500 font-mono">
                      {row.id.slice(0, 8)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {statusBadge(row)}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-[13px] text-slate-600 font-semibold">
                      {row.total_count}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-[13px] text-emerald-600 font-semibold">
                      {row.completed_count}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      {row.error_count > 0 ? (
                        <span className="peligro text-[13px] text-red-600 font-bold flex items-center gap-1.5">
                          {row.error_count} <AlertCircle size={11} />
                        </span>
                      ) : (
                        <span className="text-[13px] text-slate-400 font-medium">0</span>
                      )}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-[13px] text-slate-400 font-medium">
                      {row.pending_count}
                    </td>
                    <td className="pr-6 lg:pr-8 pl-6 py-4 whitespace-nowrap">
                      <button
                        className="flex items-center gap-2 text-[13px] font-medium text-slate-500 hover:text-red-600 transition-colors"
                        title={row.notes || row.file_name}
                      >
                        <Eye size={13} /> {row.file_name}
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="px-6 lg:px-8 py-4 border-t border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-4 flex-shrink-0 animate-card-in-3">
        <span className="text-sm text-slate-500">{t("Mostrando")}{" "}<span className="font-bold text-slate-700">{from}</span> a{" "}
          <span className="font-bold text-slate-700">{to}</span>{" "}{t("de")}{" "}
          <span className="font-bold text-slate-700">{rows.length}</span>{" "}{t("resultados")}</span>
        <div className="flex items-center gap-1 sm:mr-16">
          <button
            onClick={() => goToPage(Math.max(1, page - 1))}
            disabled={page === 1}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-slate-200 text-slate-500 bg-white shadow-sm hover:bg-slate-50 transition-colors disabled:text-slate-300 disabled:cursor-not-allowed"
          >
            <ChevronLeft size={13} />
          </button>
          {Array.from({ length: totalPages }, (_, i) => i + 1)
            .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 1)
            .reduce<(number | "…")[]>((acc, p, idx, arr) => {
              if (idx > 0 && p - (arr[idx - 1] as number) > 1) acc.push("…");
              acc.push(p);
              return acc;
            }, [])
            .map((p, i) =>
              p === "…" ? (
                <span key={`ellipsis-${i}`} className="w-8 h-8 flex items-center justify-center text-slate-400 text-xs">…</span>
              ) : (
                <button
                  key={p}
                  onClick={() => goToPage(p as number)}
                  className={`w-8 h-8 flex items-center justify-center rounded-md border font-bold text-xs shadow-sm transition-colors ${
                    p === page
                      ? "border-red-600 bg-red-600 text-white shadow-red-500/20"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {p}
                </button>
              )
            )}
          <button
            onClick={() => goToPage(Math.min(totalPages, page + 1))}
            disabled={page === totalPages}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-slate-200 text-slate-500 bg-white shadow-sm hover:bg-slate-50 transition-colors disabled:text-slate-300 disabled:cursor-not-allowed"
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>

    </div>
  );
}

function CsvFieldRow({
  field,
  options,
  invalid = false,
  onChange,
}: {
  field: CsvFieldMapping;
  options: string[];
  invalid?: boolean;
  onChange: (id: string, value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });

  const isMapped = field.selected !== CSV_UNASSIGNED;

  const [openUpward, setOpenUpward] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      const MENU_MAX_H = 248; // max-h-60 = 240px + 8px padding
      const spaceBelow = window.innerHeight - r.bottom;
      const goUp = spaceBelow < MENU_MAX_H && r.top > MENU_MAX_H;
      setOpenUpward(goUp);
      setPos({ top: goUp ? r.top - 4 : r.bottom + 4, left: r.left, width: r.width });
    }
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !btnRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  return (
    <div className="grid grid-cols-12 gap-6 items-center py-3.5 border-b border-slate-100 last:border-0 px-4 hover:bg-slate-50/50 transition-colors">
      <div className="col-span-5 flex flex-col">
        <span className="text-sm font-semibold text-slate-800">
          {field.label}
          {field.required && <span className="text-red-500 ml-0.5"> *</span>}
        </span>
        {field.help && <span className="text-xs text-slate-500 mt-0.5">{field.help}</span>}
      </div>
      <div className="col-span-4">
        <button
          ref={btnRef}
          type="button"
          onClick={() => setOpen(v => !v)}
          className={`w-full flex items-center justify-between pl-3.5 pr-3 py-2 rounded-lg text-sm transition-all text-left ${
            isMapped
              ? "bg-emerald-50 border border-emerald-300 text-emerald-800 font-semibold hover:border-emerald-400"
              : invalid
              ? "bg-white border border-amber-300 text-slate-700 hover:border-amber-400"
              : "bg-white border border-slate-300 text-slate-600 hover:border-slate-400"
          } ${open ? "ring-2 ring-slate-900/10" : ""}`}
        >
          <span className="truncate">{field.selected}</span>
          <ChevronDown size={13} className={`ml-2 flex-shrink-0 text-slate-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
        </button>

        {open && createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              left: pos.left,
              width: pos.width,
              zIndex: 9999,
              ...(openUpward
                ? { bottom: window.innerHeight - pos.top }
                : { top: pos.top }),
            }}
            className="bg-white rounded-xl border border-slate-200 shadow-[0_8px_32px_rgba(15,23,42,0.14)] overflow-hidden py-1"
          >
            <div className="max-h-60 overflow-y-auto">
              {options.map((opt) => {
                const isSelected = field.selected === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => { onChange(field.id, opt); setOpen(false); }}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm text-left transition-colors ${
                      isSelected
                        ? "bg-slate-900 text-white"
                        : "text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className="truncate">{opt}</span>
                    {isSelected && <Check size={13} className="flex-shrink-0 opacity-90" />}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body
        )}
      </div>
      <div className="col-span-3 text-right">
        {field.sample && field.sample !== "Sin detectar" ? (
          <span className="text-xs font-mono text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-1 rounded">
            {field.sample}
          </span>
        ) : (
          <span className="text-xs font-mono text-slate-400 italic">{t("Sin detectar")}</span>
        )}
      </div>
    </div>
  );
}

function CsvImportConfigureView({
  fileName,
  csvHeaders,
  mappings,
  onBack,
  onContinue,
  onOpenHistory,
  onOpenSettings,
  onSelectFile,
  onChangeMapping,
  onFileChange,
  inputRef,
}: {
  fileName: string | null;
  csvHeaders: string[];
  mappings: CsvFieldMapping[];
  onBack: () => void;
  onContinue: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
  onSelectFile: () => void;
  onChangeMapping: (id: string, value: string) => void;
  onFileChange: (file?: File | null) => void;
  inputRef: React.RefObject<HTMLInputElement>;
}) {
  const [showAllOptional, setShowAllOptional] = useState(false);
  const OPTIONAL_PREVIEW = 4;

  const requiredFields = mappings.filter((item) => item.required);
  const optionalFields = mappings.filter((item) => !item.required);
  const assignedRequired = requiredFields.filter((item) => item.selected !== CSV_UNASSIGNED).length;
  const assignedOptional = optionalFields.filter((item) => item.selected !== CSV_UNASSIGNED).length;
  const canContinue = assignedRequired === requiredFields.length;
  const mappingOptions = [CSV_UNASSIGNED, ...csvHeaders];

  const visibleOptional = showAllOptional ? optionalFields : optionalFields.slice(0, OPTIONAL_PREVIEW);
  const hiddenOptionalCount = optionalFields.length - OPTIONAL_PREVIEW;

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden animate-page-in">
      <input
        ref={inputRef}
        type="file"
        accept={ACEPTA_HOJAS}
        className="hidden"
        onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
      />

      {/* Header */}
      <div className="flex-shrink-0 px-6 lg:px-8 py-5 border-b border-slate-200 bg-white animate-card-in">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-red-600 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
              <FileSpreadsheet size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">{t("Importar expedientes")}</h1>
              <p className="text-sm text-slate-500">{t("Configuración y mapeo de las columnas del archivo subido")}</p>
            </div>
          </div>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 flex-shrink-0"
          >
            <ChevronLeft size={16} />{t("Volver a inicio")}</button>
        </div>
      </div>

      {/* Stepper */}
      <div className="flex-shrink-0 bg-white border-b border-slate-200 py-4 shadow-sm animate-card-in-1">
        <div className="flex items-center justify-between relative max-w-3xl mx-auto px-10">
          <div className="absolute left-10 right-10 top-1/2 -translate-y-1/2 h-0.5 bg-slate-100 z-0" />
          <ImportStep step={1} label={t("Subir archivo")} completed first />
          <ImportStep step={2} label={t("Configurar columnas")} active />
          <ImportStep step={3} label={t("Revisar e Importar")} last />
        </div>
      </div>

      {/* File banner */}
      <div className="flex-shrink-0 bg-slate-50 border-b border-slate-200 px-6 lg:px-8 py-3 animate-card-in-2">
        <div className="flex items-center justify-between gap-4 max-w-[1200px] mx-auto">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 bg-white border border-slate-200 rounded-lg flex items-center justify-center shadow-sm">
              <FileSpreadsheet size={15} className="text-slate-500" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-800">{fileName || t("Sin archivo")}</p>
              <p className="text-xs text-slate-500">{t("Archivo seleccionado")}</p>
            </div>
          </div>
          <button
            onClick={onSelectFile}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-white"
          >
            <RefreshCw size={13} />{t("Cambiar archivo")}</button>
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-[1200px] mx-auto px-6 lg:px-8 py-8 flex flex-col gap-10">

          {/* Intro */}
          <div className="animate-card-in">
            <h2 className="text-xl font-bold text-slate-900">{t("Conecta las columnas de tu archivo")}</h2>
            <p className="mt-2 text-sm text-slate-500 max-w-2xl">{t("Indica qué columna de tu archivo corresponde a cada campo del sistema. Los campos obligatorios deben estar asignados para poder continuar. Hemos detectado automáticamente las columnas que mejor coinciden.")}</p>
          </div>

          {/* Required fields */}
          <div className="animate-card-in-1">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-1.5">
                <h3 className="text-base font-bold text-slate-900">{t("Campos obligatorios")}</h3>
                <span className="text-red-500 font-bold">*</span>
              </div>
              <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                assignedRequired === requiredFields.length
                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                  : "bg-amber-50 text-amber-700 border border-amber-200"
              }`}>
                {assignedRequired}{" "}{t("de")}{" "}{requiredFields.length}{" "}{t("asignados")}</span>
            </div>
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="grid grid-cols-12 gap-6 py-3 border-b border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <div className="col-span-5">{t("Campo en Vantia")}</div>
                <div className="col-span-4">{t("Columna en tu archivo")}</div>
                <div className="col-span-3 text-right">{t("Ejemplo de tus datos")}</div>
              </div>
              {requiredFields.map((field) => (
                <CsvFieldRow
                  key={field.id}
                  field={field}
                  options={mappingOptions}
                  invalid={field.selected === CSV_UNASSIGNED}
                  onChange={onChangeMapping}
                />
              ))}
            </div>
          </div>

          {/* Optional fields */}
          <div className="animate-card-in-2">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900">{t("Campos opcionales")}</h3>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                {assignedOptional}{" "}{t("de")}{" "}{optionalFields.length}{" "}{t("asignados")}</span>
            </div>
            <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
              <div className="grid grid-cols-12 gap-6 py-3 border-b border-slate-200 bg-slate-50 px-4 text-xs font-bold text-slate-500 uppercase tracking-wider">
                <div className="col-span-5">{t("Campo en Vantia")}</div>
                <div className="col-span-4">{t("Columna en tu archivo")}</div>
                <div className="col-span-3 text-right">{t("Ejemplo de tus datos")}</div>
              </div>
              {visibleOptional.map((field) => (
                <CsvFieldRow key={field.id} field={field} options={mappingOptions} onChange={onChangeMapping} />
              ))}
              {!showAllOptional && hiddenOptionalCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllOptional(true)}
                  className="w-full py-3.5 text-sm font-semibold text-slate-600 hover:bg-slate-50 transition-colors border-t border-slate-100 flex items-center justify-center gap-2"
                >
                  <span className="w-5 h-5 rounded-full bg-slate-100 flex items-center justify-center text-xs font-bold leading-none">+</span>{t("Mostrar")}{" "}{hiddenOptionalCount}{" "}{t("campos opcionales más")}</button>
              )}
            </div>
          </div>

        </div>
      </div>

      {/* Footer */}
      <div className="flex-shrink-0 bg-white border-t border-slate-200 px-6 lg:px-8 py-4 shadow-sm">
        <div className="flex items-center justify-between max-w-[1200px] mx-auto">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <ChevronLeft size={16} />{t("Atrás")}</button>
          <button
            type="button"
            onClick={onContinue}
            disabled={!canContinue}
            className={`inline-flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold shadow-sm transition-all ${
              canContinue
                ? "bg-slate-900 text-white hover:bg-slate-800 hover:shadow-md"
                : "cursor-not-allowed bg-slate-200 text-slate-400 shadow-none"
            }`}
          >{t("Siguiente paso: Revisar")}<ChevronRight size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function CsvImportReviewView({
  fileName,
  mappings,
  previewRows,
  validationSummary,
  importProgress,
  onBack,
  onImport,
  onOpenHistory,
  onOpenSettings,
}: {
  fileName: string | null;
  mappings: CsvFieldMapping[];
  previewRows: CsvPreviewRow[];
  validationSummary: CsvImportSummary;
  importProgress: { done: number; total: number } | null;
  onBack: () => void;
  onImport: () => void;
  onOpenHistory: () => void;
  onOpenSettings: () => void;
}) {
  const getMappedValue = (row: CsvPreviewRow, fieldId: string) => {
    const mapping = mappings.find((item) => item.id === fieldId);
    if (!mapping || mapping.selected === CSV_UNASSIGNED) return "-";
    return row[mapping.selected] || "-";
  };

  const hasIssues = validationSummary.issues.length > 0;
  const pct = importProgress && importProgress.total > 0
    ? Math.round((importProgress.done / importProgress.total) * 100)
    : 0;

  return (
    <div className="h-full flex flex-col overflow-hidden animate-page-in">

      {/* Header */}
      <div className="flex-shrink-0 px-6 lg:px-8 py-5 border-b border-slate-200 bg-white animate-card-in">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-10 h-10 bg-red-600 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0">
              <FileSpreadsheet size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900">{t("Importar expedientes")}</h1>
              <p className="text-sm text-slate-500">{t("Revisa los datos mapeados antes de confirmar la importación final")}</p>
            </div>
          </div>
          <button
            onClick={onBack}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50 flex-shrink-0"
          >
            <ChevronLeft size={16} />{t("Volver a inicio")}</button>
        </div>
      </div>

      {/* Stepper */}
      <div className="flex-shrink-0 bg-white border-b border-slate-200 py-4 shadow-sm animate-card-in-1">
        <div className="flex items-center justify-between relative max-w-3xl mx-auto px-10">
          <div className="absolute left-10 right-10 top-1/2 -translate-y-1/2 h-0.5 bg-slate-100 z-0" />
          <ImportStep step={1} label={t("Subir archivo")} completed first />
          <ImportStep step={2} label={t("Configurar columnas")} completed />
          <ImportStep step={3} label={t("Revisar e Importar")} active last />
        </div>
      </div>

      {/* Status banner */}
      <div className={`flex-shrink-0 border-b px-6 lg:px-8 py-5 animate-card-in-2 ${hasIssues ? "bg-amber-50 border-amber-100" : "bg-emerald-50 border-emerald-100"}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className={`w-12 h-12 rounded-full flex items-center justify-center shadow-sm border flex-shrink-0 ${hasIssues ? "bg-amber-100 text-amber-600 border-amber-200" : "bg-emerald-100 text-emerald-600 border-emerald-200"}`}>
              {hasIssues ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}
            </div>
            <div>
              <h2 className={`text-lg font-extrabold leading-tight ${hasIssues ? "text-amber-800" : "text-emerald-800"}`}>
                {hasIssues ? t("Revisión con avisos") : t("Listo para importar")}
              </h2>
              <p className={`text-sm font-medium mt-0.5 ${hasIssues ? "text-amber-600" : "text-emerald-600"}`}>
                {fileName || t("archivo.csv")}
                <span className="opacity-50 mx-2">|</span>
                {previewRows.length}{" "}{t("registros analizados")}</p>
            </div>
          </div>
          <div className={`flex items-center gap-2 bg-white/60 px-4 py-2 rounded-lg border shadow-sm flex-shrink-0 ${hasIssues ? "border-amber-200" : "border-emerald-200"}`}>
            {hasIssues
              ? <AlertTriangle size={14} className="text-amber-500" />
              : <Check size={14} className="text-emerald-500" />}
            <span className={`text-sm font-bold ${hasIssues ? "text-amber-700" : "text-emerald-700"}`}>
              {hasIssues
                ? t("{length} registros — {length2} {v}", { length: previewRows.length, length2: validationSummary.issues.length, v: validationSummary.issues.length === 1 ? "aviso" : "avisos" })
                : t("{length} registros listos para importar", { length: previewRows.length })}
            </span>
          </div>
        </div>
      </div>

      {/* Table area */}
      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="flex-shrink-0 px-6 lg:px-8 py-4 bg-white border-b border-slate-100 flex items-center gap-2">
          <Eye size={15} className="text-slate-400" />
          <h3 className="text-sm font-bold text-slate-800">{t("Vista previa de los primeros registros")}</h3>
        </div>
        <div className="flex-1 overflow-auto bg-slate-50/30">
          <table className="w-full min-w-[1200px] text-left border-collapse">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10 shadow-[0_1px_2px_rgba(0,0,0,0.02)]">
              <tr>
                <th className="pl-6 lg:pl-8 pr-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Referencia")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Descripción")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Nº Procedimiento")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Juzgado / Tribunal")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Tipo Procedimiento")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Cliente")}</th>
                <th className="px-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Fecha alta")}</th>
                <th className="pr-6 lg:pr-8 pl-4 py-4 text-xs font-bold text-slate-600 uppercase tracking-wider">{t("Estado")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {previewRows.map((row, idx) => {
                const rowHasError = validationSummary.issues.some((i) => i.rowNumber === idx + 1);
                return (
                  <tr key={idx} className={`transition-colors ${rowHasError ? "bg-rose-50/50 hover:bg-rose-50" : "hover:bg-slate-50"}`}>
                    <td className="pl-6 lg:pl-8 pr-4 py-4 whitespace-nowrap text-sm text-slate-700 font-medium">{getMappedValue(row, "ref_propia")}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "descripcion")}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "num_proc")}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">
                      {getMappedValue(row, "juzgado") !== "-"
                        ? getMappedValue(row, "juzgado")
                        : [getMappedValue(row, "tipo_juzgado"), getMappedValue(row, "numero_juzgado"), getMappedValue(row, "poblacion")].filter(v => v !== "-").join(" · ") || "-"}
                    </td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "tipo_procedimiento")}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "cliente")}</td>
                    <td className="px-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "fecha_inicio")}</td>
                    <td className="pr-6 lg:pr-8 pl-4 py-4 whitespace-nowrap text-sm text-slate-700">{getMappedValue(row, "estado")}</td>
                  </tr>
                );
              })}
              {previewRows.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-14 text-center text-sm text-slate-400">{t("Sin registros para mostrar")}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Footer */}
      <div className="flex-shrink-0 bg-white border-t border-slate-200 px-6 lg:px-8 py-4 shadow-sm">
        {importProgress ? (
          <div>
            <div className="flex items-center justify-between gap-4 mb-2">
              <div className="flex items-center gap-2 text-blue-700">
                <Loader2 size={15} className="animate-spin" />
                <span className="text-sm font-semibold">{t("Importando expedientes…")}</span>
              </div>
              <span className="text-sm font-bold text-blue-700">{importProgress.done} / {importProgress.total}</span>
            </div>
            <div className="h-1.5 rounded-full bg-blue-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <ChevronLeft size={16} />{t("Volver")}</button>
            <button
              type="button"
              onClick={onImport}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 text-white px-6 py-2.5 text-sm font-bold shadow-md shadow-red-500/20 transition-all border border-red-700"
            >
              <Upload size={15} />{t("Importar expedientes")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

function CsvImportCompleteView({
  fileName,
  summary,
  onBack,
  onViewDetails,
  onRestart,
  onFinish,
}: {
  fileName: string | null;
  summary: CsvImportSummary;
  onBack: () => void;
  onViewDetails: () => void;
  onRestart: () => void;
  onFinish: () => void;
}) {
  const { totalProcessed, successCount, errorCount, successRate, issues } = summary;
  const hasErrors = errorCount > 0;
  const visibleIssues = issues.slice(0, 6);

  return (
    <div className="flex flex-col h-full animate-in fade-in duration-300">

      {/* ── Cabecera ────────────────────────────────────────────── */}
      <div className="flex items-center gap-3 px-5 py-3 border-b border-slate-100 bg-white shrink-0">
        <BackButton onClick={onBack} />
        <div className="flex-1 min-w-0">
          <h1 className="text-base font-bold text-slate-900 leading-tight">{t("Importar expedientes")}</h1>
          <p className="text-xs text-slate-400 truncate">{fileName || t("archivo.csv")}</p>
        </div>
        <button
          type="button"
          onClick={onRestart}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-[#ab0433]/30 hover:bg-red-50 hover:text-[#ab0433] shrink-0"
        >
          <RefreshCw size={14} />{t("Nueva importacion")}</button>
      </div>

      {/* ── Contenido ────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">

        {/* Hero compacto */}
        <div className={`relative overflow-hidden rounded-2xl px-6 py-5 text-white ${
          hasErrors
            ? "bg-gradient-to-r from-amber-500 to-orange-500"
            : "bg-gradient-to-r from-emerald-500 to-teal-600"
        }`}>
          <div className="absolute right-4 top-1/2 -translate-y-1/2 h-28 w-28 rounded-full bg-white/10 pointer-events-none" />
          <div className="relative flex items-center gap-4">
            <div className="h-12 w-12 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              {hasErrors
                ? <AlertCircle size={22} strokeWidth={2.5} />
                : <Check size={22} strokeWidth={3} />}
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-base font-bold leading-tight">
                {hasErrors ? t("Importacion con incidencias") : t("Importacion completada")}
              </h2>
              <p className="mt-0.5 text-sm text-white/80 truncate">
                {totalProcessed}{" "}{t("registros procesados con validacion estricta")}</p>
            </div>
            <div className="shrink-0 rounded-xl bg-white/20 px-4 py-2 text-center">
              <p className="text-xl font-bold leading-none">{successRate}%</p>
              <p className="mt-0.5 text-[10px] font-semibold text-white/80 uppercase tracking-wide">{t("éxito")}</p>
            </div>
          </div>

          {/* Barra de progreso integrada */}
          <div className="mt-4 h-1.5 rounded-full bg-white/20">
            <div
              className="h-full rounded-full bg-white/70 transition-all duration-700"
              style={{ width: `${successRate}%` }}
            />
          </div>
        </div>

        {/* Tarjetas de estadísticas */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="h-7 w-7 rounded-lg bg-emerald-100 flex items-center justify-center">
                <Check size={14} className="text-emerald-600" />
              </div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t("Importados")}</p>
            </div>
            <p className="text-xl font-bold text-slate-900">{successCount}</p>
            <p className="mt-1 text-xs text-slate-500">{t("registros correctos")}</p>
          </div>

          <div className={`rounded-2xl p-4 border ${hasErrors ? "border-rose-100 bg-rose-50/60" : "border-slate-100 bg-slate-50/60"}`}>
            <div className="flex items-center gap-2 mb-3">
              <div className={`h-7 w-7 rounded-lg flex items-center justify-center ${hasErrors ? "bg-rose-100" : "bg-slate-100"}`}>
                <AlertCircle size={14} className={hasErrors ? "text-rose-500" : "text-slate-400"} />
              </div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t("Con errores")}</p>
            </div>
            <p className="text-xl font-bold text-slate-900">{errorCount}</p>
            <p className="mt-1 text-xs text-slate-500">{t("filas bloqueadas")}</p>
            {hasErrors && (
              <button
                type="button"
                onClick={onViewDetails}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-red-200 py-1.5 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
              >
                <Eye size={12} />{" "}{t("Ver detalles")}</button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
            <div className="flex items-center gap-2 mb-3">
              <div className="h-7 w-7 rounded-lg bg-sky-100 flex items-center justify-center">
                <FileSpreadsheet size={14} className="text-sky-600" />
              </div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">{t("Total")}</p>
            </div>
            <p className="text-xl font-bold text-slate-900">{totalProcessed}</p>
            <p className="mt-1 text-xs text-slate-500">{t("registros revisados")}</p>
          </div>
        </div>

        {/* Detalle de errores (solo si hay) */}
        {hasErrors && (
          <div className="rounded-2xl border border-red-100 bg-white p-5">
            <div className="flex items-center justify-between gap-3 mb-4">
              <p className="text-sm font-bold text-slate-900">{t("Detalle de errores")}</p>
              <span className="peligro rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-600 border border-red-100">
                {issues.length}{" "}{t("incidencias")}</span>
            </div>
            <div className="space-y-2">
              {visibleIssues.map((issue, index) => (
                <div key={`${issue.rowNumber}-${issue.fieldId}-${index}`} className="rounded-xl border border-red-100 bg-red-50/60 px-3 py-2.5">
                  <p className="text-xs font-semibold text-slate-700">{t("Fila")}{" "}{issue.rowNumber} · {issue.fieldLabel}</p>
                  <p className="mt-0.5 text-xs text-red-600">{issue.message}</p>
                </div>
              ))}
              {issues.length > visibleIssues.length && (
                <p className="text-xs text-slate-400 pt-1">
                  +{issues.length - visibleIssues.length}{" "}{t("incidencias adicionales — usa \"Ver detalles\" para verlas todas.")}</p>
              )}
            </div>
          </div>
        )}

        {/* Acciones */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onRestart}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#ab0433]/30 hover:bg-red-50 hover:text-[#ab0433]"
          >
            <RefreshCw size={14} />{t("Nueva importacion")}</button>
          <button
            type="button"
            onClick={onFinish}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#ab0433] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#92042c]"
          >
            <Check size={14} />{t("Finalizar")}</button>
        </div>

      </div>
    </div>
  );
}

function CsvImportErrorDetailView({
  fileName,
  batchId,
  summary,
  previewRows,
  mappings,
  onBack,
}: {
  fileName: string | null;
  batchId: string | null;
  summary: CsvImportSummary;
  previewRows: CsvPreviewRow[];
  mappings: CsvFieldMapping[];
  onBack: () => void;
}) {
  const [activeTab, setActiveTab] = useState<"errors" | "records">("errors");
  const [statusFilter, setStatusFilter] = useState<"all" | "error" | "ok">("all");
  const { totalProcessed, successCount, errorCount, issues } = summary;
  const completedPct = totalProcessed > 0 ? Math.round((successCount / totalProcessed) * 100) : 0;
  const errorPct = totalProcessed > 0 ? Math.round((errorCount / totalProcessed) * 100) : 0;
  const groupedIssues = issues.reduce<Record<string, CsvImportIssue[]>>((acc, issue) => {
    const key = `${issue.fieldId}-${issue.message}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(issue);
    return acc;
  }, {});
  const records = previewRows.map((row, index) => {
    const rowNumber = index + 1;
    const rowIssues = issues.filter((issue) => issue.rowNumber === rowNumber);
    const tipoJuzgado = getCsvMappedValue(row, mappings, "tipo_juzgado");
    const numeroJuzgado = getCsvMappedValue(row, mappings, "numero_juzgado");
    const poblacion = getCsvMappedValue(row, mappings, "poblacion");
    return {
      rowNumber,
      status: rowIssues.length ? "error" : "ok",
      nig: getCsvMappedValue(row, mappings, "nig") || "-",
      proceedingNumber: getCsvMappedValue(row, mappings, "num_proc") || "-",
      juzgado: [tipoJuzgado, numeroJuzgado ? `Nº ${numeroJuzgado}` : "", poblacion].filter(Boolean).join(" · ") || "-",
      party: getCsvMappedValue(row, mappings, "cliente") ? `Demandante: ${getCsvMappedValue(row, mappings, "cliente")}` : "-",
      errors: rowIssues.map((issue) => `${issue.fieldId}: ${issue.message}`).join(" · "),
    };
  });
  const filteredRecords = records.filter((record) => (
    statusFilter === "all" ? true : record.status === statusFilter
  ));

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-base font-bold text-slate-900">{t("Detalles de importacion")}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <span className="rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700">{t("Lote")}{" "}{batchId ? `${batchId.slice(0, 8)}...` : t("Temporal")}
            </span>
            <span>{fileName || t("archivo.csv")}</span>
          </div>
        </div>
        <BackButton onClick={onBack} label={t("Volver al historial")} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[320px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="rounded-[24px] border border-slate-200 bg-white/90 p-5 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">{t("Estado del lote")}</p>
                <h2 className="mt-2 text-xl font-bold text-slate-900">{t("Importacion con incidencias")}</h2>
              </div>
              <span className="peligro inline-flex rounded-full bg-red-100 px-3 py-1 text-xs font-semibold text-red-600">{t("Error")}</span>
            </div>

            <div className="mt-5 rounded-2xl bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-slate-500">{t("Archivo")}</span>
                <span className="max-w-[180px] truncate font-semibold text-slate-800">{fileName || t("archivo.csv")}</span>
              </div>
              <div className="mt-3 flex items-center justify-between gap-3 text-sm">
                <span className="font-medium text-slate-500">{t("ID del lote")}</span>
                <span className="font-semibold text-slate-800">{batchId || t("Temporal")}</span>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-900">{t("Tasa de exito")}</span>
                  <span className="font-semibold text-slate-700">{completedPct}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${completedPct}%` }} />
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-900">{t("Impacto de errores")}</span>
                  <span className="font-semibold text-slate-700">{errorPct}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-rose-500" style={{ width: `${Math.max(errorPct, 8)}%` }} />
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-[24px] border border-slate-200 bg-white/90 p-5 shadow-sm">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">{t("Resumen numerico")}</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-emerald-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{t("Completados")}</p>
                <p className="mt-2 text-xl font-bold text-slate-900">{successCount}</p>
                <p className="text-xs text-slate-500">({completedPct.toFixed(2)}%)</p>
              </div>
              <div className="rounded-2xl bg-red-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-rose-700">{t("Errores")}</p>
                <p className="mt-2 text-xl font-bold text-slate-900">{errorCount}</p>
                <p className="text-xs text-slate-500">({errorPct.toFixed(2)}%)</p>
              </div>
              <div className="rounded-2xl bg-amber-50 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">{t("Pendientes")}</p>
                <p className="mt-2 text-xl font-bold text-slate-900">0</p>
                <p className="text-xs text-slate-500">(0.00%)</p>
              </div>
              <div className="rounded-2xl bg-slate-100 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">{t("Total")}</p>
                <p className="mt-2 text-xl font-bold text-slate-900">{totalProcessed}</p>
                <p className="text-xs text-slate-500">{t("registros")}</p>
              </div>
            </div>
          </div>
        </aside>

        <section className="space-y-5">
          <div className="rounded-[24px] border border-slate-200 bg-white/90 p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">{t("Analisis")}</p>
                <h2 className="mt-2 text-2xl font-bold text-slate-900">{t("Incidencias detectadas")}</h2>
                <p className="mt-1.5 text-sm text-slate-500">{t("La informacion es la misma, pero distribuida para leer mas rapido el lote y los errores agrupados.")}</p>
              </div>
              <div className="flex items-center gap-3">
                <div className="rounded-full bg-red-50 px-4 py-2 text-sm font-semibold text-red-600">
                  {issues.length}{" "}{t("incidencias")}</div>
                <div className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">
                  {Object.keys(groupedIssues).length}{" "}{t("grupos")}</div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-6 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab("errors")}
              className={`border-b-2 px-2 py-3 text-sm font-semibold ${
                activeTab === "errors" ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500"
              }`}
            >{t("Analisis de errores")}<span className="peligro ml-2 rounded-full bg-red-600 px-2 py-0.5 text-xs text-white">{issues.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("records")}
              className={`border-b-2 px-2 py-3 text-sm font-semibold ${
                activeTab === "records" ? "border-slate-900 text-slate-900" : "border-transparent text-slate-500"
              }`}
            >{t("Registros")}</button>
          </div>

          {activeTab === "errors" ? (
            <div className="space-y-5">
              {Object.entries(groupedIssues).map(([key, group], index) => (
                <div key={key} className="overflow-hidden rounded-[24px] border border-red-200 bg-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-red-100 bg-gradient-to-r from-red-50 to-white px-6 py-5">
                    <div>
                      <p className="peligro text-xs font-bold uppercase tracking-[0.18em] text-red-500">{t("Incidencia")}{" "}{index + 1}</p>
                      <h3 className="mt-2 text-xl font-bold text-slate-900">{t("Error en")}{" "}{group.length}{" "}{t("registros")}</h3>
                    </div>
                    <span className="rounded-full bg-red-600 px-3 py-1 text-sm font-semibold text-white">{group.length}</span>
                  </div>

                  <div className="space-y-5 px-6 py-6">
                    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_220px]">
                      <div className="rounded-2xl border border-red-200 bg-red-50/70 px-4 py-4 text-sm text-red-700">
                        <span className="font-semibold text-red-800">{group[0].fieldId}:</span> {group[0].message}
                      </div>
                      <div className="rounded-2xl bg-slate-50 px-4 py-4">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-400">{t("Impacto")}</p>
                        <p className="mt-2 text-xl font-bold text-slate-900">{group.length}</p>
                        <p className="text-sm text-slate-500">{t("registros afectados")}</p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#ab0433]/30 hover:bg-red-50 hover:text-[#ab0433]"
                      >{t("Ver registros para editar")}</button>
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          className="peligro rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50"
                        >{t("Descartar todos")}</button>
                        <button
                          type="button"
                          className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:border-[#ab0433]/30 hover:bg-red-50 hover:text-[#ab0433]"
                        >{t("Reintentar todos")}</button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-[24px] border border-slate-200 bg-white/90 p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h3 className="flex items-center gap-2 text-xl font-bold text-slate-900">
                    <FileSpreadsheet size={18} className="text-[#ffcf26]" />{t("Detalle de registros")}</h3>
                  <p className="mt-1.5 text-sm text-slate-500">{t("Vista detallada de todos los registros importados")}</p>
                </div>
                <p className="text-sm text-slate-500">{t("Mostrando")}{" "}{filteredRecords.length}{" "}{t("de")}{" "}{records.length}{" "}{t("registros")}</p>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <label className="text-sm font-semibold text-slate-700">{t("Filtrar por estado:")}</label>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as "all" | "error" | "ok")}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm text-slate-700 shadow-sm outline-none transition-colors hover:border-slate-300"
                >
                  <option value="all">{t("Todos los estados")}</option>
                  <option value="error">{t("Error")}</option>
                  <option value="ok">{t("Correcto")}</option>
                </select>
              </div>

              <div className="mt-4 overflow-hidden rounded-[18px] border border-slate-200">
                <table className="min-w-full text-left">
                  <thead className="bg-slate-50 text-sm font-semibold text-slate-800">
                    <tr>
                      <th className="px-4 py-4">{t("Estado")}</th>
                      <th className="px-4 py-4">{t("NIG")}</th>
                      <th className="px-4 py-4">{t("Num. Procedimiento")}</th>
                      <th className="px-4 py-4">{t("Juzgado")}</th>
                      <th className="px-4 py-4">{t("Demandante/Demandado")}</th>
                      <th className="px-4 py-4">{t("Errores")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredRecords.map((record) => (
                      <tr key={record.rowNumber} className="bg-white">
                        <td className="px-4 py-3">
                          <span className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                            record.status === "error" ? "bg-rose-600 text-white" : "bg-emerald-100 text-emerald-700"
                          }`}>
                            {record.status === "error" ? t("Error") : t("Correcto")}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{record.nig}</td>
                        <td className="px-4 py-3 text-slate-700">{record.proceedingNumber}</td>
                        <td className="px-4 py-3 text-slate-700">{record.juzgado}</td>
                        <td className="px-4 py-3 text-slate-700">{record.party}</td>
                        <td className="px-4 py-3 text-red-600">
                          {record.errors ? (
                            <div className="max-w-[520px] space-y-1 whitespace-normal break-words">
                              {record.errors.split(" · ").map((error, index) => (
                                <p key={`${record.rowNumber}-error-${index}`} className="leading-6">
                                  {error}
                                </p>
                              ))}
                            </div>
                          ) : (
                            <span>-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredRecords.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-400">{t("No hay registros para este filtro.")}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

// ── ZipUploadIllustration ─────────────────────────────────────────────────────
// Ilustración 3D reactiva al ratón para el área de subida de ZIP
function ZipUploadIllustration({ hasFile, clicked }: { hasFile: boolean; clicked: boolean }) {
  const ref    = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const [tilt, setTilt] = useState({ x: 0, y: 0, active: false });

  const onMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      const cx   = rect.left + rect.width  / 2;
      const cy   = rect.top  + rect.height / 2;
      const x    = Math.max(-1, Math.min(1, (e.clientX - cx) / (rect.width  / 2)));
      const y    = Math.max(-1, Math.min(1, (e.clientY - cy) / (rect.height / 2)));
      setTilt({ x, y, active: true });
    });
  }, []);

  const onMouseLeave = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    setTilt({ x: 0, y: 0, active: false });
  }, []);

  // Factores de paralaje
  const rotY   =  tilt.x * 14;
  const rotX   = -tilt.y * 10;
  const shiftX =  tilt.x * 6;
  const shiftY =  tilt.y * 4;

  // Sheets: se abren más al hover, y EXPLOSIÓN al click
  const fanL   = clicked ? -62 : tilt.active ? -18 + tilt.x * -14 : -14;
  const fanR   = clicked ?  62 : tilt.active ?  18 + tilt.x *  14 :  14;
  const sheetsY = clicked ? -22 : tilt.active ? tilt.y * -8 : 0;
  const sheetsScale = clicked ? 1.12 : tilt.active ? 1.04 : 1;

  // Glow sigue al ratón
  const glowX = 50 + tilt.x * 30;
  const glowY = 50 + tilt.y * 30;

  const ease = clicked
    ? '350ms cubic-bezier(.34,1.56,.64,1)'   // resorte al explotar
    : tilt.active
      ? '80ms linear'
      : '500ms cubic-bezier(.22,1,.36,1)';   // snap-back suave

  return (
    <div
      ref={ref}
      className="relative flex h-40 w-40 items-center justify-center select-none"
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      style={{
        perspective: '700px',
        filter: 'drop-shadow(0 14px 28px rgba(15,23,42,0.08))',
      }}
    >
      {/* Contenedor 3D */}
      <div style={{
        width: '100%', height: '100%',
        position: 'relative',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transform: `perspective(700px) rotateY(${rotY}deg) rotateX(${rotX}deg) translate(${shiftX}px,${shiftY}px)`,
        transition: ease,
        transformStyle: 'preserve-3d',
        willChange: 'transform',
      }}>
        {/* Glow de fondo */}
        <div style={{
          position: 'absolute', inset: '-20%', borderRadius: '50%',
          background: `radial-gradient(circle at ${glowX}% ${glowY}%, rgba(var(--accent-glow),0.12) 0%, transparent 65%)`,
          opacity: tilt.active ? 1 : 0.4,
          transition: ease,
          pointerEvents: 'none',
        }} />

        {/* Hoja izquierda */}
        <div style={{
          position: 'absolute', left: 14, top: 28, width: 60, height: 76,
          borderRadius: 18, border: '1px solid #d7deea',
          background: 'linear-gradient(160deg,#fff 0%,#f8fafc 100%)',
          boxShadow: '0 16px 32px -20px rgba(15,23,42,0.18)',
          transform: `translateY(${sheetsY - 2}px) rotate(${fanL}deg) scale(${sheetsScale})`,
          transition: ease,
          overflow: 'hidden',
        }}>
          {/* Líneas simuladas */}
          {[14, 26, 38, 50].map(top => (
            <div key={top} style={{
              position: 'absolute', left: 10, right: 10, top,
              height: 2, borderRadius: 99,
              background: `rgba(203,213,225,${0.9 - top * 0.008})`,
            }} />
          ))}
        </div>

        {/* Hoja derecha */}
        <div style={{
          position: 'absolute', right: 14, top: 28, width: 60, height: 76,
          borderRadius: 18, border: '1px solid #d7deea',
          background: 'linear-gradient(160deg,#fff 0%,#f8fafc 100%)',
          boxShadow: '0 16px 32px -20px rgba(15,23,42,0.18)',
          transform: `translateY(${sheetsY - 2}px) rotate(${fanR}deg) scale(${sheetsScale})`,
          transition: ease,
          overflow: 'hidden',
        }}>
          {[14, 26, 38, 50].map(top => (
            <div key={top} style={{
              position: 'absolute', left: 10, right: 10, top,
              height: 2, borderRadius: 99,
              background: `rgba(203,213,225,${0.9 - top * 0.008})`,
            }} />
          ))}
        </div>

        {/* Tarjeta central */}
        <div style={{
          position: 'relative', width: 76, height: 92,
          borderRadius: 18, border: '1px solid #d8dee8',
          background: 'linear-gradient(180deg,#fff 0%,#fbfcfe 100%)',
          boxShadow: `0 ${tilt.active ? 28 : 22}px ${tilt.active ? 56 : 40}px -24px rgba(15,23,42,${tilt.active ? 0.3 : 0.2})`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          transform: `translateY(${tilt.active ? -3 : 0}px) scale(${tilt.active ? 1.03 : 1})`,
          transition: ease,
          zIndex: 2,
        }}>
          {/* Borde interior */}
          <div style={{
            position: 'absolute', inset: 0, borderRadius: 18,
            border: '1px solid rgba(203,213,225,0.72)',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.9), 0 0 0 5px rgba(248,250,252,0.9)',
          }} />

          {/* Icono */}
          <div style={{
            width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center',
            transform: `scale(${tilt.active ? 1.1 : 1})`,
            transition: ease,
          }}>
            {hasFile
              ? <CheckCircle2 size={22} style={{ color: '#10b981' }} strokeWidth={2.1} />
              : <Plus size={22} style={{ color: '#c7ced9', transition: ease, opacity: tilt.active ? 1 : 0.78 }} strokeWidth={2.05} />
            }
          </div>
        </div>
      </div>
    </div>
  );
}

function batchStatusLabel(status: string) {
  if (status === "completed")  return t("Completada");
  if (status === "failed")     return t("Fallida");
  if (status === "processing") return t("Procesando");
  if (status === "reviewing")  return t("En revisión");
  return status;
}

// ── ZipDropArea ───────────────────────────────────────────────────────────────
// Área de drag-and-drop para ZIP — hooks correctamente en componente propio
function ZipDropArea({ zipFileName, onSelectFile, onFileChange }: {
  zipFileName: string | null;
  onSelectFile: () => void;
  onFileChange: (file: File) => void;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const [isClicked,  setIsClicked]  = useState(false);

  const handleClick = useCallback(() => {
    setIsClicked(true);
    setTimeout(() => { setIsClicked(false); onSelectFile(); }, 320);
  }, [onSelectFile]);

  return (
    <button
      onClick={handleClick}
      onDragOver={e  => { e.preventDefault(); setIsDragging(true); }}
      onDragEnter={e => { e.preventDefault(); setIsDragging(true); }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={e => {
        e.preventDefault(); setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onFileChange(file);
      }}
      className={`flex min-h-[170px] w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-4 sm:px-6 text-center transition-all duration-200 ${
        isDragging
          ? 'border-[#ab0433] bg-red-50/40 scale-[1.01]'
          : isClicked
            ? 'border-[#ab0433]/40 bg-red-50/20 scale-[0.995]'
            : zipFileName
              ? 'border-emerald-300 bg-emerald-50/30'
              : 'border-slate-200 bg-slate-50/40 hover:border-[#ab0433]/30 hover:bg-red-50/10'
      }`}
    >
      <div className="-my-3 mb-0 scale-[0.8]">
        <ZipUploadIllustration hasFile={!!zipFileName} clicked={isClicked} />
      </div>

      <p className={`max-w-full truncate text-lg font-semibold transition-colors duration-200 ${
        isDragging || isClicked ? 'text-[#ab0433]' : 'text-slate-700'
      }`}>
        {isDragging ? t("¡Suelta el archivo aquí!")
          : isClicked ? t("Abriendo selector...")
          : zipFileName ?? t("Añade un ZIP o un PDF suelto")}
      </p>
      <p className="mt-1 max-w-xl text-sm leading-6 text-slate-400">
        {zipFileName
          ? t("Haz click para cambiar el archivo")
          : t("Arrastra un ZIP o un PDF aquí, o haz click para seleccionarlo")}
      </p>
      {zipFileName && (
        <div className="mt-3 flex items-center gap-2 rounded-full bg-green-50 px-4 py-1.5">
          <CheckCircle2 size={14} className="text-green-500" />
          <span className="text-sm font-medium text-green-700">{t("Archivo listo para procesar")}</span>
        </div>
      )}
    </button>
  );
}

function DocumentImportView({
  zipFile,
  zipFileName,
  autoAssignOrganizations,
  selectedClientId,
  selectedProcurador,
  clients,
  importBusy,
  uploadProgress,
  uploadStage,
  importError,
  activeBatch,
  activeItems,
  history,
  loadingHistory,
  historyError,
  successNotice,
  onBack,
  onToggleAutoAssign,
  onChangeClient,
  onChangeProcurador,
  onSelectFile,
  onFileChange,
  onStartImport,
  onReloadHistory,
  onVerifyItem,
  onDeleteBatch,
  onReviewBatch,
  onOpenHistory,
  inputRef,
}: {
  zipFile: File | null;
  zipFileName: string | null;
  autoAssignOrganizations: boolean;
  selectedClientId: string;
  selectedProcurador: string;
  clients: any[];
  importBusy: boolean;
  uploadProgress: number;
  uploadStage: "idle" | "uploading" | "processing";
  importError: string | null;
  activeBatch: ImportBatch | null;
  activeItems: DocumentImportItem[];
  history: ImportBatch[];
  loadingHistory: boolean;
  historyError: string | null;
  successNotice: string | null;
  onBack: () => void;
  onToggleAutoAssign: () => void;
  onChangeClient: (value: string) => void;
  onChangeProcurador: (value: string) => void;
  onSelectFile: () => void;
  onFileChange: (file?: File | null) => void;
  onStartImport: () => void;
  onReloadHistory: () => void;
  onVerifyItem: (item: DocumentImportItem) => void;
  onDeleteBatch: (batchId: string) => void;
  onReviewBatch: (batch: ImportBatch) => void;
  onOpenHistory: () => void;
  inputRef: React.RefObject<HTMLInputElement>;
}) {
  const navigate = useNavigate();
  const { getToken } = useAuth();
  // Antes esto se calculaba a partir de campos que no existen en los
  // clientes (entities no tiene "procurador"/"procurador_name"), así que la
  // lista siempre salía vacía -- y encima no se llegaba a usar en ningún
  // input. Se sustituye por los procuradores dados de alta en el Directorio
  // de Profesionales, la misma fuente que ya usa el modal normal de "Nuevo
  // expediente" para esta misma sugerencia.
  const [procuradorOptions, setProcuradorOptions] = useState<string[]>([]);
  useEffect(() => {
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch("/api/directorio?tipo=PROCURADOR", { headers: { Authorization: `Bearer ${token}` } });
        const data = await safeJson(res);
        if (res.ok) {
          setProcuradorOptions(
            (data.data || [])
              .map((p: any) => `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.despacho || "")
              .filter(Boolean)
          );
        }
      } catch { /* la sugerencia es opcional, no bloquea el resto del formulario */ }
    })();
  }, [getToken]);
  const clientOptions = clients.map((client) => ({
    value: client.id,
    label: `${client.first_name || ""} ${client.last_name || ""}`.trim()
      || client.commercial_name
      || client.nif_cif
      || "Cliente sin nombre",
    meta: client.nif_cif || client.email || undefined,
  }));

  // Al cargar un lote (p.ej. pulsando "Revisar" en el historial), llevar la vista
  // hasta la sección "Última importación" — si no, el cambio pasa desapercibido
  // porque ocurre fuera del área visible donde se hizo clic.
  const activeBatchSectionRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (activeBatch) {
      activeBatchSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [activeBatch?.id]);

  return (
    <div className="h-full flex flex-col overflow-hidden animate-page-in">
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed,.pdf,application/pdf"
        className="hidden"
        onChange={(e) => onFileChange(e.target.files?.[0] ?? null)}
      />

      {/* Header */}
      <div className="flex-shrink-0 px-4 sm:px-6 lg:px-10 py-3 border-b border-slate-200 bg-white z-10 animate-card-in">
        <div className="flex flex-col gap-1.5">
          <button
            onClick={onBack}
            className="w-max inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all shadow-sm"
          >
            <ChevronLeft size={13} />{t("Volver a Expedientes")}</button>
          <div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-800 leading-tight">{t("Importar Expedientes desde Documentos")}</h1>
            <p className="text-sm text-slate-500 mt-0.5 hidden sm:block">{t("Sube un ZIP con varios documentos, o un único PDF suelto, para crear nuevos expedientes automáticamente.")}</p>
          </div>
        </div>
      </div>

      {/* Two-column layout */}
      <div className="modules-scrollbar flex-1 min-h-0 flex flex-col gap-6 overflow-auto bg-[#f4f6f8] p-4 sm:p-6 lg:flex-row lg:gap-6 lg:p-6">

        {/* Left column — scrolls if content overflows */}
        <div className="min-w-0 flex flex-col gap-6 animate-card-in-1 lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-1 modules-scrollbar">

          {/* Import card — el archivo, las opciones y el botón juntos, para
              que «Procesar e importar» se vea sin hacer scroll. */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col flex-shrink-0">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center gap-2 bg-slate-50/50">
              <Upload size={14} className="text-slate-400" />
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{t("Importar Expedientes")}</h3>
            </div>
            <div className="p-5 lg:p-6 flex flex-col gap-4">
              <ol className="grid grid-cols-3 gap-2">
                {[
                  { n: 1, title: t("Sube el documento"), text: t("Un PDF suelto o un ZIP con varios (uno por expediente).") },
                  { n: 2, title: t("Vantia lo lee"), text: t("Extrae partes, juzgado, procedimiento y plazos.") },
                  { n: 3, title: t("Revisas y creas"), text: t("Compruebas los datos antes de crear cada expediente.") },
                ].map((paso) => (
                  <li key={paso.n} className="flex flex-col items-start gap-1.5 rounded-lg border border-slate-100 bg-slate-50/60 px-2.5 py-2 sm:flex-row sm:gap-2.5 sm:px-3 sm:py-2.5">
                    <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-[#ab0433]/10 text-[11px] font-bold text-[#ab0433]">{paso.n}</span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold text-slate-700">{paso.title}</span>
                      <span className="hidden text-[11px] leading-4 text-slate-500 sm:block">{paso.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
              <ZipDropArea zipFileName={zipFileName} onSelectFile={onSelectFile} onFileChange={onFileChange} />
            </div>

            {/* Opciones de asignación (antes una tarjeta aparte que empujaba el botón fuera de la pantalla) */}
            <div className="border-t border-slate-100">
              <div className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div className="flex items-start gap-2.5 min-w-0">
                  <SlidersHorizontal size={14} className="mt-0.5 flex-shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{t("Asignar automáticamente organizaciones")} <span className="font-normal text-slate-400">· {t("opcional")}</span></p>
                    <p className="text-xs text-slate-500 mt-0.5">{t("Puedes asignar automáticamente los expedientes creados a otras organizaciones.")}</p>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoAssignOrganizations}
                  aria-label={t("Asignar automáticamente organizaciones")}
                  onClick={onToggleAutoAssign}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${autoAssignOrganizations ? "bg-red-600" : "bg-slate-200"}`}
                >
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${autoAssignOrganizations ? "translate-x-[22px]" : "translate-x-0.5"}`} />
                </button>
              </div>
              {autoAssignOrganizations && (
                <div className="px-6 pb-5 grid gap-4 md:grid-cols-2">
                <PrettyAssignSelect
                  label={t("Cliente")}
                  placeholder={t("Seleccionar cliente...")}
                  value={selectedClientId}
                  options={clientOptions}
                  emptyMessage="No hay clientes disponibles"
                  searchablePlaceholder="Buscar por nombre o ID..."
                  onChange={onChangeClient}
                />
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-900">{t("Procurador")}</span>
                  <input
                    type="text"
                    value={selectedProcurador}
                    onChange={(e) => onChangeProcurador(e.target.value)}
                    placeholder={t("Escribir procurador...")}
                    list="dl-procuradores-import"
                    className="h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-[15px] text-slate-700 shadow-sm outline-none transition-all placeholder:text-slate-400 focus:border-[#ab0433]/35 focus:ring-4 focus:ring-[#ab0433]/10"
                  />
                  {/* procuradorOptions ya se calculaba a partir de los clientes,
                      pero no se usaba en ningún sitio -- por eso no salía
                      ninguna sugerencia al escribir aquí. */}
                  <datalist id="dl-procuradores-import">
                    {procuradorOptions.map((v) => <option key={v} value={v} />)}
                  </datalist>
                </label>
                </div>
              )}
            </div>
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-slate-800">
                  {zipFile ? t("Archivo listo para importar") : t("Selecciona un ZIP o un PDF para comenzar")}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {zipFile
                    ? t("{name} · {toFixed} MB", { name: zipFile.name, toFixed: (zipFile.size / (1024 * 1024)).toFixed(2) })
                    : t("El sistema extraerá texto de cada documento.")}
                </p>
                {importError && <p className="mt-1 text-xs font-medium text-rose-600">{importError}</p>}
                {importBusy && (() => {
                  // Mientras se sube el ZIP, el % viene del propio XHR. Una vez subido,
                  // el servidor procesa documento a documento y cada uno va apareciendo
                  // en activeItems según se completa (polling) -- así el indicador
                  // muestra progreso real ("documento 2 de 5"), no una barra falsa.
                  const processingTotal = activeBatch?.total_count || 0;
                  const processingDone = activeItems.length;
                  const knowsTotal = uploadStage === "processing" && processingTotal > 0;
                  const processingPct = knowsTotal ? Math.round((processingDone / processingTotal) * 100) : 0;
                  return (
                    <div className="mt-2 w-full max-w-xs">
                      <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-500">
                        <span>
                          {uploadStage === "uploading"
                            ? t("Subiendo archivo...")
                            : knowsTotal
                              ? t("Procesando documento {min} de {processingTotal}...", { min: Math.min(processingDone + 1, processingTotal), processingTotal: processingTotal })
                              : t("Preparando documentos...")}
                        </span>
                        <span>
                          {uploadStage === "uploading" ? `${uploadProgress}%` : knowsTotal ? `${processingDone}/${processingTotal}` : ""}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            uploadStage === "uploading" ? "bg-red-600" : knowsTotal ? "bg-amber-500" : "bg-amber-500 animate-pulse"
                          }`}
                          style={{ width: `${uploadStage === "uploading" ? Math.max(uploadProgress, 6) : knowsTotal ? Math.max(processingPct, 6) : 100}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {uploadStage === "processing" && t("Puedes seguir usando el resto de la aplicación mientras se procesa.")}
                      </p>
                    </div>
                  );
                })()}
              </div>
              <button
                type="button"
                onClick={onStartImport}
                disabled={!zipFile || importBusy}
                className={`inline-flex items-center gap-2 px-6 py-2.5 text-sm font-bold rounded-lg transition-colors flex-shrink-0 ${
                  !zipFile || importBusy
                    ? "bg-slate-300 text-white cursor-not-allowed"
                    : "bg-red-600 hover:bg-red-700 text-white shadow-sm"
                }`}
              >
                {importBusy ? <Loader2 size={15} className="animate-spin" /> : <Upload size={15} />}
                {importBusy ? t("Importando documentos...") : t("Procesar e importar")}
              </button>
            </div>
          </div>

          {/* Success notice */}
          {successNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 shadow-sm flex-shrink-0">
              <div className="flex items-center gap-3 text-sm font-medium text-emerald-800">
                <CheckCircle2 size={16} />
                <span>{successNotice}</span>
              </div>
            </div>
          )}

          {/* Active batch */}
          {(activeBatch || activeItems.length > 0) && (
            <div ref={activeBatchSectionRef} className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex-shrink-0 scroll-mt-4">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">{t("Última importación")}</h3>
                  {activeBatch && (activeBatch.pending_count ?? 0) > 0 && (
                    <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      {activeBatch.pending_count}{" "}{t("pendiente")}{(activeBatch.pending_count ?? 0) !== 1 ? "s" : ""}
                    </span>
                  )}
                </div>
                {activeBatch && (
                  <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border ${
                    activeBatch.status === "completed" ? "bg-emerald-50 text-emerald-700 border-emerald-100"
                    : activeBatch.status === "failed" ? "bg-red-50 text-red-700 border-red-100"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                  }`}>
                    {batchStatusLabel(activeBatch.status)}
                  </span>
                )}
              </div>
              {activeBatch && (
                <div className="px-6 py-4 grid gap-2.5 grid-cols-4 border-b border-slate-100">
                  {[
                    { label: "Archivo", value: activeBatch.file_name, cls: "text-xs font-semibold text-slate-900 break-all" },
                    { label: "Total", value: String(activeBatch.total_count || 0), cls: "text-base font-bold text-slate-900" },
                    { label: "Creados", value: String(activeBatch.completed_count || 0), cls: "text-base font-bold text-emerald-600" },
                    { label: "Errores", value: String(activeBatch.error_count || 0), cls: "text-base font-bold text-red-600" },
                  ].map(({ label, value, cls }) => (
                    <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
                      <p className={`mt-0.5 ${cls}`}>{value}</p>
                    </div>
                  ))}
                </div>
              )}
              <div className="overflow-x-auto">
                <div className="grid grid-cols-[88px_minmax(0,1.3fr)_110px_minmax(0,1.2fr)_110px] gap-3 bg-slate-50 px-4 py-3 text-[11px] font-bold uppercase tracking-wide text-slate-500 min-w-[560px]">
                  <span>{t("Fila")}</span><span>{t("Documento")}</span><span>{t("Estado")}</span><span>{t("Resultado")}</span><span>{t("Acción")}</span>
                </div>
                {activeItems.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-slate-400">{t("Todavía no hay elementos para mostrar.")}</div>
                ) : activeItems.map((item) => {
                  const fileName = item.payload?.fileName || item.reference || `Documento ${item.row_number}`;
                  const expedienteLabel = item.anio && item.num_exp ? `${item.anio}/${item.num_exp}` : item.descripcion || "Expediente creado";
                  return (
                    <div key={item.id} className="grid grid-cols-[88px_minmax(0,1.3fr)_110px_minmax(0,1.2fr)_110px] gap-3 border-t border-slate-100 px-4 py-3 text-sm min-w-[560px]">
                      <span className="font-mono text-slate-500">{item.row_number}</span>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">{fileName}</p>
                        {item.descripcion && <p className="truncate text-xs text-slate-400">{item.descripcion}</p>}
                      </div>
                      <span className={`inline-flex h-fit items-center rounded-full px-2.5 py-1 text-xs font-semibold ${
                        item.status === "completed" ? "bg-emerald-50 text-emerald-700"
                        : item.status === "uploaded" ? "bg-amber-50 text-amber-700"
                        : "bg-red-50 text-red-700"
                      }`}>
                        {item.status === "completed" ? t("Creado") : item.status === "uploaded" ? t("Pendiente") : t("Error")}
                      </span>
                      <div className="min-w-0">
                        {item.status === "completed" ? <p className="truncate text-slate-700">{expedienteLabel}</p>
                        : item.status === "uploaded" ? <p className="truncate text-amber-700">{t("Listo para revisión")}</p>
                        : <p className="truncate text-rose-600">{item.payload?.userError || item.error_message || t("No se pudo procesar")}</p>}
                      </div>
                      <div className="flex flex-col gap-1">
                        {(item.status === "uploaded" || item.status === "failed") && (
                          <button type="button" onClick={() => onVerifyItem(item)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#ab0433] hover:text-[#92042c]">
                            <Eye size={12} />{item.status === "uploaded" ? t("Verificar") : t("Revisar")}
                          </button>
                        )}
                        {item.created_expediente_id ? (
                          <button type="button" onClick={() => navigate(`/dashboard/expedientes/${item.created_expediente_id}`)} className="inline-flex items-center gap-1 text-xs font-semibold text-[#ab0433] hover:text-[#92042c]">
                            <ExternalLink size={12} />{t("Abrir")}</button>
                        ) : <span className="text-xs text-slate-300">—</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Right: History panel */}
        <div className="w-full lg:w-[450px] xl:w-[500px] flex-shrink-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden min-h-[400px] lg:min-h-0 animate-card-in-2">
          <div className="flex-shrink-0 px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between">
            <div>
              <h2 className="text-[13px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-2">
                <History size={14} className="text-slate-400" />{t("Historial reciente")}</h2>
              <p className="text-xs text-slate-500 mt-0.5">{t("Últimos lotes procesados.")}</p>
            </div>
            <button
              type="button"
              onClick={onReloadHistory}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all shadow-sm"
            >
              <RefreshCw size={12} className="text-slate-400" />{t("Recargar")}</button>
          </div>

          <div className="modules-scrollbar flex-1 min-h-0 overflow-y-auto p-4 flex flex-col gap-2.5 bg-slate-50/30">
            {historyError && <p className="text-sm text-rose-600 px-2 py-1">{historyError}</p>}
            {loadingHistory ? (
              <div className="flex items-center justify-center gap-2 text-sm text-slate-400 py-10">
                <Loader2 size={15} className="animate-spin" />{t("Cargando historial...")}</div>
            ) : history.length === 0 ? (
              <div className="text-sm text-slate-400 py-10 text-center">{t("Aún no hay importaciones registradas.")}</div>
            ) : history.slice(0, 5).map((batch) => {
              const total = batch.total_count || 0;
              const creados = batch.completed_count || 0;
              const pct = total > 0 ? Math.round((creados / total) * 100) : 0;
              const tono = batch.status === "completed"
                ? { icon: "bg-emerald-50 text-emerald-600 border-emerald-100", pill: "bg-emerald-50 text-emerald-700 border-emerald-100", bar: "bg-emerald-500" }
                : batch.status === "failed"
                  ? { icon: "bg-red-50 text-red-600 border-red-100", pill: "bg-red-50 text-red-700 border-red-100", bar: "bg-red-500" }
                  : { icon: "bg-amber-50 text-amber-600 border-amber-100", pill: "bg-amber-50 text-amber-700 border-amber-200", bar: "bg-amber-500" };
              const porRevisar = batch.status !== "completed";
              return (
                <div key={batch.id} className="group bg-white border border-slate-200 p-3.5 rounded-lg shadow-sm hover:border-slate-300 transition-colors">
                  <div className="flex items-start gap-3">
                    <div className={`w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 border ${tono.icon}`}>
                      <FileText size={15} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-[13px] font-bold text-slate-800 leading-snug line-clamp-2 break-words" title={batch.file_name}>{batch.file_name}</p>
                        <span className={`flex-shrink-0 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-md border ${tono.pill}`}>
                          {batchStatusLabel(batch.status)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-1">
                        {new Date(batch.created_at).toLocaleString(localeApp(), { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                      </p>
                      <div className="mt-2.5 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                            <div className={`h-full rounded-full ${tono.bar}`} style={{ width: `${pct}%` }} />
                          </div>
                          <p className="mt-1 text-[11px] font-medium text-slate-600">{t("{creados} de {total} creados", { creados, total })}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteBatch(batch.id)}
                          title={t("Eliminar del historial")}
                          aria-label={t("Eliminar del historial")}
                          className="peligro p-1 text-slate-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                        >
                          <Trash2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onReviewBatch(batch)}
                          className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            porRevisar
                              ? "bg-[#ab0433] text-white hover:bg-[#92042c] shadow-sm"
                              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                          }`}
                        >
                          <Eye size={12} />{porRevisar ? t("Revisar") : t("Ver")}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {history.length > 0 && (
            <div className="flex-shrink-0 px-4 py-3 border-t border-slate-100 bg-white">
              <button
                type="button"
                onClick={onOpenHistory}
                className="w-full flex items-center justify-center gap-2 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg transition-colors"
              >
                <History size={12} />{t("Ver todo el historial")}{history.length > 5 && <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold bg-slate-100 text-slate-500 rounded-full">{history.length}</span>}
              </button>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

// ── Helpers para días hábiles ──────────────────────────────────────────────────
function addWorkingDays(startStr: string, days: number): Date | null {
  if (!startStr) return null;
  const start = new Date(startStr + "T12:00:00");
  if (isNaN(start.getTime())) return null;
  const cur = new Date(start);
  let count = 0;
  while (count < days) {
    cur.setDate(cur.getDate() + 1);
    const d = cur.getDay();
    if (d !== 0 && d !== 6) count++;
  }
  return cur;
}

function buildCalendarStrip(startStr: string, deadline: Date) {
  if (!startStr) return [];
  const start = new Date(startStr + "T12:00:00");
  if (isNaN(start.getTime())) return [];
  const items: { day: number; month: number; isWeekend: boolean; isDeadline: boolean }[] = [];
  const cur = new Date(start);
  cur.setDate(cur.getDate() + 1);
  while (cur <= deadline) {
    const dow = cur.getDay();
    const isLast = cur.toDateString() === deadline.toDateString();
    items.push({ day: cur.getDate(), month: cur.getMonth(), isWeekend: dow === 0 || dow === 6, isDeadline: isLast });
    cur.setDate(cur.getDate() + 1);
  }
  return items;
}

function fmtDateObj(d: Date) {
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function fmtDateHuman(str: string) {
  if (!str) return "";
  const d = new Date(str + "T12:00:00");
  if (isNaN(d.getTime())) return str;
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
}

// ── Sección del panel derecho ──────────────────────────────────────────────────
function PanelSection({ title, onAdd, titleExtra, children }: { title: string; onAdd?: () => void; titleExtra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="border-b border-slate-100 last:border-0">
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <span className="flex items-center gap-1 text-xs font-bold text-slate-800">{title}{titleExtra}</span>
        {onAdd && (
          <button type="button" onClick={onAdd}
            className="flex items-center justify-center w-5 h-5 rounded-full border border-slate-300 text-slate-500 hover:border-[#ab0433] hover:text-[#ab0433] transition-colors">
            <Plus size={11} />
          </button>
        )}
      </div>
      <div className="px-4 pb-4">{children}</div>
    </div>
  );
}

// ── PartyRow: fila de parte con selector persona física/jurídica ───────────────
function PartyRow({ color, value, onChange, onRemove, list }: {
  color: "blue" | "red"; value: string;
  onChange: (v: string) => void; onRemove?: () => void;
  /** id de un <datalist> con sugerencias (clientes existentes para nuestro lado). */
  list?: string;
}) {
  const dot = color === "blue" ? "bg-blue-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-1.5 mt-2">
      <div className={`w-2 h-2 rounded-full shrink-0 ${dot}`} />
      <input
        value={value}
        list={list}
        onChange={e => onChange(e.target.value)}
        className="flex-1 min-w-0 border border-slate-200 rounded-lg px-2 py-1.5 text-sm text-slate-700 focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-100 bg-white"
      />
      <select className="shrink-0 border border-slate-200 rounded-lg px-1.5 py-1.5 text-xs text-slate-600 bg-white focus:outline-none focus:border-red-400 max-w-[82px]">
        <option value="fisica">{t("Persona fisi...")}</option>
        <option value="juridica">{t("Persona jur...")}</option>
      </select>
      {onRemove && (
        <button type="button" onClick={onRemove}
          className="peligro shrink-0 p-1 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500 transition-colors">
          <X size={13} />
        </button>
      )}
    </div>
  );
}

// ── Input con sugerencias propio (sustituye al <datalist> nativo) ─────────
// El popup nativo de <datalist> lo posiciona el navegador, no nuestro CSS, y
// podía salir superpuesto de forma rara con el resto del formulario. Este
// desplegable es nuestro, así que se coloca siempre justo debajo del campo.
// Además, si no hay ninguna sugerencia, ofrece crear el registro sin salir
// de la pantalla.
function PersonSuggestInput({ value, onChange, options, placeholder, onCreateNew, createLabel }: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder: string;
  onCreateNew: () => void;
  createLabel: string;
}) {
  const [open, setOpen] = useState(false);
  // Al abrir (clic o flecha) se ve la lista COMPLETA del Directorio, aunque el
  // campo ya traiga el nombre que extrajo la IA; solo se filtra al escribir.
  const [showAll, setShowAll] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const query = value.trim().toLowerCase();
  const filtered = query && !showAll ? options.filter(o => o.toLowerCase().includes(query)) : options;
  const openAll = () => { setShowAll(true); setOpen(true); };

  return (
    <div className="relative" ref={ref}>
      <input
        value={value}
        onChange={e => { onChange(e.target.value); setShowAll(false); setOpen(true); }}
        onFocus={openAll}
        onClick={openAll}
        placeholder={placeholder}
        className={`mt-1 ${inp} pr-9`}
      />
      <button
        type="button"
        tabIndex={-1}
        title={t("Ver la lista completa del Directorio")}
        onMouseDown={e => { e.preventDefault(); if (open) setOpen(false); else openAll(); }}
        className="absolute right-1.5 top-[calc(50%+2px)] -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"
      >
        <ChevronDown size={15} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute z-50 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1.5 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.22)]">
          {filtered.length > 0 ? (
            filtered.map(o => (
              <button
                key={o}
                type="button"
                onMouseDown={() => { onChange(o); setOpen(false); }}
                className={`flex w-[calc(100%-12px)] mx-1.5 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 ${
                  o === value ? "font-semibold text-slate-900" : "text-slate-700"
                }`}
              >
                <span className="flex-1 truncate">{o}</span>
                {o === value && <Check size={13} className="shrink-0 text-emerald-600" />}
              </button>
            ))
          ) : (
            <p className="px-3 py-2 text-xs text-slate-400">{options.length ? t("Sin coincidencias en el Directorio.") : t("Todavía no hay nadie dado de alta en el Directorio.")}</p>
          )}
          <button
            type="button"
            onMouseDown={() => { onCreateNew(); setOpen(false); }}
            className="mt-1 flex w-[calc(100%-12px)] mx-1.5 items-center gap-1.5 rounded-lg border-t border-slate-100 px-3 py-2 text-left text-sm font-semibold text-emerald-700 hover:bg-emerald-50"
          >
            <Plus size={13} /> {createLabel}
          </button>
        </div>
      )}
    </div>
  );
}

// ── DocumentImportVerifyView ─────────────────────────────────────────────
function DocumentImportVerifyView({
  item,
  clients,
  form,
  representaA,
  saving,
  error,
  onBack,
  onChange,
  onChangeRepresentaA,
  onAccept,
}: {
  item: DocumentImportItem;
  clients: any[];
  form: typeof EXP_EMPTY;
  representaA: "demandantes" | "demandados";
  saving: boolean;
  error: string | null;
  onBack: () => void;
  onChange: (key: keyof typeof EXP_EMPTY, value: any) => void;
  onChangeRepresentaA: (value: "demandantes" | "demandados") => void;
  onAccept: () => void;
}) {
  // Abogados y procuradores dados de alta en el Directorio de Profesionales.
  // Antes "Abogado propio" era una lista fija con 2 nombres escritos a mano
  // en el código (no eran datos reales del despacho), y "Procurador propio"
  // no tenía ninguna sugerencia en absoluto.
  const { getToken: getTokenVerify } = useAuth();
  const [abogadoOptions, setAbogadoOptions] = useState<string[]>([]);
  const [procuradorOptionsVerify, setProcuradorOptionsVerify] = useState<string[]>([]);
  // Partes contrarias habituales del Directorio (Directorio → Partes contrarias).
  const [contrarioOptionsVerify, setContrarioOptionsVerify] = useState<string[]>([]);
  useEffect(() => {
    (async () => {
      try {
        const token = await getTokenVerify({ skipCache: true });
        const headers = { Authorization: `Bearer ${token}` };
        const [abogadosRes, procuradoresRes, contrariosRes] = await Promise.all([
          fetch("/api/directorio?tipo=ABOGADO", { headers }),
          fetch("/api/directorio?tipo=PROCURADOR", { headers }),
          fetch("/api/directorio?tipo=CONTRARIO", { headers }),
        ]);
        const [abogadosData, procuradoresData, contrariosData] = await Promise.all([
          safeJson(abogadosRes), safeJson(procuradoresRes), safeJson(contrariosRes),
        ]);
        const toNames = (rows: any[]) => (rows || [])
          .map((p: any) => `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.despacho || "")
          .filter(Boolean);
        if (abogadosRes.ok) setAbogadoOptions(toNames(abogadosData.data));
        if (procuradoresRes.ok) setProcuradorOptionsVerify(toNames(procuradoresData.data));
        if (contrariosRes.ok) setContrarioOptionsVerify(toNames(contrariosData.data));
      } catch { /* la sugerencia es opcional, no bloquea el resto del formulario */ }
    })();
  }, [getTokenVerify]);

  // ── Alta rápida de abogado/procurador sin salir de esta pantalla ──────────
  // Mismo patrón que "alta rápida de cliente" en ExpedienteModal: si no hay
  // ninguno dado de alta en el Directorio, se ofrece crearlo aquí mismo (un
  // formulario mínimo) en vez de mandar a la persona a otra pantalla y que
  // pierda la revisión del documento que tenía a medias.
  const [showNewProfesional, setShowNewProfesional] = useState<"ABOGADO" | "PROCURADOR" | null>(null);
  const [newProfNombre, setNewProfNombre]       = useState("");
  const [newProfApellidos, setNewProfApellidos] = useState("");
  const [creatingProf, setCreatingProf]         = useState(false);
  const [newProfError, setNewProfError]         = useState("");

  const closeNewProfesional = () => {
    setShowNewProfesional(null);
    setNewProfNombre(""); setNewProfApellidos(""); setNewProfError("");
  };

  const createProfesionalRapido = async () => {
    const tipo = showNewProfesional;
    if (!tipo || !newProfNombre.trim()) return;
    setCreatingProf(true); setNewProfError("");
    try {
      const token = await getTokenVerify({ skipCache: true });
      const res = await fetch("/api/directorio", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ tipo, first_name: newProfNombre.trim(), last_name: newProfApellidos.trim() }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("No se pudo crear el registro"));
      const nombreCompleto = `${d.data.first_name || ""} ${d.data.last_name || ""}`.trim();
      if (tipo === "ABOGADO") {
        setAbogadoOptions(prev => [...prev, nombreCompleto]);
        onChange("abogado_propio" as any, nombreCompleto);
      } else {
        setProcuradorOptionsVerify(prev => [...prev, nombreCompleto]);
        onChange("procurador", nombreCompleto);
      }
      closeNewProfesional();
    } catch (e: any) {
      setNewProfError(e.message || t("No se pudo crear el registro"));
    } finally {
      setCreatingProf(false);
    }
  };

  const normalizeImportedName = (value: unknown): string => {
    if (typeof value === "string" || typeof value === "number") {
      const normalized = String(value).trim();
      return normalized === "[object Object]" ? "" : normalized;
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const candidate = obj.nombre ?? obj.name ?? obj.label ?? obj.razon_social ?? obj.value;
      if (typeof candidate === "string" || typeof candidate === "number") {
        const normalized = String(candidate).trim();
        return normalized === "[object Object]" ? "" : normalized;
      }
    }
    return "";
  };
  const normalizeImportedList = (value: unknown): string[] =>
    Array.isArray(value) ? value.map((entry) => normalizeImportedName(entry)).filter(Boolean) : [];

  const previewUrl    = resolveUploadUrl(item.payload?.previewUrl) || "";
  const mimeType      = item.payload?.mimeType || "";
  const textPreview   = String(item.payload?.textPreview || "").trim();
  const userError     = item.payload?.userError || item.error_message;
  const developerError = item.payload?.developerError || null;
  const fileName      = item.payload?.fileName || item.reference || `Documento ${item.row_number}`;

  const safeClienteId        = String(form.cliente_id ?? "");
  const safeClienteNombre    = normalizeImportedName(form.cliente_nombre);
  const safeDescripcion      = String(form.descripcion ?? "");
  const safeContrario           = normalizeImportedName(form.contrario);
  const safeProcurador          = normalizeImportedName(form.procurador);
  const safeAbogadoPropio       = String((form as any).abogado_propio ?? "");
  const safeAbogadoContrario    = String((form as any).abogado_contrario ?? "");
  const safeProcuradorContrario = String((form as any).procurador_contrario ?? "");
  // Valores SIN recortar para los inputs editables en vivo -- normalizeImportedName
  // hace .trim() en cada render, así que si se usaba como value= del input,
  // en cuanto se pulsaba la barra espaciadora (dejando un espacio al final
  // mientras se sigue escribiendo) ese espacio desaparecía de inmediato al
  // volver a renderizar, y por tanto era imposible escribir nombres con
  // espacios a mano. Los "safe*" (recortados) se conservan para el resto de
  // usos (EyeBtn, validaciones, listas derivadas) donde sí interesa el trim.
  const rawClienteNombre = String(form.cliente_nombre ?? "");
  const rawProcurador    = String(form.procurador ?? "");

  const safeJuzgado          = String(form.juzgado ?? "");
  const safeTipoProc         = String(form.tipo_proc ?? "");
  const safeTipoAsunto       = String(form.tipos_asunto ?? "");
  const safeNumAutos         = String(form.num_autos ?? "");
  const safeNig              = String(form.nig ?? "");
  const safeRefExpediente    = String(form.ref_expediente ?? "");
  const safeFechaInicio      = String(form.fecha_inicio ?? "");
  const safeCentro           = String(form.centro ?? "");
  const safeObservaciones    = String(form.observaciones ?? "");
  const safeCuantiaPrincipal = form.cuantia_principal == null ? "" : String(form.cuantia_principal);
  const extractedDemandantes = normalizeImportedList((item.payload?.extractedData as any)?.demandantes);
  const extractedDemandados = normalizeImportedList((item.payload?.extractedData as any)?.demandados);

  const clientOptions = clients.map(c => ({
    value: c.id,
    label: `${c.first_name || ""} ${c.last_name || ""}`.trim() || c.commercial_name || c.nif_cif || "Cliente sin nombre",
  }));
  const selectedClientLabel = clientOptions.find(o => o.value === safeClienteId)?.label || "";
  const clientInputValue    = selectedClientLabel || rawClienteNombre || "";

  // ── Partes: nuestro cliente y la parte contraria según "Representamos a" ──
  // Demandantes y demandados son las partes del procedimiento tal cual; cuál
  // de las dos es NUESTRO CLIENTE lo decide representaA. Antes el cliente era
  // siempre el primer demandante y el contrario siempre los demandados, sin
  // mirar representaA -- al representar a la parte demandada, nuestro
  // cliente acababa guardado como parte contraria.
  const somosDemandantes = representaA === "demandantes";

  // Borradores antiguos sin listas: se reconstruyen desde cliente/contrario
  // en el lado que corresponda.
  const legacyCliente   = clientInputValue ? [clientInputValue] : [];
  const legacyContrario = safeContrario ? safeContrario.split(" | ").filter(Boolean) : [];
  const demandantesList: string[] = Array.isArray(form.demandantes) && form.demandantes.length > 0
    ? form.demandantes as string[]
    : (somosDemandantes ? legacyCliente : legacyContrario);
  const demandadosList: string[] = Array.isArray(form.demandados) && form.demandados.length > 0
    ? form.demandados as string[]
    : (somosDemandantes ? legacyContrario : legacyCliente);

  // Cliente = primera parte de nuestro lado (vinculándolo a un cliente
  // existente si el nombre coincide); contrario = todas las del otro lado.
  const syncCliente = (nombre: string) => {
    const norm = nombre.trim().toLowerCase();
    const match = norm ? clientOptions.find(o => o.label.trim().toLowerCase() === norm) : undefined;
    if (match) { onChange("cliente_id", match.value); onChange("cliente_nombre", match.label); }
    else { onChange("cliente_id", ""); onChange("cliente_nombre", nombre); }
  };
  const syncPartes = (demandantes: string[], demandados: string[], repr: "demandantes" | "demandados") => {
    const nuestras   = repr === "demandantes" ? demandantes : demandados;
    const contrarias = repr === "demandantes" ? demandados : demandantes;
    syncCliente(nuestras.find(n => n.trim()) ?? "");
    onChange("contrario", contrarias.map(n => n.trim()).filter(Boolean).join(" | "));
  };

  const updateDemandantes = (next: string[]) => {
    onChange("demandantes", next);
    syncPartes(next, demandadosList, representaA);
  };
  const updateDemandados = (next: string[]) => {
    onChange("demandados", next);
    syncPartes(demandantesList, next, representaA);
  };

  const handleDemandanteChange = (index: number, value: string) => {
    const next = demandantesList.length ? [...demandantesList] : [""];
    next[index] = value;
    updateDemandantes(next);
  };
  const addDemandante = () => updateDemandantes([...(demandantesList.length ? demandantesList : [""]), ""]);
  const removeDemandante = (index: number) => updateDemandantes(demandantesList.filter((_, i) => i !== index));

  const handleDemandadoChange = (index: number, value: string) => {
    const next = demandadosList.length ? [...demandadosList] : [""];
    next[index] = value;
    updateDemandados(next);
  };
  const addDemandado = () => updateDemandados([...(demandadosList.length ? demandadosList : [""]), ""]);
  const removeDemandado = (index: number) => updateDemandados(demandadosList.filter((_, i) => i !== index));

  // Auto-rellenar abogado/procurador contrario al cambiar representaA. Si el
  // borrador ya lo guardó el usuario (draftEditedAt), NO se rellena al abrir:
  // pisaría lo que ya revisó con lo que extrajo la IA.
  const skipMountAutofill = useRef(!!item.payload?.draftEditedAt);
  useEffect(() => {
    if (skipMountAutofill.current) { skipMountAutofill.current = false; return; }
    // Cambiar de lado intercambia también quién es el cliente y quién la
    // parte contraria (antes solo se cambiaban abogado/procurador).
    syncPartes(demandantesList, demandadosList, representaA);
    const ext = (item.payload?.extractedData as any) || {};
    const aboD  = normalizeImportedName(ext.abogado_demandante);
    const aboDem = normalizeImportedName(ext.abogado_demandado);
    const procD  = normalizeImportedName(ext.procurador_demandante);
    const procDem = normalizeImportedName(ext.procurador_demandado);

    if (representaA === "demandantes") {
      if (procD)   onChange("procurador" as any,           procD);
      if (aboDem)  onChange("abogado_contrario" as any,    aboDem);
      if (procDem) onChange("procurador_contrario" as any, procDem);
    } else {
      if (procDem) onChange("procurador" as any,           procDem);
      if (aboD)    onChange("abogado_contrario" as any,    aboD);
      if (procD)   onChange("procurador_contrario" as any, procD);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [representaA]);

  // Cálculo fecha límite (20 días hábiles)
  const deadlineDate   = addWorkingDays(safeFechaInicio, 20);
  const calendarStrip  = deadlineDate ? buildCalendarStrip(safeFechaInicio, deadlineDate) : [];

  const canAccept = !saving && safeDescripcion.trim() && (safeClienteId || safeClienteNombre.trim());

  const [highlightTerm, setHighlightTerm] = useState<string | null>(null);
  const [forceTextMode, setForceTextMode] = useState(false);
  const textViewRef = useRef<HTMLDivElement>(null);

  const activateHighlight = (term: string) => {
    if (!term.trim() || !textPreview) return;
    setHighlightTerm(term);
    setForceTextMode(true);
    setTimeout(() => {
      const el = textViewRef.current?.querySelector("[data-hl-first]") as HTMLElement | null;
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
  };

  const EyeBtn = ({ term }: { term: string }) => {
    if (!term?.trim() || !textPreview) return null;
    const active = highlightTerm === term && forceTextMode;
    return (
      <button
        type="button"
        title={t("Ver en el documento")}
        onClick={() => activateHighlight(term)}
        className={`inline-flex items-center rounded p-0.5 transition-colors flex-shrink-0 ${
          active ? "text-amber-500 bg-amber-50" : "text-slate-300 hover:text-amber-400 hover:bg-amber-50"
        }`}
      >
        <Eye size={10} />
      </button>
    );
  };

  const renderHighlightedText = (text: string, term: string | null) => {
    if (!term?.trim()) return <>{text}</>;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const parts = text.split(new RegExp(`(${escaped})`, "gi"));
    let first = true;
    return (
      <>
        {parts.map((part, i) => {
          if (part.toLowerCase() === term.toLowerCase()) {
            const isFirst = first;
            first = false;
            return (
              <mark key={i} {...(isFirst ? { "data-hl-first": "true" } : {})}
                className="bg-amber-200 text-amber-900 rounded px-0.5 font-semibold not-italic">
                {part}
              </mark>
            );
          }
          return part;
        })}
      </>
    );
  };

  // Visor del documento
  const renderPreview = () => {
    if (!forceTextMode && mimeType === "application/pdf" && previewUrl) {
      return (
        <div className="relative w-full h-full">
          <iframe title={fileName} src={previewUrl} className="w-full h-full rounded-none border-0 bg-white" />
          {textPreview && (
            <button
              type="button"
              onClick={() => setForceTextMode(true)}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-white/95 border border-slate-200 rounded-lg shadow hover:bg-white transition-colors"
            >
              <Eye size={11} />{" "}{t("Ver texto extraído")}</button>
          )}
        </div>
      );
    }
    if (!forceTextMode && mimeType.startsWith("image/") && previewUrl) {
      return (
        <div className="flex h-full w-full items-center justify-center bg-slate-100 p-6">
          <img src={previewUrl} alt={fileName} className="max-h-full max-w-full rounded-xl object-contain shadow-xl" />
        </div>
      );
    }
    return (
      <div ref={textViewRef} className="h-full overflow-auto p-6">
        <div className="flex items-center justify-between gap-3 mb-4 flex-wrap gap-y-2">
          <p className="text-sm font-semibold text-slate-900">{fileName}</p>
          <div className="flex items-center gap-2">
            {forceTextMode && previewUrl && (mimeType === "application/pdf" || mimeType.startsWith("image/")) && (
              <button
                type="button"
                onClick={() => { setForceTextMode(false); setHighlightTerm(null); }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
              >
                <ArrowLeft size={11} />{" "}{t("Ver documento")}</button>
            )}
            {previewUrl && (
              <a href={previewUrl} target="_blank" rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#ab0433]">
                <ExternalLink size={12} />{" "}{t("Abrir archivo")}</a>
            )}
          </div>
        </div>
        {highlightTerm && (
          <div className="mb-3 flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-lg text-xs font-medium text-amber-800">
            <Eye size={12} />
            <span>{t("Resaltando:")}{" "}<span className="font-bold">"{highlightTerm}"</span></span>
            <button type="button" onClick={() => setHighlightTerm(null)} className="ml-auto text-amber-400 hover:text-amber-700 transition-colors">
              <X size={12} />
            </button>
          </div>
        )}
        <pre className="whitespace-pre-wrap rounded-2xl bg-white border border-slate-200 p-4 text-xs text-slate-700 font-mono leading-relaxed">
          {textPreview
            ? renderHighlightedText(textPreview, highlightTerm)
            : "No hay previsualización disponible para este documento."}
        </pre>
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex flex-col bg-white overflow-hidden">

      {/* ── Cabecera ──────────────────────────────────────────── */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3 bg-white border-b border-slate-200 shadow-sm">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="shrink-0 p-2 bg-red-50 rounded-xl">
            <FolderOpen size={15} className="text-red-600" />
          </div>
          <span className="text-sm font-bold text-slate-900 truncate">{fileName}</span>
        </div>
        <button type="button" onClick={onBack}
          className="shrink-0 p-2 hover:bg-slate-100 rounded-lg transition-colors text-slate-500">
          <X size={18} />
        </button>
      </div>

      {/* ── Contenido principal ────────────────────────────────────── */}
      <div className="flex-1 flex overflow-hidden min-h-0">

        {/* Visor PDF */}
        <div className="min-w-0 basis-[56%] overflow-hidden bg-slate-200">
          {renderPreview()}
        </div>

        {/* Panel de detalles */}
        <div className="min-w-[520px] basis-[44%] shrink-0 border-l border-slate-200 bg-white overflow-y-auto flex flex-col">

          {/* Detalles del documento */}
          <PanelSection title={t("Detalles del documento")}>
            <div className="flex items-center gap-2 text-sm text-slate-600 mt-1">
              <FolderOpen size={13} className="text-slate-400 shrink-0" />
              <span className="truncate font-medium text-slate-800">{fileName}</span>
            </div>
            <div className="flex items-center gap-2 text-sm text-slate-500 mt-2">
              <span className="shrink-0">{t("Recibido el")}</span>
              <input
                type="date"
                value={safeFechaInicio}
                onChange={e => onChange("fecha_inicio", e.target.value)}
                className="ml-auto border border-slate-200 rounded-lg px-2 py-1 text-sm text-slate-700 focus:outline-none focus:border-red-400 bg-white"
              />
            </div>
            {safeFechaInicio && (
              <p className="mt-1 text-xs text-slate-400">{fmtDateHuman(safeFechaInicio)}</p>
            )}
          </PanelSection>

          {/* Fecha límite de respuesta */}
          {deadlineDate && (
            <PanelSection title={t("Fecha límite de respuesta")}>
              <div className="flex items-center justify-between mt-1">
                <span className="text-base font-bold text-slate-900">{fmtDateObj(deadlineDate)}</span>
                <span className="text-xs text-slate-400">{t("20 días hábiles")}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-1">
                {calendarStrip.map((d, i) => (
                  <div key={i}
                    title={d.isDeadline ? t("Fecha límite") : d.isWeekend ? t("Fin de semana") : t("Día hábil")}
                    className={`w-7 h-7 rounded-md flex items-center justify-center text-[11px] font-semibold select-none ${
                      d.isDeadline  ? "bg-[#ab0433] text-white shadow-sm" :
                      d.isWeekend   ? "bg-slate-50 text-slate-300"        :
                                      "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {d.day}
                  </div>
                ))}
              </div>
            </PanelSection>
          )}

          {/* Detalles del procedimiento */}
          <PanelSection title={t("Detalles del procedimiento")}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 mt-1">
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Tipo procedimiento")}{" "}<EyeBtn term={safeTipoProc} /></p>
                <input value={safeTipoProc} onChange={e => onChange("tipo_proc", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Juzgado")}{" "}<EyeBtn term={safeJuzgado} /></p>
                <input value={safeJuzgado} onChange={e => onChange("juzgado", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={lbl}>{t("Tipo expediente")}</p>
                <AppSelect value={String(form.tipo ?? "judicial")} onChange={e => onChange("tipo", e.target.value)}>
                  {Object.entries(TIPOS).map(([v, info]) => <option key={v} value={v}>{info.label}</option>)}
                </AppSelect>
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Tipo asunto")}{" "}<EyeBtn term={safeTipoAsunto} /></p>
                <input value={safeTipoAsunto} onChange={e => onChange("tipos_asunto", e.target.value)} className={inp} placeholder={t("Civil, Penal…")} />
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("NIG")}{" "}<EyeBtn term={safeNig} /></p>
                <input value={safeNig} onChange={e => onChange("nig", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Núm. procedimiento")}{" "}<EyeBtn term={safeNumAutos} /></p>
                <input value={safeNumAutos} onChange={e => onChange("num_autos", e.target.value)} className={inp} />
              </div>
            </div>
          </PanelSection>

          {/* Descripción */}
          <PanelSection title={t("Descripción del expediente")}>
            <div className="mt-1">
              <p className={`${lbl} flex items-center gap-1 mb-1`}>{t("Descripción")}{" "}<EyeBtn term={safeDescripcion} /></p>
              <input value={safeDescripcion} onChange={e => onChange("descripcion", e.target.value)} className={inp}
                placeholder={t("Resumen del expediente…")} />
            </div>
          </PanelSection>

          <PanelSection title={t("Representación del despacho")}>
            <div className="grid grid-cols-2 gap-3 mt-1">
              <button
                type="button"
                onClick={() => onChangeRepresentaA("demandantes")}
                className={`rounded-xl border px-3 py-3 text-left transition-colors ${
                  representaA === "demandantes"
                    ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <p className="text-sm font-semibold">{t("Representamos a demandantes")}</p>
                <p className="mt-1 text-xs opacity-80">
                  {extractedDemandantes.length ? extractedDemandantes.join(" | ") : t("Sin demandantes detectados")}
                </p>
              </button>
              <button
                type="button"
                onClick={() => onChangeRepresentaA("demandados")}
                className={`rounded-xl border px-3 py-3 text-left transition-colors ${
                  representaA === "demandados"
                    ? "border-red-300 bg-red-50 text-red-800"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <p className="text-sm font-semibold">{t("Representamos a demandados")}</p>
                <p className="mt-1 text-xs opacity-80">
                  {extractedDemandados.length ? extractedDemandados.join(" | ") : t("Sin demandados detectados")}
                </p>
              </button>
            </div>
          </PanelSection>

          {/* Demandantes / Demandados: el lado que representamos es nuestro
              cliente (azul, con sugerencias de clientes existentes); el otro
              es la parte contraria (rojo). */}
          <datalist id={`doc-import-clients-${item.id}`}>
            {clientOptions.map(o => <option key={o.value} value={o.label} />)}
          </datalist>
          <datalist id={`doc-import-contrarios-${item.id}`}>
            {contrarioOptionsVerify.map(n => <option key={n} value={n} />)}
          </datalist>
          {([
            { titulo: "Demandantes", lista: demandantesList, nuestro: somosDemandantes,
              onEdit: handleDemandanteChange, onAdd: addDemandante, onRemove: removeDemandante },
            { titulo: "Demandados", lista: demandadosList, nuestro: !somosDemandantes,
              onEdit: handleDemandadoChange, onAdd: addDemandado, onRemove: removeDemandado },
          ]).map(lado => (
            <PanelSection
              key={lado.titulo}
              title={lado.titulo}
              onAdd={lado.onAdd}
              titleExtra={
                <span className="inline-flex items-center gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    lado.nuestro ? "bg-blue-50 text-blue-700 border border-blue-200" : "bg-red-50 text-red-700 border border-red-200"
                  }`}>
                    {lado.nuestro ? t("Nuestro cliente") : t("Parte contraria")}
                  </span>
                  <EyeBtn term={lado.lista.filter(Boolean).join(" ")} />
                </span>
              }
            >
              {(lado.lista.length ? lado.lista : [""]).map((name, i) => (
                <PartyRow
                  key={i}
                  color={lado.nuestro ? "blue" : "red"}
                  value={name}
                  list={lado.nuestro ? `doc-import-clients-${item.id}` : `doc-import-contrarios-${item.id}`}
                  onChange={v => lado.onEdit(i, v)}
                  onRemove={lado.lista.length > 1 ? () => lado.onRemove(i) : undefined}
                />
              ))}
            </PanelSection>
          ))}

          {/* Abogados y Procuradores */}
          <PanelSection title={t("Abogados y Procuradores")}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-3 mt-2">

              {/* Abogado propio — sugerencias del Directorio de Profesionales */}
              <div>
                <p className={`${lbl} flex items-center gap-1`}>
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" />{t("Abogado propio")}</p>
                {showNewProfesional === "ABOGADO" ? (
                  <div className="mt-1 space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2">
                    <input autoFocus value={newProfNombre} onChange={e => setNewProfNombre(e.target.value)}
                      placeholder={t("Nombre")} className={inp} />
                    <input value={newProfApellidos} onChange={e => setNewProfApellidos(e.target.value)}
                      placeholder={t("Apellidos")} className={inp} />
                    {newProfError && <p className="text-xs text-red-600">{newProfError}</p>}
                    <div className="flex gap-1.5">
                      <button type="button" disabled={creatingProf || !newProfNombre.trim()} onClick={createProfesionalRapido}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {creatingProf ? t("Creando…") : t("Crear abogado")}
                      </button>
                      <button type="button" onClick={closeNewProfesional}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-white">{t("Cancelar")}</button>
                    </div>
                  </div>
                ) : (
                  <PersonSuggestInput
                    value={safeAbogadoPropio}
                    onChange={v => onChange("abogado_propio" as any, v)}
                    options={abogadoOptions}
                    placeholder={t("Nombre del abogado…")}
                    onCreateNew={() => setShowNewProfesional("ABOGADO")}
                    createLabel="Crear nuevo abogado"
                  />
                )}
              </div>

              {/* Abogado contrario */}
              <div>
                <p className={`${lbl} flex items-center gap-1`}>
                  <span className="inline-block w-2 h-2 rounded-full bg-red-400 shrink-0" />{t("Abogado contrario")}{" "}<EyeBtn term={safeAbogadoContrario} />
                </p>
                <div className="mt-1">
                  <ProfesionalInput tipo="ABOGADO" value={safeAbogadoContrario}
                    onChange={v => onChange("abogado_contrario" as any, v)}
                    options={abogadoOptions} onCreated={n => setAbogadoOptions(p => [...p, n])}
                    placeholder={t("Nombre del abogado contrario…")} />
                </div>
              </div>

              {/* Procurador propio */}
              <div>
                <p className={`${lbl} flex items-center gap-1`}>
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 shrink-0" />{t("Procurador propio")}{" "}<EyeBtn term={safeProcurador} />
                </p>
                {showNewProfesional === "PROCURADOR" ? (
                  <div className="mt-1 space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/50 p-2">
                    <input autoFocus value={newProfNombre} onChange={e => setNewProfNombre(e.target.value)}
                      placeholder={t("Nombre")} className={inp} />
                    <input value={newProfApellidos} onChange={e => setNewProfApellidos(e.target.value)}
                      placeholder={t("Apellidos")} className={inp} />
                    {newProfError && <p className="text-xs text-red-600">{newProfError}</p>}
                    <div className="flex gap-1.5">
                      <button type="button" disabled={creatingProf || !newProfNombre.trim()} onClick={createProfesionalRapido}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
                        {creatingProf ? t("Creando…") : t("Crear procurador")}
                      </button>
                      <button type="button" onClick={closeNewProfesional}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-white">{t("Cancelar")}</button>
                    </div>
                  </div>
                ) : (
                  <PersonSuggestInput
                    value={rawProcurador}
                    onChange={v => onChange("procurador", v)}
                    options={procuradorOptionsVerify}
                    placeholder={t("Nombre del procurador propio…")}
                    onCreateNew={() => setShowNewProfesional("PROCURADOR")}
                    createLabel="Crear nuevo procurador"
                  />
                )}
              </div>

              {/* Procurador contrario */}
              <div>
                <p className={`${lbl} flex items-center gap-1`}>
                  <span className="inline-block w-2 h-2 rounded-full bg-red-400 shrink-0" />{t("Procurador contrario")}{" "}<EyeBtn term={safeProcuradorContrario} />
                </p>
                <div className="mt-1">
                  <ProfesionalInput tipo="PROCURADOR" value={safeProcuradorContrario}
                    onChange={v => onChange("procurador_contrario" as any, v)}
                    options={procuradorOptionsVerify} onCreated={n => setProcuradorOptionsVerify(p => [...p, n])}
                    placeholder={t("Nombre del procurador contrario…")} />
                </div>
              </div>

            </div>
          </PanelSection>

          {/* Campos adicionales */}
          <PanelSection title={t("Más datos")}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 mt-1">
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Ref. expediente")}{" "}<EyeBtn term={safeRefExpediente} /></p>
                <input value={safeRefExpediente} onChange={e => onChange("ref_expediente", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Cuantía principal")}{" "}<EyeBtn term={safeCuantiaPrincipal} /></p>
                <input type="number" value={safeCuantiaPrincipal} onChange={e => onChange("cuantia_principal", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={`${lbl} flex items-center gap-1`}>{t("Centro")}{" "}<EyeBtn term={safeCentro} /></p>
                <input value={safeCentro} onChange={e => onChange("centro", e.target.value)} className={inp} />
              </div>
              <div>
                <p className={lbl}>{t("Estado")}</p>
                <AppSelect value={String(form.estado ?? "abierto")} onChange={e => onChange("estado", e.target.value)}>
                  {Object.entries(ESTADOS).map(([v, info]) => <option key={v} value={v}>{info.label}</option>)}
                </AppSelect>
              </div>
              <div className="col-span-2">
                <p className={lbl}>{t("Observaciones")}</p>
                <textarea value={safeObservaciones} onChange={e => onChange("observaciones", e.target.value)}
                  className={`${inp} min-h-[72px] resize-y`} />
              </div>
            </div>
          </PanelSection>

          {/* Errores de lectura */}
          {(userError || developerError || error) && (
            <div className="border-t border-amber-200 bg-amber-50 p-4 space-y-3">
              {(error || userError) && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 mb-1">{t("Aviso de lectura")}</p>
                  <p className="text-xs text-amber-900">{error || userError}</p>
                </div>
              )}
              {developerError && (
                <details className="text-xs">
                  <summary className="font-semibold text-slate-500 cursor-pointer">{t("Detalle técnico")}</summary>
                  <pre className="mt-1 whitespace-pre-wrap text-slate-600 bg-white rounded-lg p-2 border border-slate-200">{developerError}</pre>
                </details>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Barra inferior ─────────────────────────────────────────── */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-3 bg-white border-t border-slate-200">
        <button type="button" onClick={onBack}
          className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-colors">{t("Cancelar")}</button>
        <button type="button" onClick={onAccept} disabled={!canAccept}
          className={`inline-flex items-center gap-2 px-5 py-2 text-sm font-bold rounded-xl transition-all ${
            canAccept
              ? "bg-[#ab0433] text-white shadow-md shadow-red-200 hover:bg-[#8f0329] active:scale-[0.98]"
              : "bg-slate-200 text-slate-400 cursor-not-allowed"
          }`}
        >
          {saving ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}
          {saving ? t("Creando expediente…") : t("Crear expediente")}
        </button>
      </div>
    </div>
  , document.body);
}


function ImportStep({
  step,
  label,
  active = false,
  completed = false,
  first = false,
  last = false,
  icon: _icon,
  connector: _connector,
}: {
  step: number;
  label: string;
  active?: boolean;
  completed?: boolean;
  first?: boolean;
  last?: boolean;
  icon?: any;
  connector?: boolean;
}) {
  return (
    <div className={`relative z-10 flex items-center gap-3 bg-white ${
      first ? "pr-4" : last ? "pl-4" : "px-4"
    }`}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${
        completed
          ? "bg-emerald-500 text-white shadow-md shadow-emerald-200"
          : active
          ? "bg-red-600 text-white shadow-md shadow-red-500/30"
          : "bg-slate-50 border-2 border-slate-200 text-slate-400"
      }`}>
        {completed ? <Check size={13} /> : step}
      </div>
      <span className={`text-sm font-bold hidden sm:block whitespace-nowrap ${
        completed ? "text-emerald-600" : active ? "text-slate-800" : "text-slate-400"
      }`}>{label}</span>
    </div>
  );
}

function Th({ label, sk, sort, dir, onSort, className = "" }: {
  label: string; sk?: SortKey; sort: SortKey; dir: SortDir;
  onSort: (k: SortKey) => void; className?: string;
}) {
  const active = sk && sort === sk;
  return (
    <th
      onClick={() => sk && onSort(sk)}
      className={`px-3 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-widest select-none whitespace-nowrap ${sk ? "cursor-pointer hover:text-slate-600" : ""} ${className}`}
    >
      <span className="flex items-center gap-1">
        {label}
        {sk && (
          <span className={active ? "text-red-500" : "text-slate-200"}>
            {active && dir === "asc" ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </span>
        )}
      </span>
    </th>
  );
}

// ── DocumentImportHistoryView ─────────────────────────────────────────────
function DocumentImportHistoryView({
  history,
  loading,
  error,
  onBack,
  onReload,
  onReviewBatch,
  onDeleteBatch,
}: {
  history: ImportBatch[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onReload: () => void;
  onReviewBatch: (batch: ImportBatch) => void;
  onDeleteBatch: (batchId: string) => void;
}) {
  return (
    <div className="flex-1 h-full min-h-0 flex flex-col overflow-hidden animate-page-in">

      {/* Header */}
      <div className="flex-shrink-0 px-6 lg:px-10 py-6 border-b border-slate-200 bg-white animate-card-in">
        <div className="flex flex-col gap-3">
          <button
            onClick={onBack}
            className="w-max inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all shadow-sm"
          >
            <ChevronLeft size={13} />{t("Volver a Importar")}</button>
          <div>
            <h1 className="text-2xl font-extrabold text-slate-800 leading-tight">{t("Historial de importaciones")}</h1>
            <p className="text-sm text-slate-500 mt-1">{t("Todos los lotes importados desde documentos.")}</p>
          </div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex-shrink-0 px-6 lg:px-10 py-3 border-b border-slate-100 bg-slate-50/80 flex items-center justify-between animate-card-in-1">
        <p className="text-sm font-semibold text-slate-700">
          {loading ? t("Cargando...") : t("{length} lote{v} registrado{v2}", { length: history.length, v: history.length !== 1 ? "s" : "", v2: history.length !== 1 ? "s" : "" })}
        </p>
        <button
          onClick={onReload}
          className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-all shadow-sm"
        >
          <RefreshCw size={12} className="text-slate-400" />{t("Actualizar")}</button>
      </div>

      {error && (
        <div className="peligro flex-shrink-0 px-6 lg:px-10 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* List */}
      <div className="modules-scrollbar flex-1 min-h-0 overflow-y-auto bg-[#f4f6f8] p-6 lg:p-10 animate-card-in-2">
        {loading ? (
          <div className="flex items-center justify-center gap-3 text-sm text-slate-400 py-20">
            <Loader2 size={18} className="animate-spin" />{t("Cargando historial...")}</div>
        ) : history.length === 0 ? (
          <div className="text-sm text-slate-400 py-20 text-center">{t("Aún no hay importaciones documentales registradas.")}</div>
        ) : (
          <div className="flex flex-col gap-3 max-w-3xl mx-auto">
            {history.map((batch) => (
              <div key={batch.id} className="bg-white border border-slate-200 px-5 py-4 rounded-xl shadow-sm flex items-center justify-between group hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0 border ${
                    batch.status === "completed"
                      ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                      : batch.status === "failed"
                      ? "bg-red-50 text-red-500 border-red-100"
                      : "bg-amber-50 text-amber-600 border-amber-100"
                  }`}>
                    <FileText size={16} />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <p className="text-sm font-bold text-slate-800 truncate">{batch.file_name}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {new Date(batch.created_at).toLocaleString("es-ES")}
                      {" · "}
                      <span className="font-medium text-slate-700">{batch.completed_count}/{batch.total_count}{" "}{t("creados")}</span>
                      {batch.error_count > 0 && (
                        <span className="text-rose-500 ml-1">· {batch.error_count}{" "}{t("error")}{batch.error_count !== 1 ? t("es") : ""}</span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 pl-4 flex-shrink-0">
                  <button
                    onClick={() => onReviewBatch(batch)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-100 transition-colors"
                  >
                    <Eye size={12} />{t("Revisar")}</button>
                  <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-md border ${
                    batch.status === "completed" ? "bg-emerald-50 text-emerald-700 border-emerald-100"
                    : batch.status === "failed" ? "bg-red-50 text-red-700 border-red-100"
                    : "bg-amber-50 text-amber-700 border-amber-200"
                  }`}>
                    {batchStatusLabel(batch.status)}
                  </span>
                  <button
                    onClick={() => onDeleteBatch(batch.id)}
                    title={t("Eliminar del historial")}
                    className="peligro p-1.5 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── Dropdown de campo de filtro ──────────────────────────────
function FieldDropdown({ value, onChange, options }: {
  value: string;
  onChange: (val: string) => void;
  options: { value: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const selected = options.find(o => o.value === value);

  useEffect(() => {
    if (!open) return;
    const handle = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  const handleOpen = () => {
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + window.scrollY + 4, left: r.left + window.scrollX, width: r.width });
    }
    setOpen(o => !o);
  };

  return (
    <div className="relative h-full shrink-0">
      <button
        ref={btnRef}
        type="button"
        onClick={handleOpen}
        className={`flex h-full items-center gap-1.5 text-xs rounded-l-lg px-2.5 min-w-[160px] transition-colors select-none focus:outline-none ${open ? "bg-slate-50 text-slate-700" : "bg-transparent text-slate-600 hover:bg-slate-50"}`}
      >
        <span className="flex-1 text-left truncate">{selected?.label ?? t("Elegir…")}</span>
        <ChevronDown size={11} className={`shrink-0 text-slate-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>
      {open && createPortal(
        <ul
          style={{ top: pos.top, left: pos.left, minWidth: pos.width }}
          className="fixed z-[9999] w-52 rounded-2xl border border-slate-100 bg-white shadow-2xl py-1.5 overflow-hidden"
        >
          {options.map(o => (
            <li
              key={o.value}
              onMouseDown={e => { e.preventDefault(); onChange(o.value); setOpen(false); }}
              className={`px-3.5 py-1.5 text-xs cursor-pointer transition-colors ${o.value === value ? "bg-red-50 text-red-600 font-semibold" : "text-slate-600 hover:bg-slate-50"}`}
            >
              {o.label}
            </li>
          ))}
        </ul>,
        document.body
      )}
    </div>
  );
}

// ── Fila de filtro ─────────────────────────────────────────────
function FilterRow({
  filter, onChange, onRemove, canRemove, inputRef,
}: {
  filter: ActiveFilter;
  onChange: (id: number, patch: Partial<ActiveFilter>) => void;
  onRemove: (id: number) => void;
  canRemove: boolean;
  inputRef?: React.RefObject<HTMLInputElement>;
}) {
  return (
    <div className="flex h-8 min-w-0 w-full sm:w-auto items-center rounded-lg border border-slate-200 bg-white shadow-sm transition-colors focus-within:border-red-400">
      <FieldDropdown
        value={filter.field}
        onChange={val => onChange(filter.id, { field: val, value: "" })}
        options={FILTER_FIELDS}
      />
      <div className="h-4 w-px shrink-0 bg-slate-200" />
      <input
        ref={inputRef}
        value={filter.value}
        onChange={e => onChange(filter.id, { value: e.target.value })}
        placeholder={t("Buscar...")}
        className="h-full min-w-0 flex-1 sm:flex-none sm:w-48 border-0 bg-transparent px-2.5 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-0"
      />
      {canRemove && (
        <>
          <div className="h-4 w-px shrink-0 bg-slate-200" />
          <button
            onClick={() => onRemove(filter.id)}
            title={t("Quitar filtro")}
            className="peligro flex h-full items-center px-2 text-slate-300 hover:text-red-500 transition-colors"
          >
            <X size={12} />
          </button>
        </>
      )}
    </div>
  );
}




// ── Modal Configuración de Numeración ─────────────────────────
function CounterConfigModal({ onClose, getToken }: { onClose: () => void; getToken: () => Promise<string | null> }) {
  const currentYear = new Date().getFullYear();
  const [years, setYears] = useState<number[]>([currentYear]);
  const [yearsLoading, setYearsLoading] = useState(true);
  const [selectedAnio, setSelectedAnio] = useState<number>(currentYear);
  // Keep a stable ref so effects don't re-fire when the parent re-renders
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;

  // Datos del año seleccionado (cargados on demand)
  const [yearData, setYearData] = useState<any | null>(null);
  const [yearLoading, setYearLoading] = useState(false);

  const [autoFill,    setAutoFill]    = useState(true);
  const [generalNum,  setGeneralNum]  = useState("1");
  const [useOverride, setUseOverride] = useState(false);
  const [overrideNum, setOverrideNum] = useState("");
  const [formError,   setFormError]   = useState("");
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  // Carga rápida de la lista de años
  useEffect(() => {
    (async () => {
      setYearsLoading(true);
      try {
        const token = await getTokenRef.current();
        const res = await fetch("/api/expedientes/counter-config", { headers: { Authorization: `Bearer ${token}` } });
        const d = await res.json();
        if (res.ok && d.data?.length) setYears(d.data);
      } finally { setYearsLoading(false); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Carga de datos del año seleccionado (lazy)
  useEffect(() => {
    setYearData(null);
    setFormError("");
    setYearLoading(true);
    (async () => {
      try {
        const token = await getTokenRef.current();
        const res = await fetch(`/api/expedientes/counter-config/${selectedAnio}`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await res.json();
        if (res.ok && d.data) {
          setYearData(d.data);
          setAutoFill(d.data.auto_fill !== false);
          setGeneralNum(String(d.data.min_num ?? 1));
          setUseOverride(d.data.override_next != null);
          setOverrideNum(d.data.override_next != null ? String(d.data.override_next) : "");
        } else {
          setAutoFill(true); setGeneralNum("1"); setUseOverride(false); setOverrideNum("");
        }
      } finally { setYearLoading(false); }
    })();
  }, [selectedAnio]); // getToken omitted intentionally — stable via ref

  const handleAccept = async () => {
    setFormError("");
    const mn = Number(generalNum);
    if (!Number.isInteger(mn) || mn < 1) { setFormError(t("El número mínimo debe ser un entero >= 1")); return; }
    if (useOverride) {
      const ov = Number(overrideNum);
      if (!Number.isInteger(ov) || ov < 1) { setFormError(t("El número específico debe ser un entero >= 1")); return; }
    }
    setSaving(true);
    try {
      const token = await getTokenRef.current();
      const res = await fetch("/api/expedientes/counter-config", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ anio: selectedAnio, min_num: mn, auto_fill: autoFill, override_next: useOverride ? Number(overrideNum) : null }),
      });
      if (!res.ok) { const d = await res.json(); setFormError(d.error || t("Error al guardar")); return; }
      setSavedOk(true);
      setTimeout(() => setSavedOk(false), 2500);
      // Refrescar datos del año
      const token2 = await getTokenRef.current();
      const res2 = await fetch(`/api/expedientes/counter-config/${selectedAnio}`, { headers: { Authorization: `Bearer ${token2}` } });
      const d2 = await res2.json();
      if (res2.ok && d2.data) setYearData(d2.data);
    } finally { setSaving(false); }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 bg-slate-950/40 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden">

        {/* Header Vantia */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
              <Hash size={15} className="text-[#ab0433]" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">{t("Configurar numeración")}</h2>
              <p className="text-xs text-slate-400">{t("Gestión de contadores de expedientes por ejercicio")}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
            <X size={16} />
          </button>
        </div>

        {/* Cuerpo: panel izquierdo + contenido */}
        <div className="flex" style={{ minHeight: 360 }}>

          {/* Panel izquierdo — años */}
          <div className="w-36 shrink-0 border-r border-slate-100 bg-slate-50 flex flex-col">
            <div className="px-3 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-widest border-b border-slate-100">{t("Ejercicio")}</div>
            {yearsLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 size={14} className="animate-spin text-slate-300" />
              </div>
            ) : years.map(yr => (
              <button key={yr} type="button" onClick={() => setSelectedAnio(yr)}
                className={`text-left px-4 py-3 text-sm font-semibold border-b border-slate-100 transition-colors ${
                  selectedAnio === yr
                    ? "bg-[#ab0433] text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}>
                {yr}
              </button>
            ))}
          </div>

          {/* Panel derecho — configuración */}
          <div className="flex-1 p-6 space-y-5">
            <div>
              <p className="text-sm font-bold text-slate-800">{t("Contadores")}</p>
              <p className="text-xs text-slate-500 mt-1">{t("Establece la numeración automática para los expedientes del ejercicio")}{" "}<strong>{selectedAnio}</strong>.
              </p>
            </div>

            {yearLoading ? (
              <div className="flex items-center gap-2 text-slate-400 py-4">
                <Loader2 size={15} className="animate-spin" />
                <span className="text-sm">{t("Cargando...")}</span>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Stats del año */}
                {yearData && (
                  <div className="flex flex-wrap gap-2">
                    <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 text-slate-600 font-medium">
                      {yearData.used_count}{" "}{t("expediente")}{yearData.used_count !== 1 ? "s" : ""}{" "}{t("en")}{" "}{selectedAnio}
                    </span>
                    <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">{t("Próximo:")}{" "}{yearData.next_num}
                    </span>
                    {yearData.gaps?.length > 0 ? (
                      <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200">
                        {yearData.gaps.length}{" "}{t("hueco")}{yearData.gaps.length !== 1 ? "s" : ""}: {yearData.gaps.slice(0, 6).join(", ")}{yearData.gaps.length > 6 ? "…" : ""}
                      </span>
                    ) : yearData.used_count > 0 ? (
                      <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-50 text-slate-400 border border-slate-200">{t("Sin huecos")}</span>
                    ) : null}
                  </div>
                )}

                {/* Checkbox automático */}
                <label className="flex items-start gap-3 cursor-pointer rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 hover:bg-slate-100 transition-colors">
                  <input type="checkbox" checked={autoFill} onChange={e => setAutoFill(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-[#ab0433] cursor-pointer shrink-0" />
                  <div>
                    <span className="text-sm font-semibold text-slate-800">{t("Calcular los Contadores de Forma Automática")}</span>
                    <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">{t("(El contador busca el")}{" "}<strong>{t("primer número libre")}</strong>{t(", rellenando huecos si se han borrado expedientes)")}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{t("Esta opción afecta al contador de expedientes de este ejercicio.")}</p>
                  </div>
                </label>

                {/* Contador de Expedientes */}
                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100">
                    <p className="text-[11px] font-bold text-[#ab0433] uppercase tracking-widest">{t("Contador de Expedientes")}</p>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                        <input type="radio" name={`mode-${selectedAnio}`} checked={!useOverride} onChange={() => setUseOverride(false)}
                          className="w-4 h-4 accent-[#ab0433]" />
                        <span className="text-sm text-slate-700 font-medium">{t("General")}</span>
                      </label>
                      <input type="number" min="1" step="1" value={generalNum}
                        onChange={e => setGeneralNum(e.target.value)}
                        className="w-24 text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-right focus:outline-none focus:ring-1 focus:ring-[#ab0433] shadow-sm" />
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                        <input type="radio" name={`mode-${selectedAnio}`} checked={useOverride} onChange={() => setUseOverride(true)}
                          className="w-4 h-4 accent-[#ab0433]" />
                        <span className="text-sm text-slate-700 font-medium">{t("Número específico")}</span>
                      </label>
                      <input type="number" min="1" step="1" value={overrideNum}
                        onChange={e => setOverrideNum(e.target.value)}
                        disabled={!useOverride} placeholder="—"
                        className="w-24 text-sm border border-slate-200 rounded-lg px-3 py-1.5 bg-white text-right focus:outline-none focus:ring-1 focus:ring-[#ab0433] shadow-sm disabled:bg-slate-50 disabled:text-slate-300" />
                    </div>
                    {useOverride && (
                      <p className="text-xs text-amber-700 bg-amber-50 rounded-lg border border-amber-200 px-3 py-2">{t("El próximo expediente usará este número exacto (uso único — después vuelve al modo automático).")}</p>
                    )}
                  </div>
                </div>

                {formError && (
                  <p className="peligro text-xs text-red-600 font-medium flex items-center gap-1.5">
                    <AlertCircle size={12} /> {formError}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer con botones */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-slate-100 bg-slate-50">
          <p className="text-xs text-slate-400">{t("Los cambios se aplican al siguiente expediente creado")}</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors">{t("Cancelar")}</button>
            <button type="button" onClick={handleAccept} disabled={saving || yearLoading}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#ab0433] text-white text-sm font-bold hover:bg-[#92042c] disabled:opacity-50 transition-colors shadow-sm">
              {saving ? <Loader2 size={13} className="animate-spin" /> : savedOk ? <CheckCircle2 size={13} /> : null}
              {savedOk ? t("Guardado") : t("Aceptar")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ── Componente principal ───────────────────────────────────────
export default function ExpedienteList() {
  const { getToken, userId: authUserId } = useAuth();
  const { setProcessing: setDocumentProcessingIndicator } = useDocumentProcessing();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [expedientes, setExpedientes] = useState<any[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshSpin, setRefreshSpin] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Filtros
  const [filters, setFilters] = useState<ActiveFilter[]>([
    { id: nextId++, field: "any", value: "" },
  ]);
  const firstInputRef = useRef<HTMLInputElement>(null);

  // Ordenación
  const [sort, setSort] = useState<SortKey>("anio");
  const [dir,  setDir]  = useState<SortDir>("desc");

  // Modal
  const [showModal, setShowModal] = useState(false);
  const [editItem,  setEditItem]  = useState<any>(null);
  const [saving,    setSaving]    = useState(false);
  const [clientes,  setClientes]  = useState<any[]>([]);

  // Abrir vista correspondiente si la URL contiene ?nuevo=1 / ?mode=csv / ?mode=docs
  useEffect(() => {
    const mode = searchParams.get("mode");
    if (searchParams.get("nuevo") === "1") {
      setEditItem(null);
      setSaveError(null);
      setShowModal(true);
      setSearchParams(prev => { prev.delete("nuevo"); return prev; }, { replace: true });
    } else if (mode === "csv") {
      setViewMode("csvImport");
      setSearchParams(prev => { prev.delete("mode"); return prev; }, { replace: true });
    } else if (mode === "docs") {
      setViewMode("documentImport");
      setSearchParams(prev => { prev.delete("mode"); return prev; }, { replace: true });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Confirmación borrado + undo
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // "Dar de baja" archiva (estado=archivado) en vez de borrar físicamente el
  // registro -- así el expediente sigue existiendo para consultarlo/recuperarlo
  // más allá de los 15s de deshacer del toast, en vez de perderse para siempre.
  const fetchExpedientesRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});
  const { pending: pendingDelete, startDelete, undo: undoDelete, dismiss: dismissDelete } = useUndoDelete<any>({
    onDelete: async (id: string) => {
      const token = await getToken({ skipCache: true });
      await comprobarBorrado(await fetch(`/api/expedientes/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ estado: "archivado" }),
      }));
      void fetchExpedientesRef.current(true);
    },
    onError: () => { void fetchExpedientesRef.current(true); },
    ocultarDespues: false,
  });

  // Borrado masivo (misma logica de deshacer que el borrado individual, ids
  // van concatenados por "," ya que useUndoDelete solo trackea un id de tipo string)
  const { pending: pendingBulkDelete, startDelete: startBulkDelete, undo: undoBulkDelete, dismiss: dismissBulkDelete } = useUndoDelete<any[]>({
    onDelete: async (idsJoined: string) => {
      const token = await getToken({ skipCache: true });
      const res = await Promise.all(idsJoined.split(",").map(id =>
        fetch(`/api/expedientes/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ estado: "archivado" }),
        })
      ));
      void fetchExpedientesRef.current(true);
      const fallos = res.filter((r) => !r.ok && r.status !== 404);
      if (fallos.length) {
        await comprobarBorrado(fallos[0]).catch((e) => {
          throw new Error(fallos.length === 1 ? e.message : t("{n} no se pudieron archivar: {motivo}", { n: fallos.length, motivo: e.message }));
        });
      }
    },
    onError: () => { void fetchExpedientesRef.current(true); },
    ocultarDespues: false,
  });

  // Vistas
  const isMobile = useIsMobile();
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  // La barra de herramientas de arriba (Baja/Modificar/Correo/...) actúa sobre
  // "selected" (una sola fila), algo distinto de "selectedIds" (checkboxes de
  // selección múltiple). Si no se limpia "selected" al entrar en multiselect,
  // esos botones se quedan activos sobre una fila que ya no se ve marcada en
  // la tabla -- fácil confundirse y accionar sobre el expediente equivocado.
  const switchView = (v: ViewMode) => {
    setViewMode(v);
    if (v !== "multiselect") setSelectedIds(new Set());
    else setSelected(null);
  };

  // En móvil la tabla densa (min-w 1100px) no cabe: forzamos la vista de tarjetas.
  useEffect(() => {
    if (isMobile && viewMode === "list") setViewMode("detail");
  }, [isMobile, viewMode]);
  // En pantallas medianas la tabla (1100 px) no cabe sin desplazarse de lado:
  // se empieza en tarjetas, aunque se puede volver a la tabla con su botón.
  useEffect(() => {
    if (typeof window !== "undefined" && window.innerWidth < 1180 && !isMobile) setViewMode((v) => (v === "list" ? "detail" : v));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const PAGE_SIZE = 12;
  const [currentPage, setCurrentPage] = useState(1);

  // Multiselect
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkStateLoading, setBulkStateLoading] = useState(false);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  useEffect(() => {
    const open = !!deleteId || bulkDeleteConfirm;
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [deleteId, bulkDeleteConfirm]);
  const [showBulkStateMenu, setShowBulkStateMenu] = useState(false);
  const bulkStateMenuRef = useRef<HTMLDivElement>(null);

  const toggleSelectId = (id: string) => setSelectedIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });
  const selectAll = () => setSelectedIds(new Set(filtered.map(e => e.id)));
  const deselectAll = () => setSelectedIds(new Set());

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    const items = expedientes.filter(e => selectedIds.has(e.id));
    setBulkDeleteConfirm(false);
    setExpedientes(prev => prev.filter(e => !selectedIds.has(e.id)));
    setSelectedIds(new Set());
    startBulkDelete(ids.join(","), items);
  };

  const handleUndoBulkDelete = () => {
    const items = undoBulkDelete();
    if (items) setExpedientes(prev => [...prev, ...items]);
  };

  // Borrado definitivo (sin deshacer) -- solo actúa sobre los expedientes YA
  // archivados dentro de la selección, aunque haya otros mezclados.
  const [hardDeleteConfirm, setHardDeleteConfirm] = useState(false);
  const [hardDeleteLoading, setHardDeleteLoading] = useState(false);
  const handleBulkHardDelete = async () => {
    const ids = Array.from(selectedIds).filter(id => expedientes.find(e => e.id === id)?.estado === "archivado");
    if (!ids.length) { setHardDeleteConfirm(false); return; }
    setHardDeleteLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await Promise.all(ids.map(id =>
        fetch(`/api/expedientes/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } })
      ));
      // Solo se quitan de la lista los que el servidor ha borrado de verdad.
      const borrados = ids.filter((_, i) => res[i].ok || res[i].status === 404);
      const fallos = res.filter((r) => !r.ok && r.status !== 404);
      setExpedientes(prev => prev.filter(e => !borrados.includes(e.id)));
      setSelectedIds(new Set(ids.filter((id) => !borrados.includes(id))));
      setHardDeleteConfirm(false);
      if (fallos.length) {
        await comprobarBorrado(fallos[0]).catch((e) => aviso.error(fallos.length === 1 ? e.message : t("{n} no se pudieron eliminar: {motivo}", { n: fallos.length, motivo: e.message })));
      }
    } catch (e: any) { aviso.error(e?.message || t("No se pudo eliminar.")); } finally { setHardDeleteLoading(false); }
  };

  // Quitar de archivado (restaura a "abierto") -- igual, solo afecta a los
  // archivados dentro de la selección.
  const [unarchiveLoading, setUnarchiveLoading] = useState(false);
  const handleBulkUnarchive = async () => {
    const ids = Array.from(selectedIds).filter(id => expedientes.find(e => e.id === id)?.estado === "archivado");
    if (!ids.length) return;
    setUnarchiveLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      await Promise.all(ids.map(id =>
        fetch(`/api/expedientes/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ estado: "abierto" }),
        })
      ));
      setExpedientes(prev => prev.map(e => ids.includes(e.id) ? { ...e, estado: "abierto" } : e));
      setSelectedIds(new Set());
    } catch { /* ignore */ } finally { setUnarchiveLoading(false); }
  };

  // Asociar en bloque: relaciona entre sí TODOS los expedientes marcados
  // (cada par), en vez de tener que abrir el buscador uno por uno.
  const [bulkAsociarLoading, setBulkAsociarLoading] = useState(false);
  const handleBulkAsociar = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length < 2) return;
    setBulkAsociarLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
      const pairs: [string, string][] = [];
      for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j]]);
      await Promise.all(pairs.map(([a, b]) =>
        fetch(`/api/expedientes/${a}/related`, { method: "POST", headers, body: JSON.stringify({ related_expediente_id: b }) })
      ));
      setSelectedIds(new Set());
    } catch { /* ignore */ } finally { setBulkAsociarLoading(false); }
  };

  // Tareas en bloque: crea la MISMA tarea (título + tipo) para cada
  // expediente marcado, en vez de crearla en cada uno por separado. Cada
  // expediente necesita cliente_id -- se avisa si alguno no lo tiene.
  const [showBulkTareaForm, setShowBulkTareaForm] = useState(false);
  const [bulkTareaTitulo, setBulkTareaTitulo] = useState("");
  const [bulkTareaTipo, setBulkTareaTipo] = useState<"tarea" | "plazo">("tarea");
  const [bulkTareaLoading, setBulkTareaLoading] = useState(false);
  const [bulkTareaError, setBulkTareaError] = useState("");
  const handleBulkCreateTarea = async () => {
    const titulo = bulkTareaTitulo.trim();
    if (!titulo) return;
    const items = Array.from(selectedIds).map(id => expedientes.find(e => e.id === id)).filter(Boolean) as any[];
    const withClient = items.filter(e => e.cliente_id);
    if (!withClient.length) { setBulkTareaError(t("Ninguno de los expedientes marcados tiene un cliente asociado.")); return; }
    setBulkTareaLoading(true);
    setBulkTareaError("");
    try {
      const token = await getToken({ skipCache: true });
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
      await Promise.all(withClient.map(exp =>
        fetch(`/api/tasks/client/${exp.cliente_id}`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            titulo,
            tipo: bulkTareaTipo === "plazo" ? "plazo_procesal" : "tarea",
            expediente_id: exp.id,
            expediente: exp.ref_expediente || `${exp.anio}/${exp.num_exp}`,
          }),
        })
      ));
      setShowBulkTareaForm(false);
      setBulkTareaTitulo("");
      setSelectedIds(new Set());
      if (withClient.length < items.length) {
        aviso(t("Creada en {length} de {length2}: {v} no tienen cliente asociado.", { length: withClient.length, length2: items.length, v: items.length - withClient.length }));
      }
    } catch { setBulkTareaError(t("No se pudo crear la tarea en todos los expedientes.")); }
    finally { setBulkTareaLoading(false); }
  };

  // Enviar correo en bloque: abre un único borrador con todos los emails de
  // cliente de los marcados como destinatarios (el usuario revisa y envía).
  const handleBulkComposeEmail = () => {
    const items = Array.from(selectedIds).map(id => expedientes.find(e => e.id === id)).filter(Boolean) as any[];
    const emails = Array.from(new Set(
      items.map(exp => clientes.find((c: any) => c.id === exp.cliente_id)?.email).filter(Boolean)
    ));
    if (!emails.length) { aviso(t("Ninguno de los expedientes marcados tiene un cliente con email.")); return; }
    const params = new URLSearchParams({ compose: "1", to: emails.join(","), subject: `${items.length} expedientes` });
    navigate(`/dashboard/correo?${params.toString()}`);
  };

  // Enviar WhatsApp en bloque: a diferencia del correo, aquí SÍ se envía de
  // verdad al confirmar (no es un borrador) -- por eso pasa por un formulario
  // propio en vez de disparar el envío directamente desde la barra.
  const [showBulkWaForm, setShowBulkWaForm] = useState(false);
  const [bulkWaMessage, setBulkWaMessage] = useState("");
  const [bulkWaLoading, setBulkWaLoading] = useState(false);
  const [bulkWaError, setBulkWaError] = useState("");
  const bulkWaRecipients = useMemo(() => {
    const items = Array.from(selectedIds).map(id => expedientes.find(e => e.id === id)).filter(Boolean) as any[];
    const seen = new Set<string>();
    const out: any[] = [];
    for (const exp of items) {
      const c = clientes.find((c: any) => c.id === exp.cliente_id);
      const phone = c?.phone_mobile || c?.phone_1;
      if (c && phone && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
    }
    return out;
  }, [selectedIds, expedientes, clientes]);
  const handleBulkSendWhatsApp = async () => {
    const text = bulkWaMessage.trim();
    if (!text || !bulkWaRecipients.length) return;
    setBulkWaLoading(true);
    setBulkWaError("");
    try {
      const token = await getToken({ skipCache: true });
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
      const results = await Promise.all(bulkWaRecipients.map((c: any) =>
        fetch("/api/whatsapp/messages", {
          method: "POST",
          headers,
          body: JSON.stringify({ clientId: c.id, to: c.phone_mobile || c.phone_1, body: text }),
        })
      ));
      const failed = results.filter(r => !r.ok).length;
      setShowBulkWaForm(false);
      setBulkWaMessage("");
      setSelectedIds(new Set());
      if (failed > 0) aviso(t("No se pudo enviar a {failed} de {length} destinatarios.", { failed: failed, length: bulkWaRecipients.length }));
    } catch { setBulkWaError(t("No se pudo enviar el mensaje.")); }
    finally { setBulkWaLoading(false); }
  };

  const handleBulkChangeState = async (estado: string) => {
    const ids = Array.from(selectedIds);
    setShowBulkStateMenu(false);
    setBulkStateLoading(true);
    setExpedientes(prev => prev.map(e => selectedIds.has(e.id) ? { ...e, estado } : e));
    setSelectedIds(new Set());
    try {
      const token = await getToken({ skipCache: true });
      await Promise.all(ids.map(id =>
        fetch(`/api/expedientes/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ estado }),
        })
      ));
    } catch { /* ignore */ } finally { setBulkStateLoading(false); }
  };

  // Exporta los expedientes seleccionados a un CSV descargable.
  const csvEscape = (v: any) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const handleBulkExport = () => {
    const items = expedientes.filter(e => selectedIds.has(e.id));
    const cols: { key: string; label: string }[] = [
      { key: "anio", label: "Año" }, { key: "num_exp", label: "Núm. Exp" },
      { key: "ref_propia", label: "Ref. Propia" }, { key: "descripcion", label: "Descripción" },
      { key: "tipo", label: "Tipo" }, { key: "estado", label: "Estado" },
      { key: "cliente_nombre", label: "Cliente" }, { key: "contrario", label: "Contrario" },
      { key: "procurador", label: "Procurador Propio" }, { key: "abogado_propio", label: "Abogado Propio" },
      { key: "juzgado", label: "Juzgado" }, { key: "tipo_proc", label: "Tipo Procedimiento" },
      { key: "num_autos", label: "Núm. Autos" }, { key: "nig", label: "NIG" },
    ];
    const lines = [
      cols.map(c => csvEscape(c.label)).join(";"),
      ...items.map(row => cols.map(c => csvEscape(row[c.key])).join(";")),
    ];
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `expedientes_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Reasigna el abogado responsable (abogado_propio) de los expedientes seleccionados.
  const [showBulkReassign, setShowBulkReassign] = useState(false);
  const [bulkReassignValue, setBulkReassignValue] = useState("");
  const [bulkReassignLoading, setBulkReassignLoading] = useState(false);
  const bulkReassignRef = useRef<HTMLDivElement>(null);
  // Abogado responsable en bloque (15/12/2026): un usuario de Vantia (queda
  // enlazado y sale en «Mis expedientes») o un nombre escrito (externo).
  const [bulkReassignUser, setBulkReassignUser] = useState("");
  const [miembrosOrg, setMiembrosOrg] = useState<{ userId: string; nombre: string }[]>([]);
  useEffect(() => {
    if (!showBulkReassign || miembrosOrg.length) return;
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const r = await fetch("/api/organizacion/miembros", { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(r);
        if (r.ok) setMiembrosOrg((d.data || []).map((m: any) => ({ userId: m.userId, nombre: m.nombre || m.email || m.userId })));
      } catch { /* sin miembros: queda el nombre escrito */ }
    })();
  }, [showBulkReassign]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleBulkReassign = async () => {
    const miembro = miembrosOrg.find((m) => m.userId === bulkReassignUser);
    const value = miembro ? miembro.nombre : bulkReassignValue.trim();
    if (!value) return;
    const ids = Array.from(selectedIds);
    setBulkReassignLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      await Promise.all(ids.map(id =>
        fetch(`/api/expedientes/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ abogado_propio: value, abogado_user_id: miembro ? miembro.userId : null }),
        })
      ));
      setExpedientes(prev => prev.map(e => selectedIds.has(e.id) ? { ...e, abogado_propio: value, abogado_user_id: miembro ? miembro.userId : null } : e));
      setBulkReassignUser("");
      setSelectedIds(new Set());
      setShowBulkReassign(false);
      setBulkReassignValue("");
    } catch { /* ignore */ } finally { setBulkReassignLoading(false); }
  };

  // Etapa en bloque (15/12/2026): una a una por PATCH /:id/etapa, el mismo
  // camino que la ficha, para que se creen las tareas de plantilla de la etapa
  // y salten las automatizaciones «cambia de etapa» igual que a mano.
  const [showBulkEtapa, setShowBulkEtapa] = useState(false);
  const [bulkEtapas, setBulkEtapas] = useState<string[] | null>(null);
  const [bulkEtapaLoading, setBulkEtapaLoading] = useState(false);
  const bulkEtapaRef = useRef<HTMLDivElement>(null);
  const tiposSeleccion = useMemo(
    // Con ruta de tramitación (16/12/2026) las etapas son las de la ruta; sin ella, las del tipo.
    () => [...new Set(expedientes.filter((e) => selectedIds.has(e.id)).map((e) => (e.ruta_id ? `ruta:${e.ruta_id}` : `tipo:${e.tipo || "judicial"}`)))],
    [expedientes, selectedIds],
  );
  useEffect(() => {
    if (!showBulkEtapa) return;
    setBulkEtapas(null);
    if (tiposSeleccion.length !== 1) return;
    (async () => {
      try {
        const token = await getToken({ skipCache: true });
        const [clase, valor] = [tiposSeleccion[0].slice(0, 4), tiposSeleccion[0].slice(5)];
        if (clase === "ruta") {
          const r = await fetch(`/api/expedientes/rutas?archivadas=1`, { headers: { Authorization: `Bearer ${token}` } });
          const d = await safeJson(r);
          const ruta = (d.data?.rutas || []).find((x: any) => x.id === valor);
          setBulkEtapas(r.ok && ruta ? ruta.etapas.map((e: any) => e.nombre) : []);
          return;
        }
        const r = await fetch(`/api/expedientes/etapas?tipo=${encodeURIComponent(valor)}`, { headers: { Authorization: `Bearer ${token}` } });
        const d = await safeJson(r);
        setBulkEtapas(r.ok ? d.data?.etapas || [] : []);
      } catch { setBulkEtapas([]); }
    })();
  }, [showBulkEtapa]); // eslint-disable-line react-hooks/exhaustive-deps
  const handleBulkEtapa = async (etapa: string) => {
    const elegidos = expedientes.filter((e) => selectedIds.has(e.id));
    const abiertos = elegidos.filter((e) => e.estado !== "cerrado" && e.estado !== "archivado");
    const ok = await confirmar({
      titulo: t("¿Pasar {n} expedientes a la etapa «{etapa}»?", { n: abiertos.length, etapa }),
      mensaje: t("Se crearán las tareas de plantilla de esa etapa y se ejecutarán las automatizaciones de «cambia de etapa», igual que al cambiarla a mano en cada uno.")
        + (abiertos.length < elegidos.length ? "\n" + t("{n} cerrados o archivados se quedan como están.", { n: elegidos.length - abiertos.length }) : ""),
      confirmar: t("Cambiar etapa"),
    });
    if (!ok) return;
    setShowBulkEtapa(false);
    setBulkEtapaLoading(true);
    let hechos = 0, fallos = 0;
    try {
      const token = await getToken({ skipCache: true });
      for (const e of abiertos) {
        if (e.etapa === etapa) { hechos++; continue; }
        const r = await fetch(`/api/expedientes/${e.id}/etapa`, {
          method: "PATCH", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ etapa }),
        }).catch(() => null);
        if (r?.ok) hechos++; else fallos++;
      }
    } finally {
      setBulkEtapaLoading(false);
      setSelectedIds(new Set());
      fetchExpedientes(true);
      if (fallos) aviso.error(t("{ok} cambiados, {mal} no se pudieron cambiar.", { ok: hechos, mal: fallos }));
      else aviso.ok(t("{n} expedientes en la etapa «{etapa}».", { n: hechos, etapa }));
    }
  };

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (bulkEtapaRef.current && !bulkEtapaRef.current.contains(e.target as Node)) setShowBulkEtapa(false);
      if (bulkStateMenuRef.current && !bulkStateMenuRef.current.contains(e.target as Node)) setShowBulkStateMenu(false);
      if (bulkReassignRef.current && !bulkReassignRef.current.contains(e.target as Node)) setShowBulkReassign(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);
  const csvInputRef = useRef<HTMLInputElement>(null);
  const documentImportInputRef = useRef<HTMLInputElement>(null);
  const [csvFileName, setCsvFileName] = useState<string | null>(null);
  const [documentImportZipFile, setDocumentImportZipFile] = useState<File | null>(null);
  const [documentImportZipFileName, setDocumentImportZipFileName] = useState<string | null>(null);
  const [documentImportAutoAssignOrganizations, setDocumentImportAutoAssignOrganizations] = useState(false);
  const [documentImportAssignedClientId, setDocumentImportAssignedClientId] = useState("");
  const [documentImportAssignedProcurador, setDocumentImportAssignedProcurador] = useState("");
  const [documentImportSubmitting, setDocumentImportSubmitting] = useState(false);
  const [documentImportUploadProgress, setDocumentImportUploadProgress] = useState(0);
  const [documentImportUploadStage, setDocumentImportUploadStage] = useState<"idle" | "uploading" | "processing">("idle");
  const [documentImportError, setDocumentImportError] = useState<string | null>(null);
  const [documentImportActiveBatch, setDocumentImportActiveBatch] = useState<ImportBatch | null>(null);
  const [documentImportItems, setDocumentImportItems] = useState<DocumentImportItem[]>([]);
  const [documentImportHistory, setDocumentImportHistory] = useState<ImportBatch[]>([]);
  const [documentImportHistoryLoading, setDocumentImportHistoryLoading] = useState(false);
  const [documentImportHistoryError, setDocumentImportHistoryError] = useState<string | null>(null);
  const [documentImportSuccessNotice, setDocumentImportSuccessNotice] = useState<string | null>(null);
  const [documentImportVerifyItem, setDocumentImportVerifyItem] = useState<DocumentImportItem | null>(null);
  const [documentImportVerifyForm, setDocumentImportVerifyForm] = useState<typeof EXP_EMPTY>(EXP_EMPTY);
  const [documentImportRepresentaA, setDocumentImportRepresentaA] = useState<"demandantes" | "demandados">("demandantes");
  const [documentImportVerifySaving, setDocumentImportVerifySaving] = useState(false);
  const [documentImportVerifyError, setDocumentImportVerifyError] = useState<string | null>(null);

  // Guardado automático del borrador en revisión: si se sale de la pantalla sin
  // aceptar, al volver a entrar sigue lo que ya se había rellenado.
  const verifyDirtyRef = useRef(false);
  const verifyTimerRef = useRef<number | null>(null);
  const verifyLatestRef = useRef<{ form: typeof EXP_EMPTY; representaA: string; itemId: string | null; batchId: string | null }>({
    form: EXP_EMPTY, representaA: "demandantes", itemId: null, batchId: null,
  });
  verifyLatestRef.current = {
    form: documentImportVerifyForm,
    representaA: documentImportRepresentaA,
    itemId: documentImportVerifyItem?.id ?? null,
    batchId: documentImportActiveBatch?.id ?? null,
  };
  // 19/11/2026: al cancelar y volver a abrir enseguida (con la latencia de
  // producción) se abría la copia antigua del documento -- la recarga del lote
  // aún no había llegado -- y esa copia se guardaba encima de lo rellenado.
  // Ahora: (1) lo último guardado se apunta al instante en la lista local, para
  // que al reabrir salga eso; (2) cada guardado dice sobre qué versión se hizo
  // (base_edited_at) y el servidor rechaza uno basado en una versión vieja
  // (otra pestaña u otra persona con el mismo documento); (3) los guardados van
  // en fila, para que dos seguidos no se pisen entre sí.
  const verifyBaseRef = useRef<Map<string, string | null>>(new Map());
  const verifySaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const verifySnapshotRef = useRef<Map<string, string>>(new Map());
  // Huella para comparar borradores: vacío y nulo cuentan igual (algunos campos
  // pasan de "" a null solos al abrir, sin que nadie cambie nada).
  const huellaBorrador = (form: Record<string, unknown>, representaA: string) =>
    JSON.stringify({ f: form, r: representaA }, (_k, v) => (v === null || v === undefined ? "" : v));
  // Copia en este navegador de lo que aún no ha llegado al servidor: si la
  // página se recarga o se cierra antes del guardado (que espera 0,8 s a que se
  // deje de escribir), al reabrir el documento se recupera y se guarda.
  const authUserIdRef = useRef(authUserId);
  authUserIdRef.current = authUserId;
  const clavePendiente = (itemId: string) => `vantia.revisionPendiente.${authUserIdRef.current || "anon"}.${itemId}`;
  const quitarPendiente = (itemId: string) => { try { localStorage.removeItem(clavePendiente(itemId)); } catch { /* sin almacenamiento */ } };
  useEffect(() => {
    const itemId = documentImportVerifyItem?.id;
    if (!itemId || !verifyDirtyRef.current) return;
    try {
      localStorage.setItem(clavePendiente(itemId), JSON.stringify({
        form: documentImportVerifyForm, representaA: documentImportRepresentaA,
        base: verifyBaseRef.current.get(itemId) ?? null, at: Date.now(),
      }));
    } catch { /* sin almacenamiento: queda el guardado normal */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentImportVerifyForm, documentImportRepresentaA]);
  const saveVerifyDraft = useCallback(async () => {
    if (verifyTimerRef.current) { window.clearTimeout(verifyTimerRef.current); verifyTimerRef.current = null; }
    const { form, representaA, itemId, batchId } = verifyLatestRef.current;
    if (!verifyDirtyRef.current || !itemId || !batchId) return;
    verifyDirtyRef.current = false;
    // Solo si de verdad ha cambiado algo: al abrir, los campos se "tocan" solos
    // con los mismos valores, y guardar eso subía la versión sin motivo (y la
    // otra pestaña que tuviera el documento abierto ya no podía guardar).
    const huella = huellaBorrador(form, representaA);
    if (verifySnapshotRef.current.get(itemId) === huella) { quitarPendiente(itemId); return; }
    verifySnapshotRef.current.set(itemId, huella);
    // Al instante en la lista local: quien reabra este documento ve esto.
    setDocumentImportItems((prev) => prev.map((it) => it.id !== itemId ? it : {
      ...it,
      payload: { ...(it.payload || {}), draft: { ...form, representa_a: representaA }, draftEditedAt: it.payload?.draftEditedAt || "local" },
    }));
    const guardar = async () => {
      try {
        const token = await getToken({ skipCache: true });
        const res = await fetch(`/api/expedientes/documents/batch/${batchId}/items/${itemId}/draft`, {
          // Un choque aquí se gestiona abajo (recarga el lote).
          method: "PUT",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, "x-sin-aviso": "1" },
          body: JSON.stringify({ draft: form, representa_a: representaA, base_edited_at: verifyBaseRef.current.get(itemId) ?? null }),
        });
        const data = await safeJson(res);
        if (res.ok) {
          const nueva = data.data?.draftEditedAt ?? null;
          verifyBaseRef.current.set(itemId, nueva);
          // Ya está en el servidor (salvo que se haya seguido escribiendo).
          if (!(verifyDirtyRef.current && verifyLatestRef.current.itemId === itemId)) quitarPendiente(itemId);
          setDocumentImportItems((prev) => prev.map((it) => it.id !== itemId ? it : { ...it, payload: { ...(it.payload || {}), draftEditedAt: nueva } }));
        } else if (res.status === 409) {
          // Alguien guardó una versión más nueva: no se pisa. Se recarga el lote
          // (para que al reabrir salga la versión buena) y se avisa si la
          // revisión de ese documento sigue abierta.
          verifySnapshotRef.current.delete(itemId);
          quitarPendiente(itemId);
          try { await fetchDocumentImportBatch(batchId); } catch { /* se queda lo que hubiera */ }
          if (verifyLatestRef.current.itemId === itemId) {
            setDocumentImportVerifyError(t("Este documento se ha cambiado en otra pestaña o por otra persona mientras lo tenías abierto, y no se ha guardado lo tuyo para no pisarlo. Sal y vuelve a abrirlo para ver la versión actual."));
          }
        } else {
          verifyDirtyRef.current = true;
          verifySnapshotRef.current.delete(itemId);
        }
      } catch {
        verifyDirtyRef.current = true;
        verifySnapshotRef.current.delete(itemId);
      }
    };
    const turno = verifySaveChainRef.current.then(guardar);
    verifySaveChainRef.current = turno.catch(() => {});
    await turno;
  }, [getToken]);
  const saveVerifyDraftRef = useRef(saveVerifyDraft);
  saveVerifyDraftRef.current = saveVerifyDraft;
  const markVerifyDirty = useCallback(() => {
    verifyDirtyRef.current = true;
    if (verifyTimerRef.current) window.clearTimeout(verifyTimerRef.current);
    verifyTimerRef.current = window.setTimeout(() => { void saveVerifyDraft(); }, 800);
  }, [saveVerifyDraft]);
  useEffect(() => () => { void saveVerifyDraft(); }, [saveVerifyDraft]);
  // Propuesta de plazo procesal detectado al aceptar un documento importado —
  // se muestra para confirmar (o descartar) antes de crear tarea/agenda.
  const [deadlineProposal, setDeadlineProposal] = useState<{
    batchId: string;
    itemId: string;
    expedienteLabel: string;
    deadlineDate: string;
    reminderDate: string;
    successNotice: string;
  } | null>(null);
  const [deadlineProposalTipoTarea, setDeadlineProposalTipoTarea] = useState("plazo_procesal");
  const [deadlineProposalTipoAgenda, setDeadlineProposalTipoAgenda] = useState("plazo");
  const [deadlineProposalSaving, setDeadlineProposalSaving] = useState(false);
  const [deadlineProposalError, setDeadlineProposalError] = useState<string | null>(null);
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvPreviewRows, setCsvPreviewRows] = useState<CsvPreviewRow[]>([]);
  const [csvFieldMappings, setCsvFieldMappings] = useState<CsvFieldMapping[]>(() => buildCsvMappings([], []));
  const [csvImportBatchId, setCsvImportBatchId] = useState<string | null>(null);
  const [csvImportProgress, setCsvImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [csvImportSummary, setCsvImportSummary] = useState<CsvImportSummary>({
    totalProcessed: 0,
    successCount: 0,
    errorCount: 0,
    successRate: 0,
    issues: [],
  });
  const [importHistory, setImportHistory] = useState<ImportBatch[]>([]);
  const [loadingImportHistory, setLoadingImportHistory] = useState(false);
  const [importHistoryError, setImportHistoryError] = useState<string | null>(null);

  // Adjuntos modal
  const [showAdjuntos, setShowAdjuntos] = useState(false);
  const [showRelacionarModal, setShowRelacionarModal] = useState(false);
  const [relatedExpedientes, setRelatedExpedientes] = useState<any[]>([]);
  const [loadingRelatedExpedientes, setLoadingRelatedExpedientes] = useState(false);
  const [relacionarQuery, setRelacionarQuery] = useState("");
  const [relacionarSearching, setRelacionarSearching] = useState(false);
  const [relacionarResults, setRelacionarResults] = useState<any[]>([]);
  const [relacionarHasSearched, setRelacionarHasSearched] = useState(false);
  const [relacionarSavingId, setRelacionarSavingId] = useState<string | null>(null);
  const [relacionarSearchError, setRelacionarSearchError] = useState("");
  const [relacionarAssociateError, setRelacionarAssociateError] = useState("");
  const relacionarDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showExportTemplateEditor, setShowExportTemplateEditor] = useState(false);
  const [exportEditorMode, setExportEditorMode] = useState<"create" | "edit">("create");
  const [customExportTemplates, setCustomExportTemplates] = useState<ExportTemplate[]>(() => loadStoredExpedienteExportTemplates());
  const [selectedExportTemplateId, setSelectedExportTemplateId] = useState<string>(DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.id);
  const [selectedExportFormat, setSelectedExportFormat] = useState<ExportFormat>("excel");
  const [exportTemplateName, setExportTemplateName] = useState("");
  const [exportVisibleFields, setExportVisibleFields] = useState<string[]>(DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.fields);
  const [exportAvailableSelected, setExportAvailableSelected] = useState<string[]>([]);
  const [exportVisibleSelected, setExportVisibleSelected] = useState<string[]>([]);
  const [exportError, setExportError] = useState("");
  const [showFormatDropdown, setShowFormatDropdown] = useState(false);
  const [formatDropdownPos, setFormatDropdownPos] = useState({ top: 0, left: 0, width: 0 });
  const formatDropdownBtnRef = useRef<HTMLButtonElement>(null);
  const formatDropdownMenuRef = useRef<HTMLDivElement>(null);

  // Modal contador
  const [showCounterModal, setShowCounterModal] = useState(false);

  // Dropdowns click-based
  const [showOpciones, setShowOpciones] = useState(false);
  const [opcionesMenuPos, setOpcionesMenuPos] = useState({ top: 0, left: 0 });
  const [opcionesSubmenu, setOpcionesSubmenu] = useState<null | "ir_a" | "color" | "version">(null);
  const opcionesRef = useRef<HTMLDivElement>(null);
  const opcionesBtnRef = useRef<HTMLButtonElement>(null);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showAltaMenu, setShowAltaMenu] = useState(false);
  const [altaMenuPos, setAltaMenuPos] = useState({ top: 0, left: 0 });
  const altaMenuRef = useRef<HTMLDivElement>(null);
  const [indicadores, setIndicadores] = useState<Record<string, any>>({});
  const [vistaRapida, setVistaRapidaState] = useState<VistaRapida>(() => {
    const v = localStorage.getItem("expediente-list-vista");
    return (VISTAS_RAPIDAS.some((x) => x.k === v) ? v : "todos") as VistaRapida;
  });
  const setVistaRapida = (v: VistaRapida) => { setVistaRapidaState(v); localStorage.setItem("expediente-list-vista", v); };
  const [vistasGuardadas, setVistasGuardadas] = useState<{ id: string; nombre: string; filtros: any }[]>([]);
  const [nombreVista, setNombreVista] = useState<string | null>(null); // null = sin escribir
  const [visibleColumns, setVisibleColumns] = useState<Record<ExpedienteListColumnKey, boolean>>(() => {
    try {
      const raw = localStorage.getItem("expediente-list-visible-columns");
      if (!raw) return DEFAULT_VISIBLE_EXPEDIENTE_COLUMNS;
      const parsed = JSON.parse(raw) as Partial<Record<ExpedienteListColumnKey, boolean>>;
      return { ...DEFAULT_VISIBLE_EXPEDIENTE_COLUMNS, ...parsed };
    } catch {
      return DEFAULT_VISIBLE_EXPEDIENTE_COLUMNS;
    }
  });

  // Cerrar dropdown Opciones al clicar fuera
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (opcionesRef.current && !opcionesRef.current.contains(e.target as Node) && !(e.target as Element).closest?.('[data-opciones-menu]')) { setShowOpciones(false); setOpcionesSubmenu(null); }
      if (altaMenuRef.current && !altaMenuRef.current.contains(e.target as Node) && !(e.target as Element).closest?.('[data-alta-menu]')) setShowAltaMenu(false);
      if (
        formatDropdownBtnRef.current && !formatDropdownBtnRef.current.contains(e.target as Node) &&
        formatDropdownMenuRef.current && !formatDropdownMenuRef.current.contains(e.target as Node)
      ) setShowFormatDropdown(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);
  useEffect(() => {
    localStorage.setItem("expediente-list-visible-columns", JSON.stringify(visibleColumns));
  }, [visibleColumns]);

  const openManualCreate = () => {
    setShowAltaMenu(false);
    setEditItem(null);
    setSaveError(null);
    setShowModal(true);
  };

  const openCsvImport = () => {
    setShowAltaMenu(false);
    setViewMode("csvImport");
  };

  const openDocumentImport = () => {
    setShowAltaMenu(false);
    setViewMode("documentImport");
  };

  const handleDocumentImportZipSelected = (file?: File | null) => {
    if (!file) {
      setDocumentImportZipFile(null);
      setDocumentImportZipFileName(null);
      return;
    }
    const lowerName = file.name.toLowerCase();
    const isZip = lowerName.endsWith(".zip");
    const isPdf = lowerName.endsWith(".pdf") || file.type === "application/pdf";
    if (!isZip && !isPdf) {
      setDocumentImportError(t("Selecciona un archivo ZIP o un PDF válido."));
      return;
    }
    setDocumentImportError(null);
    setDocumentImportZipFile(file);
    setDocumentImportZipFileName(file.name);
    if (documentImportInputRef.current) documentImportInputRef.current.value = "";
  };

  const fetchDocumentImportBatch = useCallback(async (batchId: string) => {
    const token = await getToken({ skipCache: true });
    const res = await fetch(`/api/expedientes/documents/batch/${batchId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await safeJson(res);
    if (!res.ok) throw new Error(data.error || t("No se pudo cargar el detalle de la importación"));
    setDocumentImportActiveBatch(data.data?.batch || null);
    setDocumentImportItems(data.data?.items || []);
  }, [getToken]);

  const fetchDocumentImportHistory = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setDocumentImportHistoryLoading(true);
        setDocumentImportHistoryError(null);
      }
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/expedientes/documents/batches", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudo cargar el historial de importación documental"));
      setDocumentImportHistory(data.data || []);
    } catch (e: any) {
      if (!silent) setDocumentImportHistoryError(e.message || t("No se pudo cargar el historial de importación documental"));
    } finally {
      if (!silent) setDocumentImportHistoryLoading(false);
    }
  }, [getToken]);

  const openDocumentImportVerify = useCallback((item: DocumentImportItem) => {
    const draft = (item.payload?.draft || {}) as Partial<typeof EXP_EMPTY>;
    const normalizeImportedName = (value: unknown): string => {
      if (typeof value === "string" || typeof value === "number") {
        const normalized = String(value).trim();
        return normalized === "[object Object]" ? "" : normalized;
      }
      if (value && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        const candidate = obj.nombre ?? obj.name ?? obj.label ?? obj.razon_social ?? obj.value;
        if (typeof candidate === "string" || typeof candidate === "number") {
          const normalized = String(candidate).trim();
          return normalized === "[object Object]" ? "" : normalized;
        }
      }
      return "";
    };
    const normalizeImportedList = (value: unknown): string[] =>
      Array.isArray(value) ? value.map((entry) => normalizeImportedName(entry)).filter(Boolean) : [];
    const extractedDemandantes = normalizeImportedList((item.payload?.extractedData as any)?.demandantes);
    const extractedDemandados = normalizeImportedList((item.payload?.extractedData as any)?.demandados);
    const inferredRepresentaA = String((item.payload?.draft as any)?.representa_a || "").trim() === "demandados"
      ? "demandados"
      : extractedDemandados.length && !extractedDemandantes.length
        ? "demandados"
        : "demandantes";
    const ext = (item.payload?.extractedData as any) || {};
    const procuradorDemandante = normalizeImportedName(ext.procurador_demandante || (draft as any).procurador_demandante);
    const procuradorDemandado  = normalizeImportedName(ext.procurador_demandado  || (draft as any).procurador_demandado);
    const procuradorPropio    = inferredRepresentaA === "demandados" ? procuradorDemandado  : procuradorDemandante;
    const procuradorContrario = inferredRepresentaA === "demandados" ? procuradorDemandante : procuradorDemandado;
    setDocumentImportVerifyItem(item);
    setDocumentImportVerifyError(null);
    setDocumentImportRepresentaA(inferredRepresentaA);
    // Borrador ya guardado por el usuario: se respeta tal cual, sin volver a
    // derivar procuradores/contrarios de lo que extrajo la IA.
    const savedByUser = !!item.payload?.draftEditedAt;
    verifyDirtyRef.current = false;
    // Versión del borrador sobre la que se va a trabajar ("local" = guardado
    // nuestro aún en camino: la versión la apunta ese guardado al terminar).
    const editadoEn = (item.payload?.draftEditedAt as string | undefined) ?? null;
    if (editadoEn !== "local") verifyBaseRef.current.set(item.id, editadoEn);
    const formInicial = {
      ...EXP_EMPTY,
      ...draft,
      cliente_nombre: normalizeImportedName(draft.cliente_nombre),
      contrario: normalizeImportedName(draft.contrario),
      ...(savedByUser ? {} : {
        procurador: procuradorPropio || normalizeImportedName(draft.procurador),
        procurador_contrario: procuradorContrario,
      }),
      cuantia_principal: draft.cuantia_principal != null ? String(draft.cuantia_principal) : "",
    } as typeof EXP_EMPTY;
    // ¿Quedó algo sin llegar al servidor (página recargada o cerrada justo
    // después de escribir)? Se recupera, sobre la versión en la que se escribió:
    // si mientras tanto otra persona guardó otra, el servidor no lo pisa y avisa.
    let pendiente: { form: typeof EXP_EMPTY; representaA: "demandantes" | "demandados"; base: string | null } | null = null;
    try {
      const raw = localStorage.getItem(clavePendiente(item.id));
      const p = raw ? JSON.parse(raw) : null;
      if (p && p.form && typeof p.form === "object") pendiente = p;
    } catch { /* sin almacenamiento o dato roto */ }
    if (pendiente) {
      setDocumentImportVerifyForm({ ...EXP_EMPTY, ...pendiente.form });
      setDocumentImportRepresentaA(pendiente.representaA === "demandados" ? "demandados" : "demandantes");
      verifyBaseRef.current.set(item.id, pendiente.base ?? null);
      verifySnapshotRef.current.delete(item.id);
      verifyDirtyRef.current = true;
      if (verifyTimerRef.current) window.clearTimeout(verifyTimerRef.current);
      verifyTimerRef.current = window.setTimeout(() => { void saveVerifyDraftRef.current(); }, 800);
    } else {
      setDocumentImportVerifyForm(formInicial);
      // Lo que ya está guardado: si al abrir solo se "tocan" campos con los
      // mismos valores, no hace falta guardar. En un documento sin borrador del
      // usuario lo abierto aún no está guardado como tal, así que sí se guardará.
      if (savedByUser) verifySnapshotRef.current.set(item.id, huellaBorrador(formInicial, inferredRepresentaA));
      else verifySnapshotRef.current.delete(item.id);
    }
    setViewMode("documentImportVerify");
  }, []);

  const handleAcceptDocumentImportItem = useCallback(async () => {
    if (!documentImportActiveBatch || !documentImportVerifyItem) return;
    if (!String(documentImportVerifyForm.descripcion ?? "").trim()) {
      setDocumentImportVerifyError(t("Añade una descripción antes de aceptar el expediente."));
      return;
    }
    if (!String(documentImportVerifyForm.cliente_id ?? "").trim() && !String(documentImportVerifyForm.cliente_nombre ?? "").trim()) {
      setDocumentImportVerifyError(t("Indica un cliente escribiendo el nombre o seleccionando uno existente antes de aceptar el expediente."));
      return;
    }

    setDocumentImportVerifySaving(true);
    setDocumentImportVerifyError(null);
    // Al aceptar ya no hay borrador que guardar (el item pasa a expediente).
    verifyDirtyRef.current = false;
    quitarPendiente(documentImportVerifyItem.id);
    if (verifyTimerRef.current) { window.clearTimeout(verifyTimerRef.current); verifyTimerRef.current = null; }
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/documents/batch/${documentImportActiveBatch.id}/items/${documentImportVerifyItem.id}/accept`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ draft: documentImportVerifyForm, representa_a: documentImportRepresentaA }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudo crear el expediente desde el documento verificado"));

      await Promise.all([
        fetchDocumentImportBatch(documentImportActiveBatch.id),
        fetchDocumentImportHistory(true),
      ]);

      const successNotice = t("Se creó el expediente correctamente desde «{nombre}».", { nombre: documentImportVerifyItem.payload?.fileName || documentImportVerifyItem.reference || `${t("Documento")} ${documentImportVerifyItem.row_number}` });
      const proposal = data.data?.deadlineProposal;
      setDocumentImportVerifyItem(null);
      setViewMode("documentImport");

      if (proposal?.deadlineDate) {
        // Hay un plazo procesal detectado: se pide confirmación antes de crear
        // la tarea/agenda, en vez de crearlas en silencio.
        setDeadlineProposalTipoTarea(proposal.tipoTareaSugerido || "plazo_procesal");
        setDeadlineProposalTipoAgenda(proposal.tipoAgendaSugerido || "plazo");
        setDeadlineProposalError(null);
        setDeadlineProposal({
          batchId: documentImportActiveBatch.id,
          itemId: documentImportVerifyItem.id,
          expedienteLabel: proposal.expedienteLabel || "",
          deadlineDate: proposal.deadlineDate,
          reminderDate: proposal.reminderDate || proposal.deadlineDate,
          successNotice,
        });
      } else {
        setDocumentImportSuccessNotice(successNotice);
      }
    } catch (e: any) {
      setDocumentImportVerifyError(e.message || t("No se pudo aceptar el documento"));
      // No se aceptó: lo rellenado sigue siendo un borrador por guardar.
      verifySnapshotRef.current.delete(documentImportVerifyItem.id);
      markVerifyDirty();
    } finally {
      setDocumentImportVerifySaving(false);
    }
  }, [
    documentImportActiveBatch,
    documentImportVerifyForm,
    documentImportVerifyItem,
    documentImportRepresentaA,
    fetchDocumentImportBatch,
    fetchDocumentImportHistory,
    getToken,
  ]);

  const handleResolveDeadlineProposal = useCallback(async (action: "confirm" | "dismiss") => {
    if (!deadlineProposal) return;
    setDeadlineProposalSaving(true);
    setDeadlineProposalError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(
        `/api/expedientes/documents/batch/${deadlineProposal.batchId}/items/${deadlineProposal.itemId}/confirm-deadline`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            tipo_tarea: deadlineProposalTipoTarea,
            tipo_agenda: deadlineProposalTipoAgenda,
          }),
        }
      );
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudo procesar el plazo propuesto"));

      setDocumentImportSuccessNotice(
        action === "confirm"
          ? `${deadlineProposal.successNotice} ${t("Se añadió el plazo a Tareas y Agenda.")}`
          : deadlineProposal.successNotice
      );
      setDeadlineProposal(null);
    } catch (e: any) {
      setDeadlineProposalError(e.message || t("No se pudo procesar el plazo propuesto"));
    } finally {
      setDeadlineProposalSaving(false);
    }
  }, [deadlineProposal, deadlineProposalTipoTarea, deadlineProposalTipoAgenda, getToken]);

  const handleDeleteBatch = useCallback(async (batchId: string) => {
    setDocumentImportHistory(prev => prev.filter(b => b.id !== batchId));
    try {
      const token = await getToken({ skipCache: true });
      await fetch(`/api/expedientes/documents/batch/${batchId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch { /* ignore */ }
  }, [getToken]);

  const handleReviewBatch = useCallback(async (batch: ImportBatch) => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/documents/batch/${batch.id}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudieron cargar los elementos del lote"));
      setDocumentImportActiveBatch(data.data?.batch || batch);
      setDocumentImportItems(data.data?.items || []);
      setViewMode("documentImport");
    } catch (e: any) {
      aviso(e.message || t("Error al cargar el lote"));
    }
  }, [getToken]);

  // Mientras el backend procesa el ZIP (ahora en segundo plano, sin bloquear
  // al resto de usuarios) sondeamos el lote para mostrar progreso real:
  // cada documento completado inserta una fila en expediente_import_items,
  // así que activeItems.length creciendo === documentos ya procesados.
  const documentImportPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopDocumentImportPolling = useCallback(() => {
    if (documentImportPollRef.current) {
      clearInterval(documentImportPollRef.current);
      documentImportPollRef.current = null;
    }
  }, []);
  const startDocumentImportPolling = useCallback((zipFileNameToMatch: string) => {
    stopDocumentImportPolling();
    let discoveredBatchId: string | null = null;
    const tick = async () => {
      try {
        if (!discoveredBatchId) {
          const token = await getToken({ skipCache: true });
          const res = await fetch("/api/expedientes/documents/batches", { headers: { Authorization: `Bearer ${token}` } });
          const data = await safeJson(res);
          if (res.ok) {
            const match = (data.data || []).find(
              (b: ImportBatch) => b.file_name === zipFileNameToMatch && b.status === "processing"
            );
            if (match) discoveredBatchId = match.id;
          }
        }
        if (discoveredBatchId) await fetchDocumentImportBatch(discoveredBatchId);
      } catch { /* se reintenta en el siguiente tick */ }
    };
    tick();
    documentImportPollRef.current = setInterval(tick, 1500);
  }, [getToken, fetchDocumentImportBatch, stopDocumentImportPolling]);
  useEffect(() => () => stopDocumentImportPolling(), [stopDocumentImportPolling]);

  async function handleStartDocumentImport() {
    if (!documentImportZipFile) {
      setDocumentImportError(t("Selecciona primero un archivo ZIP o un PDF."));
      return;
    }
    if (documentImportAutoAssignOrganizations && !documentImportAssignedClientId) {
      setDocumentImportError(t("Selecciona un cliente para la asignación automática."));
      return;
    }

    const zipFileForPolling = documentImportZipFile;
    setDocumentImportSubmitting(true);
    setDocumentImportUploadProgress(0);
    setDocumentImportUploadStage("uploading");
    setDocumentImportError(null);
    setDocumentImportSuccessNotice(null);
    // Evita que se vea un instante el progreso de una importación anterior
    // mientras se localiza el nuevo lote.
    setDocumentImportActiveBatch(null);
    setDocumentImportItems([]);
    try {
      const token = await getToken({ skipCache: true });
      const formData = new FormData();
      formData.append("zip", documentImportZipFile);
      formData.append("auto_assign", String(documentImportAutoAssignOrganizations));
      if (documentImportAssignedClientId) formData.append("cliente_id", documentImportAssignedClientId);
      if (documentImportAssignedProcurador.trim()) formData.append("procurador", documentImportAssignedProcurador.trim());

      const data = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open("POST", resolveApiUrl("/api/expedientes/documents/upload"));
        xhr.setRequestHeader("Authorization", `Bearer ${token}`);
        // XMLHttpRequest no pasa por el shim de window.fetch (instalado en
        // main.tsx), así que la cabecera de organización activa hay que
        // ponerla aquí a mano -- si no, esta subida siempre iría a la
        // organización por defecto del usuario, aunque tenga otra seleccionada.
        const activeOrgId = getActiveOrganizacionId();
        if (activeOrgId) xhr.setRequestHeader("X-Organizacion-Id", activeOrgId);
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setDocumentImportUploadStage("uploading");
            setDocumentImportUploadProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
          }
        };
        // El upload de los bytes del ZIP ha terminado — a partir de aquí el
        // servidor procesa (OCR/IA), que puede tardar minutos. Empezamos a
        // sondear el lote para dar progreso real en vez de dejar la barra
        // "congelada" en 100% hasta que llegue la respuesta final.
        xhr.upload.onload = () => {
          setDocumentImportUploadStage("processing");
          setDocumentImportUploadProgress(100);
          setDocumentProcessingIndicator(true);
          startDocumentImportPolling(zipFileForPolling.name);
        };
        xhr.onload = async () => {
          try {
            const parsed = xhr.responseText ? JSON.parse(xhr.responseText) : {};
            if (xhr.status < 200 || xhr.status >= 300) {
              reject(new Error(parsed.error || t("No se pudo importar el archivo")));
              return;
            }
            resolve(parsed);
          } catch (parseError: any) {
            reject(new Error(parseError?.message || t("No se pudo interpretar la respuesta de la importación")));
          }
        };
        xhr.onerror = () => reject(new Error(t("No se pudo subir el archivo al servidor")));
        xhr.send(formData);
      });

      const batchId = data.data?.batchId;
      if (batchId) await fetchDocumentImportBatch(batchId);
      await Promise.all([
        fetchDocumentImportHistory(true),
        fetchExpedientes(true),
      ]);
    } catch (e: any) {
      setDocumentImportError(e.message || t("No se pudo importar el archivo"));
    } finally {
      stopDocumentImportPolling();
      setDocumentProcessingIndicator(false);
      setDocumentImportUploadStage("idle");
      setDocumentImportSubmitting(false);
    }
  }

  const handleCsvSelected = async (file?: File | null) => {
    if (!file) return;

    setCsvFileName(file.name);
    // CSV o Excel (lib/hojaCalculo): tildes de Windows, comillas, filas vacías...
    let tabla: Awaited<ReturnType<typeof leerTabla>>;
    try { tabla = await leerTabla(file); }
    catch { aviso.error(t("No se pudo leer el archivo. Comprueba que es un Excel o un CSV.")); return; }
    const { headers, rows } = tabla;
    if (!rows.length) { aviso.error(t("El archivo no tiene filas para importar (la primera fila deben ser los títulos de las columnas).")); return; }
    setCsvHeaders(headers);
    setCsvPreviewRows(rows);
    setCsvFieldMappings(buildCsvMappings(headers, rows));
    setCsvImportSummary({
      totalProcessed: 0,
      successCount: 0,
      errorCount: 0,
      successRate: 0,
      issues: [],
    });
    setCsvImportBatchId(null);

    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/expedientes/imports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          file_name: file.name,
          status: "uploaded",
          pending_count: 0,
          total_count: 0,
          completed_count: 0,
          error_count: 0,
          notes: "Archivo CSV subido y pendiente de configuracion.",
        }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("No se pudo registrar la importacion"));
      setCsvImportBatchId(d.data?.id || null);
      setImportHistory((prev) => [d.data, ...prev]);
      switchView("csvImportConfigure");
    } catch (e: any) {
      aviso(e.message || t("No se pudo registrar la importacion."));
    }
  };

  const handleCsvMappingChange = (id: string, value: string) => {
    setCsvFieldMappings((prev) => prev.map((field) => (
      field.id === id ? {
        ...field,
        selected: value,
        sample: value === CSV_UNASSIGNED ? "Sin detectar" : (csvPreviewRows[0]?.[value] || "Sin valor"),
      } : field
    )));
  };

  const handleImportCsv = async () => {
    const issues: CsvImportIssue[] = [...validateCsvImport(csvFieldMappings, csvPreviewRows).issues];
    const results: CsvRowImportResult[] = new Array(csvPreviewRows.length);

    // All rows go to the API — no client-side pre-filtering
    const toProcess = csvPreviewRows.map((row, index) => ({ index, row }));

    // Como en clientes (ClientCsvImport): tandas pequeñas con pausa, token
    // renovado en cada tanda (el de Clerk caduca en ~60 s: en importaciones
    // grandes todo lo que iba después fallaba) y reintento de los fallos
    // pasajeros del servidor. X-Bulk-Import: el servidor no dispara tareas,
    // documentos base ni automatizaciones por cada expediente histórico.
    const CONCURRENCY = 4;
    const MAX_RETRIES = 2;
    const pasajero = (m: string) => /Failed to fetch|Backend no disponible|Error del servidor \(5\d\d\)|5\d\d/i.test(m);
    let doneCount = 0;
    setCsvImportProgress({ done: 0, total: toProcess.length });

    for (let i = 0; i < toProcess.length; i += CONCURRENCY) {
      const batch = toProcess.slice(i, i + CONCURRENCY);
      const tandaToken = await getToken({ skipCache: true });
      await Promise.all(batch.map(async ({ index, row }) => {
        const rowNumber = index + 1;
        const payload = buildExpedientePayload(row, csvFieldMappings);
        const reference = (payload.ref_propia as string) || null;
        for (let intento = 0; ; intento++) {
          let message = '';
          try {
            const res = await fetch("/api/expedientes", {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${tandaToken}`, "X-Bulk-Import": "1" },
              body: JSON.stringify(payload),
            });
            const data = await safeJson(res);
            if (res.ok) {
              results[index] = { rowNumber, status: "completed", reference, error_message: null, payload, created_expediente_id: data.data?.id || null };
              break;
            }
            message = data.error || (res.status >= 500 ? `Error del servidor (${res.status})` : "No se pudo crear el expediente");
          } catch (e: any) {
            message = e.message || "No se pudo crear el expediente";
          }
          if (intento < MAX_RETRIES && pasajero(message)) { await new Promise((r) => setTimeout(r, 500 * (intento + 1))); continue; }
          issues.push({ rowNumber, fieldId: "expediente", fieldLabel: "Expediente", message });
          results[index] = { rowNumber, status: "failed", reference, error_message: message, payload };
          break;
        }
        doneCount += 1;
        setCsvImportProgress({ done: doneCount, total: toProcess.length });
      }));
      if (i + CONCURRENCY < toProcess.length) await new Promise((r) => setTimeout(r, 150));
    }

    setCsvImportProgress(null);
    const summary = buildCsvSummary(csvPreviewRows.length, issues);
    setCsvImportSummary(summary);

    if (csvImportBatchId) {
      try {
        const finalToken = await getToken({ skipCache: true });
        await fetch(`/api/expedientes/imports/${csvImportBatchId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${finalToken}` },
          body: JSON.stringify({
            status: summary.successCount > 0 ? "completed" : "failed",
            total_count: summary.totalProcessed,
            completed_count: summary.successCount,
            error_count: summary.errorCount,
            pending_count: 0,
            notes: summary.errorCount > 0
              ? t("Importación finalizada: {ok} correctos, {mal} con errores.", { ok: summary.successCount, mal: summary.errorCount })
              : "Importación completada correctamente.",
          }),
        });
      } catch {}
    }

    const completedCount = results.filter(item => item?.status === "completed").length;
    if (completedCount > 0) {
      fetchExpedientes(true);
      fetchImportHistory(true);
    }

    switchView("csvImportComplete");
  };

  // ── Carga de expedientes ──────────────────────────────────────
  // El backend limita "limit" a 500 por página (aunque se pida más), así que
  // un despacho con más de 500 expedientes se quedaba sin ver el resto -- no
  // había paginación de seguimiento tras la primera página. Ahora, si el total
  // que devuelve el backend supera lo ya cargado, se piden las páginas
  // restantes (offset 500, 1000, ...) hasta traerlas todas.
  const EXPEDIENTES_PAGE_SIZE = 500;
  const fetchExpedientes = useCallback(async (silent = false, _retry = false) => {
    try {
      if (!silent) { setLoading(true); setError(null); }
      const token = await getToken({ skipCache: true });
      const headers = { Authorization: `Bearer ${token}` };
      const res = await fetch(`/api/expedientes?limit=${EXPEDIENTES_PAGE_SIZE}&offset=0`, { headers });
      // Backend recien arrancado: si devuelve 401, esperar y reintentar una vez
      if (res.status === 401 && !_retry) {
        await new Promise(r => setTimeout(r, 1500));
        return fetchExpedientes(silent, true);
      }
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("Error al cargar expedientes"));
      let all: any[] = d.data || [];
      const total = Number(d.total || all.length);
      let offset = all.length;
      while (offset < total) {
        const pageRes = await fetch(`/api/expedientes?limit=${EXPEDIENTES_PAGE_SIZE}&offset=${offset}`, { headers });
        const pageData = await safeJson(pageRes);
        if (!pageRes.ok || !Array.isArray(pageData.data) || !pageData.data.length) break;
        all = all.concat(pageData.data);
        offset += pageData.data.length;
      }
      setExpedientes(sinBorrandose(all));
      // Próximo plazo, última actividad y saldo de cada uno (no frena la lista).
      fetch("/api/expedientes/indicadores", { headers })
        .then((r) => (r.ok ? safeJson(r) : null))
        .then((d) => { if (d?.data) setIndicadores(d.data); })
        .catch(() => {});
    } catch (e: any) {
      if (!silent) setError(e.message);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { fetchExpedientes(); }, [fetchExpedientes]);
  fetchExpedientesRef.current = fetchExpedientes;
  useAutoRefresh(() => fetchExpedientes(true), { intervalMs: 30_000 });

  const cargarVistasGuardadas = useCallback(async () => {
    try {
      const token = await getToken({ skipCache: true });
      const r = await fetch("/api/expedientes/vistas-guardadas", { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(r);
      if (r.ok) setVistasGuardadas(d.data || []);
    } catch { /* sin vistas guardadas */ }
  }, [getToken]);
  useEffect(() => { void cargarVistasGuardadas(); }, [cargarVistasGuardadas]);

  const fetchImportHistory = useCallback(async (silent = false) => {
    try {
      if (!silent) {
        setLoadingImportHistory(true);
        setImportHistoryError(null);
      }
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/expedientes/imports?limit=100", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("Error al cargar el historial de importaciones"));
      setImportHistory(d.data || []);
    } catch (e: any) {
      if (!silent) setImportHistoryError(e.message || t("Error al cargar el historial de importaciones"));
    } finally {
      if (!silent) setLoadingImportHistory(false);
    }
  }, [getToken]);

  useEffect(() => {
    if (viewMode === "csvImportHistory") fetchImportHistory();
  }, [viewMode, fetchImportHistory]);

  useEffect(() => {
    if (viewMode === "documentImport") void fetchDocumentImportHistory();
  }, [viewMode, fetchDocumentImportHistory]);

  useEffect(() => {
    if (documentImportActiveBatch?.status !== "processing") return undefined;
    const interval = window.setInterval(() => {
      void fetchDocumentImportBatch(documentImportActiveBatch.id);
      void fetchDocumentImportHistory(true);
    }, 3000);
    return () => window.clearInterval(interval);
  }, [documentImportActiveBatch?.id, documentImportActiveBatch?.status, fetchDocumentImportBatch, fetchDocumentImportHistory]);

  // Cargar clientes para el modal
  const fetchClientes = useCallback(async () => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/entities?limit=500", {
        headers: { Authorization: `Bearer ${token}` },
      });
      const d = await safeJson(res);
      if (res.ok) setClientes(d.data || []);
    } catch {}
  }, [getToken]);

  useEffect(() => { fetchClientes(); }, [fetchClientes]);

  // ── Filtros ───────────────────────────────────────────────────
  const addFilter    = () => setFilters(prev => [...prev, { id: nextId++, field: "any", value: "" }]);
  const removeFilter = (id: number) => setFilters(prev => prev.filter(f => f.id !== id));
  const updateFilter = (id: number, patch: Partial<ActiveFilter>) =>
    setFilters(prev => prev.map(f => f.id === id ? { ...f, ...patch } : f));
  const clearAllFilters = () => setFilters([{ id: nextId++, field: "any", value: "" }]);
  const hasActiveFilters = filters.some(f => f.value.trim() !== "");

  const archivedFilterActive = filters.some(f => f.field === "estado" && f.value.trim().toLowerCase() === "archivado");
  const deleteTargetIsArchived = !!deleteId && expedientes.find(e => e.id === deleteId)?.estado === "archivado";
  const selectedArchivedCount = Array.from(selectedIds).filter(id => expedientes.find(e => e.id === id)?.estado === "archivado").length;
  const selectedHasArchived = selectedArchivedCount > 0;
  const toggleShowArchived = () => {
    if (archivedFilterActive) {
      setFilters(prev => {
        const next = prev.filter(f => !(f.field === "estado" && f.value.trim().toLowerCase() === "archivado"));
        return next.length ? next : [{ id: nextId++, field: "any", value: "" }];
      });
    } else {
      setFilters(prev => [...prev, { id: nextId++, field: "estado", value: "archivado" }]);
    }
  };

  // Los archivados se ven aparte del listado normal (como una papelera), pero
  // se comportan como un expediente cerrado mientras estén así: de solo
  // lectura hasta que se desarchiven.
  const showingArchived = filters.some(f => f.value.trim().toLowerCase().includes("archivado"));

  // ── Filtrado + ordenación ──────────────────────────────────────
  const conIndicadores = useMemo(
    () => expedientes.map((e) => (indicadores[e.id] ? { ...e, ...indicadores[e.id] } : e)),
    [expedientes, indicadores],
  );
  const contarVista = useCallback(
    (v: VistaRapida) => conIndicadores.filter((e) => e.estado !== "archivado" && cumpleVista(e, v, authUserId)).length,
    [conIndicadores, authUserId],
  );
  const filtered = useMemo(() => {
    let rows = conIndicadores.filter(e => filters.every(f => matchesFilter(e, f.field, f.value)));
    if (!showingArchived) rows = rows.filter(e => e.estado !== "archivado");
    if (vistaRapida !== "todos") rows = rows.filter((e) => cumpleVista(e, vistaRapida, authUserId));
    rows = [...rows].sort((a, b) => {
      let av: any = a[sort] ?? ""; let bv: any = b[sort] ?? "";
      if (sort === "num_exp" || sort === "anio" || sort === "saldo") { av = Number(av) || 0; bv = Number(bv) || 0; }
      else if (sort === "proximo_plazo" || sort === "ultima_actividad") { av = String(av || "9999"); bv = String(bv || "9999"); }
      else { av = String(av).toLowerCase(); bv = String(bv).toLowerCase(); }
      if (av < bv) return dir === "asc" ? -1 : 1;
      if (av > bv) return dir === "asc" ?  1 : -1;
      return 0;
    });
    return rows;
  }, [conIndicadores, filters, sort, dir, showingArchived, vistaRapida, authUserId]);

  // Si el expediente seleccionado deja de verse (filtro, búsqueda, «Ver
  // archivados»…), se quita la selección: antes la barra seguía activa y
  // Baja/Modificar/Duplicar actuaban sobre un expediente que no estaba en pantalla.
  useEffect(() => {
    if (selected && !filtered.some(e => e.id === selected)) setSelected(null);
  }, [filtered, selected]);

  // Esc cierra la ventana de exportar
  useEffect(() => {
    if (!showExportModal) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setShowExportModal(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showExportModal]);

  // Reset page when filter/sort changes
  useEffect(() => { setCurrentPage(1); }, [filters, sort, dir, vistaRapida]);

  const totalPages = Math.ceil(filtered.length / PAGE_SIZE);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage]
  );

  // ── Stats (computed localmente, sin llamada extra a la API) ────
  const stats = useMemo(() => ({
    total:      expedientes.length,
    abiertos:   expedientes.filter(e => e.estado === "abierto").length,
    cerrados:   expedientes.filter(e => e.estado === "cerrado").length,
    suspendidos:expedientes.filter(e => e.estado === "suspendido").length,
    esteAnio:   expedientes.filter(e => e.anio === new Date().getFullYear()).length,
  }), [expedientes]);

  // ── Ordenación ────────────────────────────────────────────────
  const handleSort = (k: SortKey) => {
    if (sort === k) setDir(d => d === "asc" ? "desc" : "asc");
    else { setSort(k); setDir("asc"); }
  };

  // ── CRUD ──────────────────────────────────────────────────────
  const handleSave = async (form: typeof EXP_EMPTY) => {
    setSaving(true); setSaveError(null);
    try {
      const token = await getToken({ skipCache: true });
      const isEdit = !!editItem?.id;
      const payload = { ...form, color: form.color || "ninguno" };
      if (isEdit) {
        // Sin pisar lo que otra persona haya guardado mientras se editaba.
        const r = await guardarSinPisar({
          base: editItem, mios: payload, claves: Object.keys(form).filter((k) => k in ETIQUETAS_EXP), etiquetas: ETIQUETAS_EXP,
          enviar: async (body, version) => {
            const res = await fetch(`/api/expedientes/${editItem.id}`, {
              method: "PUT",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
              body: JSON.stringify({ ...body, ...(version ? { expectedUpdatedAt: version } : {}) }),
            });
            return { status: res.status, data: await safeJson(res).catch(() => ({})) };
          },
        });
        if (r.cancelado) return;
        if (!r.ok && !r.suyos) { setSaveError(r.error || t("No se pudo guardar el expediente.")); return; }
        setShowModal(false); setEditItem(null);
        fetchExpedientes(true);
        return;
      }
      const res = await fetch("/api/expedientes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
      });
      const d = await safeJson(res);
      if (!res.ok) { setSaveError(d.error || t("No se pudo guardar el expediente.")); return; }
      setShowModal(false); setEditItem(null);
      fetchExpedientes(true);
    } catch (e: any) { setSaveError(e.message || t("No se pudo guardar el expediente.")); }
    finally { setSaving(false); }
  };

  const handleDelete = (id: string) => {
    const item = expedientes.find(x => x.id === id);
    if (!item) return;
    setExpedientes(prev => prev.filter(x => x.id !== id));
    setDeleteId(null);
    if (selected === id) setSelected(null);
    startDelete(id, item);
  };

  const handleUndoDelete = () => {
    const item = undoDelete();
    if (item) setExpedientes(prev => [...prev, item]);
  };

  // Si el expediente ya está archivado, "dar de baja" otra vez no tiene
  // sentido -- el diálogo de confirmación cambia a borrado definitivo.
  const [hardDeleteSingleLoading, setHardDeleteSingleLoading] = useState(false);
  const handleHardDeleteSingle = async (id: string) => {
    setHardDeleteSingleLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      await comprobarBorrado(await fetch(`/api/expedientes/${id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }));
      setExpedientes(prev => prev.filter(x => x.id !== id));
      if (selected === id) setSelected(null);
      setDeleteId(null);
    } catch (e: any) { aviso.error(e?.message || t("No se pudo eliminar.")); } finally { setHardDeleteSingleLoading(false); }
  };

  const [unarchiveSingleLoading, setUnarchiveSingleLoading] = useState(false);
  const handleUnarchiveSingle = async (id: string) => {
    setUnarchiveSingleLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      await fetch(`/api/expedientes/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ estado: "abierto" }),
      });
      setExpedientes(prev => prev.map(e => e.id === id ? { ...e, estado: "abierto" } : e));
    } catch { /* ignore */ } finally { setUnarchiveSingleLoading(false); }
  };

  // ── Acciones toolbar ──────────────────────────────────────────
  // En selección múltiple "selected" (fila única) se limpia al entrar --
  // pero si hay exactamente UNA casilla marcada, la barra de herramientas de
  // un solo expediente (Modificar/Correo/Tareas/Adjuntos...) puede seguir
  // operando sobre esa, igual que en Gmail o similares: con 1 marcado se
  // habilitan también las acciones de un solo elemento.
  const toolbarSelected = viewMode === "multiselect"
    ? (selectedIds.size === 1 ? Array.from(selectedIds)[0] : null)
    : selected;
  const selectedExp = useMemo(() => expedientes.find(e => e.id === toolbarSelected), [expedientes, toolbarSelected]);
  // Un expediente archivado es de solo lectura, igual que uno cerrado, hasta que se desarchiva.
  const selectedExpLocked = selectedExp?.estado === "cerrado" || selectedExp?.estado === "archivado";

  // Duplicar: UNA sola lógica para 1 o varios, en cualquier vista -- crea
  // copias (sin id ni núm. de expediente, así que cada una recibe su propio
  // número) de los expedientes elegidos. Siempre pasa por un diálogo de
  // revisión antes de crear nada (antes el de 1 abría el formulario completo
  // y el de varios usaba un confirm() nativo del navegador sin ver nada de
  // lo que se iba a duplicar -- comportamiento distinto e inconsistente).
  const duplicateTargets = useMemo(() => {
    if (selectedIds.size >= 1) return Array.from(selectedIds).map(id => expedientes.find(e => e.id === id)).filter(Boolean) as any[];
    return selectedExp ? [selectedExp] : [];
  }, [selectedIds, selectedExp, expedientes]);
  const [duplicateConfirm, setDuplicateConfirm] = useState(false);
  const [duplicateLoading, setDuplicateLoading] = useState(false);
  const handleDuplicateConfirm = async () => {
    if (!duplicateTargets.length) return;
    setDuplicateLoading(true);
    try {
      const token = await getToken({ skipCache: true });
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}` };
      await Promise.all(duplicateTargets.map(exp => {
        const { id, num_exp, anio, created_at, updated_at, ...rest } = exp;
        return fetch("/api/expedientes", {
          method: "POST",
          headers,
          body: JSON.stringify({ ...rest, descripcion: exp.descripcion ? `${exp.descripcion} (copia)` : "", estado: "abierto" }),
        });
      }));
      setDuplicateConfirm(false);
      setSelectedIds(new Set());
      fetchExpedientes(true);
    } catch { /* ignore */ } finally { setDuplicateLoading(false); }
  };

  const expedienteAvailableColumnItems = useMemo(
    () => EXPEDIENTE_LIST_COLUMNS.filter((column) => !visibleColumns[column.key]).map((column) => ({ key: column.key, label: column.label })),
    [visibleColumns]
  );
  const expedienteVisibleColumnItems = useMemo(
    () => EXPEDIENTE_LIST_COLUMNS.filter((column) => visibleColumns[column.key]).map((column) => ({ key: column.key, label: column.label })),
    [visibleColumns]
  );
  const moveExpedienteColumnsToVisible = useCallback((keys: string[]) => {
    setVisibleColumns((prev) => {
      const next = { ...prev };
      keys.forEach((key) => {
        next[key as ExpedienteListColumnKey] = true;
      });
      return next;
    });
  }, []);
  const moveExpedienteColumnsToAvailable = useCallback((keys: string[]) => {
    setVisibleColumns((prev) => {
      const next = { ...prev };
      keys.forEach((key) => {
        next[key as ExpedienteListColumnKey] = false;
      });
      return next;
    });
  }, []);
  const showAllExpedienteColumns = useCallback(() => {
    setVisibleColumns(EXPEDIENTE_LIST_COLUMNS.reduce((acc, column) => {
      acc[column.key] = true;
      return acc;
    }, {} as Record<ExpedienteListColumnKey, boolean>));
  }, []);
  const moveAllExpedienteColumnsToAvailable = useCallback(() => {
    setVisibleColumns(EXPEDIENTE_LIST_COLUMNS.reduce((acc, column) => {
      acc[column.key] = false;
      return acc;
    }, {} as Record<ExpedienteListColumnKey, boolean>));
  }, []);
  const visibleExpedienteColumnCount = useMemo(
    () => EXPEDIENTE_LIST_COLUMNS.filter((column) => visibleColumns[column.key]).length + 1,
    [visibleColumns]
  );
  const assignExpedienteColor = useCallback(async (color: string) => {
    if (!selectedExp) return;
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/${selectedExp.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...selectedExp, color }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("No se pudo asignar el color"));
      setExpedientes((prev) => prev.map((item) => (item.id === selectedExp.id ? { ...item, color } : item)));
      setShowOpciones(false);
    } catch (e: any) {
      aviso(e?.message || t("No se pudo asignar el color"));
    }
  }, [getToken, selectedExp]);
  const toggleExpedienteEstado = useCallback(async () => {
    if (!selectedExp) return;
    const newEstado = selectedExp.estado === "cerrado" ? "abierto" : "cerrado";
    // Optimistic update
    setExpedientes((prev) => prev.map((e) => e.id === selectedExp.id ? { ...e, estado: newEstado } : e));
    setShowOpciones(false);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/${selectedExp.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...selectedExp, estado: newEstado }),
      });
      const d = await safeJson(res);
      if (!res.ok) {
        // Revert on failure
        setExpedientes((prev) => prev.map((e) => e.id === selectedExp.id ? { ...e, estado: selectedExp.estado } : e));
        aviso(d.error || t("No se pudo cambiar el estado del expediente"));
      }
    } catch {
      setExpedientes((prev) => prev.map((e) => e.id === selectedExp.id ? { ...e, estado: selectedExp.estado } : e));
    }
  }, [getToken, selectedExp]);

  const relatedExpedienteIds = useMemo(() => new Set(relatedExpedientes.map((item) => item.id)), [relatedExpedientes]);

  const loadRelatedExpedientes = useCallback(async (expedienteId: string, silent = false) => {
    try {
      if (!silent) setLoadingRelatedExpedientes(true);
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/${expedienteId}/related`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudieron cargar los expedientes relacionados"));
      setRelatedExpedientes(data.data || []);
    } catch (_e) {
      if (!silent) setRelatedExpedientes([]);
    } finally {
      if (!silent) setLoadingRelatedExpedientes(false);
    }
  }, [getToken]);

  const searchRelacionarExpedientes = useCallback(async (searchValue: string) => {
    if (!selectedExp) return;
    try {
      setRelacionarSearching(true);
      setRelacionarSearchError("");
      const token = await getToken({ skipCache: true });
      const term = searchValue.trim();
      const url = term
        ? `/api/expedientes?limit=100&q=${encodeURIComponent(term)}`
        : "/api/expedientes?limit=25";
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudieron buscar expedientes"));
      setRelacionarResults((data.data || []).filter((item: any) => item.id !== selectedExp.id && !relatedExpedienteIds.has(item.id)));
    } catch (e: any) {
      setRelacionarResults([]);
      setRelacionarSearchError(e?.message || t("No se pudieron buscar expedientes"));
    } finally {
      setRelacionarSearching(false);
    }
  }, [getToken, relatedExpedienteIds, selectedExp]);

  const openRelacionarModal = useCallback(async () => {
    if (!selectedExp) return;
    setShowRelacionarModal(true);
    setRelacionarQuery("");
    setRelacionarResults([]);
    setRelacionarHasSearched(true);
    setRelacionarSearchError("");
    setRelacionarAssociateError("");
    await loadRelatedExpedientes(selectedExp.id);
    await searchRelacionarExpedientes("");
  }, [loadRelatedExpedientes, searchRelacionarExpedientes, selectedExp]);

  const handleRelacionarSearchSubmit = useCallback(async (e?: React.FormEvent) => {
    e?.preventDefault();
    const term = relacionarQuery.trim();
    if (!term) {
      setRelacionarHasSearched(false);
      setRelacionarResults([]);
      return;
    }
    setRelacionarHasSearched(true);
    await searchRelacionarExpedientes(term);
  }, [relacionarQuery, searchRelacionarExpedientes]);

  const associateExpedienteFromList = useCallback(async (relatedId: string) => {
    if (!selected) return;
    try {
      setRelacionarSavingId(relatedId);
      setRelacionarAssociateError("");
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/expedientes/${selected}/related`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ related_expediente_id: relatedId }),
      });
      const data = await safeJson(res);
      if (!res.ok) throw new Error(data.error || t("No se pudo asociar el expediente"));
      setShowRelacionarModal(false);
      setRelacionarQuery("");
      setRelacionarResults([]);
      setRelacionarHasSearched(false);
      await loadRelatedExpedientes(selected, true);
    } catch (e: any) {
      setRelacionarAssociateError(e?.message || t("No se pudo asociar el expediente"));
    } finally {
      setRelacionarSavingId(null);
    }
  }, [getToken, loadRelatedExpedientes, selected]);

  useEffect(() => {
    if (!showRelacionarModal) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [showRelacionarModal]);

  useEffect(() => {
    if (!showRelacionarModal) return;
    if (relacionarDebounceRef.current) clearTimeout(relacionarDebounceRef.current);
    const term = relacionarQuery.trim();
    if (term.length >= 2) {
      relacionarDebounceRef.current = setTimeout(() => {
        setRelacionarHasSearched(true);
        searchRelacionarExpedientes(term);
      }, 380);
    } else if (!term) {
      setRelacionarHasSearched(true);
      searchRelacionarExpedientes("");
    }
    return () => { if (relacionarDebounceRef.current) clearTimeout(relacionarDebounceRef.current); };
  }, [relacionarQuery, showRelacionarModal, searchRelacionarExpedientes]);

  const handleRefresh = async () => {
    setRefreshSpin(true);
    await fetchExpedientes(false);
    setTimeout(() => setRefreshSpin(false), 600);
  };

  const exportTemplates = useMemo(
    () => [DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE, ...customExportTemplates],
    [customExportTemplates]
  );

  const selectedExportTemplate = useMemo(
    () => exportTemplates.find((template) => template.id === selectedExportTemplateId) || DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE,
    [exportTemplates, selectedExportTemplateId]
  );

  const exportPreviewRows = useMemo(() => filtered.slice(0, 12), [filtered]);

  useEffect(() => {
    saveStoredExpedienteExportTemplates(customExportTemplates);
  }, [customExportTemplates]);

  useEffect(() => {
    if (!exportTemplates.some((template) => template.id === selectedExportTemplateId)) {
      setSelectedExportTemplateId(DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.id);
      setSelectedExportFormat(DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.format);
    }
  }, [exportTemplates, selectedExportTemplateId]);

  const availableExportFields = useMemo(
    () => EXPEDIENTE_EXPORT_FIELDS.filter((field) => !exportVisibleFields.includes(field.id)),
    [exportVisibleFields]
  );

  useEffect(() => {
    if (!showExportModal) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [showExportModal]);

  const openExportModal = () => {
    setShowExportModal(true);
    setExportError("");
  };

  const openCreateExportTemplate = () => {
    setExportEditorMode("create");
    setExportTemplateName(t("Nueva plantilla {fecha}", { fecha: new Date().toLocaleDateString("es-ES") }));
    setSelectedExportFormat(selectedExportTemplate?.format || "excel");
    setExportVisibleFields(selectedExportTemplate?.fields?.length ? selectedExportTemplate.fields : DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.fields);
    setExportAvailableSelected([]);
    setExportVisibleSelected([]);
    setExportError("");
    setShowExportTemplateEditor(true);
  };

  const openEditExportTemplate = () => {
    setExportEditorMode("edit");
    setExportTemplateName(selectedExportTemplate.name);
    setSelectedExportFormat(selectedExportTemplate.format);
    setExportVisibleFields(selectedExportTemplate.fields);
    setExportAvailableSelected([]);
    setExportVisibleSelected([]);
    setExportError("");
    setShowExportTemplateEditor(true);
  };

  const moveFieldsToVisible = (fieldIds: string[]) => {
    if (!fieldIds.length) return;
    setExportVisibleFields((prev) => [...prev, ...fieldIds.filter((fieldId) => !prev.includes(fieldId))]);
    setExportAvailableSelected([]);
  };

  const moveFieldsToAvailable = (fieldIds: string[]) => {
    if (!fieldIds.length) return;
    setExportVisibleFields((prev) => prev.filter((fieldId) => !fieldIds.includes(fieldId)));
    setExportVisibleSelected([]);
  };

  const saveExportTemplate = () => {
    const trimmedName = exportTemplateName.trim();
    if (!trimmedName) {
      setExportError(t("Escribe un nombre para la plantilla."));
      return;
    }
    if (!exportVisibleFields.length) {
      setExportError(t("Selecciona al menos un campo visible."));
      return;
    }
    if (exportEditorMode === "edit" && selectedExportTemplate.builtIn) {
      const copyId = `template-${Date.now()}`;
      const nextTemplate: ExportTemplate = {
        id: copyId,
        name: trimmedName,
        format: selectedExportFormat,
        fields: exportVisibleFields,
      };
      setCustomExportTemplates((prev) => [nextTemplate, ...prev]);
      setSelectedExportTemplateId(copyId);
    } else if (exportEditorMode === "edit") {
      setCustomExportTemplates((prev) => prev.map((template) => (
        template.id === selectedExportTemplate.id
          ? { ...template, name: trimmedName, format: selectedExportFormat, fields: exportVisibleFields }
          : template
      )));
    } else {
      const nextTemplate: ExportTemplate = {
        id: `template-${Date.now()}`,
        name: trimmedName,
        format: selectedExportFormat,
        fields: exportVisibleFields,
      };
      setCustomExportTemplates((prev) => [nextTemplate, ...prev]);
      setSelectedExportTemplateId(nextTemplate.id);
    }
    setShowExportTemplateEditor(false);
    setExportError("");
  };

  const deleteSelectedTemplate = () => {
    if (selectedExportTemplate.builtIn) return;
    setCustomExportTemplates((prev) => prev.filter((template) => template.id !== selectedExportTemplate.id));
    setSelectedExportTemplateId(DEFAULT_EXPEDIENTE_EXPORT_TEMPLATE.id);
  };

  const runExport = () => {
    const fields = selectedExportTemplate.fields;
    if (!fields.length) {
      setExportError(t("La plantilla seleccionada no tiene campos configurados."));
      return;
    }
    const resolvedFields = fields
      .map((fieldId) => EXPEDIENTE_EXPORT_FIELDS.find((field) => field.id === fieldId))
      .filter(Boolean) as ExportFieldDef[];
    const headers = resolvedFields.map((field) => field.label);
    const rows = filtered.map((row) => resolvedFields.map((field) => field.getValue(row)));
    const filenameBase = `expedientes_${new Date().toISOString().slice(0, 10)}`;

    if (selectedExportFormat === "xml") {
      const xmlRows = filtered.map((row) => (
        `<expediente>${resolvedFields.map((field) => `<${field.id}>${escapeXml(field.getValue(row))}</${field.id}>`).join("")}</expediente>`
      )).join("");
      downloadTextFile(`<?xml version="1.0" encoding="UTF-8"?><expedientes>${xmlRows}</expedientes>`, `${filenameBase}.xml`, "application/xml;charset=utf-8");
    } else if (selectedExportFormat === "word") {
      const html = buildExcelLikeHtml(headers, rows, "Exportación de expedientes");
      downloadTextFile(html, `${filenameBase}.doc`, "application/msword;charset=utf-8");
    } else {
      const html = buildExcelLikeHtml(headers, rows, "Exportación de expedientes");
      downloadTextFile(html, `${filenameBase}.xls`, "application/vnd.ms-excel;charset=utf-8");
    }

    setShowExportModal(false);
  };

  // ── Teclado: Enter abre seleccionado, Ctrl+F foco búsqueda ────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && selected) navigate(`/dashboard/expedientes/${selected}`);
      if ((e.ctrlKey || e.metaKey) && e.key === "f") {
        e.preventDefault(); firstInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, navigate]);

  // ── Render: carga ─────────────────────────────────────────────
  if (loading) return (
    <div className="flex flex-col items-center justify-center min-h-[60vh]">
      <Spinner size="xl" label={t("Cargando expedientes...")} />
    </div>
  );

  if (error) return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
        <FolderOpen size={20} className="text-rose-600" />{" "}{t("Gestión de Expedientes")}</h1>
      <ConnectionErrorBanner error={error} onRetry={() => fetchExpedientes()} title={t("No se han podido cargar los expedientes")} />
    </div>
  );

  if (viewMode === "csvImport") {
    return (
      <CsvImportView
        fileName={csvFileName}
        onBack={() => switchView("list")}
        onOpenHistory={() => switchView("csvImportHistory")}
        onOpenSettings={() => proximamente(t("Configuración avanzada de importación"))}
        onSelectFile={() => csvInputRef.current?.click()}
        onFileChange={(file) => handleCsvSelected(file)}
        inputRef={csvInputRef}
        clientes={clientes}
        onSaveNew={async (form) => { await handleSave(form); }}
        savingNew={saving}
        onClienteCreated={(cliente) => setClientes((prev) => [...prev, cliente])}
      />
    );
  }

  if (viewMode === "csvImportConfigure") {
    return (
      <CsvImportConfigureView
        fileName={csvFileName}
        csvHeaders={csvHeaders}
        mappings={csvFieldMappings}
        onBack={() => switchView("csvImport")}
        onContinue={() => switchView("csvImportReview")}
        onOpenHistory={() => switchView("csvImportHistory")}
        onOpenSettings={() => proximamente(t("Configuración avanzada de importación"))}
        onSelectFile={() => csvInputRef.current?.click()}
        onChangeMapping={handleCsvMappingChange}
        onFileChange={(file) => handleCsvSelected(file)}
        inputRef={csvInputRef}
      />
    );
  }

  if (viewMode === "csvImportReview") {
    return (
      <CsvImportReviewView
        fileName={csvFileName}
        mappings={csvFieldMappings}
        previewRows={csvPreviewRows}
        validationSummary={validateCsvImport(csvFieldMappings, csvPreviewRows)}
        importProgress={csvImportProgress}
        onBack={() => switchView("csvImportConfigure")}
        onImport={handleImportCsv}
        onOpenHistory={() => switchView("csvImportHistory")}
        onOpenSettings={() => proximamente(t("Configuración avanzada de importación"))}
      />
    );
  }

  if (viewMode === "csvImportComplete") {
    return (
      <CsvImportCompleteView
        fileName={csvFileName}
        summary={csvImportSummary}
        onBack={() => switchView("csvImportReview")}
        onViewDetails={() => switchView("csvImportErrorDetail")}
        onRestart={() => switchView("csvImport")}
        onFinish={() => switchView("list")}
      />
    );
  }

  if (viewMode === "csvImportErrorDetail") {
    return (
      <CsvImportErrorDetailView
        fileName={csvFileName}
        batchId={csvImportBatchId}
        summary={csvImportSummary}
        previewRows={csvPreviewRows}
        mappings={csvFieldMappings}
        onBack={() => switchView("csvImportComplete")}
      />
    );
  }

  if (viewMode === "csvImportHistory") {
    return (
      <CsvImportHistoryView
        rows={importHistory}
        loading={loadingImportHistory}
        error={importHistoryError}
        onBack={() => switchView("csvImport")}
        onReload={() => fetchImportHistory()}
      />
    );
  }

  if (viewMode === "documentImport") {
    return (
      <>
      <DocumentImportView
        zipFile={documentImportZipFile}
        zipFileName={documentImportZipFileName}
        autoAssignOrganizations={documentImportAutoAssignOrganizations}
        selectedClientId={documentImportAssignedClientId}
        selectedProcurador={documentImportAssignedProcurador}
        clients={clientes}
        importBusy={documentImportSubmitting}
        uploadProgress={documentImportUploadProgress}
        uploadStage={documentImportUploadStage}
        importError={documentImportError}
        activeBatch={documentImportActiveBatch}
        activeItems={documentImportItems}
        history={documentImportHistory}
        loadingHistory={documentImportHistoryLoading}
        historyError={documentImportHistoryError}
        successNotice={documentImportSuccessNotice}
        onBack={() => switchView("list")}
        onToggleAutoAssign={() => {
          setDocumentImportAutoAssignOrganizations((prev) => {
            const next = !prev;
            if (!next) {
              setDocumentImportAssignedClientId("");
              setDocumentImportAssignedProcurador("");
            }
            return next;
          });
        }}
        onChangeClient={setDocumentImportAssignedClientId}
        onChangeProcurador={setDocumentImportAssignedProcurador}
        onSelectFile={() => documentImportInputRef.current?.click()}
        onFileChange={(file) => handleDocumentImportZipSelected(file)}
        onStartImport={handleStartDocumentImport}
        onReloadHistory={() => fetchDocumentImportHistory()}
        onVerifyItem={openDocumentImportVerify}
        onDeleteBatch={handleDeleteBatch}
        onReviewBatch={handleReviewBatch}
        onOpenHistory={() => switchView("documentImportHistory")}
        inputRef={documentImportInputRef}
      />

      {deadlineProposal && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 animate-overlay-in">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-modal-in">
            <div className="flex items-center gap-2.5 px-6 py-4 border-b border-slate-100">
              <div className="h-8 w-8 rounded-xl bg-amber-50 flex items-center justify-center shrink-0">
                <AlertTriangle size={15} className="text-amber-600" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">{t("Plazo procesal detectado")}</h2>
                <p className="text-xs text-slate-400">{deadlineProposal.expedienteLabel}</p>
              </div>
            </div>

            <div className="px-6 py-5 space-y-4">
              <p className="text-sm text-slate-600">{t("Se ha detectado una fecha en el documento. ¿Quieres crear el seguimiento en Tareas y Agenda?")}</p>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 space-y-1">
                <p><span className="font-semibold text-slate-700">{t("Aviso previo:")}</span> {deadlineProposal.reminderDate}</p>
                <p><span className="font-semibold text-slate-700">{t("Fecha límite:")}</span> {deadlineProposal.deadlineDate}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1">{t("Tipo de tarea")}</label>
                  <select
                    value={deadlineProposalTipoTarea}
                    onChange={(e) => setDeadlineProposalTipoTarea(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-red-400 focus:outline-none"
                  >
                    <option value="plazo_procesal">{t("Plazo procesal")}</option>
                    <option value="vista_juicio">{t("Vista / Juicio")}</option>
                    <option value="notificacion">{t("Notificación")}</option>
                    <option value="reunion">{t("Reunión")}</option>
                    <option value="escrito">{t("Escrito")}</option>
                    <option value="gestion">{t("Gestión")}</option>
                    <option value="pago">{t("Pago")}</option>
                    <option value="llamada">{t("Llamada")}</option>
                    <option value="diligencia">{t("Diligencia")}</option>
                    <option value="otro">{t("Otro")}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wide mb-1">{t("Tipo de actuación (agenda)")}</label>
                  <select
                    value={deadlineProposalTipoAgenda}
                    onChange={(e) => setDeadlineProposalTipoAgenda(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-red-400 focus:outline-none"
                  >
                    <option value="plazo">{t("Plazo")}</option>
                    <option value="vista">{t("Vista oral")}</option>
                    <option value="reunion">{t("Reunión")}</option>
                    <option value="cita">{t("Cita")}</option>
                    <option value="llamada">{t("Llamada")}</option>
                    <option value="otro">{t("Otro")}</option>
                  </select>
                </div>
              </div>
              {deadlineProposalError && (
                <p className="text-xs font-medium text-rose-600">{deadlineProposalError}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50">
              <button
                type="button"
                disabled={deadlineProposalSaving}
                onClick={() => handleResolveDeadlineProposal("dismiss")}
                className="px-4 py-2 text-sm font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-50"
              >{t("Descartar")}</button>
              <button
                type="button"
                disabled={deadlineProposalSaving}
                onClick={() => handleResolveDeadlineProposal("confirm")}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-white bg-[#ab0433] rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
              >
                {deadlineProposalSaving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}{t("Confirmar y crear")}</button>
            </div>
          </div>
        </div>,
        document.body
      )}
      </>
    );
  }

  if (viewMode === "documentImportVerify" && documentImportVerifyItem) {
    return (
      <DocumentImportVerifyView
        item={documentImportVerifyItem}
        clients={clientes}
        form={documentImportVerifyForm}
        representaA={documentImportRepresentaA}
        saving={documentImportVerifySaving}
        error={documentImportVerifyError}
        onBack={() => {
          setDocumentImportVerifyError(null);
          // Se guarda lo rellenado y se recarga el lote, para que al reabrir este
          // documento salga con el borrador guardado y no con el de la IA.
          void (async () => {
            await saveVerifyDraft();
            if (documentImportActiveBatch) { try { await fetchDocumentImportBatch(documentImportActiveBatch.id); } catch { /* se queda lo que hubiera */ } }
          })();
          setViewMode("documentImport");
        }}
        onChange={(key, value) => { setDocumentImportVerifyForm((prev) => ({ ...prev, [key]: value })); markVerifyDirty(); }}
        onChangeRepresentaA={(value) => {
          setDocumentImportRepresentaA(value);
          markVerifyDirty();
        }}
        onAccept={handleAcceptDocumentImportItem}
      />
    );
  }

  if (viewMode === "documentImportHistory") {
    return (
      <DocumentImportHistoryView
        history={documentImportHistory}
        loading={documentImportHistoryLoading}
        error={documentImportHistoryError}
        onBack={() => switchView("documentImport")}
        onReload={() => fetchDocumentImportHistory()}
        onReviewBatch={handleReviewBatch}
        onDeleteBatch={handleDeleteBatch}
      />
    );
  }

  // ── Render principal ──────────────────────────────────────────
  return (
    <>
      {/* ── Modal Adjuntos ──────────────────────────────────── */}
      {showAdjuntos && toolbarSelected && (
        <AdjuntosModal
          entityId={toolbarSelected}
          entityType="expediente"
          autoOpenAfterAttach={false}
          entityName={selectedExp ? `${selectedExp.ref_expediente || selectedExp.ref_propia || "Exp."} — ${selectedExp.descripcion || ""}` : "Expediente"}
          onClose={() => setShowAdjuntos(false)}
        />
      )}

      <ColumnVisibilityModal
        open={showColumnModal}
        title={t("Modificar columnas del listado")}
        sourceLabel="Expedientes"
        targetLabel="Columnas visibles"
        availableItems={expedienteAvailableColumnItems}
        visibleItems={expedienteVisibleColumnItems}
        onMoveToVisible={moveExpedienteColumnsToVisible}
        onMoveToAvailable={moveExpedienteColumnsToAvailable}
        onMoveAllToVisible={showAllExpedienteColumns}
        onMoveAllToAvailable={moveAllExpedienteColumnsToAvailable}
        onClose={() => setShowColumnModal(false)}
      />

      {showRelacionarModal && selectedExp && typeof document !== "undefined" && createPortal(
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-transparent px-4"
          onClick={() => setShowRelacionarModal(false)}
        >
          <div
            className="w-full max-w-2xl rounded-3xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-100">
              <div>
                <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">{t("Relacionar expediente")}</p>
                <h3 className="text-lg font-bold text-slate-900">{t("Asociar expedientes a")}{" "}{selectedExp.ref_expediente || `${selectedExp.anio}/${selectedExp.num_exp}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRelacionarModal(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-400 hover:text-slate-700 hover:border-slate-300 transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <form onSubmit={handleRelacionarSearchSubmit} className="flex items-center gap-3">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300" />
                  <input
                    value={relacionarQuery}
                    onChange={(e) => setRelacionarQuery(e.target.value)}
                    placeholder={t("Buscar por referencia, descripción, NIG, juzgado...")}
                    autoFocus
                    spellCheck={false}
                    autoComplete="off"
                    className="w-full rounded-2xl border border-slate-200 bg-slate-50 pl-11 pr-4 py-3 text-sm text-slate-700 placeholder:text-slate-400 outline-none transition-colors focus:border-slate-300 focus:bg-white"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!relacionarQuery.trim() || relacionarSearching}
                  className="inline-flex items-center gap-2 px-4 py-3 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {relacionarSearching ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}{t("Buscar")}</button>
              </form>

              {relacionarSearchError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {relacionarSearchError}
                </div>
              )}

              {relacionarAssociateError && (
                <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {relacionarAssociateError}
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 overflow-hidden">
                {!relacionarHasSearched ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 bg-slate-50/60 text-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-300">
                      <Search size={20} />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-600">{t("Busca un expediente")}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{t("Escribe la referencia, descripción, NIG o juzgado")}</p>
                    </div>
                  </div>
                ) : relacionarSearching || loadingRelatedExpedientes ? (
                  <div className="flex items-center justify-center gap-2.5 px-5 py-12 bg-slate-50/60 text-sm text-slate-400">
                    <Loader2 size={16} className="animate-spin" />{t("Buscando expedientes...")}</div>
                ) : relacionarResults.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 bg-slate-50/60 text-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-slate-300">
                      <AlertCircle size={20} />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-600">{t("Sin resultados")}</p>
                      <p className="mt-0.5 text-xs text-slate-400">{t("Prueba con otra búsqueda o revisa si ya están relacionados.")}</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-2 px-4 py-2 bg-slate-50 border-b border-slate-200">
                      <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">
                        {relacionarResults.length} {relacionarResults.length === 1 ? t("expediente encontrado") : t("expedientes encontrados")}
                      </span>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto divide-y divide-slate-100">
                      {relacionarResults.map((item) => {
                        const ref = item.ref_expediente || `${item.anio}/${item.num_exp}`;
                        const tipoConf = TIPOS[item.tipo] || TIPOS.otro;
                        const estadoConf = ESTADOS[item.estado] || ESTADOS.abierto;
                        const meta = [item.cliente_nombre, item.juzgado, item.tipo_proc].filter(Boolean).join(" · ");
                        return (
                          <div key={item.id} className="group flex items-center gap-4 px-4 py-3.5 hover:bg-blue-50/40 transition-colors bg-white">
                            <div className="shrink-0 h-9 w-9 rounded-xl bg-slate-100 group-hover:bg-white group-hover:border group-hover:border-slate-200 flex items-center justify-center text-slate-400 transition-all">
                              <Scale size={15} />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[11px] font-bold bg-slate-100 text-slate-600 rounded px-1.5 py-0.5">
                                  {ref}
                                </span>
                                <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase ${tipoConf.color}`}>
                                  {tipoConf.short}
                                </span>
                                <span className={`text-[10px] font-bold rounded-full px-2 py-0.5 uppercase ${estadoConf.color}`}>
                                  {estadoConf.label}
                                </span>
                              </div>
                              {item.descripcion && (
                                <p className="mt-1 text-sm font-semibold text-slate-800 truncate">{item.descripcion}</p>
                              )}
                              {meta && (
                                <p className="mt-0.5 text-[11px] text-slate-400 truncate">{meta}</p>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => associateExpedienteFromList(item.id)}
                              disabled={relacionarSavingId === item.id}
                              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl disabled:opacity-60 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
                            >
                              {relacionarSavingId === item.id ? <Loader2 size={11} className="animate-spin" /> : <Link2 size={11} />}{t("Asociar")}</button>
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
      )}

      {showExportModal && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 animate-overlay-in" onClick={() => setShowExportModal(false)}>
          <div className="flex h-[92vh] w-full max-w-[95vw] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl overflow-hidden animate-modal-in" onClick={(e) => e.stopPropagation()}>

            {/* Header */}
            <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 flex-shrink-0 bg-white">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.25em] text-slate-400 mb-0.5">{t("Exportar expedientes")}</p>
                <h3 className="text-xl font-bold text-slate-800">{t("Plantillas de exportación")}</h3>
              </div>
              <button type="button" onClick={() => setShowExportModal(false)} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600 transition-colors shadow-sm">
                <X size={14} />
              </button>
            </div>

            {/* Body */}
            <div className="flex flex-1 min-h-0 overflow-hidden">

              {/* Left sidebar: plantilla selector */}
              <div className="w-72 border-r border-slate-200 bg-white p-6 flex flex-col gap-6 flex-shrink-0 shadow-[1px_0_4px_rgba(0,0,0,0.02)]">
                <p className="text-sm text-slate-500 leading-relaxed">{t("Selecciona una plantilla de exportación o configura una nueva con los campos que quieras exportar.")}</p>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-3">{t("Plantilla")}</span>
                  <div className="space-y-2">
                    {exportTemplates.map((template) => {
                      const active = selectedExportTemplateId === template.id;
                      return (
                        <button
                          key={template.id}
                          type="button"
                          onClick={() => { setSelectedExportTemplateId(template.id); setSelectedExportFormat(template.format); }}
                          className={`w-full p-4 rounded-xl border text-left transition-all ${active ? "bg-gradient-to-r from-lime-100 to-lime-50 border-lime-300 shadow-sm" : "bg-white border-slate-200 hover:bg-slate-50"}`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <p className="font-bold text-sm text-slate-800">{template.name}</p>
                              <p className="text-[10px] font-bold text-green-600 uppercase tracking-widest mt-0.5">{template.format}</p>
                            </div>
                            {active && <CheckCircle2 size={16} className="text-red-500 shrink-0" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right area */}
              <div className="flex-1 flex flex-col p-6 bg-[#f8fafc] gap-6 min-w-0 overflow-y-auto">

                {/* Top: format cards + action buttons */}
                <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-4 flex-shrink-0">
                  <div className="flex flex-wrap items-center gap-4">
                    {(["excel", "xml", "word"] as ExportFormat[]).map((format) => {
                      const meta = exportFormatMeta(format);
                      const Icon = meta.icon;
                      const active = selectedExportFormat === format;
                      return (
                        <button
                          key={format}
                          type="button"
                          onClick={() => setSelectedExportFormat(format)}
                          className={`relative flex items-start gap-3 p-3.5 rounded-xl text-left transition-all w-[220px] shadow-sm hover:shadow-md ${active ? `border-2 ${meta.activeBorder} ${meta.activeBg}` : `border border-slate-200 bg-white hover:bg-slate-50`}`}
                        >
                          <Icon size={20} className={`mt-0.5 shrink-0 ${meta.iconColor}`} />
                          <div className="flex-1 pr-5">
                            <p className={`font-bold text-sm block ${meta.labelColor}`}>{meta.label}</p>
                            <p className="text-[10px] text-slate-500 leading-tight block mt-1">{meta.description}</p>
                          </div>
                          {active && <CheckCircle2 size={15} className="text-red-500 absolute top-3 right-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button type="button" onClick={openCreateExportTemplate} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm">{t("Alta")}</button>
                    <button type="button" onClick={deleteSelectedTemplate} disabled={selectedExportTemplate.builtIn} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm disabled:opacity-40 disabled:cursor-not-allowed">{t("Baja")}</button>
                    <button type="button" onClick={openEditExportTemplate} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm">{t("Modificar")}</button>
                    <button type="button" onClick={() => setShowExportModal(false)} className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors shadow-sm ml-2">{t("Cancelar")}</button>
                    <button type="button" onClick={runExport} className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm transition-colors">
                      <Download size={13} />{" "}{t("Exportar")}</button>
                  </div>
                </div>

                {/* Bottom: campos + vista previa */}
                <div className="flex-1 flex flex-col xl:flex-row gap-6 min-h-0">

                  {/* Campos a exportar */}
                  <div className="w-full xl:w-[280px] bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden flex-shrink-0">
                    <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 flex-shrink-0">
                      <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">{t("Campos a exportar")}</span>
                      <span className="px-3 py-1 bg-slate-200 text-slate-700 text-[10px] font-bold rounded-full">{selectedExportTemplate.fields.length}{" "}{t("columnas")}</span>
                    </div>
                    <div className="flex-1 overflow-y-auto py-2">
                      {selectedExportTemplate.fields.map((fieldId) => (
                        <div key={fieldId} className="px-5 py-1.5 text-[13px] text-slate-700">{getExportFieldLabel(fieldId)}</div>
                      ))}
                    </div>
                  </div>

                  {/* Vista previa */}
                  <div className="flex-1 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden min-w-0">
                    <div className="px-5 py-4 flex items-center justify-between border-b border-slate-100 flex-shrink-0 bg-white shadow-sm">
                      <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">{t("Vista previa")}</span>
                      <span className="px-3 py-1 bg-slate-200 text-slate-700 text-[10px] font-bold rounded-full">{exportPreviewRows.length}{" "}{t("filas")}</span>
                    </div>
                    <div className="flex-1 overflow-auto">
                      <table className="border-collapse text-[11px] text-slate-700 w-max min-w-full">
                        <thead className="sticky top-0 z-20">
                          <tr className="bg-slate-50">
                            <th className="w-12 border border-slate-200 bg-slate-50 px-2 py-2 text-center font-bold text-slate-400" />
                            {selectedExportTemplate.fields.map((fieldId, index) => (
                              <th key={`${fieldId}-letter`} className="border border-slate-200 bg-slate-50 px-3 py-2 text-center font-bold text-slate-500">
                                {toExcelColumnLabel(index)}
                              </th>
                            ))}
                          </tr>
                          <tr>
                            <th className="w-12 border border-slate-200 bg-slate-100 px-2 py-2 text-center font-bold text-slate-500 sticky top-[37px] z-10">1</th>
                            {selectedExportTemplate.fields.map((fieldId) => (
                              <th key={fieldId} className="whitespace-nowrap border border-slate-200 bg-[#dbe5f1] px-3 py-2 text-center font-semibold text-slate-700 sticky top-[37px] z-10">
                                {getExportFieldLabel(fieldId)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {exportPreviewRows.map((row, rowIndex) => (
                            <tr key={row.id} className={rowIndex % 2 === 0 ? "bg-white hover:bg-slate-50" : "bg-[#fbfcfe] hover:bg-slate-50"}>
                              <td className="w-12 border border-slate-200 bg-slate-50 px-2 py-2 text-center font-medium text-slate-500 sticky left-0 z-10">{rowIndex + 2}</td>
                              {selectedExportTemplate.fields.map((fieldId) => {
                                const field = EXPEDIENTE_EXPORT_FIELDS.find((item) => item.id === fieldId);
                                return (
                                  <td key={`${row.id}-${fieldId}`} className="border border-slate-200 px-3 py-2 whitespace-nowrap">
                                    {field ? field.getValue(row) : ""}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {exportError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex-shrink-0">
                    {exportError}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {showExportTemplateEditor && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[126] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 animate-overlay-in" onClick={() => setShowExportTemplateEditor(false)}>
          <div className="w-full max-w-4xl rounded-2xl bg-white shadow-2xl overflow-hidden animate-modal-in" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
              <h3 className="text-xl font-bold text-slate-800">{exportEditorMode === "create" ? t("Nueva plantilla de exportación") : t("Modificar plantilla de exportación")}</h3>
              <button type="button" onClick={() => setShowExportTemplateEditor(false)} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600 transition-colors shadow-sm">
                <X size={14} />
              </button>
            </div>
            <div className="p-6 flex flex-col gap-6">
              <div className="grid gap-4 lg:grid-cols-[1fr_64px_1fr]">
                {/* Campos disponibles */}
                <div className="flex flex-col">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{t("Campos disponibles")}</span>
                    <span className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-500 uppercase tracking-wide select-none">{t("Expedientes")}</span>
                  </div>
                  <div className="h-[320px] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {availableExportFields.map((field) => (
                      <label key={field.id} className="flex cursor-pointer items-center gap-2.5 px-4 py-2 transition-colors hover:bg-slate-50 border-b border-slate-100 last:border-b-0">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 rounded border-slate-300 text-red-600"
                          checked={exportAvailableSelected.includes(field.id)}
                          onChange={(e) => setExportAvailableSelected((prev) => e.target.checked ? [...prev, field.id] : prev.filter((id) => id !== field.id))}
                        />
                        <span className="text-sm text-slate-700">{field.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Botones de movimiento */}
                <div className="flex flex-col items-center justify-center gap-2.5">
                  <button type="button" onClick={() => moveFieldsToVisible(exportAvailableSelected)} className="w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:shadow-sm transition-all flex items-center justify-center"><ArrowRight size={16} /></button>
                  <button type="button" onClick={() => moveFieldsToAvailable(exportVisibleSelected)} className="w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:shadow-sm transition-all flex items-center justify-center"><ArrowLeft size={16} /></button>
                  <button type="button" onClick={() => moveFieldsToVisible(availableExportFields.map((f) => f.id))} className="w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:shadow-sm transition-all flex items-center justify-center"><ChevronsRight size={16} /></button>
                  <button type="button" onClick={() => moveFieldsToAvailable([...exportVisibleFields])} className="w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:shadow-sm transition-all flex items-center justify-center"><ChevronsLeft size={16} /></button>
                </div>

                {/* Campos visibles */}
                <div className="flex flex-col">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{t("Campos visibles")}</span>
                    <div className="relative">
                      <button
                        ref={formatDropdownBtnRef}
                        type="button"
                        onClick={() => {
                          if (formatDropdownBtnRef.current) {
                            const r = formatDropdownBtnRef.current.getBoundingClientRect();
                            setFormatDropdownPos({ top: r.bottom + 4, left: r.left, width: r.width });
                          }
                          setShowFormatDropdown(v => !v);
                        }}
                        className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors min-w-[80px] justify-between shadow-sm ${showFormatDropdown ? "bg-slate-100 border-slate-300 text-slate-800" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"}`}
                      >
                        <span>{selectedExportFormat === "excel" ? t("Excel") : selectedExportFormat === "xml" ? t("XML") : t("Word")}</span>
                        <ChevronDown size={11} className="text-slate-400 shrink-0" />
                      </button>
                      {showFormatDropdown && typeof document !== "undefined" && createPortal(
                        <div
                          ref={formatDropdownMenuRef}
                          style={{ position: "fixed", top: formatDropdownPos.top, left: formatDropdownPos.left, minWidth: formatDropdownPos.width, zIndex: 9999 }}
                          className="rounded-xl border border-slate-200 bg-white shadow-xl py-1"
                        >
                          {(["excel", "xml", "word"] as ExportFormat[]).map((fmt) => (
                            <button
                              key={fmt}
                              type="button"
                              onClick={() => { setSelectedExportFormat(fmt); setShowFormatDropdown(false); }}
                              className={`w-full flex items-center gap-2 px-3.5 py-2 text-left text-xs font-medium transition-colors ${selectedExportFormat === fmt ? "bg-slate-100 text-slate-900" : "text-slate-700 hover:bg-slate-50"}`}
                            >
                              {fmt === "excel" ? t("Excel") : fmt === "xml" ? t("XML") : t("Word")}
                            </button>
                          ))}
                        </div>,
                        document.body
                      )}
                    </div>
                  </div>
                  <div className="h-[320px] overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {exportVisibleFields.map((fieldId) => (
                      <label key={fieldId} className="flex cursor-pointer items-center gap-2.5 px-4 py-2 transition-colors hover:bg-slate-50 border-b border-slate-100 last:border-b-0">
                        <input
                          type="checkbox"
                          className="w-3.5 h-3.5 rounded border-slate-300 text-red-600"
                          checked={exportVisibleSelected.includes(fieldId)}
                          onChange={(e) => setExportVisibleSelected((prev) => e.target.checked ? [...prev, fieldId] : prev.filter((id) => id !== fieldId))}
                        />
                        <span className="text-sm text-slate-700">{getExportFieldLabel(fieldId)}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div>
                <label className="mb-2 block text-sm font-semibold text-slate-700">{t("Nombre de la plantilla")}</label>
                <input
                  value={exportTemplateName}
                  onChange={(e) => setExportTemplateName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-4 py-3 text-sm text-slate-700 outline-none focus:border-slate-300 focus:ring-1 focus:ring-slate-200"
                  placeholder={t("Ej. Listado actual")}
                />
              </div>

              {exportError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {exportError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3">
                <button type="button" onClick={() => setShowExportTemplateEditor(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 transition-colors">{t("Cancelar")}</button>
                <button type="button" onClick={saveExportTemplate} className="rounded-lg bg-red-600 px-5 py-2 text-sm font-semibold text-white hover:bg-red-700 transition-colors shadow-sm">{t("Guardar")}</button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ── Modal alta / edición ────────────────────────────── */}
      {showModal && (
        <ExpedienteModal
          editId={editItem?.id}
          initial={editItem ? {
            anio:             editItem.anio,
            ref_propia:       editItem.ref_propia       || "",
            ref_expediente:   editItem.ref_expediente   || "",
            descripcion:      editItem.descripcion      || "",
            tipo:             editItem.tipo             || "judicial",
            cliente_id:       editItem.cliente_id       || "",
            cliente_nombre:   editItem.cliente_nombre   || "",
            contrario:        editItem.contrario        || "",
            procurador:       editItem.procurador       || "",
            abogado_propio:       editItem.abogado_propio       || "",
            abogado_contrario:    editItem.abogado_contrario    || "",
            procurador_contrario: editItem.procurador_contrario || "",
            juzgado:          editItem.juzgado          || "",
            tipo_proc:        editItem.tipo_proc        || "",
            num_autos:        editItem.num_autos        || "",
            nig:              editItem.nig              || "",
            estado:           editItem.estado           || "abierto",
            observaciones:    editItem.observaciones    || "",
            fecha_inicio:     editItem.fecha_inicio     ? editItem.fecha_inicio.slice(0,10) : "",
            fecha_cierre:     editItem.fecha_cierre     ? editItem.fecha_cierre.slice(0,10) : "",
            importe:          editItem.importe          ? String(editItem.importe) : "",
            tipos_asunto:     editItem.tipos_asunto     || "",
            cuantia_principal:editItem.cuantia_principal? String(editItem.cuantia_principal) : "",
            intereses:        editItem.intereses        ? String(editItem.intereses) : "",
            costas:           editItem.costas           ? String(editItem.costas) : "",
            cuantia_total:    editItem.cuantia_total    ? String(editItem.cuantia_total) : "",
            indeterminado:    editItem.indeterminado    || false,
            etapa:            editItem.etapa            || "",
            persona_contacto: editItem.persona_contacto|| "",
            contacto:         editItem.contacto        || "",
            centro:           editItem.centro          || "",
            color:            editItem.color           || "ninguno",
            // num_exp injected so modal can display it
            ...(editItem.num_exp ? { num_exp: editItem.num_exp } : {}),
          } as typeof EXP_EMPTY : EXP_EMPTY}
          clientes={clientes}
          onSave={handleSave}
          onClose={() => { setShowModal(false); setEditItem(null); setSaveError(null); }}
          saving={saving}
          error={saveError}
          onClienteCreated={(cliente) => setClientes((prev) => [...prev, cliente])}
        />
      )}

      {/* ── Modal configurar numeración ─────────────────────── */}
      {showCounterModal && (
        <CounterConfigModal onClose={() => setShowCounterModal(false)} getToken={() => getToken({ skipCache: true })} />
      )}

      {/* ── Confirmar borrado ───────────────────────────────── */}
      <Modal
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        variant="confirm"
        icon={<AlertTriangle size={18} />}
        iconTone="danger"
        title={deleteTargetIsArchived ? t("¿Eliminar definitivamente este expediente?") : t("¿Dar de baja este expediente?")}
        subtitle={deleteTargetIsArchived
          ? t("Ya está archivado. Esto SÍ borra el registro de la base de datos. No hay deshacer.")
          : t("Se archiva (no se borra) y puedes deshacerlo en los próximos 15 segundos.")}
        zIndex={9999}
        footer={
          <>
            <button onClick={() => setDeleteId(null)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
            {deleteTargetIsArchived ? (
              <button onClick={() => handleHardDeleteSingle(deleteId!)} disabled={hardDeleteSingleLoading}
                className="peligro flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg active:scale-95">
                {hardDeleteSingleLoading ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}{t("Eliminar definitivamente")}</button>
            ) : (
              <button onClick={() => handleDelete(deleteId!)} className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg active:scale-95">{t("Dar de baja")}</button>
            )}
          </>
        }
      />

      {/* ── Undo toast ──────────────────────────────────────── */}
      {pendingDelete && (
        <UndoToast
          message="Expediente archivado"
          startedAt={pendingDelete.startedAt}
          onUndo={handleUndoDelete}
          onDismiss={dismissDelete}
        />
      )}
      {pendingBulkDelete && (
        <UndoToast
          message={`${pendingBulkDelete.item.length} expediente${pendingBulkDelete.item.length !== 1 ? "s" : ""} archivado${pendingBulkDelete.item.length !== 1 ? "s" : ""}`}
          startedAt={pendingBulkDelete.startedAt}
          onUndo={handleUndoBulkDelete}
          onDismiss={dismissBulkDelete}
        />
      )}

      <div className="flex flex-col h-full animate-in fade-in duration-300">

        {/* ── Cabecera ──────────────────────────────────────── */}
        <div className="px-6 py-4 border-b border-slate-100 bg-white flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-3">
            <FolderOpen size={20} className="text-red-600" />
            <h1 className="text-xl font-bold text-slate-800">{t("Gestión de Expedientes")}</h1>
          </div>
          <button onClick={() => fetchExpedientes(true)} title={t("Refrescar")}
            className="p-1 rounded hover:bg-slate-50 text-slate-400 hover:text-slate-600 transition-colors">
            <RefreshCw size={14} className={refreshSpin ? "animate-spin" : ""} />
          </button>
        </div>

        <div className="bg-white flex flex-col overflow-hidden flex-1 min-h-0">

          {/* ── Toolbar 1: Acciones ──────────────────────────── */}
          <div className="px-4 sm:px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center flex-shrink-0 z-10">
            {/* Varias líneas si no cabe (antes: scroll horizontal que escondía botones incluso en portátiles). */}
            <div className="flex items-center gap-1.5 flex-wrap pb-0.5">

              {/* Alta */}
              <div ref={altaMenuRef}>
                <button
                  onClick={() => {
                    if (altaMenuRef.current) {
                      const r = altaMenuRef.current.getBoundingClientRect();
                      setAltaMenuPos({ top: r.bottom + 8, left: r.left });
                    }
                    setShowAltaMenu(v => !v);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors shadow-sm">
                  <Plus size={12} />{" "}{t("Alta@@nuevo")}{" "}<ChevronDown size={10} />
                </button>
              </div>
              {showAltaMenu && typeof document !== "undefined" && createPortal(
                <div data-alta-menu style={{ position: "fixed", top: altaMenuPos.top, left: altaMenuPos.left, zIndex: 9999 }}
                  className="w-[300px] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="border-b border-slate-100 bg-slate-50 px-3.5 py-2.5">
                    <p className="text-xs font-semibold text-slate-600">{t("Elige cómo quieres agregar expedientes")}</p>
                  </div>
                  <div className="p-1">
                    <AltaOption icon={Plus} title={t("Crear manualmente")} description={t("Crea un expediente desde cero introduciendo los datos")} iconClassName="bg-green-100 text-green-600" onClick={openManualCreate} />
                    <AltaOption icon={FileSpreadsheet} title={t("Importar desde CSV")} description={t("Sube un archivo CSV con múltiples expedientes")} iconClassName="bg-blue-100 text-blue-600" onClick={openCsvImport} />
                    <AltaOption icon={ClipboardList} title={t("Desde documentos")} description={t("Procesa documentos para crear expedientes")} iconClassName="bg-amber-100 text-amber-700" onClick={openDocumentImport} />
                  </div>
                </div>,
                document.body
              )}

              <div className="w-px h-5 bg-slate-200 mx-1" />

              {/* Baja, Modificar, Duplicar -- Baja/Duplicar trabajan en bloque con 2+ marcados */}
              <ToolBtn icon={Trash2} label={selectedIds.size >= 2 ? t("Baja ({size})", { size: selectedIds.size }) : t("Baja@@expediente")} danger
                disabled={!toolbarSelected && selectedIds.size < 2}
                onClick={() => selectedIds.size >= 2 ? setBulkDeleteConfirm(true) : toolbarSelected && setDeleteId(toolbarSelected)} />
              {selectedExp?.estado === "archivado" && (
                <ToolBtn icon={FolderOpen} label={t("Quitar de archivado")} disabled={unarchiveSingleLoading} onClick={() => toolbarSelected && handleUnarchiveSingle(toolbarSelected)} />
              )}
              <ToolBtn icon={ExternalLink} label={t("Abrir")} disabled={!toolbarSelected} onClick={() => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}`)} />
              <ToolBtn icon={Edit3} label={t("Modificar")} disabled={!toolbarSelected || selectedExpLocked} onClick={() => toolbarSelected && !selectedExpLocked && navigate(`/dashboard/expedientes/${toolbarSelected}?edit=1`)} />
              <ToolBtn icon={Copy} label={duplicateTargets.length > 1 ? t("Duplicar {length}", { length: duplicateTargets.length }) : t("Duplicar")} disabled={!duplicateTargets.length}
                onClick={() => setDuplicateConfirm(true)} />

              <div className="w-px h-5 bg-slate-200 mx-1" />

              {/* Correo, WhatsApp -- en bloque con 2+ marcados */}
              {selectedIds.size >= 2 ? (
                <ToolBtn icon={Mail} label={t("Correo ({size})", { size: selectedIds.size })} onClick={handleBulkComposeEmail} />
              ) : (
                <DropdownToolBtn icon={Mail} label={t("Enviar Correo")} disabled={!toolbarSelected} items={[
                  { label: "Nuevo", icon: Mail, onClick: () => { if (!selectedExp) return; const params = new URLSearchParams({ compose: '1', subject: `Expediente ${selectedExp.anio}/${selectedExp.num_exp} - ${selectedExp.descripcion || ''}`, ...(selectedExp.cliente_email ? { to: selectedExp.cliente_email } : {}), expediente_id: selectedExp.id }); navigate(`/dashboard/correo?${params.toString()}`); } },
                  { label: "Con Plantilla", icon: FileText, onClick: () => { if (!selectedExp) return; const params = new URLSearchParams({ compose: '1', subject: `Expediente ${selectedExp.anio}/${selectedExp.num_exp} - ${selectedExp.descripcion || ''}`, ...(selectedExp.cliente_email ? { to: selectedExp.cliente_email } : {}), expediente_id: selectedExp.id, open_templates: '1' }); navigate(`/dashboard/correo?${params.toString()}`); } },
                  { divider: true, label: '' },
                  { label: "Con Adjuntos", icon: Paperclip, children: [
                    { label: "Nuevo", icon: Mail, onClick: () => { if (!selectedExp) return; const params = new URLSearchParams({ compose: '1', subject: `Expediente ${selectedExp.anio}/${selectedExp.num_exp} - ${selectedExp.descripcion || ''} (con adjuntos)`, ...(selectedExp.cliente_email ? { to: selectedExp.cliente_email } : {}), expediente_id: selectedExp.id, open_attachments: '1' }); navigate(`/dashboard/correo?${params.toString()}`); } },
                    { label: "Con Plantilla", icon: FileText, onClick: () => { if (!selectedExp) return; const params = new URLSearchParams({ compose: '1', subject: `Expediente ${selectedExp.anio}/${selectedExp.num_exp} - ${selectedExp.descripcion || ''}`, ...(selectedExp.cliente_email ? { to: selectedExp.cliente_email } : {}), expediente_id: selectedExp.id, open_templates: '1', open_attachments: '1' }); navigate(`/dashboard/correo?${params.toString()}`); } },
                  ]},
                  { divider: true, label: '' },
                  { label: "MN Sign", icon: Pencil, onClick: () => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}#firma`) },
                ]} />
              )}
              {selectedIds.size >= 2 ? (
                <ToolBtn icon={MessageCircle} label={t("WhatsApp ({size})", { size: selectedIds.size })} onClick={() => setShowBulkWaForm(true)} />
              ) : (
                <DropdownToolBtn icon={MessageCircle} label={t("Enviar WhatsApp")} disabled={!selectedExp?.cliente_id} items={[
                  { label: "Nuevo", icon: MessageCircle, onClick: () => { if (!selectedExp?.cliente_id) return; navigate(`/dashboard/whatsapp?clientId=${selectedExp.cliente_id}&mode=new`); } },
                  { label: "Con Plantilla", icon: FileSpreadsheet, onClick: () => { if (!selectedExp?.cliente_id) return; navigate(`/dashboard/whatsapp?clientId=${selectedExp.cliente_id}&mode=template`); } },
                  { label: "Programar WhatsApp", icon: Bell, onClick: () => { if (!selectedExp?.cliente_id) return; navigate(`/dashboard/whatsapp?clientId=${selectedExp.cliente_id}&mode=schedule`); } },
                  { label: "Sign", icon: Pencil, onClick: () => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}#firma`) },
                  { label: "Ver Conversación", icon: ExternalLink, onClick: () => { if (!selectedExp?.cliente_id) return; navigate(`/dashboard/whatsapp?clientId=${selectedExp.cliente_id}&mode=thread`); } },
                ]} />
              )}

              <div className="w-px h-5 bg-slate-200 mx-1" />

              {/* Sign, Tareas, Asociar, Adjuntos -- Tareas/Asociar trabajan en bloque con 2+ marcados */}
              <ToolBtn icon={PenLine} label={t("Sign")} disabled={!toolbarSelected} onClick={() => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}#firma`)} />
              {selectedIds.size >= 2 ? (
                <ToolBtn icon={ClipboardList} label={t("Tareas ({size})", { size: selectedIds.size })} onClick={() => setShowBulkTareaForm(true)} />
              ) : (
                <DropdownToolBtn icon={ClipboardList} label={t("Tareas")} disabled={!toolbarSelected || selectedExpLocked} items={[
                  { label: "Nueva actuación", icon: Activity, onClick: () => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}?tab=actuacion&newActuacion=1`) },
                  { label: "Crear obligaciones", icon: ClipboardList, onClick: () => toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}?tab=tareas&newTarea=1&type=plazo_procesal`) },
                ]} />
              )}
              <ToolBtn icon={GitMerge} label={selectedIds.size >= 2 ? t("Asociar {size}", { size: selectedIds.size }) : t("Asociar")} disabled={!selectedExp && selectedIds.size < 2} onClick={() => selectedIds.size >= 2 ? handleBulkAsociar() : openRelacionarModal()} />
              <ToolBtn icon={Paperclip} label={t("Adjuntos")} disabled={!toolbarSelected || selectedExpLocked} onClick={() => toolbarSelected && !selectedExpLocked && setShowAdjuntos(true)} />

              <div className="w-px h-5 bg-slate-200 mx-1" />

              {/* Excel */}
              <ToolBtn icon={FileSpreadsheet} label={t("Excel")} onClick={openExportModal} />

              <div className="w-px h-5 bg-slate-200 mx-1" />

              {/* Opciones */}
              <div className="relative" ref={opcionesRef}>
                <button
                  ref={opcionesBtnRef}
                  onClick={() => {
                    if (opcionesBtnRef.current) {
                      const r = opcionesBtnRef.current.getBoundingClientRect();
                      setOpcionesMenuPos({ top: r.bottom + 4, left: r.right - 230 });
                    }
                    setOpcionesSubmenu(null);
                    setShowOpciones(v => !v);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors border shadow-sm ${showOpciones ? "bg-red-50 border-red-300 text-red-700" : "text-slate-600 hover:bg-slate-100 border-slate-200 bg-white"}`}>
                  <MoreHorizontal size={13} />{" "}{t("Opciones")}{" "}<ChevronDown size={10} />
                </button>
                {showOpciones && typeof document !== "undefined" && createPortal(
                  <div data-opciones-menu style={{ position: "fixed", top: opcionesMenuPos.top, left: opcionesMenuPos.left, zIndex: 9999 }}
                    className="bg-white border border-slate-200 rounded-xl shadow-xl min-w-[230px] py-1 overflow-visible">
                    <button onClick={() => proximamente(t("Seleccionar opciones favoritas"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                      <Star size={13} className="text-slate-400 shrink-0" />{" "}{t("Seleccionar Opciones Favoritas")}</button>
                    <button type="button" onClick={() => { setShowColumnModal(true); setShowOpciones(false); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                      <span className="flex items-center gap-2.5"><LayoutList size={13} className="text-slate-400 shrink-0" />{" "}{t("Elegir columnas")}</span>
                    </button>
                    <div className="h-px bg-slate-100 my-1" />
                    <div className="relative">
                      <button type="button" onClick={() => setOpcionesSubmenu(s => s === "ir_a" ? null : "ir_a")} className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                        <span className="flex items-center gap-2.5"><ExternalLink size={13} className="text-slate-400 shrink-0" />{" "}{t("Ir a")}</span>
                        <ChevronRight size={11} className="text-slate-300" />
                      </button>
                      <div className={`absolute right-full -mr-px top-[-1px] z-50 bg-white border border-slate-200 rounded-xl shadow-xl min-w-[180px] py-1 ${opcionesSubmenu === "ir_a" ? "block" : "hidden"}`}>
                        <button onClick={() => { selectedExp?.cliente_id && navigate(`/dashboard/clientes/${selectedExp.cliente_id}`); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><Users size={13} className="text-slate-400 shrink-0" />{" "}{t("Ir a Cliente")}</button>
                        <button onClick={() => { toolbarSelected && navigate(`/dashboard/expedientes/${toolbarSelected}`); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><FolderOpen size={13} className="text-slate-400 shrink-0" />{" "}{t("Ir a Expediente")}</button>
                        <button onClick={() => proximamente(t("Ir a Juzgado"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><ClipboardList size={13} className="text-slate-400 shrink-0" />{" "}{t("Ir a Juzgado")}</button>
                      </div>
                    </div>
                    <div className="relative">
                      <button type="button" onClick={() => setOpcionesSubmenu(s => s === "color" ? null : "color")} className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                        <span className="flex items-center gap-2.5"><Palette size={13} className="text-slate-400 shrink-0" />{" "}{t("Asignar Color")}</span>
                        <ChevronRight size={11} className="text-slate-300" />
                      </button>
                      <div className={`absolute right-full -mr-px top-[-1px] z-50 min-w-[190px] rounded-xl border border-slate-200 bg-white py-1 shadow-xl ${opcionesSubmenu === "color" ? "block" : "hidden"}`}>
                        {[
                          { value: "ninguno", label: "Sin color", dot: "bg-slate-300" },
                          { value: "azul",    label: "Azul suave",    dot: "bg-sky-400" },
                          { value: "verde",   label: "Verde suave",   dot: "bg-emerald-400" },
                          { value: "amarillo",label: "Amarillo suave",dot: "bg-amber-400" },
                          { value: "naranja", label: "Naranja suave", dot: "bg-orange-400" },
                          { value: "rojo",    label: "Rojo suave",    dot: "bg-rose-400" },
                          { value: "morado",  label: "Morado suave",  dot: "bg-violet-400" },
                        ].map((option) => (
                          <button key={option.value} type="button" onClick={() => assignExpedienteColor(option.value)}
                            className="flex w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                            <span className="flex items-center gap-2.5"><span className={`h-2.5 w-2.5 rounded-full ${option.dot}`} />{option.label}</span>
                            {selectedExp?.color === option.value && <Check size={11} className="text-red-500" />}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="h-px bg-slate-100 my-1" />
                    <button disabled={!selectedExp} onClick={toggleExpedienteEstado}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                      {selectedExp?.estado === "cerrado"
                        ? <><Unlock size={13} className="text-slate-400 shrink-0" />{" "}{t("Reabrir expediente")}</>
                        : <><Lock size={13} className="text-slate-400 shrink-0" />{" "}{t("Cerrar expediente")}</>}
                    </button>
                    <button onClick={() => proximamente(t("Alta Acción"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><Zap size={13} className="text-slate-400 shrink-0" />{" "}{t("Alta Acción")}</button>
                    <div className="h-px bg-slate-100 my-1" />
                    <button onClick={() => { setShowCounterModal(true); setShowOpciones(false); }} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><Hash size={13} className="text-slate-400 shrink-0" />{" "}{t("Configurar numeración")}</button>
                    <div className="h-px bg-slate-100 my-1" />
                    <button onClick={() => proximamente(t("Duplicar expediente"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><Copy size={13} className="text-slate-400 shrink-0" />{" "}{t("Duplicar")}</button>
                    <button onClick={() => proximamente(t("Fusionar expedientes"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><GitMerge size={13} className="text-slate-400 shrink-0" />{" "}{t("Fusionar")}</button>
                    <div className="h-px bg-slate-100 my-1" />
                    <button onClick={() => selectedExp && window.open(`https://wa.me/?text=Expediente ${selectedExp.anio}/${selectedExp.num_exp}`, "_blank")} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><Smartphone size={13} className="text-slate-400 shrink-0" />{" "}{t("Enviar SMS")}</button>
                    <div className="relative">
                      <button type="button" onClick={() => setOpcionesSubmenu(s => s === "version" ? null : "version")} className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors">
                        <span className="flex items-center gap-2.5"><History size={13} className="text-slate-400 shrink-0" />{" "}{t("Versión Antigua")}</span>
                        <ChevronRight size={11} className="text-slate-300" />
                      </button>
                      <div className={`absolute right-full -mr-px top-[-1px] z-50 bg-white border border-slate-200 rounded-xl shadow-xl min-w-[180px] py-1 ${opcionesSubmenu === "version" ? "block" : "hidden"}`}>
                        <button onClick={() => proximamente(t("Restaurar versión anterior"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><History size={13} className="text-slate-400 shrink-0" />{" "}{t("Ver historial versiones")}</button>
                        <button onClick={() => proximamente(t("Comparar con versión"))} className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"><RefreshCw size={13} className="text-slate-400 shrink-0" />{" "}{t("Comparar versión")}</button>
                      </div>
                    </div>
                  </div>,
                  document.body
                )}
              </div>

            </div>
          </div>

          {/* ── Vistas rápidas y guardadas (15/12/2026) ──────── */}
          <div className="px-6 pt-2.5 pb-1 bg-white flex items-center gap-1.5 overflow-x-auto modules-scrollbar flex-shrink-0">
            {VISTAS_RAPIDAS.map((v) => {
              const n = v.k === "todos" ? null : contarVista(v.k);
              const on = vistaRapida === v.k;
              return (
                <button key={v.k} type="button" onClick={() => setVistaRapida(v.k)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${on ? "border-red-300 bg-red-50 text-red-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                  {t(v.l)}
                  {n !== null && <span className={`rounded-full px-1.5 text-[10px] font-bold ${on ? "bg-red-600 text-white" : n ? "bg-slate-200 text-slate-700" : "bg-slate-100 text-slate-400"}`}>{n}</span>}
                </button>
              );
            })}
            {vistasGuardadas.length > 0 && <span className="mx-1 h-5 w-px shrink-0 bg-slate-200" />}
            {vistasGuardadas.map((v) => (
              <span key={v.id} className="shrink-0 inline-flex items-center rounded-full border border-violet-200 bg-violet-50 text-xs font-semibold text-violet-700">
                <button type="button" className="pl-3 pr-1.5 py-1" title={t("Aplicar esta vista")}
                  onClick={() => {
                    const f = Array.isArray(v.filtros?.filters) && v.filtros.filters.length ? v.filtros.filters : [{ field: "any", value: "" }];
                    setFilters(f.map((x: any) => ({ id: nextId++, field: String(x.field || "any"), value: String(x.value || "") })));
                    if (VISTAS_RAPIDAS.some((x) => x.k === v.filtros?.vista)) setVistaRapida(v.filtros.vista);
                  }}>{v.nombre}</button>
                <button type="button" title={t("Borrar vista")} className="pr-2 text-violet-400 hover:text-violet-700"
                  onClick={async () => {
                    if (!(await confirmar({ titulo: t("¿Borrar la vista «{n}»?", { n: v.nombre }), confirmar: t("Borrar"), peligro: true }))) return;
                    const token = await getToken({ skipCache: true });
                    try { await comprobarBorrado(await fetch(`/api/expedientes/vistas-guardadas/${v.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } })); }
                    catch (e: any) { aviso.error(e?.message || t("No se pudo eliminar.")); }
                    void cargarVistasGuardadas();
                  }}>×</button>
              </span>
            ))}
            {nombreVista === null ? (
              <button type="button" title={t("Guarda los filtros y la vista de ahora con un nombre")} onClick={() => setNombreVista("")}
                className="shrink-0 rounded-full border border-dashed border-slate-300 px-3 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-50">{t("+ Guardar vista")}</button>
            ) : (
              <form className="shrink-0 flex items-center gap-1"
                onSubmit={async (ev) => {
                  ev.preventDefault();
                  const nombre = nombreVista.trim();
                  if (!nombre) return;
                  const token = await getToken({ skipCache: true });
                  const r = await fetch("/api/expedientes/vistas-guardadas", {
                    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                    body: JSON.stringify({ nombre, filtros: { vista: vistaRapida, filters: filters.filter((f) => f.value.trim()).map((f) => ({ field: f.field, value: f.value })) } }),
                  });
                  const d = await safeJson(r);
                  if (!r.ok) { aviso.error(d.error || t("No se pudo guardar la vista.")); return; }
                  setNombreVista(null);
                  void cargarVistasGuardadas();
                }}>
                <input autoFocus value={nombreVista} maxLength={80} onChange={(e) => setNombreVista(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Escape") setNombreVista(null); }}
                  placeholder={t("Nombre de la vista")} aria-label={t("Nombre de la vista")}
                  className="h-7 w-44 rounded-full border border-slate-300 px-3 text-xs focus:outline-none focus:ring-1 focus:ring-red-400" />
                <button type="submit" className="h-7 rounded-full bg-red-600 px-3 text-xs font-bold text-white hover:bg-red-700">{t("Guardar")}</button>
                <button type="button" onClick={() => setNombreVista(null)} className="h-7 px-2 text-xs text-slate-400 hover:text-slate-600">{t("Cancelar")}</button>
              </form>
            )}
          </div>

          {/* ── Toolbar 2: Filtros y Vistas ──────────────────── */}
          <div className="px-6 py-2.5 border-b border-slate-200 bg-white flex flex-col sm:flex-row items-center justify-between gap-3 flex-shrink-0 z-10">
            <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
              {filters.map((filter, idx) => (
                <FilterRow
                  key={filter.id}
                  filter={filter}
                  onChange={updateFilter}
                  onRemove={removeFilter}
                  canRemove={filters.length > 1}
                  inputRef={idx === 0 ? firstInputRef : undefined}
                />
              ))}
              <button onClick={addFilter} title={t("Añadir filtro")}
                className="flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 text-slate-500 bg-white hover:bg-slate-50 shadow-sm transition-colors">
                <Plus size={13} />
              </button>
              <button onClick={clearAllFilters} title={t("Limpiar filtros")}
                className={`flex items-center justify-center w-8 h-8 rounded-lg border bg-white shadow-sm transition-colors ${hasActiveFilters || filters.length > 1 ? "border-red-300 text-red-500 hover:bg-red-50" : "border-slate-200 text-slate-300"}`}>
                <ListFilter size={12} />
              </button>
              <div className="w-px h-5 bg-slate-200" />
              <button onClick={toggleShowArchived} title={t("Los expedientes dados de baja se archivan, no se borran -- aquí se ven")}
                className={`flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold shadow-sm transition-colors ${
                  archivedFilterActive ? "border-red-300 bg-red-50 text-red-600" : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                }`}>
                <FolderOpen size={12} />
                {archivedFilterActive ? t("Viendo archivados") : t("Ver archivados")}
              </button>
            </div>
            <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
              <span className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-500">
                {filtered.length !== expedientes.length
                  ? <span className="text-amber-600 font-semibold">{filtered.length}{" "}{t("de")}{" "}{expedientes.length}</span>
                  : <span className="text-slate-600">{expedientes.length} {expedientes.length === 1 ? t("registro") : t("registros")}</span>}
              </span>
              <div className="flex h-8 items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm">
                {!isMobile && (
                  <button onClick={() => switchView("list")} title={t("Vista listado")}
                    className={`flex h-7 w-7 items-center justify-center rounded-md transition-all ${viewMode === "list" ? "bg-red-50 text-red-600" : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"}`}>
                    <AlignJustify size={12} />
                  </button>
                )}
                <button onClick={() => switchView("detail")} title={t("Vista detalle")}
                  className={`flex h-7 w-7 items-center justify-center rounded-md transition-all ${viewMode === "detail" ? "bg-red-50 text-red-600" : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"}`}>
                  <LayoutList size={12} />
                </button>
                <button onClick={() => switchView("multiselect")} title={t("Selección múltiple")}
                  className={`flex h-7 w-7 items-center justify-center rounded-md transition-all ${viewMode === "multiselect" ? "bg-red-50 text-red-600" : "text-slate-400 hover:text-slate-600 hover:bg-slate-50"}`}>
                  <ListChecks size={12} />
                </button>
              </div>
              <button onClick={handleRefresh} title={t("Refrescar datos")}
                className="flex items-center justify-center w-8 h-8 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50 transition-all bg-white shadow-sm">
                <RefreshCw size={13} className={refreshSpin ? "animate-spin" : ""} />
              </button>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════
              VISTA LISTA — tabla densa compacta
          ══════════════════════════════════════════════════ */}
          {viewMode === "list" && (
          <div className="overflow-auto flex-1">
            <table className="w-full text-left text-sm min-w-[1100px]">
              <thead className="bg-slate-50 border-b border-slate-100 sticky top-0 z-10">
                <tr>
                  {visibleColumns.anio && <Th label={t("Año")}                    sk="anio"          sort={sort} dir={dir} onSort={handleSort} className="w-14 pl-4" />}
                  {visibleColumns.num_exp && <Th label={t("Núm. Exp")}               sk="num_exp"        sort={sort} dir={dir} onSort={handleSort} className="w-16" />}
                  {visibleColumns.ref_propia && <Th label={t("Ref. Propia")}                                 sort={sort} dir={dir} onSort={handleSort} className="w-24" />}
                  {visibleColumns.descripcion && <Th label={t("Descripción Expediente")} sk="descripcion"    sort={sort} dir={dir} onSort={handleSort} className="min-w-[180px]" />}
                  {visibleColumns.tipo && <Th label={t("Tipo de Expediente")}     sk="tipo"           sort={sort} dir={dir} onSort={handleSort} className="w-40" />}
                  {visibleColumns.cliente_nombre && <Th label={t("Cliente")}                sk="cliente_nombre" sort={sort} dir={dir} onSort={handleSort} className="w-36" />}
                  {visibleColumns.contrario && <Th label={t("Contrario")}              sk="contrario"      sort={sort} dir={dir} onSort={handleSort} className="w-36" />}
                  {visibleColumns.procurador && <Th label={t("Procurador Propio")}                          sort={sort} dir={dir} onSort={handleSort} className="w-32" />}
                  {visibleColumns.juzgado && <Th label={t("Juzgado Principal")}      sk="juzgado"        sort={sort} dir={dir} onSort={handleSort} className="w-44" />}
                  {visibleColumns.tipo_proc && <Th label={t("Tipo Procedimiento")}                         sort={sort} dir={dir} onSort={handleSort} className="w-28" />}
                  {visibleColumns.num_autos && <Th label={t("Núm. Autos")}                                 sort={sort} dir={dir} onSort={handleSort} className="w-24" />}
                  {visibleColumns.nig && <Th label={t("NIG")}                                        sort={sort} dir={dir} onSort={handleSort} className="w-28" />}
                  {EXPEDIENTE_LIST_COLUMNS.filter((c) => !COLUMNAS_FIJAS.has(c.key) && visibleColumns[c.key]).map((c) => (
                    <Th key={c.key} label={t(c.label)} sk={(["proximo_plazo", "ultima_actividad", "saldo", "fecha_inicio"].includes(c.key) ? c.key : undefined) as any}
                      sort={sort} dir={dir} onSort={handleSort} className="whitespace-nowrap" />
                  ))}
                  {visibleColumns.estado && <Th label={t("Estado")}                 sk="estado"         sort={sort} dir={dir} onSort={handleSort} className="w-24" />}
                  <th className="px-3 py-2.5 w-10" />
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={visibleExpedienteColumnCount} className="py-20 text-center">
                      <div className="flex flex-col items-center gap-3 text-slate-400">
                        <FolderOpen size={36} className="opacity-15" />
                        <p className="font-medium text-sm">
                          {hasActiveFilters || filters.length > 1
                            ? t("No hay expedientes con esos filtros")
                            : t("No hay expedientes todavía")}
                        </p>
                        {!hasActiveFilters && filters.length === 1 && (
                          <button onClick={() => { setEditItem(null); setSaveError(null); setShowModal(true); }}
                            className="text-red-600 text-xs font-bold hover:underline">{t("+ Crear el primer expediente")}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : filtered.map((exp, rowIdx) => {
                  const isSel      = selected === exp.id;
                  const tipoConf   = TIPOS[exp.tipo]   || TIPOS.otro;
                  const estadoConf = ESTADOS[exp.estado] || ESTADOS.abierto;
                  const colorStyle = EXPEDIENTE_ROW_COLOR_STYLES[exp.color || "ninguno"] || EXPEDIENTE_ROW_COLOR_STYLES.ninguno;
                  return (
                    <tr
                      key={exp.id}
                      onClick={() => setSelected(isSel ? null : exp.id)}
                      onDoubleClick={() => navigate(`/dashboard/expedientes/${exp.id}`)}
                      className={`border-b border-slate-50 cursor-pointer transition-colors group${rowIdx < 12 ? ' anim-fade-up' : ''}
                        ${isSel ? colorStyle.rowSelected : colorStyle.row}`}
                      style={rowIdx < 12 ? { animationDelay: `${rowIdx * 35}ms` } : undefined}
                    >
                      {/* Año */}
                      {visibleColumns.anio && <td className={`pl-4 pr-3 py-3 font-mono relative ${isSel ? colorStyle.yearSelected : colorStyle.year}`}>
                        {exp.estado === "cerrado" && (
                          <span className="absolute top-0 left-0 w-4 h-4 bg-amber-500" style={{ clipPath: "polygon(0 0, 100% 0, 0 100%)" }} title={t("Expediente cerrado")} />
                        )}
                        {exp.anio}
                      </td>}

                      {/* Núm */}
                      {visibleColumns.num_exp && <td className="px-3 py-3">
                        <span className={`font-extrabold text-base ${isSel ? colorStyle.numberSelected : colorStyle.number}`}>{exp.num_exp}</span>
                      </td>}

                      {/* Ref */}
                      {visibleColumns.ref_propia && <td className="px-3 py-3 font-mono text-slate-400 whitespace-nowrap">
                        {exp.ref_propia || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Descripción */}
                      {visibleColumns.descripcion && <td className="px-3 py-3">
                        <span title={exp.descripcion || undefined} className={`font-semibold truncate block max-w-[220px] xl:max-w-[300px] 2xl:max-w-[420px] ${isSel ? colorStyle.descriptionSelected : "text-slate-800"}`}>
                          {exp.descripcion || <span className="text-slate-300 font-normal">{t("Sin descripción")}</span>}
                        </span>
                      </td>}

                      {/* Tipo */}
                      {visibleColumns.tipo && <td className="px-3 py-3 text-xs text-slate-600 uppercase whitespace-nowrap font-medium">
                        {tipoConf.label}
                      </td>}

                      {/* Cliente */}
                      {visibleColumns.cliente_nombre && <td className="px-3 py-3">
                        {exp.cliente_id ? (
                          <button
                            onClick={e => { e.stopPropagation(); navigate(`/dashboard/clientes/${exp.cliente_id}`); }}
                            title={exp.cliente_nombre || undefined}
                            className="appearance-none p-0 leading-normal text-blue-600 hover:text-blue-800 hover:underline font-semibold text-left truncate block max-w-[130px] 2xl:max-w-[220px]">
                            {exp.cliente_nombre || t("Ver")}
                          </button>
                        ) : (
                          <span className="text-slate-400 truncate block max-w-[130px]">
                            {exp.cliente_nombre || <span className="text-slate-200">—</span>}
                          </span>
                        )}
                      </td>}

                      {/* Contrario */}
                      {visibleColumns.contrario && <td title={exp.contrario || undefined} className="px-3 py-3 text-slate-500 truncate max-w-[130px] 2xl:max-w-[200px]">
                        {exp.contrario || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Procurador */}
                      {visibleColumns.procurador && <td title={exp.procurador || undefined} className="px-3 py-3 text-slate-400 truncate max-w-[120px] 2xl:max-w-[200px]">
                        {exp.procurador || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Juzgado */}
                      {visibleColumns.juzgado && <td title={exp.juzgado || undefined} className="px-3 py-3 text-slate-400 truncate max-w-[150px] 2xl:max-w-[240px]">
                        {exp.juzgado || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Tipo proc */}
                      {visibleColumns.tipo_proc && <td title={exp.tipo_proc || undefined} className="px-3 py-3 text-slate-400 uppercase whitespace-nowrap truncate max-w-[170px] 2xl:max-w-[260px]">
                        {exp.tipo_proc || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Núm. Autos */}
                      {visibleColumns.num_autos && <td className="px-3 py-3 font-mono text-slate-400">
                        {exp.num_autos || <span className="text-slate-200">—</span>}
                      </td>}

                      {/* NIG */}
                      {visibleColumns.nig && <td className="px-3 py-3 font-mono text-slate-300">
                        {exp.nig ? <span title={exp.nig}>{exp.nig.slice(0,12)}{exp.nig.length > 12 ? "…" : ""}</span> : <span className="text-slate-200">—</span>}
                      </td>}

                      {/* Estado */}
                      {EXPEDIENTE_LIST_COLUMNS.filter((c) => !COLUMNAS_FIJAS.has(c.key) && visibleColumns[c.key]).map((c) => (
                        <td key={c.key} className="px-3 py-3 text-slate-500">{valorColumnaExtra(c.key, exp)}</td>
                      ))}
                      {visibleColumns.estado && <td className="px-3 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {estadoConf.label}
                      </td>}

                      {/* Abrir */}
                      <td className="px-3 py-3 text-right">
                        <button
                          onClick={e => { e.stopPropagation(); navigate(`/dashboard/expedientes/${exp.id}`); }}
                          className="p-1 rounded-lg text-slate-200 hover:text-red-500 hover:bg-red-50 transition-colors inline-flex opacity-0 group-hover:opacity-100"
                          title={t("Abrir expediente")}>
                          <ExternalLink size={14} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}

          {/* ══════════════════════════════════════════════════
              VISTA DETALLE — tarjetas expandibles
          \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */}
          {/* ── VISTA MULTISELECT ─────────────────────────────── */}
          {viewMode === "multiselect" && (
            <div className="flex flex-col flex-1 overflow-hidden">
              {/* Barra de acciones masivas */}
              <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-100 bg-slate-50/80 flex-wrap">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.size === filtered.length}
                    ref={el => { if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < filtered.length; }}
                    onChange={e => e.target.checked ? selectAll() : deselectAll()}
                    className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer"
                  />
                  <span className="text-xs font-semibold text-slate-600">
                    {selectedIds.size > 0
                      ? t("{size} seleccionado{v}", { size: selectedIds.size, v: selectedIds.size !== 1 ? "s" : "" })
                      : t("Seleccionar todo")}
                  </span>
                </label>

                {selectedIds.size > 0 && (
                  <>
                    <div className="w-px h-4 bg-slate-200" />
                    <div className="relative" ref={bulkStateMenuRef}>
                      <button
                        onClick={() => setShowBulkStateMenu(v => !v)}
                        disabled={bulkStateLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50"
                      >
                        <Activity size={12} />{t("Cambiar estado")}<ChevronDown size={10} className={showBulkStateMenu ? "rotate-180" : ""} />
                      </button>
                      {showBulkStateMenu && (
                        <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden min-w-[160px]">
                          {Object.entries(ESTADOS).map(([key, conf]) => (
                            <button key={key} onClick={() => handleBulkChangeState(key)}
                              className="w-full flex items-center gap-2 px-3 py-2.5 text-xs font-semibold text-left hover:bg-slate-50 transition-colors">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${conf.color}`}>{conf.label}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="relative" ref={bulkReassignRef}>
                      <button
                        onClick={() => setShowBulkReassign(v => !v)}
                        disabled={bulkReassignLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50"
                      >
                        <Users size={12} />{t("Reasignar")}</button>
                      {showBulkReassign && (
                        <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl p-3 min-w-[220px]">
                          <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{t("Abogado responsable")}</label>
                          <select value={bulkReassignUser} onChange={(e) => setBulkReassignUser(e.target.value)} aria-label={t("Abogado responsable")}
                            className="mb-1.5 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-red-400">
                            <option value="">{t("Externo o sin usuario (escribir el nombre)")}</option>
                            {miembrosOrg.map((m) => <option key={m.userId} value={m.userId}>{m.nombre}</option>)}
                          </select>
                          <div className={`flex items-center gap-1.5 ${bulkReassignUser ? "hidden" : ""}`}>
                            <input
                              autoFocus
                              value={bulkReassignValue}
                              onChange={e => setBulkReassignValue(e.target.value)}
                              onKeyDown={e => { if (e.key === "Enter") handleBulkReassign(); }}
                              placeholder={t("Nombre del abogado")}
                              className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-red-400"
                            />
                            <button
                              onClick={handleBulkReassign}
                              disabled={(!bulkReassignValue.trim() && !bulkReassignUser) || bulkReassignLoading}
                              className="shrink-0 flex items-center justify-center w-7 h-7 rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-40 transition-colors"
                            >
                              {bulkReassignLoading ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                            </button>
                          </div>
                          {bulkReassignUser && (
                            <button onClick={handleBulkReassign} disabled={bulkReassignLoading}
                              className="w-full rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-40">
                              {bulkReassignLoading ? <Loader2 size={12} className="mx-auto animate-spin" /> : t("Asignar")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="relative" ref={bulkEtapaRef}>
                      <button onClick={() => setShowBulkEtapa((v) => !v)} disabled={bulkEtapaLoading}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors disabled:opacity-50">
                        {bulkEtapaLoading ? <Loader2 size={12} className="animate-spin" /> : <ListChecks size={12} />}{t("Cambiar etapa")}<ChevronDown size={10} className={showBulkEtapa ? "rotate-180" : ""} />
                      </button>
                      {showBulkEtapa && (
                        <div className="absolute left-0 top-full mt-1 z-50 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden min-w-[220px] max-h-72 overflow-y-auto">
                          {tiposSeleccion.length !== 1 ? (
                            <p className="px-3 py-2.5 text-xs text-slate-500">{t("Elige expedientes con la misma ruta de tramitación (o del mismo tipo si no tienen ruta): cada una tiene sus etapas.")}</p>
                          ) : bulkEtapas === null ? (
                            <div className="flex justify-center py-3"><Loader2 size={14} className="animate-spin text-slate-300" /></div>
                          ) : bulkEtapas.map((et) => (
                            <button key={et} onClick={() => void handleBulkEtapa(et)}
                              className="w-full px-3 py-2.5 text-xs font-semibold text-left text-slate-700 hover:bg-slate-50 transition-colors">{t(et)}</button>
                          ))}
                        </div>
                      )}
                    </div>
                    <button onClick={handleBulkExport}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors">
                      <Download size={12} />{t("Exportar")}</button>
                    {selectedHasArchived && (
                      <>
                        <button onClick={handleBulkUnarchive} disabled={unarchiveLoading}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors">
                          {unarchiveLoading ? <Loader2 size={12} className="animate-spin" /> : <FolderOpen size={12} />}{t("Quitar de archivado")}</button>
                        <button onClick={() => setHardDeleteConfirm(true)}
                          className="peligro flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white bg-red-700 hover:bg-red-800 border border-red-800 rounded-lg transition-colors">
                          <Trash2 size={12} />{t("Eliminar definitivamente")}</button>
                      </>
                    )}
                    <button onClick={deselectAll}
                      className="ml-auto flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={11} />{" "}{t("Limpiar")}</button>
                  </>
                )}
              </div>

              {/* Lista con checkboxes */}
              <div className="overflow-auto flex-1">
                <table className="w-full text-left text-sm min-w-[600px]">
                  <thead className="bg-slate-50 border-b border-slate-100 sticky top-0 z-10">
                    <tr>
                      <th className="pl-4 pr-2 py-2.5 w-10">
                        <input type="checkbox"
                          checked={filtered.length > 0 && selectedIds.size === filtered.length}
                          ref={el => { if (el) el.indeterminate = selectedIds.size > 0 && selectedIds.size < filtered.length; }}
                          onChange={e => e.target.checked ? selectAll() : deselectAll()}
                          className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer" />
                      </th>
                      <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide w-20">{t("Exp.")}</th>
                      <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide">{t("Descripción")}</th>
                      <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide w-32 hidden sm:table-cell">{t("Tipo")}</th>
                      <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide w-32 hidden md:table-cell">{t("Cliente")}</th>
                      <th className="px-3 py-2.5 text-[11px] font-bold text-slate-500 uppercase tracking-wide w-24">{t("Estado")}</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.length === 0 ? (
                      <tr><td colSpan={7} className="py-20 text-center text-slate-400">
                        <div className="flex flex-col items-center gap-3">
                          <FolderOpen size={36} className="opacity-15" />
                          <p className="font-medium text-sm">{t("No hay expedientes")}</p>
                        </div>
                      </td></tr>
                    ) : filtered.map(exp => {
                      const isSel = selectedIds.has(exp.id);
                      const tipoConf   = TIPOS[exp.tipo]   || TIPOS.otro;
                      const estadoConf = ESTADOS[exp.estado] || ESTADOS.abierto;
                      return (
                        <tr key={exp.id} onClick={() => toggleSelectId(exp.id)}
                          className={`border-b border-slate-50 cursor-pointer transition-colors group ${isSel ? "bg-red-50 hover:bg-red-100" : "hover:bg-slate-50"}`}>
                          <td className="pl-4 pr-2 py-3">
                            <input type="checkbox" checked={isSel}
                              onChange={() => toggleSelectId(exp.id)} onClick={e => e.stopPropagation()}
                              className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer" />
                          </td>
                          <td className="px-3 py-3 relative">
                            {exp.estado === "cerrado" && (
                              <span className="absolute top-0 left-0 w-4 h-4 bg-amber-500" style={{ clipPath: "polygon(0 0, 100% 0, 0 100%)" }} title={t("Expediente cerrado")} />
                            )}
                            <span className={`font-extrabold text-base ${isSel ? "text-red-700" : "text-slate-700"}`}>{exp.anio}/{exp.num_exp}</span>
                          </td>
                          <td className="px-3 py-3">
                            <span className="font-semibold text-slate-800 truncate block max-w-[280px]">
                              {exp.descripcion || <span className="text-slate-300 font-normal">{t("Sin descripción")}</span>}
                            </span>
                            {exp.cliente_nombre && <span className="text-xs text-slate-400 block md:hidden truncate">{exp.cliente_nombre}</span>}
                          </td>
                          <td className="px-3 py-3 hidden sm:table-cell">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${tipoConf.color}`}>{tipoConf.short}</span>
                          </td>
                          <td className="px-3 py-3 hidden md:table-cell">
                            <span className="text-xs text-slate-600 truncate block max-w-[120px]">{exp.cliente_nombre || "—"}</span>
                          </td>
                          <td className="px-3 py-3">
                            <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${estadoConf.color}`}>{estadoConf.label}</span>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <button onClick={e => { e.stopPropagation(); navigate(`/dashboard/expedientes/${exp.id}`); }}
                              className="p-1 rounded-lg text-slate-200 hover:text-red-500 hover:bg-red-50 transition-colors inline-flex opacity-0 group-hover:opacity-100" title={t("Abrir")}>
                              <ExternalLink size={13} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ── Confirmar borrado masivo ── */}
          <Modal
            open={!!bulkDeleteConfirm}
            onClose={() => setBulkDeleteConfirm(false)}
            variant="confirm"
            icon={<AlertTriangle size={18} />}
            iconTone="danger"
            title={t("¿Dar de baja {size} expediente{v}?", { size: selectedIds.size, v: selectedIds.size !== 1 ? "s" : "" })}
            subtitle={t("Se archivan (no se borran) y puedes deshacerlo en los próximos 15 segundos.")}
            zIndex={9999}
            footer={
              <>
                <button onClick={() => setBulkDeleteConfirm(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
                <button onClick={handleBulkDelete} className="px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-lg active:scale-95">{t("Dar de baja")}</button>
              </>
            }
          />

          {/* ── Confirmar borrado definitivo (sin deshacer) ── */}
          <Modal
            open={hardDeleteConfirm}
            onClose={() => setHardDeleteConfirm(false)}
            variant="confirm"
            icon={<AlertTriangle size={18} />}
            iconTone="danger"
            title={t("¿Eliminar definitivamente {selectedArchivedCount} expediente{v}?", { selectedArchivedCount: selectedArchivedCount, v: selectedArchivedCount !== 1 ? "s" : "" })}
            subtitle={
              selectedArchivedCount < selectedIds.size
                ? t("Esto SÍ borra el registro de la base de datos. No hay deshacer. Los {v} seleccionados que no están archivados no se tocan.", { v: selectedIds.size - selectedArchivedCount })
                : t("Esto SÍ borra el registro de la base de datos. No hay deshacer.")
            }
            zIndex={9999}
            footer={
              <>
                <button onClick={() => setHardDeleteConfirm(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
                <button onClick={handleBulkHardDelete} disabled={hardDeleteLoading}
                  className="peligro flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg active:scale-95">
                  {hardDeleteLoading ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}{t("Eliminar definitivamente")}</button>
              </>
            }
          />

          {/* ── Crear tarea en bloque (varios expedientes a la vez) ── */}
          <Modal
            open={showBulkTareaForm}
            onClose={() => { setShowBulkTareaForm(false); setBulkTareaError(""); }}
            variant="confirm"
            icon={<ClipboardList size={18} />}
            title={t("Crear tarea en {size} expedientes", { size: selectedIds.size })}
            subtitle={t("Se crea la misma tarea en cada uno de los expedientes marcados.")}
            zIndex={9999}
            footer={
              <>
                <button onClick={() => { setShowBulkTareaForm(false); setBulkTareaError(""); }} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
                <button onClick={handleBulkCreateTarea} disabled={!bulkTareaTitulo.trim() || bulkTareaLoading}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg active:scale-95">
                  {bulkTareaLoading ? <Loader2 size={12} className="animate-spin" /> : <ClipboardList size={12} />}{t("Crear")}</button>
              </>
            }
          >
            <div className="space-y-3">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{t("Título")}</span>
                <input
                  autoFocus
                  value={bulkTareaTitulo}
                  onChange={e => setBulkTareaTitulo(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter" && bulkTareaTitulo.trim()) handleBulkCreateTarea(); }}
                  placeholder={t("Ej. Revisar plazo de contestación")}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-400"
                />
              </label>
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{t("Tipo")}</span>
                <select value={bulkTareaTipo} onChange={e => setBulkTareaTipo(e.target.value as "tarea" | "plazo")}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-400 bg-white">
                  <option value="tarea">{t("Tarea")}</option>
                  <option value="plazo">{t("Plazo procesal")}</option>
                </select>
              </label>
              {bulkTareaError && <p className="text-xs text-red-600">{bulkTareaError}</p>}
            </div>
          </Modal>

          {/* ── Duplicar (1 o varios, misma ventana de revisión siempre) ── */}
          <Modal
            open={duplicateConfirm}
            onClose={() => setDuplicateConfirm(false)}
            variant="confirm"
            icon={<Copy size={18} />}
            title={duplicateTargets.length > 1 ? t("¿Duplicar {length} expedientes?", { length: duplicateTargets.length }) : t("¿Duplicar este expediente?")}
            subtitle={t("Se crea una copia con número propio de cada uno; el original no se toca.")}
            zIndex={9999}
            footer={
              <>
                <button onClick={() => setDuplicateConfirm(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
                <button onClick={handleDuplicateConfirm} disabled={!duplicateTargets.length || duplicateLoading}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg active:scale-95">
                  {duplicateLoading ? <Loader2 size={12} className="animate-spin" /> : <Copy size={12} />}{t("Duplicar")}</button>
              </>
            }
          >
            <ul className="max-h-48 overflow-y-auto space-y-1.5 text-sm">
              {duplicateTargets.map(exp => (
                <li key={exp.id} className="flex items-center gap-2 text-slate-600">
                  <span className="font-mono text-xs font-bold text-slate-400 shrink-0">{exp.anio}/{exp.num_exp}</span>
                  <span className="truncate">{exp.descripcion || t("Sin descripción")}</span>
                </li>
              ))}
            </ul>
          </Modal>

          {/* ── Enviar WhatsApp en bloque ── */}
          <Modal
            open={showBulkWaForm}
            onClose={() => { setShowBulkWaForm(false); setBulkWaError(""); }}
            variant="confirm"
            icon={<MessageCircle size={18} />}
            title={t("Enviar WhatsApp a {length} de {size} marcados", { length: bulkWaRecipients.length, size: selectedIds.size })}
            subtitle={
              bulkWaRecipients.length < selectedIds.size
                ? t("El resto no tiene un cliente con teléfono asociado. Se envía de verdad al confirmar, no es un borrador.")
                : t("Se envía de verdad al confirmar, no es un borrador.")
            }
            zIndex={9999}
            footer={
              <>
                <button onClick={() => { setShowBulkWaForm(false); setBulkWaError(""); }} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg">{t("Cancelar")}</button>
                <button onClick={handleBulkSendWhatsApp} disabled={!bulkWaMessage.trim() || !bulkWaRecipients.length || bulkWaLoading}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg active:scale-95">
                  {bulkWaLoading ? <Loader2 size={12} className="animate-spin" /> : <MessageCircle size={12} />}{t("Enviar")}</button>
              </>
            }
          >
            <div className="space-y-3">
              <label className="block">
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">{t("Mensaje")}</span>
                <textarea
                  autoFocus
                  rows={4}
                  value={bulkWaMessage}
                  onChange={e => setBulkWaMessage(e.target.value)}
                  placeholder={t("Escribe el mensaje que recibirán todos los destinatarios")}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-400 resize-none"
                />
              </label>
              {bulkWaError && <p className="text-xs text-red-600">{bulkWaError}</p>}
            </div>
          </Modal>

          {viewMode === "detail" && (
            <div className="overflow-auto flex-1 p-4">
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 gap-3 text-slate-400">
                  <FolderOpen size={36} className="opacity-15" />
                  <p className="font-medium text-sm">{(hasActiveFilters || filters.length > 1) ? t("No hay expedientes con esos filtros") : t("No hay expedientes")}</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filtered.map(exp => {
                    const tipoConf   = TIPOS[exp.tipo]   || TIPOS.otro;
                    const estadoConf = ESTADOS[exp.estado] || ESTADOS.abierto;
                    const isSel = selected === exp.id;
                    const colorStyle = EXPEDIENTE_ROW_COLOR_STYLES[exp.color || "ninguno"] || EXPEDIENTE_ROW_COLOR_STYLES.ninguno;
                    return (
                      <div
                        key={exp.id}
                        onClick={() => setSelected(isSel ? null : exp.id)}
                        onDoubleClick={() => navigate(`/dashboard/expedientes/${exp.id}`)}
                        className={`rounded-xl border cursor-pointer transition-all ${isSel ? colorStyle.cardSelected : colorStyle.card}`}
                      >
                        <div className="px-4 py-3 flex items-center gap-4">
                          <div className="shrink-0 w-20 text-right">
                            <span className={`font-extrabold text-base ${isSel ? colorStyle.cardNumberSelected : colorStyle.cardNumber}`}>{exp.anio}/{exp.num_exp}</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className={`font-semibold text-sm truncate ${isSel ? colorStyle.cardDescriptionSelected : "text-slate-800"}`}>
                              {exp.descripcion || <span className="text-slate-300 font-normal">{t("Sin descripci\\u00f3n")}</span>}
                            </p>
                            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${tipoConf.color}`}>{tipoConf.short}</span>
                              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${estadoConf.color}`}>{estadoConf.label}</span>
                              {exp.cliente_nombre && <span className="text-xs text-slate-500 truncate max-w-[160px]">{exp.cliente_nombre}</span>}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {exp.juzgado && <span className="text-xs text-slate-400 hidden sm:block truncate max-w-[120px]">{exp.juzgado}</span>}
                            <button
                              onClick={e => { e.stopPropagation(); navigate(`/dashboard/expedientes/${exp.id}`); }}
                              className="p-1 rounded-lg text-slate-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                              title={t("Abrir expediente")}>
                              <ExternalLink size={14} />
                            </button>
                          </div>
                        </div>
                        {isSel && (
                          <div className="px-4 pb-3 pt-2 border-t border-red-100 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
                            {exp.contrario  && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Contrario")}</p><p className="text-xs text-slate-700 truncate">{exp.contrario}</p></div>}
                            {exp.juzgado    && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Juzgado")}</p><p className="text-xs text-slate-700 truncate">{exp.juzgado}</p></div>}
                            {exp.num_autos  && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Núm. autos")}</p><p className="text-xs text-slate-700 font-mono">{exp.num_autos}</p></div>}
                            {exp.nig        && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("NIG")}</p><p className="text-xs text-slate-700 font-mono truncate">{exp.nig}</p></div>}
                            {exp.procurador && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Procurador")}</p><p className="text-xs text-slate-700 truncate">{exp.procurador}</p></div>}
                            {exp.tipo_proc  && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Tipo proc.")}</p><p className="text-xs text-slate-700 uppercase">{exp.tipo_proc}</p></div>}
                            {exp.fecha_inicio && <div><p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">{t("Inicio")}</p><p className="text-xs text-slate-700">{fmtDateHuman(exp.fecha_inicio)}</p></div>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        </div>
      </div>
    </>
  );
}
