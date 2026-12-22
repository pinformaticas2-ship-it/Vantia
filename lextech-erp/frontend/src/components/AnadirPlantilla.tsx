import { useRef, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { FilePlus2, Loader2 } from 'lucide-react';
import { safeJson } from '../lib/api';
import { aviso } from '../lib/avisos';
import { t } from '../lib/i18n';

// ── Añadir plantillas que no están (03/12/2026) ─────────────────────────────
// Un Word propio del despacho, desde Documentos («Usar plantilla») o desde
// Ajustes → Plantillas (ExploradorPlantillas). Backend: POST /api/plantillas/anadir
// (con carpeta en la nube va allí; si no, se guarda en Dominica solo para este despacho).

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

export default BotonAnadirPlantilla;
