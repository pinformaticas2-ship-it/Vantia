import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, FileText, X } from 'lucide-react';
import { t } from '../lib/i18n';

// ── Archivos repetidos al subir adjuntos (04/12/2026) ───────────────────────
// Antes de subir, se mira si cada archivo ya está en el expediente o cliente
// (mismo nombre y tamaño = el mismo archivo; mismo nombre y otro tamaño =
// otra versión) o si se ha elegido dos veces. Se pregunta qué hacer con cada
// uno: omitirlo o subirlo igualmente. Lo usan FilesTabPanel y AdjuntosModal.

export type MotivoRepetido = 'igual' | 'nombre' | 'seleccion';
export interface Repetido { file: File; motivo: MotivoRepetido }
interface Existente { original_name?: string | null; size_bytes?: number | string | null }

const clave = (n: string) => n.normalize('NFC').trim().toLowerCase();

/** Los archivos elegidos que ya están subidos o que se repiten en la selección. */
export function buscarRepetidos(nuevos: File[], existentes: Existente[]): Repetido[] {
  const yaSubidos = new Map<string, Set<number>>();
  for (const e of existentes) {
    if (!e.original_name) continue;
    const k = clave(e.original_name);
    if (!yaSubidos.has(k)) yaSubidos.set(k, new Set());
    yaSubidos.get(k)!.add(Number(e.size_bytes) || -1);
  }
  const vistos = new Set<string>();
  const out: Repetido[] = [];
  for (const f of nuevos) {
    const k = clave(f.name);
    const firma = `${k}|${f.size}`;
    const tamanos = yaSubidos.get(k);
    if (vistos.has(firma)) out.push({ file: f, motivo: 'seleccion' });
    else if (tamanos?.has(f.size)) out.push({ file: f, motivo: 'igual' });
    else if (tamanos) out.push({ file: f, motivo: 'nombre' });
    vistos.add(firma);
  }
  return out;
}

const TEXTO: Record<MotivoRepetido, string> = {
  igual: 'Ya está subido (mismo nombre y tamaño)',
  nombre: 'Ya hay otro con este nombre (contenido distinto)',
  seleccion: 'Lo has elegido dos veces',
};

const tamano = (b: number) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Qué hacer con los repetidos. onDecidir recibe los que se omiten. */
export default function AvisoRepetidos({ repetidos, total, donde, onDecidir, onCancelar }: {
  repetidos: Repetido[];
  /** Cuántos archivos se habían elegido en total. */
  total: number;
  /** «este expediente» / «este cliente». */
  donde: string;
  onDecidir: (omitir: Set<File>) => void;
  onCancelar: () => void;
}) {
  // Por defecto: lo idéntico o elegido dos veces se omite; otra versión con el mismo nombre se sube.
  const [omitir, setOmitir] = useState<Set<File>>(() => new Set(repetidos.filter((r) => r.motivo !== 'nombre').map((r) => r.file)));
  const quedan = total - omitir.size;
  const cambiar = (f: File, omite: boolean) => setOmitir((s) => { const n = new Set(s); if (omite) n.add(f); else n.delete(f); return n; });
  const todos = useMemo(() => new Set(repetidos.map((r) => r.file)), [repetidos]);

  return createPortal(
    <div className="fixed inset-0 z-[10006] flex items-center justify-center bg-black/40 p-4" onClick={onCancelar}>
      <div className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Copy size={17} /></div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-slate-900">{t("Archivos repetidos")}</h3>
            <p className="mt-0.5 text-xs text-slate-500">{repetidos.length === 1
              ? t("1 de los archivos ya está en {donde} o se repite en lo que has elegido.", { donde })
              : t("{n} de los {total} archivos ya están en {donde} o se repiten en lo que has elegido.", { n: repetidos.length, total, donde })}</p>
          </div>
          <button type="button" onClick={onCancelar} title={t("Cancelar")} className="rounded-lg p-1 text-slate-400 hover:text-slate-700"><X size={16} /></button>
        </div>
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
          {repetidos.map((r, i) => {
            const omite = omitir.has(r.file);
            return (
              <li key={i} className="flex items-center gap-3 px-5 py-2.5">
                <FileText size={15} className="shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-sm ${omite ? 'text-slate-400 line-through' : 'text-slate-800'}`} title={r.file.name}>{r.file.name}</p>
                  <p className={`text-[11px] ${r.motivo === 'nombre' ? 'text-slate-500' : 'text-amber-700'}`}>{t(TEXTO[r.motivo])} · {tamano(r.file.size)}</p>
                </div>
                <div className="flex shrink-0 overflow-hidden rounded-lg border border-slate-200 text-xs font-semibold">
                  <button type="button" onClick={() => cambiar(r.file, true)} className={`px-2.5 py-1 ${omite ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{t("Omitir")}</button>
                  <button type="button" onClick={() => cambiar(r.file, false)} className={`border-l border-slate-200 px-2.5 py-1 ${!omite ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{t("Subir igualmente")}</button>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3">
          <button type="button" onClick={() => setOmitir(new Set(todos))} className="text-xs font-semibold text-slate-600 hover:text-slate-900">{t("Omitir todos")}</button>
          <span className="text-slate-300">·</span>
          <button type="button" onClick={() => setOmitir(new Set())} className="text-xs font-semibold text-slate-600 hover:text-slate-900">{t("Subir todos")}</button>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={onCancelar} className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">{t("Cancelar")}</button>
            <button type="button" onClick={() => onDecidir(omitir)}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700">
              {quedan > 0 ? (quedan === 1 ? t("Subir 1 archivo") : t("Subir {n} archivos", { n: quedan })) : t("No subir nada")}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
