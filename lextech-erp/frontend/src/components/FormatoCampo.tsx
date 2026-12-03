import { Plus, X } from 'lucide-react';
import { t } from '../lib/i18n';

// ── Tipo de campo de las variables propias "de cada expediente" (26/11/2026) ──
// El despacho elige cómo se escribe la variable en cada expediente: texto,
// fecha, importe, una lista de opciones, Sí/No… y un valor por defecto (que
// puede ser una fórmula). Se usa en Ajustes → Variables de documentos
// (EditorFormato) y donde se rellena: Datos para documentos y la revisión
// antes de generar (InputSegunFormato). Backend: normalizarFormato.

export type TipoCampo = 'texto' | 'texto_largo' | 'fecha' | 'numero' | 'importe' | 'opciones' | 'si_no' | 'lista';
/** 'lista' (03/12/2026): filas que se repiten en el escrito ({{#cada}} de las
 *  plantillas con llaves). El valor es una línea por fila, columnas con " | ". */
export interface FormatoVariable { tipo: TipoCampo; opciones?: string[]; defecto?: string; ayuda?: string; columnas?: string[] }

export const TIPOS: [TipoCampo, string][] = [
  ['texto', 'Texto corto'],
  ['texto_largo', 'Texto largo (varias líneas)'],
  ['fecha', 'Fecha'],
  ['numero', 'Número'],
  ['importe', 'Importe en euros'],
  ['opciones', 'Lista de opciones'],
  ['si_no', 'Sí o No'],
];

const campo = 'w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm outline-none focus:border-red-300';

