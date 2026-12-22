import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft, ChevronRight, Clapperboard, Copy, ExternalLink, EyeOff, Flag, Grid3x3, Heart, Instagram, Link2, Loader2,
  MessageCircle, MoreHorizontal, Play, Plus, RefreshCw, Settings, Trash2, Unplug, X,
} from "lucide-react";
import { Spinner } from "./Spinner";
import { useIsMobile } from "../lib/useIsMobile";
import { t } from "../lib/i18n";

// Comunicación Externa → Instagram → Perfil (02/12/2026): el perfil de la cuenta
// conectada tal como se ve en Instagram (cabecera, cifras, biografía, historias y
// cuadrícula de publicaciones y reels). Desde aquí se abre cada publicación con
// sus comentarios, se borra (DELETE /api/instagram/medios/:id) y se desconecta
// la cuenta. Backend: controllers/instagramController.ts.

type Api = (p: string, i?: RequestInit) => Promise<any>;

export interface CuentaPerfil {
  username?: string; name?: string; picture?: string; bio?: string | null; website?: string | null;
  followers?: number; follows?: number; media?: number;
}
interface Hijo { id: string; media_type?: string; media_url?: string; thumbnail_url?: string }
export interface MedioPerfil {
  id: string; caption?: string; media_type?: string; media_product_type?: string; media_url?: string; thumbnail_url?: string;
  permalink?: string; timestamp?: string; like_count?: number; comments_count?: number; children?: { data: Hijo[] };
}
interface Historia { id: string; media_type?: string; media_url?: string; thumbnail_url?: string; permalink?: string; timestamp?: string }
interface Comentario {
  id: string; text: string; username?: string; timestamp: string; hidden?: boolean; like_count?: number;
  replies?: { data: { id: string; text: string; username?: string; timestamp: string }[] };
}

const ANILLO = "bg-gradient-to-tr from-amber-400 via-pink-500 to-fuchsia-600";
const GRADIENTE = "bg-gradient-to-br from-fuchsia-500 via-pink-500 to-amber-400";

/** 1234 → «1234», 15300 → «15,3 mil» (como Instagram). */
function cifra(n?: number) {
  if (typeof n !== "number") return "—";
  if (n < 10000) return n.toLocaleString(document.documentElement.lang === "en" ? "en-GB" : "es-ES");
  const en = document.documentElement.lang === "en";
  if (n < 1_000_000) return `${(n / 1000).toLocaleString(en ? "en-GB" : "es-ES", { maximumFractionDigits: 1 })}${en ? "K" : " mil"}`;
  return `${(n / 1_000_000).toLocaleString(en ? "en-GB" : "es-ES", { maximumFractionDigits: 1 })} M`;
}
/** «hace 3 h», «hace 2 d», o la fecha. */
function haceCuanto(iso?: string) {
  if (!iso) return "";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return t("hace {n} min").replace("{n}", String(Math.max(1, Math.round(s / 60))));
  if (s < 86400) return t("hace {n} h").replace("{n}", String(Math.round(s / 3600)));
  if (s < 7 * 86400) return t("hace {n} d").replace("{n}", String(Math.round(s / 86400)));
  return new Date(iso).toLocaleDateString(document.documentElement.lang === "en" ? "en-GB" : "es-ES", { day: "numeric", month: "long", year: "numeric" });
}
const esReel = (m: MedioPerfil) => m.media_product_type === "REELS";
const portada = (m: { media_type?: string; media_url?: string; thumbnail_url?: string }) => (m.media_type === "VIDEO" ? m.thumbnail_url || m.media_url : m.media_url || m.thumbnail_url);

