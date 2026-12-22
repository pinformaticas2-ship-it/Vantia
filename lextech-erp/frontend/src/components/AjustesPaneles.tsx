import React, { useEffect, useMemo, useState } from 'react';
import { useAuth, useClerk, useUser } from '@clerk/clerk-react';
import { Link } from 'react-router-dom';
import { BookOpen, Camera, Copy, Download, ExternalLink, Keyboard, LifeBuoy, Loader2, LogOut, Moon, Monitor, PartyPopper, Sparkles, Sun, Globe, Scale, SlidersHorizontal, Trash2, Type, UserRound, type LucideIcon } from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api';
import { DURACIONES_EVENTO, PAGINAS_INICIO, TAMANOS_TEXTO, usePreferencias, Modo } from '../lib/preferencias';
import { IDIOMAS, locale, t } from '../lib/i18n';
import { AyudaAtajos } from './AtajosTeclado';
import { aviso, confirmar } from "../lib/avisos";

// Secciones nuevas de Ajustes (14/10/2026): Mi perfil, Preferencias de trabajo,
// Datos y privacidad, y el selector de modo claro/oscuro de Apariencia.

export const Tarjeta = ({ titulo, children, extra }: { titulo: string; children: React.ReactNode; extra?: React.ReactNode }) => (
  <div className="bg-white rounded-2xl border border-slate-200 p-5">
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200 pb-2">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider">{titulo}</h3>
      {extra}
    </div>
    {children}
  </div>
);

function useEstadoGuardado() {
  const [estado, setEstado] = useState<'' | 'guardando' | 'ok' | 'error'>('');
  const texto = estado === 'guardando' ? t('Guardando…') : estado === 'ok' ? t('Guardado') : estado === 'error' ? t('No se pudo guardar') : '';
  return { estado, setEstado, etiqueta: <span className={`text-[11px] ${estado === 'error' ? 'text-red-600' : 'text-slate-400'}`}>{texto}</span> };
}

