import { startGoogleDriveConnect } from '../lib/googleDriveConnect';
import ProgresoConfiguracion from "../components/ProgresoConfiguracion";
import { startDropboxConnect } from '../lib/dropboxConnect';
import { DriveLogo, DropboxLogo } from '../components/StorageStatusIcons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Database, FileArchive, SlidersHorizontal, UserRound } from 'lucide-react';
import MigracionesPanel from '../components/MigracionesPanel';
import { AlertTriangle, Bell, BellOff, BellRing, BookOpen, Building2, Camera, Check, ChevronDown, Cloud, Crown, Facebook, Gavel, History, Info, Instagram, KeyRound, LifeBuoy, Link2, Loader2, Lock, LockKeyhole, MessageCircle, Clock3, Mail as MailIcon, Phone, Palette, Plug, Plus, Settings, ShieldCheck, Sparkles, Trash2, UsersRound, Volume2, X, Zap } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { SeguridadPanel } from '../components/SeguridadPanel';
import { useTheme, AppTheme } from '../lib/ThemeContext';
import { pickSidebarStyle, autoSidebarBorder, muteSidebarColor } from '../lib/themeCss';
import { apiFetch, resolveUploadUrl, setActiveOrganizacionId } from '../lib/api';
import { useOrganizacion, avisarOrganizacionCambiada, OrgRol, Modulo, NivelAcceso } from '../lib/useOrganizacion';
import { altaWhatsAppConMeta } from '../lib/altaWhatsAppMeta';
import { aviso, confirmar } from '../lib/avisos';
import ManualPanel from './ManualPanel';
import AutomatizacionesPanel from './AutomatizacionesPanel';
import SkillsPanel from './SkillsPanel';
import PlantillasNubeConfig from '../components/PlantillasNubeConfig';
import VariablesDocumentos from '../components/VariablesDocumentos';
import Trazabilidad from './Trazabilidad';
import ComoFunciona from '../components/ComoFunciona';
import { PerfilPanel, PreferenciasTrabajoPanel, PrivacidadPanel, SelectorModo, SelectorTexto, SelectorMovimiento, SelectorFiestas, MuestraApariencia, CabeceraAjuste, MisDatosPanel, AyudaPanel, IntegracionesPropias } from '../components/AjustesPaneles';
import { usePreferencias, esOscuro, useAparienciaClerk } from '../lib/preferencias';
import { usePushNotifications } from '../lib/usePushNotifications';
import { sonarAviso, AVISOS_CAMBIADOS } from '../lib/sonido';
import { t } from '../lib/i18n';
import { TikTokIcon } from '../components/TikTokPanel';
import { TiposExpedientePanel } from "../components/TiposExpedientePanel";
import { NormasExpedientesPanel } from "../components/NormasExpedientesPanel";

const PALETTES: {
  id: AppTheme;
  name: string;
  description: string;
  sidebar: string;
  sidebarBorder: string;
  accent: string;
  secondary?: string;
  bg: string;
  bars: string[];
}[] = [
  {
    id: 'rojo',
    name: 'Rojo y Negro',
    description: t("Corporativo. Barra lateral negra con acento rojo intenso."),
    sidebar: '#0f172a',
    sidebarBorder: '#1e293b',
    accent: '#dc2626',
    bg: '#f4f6f8',
    bars: ['#1e293b', '#dc2626', '#334155', '#1e293b', '#334155'],
  },
  {
    id: 'azul',
    name: 'Azul y Ámbar',
    description: t("Base clara con acento azul y detalles en ámbar para insignias y avisos."),
    sidebar: '#ffffff',
    sidebarBorder: '#e2e8f0',
    accent: '#2563eb',
    secondary: '#f59e0b',
    bg: '#f0f5ff',
    bars: ['#e2e8f0', '#2563eb', '#f59e0b', '#f1f5f9', '#e2e8f0'],
  },
  {
    id: 'verde',
    name: 'Verde y Oro',
    description: t("Base clara con acento verde esmeralda y detalles dorados para insignias y avisos."),
    sidebar: '#ffffff',
    sidebarBorder: '#e2e8f0',
    accent: '#059669',
    secondary: '#fbbf24',
    bg: '#f3fcf9',
    bars: ['#e2e8f0', '#059669', '#fbbf24', '#f1f5f9', '#e2e8f0'],
  },
  {
    id: 'violeta',
    name: 'Violeta y Rosa',
    description: t("Base clara con acento violeta y detalles en rosa para insignias y avisos."),
    sidebar: '#ffffff',
    sidebarBorder: '#e2e8f0',
    accent: '#7c3aed',
    secondary: '#f43f5e',
    bg: '#f6f3fc',
    bars: ['#e2e8f0', '#7c3aed', '#f43f5e', '#f1f5f9', '#e2e8f0'],
  },
  {
    id: 'grafito',
    name: 'Grafito y Turquesa',
    description: t("Barra lateral grafito oscuro con acento turquesa y detalles en ámbar."),
    sidebar: '#1f2937',
    sidebarBorder: '#374151',
    accent: '#0d9488',
    secondary: '#fbbf24',
    bg: '#f2fbfa',
    bars: ['#374151', '#0d9488', '#fbbf24', '#4b5563', '#374151'],
  },
  {
    id: 'indigo',
    name: 'Índigo y Coral',
    description: t("Base clara con acento índigo y detalles en coral para insignias y avisos."),
    sidebar: '#ffffff',
    sidebarBorder: '#e2e8f0',
    accent: '#4f46e5',
    secondary: '#f97316',
    bg: '#f1f1fe',
    bars: ['#e2e8f0', '#4f46e5', '#f97316', '#f1f5f9', '#e2e8f0'],
  },
];

const SECCIONES_VALIDAS: string[] = ['apariencia', 'perfil', 'preferencias', 'manual', 'misdatos', 'ayuda', 'notificaciones', 'despacho', 'seguridad', 'integraciones', 'automatizaciones', 'skills', 'trazabilidad', 'privacidad', 'usuarios', 'migraciones'];
type SectionKey = 'apariencia' | 'perfil' | 'preferencias' | 'manual' | 'misdatos' | 'ayuda' | 'notificaciones' | 'despacho' | 'seguridad' | 'integraciones' | 'automatizaciones' | 'skills' | 'trazabilidad' | 'privacidad' | 'usuarios' | 'migraciones';

// 14/10/2026: Ajustes en dos grupos -- lo tuyo (Mi cuenta) y lo del despacho.
const SECCIONES_CUENTA: { key: SectionKey; label: string; icon: any }[] = [
  { key: 'apariencia',    label: t("Apariencia"),               icon: Palette },
  { key: 'perfil',        label: t("Mi perfil"),                icon: UserRound },
  { key: 'preferencias',  label: t("Preferencias de trabajo"),  icon: SlidersHorizontal },
  { key: 'notificaciones', label: t("Notificaciones"),          icon: Bell },
  { key: 'seguridad',     label: t("Seguridad"),                icon: ShieldCheck },
  { key: 'misdatos',      label: t("Mis datos"),   icon: Lock },
  // 12/11/2026: Manual y Ayuda en una sola entrada, con dos pestañas.
  { key: 'ayuda',         label: t("Ayuda"),                    icon: LifeBuoy },
];
const SECCIONES_DESPACHO: { key: SectionKey; label: string; icon: any; soloGestor?: boolean }[] = [
  { key: 'despacho',        label: t("Mi Despacho"),          icon: Building2 },
  { key: 'integraciones',   label: t("Integraciones"),        icon: Plug },
  { key: 'automatizaciones', label: t("Automatizaciones"),    icon: Zap, soloGestor: true },
  { key: 'skills',          label: t("Skills de la IA"),      icon: Sparkles },
  { key: 'trazabilidad',    label: t("Trazabilidad"),         icon: History },
  { key: 'privacidad',      label: t("Datos del despacho (RGPD)"),   icon: Database, soloGestor: true },
  { key: 'usuarios',        label: t("Gestión de Usuarios"),  icon: UsersRound, soloGestor: true },
  { key: 'migraciones',     label: t("Migraciones"),          icon: FileArchive, soloGestor: true },
];

const OTHER_SECTIONS: { key: SectionKey; label: string; desc: string; icon: any }[] = [
  { key: 'notificaciones', label: t("Notificaciones"),        desc: t("Configura alertas por email y avisos emergentes del sistema."),            icon: Bell },
  { key: 'despacho',       label: t("Mi Despacho"),           desc: t("Información fiscal del despacho, logotipo y textos legales para facturas."), icon: Building2 },
  { key: 'seguridad',      label: t("Seguridad"),             desc: t("Cambio de contraseñas, autenticación en dos pasos (2FA) y sesiones activas."), icon: ShieldCheck },
  { key: 'integraciones',  label: t("Integraciones"),         desc: t("Conecta Dominica con herramientas y servicios externos."),                    icon: Plug },
  { key: 'automatizaciones', label: t("Automatizaciones"),    desc: t("Flujos automáticos de la organización, como las vistas recibidas por correo."), icon: Zap },
  { key: 'skills',         label: t("Skills de la IA"),       desc: t("Instrucciones del despacho que la IA sigue al redactar documentos."),     icon: Sparkles },
  // Antes en el menú lateral (14/10/2026): es auditoría, no trabajo del día a día.
  { key: 'trazabilidad',   label: t("Trazabilidad"),          desc: t("Historial de accesos y acciones de todo el despacho."),                      icon: History },
  { key: 'usuarios',       label: t("Gestión de Usuarios"),   desc: t("Administra los usuarios y permisos del despacho."),                          icon: UsersRound },
];