/** Ajustes: elegir el tipo, las opciones, el valor por defecto y la ayuda. */
export function EditorFormato({ formato, onChange }: { formato: FormatoVariable | null | undefined; onChange: (f: FormatoVariable) => void }) {
  const f: FormatoVariable = formato || { tipo: 'texto' };
  const set = (c: Partial<FormatoVariable>) => onChange({ ...f, ...c });
  return (
    <div className="space-y-3 rounded-lg border border-violet-200 bg-violet-50/40 p-3">
      <p className="text-[11px] font-bold uppercase tracking-wide text-violet-700">{t("Cómo se rellena en cada expediente")}</p>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">{t("Tipo de dato")}</span>
        <select value={f.tipo} onChange={(e) => set({ tipo: e.target.value as TipoCampo })} className={`${campo} h-9`}>
          {TIPOS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
        </select>
      </label>
      {f.tipo === 'opciones' && (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold text-slate-600">{t("Opciones (una por línea)")}</span>
          <textarea value={(f.opciones || []).join('\n')} rows={Math.min(8, Math.max(3, (f.opciones || []).length + 1))}
            onChange={(e) => set({ opciones: e.target.value.split('\n') })}
            placeholder={t("Juicio verbal\nJuicio ordinario\nMonitorio")}
            className={`${campo} py-1.5`} />
        </label>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">{t("Valor por defecto (opcional)")}</span>
        <input value={f.defecto || ''} onChange={(e) => set({ defecto: e.target.value })}
          placeholder={t("Un texto, o una fórmula como {HOY()} o {Cliente_Principal_Población}")}
          className={`${campo} h-9 font-mono`} />
        <span className="text-[11px] text-slate-500">{t("Sale si en el expediente no se ha escrito nada. Con { } se calcula con los datos del expediente.")}</span>
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-slate-600">{t("Ayuda para quien lo rellena (opcional)")}</span>
        <input value={f.ayuda || ''} maxLength={300} onChange={(e) => set({ ayuda: e.target.value })}
          placeholder={t("p. ej. Tal y como aparece en la sentencia")} className={`${campo} h-9`} />
      </label>
    </div>
  );
}

/** dd/mm/aaaa ↔ aaaa-mm-dd (el input de fecha del navegador). */
const aIso = (v: string) => { const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
const deIso = (v: string) => { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? `${m[3]}/${m[2]}/${m[1]}` : ''; };

/** El campo para escribir el valor según su tipo. */
export function InputSegunFormato({ formato, valor, onChange, disabled, placeholder, className = '' }: {
  formato?: FormatoVariable | null; valor: string; onChange: (v: string) => void;
  disabled?: boolean; placeholder?: string; className?: string;
}) {
  const base = `w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:bg-white focus:border-red-300 disabled:opacity-60 ${className}`;
  const tipo = formato?.tipo || 'texto';
  if (tipo === 'fecha' && (!valor || aIso(valor))) {
    return <input type="date" value={aIso(valor)} disabled={disabled} onChange={(e) => onChange(deIso(e.target.value))} className={`${base} h-9`} />;
  }
  if (tipo === 'opciones' || tipo === 'si_no') {
    const ops = tipo === 'si_no' ? ['Sí', 'No'] : (formato?.opciones || []);
    return (
      <select value={valor} disabled={disabled} onChange={(e) => onChange(e.target.value)} className={`${base} h-9`}>
        <option value="">{placeholder || t("— Elegir —")}</option>
        {ops.map((o) => <option key={o} value={o}>{tipo === 'si_no' ? t(o) : o}</option>)}
        {valor && !ops.includes(valor) && <option value={valor}>{valor}</option>}
      </select>
    );
  }
  if (tipo === 'lista') return <EditorLista columnas={formato?.columnas || []} valor={valor} onChange={onChange} disabled={disabled} />;
  if (tipo === 'texto_largo') {
    return <textarea value={valor} disabled={disabled} placeholder={placeholder} rows={Math.min(6, Math.max(2, valor.split('\n').length))}
      onChange={(e) => onChange(e.target.value)} className={`${base} py-1.5`} />;
  }
  if (tipo === 'numero' || tipo === 'importe') {
    return (
      <div className="relative">
        <input value={valor} disabled={disabled} inputMode="decimal" placeholder={placeholder || (tipo === 'importe' ? '1.234,50' : '')}
          onChange={(e) => onChange(e.target.value.replace(/[^\d.,\- ]/g, ''))} className={`${base} h-9 ${tipo === 'importe' ? 'pr-7' : ''}`} />
        {tipo === 'importe' && <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-slate-400">€</span>}
      </div>
    );
  }
  return <input value={valor} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${base} h-9`} />;
}

/** «Acto_Tipo_Apoyo» → «Tipo apoyo» (sin la primera palabra, que es la de la lista). */
function nombreColumna(c: string, todas: string[]) {
  const partes = c.split('_').filter(Boolean);
  const comun = todas.length > 1 && todas.every((x) => x.split('_')[0] === partes[0]);
  const txt = (comun ? partes.slice(1) : partes).join(' ') || c;
  return txt.charAt(0).toUpperCase() + txt.slice(1).toLowerCase();
}

const SALTO = new RegExp('\\r?\\n');
const SEPARADORES = new RegExp('[|\\r\\n]+', 'g');
const VACIO = new RegExp('[\\s|]', 'g');

const celdasDe = (linea: string, n: number) => {
  // " | " separa columnas; sin recortar, para poder escribir espacios al final.
  const c = n > 1 ? (linea.includes(' | ') ? linea.split(' | ') : linea.split('|').map((x) => x.trim())) : [linea];
  while (c.length < n) c.push('');
  return c.slice(0, n);
};

/** Filas de una lista: cada fila, una línea; cada columna separada por " | ". */
function EditorLista({ columnas, valor, onChange, disabled }: { columnas: string[]; valor: string; onChange: (v: string) => void; disabled?: boolean }) {
  const n = Math.max(1, columnas.length);
  const filas = valor.split(SALTO).filter((l) => l.trim()).map((l) => celdasDe(l, n));
  const guardar = (fs: string[][]) => onChange(fs
    .map((f) => f.map((c) => c.replace(SEPARADORES, ' ')).join(n > 1 ? ' | ' : ''))
    .filter((l) => l.replace(VACIO, '')).join(String.fromCharCode(10)));
  // Una fila en blanco al final para seguir escribiendo.
  const vista = [...filas, Array(n).fill('')];
  const celda = 'w-full min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-sm text-slate-800 outline-none focus:bg-white focus:border-red-300 disabled:opacity-60';
  return (
    <div className="space-y-1.5">
      {n > 1 && (
        <div className="hidden sm:grid gap-1.5 pr-7" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {columnas.map((c) => <span key={c} className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{t(nombreColumna(c, columnas))}</span>)}
        </div>
      )}
      {vista.map((f, i) => (
        <div key={i} className="flex items-start gap-1.5">
          <span className="w-5 shrink-0 pt-1.5 text-right text-[11px] text-slate-400">{i + 1}.</span>
          <div className="grid flex-1 gap-1.5 grid-cols-1 sm:grid-cols-none" style={n > 1 ? { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` } : undefined}>
            {f.map((c, k) => (
              <textarea key={k} value={c} rows={1} disabled={disabled}
                placeholder={i === filas.length ? (k === 0 ? t('Añadir fila…') : '') : t(nombreColumna(columnas[k] || '', columnas))}
                onChange={(e) => { const fs = vista.map((x) => [...x]); fs[i][k] = e.target.value; guardar(fs); }}
                className={`${celda} resize-y`} />
            ))}
          </div>
          {i < filas.length ? (
            <button type="button" disabled={disabled} title={t('Quitar fila')} onClick={() => guardar(filas.filter((_, j) => j !== i))}
              className="mt-1 h-6 w-6 shrink-0 rounded text-slate-400 hover:bg-red-50 hover:text-red-600 flex items-center justify-center"><X size={13} /></button>
          ) : <span className="mt-1 h-6 w-6 shrink-0 flex items-center justify-center text-slate-300"><Plus size={13} /></span>}
        </div>
      ))}
    </div>
  );
}
