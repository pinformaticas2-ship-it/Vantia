import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Spinner } from "../components/Spinner";
import { useAuth } from "@clerk/clerk-react";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BarChart2,
  Banknote,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  LineChart,
  Link as LinkIcon,
  Loader2,
  Pencil,
  PieChart,
  Plus,
  RefreshCw,
  Save,
  Scale,
  Settings,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "../lib/api";
import { UndoToast } from "../components/UndoToast";
import { Modal } from "../components/Modal";
import { useUndoDelete, sinBorrandose, comprobarRespuesta } from "../lib/useUndoDelete";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { aviso, confirmar } from "../lib/avisos";
import { ReciboAcciones, ReciboBadge, type ReciboEstado } from "../components/ReciboProcurador";
import { useOrganizacion } from "../lib/useOrganizacion";
import { t } from '../lib/i18n';
import MovimientosBancarios from "../components/bancos/MovimientosBancarios";
import { TesoreriaResumen, TesoreriaPorFacturar } from "../components/tesoreria/TesoreriaNueva";
import { FacturaSimpleForm, FacturasLista } from "../components/tesoreria/FacturasSimple";

type FilterPeriod = "year" | "q1" | "q2" | "q3" | "q4" | "jan" | "feb" | "mar" | "apr" | "may" | "jun" | "jul" | "aug" | "sep" | "oct" | "nov" | "dec";
type TabKey = "dashboard" | "por_facturar" | "analitica" | "facturas" | "gastos" | "presupuestos" | "contacts" | "bank_accounts" | "receipts" | "config";
const TAB_KEYS: TabKey[] = ["por_facturar", "dashboard", "analitica", "facturas", "gastos", "presupuestos", "contacts", "bank_accounts", "receipts", "config"];

type QuipuContact = {
  id: string;
  kind: string;
  name: string;
  fullName?: string;
  taxId?: string;
  email?: string;
  phone?: string;
  address?: string;
  town?: string;
  zipCode?: string;
  country?: string;
  countryCode?: string;
};

type QuipuBankAccount = {
  id: string;
  name: string;
  iban?: string;
  balance: number;
  bankName?: string;
  currency?: string;
  updatedAt?: string;
};

type QuipuTransaction = {
  id: string;
  date: string;
  description: string;
  amount: number;
  balanceAfter?: number;
  kind?: string;
};

type QuipuReceipt = {
  id: string;
  number?: string;
  settlementDate: string;
  amount: number;
  contactName?: string;
  invoiceNumber?: string;
  paymentMethod?: string;
  kind?: string;
};
type BillingArea = "procesal" | "mercantil" | "laboral" | "familia" | "penal" | "fiscal";
type PaymentMethod = "transferencia" | "tarjeta" | "domiciliacion" | "bizum" | "efectivo";
type BillingFormType = "factura" | "gasto" | "presupuesto";

type Factura = {
  id: string;
  updatedAt?: string;
  quipuId?: string;
  num: string;
  contacto: string;
  clientId: string;
  expedienteId: string;
  expedienteRef: string;
  fecha: string;
  vencimiento: string;
  total: number;
  estado: "pendiente" | "enviada" | "vencida" | "cobrada";
  area: BillingArea;
  responsable: string;
  formaPago: PaymentMethod;
  serie: string;
  tipoCliente: "empresa" | "particular";
  concepto: string;
  notas: string;
  baseUnitaria: number;
  cantidad: number;
  descuentoPct: number;
  ivaPct: number;
  irpfPct: number;
};

type Gasto = {
  id: string;
  num: string;
  proveedor: string;
  fecha: string;
  total: number;
  cat: string;
  estado: "pendiente" | "contabilizado";
  area: BillingArea;
  responsable: string;
  deducible: boolean;
  formaPago: PaymentMethod | "";
  procuradorId: string;
  procuradorNombre: string;
  procuradorEmail: string;
  expedienteId: string;
  expedienteRef: string;
  concepto: string;
  reciboEstado: ReciboEstado;
};

type ProcuradorOption = { id: string; label: string; email: string };

type Presupuesto = {
  id: string;
  num: string;
  contacto: string;
  clientId: string;
  expedienteId: string;
  expedienteRef: string;
  fecha: string;
  total: number;
  estado: "pendiente" | "aprobado" | "rechazado" | "facturado";
  area: BillingArea;
  responsable: string;
  iguala: boolean;
};

type BillingClientOption = {
  id: string;
  label: string;
  commercialName: string;
  totalExpedientes: number;
};

type BillingExpedienteOption = {
  id: string;
  clientId: string;
  label: string;
  clientLabel: string;
  description: string;
};

type QuipuStatus = {
  connected: boolean;
  /** Quipu está conectado, pero en otra organización (nombre). */
  connectedInOtherOrg?: string;
  /** Conexión anterior a que Quipu fuese por organización: hay que volver a conectarla. */
  needsOrganizacion?: boolean;
  baseUrl?: string;
  ownerSlug?: string;
  lastSyncAt?: string | null;
  syncRunning?: boolean;
  syncError?: string | null;
  syncSummary?: {
    contacts?: number;
    invoices?: number;
    numberingSeries?: number;
    syncedAt?: string;
    importedToFacturacion?: number;
    updatedInFacturacion?: number;
    syncErrors?: number;
  } | null;
};

type RawFactura = {
  id: string;
  updated_at?: string | null;
  quipu_id?: string | null;
  num: string;
  contacto: string;
  client_id?: string | null;
  expediente_id?: string | null;
  anio?: number | null;
  num_exp?: number | null;
  ref_expediente?: string | null;
  ref_propia?: string | null;
  fecha: string;
  vencimiento?: string | null;
  total: number | string;
  estado: Factura["estado"];
  area: BillingArea;
  responsable?: string | null;
  forma_pago?: PaymentMethod | null;
  serie?: string | null;
  tipo_cliente?: Factura["tipoCliente"] | null;
  concepto?: string | null;
  notas?: string | null;
  base_unitaria?: number | string | null;
  cantidad?: number | string | null;
  descuento_pct?: number | string | null;
  iva_pct?: number | string | null;
  irpf_pct?: number | string | null;
};

type RawGasto = {
  id: string;
  num: string;
  proveedor: string;
  fecha: string;
  total: number | string;
  categoria?: string | null;
  estado: Gasto["estado"];
  area: BillingArea;
  responsable?: string | null;
  deducible?: boolean | null;
  forma_pago?: string | null;
  procurador_id?: string | null;
  procurador_nombre?: string | null;
  procurador_email?: string | null;
  expediente_id?: string | null;
  anio?: number | null;
  num_exp?: number | null;
  ref_expediente?: string | null;
  ref_propia?: string | null;
  concepto?: string | null;
  recibo_estado?: string | null;
};

type RawPresupuesto = {
  id: string;
  num: string;
  contacto: string;
  client_id?: string | null;
  expediente_id?: string | null;
  anio?: number | null;
  num_exp?: number | null;
  ref_expediente?: string | null;
  ref_propia?: string | null;
  fecha: string;
  total: number | string;
  estado: Presupuesto["estado"];
  area: BillingArea;
  responsable?: string | null;
  iguala?: boolean | null;
};

type PendingFacturaDelete = {
  factura: Factura;
  index: number;
};

const PERIOD_OPTIONS: { value: FilterPeriod; label: string; group?: "quarter" | "month" }[] = [
  { value: "year",  label: "Todo el año" },
  { value: "q1",   label: "Trimestre 1", group: "quarter" },
  { value: "q2",   label: "Trimestre 2", group: "quarter" },
  { value: "q3",   label: "Trimestre 3", group: "quarter" },
  { value: "q4",   label: "Trimestre 4", group: "quarter" },
  { value: "jan",  label: "Enero",       group: "month" },
  { value: "feb",  label: "Febrero",     group: "month" },
  { value: "mar",  label: "Marzo",       group: "month" },
  { value: "apr",  label: "Abril",       group: "month" },
  { value: "may",  label: "Mayo",        group: "month" },
  { value: "jun",  label: "Junio",       group: "month" },
  { value: "jul",  label: "Julio",       group: "month" },
  { value: "aug",  label: "Agosto",      group: "month" },
  { value: "sep",  label: "Septiembre",  group: "month" },
  { value: "oct",  label: "Octubre",     group: "month" },
  { value: "nov",  label: "Noviembre",   group: "month" },
  { value: "dec",  label: "Diciembre",   group: "month" },
];

const AREA_LABELS: Record<BillingArea, string> = {
  procesal: "Procesal",
  mercantil: "Mercantil",
  laboral: "Laboral",
  familia: "Familia",
  penal: "Penal",
  fiscal: "Fiscal",
};

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
  domiciliacion: "Domiciliación",
  bizum: "Bizum",
  efectivo: "Efectivo",
};

const fmtEur = (n: number) =>
  n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";

const parseValidDate = (value: string | null | undefined) => {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
};

const fmtDate = (s: string | null | undefined) => {
  const date = parseValidDate(s);
  return date
    ? date.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" })
    : "—";
};

const fmtDateTime = (s: string | null | undefined) => {
  const date = parseValidDate(s);
  return date ? date.toLocaleString("es-ES") : "—";
};

const buildExpedienteRef = (row: {
  anio?: number | null;
  num_exp?: number | null;
  ref_expediente?: string | null;
  ref_propia?: string | null;
}) => {
  if (row.ref_expediente) return row.ref_expediente;
  if (row.anio && row.num_exp) return `${row.anio}/${row.num_exp}`;
  return row.ref_propia || "";
};

const mapFacturaFromApi = (row: RawFactura): Factura => ({
  id: row.id,
  updatedAt: row.updated_at || undefined,
  quipuId: row.quipu_id || "",
  num: row.num,
  contacto: row.contacto,
  clientId: row.client_id || "",
  expedienteId: row.expediente_id || "",
  expedienteRef: buildExpedienteRef(row),
  fecha: String(row.fecha || "").slice(0, 10),
  vencimiento: String(row.vencimiento || "").slice(0, 10),
  total: Number(row.total || 0),
  estado: row.estado,
  area: row.area,
  responsable: row.responsable || "Despacho",
  formaPago: row.forma_pago || "transferencia",
  serie: row.serie || "HON",
  tipoCliente: row.tipo_cliente || "empresa",
  concepto: row.concepto || "",
  notas: row.notas || "",
  baseUnitaria: Number(row.base_unitaria || 0),
  cantidad: Number(row.cantidad || 1),
  descuentoPct: Number(row.descuento_pct || 0),
  ivaPct: Number(row.iva_pct || 21),
  irpfPct: Number(row.irpf_pct || 0),
});

const mapGastoFromApi = (row: RawGasto): Gasto => ({
  id: row.id,
  num: row.num,
  proveedor: row.proveedor,
  fecha: String(row.fecha || "").slice(0, 10),
  total: Number(row.total || 0),
  cat: row.categoria || "General",
  estado: row.estado,
  area: row.area,
  responsable: row.responsable || "Despacho",
  deducible: Boolean(row.deducible),
  formaPago: (row.forma_pago || "") as Gasto["formaPago"],
  procuradorId: row.procurador_id || "",
  procuradorNombre: row.procurador_nombre || "",
  procuradorEmail: row.procurador_email || "",
  expedienteId: row.expediente_id || "",
  expedienteRef: buildExpedienteRef(row),
  concepto: row.concepto || "",
  reciboEstado: (row.recibo_estado || null) as ReciboEstado,
});

const mapPresupuestoFromApi = (row: RawPresupuesto): Presupuesto => ({
  id: row.id,
  num: row.num,
  contacto: row.contacto,
  clientId: row.client_id || "",
  expedienteId: row.expediente_id || "",
  expedienteRef: buildExpedienteRef(row),
  fecha: String(row.fecha || "").slice(0, 10),
  total: Number(row.total || 0),
  estado: row.estado,
  area: row.area,
  responsable: row.responsable || "Despacho",
  iguala: Boolean(row.iguala),
});

const buildPayloadForApi = (type: BillingFormType, payload: any) => {
  if (type === "factura") {
    return {
      num: payload.num,
      contacto: payload.contacto,
      fecha: payload.fecha,
      vencimiento: payload.vencimiento || null,
      total: payload.total,
      estado: payload.estado,
      area: payload.area,
      responsable: payload.responsable,
      formaPago: payload.formaPago,
      serie: payload.serie,
      tipoCliente: payload.tipoCliente,
      clientId: payload.clientId,
      expedienteId: payload.expedienteId,
      concepto: payload.concepto,
      notas: payload.notas,
      baseUnitaria: payload.baseUnitaria,
      cantidad: payload.cantidad,
      descuentoPct: payload.descuentoPct,
      ivaPct: payload.ivaPct,
      irpfPct: payload.irpfPct,
      // «Facturar lo pendiente» del expediente: actuaciones y honorarios que
      // quedan marcados con esta factura (01/12/2026).
      ...(payload.vincular ? { vincular: payload.vincular } : {}),
    };
  }

  if (type === "gasto") {
    return {
      num: payload.num,
      proveedor: payload.proveedor,
      fecha: payload.fecha,
      total: payload.total,
      cat: payload.cat,
      estado: payload.estado,
      area: payload.area,
      responsable: payload.responsable,
      deducible: payload.deducible,
      formaPago: payload.formaPago || null,
      procuradorId: payload.procuradorId || null,
      expedienteId: payload.expedienteId || null,
      concepto: payload.concepto || null,
    };
  }

  return {
    num: payload.num,
    contacto: payload.contacto,
    fecha: payload.fecha,
    total: payload.total,
    estado: payload.estado,
    area: payload.area,
    responsable: payload.responsable,
    iguala: payload.iguala,
    clientId: payload.clientId,
    expedienteId: payload.expedienteId,
  };
};

function EstadoBadge({ estado }: { estado: string }) {
  const map: Record<string, string> = {
    vencida: "bg-rose-100 text-rose-700",
    pendiente: "bg-amber-100 text-amber-700",
    enviada: "bg-blue-100 text-blue-700",
    cobrada: "bg-emerald-100 text-emerald-700",
    contabilizado: "bg-emerald-100 text-emerald-700",
    aprobado: "bg-emerald-100 text-emerald-700",
    rechazado: "bg-red-100 text-red-700",
    facturado: "bg-violet-100 text-violet-700",
  };
  const labels: Record<string, string> = {
    vencida: "Vencida",
    pendiente: "Pendiente",
    enviada: "Enviada",
    cobrada: "Cobrada",
    contabilizado: "Contabilizado",
    aprobado: "Aprobado",
    rechazado: "Rechazado",
    facturado: "Facturado",
  };
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${map[estado] || "bg-slate-100 text-slate-600"}`}>{labels[estado] || estado}</span>;
}

function ClientRecordLink({ clientId, label }: { clientId?: string; label: string }) {
  if (!clientId) {
    return <span className="font-medium text-slate-700">{label}</span>;
  }

  return (
    <Link
      to={`/dashboard/clientes/${clientId}`}
      className="inline-flex items-center gap-1 font-medium text-red-700 transition-colors hover:text-red-800 hover:underline"
      title={t("Abrir ficha del cliente")}
    >
      <span>{label}</span>
      <ExternalLink size={12} />
    </Link>
  );
}

function KpiCard({ label, value, sub, color = "slate", icon: Icon }: { label: string; value: string; sub?: string; color?: string; icon: any }) {
  const colors: Record<string, string> = {
    slate: "bg-slate-100 text-slate-500",
    red: "bg-red-100 text-red-600",
    green: "bg-emerald-100 text-emerald-600",
    amber: "bg-amber-100 text-amber-600",
    blue: "bg-blue-100 text-blue-600",
    violet: "bg-violet-100 text-violet-600",
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold text-slate-500">{label}</p>
        <span className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${colors[color] || colors.slate}`}>
          <Icon size={15} />
        </span>
      </div>
      <p className="mt-3 text-2xl font-bold text-slate-900">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-400">{sub}</p>}
    </div>
  );
}

function OdooMiniStat({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "slate" | "emerald" | "amber" | "red" | "violet" | "blue";
}) {
  const toneMap: Record<string, string> = {
    slate: "border-slate-200 bg-slate-50 text-slate-700",
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
    amber: "border-amber-200 bg-amber-50 text-amber-700",
    red: "border-red-200 bg-red-50 text-red-700",
    violet: "border-violet-200 bg-violet-50 text-violet-700",
    blue: "border-blue-200 bg-blue-50 text-blue-700",
  };

  return (
    <div className={`rounded-2xl border px-4 py-3 ${toneMap[tone] || toneMap.slate}`}>
      <p className="text-[11px] font-bold uppercase tracking-[0.18em] opacity-80">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}

function OdooSection({
  title,
  subtitle,
  action,
  children,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h3 className="text-sm font-bold text-slate-800">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p> : null}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

// ── AnaliticaKpiCard ─────────────────────────────────────────
function AnaliticaKpiCard({
  icon: Icon, iconBg, iconColor, label, value, footer,
}: {
  icon: React.ComponentType<any>; iconBg: string; iconColor: string;
  label: string; value: string; footer?: React.ReactNode;
}) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
          <h3 className="truncate text-2xl font-black text-slate-800">{value}</h3>
        </div>
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${iconBg} ${iconColor}`}>
          <Icon size={18} />
        </div>
      </div>
      {footer ? <div className="mt-4">{footer}</div> : null}
    </div>
  );
}

// ── AreaDonutChart (dona pura SVG, sin libreria) ────────────
function AreaDonutChart({ data, colors }: { data: [string, number][]; colors: Record<string, string> }) {
  const total = data.reduce((s, [, v]) => s + v, 0) || 1;
  const R = 60; const STROKE = 22; const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <svg viewBox="0 0 160 160" className="w-full max-w-[180px]">
      <g transform="translate(80,80) rotate(-90)">
        <circle r={R} fill="none" stroke="#f1f5f9" strokeWidth={STROKE} />
        {data.map(([area, val]) => {
          const dash = (val / total) * C;
          const el = (
            <circle key={area} r={R} fill="none" stroke={colors[area] || "#94a3b8"} strokeWidth={STROKE}
              strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-acc} />
          );
          acc += dash;
          return el;
        })}
      </g>
    </svg>
  );
}

// ── EstadoBar (barra de progreso con etiqueta + importe) ────
function EstadoBar({ color, label, value, pct }: { color: string; label: string; value: number; pct: number }) {
  return (
    <div>
      <div className="mb-2 flex items-end justify-between">
        <div className="flex items-center gap-2">
          <div className={`h-2.5 w-2.5 rounded-full ${color}`} />
          <span className="text-sm font-bold text-slate-700">{label}</span>
        </div>
        <div className="text-right">
          <span className="text-sm font-bold text-slate-800">{fmtEur(value)}</span>
          <span className="ml-1 text-[10px] text-slate-400">({pct.toFixed(0)}%)</span>
        </div>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}

function ActionIconButton({ title, tone = "slate", onClick, children }: { title: string; tone?: "slate" | "red"; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
        tone === "red" ? "border-red-200 text-red-600 hover:bg-red-50" : "border-slate-200 text-slate-500 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

class BillingErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean; message: string }> {
  state = { hasError: false, message: "" };

  static getDerivedStateFromError(error: any) {
    return { hasError: true, message: error?.message || "Error inesperado en Facturación." };
  }

  componentDidCatch(error: any) {
    console.error("[Facturacion] render error:", error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="peligro min-h-[60vh] rounded-3xl border border-red-200 bg-red-50 p-6 text-red-900">
          <h2 className="text-lg font-bold">{t("La pantalla de facturación encontró un error")}</h2>
          <p className="mt-2 text-sm">{this.state.message}</p>
          <p className="mt-2 text-sm">{t("Recarga la página. Si vuelve a pasar, dime el texto exacto que aparece aquí.")}</p>
        </div>
      );
    }

    return this.props.children;
  }
}

function SimpleBarChart({ data }: { data: { mes: string; emitido: number; cobrado: number }[] }) {
  const max = Math.max(...data.flatMap((item) => [item.emitido, item.cobrado]), 1);
  return (
    <div className="space-y-4">
      {data.map((row) => (
        <div key={row.mes} className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="w-10 font-semibold">{row.mes}</span>
            <span>{fmtEur(row.emitido)} / {fmtEur(row.cobrado)}</span>
          </div>
          <div className="space-y-1">
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-blue-400" style={{ width: `${(row.emitido / max) * 100}%` }} />
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-400" style={{ width: `${(row.cobrado / max) * 100}%` }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function CategoryChart({ data }: { data: { cat: string; total: number; color: string }[] }) {
  const total = data.reduce((sum, row) => sum + row.total, 0) || 1;
  return (
    <div className="space-y-3">
      {data.map((row) => (
        <div key={row.cat} className="flex items-center gap-3">
          <div className="flex-1">
            <div className="mb-1 flex justify-between text-xs">
              <span className="font-medium text-slate-600">{row.cat}</span>
              <span className="text-slate-500">{fmtEur(row.total)}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full ${row.color}`} style={{ width: `${(row.total / total) * 100}%` }} />
            </div>
          </div>
          <span className="w-8 text-right text-[10px] font-bold text-slate-400">{Math.round((row.total / total) * 100)}%</span>
        </div>
      ))}
    </div>
  );
}