function PaletteCard({ p, active, onClick }: {
  p: typeof PALETTES[0];
  active: boolean;
  onClick: () => void;
}) {
  // En modo oscuro, la vista previa enseña la versión oscura del tema.
  const { prefs } = usePreferencias();
  const oscuro = esOscuro(prefs.modo);
  // Mismos grises neutros que el modo oscuro de la app (lib/temasExtra.css).
  const panel = oscuro ? { backgroundColor: '#1a1d21', border: '1px solid #2c3036' } : { backgroundColor: '#ffffff', border: '1px solid #e2e8f0' };
  const fondo = oscuro ? '#121417' : p.bg;
  const barraLateral = oscuro ? '#1a1d21' : p.sidebar;
  const bordeLateral = oscuro ? '#2c3036' : p.sidebarBorder;
  return (
    <div className="relative">
      {/* ── Resplandor ambiental cuando está activo ── */}
      {active && (
        <div
          className="pointer-events-none absolute -inset-3 -z-10 rounded-[28px] opacity-40 blur-2xl transition-opacity duration-500"
          style={{ background: `radial-gradient(circle at 30% 20%, ${p.accent}, transparent 70%)` }}
        />
      )}
      <button
        onClick={onClick}
        className={`relative w-full text-left rounded-2xl border-2 transition-all duration-300 overflow-hidden group ${
          active ? 'shadow-xl -translate-y-0.5' : 'border-slate-200 hover:border-slate-300 hover:shadow-lg hover:-translate-y-0.5'
        }`}
        style={active ? { borderColor: p.accent, boxShadow: `0 20px 25px -5px ${p.accent}26, 0 8px 10px -6px ${p.accent}26` } : undefined}
      >
      {/* ── Mini app preview ── */}
      <div className="h-40 flex overflow-hidden select-none pointer-events-none transition-transform duration-500 group-hover:scale-[1.03]" style={{ backgroundColor: fondo }}>
        {/* Sidebar */}
        <div
          className="w-16 h-full flex flex-col pt-3 px-2 gap-1.5 shrink-0"
          style={{ backgroundColor: barraLateral, borderRight: `1px solid ${bordeLateral}` }}
        >
          {/* Logo placeholder */}
          <div className="rounded-md h-5 mb-2" style={{ backgroundColor: p.accent, opacity: 0.9 }} />
          {p.bars.map((color, i) => (
            <div
              key={i}
              className="rounded h-2"
              style={{
                backgroundColor: color,
                width: i === 1 ? '82%' : `${52 + (i * 11) % 30}%`,
                opacity: i === 1 ? 1 : 0.55,
              }}
            />
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 p-3 space-y-2" style={{ backgroundColor: fondo }}>
          {/* Topbar */}
          <div
            className="rounded-lg h-7 flex items-center px-2 gap-2"
            style={panel}
          >
            <div className="rounded h-2 flex-1" style={{ backgroundColor: oscuro ? '#2c3036' : '#e2e8f0' }} />
            <div className="rounded h-4 w-10" style={{ backgroundColor: p.accent }} />
          </div>
          {/* Cards row */}
          <div className="flex gap-2">
            {[0.9, 0.7, 1].map((w, i) => (
              <div
                key={i}
                className="flex-1 rounded-xl p-2 space-y-1"
                style={panel}
              >
                <div className="rounded h-1.5" style={{ backgroundColor: i === 2 ? (p.secondary ?? p.accent) : p.accent, width: `${w * 60}%` }} />
                <div className="rounded h-1.5 bg-slate-100" style={{ width: '80%' }} />
                <div className="rounded h-1.5 bg-slate-100" style={{ width: '55%' }} />
              </div>
            ))}
          </div>
          {/* Table row */}
          <div
            className="rounded-xl h-10 px-2 flex items-center gap-2"
            style={panel}
          >
            <div className="rounded-full h-3 w-3" style={{ backgroundColor: p.accent, opacity: 0.3 }} />
            <div className="rounded h-1.5 flex-1 bg-slate-100" />
            <div className="rounded h-4 w-8" style={{ backgroundColor: p.secondary ?? p.accent, opacity: 0.85 }} />
          </div>
        </div>
      </div>

      {/* ── Info row ── */}
      <div className="px-4 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3 bg-white">
        <div className="flex items-center gap-3 min-w-0">
          {/* Color swatches */}
          <div className="flex -space-x-1.5 shrink-0">
            <div className="w-5 h-5 rounded-full border-2 border-white shadow-sm" style={{ backgroundColor: p.sidebar === '#ffffff' ? '#e2e8f0' : p.sidebar }} />
            <div className="w-5 h-5 rounded-full border-2 border-white shadow-sm" style={{ backgroundColor: p.accent }} />
            {p.secondary && <div className="w-5 h-5 rounded-full border-2 border-white shadow-sm" style={{ backgroundColor: p.secondary }} />}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-800 leading-tight">{t(p.name)}</p>
            <p className="text-xs text-slate-400 leading-snug mt-0.5 truncate">{t(p.description)}</p>
          </div>
        </div>
        <span className={`shrink-0 text-[11px] font-bold transition-colors ${active ? '' : 'text-slate-300 group-hover:text-slate-400'}`} style={active ? { color: oscuro ? `color-mix(in srgb, ${p.accent} 55%, white)` : p.accent } : undefined}>
          {active ? t("En uso") : t("Aplicar")}
        </span>
      </div>

      {/* Active glow overlay */}
      {active && (
        <div className="absolute inset-0 rounded-2xl pointer-events-none" style={{ boxShadow: `inset 0 0 0 2px ${p.accent}33` }} />
      )}
      </button>
    </div>
  );
}

interface DeletionImpact {
  clientes: number;
  expedientes: number;
  otrosMiembros: number;
  esLaUnica: boolean;
}

function DeleteOrganizacionModal({ nombre, onClose }: { nombre: string; onClose: () => void }) {
  const { getToken } = useAuth();
  const [impact, setImpact] = useState<DeletionImpact | null>(null);
  const [loadingImpact, setLoadingImpact] = useState(true);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [typedNombre, setTypedNombre] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const data = await apiFetch('/api/organizacion/impacto-borrado', { getToken });
        if (data?.success === false) throw new Error(data.error);
        setImpact(data.data);
      } catch (e: any) {
        setError(e.message || t("No se pudo calcular el impacto del borrado."));
      } finally {
        setLoadingImpact(false);
      }
    })();
  }, [getToken]);

  const nameMatches = typedNombre.trim() === nombre.trim();
  const canDelete = !loadingImpact && impact && !impact.esLaUnica && confirmChecked && nameMatches && !deleting;

  const handleDelete = async () => {
    if (!canDelete) return;
    setDeleting(true); setError('');
    try {
      const data = await apiFetch('/api/organizacion', { method: 'DELETE', getToken, body: JSON.stringify({ confirmNombre: typedNombre.trim() }) });
      if (data?.success === false) throw new Error(data.error);
      // La organización activa ya no existe -- recargar para que el backend
      // resuelva cuál es la nueva organización activa del usuario.
      setActiveOrganizacionId(null);
      window.location.reload();
    } catch (e: any) {
      setError(e.message || t("No se pudo eliminar la organización."));
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-start gap-3.5 bg-red-50/60">
          <div className="peligro h-10 w-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
            <AlertTriangle size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-extrabold text-slate-900">{t("Eliminar organización")}</h2>
            <p className="text-sm text-slate-500 mt-0.5">{t("Esta acción es permanente y no se puede deshacer.")}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 shrink-0"><X size={16} /></button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {loadingImpact ? (
            <div className="flex justify-center py-6"><Loader2 className="animate-spin text-slate-300" size={22} /></div>
          ) : impact?.esLaUnica ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">{t("No puedes eliminar")}{" "}<strong>{nombre}</strong>{" "}{t("porque es la única organización del sistema. Crea otra organización antes de poder borrar esta.")}</div>
          ) : (
            <>
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3.5">
                <p className="peligro text-xs font-bold uppercase tracking-wider text-red-700 mb-2">{t("Se eliminará permanentemente")}</p>
                <ul className="peligro space-y-1 text-sm text-red-800">
                  <li>• <strong>{impact?.clientes ?? 0}</strong>{" "}{t("cliente")}{impact?.clientes === 1 ? '' : 's'}</li>
                  <li>• <strong>{impact?.expedientes ?? 0}</strong>{" "}{t("expediente")}{impact?.expedientes === 1 ? '' : 's'}</li>
                  <li>{t("• Todo el historial de importaciones de esta organización")}</li>
                </ul>
                {!!impact?.otrosMiembros && (
                  <p className="mt-2.5 pt-2.5 border-t border-red-200 text-sm text-red-800">
                    <strong>{impact.otrosMiembros}</strong>{" "}{t("persona")}{impact.otrosMiembros === 1 ? '' : 's'}{" "}{t("más perderá")}{impact.otrosMiembros === 1 ? '' : 'n'}{" "}{t("el acceso a esta organización inmediatamente.")}</p>
                )}
              </div>

              <p className="text-xs text-slate-500">{t("Los módulos aún compartidos entre organizaciones (chat, agenda, tareas, facturación, email, WhatsApp) no se ven afectados por este borrado.")}</p>

              <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(e) => setConfirmChecked(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-300"
                />{t("Entiendo que esta acción es irreversible y que se perderán todos los datos anteriores.")}</label>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">{t("Escribe")}{" "}<span className="text-slate-800 normal-case">{nombre}</span>{" "}{t("para confirmar")}</label>
                <input
                  value={typedNombre}
                  onChange={(e) => setTypedNombre(e.target.value)}
                  placeholder={nombre}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-red-300"
                  autoFocus
                />
              </div>
            </>
          )}

          {error && <p className="text-xs text-rose-600">{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2.5 bg-slate-50">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 hover:bg-slate-100 transition-colors">{t("Cancelar")}</button>
          {!impact?.esLaUnica && (
            <button
              onClick={handleDelete}
              disabled={!canDelete}
              className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
            >
              {deleting && <Loader2 size={14} className="animate-spin" />}{t("Eliminar definitivamente")}</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Mi Despacho (12/11/2026) ──────────────────────────────────────────────
// Antes: un formulario larguísimo con un solo «Guardar» (y si te ibas sin
// guardar, se perdía). Ahora en bloques que se guardan solos al poco de
// escribir; cada bloque dice si está guardando, guardado o con un error, y
// si sales con algo pendiente se guarda igualmente o el navegador avisa.
// Cambiar de organización y crear una nueva están en el selector de la barra
// lateral; el correo de bienvenida, en Automatizaciones.
type CampoDespacho = 'nombre' | 'nifCif' | 'direccionFiscal' | 'telefono' | 'emailContacto' | 'web' | 'textoLegalFacturas';
type BloqueDespacho = 'identidad' | 'fiscal' | 'contacto' | 'facturacion';
const BLOQUE_DE: Record<CampoDespacho, BloqueDespacho> = {
  nombre: 'identidad', nifCif: 'fiscal', direccionFiscal: 'fiscal',
  telefono: 'contacto', emailContacto: 'contacto', web: 'contacto', textoLegalFacturas: 'facturacion',
};
const inputDespacho = 'w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-red-300 disabled:bg-slate-50 disabled:text-slate-400';

function BloqueDespachoCard({ titulo, desc, estado, children, icono: Icono }: {
  titulo: string; desc?: string; estado?: React.ReactNode; children: React.ReactNode; icono: any;
}) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="mb-4 flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex min-w-0 items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><Icono size={17} /></div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-800">{titulo}</h3>
            {desc && <p className="mt-0.5 text-xs text-slate-500">{desc}</p>}
          </div>
        </div>
        {estado}
      </div>
      {children}
    </section>
  );
}

function DespachoPanel() {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  const { organizacion, rol, isLoaded } = useOrganizacion();
  const canEdit = rol === 'propietario' || rol === 'admin';
  const vacio: Record<CampoDespacho, string> = { nombre: '', nifCif: '', direccionFiscal: '', telefono: '', emailContacto: '', web: '', textoLegalFacturas: '' };
  const [vals, setVals] = useState(vacio);
  const [guardados, setGuardados] = useState(vacio);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [recien, setRecien] = useState<Set<BloqueDespacho>>(new Set());
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [removingLogo, setRemovingLogo] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const cargadoDe = useRef<string | null>(null);

  useEffect(() => {
    if (!organizacion || cargadoDe.current === organizacion.id) return;
    cargadoDe.current = organizacion.id;
    const v = {
      nombre: organizacion.nombre || '', nifCif: organizacion.nifCif || '', direccionFiscal: organizacion.direccionFiscal || '',
      telefono: organizacion.telefono || '', emailContacto: organizacion.emailContacto || '', web: organizacion.web || '',
      textoLegalFacturas: organizacion.textoLegalFacturas || '',
    };
    setVals(v); setGuardados(v);
  }, [organizacion]);

  const cambiados = (Object.keys(vals) as CampoDespacho[]).filter((k) => vals[k] !== guardados[k]);
  const pendiente = cambiados.length > 0;
  const bloquesPendientes = new Set(cambiados.map((k) => BLOQUE_DE[k]));
  const set = (k: CampoDespacho, v: string) => { setVals((p) => ({ ...p, [k]: v })); setError(''); };

  // Guardar: siempre todos los valores (el servidor los espera juntos).
  const valsRef = useRef(vals); valsRef.current = vals;
  const guardadosRef = useRef(guardados); guardadosRef.current = guardados;
  const guardar = useCallback(async (v: Record<CampoDespacho, string>) => {
    if (!v.nombre.trim()) { setError(t('El nombre del despacho no puede quedar vacío.')); return; }
    const antes = guardadosRef.current;
    const bloques = new Set((Object.keys(v) as CampoDespacho[]).filter((k) => v[k] !== antes[k]).map((k) => BLOQUE_DE[k]));
    setGuardando(true);
    try {
      const data = await apiFetch('/api/organizacion', {
        method: 'PUT', getToken,
        body: JSON.stringify(Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()]))),
      });
      if (data?.success === false) throw new Error(data.error);
      setGuardados(v); setError('');
      setRecien(bloques);
      window.setTimeout(() => setRecien(new Set()), 2500);
      // El nombre sale en la barra lateral: que se entere sin recargar.
      if (v.nombre !== antes.nombre) avisarOrganizacionCambiada();
    } catch (e: any) {
      setError(e?.message || t('No se pudo guardar.'));
    } finally { setGuardando(false); }
  }, [getToken]);

  // Se guarda solo, un segundo después de dejar de escribir.
  useEffect(() => {
    if (!pendiente || !canEdit || guardando || error) return;
    const id = window.setTimeout(() => void guardar(vals), 1000);
    return () => window.clearTimeout(id);
  }, [vals, pendiente, canEdit, guardando, error, guardar]);

  // Si se sale con algo sin guardar: al cambiar de sección se guarda igual;
  // al cerrar o recargar la pestaña, el navegador pregunta.
  useEffect(() => {
    const antesDeSalir = (e: BeforeUnloadEvent) => {
      const v = valsRef.current, g = guardadosRef.current;
      if ((Object.keys(v) as CampoDespacho[]).some((k) => v[k] !== g[k])) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', antesDeSalir);
    return () => {
      window.removeEventListener('beforeunload', antesDeSalir);
      const v = valsRef.current, g = guardadosRef.current;
      if (canEdit && v.nombre.trim() && (Object.keys(v) as CampoDespacho[]).some((k) => v[k] !== g[k])) void guardar(v);
    };
  }, [canEdit, guardar]);

  const estado = (b: BloqueDespacho) => {
    if (!canEdit) return null;
    if (bloquesPendientes.has(b)) {
      if (error) return (
        <button type="button" onClick={() => { setError(''); void guardar(vals); }} className="shrink-0 rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700 hover:bg-red-100">
          {t('No se guardó · Reintentar')}
        </button>
      );
      return <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">
        {guardando && <Loader2 size={11} className="animate-spin" />}{guardando ? t('Guardando…') : t('Cambios sin guardar')}</span>;
    }
    if (recien.has(b)) return <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700"><Check size={11} />{t('Guardado')}</span>;
    return null;
  };

  const subirLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true); setError('');
    try {
      const token = await getToken();
      const fd = new FormData(); fd.append('logo', file);
      const res = await fetch('/api/organizacion/logo', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) throw new Error(data?.error || t('No se pudo subir el logotipo.'));
      avisarOrganizacionCambiada();
    } catch (err: any) { setError(err.message || t('No se pudo subir el logotipo.')); }
    finally { setUploadingLogo(false); if (logoInputRef.current) logoInputRef.current.value = ''; }
  };
  const quitarLogo = async () => {
    setRemovingLogo(true); setError('');
    try {
      const token = await getToken();
      const res = await fetch('/api/organizacion/logo', { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.success === false) throw new Error(data?.error || t('No se pudo quitar el logotipo.'));
      avisarOrganizacionCambiada();
    } catch (err: any) { setError(err.message || t('No se pudo quitar el logotipo.')); }
    finally { setRemovingLogo(false); }
  };

  if (!isLoaded) return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-300" size={28} /></div>;

  const etiqueta = (txt: string) => <span className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">{txt}</span>;

  return (
    <>
      <CabeceraAjuste icon={Building2} titulo={t('Mi Despacho')}
        descripcion={canEdit ? t('Los datos de la organización activa. Se guardan solos mientras escribes.') : t('Los datos de la organización activa.')} />

      <div className="space-y-5">
        <BloqueDespachoCard icono={Building2} titulo={t('Identidad')} desc={t('Nombre y logotipo: salen en la barra lateral, las facturas y los documentos.')} estado={estado('identidad')}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div className="flex items-center gap-3 sm:block">
              <div className="group relative h-16 w-16 shrink-0">
                <div className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  {organizacion?.logoUrl
                    ? <img src={resolveUploadUrl(organizacion.logoUrl) || ''} alt={t('Logotipo')} className="h-full w-full object-contain" />
                    : <Building2 size={22} className="text-slate-300" />}
                </div>
                {canEdit && (
                  <button type="button" onClick={() => logoInputRef.current?.click()} disabled={uploadingLogo} title={t('Cambiar logotipo')}
                    className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/0 text-white opacity-0 transition-all group-hover:bg-black/40 group-hover:opacity-100 focus:opacity-100 disabled:cursor-wait">
                    {uploadingLogo ? <Loader2 size={16} className="animate-spin" /> : <Camera size={16} />}
                  </button>
                )}
                <input ref={logoInputRef} type="file" accept="image/*" onChange={(e) => void subirLogo(e)} className="hidden" />
              </div>
              {canEdit && organizacion?.logoUrl && (
                <button type="button" onClick={() => void quitarLogo()} disabled={removingLogo || uploadingLogo}
                  className="peligro mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50">
                  {removingLogo ? <Loader2 size={11} className="animate-spin" /> : <Trash2 size={11} />}{t('Quitar')}</button>
              )}
            </div>
            <label className="block flex-1">
              {etiqueta(t('Nombre'))}
              <input value={vals.nombre} onChange={(e) => set('nombre', e.target.value)} disabled={!canEdit} className={inputDespacho} />
              {canEdit && <span className="mt-1 block text-[11px] text-slate-400">{t('Pasa el ratón por el logotipo para cambiarlo.')}</span>}
            </label>
          </div>
        </BloqueDespachoCard>

        {canEdit ? (
          <>
            <BloqueDespachoCard icono={Gavel} titulo={t('Datos fiscales')} desc={t('Para las facturas y los documentos que se generan.')} estado={estado('fiscal')}>
              <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
                <label className="block">{etiqueta(t('NIF/CIF'))}<input value={vals.nifCif} onChange={(e) => set('nifCif', e.target.value)} placeholder="B12345678" className={inputDespacho} /></label>
                <label className="block">{etiqueta(t('Dirección fiscal'))}<input value={vals.direccionFiscal} onChange={(e) => set('direccionFiscal', e.target.value)} placeholder={t('Calle, número, CP Población (Provincia)')} className={inputDespacho} /></label>
              </div>
            </BloqueDespachoCard>

            <BloqueDespachoCard icono={Phone} titulo={t('Contacto')} desc={t('También salen en las plantillas (teléfono, correo, web).')} estado={estado('contacto')}>
              <div className="grid gap-4 sm:grid-cols-3">
                {([['telefono', 'Teléfono', '971 00 00 00', 'tel'], ['emailContacto', 'Correo electrónico', 'despacho@ejemplo.es', 'email'], ['web', 'Web', 'www.despacho.es', 'text']] as const).map(([k, label, ph, tipo]) => (
                  <label key={k} className="block">{etiqueta(t(label))}<input type={tipo} value={vals[k]} onChange={(e) => set(k, e.target.value)} placeholder={ph} className={inputDespacho} /></label>
                ))}
              </div>
            </BloqueDespachoCard>

            <BloqueDespachoCard icono={MailIcon} titulo={t('Facturación')} desc={t('Texto que aparece al pie de las facturas.')} estado={estado('facturacion')}>
              <textarea value={vals.textoLegalFacturas} onChange={(e) => set('textoLegalFacturas', e.target.value)} rows={3}
                placeholder={t('Texto que aparecerá al pie de las facturas (condiciones, aviso legal...)')} className={`${inputDespacho} resize-y`} />
            </BloqueDespachoCard>

            <BloqueDespachoCard icono={Zap} titulo={t('Comunicaciones con clientes')} desc={t('El correo de bienvenida y los recordatorios de citas se configuran con las demás automatizaciones.')}>
              <button type="button" onClick={() => navigate('/dashboard/config?section=automatizaciones')}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
                <Zap size={14} />{t('Ir a Automatizaciones →')}</button>
            </BloqueDespachoCard>
          </>
        ) : (
          <div className="flex items-center gap-2.5 rounded-lg border border-slate-100 bg-slate-50 px-3.5 py-3 text-xs text-slate-500">
            <Lock size={14} className="shrink-0" />{t('Solo el propietario o un administrador pueden ver y editar el NIF/CIF, la dirección fiscal y el texto legal de esta organización.')}</div>
        )}
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <p className="text-xs text-slate-500">{t('Para cambiar de organización o crear una nueva, usa el selector de despacho de la barra lateral.')}</p>
      </div>
      {/* Plantillas en la nube (Drive/Dropbox) del despacho. */}
      <div className="mt-5"><PlantillasNubeConfig /></div>
      {/* Variables de las plantillas: de dónde sale cada una, valor fijo, propias. */}
      <VariablesDocumentos />

      {rol === 'propietario' && organizacion && (
        <DespachoZonaPeligro onEliminar={() => setShowDeleteModal(true)} />
      )}
      {showDeleteModal && organizacion && (
        <DeleteOrganizacionModal nombre={organizacion.nombre} onClose={() => setShowDeleteModal(false)} />
      )}
    </>
  );
}

