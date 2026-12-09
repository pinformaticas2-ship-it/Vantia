import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Clock, Loader2, Upload, X } from 'lucide-react';
import { t } from '../lib/i18n';
import { getActiveOrganizacionId, resolveApiUrl } from '../lib/api';

// ── Progreso al subir varios adjuntos a la vez (04/12/2026) ─────────────────
// Panel fijo abajo a la derecha: cuántos van, barra con lo enviado y cada
// archivo con su estado. Al terminar sin errores se cierra solo a los pocos
// segundos; con errores se queda hasta cerrarlo. Lo usa FilesTabPanel.

export type EstadoArchivo = 'espera' | 'subiendo' | 'ok' | 'error';
export interface ArchivoEnSubida { nombre: string; tamano: number; estado: EstadoArchivo; error?: string }
export interface EstadoSubida { archivos: ArchivoEnSubida[]; /** 0–1, bytes enviados del total */ progreso: number; terminada: boolean }

/** POST con la barra de progreso de lo que se va enviando (fetch no la da).
 *  Igual que el fetch de la app (lib/api installBackendFetchShim): misma
 *  dirección del servidor y la cabecera del despacho activo. */
export function subirConProgreso(url: string, cuerpo: FormData, token: string, onProgreso: (enviados: number) => void): Promise<{ ok: boolean; status: number; datos: any }> {
  return new Promise((ok) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl(url));
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    const org = getActiveOrganizacionId();
    if (org) xhr.setRequestHeader('X-Organizacion-Id', org);
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgreso(e.loaded); };
    xhr.onload = () => {
      let datos: any = null;
      try { datos = JSON.parse(xhr.responseText); } catch { /* sin cuerpo */ }
      ok({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, datos });
    };
    xhr.onerror = () => ok({ ok: false, status: 0, datos: { error: t('Error de conexión') } });
    xhr.send(cuerpo);
  });
}

const tam = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

export default function PanelSubida({ subida, onCerrar }: { subida: EstadoSubida; onCerrar: () => void }) {
  const [plegado, setPlegado] = useState(false);
  const total = subida.archivos.length;
  const hechos = subida.archivos.filter((a) => a.estado === 'ok').length;
  const errores = subida.archivos.filter((a) => a.estado === 'error').length;
  const pct = Math.round((subida.terminada ? 1 : subida.progreso) * 100);

  // Sin errores, se cierra solo al terminar.
  useEffect(() => {
    if (!subida.terminada || errores) return;
    const id = setTimeout(onCerrar, 4000);
    return () => clearTimeout(id);
  }, [subida.terminada, errores, onCerrar]);

  const titulo = !subida.terminada
    ? t("Subiendo archivos… {n} de {total} listos", { n: hechos, total })
    : errores
      ? t("{ok} subidos, {mal} con error", { ok: hechos, mal: errores })
      : total === 1 ? t("1 archivo subido") : t("{n} archivos subidos", { n: hechos });

  return createPortal(
    <div className="fixed bottom-5 right-5 z-[10007] w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
      <div className="flex items-center gap-2.5 px-4 py-3">
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${subida.terminada ? (errores ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600') : 'bg-red-50 text-red-600'}`}>
          {!subida.terminada ? <Upload size={15} /> : errores ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold text-slate-800">{titulo}</p>
          <p className="text-[11px] text-slate-500">{pct}%</p>
        </div>
        <button type="button" onClick={() => setPlegado((p) => !p)} title={plegado ? t("Ver archivos") : t("Ocultar archivos")} className="rounded-md p-1 text-slate-400 hover:text-slate-700">
          {plegado ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>
        {subida.terminada && (
          <button type="button" onClick={onCerrar} title={t("Cerrar")} className="rounded-md p-1 text-slate-400 hover:text-slate-700"><X size={15} /></button>
        )}
      </div>
      <div className="h-1.5 bg-slate-100">
        <div className={`h-full transition-all duration-300 ${subida.terminada && errores ? 'bg-amber-500' : subida.terminada ? 'bg-emerald-500' : 'bg-red-600'}`} style={{ width: `${pct}%` }} />
      </div>
      {!plegado && (
        <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
          {subida.archivos.map((a, i) => (
            <li key={i} className="flex items-center gap-2 px-4 py-2">
              {a.estado === 'ok' ? <CheckCircle2 size={14} className="shrink-0 text-emerald-600" />
                : a.estado === 'error' ? <AlertCircle size={14} className="shrink-0 text-red-600" />
                : a.estado === 'subiendo' ? <Loader2 size={14} className="shrink-0 animate-spin text-red-600" />
                : <Clock size={14} className="shrink-0 text-slate-300" />}
              <div className="min-w-0 flex-1">
                <p className={`truncate text-xs ${a.estado === 'espera' ? 'text-slate-400' : 'text-slate-700'}`} title={a.nombre}>{a.nombre}</p>
                {a.estado === 'error' && a.error && <p className="truncate text-[11px] text-red-600" title={a.error}>{a.error}</p>}
              </div>
              <span className="shrink-0 text-[11px] text-slate-400">{tam(a.tamano)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>,
    document.body,
  );
}