function TableShell({
  title,
  count,
  headers,
  children,
  headerAction,
  mobileCards,
}: {
  title: string;
  count: string;
  headers: string[];
  children: React.ReactNode;
  headerAction?: React.ReactNode;
  /** Vista alternativa en tarjetas para < md; si no se pasa, la tabla se ve con scroll horizontal en móvil. */
  mobileCards?: React.ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-4">
        <div>
          <h3 className="text-sm font-bold text-slate-700">{title}</h3>
          <p className="mt-0.5 text-xs text-slate-400">{count}</p>
        </div>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </div>
      {mobileCards ? <div className="space-y-2 p-3 md:hidden">{mobileCards}</div> : null}
      <div className={`overflow-x-auto ${mobileCards ? "hidden md:block" : ""}`}>
        <table className="min-w-full text-left">
          <thead className="border-b border-slate-100">
            <tr>
              {headers.map((header) => (
                <th key={header} className="px-5 py-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">{children}</tbody>
        </table>
      </div>
    </div>
  );
}

function FinanceRecordCard({
  num, title, subtitle, meta, amount, estado, actions,
}: {
  num: string;
  title: string;
  subtitle?: string;
  meta?: string;
  amount: string;
  estado: string;
  actions: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{num}</p>
          <p className="mt-0.5 truncate text-sm font-bold text-slate-800">{title}</p>
          {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        <div className="shrink-0"><EstadoBadge estado={estado} /></div>
      </div>
      {meta && <p className="mt-2 text-xs text-slate-400">{meta}</p>}
      <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
        <span className="text-base font-bold text-slate-900">{amount}</span>
        <div className="flex gap-2">{actions}</div>
      </div>
    </div>
  );
}

function StructuredBillingEditorModal({
  type,
  initialValues,
  clients,
  expedientes,
  procuradores = [],
  onClose,
  onSave,
}: {
  type: BillingFormType;
  initialValues?: any;
  clients: BillingClientOption[];
  expedientes: BillingExpedienteOption[];
  procuradores?: ProcuradorOption[];
  onClose: () => void;
  onSave: (payload: any) => void;
}) {
  const isFactura = type === "factura";
  const isGasto = type === "gasto";
  const [form, setForm] = useState({
    num: initialValues?.num ?? "",
    contacto: initialValues?.contacto ?? "",
    clientId: initialValues?.clientId ?? "",
    expedienteId: initialValues?.expedienteId ?? "",
    proveedor: initialValues?.proveedor ?? "",
    fecha: initialValues?.fecha ?? new Date().toISOString().slice(0, 10),
    vencimiento: initialValues?.vencimiento ?? new Date().toISOString().slice(0, 10),
    total: String(initialValues?.total ?? ""),
    estado: initialValues?.estado ?? "pendiente",
    area: initialValues?.area ?? "procesal",
    responsable: initialValues?.responsable ?? "Despacho",
    formaPago: initialValues?.formaPago || (type === "gasto" ? "" : "transferencia"),
    procuradorId: initialValues?.procuradorId ?? "",
    concepto: initialValues?.concepto ?? "",
    serie: initialValues?.serie ?? "HON",
    tipoCliente: initialValues?.tipoCliente ?? "empresa",
    cat: initialValues?.cat ?? "Suministros",
    deducible: Boolean(initialValues?.deducible ?? true),
    iguala: Boolean(initialValues?.iguala ?? false),
    baseUnitaria: String(initialValues?.baseUnitaria ?? ""),
    cantidad: String(initialValues?.cantidad ?? 1),
    descuentoPct: String(initialValues?.descuentoPct ?? 0),
    ivaPct: String(initialValues?.ivaPct ?? 21),
    irpfPct: String(initialValues?.irpfPct ?? 0),
  });

  const setField = (field: string, value: any) => setForm((current) => ({ ...current, [field]: value }));
  const expedientesForClient = useMemo(
    () => (form.clientId ? expedientes.filter((item) => item.clientId === form.clientId) : expedientes),
    [expedientes, form.clientId],
  );
  const selectedClient = useMemo(() => clients.find((item) => item.id === form.clientId) || null, [clients, form.clientId]);
  const selectedExpediente = useMemo(() => expedientes.find((item) => item.id === form.expedienteId) || null, [expedientes, form.expedienteId]);

  // Pago a un procurador del Directorio: rellena proveedor y categoría.
  const setProcurador = (procuradorId: string) => {
    const nuevo = procuradores.find((p) => p.id === procuradorId);
    setForm((current) => {
      const anterior = procuradores.find((p) => p.id === current.procuradorId);
      const proveedorEsDelAnterior = !current.proveedor.trim() || current.proveedor === anterior?.label;
      return {
        ...current,
        procuradorId,
        proveedor: nuevo && proveedorEsDelAnterior ? nuevo.label : current.proveedor,
        cat: nuevo && (current.cat === "Suministros" || !current.cat.trim()) ? "Procurador" : current.cat,
      };
    });
  };
  const necesitaRecibo = isGasto && Boolean(form.procuradorId) && form.formaPago === "efectivo";

  const setClient = (clientId: string) => {
    const client = clients.find((item) => item.id === clientId) || null;
    setForm((current) => ({
      ...current,
      clientId,
      contacto: client?.label || "",
      expedienteId: current.expedienteId && expedientes.some((exp) => exp.id === current.expedienteId && exp.clientId === clientId) ? current.expedienteId : "",
    }));
  };

  const setExpediente = (expedienteId: string) => {
    const expediente = expedientes.find((item) => item.id === expedienteId) || null;
    const client = clients.find((item) => item.id === expediente?.clientId) || null;
    setForm((current) => ({
      ...current,
      expedienteId,
      clientId: expediente?.clientId || current.clientId,
      contacto: client?.label || current.contacto,
    }));
  };

  const submit = () => {
    const total = Number(form.total);
    if (!form.num.trim() || !Number.isFinite(total) || total <= 0) return;
    if (isGasto && !form.proveedor.trim()) return;
    if (!isGasto && (!form.contacto.trim() || !form.clientId)) return;
    onSave({
      ...form,
      total,
      num: form.num.trim(),
      contacto: form.contacto.trim(),
      proveedor: form.proveedor.trim(),
      responsable: form.responsable.trim(),
    });
  };

  const title = initialValues?.id ? "Editar" : "Crear";
  const subtitle = isFactura ? "factura" : isGasto ? "gasto" : "presupuesto";

  return (
    <Modal
      open
      onClose={onClose}
      title={`${title} ${subtitle}`}
      subtitle={t("Facturación")}
      maxWidth="max-w-5xl"
      footer={
        <>
          <button onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
          <button onClick={submit} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800">
            <Save size={14} />{" "}{t("Guardar")}</button>
        </>
      }
    >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Número")}</span>
                <input value={form.num} onChange={(e) => setField("num", e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
              </label>
              {isGasto ? (
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Proveedor")}</span>
                  <input value={form.proveedor} onChange={(e) => setField("proveedor", e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </label>
              ) : (
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Cliente del despacho")}</span>
                  <select value={form.clientId} onChange={(e) => setClient(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="">{t("Selecciona un cliente")}</option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.label} · {client.totalExpedientes}{" "}{t("expediente")}{client.totalExpedientes === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            {isGasto && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t("Pago a procurador (opcional)")}</p>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <label className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Procurador")}</span>
                    <select value={form.procuradorId} onChange={(e) => setProcurador(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                      <option value="">{t("No es un pago a procurador")}</option>
                      {procuradores.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                    </select>
                    {!procuradores.length && <span className="block text-xs text-slate-400">{t("Da de alta a tus procuradores en Directorio → Procuradores.")}</span>}
                  </label>
                  <label className="space-y-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Expediente")}</span>
                    <select value={form.expedienteId} onChange={(e) => setField("expedienteId", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                      <option value="">{t("Sin expediente")}</option>
                      {expedientes.map((expediente) => (
                        <option key={expediente.id} value={expediente.id}>{expediente.label} · {expediente.description || expediente.clientLabel}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="block space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Concepto")}</span>
                  <input value={form.concepto} onChange={(e) => setField("concepto", e.target.value)} placeholder={t("Ej.: provisión de fondos, derechos, suplidos…")} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </label>
                {necesitaRecibo && (
                  <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-xs text-amber-800">{t("Pago en")}{" "}<strong>{t("efectivo")}</strong>{t(": al guardarlo quedará")}{" "}<strong>{t("pendiente el recibo")}</strong>{" "}{t("del procurador. Desde la lista de gastos podrás pedírselo por correo o imprimir uno para que lo firme ahora.")}</p>
                )}
              </div>
            )}

            {!isGasto && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Expediente asociado")}</span>
                  <select value={form.expedienteId} onChange={(e) => setExpediente(e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="">{t("Selecciona un expediente")}</option>
                    {expedientesForClient.map((expediente) => (
                      <option key={expediente.id} value={expediente.id}>
                        {expediente.label} · {expediente.description || expediente.clientLabel}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t("Relación cliente-expediente")}</p>
                  <div className="mt-2 space-y-1 text-sm text-slate-600">
                    <p>
                      <span className="font-semibold text-slate-800">{t("Cliente:")}</span>{" "}
                      {selectedClient ? <ClientRecordLink clientId={selectedClient.id} label={selectedClient.label} /> : t("Sin seleccionar")}
                    </p>
                    <p><span className="font-semibold text-slate-800">{t("Expediente:")}</span> {selectedExpediente?.label || t("Sin seleccionar")}</p>
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Fecha")}</span>
                <input type="date" value={form.fecha} onChange={(e) => setField("fecha", e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
              </label>
              {isFactura ? (
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Vencimiento")}</span>
                  <input type="date" value={form.vencimiento} onChange={(e) => setField("vencimiento", e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </label>
              ) : (
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Total")}</span>
                  <input type="number" min="0" step="0.01" value={form.total} onChange={(e) => setField("total", e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
                </label>
              )}
            </div>
          </div>

          <div className="space-y-4 rounded-3xl border border-slate-200 bg-slate-50 p-5">
            {isFactura && (
              <>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Total")}</span>
                  <input type="number" min="0" step="0.01" value={form.total} onChange={(e) => setField("total", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Serie")}</span>
                  <input value={form.serie} onChange={(e) => setField("serie", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Forma de pago")}</span>
                  <select value={form.formaPago} onChange={(e) => setField("formaPago", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    {Object.entries(PAYMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
              </>
            )}

            {isGasto && (
              <>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Categoría")}</span>
                  <input value={form.cat} onChange={(e) => setField("cat", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Total")}</span>
                  <input type="number" min="0" step="0.01" value={form.total} onChange={(e) => setField("total", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Forma de pago")}</span>
                  <select value={form.formaPago} onChange={(e) => setField("formaPago", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="">{t("Sin indicar")}</option>
                    {Object.entries(PAYMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3">
                  <input type="checkbox" checked={form.deducible} onChange={(e) => setField("deducible", e.target.checked)} />
                  <span className="text-sm text-slate-700">{t("Gasto deducible")}</span>
                </label>
              </>
            )}

            {!isFactura && !isGasto && (
              <label className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3">
                <input type="checkbox" checked={form.iguala} onChange={(e) => setField("iguala", e.target.checked)} />
                <span className="text-sm text-slate-700">{t("Iguala / servicio recurrente")}</span>
              </label>
            )}

            <label className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Responsable")}</span>
              <input value={form.responsable} onChange={(e) => setField("responsable", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm" />
            </label>
            <label className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Área jurídica")}</span>
              <select value={form.area} onChange={(e) => setField("area", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                {Object.entries(AREA_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="space-y-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Estado")}</span>
              <select value={form.estado} onChange={(e) => setField("estado", e.target.value)} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                {(isFactura
                  ? [["pendiente", "Pendiente"], ["enviada", "Enviada"], ["vencida", "Vencida"], ["cobrada", "Cobrada"]]
                  : isGasto
                    ? [["pendiente", "Pendiente"], ["contabilizado", "Contabilizado"]]
                    : [["pendiente", "Pendiente"], ["aprobado", "Aprobado"], ["rechazado", "Rechazado"], ["facturado", "Facturado"]]
                ).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
        </div>
    </Modal>
  );
}

function FacturaWorkspacePage({
  initialValues,
  clients,
  expedientes,
  saving,
  onBack,
  onSave,
}: {
  initialValues?: any;
  clients: BillingClientOption[];
  expedientes: BillingExpedienteOption[];
  saving: boolean;
  onBack: () => void;
  onSave: (payload: any) => Promise<void> | void;
}) {
  const [form, setForm] = useState({
    num: initialValues?.num ?? "",
    contacto: initialValues?.contacto ?? "",
    clientId: initialValues?.clientId ?? "",
    expedienteId: initialValues?.expedienteId ?? "",
    fecha: initialValues?.fecha ?? new Date().toISOString().slice(0, 10),
    vencimiento: initialValues?.vencimiento ?? (() => { const d = new Date(); d.setDate(d.getDate() + 30); return d.toISOString().slice(0, 10); })(),
    total: String(initialValues?.total ?? ""),
    estado: initialValues?.estado ?? "pendiente",
    area: initialValues?.area ?? "procesal",
    responsable: initialValues?.responsable ?? "Despacho",
    formaPago: initialValues?.formaPago ?? "transferencia",
    serie: initialValues?.serie ?? "HON",
    tipoCliente: initialValues?.tipoCliente ?? "empresa",
    concepto: initialValues?.concepto ?? "",
    baseUnitaria: String(initialValues?.baseUnitaria ?? ""),
    cantidad: String(initialValues?.cantidad ?? 1),
    descuentoPct: String(initialValues?.descuentoPct ?? 0),
    ivaPct: String(initialValues?.ivaPct ?? 21),
    irpfPct: String(initialValues?.irpfPct ?? 0),
    notas: initialValues?.notas ?? (initialValues?.notasExtra ? `${initialValues.notasExtra}` : ""),
  });
  // Nota de pago con el IBAN del propio despacho (16/12/2026). Antes iba un IBAN
  // fijo, el mismo para todas las organizaciones. Solo en facturas nuevas y si
  // la nota no se ha tocado todavía.
  const { getToken: getTokenIban } = useAuth();
  const notasTocadas = useRef(false);
  const [sinIban, setSinIban] = useState(false);
  useEffect(() => {
    // Solo facturas nuevas: al editar una existente (aunque tenga las notas vacías) no se toca.
    if (initialValues?.id || initialValues?.notas != null) return;
    let vivo = true;
    apiFetch("/api/facturacion/iban-despacho", { getToken: getTokenIban })
      .then((r) => {
        if (!vivo || notasTocadas.current) return;
        const iban = String(r?.data?.iban || "").trim();
        if (!iban) { setSinIban(true); return; }
        const pago = `${t("INGRESAR EN EL SIGUIENTE NÚMERO DE CUENTA:")}    ${iban}\n${t("INDICAR EN EL CONCEPTO NUESTRA REFERENCIA:")}`;
        setForm((f) => ({ ...f, notas: f.notas ? `${f.notas}\n\n${pago}` : pago }));
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (field: string, value: any) => setForm((current) => ({ ...current, [field]: value }));
  const blockInvalidKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (["+", "e", "E"].includes(e.key)) e.preventDefault();
  };
  const expedientesForClient = useMemo(
    () => (form.clientId ? expedientes.filter((item) => item.clientId === form.clientId) : expedientes),
    [expedientes, form.clientId],
  );
  const selectedClient = useMemo(() => clients.find((item) => item.id === form.clientId) || null, [clients, form.clientId]);
  const selectedExpediente = useMemo(() => expedientes.find((item) => item.id === form.expedienteId) || null, [expedientes, form.expedienteId]);
  const canSubmit = Boolean(form.num.trim() && form.clientId && form.contacto.trim() && Number(form.total) > 0);
  const missingFields = [
    !form.num.trim() && t("número de factura"),
    !form.clientId && t("cliente"),
    !(Number(form.total) > 0) && t("importe total"),
  ].filter(Boolean) as string[];
  const displayNumber = form.serie.trim() ? `${form.serie.trim()}-${form.num.trim() || "..."}` : form.num.trim() || "Borrador";
  const baseUnitariaNum = Number(form.baseUnitaria || 0);
  const cantidadNum = Number(form.cantidad || 0);
  const descuentoPctNum = Number(form.descuentoPct || 0);
  const ivaPctNum = Number(form.ivaPct || 0);
  const irpfPctNum = Number(form.irpfPct || 0);
  const subtotalLinea = Math.max(baseUnitariaNum, 0) * Math.max(cantidadNum, 0);
  const descuentoImporte = subtotalLinea * (Math.max(descuentoPctNum, 0) / 100);
  const baseTrasDescuento = Math.max(subtotalLinea - descuentoImporte, 0);
  const ivaImporte = baseTrasDescuento * (Math.max(ivaPctNum, 0) / 100);
  const irpfImporte = baseTrasDescuento * (Math.max(irpfPctNum, 0) / 100);
  const totalLineaCalculado = baseTrasDescuento + ivaImporte - irpfImporte;

  const lastAutoTotalRef = useRef<string>("");
  useEffect(() => {
    if (totalLineaCalculado > 0) {
      const newTotal = totalLineaCalculado.toFixed(2);
      if (form.total === "" || form.total === "0" || form.total === lastAutoTotalRef.current) {
        lastAutoTotalRef.current = newTotal;
        setField("total", newTotal);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalLineaCalculado]);

  const setClient = (clientId: string) => {
    const client = clients.find((item) => item.id === clientId) || null;
    setForm((current) => ({
      ...current,
      clientId,
      contacto: client?.label || "",
      expedienteId: current.expedienteId && expedientes.some((exp) => exp.id === current.expedienteId && exp.clientId === clientId) ? current.expedienteId : "",
    }));
  };

  const setExpediente = (expedienteId: string) => {
    const expediente = expedientes.find((item) => item.id === expedienteId) || null;
    const client = clients.find((item) => item.id === expediente?.clientId) || null;
    setForm((current) => ({
      ...current,
      expedienteId,
      clientId: expediente?.clientId || current.clientId,
      contacto: client?.label || current.contacto,
    }));
  };

  const submit = async () => {
    const total = Number(form.total);
    if (!form.num.trim() || !Number.isFinite(total) || total <= 0) return;
    if (!form.contacto.trim() || !form.clientId) return;
    await onSave({
      ...form,
      total,
      num: form.num.trim(),
      contacto: form.contacto.trim(),
      responsable: form.responsable.trim(),
      concepto: form.concepto.trim(),
      notas: form.notas.trim(),
      baseUnitaria: Number(form.baseUnitaria || 0),
      cantidad: Number(form.cantidad || 1),
      descuentoPct: Number(form.descuentoPct || 0),
      ivaPct: Number(form.ivaPct || 21),
      irpfPct: Number(form.irpfPct || 0),
      ...(initialValues?.vincular && !initialValues?.id ? { vincular: initialValues.vincular } : {}),
    });
  };

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-6">
      <div>
        <div>
          <button onClick={onBack} className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 transition-colors hover:text-slate-800">
            <ArrowLeft size={15} />{" "}{t("Volver a facturación")}</button>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
            {initialValues?.id ? t("Editar factura de ingreso") : t("Nueva factura de ingreso")}
          </h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-500">{t("Crea la factura en una pantalla completa, manteniendo la relación con el cliente del despacho, su expediente y los datos de cobro internos del ERP.")}</p>
        </div>
      </div>

      <div className="rounded-3xl border border-sky-200 bg-sky-50 px-5 py-4 text-sm text-sky-700">{t("La factura se guarda primero en Vantia. Si Quipu está conectado, después podrás enviarla o dejar que el flujo automático haga la sincronización.")}</div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.45fr)_360px]">
        <div className="space-y-6">
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">{t("Datos principales")}</p>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{t("Cliente, expediente y numeración")}</h2>
            </div>
            <div className="space-y-5 px-6 py-6">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Cliente del despacho")}</span>
                  <select value={form.clientId} onChange={(e) => setClient(e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
                    <option value="">{t("Selecciona un cliente")}</option>
                    {clients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {client.label} · {client.totalExpedientes}{" "}{t("expediente")}{client.totalExpedientes === 1 ? "" : "s"}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Expediente asociado")}</span>
                  <select value={form.expedienteId} onChange={(e) => setExpediente(e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
                    <option value="">{t("Selecciona un expediente")}</option>
                    {expedientesForClient.map((expediente) => (
                      <option key={expediente.id} value={expediente.id}>
                        {expediente.label} · {expediente.description || expediente.clientLabel}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Serie")}</span>
                  <input value={form.serie} onChange={(e) => setField("serie", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Número")}</span>
                  <input value={form.num} onChange={(e) => setField("num", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Fecha de emisión")}</span>
                  <input type="date" value={form.fecha} onChange={(e) => setField("fecha", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
                </label>
                <label className="space-y-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Vencimiento")}</span>
                  <input type="date" value={form.vencimiento} onChange={(e) => setField("vencimiento", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
                </label>
              </div>

              <div className="rounded-3xl border border-slate-200 bg-slate-50 px-5 py-4">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{t("Relación cliente-expediente")}</p>
                <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">{t("Cliente")}</p>
                    <p className="mt-1 text-sm text-slate-700">
                      {selectedClient ? <ClientRecordLink clientId={selectedClient.id} label={selectedClient.label} /> : t("Sin seleccionar")}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">{t("Expediente")}</p>
                    <p className="mt-1 text-sm text-slate-700">{selectedExpediente?.label || t("Sin seleccionar")}</p>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">{t("Cobro y organización")}</p>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{t("Importe, forma de pago y seguimiento interno")}</h2>
            </div>
            <div className="grid grid-cols-1 gap-4 px-6 py-6 md:grid-cols-2 xl:grid-cols-3">
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Total")}</span>
                <input type="number" min="0" max="9999999.99" step="0.01" onKeyDown={blockInvalidKeys} value={form.total} onChange={(e) => setField("total", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
                {totalLineaCalculado > 0 && (
                  <button
                    type="button"
                    onClick={() => { lastAutoTotalRef.current = totalLineaCalculado.toFixed(2); setField("total", totalLineaCalculado.toFixed(2)); }}
                    className="text-left text-xs font-semibold text-sky-600 transition-colors hover:text-sky-800"
                  >{t("Usar total calculado de la línea:")}{" "}{fmtEur(totalLineaCalculado)}
                  </button>
                )}
              </label>
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Forma de pago")}</span>
                <select value={form.formaPago} onChange={(e) => setField("formaPago", e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  {Object.entries(PAYMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Responsable")}</span>
                <input value={form.responsable} onChange={(e) => setField("responsable", e.target.value)} className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm" />
              </label>
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Área jurídica")}</span>
                <select value={form.area} onChange={(e) => setField("area", e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  {Object.entries(AREA_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Estado")}</span>
                <select value={form.estado} onChange={(e) => setField("estado", e.target.value)} className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
                  {[
                    ["pendiente", "Pendiente"],
                    ["enviada", "Enviada"],
                    ["vencida", "Vencida"],
                    ["cobrada", "Cobrada"],
                  ].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
          </section>
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-100 px-6 py-5">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">{t("Contenido de la factura")}</p>
              <h2 className="mt-2 text-xl font-bold text-slate-900">{t("Concepto principal y notas visibles")}</h2>
            </div>
            <div className="space-y-5 px-6 py-6">
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Concepto")}</span>
                <input
                  value={form.concepto}
                  onChange={(e) => setField("concepto", e.target.value)}
                  placeholder={t("Ej. Honorarios por asistencia letrada, redacción de escrito o seguimiento de expediente")}
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm"
                />
              </label>
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
                  <label className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("Base unitaria")}</span>
                    <input
                      type="number"
                      min="0"
                      max="9999999.99"
                      step="0.01"
                      onKeyDown={blockInvalidKeys}
                      value={form.baseUnitaria}
                      onChange={(e) => setField("baseUnitaria", e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("Cantidad")}</span>
                    <input
                      type="number"
                      min="0"
                      max="9999"
                      step="0.01"
                      onKeyDown={blockInvalidKeys}
                      value={form.cantidad}
                      onChange={(e) => setField("cantidad", e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("Dto. %")}</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      onKeyDown={blockInvalidKeys}
                      value={form.descuentoPct}
                      onChange={(e) => setField("descuentoPct", e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("IVA %")}</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      onKeyDown={blockInvalidKeys}
                      value={form.ivaPct}
                      onChange={(e) => setField("ivaPct", e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                  <label className="space-y-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{t("IRPF %")}</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      onKeyDown={blockInvalidKeys}
                      value={form.irpfPct}
                      onChange={(e) => setField("irpfPct", e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                    />
                  </label>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t("Base")}</p>
                    <p className="mt-1 truncate text-sm font-bold text-slate-900">{fmtEur(baseTrasDescuento)}</p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t("IVA")}</p>
                    <p className="mt-1 truncate text-sm font-bold text-slate-900">{fmtEur(ivaImporte)}</p>
                  </div>
                  <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t("IRPF")}</p>
                    <p className="mt-1 truncate text-sm font-bold text-slate-900">{fmtEur(irpfImporte)}</p>
                  </div>
                  <div className={`min-w-0 rounded-xl border px-3 py-3 ${totalLineaCalculado > 0 ? "border-emerald-200 bg-emerald-50" : "border-slate-200 bg-slate-50"}`}>
                    <p className={`text-[11px] font-semibold uppercase tracking-wider ${totalLineaCalculado > 0 ? "text-emerald-600" : "text-slate-400"}`}>{t("Total línea")}</p>
                    <p className={`mt-1 truncate text-sm font-bold ${totalLineaCalculado > 0 ? "text-emerald-700" : "text-slate-500"}`}>{fmtEur(totalLineaCalculado)}</p>
                  </div>
                </div>
              </div>
              <label className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Notas")}</span>
                <textarea
                  value={form.notas}
                  onChange={(e) => { notasTocadas.current = true; setField("notas", e.target.value); }}
                  rows={5}
                  placeholder={t("Observaciones para el cliente, instrucciones de pago o aclaraciones internas visibles en la factura.")}
                  className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm"
                />
                {sinIban && (
                  <span className="block text-xs text-amber-700">
                    {t("El despacho no tiene IBAN guardado: añádelo en Tesorería → Cuentas para que la nota de pago salga sola.")}
                  </span>
                )}
              </label>
            </div>
          </section>
        </div>

        <aside className="space-y-6 xl:sticky xl:top-6 xl:self-start">
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
            <div className="border-b border-slate-100 px-5 py-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-400">{t("Vista rápida")}</p>
            </div>
            <div className="space-y-4 px-5 py-5">
              <div className="rounded-2xl bg-slate-900 px-4 py-4 text-white">
                <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-slate-300">{t("Factura")}</p>
                <p className="mt-2 text-2xl font-bold">{displayNumber}</p>
                <p className="mt-1 text-sm text-slate-300">{selectedClient?.label || t("Sin cliente asignado")}</p>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="min-w-0 rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-400">{t("Total")}</p>
                  <p className="mt-1 truncate font-bold text-slate-900">{fmtEur(Number(form.total || 0))}</p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-400">{t("Cobro")}</p>
                  <p className="mt-1 truncate font-bold text-slate-900">{PAYMENT_LABELS[form.formaPago as PaymentMethod]}</p>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 text-sm">
                <div className="min-w-0 rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-400">{t("Base")}</p>
                  <p className="mt-1 truncate font-bold text-slate-900">{fmtEur(baseTrasDescuento)}</p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-400">{t("IVA")}</p>
                  <p className="mt-1 truncate font-bold text-slate-900">{fmtEur(ivaImporte)}</p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 px-4 py-3">
                  <p className="text-xs font-semibold text-slate-400">{t("IRPF")}</p>
                  <p className="mt-1 truncate font-bold text-slate-900">{fmtEur(irpfImporte)}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600">
                <p className="font-semibold text-slate-800">{t("Resumen listo para ERP")}</p>
                <ul className="mt-2 space-y-1">
                  <li>{t("Cliente:")}{" "}{selectedClient?.label || t("Pendiente")}</li>
                  <li>{t("Expediente:")}{" "}{selectedExpediente?.label || t("Pendiente")}</li>
                  <li>{t("Estado:")}{" "}{form.estado.charAt(0).toUpperCase() + form.estado.slice(1)}</li>
                  <li>{t("Responsable:")}{" "}{form.responsable || t("Pendiente")}</li>
                </ul>
              </div>
              <div className="rounded-2xl border border-slate-200 px-4 py-4 text-sm text-slate-600">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{t("Concepto actual")}</p>
                <p className="mt-2 text-sm text-slate-800">{form.concepto.trim() || t("Pendiente de definir")}</p>
                <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">{t("Notas")}</p>
                <p className="mt-2 whitespace-pre-line text-sm text-slate-800">{form.notas.trim() || t("Sin notas adicionales")}</p>
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.04)]">
            {!canSubmit && missingFields.length > 0 && (
              <p className="text-xs text-amber-600">{t("Falta:")}{" "}{missingFields.join(", ")}.
              </p>
            )}
            <button
              onClick={submit}
              disabled={!canSubmit || saving}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-red-700 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
              {initialValues?.id ? t("Guardar cambios") : t("Crear factura")}
            </button>
            <button onClick={onBack} className="rounded-2xl border border-slate-200 px-4 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50">{t("Cancelar")}</button>
          </div>
        </aside>
      </div>
    </div>
  );
}

function QuipuConnectModal({
  onClose,
  onSave,
  initialBaseUrl,
  initialOwnerSlug,
  alreadyConnected,
}: {
  onClose: () => void;
  onSave: (payload: { appId: string; appSecret: string; baseUrl: string; ownerSlug: string }) => void;
  initialBaseUrl?: string;
  initialOwnerSlug?: string;
  alreadyConnected?: boolean;
}) {
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [baseUrl, setBaseUrl] = useState(initialBaseUrl || "https://getquipu.com");
  const [ownerSlug, setOwnerSlug] = useState(initialOwnerSlug || "");

  return (
    <Modal
      open
      onClose={onClose}
      title={t("Conectar Quipu")}
      subtitle={t("Integración")}
      maxWidth="max-w-2xl"
      footer={
        <>
          <button onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
          <button
            onClick={() => onSave({ appId: appId.trim(), appSecret: appSecret.trim(), baseUrl: baseUrl.trim(), ownerSlug: ownerSlug.trim() })}
            className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800"
          >
            <Save size={14} />{" "}{t("Guardar y validar")}</button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4">
        <label className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("App ID")}</span>
          <input value={appId} onChange={(e) => setAppId(e.target.value)} placeholder={alreadyConnected ? t("Dejalo vacio para conservar el actual") : ""} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
        </label>
        <label className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("App Secret")}</span>
          <input value={appSecret} onChange={(e) => setAppSecret(e.target.value)} placeholder={alreadyConnected ? t("Dejalo vacio para conservar el actual") : ""} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
        </label>
        <label className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Base URL")}</span>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
        </label>
        <label className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Owner Slug")}</span>
          <input value={ownerSlug} onChange={(e) => setOwnerSlug(e.target.value)} placeholder={t("ej. mi-despacho")} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" />
        </label>
        <div className="rounded-2xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">{t("Quipu usa OAuth2 con")}{" "}<code>app_id</code> y <code>app_secret</code>{t(". El backend ya está preparado para validar la conexión y sincronizar contactos, facturas y series de numeración.")}</div>
      </div>
    </Modal>
  );
}

function FacturacionContent() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { facturaId } = useParams<{ facturaId?: string }>();
  const pendingInvoicesPreviewCount = 12;
  const [tab, setTab] = useState<TabKey>(() => {
    const fromUrl = new URLSearchParams(location.search).get("tab");
    return fromUrl && TAB_KEYS.includes(fromUrl as TabKey) ? (fromUrl as TabKey) : "dashboard";
  });
  // Los sub-items de "Tesorería" en el sidebar enlazan aquí con ?tab=X — si el
  // usuario ya está en Facturación y pulsa otro sub-item, la ruta no remonta
  // el componente, así que hay que releer el query string en cada cambio.
  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get("tab");
    if (fromUrl && TAB_KEYS.includes(fromUrl as TabKey)) setTab(fromUrl as TabKey);
  }, [location.search]);
  const [filterYear,   setFilterYear]   = useState<number>(new Date().getFullYear());
  const [filterPeriod, setFilterPeriod] = useState<FilterPeriod>("year");
  const [showYearMenu,   setShowYearMenu]   = useState(false);
  const [showPeriodMenu, setShowPeriodMenu] = useState(false);
  const yearMenuRef   = useRef<HTMLDivElement>(null);
  const periodMenuRef = useRef<HTMLDivElement>(null);
  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [presupuestos, setPresupuestos] = useState<Presupuesto[]>([]);
  const [clientes, setClientes] = useState<BillingClientOption[]>([]);
  const [expedientes, setExpedientes] = useState<BillingExpedienteOption[]>([]);
  const [procuradores, setProcuradores] = useState<ProcuradorOption[]>([]);
  const { organizacion } = useOrganizacion();
  const [search, setSearch] = useState("");
  const [filterResponsable, setFilterResponsable] = useState("todos");
  const [filterArea, setFilterArea] = useState<"todas" | BillingArea>("todas");
  const [filterEstado, setFilterEstado] = useState("todos");
  const [filterFormaPago, setFilterFormaPago] = useState<"todas" | PaymentMethod>("todas");
  const [filterSerie, setFilterSerie] = useState("todas");
  const [editorType, setEditorType] = useState<BillingFormType | null>(null);
  const [editorRecord, setEditorRecord] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quipuStatus, setQuipuStatus] = useState<QuipuStatus>({ connected: false });
  const [showQuipuModal, setShowQuipuModal] = useState(false);
  // Quipu live data
  const [quipuContacts, setQuipuContacts] = useState<QuipuContact[]>([]);
  const [quipuBankAccounts, setQuipuBankAccounts] = useState<QuipuBankAccount[]>([]);
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string | null>(null);
  const [quipuTransactions, setQuipuTransactions] = useState<QuipuTransaction[]>([]);
  const [quipuReceipts, setQuipuReceipts] = useState<QuipuReceipt[]>([]);
  const [loadingQuipu, setLoadingQuipu] = useState(false);
  const [quipuError, setQuipuError] = useState<string | null>(null);
  const [pushingToQuipuId, setPushingToQuipuId] = useState<string | null>(null);
  const [openingQuipuPdfId, setOpeningQuipuPdfId] = useState<string | null>(null);
  const [showAllPendingInvoices, setShowAllPendingInvoices] = useState(false);
  const [showContactEditor, setShowContactEditor] = useState(false);
  const [editingContact, setEditingContact] = useState<QuipuContact | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [chartType, setChartType] = useState<'bar' | 'line' | 'pie'>('bar');
  const [isSilentSyncing, setIsSilentSyncing] = useState(false);
  const silentSyncDoneRef = useRef(false);
  const isFacturaCreatePage = location.pathname.endsWith("/facturas/nueva");
  const isFacturaEditPage = /\/dashboard\/facturacion\/facturas\/[^/]+\/editar$/.test(location.pathname);
  const facturaRouteMode = isFacturaCreatePage ? "create" : isFacturaEditPage ? "edit" : null;

  const deleteFacturaPermanently = useCallback(async (id: string) => {
    comprobarRespuesta(await apiFetch(`/api/facturacion/facturas/${id}`, { method: "DELETE", getToken }));
  }, [getToken]);

  const {
    pending: pendingFacturaDelete,
    startDelete: startFacturaDelete,
    undo: undoFacturaDelete,
    dismiss: dismissFacturaDelete,
  } = useUndoDelete<PendingFacturaDelete>({
    onDelete: deleteFacturaPermanently,
    // El servidor no la ha borrado (p. ej. ya emitida): vuelve a su sitio.
    onError: (_id, pendiente) => {
      setFacturas((current) => {
        if (current.some((f) => f.id === pendiente.factura.id)) return current;
        const next = [...current];
        next.splice(Math.max(0, Math.min(pendiente.index, next.length)), 0, pendiente.factura);
        return next;
      });
    },
  });

  // Cada sub-opción de "Tesorería" en el sidebar enlaza con ?tab=X y espera
  // ver solo esa sección — la cabecera ya no es siempre la misma "Centro de
  // facturación", cambia según la sección activa (título, breadcrumb, y el
  // único botón de acción que tiene sentido en esa pantalla).
  const SECTION_META: Record<TabKey, { crumb: string; title: string; desc: string }> = {
    dashboard:     { crumb: "Resumen",        title: "Tesorería", desc: "Lo que falta por facturar, lo que está por cobrar y lo cobrado." },
    por_facturar:  { crumb: "Por facturar",   title: "Por facturar", desc: "Trabajo y honorarios sin facturar, por expediente y por cliente." },
    analitica:     { crumb: "Analítica",      title: "Analítica financiera", desc: "Evolución de ingresos, gastos y facturación por cliente." },
    facturas:      { crumb: "Facturas y cobros", title: "Facturas y cobros", desc: "Facturas emitidas y su estado de cobro (de Quipu si está conectado)." },
    gastos:        { crumb: "Gastos",         title: "Gastos", desc: "Registra y controla los gastos y proveedores del despacho." },
    presupuestos:  { crumb: "Presupuestos",   title: "Presupuestos", desc: "Presupuestos enviados a clientes." },
    receipts:      { crumb: "Pagos y Cobros", title: "Pagos y Cobros", desc: "Cobros pendientes y realizados." },
    contacts:      { crumb: "Contactos",      title: "Contactos", desc: "Contactos de facturación sincronizados con Quipu." },
    bank_accounts: { crumb: "Cuentas",        title: "Cuentas bancarias", desc: "Saldos y movimientos de las cuentas del despacho: importa el extracto del banco y asigna cada movimiento a su expediente o factura." },
    config:        { crumb: "Conexión Quipu", title: "Conexión con Quipu", desc: "Configura la integración con Quipu." },
  };

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const response = await apiFetch("/api/facturacion/bootstrap", { getToken });
      const data = response?.data || {};
      setFacturas(Array.isArray(data.facturas) ? sinBorrandose(data.facturas.map(mapFacturaFromApi)) : []);
      setGastos(Array.isArray(data.gastos) ? data.gastos.map(mapGastoFromApi) : []);
      setProcuradores(
        Array.isArray(data.procuradores)
          ? data.procuradores.map((p: any) => ({
              id: p.id,
              label: [p.first_name, p.last_name].filter(Boolean).join(" ").trim() || p.despacho || "Procurador",
              email: p.email || "",
            }))
          : [],
      );
      setPresupuestos(Array.isArray(data.presupuestos) ? data.presupuestos.map(mapPresupuestoFromApi) : []);
      setClientes(
        Array.isArray(data.clientes)
          ? data.clientes.map((row: any) => ({
              id: row.id,
              label: [row.first_name, row.last_name].filter(Boolean).join(" ").trim() || row.commercial_name || "Cliente sin nombre",
              commercialName: row.commercial_name || "",
              totalExpedientes: Number(row.total_expedientes || 0),
            }))
          : [],
      );
      setExpedientes(
        Array.isArray(data.expedientes)
          ? data.expedientes.map((row: any) => ({
              id: row.id,
              clientId: row.cliente_id || "",
              label: row.ref_expediente || (row.anio && row.num_exp ? `${row.anio}/${row.num_exp}` : row.ref_propia || "Expediente"),
              clientLabel: row.cliente_nombre || "Sin cliente",
              description: row.descripcion || "",
            }))
          : [],
      );
      // Quipu synced data comes directly from the bootstrap — no separate calls needed
      if (Array.isArray(data.quipuContacts)) {
        setQuipuContacts(data.quipuContacts.map((r: any) => ({
          id: String(r.id),
          kind: r.kind || "client",
          name: r.name || "Sin nombre",
          fullName: r.name || "",
          taxId: r.tax_id || "",
          email: r.email || "",
          phone: "",
          address: "",
          countryCode: "ES",
        })));
      }
      if (Array.isArray(data.quipuBankAccounts) && data.quipuBankAccounts.length > 0) {
        setQuipuBankAccounts(data.quipuBankAccounts.map((r: any) => ({
          id: String(r.id),
          name: r.name || "Cuenta bancaria",
          iban: r.iban || "",
          balance: Number(r.balance ?? 0),
          bankName: r.bank_name || "",
          currency: r.currency_code || "EUR",
          updatedAt: "",
        })));
        if (!selectedBankAccountId) setSelectedBankAccountId(String(data.quipuBankAccounts[0].id));
      }
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo cargar el módulo de facturación."));
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  const loadQuipuStatus = useCallback(async () => {
    try {
      const response = await apiFetch("/api/quipu/status", { getToken });
      setQuipuStatus(response?.data || { connected: false });
    } catch {
      setQuipuStatus({ connected: false });
    }
  }, [getToken]);

  useEffect(() => {
    loadBilling();
    loadQuipuStatus();
  }, [loadBilling, loadQuipuStatus]);

  // Auto-sync Quipu silently once per session when data is stale (>30 min)
  useEffect(() => {
    if (!quipuStatus.connected || silentSyncDoneRef.current) return;
    const lastSync = quipuStatus.lastSyncAt ? new Date(quipuStatus.lastSyncAt).getTime() : 0;
    if (Date.now() - lastSync <= 30 * 60 * 1000) return;
    silentSyncDoneRef.current = true;
    setIsSilentSyncing(true);
    const prevLastSyncAt = quipuStatus.lastSyncAt;
    apiFetch("/api/quipu/sync", { method: "POST", getToken })
      .then(() => pollQuipuStatus(prevLastSyncAt))
      .catch((e: any) => console.warn("[AutoSync] Quipu:", e?.message))
      .finally(() => setIsSilentSyncing(false));
  }, [quipuStatus.connected, quipuStatus.lastSyncAt]);

  // Close year/period menus when clicking outside
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (yearMenuRef.current && !yearMenuRef.current.contains(e.target as Node)) setShowYearMenu(false);
      if (periodMenuRef.current && !periodMenuRef.current.contains(e.target as Node)) setShowPeriodMenu(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const availableYears = useMemo(() => {
    const allYears = new Set<number>();
    [...facturas.map(f => f.fecha), ...gastos.map(g => g.fecha), ...presupuestos.map(p => p.fecha)]
      .filter(Boolean)
      .forEach(d => {
        const date = parseValidDate(d);
        if (date) allYears.add(date.getFullYear());
      });
    const cur = new Date().getFullYear();
    allYears.add(cur);
    allYears.add(cur + 1);
    return Array.from(allYears).sort((a, b) => b - a);
  }, [facturas, gastos, presupuestos]);

  const matchesDateFilter = useCallback((fecha: string): boolean => {
    if (!fecha) return true;
    const d = new Date(fecha);
    if (isNaN(d.getTime())) return true;
    if (d.getFullYear() !== filterYear) return false;
    const m = d.getMonth();
    if (filterPeriod === "year") return true;
    if (filterPeriod === "q1") return m <= 2;
    if (filterPeriod === "q2") return m >= 3 && m <= 5;
    if (filterPeriod === "q3") return m >= 6 && m <= 8;
    if (filterPeriod === "q4") return m >= 9;
    const mMap: Record<string, number> = {
      jan:0, feb:1, mar:2, apr:3, may:4, jun:5,
      jul:6, aug:7, sep:8, oct:9, nov:10, dec:11,
    };
    return filterPeriod in mMap ? m === mMap[filterPeriod] : true;
  }, [filterYear, filterPeriod]);

  const cobrosPendientes = useMemo(
    () =>
      facturas
        .filter((factura) => factura.estado !== "cobrada")
        .map((factura) => ({
          id: factura.id,
          num: factura.num,
          contacto: factura.contacto,
          clientId: factura.clientId,
          vencimiento: factura.vencimiento,
          pendiente: factura.total,
          estado: factura.estado === "enviada" ? "pendiente" : factura.estado,
          area: factura.area,
          responsable: factura.responsable,
          formaPago: factura.formaPago,
          serie: factura.serie,
          expedienteRef: factura.expedienteRef,
        })),
    [facturas],
  );

  const allRows = useMemo(() => [...facturas, ...cobrosPendientes, ...gastos, ...presupuestos], [facturas, cobrosPendientes, gastos, presupuestos]);
  const responsables = useMemo(() => Array.from(new Set(allRows.map((row: any) => row.responsable).filter(Boolean))), [allRows]);
  const series = useMemo(() => Array.from(new Set(facturas.map((row) => row.serie).filter(Boolean))), [facturas]);

  const matchesCommonFilters = useCallback((row: any) => {
    const q = search.trim().toLowerCase();
    const searchable = [row.num, row.contacto, row.proveedor, row.responsable, row.cat, row.serie, row.area, row.expedienteRef]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (q && !searchable.includes(q)) return false;
    if (!matchesDateFilter(row.fecha)) return false;
    if (filterResponsable !== "todos" && row.responsable !== filterResponsable) return false;
    if (filterArea !== "todas" && row.area !== filterArea) return false;
    if (filterEstado !== "todos" && row.estado !== filterEstado) return false;
    if (filterFormaPago !== "todas" && row.formaPago !== filterFormaPago) return false;
    if (filterSerie !== "todas" && row.serie !== filterSerie) return false;
    return true;
  }, [search, matchesDateFilter, filterResponsable, filterArea, filterEstado, filterFormaPago, filterSerie]);

  const filteredFacturas = useMemo(() => facturas.filter(matchesCommonFilters), [facturas, matchesCommonFilters]);
  const facturaRouteRecord = useMemo(
    () => (facturaRouteMode === "edit" ? facturas.find((item) => item.id === facturaId) || null : null),
    [facturaId, facturaRouteMode, facturas],
  );
  const filteredCobrosPendientes = useMemo(() => cobrosPendientes.filter(matchesCommonFilters), [cobrosPendientes, matchesCommonFilters]);
  const visibleCobrosPendientes = useMemo(
    () => (showAllPendingInvoices ? filteredCobrosPendientes : filteredCobrosPendientes.slice(0, pendingInvoicesPreviewCount)),
    [filteredCobrosPendientes, showAllPendingInvoices],
  );

  useEffect(() => {
    if (filteredCobrosPendientes.length <= pendingInvoicesPreviewCount && showAllPendingInvoices) {
      setShowAllPendingInvoices(false);
    }
  }, [filteredCobrosPendientes.length, pendingInvoicesPreviewCount, showAllPendingInvoices]);
  const filteredGastos = useMemo(() => gastos.filter(matchesCommonFilters), [gastos, matchesCommonFilters]);
  const filteredPresupuestos = useMemo(() => presupuestos.filter(matchesCommonFilters), [presupuestos, matchesCommonFilters]);

  const monthlySeries = useMemo(() => {
    const monthFormatter = new Intl.DateTimeFormat("es-ES", { month: "short" });
    const buckets = new Map<string, { mes: string; emitido: number; cobrado: number; sort: string }>();
    filteredFacturas.forEach((factura) => {
      const date = parseValidDate(factura.fecha);
      if (!date) return;
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      const current = buckets.get(key) || { mes: monthFormatter.format(date).replace(".", ""), emitido: 0, cobrado: 0, sort: key };
      current.emitido += factura.total;
      if (factura.estado === "cobrada") current.cobrado += factura.total;
      buckets.set(key, current);
    });
    return Array.from(buckets.values()).sort((a, b) => a.sort.localeCompare(b.sort)).slice(-6).map(({ sort, ...row }) => row);
  }, [filteredFacturas]);

  const gastosPorCategoria = useMemo(() => {
    const grouped = new Map<string, number>();
    filteredGastos.forEach((gasto) => grouped.set(gasto.cat, (grouped.get(gasto.cat) || 0) + gasto.total));
    const palette = ["bg-blue-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500", "bg-slate-400"];
    return Array.from(grouped.entries()).map(([cat, total], index) => ({ cat, total, color: palette[index % palette.length] }));
  }, [filteredGastos]);

  const openEditor = (type: BillingFormType, record?: any) => {
    if (type === "factura") {
      navigate(record?.id ? `/dashboard/facturacion/facturas/${record.id}/editar` : "/dashboard/facturacion/facturas/nueva");
      return;
    }
    setEditorType(type);
    setEditorRecord(record ?? null);
  };

  const closeEditor = () => {
    setEditorType(null);
    setEditorRecord(null);
  };

  const closeFacturaWorkspace = useCallback(() => {
    navigate("/dashboard/facturacion");
  }, [navigate]);

  const resolveExpedienteRef = useCallback((expedienteId: string) => {
    return expedientes.find((item) => item.id === expedienteId)?.label || "";
  }, [expedientes]);

  const saveQuipuCredentials = async (payload: { appId: string; appSecret: string; baseUrl: string; ownerSlug: string }) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch("/api/quipu/connect", { method: "POST", body: JSON.stringify(payload), getToken });
      await loadQuipuStatus();
      setShowQuipuModal(false);
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo conectar con Quipu."));
    } finally {
      setSaving(false);
    }
  };

  const pollQuipuStatus = useCallback(async (prevLastSyncAt: string | null | undefined) => {
    const maxWait = 120_000; // 2 min max
    const start = Date.now();
    const interval = 5_000;
    return new Promise<void>((resolve) => {
      const tick = async () => {
        try {
          const res = await apiFetch("/api/quipu/status", { getToken });
          const s = res?.data;
          if (s) setQuipuStatus((cur) => ({ ...cur, ...s }));
          const done = !s?.syncRunning;
          const changed = s?.lastSyncAt && s.lastSyncAt !== prevLastSyncAt;
          if (done && changed) { await loadBilling(); resolve(); return; }
          if (done && s?.syncError) {
            // Only show rate-limit errors briefly to the user (not as a permanent banner)
            const isRateLimit = s.syncError.includes('429') || s.syncError.toLowerCase().includes('rate limit');
            if (!isRateLimit) setErrorMsg(t("Quipu: {syncError}", { syncError: s.syncError }));
            else console.warn('[Quipu polling] sync error (rate limit, not shown to user):', s.syncError);
            resolve(); return;
          }
          if (done) { resolve(); return; }
        } catch { /* ignore poll errors */ }
        if (Date.now() - start < maxWait) setTimeout(tick, interval);
        else resolve();
      };
      setTimeout(tick, interval);
    });
  }, [getToken, loadBilling]);

  const syncQuipu = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const prevLastSyncAt = quipuStatus.lastSyncAt;
      await apiFetch("/api/quipu/sync", { method: "POST", getToken });
      setQuipuStatus((cur) => ({ ...cur, syncRunning: true, syncError: null }));
      setIsSilentSyncing(true);
      await pollQuipuStatus(prevLastSyncAt);
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo iniciar la sincronización con Quipu."));
    } finally {
      setSaving(false);
      setIsSilentSyncing(false);
    }
  };

  const disconnectQuipu = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await apiFetch("/api/quipu/disconnect", { method: "DELETE", getToken });
      setQuipuStatus({ connected: false });
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo desconectar Quipu."));
    } finally {
      setSaving(false);
    }
  };

  const saveBillingRecord = useCallback(async (type: BillingFormType, payload: any, existingRecord?: any) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const isEditing = Boolean(existingRecord?.id);
      const basePath =
        type === "factura"
          ? "/api/facturacion/facturas"
          : type === "gasto"
            ? "/api/facturacion/gastos"
            : "/api/facturacion/presupuestos";
      const enviar = (version?: string | null) => apiFetch(isEditing ? `${basePath}/${existingRecord.id}` : basePath, {
        method: isEditing ? "PUT" : "POST",
        body: JSON.stringify({ ...buildPayloadForApi(type, payload), ...(version ? { expectedUpdatedAt: version } : {}) }),
        getToken,
      });
      // Una factura edita importes que van juntos: si otra persona la cambió
      // mientras tanto, no se mezcla campo a campo; se pregunta.
      let response = await enviar(type === "factura" && isEditing ? existingRecord?.updatedAt : null);
      if (response?.success === false && response?.conflict) {
        const quien = response.quien || t("Otra persona");
        const encima = await confirmar({
          titulo: t("{quien} ha cambiado esta factura mientras la editabas", { quien }),
          mensaje: t("Puedes guardar la tuya encima (se pierden sus cambios) o descartar la tuya y ver la suya."),
          confirmar: t("Guardar la mía encima"), cancelar: t("Ver la suya"),
        });
        if (!encima) { await loadBilling(); throw new Error(t("No se ha guardado: se muestra la versión de {quien}.", { quien })); }
        response = await enviar(response.current?.updated_at || null);
      }
      // apiFetch no lanza si el servidor dice que no: antes se seguía como si
      // se hubiera guardado (con datos vacíos).
      if (response?.success === false || !response?.data) throw new Error(response?.error || t("No se pudo guardar el registro."));
      const saved = response?.data;
      if (type === "factura") {
        const next = {
          ...mapFacturaFromApi(saved),
          expedienteRef: buildExpedienteRef(saved) || resolveExpedienteRef(payload.expedienteId),
          clientId: saved?.client_id || payload.clientId || "",
          expedienteId: saved?.expediente_id || payload.expedienteId || "",
          contacto: saved?.contacto || payload.contacto,
        };
        setFacturas((current) => (isEditing ? current.map((item) => (item.id === next.id ? next : item)) : [next, ...current]));
        return next;
      } else if (type === "gasto") {
        const proc = procuradores.find((p) => p.id === saved?.procurador_id);
        const next = {
          ...mapGastoFromApi(saved),
          procuradorNombre: proc?.label || "",
          procuradorEmail: proc?.email || "",
          expedienteRef: resolveExpedienteRef(saved?.expediente_id || ""),
        };
        setGastos((current) => (isEditing ? current.map((item) => (item.id === next.id ? next : item)) : [next, ...current]));
        return next;
      } else {
        const next = {
          ...mapPresupuestoFromApi(saved),
          expedienteRef: buildExpedienteRef(saved) || resolveExpedienteRef(payload.expedienteId),
          clientId: saved?.client_id || payload.clientId || "",
          expedienteId: saved?.expediente_id || payload.expedienteId || "",
          contacto: saved?.contacto || payload.contacto,
        };
        setPresupuestos((current) => (isEditing ? current.map((item) => (item.id === next.id ? next : item)) : [next, ...current]));
        return next;
      }
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo guardar el registro."));
      throw error;
    } finally {
      setSaving(false);
    }
  }, [getToken, resolveExpedienteRef, loadBilling]);

  const saveRecord = async (payload: any) => {
    if (!editorType) return;
    await saveBillingRecord(editorType, payload, editorRecord);
    closeEditor();
  };

  // Factura ya rellena desde el expediente («Facturar lo pendiente»): llega
  // en el estado de la navegación y, al guardarla, se vuelve al expediente.
  const prefillFactura = isFacturaCreatePage ? (location.state as any)?.prefill || null : null;
  const saveFacturaWorkspace = useCallback(async (payload: any) => {
    await saveBillingRecord("factura", payload, facturaRouteRecord);
    const volver = typeof prefillFactura?.volverA === "string" && prefillFactura.volverA.startsWith("/dashboard/") ? prefillFactura.volverA : null;
    navigate(volver || "/dashboard/facturacion");
  }, [facturaRouteRecord, navigate, saveBillingRecord, prefillFactura]);

  const removeRecord = async (type: BillingFormType, id: string) => {
    setErrorMsg(null);
    if (type === "factura") {
      const factura = facturas.find((item) => item.id === id);
      if (!factura) return;
      const index = facturas.findIndex((item) => item.id === id);
      setFacturas((current) => current.filter((item) => item.id !== id));
      startFacturaDelete(id, { factura, index });
      return;
    }
    try {
      const basePath =
        type === "gasto"
            ? "/api/facturacion/gastos"
            : "/api/facturacion/presupuestos";
      comprobarRespuesta(await apiFetch(`${basePath}/${id}`, { method: "DELETE", getToken }));
      if (type === "gasto") setGastos((current) => current.filter((item) => item.id !== id));
      if (type === "presupuesto") setPresupuestos((current) => current.filter((item) => item.id !== id));
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo eliminar el registro."));
    }
  };

  const handleUndoFacturaDelete = useCallback(() => {
    const pending = undoFacturaDelete();
    if (!pending) return;
    setFacturas((current) => {
      const next = [...current];
      const insertIndex = Math.max(0, Math.min(pending.index, next.length));
      next.splice(insertIndex, 0, pending.factura);
      return next;
    });
  }, [undoFacturaDelete]);

  // ── Quipu live loaders ───────────────────────────────────────

  const loadQuipuContacts = useCallback(async () => {
    if (!quipuStatus.connected) return;
    setLoadingQuipu(true); setQuipuError(null);
    try {
      // Use synced local DB — no live API call needed
      const res = await apiFetch("/api/quipu/synced/contacts", { getToken });
      const rows: any[] = res?.data || [];
      setQuipuContacts(rows.map((r: any) => ({
        id: String(r.id),
        kind: r.kind || "client",
        name: r.name || "Sin nombre",
        fullName: r.name || "",
        taxId: r.tax_id || "",
        email: r.email || "",
        phone: r.phone || "",
        address: r.address || "",
        town: r.town || "",
        zipCode: r.zip_code || "",
        country: r.country || "",
        countryCode: r.country_code || "ES",
      })));
    } catch (e: any) { setQuipuError(e?.message || t("Error al cargar contactos")); }
    finally { setLoadingQuipu(false); }
  }, [getToken, quipuStatus.connected]);

  const loadQuipuBankAccounts = useCallback(async () => {
    if (!quipuStatus.connected) return;
    setLoadingQuipu(true); setQuipuError(null);
    try {
      // Use synced local DB — no live API call needed
      const res = await apiFetch("/api/quipu/synced/bank_accounts", { getToken });
      const rows: any[] = res?.data || [];
      setQuipuBankAccounts(rows.map((r: any) => ({
        id: String(r.id),
        name: r.name || "Cuenta bancaria",
        iban: r.iban || "",
        balance: Number(r.balance ?? r.current_balance ?? 0),
        bankName: r.bank_name || "",
        currency: r.currency_code || "EUR",
        updatedAt: r.updated_at || "",
      })));
      if (rows.length > 0 && !selectedBankAccountId) setSelectedBankAccountId(String(rows[0].id));
    } catch (e: any) { setQuipuError(e?.message || t("Error al cargar cuentas bancarias")); }
    finally { setLoadingQuipu(false); }
  }, [getToken, quipuStatus.connected, selectedBankAccountId]);

  const loadQuipuTransactions = useCallback(async (bankAccountId: string) => {
    if (!quipuStatus.connected || !bankAccountId) return;
    setLoadingQuipu(true);
    try {
      const res = await apiFetch(`/api/quipu/bank_accounts/${bankAccountId}/transactions`, { getToken });
      const rows: any[] = res?.data || [];
      setQuipuTransactions(rows.map((r: any) => ({
        id: String(r.id),
        date: String(r.attributes?.date || r.attributes?.issued_at || "").slice(0, 10),
        description: r.attributes?.description || r.attributes?.concept || r.attributes?.notes || "",
        amount: Number(r.attributes?.amount ?? r.attributes?.total_amount ?? 0),
        balanceAfter: r.attributes?.balance_after ?? r.attributes?.running_balance ?? null,
        kind: r.attributes?.kind || r.attributes?.transaction_type || "",
      })));
    } catch { setQuipuTransactions([]); }
    finally { setLoadingQuipu(false); }
  }, [getToken, quipuStatus.connected]);

  const loadQuipuReceipts = useCallback(async () => {
    if (!quipuStatus.connected) return;
    setLoadingQuipu(true); setQuipuError(null);
    try {
      const res = await apiFetch("/api/quipu/receipts", { getToken });
      const rows: any[] = res?.data || [];
      setQuipuReceipts(rows.map((r: any) => ({
        id: String(r.id),
        number: r.attributes?.number || "",
        settlementDate: String(r.attributes?.settlement_date || "").slice(0, 10),
        amount: Number(r.attributes?.amount || 0),
        contactName: r.attributes?.contact_name || "",
        invoiceNumber: r.attributes?.invoice_number || "",
        paymentMethod: r.attributes?.payment_method || "",
        kind: r.attributes?.kind || "",
      })));
    } catch (e: any) { setQuipuError(e?.message || t("Error al cargar cobros")); }
    finally { setLoadingQuipu(false); }
  }, [getToken, quipuStatus.connected]);

  useEffect(() => {
    if (!quipuStatus.connected) return;
    if ((tab === "dashboard" || tab === "bank_accounts" || tab === "analitica") && quipuBankAccounts.length === 0) loadQuipuBankAccounts();
    if (tab === "contacts"      && quipuContacts.length === 0)     loadQuipuContacts();
    if ((tab === "receipts" || tab === "analitica") && quipuReceipts.length === 0) loadQuipuReceipts();
  }, [tab, quipuStatus.connected]);

  useEffect(() => {
    if (selectedBankAccountId && (tab === "bank_accounts" || tab === "dashboard")) {
      loadQuipuTransactions(selectedBankAccountId);
    }
  }, [selectedBankAccountId, tab]);

  const pushToQuipu = useCallback(async (facturaId: string) => {
    setPushingToQuipuId(facturaId);
    try {
      await apiFetch(`/api/quipu/push-factura/${facturaId}`, { method: "POST", getToken });
      await loadBilling();
    } catch (e: any) { setErrorMsg(e?.message || t("Error al enviar factura a Quipu.")); }
    finally { setPushingToQuipuId(null); }
  }, [getToken, loadBilling]);

  const openQuipuInvoicePdf = useCallback(async (factura: Factura) => {
    if (!factura.quipuId) return;
    setOpeningQuipuPdfId(factura.id);
    setErrorMsg(null);
    try {
      const response = await apiFetch(`/api/quipu/invoices/${factura.quipuId}`, { getToken });
      const invoiceData = response?.data?.data || response?.data || {};
      const attributes = invoiceData?.attributes || {};
      const links = invoiceData?.links || {};
      const included = Array.isArray(response?.data?.included) ? response.data.included : Array.isArray(invoiceData?.included) ? invoiceData.included : [];
      const includedPdfUrl = included
        .map((item: any) => item?.attributes?.ephemeral_open_download_pdf_url || item?.attributes?.download_pdf_url || "")
        .find(Boolean);
      const pdfUrl =
        attributes?.ephemeral_open_download_pdf_url ||
        attributes?.download_pdf_url ||
        links?.ephemeral_open_download_pdf_url ||
        links?.download_pdf_url ||
        links?.pdf ||
        includedPdfUrl ||
        "";
      const stage = String(attributes?.stage || attributes?.status || "").trim().toLowerCase();
      if (!pdfUrl) {
        if (stage === "draft" || stage === "borrador") {
          throw new Error(t("Quipu no devuelve PDF para esta factura porque sigue en borrador."));
        }
        throw new Error(t("Quipu no devolvio una URL de PDF para esta factura desde la API."));
      }
      window.open(String(pdfUrl), "_blank", "noopener,noreferrer");
    } catch (error: any) {
      setErrorMsg(error?.message || t("No se pudo abrir el PDF de Quipu."));
    } finally {
      setOpeningQuipuPdfId(null);
    }
  }, [getToken, quipuStatus.baseUrl, quipuStatus.ownerSlug]);

  const saveContact = async (attrs: Partial<QuipuContact>) => {
    setSavingContact(true);
    try {
      if (editingContact?.id) {
        await apiFetch(`/api/quipu/contacts/${editingContact.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            kind: attrs.kind,
            name: attrs.name,
            tax_id: attrs.taxId,
            email: attrs.email,
            phone: attrs.phone,
            address: attrs.address,
            town: attrs.town,
            zip_code: attrs.zipCode,
            country: attrs.country,
            country_code: attrs.countryCode,
          }),
          getToken,
        });
      } else {
        await apiFetch("/api/quipu/contacts", {
          method: "POST",
          body: JSON.stringify({
            kind: attrs.kind || "client",
            name: attrs.name,
            tax_id: attrs.taxId,
            email: attrs.email,
            phone: attrs.phone,
            address: attrs.address,
            town: attrs.town,
            zip_code: attrs.zipCode,
            country: attrs.country,
            country_code: attrs.countryCode,
          }),
          getToken,
        });
      }
      await loadQuipuContacts();
      setShowContactEditor(false); setEditingContact(null);
    } catch (e: any) { setErrorMsg(e?.message || t("Error al guardar contacto.")); }
    finally { setSavingContact(false); }
  };

  const deleteContact = async (id: string) => {
    if (!(await confirmar({ titulo: t("¿Eliminar este contacto de Quipu?"), confirmar: t("Eliminar contacto"), peligro: true }))) return;
    try {
      comprobarRespuesta(await apiFetch(`/api/quipu/contacts/${id}`, { method: "DELETE", getToken }));
      setQuipuContacts(prev => prev.filter(c => c.id !== id));
    } catch (e: any) { setErrorMsg(e?.message || t("Error al eliminar contacto.")); }
  };

  const totalPendiente = filteredCobrosPendientes.reduce((sum, row) => sum + row.pendiente, 0);
  const totalFacturado = filteredFacturas.reduce((sum, row) => sum + row.total, 0);
  const totalCobrado = filteredFacturas.filter((row) => row.estado === "cobrada").reduce((sum, row) => sum + row.total, 0);
  const totalPresupuestado = filteredPresupuestos.reduce((sum, row) => sum + row.total, 0);
  const facturasVencidas = filteredCobrosPendientes.filter((row) => row.estado === "vencida").length;
  const presupuestosPendientes = filteredPresupuestos.filter((row) => row.estado === "pendiente").length;
  const presupuestosAprobados = filteredPresupuestos.filter((row) => row.estado === "aprobado").length;
  const pagosPendientes = filteredGastos.filter((row) => row.estado === "pendiente").reduce((sum, row) => sum + row.total, 0);
  const gastosMensuales = filteredGastos.reduce((sum, row) => sum + row.total, 0);
  const margenBruto = Math.max(totalFacturado - gastosMensuales, 0);
  const ticketsPendientes = facturas.filter((row) => row.estado === "pendiente" || row.estado === "enviada").length;
  const expedientesFacturables = new Set([...filteredFacturas, ...filteredPresupuestos].map((row) => row.expedienteId).filter(Boolean)).size;
  const clientesFacturables = new Set([...filteredFacturas, ...filteredPresupuestos].map((row) => row.clientId).filter(Boolean)).size;

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[radial-gradient(circle_at_top_right,rgba(var(--accent-glow),0.08),transparent_24%),linear-gradient(180deg,#f8fafc_0%,#f1f5f9_100%)]">
      <div className="flex-1 overflow-y-auto" style={{ scrollbarGutter: "stable" }}>
        <div className="flex flex-col gap-6 px-6 py-6">
          {errorMsg && (
            <div className="peligro flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700">
              <AlertCircle size={18} className="mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold">{t("No se pudo completar la operación de facturación")}</p>
                <p className="peligro mt-1 text-red-600">{errorMsg}</p>
              </div>
            </div>
          )}

          {tab === "config" && (!quipuStatus.connected ? (
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100">
                  <LinkIcon size={16} className="text-amber-600" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-amber-800">{t("Conecta Quipu para completar la capa contable")}</p>
                  <p className="mt-0.5 text-xs text-amber-600">{t("La pantalla ya trabaja con backend real del ERP; cuando conectes Quipu podrás preparar conciliación y sincronización de series, contactos y facturas.")}</p>
                </div>
              </div>
              <button onClick={() => setShowQuipuModal(true)} className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-white hover:bg-amber-600">
                <ExternalLink size={13} />{" "}{t("Conectar Quipu")}</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold text-emerald-800">{t("Quipu conectado")}</p>
                  {isSilentSyncing && <span className="flex items-center gap-1 text-[11px] text-emerald-600"><Loader2 size={11} className="animate-spin" />{" "}{t("sincronizando…")}</span>}
                </div>
                <p className="mt-0.5 text-xs text-emerald-700">
                  {quipuStatus.syncError
                    ? <span className="text-red-600">{quipuStatus.syncError}</span>
                    : quipuStatus.lastSyncAt
                      ? t("Última sincronización: {v}", { v: fmtDateTime(quipuStatus.lastSyncAt) })
                      : t("Sincronización pendiente")}
                </p>
                {quipuStatus.ownerSlug && (
                  <p className="mt-1 text-xs text-emerald-700">{t("Owner slug activo:")}{" "}<span className="font-semibold">{quipuStatus.ownerSlug}</span>
                  </p>
                )}
                {quipuStatus.syncSummary && (
                  <p className="mt-1 text-xs text-emerald-700">{t("Contactos:")}{" "}{quipuStatus.syncSummary.contacts || 0}{" "}{t("· Facturas Quipu:")}{" "}{quipuStatus.syncSummary.invoices || 0}{" "}{t("· Importadas:")}{" "}{quipuStatus.syncSummary.importedToFacturacion ?? 0}{" "}{t("· Actualizadas:")}{" "}{quipuStatus.syncSummary.updatedInFacturacion ?? 0}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => setShowQuipuModal(true)} disabled={saving} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60">
                  <ExternalLink size={13} />{" "}{t("Editar conexion")}</button>
                <button onClick={syncQuipu} disabled={saving} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60">
                  <RefreshCw size={13} className={saving ? "animate-spin" : ""} />{" "}{t("Sincronizar")}</button>
                <button onClick={disconnectQuipu} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60">{t("Desconectar")}</button>
              </div>
            </div>
          ))}

          {facturaRouteMode ? (
            loading ? (
              <div className="flex items-center justify-center gap-3 rounded-3xl border border-slate-200 bg-white px-6 py-6 shadow-[0_20px_80px_rgba(15,23,42,0.06)]">
                <Spinner size="sm" muted label={t("Preparando la pantalla de factura…")} />
              </div>
            ) : facturaRouteMode === "edit" && !facturaRouteRecord ? (
              <div className="rounded-3xl border border-slate-200 bg-white px-6 py-8 shadow-[0_20px_80px_rgba(15,23,42,0.06)]">
                <p className="text-lg font-bold text-slate-900">{t("No encontramos esa factura")}</p>
                <p className="mt-2 text-sm text-slate-500">{t("Puede que haya sido borrada o que el enlace ya no sea válido.")}</p>
                <button onClick={closeFacturaWorkspace} className="mt-5 inline-flex items-center gap-2 rounded-2xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                  <ArrowLeft size={14} />{" "}{t("Volver")}</button>
              </div>
            ) : (
              <FacturaSimpleForm
                inicial={facturaRouteRecord ?? prefillFactura ?? undefined}
                clientes={clientes}
                expedientes={expedientes}
                facturas={facturas}
                guardando={saving}
                onCancelar={closeFacturaWorkspace}
                onGuardar={(p) => void saveFacturaWorkspace(p).catch(() => {})}
              />
            )
          ) : (
          <div>
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-[linear-gradient(135deg,#f8fafc_0%,#ffffff_45%,#f8fafc_100%)] px-6 py-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-slate-400">
                    <span>{t("Tesorería")}</span>
                    <span className="text-slate-300">/</span>
                    <span className="text-red-600">{SECTION_META[tab].crumb}</span>
                  </div>
                  <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900">{SECTION_META[tab].title}</h1>
                  <p className="mt-2 max-w-3xl text-sm text-slate-500">{SECTION_META[tab].desc}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {tab === ("facturas_antigua" as TabKey) && ( /* lista antigua: sustituida por FacturasLista (21/12/2026) */
                    <button onClick={() => openEditor("factura")} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60">
                      <Plus size={14} />{" "}{t("Nueva factura")}</button>
                  )}
                  {tab === "presupuestos" && (
                    <button onClick={() => openEditor("presupuesto")} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60">
                      <FileSpreadsheet size={14} />{" "}{t("Nuevo presupuesto")}</button>
                  )}
                  {tab === "gastos" && (
                    <button onClick={() => openEditor("gasto")} disabled={loading || saving} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-60">
                      <Plus size={14} />{" "}{t("Registrar gasto")}</button>
                  )}
                </div>
              </div>

              {tab === "dashboard" && (
                <div className="mt-5">
                  <TesoreriaResumen facturas={facturas} irA={(k) => navigate(`/dashboard/facturacion?tab=${k}`)} />
                </div>
              )}
            </div>

            <div className="space-y-5 bg-slate-50/70 p-5">
              {tab === "por_facturar" && <TesoreriaPorFacturar />}
              {tab === "facturas" && (
                <FacturasLista
                  facturas={facturas}
                  onNueva={() => navigate("/dashboard/facturacion/facturas/nueva")}
                  onEditar={(f) => navigate(`/dashboard/facturacion/facturas/${f.id}/editar`)}
                  onCobrada={(f, cobrada) => void saveBillingRecord("factura", { ...f, estado: cobrada ? "cobrada" : "pendiente" }, f).catch(() => {})}
                />
              )}
              {(["gastos","presupuestos"] as TabKey[]).includes(tab) && <OdooSection
                title={t("Criterios de facturación")}
                subtitle={t("Busca por cliente, expediente, número, proveedor o responsable y refina por área, estado, serie y cobro.")}
                action={
                  <button
                    onClick={() => {
                      setSearch("");
                      setFilterResponsable("todos");
                      setFilterArea("todas");
                      setFilterEstado("todos");
                      setFilterFormaPago("todas");
                      setFilterSerie("todas");
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    <RefreshCw size={12} />{" "}{t("Restablecer")}</button>
                }
              >
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-6">
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Buscar por cliente, expediente, factura o proveedor...")} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm xl:col-span-2" />
                  <select value={filterResponsable} onChange={(e) => setFilterResponsable(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="todos">{t("Todos los responsables")}</option>
                    {responsables.map((responsable) => <option key={responsable} value={responsable}>{responsable}</option>)}
                  </select>
                  <select value={filterArea} onChange={(e) => setFilterArea(e.target.value as "todas" | BillingArea)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="todas">{t("Todas las áreas")}</option>
                    {Object.entries(AREA_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                  <select value={filterEstado} onChange={(e) => setFilterEstado(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="todos">{t("Todos los estados")}</option>
                    <option value="pendiente">{t("Pendiente")}</option>
                    <option value="vencida">{t("Vencida")}</option>
                    <option value="enviada">{t("Enviada")}</option>
                    <option value="cobrada">{t("Cobrada")}</option>
                    <option value="contabilizado">{t("Contabilizado")}</option>
                    <option value="aprobado">{t("Aprobado")}</option>
                    <option value="rechazado">{t("Rechazado")}</option>
                    <option value="facturado">{t("Facturado")}</option>
                  </select>
                  <select value={filterFormaPago} onChange={(e) => setFilterFormaPago(e.target.value as "todas" | PaymentMethod)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm">
                    <option value="todas">{t("Todas las formas de pago")}</option>
                    {Object.entries(PAYMENT_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                  </select>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{t("Series contables")}</span>
                  <button onClick={() => setFilterSerie("todas")} className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${filterSerie === "todas" ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{t("Todas")}</button>
                  {series.map((serie) => (
                    <button key={serie} onClick={() => setFilterSerie(serie)} className={`rounded-full px-3 py-1.5 text-[11px] font-bold ${filterSerie === serie ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>{serie}</button>
                  ))}
                </div>
              </OdooSection>}

              {/* ══ CONTACTOS ══════════════════════════════════════════════════════ */}
              {tab === "contacts" && (
                <div className="space-y-4">
                  {!quipuStatus.connected ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-8 text-center text-sm text-amber-700">{t("Conecta Quipu para gestionar contactos.")}</div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-slate-600">{quipuContacts.length}{" "}{t("contactos en Quipu")}</p>
                        <div className="flex gap-2">
                          <button onClick={loadQuipuContacts} disabled={loadingQuipu} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                            <RefreshCw size={12} className={loadingQuipu ? "animate-spin" : ""} />{" "}{t("Actualizar")}</button>
                          <button onClick={() => { setEditingContact(null); setShowContactEditor(true); }} className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-3 py-2 text-xs font-bold text-white hover:bg-red-800">
                            <Plus size={12} />{" "}{t("Nuevo contacto")}</button>
                        </div>
                      </div>
                      {quipuError && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{quipuError}</div>}
                      <TableShell title={t("Contactos de Quipu")} count={`${quipuContacts.length} registros`} headers={["Nombre", "Tipo", "NIF/CIF", "Email", "Teléfono", ""]}>
                        {loadingQuipu ? (
                          <tr><td colSpan={6} className="px-5 py-8 text-center"><div className="flex items-center justify-center gap-2"><Spinner size="sm" muted /><span className="text-sm text-slate-400">{t("Cargando...")}</span></div></td></tr>
                        ) : quipuContacts.map(c => (
                          <tr key={c.id} className="transition-colors hover:bg-slate-50/60">
                            <td className="px-5 py-3 text-sm font-semibold text-slate-800">{c.name}</td>
                            <td className="px-5 py-3"><span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${c.kind === "client" ? "bg-blue-100 text-blue-700" : c.kind === "provider" ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600"}`}>{c.kind === "client" ? t("Cliente") : c.kind === "provider" ? t("Proveedor") : c.kind}</span></td>
                            <td className="px-5 py-3 text-sm text-slate-500 font-mono">{c.taxId || "—"}</td>
                            <td className="px-5 py-3 text-sm text-slate-500">{c.email || "—"}</td>
                            <td className="px-5 py-3 text-sm text-slate-500">{c.phone || "—"}</td>
                            <td className="px-5 py-3">
                              <div className="flex justify-end gap-2">
                                <ActionIconButton title={t("Editar")} onClick={() => { setEditingContact(c); setShowContactEditor(true); }}><Pencil size={13} /></ActionIconButton>
                                <ActionIconButton title={t("Eliminar")} tone="red" onClick={() => deleteContact(c.id)}><Trash2 size={13} /></ActionIconButton>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </TableShell>
                    </>
                  )}
                </div>
              )}

              {/* ══ CUENTAS BANCARIAS ═══════════════════════════════════════════════ */}
              {tab === "bank_accounts" && (
                <BankAccountsTab
                  connected={quipuStatus.connected}
                  accounts={quipuBankAccounts}
                  selectedId={selectedBankAccountId}
                  transactions={quipuTransactions}
                  loading={loadingQuipu}
                  error={quipuError}
                  lastSyncAt={quipuStatus.lastSyncAt}
                  onSelectAccount={setSelectedBankAccountId}
                  onRefresh={loadQuipuBankAccounts}
                  getToken={getToken}
                />
              )}

              {/* ══ COBROS ══════════════════════════════════════════════════════════ */}
              {tab === "receipts" && (
                <div className="space-y-4">
                  {!quipuStatus.connected ? (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-8 text-center text-sm text-amber-700">{t("Conecta Quipu para ver cobros.")}</div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-semibold text-slate-600">{quipuReceipts.length}{" "}{t("cobros registrados en Quipu")}</p>
                        <button onClick={loadQuipuReceipts} disabled={loadingQuipu} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                          <RefreshCw size={12} className={loadingQuipu ? "animate-spin" : ""} />{" "}{t("Actualizar")}</button>
                      </div>
                      {quipuError && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{quipuError}</div>}
                      <TableShell title={t("Cobros de Quipu")} count={`${quipuReceipts.length} registros`} headers={["Número", "Contacto", "Factura", "Fecha cobro", "Importe", "Forma de pago", "Tipo"]}>
                        {loadingQuipu ? (
                          <tr><td colSpan={7} className="px-5 py-8 text-center"><div className="flex items-center justify-center gap-2"><Spinner size="sm" muted /><span className="text-sm text-slate-400">{t("Cargando cobros...")}</span></div></td></tr>
                        ) : quipuReceipts.length === 0 ? (
                          <tr><td colSpan={7} className="px-5 py-8 text-center text-sm text-slate-400">{t("Sin cobros registrados")}</td></tr>
                        ) : quipuReceipts.map(r => (
                          <tr key={r.id} className="transition-colors hover:bg-slate-50/60">
                            <td className="px-5 py-3 text-sm font-semibold text-slate-800">{r.number || "—"}</td>
                            <td className="px-5 py-3 text-sm text-slate-600">{r.contactName || "—"}</td>
                            <td className="px-5 py-3 text-sm text-slate-500">{r.invoiceNumber || "—"}</td>
                            <td className="px-5 py-3 text-sm text-slate-500">{fmtDate(r.settlementDate)}</td>
                            <td className="px-5 py-3 text-sm font-bold text-emerald-700">{fmtEur(r.amount)}</td>
                            <td className="px-5 py-3 text-xs text-slate-500">{r.paymentMethod || "—"}</td>
                            <td className="px-5 py-3"><span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${r.kind === "revenue" ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>{r.kind === "revenue" ? t("Cobro") : r.kind || "—"}</span></td>
                          </tr>
                        ))}
                      </TableShell>
                    </>
                  )}
                </div>
              )}

              {/* ══ CONFIGURACIÓN ═══════════════════════════════════════════════════ */}
              {tab === "config" && (
                <div className="space-y-4 max-w-2xl">
                  <OdooSection title={t("Conexión con Quipu")} subtitle={t("Gestiona las credenciales API para sincronizar facturas, contactos y cuentas bancarias.")}>
                    {quipuStatus.needsOrganizacion && (
                      <div className="mb-3 flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
                        <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-sm text-amber-900">{t("Ahora cada organización tiene su propia facturación y Quipu pertenece a la organización en la que se conecta. Si esta es la organización de tu Quipu, pulsa")}{" "}<b>{t("Conectar")}</b>{" "}{t("(no hace falta volver a escribir App ID ni App Secret, solo el owner_slug).")}</p>
                      </div>
                    )}
                    {quipuStatus.connectedInOtherOrg ? (
                      <div className="flex items-start gap-3 rounded-xl bg-amber-50 border border-amber-200 px-4 py-3">
                        <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                        <p className="text-sm text-amber-900">{t("Tu Quipu está conectado en la organización")}{" "}<b>{quipuStatus.connectedInOtherOrg}</b>{t(". Cada organización tiene su propia facturación: cámbiate a ella para usarlo, o desconéctalo allí si quieres conectarlo en esta.")}</p>
                      </div>
                    ) : quipuStatus.connected ? (
                      <div className="space-y-4">
                        <div className="flex items-center gap-3 rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3">
                          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
                          <div>
                            <p className="text-sm font-semibold text-emerald-800">{t("Quipu conectado")}</p>
                            <p className="text-xs text-emerald-700 mt-0.5">
                              {quipuStatus.lastSyncAt ? t("Última sincronización: {v}", { v: fmtDateTime(quipuStatus.lastSyncAt) }) : t("Sin sincronizar aún")}
                            </p>
                          </div>
                        </div>
                        {quipuStatus.syncSummary && (
                          <div className="grid grid-cols-3 gap-3">
                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center">
                              <p className="text-2xl font-bold text-slate-900">{quipuStatus.syncSummary.contacts || 0}</p>
                              <p className="text-xs text-slate-500 mt-0.5">{t("Contactos")}</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center">
                              <p className="text-2xl font-bold text-slate-900">{quipuStatus.syncSummary.invoices || 0}</p>
                              <p className="text-xs text-slate-500 mt-0.5">{t("Facturas Quipu")}</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-center">
                              <p className="text-2xl font-bold text-slate-900">{quipuStatus.syncSummary.numberingSeries || 0}</p>
                              <p className="text-xs text-slate-500 mt-0.5">{t("Series")}</p>
                            </div>
                          </div>
                        )}
                        <div className="flex gap-3">
                          <button onClick={syncQuipu} disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                            <RefreshCw size={14} className={saving ? "animate-spin" : ""} />{" "}{t("Sincronizar ahora")}</button>
                          <button onClick={() => setShowQuipuModal(true)} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                            <Settings size={14} />{" "}{t("Editar credenciales")}</button>
                          <button onClick={disconnectQuipu} disabled={saving} className="peligro inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-60">
                            <Trash2 size={14} />{" "}{t("Desconectar")}</button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <p className="text-sm text-slate-500">{t("Conecta con Quipu para sincronizar tu contabilidad automáticamente.")}</p>
                        <button onClick={() => setShowQuipuModal(true)} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-red-800">
                          <ExternalLink size={14} />{" "}{t("Conectar Quipu")}</button>
                      </div>
                    )}
                  </OdooSection>
                </div>
              )}

              {tab === "analitica" && ( /* panel antiguo de la vista general: en Analítica mientras se reestructura */
                <>
                  {/* ── Filtros de periodo ── */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {/* Año */}
                      <div className="relative" ref={yearMenuRef}>
                        <button
                          onClick={() => { setShowYearMenu(v => !v); setShowPeriodMenu(false); }}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold transition-all ${showYearMenu ? "border-slate-300 bg-slate-100 text-slate-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}
                        >
                          {filterYear}
                          <ChevronDown size={13} className={`transition-transform ${showYearMenu ? "rotate-180" : ""}`} />
                        </button>
                        {showYearMenu && (
                          <div className="absolute left-0 top-full z-30 mt-1.5 w-28 overflow-hidden overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl" style={{ maxHeight: 220 }}>
                            {availableYears.map(year => (
                              <button
                                key={year}
                                onClick={() => { setFilterYear(year); setShowYearMenu(false); }}
                                className={`flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm transition-colors ${filterYear === year ? "font-bold text-teal-700" : "text-slate-600 hover:bg-slate-50"}`}
                              >
                                {filterYear === year && <span className="shrink-0 text-teal-600">✓</span>}
                                {year}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Periodo */}
                      <div className="relative" ref={periodMenuRef}>
                        <button
                          onClick={() => { setShowPeriodMenu(v => !v); setShowYearMenu(false); }}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold transition-all ${showPeriodMenu ? "border-slate-300 bg-slate-100 text-slate-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"}`}
                        >
                          {PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? t("Todo el año")}
                          <ChevronDown size={13} className={`transition-transform ${showPeriodMenu ? "rotate-180" : ""}`} />
                        </button>
                        {showPeriodMenu && (
                          <div className="absolute left-0 top-full z-30 mt-1.5 w-44 overflow-y-auto rounded-2xl border border-slate-200 bg-white py-1 shadow-xl" style={{ maxHeight: 280 }}>
                            {PERIOD_OPTIONS.map((opt, idx) => {
                              const isSelected = filterPeriod === opt.value;
                              const prevGroup = idx > 0 ? PERIOD_OPTIONS[idx - 1].group : undefined;
                              const showDivider = idx > 0 && opt.group !== prevGroup;
                              return (
                                <React.Fragment key={opt.value}>
                                  {showDivider && <div className="my-1 border-t border-slate-100" />}
                                  <button
                                    onClick={() => { setFilterPeriod(opt.value); setShowPeriodMenu(false); }}
                                    className={`flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm transition-colors ${
                                      isSelected
                                        ? "font-bold text-teal-700"
                                        : opt.group === "quarter"
                                          ? "text-teal-600 hover:bg-teal-50"
                                          : "text-slate-600 hover:bg-slate-50"
                                    }`}
                                  >
                                    {isSelected ? <span className="shrink-0 text-teal-600">✓</span> : <span className="w-3.5 shrink-0" />}
                                    {opt.label}
                                  </button>
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-500">
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{t("Tickets pendientes:")}{" "}{ticketsPendientes}</span>
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{t("Margen bruto:")}{" "}{fmtEur(margenBruto)}</span>
                      <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">{t("Presupuestado:")}{" "}{fmtEur(totalPresupuestado)}</span>
                    </div>
                  </div>

                  {/* ── Resumen financiero (layout exacto Quipu) ── */}
                  {(() => {
                    const ivaRep  = totalFacturado - totalFacturado / 1.21;
                    const ivaSop  = gastosMensuales - gastosMensuales / 1.21;
                    const ivaLiq  = ivaRep - ivaSop;
                    const irpfRet = 0; // IRPF retenido (no calculable sin líneas de factura)
                    const irpfDed = 0;
                    const irpfLiq = irpfRet - irpfDed;
                    return (
                      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
                          <p className="text-sm font-bold text-slate-700">{t("Resumen financiero")}</p>
                        </div>
                        {/* Fila 1: Ingresos | Gastos */}
                        <div className="grid grid-cols-2 border-b border-slate-100">
                          <div className="px-6 py-4 border-r border-slate-100">
                            <p className="text-xs text-slate-500 font-medium">{t("Ingresos")}</p>
                            <p className="mt-1 text-2xl font-bold text-emerald-600">{fmtEur(totalFacturado)}</p>
                          </div>
                          <div className="px-6 py-4">
                            <p className="text-xs text-slate-500 font-medium">{t("Gastos")}</p>
                            <p className="mt-1 text-2xl font-bold text-red-500">{fmtEur(gastosMensuales)}</p>
                          </div>
                        </div>
                        {/* Fila 2: IVA+IRPF desglosados */}
                        <div className="grid grid-cols-4 border-b border-slate-100 text-xs">
                          <div className="px-5 py-3 border-r border-slate-100">
                            <p className="text-slate-400 font-medium">{t("IVA")}</p>
                            <p className="mt-0.5 font-semibold text-slate-700">{fmtEur(ivaRep)}</p>
                          </div>
                          <div className="px-5 py-3 border-r border-slate-100">
                            <p className="text-slate-400 font-medium">{t("IRPF")}</p>
                            <p className="mt-0.5 font-semibold text-slate-700">{fmtEur(irpfRet)}</p>
                          </div>
                          <div className="px-5 py-3 border-r border-slate-100">
                            <p className="text-slate-400 font-medium">{t("IVA")}</p>
                            <p className="mt-0.5 font-semibold text-slate-700">{fmtEur(ivaSop)}</p>
                          </div>
                          <div className="px-5 py-3">
                            <p className="text-slate-400 font-medium">{t("IRPF")}</p>
                            <p className="mt-0.5 font-semibold text-slate-700">{fmtEur(irpfDed)}</p>
                          </div>
                        </div>
                        {/* Fila 3: IVA a liquidar | IRPF a liquidar */}
                        <div className="grid grid-cols-2 bg-slate-50/60 text-xs">
                          <div className="px-5 py-3 border-r border-slate-100">
                            <p className="text-slate-400 font-medium">{t("IVA a liquidar")}</p>
                            <p className={`mt-0.5 font-bold ${ivaLiq >= 0 ? "text-slate-700" : "text-red-600"}`}>{fmtEur(ivaLiq)}</p>
                          </div>
                          <div className="px-5 py-3">
                            <p className="text-slate-400 font-medium">{t("IRPF a liquidar")}</p>
                            <p className={`mt-0.5 font-bold ${irpfLiq >= 0 ? "text-slate-700" : "text-red-600"}`}>{fmtEur(irpfLiq)}</p>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  {/* ── Ingresos y Gastos (gráfico barras tipo Quipu) ── */}
                  <OdooSection
                    title={t("Ingresos y Gastos")}
                    action={
                      <div className="flex items-center gap-2">
                        <div className="flex items-center rounded-lg border border-slate-200 bg-white p-0.5">
                          {([['bar', BarChart2], ['line', LineChart], ['pie', PieChart]] as const).map(([type, Icon]) => (
                            <button
                              key={type}
                              onClick={() => setChartType(type)}
                              className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors ${chartType === type ? 'bg-slate-100 text-slate-800' : 'text-slate-400 hover:text-slate-600'}`}
                            >
                              <Icon size={12} />
                            </button>
                          ))}
                        </div>
                        <div className="relative" ref={yearMenuRef}>
                          <button onClick={() => setShowYearMenu(v => !v)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                            {filterYear} <ChevronDown size={11} />
                          </button>
                          {showYearMenu && (
                            <div className="absolute left-0 top-full z-30 mt-1 w-24 rounded-xl border border-slate-200 bg-white py-1 shadow-xl">
                              {availableYears.map(y => (
                                <button key={y} onClick={() => { setFilterYear(y); setShowYearMenu(false); }} className={`flex w-full items-center gap-1.5 px-3 py-2 text-xs transition-colors ${filterYear === y ? "font-bold text-emerald-700" : "text-slate-600 hover:bg-slate-50"}`}>
                                  {filterYear === y && "✓"} {y}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="relative" ref={periodMenuRef}>
                          <button onClick={() => setShowPeriodMenu(v => !v)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                            {PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? t("Todo el año")} <ChevronDown size={11} />
                          </button>
                          {showPeriodMenu && (
                            <div className="absolute right-0 top-full z-30 mt-1 w-40 rounded-xl border border-slate-200 bg-white py-1 shadow-xl max-h-60 overflow-y-auto">
                              {PERIOD_OPTIONS.map(opt => (
                                <button key={opt.value} onClick={() => { setFilterPeriod(opt.value); setShowPeriodMenu(false); }} className={`flex w-full items-center gap-1.5 px-3 py-2 text-xs transition-colors ${filterPeriod === opt.value ? "font-bold text-emerald-700" : "text-slate-600 hover:bg-slate-50"}`}>
                                  {filterPeriod === opt.value && "✓"} {opt.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    }
                  >
                    <MonthlyBarChart
                      facturas={filteredFacturas}
                      gastos={filteredGastos}
                      year={filterYear}
                      chartType={chartType}
                    />
                  </OdooSection>

                  {/* ── Análisis de ingresos por cliente (tipo Quipu) ── */}
                  <OdooSection
                    title={t("Análisis de ingresos")}
                    action={<span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600">{t("Clientes")}</span>}
                  >
                    <ClientIncomeChart facturas={filteredFacturas} />
                  </OdooSection>

                  {/* ── Cuentas bancarias en dashboard (Quipu style) ── */}
                  {quipuStatus.connected && (
                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                      <div className="flex items-center justify-between px-5 py-3 border-b border-slate-100 bg-slate-50">
                        <p className="text-sm font-bold text-slate-700">{t("Cuentas bancarias")}</p>
                        <button onClick={loadQuipuBankAccounts} disabled={loadingQuipu} className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600 transition-colors">
                          <RefreshCw size={11} className={loadingQuipu ? "animate-spin" : ""} />
                        </button>
                      </div>
                      {loadingQuipu && quipuBankAccounts.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 py-8">
                          <Spinner size="sm" muted label={t("Cargando cuentas...")} />
                        </div>
                      ) : quipuBankAccounts.length === 0 ? (
                        <div className="px-5 py-6 text-sm text-slate-400 text-center">{t("Sin cuentas bancarias. Sincroniza Quipu primero.")}</div>
                      ) : (
                        <div className="flex gap-0 divide-x divide-slate-100">
                          {/* Lista de cuentas */}
                          <div className="flex-shrink-0 w-64">
                            {/* Fila "Todos" */}
                            <button
                              onClick={() => setSelectedBankAccountId(null)}
                              className={`w-full flex items-center justify-between px-4 py-3 text-sm font-bold transition-colors ${!selectedBankAccountId ? "bg-emerald-600 text-white" : "text-slate-700 hover:bg-slate-50"}`}
                            >
                              <span>{t("Todos")}</span>
                              <span>{fmtEur(quipuBankAccounts.reduce((s, a) => s + a.balance, 0))}</span>
                            </button>
                            {quipuBankAccounts.map(acc => (
                              <button
                                key={acc.id}
                                onClick={() => setSelectedBankAccountId(acc.id)}
                                className={`w-full flex items-center justify-between px-4 py-2.5 text-xs transition-colors border-t border-slate-100 ${selectedBankAccountId === acc.id ? "bg-slate-100 font-semibold text-slate-900" : "text-slate-600 hover:bg-slate-50"}`}
                              >
                                <span className="truncate mr-2 uppercase font-semibold text-[11px]">{acc.name}</span>
                                <span className="font-bold shrink-0">{fmtEur(acc.balance)}</span>
                              </button>
                            ))}
                          </div>
                          {/* Gráfico de línea */}
                          <div className="flex-1 px-4 py-3 min-h-[140px]">
                            <BankBalanceChart
                              transactions={quipuTransactions}
                              currentBalance={
                                selectedBankAccountId
                                  ? (quipuBankAccounts.find(a => a.id === selectedBankAccountId)?.balance ?? 0)
                                  : quipuBankAccounts.reduce((s, a) => s + a.balance, 0)
                              }
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── Vencimiento (aging) ── */}
                  <OdooSection title={t("Vencimiento")} subtitle={t("Análisis de cobros y pagos por antigüedad.")}>
                    {(() => {
                      const now = new Date(); now.setHours(0,0,0,0);
                      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
                      const endOfNext  = new Date(now.getFullYear(), now.getMonth() + 2, 0);
                      const buckets = [
                        { label: "Atrasado",      test: (d: Date) => d < now },
                        { label: "Este mes",      test: (d: Date) => d >= now && d <= endOfMonth },
                        { label: "Próximo mes",   test: (d: Date) => d > endOfMonth && d <= endOfNext },
                        { label: "Más adelante",  test: (d: Date) => d > endOfNext },
                      ];
                      const rows = buckets.map(b => {
                        const cobrar = filteredCobrosPendientes.filter(f => { const d = f.vencimiento ? new Date(f.vencimiento) : new Date(0); return b.test(d); }).reduce((s, f) => s + f.pendiente, 0);
                        const pagar  = filteredGastos.filter(g => g.estado === "pendiente" && (() => { const d = g.fecha ? new Date(g.fecha) : new Date(0); return b.test(d); })()).reduce((s, g) => s + g.total, 0);
                        return { label: b.label, cobrar, pagar, resultado: cobrar - pagar };
                      });
                      const totCobrar = rows.reduce((s, r) => s + r.cobrar, 0);
                      const totPagar  = rows.reduce((s, r) => s + r.pagar,  0);
                      return (
                        <div className="overflow-x-auto">
                          <table className="min-w-full text-left text-sm">
                            <thead><tr className="border-b border-slate-100">
                              <th className="pb-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 pr-8">{t("Periodo")}</th>
                              <th className="pb-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 text-right pr-8">{t("A cobrar")}</th>
                              <th className="pb-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 text-right pr-8">{t("A pagar")}</th>
                              <th className="pb-3 text-[10px] font-bold uppercase tracking-widest text-slate-400 text-right">{t("Resultado")}</th>
                            </tr></thead>
                            <tbody className="divide-y divide-slate-50">
                              {rows.map(r => (
                                <tr key={r.label}>
                                  <td className="py-2.5 pr-8 font-medium text-slate-700">{r.label}</td>
                                  <td className={`py-2.5 pr-8 text-right font-semibold ${r.cobrar > 0 ? "text-emerald-600" : "text-slate-300"}`}>{fmtEur(r.cobrar)}</td>
                                  <td className={`py-2.5 pr-8 text-right font-semibold ${r.pagar  > 0 ? "text-red-500"     : "text-slate-300"}`}>{fmtEur(r.pagar)}</td>
                                  <td className={`py-2.5 text-right font-bold ${r.resultado >= 0 ? "text-slate-800" : "text-red-600"}`}>{fmtEur(r.resultado)}</td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot><tr className="border-t-2 border-slate-200">
                              <td className="pt-2.5 pr-8 text-[11px] font-bold uppercase tracking-widest text-slate-500">{t("Total")}</td>
                              <td className="pt-2.5 pr-8 text-right font-bold text-emerald-600">{fmtEur(totCobrar)}</td>
                              <td className="pt-2.5 pr-8 text-right font-bold text-red-500">{fmtEur(totPagar)}</td>
                              <td className={`pt-2.5 text-right font-bold ${totCobrar - totPagar >= 0 ? "text-slate-900" : "text-red-600"}`}>{fmtEur(totCobrar - totPagar)}</td>
                            </tr></tfoot>
                          </table>
                        </div>
                      );
                    })()}
                  </OdooSection>

                  {/* ── KPIs rápidos ── */}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <KpiCard label={t("Cobros pendientes")} value={fmtEur(totalPendiente)} sub={`${filterYear} · ${t(PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? "")}`} color="amber" icon={Banknote} />
                    <KpiCard label={t("Facturas vencidas")} value={String(facturasVencidas)} sub={`${filterYear} · ${t(PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? "")}`} color="red" icon={AlertCircle} />
                    <KpiCard label={t("Presupuestos pendientes de respuesta")} value={String(presupuestosPendientes)} sub={`${filterYear} · ${t(PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? "")}`} color="blue" icon={FileSpreadsheet} />
                    <KpiCard label={t("Presupuestos aprobados sin facturar")} value={String(presupuestosAprobados)} sub={`${filterYear} · ${t(PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? "")}`} color="violet" icon={CheckCircle2} />
                    <KpiCard label={t("Pagos pendientes")} value={fmtEur(pagosPendientes)} sub={`${filterYear} · ${t(PERIOD_OPTIONS.find(o => o.value === filterPeriod)?.label ?? "")}`} color="slate" icon={Clock} />
                    <KpiCard label={t("Gastos del periodo")} value={fmtEur(gastosMensuales)} sub="Control de costes" color="green" icon={TrendingDown} />
                  </div>

                  <TableShell
                    title={t("Cobros pendientes de facturas")}
                    count={`${filteredCobrosPendientes.length} registros`}
                    headers={["Número", "Cliente", "Expediente", "Vencimiento", "Pendiente", "Estado", ""]}
                    headerAction={
                      filteredCobrosPendientes.length > pendingInvoicesPreviewCount ? (
                        <button
                          onClick={() => setShowAllPendingInvoices((current) => !current)}
                          className="min-w-[9.5rem] rounded-xl border border-slate-200 bg-white px-4 py-2 text-center text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
                        >
                          {showAllPendingInvoices ? t("Ver menos") : t("Ver todos ({length})", { length: filteredCobrosPendientes.length })}
                        </button>
                      ) : null
                    }
                  >
                    {visibleCobrosPendientes.map((row) => (
                      <tr key={row.id} className="transition-colors hover:bg-slate-50/60">
                        <td className="px-5 py-3 text-sm font-semibold text-slate-800">{row.num}</td>
                        <td className="px-5 py-3 text-sm text-slate-600">
                          <ClientRecordLink clientId={row.clientId} label={row.contacto} />
                        </td>
                        <td className="px-5 py-3 text-sm text-slate-500">{row.expedienteRef || t("Sin expediente")}</td>
                        <td className="px-5 py-3 text-sm text-slate-500">{fmtDate(row.vencimiento)}</td>
                        <td className="px-5 py-3 text-sm font-bold text-slate-900">{fmtEur(row.pendiente)}</td>
                        <td className="px-5 py-3"><EstadoBadge estado={row.estado} /></td>
                        <td className="px-5 py-3">
                          <div className="flex justify-end gap-2">
                            <ActionIconButton title={t("Editar factura")} onClick={() => {
                              const factura = facturas.find((item) => item.id === row.id);
                              if (factura) openEditor("factura", factura);
                            }}>
                              <Pencil size={14} />
                            </ActionIconButton>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </TableShell>
                </>
              )}

              {tab === "analitica" && (() => {
                const beneficioNeto = totalFacturado - gastosMensuales;
                const margenPct = totalFacturado > 0 ? (beneficioNeto / totalFacturado) * 100 : 0;
                const cobradoTotal = filteredFacturas.filter((f) => f.estado === "cobrada").reduce((s, f) => s + f.total, 0);
                const vencidasFacturas = filteredFacturas.filter((f) => f.estado === "vencida");
                const vencidoTotal = vencidasFacturas.reduce((s, f) => s + f.total, 0);
                const pendienteTotal = totalFacturado - cobradoTotal;
                const pendienteEnPlazoTotal = pendienteTotal - vencidoTotal;
                const pctCobrado = totalFacturado > 0 ? (cobradoTotal / totalFacturado) * 100 : 0;
                const pctPendiente = totalFacturado > 0 ? (pendienteEnPlazoTotal / totalFacturado) * 100 : 0;
                const pctVencido = totalFacturado > 0 ? (vencidoTotal / totalFacturado) * 100 : 0;

                const AREA_LABELS: Record<string, string> = { procesal: "Procesal", mercantil: "Mercantil", laboral: "Laboral", familia: "Familia", penal: "Penal", fiscal: "Fiscal" };
                const AREA_COLORS: Record<string, string> = { procesal: "#ef4444", mercantil: "#3b82f6", laboral: "#10b981", familia: "#f59e0b", penal: "#8b5cf6", fiscal: "#14b8a6" };
                const porArea = (() => {
                  const map = new Map<string, number>();
                  for (const f of filteredFacturas) map.set(f.area, (map.get(f.area) || 0) + f.total);
                  return [...map.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
                })();

                return (
                  <div className="flex flex-col gap-6">
                    {/* KPIs superiores */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <AnaliticaKpiCard icon={TrendingUp} iconBg="bg-emerald-100" iconColor="text-emerald-600"
                        label={t("Ingresos Totales")} value={fmtEur(totalFacturado)}
                        footer={<span className="text-[10px] text-slate-400">{t("Año")}{" "}{filterYear}</span>} />
                      <AnaliticaKpiCard icon={TrendingDown} iconBg="bg-rose-100" iconColor="text-rose-600"
                        label={t("Gastos Totales")} value={fmtEur(gastosMensuales)}
                        footer={<span className="text-[10px] text-slate-400">{t("Año")}{" "}{filterYear}</span>} />
                      <AnaliticaKpiCard icon={Scale} iconBg="bg-indigo-100" iconColor="text-indigo-600"
                        label={t("Beneficio Neto")} value={fmtEur(beneficioNeto)}
                        footer={
                          <div className="flex w-full items-center gap-2">
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, margenPct))}%` }} />
                            </div>
                            <span className="whitespace-nowrap text-[10px] font-bold text-indigo-600">{t("Margen")}{" "}{margenPct.toFixed(0)}%</span>
                          </div>
                        } />
                      <AnaliticaKpiCard icon={AlertTriangle} iconBg="bg-amber-100" iconColor="text-amber-600"
                        label={t("Pendiente de Cobro")} value={fmtEur(pendienteTotal)}
                        footer={
                          <span className="rounded border border-amber-200/50 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            {vencidasFacturas.length} {vencidasFacturas.length === 1 ? t("factura vencida") : t("facturas vencidas")}
                          </span>
                        } />
                    </div>

                    {/* Evolución mensual + Ingresos por área */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                      <div className="lg:col-span-2">
                        <OdooSection title={t("Evolución de Ingresos y Gastos")} subtitle={t("Año {filterYear}", { filterYear: filterYear })}>
                          <MonthlyBarChart facturas={filteredFacturas} gastos={filteredGastos} year={filterYear} chartType="bar" />
                        </OdooSection>
                      </div>
                      <OdooSection title={t("Ingresos por Área")}>
                        {porArea.length === 0 ? (
                          <p className="py-10 text-center text-sm text-slate-400">{t("Sin datos para el periodo seleccionado.")}</p>
                        ) : (
                          <div className="flex flex-col items-center gap-4">
                            <AreaDonutChart data={porArea} colors={AREA_COLORS} />
                            <div className="flex w-full flex-col gap-1.5">
                              {porArea.map(([area, val]) => (
                                <div key={area} className="flex items-center gap-2 text-xs">
                                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: AREA_COLORS[area] || "#94a3b8" }} />
                                  <span className="flex-1 truncate text-slate-600">{AREA_LABELS[area] || area}</span>
                                  <span className="font-bold text-slate-800">{fmtEur(val)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </OdooSection>
                    </div>

                    {/* Top clientes + Estado de facturación */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                      <OdooSection title={t("Top Clientes por Facturación")}>
                        <ClientIncomeChart facturas={filteredFacturas} />
                      </OdooSection>
                      <OdooSection title={t("Estado de Facturación")}>
                        <div className="flex flex-col gap-5 py-2">
                          <EstadoBar color="bg-emerald-500" label={t("Facturas Cobradas")} value={cobradoTotal} pct={pctCobrado} />
                          <EstadoBar color="bg-blue-500" label={t("Pendientes (en plazo)")} value={pendienteEnPlazoTotal} pct={pctPendiente} />
                          <EstadoBar color="bg-rose-500" label={t("Vencidas (impagadas)")} value={vencidoTotal} pct={pctVencido} />
                        </div>
                      </OdooSection>
                    </div>

                    {/* Datos de Quipu (en vivo, complementarios al ERP) */}
                    {(() => {
                      const quipuBalanceTotal = quipuBankAccounts.reduce((s, a) => s + (a.balance || 0), 0);
                      const quipuCobrosAnio = quipuReceipts.filter((r) => r.settlementDate?.startsWith(String(filterYear)));
                      const quipuCobrosTotal = quipuCobrosAnio.reduce((s, r) => s + (r.amount || 0), 0);
                      return (
                        <OdooSection
                          title={t("Datos de Quipu")}
                          subtitle={t("Saldo bancario y cobros reales desde Quipu, en tiempo real (no incluidos en los KPIs del ERP de arriba).")}
                          action={
                            quipuStatus.connected ? (
                              <button onClick={() => { loadQuipuBankAccounts(); loadQuipuReceipts(); }} disabled={loadingQuipu} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                                <RefreshCw size={12} className={loadingQuipu ? "animate-spin" : ""} />{" "}{t("Actualizar")}</button>
                            ) : undefined
                          }
                        >
                          {!quipuStatus.connected ? (
                            <div className="flex flex-col items-center gap-3 py-6 text-center">
                              <p className="text-sm text-slate-400">{t("Conecta Quipu para ver aquí el saldo bancario y los cobros reales.")}</p>
                              <button onClick={() => { setTab("config"); }} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-xs font-bold text-white hover:bg-red-800">
                                <ExternalLink size={13} />{" "}{t("Ir a Configuración")}</button>
                            </div>
                          ) : (
                            <div className="flex flex-col gap-5">
                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <AnaliticaKpiCard icon={Landmark} iconBg="bg-teal-100" iconColor="text-teal-600"
                                  label={t("Saldo en cuentas bancarias")} value={fmtEur(quipuBalanceTotal)}
                                  footer={<span className="text-[10px] text-slate-400">{quipuBankAccounts.length} {quipuBankAccounts.length === 1 ? t("cuenta sincronizada") : t("cuentas sincronizadas")}</span>} />
                                <AnaliticaKpiCard icon={Banknote} iconBg="bg-emerald-100" iconColor="text-emerald-600"
                                  label={t("Cobros registrados en Quipu")} value={fmtEur(quipuCobrosTotal)}
                                  footer={<span className="text-[10px] text-slate-400">{quipuCobrosAnio.length}{" "}{t("cobros · Año")}{" "}{filterYear}</span>} />
                              </div>
                              {quipuBankAccounts.length > 0 && (
                                <div className="flex flex-col gap-1.5">
                                  {quipuBankAccounts.map((a) => (
                                    <div key={a.id} className="flex items-center gap-2 text-xs">
                                      <Building2 size={13} className="shrink-0 text-slate-400" />
                                      <span className="flex-1 truncate text-slate-600">{a.name}{a.bankName ? ` · ${a.bankName}` : ""}</span>
                                      <span className="font-bold text-slate-800">{fmtEur(a.balance)}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </OdooSection>
                      );
                    })()}
                  </div>
                );
              })()}

              {tab === ("facturas_antigua" as TabKey) && ( /* lista antigua: sustituida por FacturasLista (21/12/2026) */
                <TableShell title={t("Facturas de cliente")} count={`${filteredFacturas.length} facturas`} headers={["Número", "Cliente", "Expediente", "Área", "Serie", "Vencimiento", "Total", "Estado", ""]}
                  mobileCards={filteredFacturas.map((row) => (
                    <FinanceRecordCard
                      key={row.id}
                      num={row.num}
                      title={row.contacto}
                      subtitle={row.expedienteRef || t("Sin expediente")}
                      meta={`${AREA_LABELS[row.area]} · Vence ${fmtDate(row.vencimiento)}`}
                      amount={fmtEur(row.total)}
                      estado={row.estado}
                      actions={
                        <>
                          <ActionIconButton title={t("Editar factura")} onClick={() => openEditor("factura", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar factura")} tone="red" onClick={() => removeRecord("factura", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </>
                      }
                    />
                  ))}
                >
                  {filteredFacturas.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{row.num}</td>
                      <td className="px-5 py-3 text-sm text-slate-600">
                        <ClientRecordLink clientId={row.clientId} label={row.contacto} />
                        <div className="text-xs text-slate-400">{row.responsable}</div>
                      </td>
                      <td className="px-5 py-3 text-sm text-slate-500">{row.expedienteRef || t("Sin expediente")}</td>
                      <td className="px-5 py-3 text-sm text-slate-500">{AREA_LABELS[row.area]}</td>
                      <td className="px-5 py-3"><span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{row.serie}</span></td>
                      <td className="px-5 py-3 text-sm text-slate-500">{fmtDate(row.vencimiento)}</td>
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{fmtEur(row.total)}</td>
                      <td className="px-5 py-3"><EstadoBadge estado={row.estado} /></td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          {quipuStatus.connected && !row.quipuId && (
                            <ActionIconButton title={t("Enviar a Quipu")} onClick={() => pushToQuipu(row.id)}>
                              {pushingToQuipuId === row.id
                                ? <Loader2 size={13} className="animate-spin" />
                                : <Upload size={13} />}
                            </ActionIconButton>
                          )}
                          {row.quipuId && (
                            <>
                              <span title={t("Ya en Quipu")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-200 text-emerald-500">
                                <CheckCircle2 size={13} />
                              </span>
                              <ActionIconButton title={t("Abrir PDF de Quipu")} onClick={() => openQuipuInvoicePdf(row)}>
                                {openingQuipuPdfId === row.id
                                  ? <Loader2 size={13} className="animate-spin" />
                                  : <ExternalLink size={13} />}
                              </ActionIconButton>
                            </>
                          )}
                          <ActionIconButton title={t("Editar factura")} onClick={() => openEditor("factura", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar factura")} tone="red" onClick={() => removeRecord("factura", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </TableShell>
              )}

              {tab === "gastos" && gastos.some((g) => g.reciboEstado && g.reciboEstado !== "recibido") && (
                <div className="mb-4 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <span>{t("Hay")}{" "}<strong>{gastos.filter((g) => g.reciboEstado && g.reciboEstado !== "recibido").length}</strong>{" "}{t("pago(s) en efectivo a procuradores sin recibo. Pídelo con el sobre o imprime uno para que lo firme, y márcalo con el ✓ cuando lo tengáis.")}</span>
                </div>
              )}

              {tab === "gastos" && (
                <TableShell title={t("Gastos del despacho")} count={`${filteredGastos.length} gastos`} headers={["Número", "Proveedor", "Categoría", "Área", "Responsable", "Fecha", "Total", "Estado", ""]}
                  mobileCards={filteredGastos.map((row) => (
                    <FinanceRecordCard
                      key={row.id}
                      num={row.num}
                      title={row.proveedor}
                      subtitle={row.reciboEstado ? ({ pendiente: "Recibo pendiente", solicitado: "Recibo solicitado", recibido: "Recibo recibido" } as const)[row.reciboEstado] : row.deducible ? t("Deducible") : t("No deducible")}
                      meta={`${row.cat} · ${AREA_LABELS[row.area]} · ${fmtDate(row.fecha)}`}
                      amount={fmtEur(row.total)}
                      estado={row.estado}
                      actions={
                        <>
                          <ReciboAcciones pago={row} despacho={organizacion?.nombre || "el despacho"} onActualizado={(fila) => setGastos((current) => current.map((g) => (g.id === fila.id ? { ...g, reciboEstado: (fila.recibo_estado || null) as ReciboEstado } : g)))} />
                          <ActionIconButton title={t("Editar gasto")} onClick={() => openEditor("gasto", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar gasto")} tone="red" onClick={() => removeRecord("gasto", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </>
                      }
                    />
                  ))}
                >
                  {filteredGastos.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{row.num}</td>
                      <td className="px-5 py-3 text-sm text-slate-600">
                        <div className="font-medium text-slate-700">{row.proveedor}</div>
                        <div className="text-xs text-slate-400">
                          {row.procuradorId ? t("Pago a procurador") : row.deducible ? t("Deducible") : t("No deducible")}
                          {row.formaPago ? ` · ${PAYMENT_LABELS[row.formaPago as PaymentMethod] || row.formaPago}` : ""}
                          {row.expedienteRef ? ` · ${row.expedienteRef}` : ""}
                        </div>
                        {row.reciboEstado && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <ReciboBadge estado={row.reciboEstado} />
                            <ReciboAcciones compacto pago={row} despacho={organizacion?.nombre || "el despacho"} onActualizado={(fila) => setGastos((current) => current.map((g) => (g.id === fila.id ? { ...g, reciboEstado: (fila.recibo_estado || null) as ReciboEstado } : g)))} />
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3"><span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{row.cat}</span></td>
                      <td className="px-5 py-3 text-sm text-slate-500">{AREA_LABELS[row.area]}</td>
                      <td className="px-5 py-3 text-sm text-slate-500">{row.responsable}</td>
                      <td className="px-5 py-3 text-sm text-slate-500">{fmtDate(row.fecha)}</td>
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{fmtEur(row.total)}</td>
                      <td className="px-5 py-3"><EstadoBadge estado={row.estado} /></td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          <ActionIconButton title={t("Editar gasto")} onClick={() => openEditor("gasto", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar gasto")} tone="red" onClick={() => removeRecord("gasto", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </TableShell>
              )}

              {tab === "presupuestos" && (
                <TableShell title={t("Presupuestos y ofertas")} count={`${filteredPresupuestos.length} presupuestos`} headers={["Número", "Cliente", "Expediente", "Área", "Fecha", "Total", "Estado", ""]}
                  mobileCards={filteredPresupuestos.map((row) => (
                    <FinanceRecordCard
                      key={row.id}
                      num={row.num}
                      title={row.contacto}
                      subtitle={row.expedienteRef || t("Sin expediente")}
                      meta={`${AREA_LABELS[row.area]} · ${fmtDate(row.fecha)}`}
                      amount={fmtEur(row.total)}
                      estado={row.estado}
                      actions={
                        <>
                          <ActionIconButton title={t("Editar presupuesto")} onClick={() => openEditor("presupuesto", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar presupuesto")} tone="red" onClick={() => removeRecord("presupuesto", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </>
                      }
                    />
                  ))}
                >
                  {filteredPresupuestos.map((row) => (
                    <tr key={row.id} className="transition-colors hover:bg-slate-50/60">
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{row.num}</td>
                      <td className="px-5 py-3 text-sm text-slate-600">
                        <ClientRecordLink clientId={row.clientId} label={row.contacto} />
                        <div className="text-xs text-slate-400">{row.responsable}</div>
                      </td>
                      <td className="px-5 py-3 text-sm text-slate-500">{row.expedienteRef || t("Sin expediente")}</td>
                      <td className="px-5 py-3 text-sm text-slate-500">{AREA_LABELS[row.area]}</td>
                      <td className="px-5 py-3 text-sm text-slate-500">{fmtDate(row.fecha)}</td>
                      <td className="px-5 py-3 text-sm font-semibold text-slate-800">{fmtEur(row.total)}</td>
                      <td className="px-5 py-3"><EstadoBadge estado={row.estado} /></td>
                      <td className="px-5 py-3">
                        <div className="flex justify-end gap-2">
                          <ActionIconButton title={t("Editar presupuesto")} onClick={() => openEditor("presupuesto", row)}>
                            <Pencil size={14} />
                          </ActionIconButton>
                          <ActionIconButton title={t("Borrar presupuesto")} tone="red" onClick={() => removeRecord("presupuesto", row.id)}>
                            <Trash2 size={14} />
                          </ActionIconButton>
                        </div>
                      </td>
                    </tr>
                  ))}
                </TableShell>
              )}
            </div>
          </div>
          )}

          {loading && (
            <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">
              <RefreshCw size={16} className="animate-spin" />{t("Cargando datos reales de facturación...")}</div>
          )}
        </div>
      </div>

      {editorType && (
        <StructuredBillingEditorModal
          type={editorType}
          initialValues={editorRecord ?? undefined}
          clients={clientes}
          expedientes={expedientes}
          procuradores={procuradores}
          onClose={closeEditor}
          onSave={saveRecord}
        />
      )}

      {showQuipuModal && (
        <QuipuConnectModal
          onClose={() => setShowQuipuModal(false)}
          onSave={saveQuipuCredentials}
          initialBaseUrl={quipuStatus.baseUrl}
          initialOwnerSlug={quipuStatus.ownerSlug}
          alreadyConnected={quipuStatus.connected}
        />
      )}

      {/* ── Editor de contacto Quipu ──────────────────────────────── */}
      {showContactEditor && (
        <ContactEditorModal
          initial={editingContact}
          saving={savingContact}
          onClose={() => { setShowContactEditor(false); setEditingContact(null); }}
          onSave={saveContact}
        />
      )}

      {pendingFacturaDelete && (
        <UndoToast
          message={`Factura ${pendingFacturaDelete.item.factura.num} eliminada`}
          startedAt={pendingFacturaDelete.startedAt}
          onUndo={handleUndoFacturaDelete}
          onDismiss={dismissFacturaDelete}
        />
      )}
    </div>
  );
}

export default function Facturacion() {
  return (
    <BillingErrorBoundary>
      <FacturacionContent />
    </BillingErrorBoundary>
  );
}

type ManualBankAccount = {
  id: string; name: string; bank_name?: string; iban?: string;
  balance: number; currency: string; notes?: string;
};

// ── BankAccountsTab ───────────────────────────────────────────
function BankAccountsTab({
  connected, accounts, selectedId, transactions, loading, error, lastSyncAt,
  onSelectAccount, onRefresh, getToken,
}: {
  connected: boolean;
  accounts: QuipuBankAccount[];
  selectedId: string | null;
  transactions: QuipuTransaction[];
  loading: boolean;
  error: string | null;
  lastSyncAt?: string | null;
  onSelectAccount: (id: string | null) => void;
  onRefresh: () => void;
  getToken: (opts?: { skipCache?: boolean }) => Promise<string | null>;
}) {
  const [txSearch, setTxSearch] = useState("");
  const [txFromDate, setTxFromDate] = useState("");
  const [txToDate, setTxToDate] = useState("");
  const [txDirection, setTxDirection] = useState<"all"|"in"|"out">("all");
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [manualAccounts, setManualAccounts] = useState<ManualBankAccount[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingAcc, setEditingAcc] = useState<ManualBankAccount | null>(null);
  const [form, setForm] = useState({ name: "", bank_name: "", iban: "", balance: "", currency: "EUR", notes: "" });
  const [saving, setSaving] = useState(false);
  // Solo Nombre y Saldo se ven de entrada -- Banco/IBAN/Notas quedan detrás
  // de "+ más datos" para quien los quiera rellenar. Al editar una cuenta que
  // ya tuviera alguno relleno, se despliega solo desde el principio para no
  // esconder datos que la persona ya había guardado.
  const [showMoreFields, setShowMoreFields] = useState(false);

  useEffect(() => {
    apiFetch("/api/facturacion/bank-accounts", { getToken })
      .then(r => setManualAccounts(r?.data || []))
      .catch(() => {});
  }, []);

  const openForm = (acc?: ManualBankAccount) => {
    setEditingAcc(acc || null);
    setForm(acc ? { name: acc.name, bank_name: acc.bank_name||"", iban: acc.iban||"", balance: String(acc.balance), currency: acc.currency||"EUR", notes: acc.notes||"" } : { name:"", bank_name:"", iban:"", balance:"", currency:"EUR", notes:"" });
    setShowMoreFields(Boolean(acc?.bank_name || acc?.iban || acc?.notes));
    setShowForm(true);
  };

  const saveForm = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = { name: form.name, bank_name: form.bank_name||null, iban: form.iban||null, balance: Number(form.balance||0), currency: form.currency||"EUR", notes: form.notes||null };
      if (editingAcc) {
        const r = await apiFetch(`/api/facturacion/bank-accounts/${editingAcc.id}`, { method: "PUT", body: JSON.stringify(payload), getToken });
        setManualAccounts(prev => prev.map(a => a.id === editingAcc.id ? r.data : a));
      } else {
        const r = await apiFetch("/api/facturacion/bank-accounts", { method: "POST", body: JSON.stringify(payload), getToken });
        setManualAccounts(prev => [...prev, r.data]);
      }
      setShowForm(false);
    } catch { /* ignore */ } finally { setSaving(false); }
  };

  const deleteAcc = async (id: string) => {
    try {
      comprobarRespuesta(await apiFetch(`/api/facturacion/bank-accounts/${id}`, { method: "DELETE", getToken }));
      setManualAccounts(prev => prev.filter(a => a.id !== id));
    } catch (e: any) { aviso.error(e?.message || t("No se pudo eliminar.")); }
  };

  const selectedAcc = accounts.find(a => a.id === selectedId) || null;
  const ibanShort = selectedAcc?.iban ? `*${selectedAcc.iban.slice(-4)}` : "";

  const filtered = transactions.filter(tx => {
    if (txSearch && !tx.description?.toLowerCase().includes(txSearch.toLowerCase())) return false;
    if (txFromDate && tx.date < txFromDate) return false;
    if (txToDate && tx.date > txToDate) return false;
    if (txDirection === "in" && tx.amount < 0) return false;
    if (txDirection === "out" && tx.amount >= 0) return false;
    return true;
  });

  const pendingCount = transactions.filter(tx => !reviewed.has(tx.id)).length;
  const totalBalance = manualAccounts.reduce((s, a) => s + a.balance, 0) + accounts.reduce((s, a) => s + a.balance, 0);
  const hasAnyAccount = manualAccounts.length > 0 || accounts.length > 0;

  // Sin Quipu: los movimientos se importan del extracto del banco (09/12/2026).
  if (!connected) return <MovimientosBancarios />;

  return (
    <div className="space-y-4">
      {error && <div className="peligro rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="text-base font-bold text-slate-800">{t("Bancos")}</h3>
          {!selectedId && hasAnyAccount && (
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold ${totalBalance >= 0 ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
              <Landmark size={12} />{" "}{t("Saldo total:")}{" "}{fmtEur(totalBalance)}
            </span>
          )}
        </div>
        <button onClick={onRefresh} disabled={loading} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
          <RefreshCw size={12} className={loading ? "animate-spin" : ""} />{" "}{t("Actualizar")}</button>
      </div>

      {/* Add account modal */}
      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editingAcc ? t("Editar cuenta") : t("Nueva cuenta bancaria")}
        maxWidth="max-w-md"
        footer={
          <>
            <button onClick={() => setShowForm(false)} className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
            <button onClick={saveForm} disabled={saving || !form.name.trim()} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800 disabled:opacity-50">
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}{" "}{t("Guardar")}</button>
          </>
        }
      >
        <div className="space-y-4">
          <label className="block space-y-1.5"><span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Nombre *")}</span>
            <input value={form.name} onChange={e => setForm(f => ({...f, name: e.target.value}))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder={t("Ej: Cuenta corriente Sabadell")} /></label>
          <label className="block space-y-1.5"><span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Saldo (€)")}</span>
            <input type="number" step="0.01" value={form.balance} onChange={e => setForm(f => ({...f, balance: e.target.value}))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>

          {showMoreFields ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5"><span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Banco")}</span>
                  <input value={form.bank_name} onChange={e => setForm(f => ({...f, bank_name: e.target.value}))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" placeholder={t("Sabadell")} /></label>
                <label className="block space-y-1.5"><span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("IBAN")}</span>
                  <input value={form.iban} onChange={e => setForm(f => ({...f, iban: e.target.value}))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-mono" placeholder={t("ES12 1234...")} /></label>
              </div>
              <label className="block space-y-1.5"><span className="text-xs font-bold uppercase tracking-wider text-slate-500">{t("Notas")}</span>
                <input value={form.notes} onChange={e => setForm(f => ({...f, notes: e.target.value}))} className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm" /></label>
            </>
          ) : (
            <button type="button" onClick={() => setShowMoreFields(true)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700">
              <ChevronDown size={13} />{" "}{t("Añadir banco, IBAN o notas (opcional)")}</button>
          )}
        </div>
      </Modal>

      {/* Account cards */}
      {!selectedId ? (
        !hasAnyAccount && !loading ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-3xl border-2 border-dashed border-slate-200 bg-gradient-to-b from-white to-slate-50 px-8 py-16 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-100 text-red-600">
              <Landmark size={28} />
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-800">{t("Aún no tienes cuentas bancarias")}</h4>
              <p className="mt-1.5 max-w-sm text-sm text-slate-500">{t("Añade una cuenta manualmente para llevar el control del saldo, o sincroniza Quipu desde Configuración para importarlas automáticamente.")}</p>
            </div>
            <button onClick={() => openForm()} className="inline-flex items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-red-800 transition-colors">
              <Plus size={14} />{" "}{t("Añadir cuenta bancaria")}</button>
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {/* Manual accounts */}
          {manualAccounts.map(acc => (
            <div key={acc.id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md">
              <div className="flex items-start justify-between gap-2 mb-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 border border-slate-200 shrink-0">
                    <Building2 size={18} className="text-slate-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 truncate">{acc.name}</p>
                    <p className="text-xs text-slate-500 truncate">{acc.bank_name ? `${acc.bank_name}${acc.iban ? ` *${acc.iban.slice(-4)}` : ""}` : acc.iban || t("Cuenta manual")}</p>
                  </div>
                </div>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => openForm(acc)} className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-50"><Pencil size={12} className="text-slate-500" /></button>
                  <button onClick={() => deleteAcc(acc.id)} className="peligro rounded-lg border border-red-200 p-1.5 hover:bg-red-50"><Trash2 size={12} className="text-red-500" /></button>
                </div>
              </div>
              <p className={`text-2xl font-bold ${acc.balance >= 0 ? "text-emerald-600" : "text-red-600"}`}>{fmtEur(acc.balance)}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mt-2">{acc.currency}{" "}{t("· Introducida manualmente")}</p>
            </div>
          ))}

          {/* Add account button */}
          <button onClick={() => openForm()} className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-center hover:border-red-300 hover:bg-red-50/50 transition-colors group min-h-[140px] flex flex-col items-center justify-center">
            <Plus size={24} className="text-slate-400 group-hover:text-red-600 mb-2 transition-colors" />
            <p className="text-sm font-semibold text-slate-500 group-hover:text-red-700 transition-colors">{t("Añadir cuenta bancaria")}</p>
            <p className="text-xs text-slate-400 mt-1">{t("Introduce el saldo manualmente")}</p>
          </button>

          {loading ? (
            <div className="flex items-center justify-center py-8"><Spinner size="sm" muted label={t("Cargando...")} /></div>
          ) : null}
          {accounts.map(acc => (
            <button key={acc.id} onClick={() => onSelectAccount(acc.id)}
              className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm hover:border-teal-300 hover:shadow-md transition-all group">
              <div className="flex items-center gap-3 mb-4">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-100">
                  <Landmark size={18} className="text-teal-600" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-800 truncate">{acc.name}</p>
                  <p className="text-xs text-slate-500 truncate">
                    {acc.bankName ? `${acc.bankName}${acc.iban ? ` *${acc.iban.slice(-4)}` : ""}` : acc.iban || ""}
                  </p>
                </div>
              </div>
              <p className={`text-2xl font-bold ${acc.balance >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                {fmtEur(acc.balance)}
              </p>
              <div className="mt-3 flex items-center justify-between">
                <div>
                  <p className="text-lg font-bold text-slate-700">{transactions.filter(t => !reviewed.has(t.id)).length || "—"}</p>
                  <p className="text-[11px] text-slate-400">{t("Movimientos por conciliar")}</p>
                </div>
                {lastSyncAt && (
                  <p className="text-[11px] text-slate-400 text-right">{t("Sincronizada:")}{" "}{fmtDate(lastSyncAt)}</p>
                )}
              </div>
            </button>
          ))}
        </div>
        )
      ) : (
        /* Transaction detail view */
        <div className="space-y-4">
          {/* Account header */}
          <div className="flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4">
            <button onClick={() => onSelectAccount(null)} className="text-slate-400 hover:text-slate-700 transition-colors">
              <X size={16} />
            </button>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 border border-teal-100 shrink-0">
              <Landmark size={18} className="text-teal-600" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-slate-800">{selectedAcc?.name}</p>
              <p className="text-xs text-slate-500">{selectedAcc?.bankName}{ibanShort ? ` ${ibanShort}` : ""}</p>
            </div>
            <div className="text-right shrink-0">
              <p className={`text-xl font-bold ${(selectedAcc?.balance ?? 0) >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                {fmtEur(selectedAcc?.balance ?? 0)}
              </p>
              {lastSyncAt && <p className="text-[11px] text-slate-400">{t("Última sincronización")}{" "}{fmtDate(lastSyncAt)}</p>}
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <select value={txDirection} onChange={e => setTxDirection(e.target.value as any)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600">
              <option value="all">{t("Cualquier estado")}</option>
              <option value="in">{t("Entradas")}</option>
              <option value="out">{t("Salidas")}</option>
            </select>
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2">
              <input type="date" value={txFromDate} onChange={e => setTxFromDate(e.target.value)}
                className="text-xs text-slate-600 outline-none bg-transparent" />
              <span className="text-slate-400 text-xs">–</span>
              <input type="date" value={txToDate} onChange={e => setTxToDate(e.target.value)}
                className="text-xs text-slate-600 outline-none bg-transparent" />
            </div>
            <div className="flex items-center gap-2 ml-auto">
              <div className="relative">
                <input value={txSearch} onChange={e => setTxSearch(e.target.value)}
                  placeholder={t("Buscar por concepto...")}
                  className="rounded-lg border border-slate-200 bg-white pl-3 pr-8 py-2 text-xs text-slate-700 placeholder:text-slate-400 outline-none focus:border-blue-300 w-48" />
                {txSearch && (
                  <button onClick={() => setTxSearch("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                    <X size={12} />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Transactions table */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-5 py-3">
              <p className="text-xs text-slate-500">{t("Mostrando")}{" "}{filtered.length}{" "}{t("de")}{" "}{transactions.length}{" "}{t("movimientos")}</p>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-700">
                  {pendingCount}{" "}{t("por conciliar")}</span>
              </div>
            </div>
            {loading ? (
              <div className="flex items-center justify-center py-12"><Spinner size="sm" muted label={t("Cargando movimientos...")} /></div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center text-sm text-slate-400">{t("No existen resultados para tu búsqueda.")}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left">
                  <thead className="border-b border-slate-100">
                    <tr>
                      {["Estado", "Movimientos bancarios", "Importe", "Saldo", "Acciones"].map(h => (
                        <th key={h} className="px-5 py-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {filtered.map(tx => {
                      const isReviewed = reviewed.has(tx.id);
                      return (
                        <tr key={tx.id} className="transition-colors hover:bg-slate-50/60">
                          <td className="px-5 py-3">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${isReviewed ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"}`}>
                              {isReviewed ? t("Revisado") : t("Pendiente")}
                            </span>
                          </td>
                          <td className="px-5 py-3">
                            <p className="text-sm font-medium text-slate-700">{tx.description || t("Sin descripción")}</p>
                            <p className="text-[11px] text-slate-400 mt-0.5">{fmtDate(tx.date)}</p>
                          </td>
                          <td className={`px-5 py-3 text-sm font-bold ${tx.amount >= 0 ? "text-emerald-600" : "text-red-600"}`}>
                            {tx.amount >= 0 ? "+" : ""}{fmtEur(tx.amount)}
                          </td>
                          <td className="px-5 py-3 text-sm font-semibold text-slate-800">
                            {tx.balanceAfter != null ? fmtEur(tx.balanceAfter) : "—"}
                          </td>
                          <td className="px-5 py-3">
                            <button onClick={() => setReviewed(prev => {
                              const next = new Set(prev);
                              if (next.has(tx.id)) next.delete(tx.id); else next.add(tx.id);
                              return next;
                            })}
                              className={`text-[11px] font-semibold px-2.5 py-1 rounded-lg border transition-colors ${isReviewed ? "border-slate-200 text-slate-500 hover:bg-slate-50" : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"}`}>
                              {isReviewed ? t("Desmarcar") : t("Marcar revisado")}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Movimientos importados del extracto del banco, además de los de Quipu */}
      <div className="border-t border-slate-200 pt-6">
        <MovimientosBancarios />
      </div>
    </div>
  );
}

// ── MonthlyBarChart (Ingresos y Gastos, tipo Quipu) ───────────
const MONTH_LABELS = ["Ene","Feb","Mar","Abr","May","Jun","Jul","Ago","Sep","Oct","Nov","Dic"];

function MonthlyBarChart({ facturas, gastos, year, chartType }: { facturas: Factura[]; gastos: Gasto[]; year: number; chartType: 'bar' | 'line' | 'pie' }) {
  const [tooltip, setTooltip] = useState<{ x: number; y: number; mes: string; ing: number; gas: number } | null>(null);
  const W = 600; const H = 160; const PAD_L = 36; const PAD_R = 8; const PAD_T = 10; const PAD_B = 30;
  const chartW = W - PAD_L - PAD_R;
  const chartH = H - PAD_T - PAD_B;
  const barW   = Math.floor(chartW / 12 * 0.4);

  const monthly = MONTH_LABELS.map((label, mi) => {
    const ing = facturas.filter(f => {
      const d = parseValidDate(f.fecha);
      return !!d && d.getFullYear() === year && d.getMonth() === mi;
    }).reduce((s, f) => s + f.total, 0);
    const gas = gastos.filter(g => {
      const d = parseValidDate(g.fecha);
      return !!d && d.getFullYear() === year && d.getMonth() === mi;
    }).reduce((s, g) => s + g.total, 0);
    return { label, ing, gas };
  });

  const maxVal = Math.max(...monthly.flatMap(m => [m.ing, m.gas]), 1);
  const toY = (v: number) => PAD_T + chartH - (v / maxVal) * chartH;
  const xCenter = (i: number) => PAD_L + (i + 0.5) * (chartW / 12);
  const curMonth = new Date().getMonth();

  const yTicks = [0, maxVal * 0.25, maxVal * 0.5, maxVal * 0.75, maxVal].map(v => ({
    v, label: v >= 1000 ? `${(v / 1000).toFixed(1)}K` : v.toFixed(0), y: toY(v),
  }));

  const legend = (
    <div className="mt-2 flex items-center justify-center gap-5">
      <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-red-500" />{" "}{t("Gastos")}</span>
      <span className="flex items-center gap-1.5 text-xs text-slate-500"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-emerald-500" />{" "}{t("Ingresos")}</span>
    </div>
  );

  const tooltipEl = tooltip && (
    <div className="pointer-events-none absolute z-10 rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-xl"
      style={{ left: tooltip.x, top: 10, transform: "translateX(-50%)" }}>
      <p className="font-bold mb-1">{tooltip.mes}</p>
      <p className="text-emerald-400">{t("Ingresos:")}{" "}{fmtEur(tooltip.ing)}</p>
      <p className="text-red-400">{t("Gastos:")}{" "}{fmtEur(tooltip.gas)}</p>
    </div>
  );

  // ── Pie chart ──────────────────────────────────────────────────
  if (chartType === 'pie') {
    const totalIng = monthly.reduce((s, m) => s + m.ing, 0);
    const totalGas = monthly.reduce((s, m) => s + m.gas, 0);
    const total = totalIng + totalGas;

    if (total === 0) {
      return <p className="py-10 text-center text-sm text-slate-400">{t("Sin datos para el periodo seleccionado.")}</p>;
    }

    const CX = 90; const CY = 90; const OR = 70; const IR = 40;
    const polar = (angle: number, r: number) => ({
      x: CX + r * Math.cos(angle - Math.PI / 2),
      y: CY + r * Math.sin(angle - Math.PI / 2),
    });
    const arc = (sa: number, ea: number) => {
      const os = polar(sa, OR); const oe = polar(ea, OR);
      const ie = polar(ea, IR); const is_ = polar(sa, IR);
      const lg = ea - sa > Math.PI ? 1 : 0;
      return `M${os.x.toFixed(2)} ${os.y.toFixed(2)} A${OR} ${OR} 0 ${lg} 1 ${oe.x.toFixed(2)} ${oe.y.toFixed(2)} L${ie.x.toFixed(2)} ${ie.y.toFixed(2)} A${IR} ${IR} 0 ${lg} 0 ${is_.x.toFixed(2)} ${is_.y.toFixed(2)} Z`;
    };
    const ingAngle = (totalIng / total) * 2 * Math.PI;
    const balance = totalIng - totalGas;

    return (
      <div className="flex items-center justify-center gap-10 py-2">
        <svg viewBox="0 0 180 180" style={{ width: 180, height: 180 }}>
          {totalIng > 0 && <path d={arc(0, ingAngle > 0 && ingAngle < 2 * Math.PI ? ingAngle : ingAngle - 0.001)} fill="#22c55e" />}
          {totalGas > 0 && <path d={arc(ingAngle, 2 * Math.PI - 0.001)} fill="#ef4444" />}
          <text x={CX} y={CY - 6} textAnchor="middle" fontSize={9} fill="#64748b">{t("Balance")}</text>
          <text x={CX} y={CY + 8} textAnchor="middle" fontSize={11} fill={balance >= 0 ? "#16a34a" : "#dc2626"} fontWeight="bold">
            {balance >= 0 ? "+" : ""}{Math.abs(balance) >= 1000 ? `${(balance / 1000).toFixed(1)}K€` : `${balance.toFixed(0)}€`}
          </text>
        </svg>
        <div className="space-y-4">
          <div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-emerald-500 inline-block" /><span className="text-xs text-slate-500">{t("Ingresos")}</span></div>
            <p className="mt-1 text-base font-bold text-slate-800">{fmtEur(totalIng)}</p>
            <p className="text-[11px] text-slate-400">{Math.round((totalIng / total) * 100)}{t("% del total")}</p>
          </div>
          <div>
            <div className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-red-500 inline-block" /><span className="text-xs text-slate-500">{t("Gastos")}</span></div>
            <p className="mt-1 text-base font-bold text-slate-800">{fmtEur(totalGas)}</p>
            <p className="text-[11px] text-slate-400">{Math.round((totalGas / total) * 100)}{t("% del total")}</p>
          </div>
        </div>
      </div>
    );
  }

  // ── Line chart ─────────────────────────────────────────────────
  if (chartType === 'line') {
    const ingPts = monthly.map((m, i) => `${xCenter(i).toFixed(1)},${toY(m.ing).toFixed(1)}`).join(' ');
    const gasPts = monthly.map((m, i) => `${xCenter(i).toFixed(1)},${toY(m.gas).toFixed(1)}`).join(' ');

    return (
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 200 }} onMouseLeave={() => setTooltip(null)}>
          {yTicks.map((t, i) => (
            <g key={i}>
              <line x1={PAD_L} x2={W - PAD_R} y1={t.y} y2={t.y} stroke="#e2e8f0" strokeWidth={0.5} />
              <text x={PAD_L - 4} y={t.y + 3.5} fontSize={9} fill="#94a3b8" textAnchor="end">{t.label}</text>
            </g>
          ))}
          <polyline points={ingPts} fill="none" stroke="#22c55e" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <polyline points={gasPts} fill="none" stroke="#ef4444" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          {monthly.map((m, i) => {
            const cx = xCenter(i);
            return (
              <g key={i} onMouseEnter={e => {
                const svgEl = e.currentTarget.ownerSVGElement as SVGSVGElement;
                const rect = svgEl.getBoundingClientRect();
                setTooltip({ x: cx / (W / rect.width), y: 0, mes: m.label, ing: m.ing, gas: m.gas });
              }}>
                {m.ing > 0 && <circle cx={cx} cy={toY(m.ing)} r={3} fill="#22c55e" />}
                {m.gas > 0 && <circle cx={cx} cy={toY(m.gas)} r={3} fill="#ef4444" />}
                <rect x={cx - (chartW / 12) / 2} y={PAD_T} width={chartW / 12} height={chartH} fill="transparent" style={{ cursor: "pointer" }} />
              </g>
            );
          })}
          {monthly.map((m, i) => (
            <text key={i} x={xCenter(i)} y={H - 8} fontSize={9} fill="#94a3b8" textAnchor="middle">{m.label}</text>
          ))}
        </svg>
        {tooltipEl}
        {legend}
      </div>
    );
  }

  // ── Bar chart (default) ────────────────────────────────────────
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: 200 }}
        onMouseLeave={() => setTooltip(null)}>
        {yTicks.map((t, i) => (
          <g key={i}>
            <line x1={PAD_L} x2={W - PAD_R} y1={t.y} y2={t.y} stroke="#e2e8f0" strokeWidth={0.5} />
            <text x={PAD_L - 4} y={t.y + 3.5} fontSize={9} fill="#94a3b8" textAnchor="end">{t.label}</text>
          </g>
        ))}

        {monthly.map((m, i) => {
          const cx = xCenter(i);
          const isCurrent = i === curMonth && new Date().getFullYear() === year;
          const hIng = Math.max((m.ing / maxVal) * chartH, m.ing > 0 ? 1 : 0);
          const hGas = Math.max((m.gas / maxVal) * chartH, m.gas > 0 ? 1 : 0);
          return (
            <g key={i}
              onMouseEnter={e => {
                const svgEl = (e.currentTarget.ownerSVGElement as SVGSVGElement);
                const rect = svgEl.getBoundingClientRect();
                const scale = W / rect.width;
                setTooltip({ x: cx / scale, y: 0, mes: m.label, ing: m.ing, gas: m.gas });
              }}>
              {isCurrent && <rect x={cx - (chartW / 12) / 2} y={PAD_T} width={chartW / 12} height={chartH} fill="#f1f5f9" rx={2} />}
              {m.ing > 0 && <rect x={cx - barW - 1} y={toY(m.ing)} width={barW} height={hIng} fill="#22c55e" rx={2} />}
              {m.gas > 0 && <rect x={cx + 1} y={toY(m.gas)} width={barW} height={hGas} fill="#ef4444" rx={2} />}
              <rect x={cx - (chartW / 12) / 2} y={PAD_T} width={chartW / 12} height={chartH} fill="transparent" style={{ cursor: "pointer" }} />
            </g>
          );
        })}

        {monthly.map((m, i) => (
          <text key={i} x={xCenter(i)} y={H - 8} fontSize={9} fill="#94a3b8" textAnchor="middle">{m.label}</text>
        ))}
      </svg>

      {tooltipEl}
      {legend}
    </div>
  );
}

// ── ClientIncomeChart (Análisis de ingresos, tipo Quipu) ───────
function ClientIncomeChart({ facturas }: { facturas: Factura[] }) {
  // Group by client
  const byClient = new Map<string, { label: string; total: number }>();
  facturas.forEach(f => {
    const key = f.contacto || "Sin contacto";
    const cur = byClient.get(key) || { label: key, total: 0 };
    cur.total += f.total;
    byClient.set(key, cur);
  });
  const rows = Array.from(byClient.values()).sort((a, b) => b.total - a.total).slice(0, 8);

  if (rows.length === 0) {
    return <p className="py-6 text-center text-sm text-slate-400">{t("Sin datos de ingresos para el periodo seleccionado.")}</p>;
  }

  const maxVal = Math.max(...rows.map(r => r.total), 1);
  const W = 520; const H = rows.length * 28 + 20;
  const BAR_H = 16; const PAD_L = 8; const PAD_R = 130;
  const barMaxW = W - PAD_L - PAD_R;

  return (
    <div className="flex gap-4">
      <svg viewBox={`0 0 ${W} ${H}`} className="flex-1" style={{ height: H }}>
        {rows.map((r, i) => {
          const bw = (r.total / maxVal) * barMaxW;
          const y = i * 28 + 6;
          const colors = ["#22c55e","#16a34a","#15803d","#166534","#4ade80","#86efac","#bbf7d0","#dcfce7"];
          return (
            <g key={r.label}>
              <rect x={PAD_L} y={y} width={Math.max(bw, 2)} height={BAR_H} fill={colors[i % colors.length]} rx={2} />
            </g>
          );
        })}
        {/* X axis line */}
        <line x1={PAD_L} x2={PAD_L} y1={0} y2={H} stroke="#e2e8f0" strokeWidth={1} />
      </svg>
      {/* Legend / amounts */}
      <div className="flex flex-col gap-1 pt-1.5 shrink-0">
        {rows.map((r, i) => {
          const colors = ["bg-emerald-500","bg-emerald-600","bg-emerald-700","bg-emerald-800","bg-green-400","bg-green-300","bg-green-200","bg-green-100"];
          return (
            <div key={r.label} className="flex items-center gap-2 text-xs" style={{ height: 28 }}>
              <span className={`inline-block h-3 w-3 rounded-sm shrink-0 ${colors[i % colors.length]}`} />
              <span className="text-slate-600 truncate max-w-[120px]">{r.label}</span>
              <span className="ml-auto font-bold text-slate-800 pl-2">{fmtEur(r.total)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── BankBalanceChart ───────────────────────────────────────────
function BankBalanceChart({
  transactions,
  currentBalance,
}: {
  transactions: QuipuTransaction[];
  currentBalance: number;
}) {
  const W = 420; const H = 100; const PAD = 16;

  // Build balance-over-time points from transactions (most recent last)
  const sorted = [...transactions].sort((a, b) => a.date.localeCompare(b.date));
  const points: { label: string; balance: number }[] = [];

  // Reconstruct backwards from current balance
  let bal = currentBalance;
  const reversed = [...sorted].reverse();
  const historic = reversed.map(tx => {
    const before = bal - tx.amount;
    bal = before;
    return { label: tx.date.slice(5), balance: before }; // MM-DD label
  }).reverse();

  // Combine: historic + current point
  const allPts = [...historic.slice(-14), { label: "Hoy", balance: currentBalance }];

  if (allPts.length < 2) {
    // Just show a flat line at current balance
    return (
      <div className="flex items-center justify-center h-full text-xs text-slate-400">
        {allPts.length === 0 ? t("Sin movimientos") : fmtEur(currentBalance)}
      </div>
    );
  }

  const balances = allPts.map(p => p.balance);
  const minB = Math.min(...balances);
  const maxB = Math.max(...balances);
  const range = maxB - minB || 1;

  const xStep = (W - PAD * 2) / (allPts.length - 1);
  const toX = (i: number) => PAD + i * xStep;
  const toY = (b: number) => H - PAD - ((b - minB) / range) * (H - PAD * 2);

  const pathD = allPts.map((p, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.balance).toFixed(1)}`).join(" ");
  const areaD = `${pathD} L${toX(allPts.length - 1).toFixed(1)},${H} L${toX(0).toFixed(1)},${H} Z`;

  // Y-axis labels
  const yLabels = [minB, (minB + maxB) / 2, maxB].map(v => ({
    y: toY(v),
    label: v >= 1000 ? `${(v / 1000).toFixed(1)}K` : v.toFixed(0),
  }));

  // X-axis labels (every ~3 pts)
  const xLabels = allPts
    .map((p, i) => ({ i, label: p.label }))
    .filter((_, i) => i % Math.ceil(allPts.length / 7) === 0 || i === allPts.length - 1);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-full" style={{ minHeight: 100 }}>
      <defs>
        <linearGradient id="bankGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#10b981" stopOpacity="0.15" />
          <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Grid lines */}
      {yLabels.map((yl, i) => (
        <g key={i}>
          <line x1={PAD} x2={W - PAD} y1={yl.y} y2={yl.y} stroke="#e2e8f0" strokeWidth="1" />
          <text x={0} y={yl.y + 4} fontSize="9" fill="#94a3b8" textAnchor="start">{yl.label}</text>
        </g>
      ))}
      {/* Area fill */}
      <path d={areaD} fill="url(#bankGrad)" />
      {/* Line */}
      <path d={pathD} fill="none" stroke="#10b981" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {/* Dots */}
      {allPts.map((p, i) => (
        <circle key={i} cx={toX(i)} cy={toY(p.balance)} r="3" fill="#10b981" stroke="white" strokeWidth="1.5" />
      ))}
      {/* X labels */}
      {xLabels.map(xl => (
        <text key={xl.i} x={toX(xl.i)} y={H - 2} fontSize="9" fill="#94a3b8" textAnchor="middle">{xl.label}</text>
      ))}
    </svg>
  );
}

// ── ContactEditorModal ─────────────────────────────────────────
function ContactEditorModal({
  initial,
  saving,
  onClose,
  onSave,
}: {
  initial: QuipuContact | null;
  saving: boolean;
  onClose: () => void;
  onSave: (attrs: any) => void;
}) {
  const [form, setForm] = useState({
    kind: initial?.kind || "client",
    name: initial?.name || "",
    taxId: initial?.taxId || "",
    email: initial?.email || "",
    phone: initial?.phone || "",
    address: initial?.address || "",
    town: initial?.town || "",
    zipCode: initial?.zipCode || "",
    country: initial?.country || "España",
    countryCode: initial?.countryCode || "ES",
  });
  const set = (k: string, v: string) => setForm(p => ({ ...p, [k]: v }));
  const lbl = "block text-[11px] font-bold text-slate-400 uppercase tracking-widest mb-1.5";
  const inp = "w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700 placeholder:text-slate-400 outline-none focus:border-slate-300 focus:bg-white transition-colors";

  return (
    <Modal
      open
      onClose={onClose}
      title={initial ? t("Editar contacto") : t("Nuevo contacto")}
      subtitle={t("Contacto Quipu")}
      icon={<Users size={16} />}
      maxWidth="max-w-md"
      footer={
        <>
          <button onClick={onClose} className="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-200 rounded-xl transition-colors">{t("Cancelar")}</button>
          <button
            onClick={() => form.name.trim() && onSave({
              ...form,
              name: form.name.trim(),
              taxId: form.taxId.trim(),
              email: form.email.trim(),
              phone: form.phone.trim(),
              address: form.address.trim(),
              town: form.town.trim(),
              zipCode: form.zipCode.trim(),
              country: form.country.trim(),
              countryCode: form.countryCode.trim() || "ES",
            })}
            disabled={!form.name.trim() || saving}
            className="inline-flex items-center gap-2 px-5 py-2 text-sm font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-40 rounded-xl active:scale-95 transition-all">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {initial ? t("Guardar cambios") : t("Crear contacto")}
          </button>
        </>
      }
    >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl}>{t("Tipo")}</label>
              <select value={form.kind} onChange={e => set("kind", e.target.value)} className={inp}>
                <option value="client">{t("Cliente")}</option>
                <option value="provider">{t("Proveedor")}</option>
                <option value="both">{t("Ambos")}</option>
              </select>
            </div>
            <div>
              <label className={lbl}>{t("NIF / CIF")}</label>
              <input value={form.taxId} onChange={e => set("taxId", e.target.value)} placeholder="B12345678" className={inp} />
            </div>
          </div>
          <div>
            <label className={lbl}>{t("Nombre *")}</label>
            <input value={form.name} onChange={e => set("name", e.target.value)} placeholder={t("Nombre del contacto")} className={inp} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={lbl}>{t("Email")}</label>
              <input value={form.email} onChange={e => set("email", e.target.value)} placeholder={t("email@ejemplo.com")} type="email" className={inp} />
            </div>
            <div>
              <label className={lbl}>{t("Teléfono")}</label>
              <input value={form.phone} onChange={e => set("phone", e.target.value)} placeholder="+34 600 000 000" className={inp} />
            </div>
          </div>
          <div>
            <label className={lbl}>{t("Dirección")}</label>
            <input value={form.address} onChange={e => set("address", e.target.value)} placeholder={t("Calle Mayor 1, Madrid")} className={inp} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={lbl}>{t("Ciudad")}</label>
              <input value={form.town} onChange={e => set("town", e.target.value)} placeholder={t("Madrid")} className={inp} />
            </div>
            <div>
              <label className={lbl}>{t("Código postal")}</label>
              <input value={form.zipCode} onChange={e => set("zipCode", e.target.value)} placeholder="28001" className={inp} />
            </div>
            <div>
              <label className={lbl}>{t("País")}</label>
              <input value={form.country} onChange={e => set("country", e.target.value)} placeholder={t("España")} className={inp} />
            </div>
          </div>
        </div>
    </Modal>
  );
}