export default function InstagramPerfil({ api, cuenta, pagina, onPublicar, onDesconectado, recargar }: {
  api: Api;
  cuenta: CuentaPerfil;
  pagina?: { nombre: string; enlace: string | null } | null;
  onPublicar: () => void;
  onDesconectado: () => void;
  /** Cambia cuando se ha publicado algo nuevo: vuelve a pedir la cuadrícula. */
  recargar?: number;
}) {
  const isMobile = useIsMobile();
  const [pestana, setPestana] = useState<"posts" | "reels">("posts");
  const [medios, setMedios] = useState<MedioPerfil[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [historias, setHistorias] = useState<Historia[]>([]);
  const [verHistorias, setVerHistorias] = useState(false);
  const [abiertoId, setAbiertoId] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [confirmar, setConfirmar] = useState<null | "desconectar">(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [borrados, setBorrados] = useState(0);
  const pedidaRef = useRef(0);

  const cargar = useCallback(async (after?: string | null) => {
    const n = ++pedidaRef.current;
    setCargando(true); setError(null);
    try {
      const d = await api(`/api/instagram/medios${after ? `?after=${encodeURIComponent(after)}` : ""}`);
      if (n !== pedidaRef.current) return;
      setMedios((p) => (after ? [...p, ...d.medios.filter((m: MedioPerfil) => !p.some((x) => x.id === m.id))] : d.medios));
      setSiguiente(d.siguiente);
    } catch (e: any) { if (n === pedidaRef.current) setError(e.message); } finally { if (n === pedidaRef.current) setCargando(false); }
  }, [api]);
  const cargarHistorias = useCallback(() => { api("/api/instagram/historias").then((h) => setHistorias(h || [])).catch(() => setHistorias([])); }, [api]);
  useEffect(() => { void cargar(); cargarHistorias(); setBorrados(0); }, [cargar, cargarHistorias, recargar]);

  // Scroll infinito, como en Instagram.
  const finalRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = finalRef.current;
    if (!el || !siguiente) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting && !cargando) void cargar(siguiente); }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [siguiente, cargando, cargar]);

  const visibles = useMemo(() => (pestana === "reels" ? medios.filter(esReel) : medios), [medios, pestana]);
  const abierto = abiertoId ? visibles.find((m) => m.id === abiertoId) || medios.find((m) => m.id === abiertoId) || null : null;
  const idx = abierto ? visibles.findIndex((m) => m.id === abierto.id) : -1;

  const quitar = (id: string) => {
    setMedios((p) => p.filter((m) => m.id !== id));
    setHistorias((p) => p.filter((h) => h.id !== id));
    setBorrados((n) => n + 1);
    setAbiertoId(null);
    setAviso(t("Publicación eliminada de Instagram."));
  };

  const desconectar = async () => {
    try { await api("/api/instagram", { method: "DELETE" }); onDesconectado(); }
    catch (e: any) { setConfirmar(null); setAviso(e.message); }
  };

  const tamAvatar = isMobile ? 86 : 150;
  const numPublicaciones = typeof cuenta.media === "number" ? Math.max(0, cuenta.media - borrados) : undefined;
  const web = cuenta.website ? cuenta.website.replace(/^https?:\/\//, "").replace(/\/$/, "") : null;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-white">
      <div className="mx-auto w-full max-w-[935px] px-4 pb-10 pt-6 sm:px-5 sm:pt-8">
        {/* ── Cabecera ── */}
        <header className="flex items-start gap-5 sm:gap-16 sm:px-8">
          <button type="button" onClick={() => historias.length && setVerHistorias(true)} disabled={!historias.length}
            title={historias.length ? t("Ver historias") : undefined}
            className={`shrink-0 rounded-full p-[3px] ${historias.length ? `${ANILLO} cursor-pointer` : "cursor-default"}`}>
            <span className="block rounded-full bg-white p-[3px]">
              {cuenta.picture
                ? <img src={cuenta.picture} alt="" style={{ width: tamAvatar, height: tamAvatar }} className="rounded-full object-cover" />
                : <span style={{ width: tamAvatar, height: tamAvatar }} className={`flex items-center justify-center rounded-full ${GRADIENTE}`}><Instagram size={tamAvatar / 3} className="text-white" /></span>}
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <h2 className="mr-2 truncate text-xl font-normal text-slate-900">{cuenta.username || t("instagram")}</h2>
              <div className="flex flex-wrap items-center gap-2">
                {/* Meta no deja cambiar foto, nombre ni biografía desde otras aplicaciones: se abre en Instagram. */}
                <a href="https://www.instagram.com/accounts/edit/" target="_blank" rel="noreferrer" title={t("Instagram no permite cambiar la foto, el nombre ni la biografía desde otras aplicaciones: se abre la edición del perfil en Instagram.")}
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#efefef] px-3 py-1.5 text-sm font-semibold text-slate-900 hover:bg-[#dbdbdb] sm:px-4">{t("Editar perfil")}<ExternalLink size={13} className="opacity-60" /></a>
                <button type="button" onClick={onPublicar} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#efefef] px-3 py-1.5 text-sm font-semibold sm:px-4 text-slate-900 hover:bg-[#dbdbdb]"><Plus size={15} />{t("Publicar")}</button>
                <div className="relative">
                  <button type="button" onClick={() => setMenu((v) => !v)} title={t("Opciones de la cuenta")} aria-label={t("Opciones de la cuenta")} className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-800 hover:bg-[#efefef]"><Settings size={20} /></button>
                  {menu && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} />
                      <div className="absolute right-0 z-40 mt-1 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-xl">
                        {cuenta.username && (
                          <a href={`https://www.instagram.com/${cuenta.username}/`} target="_blank" rel="noreferrer" onClick={() => setMenu(false)} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left hover:bg-slate-50"><Instagram size={15} />{t("Ver en Instagram")}</a>
                        )}
                        <button type="button" onClick={() => { setMenu(false); void cargar(); cargarHistorias(); }} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left hover:bg-slate-50"><RefreshCw size={15} />{t("Actualizar")}</button>
                        <button type="button" onClick={() => { setMenu(false); setConfirmar("desconectar"); }} className="peligro flex w-full items-center gap-2.5 px-4 py-2.5 text-left font-semibold text-red-600 hover:bg-red-50"><Unplug size={15} />{t("Desconectar cuenta")}</button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
            {/* Cifras (en el móvil van debajo, como en la app) */}
            <ul className="mt-5 hidden gap-10 text-base text-slate-900 sm:flex">
              <li><b className="font-semibold">{cifra(numPublicaciones)}</b> {t("publicaciones")}</li>
              <li><b className="font-semibold">{cifra(cuenta.followers)}</b> {t("seguidores")}</li>
              <li><b className="font-semibold">{cifra(cuenta.follows)}</b> {t("seguidos")}</li>
            </ul>
            <div className="mt-3 hidden sm:block"><Bio cuenta={cuenta} web={web} pagina={pagina} /></div>
          </div>
        </header>
        <div className="mt-4 sm:hidden"><Bio cuenta={cuenta} web={web} pagina={pagina} /></div>
        <ul className="mt-4 grid grid-cols-3 border-t border-slate-200 py-3 text-center text-sm sm:hidden">
          <li><b className="block font-semibold text-slate-900">{cifra(numPublicaciones)}</b><span className="text-slate-500">{t("publicaciones")}</span></li>
          <li><b className="block font-semibold text-slate-900">{cifra(cuenta.followers)}</b><span className="text-slate-500">{t("seguidores")}</span></li>
          <li><b className="block font-semibold text-slate-900">{cifra(cuenta.follows)}</b><span className="text-slate-500">{t("seguidos")}</span></li>
        </ul>

        {aviso && (
          <div className="mt-5 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm text-white">
            <span className="flex-1">{aviso}</span>
            <button type="button" onClick={() => setAviso(null)} aria-label={t("Cerrar")} className="opacity-70 hover:opacity-100"><X size={15} /></button>
          </div>
        )}

        {/* ── Pestañas ── */}
        <nav className="mt-8 flex justify-center gap-14 border-t border-slate-200" aria-label={t("Contenido del perfil")}>
          {([["posts", "Publicaciones", Grid3x3], ["reels", "Reels", Clapperboard]] as const).map(([k, label, Icon]) => (
            <button key={k} type="button" onClick={() => setPestana(k)}
              className={`-mt-px inline-flex items-center gap-1.5 border-t py-4 text-xs font-semibold uppercase tracking-[0.08em] ${pestana === k ? "border-slate-900 text-slate-900" : "border-transparent text-slate-400 hover:text-slate-600"}`}>
              <Icon size={13} />{t(label)}
            </button>
          ))}
        </nav>

        {/* ── Cuadrícula ── */}
        {error && <p className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!cargando && !error && !visibles.length && (
          <div className="flex flex-col items-center gap-3 py-16 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-slate-900"><Plus size={28} /></span>
            <p className="text-2xl font-extrabold text-slate-900">{pestana === "reels" ? t("Aún no hay reels") : t("Aún no hay publicaciones")}</p>
            <button type="button" onClick={onPublicar} className="text-sm font-semibold text-[#0095f6] hover:text-[#00376b]">{t("Publicar ahora")}</button>
          </div>
        )}
        <div className="grid grid-cols-3 gap-[2px] sm:gap-1">
          {visibles.map((m) => {
            const img = portada(m);
            return (
              <button key={m.id} type="button" onClick={() => setAbiertoId(m.id)} className={`group relative overflow-hidden bg-slate-100 ${pestana === "reels" ? "aspect-[9/16]" : "aspect-[3/4]"}`}>
                {img ? <img src={img} alt={m.caption?.slice(0, 80) || ""} loading="lazy" className="h-full w-full object-cover" /> : <span className="flex h-full w-full items-center justify-center text-slate-300"><Instagram size={28} /></span>}
                <span className="absolute right-2 top-2 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,.6)]">
                  {esReel(m) ? <Clapperboard size={18} /> : m.media_type === "CAROUSEL_ALBUM" ? <Copy size={18} /> : m.media_type === "VIDEO" ? <Play size={18} fill="currentColor" /> : null}
                </span>
                <span className="absolute inset-0 hidden items-center justify-center gap-6 bg-black/30 text-base font-bold text-white group-hover:flex">
                  <span className="inline-flex items-center gap-1.5"><Heart size={19} fill="currentColor" />{cifra(m.like_count)}</span>
                  <span className="inline-flex items-center gap-1.5"><MessageCircle size={19} fill="currentColor" />{cifra(m.comments_count)}</span>
                </span>
              </button>
            );
          })}
          {cargando && !visibles.length && Array.from({ length: 9 }).map((_, i) => <div key={i} className="aspect-[3/4] animate-pulse bg-slate-100" />)}
        </div>
        <div ref={finalRef} />
        {cargando && visibles.length > 0 && <div className="flex justify-center py-6"><Spinner size="sm" muted /></div>}
      </div>

      {abierto && (
        <VisorPublicacion
          key={abierto.id} medio={abierto} cuenta={cuenta} api={api}
          onCerrar={() => setAbiertoId(null)} onBorrado={() => quitar(abierto.id)}
          anterior={idx > 0 ? () => setAbiertoId(visibles[idx - 1].id) : undefined}
          siguienteFn={idx >= 0 && idx < visibles.length - 1 ? () => setAbiertoId(visibles[idx + 1].id) : undefined}
        />
      )}
      {verHistorias && historias.length > 0 && <VisorHistorias historias={historias} cuenta={cuenta} api={api} onCerrar={() => setVerHistorias(false)} onBorrada={(id) => { setHistorias((p) => p.filter((h) => h.id !== id)); setAviso(t("Historia eliminada de Instagram.")); }} />}
      {confirmar === "desconectar" && (
        <Dialogo titulo={t("¿Desconectar la cuenta de Instagram?")} texto={t("Dominica dejará de recibir los mensajes y comentarios de @{u}. La cuenta y sus publicaciones no se borran en Instagram. Puedes volver a conectarla cuando quieras.").replace("{u}", cuenta.username || "")}
          accion={t("Desconectar")} onAceptar={desconectar} onCancelar={() => setConfirmar(null)} />
      )}
    </div>
  );
}

