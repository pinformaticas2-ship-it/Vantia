import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { FilePlus2, Loader2, Trash2, FileText } from 'lucide-react';
import { apiFetch, safeJson } from '../lib/api';
import { aviso } from '../lib/avisos';
import { t } from '../lib/i18n';

// ── Añadir plantillas que no están (03/12/2026) ─────────────────────────────
// Un Word propio del despacho, desde Documentos («Usar plantilla») o desde
// Ajustes → Plantillas del despacho. Backend: POST /api/plantillas/anadir
// (con carpeta en la nube va allí; si no, se guarda en Vantia solo para este despacho).

export async function subirPlantillas(getToken: any, archivos: File[], carpeta = ''): Promise<{ subidas: any[]; rechazadas: { nombre: string; error: string }[]; destino: string }> {
  const token = await getToken({ skipCache: true });
  const fd = new FormData();
  for (const f of archivos) fd.append('files', f);
  if (carpeta) fd.append('carpeta', carpeta);
  const res = await fetch('/api/plantillas/anadir', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd });
  const d = await safeJson(res);
  if (!d?.data) throw new Error(d?.error || t('No se pudo añadir la plantilla.'));
  return d.data;
}

function avisarResultado(r: { subidas: any[]; rechazadas: { nombre: string; error: string }[]; destino: string }) {
  if (r.subidas.length) {
    aviso.ok(r.subidas.length === 1
      ? t('Plantilla «{nombre}» añadida.').replace('{nombre}', r.subidas[0].nombre)
      : t('{n} plantillas añadidas.').replace('{n}', String(r.subidas.length)));
  }
  for (const x of r.rechazadas) aviso.error(`${x.nombre}: ${t(x.error)}`);
}

/** Botón que abre el selector de archivos y añade las plantillas elegidas. */
export function BotonAnadirPlantilla({ onAnadidas, className = '', compacto = false }: { onAnadidas?: () => void; className?: string; compacto?: boolean }) {
  const { getToken } = useAuth();
  const input = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const elegir = async (lista: FileList | null) => {
    const archivos = Array.from(lista || []);
    if (input.current) input.current.value = '';
    if (!archivos.length) return;
    setSubiendo(true);
    try { avisarResultado(await subirPlantillas(getToken, archivos)); onAnadidas?.(); }
    catch (e: any) { aviso.error(e?.message || t('No se pudo añadir la plantilla.')); }
    finally { setSubiendo(false); }
  };
  return (
    <>
      <input ref={input} type="file" multiple hidden accept=".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => void elegir(e.target.files)} />
      <button type="button" disabled={subiendo} onClick={() => input.current?.click()}
        title={t('Añade un Word tuyo como plantilla del despacho')}
        className={className || `inline-flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-red-300 bg-red-50/40 px-2.5 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60 ${compacto ? 'w-full' : ''}`}>
        {subiendo ? <Loader2 size={13} className="animate-spin" /> : <FilePlus2 size={13} />}{t('Añadir plantilla')}
      </button>
    </>
  );
}

interface Propia { ref: string; id: string; nombre: string; carpeta: string; tamano: number; updatedAt: string }

/** Ajustes: las plantillas que ha añadido el despacho, para añadir más o quitarlas. */
export function PlantillasAnadidas({ conNube }: { conNube: boolean }) {
  const { getToken } = useAuth();
  const [lista, setLista] = useState<Propia[] | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [borrando, setBorrando] = useState<string | null>(null);
  const cargar = useCallback(async () => {
    try { const r = await apiFetch('/api/plantillas/propias', { getToken }); setLista(r?.data || []); }
    catch { setLista([]); }
  }, [getToken]);
  useEffect(() => { void cargar(); }, [cargar]);

  const soltar = async (archivos: File[]) => {
    if (!archivos.length) return;
    setSubiendo(true);
    try { avisarResultado(await subirPlantillas(getToken, archivos)); await cargar(); }
    catch (e: any) { aviso.error(e?.message || t('No se pudo añadir la plantilla.')); }
    finally { setSubiendo(false); }
  };
  const quitar = async (p: Propia) => {
    if (!window.confirm(t('¿Quitar la plantilla «{nombre}»? Los documentos ya generados con ella no cambian.').replace('{nombre}', p.nombre))) return;
    setBorrando(p.id);
    try {
      const r = await apiFetch(`/api/plantillas/propias/${p.id}`, { method: 'DELETE', getToken });
      if (r?.success === false) throw new Error(r.error);
      setLista((l) => (l || []).filter((x) => x.id !== p.id));
    } catch (e: any) { aviso.error(e?.message || t('No se pudo quitar la plantilla.')); }
    finally { setBorrando(null); }
  };

  // Con carpeta en la nube, lo nuevo va a la carpeta: aquí solo se ven las de antes.
  if (conNube && lista && !lista.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800">{t('Plantillas añadidas por el despacho')}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {conNube
              ? t('Las que se añadieron antes de conectar la carpeta. Lo que añadas ahora irá a tu carpeta en la nube.')
              : t('Tus propios Word. Salen en «Usar plantilla» de cualquier expediente, solo en este despacho. Pueden llevar «Campos» o {{Campos}} para rellenarse solos.')}
          </p>
        </div>
        {!conNube && <BotonAnadirPlantilla onAnadidas={() => void cargar()} />}
      </div>
      {!conNube && (
        <div onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }} onDragLeave={() => setArrastrando(false)}
          onDrop={(e) => { e.preventDefault(); setArrastrando(false); void soltar(Array.from(e.dataTransfer.files || [])); }}
          className={`rounded-lg border-2 border-dashed px-3 py-3 text-center text-xs ${arrastrando ? 'border-red-400 bg-red-50 text-red-700' : 'border-slate-200 text-slate-400'}`}>
          {subiendo ? <span className="inline-flex items-center gap-1.5"><Loader2 size={13} className="animate-spin" />{t('Añadiendo…')}</span> : t('O arrastra aquí los Word (.docx o .doc)')}
        </div>
      )}
      {lista === null ? <Loader2 size={16} className="animate-spin text-slate-400" /> : lista.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
          {lista.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2">
              <FileText size={14} className="shrink-0 text-slate-400" />
              <span className="min-w-0 flex-1 truncate text-sm text-slate-700" title={p.nombre}>{p.carpeta ? <span className="text-slate-400">{p.carpeta} / </span> : null}{p.nombre}</span>
              <span className="shrink-0 text-[11px] text-slate-400">{Math.max(1, Math.round(p.tamano / 1024))} KB</span>
              <button type="button" disabled={borrando === p.id} onClick={() => void quitar(p)} title={t('Quitar')}
                className="shrink-0 h-7 w-7 rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 flex items-center justify-center">
                {borrando === p.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default BotonAnadirPlantilla;
