import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, ChevronRight, Database, FileSpreadsheet, Folder, FolderOpen, Loader2, Plus,
  RotateCcw, Search, Trash2, Upload, Users, X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { aviso, confirmar } from '../lib/avisos';
import { Modal } from '../components/Modal';
import { useIsMobile } from '../lib/useIsMobile';
import { t, tn, locale } from '../lib/i18n';
import { AvisoChoqueFicha, juntar, type Choque, type Valores } from '../components/AvisoChoqueFicha';
import {
  ARBOL_FICHEROS, ARBOL_PRINCIPAL, CAMPOS_COMUNES, ETIQUETA_CAMPO, TIPOS_FICHA, adivinarColumna, nombreFicha, poblacionDeJuzgado,
  tipoDeColumnaExpedientes, type CampoFicha, type Destino, type TipoFicha,
} from '../lib/baseDatos';

// Base de datos del despacho (03/12/2026), con el árbol de «Bases de Datos» de
// MN Program: fichas que no dependen de ningún expediente (clientes,
// trabajadores, contactos, contrarios, abogados, procuradores, juzgados,
// notarías…). Se añaden a mano o desde Excel y luego salen al crear un
// expediente. Backend: /api/directorio (controllers/directorioController.ts).

type Nodo = { kind: 'buscar' } | { kind: 'clientes' } | { kind: 'tipo'; tipo: TipoFicha } | { kind: 'papelera' };
interface Ficha {
  id: string; tipo: TipoFicha | 'CLIENTE'; first_name: string; last_name?: string | null; nif_cif?: string | null; email?: string | null;
  phone_1?: string | null; mobile?: string | null; address_town?: string | null; num_colegiado?: string | null; colegio?: string | null;
  extra?: Record<string, string>; deleted_at?: string | null; [k: string]: any;
}
interface Resumen { tipos: Record<string, number>; clientes: number; papelera: number }

const nodoDeParam = (v: string | null): Nodo => {
  if (v === 'clientes' || v === 'buscar' || v === 'papelera') return { kind: v } as Nodo;
  if (v && TIPOS_FICHA[v as TipoFicha]) return { kind: 'tipo', tipo: v as TipoFicha };
  return { kind: 'buscar' };
};
const paramDeNodo = (n: Nodo) => (n.kind === 'tipo' ? n.tipo : n.kind);

function usePedir() {
  const { getToken } = useAuth();
  return useCallback(async (url: string, init: RequestInit = {}) => {
    const r = await apiFetch(url, { ...init, getToken });
    if (r?.success === false) throw new Error(r.error || t('No se pudo completar'));
    return r?.data;
  }, [getToken]);
}