function Bio({ cuenta, web, pagina }: { cuenta: CuentaPerfil; web: string | null; pagina?: { nombre: string; enlace: string | null } | null }) {
  return (
    <div className="text-sm leading-5 text-slate-900">
      {cuenta.name && <p className="font-semibold">{cuenta.name}</p>}
      {cuenta.bio && <p className="whitespace-pre-line">{cuenta.bio}</p>}
      {web && (
        <a href={cuenta.website!.startsWith("http") ? cuenta.website! : `https://${cuenta.website}`} target="_blank" rel="noreferrer" className="mt-0.5 inline-flex items-center gap-1 font-semibold text-[#00376b] hover:underline">
          <Link2 size={14} className="-rotate-45" />{web}
        </a>
      )}
      {pagina?.nombre && (
        <p className="mt-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#efefef] px-2.5 py-1 text-xs font-semibold text-slate-700" title={t("Página de Facebook vinculada a esta cuenta de Instagram")}>
            <Flag size={11} />{t("Página de Facebook:")}{" "}{pagina.nombre}
          </span>
        </p>
      )}
    </div>
  );
}

/** Diálogo de confirmación con el aspecto de los de Instagram. */
function Dialogo({ titulo, texto, accion, onAceptar, onCancelar }: { titulo: string; texto: string; accion: string; onAceptar: () => Promise<void> | void; onCancelar: () => void }) {
  const [ocupado, setOcupado] = useState(false);
  return (
    <div className="fixed inset-0 z-[130] flex items-center justify-center bg-black/60 p-6" onClick={() => !ocupado && onCancelar()} role="dialog" aria-modal="true">
      <div className="w-full max-w-[400px] overflow-hidden rounded-xl bg-white text-center" onClick={(e) => e.stopPropagation()}>
        <div className="px-8 pb-5 pt-8">
          <p className="text-xl text-slate-900">{titulo}</p>
          <p className="mt-2 text-sm text-slate-500">{texto}</p>
        </div>
        <button type="button" disabled={ocupado} onClick={async () => { setOcupado(true); try { await onAceptar(); } finally { setOcupado(false); } }}
          className="peligro flex w-full items-center justify-center gap-2 border-t border-slate-200 py-3.5 text-sm font-bold text-[#ed4956] disabled:opacity-50">
          {ocupado && <Loader2 size={14} className="animate-spin" />}{accion}
        </button>
        <button type="button" disabled={ocupado} onClick={onCancelar} className="w-full border-t border-slate-200 py-3.5 text-sm text-slate-900">{t("Cancelar")}</button>
      </div>
    </div>
  );
}

