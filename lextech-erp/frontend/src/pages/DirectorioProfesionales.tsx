import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";
import {
  Scale, Gavel, Search, Plus, X, Edit3, Trash2, Loader2, ChevronUp, ChevronDown, ChevronLeft, ChevronRight,
  SlidersHorizontal, UserX, UserMinus, UserCheck, Mail, FileText, Phone, Copy, FileSpreadsheet, MoreHorizontal,
  CopyPlus, Globe, RefreshCw, MapPin, Building2, Landmark, StickyNote, FolderOpen, AlertTriangle, Check, UserPlus,
} from "lucide-react";
import { Spinner } from "../components/Spinner";
import { ConnectionErrorBanner } from "../components/ConnectionErrorBanner";
import { safeJson } from "../lib/api";
import ColumnVisibilityModal from "../components/ColumnVisibilityModal";
import ExpedientesDeFicha from "../components/directorio/ExpedientesDeFicha";
import { t } from '../lib/i18n';
import { aviso, confirmar } from "../lib/avisos";
import { formatearIban, ibanValido } from "../lib/iban";

// CONTRARIO: partes contrarias habituales (aseguradoras, bancos...) -- misma
// tabla y pantalla que procuradores/abogados, sin los campos de colegiación.
export type TipoDirectorio = "PROCURADOR" | "ABOGADO" | "CONTRARIO";

interface Profesional {
  id: string;
  tipo: TipoDirectorio;
  first_name: string;
  last_name: string | null;
  nif_cif: string | null;
  estado: string;
  colegio: string | null;
  num_colegiado: string | null;
  despacho: string | null;
  email: string | null;
  website: string | null;
  phone_1: string | null;
  phone_2: string | null;
  phone_3: string | null;
  mobile: string | null;
  fax: string | null;
  address_street: string | null;
  address_cp: string | null;
  address_town: string | null;
  address_province: string | null;
  address_country: string | null;
  notes: string | null;
  cuenta_consignaciones: string | null;
  codigo_repre: string | null;
  especialidad: string | null;
  turno_oficio: boolean;
  created_at: string;
}

interface ClienteRef { id: string; nombre: string; numero: number | null; por?: "nif" | "nombre" }
interface Uso {
  porFicha: Record<string, { abiertos: number; total: number }>;
  // Partes contrarias que también son clientes del despacho (posible conflicto de intereses)
  tambienCliente: Record<string, ClienteRef>;
  sinFicha: { nombre: string; expedientes: number; roles: string[]; tambienCliente?: ClienteRef }[];
}

type SortKey = "nombre" | "colegio" | "expedientes";
type FiltroRapido = "todos" | "con_exp" | "sin_exp" | "incompletos" | "turno" | "sin_nif" | "cliente";
const PAGE_SIZE = 60;

// ── Columnas disponibles (igual concepto que "Elegir columnas" en Clientes) ──
type ColumnKey =
  | "name" | "expedientes" | "nif_cif" | "colegio" | "num_colegiado" | "codigo_repre" | "especialidad" | "turno_oficio"
  | "cuenta_consignaciones" | "despacho" | "address_street" | "address_cp" | "address_town"
  | "address_province" | "address_country" | "email" | "website" | "phone_1" | "phone_2" | "phone_3"
  | "mobile" | "fax" | "estado";

const ALL_COLUMNS: { key: ColumnKey; label: string; tipoOnly?: "PROCURADOR" | "ABOGADO"; soloProfesional?: boolean }[] = [
  { key: "name",                   label: "Nombre y Apellidos" },
  { key: "expedientes",            label: "Expedientes" },
  { key: "nif_cif",                label: "NIF / CIF" },
  { key: "colegio",                label: "Colegio",               soloProfesional: true },
  { key: "num_colegiado",          label: "Nº Colegiado",          soloProfesional: true },
  { key: "codigo_repre",           label: "Código REPRE",          tipoOnly: "PROCURADOR" },
  { key: "cuenta_consignaciones",  label: "Cuenta de consignaciones", tipoOnly: "PROCURADOR" },
  { key: "especialidad",           label: "Especialidad",          tipoOnly: "ABOGADO" },
  { key: "turno_oficio",           label: "Turno de oficio",       tipoOnly: "ABOGADO" },
  { key: "despacho",               label: "Despacho",              soloProfesional: true },
  { key: "address_street",         label: "Dirección" },
  { key: "address_cp",             label: "Código Postal" },
  { key: "address_town",           label: "Población" },
  { key: "address_province",       label: "Provincia" },
  { key: "address_country",        label: "País" },
  { key: "email",                  label: "Correo Electrónico" },
  { key: "website",                label: "Página web" },
  { key: "phone_1",                label: "Teléfono 1" },
  { key: "phone_2",                label: "Teléfono 2" },
  { key: "phone_3",                label: "Teléfono 3" },
  { key: "mobile",                 label: "Móvil" },
  { key: "fax",                    label: "Fax" },
  { key: "estado",                 label: "Estado" },
];

const DEFAULT_VISIBLE: ColumnKey[] = ["name", "expedientes", "colegio", "num_colegiado", "codigo_repre", "especialidad", "email", "phone_1", "estado"];
const DEFAULT_VISIBLE_CONTRARIO: ColumnKey[] = ["name", "expedientes", "nif_cif", "email", "phone_1", "address_town", "estado"];

const BASE_PATH: Record<TipoDirectorio, string> = { PROCURADOR: "procuradores", ABOGADO: "abogados", CONTRARIO: "contrarios" };

const nombreDe = (p: Profesional) => `${p.first_name || ""} ${p.last_name || ""}`.trim();
const telefonoDe = (p: Profesional) => p.mobile || p.phone_1 || p.phone_2 || p.phone_3 || "";
const telHref = (v: string) => `tel:${v.replace(/[^\d+]/g, "")}`;
const direccionDe = (p: Profesional) => [
  p.address_street,
  [p.address_cp, p.address_town].filter(Boolean).join(" "),
  p.address_province && p.address_province !== p.address_town ? p.address_province : "",
].filter(Boolean).join(", ");
const sinContacto = (p: Profesional) => !p.email && !telefonoDe(p);