export default function BaseDatos() {
  const pedir = usePedir();
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const nodo = nodoDeParam(params.get('n'));
  const [verArbol, setVerArbol] = useState(() => !params.get('n'));
  const irA = (n: Nodo) => { setParams((p) => { const x = new URLSearchParams(p); x.set('n', paramDeNodo(n)); return x; }); setVerArbol(false); };
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [ficherosAbierto, setFicherosAbierto] = useState(true);
  const cargarResumen = useCallback(() => { pedir('/api/directorio/resumen').then(setResumen).catch(() => {}); }, [pedir]);
  useEffect(() => { cargarResumen(); }, [cargarResumen]);

  const Item = ({ n, icono: Icono, texto, cuenta, nivel = 0, fuerte }: { n: Nodo; icono: React.ElementType; texto: string; cuenta?: number; nivel?: number; fuerte?: boolean }) => {
    const activo = paramDeNodo(n) === paramDeNodo(nodo);
    return (
      <button type="button" onClick={() => irA(n)}
        className={`flex w-full items-center gap-2 rounded-lg py-1.5 pr-2 text-left text-sm transition-colors ${activo ? 'bg-red-50 font-bold text-red-700' : `${fuerte ? 'font-bold text-slate-800' : 'text-slate-700'} hover:bg-slate-100`}`}
        style={{ paddingLeft: 10 + nivel * 16 }}>
        <Icono size={15} className={activo ? 'text-red-600' : 'text-slate-400'} />
        <span className="min-w-0 flex-1 truncate">{texto}</span>
        {cuenta !== undefined && <span className={`shrink-0 text-[11px] ${activo ? 'text-red-500' : 'text-slate-400'}`}>{cuenta.toLocaleString(locale())}</span>}
      </button>
    );
  };

  const arbol = (
    <nav className="space-y-0.5 p-3" aria-label={t('Base de datos')}>
      <p className="mb-2 flex items-center gap-2 px-2 text-xs font-bold uppercase tracking-wider text-slate-400"><Database size={13} />{t('Bases de datos')}</p>
      <Item n={{ kind: 'buscar' }} icono={Search} texto={t('Buscar ficha')} />
      <Item n={{ kind: 'clientes' }} icono={Users} texto={t('Clientes')} cuenta={resumen?.clientes} fuerte />
      {ARBOL_PRINCIPAL.map((tp) => <Item key={tp} n={{ kind: 'tipo', tipo: tp }} icono={TIPOS_FICHA[tp].icono} texto={t(TIPOS_FICHA[tp].plural)} cuenta={resumen?.tipos[tp]} />)}
      <button type="button" onClick={() => setFicherosAbierto((x) => !x)}
        className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-2.5 pr-2 text-left text-sm text-slate-700 hover:bg-slate-100">
        {ficherosAbierto ? <ChevronDown size={14} className="text-slate-400" /> : <ChevronRight size={14} className="text-slate-400" />}
        {ficherosAbierto ? <FolderOpen size={15} className="text-amber-500" /> : <Folder size={15} className="text-amber-500" />}
        <span className="flex-1">{t('Ficheros')}</span>
      </button>
      {ficherosAbierto && ARBOL_FICHEROS.map((tp) => <Item key={tp} n={{ kind: 'tipo', tipo: tp }} icono={TIPOS_FICHA[tp].icono} texto={t(TIPOS_FICHA[tp].plural)} cuenta={resumen?.tipos[tp]} nivel={1} />)}
      <div className="my-2 h-px bg-slate-100" />
      <Item n={{ kind: 'papelera' }} icono={Trash2} texto={t('Papelera de reciclaje')} cuenta={resumen?.papelera} />
    </nav>
  );

  const contenido = nodo.kind === 'buscar' ? <BuscarFicha onCambio={cargarResumen} />
    : nodo.kind === 'clientes' ? <ListaClientes />
      : nodo.kind === 'papelera' ? <Papelera onCambio={cargarResumen} />
        : <ListaFichas key={nodo.tipo} tipo={nodo.tipo} onCambio={cargarResumen} />;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#f6f8fc]">
      <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
        {isMobile && !verArbol && (
          <button type="button" onClick={() => setVerArbol(true)} aria-label={t('Volver')} className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500"><ArrowLeft size={16} /></button>
        )}
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50 text-red-600"><Database size={20} /></div>
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold text-slate-800">{t('Base de datos')}</h1>
          <p className="truncate text-xs text-slate-500">{t('Fichas del despacho que no dependen de ningún expediente. Salen al crear un expediente.')}</p>
        </div>
      </div>
      <div className="flex min-h-0 flex-1">
        {(!isMobile || verArbol) && (
          <aside className={`${isMobile ? 'w-full' : 'w-64 border-r border-slate-200'} shrink-0 overflow-y-auto bg-white`}>{arbol}</aside>
        )}
        {(!isMobile || !verArbol) && <main className="min-w-0 flex-1 overflow-y-auto p-3 sm:p-5">{contenido}</main>}
      </div>
    </div>
  );
}

// ── Lista de fichas de un tipo ──────────────────────────────────────────────