/** Publicación abierta, como en instagram.com: imagen o vídeo a la izquierda y comentarios a la derecha. */
function VisorPublicacion({ medio, cuenta, api, onCerrar, onBorrado, anterior, siguienteFn }: {
  medio: MedioPerfil; cuenta: CuentaPerfil; api: Api; onCerrar: () => void; onBorrado: () => void; anterior?: () => void; siguienteFn?: () => void;
}) {
  const [opciones, setOpciones] = useState(false);
  const [confirmarBorrar, setConfirmarBorrar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const piezas: Hijo[] = medio.media_type === "CAROUSEL_ALBUM" && medio.children?.data?.length ? medio.children.data : [medio];
  const [pieza, setPieza] = useState(0);
  const actual = piezas[Math.min(pieza, piezas.length - 1)];

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (confirmarBorrar || opciones) return;
      if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
      if (e.key === "Escape") onCerrar();
      else if (e.key === "ArrowLeft" && anterior) anterior();
      else if (e.key === "ArrowRight" && siguienteFn) siguienteFn();
    };
    document.addEventListener("keydown", k);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [onCerrar, anterior, siguienteFn, confirmarBorrar, opciones]);

  const borrar = async () => {
    try { await api(`/api/instagram/medios/${encodeURIComponent(medio.id)}`, { method: "DELETE" }); onBorrado(); }
    catch (e: any) { setConfirmarBorrar(false); setError(e.message); }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 sm:p-10" onClick={onCerrar} role="dialog" aria-modal="true" aria-label={t("Publicación")}>
      <button type="button" onClick={onCerrar} aria-label={t("Cerrar")} className="absolute right-4 top-4 z-10 text-white hover:opacity-80"><X size={28} /></button>
      {anterior && <button type="button" onClick={(e) => { e.stopPropagation(); anterior(); }} aria-label={t("Anterior")} className="absolute left-3 top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-slate-900 shadow sm:flex"><ChevronLeft size={20} /></button>}
      {siguienteFn && <button type="button" onClick={(e) => { e.stopPropagation(); siguienteFn(); }} aria-label={t("Siguiente")} className="absolute right-3 top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-white text-slate-900 shadow sm:flex"><ChevronRight size={20} /></button>}

      <div onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-[1150px] flex-col overflow-hidden bg-white sm:h-[min(90vh,820px)] sm:flex-row sm:rounded-md">
        {/* Imagen / vídeo */}
        <div className="relative flex max-h-[55vh] min-h-[260px] flex-1 items-center justify-center bg-black sm:max-h-none">
          {actual.media_type === "VIDEO" && actual.media_url
            ? <video key={actual.id} src={actual.media_url} poster={actual.thumbnail_url} controls autoPlay playsInline className="max-h-full max-w-full" />
            : portada(actual) ? <img src={portada(actual)} alt="" className="max-h-full max-w-full object-contain" /> : null}
          {piezas.length > 1 && (
            <>
              {pieza > 0 && <button type="button" onClick={() => setPieza((p) => p - 1)} aria-label={t("Anterior")} className="absolute left-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-slate-900"><ChevronLeft size={18} /></button>}
              {pieza < piezas.length - 1 && <button type="button" onClick={() => setPieza((p) => p + 1)} aria-label={t("Siguiente")} className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/80 text-slate-900"><ChevronRight size={18} /></button>}
              <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1">
                {piezas.map((p, i) => <span key={p.id} className={`h-1.5 w-1.5 rounded-full ${i === pieza ? "bg-white" : "bg-white/40"}`} />)}
              </div>
            </>
          )}
        </div>

        {/* Panel derecho */}
        <div className="flex min-h-0 w-full flex-1 flex-col sm:w-[400px] sm:flex-none">
          <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3">
            <MiniAvatar cuenta={cuenta} />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{cuenta.username}</p>
            <button type="button" onClick={() => setOpciones(true)} aria-label={t("Más opciones")} title={t("Más opciones")} className="text-slate-900 hover:opacity-60"><MoreHorizontal size={22} /></button>
          </div>
          {error && <p className="mx-4 mt-3 rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <ComentariosVisor medio={medio} cuenta={cuenta} api={api} />
        </div>
      </div>

      {opciones && (
        <div className="fixed inset-0 z-[125] flex items-center justify-center bg-black/60 p-6" onClick={(e) => { e.stopPropagation(); setOpciones(false); }}>
          <div className="w-full max-w-[400px] overflow-hidden rounded-xl bg-white text-center text-sm" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => { setOpciones(false); setConfirmarBorrar(true); }} className="peligro w-full py-3.5 font-bold text-[#ed4956]">{t("Eliminar")}</button>
            {medio.permalink && <a href={medio.permalink} target="_blank" rel="noreferrer" className="flex w-full items-center justify-center gap-1.5 border-t border-slate-200 py-3.5 text-slate-900"><ExternalLink size={14} />{t("Abrir en Instagram")}</a>}
            {medio.permalink && <button type="button" onClick={() => { void navigator.clipboard?.writeText(medio.permalink!); setCopiado(true); setTimeout(() => { setCopiado(false); setOpciones(false); }, 900); }} className="w-full border-t border-slate-200 py-3.5 text-slate-900">{copiado ? t("Enlace copiado") : t("Copiar enlace")}</button>}
            <button type="button" onClick={() => setOpciones(false)} className="w-full border-t border-slate-200 py-3.5 text-slate-900">{t("Cancelar")}</button>
          </div>
        </div>
      )}
      {confirmarBorrar && (
        <div onClick={(e) => e.stopPropagation()}>
          <Dialogo titulo={t("¿Eliminar publicación?")} texto={t("Se borrará de Instagram para todo el mundo, con sus me gusta y comentarios. No se puede deshacer.")}
            accion={t("Eliminar")} onAceptar={borrar} onCancelar={() => setConfirmarBorrar(false)} />
        </div>
      )}
    </div>
  );
}

