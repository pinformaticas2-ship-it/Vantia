import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@clerk/clerk-react';
import { ChevronDown, ChevronRight, Download, FileText, FolderOpen, Loader2, Search, Sparkles, X } from 'lucide-react';
import { safeJson } from '../lib/api';
import { t } from '../lib/i18n';
import { BotonAnadirPlantilla } from './AnadirPlantilla';
import RellenarPlantilla from './RellenarPlantilla';
import VistaPreviaPlantilla from './VistaPreviaPlantilla';

// ── Elegir una plantilla (03/12/2026) ───────────────────────────────────────
// Una sola ventana para usar plantillas en todo Dominica: pestaña Documentos del
// expediente o del cliente, adjuntos desde las listas y actuaciones.
//   · a la izquierda, las carpetas (primero «Propias del despacho», luego las
//     integradas o las de la carpeta de la nube) con buscador y «Añadir plantilla»;
//   · a la derecha, la vista previa y dos acciones: «Rellenar con los datos»
//     (RellenarPlantilla) o «Adjuntar sin rellenar».
// Lo que se hace con el documento (adjuntarlo, pedir nombre...) lo decide quien la abre.

export interface PlantillaElegida { path: string; name: string; ext: string; sub?: string }
interface Carpeta { name: string; propias?: boolean; files: PlantillaElegida[] }

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function SelectorPlantillas({ titulo, expedienteId, clienteId, onCerrar, onAdjuntarTalCual, onGenerado }: {
  /** Debajo de «Plantillas»: para qué se elige (p. ej. «Para la actuación …»). */
  titulo?: string;
  /** De dónde salen los datos al rellenar: un expediente o, si no, un cliente. */
  expedienteId?: string;
  clienteId?: string;
  onCerrar: () => void;
  onAdjuntarTalCual: (p: PlantillaElegida) => Promise<void> | void;
  onGenerado: (archivo: File) => Promise<void> | void;
}) {
  const { getToken } = useAuth();
  const [carpetas, setCarpetas] = useState<Carpeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [abiertas, setAbiertas] = useState<Set<string>>(new Set());
  const [elegida, setElegida] = useState<PlantillaElegida | null>(null);
  const [rellenando, setRellenando] = useState(false);
  const [adjuntando, setAdjuntando] = useState(false);
  const conDatos = !!(expedienteId || clienteId);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const token = await getToken({ skipCache: true });
      const res = await fetch('/api/files/templates', { headers: { Authorization: `Bearer ${token}` } });
      const d = await safeJson(res);
      if (!res.ok || d?.success === false) throw new Error(d?.error || t("No se pudieron cargar las plantillas."));
      const lista: Carpeta[] = d?.data || [];
      setCarpetas(lista);
      if (!lista.length) setError(d?.warning ? t("No se encontraron plantillas.") : t("Todavía no hay plantillas: añade la primera con «Añadir plantilla»."));
      // Abierta la primera (las propias, si hay).
      setAbiertas((a) => (a.size || !lista.length ? a : new Set([lista[0].name])));
    } catch (e: any) { setError(e?.message || t("No se pudieron cargar las plantillas.")); setCarpetas([]); }
  }, [getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const filtradas = useMemo(() => {
    const n = sinTildes(q.trim());
    if (!carpetas) return [];
    return carpetas.map((c) => ({ ...c, files: n ? c.files.filter((f) => sinTildes(`${f.name} ${f.sub || ''} ${c.name}`).includes(n)) : c.files }))
      .filter((c) => c.files.length);
  }, [carpetas, q]);

  const esWord = (p: PlantillaElegida | null) => !!p && /\.docx?$/i.test(p.name);
  const adjuntar = async () => {
    if (!elegida) return;
    setAdjuntando(true);
    try { await onAdjuntarTalCual(elegida); } finally { setAdjuntando(false); }
  };

  return createPortal(
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/40 p-4" onClick={onCerrar}>
      <div className="flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex shrink-0 items-center gap-3 border-b border-slate-100 bg-slate-50 px-6 py-3">
          <FileText size={16} className="text-red-600" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-slate-900">{t("Plantillas")}</h2>
            <p className="truncate text-[11px] text-slate-400">{titulo || (expedienteId
              ? t("Elige una plantilla: se rellena con los datos de este expediente")
              : clienteId ? t("Elige una plantilla: se rellena con los datos de este cliente") : t("Elige una plantilla"))}</p>
          </div>
          <button type="button" onClick={onCerrar} title={t("Cerrar")} className="rounded-lg p-1.5 text-slate-400 hover:text-slate-700"><X size={16} /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Carpetas */}
          <div className="flex max-h-56 w-full shrink-0 flex-col border-b border-slate-100 md:max-h-none md:w-72 md:border-b-0 md:border-r">
            <div className="shrink-0 space-y-2 border-b border-slate-100 px-3 py-2.5">
              <div className="relative">
                <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar plantilla…")}
                  className="w-full rounded-lg border border-slate-200 py-1.5 pl-7 pr-3 text-xs focus:border-red-300 focus:outline-none" />
              </div>
              <BotonAnadirPlantilla compacto onAnadidas={() => void cargar()} />
            </div>
            <div className="flex-1 space-y-1 overflow-y-auto p-2">
              {!carpetas ? (
                <p className="flex items-center justify-center gap-2 py-10 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" />{t("Cargando plantillas…")}</p>
              ) : error && !filtradas.length ? (
                <div className="p-2 text-center">
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-700">{error}</p>
                  <button type="button" onClick={() => void cargar()} className="mt-2 text-xs font-semibold text-slate-500 hover:text-slate-800">{t("Reintentar")}</button>
                </div>
              ) : !filtradas.length ? (
                <p className="py-6 text-center text-xs text-slate-400">{t("Sin resultados")}</p>
              ) : filtradas.map((c) => {
                const abierta = !!q.trim() || abiertas.has(c.name);
                return (
                  <div key={c.name}>
                    <button type="button" onClick={() => setAbiertas((a) => { const n = new Set(a); if (n.has(c.name)) n.delete(c.name); else n.add(c.name); return n; })}
                      className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-slate-50">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-slate-600">
                        <FolderOpen size={13} className={`shrink-0 ${c.propias ? 'text-red-500' : 'text-amber-500'}`} />
                        <span className="truncate">{c.propias ? t("Propias del despacho") : c.name}</span>
                        <span className="shrink-0 text-[10px] font-normal text-slate-400">({c.files.length})</span>
                      </span>
                      {abierta ? <ChevronDown size={12} className="shrink-0 text-slate-400" /> : <ChevronRight size={12} className="shrink-0 text-slate-400" />}
                    </button>
                    {abierta && (
                      <div className="mb-1 ml-3 mt-0.5 space-y-0.5 border-l border-slate-100 pl-2">
                        {c.files.map((f) => (
                          <button key={f.path} type="button" onClick={() => { setElegida(f); setRellenando(false); }}
                            className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${elegida?.path === f.path ? 'bg-red-50 text-red-700' : 'text-slate-600 hover:bg-slate-50'}`}>
                            <FileText size={12} className="shrink-0 opacity-60" />
                            <span className="min-w-0 flex-1" title={f.sub ? `${f.sub} / ${f.name}` : f.name}>
                              <span className="block truncate text-xs">{f.name.replace(/\.[^.]+$/, '')}</span>
                              {f.sub && <span className="block truncate text-[10px] text-slate-400">{t("en")}{" "}{f.sub}</span>}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Vista previa o rellenar */}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-slate-50">
            {!elegida ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center text-slate-400">
                <FileText size={34} className="opacity-30" />
                <p className="text-sm">{t("Elige una plantilla a la izquierda para verla")}</p>
              </div>
            ) : rellenando && conDatos ? (
              <div className="flex min-h-0 flex-1 flex-col bg-white p-4">
                <RellenarPlantilla key={elegida.path} path={elegida.path} nombre={elegida.name}
                  expedienteId={expedienteId} clienteId={expedienteId ? undefined : clienteId}
                  onVolver={() => setRellenando(false)} onGenerado={onGenerado} />
              </div>
            ) : (
              <>
                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-700" title={elegida.name}>{elegida.name}</span>
                  <button type="button" onClick={() => void adjuntar()} disabled={adjuntando}
                    title={t("Se adjunta el Word tal cual, con sus variables, para completarlo a mano")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60">
                    {adjuntando ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}{t("Adjuntar sin rellenar")}</button>
                  {conDatos && esWord(elegida) && (
                    <button type="button" onClick={() => setRellenando(true)}
                      title={expedienteId ? t("Rellenarla con los datos de este expediente") : t("Rellenarla con los datos de este cliente")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-700">
                      <Sparkles size={12} />{t("Rellenar con los datos")}</button>
                  )}
                </div>
                <div className="min-h-0 flex-1 p-3">
                  <VistaPreviaPlantilla key={elegida.path} path={elegida.path} ext={elegida.ext} />
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