function cellValue(p: Profesional, key: ColumnKey): React.ReactNode {
  switch (key) {
    case "turno_oficio":
      return p.turno_oficio
        ? <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">{t("Sí")}</span>
        : <span className="text-slate-300">—</span>;
    case "estado":
      return (
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${p.estado === "Baja" ? "bg-red-50 text-red-600" : "bg-emerald-50 text-emerald-700"}`}>
          {t(p.estado || "Alta")}
        </span>
      );
    case "num_colegiado":
      return p.num_colegiado ? `Nº ${p.num_colegiado}` : <span className="text-slate-300">—</span>;
    case "cuenta_consignaciones":
      return p.cuenta_consignaciones ? <span className="font-mono text-[11px]">{formatearIban(p.cuenta_consignaciones)}</span> : <span className="text-slate-300">—</span>;
    // Correo, teléfonos y web se pueden pulsar directamente desde la lista
    case "email":
      return p.email
        ? <a href={`mailto:${p.email}`} onClick={(e) => e.stopPropagation()} className="text-slate-600 hover:text-red-600 hover:underline">{p.email}</a>
        : <span className="text-slate-300">—</span>;
    case "phone_1": case "phone_2": case "phone_3": case "mobile": {
      const v = p[key];
      return v
        ? <a href={telHref(v)} onClick={(e) => e.stopPropagation()} className="text-slate-600 hover:text-red-600 hover:underline">{v}</a>
        : <span className="text-slate-300">—</span>;
    }
    case "website": {
      const v = p.website;
      if (!v) return <span className="text-slate-300">—</span>;
      const url = /^https?:\/\//i.test(v) ? v : `https://${v}`;
      return <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-slate-600 hover:text-red-600 hover:underline">{v}</a>;
    }
    default: {
      const v = (p as any)[key];
      return v ? v : <span className="text-slate-300">—</span>;
    }
  }
}

// Texto para pegar en un escrito, un correo o un WhatsApp
function datosParaCopiar(p: Profesional, singular: string): string {
  const col = [p.colegio, p.num_colegiado ? `${t("Nº")} ${p.num_colegiado}` : ""].filter(Boolean).join(" · ");
  return [
    nombreDe(p),
    p.tipo === "CONTRARIO" ? (p.nif_cif ? `${t("NIF / CIF")}: ${p.nif_cif}` : "") : [singular, col].filter(Boolean).join(" · "),
    p.despacho || "",
    direccionDe(p),
    [p.phone_1, p.mobile].filter(Boolean).join(" · "),
    p.email || "",
    p.cuenta_consignaciones ? `${t("Cuenta de consignaciones")}: ${formatearIban(p.cuenta_consignaciones)}` : "",
  ].filter(Boolean).join("\n");
}

async function copiarTexto(texto: string, ok: string) {
  try { await navigator.clipboard.writeText(texto); aviso.ok(ok); }
  catch { aviso.error(t("No se pudo copiar")); }
}

// ── Botón de barra de herramientas (calcado de ToolBtn en ClientList) ──────
function ToolBtn({ icon: Icon, label, onClick, disabled, danger, primary, title }: {
  icon: React.ComponentType<{ size?: number | string }>;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  primary?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title || label}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] border ${
        disabled
          ? "text-slate-300 cursor-not-allowed bg-white border-slate-100"
          : primary
            ? "bg-red-600 text-white hover:bg-red-700 border-red-600 shadow-sm shadow-red-200"
            : danger
              ? "text-red-600 bg-white hover:bg-red-50 border-red-200"
              : "text-slate-600 bg-white hover:bg-slate-50 hover:border-slate-300 border-slate-200"
      }`}
    >
      <Icon size={13} />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

type ItemMenu = { label: string; icon: any; onClick: () => void; disabled?: boolean; danger?: boolean; title?: string } | "sep";

// ── Botón con menú desplegable ──────────────────────────────
function MenuBtn({ icon: Icon, label, items, disabled }: { icon: any; label: string; items: ItemMenu[]; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fuera = (e: MouseEvent) => {
      if (!btnRef.current?.contains(e.target as Node) && !menuRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <>
      <button ref={btnRef} type="button" disabled={disabled} title={label}
        onClick={() => {
          if (disabled) return;
          const r = btnRef.current?.getBoundingClientRect();
          if (r) setPos({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 250) });
          setOpen(o => !o);
        }}
        className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-lg text-xs font-semibold transition-all active:scale-[0.97] border ${
          disabled ? "text-slate-300 cursor-not-allowed bg-white border-slate-100"
            : open ? "bg-red-50 border-red-300 text-red-700" : "text-slate-600 bg-white hover:bg-slate-50 hover:border-slate-300 border-slate-200"}`}>
        <Icon size={13} />
        <span className="hidden sm:inline">{label}</span>
        <ChevronDown size={10} />
      </button>
      {open && createPortal(
        <div ref={menuRef} style={{ top: pos.top, left: pos.left }}
          className="fixed z-[9999] min-w-[220px] bg-white border border-slate-200 rounded-xl shadow-2xl shadow-slate-300/40 py-1.5">
          {items.map((it, i) => it === "sep" ? <div key={i} className="h-px bg-slate-100 my-1" /> : (
            <button key={i} type="button" disabled={it.disabled} title={it.title}
              onClick={() => { setOpen(false); it.onClick(); }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-xs text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${it.danger ? "peligro text-red-600 hover:bg-red-50" : "text-slate-700 hover:bg-red-50 hover:text-red-700"}`}>
              <it.icon size={12} className={it.danger ? "text-red-500" : "text-slate-400"} />{it.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

function Th({ label, sortKey, active, dir, onSort, className }: {
  label: string; sortKey?: SortKey; active?: boolean; dir?: "asc" | "desc";
  onSort?: (k: SortKey) => void; className?: string;
}) {
  return (
    <th
      className={`px-3 py-2.5 text-left text-[10px] font-bold text-slate-400 uppercase tracking-widest select-none whitespace-nowrap ${sortKey ? "cursor-pointer hover:text-slate-600" : ""} ${className || ""}`}
      onClick={() => sortKey && onSort?.(sortKey)}
    >
      <span className="flex items-center gap-1">
        {t(label)}
        {sortKey && (
          <span className={active ? "text-red-500" : "text-slate-200"}>
            {active && dir === "asc" ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </span>
        )}
      </span>
    </th>
  );
}

function PaginationBar({ currentPage, totalPages, onPageChange, totalItems, pageSize }: {
  currentPage: number; totalPages: number; onPageChange: (page: number) => void;
  totalItems: number; pageSize: number;
}) {
  if (totalPages <= 1) return null;
  const pageSet = new Set<number>([1, totalPages]);
  for (let p = currentPage - 1; p <= currentPage + 1; p++) if (p > 1 && p < totalPages) pageSet.add(p);
  const sorted = [...pageSet].sort((a, b) => a - b);
  const items: (number | "...")[] = [];
  let prev = 0;
  for (const p of sorted) { if (prev && p - prev > 1) items.push("..."); items.push(p); prev = p; }
  const from = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const to = Math.min(currentPage * pageSize, totalItems);

  return (
    <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-slate-100 bg-white text-xs shrink-0">
      <span className="text-slate-400">{from}–{to}{" "}{t("de")}{" "}{totalItems}</span>
      <div className="flex items-center gap-1">
        <button onClick={() => onPageChange(Math.max(1, currentPage - 1))} disabled={currentPage === 1}
          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none transition-colors">
          <ChevronLeft size={13} />
        </button>
        {items.map((p, i) => p === "..." ? (
          <span key={`e-${i}`} className="w-7 h-7 flex items-center justify-center text-slate-300 select-none">…</span>
        ) : (
          <button key={p} onClick={() => onPageChange(p)}
            className={`w-7 h-7 flex items-center justify-center rounded-md text-xs font-semibold transition-colors ${p === currentPage ? "bg-red-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
            {p}
          </button>
        ))}
        <button onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))} disabled={currentPage === totalPages}
          className="w-7 h-7 flex items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30 disabled:pointer-events-none transition-colors">
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}