function ListaFichas({ tipo, onCambio }: { tipo: TipoFicha; onCambio: () => void }) {
  const pedir = usePedir();
  const def = TIPOS_FICHA[tipo];
  const [fichas, setFichas] = useState<Ficha[] | null>(null);
  const [q, setQ] = useState('');
  const [abierta, setAbierta] = useState<Ficha | 'nueva' | null>(null);
  const [importando, setImportando] = useState(false);
  const [limite, setLimite] = useState(200);
  const cargar = useCallback(() => { pedir(`/api/directorio?tipo=${tipo}`).then(setFichas).catch((e) => { aviso.error(e.message); setFichas([]); }); }, [pedir, tipo]);
  useEffect(() => { cargar(); }, [cargar]);
  const filtradas = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return fichas || [];
    return (fichas || []).filter((f) => [nombreFicha(f), f.nif_cif, f.email, f.phone_1, f.address_town, f.num_colegiado, ...Object.values(f.extra || {})]
      .some((v) => String(v || '').toLowerCase().includes(n)));
  }, [fichas, q]);
  const Icono = def.icono;
  const tieneColegio = def.campos.includes('num_colegiado');
  const cambiado = () => { cargar(); onCambio(); };

  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm ring-1 ring-slate-200"><Icono size={17} /></div>
          <div>
            <h2 className="text-base font-extrabold text-slate-800">{t(def.plural)}</h2>
            <p className="text-xs text-slate-400">{fichas ? tn(fichas.length, '{n} ficha', '{n} fichas') : t('Cargando…')}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <button type="button" onClick={() => setImportando(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <FileSpreadsheet size={14} className="text-emerald-600" />{t('Importar Excel')}
          </button>
          <button type="button" onClick={() => setAbierta('nueva')} className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700">
            <Plus size={14} />{t('Nueva ficha')}
          </button>
        </div>
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <Search size={15} className="text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar por nombre, NIF, teléfono, correo…')} className="w-full bg-transparent text-sm outline-none" />
      </div>
      {!fichas ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-400" /></div>
        : !filtradas.length ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-14 text-center">
            <p className="text-sm font-semibold text-slate-600">{q ? t('Sin resultados') : t('Todavía no hay fichas')}</p>
            {!q && <p className="mx-auto mt-1 max-w-sm text-xs text-slate-400">{t('Añádelas a mano con «Nueva ficha» o de golpe desde un Excel (también el de expedientes de MN Program).')}</p>}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-2.5">{t(def.nombre)}</th>
                  <th className="hidden px-3 py-2.5 md:table-cell">{tieneColegio ? t('Nº de colegiado') : t('NIF/CIF')}</th>
                  <th className="hidden px-3 py-2.5 sm:table-cell">{t('Teléfono')}</th>
                  <th className="hidden px-3 py-2.5 lg:table-cell">{t('Correo electrónico')}</th>
                  <th className="hidden px-3 py-2.5 md:table-cell">{t('Población')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtradas.slice(0, limite).map((f) => (
                  <tr key={f.id} onClick={() => setAbierta(f)} className="cursor-pointer hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800" data-sin-traducir>{nombreFicha(f)}</td>
                    <td className="hidden px-3 py-2.5 text-slate-500 md:table-cell" data-sin-traducir>{(tieneColegio ? f.num_colegiado : f.nif_cif) || '—'}</td>
                    <td className="hidden px-3 py-2.5 text-slate-500 sm:table-cell" data-sin-traducir>{f.phone_1 || f.mobile || '—'}</td>
                    <td className="hidden truncate px-3 py-2.5 text-slate-500 lg:table-cell" data-sin-traducir>{f.email || '—'}</td>
                    <td className="hidden px-3 py-2.5 text-slate-500 md:table-cell" data-sin-traducir>{f.address_town || f.extra?.partido_judicial || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtradas.length > limite && (
              <button type="button" onClick={() => setLimite((l) => l + 500)} className="w-full border-t border-slate-100 py-2.5 text-xs font-bold text-red-600 hover:bg-slate-50">
                {t('Ver más ({n} de {total})', { n: limite, total: filtradas.length })}
              </button>
            )}
          </div>
        )}
      {abierta && <FichaModal tipo={tipo} ficha={abierta === 'nueva' ? null : abierta} onCerrar={() => setAbierta(null)} onGuardado={cambiado} />}
      {importando && <ImportarModal tipo={tipo} onCerrar={() => setImportando(false)} onImportado={cambiado} />}
    </div>
  );
}

// ── Ficha (nueva o editar) ──────────────────────────────────────────────────

function FichaModal({ tipo, ficha, onCerrar, onGuardado }: { tipo: TipoFicha; ficha: Ficha | null; onCerrar: () => void; onGuardado: () => void }) {
  const pedir = usePedir();
  const { getToken } = useAuth();
  const def = TIPOS_FICHA[tipo];
  const inicial = () => ({ address_country: 'España', ...(ficha || {}), extra: { ...(ficha?.extra || {}) } });
  const [f, setF] = useState<Record<string, any>>(inicial);
  // Aviso de choque: cómo estaba la ficha al abrirla y su updated_at
  const [cargada, setCargada] = useState<Record<string, any>>(inicial);
  const [esperado, setEsperado] = useState<string | null>(ficha?.updated_at || null);
  const [choque, setChoque] = useState<Choque | null>(null);
  const claves = ['first_name', ...(def.persona ? ['last_name'] : []), ...def.campos, ...CAMPOS_COMUNES, 'notes', ...def.extra.map((e) => `extra.${e.clave}`)];
  const aValores = (x: Record<string, any>): Valores => Object.fromEntries(claves.map((k) => [k, String((k.startsWith('extra.') ? x.extra?.[k.slice(6)] : x[k]) ?? '')]));
  const deValores = (v: Valores, sobre: Record<string, any>) => {
    const r: Record<string, any> = { ...sobre, extra: { ...(sobre.extra || {}) } };
    for (const k of claves) { if (k.startsWith('extra.')) r.extra[k.slice(6)] = v[k]; else r[k] = v[k]; }
    return r;
  };
  const etiquetaDe = (k: string) => k === 'first_name' ? t(def.nombre) : k === 'notes' ? t('Observaciones')
    : k.startsWith('extra.') ? t(def.extra.find((e) => e.clave === k.slice(6))?.etiqueta || k) : t(ETIQUETA_CAMPO[k as CampoFicha] || k);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const setExtra = (k: string, v: string) => setF((p) => ({ ...p, extra: { ...p.extra, [k]: v } }));
  const inp = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-red-400 focus:ring-2 focus:ring-red-600/15';
  // Función (no componente): si fuera un componente se volvería a montar a cada tecla y el campo perdería el foco.
  const campo = (c: CampoFicha) => (
    <label key={c} className="block">
      <span className="mb-1 block text-xs font-semibold text-slate-600">{t(ETIQUETA_CAMPO[c])}</span>
      <input className={inp} value={f[c] || ''} onChange={(e) => set(c, e.target.value)} type={c === 'email' ? 'email' : 'text'} />
    </label>
  );

  const guardar = async (valores: Record<string, any> = f, esp: string | null = esperado) => {
    if (!String(valores.first_name || '').trim()) { setError(t('El nombre es obligatorio')); return; }
    setGuardando(true); setError('');
    try {
      const r = await apiFetch(ficha ? `/api/directorio/${ficha.id}` : '/api/directorio', {
        method: ficha ? 'PUT' : 'POST', getToken,
        body: JSON.stringify({ ...valores, tipo, ...(ficha && esp ? { expectedUpdatedAt: esp } : {}) }),
      });
      // Otra persona la guardó mientras tanto: preguntar en vez de pisar
      if (r?.conflict) { setChoque({ current: r.current, quien: r.quien, cuando: r.cuando, papelera: r.papelera }); return; }
      if (r?.success === false) throw new Error(r.error || t('No se pudo completar'));
      aviso.ok(ficha ? t('Ficha guardada.') : t('Ficha creada.'));
      onGuardado(); onCerrar();
    } catch (e: any) { setError(e.message); } finally { setGuardando(false); }
  };
  const aPapelera = async () => {
    if (!ficha) return;
    if (!(await confirmar({ titulo: t('¿Mandar a la papelera?'), mensaje: t('Podrás recuperarla desde «Papelera de reciclaje». Los expedientes que ya la usan no cambian.'), confirmar: t('A la papelera'), peligro: true }))) return;
    try { await pedir(`/api/directorio/${ficha.id}`, { method: 'DELETE' }); aviso.ok(t('Ficha en la papelera.')); onGuardado(); onCerrar(); }
    catch (e: any) { setError(e.message); }
  };
  const Icono = def.icono;
  const suyos = choque && !choque.papelera ? { address_country: 'España', ...choque.current, extra: { ...(choque.current?.extra || {}) } } : null;
  const alJuntar = (ganan: 'mios' | 'suyos') => {
    if (!choque || !suyos) return;
    const juntos = deValores(juntar(aValores(cargada), aValores(f), aValores(suyos), ganan), suyos);
    const nueva = choque.current.updated_at || null;
    setChoque(null); setF(juntos); setCargada(suyos); setEsperado(nueva);
    void guardar(juntos, nueva);
  };
  const alVerSuyos = () => {
    if (!choque || !suyos) return;
    setF(suyos); setCargada(suyos); setEsperado(choque.current.updated_at || null); setChoque(null);
  };

  return (
    <Modal open onClose={onCerrar} maxWidth="max-w-2xl" icon={<Icono size={18} />}
      title={ficha ? nombreFicha(ficha) : t('Nueva ficha: {tipo}', { tipo: t(def.singular).toLowerCase() })}
      subtitle={t(def.singular)}
      footer={(
        <div className="flex w-full items-center gap-2">
          {ficha && <button type="button" onClick={() => void aPapelera()} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold text-red-600 hover:bg-red-50"><Trash2 size={14} />{t('A la papelera')}</button>}
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onCerrar} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t('Cancelar')}</button>
            <button type="button" onClick={() => void guardar()} disabled={guardando} className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
              {guardando && <Loader2 size={14} className="animate-spin" />}{t('Guardar')}
            </button>
          </div>
        </div>
      )}>
      <div className="space-y-4">
        {choque && (
          <AvisoChoqueFicha choque={choque} base={aValores(cargada)} mios={aValores(f)} suyos={suyos ? aValores(suyos) : {}}
            etiqueta={etiquetaDe} onJuntar={alJuntar} onVerSuyos={alVerSuyos}
            onCerrar={() => { const p = choque.papelera; setChoque(null); if (p) { onGuardado(); onCerrar(); } }} />
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
        <div className={`grid gap-3 ${def.persona ? 'sm:grid-cols-2' : ''}`}>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">{t(def.nombre)} *</span>
            <input autoFocus className={inp} value={f.first_name || ''} onChange={(e) => set('first_name', e.target.value)} />
          </label>
          {def.persona && campo('last_name')}
        </div>
        {(def.campos.length > 0 || def.extra.length > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {def.campos.map((c) => campo(c))}
            {def.extra.map((e) => (
              <label key={e.clave} className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600">{t(e.etiqueta)}</span>
                <input className={inp} type={e.tipo === 'date' ? 'date' : 'text'} value={f.extra?.[e.clave] || ''} onChange={(ev) => setExtra(e.clave, ev.target.value)} />
              </label>
            ))}
          </div>
        )}
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">{t('Datos de contacto')}</p>
          <div className="grid gap-3 sm:grid-cols-2">{CAMPOS_COMUNES.map((c) => campo(c))}</div>
        </div>
        <label className="block">
          <span className="mb-1 block text-xs font-semibold text-slate-600">{t('Observaciones')}</span>
          <textarea rows={3} className={inp} value={f.notes || ''} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}

// ── Importar desde Excel ────────────────────────────────────────────────────

type Hoja = { cabeceras: string[]; filas: any[][]; nombre: string };

async function leerExcel(archivo: File): Promise<Hoja> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await archivo.arrayBuffer(), { type: 'array', cellDates: true });
  // La primera hoja con datos.
  for (const n of wb.SheetNames) {
    const filas: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false, raw: false, defval: '' });
    if (filas.length) {
      const cabeceras = (filas[0] || []).map((c: any) => String(c ?? '').trim());
      return { cabeceras, filas: filas.slice(1).filter((r) => r.some((c) => String(c ?? '').trim())), nombre: archivo.name };
    }
  }
  throw new Error(t('El archivo no tiene datos.'));
}