function DespachoZonaPeligro({ onEliminar }: { onEliminar: () => void }) {
  return (
    <section className="mt-10">
      <h3 className="mb-4 border-b border-red-100 pb-2 text-sm font-bold uppercase tracking-wider text-red-700">{t('Zona de peligro')}</h3>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-200 bg-red-50/50 p-5">
        <div>
          <p className="text-sm font-semibold text-slate-800">{t('Eliminar esta organización')}</p>
          <p className="mt-0.5 text-xs text-slate-500">{t('Borra permanentemente clientes, expedientes y el acceso de todos sus miembros.')}</p>
        </div>
        <button onClick={onEliminar}
          className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition-colors hover:border-red-600 hover:bg-red-600 hover:text-white">
          <Trash2 size={14} />{' '}{t('Eliminar')}</button>
      </div>
    </section>
  );
}

interface Miembro { id: string; userId: string; nombre: string; email: string | null; rol: OrgRol; createdAt: string; }

// Código de un solo uso para que alguien recién registrado se una al despacho
// desde su pantalla "Todavía no perteneces a ningún despacho". Caduca a los 10 min.
function CodigoInvitacion({ onUnido }: { onUnido: () => void }) {
  const { getToken } = useAuth();
  const [codigo, setCodigo] = useState<{ codigo: string; expiraAt: string } | null>(null);
  const [ahora, setAhora] = useState(Date.now());
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState('');
  const [copiado, setCopiado] = useState(false);

  const restante = codigo ? Math.max(0, new Date(codigo.expiraAt).getTime() - ahora) : 0;
  useEffect(() => {
    if (!codigo || restante <= 0) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [codigo, restante > 0]);
  // Al caducar se refresca la lista, por si alguien se unió con él mientras tanto.
  useEffect(() => { if (codigo && restante <= 0) onUnido(); }, [codigo, restante <= 0]);

  const generar = async () => {
    setGenerando(true); setError(''); setCopiado(false);
    try {
      const data = await apiFetch('/api/organizacion/codigos', { method: 'POST', getToken });
      if (!data?.success) throw new Error(data?.error || t("No se pudo generar el código."));
      setCodigo(data.data); setAhora(Date.now());
    } catch (e: any) {
      setError(e.message || t("No se pudo generar el código."));
    } finally {
      setGenerando(false);
    }
  };

  const copiar = async () => {
    if (!codigo) return;
    try { await navigator.clipboard.writeText(codigo.codigo); setCopiado(true); } catch { /* sin portapapeles */ }
  };

  const mmss = `${Math.floor(restante / 60000)}:${String(Math.floor((restante % 60000) / 1000)).padStart(2, '0')}`;
  const vigente = codigo && restante > 0;

  return (
    <section className="mb-8 max-w-2xl">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Invitar con un código")}</h3>
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
        <p className="text-sm text-slate-600">{t("La persona se registra en Dominica, elige «Tengo un código» y escribe este código. Entra como miembro; luego puedes cambiarle el rol.")}</p>
        {vigente ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 font-mono text-2xl font-bold tracking-[0.2em] text-slate-900 select-all">{codigo!.codigo}</span>
            <button onClick={copiar} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {copiado ? <Check size={14} /> : <Link2 size={14} />}{copiado ? t("Copiado") : t("Copiar")}
            </button>
            <span className="inline-flex items-center gap-1 text-sm text-slate-500"><Clock3 size={14} />{" "}{t("Caduca en")}{" "}{mmss}{" "}{t("· un solo uso")}</span>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <button onClick={generar} disabled={generando}
              className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors">
              {generando ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
              {codigo ? t("Generar otro código") : t("Generar código")}
            </button>
            {codigo && <span className="text-sm text-slate-500">{t("El código anterior ha caducado.")}</span>}
          </div>
        )}
        {error && <p className="text-xs text-rose-600 mt-2">{error}</p>}
        <p className="text-xs text-slate-400 mt-3">{t("Caduca a los 10 minutos y solo sirve para una persona. No lo publiques: quien lo tenga entra en el despacho.")}</p>
      </div>
    </section>
  );
}

function UsuariosPanel() {
  const { getToken } = useAuth();
  const { rol: myRol, organizacion } = useOrganizacion();
  const [miembros, setMiembros] = useState<Miembro[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [nuevoRol, setNuevoRol] = useState<OrgRol>('miembro');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [transferTarget, setTransferTarget] = useState<Miembro | null>(null);
  const [permisosTarget, setPermisosTarget] = useState<Miembro | null>(null);

  const canManage = myRol === 'propietario' || myRol === 'admin';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/organizacion/miembros', { getToken });
      if (data?.success) setMiembros(data.data || []);
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { void load(); }, [load]);

  const addMiembro = async () => {
    if (!email.trim()) return;
    setAdding(true); setError('');
    try {
      const data = await apiFetch('/api/organizacion/miembros', { method: 'POST', getToken, body: JSON.stringify({ email: email.trim(), rol: nuevoRol }) });
      if (data?.success === false) throw new Error(data.error);
      setEmail(''); setNuevoRol('miembro');
      await load();
    } catch (e: any) {
      setError(e.message || t("No se pudo añadir el miembro."));
    } finally {
      setAdding(false);
    }
  };

  const changeRol = async (id: string, nuevo: OrgRol) => {
    setBusyId(id);
    try {
      await apiFetch(`/api/organizacion/miembros/${id}`, { method: 'PATCH', getToken, body: JSON.stringify({ rol: nuevo }) });
      await load();
    } finally { setBusyId(null); }
  };

  const remove = async (m: Miembro) => {
    const quien = m.nombre || m.email || t('esta persona');
    if (!(await confirmar({
      titulo: t('¿Quitar a {nombre} del despacho?', { nombre: quien }),
      mensaje: t('Dejará de ver los clientes, expedientes y todo lo de este despacho. Lo que hizo se queda. Se le puede volver a añadir cuando quieras.'),
      confirmar: t('Quitar del despacho'),
      peligro: true,
    }))) return;
    setBusyId(m.id);
    try {
      const r = await apiFetch(`/api/organizacion/miembros/${m.id}`, { method: 'DELETE', getToken });
      if (r?.success === false) throw new Error(r.error);
      aviso.ok(t('{nombre} ya no está en el despacho.', { nombre: quien }));
      await load();
    } catch (e: any) {
      aviso.error(e?.message || t('No se pudo quitar.'));
    } finally { setBusyId(null); }
  };

  // Ceder la propiedad recarga toda la página a propósito (no solo la lista
  // de miembros): tu propio rol pasa de propietario a admin, y eso afecta a
  // cosas que viven fuera de este panel (el menú lateral, qué módulos ves...).
  const doTransfer = async (confirmNombre: string): Promise<{ ok: boolean; error?: string }> => {
    if (!transferTarget) return { ok: false, error: t("Selecciona a quién transferir.") };
    const data = await apiFetch('/api/organizacion/transferir-propiedad', {
      method: 'POST', getToken,
      body: JSON.stringify({ toMemberId: transferTarget.id, confirmNombre }),
    });
    if (data?.success === false) return { ok: false, error: data.error };
    return { ok: true };
  };

  return (
    <>
      <div className="mb-8">
        <h1 className="text-2xl font-extrabold text-slate-800 mb-1">{t("Gestión de Usuarios")}</h1>
        <p className="text-sm text-slate-500">{t("Miembros de")}{" "}{organizacion?.nombre || t("esta organización")}{" "}{t("y sus roles.")}</p>
      </div>

      {canManage && <CodigoInvitacion onUnido={load} />}

      {canManage && (
        <section className="mb-8 max-w-2xl">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Añadir miembro")}</h3>
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm flex flex-wrap items-center gap-3">
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("email@delusuario.com")}
              className="flex-1 min-w-[220px] rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-red-300"
            />
            <select
              value={nuevoRol}
              onChange={(e) => setNuevoRol(e.target.value as OrgRol)}
              className="rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-red-300 bg-white"
            >
              <option value="miembro">{t("Miembro")}</option>
              <option value="soporte">{t("Soporte técnico")}</option>
              <option value="admin">{t("Admin")}</option>
            </select>
            <button
              onClick={addMiembro}
              disabled={adding || !email.trim()}
              className="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors"
            >
              {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}{t("Añadir")}</button>
          </div>
          {error && <p className="text-xs text-rose-600 mt-2">{error}</p>}
          <p className="text-xs text-slate-400 mt-2">{t("La persona debe haber iniciado sesión al menos una vez en Dominica antes de poder añadirla.")}</p>
        </section>
      )}

      <section>
        <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Miembros")}</h3>
        {loading ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-300" size={24} /></div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 shadow-sm overflow-hidden">
            {miembros.map((m) => (
              <div key={m.id} className="flex items-center justify-between px-5 py-3.5 gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">{m.nombre}</p>
                  {m.email && <p className="text-xs text-slate-400 truncate">{m.email}</p>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {/* "Propietario" ya no es una opción más del desplegable: es un
                      cargo único que se cede aparte (botón de la corona), nunca se
                      elige al vuelo -- ver transferTarget más abajo. */}
                  {m.rol === 'propietario' ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-full">
                      <Crown size={12} />{" "}{t("Propietario")}</span>
                  ) : myRol === 'propietario' ? (
                    <select
                      value={m.rol}
                      onChange={(e) => changeRol(m.id, e.target.value as OrgRol)}
                      disabled={busyId === m.id}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-red-300 bg-white capitalize"
                    >
                      <option value="miembro">{t("Miembro")}</option>
                      <option value="soporte">{t("Soporte técnico")}</option>
                      <option value="admin">{t("Admin")}</option>
                    </select>
                  ) : (
                    <span className="text-xs font-semibold text-slate-500 px-2.5 py-1 bg-slate-100 rounded-full">{t(({ admin: 'Admin', miembro: 'Miembro', soporte: 'Soporte técnico' } as Record<string, string>)[m.rol] || m.rol)}</span>
                  )}

                  {myRol === 'propietario' && m.rol !== 'propietario' && (
                    <button
                      onClick={() => setTransferTarget(m)}
                      disabled={busyId === m.id}
                      className="p-1.5 rounded-lg text-slate-300 hover:text-amber-600 hover:bg-amber-50 transition-colors disabled:opacity-40"
                      title={t("Transferir la propiedad a esta persona")}
                    >
                      <Crown size={14} />
                    </button>
                  )}

                  {/* Excepciones de permisos solo para este miembro (p.ej. un
                      admin que no debe ver Tesorería) -- solo el propietario
                      puede tocarlas, el propietario mismo no admite excepciones. */}
                  {myRol === 'propietario' && m.rol !== 'propietario' && (
                    <button
                      onClick={() => setPermisosTarget(m)}
                      disabled={busyId === m.id}
                      className="p-1.5 rounded-lg text-slate-300 hover:text-[#ab0433] hover:bg-red-50 transition-colors disabled:opacity-40"
                      title={t("Permisos individuales de este miembro")}
                    >
                      <Lock size={14} />
                    </button>
                  )}

                  {/* Propietario puede quitar a cualquiera (salvo a sí mismo, ver
                      abajo); admin solo a miembro/soporte -- no a otro admin ni al
                      propietario (el backend vuelve a comprobarlo igual, esto es
                      solo para no ofrecer un botón que luego el servidor rechace). */}
                  {m.rol !== 'propietario' && (myRol === 'propietario' || (myRol === 'admin' && m.rol !== 'admin')) && (
                    <button
                      onClick={() => void remove(m)}
                      disabled={busyId === m.id}
                      className="peligro p-1.5 rounded-lg text-slate-300 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-40"
                      title={t("Quitar de la organización")}
                    >
                      {busyId === m.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {miembros.length === 0 && <p className="text-sm text-slate-400 px-5 py-8 text-center">{t("Sin miembros.")}</p>}
          </div>
        )}
      </section>

      {canManage && <RolesPermisosPanel editable={myRol === 'propietario'} />}

      {transferTarget && (
        <TransferOwnershipModal
          organizacionNombre={organizacion?.nombre || ''}
          targetNombre={transferTarget.nombre}
          onClose={() => setTransferTarget(null)}
          onDone={() => { window.location.reload(); }}
          transfer={doTransfer}
        />
      )}

      {permisosTarget && (
        <MemberPermisosModal
          miembro={permisosTarget}
          onClose={() => setPermisosTarget(null)}
        />
      )}
    </>
  );
}

// Modal de "ceder la propiedad" -- mismo patrón de "escribe el nombre de la
// organización para confirmar" que ya usa el borrado de la organización
// (DeleteOrganizacionModal), a propósito: es la acción más importante de
// toda esta pantalla, no debería costar menos confirmarla que borrar algo.
function TransferOwnershipModal({ organizacionNombre, targetNombre, onClose, onDone, transfer }: {
  organizacionNombre: string;
  targetNombre: string;
  onClose: () => void;
  onDone: () => void;
  transfer: (confirmNombre: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [typedNombre, setTypedNombre] = useState('');
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const nameMatches = typedNombre.trim() === organizacionNombre.trim();
  const canConfirm = nameMatches && confirmChecked && !busy;

  const handleConfirm = async () => {
    if (!canConfirm) return;
    setBusy(true); setError('');
    const res = await transfer(typedNombre.trim());
    if (res.ok) onDone();
    else { setError(res.error || t("No se pudo transferir la propiedad.")); setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-start gap-3.5 bg-amber-50/60">
          <div className="h-10 w-10 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
            <Crown size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-extrabold text-slate-900">{t("Transferir propiedad")}</h2>
            <p className="text-sm text-slate-500 mt-0.5">{t("Dejarás de ser propietario y pasarás a administrador.")}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 shrink-0"><X size={16} /></button>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-800">
            <strong>{targetNombre}</strong>{" "}{t("pasará a ser el propietario de")}{" "}<strong>{organizacionNombre}</strong>{t(", con control total: podrá gestionar la facturación, eliminar la organización y cambiar el rol de cualquier miembro, incluido el tuyo. Solo puede haber un propietario a la vez.")}</div>

          <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmChecked}
              onChange={(e) => setConfirmChecked(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-amber-600 focus:ring-amber-300"
            />{t("Entiendo lo que implica y quiero ceder la propiedad.")}</label>

          <div>
            <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">{t("Escribe")}{" "}<span className="text-slate-800 normal-case">{organizacionNombre}</span>{" "}{t("para confirmar")}</label>
            <input
              value={typedNombre}
              onChange={(e) => setTypedNombre(e.target.value)}
              placeholder={organizacionNombre}
              className="w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-amber-300"
              autoFocus
            />
          </div>

          {error && <p className="text-xs text-rose-600">{error}</p>}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-end gap-2.5 bg-slate-50">
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm font-semibold text-slate-500 hover:bg-slate-100 transition-colors">{t("Cancelar")}</button>
          <button
            onClick={handleConfirm}
            disabled={!canConfirm}
            className="inline-flex items-center gap-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors"
          >
            {busy && <Loader2 size={14} className="animate-spin" />}{t("Transferir propiedad")}</button>
        </div>
      </div>
    </div>
  );
}

// Excepciones de permisos para UN miembro concreto -- lo que ya le da su rol
// (Roles y permisos, más arriba), con la posibilidad de hacer una excepción
// módulo a módulo solo para esta persona (p.ej. un admin sin acceso a
// Tesorería). Mismo patrón visual que RolesPermisosPanel, en un modal.
function MemberPermisosModal({ miembro, onClose }: { miembro: Miembro; onClose: () => void }) {
  const { getToken } = useAuth();
  const [modulos, setModulos] = useState<{ id: Modulo; label: string }[]>([]);
  const [matriz, setMatriz] = useState<Record<Modulo, NivelAcceso> | null>(null);
  const [personalizados, setPersonalizados] = useState<Modulo[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingModulo, setSavingModulo] = useState<Modulo | null>(null);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/organizacion/miembros/${miembro.id}/permisos`, { getToken });
      if (data?.success) {
        setModulos(data.data.modulos || []);
        setMatriz(data.data.matriz || null);
        setPersonalizados(data.data.personalizados || []);
      }
    } finally {
      setLoading(false);
    }
  }, [getToken, miembro.id]);

  useEffect(() => { void load(); }, [load]);

  const changeNivel = async (modulo: Modulo, nivel: NivelAcceso) => {
    if (!matriz) return;
    const prev = matriz[modulo];
    setMatriz({ ...matriz, [modulo]: nivel }); // optimista
    setSavingModulo(modulo);
    try {
      const data = await apiFetch(`/api/organizacion/miembros/${miembro.id}/permisos`, {
        method: 'PUT', getToken, body: JSON.stringify({ modulo, nivel }),
      });
      if (data?.success === false) throw new Error(data.error);
      setMatriz(data.data.matriz);
      setPersonalizados(data.data.personalizados);
    } catch {
      setMatriz((m) => (m ? { ...m, [modulo]: prev } : m)); // revertir si falla
    } finally {
      setSavingModulo(null);
    }
  };

  const resetAll = async () => {
    setResetting(true);
    try {
      const data = await apiFetch(`/api/organizacion/miembros/${miembro.id}/permisos`, { method: 'DELETE', getToken });
      if (data?.success) { setMatriz(data.data.matriz); setPersonalizados([]); }
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-sm flex items-center justify-center px-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-100 flex items-start gap-3.5">
          <div className="h-10 w-10 rounded-xl bg-red-50 text-[#ab0433] flex items-center justify-center shrink-0">
            <Lock size={20} />
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-extrabold text-slate-900">{t("Permisos individuales")}</h2>
            <p className="text-sm text-slate-500 mt-0.5 truncate">{miembro.nombre} · <span className="capitalize">{miembro.rol}</span></p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 shrink-0"><X size={16} /></button>
        </div>

        <div className="px-6 py-5">
          <p className="text-xs text-slate-500 mb-4">{t("Por defecto tiene lo que le da su rol (")}{miembro.rol}{t("). Cambia un módulo aquí para hacer una excepción solo para esta persona — por ejemplo, un admin que no debe ver Tesorería.")}</p>
          {loading || !matriz ? (
            <div className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-300" size={22} /></div>
          ) : (
            <div className="space-y-1 max-h-[360px] overflow-y-auto pr-1 -mr-1">
              {modulos.map((m) => {
                const isCustom = personalizados.includes(m.id);
                return (
                  <div key={m.id} className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg ${isCustom ? 'bg-red-50/60' : ''}`}>
                    <span className="text-sm font-medium text-slate-700 flex items-center gap-2 min-w-0">
                      <span className="truncate">{t(m.label)}</span>
                      {isCustom && (
                        <span className="shrink-0 text-[9px] font-bold uppercase tracking-wide text-[#ab0433] bg-red-100 px-1.5 py-0.5 rounded-full">{t("Personalizado")}</span>
                      )}
                    </span>
                    <select
                      value={matriz[m.id]}
                      disabled={savingModulo === m.id}
                      onChange={(e) => changeNivel(m.id, e.target.value as NivelAcceso)}
                      className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-red-300 bg-white disabled:opacity-50"
                    >
                      {(['ninguno', 'lectura', 'edicion'] as NivelAcceso[]).map((n) => (
                        <option key={n} value={n}>{t(NIVEL_LABEL[n])}</option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
          <button
            onClick={resetAll}
            disabled={resetting || personalizados.length === 0}
            className="text-xs font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {resetting ? t("Restableciendo…") : t("Quitar excepciones ({length})", { length: personalizados.length })}
          </button>
          <button onClick={onClose} className="px-4 py-2 text-sm font-semibold text-white bg-slate-800 hover:bg-slate-900 rounded-lg transition-colors">{t("Cerrar")}</button>
        </div>
      </div>
    </div>
  );
}

const NIVEL_LABEL: Record<NivelAcceso, string> = { ninguno: 'Ninguno', lectura: 'Solo ver', edicion: 'Editar' };
const ROLES_EDITABLES: { rol: OrgRol; label: string }[] = [
  { rol: 'admin',    label: t("Admin") },
  { rol: 'miembro',  label: t("Miembro") },
  { rol: 'soporte',  label: t("Soporte técnico") },
];

// Matriz módulo × rol, editable solo por el propietario. Solo guarda las
// celdas que se desvían de lo de fábrica (ver DEFAULT_PERMISSIONS en el
// backend) -- por eso al abrir esto por primera vez ya sale todo relleno con
// el comportamiento actual, no vacío.
function RolesPermisosPanel({ editable }: { editable: boolean }) {
  const { getToken } = useAuth();
  const [modulos, setModulos] = useState<{ id: Modulo; label: string }[]>([]);
  const [matriz, setMatriz] = useState<Record<OrgRol, Record<Modulo, NivelAcceso>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingCell, setSavingCell] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch('/api/organizacion/permisos', { getToken });
      if (data?.success) { setModulos(data.data.modulos || []); setMatriz(data.data.matriz || null); }
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { void load(); }, [load]);

  const changeNivel = async (rol: OrgRol, modulo: Modulo, nivel: NivelAcceso) => {
    if (!matriz) return;
    const cellKey = `${rol}:${modulo}`;
    const prev = matriz[rol][modulo];
    setMatriz({ ...matriz, [rol]: { ...matriz[rol], [modulo]: nivel } }); // optimista
    setSavingCell(cellKey);
    try {
      const data = await apiFetch('/api/organizacion/permisos', { method: 'PUT', getToken, body: JSON.stringify({ rol, modulo, nivel }) });
      if (data?.success === false) throw new Error(data.error);
    } catch {
      setMatriz((m) => m ? { ...m, [rol]: { ...m[rol], [modulo]: prev } } : m); // revertir si falla
    } finally {
      setSavingCell(null);
    }
  };

  return (
    <section className="mt-8">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-2 border-b border-slate-200 pb-2">{t("Roles y permisos")}</h3>
      <p className="text-xs text-slate-500 mb-4 max-w-2xl">{t("Qué puede ver y editar cada rol en cada módulo. El propietario y los administradores siempre tienen acceso completo a todo; aquí se ajusta lo que ven Miembro y Soporte técnico. El rol \"Soporte técnico\" está pensado para quien administra el sistema sin ser abogado del despacho: por defecto no ve Clientes ni Expedientes, para no depender de su discreción el secreto profesional.")}</p>
      {loading || !matriz ? (
        <div className="flex justify-center py-10"><Loader2 className="animate-spin text-slate-300" size={22} /></div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left font-semibold text-slate-500 text-xs uppercase tracking-wide px-4 py-3">{t("Módulo")}</th>
                {ROLES_EDITABLES.map((r) => (
                  <th key={r.rol} className="text-left font-semibold text-slate-500 text-xs uppercase tracking-wide px-4 py-3">{t(r.label)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {modulos.map((m) => (
                <tr key={m.id}>
                  <td className="px-4 py-2.5 font-medium text-slate-700">{t(m.label)}</td>
                  {ROLES_EDITABLES.map((r) => {
                    const cellKey = `${r.rol}:${m.id}`;
                    return (
                      <td key={r.rol} className="px-4 py-2">
                        <select
                          value={matriz[r.rol][m.id]}
                          disabled={!editable || savingCell === cellKey}
                          onChange={(e) => changeNivel(r.rol, m.id, e.target.value as NivelAcceso)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-red-300 bg-white disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          {(['ninguno', 'lectura', 'edicion'] as NivelAcceso[]).map((n) => (
                            <option key={n} value={n}>{t(NIVEL_LABEL[n])}</option>
                          ))}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!editable && <p className="text-xs text-slate-400 mt-2">{t("Solo el propietario puede cambiar estos permisos.")}</p>}
    </section>
  );
}

// Seguridad: ver components/SeguridadPanel.tsx (12/11/2026).

// Estado de cada integración, igual en todas las fichas (12/11/2026).
type EstadoIntegracion = 'conectado' | 'revisar' | 'caducado' | 'pendiente' | 'cargando';
function ChipEstado({ estado }: { estado: EstadoIntegracion }) {
  const v = {
    conectado: ['bg-emerald-50 text-emerald-600', t("Conectado")],
    revisar: ['bg-amber-50 text-amber-700', t("Revisar")],
    caducado: ['bg-red-50 text-red-600', t("Caducado")],
    pendiente: ['bg-slate-100 text-slate-400', t("Sin conectar")],
    cargando: ['bg-slate-100 text-slate-400', '…'],
  }[estado];
  return <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase ${v[0]}`}>{v[1]}</span>;
}

interface WhatsAppIntegrationStatus {
  salud?: 'ok' | 'caducado' | 'revisar' | null;
  numero?: string | null;
  nombreVerificado?: string | null;
  saludDetalle?: string | null;
  altaMeta?: { appId: string; configId: string; graphVersion: string } | null;
  configured: boolean;
  phoneNumberIdConfigured: boolean;
  accessTokenConfigured: boolean;
  verifyTokenConfigured: boolean;
  webhookBaseUrlConfigured: boolean;
  webhookUrl: string;
}

// Todas las conexiones con canales/servicios externos se gestionan desde
// aquí en vez de repartidas dentro de cada módulo (antes WhatsApp tenía su
// propio formulario de credenciales escondido en su pantalla de conexión).
// Instagram y Facebook quedan como fichas informativas -- comparten la
// misma app de Meta que WhatsApp, pero no hay ninguna cuenta ni permiso de
// mensajería todavía (ver [[project_vantia_pending_user_actions]]).
function IntegracionesPanel({ canManage }: { canManage: boolean }) {
  const { getToken } = useAuth();
  const navigate = useNavigate();
  // TikTok: la cuenta se conecta aquí y se usa desde Comunicación Externa.
  const [tiktok, setTiktok] = useState<{ configured: boolean; connected: boolean; account?: { displayName?: string }; accountError?: string | null } | null>(null);
  const [tiktokConnecting, setTiktokConnecting] = useState(false);
  const [tiktokError, setTiktokError] = useState('');
  useEffect(() => {
    apiFetch('/api/tiktok/status', { getToken })
      .then((d) => { if (d?.success) setTiktok(d.data); })
      .catch(() => { /* sin estado: la tarjeta queda como pendiente */ });
  }, [getToken]);
  // Instagram: se conecta aquí o en Comunicación Externa; mensajes, comentarios y publicaciones van allí.
  const [instagram, setInstagram] = useState<{ configured: boolean; connected: boolean; account?: { username?: string }; webhookOk?: boolean; webhookError?: string | null; accountError?: string | null } | null>(null);
  const [instagramConnecting, setInstagramConnecting] = useState(false);
  const [instagramError, setInstagramError] = useState('');
  useEffect(() => {
    apiFetch('/api/instagram/status', { getToken })
      .then((d) => { if (d?.success) setInstagram(d.data); })
      .catch(() => { /* sin estado: la tarjeta queda como pendiente */ });
  }, [getToken]);
  const connectInstagram = async () => {
    setInstagramConnecting(true); setInstagramError('');
    try {
      const d = await apiFetch('/api/instagram/connect', { method: 'POST', getToken });
      if (!d?.success || !d.data?.url) throw new Error(d?.error || t("No se pudo iniciar la conexión con Instagram."));
      window.location.href = d.data.url;
    } catch (e: any) {
      setInstagramError(e.message || t("No se pudo iniciar la conexión con Instagram."));
      setInstagramConnecting(false);
    }
  };
  const connectTiktok = async () => {
    setTiktokConnecting(true); setTiktokError('');
    try {
      const d = await apiFetch('/api/tiktok/connect', { method: 'POST', getToken });
      if (!d?.success || !d.data?.url) throw new Error(d?.error || t("No se pudo iniciar la conexión con TikTok."));
      window.location.href = d.data.url;
    } catch (e: any) {
      setTiktokError(e.message || t("No se pudo iniciar la conexión con TikTok."));
      setTiktokConnecting(false);
    }
  };
  const { organizacion, reload: reloadOrganizacion } = useOrganizacion();
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [driveError, setDriveError] = useState('');
  const [disconnectingDrive, setDisconnectingDrive] = useState(false);
  const driveConnected = Boolean(organizacion?.googleDriveConnected);

  const connectDrive = () => {
    setDriveError('');
    startGoogleDriveConnect({
      getToken,
      onError: setDriveError,
      onBusy: setDriveConnecting,
      onConnected: () => window.location.reload(),
    });
  };

  const disconnectDrive = async () => {
    setDisconnectingDrive(true); setDriveError('');
    try {
      const data = await apiFetch('/api/organizacion/drive', { method: 'DELETE', getToken });
      if (data?.success === false) throw new Error(data.error);
      window.location.reload();
    } catch (e: any) {
      setDriveError(e.message || t("No se pudo desconectar Google Drive"));
      setDisconnectingDrive(false);
    }
  };

  const [dropboxConnecting, setDropboxConnecting] = useState(false);
  const [dropboxError, setDropboxError] = useState('');
  const [disconnectingDropbox, setDisconnectingDropbox] = useState(false);
  const dropboxConnected = Boolean(organizacion?.dropboxConnected);

  const connectDropbox = () => {
    setDropboxError('');
    startDropboxConnect({
      getToken,
      onError: setDropboxError,
      onBusy: setDropboxConnecting,
      onConnected: () => window.location.reload(),
    });
  };

  const disconnectDropbox = async () => {
    setDisconnectingDropbox(true); setDropboxError('');
    try {
      const data = await apiFetch('/api/organizacion/dropbox', { method: 'DELETE', getToken });
      if (data?.success === false) throw new Error(data.error);
      window.location.reload();
    } catch (e: any) {
      setDropboxError(e.message || t("No se pudo desconectar Dropbox"));
      setDisconnectingDropbox(false);
    }
  };

  // ── Almacenamiento de documentos: automático vs preguntar cada vez ───────
  const [storageMode, setStorageMode] = useState<'auto' | 'ask'>(organizacion?.documentStorageMode || 'auto');
  const [storageDefault, setStorageDefault] = useState<'drive' | 'dropbox'>(organizacion?.documentStorageDefaultProvider || 'drive');
  const [savingStorageSettings, setSavingStorageSettings] = useState(false);
  const [storageSettingsError, setStorageSettingsError] = useState('');
  const [storageSettingsSaved, setStorageSettingsSaved] = useState(false);
  const [showStorageSettings, setShowStorageSettings] = useState(false);
  const [showProviderPicker, setShowProviderPicker] = useState(false);
  const providerPickerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showProviderPicker) return;
    const h = (e: MouseEvent) => { if (providerPickerRef.current && !providerPickerRef.current.contains(e.target as Node)) setShowProviderPicker(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [showProviderPicker]);
  const providerLabel = (p: 'drive' | 'dropbox') => (p === 'drive' ? 'Google Drive' : 'Dropbox');
  const connectedStorageProviders = (['drive', 'dropbox'] as const).filter(p =>
    p === 'drive' ? !!organizacion?.googleDriveConnected : !!organizacion?.dropboxConnected
  );

  useEffect(() => {
    if (organizacion?.documentStorageMode) setStorageMode(organizacion.documentStorageMode);
    if (organizacion?.documentStorageDefaultProvider) setStorageDefault(organizacion.documentStorageDefaultProvider);
  }, [organizacion?.documentStorageMode, organizacion?.documentStorageDefaultProvider]);

  // Si la nube marcada como "por defecto" deja de estar conectada (o nunca
  // lo estuvo), no tiene sentido seguir ofreciéndola/mostrándola -- se
  // corrige sola a la primera que sí esté conectada.
  useEffect(() => {
    if (!organizacion || connectedStorageProviders.length === 0) return;
    const stored = organizacion.documentStorageDefaultProvider || 'drive';
    if (!connectedStorageProviders.includes(stored)) {
      const corrected = connectedStorageProviders[0];
      setStorageDefault(corrected);
      saveStorageSettings(organizacion.documentStorageMode || 'auto', corrected);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizacion?.googleDriveConnected, organizacion?.dropboxConnected]);

  const saveStorageSettings = async (mode: 'auto' | 'ask', defaultProvider: 'drive' | 'dropbox') => {
    setSavingStorageSettings(true); setStorageSettingsError(''); setStorageSettingsSaved(false);
    try {
      const data = await apiFetch('/api/organizacion/document-storage-settings', {
        method: 'PUT', getToken, body: JSON.stringify({ mode, defaultProvider }),
      });
      if (data?.success === false) throw new Error(data.error);
      await reloadOrganizacion();
      setStorageSettingsSaved(true);
      setTimeout(() => setStorageSettingsSaved(false), 2000);
    } catch (e: any) {
      setStorageSettingsError(e.message || t("No se pudo guardar."));
    } finally {
      setSavingStorageSettings(false);
    }
  };

  const [status, setStatus] = useState<WhatsAppIntegrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [form, setForm] = useState({
    accessToken: '', phoneNumberId: '', verifyToken: '', webhookBaseUrl: '', graphVersion: 'v23.0', businessAccountId: '',
  });
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [statusData, configData] = await Promise.all([
        apiFetch('/api/whatsapp/status', { getToken }),
        apiFetch('/api/whatsapp/config', { getToken }),
      ]);
      if (statusData?.success) setStatus(statusData.data);
      if (configData?.success) {
        setForm((f) => ({
          ...f,
          phoneNumberId: configData.data?.phoneNumberId || '',
          verifyToken: configData.data?.verifyToken || '',
          webhookBaseUrl: configData.data?.webhookBaseUrl || '',
          graphVersion: configData.data?.graphVersion || 'v23.0',
          businessAccountId: configData.data?.businessAccountId || '',
        }));
      }
    } finally {
      setLoading(false);
    }
  }, [getToken]);

  useEffect(() => { void load(); }, [load]);

  const handleSave = async () => {
    setSaving(true); setError(null); setMessage(null);
    try {
      const data = await apiFetch('/api/whatsapp/config', { method: 'PUT', getToken, body: JSON.stringify(form) });
      if (data?.success === false) throw new Error(data.error);
      setStatus(data.data);
      setMessage(t("Credenciales guardadas."));
    } catch (e: any) {
      setError(e.message || t("No se pudo guardar la configuración."));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true); setError(null); setMessage(null);
    try {
      const data = await apiFetch('/api/whatsapp/config/test', { method: 'POST', getToken });
      if (data?.success === false) throw new Error(data.error);
      setMessage(t("Conexión verificada: {numero}.", { numero: data.data?.verifiedName || data.data?.displayPhoneNumber || t("número validado") }));
    } catch (e: any) {
      setError(e.message || t("No se pudo verificar la conexión con WhatsApp Business."));
    } finally {
      setTesting(false);
    }
  };

  const waConnected = Boolean(status?.configured);
  const [conectandoMeta, setConectandoMeta] = useState(false);
  const [avanzado, setAvanzado] = useState(false);
  const conectarConMeta = async () => {
    if (!status?.altaMeta) return;
    setConectandoMeta(true); setError(null); setMessage(null);
    try {
      const r = await altaWhatsAppConMeta(status.altaMeta);
      const data = await apiFetch('/api/whatsapp/alta-meta', { method: 'POST', getToken, body: JSON.stringify(r) });
      if (data?.success === false) throw new Error(data.error);
      aviso.ok(t("WhatsApp conectado: {numero}.", { numero: data.data?.nombre || data.data?.numero || t("número validado") }));
      if (data.data?.pin) setMessage(t("Meta ha registrado el número con este PIN de verificación en dos pasos: {pin}. Guárdalo en lugar seguro.", { pin: data.data.pin }));
      (data.data?.avisos || []).forEach((a: string) => aviso.error(a));
      await load();
    } catch (e: any) {
      setError(e?.message || t("No se pudo conectar WhatsApp con Meta"));
      setExpanded(true);
    } finally { setConectandoMeta(false); }
  };
  const estadoWa: EstadoIntegracion = loading ? 'cargando' : !waConnected ? 'pendiente'
    : status?.salud === 'caducado' ? 'caducado' : status?.salud === 'revisar' ? 'revisar' : 'conectado';
  const estadoIg: EstadoIntegracion = !instagram ? 'cargando' : !instagram.connected ? 'pendiente'
    : /caduc|retirado/i.test(instagram.accountError || '') ? 'caducado' : (instagram.accountError || instagram.webhookOk === false) ? 'revisar' : 'conectado';
  const estadoTk: EstadoIntegracion = !tiktok ? 'cargando' : !tiktok.connected ? 'pendiente'
    : /caduc|expir|token/i.test(tiktok.accountError || '') ? 'caducado' : tiktok.accountError ? 'revisar' : 'conectado';

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-2xl font-extrabold text-slate-800 mb-1">{t("Integraciones")}</h1>
        <p className="text-sm text-slate-500">{t("Conecta Dominica con canales de mensajería y servicios externos.")}</p>
      </div>

      {/* Correo y Quipu: se configuran en su módulo; aquí se ve su estado (14/10/2026). */}
      <IntegracionesPropias />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50">
                <MessageCircle size={20} className="text-emerald-600" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{t("WhatsApp")}</p>
                <p className="text-xs text-slate-400 truncate">{waConnected && (status?.nombreVerificado || status?.numero) ? [status?.nombreVerificado, status?.numero].filter(Boolean).join(' · ') : t("WhatsApp Business")}</p>
              </div>
            </div>
            <ChipEstado estado={estadoWa} />
          </div>
          <p className="mt-3 flex-1 text-xs leading-5 text-slate-500">{t("Habla con tus clientes por WhatsApp desde Comunicación Externa, sin salir del ERP.")}</p>
          {(estadoWa === 'caducado' || estadoWa === 'revisar') && (
            <p className="mt-2 text-[11px] leading-4 text-amber-700">{estadoWa === 'caducado' ? t("La conexión con Meta ha caducado: vuelve a conectar el número.") : t("Meta no responde bien con esta conexión: revísala.")}</p>
          )}
          {canManage ? (
            !waConnected && status?.altaMeta ? (
              <button type="button" onClick={() => void conectarConMeta()} disabled={conectandoMeta}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60">
                {conectandoMeta ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}{" "}{t("Conectar con Meta")}</button>
            ) : (
              <button type="button" onClick={() => setExpanded(true)}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50">
                <Link2 size={13} /> {waConnected ? t("Gestionar") : t("Conectar")}
              </button>
            )
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">{t("Solo el propietario o un administrador pueden configurarlo.")}</p>
          )}
        </div>

        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400">
                <Instagram size={20} className="text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{t("Instagram")}</p>
                <p className="text-xs text-slate-400 truncate">{instagram?.connected && instagram.account?.username ? `@${instagram.account.username}` : t("Mensajes, comentarios y publicaciones")}</p>
              </div>
            </div>
            <ChipEstado estado={estadoIg} />
          </div>
          <p className="mt-3 flex-1 text-xs leading-5 text-slate-500">{t("Recibe y contesta los mensajes directos, responde comentarios y publica reels, fotos e historias desde Comunicación Externa. Hace falta una cuenta profesional (empresa o creador).")}{instagram && !instagram.configured && t(" Falta configurar Instagram en el servidor.")}
          </p>
          {(estadoIg === 'caducado' || estadoIg === 'revisar') && (
            <p className="mt-2 text-[11px] leading-4 text-amber-700">{instagram?.accountError || instagram?.webhookError || t("No llegan los mensajes de Instagram: revisa el webhook en Comunicación Externa.")}</p>
          )}
          {instagramError && <p className="mt-2 text-[11px] text-red-600">{instagramError}</p>}
          {instagram?.connected ? (
            <button type="button" onClick={() => navigate('/dashboard/whatsapp?canal=instagram')} className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50">
              <Link2 size={13} />{" "}{t("Gestionar")}</button>
          ) : canManage ? (
            <button type="button" onClick={connectInstagram} disabled={instagramConnecting || !instagram?.configured} className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">
              {instagramConnecting ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}{" "}{t("Conectar")}</button>
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">{t("Solo el propietario o un administrador pueden conectarlo.")}</p>
          )}
        </div>

        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-black">
                <TikTokIcon size={20} className="text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{t("TikTok")}</p>
                <p className="text-xs text-slate-400 truncate">{tiktok?.connected && tiktok.account?.displayName ? tiktok.account.displayName : t("Vídeos y estadísticas")}</p>
              </div>
            </div>
            <ChipEstado estado={estadoTk} />
          </div>
          <p className="mt-3 flex-1 text-xs leading-5 text-slate-500">{t("Conecta la cuenta del despacho para ver tus vídeos con sus visualizaciones y publicar vídeos nuevos desde Comunicación Externa.")}{tiktok && !tiktok.configured && t(" Falta configurar TikTok en el servidor.")}
          </p>
          {(estadoTk === 'caducado' || estadoTk === 'revisar') && <p className="mt-2 text-[11px] leading-4 text-amber-700">{tiktok?.accountError}</p>}
          {tiktokError && <p className="mt-2 text-[11px] text-red-600">{tiktokError}</p>}
          {tiktok?.connected ? (
            <button
              type="button"
              onClick={() => navigate('/dashboard/whatsapp?canal=tiktok')}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Link2 size={13} />{" "}{t("Gestionar")}</button>
          ) : canManage ? (
            <button
              type="button"
              onClick={connectTiktok}
              disabled={tiktokConnecting || !tiktok?.configured}
              className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {tiktokConnecting ? <Loader2 size={13} className="animate-spin" /> : <Link2 size={13} />}{" "}{t("Conectar")}</button>
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">{t("Solo el propietario o un administrador pueden conectarlo.")}</p>
          )}
        </div>

        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-50 ring-1 ring-slate-100">
                <DriveLogo size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{t("Google Drive")}</p>
                <p className="text-xs text-slate-400 truncate">{t("Documentos de expedientes")}</p>
              </div>
            </div>
            <ChipEstado estado={driveConnected ? 'conectado' : 'pendiente'} />
          </div>
          <p className="mt-3 flex-1 text-xs leading-5 text-slate-500">{t("El servidor no guarda los archivos de forma permanente. Con Google Drive, los documentos de cada expediente se guardan en una carpeta propia y no se pierden.")}{driveConnected && organizacion?.googleDriveEmail ? t(" Cuenta: {googleDriveEmail}.", { googleDriveEmail: organizacion.googleDriveEmail }) : ''}
          </p>
          {canManage ? (
            driveConnected ? (
              <button
                type="button"
                onClick={disconnectDrive}
                disabled={disconnectingDrive}
                className="peligro mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
              >
                {disconnectingDrive ? t("Desconectando…") : t("Desconectar")}
              </button>
            ) : (
              <button
                type="button"
                onClick={connectDrive}
                disabled={driveConnecting}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Link2 size={13} /> {driveConnecting ? t("Conectando…") : t("Conectar")}
              </button>
            )
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">{t("Solo el propietario o un administrador pueden configurarlo.")}</p>
          )}
          {driveError && <p className="mt-2 text-xs text-rose-600">{driveError}</p>}
        </div>

        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50">
                <DropboxLogo size={22} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-800">{t("Dropbox")}</p>
                <p className="text-xs text-slate-400 truncate">{t("Documentos de expedientes")}</p>
              </div>
            </div>
            <ChipEstado estado={dropboxConnected ? 'conectado' : 'pendiente'} />
          </div>
          <p className="mt-3 flex-1 text-xs leading-5 text-slate-500">{t("Alternativa a Google Drive: los documentos de cada expediente se guardan en una carpeta propia de tu Dropbox y no se pierden.")}{dropboxConnected && organizacion?.dropboxEmail ? t(" Cuenta: {dropboxEmail}.", { dropboxEmail: organizacion.dropboxEmail }) : ''}
          </p>
          {canManage ? (
            dropboxConnected ? (
              <button
                type="button"
                onClick={disconnectDropbox}
                disabled={disconnectingDropbox}
                className="peligro mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
              >
                {disconnectingDropbox ? t("Desconectando…") : t("Desconectar")}
              </button>
            ) : (
              <button
                type="button"
                onClick={connectDropbox}
                disabled={dropboxConnecting}
                className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                <Link2 size={13} /> {dropboxConnecting ? t("Conectando…") : t("Conectar")}
              </button>
            )
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">{t("Solo el propietario o un administrador pueden configurarlo.")}</p>
          )}
          {dropboxError && <p className="mt-2 text-xs text-rose-600">{dropboxError}</p>}
        </div>
      </div>

      {(organizacion?.googleDriveConnected || organizacion?.dropboxConnected) && (
        <div className="mt-4 max-w-2xl">
          <button
            type="button"
            onClick={() => setShowStorageSettings(v => !v)}
            className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-2.5 text-left transition-colors hover:bg-slate-100/70"
          >
            <span className="flex items-center gap-2 text-xs text-slate-500">
              <Settings size={13} className="shrink-0 text-slate-400" />{t("Guardado de documentos:")}{' '}
              <span className="font-semibold text-slate-700">
                {storageMode === 'auto' ? t("automático · {v}", { v: storageDefault === 'drive' ? 'Google Drive' : 'Dropbox' }) : t("pregunta cada vez")}
              </span>
            </span>
            <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${showStorageSettings ? 'rotate-180' : ''}`} />
          </button>

          {showStorageSettings && (
            <div className="mt-2 rounded-xl border border-slate-200 bg-white p-5 animate-fade-in">
              {!canManage ? (
                <p className="text-xs text-slate-400">{t("Solo el propietario o un administrador pueden cambiar esto.")}</p>
              ) : (
                <div className="space-y-4">
                  <p className="text-xs text-slate-500">{t("A qué nube van los documentos nuevos de un expediente, cuando hay más de una conectada.")}</p>
                  <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
                    <button
                      type="button"
                      disabled={savingStorageSettings}
                      onClick={() => { setStorageMode('auto'); saveStorageSettings('auto', storageDefault); }}
                      className={`flex-1 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                        storageMode === 'auto' ? 'border-red-400 bg-red-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-800">{t("Automático")}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{t("Siempre la misma nube, sin preguntar.")}</p>
                    </button>
                    <button
                      type="button"
                      disabled={savingStorageSettings}
                      onClick={() => { setStorageMode('ask'); saveStorageSettings('ask', storageDefault); }}
                      className={`flex-1 rounded-xl border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                        storageMode === 'ask' ? 'border-red-400 bg-red-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-sm font-bold text-slate-800">{t("Preguntar cada vez")}</p>
                      <p className="mt-0.5 text-xs text-slate-500">{t("Al subir un documento, elige Drive o Dropbox.")}</p>
                    </button>
                  </div>
                  {storageMode === 'auto' && connectedStorageProviders.length > 1 && (
                    <div>
                      <label className="mb-1.5 block text-xs font-bold text-slate-600">{t("Nube por defecto")}</label>
                      <div className="relative w-full max-w-xs" ref={providerPickerRef}>
                        <button
                          type="button"
                          disabled={savingStorageSettings}
                          onClick={() => setShowProviderPicker(v => !v)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 transition-colors hover:border-slate-300 focus:outline-none focus:border-red-300 disabled:opacity-60"
                        >
                          <span className="flex items-center gap-2">
                            {storageDefault === 'drive' ? <DriveLogo size={16} /> : <DropboxLogo size={16} />}
                            {providerLabel(storageDefault)}
                          </span>
                          <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${showProviderPicker ? 'rotate-180' : ''}`} />
                        </button>
                        {showProviderPicker && (
                          <div className="absolute left-0 top-full z-10 mt-1 w-full overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg animate-fade-in">
                            {connectedStorageProviders.map(p => (
                              <button
                                key={p}
                                type="button"
                                onClick={() => { setStorageDefault(p); saveStorageSettings('auto', p); setShowProviderPicker(false); }}
                                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors ${
                                  storageDefault === p ? 'bg-red-50 font-semibold text-red-700' : 'text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                <span className="flex items-center gap-2">
                                  {p === 'drive' ? <DriveLogo size={16} /> : <DropboxLogo size={16} />}
                                  {providerLabel(p)}
                                </span>
                                {storageDefault === p && <Check size={14} />}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <p className="mt-1.5 text-[11px] text-slate-400">{t("Si la elegida deja de estar conectada, se usa la que sí lo esté; si ninguna lo está, se guarda solo en el servidor.")}</p>
                    </div>
                  )}
                  {storageMode === 'auto' && connectedStorageProviders.length === 1 && (
                    <p className="flex items-center gap-2 text-xs text-slate-500">
                      {connectedStorageProviders[0] === 'drive' ? <DriveLogo size={16} /> : <DropboxLogo size={16} />}{t("Se guardará en")}{" "}<span className="font-semibold text-slate-700">{providerLabel(connectedStorageProviders[0])}</span>{t(", tu única nube conectada.")}</p>
                  )}
                  {storageSettingsError && <p className="text-xs text-rose-600">{storageSettingsError}</p>}
                  {storageSettingsSaved && <p className="text-xs text-emerald-600">{t("Guardado.")}</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {expanded && canManage && createPortal(
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 px-4 pb-8 pt-[10vh]" onClick={() => setExpanded(false)}>
          <div
            className="flex max-h-[76vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50">
                  <MessageCircle size={18} className="text-emerald-600" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900">{t("Configurar WhatsApp Business")}</h3>
                  <p className="text-xs text-slate-400">{waConnected ? t("Conectado") : t("Pendiente de configurar")}</p>
                </div>
              </div>
              <button onClick={() => setExpanded(false)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-400 hover:bg-slate-50"><X size={16} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
              {error && <p className="mb-3 text-xs font-medium text-rose-600">{error}</p>}
              {message && <p className="mb-3 text-xs font-medium text-emerald-600">{message}</p>}
              {waConnected && (status?.numero || status?.nombreVerificado) && (
                <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
                  <p className="font-semibold text-slate-800">{[status?.nombreVerificado, status?.numero].filter(Boolean).join(' · ')}</p>
                  <div className="mt-1"><ChipEstado estado={estadoWa} /></div>
                  {status?.saludDetalle && <p className="mt-1 text-xs text-amber-700">{status.saludDetalle}</p>}
                </div>
              )}
              {status?.altaMeta ? (
                <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                  <p className="text-sm font-semibold text-slate-800">{waConnected ? t("Volver a conectar con Meta") : t("Conectar con Meta")}</p>
                  <p className="mt-1 text-xs text-slate-600">{t("Se abre una ventana de Meta: inicia sesión, elige la cuenta de WhatsApp Business y el número del despacho, y listo. No hay que copiar ningún dato.")}</p>
                  <button type="button" onClick={() => void conectarConMeta()} disabled={conectandoMeta}
                    className="mt-3 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-60">
                    {conectandoMeta ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />}{waConnected ? t("Volver a conectar con Meta") : t("Conectar con Meta")}</button>
                </div>
              ) : (
                <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">{t("El botón de alta de Meta no está configurado en el servidor todavía. Mientras tanto, se puede conectar con los datos de la app de Meta en «Configuración avanzada».")}</p>
              )}
              <button type="button" onClick={() => setAvanzado((v) => !v)} className="mb-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-700">
                <ChevronDown size={13} className={`transition-transform ${avanzado || !status?.altaMeta ? 'rotate-180' : ''}`} />{t("Configuración avanzada (para técnicos)")}</button>
              {(avanzado || !status?.altaMeta) && <>
              <p className="mb-4 text-xs text-slate-500">{t("El access token, el phone number id y el verify token se obtienen en developers.facebook.com, dentro de la app conectada al número Business del despacho.")}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <ConfigInput label={t("Access token")} value={form.accessToken} onChange={(v) => setForm((f) => ({ ...f, accessToken: v }))} placeholder={t("EAAG...")} />
                <ConfigInput label={t("Phone number id")} value={form.phoneNumberId} onChange={(v) => setForm((f) => ({ ...f, phoneNumberId: v }))} placeholder="123456789012345" />
                <ConfigInput label={t("Verify token")} value={form.verifyToken} onChange={(v) => setForm((f) => ({ ...f, verifyToken: v }))} placeholder={t("token-seguro")} />
                <ConfigInput label={t("Webhook base URL")} value={form.webhookBaseUrl} onChange={(v) => setForm((f) => ({ ...f, webhookBaseUrl: v }))} placeholder={t("https://tu-dominio.com")} />
                <ConfigInput label={t("Graph version")} value={form.graphVersion} onChange={(v) => setForm((f) => ({ ...f, graphVersion: v }))} placeholder="v23.0" />
                <ConfigInput label={t("Business account id")} value={form.businessAccountId} onChange={(v) => setForm((f) => ({ ...f, businessAccountId: v }))} placeholder={t("opcional")} />
              </div>
              {status?.webhookUrl && (
                <p className="mt-4 text-[11px] text-slate-400">{t("URL de webhook para pegar en Meta:")}{" "}<code className="rounded bg-slate-50 px-1.5 py-0.5 text-slate-600">{status.webhookUrl}</code>
                </p>
              )}
              </>}
            </div>
            <div className="shrink-0 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 px-5 py-4">
              {(avanzado || !status?.altaMeta) && <>
              <button
                type="button"
                onClick={handleTest}
                disabled={testing || !status?.phoneNumberIdConfigured || !status?.accessTokenConfigured}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                {testing ? <Loader2 size={14} className="animate-spin" /> : <LockKeyhole size={14} />}{t("Probar conexión")}</button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-lg bg-[#ab0433] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#92042c] disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}{t("Guardar credenciales")}</button>
              </>}
              {status?.altaMeta && !avanzado && (
                <button type="button" onClick={() => setExpanded(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">{t("Cerrar")}</button>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

function ConfigInput({ label, value, onChange, placeholder }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-1.5 w-full rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700 outline-none focus:border-red-300"
      />
    </label>
  );
}

type TipoPrefAviso = 'chat' | 'correo' | 'whatsapp' | 'plazo' | 'vista' | 'soporte';
interface AvisoPrefs {
  tipos: Record<TipoPrefAviso, boolean>;
  email?: Record<TipoPrefAviso, boolean>;
  silencio: { activo: boolean; desde: string; hasta: string; finDeSemana: boolean };
  /** Chat: de los canales, todo o solo menciones (los directos, siempre). */
  chatModo?: 'todo' | 'menciones';
  /** Sonido dentro de la app al llegar un mensaje del chat. */
  sonido?: boolean;
}

function NotificacionesPanel() {
  const push = usePushNotifications();
  const { getToken } = useAuth();
  const [error, setError] = useState<string | null>(null);
  // Preferencias (13/10/2026): qué tipos de aviso y horario de silencio.
  // Se guardan en el servidor, valen para todos tus dispositivos.
  const [prefs, setPrefs] = useState<AvisoPrefs | null>(null);
  const [enSilencioAhora, setEnSilencioAhora] = useState(false);
  // Cuenta de correo propia desde la que salen los avisos por correo (o null).
  const [cuentaCorreo, setCuentaCorreo] = useState<string | null | undefined>(undefined);
  const [guardado, setGuardado] = useState<'' | 'guardando' | 'ok' | 'error'>('');
  const [prueba, setPrueba] = useState<'' | 'enviando' | 'ok' | string>('');
  const guardarTimer = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch('/api/push/preferencias', { headers: { Authorization: `Bearer ${token}` } });
        const d = await res.json().catch(() => null);
        if (!cancelled && res.ok && d?.data?.prefs) { setPrefs(d.data.prefs); setEnSilencioAhora(Boolean(d.data.enSilencioAhora)); setCuentaCorreo(d.data.cuentaCorreo ?? null); }
      } catch { /* se queda sin cargar */ }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  const cambiarPrefs = (next: AvisoPrefs) => {
    setPrefs(next);
    setGuardado('guardando');
    if (guardarTimer.current) window.clearTimeout(guardarTimer.current);
    guardarTimer.current = window.setTimeout(async () => {
      try {
        const token = await getToken();
        const res = await fetch('/api/push/preferencias', {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ prefs: next }),
        });
        const d = await res.json().catch(() => null);
        if (!res.ok) throw new Error();
        setEnSilencioAhora(Boolean(d?.data?.enSilencioAhora));
        setGuardado('ok');
        window.dispatchEvent(new Event(AVISOS_CAMBIADOS));
      } catch {
        setGuardado('error');
      }
    }, 500);
  };

  const enviarPrueba = async () => {
    setPrueba('enviando');
    try {
      const token = await getToken();
      const res = await fetch('/api/push/prueba', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.error || t("No se pudo enviar"));
      setPrueba('ok');
    } catch (e: any) {
      setPrueba(e?.message || t('No se pudo enviar'));
    }
  };

  const handleToggle = async () => {
    setError(null);
    if (push.subscribed) {
      await push.unsubscribe();
      return;
    }
    const okd = await push.subscribe();
    if (!okd) {
      setError(
        push.permission === 'denied'
          ? t("Has bloqueado los avisos para este sitio en el navegador. Actívalos desde los ajustes de notificaciones del navegador y vuelve a intentarlo.")
          : t("No se ha podido activar. Inténtalo de nuevo."),
      );
    }
  };

  const EVENTS: { key: TipoPrefAviso; icon: any; label: string; desc: string }[] = [
    { key: 'chat', icon: MessageCircle, label: t("Mensajes del chat interno"), desc: t("Cuando alguien te escribe en un canal o directo. No llegan si estás en \"No molestar\", \"En juicio\" o \"En reunión\".") },
    { key: 'correo', icon: MailIcon, label: t("Correo nuevo"),              desc: t("Al llegar un correo a tu bandeja de entrada (se revisa cada pocos minutos).") },
    { key: 'whatsapp', icon: Phone, label: t("WhatsApp entrante"),         desc: t("Cuando un cliente escribe por WhatsApp (si puedes ver Comunicación externa).") },
    { key: 'plazo', icon: Clock3, label: t("Plazos y recordatorios"), desc: t("A 3 días, el día antes y el mismo día; si vence, hasta 3 recordatorios (uno por semana).") },
    { key: 'vista', icon: Gavel, label: t("Vistas"),                    desc: t("Vistas por confirmar, cambios y cancelaciones de las que te tocan.") },
    { key: 'soporte', icon: LifeBuoy, label: t("Centro de soporte"),         desc: t("Respuestas y cambios de estado en tus tickets.") },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">{t("Avisos push del navegador")}</h3>
          <ComoFunciona capitulo="17" />
        </div>

        {!push.supported ? (
          <p className="text-sm text-slate-500">{t("Este navegador no admite notificaciones push.")}</p>
        ) : !push.serverEnabled ? (
          <p className="text-sm text-slate-500">{t("Las notificaciones push todavía no están configuradas en el servidor.")}</p>
        ) : (
          <div className="flex items-start gap-4">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${push.subscribed ? 'bg-emerald-50' : 'bg-slate-100'}`}>
              {push.subscribed ? <BellRing size={20} className="text-emerald-600" /> : <BellOff size={20} className="text-slate-400" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-slate-800">
                {push.subscribed ? t("Avisos activados en este dispositivo") : t("Avisos desactivados en este dispositivo")}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 max-w-md">{t("Recibe un aviso del sistema aunque tengas Dominica cerrado o en segundo plano. Se activa por dispositivo/navegador, no por cuenta.")}</p>
              {error && <p className="peligro text-xs text-red-600 mt-2">{error}</p>}
              {push.subscribed && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => void enviarPrueba()} disabled={prueba === 'enviando'}
                    className="text-xs font-semibold text-red-600 hover:underline disabled:opacity-60">
                    {prueba === 'enviando' ? t("Enviando…") : t("Enviar aviso de prueba")}
                  </button>
                  {prueba === 'ok' && <span className="text-xs text-emerald-700">{t("Enviado: debería aparecer en unos segundos (con Dominica en segundo plano).")}</span>}
                  {prueba && prueba !== 'ok' && prueba !== 'enviando' && <span className="text-xs text-red-600">{prueba}</span>}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={handleToggle}
              disabled={push.busy}
              className={`shrink-0 px-4 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-60 ${
                push.subscribed
                  ? 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  : 'bg-red-600 text-white hover:bg-red-700'
              }`}
            >
              {push.busy ? t("Un momento…") : push.subscribed ? t("Desactivar") : t("Activar avisos")}
            </button>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">{t("Qué te avisa")}</h3>
          <span className="text-[11px] text-slate-400">
            {guardado === 'guardando' ? t("Guardando…") : guardado === 'ok' ? t("Guardado") : guardado === 'error' ? t("No se pudo guardar") : t("Para todos tus dispositivos")}
          </span>
        </div>
        <div className="mb-2 flex justify-end gap-3 pr-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span className="w-9 text-center">{t("Aviso")}</span>
          <span className="w-9 text-center">{t("Correo")}</span>
        </div>
        <div className="space-y-3">
          {EVENTS.map((e) => {
            const on = prefs ? prefs.tipos[e.key] : true;
            const porCorreo = Boolean(prefs?.email?.[e.key]);
            const interruptor = (activo: boolean, etiqueta: string, onClick: () => void, deshabilitado = false) => (
              <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} disabled={!prefs || deshabilitado} onClick={onClick}
                title={deshabilitado ? t('Un correo para avisar de un correo no tiene sentido') : undefined}
                className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 ${activo ? 'bg-red-600' : 'bg-slate-300'}`}>
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${activo ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </button>
            );
            return (
              <div key={e.key} className="flex items-start gap-3">
                <e.icon size={16} className="text-slate-400 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-700">{t(e.label)}</p>
                  <p className="text-xs text-slate-500">{t(e.desc)}</p>
                </div>
                {interruptor(on, t('{tipo}: aviso en el navegador', { tipo: t(e.label) }),
                  () => prefs && cambiarPrefs({ ...prefs, tipos: { ...prefs.tipos, [e.key]: !on } }))}
                {interruptor(porCorreo, t('{tipo}: por correo', { tipo: t(e.label) }),
                  () => prefs && cambiarPrefs({ ...prefs, email: { ...(prefs.email || {} as Record<TipoPrefAviso, boolean>), [e.key]: !porCorreo } }),
                  e.key === 'correo')}
              </div>
            );
          })}
        </div>
        <p className="mt-4 text-xs text-slate-500">
          {cuentaCorreo
            ? <>{t("Los avisos por correo salen de tu cuenta")}{" "}<span className="font-semibold text-slate-700">{cuentaCorreo}</span>{" "}{t("y te llegan a tu correo de acceso. El chat y WhatsApp, como mucho uno cada 15 minutos.")}</>
            : cuentaCorreo === null
              ? <span className="text-amber-700">{t("Para recibir avisos por correo necesitas una cuenta de correo conectada en")}{" "}<Link to="/dashboard/correo" className="font-semibold underline">{t("Correo")}</Link>{t(": los avisos salen desde ella.")}</span>
              : null}
        </p>
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">{t('Chat interno')}</h3>
        </div>
        {!prefs ? (
          <p className="text-sm text-slate-400">{t('Cargando…')}</p>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-slate-700">{t('De los canales, avísame de')}</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t('De los canales, avísame de')}>
                {([
                  ['todo', t('Todos los mensajes'), t('Cada mensaje nuevo de los canales en los que estás.')],
                  ['menciones', t('Solo menciones y mensajes directos'), t('Cuando escriben @tu nombre o @canal, en tus mensajes directos y en los hilos en los que participas.')],
                ] as const).map(([valor, titulo, desc]) => {
                  const activo = (prefs.chatModo || 'todo') === valor;
                  return (
                    <button key={valor} type="button" role="radio" aria-checked={activo}
                      onClick={() => cambiarPrefs({ ...prefs, chatModo: valor })}
                      className={`rounded-xl border px-4 py-3 text-left transition-colors ${activo ? 'border-red-600 bg-red-600/10' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                      <span className="block text-sm font-semibold text-slate-800">{titulo}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{desc}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-500">{t('Para silenciar un canal concreto, ábrelo en el Chat y en su menú (⋯) elige «Silenciar canal»: no te avisará salvo que te mencionen.')}</p>
            </div>
            <div className="flex items-start gap-3 border-t border-slate-100 pt-4">
              <Volume2 size={16} className="mt-0.5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-700">{t('Sonido al llegar un mensaje')}</p>
                <p className="text-xs text-slate-500">{t('Un sonido breve dentro de Dominica cuando te llega un mensaje del chat (con la app abierta). Respeta lo que hayas elegido arriba y los canales silenciados.')}</p>
                <button type="button" onClick={() => sonarAviso()} className="mt-1 text-xs font-semibold text-red-600 hover:underline">{t('Probar el sonido')}</button>
              </div>
              <button type="button" role="switch" aria-checked={!!prefs.sonido} aria-label={t('Sonido al llegar un mensaje')}
                onClick={() => cambiarPrefs({ ...prefs, sonido: !prefs.sonido })}
                className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${prefs.sonido ? 'bg-red-600' : 'bg-slate-300'}`}>
                <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${prefs.sonido ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 p-5">
        <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
          <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">{t("Horario de silencio")}</h3>
          {prefs && (
            <button type="button" role="switch" aria-checked={prefs.silencio.activo} aria-label={t("Horario de silencio")}
              onClick={() => cambiarPrefs({ ...prefs, silencio: { ...prefs.silencio, activo: !prefs.silencio.activo } })}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${prefs.silencio.activo ? 'bg-red-600' : 'bg-slate-300'}`}>
              <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${prefs.silencio.activo ? 'translate-x-4' : 'translate-x-0.5'}`} />
            </button>
          )}
        </div>
        {!prefs ? (
          <p className="text-sm text-slate-400">{t("Cargando…")}</p>
        ) : (
          <div className={prefs.silencio.activo ? '' : 'opacity-50'}>
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              <span>{t("Sin avisos de")}</span>
              <input type="time" value={prefs.silencio.desde} disabled={!prefs.silencio.activo}
                onChange={(ev) => ev.target.value && cambiarPrefs({ ...prefs, silencio: { ...prefs.silencio, desde: ev.target.value } })}
                className="rounded-lg border border-slate-200 px-2 py-1 text-sm" />
              <span>a</span>
              <input type="time" value={prefs.silencio.hasta} disabled={!prefs.silencio.activo}
                onChange={(ev) => ev.target.value && cambiarPrefs({ ...prefs, silencio: { ...prefs.silencio, hasta: ev.target.value } })}
                className="rounded-lg border border-slate-200 px-2 py-1 text-sm" />
              <span className="text-xs text-slate-400">{t("(hora de Madrid)")}</span>
            </div>
            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={prefs.silencio.finDeSemana} disabled={!prefs.silencio.activo} className="accent-red-600"
                onChange={(ev) => cambiarPrefs({ ...prefs, silencio: { ...prefs.silencio, finDeSemana: ev.target.checked } })} />{t("Y todo el fin de semana")}</label>
            <p className="mt-3 text-xs text-slate-500">{t("Vale para el aviso y para el correo. Los mensajes directos del chat y las vistas llegan siempre: son lo urgente. Los plazos que caigan en silencio se avisan al terminar.")}{prefs.silencio.activo && enSilencioAhora && <span className="ml-1 font-semibold text-slate-700">{t("Ahora mismo estás en silencio.")}</span>}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Configuracion() {
  const { rol: myRol } = useOrganizacion();
  const esGestor = myRol === 'propietario' || myRol === 'admin';
  // "Gestión de Usuarios" (añadir/quitar miembros, roles, permisos) no
  // aparece siquiera como pestaña para quien no sea propietario/admin --
  // antes se mostraba a cualquiera y solo se ocultaban los botones dentro
  // del panel, dejando la pestaña visible sin motivo para un rol "miembro".
  const visibleOtherSections = OTHER_SECTIONS.filter(
    // Automatizaciones: igual, solo quien puede activarlas y configurarlas.
    (s) => (s.key !== 'usuarios' && s.key !== 'automatizaciones') || myRol === 'propietario' || myRol === 'admin',
  );
  const { theme, setTheme } = useTheme();
  // Permite enlazar directamente a una sección concreta (p.ej. desde el aviso
  // de "conéctalo desde Configuración → Integraciones" en Comunicación Externa)
  // con ?section=integraciones, en vez de dejar siempre a quien llega en Apariencia.
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeSection, setActiveSection] = useState<SectionKey>(() => {
    const requested = searchParams.get('section') as SectionKey | null;
    return requested && SECCIONES_VALIDAS.includes(requested) ? requested : 'apariencia';
  });
  // Si cambia ?section= estando ya aquí (p.ej. "Ver Trazabilidad" desde Seguridad).
  useEffect(() => {
    const requested = searchParams.get('section') as SectionKey | null;
    if (requested && SECCIONES_VALIDAS.includes(requested)) { setActiveSection(requested); setEnMenuMovil(false); }
    else if (!requested) setEnMenuMovil(true); // «atrás» hasta la lista (en el móvil)
  }, [searchParams]);
  // Móvil (13/11/2026): como los ajustes del teléfono, primero la lista de
  // secciones y, al tocar una, la sección a pantalla completa con «‹ Ajustes».
  const [enMenuMovil, setEnMenuMovil] = useState(() => !searchParams.get('section'));
  const contenidoRef = useRef<HTMLDivElement>(null);
  // Cada sección tiene su dirección (?section=…): se puede compartir el enlace y «atrás» vuelve a la anterior.
  const elegirSeccion = (k: SectionKey) => {
    setActiveSection(k); setEnMenuMovil(false); contenidoRef.current?.scrollTo({ top: 0 });
    if (searchParams.get('section') !== k) setSearchParams((prev) => { const n = new URLSearchParams(prev); n.set('section', k); return n; });
  };
  const etiquetaSeccion = (() => {
    const k = activeSection === 'manual' ? 'ayuda' : activeSection;
    const it = [...SECCIONES_CUENTA, ...SECCIONES_DESPACHO].find((x) => x.key === k);
    return it ? t(it.key === 'trazabilidad' && !esGestor && myRol !== 'soporte' ? 'Mi actividad' : it.label) : '';
  })();
  const activeOther = visibleOtherSections.find((s) => s.key === activeSection);

  return (
    <div className="flex flex-col md:flex-row h-full overflow-hidden">

      {/* ── Sub-navegación de Ajustes ── */}
      <aside className={`${enMenuMovil ? 'flex' : 'hidden'} min-h-0 w-full flex-1 flex-col bg-[#f4f6f8] md:flex md:w-64 md:flex-none md:flex-shrink-0 md:border-r md:border-slate-200 md:bg-white z-10`}>
        <div className="px-4 pt-5 pb-2 md:px-6 md:pt-5 md:pb-1">
          <h2 className="text-2xl font-extrabold text-slate-800 md:text-lg">{t("Ajustes")}</h2>
        </div>
        <ProgresoConfiguracion refrescar={activeSection} />
        <div className="min-h-0 flex-1 overflow-y-auto modules-scrollbar p-3 md:p-3">
          <nav className="flex flex-col gap-1 md:gap-0">
            {[
              { titulo: t("Mi cuenta"), items: SECCIONES_CUENTA },
              { titulo: t("Despacho"), items: SECCIONES_DESPACHO.filter((x) => !x.soloGestor || esGestor) },
            ].map((grupo, gi) => (
              <React.Fragment key={grupo.titulo}>
                <p className={`px-3 pb-1 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-400 md:text-[10px] ${gi > 0 ? 'mt-5 md:mt-3' : 'mt-1 md:mt-0'}`}>{t(grupo.titulo)}</p>
                {grupo.items.map((it) => {
                  const Icon = it.icon;
                  const active = activeSection === it.key || (it.key === 'ayuda' && activeSection === 'manual');
                  // Para quien no es propietario/admin, Trazabilidad es solo su actividad.
                  const label = t(it.key === 'trazabilidad' && !esGestor && myRol !== 'soporte' ? 'Mi actividad' : it.label);
                  return (
                    <button key={it.key} type="button" onClick={() => elegirSeccion(it.key)}
                      className={`w-full flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left text-[15px] transition-colors group md:rounded-lg md:border-0 md:bg-transparent md:px-3 md:py-[7px] md:text-sm ${
                        active ? 'md:bg-red-50 md:text-red-700 md:font-semibold text-slate-800 font-medium' : 'text-slate-800 md:text-slate-600 hover:bg-slate-50 hover:text-slate-900 font-medium'
                      }`}>
                      <Icon size={16} className={active ? 'text-red-500' : 'text-slate-400 group-hover:text-slate-600'} />
                      <span className="min-w-0 flex-1 truncate md:whitespace-normal md:leading-snug">{label}</span>
                      <ChevronRight size={16} className="shrink-0 text-slate-300 md:hidden" />
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </nav>
        </div>
      </aside>

      {/* ── Contenido del ajuste ── */}
      {/* Trazabilidad ocupa todo el hueco (lista + detalle, como su propia
          pantalla); el resto de secciones van centradas con ancho de lectura. */}
      <div ref={contenidoRef} className={`${enMenuMovil ? 'hidden md:flex' : 'flex'} min-h-0 flex-1 flex-col bg-[#f4f6f8] ${activeSection === 'trazabilidad' ? 'overflow-hidden' : 'overflow-y-auto modules-scrollbar'}`}>
        <div className="sticky top-0 z-20 flex items-center gap-2 border-b border-slate-200 bg-white/95 px-2 py-2 backdrop-blur md:hidden">
          <button type="button" onClick={() => { setEnMenuMovil(true); setSearchParams((prev) => { const n = new URLSearchParams(prev); n.delete('section'); return n; }); }} className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-red-600 active:bg-red-50">
            <ChevronLeft size={18} />{t("Ajustes")}</button>
          <span className="min-w-0 flex-1 truncate pr-10 text-center text-sm font-bold text-slate-800">{etiquetaSeccion}</span>
        </div>
        <div className={activeSection === 'trazabilidad' ? 'min-h-0 flex-1' : 'p-4 sm:p-8 lg:p-12'}>
        <div className={activeSection === 'trazabilidad' ? 'h-full' : `mx-auto ${activeSection === 'apariencia' ? 'max-w-6xl' : 'max-w-4xl'}`}>

          {activeSection === 'apariencia' ? (
            <>
              <CabeceraAjuste icon={Palette} titulo={t("Apariencia")}
                descripcion={t("Modo claro u oscuro, tema de color, tamaño del texto y animaciones. Se guarda en tu cuenta y se aplica en todos tus dispositivos.")} />

              {/* Ajustes a la izquierda y, a la derecha, una muestra en vivo
                  con piezas reales de la app (cambia al momento). */}
              <div className="mb-2 grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
                <div className="min-w-0">
                  <SelectorModo />
                  <SelectorTexto />
                  <SelectorMovimiento />
                  <SelectorFiestas />
                </div>
                <div className="min-w-0 lg:sticky lg:top-0 lg:self-start">
                  <MuestraApariencia />
                </div>
              </div>

              {/* Tema del sistema */}
              <section className="mb-10">
                <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Tema del Entorno de Trabajo")}</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-10 mt-6">
                  {PALETTES.map((p) => (
                    <PaletteCard
                      key={p.id}
                      p={p}
                      active={theme === p.id}
                      onClick={() => setTheme(p.id)}
                    />
                  ))}
                </div>
              </section>

              {/* 15/10/2026: sin colores a medida -- solo los temas predefinidos, cada
                  uno con su versión clara y oscura, para que todo se vea siempre bien. */}
              <p className="text-xs text-slate-500">{t("Cada tema tiene su versión clara y oscura: elige el modo arriba y el tema aquí.")}</p>
            </>
          ) : activeSection === 'manual' || activeSection === 'ayuda' ? (
            <>
              <CabeceraAjuste icon={LifeBuoy} titulo={t("Ayuda")}
                descripcion={t("El manual de Dominica, el Centro de soporte y la versión que usas.")} />
              <div className="mb-6 flex gap-1 rounded-xl border border-slate-200 bg-white p-1 w-fit" role="tablist">
                {([['manual', t("Manual de usuario"), BookOpen], ['ayuda', t("Soporte y versión"), Info]] as const).map(([k, label, Ic]) => (
                  <button key={k} type="button" role="tab" aria-selected={activeSection === k} onClick={() => elegirSeccion(k)}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${activeSection === k ? 'bg-red-50 text-red-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                    <Ic size={15} />{label}
                  </button>
                ))}
              </div>
              {activeSection === 'manual' ? <ManualPanel /> : <AyudaPanel />}
            </>
          ) : activeSection === 'despacho' ? (
            <><DespachoPanel /><TiposExpedientePanel /><NormasExpedientesPanel /></>
          ) : activeSection === 'misdatos' ? (
            <MisDatosPanel />
          ) : activeSection === 'perfil' ? (
            <PerfilPanel />
          ) : activeSection === 'preferencias' ? (
            <PreferenciasTrabajoPanel />
          ) : activeSection === 'privacidad' && esGestor ? (
            <PrivacidadPanel />
          ) : activeSection === 'migraciones' && esGestor ? (
            <MigracionesPanel />
          ) : activeSection === 'notificaciones' ? (
            <>
              <CabeceraAjuste icon={Bell} titulo={t('Notificaciones')}
                descripcion={t('Qué te avisa y cómo: en este dispositivo, por correo y en qué horario.')} />
              <NotificacionesPanel />
            </>
          ) : activeSection === 'seguridad' ? (
            <SeguridadPanel />
          ) : activeSection === 'integraciones' ? (
            <IntegracionesPanel canManage={myRol === 'propietario' || myRol === 'admin'} />
          ) : activeSection === 'automatizaciones' && (myRol === 'propietario' || myRol === 'admin') ? (
            <AutomatizacionesPanel />
          ) : activeSection === 'skills' ? (
            <SkillsPanel />
          ) : activeSection === 'trazabilidad' ? (
            <div className="h-full min-h-[520px] overflow-hidden">
              <Trazabilidad />
            </div>
          ) : activeSection === 'usuarios' ? (
            <UsuariosPanel />
          ) : (
            <div className="flex flex-col items-center justify-center text-center py-24">
              <div className="w-14 h-14 rounded-2xl bg-slate-100 flex items-center justify-center mb-4">
                {activeOther && <activeOther.icon size={24} className="text-slate-400" />}
              </div>
              <h1 className="text-xl font-extrabold text-slate-800 mb-1">{activeOther && t(activeOther.label)}</h1>
              <p className="text-sm text-slate-500 max-w-sm">{activeOther && t(activeOther.desc)}</p>
              <span className="mt-4 px-3 py-1 bg-slate-100 text-slate-500 text-[10px] font-bold uppercase tracking-wider rounded-full border border-slate-200">{t("Próximamente")}</span>
            </div>
          )}

        </div>
        </div>
      </div>
    </div>
  );
}