// ── Panel lateral con la ficha de la fila elegida ────────────
function PanelFicha({ p, singular, uso, tambienCliente, onCerrar, onModificar, onCorreo }: {
  p: Profesional; singular: string; uso?: { abiertos: number; total: number }; tambienCliente?: ClienteRef;
  onCerrar: () => void; onModificar: () => void; onCorreo: () => void;
}) {
  const col = [p.colegio, p.num_colegiado ? `${t("Nº")} ${p.num_colegiado}` : ""].filter(Boolean).join(" · ");
  const dir = direccionDe(p);
  const telefonos = ([["phone_1", "Teléfono"], ["mobile", "Móvil"], ["phone_2", "Teléfono 2"], ["phone_3", "Teléfono 3"]] as const)
    .filter(([k]) => p[k]);
  const ibanOk = p.cuenta_consignaciones ? ibanValido(p.cuenta_consignaciones) : null;
  const web = p.website ? (/^https?:\/\//i.test(p.website) ? p.website : `https://${p.website}`) : "";
  const Fila = ({ icon: I, children }: { icon: any; children: React.ReactNode }) => (
    <div className="flex items-start gap-2.5 text-xs text-slate-700"><I size={13} className="text-slate-400 mt-0.5 shrink-0" /><div className="min-w-0 flex-1 break-words">{children}</div></div>
  );
  return (
    <aside className="w-[340px] shrink-0 border-l border-slate-200 bg-slate-50/50 flex flex-col min-h-0 animate-card-in" aria-label={t("Ficha")}>
      <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-start gap-3">
        <div className="h-10 w-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center text-sm font-bold shrink-0">
          {((p.first_name || "?")[0] || "?").toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-slate-900 leading-tight break-words">{nombreDe(p)}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {singular}{p.estado === "Baja" && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-red-50 text-red-600 text-[10px] font-bold">{t("Baja")}</span>}
            {p.turno_oficio && <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px] font-bold">{t("Turno de oficio")}</span>}
          </p>
        </div>
        <button type="button" onClick={onCerrar} title={t("Cerrar")} className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={14} /></button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 flex flex-col gap-5">
        {tambienCliente && (
          <div className="peligro text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex items-start gap-2">
            <AlertTriangle size={13} className="mt-0.5 shrink-0" />
            <span>
              {tambienCliente.por === "nif" ? t("Tiene el mismo NIF que un cliente del despacho:") : t("Se llama igual que un cliente del despacho:")}{" "}
              <Link to={`/dashboard/clientes/${tambienCliente.id}`} className="font-semibold underline">{tambienCliente.nombre}{tambienCliente.numero ? ` (#${tambienCliente.numero})` : ""}</Link>.{" "}
              {t("Revisa si hay conflicto de intereses.")}
            </span>
          </div>
        )}
        {(col || p.codigo_repre || p.especialidad || p.nif_cif) && (
          <section className="flex flex-col gap-2">
            {col && <Fila icon={Landmark}>{col}</Fila>}
            {p.codigo_repre && <Fila icon={Landmark}><span className="text-slate-400">{t("Código REPRE")}:</span> {p.codigo_repre}</Fila>}
            {p.especialidad && <Fila icon={Landmark}><span className="text-slate-400">{t("Especialidad")}:</span> {p.especialidad}</Fila>}
            {p.nif_cif && <Fila icon={FileText}><span className="text-slate-400">{t("NIF / CIF")}:</span> {p.nif_cif}</Fila>}
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Contacto")}</h4>
          {p.email && (
            <Fila icon={Mail}>
              <button type="button" onClick={onCorreo} className="text-left text-slate-700 hover:text-red-600 hover:underline break-all" title={t("Escribirle desde el correo de Dominica")}>{p.email}</button>
            </Fila>
          )}
          {telefonos.map(([k, et]) => (
            <Fila key={k} icon={Phone}><a href={telHref(p[k] as string)} className="hover:text-red-600 hover:underline">{p[k]}</a> <span className="text-slate-400">· {t(et)}</span></Fila>
          ))}
          {p.fax && <Fila icon={Phone}>{p.fax} <span className="text-slate-400">· {t("Fax")}</span></Fila>}
          {web && <Fila icon={Globe}><a href={web} target="_blank" rel="noopener noreferrer" className="hover:text-red-600 hover:underline break-all">{p.website}</a></Fila>}
          {p.despacho && <Fila icon={Building2}>{p.despacho}</Fila>}
          {dir && (
            <Fila icon={MapPin}>
              {dir}{" "}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(dir)}`} target="_blank" rel="noopener noreferrer" className="text-[11px] text-slate-400 hover:text-red-600 hover:underline whitespace-nowrap">{t("Ver en el mapa")}</a>
            </Fila>
          )}
          {sinContacto(p) && (
            <p className="text-xs text-amber-700 flex items-center gap-1.5"><AlertTriangle size={12} />{t("No tiene correo ni teléfono.")}{" "}
              <button type="button" onClick={onModificar} className="font-semibold underline">{t("Completar")}</button></p>
          )}
        </section>

        {p.tipo === "PROCURADOR" && (
          <section className="flex flex-col gap-2">
            <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{t("Cuenta de consignaciones")}</h4>
            {p.cuenta_consignaciones ? (
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs text-slate-800">{formatearIban(p.cuenta_consignaciones)}</span>
                <button type="button" onClick={() => copiarTexto(formatearIban(p.cuenta_consignaciones!), t("Cuenta copiada"))} title={t("Copiar")} className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-white"><Copy size={12} /></button>
              </div>
            ) : <p className="text-xs text-slate-400">{t("Sin cuenta guardada")}</p>}
            {ibanOk === false && <p className="text-[11px] text-amber-700 flex items-center gap-1"><AlertTriangle size={11} />{t("El IBAN no parece correcto: revisa los dígitos.")}</p>}
          </section>
        )}

        {p.notes && (
          <section className="flex flex-col gap-2">
            <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1"><StickyNote size={11} />{t("Notas")}</h4>
            <p className="text-xs text-slate-700 whitespace-pre-wrap">{p.notes}</p>
          </section>
        )}

        <section className="flex flex-col gap-2">
          <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1">
            <FolderOpen size={11} />{t("Expedientes")}
            {uso && <span className="normal-case tracking-normal font-semibold text-slate-500">· {t("{a} abiertos de {n}", { a: uso.abiertos, n: uso.total })}</span>}
          </h4>
          <ExpedientesDeFicha fichaId={p.id} compacto />
        </section>
      </div>

      <div className="px-4 py-3 border-t border-slate-200 bg-white flex items-center gap-2">
        <button type="button" onClick={onModificar} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"><Edit3 size={12} />{t("Modificar")}</button>
        <button type="button" onClick={() => copiarTexto(datosParaCopiar(p, singular), t("Datos copiados"))} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50"><Copy size={12} />{t("Copiar datos")}</button>
      </div>
    </aside>
  );
}

// ── Nombres que están en expedientes y no tienen ficha ──────
function ModalSinFicha({ tipo, sinFicha, onCerrar, onCreada }: {
  tipo: TipoDirectorio; sinFicha: Uso["sinFicha"]; onCerrar: () => void; onCreada: (id: string) => void;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const [creando, setCreando] = useState<string | null>(null);
  const [hechas, setHechas] = useState<Record<string, string>>({});
  const crear = async (nombre: string) => {
    setCreando(nombre);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch("/api/directorio", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ tipo, first_name: nombre, evitarDuplicado: true }),
      });
      const d = await safeJson(res);
      // 409 = otra persona la acaba de crear: vale igual
      if (!res.ok && !(res.status === 409 && d?.duplicado)) throw new Error(d?.error || t("No se pudo crear la ficha"));
      setHechas(h => ({ ...h, [nombre]: d.data.id }));
      onCreada(d.data.id);
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo crear la ficha"));
    } finally {
      setCreando(null);
    }
  };
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/40 backdrop-blur-sm px-4" onClick={onCerrar}>
      <div className="w-full max-w-lg max-h-[80vh] flex flex-col rounded-2xl bg-white border border-slate-200 shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="px-5 py-4 border-b border-slate-100 flex items-start gap-3">
          <div className="flex-1">
            <h3 className="text-base font-bold text-slate-900">{t("En expedientes, pero sin ficha")}</h3>
            <p className="text-xs text-slate-500 mt-1">{t("Estos nombres están escritos en algún expediente y no hay ficha con ese nombre. Crea la ficha para tener a mano sus datos y ver todos sus expedientes juntos.")}</p>
          </div>
          <button type="button" onClick={onCerrar} className="p-1 rounded text-slate-400 hover:text-slate-700"><X size={15} /></button>
        </div>
        <ul className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
          {sinFicha.map(s => (
            <li key={s.nombre} className="px-5 py-2.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-800 truncate">{s.nombre}
                  {s.tambienCliente && <span title={t("Se llama igual que un cliente del despacho: revisa si hay conflicto de intereses")} className="ml-1.5 px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">{t("También es cliente")}</span>}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {s.expedientes === 1 ? t("1 expediente") : t("{n} expedientes", { n: s.expedientes })} · {s.roles.map(r => t(r)).join(" · ")}
                </p>
              </div>
              {hechas[s.nombre] ? (
                <button type="button" onClick={() => navigate(`/dashboard/${BASE_PATH[tipo]}/${hechas[s.nombre]}/edit`)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline"><Check size={12} />{t("Completar datos")}</button>
              ) : (
                <button type="button" disabled={!!creando} onClick={() => void crear(s.nombre)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                  {creando === s.nombre ? <Loader2 size={12} className="animate-spin" /> : <UserPlus size={12} />}{t("Crear ficha")}
                </button>
              )}
            </li>
          ))}
        </ul>
        <div className="px-5 py-3 border-t border-slate-100 text-[11px] text-slate-400">
          {t("Si es la misma persona escrita de otra forma, corrige el nombre en el expediente en vez de crear otra ficha.")}
        </div>
      </div>
    </div>
  );
}

export default function DirectorioProfesionales({ tipo, title, singular, desc }: {
  tipo: TipoDirectorio;
  title: string;
  singular: string;
  desc: string;
}) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const base = BASE_PATH[tipo];
  const Icon = tipo === "PROCURADOR" ? Scale : tipo === "CONTRARIO" ? UserX : Gavel;
  const storageKey = `directorio-${base}-visible-columns`;

  const columnsForTipo = useMemo(
    () => ALL_COLUMNS
      .filter(c => (!c.tipoOnly || c.tipoOnly === tipo) && !(c.soloProfesional && tipo === "CONTRARIO"))
      .map(c => (c.key === "name" && tipo === "CONTRARIO" ? { ...c, label: "Nombre / Razón social" } : c)),
    [tipo]
  );

  const [items, setItems]       = useState<Profesional[]>([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [refreshSpin, setRefreshSpin] = useState(false);
  const [search, setSearch]     = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [sortKey, setSortKey]   = useState<SortKey>("nombre");
  const [sortDir, setSortDir]   = useState<"asc" | "desc">("asc");
  const [currentPage, setCurrentPage] = useState(1);
  const [deleteTarget, setDeleteTarget] = useState<Profesional | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [uso, setUso] = useState<Uso | null>(null);
  const [verSinFicha, setVerSinFicha] = useState(false);
  const [visibleKeys, setVisibleKeys] = useState<ColumnKey[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as ColumnKey[];
        const valid = new Set(columnsForTipo.map(c => c.key));
        const filtered = parsed.filter(k => valid.has(k));
        // La columna «Expedientes» es nueva: se añade a quien ya tenía columnas guardadas
        if (filtered.length && !filtered.includes("expedientes") && !localStorage.getItem(`${storageKey}-exp`)) filtered.splice(1, 0, "expedientes");
        if (filtered.length) return filtered;
      }
    } catch {}
    return (tipo === "CONTRARIO" ? DEFAULT_VISIBLE_CONTRARIO : DEFAULT_VISIBLE).filter(k => columnsForTipo.some(c => c.key === k));
  });

  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify(visibleKeys));
    localStorage.setItem(`${storageKey}-exp`, "1");
  }, [visibleKeys, storageKey]);

  const visibleSet = useMemo(() => new Set(visibleKeys), [visibleKeys]);
  const availableColumnItems = useMemo(
    () => columnsForTipo.filter(c => !visibleSet.has(c.key)).map(c => ({ key: c.key, label: t(c.label) })),
    [columnsForTipo, visibleSet]
  );
  const visibleColumnItems = useMemo(
    () => columnsForTipo.filter(c => visibleSet.has(c.key)).map(c => ({ key: c.key, label: t(c.label) })),
    [columnsForTipo, visibleSet]
  );
  const orderedVisibleColumns = useMemo(
    () => columnsForTipo.filter(c => visibleSet.has(c.key)),
    [columnsForTipo, visibleSet]
  );

  // modo "inicial": pantalla de carga; "buscar": solo el aviso pequeño junto al
  // buscador (antes cada letra cambiaba toda la pantalla por la de carga y el
  // buscador perdía el foco: solo se podía escribir una letra). Solo se aplica
  // la última respuesta (las búsquedas se pisan).
  const ultimaPeticion = useRef(0);
  const [buscando, setBuscando] = useState(false);
  const load = useCallback(async (q = "", modo: "inicial" | "buscar" | "refrescar" | "silencio" = "inicial") => {
    const id = ++ultimaPeticion.current;
    if (modo === "buscar") setBuscando(true); else if (modo === "refrescar") setRefreshSpin(true); else if (modo === "inicial") setLoading(true);
    setError("");
    try {
      const token = await getToken({ skipCache: true });
      const params = new URLSearchParams({ tipo });
      if (q.trim()) params.set("q", q.trim());
      const res = await fetch(`/api/directorio?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d.error || t("Error {status}", { status: res.status }));
      if (id === ultimaPeticion.current) setItems(d.data || []);
    } catch (e: any) {
      if (id === ultimaPeticion.current) setError(e.message || t("Error al cargar el directorio"));
    } finally {
      if (id === ultimaPeticion.current) { setLoading(false); setBuscando(false); setRefreshSpin(false); }
    }
  }, [getToken, tipo]);

  // En cuántos expedientes aparece cada ficha (y los nombres sin ficha)
  const loadUso = useCallback(async () => {
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/directorio/uso?tipo=${tipo}`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (res.ok) setUso({ porFicha: d.porFicha || {}, tambienCliente: d.tambienCliente || {}, sinFicha: d.sinFicha || [] });
    } catch { /* la lista funciona igual sin el recuento */ }
  }, [getToken, tipo]);

  useEffect(() => { load(); loadUso(); }, [load, loadUso]);
  const primeraBusqueda = useRef(true);
  useEffect(() => {
    // La carga inicial ya la hace el efecto de arriba: no pedir la lista dos veces
    if (primeraBusqueda.current) { primeraBusqueda.current = false; return; }
    const tm = setTimeout(() => { load(search, "buscar"); setCurrentPage(1); }, 300);
    return () => clearTimeout(tm);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // Ctrl+F (o Cmd+F) lleva al buscador, como indica la barra de abajo
  const buscadorRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        buscadorRef.current?.focus();
        buscadorRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleSort = (k: SortKey) => {
    if (k === sortKey) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortKey(k); setSortDir(k === "expedientes" ? "desc" : "asc"); }
  };

  // Filtros: estado (Alta / Baja), vista rápida y colegio. Se cuentan sobre lo que ha traído la búsqueda.
  const [filtroEstado, setFiltroEstado] = useState<"todos" | "Alta" | "Baja">("todos");
  const [filtroRapido, setFiltroRapido] = useState<FiltroRapido>("todos");
  const [filtroColegio, setFiltroColegio] = useState("");
  const usoDe = useCallback((p: Profesional) => uso?.porFicha[p.id] || { abiertos: 0, total: 0 }, [uso]);
  const pasaRapido = useCallback((p: Profesional, f: FiltroRapido) => {
    switch (f) {
      case "con_exp": return usoDe(p).abiertos > 0;
      case "sin_exp": return usoDe(p).total === 0;
      case "incompletos": return sinContacto(p);
      case "turno": return !!p.turno_oficio;
      case "sin_nif": return !String(p.nif_cif || "").trim();
      case "cliente": return !!uso?.tambienCliente[p.id];
      default: return true;
    }
  }, [usoDe, uso]);
  const nBaja = useMemo(() => items.filter(i => i.estado === "Baja").length, [items]);
  const colegios = useMemo(() => [...new Set(items.map(i => (i.colegio || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [items]);
  const rapidos: { k: FiltroRapido; label: string; title: string }[] = useMemo(() => [
    { k: "todos", label: t("Todos"), title: "" },
    { k: "con_exp", label: t("Con expedientes abiertos"), title: t("Aparecen en algún expediente abierto") },
    { k: "sin_exp", label: t("Sin expedientes"), title: t("No aparecen en ningún expediente") },
    { k: "incompletos", label: t("Sin correo ni teléfono"), title: t("Fichas a las que les faltan los datos de contacto") },
    ...(tipo === "ABOGADO" ? [{ k: "turno" as FiltroRapido, label: t("Turno de oficio"), title: "" }] : []),
    ...(tipo === "CONTRARIO" ? [
      { k: "sin_nif" as FiltroRapido, label: t("Sin NIF"), title: t("Hace falta para la demanda") },
      { k: "cliente" as FiltroRapido, label: t("También son clientes"), title: t("Coinciden con un cliente del despacho por NIF o por nombre: revisa si hay conflicto de intereses") },
    ] : []),
  ], [tipo]);
  const nRapido = (k: FiltroRapido) => items.filter(i => pasaRapido(i, k)).length;

  const sorted = useMemo(() => {
    const arr = items.filter(i =>
      (filtroEstado === "todos" || (filtroEstado === "Baja" ? i.estado === "Baja" : i.estado !== "Baja"))
      && pasaRapido(i, filtroRapido)
      && (!filtroColegio || (i.colegio || "").trim() === filtroColegio));
    const dirMul = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      if (sortKey === "expedientes") {
        const d = (usoDe(a).abiertos - usoDe(b).abiertos) || (usoDe(a).total - usoDe(b).total);
        if (d) return d * dirMul;
        return nombreDe(a).localeCompare(nombreDe(b), "es");
      }
      const av = sortKey === "nombre" ? nombreDe(a) : (a.colegio || "");
      const bv = sortKey === "nombre" ? nombreDe(b) : (b.colegio || "");
      return av.localeCompare(bv, "es") * dirMul;
    });
    return arr;
  }, [items, sortKey, sortDir, filtroEstado, filtroRapido, filtroColegio, pasaRapido, usoDe]);

  const hayFiltros = !!search || filtroEstado !== "todos" || filtroRapido !== "todos" || !!filtroColegio;
  const limpiarFiltros = () => { setSearch(""); setFiltroEstado("todos"); setFiltroRapido("todos"); setFiltroColegio(""); setCurrentPage(1); };

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  useEffect(() => { if (currentPage > totalPages) setCurrentPage(1); }, [totalPages, currentPage]);
  const paged = useMemo(() => sorted.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE), [sorted, currentPage]);

  const selectedItem = items.find(i => i.id === selected) || null;
  const irAFicha = (id: string) => navigate(`/dashboard/${base}/${id}/edit`);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/directorio/${deleteTarget.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
      // Antes se quitaba de la lista aunque el servidor no lo hubiera borrado
      if (!res.ok && res.status !== 404) {
        const d = await safeJson(res).catch(() => ({} as any));
        throw new Error(d?.error || t("Error {status}", { status: res.status }));
      }
      setItems(prev => prev.filter(i => i.id !== deleteTarget.id));
      setSelected(prev => prev === deleteTarget.id ? null : prev);
      setDeleteTarget(null);
      aviso.ok(t("Enviado a la papelera de Base de datos"));
      void loadUso();
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo eliminar"));
    } finally {
      setDeleting(false);
    }
  };

  // Baja = deja de ofrecerse al elegir, pero la ficha y sus datos se quedan (antes
  // el único botón era «Eliminar»; dar de baja había que hacerlo dentro de la ficha).
  const cambiarEstado = async (p: Profesional, estado: "Alta" | "Baja") => {
    if (estado === "Baja" && !(await confirmar({
      titulo: t("¿Dar de baja a {n}?", { n: nombreDe(p) }),
      mensaje: t("La ficha se queda con todos sus datos y sus expedientes no cambian. Se puede reactivar cuando quieras."),
      confirmar: t("Dar de baja"),
    }))) return;
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch(`/api/directorio/${p.id}/estado`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ estado }),
      });
      const d = await safeJson(res);
      if (!res.ok) throw new Error(d?.error || t("No se pudo guardar"));
      setItems(prev => prev.map(i => i.id === p.id ? { ...i, ...d.data } : i));
      aviso.ok(estado === "Baja" ? t("Dado de baja") : t("Reactivado"));
    } catch (e: any) {
      aviso.error(e?.message || t("No se pudo guardar"));
    }
  };

  const abrirCorreo = (p: Profesional, extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ compose: "1", ...(p.email ? { to: p.email } : {}), ...extra });
    navigate(`/dashboard/correo?${params.toString()}`);
  };

  const exportarExcel = () => {
    const cols = orderedVisibleColumns;
    const valor = (p: Profesional, k: ColumnKey): string => {
      if (k === "name") return nombreDe(p);
      if (k === "expedientes") { const u = usoDe(p); return `${u.abiertos}/${u.total}`; }
      if (k === "turno_oficio") return p.turno_oficio ? t("Sí") : "";
      if (k === "estado") return t(p.estado || "Alta");
      return String((p as any)[k] ?? "");
    };
    const filas = [cols.map(c => t(c.label)), ...sorted.map(p => cols.map(c => valor(p, c.key)))];
    const csv = filas.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = "data:text/csv;charset=utf-8,%EF%BB%BF" + encodeURIComponent(csv);
    a.download = `${base}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  };

  const initials = (p: Profesional) => ((p.first_name || "?")[0] || "?").toUpperCase();
  const turnoOficioCount = tipo === "ABOGADO" ? items.filter(i => i.turno_oficio).length : 0;
  const conAbiertos = uso ? items.filter(i => (uso.porFicha[i.id]?.abiertos || 0) > 0).length : 0;

  if (loading) return (
    <div className="w-full min-h-[60vh] flex flex-col items-center justify-center gap-4">
      <Spinner size="xl" label={t("Cargando {desc}...", { desc: desc })} />
    </div>
  );

  if (error) return (
    <div className="w-full min-h-[60vh] flex flex-col items-center justify-center p-10">
      <ConnectionErrorBanner error={error} onRetry={() => load(search)} title={t("No se han podido cargar los {desc}", { desc: desc })} />
    </div>
  );

  const sel = selectedItem;
  const telSel = sel ? telefonoDe(sel) : "";

  return (
    <div className="h-full min-h-0 flex flex-col overflow-hidden animate-page-in">

      {/* ── CABECERA ─────────────────────────────────────────── */}
      <div className="px-6 lg:px-8 py-5 border-b border-slate-200 bg-white flex-shrink-0 z-10 animate-card-in">
        <div className="flex items-center gap-3 min-w-0">
          <div className="shrink-0 flex items-center justify-center w-10 h-10 rounded-xl bg-red-50 border border-red-100">
            <Icon size={18} className="text-red-600" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-extrabold text-slate-900 leading-tight">{title}</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              <span className="font-semibold text-slate-700">{items.length}</span> {desc}
              {uso && <> {" · "}<span className="font-semibold text-slate-700">{conAbiertos}</span>{" "}{t("con expedientes abiertos")}</>}
              {tipo === "ABOGADO" && (
                <> {" · "}<span className="font-semibold text-emerald-600">{turnoOficioCount}</span>{" "}{t("en turno de oficio")}</>
              )}
            </p>
          </div>
          <button
            onClick={() => { void load(search, "refrescar"); void loadUso(); }}
            title={t("Refrescar datos")}
            className="ml-auto shrink-0 p-2 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50 transition-all"
          >
            <RefreshCw size={14} className={refreshSpin ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* ── BARRA DE HERRAMIENTAS ───────────────────────────────── */}
      <div className="px-6 py-2.5 border-b border-slate-200 bg-slate-50 flex items-center flex-shrink-0 z-10 overflow-x-auto animate-card-in-1">
        <div className="flex items-center gap-1.5 min-w-max pb-0.5">
          <ToolBtn icon={Plus} label={t("Nuevo")} primary onClick={() => navigate(`/dashboard/${base}/new`)} />
          <ToolBtn icon={Edit3} label={t("Modificar")} disabled={!sel} onClick={() => sel && irAFicha(sel.id)} />
          {sel?.estado === "Baja"
            ? <ToolBtn icon={UserCheck} label={t("Reactivar")} onClick={() => void cambiarEstado(sel, "Alta")} />
            : <ToolBtn icon={UserMinus} label={t("Baja")} danger disabled={!sel} onClick={() => sel && void cambiarEstado(sel, "Baja")}
                title={t("Dar de baja: la ficha se queda, pero deja de estar activa")} />}

          <div className="w-px h-5 bg-slate-200 mx-1" />

          <MenuBtn icon={Mail} label={t("Correo")} disabled={!sel?.email} items={sel ? [
            { label: t("Nuevo correo"), icon: Mail, onClick: () => abrirCorreo(sel) },
            { label: t("Con plantilla"), icon: FileText, onClick: () => abrirCorreo(sel, { open_templates: "1" }) },
          ] : []} />
          <ToolBtn icon={Phone} label={t("Llamar")} disabled={!telSel} title={telSel ? t("Llamar al {n}", { n: telSel }) : t("No tiene teléfono")}
            onClick={() => { if (telSel) window.location.href = telHref(telSel); }} />
          <ToolBtn icon={Copy} label={t("Copiar datos")} disabled={!sel} title={t("Copia nombre, colegio, dirección y contacto para pegarlos en un escrito o un correo")}
            onClick={() => sel && void copiarTexto(datosParaCopiar(sel, singular), t("Datos copiados"))} />

          <div className="w-px h-5 bg-slate-200 mx-1" />

          <ToolBtn icon={FileSpreadsheet} label={t("Excel")} disabled={!sorted.length} title={t("Descarga la lista tal como la ves (filtros y columnas)")} onClick={exportarExcel} />
          <MenuBtn icon={MoreHorizontal} label={t("Más")} items={[
            { label: t("Elegir columnas"), icon: SlidersHorizontal, onClick: () => setShowColumnModal(true) },
            { label: t("Duplicar"), icon: CopyPlus, disabled: !sel, title: t("Nueva ficha con los mismos datos de despacho y contacto"),
              onClick: () => sel && navigate(`/dashboard/${base}/new`, { state: { copiaDe: sel } }) },
            ...(uso && uso.sinFicha.length ? [{ label: t("Nombres en expedientes sin ficha ({n})", { n: uso.sinFicha.length }), icon: UserPlus, onClick: () => setVerSinFicha(true) }] : []),
            "sep",
            { label: t("Eliminar (a la papelera)"), icon: Trash2, danger: true, disabled: !sel, onClick: () => sel && setDeleteTarget(sel) },
          ]} />
        </div>
      </div>

      {/* ── FILTROS / BÚSQUEDA ──────────────────────────────────── */}
      <div className="px-6 py-2 border-b border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3 flex-shrink-0 z-10">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            {buscando
              ? <Loader2 size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-red-400 animate-spin" />
              : <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />}
            <input
              ref={buscadorRef}
              value={search}
              onChange={e => setSearch(e.target.value)}
              onKeyDown={e => { if (e.key === "Escape" && search) { e.preventDefault(); setSearch(""); } }}
              placeholder={tipo === "CONTRARIO" ? t("Nombre, NIF, correo o teléfono…") : t("Nombre, colegio, nº, correo, teléfono…")}
              aria-label={t("Buscar")}
              className="w-64 pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-red-400 focus:ring-1 focus:ring-red-100 placeholder:text-slate-300"
            />
            {search && (
              <button onClick={() => { setSearch(""); buscadorRef.current?.focus(); }} title={t("Borrar búsqueda")} className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-300 hover:text-slate-500">
                <X size={11} />
              </button>
            )}
          </div>
          {/* Vistas rápidas */}
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={t("Vistas rápidas")}>
            {rapidos.map(r => {
              const n = r.k === "todos" ? null : nRapido(r.k);
              if ((r.k === "con_exp" || r.k === "sin_exp" || r.k === "cliente") && !uso) return null;
              if (r.k === "cliente" && n === 0) return null;
              return (
                <button key={r.k} type="button" title={r.title} aria-pressed={filtroRapido === r.k}
                  onClick={() => { setFiltroRapido(r.k); setCurrentPage(1); }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${filtroRapido === r.k ? "bg-red-50 border-red-200 text-red-700" : "bg-white border-slate-200 text-slate-500 hover:text-slate-700 hover:border-slate-300"}`}>
                  {r.label}{n !== null ? ` · ${n}` : ""}
                </button>
              );
            })}
          </div>
          {/* Estado: Alta / Baja */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="group" aria-label={t("Estado")}>
            {([["todos", t("Todos")], ["Alta", t("Alta")], ["Baja", t("Baja")]] as const).map(([k, lbl]) => (
              <button key={k} type="button" onClick={() => { setFiltroEstado(k); setCurrentPage(1); }} aria-pressed={filtroEstado === k}
                className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${filtroEstado === k ? "bg-white text-red-600 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>
                {lbl}{k === "Baja" && nBaja > 0 ? ` (${nBaja})` : ""}
              </button>
            ))}
          </div>
          {tipo !== "CONTRARIO" && colegios.length > 1 && (
            <select value={filtroColegio} onChange={e => { setFiltroColegio(e.target.value); setCurrentPage(1); }} aria-label={t("Colegio")}
              className="max-w-[220px] px-2 py-1.5 text-[11px] border border-slate-200 rounded-lg bg-white text-slate-600 focus:outline-none focus:border-red-400">
              <option value="">{t("Todos los colegios")}</option>
              {colegios.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          {hayFiltros && (
            <button type="button" onClick={limpiarFiltros} className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-red-600">
              <X size={11} />{t("Limpiar")}
            </button>
          )}
        </div>
        <span className="text-xs text-slate-400 whitespace-nowrap">
          {sorted.length !== items.length && <>{sorted.length} {t("de")} </>}
          {items.length} {items.length === 1 ? t("registro") : t("registros")}
        </span>
      </div>

      {/* Nombres escritos en expedientes que no tienen ficha */}
      {uso && uso.sinFicha.length > 0 && !hayFiltros && (
        <div className="px-6 py-2 border-b border-slate-200 bg-slate-50 text-xs text-slate-600 flex items-center gap-2 flex-shrink-0">
          <UserPlus size={13} className="text-slate-400" />
          <span>
            {uso.sinFicha.length === 1
              ? t("1 nombre aparece en expedientes y no tiene ficha.")
              : t("{n} nombres aparecen en expedientes y no tienen ficha.", { n: uso.sinFicha.length })}
          </span>
          <button type="button" onClick={() => setVerSinFicha(true)} className="font-semibold text-red-600 hover:underline">{t("Revisar")}</button>
        </div>
      )}

      {/* ── TABLA + FICHA ─────────────────────────────────────── */}
      <div className="flex-1 min-h-0 flex">
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full text-left text-sm min-w-[760px]">
              <thead className="bg-slate-50 border-b border-slate-100 sticky top-0 z-10">
                <tr>
                  {orderedVisibleColumns.map(col => (
                    col.key === "name" ? (
                      <Th key={col.key} label={col.label} sortKey="nombre" active={sortKey === "nombre"} dir={sortDir} onSort={handleSort} />
                    ) : col.key === "colegio" ? (
                      <Th key={col.key} label={col.label} sortKey="colegio" active={sortKey === "colegio"} dir={sortDir} onSort={handleSort} />
                    ) : col.key === "expedientes" ? (
                      <Th key={col.key} label={col.label} sortKey="expedientes" active={sortKey === "expedientes"} dir={sortDir} onSort={handleSort} />
                    ) : (
                      <Th key={col.key} label={col.label} />
                    )
                  ))}
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={orderedVisibleColumns.length} className="py-20 text-center">
                      <div className="flex flex-col items-center gap-3 text-slate-400">
                        <Icon size={36} className="opacity-15" />
                        <p className="font-medium text-sm">
                          {hayFiltros ? t("No hay registros que coincidan con la búsqueda") : t("No hay registros todavía")}
                        </p>
                        {hayFiltros && (
                          <button onClick={limpiarFiltros} className="text-red-600 text-xs font-bold hover:underline">{t("Quitar filtros")}</button>
                        )}
                        {!hayFiltros && (
                          <button onClick={() => navigate(`/dashboard/${base}/new`)} className="text-red-600 text-xs font-bold hover:underline">{t("+ Crear")}{" "}{tipo === "CONTRARIO" ? t("la primera") : t("el primer")} {singular.toLowerCase()}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : paged.map((p, rowIdx) => {
                  const isSelected = selected === p.id;
                  const u = usoDe(p);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => setSelected(isSelected ? null : p.id)}
                      onDoubleClick={() => irAFicha(p.id)}
                      className={`border-b border-slate-50 cursor-pointer transition-colors group${rowIdx < 12 ? " anim-fade-up" : ""} ${
                        isSelected ? "bg-red-50 border-l-2 border-l-red-500" : "hover:bg-slate-50/80"
                      } ${p.estado === "Baja" ? "opacity-60" : ""}`}
                      style={rowIdx < 12 ? { animationDelay: `${rowIdx * 35}ms` } : undefined}
                    >
                      {orderedVisibleColumns.map(col => (
                        col.key === "name" ? (
                          <td key={col.key} className="px-3 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className={`h-9 w-9 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 ${isSelected ? "bg-red-200 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                                {initials(p)}
                              </div>
                              <div className="min-w-0">
                                <p className={`font-semibold leading-tight truncate ${isSelected ? "text-red-700" : "text-slate-800"}`}>{nombreDe(p)}
                                  {uso?.tambienCliente[p.id] && <span title={t("También es cliente del despacho")} className="ml-1.5 align-middle px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">{t("Cliente")}</span>}
                                </p>
                                {p.despacho && tipo !== "CONTRARIO" && <p className="text-[11px] text-slate-400 truncate">{p.despacho}</p>}
                              </div>
                            </div>
                          </td>
                        ) : col.key === "expedientes" ? (
                          <td key={col.key} className="px-3 py-3 whitespace-nowrap">
                            {!uso ? <span className="text-slate-300">…</span>
                              : u.total === 0 ? <span className="text-slate-300">—</span>
                              : <span title={t("{a} abiertos de {n}", { a: u.abiertos, n: u.total })} className="text-xs">
                                  <span className={`font-bold ${u.abiertos ? "text-slate-800" : "text-slate-400"}`}>{u.abiertos}</span>
                                  <span className="text-slate-400"> {t("abiertos")} · {u.total}</span>
                                </span>}
                          </td>
                        ) : (
                          <td key={col.key} className="px-3 py-3 text-slate-500 truncate max-w-[220px]">
                            {cellValue(p, col.key)}
                          </td>
                        )
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationBar currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} totalItems={sorted.length} pageSize={PAGE_SIZE} />
        </div>

        {sel && (
          <PanelFicha p={sel} singular={singular} uso={uso?.porFicha[sel.id]} tambienCliente={uso?.tambienCliente[sel.id]}
            onCerrar={() => setSelected(null)} onModificar={() => irAFicha(sel.id)} onCorreo={() => abrirCorreo(sel)} />
        )}
      </div>

      {/* ── BARRA DE ESTADO INFERIOR ─────────────────────────── */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-2 border-t border-slate-100 bg-slate-50/60 text-[11px] text-slate-500 shrink-0 overflow-x-auto">
        <span className="whitespace-nowrap">
          <span className="font-semibold text-slate-700">{title}:</span>{" "}
          <span className="font-mono">{items.length.toLocaleString("es-ES")}</span>
        </span>
        {tipo === "ABOGADO" && (
          <span className="whitespace-nowrap">
            <span className="font-semibold text-emerald-600">{t("Turno de oficio:")}</span>{" "}
            <span className="font-mono">{turnoOficioCount.toLocaleString("es-ES")}</span>
          </span>
        )}
        <span className="ml-auto text-slate-300 whitespace-nowrap hidden lg:inline">{t("Clic para ver la ficha · Doble clic para modificar · Ctrl+F para buscar")}</span>
      </div>

      <ColumnVisibilityModal
        open={showColumnModal}
        title={t("Columnas de {title}", { title: title })}
        sourceLabel={t("Disponibles")}
        targetLabel={t("Visibles")}
        availableItems={availableColumnItems}
        visibleItems={visibleColumnItems}
        onMoveToVisible={(keys) => setVisibleKeys(prev => [...prev, ...keys.filter(k => !prev.includes(k as ColumnKey)) as ColumnKey[]])}
        onMoveToAvailable={(keys) => setVisibleKeys(prev => prev.filter(k => !keys.includes(k)))}
        onMoveAllToVisible={() => setVisibleKeys(columnsForTipo.map(c => c.key))}
        onMoveAllToAvailable={() => setVisibleKeys([])}
        onClose={() => setShowColumnModal(false)}
      />

      {verSinFicha && uso && (
        <ModalSinFicha tipo={tipo} sinFicha={uso.sinFicha} onCerrar={() => { setVerSinFicha(false); void loadUso(); }}
          onCreada={() => { void load(search, "silencio"); }} />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/40 backdrop-blur-sm px-4" onClick={() => setDeleteTarget(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 shadow-2xl p-6" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-bold text-slate-900">{t("¿Eliminar")}{" "}{singular.toLowerCase()}?</h3>
            <p className="text-sm text-slate-500 mt-1.5">{t("Se eliminará")}{" "}<strong>{nombreDe(deleteTarget)}</strong>{" "}{t("del directorio. Irá a la papelera de reciclaje de Base de datos, desde donde se puede recuperar.")}</p>
            {(usoDe(deleteTarget).total > 0) && (
              <p className="text-xs text-amber-700 mt-2 flex items-start gap-1.5"><AlertTriangle size={12} className="mt-0.5 shrink-0" />
                {t("Aparece en {n} expedientes. Los expedientes no cambian, pero sus datos dejarán de estar a mano. Si ya no trabajáis con él, mejor «Baja».", { n: usoDe(deleteTarget).total })}</p>
            )}
            <div className="flex items-center justify-end gap-2 mt-5">
              <button onClick={() => setDeleteTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-600 hover:bg-slate-100 transition-colors">{t("Cancelar")}</button>
              <button onClick={handleDelete} disabled={deleting} className="peligro inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-sm font-bold hover:bg-red-700 disabled:opacity-50 transition-colors">
                {deleting && <Loader2 size={13} className="animate-spin" />}{" "}{t("Eliminar")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