function MiniAvatar({ cuenta, size = 32 }: { cuenta: CuentaPerfil; size?: number }) {
  return cuenta.picture
    ? <img src={cuenta.picture} alt="" style={{ width: size, height: size }} className="shrink-0 rounded-full object-cover" />
    : <span style={{ width: size, height: size }} className={`flex shrink-0 items-center justify-center rounded-full ${GRADIENTE}`}><Instagram size={size / 2} className="text-white" /></span>;
}

/** Texto de la publicación y comentarios, con responder (en público o por privado), ocultar y borrar. */
function ComentariosVisor({ medio, cuenta, api }: { medio: MedioPerfil; cuenta: CuentaPerfil; api: Api }) {
  const [comentarios, setComentarios] = useState<Comentario[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [respondiendo, setRespondiendo] = useState<{ id: string; usuario: string; privado: boolean } | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);

  const cargar = useCallback(async () => {
    try { setComentarios(await api(`/api/instagram/medios/${medio.id}/comentarios`)); } catch (e: any) { setError(e.message); setComentarios([]); }
  }, [api, medio.id]);
  useEffect(() => { void cargar(); }, [cargar]);

  const accion = async (fn: () => Promise<any>) => {
    setOcupado(true); setError(null);
    try { await fn(); await cargar(); } catch (e: any) { setError(e.message); } finally { setOcupado(false); }
  };
  const responder = () => respondiendo && texto.trim() && accion(async () => {
    await api(`/api/instagram/comentarios/${respondiendo.id}/responder`, { method: "POST", body: JSON.stringify({ texto: texto.trim(), privado: respondiendo.privado }) });
    setRespondiendo(null); setTexto("");
  });
  const empezar = (c: Comentario, privado: boolean) => {
    setRespondiendo({ id: c.id, usuario: c.username || "", privado });
    setTexto(privado ? "" : c.username ? `@${c.username} ` : "");
    setTimeout(() => campo.current?.focus(), 0);
  };

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {medio.caption && (
          <div className="flex gap-3">
            <MiniAvatar cuenta={cuenta} />
            <div className="min-w-0 text-sm text-slate-900">
              <p className="whitespace-pre-wrap break-words"><b className="mr-1 font-semibold">{cuenta.username}</b>{medio.caption}</p>
              <p className="mt-1.5 text-xs text-slate-500">{haceCuanto(medio.timestamp)}</p>
            </div>
          </div>
        )}
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        {!comentarios ? <div className="flex justify-center py-6"><Spinner size="sm" muted /></div>
          : !comentarios.length ? (
            <div className="py-10 text-center">
              <p className="text-xl font-extrabold text-slate-900">{t("Aún no hay comentarios.")}</p>
              <p className="mt-1 text-sm text-slate-500">{t("Cuando alguien comente, lo verás aquí.")}</p>
            </div>
          ) : comentarios.map((c) => (
            <div key={c.id} className={`flex gap-3 ${c.hidden ? "opacity-50" : ""}`}>
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-xs font-bold uppercase text-slate-500">{(c.username || "?").slice(0, 1)}</span>
              <div className="min-w-0 flex-1 text-sm text-slate-900">
                <p className="break-words"><b className="mr-1 font-semibold">{c.username || t("usuario")}</b>{c.text}</p>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-slate-500">
                  <span className="font-normal">{haceCuanto(c.timestamp)}</span>
                  {!!c.like_count && <span>{t("{n} Me gusta").replace("{n}", cifra(c.like_count))}</span>}
                  {c.hidden && <span className="font-normal italic">{t("Oculto")}</span>}
                  <button type="button" disabled={ocupado} onClick={() => empezar(c, false)} className="hover:text-slate-800">{t("Responder")}</button>
                  <button type="button" disabled={ocupado} onClick={() => empezar(c, true)} title={t("Mensaje directo a quien comentó (una vez, en los 7 días siguientes)")} className="hover:text-slate-800">{t("Por privado")}</button>
                  <button type="button" disabled={ocupado} onClick={() => accion(() => api(`/api/instagram/comentarios/${c.id}/ocultar`, { method: "POST", body: JSON.stringify({ ocultar: !c.hidden }) }))} className="inline-flex items-center gap-0.5 hover:text-slate-800"><EyeOff size={11} />{c.hidden ? t("Mostrar") : t("Ocultar")}</button>
                  <button type="button" disabled={ocupado} onClick={() => accion(() => api(`/api/instagram/comentarios/${c.id}`, { method: "DELETE" }))} className="peligro inline-flex items-center gap-0.5 hover:text-red-600"><Trash2 size={11} />{t("Borrar")}</button>
                </div>
                {!!c.replies?.data?.length && (
                  <div className="mt-3 space-y-3">
                    {c.replies.data.map((r) => (
                      <div key={r.id} className="flex gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[10px] font-bold uppercase text-slate-500">{(r.username || "?").slice(0, 1)}</span>
                        <div className="min-w-0">
                          <p className="break-words"><b className="mr-1 font-semibold">{r.username || t("usuario")}</b>{r.text}</p>
                          <p className="mt-0.5 text-xs text-slate-500">{haceCuanto(r.timestamp)}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
      </div>
      <div className="border-t border-slate-200 px-4 py-3">
        <div className="flex items-center gap-4 text-slate-900">
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><Heart size={22} />{t("{n} Me gusta").replace("{n}", cifra(medio.like_count))}</span>
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold"><MessageCircle size={22} />{cifra(medio.comments_count)}</span>
        </div>
        <p className="mt-1.5 text-[11px] uppercase tracking-wide text-slate-500">{haceCuanto(medio.timestamp)}</p>
      </div>
      <div className="border-t border-slate-200 px-4 py-2.5">
        {respondiendo ? (
          <>
            <p className="mb-1 flex items-center gap-2 text-xs text-slate-500">
              {respondiendo.privado ? t("Mensaje privado a @{u}").replace("{u}", respondiendo.usuario) : t("Respondiendo a @{u}").replace("{u}", respondiendo.usuario)}
              <button type="button" onClick={() => { setRespondiendo(null); setTexto(""); }} aria-label={t("Cancelar")} className="ml-auto text-slate-400 hover:text-slate-700"><X size={13} /></button>
            </p>
            <div className="flex items-end gap-3">
              <textarea ref={campo} value={texto} onChange={(e) => setTexto(e.target.value)} rows={1}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void responder(); } }}
                placeholder={respondiendo.privado ? t("Escribe un mensaje…") : t("Añade una respuesta…")}
                className="max-h-24 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-sm outline-none" />
              <button type="button" onClick={() => void responder()} disabled={!texto.trim() || ocupado} className="text-sm font-semibold text-[#0095f6] hover:text-[#00376b] disabled:opacity-40">
                {ocupado ? <Loader2 size={14} className="animate-spin" /> : t("Publicar@@respuesta")}
              </button>
            </div>
          </>
        ) : (
          <p className="py-1 text-sm text-slate-400">{comentarios?.length ? t("Pulsa «Responder» en un comentario para contestar.") : t("Los comentarios aparecerán aquí.")}</p>
        )}
      </div>
    </>
  );
}

/** Historias de las últimas 24 h, a pantalla completa, avanzando solas. */
function VisorHistorias({ historias, cuenta, api, onCerrar, onBorrada }: { historias: Historia[]; cuenta: CuentaPerfil; api: Api; onCerrar: () => void; onBorrada: (id: string) => void }) {
  const [i, setI] = useState(0);
  const [progreso, setProgreso] = useState(0);
  const [pausa, setPausa] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const h = historias[Math.min(i, historias.length - 1)];
  const esVideo = h?.media_type === "VIDEO";
  const ir = useCallback((n: number) => { if (n < 0) return; if (n >= historias.length) onCerrar(); else { setI(n); setProgreso(0); } }, [historias.length, onCerrar]);

  // Las fotos duran 5 s; los vídeos, lo que dure el vídeo (onTimeUpdate).
  useEffect(() => {
    if (esVideo || pausa || confirmar) return;
    const t0 = Date.now() - progreso * 5000;
    const id = setInterval(() => {
      const p = (Date.now() - t0) / 5000;
      if (p >= 1) { clearInterval(id); ir(i + 1); } else setProgreso(p);
    }, 50);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [i, esVideo, pausa, confirmar]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (confirmar) return; if (e.key === "Escape") onCerrar(); if (e.key === "ArrowRight") ir(i + 1); if (e.key === "ArrowLeft") ir(i - 1); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [i, ir, onCerrar, confirmar]);
  if (!h) return null;

  const borrar = async () => {
    try {
      await api(`/api/instagram/medios/${encodeURIComponent(h.id)}`, { method: "DELETE" });
      setConfirmar(false); onBorrada(h.id);
      if (historias.length <= 1) onCerrar(); else setI((n) => Math.min(n, historias.length - 2));
    } catch (e: any) { setConfirmar(false); setError(e.message); }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#1a1a1a]" role="dialog" aria-modal="true" aria-label={t("Historias")}>
      <button type="button" onClick={onCerrar} aria-label={t("Cerrar")} className="absolute right-4 top-4 z-10 text-white hover:opacity-80"><X size={28} /></button>
      <div className="relative h-full max-h-[min(92vh,860px)] w-full max-w-[min(100vw,calc(min(92vh,860px)*9/16))] overflow-hidden bg-black sm:rounded-lg">
        {esVideo
          ? <video key={h.id} src={h.media_url} autoPlay playsInline className="h-full w-full object-contain" onTimeUpdate={(e) => { const v = e.currentTarget; if (v.duration) setProgreso(v.currentTime / v.duration); }} onEnded={() => ir(i + 1)} />
          : <img key={h.id} src={h.media_url || h.thumbnail_url} alt="" className="h-full w-full object-contain" />}
        <div className="absolute inset-x-0 top-0 bg-gradient-to-b from-black/50 to-transparent px-3 pb-8 pt-3">
          <div className="flex gap-1">
            {historias.map((x, n) => (
              <span key={x.id} className="h-[2px] flex-1 overflow-hidden rounded bg-white/35">
                <span className="block h-full bg-white" style={{ width: `${n < i ? 100 : n === i ? Math.round(progreso * 100) : 0}%` }} />
              </span>
            ))}
          </div>
          <div className="mt-3 flex items-center gap-2 text-white">
            <MiniAvatar cuenta={cuenta} size={30} />
            <span className="text-sm font-semibold">{cuenta.username}</span>
            <span className="text-sm text-white/70">{haceCuanto(h.timestamp)}</span>
            <button type="button" onClick={() => setConfirmar(true)} title={t("Eliminar historia")} aria-label={t("Eliminar historia")} className="peligro ml-auto text-white hover:opacity-80"><Trash2 size={18} /></button>
          </div>
          {error && <p className="mt-2 rounded-lg bg-red-600/90 px-3 py-1.5 text-xs text-white">{error}</p>}
        </div>
        <button type="button" aria-label={t("Anterior")} onClick={() => ir(i - 1)} onPointerDown={() => setPausa(true)} onPointerUp={() => setPausa(false)} className="absolute bottom-0 left-0 top-16 w-1/3" />
        <button type="button" aria-label={t("Siguiente")} onClick={() => ir(i + 1)} onPointerDown={() => setPausa(true)} onPointerUp={() => setPausa(false)} className="absolute bottom-0 right-0 top-16 w-2/3" />
      </div>
      {confirmar && <Dialogo titulo={t("¿Eliminar historia?")} texto={t("Se borrará de Instagram para todo el mundo. No se puede deshacer.")} accion={t("Eliminar")} onAceptar={borrar} onCancelar={() => setConfirmar(false)} />}
    </div>
  );
}