// ── Apariencia: modo claro / oscuro / como el sistema ──────────────────────
export function SelectorModo() {
  const { prefs, guardar } = usePreferencias();
  const opciones: { v: Modo; label: string; Icon: any; desc: string }[] = [
    { v: 'claro', label: t("Claro"), Icon: Sun, desc: t("Fondo blanco") },
    { v: 'oscuro', label: t("Oscuro"), Icon: Moon, desc: t("Descansa la vista") },
    { v: 'sistema', label: t("Como el sistema"), Icon: Monitor, desc: t("Sigue a tu ordenador") },
  ];
  return (
    <section className="mb-10">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Modo")}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {opciones.map(({ v, label, Icon, desc }) => {
          const activo = prefs.modo === v;
          return (
            <button key={v} type="button" onClick={() => void guardar({ modo: v }).catch(() => {})}
              className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${activo ? 'border-red-600 bg-red-600/10' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
              <Icon size={18} className={activo ? 'text-red-600' : 'text-slate-400'} />
              <span>
                <span className="block text-sm font-semibold text-slate-800">{t(label)}</span>
                <span className="block text-xs text-slate-500">{t(desc)}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ── Apariencia: tamaño del texto (16/10/2026) ───────────────────────────
export function SelectorTexto() {
  const { prefs, guardar } = usePreferencias();
  return (
    <section className="mb-10">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Tamaño del texto")}</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {TAMANOS_TEXTO.map(({ valor, label, px }) => {
          const activo = prefs.texto === valor;
          return (
            <button key={valor} type="button" onClick={() => void guardar({ texto: valor }).catch(() => {})}
              className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${activo ? 'border-red-600 bg-red-600/10' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
              <Type size={Math.round(16 * (px / 16))} className={activo ? 'text-red-600' : 'text-slate-400'} />
              {/* Cada opción en su propio tamaño, sin escalar con el elegido */}
              <span className="block font-semibold text-slate-800" style={{ fontSize: `${px * 0.875}px` }}>{t(label)}</span>
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-500">{t("Agranda la letra de toda la aplicación en tus dispositivos. Si necesitas más, el zoom del navegador (Ctrl y +) también funciona.")}</p>
    </section>
  );
}

// ── Cabecera común de cada sección de Ajustes (12/11/2026) ────────────────
// Antes cada sección tenía la suya (una oscura enorme en Apariencia, un
// título suelto en otras, nada en Mi perfil): ahora todas la misma.
export function CabeceraAjuste({ icon: Icon, titulo, descripcion, extra }: {
  icon: LucideIcon;
  titulo: string;
  descripcion: React.ReactNode;
  extra?: React.ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-start gap-4">
      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-red-600 shadow-sm">
        <Icon size={20} />
      </div>
      <div className="min-w-0 flex-1">
        <h1 className="text-2xl font-extrabold leading-tight text-slate-800">{titulo}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">{descripcion}</p>
      </div>
      {extra && <div className="shrink-0">{extra}</div>}
    </div>
  );
}

// ── Apariencia: menos animaciones (12/11/2026) ───────────────────────────
export function SelectorMovimiento() {
  const { prefs, guardar } = usePreferencias();
  const activo = prefs.menosAnimaciones;
  return (
    <section className="mb-10">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Movimiento")}</h3>
      <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="flex min-w-0 items-center gap-3">
          <Sparkles size={18} className="shrink-0 text-slate-400" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-800">{t("Menos animaciones")}</span>
            <span className="block text-xs text-slate-500">{t("Quita los fundidos y desplazamientos: todo aparece al instante. Útil si te marean o en ordenadores lentos.")}</span>
          </span>
        </span>
        <button type="button" role="switch" aria-checked={activo} aria-label={t("Menos animaciones")}
          onClick={() => void guardar({ menosAnimaciones: !activo }).catch(() => {})}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${activo ? 'bg-red-600' : 'bg-slate-300'}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${activo ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      </div>
    </section>
  );
}

// ── Apariencia: decoración de fechas señaladas (22/12/2026) ──────────────
// Navidad, Lotería, Nochevieja, Reyes, Halloween… Activada por defecto; cada
// persona la puede quitar y se guarda en su cuenta (vale en todos sus equipos).
export function SelectorFiestas() {
  const { prefs, guardar } = usePreferencias();
  const activo = prefs.fiestas !== false;
  return (
    <section className="mb-10">
      <h3 className="text-sm font-bold text-slate-800 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">{t("Fechas señaladas")}</h3>
      <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <span className="flex min-w-0 items-center gap-3">
          <PartyPopper size={18} className="shrink-0 text-slate-400" />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-800">{t("Decoración de fechas señaladas")}</span>
            <span className="block text-xs text-slate-500">{t("Navidad, Lotería, Nochevieja, Reyes, Halloween… Si la quitas, la app se ve normal todo el año.")}</span>
          </span>
        </span>
        <button type="button" role="switch" aria-checked={activo} aria-label={t("Decoración de fechas señaladas")}
          onClick={() => void guardar({ fiestas: !activo }).catch(() => {})}
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${activo ? 'bg-red-600' : 'bg-slate-300'}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${activo ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      </div>
    </section>
  );
}

// ── Apariencia: muestra en vivo (12/11/2026) ─────────────────────────────
// Piezas reales de la app (no un dibujo): cambian al momento con el modo,
// el tema, el tamaño del texto y las animaciones que elijas.
export function MuestraApariencia() {
  const [interruptor, setInterruptor] = useState(true);
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{t("Así se ve")}</p>
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600"><Scale size={17} /></div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{t("Exp. 2026/0142 · Reclamación de cantidad")}</p>
          <p className="truncate text-xs text-slate-500">{t("Juzgado de 1ª Instancia nº 3 · próxima vista el 18 nov.")}</p>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-slate-600">{t("El texto de toda la aplicación se verá con este tamaño y estos colores, en el modo que hayas elegido.")}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-bold text-red-700">{t("En plazo")}</span>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700">{t("Vence mañana")}</span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">{t("Archivado")}</span>
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">{t("Botón principal")}</button>
        <button type="button" className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">{t("Secundario")}</button>
        <button type="button" role="switch" aria-checked={interruptor} aria-label={t("Interruptor de ejemplo")} onClick={() => setInterruptor((v) => !v)}
          className={`relative ml-auto inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${interruptor ? 'bg-red-600' : 'bg-slate-300'}`}>
          <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${interruptor ? 'translate-x-4' : 'translate-x-0.5'}`} />
        </button>
      </div>
    </div>
  );
}

// ── Mi perfil ─────────────────────────────────────────────────────────────
// 12/11/2026: el nombre y la foto se cambian aquí (antes había que ir a
// Seguridad, a la pantalla de Clerk). El correo de acceso sigue en Seguridad
// porque hay que verificar el nuevo con un código.
const FOTO_MAX_MB = 8;

export function PerfilPanel() {
  const { user, isLoaded } = useUser();
  const { prefs, guardar } = usePreferencias();
  const [nombre, setNombre] = useState('');
  const [apellidos, setApellidos] = useState('');
  const [cargo, setCargo] = useState(prefs.cargo);
  const [telefono, setTelefono] = useState(prefs.telefono);
  const [guardando, setGuardando] = useState(false);
  const [foto, setFoto] = useState<'' | 'subiendo' | 'quitando'>('');
  const fotoRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    setNombre(user.firstName || '');
    setApellidos(user.lastName || '');
  }, [user?.id, user?.firstName, user?.lastName]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCargo(prefs.cargo); setTelefono(prefs.telefono); }, [prefs.cargo, prefs.telefono]);

  const nombreCambiado = !!user && (nombre.trim() !== (user.firstName || '') || apellidos.trim() !== (user.lastName || ''));
  const prefsCambiadas = cargo.trim() !== prefs.cargo || telefono.trim() !== prefs.telefono;
  const cambiado = nombreCambiado || prefsCambiadas;
  const telefonoValido = !telefono.trim() || /^[+()\d\s-]{6,30}$/.test(telefono.trim());
  const nombreValido = !!nombre.trim();

  // Si te vas con cambios sin guardar, el navegador avisa.
  useEffect(() => {
    if (!cambiado) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [cambiado]);

  const onGuardar = async () => {
    if (!user || !nombreValido || !telefonoValido) return;
    setGuardando(true);
    try {
      if (nombreCambiado) await user.update({ firstName: nombre.trim(), lastName: apellidos.trim() });
      if (prefsCambiadas) await guardar({ cargo: cargo.trim(), telefono: telefono.trim() });
      aviso.ok(t("Perfil guardado"));
    } catch (e: any) {
      aviso.error(e?.errors?.[0]?.longMessage || e?.message || t("No se pudo guardar el perfil"));
    } finally { setGuardando(false); }
  };
  const descartar = () => {
    setNombre(user?.firstName || ''); setApellidos(user?.lastName || '');
    setCargo(prefs.cargo); setTelefono(prefs.telefono);
  };

  const subirFoto = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!/^image\/(png|jpe?g|gif|webp)$/.test(file.type)) { aviso.error(t("Elige una imagen JPG, PNG, GIF o WebP.")); return; }
    if (file.size > FOTO_MAX_MB * 1024 * 1024) { aviso.error(t("La foto pesa demasiado (máximo {FOTO_MAX_MB} MB).", { FOTO_MAX_MB: FOTO_MAX_MB })); return; }
    setFoto('subiendo');
    try { await user.setProfileImage({ file }); aviso.ok(t("Foto actualizada")); }
    catch (e: any) { aviso.error(e?.errors?.[0]?.longMessage || t("No se pudo cambiar la foto")); }
    finally { setFoto(''); }
  };
  const quitarFoto = async () => {
    if (!user) return;
    if (!(await confirmar({ titulo: t("¿Quitar tu foto?"), mensaje: t("Se verán tus iniciales en su lugar."), confirmar: t("Quitar foto") }))) return;
    setFoto('quitando');
    try { await user.setProfileImage({ file: null }); aviso.ok(t("Foto quitada")); }
    catch (e: any) { aviso.error(e?.errors?.[0]?.longMessage || t("No se pudo quitar la foto")); }
    finally { setFoto(''); }
  };

  if (!isLoaded || !user) {
    return <div className="flex justify-center py-24"><Loader2 className="animate-spin text-slate-300" size={26} /></div>;
  }

  const nombreVisible = [nombre.trim(), apellidos.trim()].filter(Boolean).join(' ') || t('Sin nombre');
  const iniciales = nombreVisible.split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('');
  const input = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-300';
  const etiqueta = 'mb-1 block text-xs font-semibold text-slate-600';

  return (
    <div className="space-y-6">
      <CabeceraAjuste icon={UserRound} titulo={t("Mi perfil")}
        descripcion={t("Tu nombre, tu foto y cómo te ven tus compañeros del despacho.")} />

      <Tarjeta titulo={t("Foto")}>
        <div className="flex flex-wrap items-center gap-5">
          <div className="relative h-20 w-20 shrink-0">
            {user.hasImage
              ? <img src={user.imageUrl} alt={t("Tu foto")} className="h-20 w-20 rounded-full object-cover ring-1 ring-slate-200" />
              : <div className="flex h-20 w-20 items-center justify-center rounded-full bg-slate-200 text-xl font-bold text-slate-500">{iniciales || '?'}</div>}
            {foto && <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40"><Loader2 size={18} className="animate-spin text-white" /></div>}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => fotoRef.current?.click()} disabled={!!foto}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                <Camera size={14} /> {user.hasImage ? t("Cambiar foto") : t("Subir foto")}
              </button>
              {user.hasImage && (
                <button type="button" onClick={() => void quitarFoto()} disabled={!!foto}
                  className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-60">
                  <Trash2 size={14} />{" "}{t("Quitar")}</button>
              )}
            </div>
            <p className="mt-2 text-xs text-slate-500">{t("JPG, PNG, GIF o WebP, hasta")}{" "}{FOTO_MAX_MB}{" "}{t("MB. Mejor una foto cuadrada de tu cara.")}</p>
            <input ref={fotoRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void subirFoto(f); }} />
          </div>
        </div>
      </Tarjeta>

      <Tarjeta titulo={t("Tus datos")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className={etiqueta}>{t("Nombre")}</span>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={60} autoComplete="given-name" className={input} />
            {!nombreValido && <span className="peligro mt-1 block text-[11px] text-red-600">{t("El nombre no puede quedar vacío.")}</span>}
          </label>
          <label className="block">
            <span className={etiqueta}>{t("Apellidos")}</span>
            <input value={apellidos} onChange={(e) => setApellidos(e.target.value)} maxLength={80} autoComplete="family-name" className={input} />
          </label>
          <label className="block">
            <span className={etiqueta}>{t("Cargo")}</span>
            <input value={cargo} onChange={(e) => setCargo(e.target.value)} maxLength={100} placeholder={t("Ej. Abogada, Procuradora, Administración")} className={input} />
            <span className="mt-1 block text-[11px] text-slate-400">{t("Se ve junto a tu nombre en el chat.")}</span>
          </label>
          <label className="block">
            <span className={etiqueta}>{t("Teléfono de contacto")}</span>
            <input value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={30} placeholder="+34 600 000 000" inputMode="tel" autoComplete="tel" className={input} />
            {!telefonoValido && <span className="peligro mt-1 block text-[11px] text-red-600">{t("Solo números, espacios, + ( ) y guiones.")}</span>}
          </label>
          <div className="sm:col-span-2">
            <span className={etiqueta}>{t("Correo de acceso")}</span>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <span className="truncate text-sm text-slate-600">{user.primaryEmailAddress?.emailAddress || '—'}</span>
              <Link to="/dashboard/config?section=seguridad" className="text-xs font-semibold text-red-600 hover:underline">{t("Cambiar en Seguridad")}</Link>
            </div>
          </div>
        </div>

        {/* Así te ven los demás */}
        <div className="mt-5 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">{t("Así te ven en el despacho")}</p>
          <div className="flex items-center gap-3">
            {user.hasImage
              ? <img src={user.imageUrl} alt="" className="h-10 w-10 rounded-full object-cover" />
              : <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-500">{iniciales || '?'}</div>}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-800">{nombreVisible}</p>
              <p className="truncate text-xs text-slate-500">{[cargo.trim() || t('Sin cargo'), telefono.trim()].filter(Boolean).join(' · ')}</p>
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <p className="text-xs text-slate-500">{t("Tu firma de correo se gestiona en")}{" "}<Link to="/dashboard/correo" className="font-semibold text-red-600 hover:underline">{t("Correo → Firmas")}</Link>.</p>
          <div className="flex items-center gap-2">
            {cambiado && !guardando && (
              <button type="button" onClick={descartar} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100">{t("Descartar")}</button>
            )}
            <button type="button" onClick={() => void onGuardar()} disabled={!cambiado || guardando || !nombreValido || !telefonoValido}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
              {guardando && <Loader2 size={14} className="animate-spin" />} {cambiado ? t("Guardar cambios") : t("Guardado")}
            </button>
          </div>
        </div>
      </Tarjeta>
    </div>
  );
}

// ── Preferencias de trabajo ───────────────────────────────────────────────
// 12/11/2026: idioma, zona horaria, formato de hora, duración de los eventos,
// vista inicial de la Agenda y confirmar antes de enviar correos.
const ZONAS_HABITUALES = ['Europe/Madrid', 'Atlantic/Canary', 'Europe/Lisbon', 'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'America/New_York', 'America/Mexico_City', 'America/Bogota', 'America/Buenos_Aires'];

function nombreZona(z: string): string {
  try {
    const desfase = new Intl.DateTimeFormat('en-GB', { timeZone: z, timeZoneName: 'shortOffset' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value || '';
    return `${z.replace(/_/g, ' ').replace('/', ' · ')} (${desfase.replace('GMT', 'UTC')})`;
  } catch { return z; }
}

function Interruptor({ activo, etiqueta, onClick }: { activo: boolean; etiqueta: string; onClick: () => void }) {
  return (
    <button type="button" role="switch" aria-checked={activo} aria-label={etiqueta} onClick={onClick}
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${activo ? 'bg-red-600' : 'bg-slate-300'}`}>
      <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${activo ? 'translate-x-4' : 'translate-x-0.5'}`} />
    </button>
  );
}

export function PreferenciasTrabajoPanel() {
  const { prefs, guardar } = usePreferencias();
  const g = useEstadoGuardado();
  const [ayuda, setAyuda] = useState(false);
  const cambiar = async (c: Parameters<typeof guardar>[0]) => {
    g.setEstado('guardando');
    try { await guardar(c); g.setEstado('ok'); } catch { g.setEstado('error'); }
  };
  const zonaOrdenador = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const todasLasZonas = useMemo<string[]>(() => {
    try { return (Intl as any).supportedValuesOf?.('timeZone') || []; } catch { return []; }
  }, []);
  const otrasZonas = todasLasZonas.filter((z) => !ZONAS_HABITUALES.includes(z));
  const ahora = new Date();
  const fila = 'flex flex-wrap items-center justify-between gap-3 py-3 border-b border-slate-100 last:border-0';
  const select = 'max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-300';
  const Texto = ({ titulo, desc }: { titulo: string; desc: React.ReactNode }) => (
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium text-slate-700">{titulo}</p>
      <p className="text-xs text-slate-500">{desc}</p>
    </div>
  );
  return (
    <div className="space-y-6">
      <CabeceraAjuste icon={SlidersHorizontal} titulo={t('Preferencias de trabajo')}
        descripcion={t('Idioma, horarios y cómo se comportan la Agenda y el Correo. Se guarda en tu cuenta y vale en todos tus dispositivos.')}
        extra={g.etiqueta} />

      <Tarjeta titulo={t('Idioma y región')}>
        <div className={fila}>
          <Texto titulo={t('Idioma de la aplicación')}
            desc={t('Los documentos que genera la app (escritos, plantillas, facturas y correos a clientes) siguen en español.')} />
          <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-0.5" role="radiogroup" aria-label={t('Idioma de la aplicación')}>
            {IDIOMAS.map((i) => (
              <button key={i.valor} type="button" role="radio" aria-checked={prefs.idioma === i.valor}
                onClick={() => void cambiar({ idioma: i.valor })}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${prefs.idioma === i.valor ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                <Globe size={13} className="opacity-60" /> {i.nativo}
              </button>
            ))}
          </div>
        </div>
        <div className={fila}>
          <Texto titulo={t('Zona horaria')}
            desc={t('Para mostrar las horas de la Agenda, los correos y los avisos. Ahora son las {hora}.', { hora: ahora.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', timeZone: prefs.zonaHoraria || undefined, hour12: prefs.formatoHora === '12h' }) })} />
          <select value={prefs.zonaHoraria} onChange={(e) => void cambiar({ zonaHoraria: e.target.value })} className={`${select} w-72`} aria-label={t('Zona horaria')}>
            <option value="">{t('Automática (la de este ordenador: {zona})', { zona: zonaOrdenador })}</option>
            <optgroup label={t('Habituales')}>
              {ZONAS_HABITUALES.map((z) => <option key={z} value={z}>{nombreZona(z)}</option>)}
            </optgroup>
            {otrasZonas.length > 0 && (
              <optgroup label={t('Todas')}>
                {otrasZonas.map((z) => <option key={z} value={z}>{nombreZona(z)}</option>)}
              </optgroup>
            )}
          </select>
        </div>
        <div className={fila}>
          <Texto titulo={t('Formato de hora')} desc={t('Cómo se escriben las horas en toda la aplicación.')} />
          <select value={prefs.formatoHora} onChange={(e) => void cambiar({ formatoHora: e.target.value as '24h' | '12h' })} className={select} aria-label={t('Formato de hora')}>
            <option value="24h">{t('24 horas (17:30)')}</option>
            <option value="12h">{t('12 horas (5:30 p. m.)')}</option>
          </select>
        </div>
      </Tarjeta>

      <Tarjeta titulo={t('Al trabajar')}>
        <div className={fila}>
          <Texto titulo={t('Página de inicio')} desc={t('Lo primero que ves al entrar en Dominica.')} />
          <select value={prefs.inicio} onChange={(e) => void cambiar({ inicio: e.target.value })} className={select} aria-label={t('Página de inicio')}>
            {PAGINAS_INICIO.map((p) => <option key={p.path} value={p.path}>{t(p.label)}</option>)}
          </select>
        </div>
      </Tarjeta>

      <Tarjeta titulo={t('Agenda')}>
        <div className={fila}>
          <Texto titulo={t('Vista al abrir la Agenda')} desc={t('Mes, semana o día.')} />
          <select value={prefs.vistaAgenda} onChange={(e) => void cambiar({ vistaAgenda: e.target.value as 'month' | 'week' | 'day' })} className={select} aria-label={t('Vista al abrir la Agenda')}>
            <option value="month">{t('Mes')}</option>
            <option value="week">{t('Semana')}</option>
            <option value="day">{t('Día')}</option>
          </select>
        </div>
        <div className={fila}>
          <Texto titulo={t('Duración de un evento nuevo')} desc={t('Al crear un evento, la hora de fin se pone sola con esta duración.')} />
          <select value={prefs.duracionEvento} onChange={(e) => void cambiar({ duracionEvento: Number(e.target.value) })} className={select} aria-label={t('Duración de un evento nuevo')}>
            {DURACIONES_EVENTO.map((m) => (
              <option key={m} value={m}>{m < 60 ? t('{n} minutos', { n: m }) : m === 60 ? t('1 hora') : m % 60 ? t('{h} h y {m} min', { h: Math.floor(m / 60), m: m % 60 }) : t('{n} horas', { n: m / 60 })}</option>
            ))}
          </select>
        </div>
        <div className={fila}>
          <Texto titulo={t('La semana empieza en')} desc={t('En el calendario de la Agenda.')} />
          <select value={prefs.primerDia} onChange={(e) => void cambiar({ primerDia: e.target.value as 'lunes' | 'domingo' })} className={select} aria-label={t('La semana empieza en')}>
            <option value="lunes">{t('Lunes')}</option>
            <option value="domingo">{t('Domingo')}</option>
          </select>
        </div>
      </Tarjeta>

      <Tarjeta titulo={t('Correo')}>
        <div className={fila}>
          <Texto titulo={t('Confirmar antes de enviar')} desc={t('Antes de enviar un correo te pregunta, con el destinatario y el asunto a la vista. Evita envíos por error.')} />
          <Interruptor activo={prefs.confirmarEnvio} etiqueta={t('Confirmar antes de enviar')} onClick={() => void cambiar({ confirmarEnvio: !prefs.confirmarEnvio })} />
        </div>
        <div className={fila}>
          <Texto titulo={t('Resumen semanal por correo')} desc={t('Cada lunes por la mañana: tus tareas vencidas, los plazos y citas de la semana y tus expedientes parados. Sale de tu propia cuenta de correo conectada en Dominica; si la semana está tranquila, no llega nada.')} />
          <Interruptor activo={prefs.resumenSemanal} etiqueta={t('Resumen semanal por correo')} onClick={() => void cambiar({ resumenSemanal: !prefs.resumenSemanal })} />
        </div>
      </Tarjeta>

      <Tarjeta titulo={t('Atajos de teclado')}>
        <div className={fila}>
          <Texto titulo={t('Usar atajos de teclado')} desc={t('Por ejemplo, G y luego A para ir a la Agenda, o / para buscar.')} />
          <Interruptor activo={prefs.atajos} etiqueta={t('Usar atajos de teclado')} onClick={() => void cambiar({ atajos: !prefs.atajos })} />
        </div>
        <button type="button" onClick={() => setAyuda(true)} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:underline">
          <Keyboard size={13} /> {t('Ver todos los atajos (o pulsa ?)')}
        </button>
        {ayuda && <AyudaAtajos onClose={() => setAyuda(false)} />}
      </Tarjeta>
    </div>
  );
}

// ── Datos del despacho (RGPD) (propietario/administradores; antes «Datos y privacidad») ──────────────────────
export function PrivacidadPanel() {
  const { getToken } = useAuth();
  const [datos, setDatos] = useState<{ retencionMeses: number | null; desde: string | null; registros: number; opciones: number[] } | null>(null);
  const [error, setError] = useState('');
  const [exportando, setExportando] = useState(false);
  const g = useEstadoGuardado();
  const cargar = async () => {
    try {
      const res = await apiFetch('/api/privacidad', { getToken });
      if (res?.success === false) throw new Error(res.error);
      setDatos(res.data);
    } catch (e: any) { setError(e?.message || t("No se pudo cargar")); }
  };
  useEffect(() => { void cargar(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const cambiarRetencion = async (valor: string) => {
    const meses = valor === '' ? null : Number(valor);
    if (meses && datos?.desde && !(await confirmar({ titulo: t("¿Borrar la trazabilidad de más de {meses} meses?", { meses: meses }), mensaje: t("Los registros más antiguos se eliminarán para siempre. Esto no se puede deshacer."), confirmar: t("Borrar y guardar"), peligro: true }))) return;
    g.setEstado('guardando');
    try {
      const res = await apiFetch('/api/privacidad', { method: 'PUT', getToken, body: JSON.stringify({ retencionMeses: meses }) });
      if (res?.success === false) throw new Error(res.error);
      g.setEstado('ok');
      await cargar();
    } catch (e: any) { g.setEstado('error'); setError(e?.message || ''); }
  };

  const exportar = async () => {
    setExportando(true); setError('');
    try {
      const token = await getToken();
      const res = await fetch(resolveApiUrl('/api/privacidad/exportar'), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(t("No se pudo exportar"));
      const blob = await res.blob();
      const nombre = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'vantia-datos.json';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e: any) { setError(e?.message || t("No se pudo exportar")); } finally { setExportando(false); }
  };

  return (
    <div className="space-y-6">
      <Tarjeta titulo={t("Cuánto se guarda la trazabilidad")} extra={g.etiqueta}>
        <p className="text-sm text-slate-600">{t("La trazabilidad guarda datos personales de quienes trabajan en el despacho (IP, dispositivo, horarios y acciones). El RGPD pide no guardarlos más tiempo del necesario: lo habitual son 12 meses.")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <select value={datos?.retencionMeses ?? ''} disabled={!datos} onChange={(e) => void cambiarRetencion(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-300">
            <option value="">{t("Sin límite")}</option>
            {(datos?.opciones || [6, 12, 24, 36, 60]).map((m) => <option key={m} value={m}>{m}{" "}{t("meses")}</option>)}
          </select>
          {datos && (
            <span className="text-xs text-slate-500">
              {datos.registros.toLocaleString('es-ES')}{" "}{t("registros")}{datos.desde ? t(", desde el {toLocaleDateString}", { toLocaleDateString: new Date(datos.desde).toLocaleDateString('es-ES') }) : ''}.
            </span>
          )}
        </div>
        <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-500"><Trash2 size={12} className="mt-0.5 shrink-0" />{" "}{t("Lo que pase del plazo se borra solo cada día.")}</p>
      </Tarjeta>
      <Tarjeta titulo={t("Exportar los datos del despacho")}>
        <p className="text-sm text-slate-600">{t("Descarga un archivo con clientes y contactos, expedientes, tareas, agenda, facturación, vistas, miembros y trazabilidad del despacho. No incluye los correos ni los chats: son de cada persona.")}</p>
        <button type="button" onClick={() => void exportar()} disabled={exportando}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
          {exportando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{" "}{t("Descargar (JSON)")}</button>
        <p className="mt-2 text-xs text-slate-500">{t("La exportación queda registrada en la trazabilidad.")}</p>
      </Tarjeta>
      {error && <p className="peligro text-sm text-red-600">{error}</p>}
    </div>
  );
}

// ── Integraciones: correo y Quipu (se configuran en su módulo; aquí, su estado) ──
export function IntegracionesPropias() {
  const { getToken } = useAuth();
  const [correo, setCorreo] = useState<{ n: number; avisos: number } | null>(null);
  const [quipu, setQuipu] = useState<{ connected: boolean; otra?: string } | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const r = await apiFetch('/api/email/accounts', { getToken });
        const cuentas: any[] = Array.isArray(r?.data) ? r.data : [];
        setCorreo({ n: cuentas.length, avisos: cuentas.filter((c) => c.sync_warning || c.envio_warning).length });
      } catch { setCorreo({ n: 0, avisos: 0 }); }
      try {
        const r = await apiFetch('/api/quipu/status', { getToken });
        setQuipu({ connected: Boolean(r?.data?.connected), otra: r?.data?.connectedInOtherOrg });
      } catch { setQuipu({ connected: false }); }
    })();
  }, [getToken]);
  const Estado = ({ ok, aviso, texto }: { ok: boolean; aviso?: boolean; texto: string }) => (
    <span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-bold uppercase ${aviso ? 'bg-amber-50 text-amber-700' : ok ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{texto}</span>
  );
  return (
    <div className="mb-6 grid gap-4 sm:grid-cols-2">
      <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-slate-800">{t("Correo")}</p>
            <p className="mt-1 text-xs text-slate-500">
              {correo === null ? t("Comprobando…") : correo.n === 0 ? t("Ninguna cuenta conectada en esta organización.")
                : t("{n} cuenta{v} conectada{v2}{v3}.", { n: correo.n, v: correo.n === 1 ? '' : 's', v2: correo.n === 1 ? '' : 's', v3: correo.avisos ? ` · ${correo.avisos} con avisos` : '' })}
            </p>
          </div>
          {correo && <Estado ok={correo.n > 0} aviso={correo.avisos > 0} texto={correo.avisos ? t('Revisar') : correo.n ? t('Conectado') : t('Sin conectar')} />}
        </div>
        <Link to="/dashboard/correo" className="mt-4 inline-flex items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
          {correo?.n ? t("Gestionar cuentas y firmas") : t("Conectar una cuenta")}
        </Link>
      </div>
      <div className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-slate-800">{t("Quipu (facturación)")}</p>
            <p className="mt-1 text-xs text-slate-500">
              {quipu === null ? t("Comprobando…") : quipu.connected ? t("Las facturas se sincronizan con Quipu.")
                : quipu.otra ? t("Conectado en {otra}, no en esta organización.", { otra: quipu.otra }) : t("Sin conectar.")}
            </p>
          </div>
          {quipu && <Estado ok={quipu.connected} texto={quipu.connected ? t('Conectado') : t('Sin conectar')} />}
        </div>
        <Link to="/dashboard/facturacion" className="mt-4 inline-flex items-center justify-center rounded-lg border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
          {quipu?.connected ? t("Ir a Facturación") : t("Conectar desde Facturación")}
        </Link>
      </div>
    </div>
  );
}

// ── Mis datos (cada persona, 16/10/2026; antes «Mis datos y privacidad») ─────────────────────
// Descargar lo que Dominica guarda de ti (art. 15 RGPD), qué se guarda en el
// navegador, cerrar sesión y eliminar la cuenta.

/** Lo que no se borra al "borrar los datos de este navegador": la sesión de
 *  Clerk (si no, te echa) y el identificador del dispositivo (Trazabilidad). */
const CLAVES_QUE_SE_QUEDAN = /^(__clerk|clerk|lextech_device_id$)/;

async function borrarDatosNavegador() {
  try {
    for (const k of Object.keys(localStorage)) if (!CLAVES_QUE_SE_QUEDAN.test(k)) localStorage.removeItem(k);
  } catch { /* sin almacenamiento */ }
  try { sessionStorage.clear(); } catch { /* idem */ }
  try {
    if ('caches' in window) for (const k of await caches.keys()) await caches.delete(k);
  } catch { /* idem */ }
}

export function MisDatosPanel() {
  const { getToken } = useAuth();
  const clerk = useClerk();
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [eliminando, setEliminando] = useState(false);

  const descargar = async () => {
    setDescargando(true); setError('');
    try {
      const token = await getToken();
      const res = await fetch(resolveApiUrl('/api/privacidad/mis-datos'), { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(t("No se pudieron descargar tus datos"));
      const blob = await res.blob();
      const nombre = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'vantia-mis-datos.json';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e: any) { setError(e?.message || t("No se pudieron descargar tus datos")); } finally { setDescargando(false); }
  };

  const borrarNavegador = async () => {
    if (!(await confirmar({
      titulo: t("¿Borrar los datos de este navegador?"),
      mensaje: t("Se borran las preferencias guardadas en este equipo, la caché y los borradores de correo sin guardar. Tu cuenta y todo lo del despacho no se tocan. La página se recargará."),
      confirmar: t("Borrar y recargar"),
    }))) return;
    await borrarDatosNavegador();
    window.location.reload();
  };

  const eliminarCuenta = async () => {
    setEliminando(true); setError('');
    try {
      const res = await apiFetch('/api/privacidad/eliminar-cuenta', { method: 'POST', getToken, body: JSON.stringify({ confirmacion }) });
      if (res?.success === false) throw new Error(res.error);
      await borrarDatosNavegador();
      await clerk.signOut({ redirectUrl: '/' });
    } catch (e: any) { setError(e?.message || t("No se pudo eliminar la cuenta")); setEliminando(false); }
  };

  const boton = 'inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60';
  return (
    <div className="space-y-6">
      <Tarjeta titulo={t("Descargar mis datos")}>
        <p className="text-sm text-slate-600">{t("Un archivo con lo que Dominica guarda de ti: tu perfil, tus preferencias, los despachos a los que perteneces y tu actividad. Lo que creas dentro de un despacho (clientes, expedientes, documentos) es del despacho: su propietario lo exporta desde Datos del despacho (RGPD).")}</p>
        <button type="button" onClick={() => void descargar()} disabled={descargando} className={`mt-4 ${boton}`}>
          {descargando ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{" "}{t("Descargar (JSON)")}</button>
      </Tarjeta>

      <Tarjeta titulo={t("Cookies y este navegador")}>
        <p className="text-sm text-slate-600">{t("Dominica no usa cookies de publicidad ni de analítica y no envía datos de uso a terceros. Solo guarda lo imprescindible: la sesión iniciada y, en este navegador, tus preferencias y algo de caché para que todo cargue más rápido.")}</p>
        <button type="button" onClick={() => void borrarNavegador()} className={`mt-4 ${boton}`}>
          <Trash2 size={14} />{" "}{t("Borrar los datos de este navegador")}</button>
        <p className="mt-2 text-xs text-slate-500">{t("Útil si algo se ve raro o desactualizado. No cierra la sesión.")}</p>
      </Tarjeta>

      <Tarjeta titulo={t("Sesión")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-600">{t("Cierra la sesión en este dispositivo. Las demás sesiones abiertas se ven y se cierran en Seguridad.")}</p>
          <button type="button" onClick={() => void clerk.signOut({ redirectUrl: '/' })} className={boton}>
            <LogOut size={14} />{" "}{t("Cerrar sesión")}</button>
        </div>
      </Tarjeta>

      <div className="rounded-2xl border border-red-200 bg-white p-5">
        <h3 className="mb-4 border-b border-red-100 pb-2 text-sm font-bold uppercase tracking-wider text-red-700">{t("Eliminar mi cuenta")}</h3>
        <p className="text-sm text-slate-600">{t("Tu usuario se borra y ya no podrás entrar. Sales de todos tus despachos; lo que hiciste en ellos se queda, porque es del despacho. Si eres propietario de un despacho, antes tienes que transferirlo a otra persona o eliminarlo. No se puede deshacer.")}</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input value={confirmacion} onChange={(e) => setConfirmacion(e.target.value)} placeholder={t("Escribe ELIMINAR")}
            aria-label={t("Escribe ELIMINAR para confirmar")}
            className="w-48 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-red-300" />
          <button type="button" onClick={() => void eliminarCuenta()} disabled={!['ELIMINAR', 'DELETE'].includes(confirmacion.trim().toUpperCase()) || eliminando}
            className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            {eliminando ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}{" "}{t("Eliminar mi cuenta")}</button>
        </div>
      </div>
      {error && <p className="peligro text-sm text-red-600">{error}</p>}
    </div>
  );
}

// ── Ayuda e información (16/10/2026) ──────────────────────────────────────
// Los textos legales se publican fuera de la app: sus direcciones van en
// VITE_TERMINOS_URL y VITE_PRIVACIDAD_URL. Mientras no estén publicados, no se
// muestran (12/11/2026: antes salían como «Pendiente de publicar»).
const URL_TERMINOS = import.meta.env.VITE_TERMINOS_URL as string | undefined;
const URL_PRIVACIDAD = import.meta.env.VITE_PRIVACIDAD_URL as string | undefined;

export function AyudaPanel() {
  const [copiado, setCopiado] = useState(false);
  const version = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
  const commit = typeof __APP_COMMIT__ !== 'undefined' && __APP_COMMIT__ !== 'dev' ? __APP_COMMIT__.slice(0, 7) : '';
  const build = typeof __APP_BUILD_TIME__ !== 'undefined' ? __APP_BUILD_TIME__ : '';
  const fechaBuild = build ? new Date(build).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' }) : '';
  const infoSoporte = [
    `Dominica ${version}${commit ? ` (${commit})` : ''}`,
    fechaBuild && `Publicada: ${fechaBuild}`,
    `Navegador: ${navigator.userAgent}`,
    `Pantalla: ${window.innerWidth}×${window.innerHeight}`,
  ].filter(Boolean).join('\n');
  const copiar = async () => {
    try { await navigator.clipboard.writeText(infoSoporte); setCopiado(true); window.setTimeout(() => setCopiado(false), 2500); } catch { /* sin portapapeles */ }
  };
  const enlace = 'flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50';
  const legales = [
    { url: URL_TERMINOS, label: 'Términos y condiciones' },
    { url: URL_PRIVACIDAD, label: 'Política de privacidad' },
  ].filter((l) => l.url);
  return (
    <div className="space-y-6">
      <Tarjeta titulo={t("Soporte")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Link to="/dashboard/soporte" className={enlace}><span className="flex items-center gap-2"><LifeBuoy size={15} className="text-slate-400" />{" "}{t("Centro de soporte")}</span></Link>
        </div>
        <p className="mt-3 text-xs text-slate-500">{t("¿Algo no funciona o tienes una duda? Abre un ticket en el Centro de soporte: te contestamos por ahí y por correo.")}</p>
      </Tarjeta>
      {legales.length > 0 && (
        <Tarjeta titulo={t("Información legal")}>
          <div className="grid gap-3 sm:grid-cols-2">
            {legales.map((l) => <a key={l.label} href={l.url} target="_blank" rel="noopener noreferrer" className={enlace}>{t(l.label)} <ExternalLink size={14} className="text-slate-400" /></a>)}
          </div>
        </Tarjeta>
      )}
      <Tarjeta titulo={t("Versión")}>
        <p className="text-sm text-slate-700">{t("Dominica")}{" "}<span className="font-semibold">{version || '—'}</span>{commit && <span className="text-slate-400"> · {commit}</span>}</p>
        {fechaBuild && <p className="mt-0.5 text-xs text-slate-500">{t("Publicada el")}{" "}{fechaBuild}</p>}
        <button type="button" onClick={() => void copiar()}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Copy size={14} /> {copiado ? t("Copiado") : t("Copiar información para soporte")}
        </button>
        <p className="mt-2 text-xs text-slate-500">{t("Pégala en tu ticket: nos dice qué versión y qué navegador usas.")}</p>
      </Tarjeta>
    </div>
  );
}