const destinoClave = (d: Destino) => (!d ? '' : 'campo' in d ? `c:${d.campo}` : `e:${d.extra}`);
const destinoDeClave = (k: string): Destino => (!k ? null : k.startsWith('c:') ? { campo: k.slice(2) as CampoFicha } : { extra: k.slice(2) });

function ImportarModal({ tipo, onCerrar, onImportado }: { tipo: TipoFicha; onCerrar: () => void; onImportado: () => void }) {
  const pedir = usePedir();
  const def = TIPOS_FICHA[tipo];
  const [hoja, setHoja] = useState<Hoja | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [error, setError] = useState('');
  const [modo, setModo] = useState<'fichas' | 'expedientes'>('fichas');
  const [mapa, setMapa] = useState<Destino[]>([]);
  const [deColumnas, setDeColumnas] = useState<(TipoFicha | null)[]>([]);
  const [duplicados, setDuplicados] = useState<'omitir' | 'completar'>('omitir');
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<{ creadas: number; completadas: number; omitidas: number; totalErrores: number; porTipo: Record<string, number> } | null>(null);

  const elegir = async (archivo?: File | null) => {
    if (!archivo) return;
    setLeyendo(true); setError(''); setResultado(null);
    try {
      const h = await leerExcel(archivo);
      setHoja(h);
      setMapa(h.cabeceras.map((c) => adivinarColumna(c, tipo)));
      const tiposCol = h.cabeceras.map((c) => tipoDeColumnaExpedientes(c));
      setDeColumnas(tiposCol);
      // Excel de expedientes (MN Program): tiene «Núm. Exp» y columnas de contrarios, abogados, juzgados…
      const esExpedientes = h.cabeceras.some((c) => /n[uú]m\.?\s*exp|expediente/i.test(c)) && tiposCol.filter(Boolean).length >= 2;
      setModo(esExpedientes ? 'expedientes' : 'fichas');
    } catch (e: any) { setError(e?.message || t('No se pudo leer el archivo.')); } finally { setLeyendo(false); }
  };

  /** Filas a enviar, según el modo. */
  const filas = useMemo(() => {
    if (!hoja) return [];
    if (modo === 'expedientes') {
      const vistos = new Set<string>();
      const out: any[] = [];
      deColumnas.forEach((tp, i) => {
        if (!tp) return;
        for (const r of hoja.filas) {
          const nombre = String(r[i] ?? '').trim();
          if (!nombre || nombre.length < 2) continue;
          const k = `${tp}|${nombre.toLowerCase()}`;
          if (vistos.has(k)) continue;
          vistos.add(k);
          const pob = tp === 'JUZGADO' ? poblacionDeJuzgado(nombre) : null;
          out.push({ tipo: tp, first_name: nombre, ...(pob ? { address_town: pob, extra: { partido_judicial: pob } } : {}) });
        }
      });
      return out;
    }
    return hoja.filas.map((r) => {
      const fila: any = { tipo, extra: {} };
      mapa.forEach((d, i) => {
        const v = String(r[i] ?? '').trim();
        if (!d || !v) return;
        // Varias columnas al mismo campo (Apellido 1 + Apellido 2) se juntan.
        if ('campo' in d) fila[d.campo] = fila[d.campo] ? `${fila[d.campo]} ${v}` : v;
        else fila.extra[d.extra] = fila.extra[d.extra] ? `${fila.extra[d.extra]} ${v}` : v;
      });
      return fila;
    }).filter((f) => f.first_name);
  }, [hoja, modo, mapa, deColumnas, tipo]);

  const porTipoPrevio = useMemo(() => {
    const m: Record<string, number> = {};
    for (const f of filas) m[f.tipo] = (m[f.tipo] || 0) + 1;
    return m;
  }, [filas]);

  const importar = async () => {
    setImportando(true); setError('');
    try {
      const r = await pedir('/api/directorio/importar', { method: 'POST', body: JSON.stringify({ filas, duplicados }) });
      setResultado(r);
      onImportado();
    } catch (e: any) { setError(e.message); } finally { setImportando(false); }
  };

  const opcionesDestino = [
    { k: 'c:first_name', e: def.nombre },
    ...(def.persona ? [{ k: 'c:last_name', e: ETIQUETA_CAMPO.last_name }] : []),
    ...def.campos.map((c) => ({ k: `c:${c}`, e: ETIQUETA_CAMPO[c] })),
    ...def.extra.map((x) => ({ k: `e:${x.clave}`, e: x.etiqueta })),
    ...[...CAMPOS_COMUNES, 'notes' as CampoFicha].map((c) => ({ k: `c:${c}`, e: ETIQUETA_CAMPO[c] })),
  ];
  const sel = 'w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-red-400';
  const sinNombre = modo === 'fichas' && hoja && !mapa.some((d) => d && 'campo' in d && d.campo === 'first_name');

  return (
    <Modal open onClose={onCerrar} maxWidth="max-w-3xl" icon={<FileSpreadsheet size={18} />}
      title={t('Importar desde Excel')} subtitle={t(def.plural)}
      footer={resultado ? (
        <button type="button" onClick={onCerrar} className="ml-auto rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700">{t('Hecho')}</button>
      ) : hoja ? (
        <div className="flex w-full flex-wrap items-center gap-3">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="font-semibold">{t('Si ya existe:')}</span>
            <label className="flex items-center gap-1"><input type="radio" checked={duplicados === 'omitir'} onChange={() => setDuplicados('omitir')} />{t('no tocarla')}</label>
            <label className="flex items-center gap-1"><input type="radio" checked={duplicados === 'completar'} onChange={() => setDuplicados('completar')} />{t('completar lo que le falte')}</label>
          </div>
          <button type="button" onClick={() => void importar()} disabled={importando || !filas.length || Boolean(sinNombre)}
            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50">
            {importando ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}{tn(filas.length, 'Importar {n} ficha', 'Importar {n} fichas')}
          </button>
        </div>
      ) : undefined}>
      <div className="space-y-4">
        {error && <p className="flex items-start gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{error}</p>}
        {resultado ? (
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <p className="flex items-center gap-2 font-bold"><CheckCircle2 size={16} />{tn(resultado.creadas, '{n} ficha nueva', '{n} fichas nuevas')}</p>
            {Object.keys(resultado.porTipo).length > 1 && (
              <p className="mt-1 text-xs">{Object.entries(resultado.porTipo).map(([tp, n]) => `${n} ${t(TIPOS_FICHA[tp as TipoFicha]?.plural || tp).toLowerCase()}`).join(' · ')}</p>
            )}
            {(resultado.completadas > 0 || resultado.omitidas > 0) && (
              <p className="mt-1 text-xs">{t('Ya existían: {c} completadas, {o} sin tocar.', { c: resultado.completadas, o: resultado.omitidas })}</p>
            )}
            {resultado.totalErrores > 0 && <p className="mt-1 text-xs text-amber-800">{tn(resultado.totalErrores, '{n} fila no se pudo importar.', '{n} filas no se pudieron importar.')}</p>}
          </div>
        ) : !hoja ? (
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-6 py-10 text-center hover:border-red-300"
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void elegir(e.dataTransfer.files?.[0]); }}>
            {leyendo ? <Loader2 className="animate-spin text-slate-400" /> : <FileSpreadsheet size={28} className="text-emerald-600" />}
            <span className="text-sm font-semibold text-slate-700">{t('Elige o arrastra un Excel o CSV')}</span>
            <span className="max-w-md text-xs text-slate-500">{t('Una fila por ficha y una cabecera con los nombres de las columnas. También vale el Excel de expedientes de MN Program: se sacan de él los contrarios, abogados, procuradores y juzgados.')}</span>
            <input type="file" hidden accept=".xlsx,.xls,.csv,.ods" onChange={(e) => void elegir(e.target.files?.[0])} />
          </label>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600" data-sin-traducir><FileSpreadsheet size={12} />{hoja.nombre}</span>
              <span className="text-slate-400">{tn(hoja.filas.length, '{n} fila', '{n} filas')}</span>
              <button type="button" onClick={() => setHoja(null)} className="font-bold text-red-600 hover:underline">{t('Cambiar archivo')}</button>
              <div className="ml-auto flex rounded-lg border border-slate-200 p-0.5">
                {([['fichas', t('Una ficha por fila')], ['expedientes', t('Excel de expedientes (MN)')]] as const).map(([m, e]) => (
                  <button key={m} type="button" onClick={() => setModo(m)} className={`rounded-md px-2.5 py-1 font-semibold ${modo === m ? 'bg-red-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{e}</button>
                ))}
              </div>
            </div>
            {modo === 'fichas' ? (
              <>
                <p className="text-xs text-slate-500">{t('Revisa a qué dato va cada columna (ya están emparejadas por su nombre). Las que no quieras, déjalas en «No importar».')}</p>
                {sinNombre && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t('Elige qué columna es el nombre.')}</p>}
                <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      <tr><th className="px-3 py-2">{t('Columna del Excel')}</th><th className="px-3 py-2">{t('Ejemplo')}</th><th className="w-56 px-3 py-2">{t('Se guarda en')}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {hoja.cabeceras.map((c, i) => (
                        <tr key={i}>
                          <td className="px-3 py-2 font-semibold text-slate-700" data-sin-traducir>{c || `#${i + 1}`}</td>
                          <td className="max-w-[220px] truncate px-3 py-2 text-slate-500" data-sin-traducir>{hoja.filas.slice(0, 3).map((r) => String(r[i] ?? '')).filter(Boolean).join(' · ') || '—'}</td>
                          <td className="px-3 py-1.5">
                            <select className={sel} value={destinoClave(mapa[i])} onChange={(e) => setMapa((m) => m.map((d, j) => (j === i ? destinoDeClave(e.target.value) : d)))}>
                              <option value="">{t('No importar')}</option>
                              {opcionesDestino.map((o) => <option key={o.k} value={o.k}>{t(o.e)}</option>)}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                <p className="text-xs text-slate-500">{t('De cada columna se crea una ficha por cada nombre distinto (sin repetir). Elige en qué carpeta va cada columna. Los clientes se importan aparte, desde Clientes.')}</p>
                <div className="space-y-2">
                  {hoja.cabeceras.map((c, i) => {
                    const unicos = new Set(hoja.filas.map((r) => String(r[i] ?? '').trim()).filter((v) => v.length >= 2));
                    const tp = deColumnas[i];
                    const util = tp || tipoDeColumnaExpedientes(c);
                    if (!util && !unicos.size) return null;
                    if (!util && !/contrari|abogad|procurad|juzgad|notari|usuario|colaborad|contacto/i.test(c)) return null;
                    return (
                      <div key={i} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-slate-700" data-sin-traducir>{c}</p>
                          <p className="truncate text-[11px] text-slate-400" data-sin-traducir>{[...unicos].slice(0, 3).join(' · ')}{unicos.size > 3 ? '…' : ''}</p>
                        </div>
                        <span className="text-xs text-slate-500">{tn(unicos.size, '{n} distinto', '{n} distintos')}</span>
                        <select className={`${sel} w-48`} value={tp || ''} onChange={(e) => setDeColumnas((m) => m.map((x, j) => (j === i ? (e.target.value as TipoFicha) || null : x)))}>
                          <option value="">{t('No importar')}</option>
                          {[...ARBOL_PRINCIPAL, ...ARBOL_FICHEROS].map((x) => <option key={x} value={x}>{t(TIPOS_FICHA[x].plural)}</option>)}
                        </select>
                      </div>
                    );
                  })}
                </div>
                {Object.keys(porTipoPrevio).length > 0 && (
                  <p className="text-xs text-slate-500">{t('Se crearán (si no existen ya):')}{' '}
                    <b className="text-slate-700">{Object.entries(porTipoPrevio).map(([tp, n]) => `${n} ${t(TIPOS_FICHA[tp as TipoFicha].plural).toLowerCase()}`).join(' · ')}</b>
                  </p>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

// ── Buscar ficha, clientes y papelera ───────────────────────────────────────

function BuscarFicha({ onCambio }: { onCambio: () => void }) {
  const pedir = usePedir();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Ficha[] | null>(null);
  const [abierta, setAbierta] = useState<Ficha | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const n = q.trim();
    if (n.length < 2) { setRes(null); return; }
    const h = setTimeout(() => { pedir(`/api/directorio/buscar?q=${encodeURIComponent(n)}`).then(setRes).catch(() => setRes([])); }, 250);
    return () => clearTimeout(h);
  }, [q, pedir, version]);
  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="mb-1 text-base font-extrabold text-slate-800">{t('Buscar ficha')}</h2>
      <p className="mb-3 text-xs text-slate-500">{t('En todas las carpetas a la vez: clientes, contrarios, abogados, juzgados…')}</p>
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        <Search size={16} className="text-slate-400" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nombre, NIF, teléfono o correo…')} className="w-full bg-transparent text-sm outline-none" />
        {q && <button type="button" onClick={() => setQ('')} aria-label={t('Borrar')} className="text-slate-400 hover:text-slate-600"><X size={15} /></button>}
      </div>
      {res && !res.length && <p className="py-10 text-center text-sm text-slate-400">{t('Sin resultados')}</p>}
      {res && res.length > 0 && (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {res.map((f) => {
            const def = f.tipo === 'CLIENTE' ? null : TIPOS_FICHA[f.tipo];
            const Icono = def?.icono || Users;
            return (
              <li key={`${f.tipo}-${f.id}`}>
                <button type="button" onClick={() => (f.tipo === 'CLIENTE' ? navigate(`/dashboard/clientes/${f.id}`) : setAbierta(f))}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-slate-50">
                  <Icono size={16} className="shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800" data-sin-traducir>{nombreFicha(f)}</span>
                    <span className="block truncate text-xs text-slate-400" data-sin-traducir>{[f.nif_cif, f.phone_1, f.email, f.address_town].filter(Boolean).join(' · ') || '—'}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-500">{def ? t(def.singular) : t('Cliente')}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {abierta && abierta.tipo !== 'CLIENTE' && (
        <FichaModal tipo={abierta.tipo} ficha={abierta} onCerrar={() => setAbierta(null)}
          onGuardado={() => { onCambio(); setVersion((v) => v + 1); }} />
      )}
    </div>
  );
}

function ListaClientes() {
  const pedir = usePedir();
  const navigate = useNavigate();
  const [clientes, setClientes] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [limite, setLimite] = useState(200);
  useEffect(() => { pedir('/api/entities?limit=5000').then((d) => setClientes(d || [])).catch(() => setClientes([])); }, [pedir]);
  const filtrados = useMemo(() => {
    const n = q.trim().toLowerCase();
    const l = clientes || [];
    return n ? l.filter((c) => [c.first_name, c.last_name, c.commercial_name, c.nif_cif, c.email, c.phone_1].some((v) => String(v || '').toLowerCase().includes(n))) : l;
  }, [clientes, q]);
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-slate-600 shadow-sm ring-1 ring-slate-200"><Users size={17} /></div>
          <div>
            <h2 className="text-base font-extrabold text-slate-800">{t('Clientes')}</h2>
            <p className="text-xs text-slate-400">{clientes ? tn(clientes.length, '{n} ficha', '{n} fichas') : t('Cargando…')}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap gap-2">
          <Link to="/dashboard/clientes/importar-csv" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">
            <FileSpreadsheet size={14} className="text-emerald-600" />{t('Importar clientes')}
          </Link>
          <Link to="/dashboard/clientes/new" className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700"><Plus size={14} />{t('Nuevo cliente')}</Link>
        </div>
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
        <Search size={15} className="text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Buscar por nombre, NIF, teléfono, correo…')} className="w-full bg-transparent text-sm outline-none" />
      </div>
      {!clientes ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-400" /></div> : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <tr><th className="px-4 py-2.5">{t('Nombre')}</th><th className="hidden px-3 py-2.5 md:table-cell">{t('NIF/CIF')}</th>
                <th className="hidden px-3 py-2.5 sm:table-cell">{t('Teléfono')}</th><th className="hidden px-3 py-2.5 lg:table-cell">{t('Correo electrónico')}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtrados.slice(0, limite).map((c) => (
                <tr key={c.id} onClick={() => navigate(`/dashboard/clientes/${c.id}`)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-semibold text-slate-800" data-sin-traducir>{c.commercial_name || `${c.first_name || ''} ${c.last_name || ''}`.trim()}</td>
                  <td className="hidden px-3 py-2.5 text-slate-500 md:table-cell" data-sin-traducir>{c.nif_cif || '—'}</td>
                  <td className="hidden px-3 py-2.5 text-slate-500 sm:table-cell" data-sin-traducir>{c.phone_1 || c.phone_mobile || '—'}</td>
                  <td className="hidden px-3 py-2.5 text-slate-500 lg:table-cell" data-sin-traducir>{c.email || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtrados.length > limite && (
            <button type="button" onClick={() => setLimite((l) => l + 500)} className="w-full border-t border-slate-100 py-2.5 text-xs font-bold text-red-600 hover:bg-slate-50">
              {t('Ver más ({n} de {total})', { n: limite, total: filtrados.length })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Papelera({ onCambio }: { onCambio: () => void }) {
  const pedir = usePedir();
  const [fichas, setFichas] = useState<Ficha[] | null>(null);
  const cargar = useCallback(() => { pedir('/api/directorio/papelera').then(setFichas).catch(() => setFichas([])); }, [pedir]);
  useEffect(() => { cargar(); }, [cargar]);
  const restaurar = async (f: Ficha) => {
    try { await pedir(`/api/directorio/${f.id}/restaurar`, { method: 'POST' }); aviso.ok(t('Ficha recuperada.')); cargar(); onCambio(); }
    catch (e: any) { aviso.error(e.message); }
  };
  const borrar = async (f: Ficha) => {
    if (!(await confirmar({ titulo: t('¿Borrar del todo?'), mensaje: t('«{nombre}» se borrará para siempre. No se puede deshacer.', { nombre: nombreFicha(f) }), confirmar: t('Borrar del todo'), peligro: true }))) return;
    try { await pedir(`/api/directorio/${f.id}/definitivo`, { method: 'DELETE' }); cargar(); onCambio(); }
    catch (e: any) { aviso.error(e.message); }
  };
  return (
    <div className="mx-auto max-w-4xl">
      <h2 className="mb-1 text-base font-extrabold text-slate-800">{t('Papelera de reciclaje')}</h2>
      <p className="mb-4 text-xs text-slate-500">{t('Las fichas que se mandan a la papelera. Puedes recuperarlas o borrarlas del todo.')}</p>
      {!fichas ? <div className="flex justify-center py-16"><Loader2 className="animate-spin text-slate-400" /></div>
        : !fichas.length ? <p className="rounded-2xl border border-dashed border-slate-200 bg-white py-14 text-center text-sm text-slate-400">{t('La papelera está vacía.')}</p> : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {fichas.map((f) => {
              const def = TIPOS_FICHA[f.tipo as TipoFicha];
              return (
                <li key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-800" data-sin-traducir>{nombreFicha(f)}</span>
                    <span className="block text-xs text-slate-400">{def ? t(def.singular) : f.tipo} · {f.deleted_at ? new Date(f.deleted_at).toLocaleDateString(locale()) : ''}</span>
                  </span>
                  <button type="button" onClick={() => void restaurar(f)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100"><RotateCcw size={13} />{t('Recuperar')}</button>
                  <button type="button" onClick={() => void borrar(f)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50"><Trash2 size={13} />{t('Borrar del todo')}</button>
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
