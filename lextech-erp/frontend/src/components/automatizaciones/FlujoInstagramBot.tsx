import { useMemo, useState } from 'react';
import { useAuth } from '@clerk/clerk-react';
import { BellRing, Bot, Check, Clock, Instagram, Loader2, MessageCircle, Plus, Scale, Sparkles, Trash2, UserCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { aviso } from '../../lib/avisos';
import FlujoEditor, { Campo, campoCls, type PasoFlujo } from '../FlujoEditor';
import { idioma, t, tn } from '../../lib/i18n';

// Ajustes → Automatizaciones → «Asistente de Instagram» (03/12/2026).
// Backend: services/instagramBot.ts y PUT /api/automatizaciones/instagram-bot.

export interface ConfigBot {
  activo: boolean;
  nombreAsistente: string;
  presentarse: boolean;
  contacto: { telefono: string; email: string; direccion: string; web: string; horario: string; citas: string };
  faq: { pregunta: string; respuesta: string }[];
  instrucciones: string;
  derivacion: string;
  horario: { modo: 'siempre' | 'fuera_horario'; dias: number[]; desde: string; hasta: string };
  pausaTrasHumanoHoras: number;
  maxRespuestasDia: number;
  esperaSegundos: number;
  abogados: string[];
  avisarAbogado: boolean;
}
export interface ResumenBot extends ConfigBot {
  conectada: boolean; usuario: string | null; iaDisponible: boolean;
  contactoDespacho: { telefono: string; email: string; web: string };
  derivacionPorDefecto: string; nombrePorDefecto: string;
  respondidas30: number; conversaciones30: number;
  ultimas: { ok: boolean; detalle: string; created_at: string }[];
  miembros: { userId: string; nombre: string; rol: string }[];
}

/** Solo la configuración (lo que se guarda), sin las cifras. */
export function configDe(r: ResumenBot): ConfigBot {
  const { activo, nombreAsistente, presentarse, contacto, faq, instrucciones, derivacion, horario, pausaTrasHumanoHoras, maxRespuestasDia, esperaSegundos, abogados, avisarAbogado } = r;
  return { activo, nombreAsistente, presentarse, contacto, faq, instrucciones, derivacion, horario, pausaTrasHumanoHoras, maxRespuestasDia, esperaSegundos, abogados, avisarAbogado };
}

// Iniciales sin pasar por la traducción (una «M» suelta se traduciría en toda la app).
const INICIALES = { es: ['L', 'M', 'X', 'J', 'V', 'S', 'D'], en: ['M', 'T', 'W', 'T', 'F', 'S', 'S'] };
const DIAS = (): [number, string][] => INICIALES[idioma() === 'en' ? 'en' : 'es'].map((l, i) => [i + 1, l]);
/** 2 horas, 1 día, 7 días… */
const plazoTxt = (h: number) => (h >= 24 && h % 24 === 0 ? tn(h / 24, '{n} día', '{n} días') : tn(h, '{n} hora', '{n} horas'));
const DIAS_LARGO: Record<number, string> = { 1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves', 5: 'Viernes', 6: 'Sábado', 7: 'Domingo' };

export default function FlujoInstagramBot({ datos, puedeEditar, onCerrar, onGuardado }: {
  datos: ResumenBot; puedeEditar: boolean; onCerrar: () => void; onGuardado: () => Promise<void>;
}) {
  const { getToken } = useAuth();
  const inicial = useMemo(() => configDe(datos), [datos]);
  const [base, setBase] = useState(inicial);
  const [b, setB] = useState(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const sucio = JSON.stringify(b) !== JSON.stringify(base);
  const set = <K extends keyof ConfigBot>(k: K, v: ConfigBot[K]) => setB((p) => ({ ...p, [k]: v }));
  const setContacto = (k: keyof ConfigBot['contacto'], v: string) => setB((p) => ({ ...p, contacto: { ...p.contacto, [k]: v } }));
  const setHorario = (h: Partial<ConfigBot['horario']>) => setB((p) => ({ ...p, horario: { ...p.horario, ...h } }));

  const onGuardar = async () => {
    setGuardando(true); setError('');
    try {
      const r = await apiFetch('/api/automatizaciones/instagram-bot', { method: 'PUT', getToken, body: JSON.stringify(b) });
      if (r?.success === false) throw new Error(r.error);
      setBase(b); await onGuardado(); aviso.ok(t('Flujo guardado.'));
    } catch (e: any) { setError(e?.message || t('No se pudo guardar')); } finally { setGuardando(false); }
  };

  // Probar con una pregunta de ejemplo (no se envía nada).
  const [pregunta, setPregunta] = useState('');
  const [prueba, setPrueba] = useState<{ responder: boolean; texto: string } | null>(null);
  const [probando, setProbando] = useState(false);
  const probar = async () => {
    if (!pregunta.trim()) return;
    setProbando(true); setPrueba(null);
    try {
      const r = await apiFetch('/api/automatizaciones/instagram-bot/probar', { method: 'POST', getToken, body: JSON.stringify({ config: b, mensaje: pregunta }) });
      if (r?.success === false) throw new Error(r.error);
      setPrueba(r.data);
    } catch (e: any) { aviso.error(e?.message || t('No se pudo probar')); } finally { setProbando(false); }
  };

  const k = datos.contactoDespacho;
  const horarioTxt = b.horario.modo === 'siempre'
    ? t('Siempre, a cualquier hora')
    : t('Fuera de horario: {dias} de {desde} a {hasta} contestáis vosotros', {
      dias: b.horario.dias.map((d) => t(DIAS_LARGO[d])).join(', ') || '—', desde: b.horario.desde, hasta: b.horario.hasta,
    });
  const abogadosTxt = b.abogados.map((id) => datos.miembros.find((m) => m.userId === id)?.nombre || id);

  const pasos: PasoFlujo[] = [
    {
      id: 'mensaje', clase: 'disparador', icono: Instagram, titulo: t('Llega un mensaje por Instagram'),
      resumen: datos.usuario ? `@${datos.usuario}` : t('Sin cuenta conectada'),
      explicacion: t('Un mensaje directo nuevo de un cliente. Si escribe varios seguidos, espera unos segundos y contesta a todos juntos.'),
      ajustes: (
        <Campo etiqueta={t('Esperar antes de contestar')} ayuda={t('Así junta los mensajes seguidos y no parece un robot instantáneo.')}>
          <select className={campoCls} value={b.esperaSegundos} onChange={(e) => set('esperaSegundos', Number(e.target.value))}>
            {[0, 10, 15, 30, 60, 120].map((s) => <option key={s} value={s}>{s === 0 ? t('Al momento') : tn(s, '{n} segundo', '{n} segundos')}</option>)}
          </select>
        </Campo>
      ),
    },
    {
      id: 'horario', clase: 'condicion', icono: Clock, titulo: t('Cuándo contesta'), resumen: horarioTxt,
      explicacion: t('Puede contestar siempre, o solo cuando no estáis (noches, fines de semana…). Hora de Madrid.'),
      ajustes: (
        <>
          <div className="flex flex-wrap gap-2">
            {([['siempre', 'Siempre'], ['fuera_horario', 'Solo fuera de horario']] as const).map(([v, e]) => (
              <button key={v} type="button" onClick={() => setHorario({ modo: v })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${b.horario.modo === v ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                {b.horario.modo === v && <Check size={12} />}{t(e)}
              </button>
            ))}
          </div>
          {b.horario.modo === 'fuera_horario' && (
            <>
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-slate-600">{t('Días de oficina')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {DIAS().map(([d, l]) => {
                    const on = b.horario.dias.includes(d);
                    return (
                      <button key={d} type="button" title={t(DIAS_LARGO[d])} onClick={() => setHorario({ dias: on ? b.horario.dias.filter((x) => x !== d) : [...b.horario.dias, d].sort() })}
                        className={`h-8 w-8 rounded-full border text-xs font-bold ${on ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 text-slate-500 hover:bg-slate-50'}`} data-sin-traducir>{l}</button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Campo etiqueta={t('Desde')}><input type="time" className={campoCls} value={b.horario.desde} onChange={(e) => setHorario({ desde: e.target.value || '09:00' })} /></Campo>
                <Campo etiqueta={t('Hasta')}><input type="time" className={campoCls} value={b.horario.hasta} onChange={(e) => setHorario({ hasta: e.target.value || '19:00' })} /></Campo>
              </div>
              <p className="text-[11px] text-slate-400">{t('En ese horario no contesta: lo hacéis vosotros.')}</p>
            </>
          )}
        </>
      ),
    },
    {
      id: 'humano', clase: 'condicion', icono: UserCheck, titulo: t('Nadie del despacho la está atendiendo'),
      resumen: !b.pausaTrasHumanoHoras ? t('Contesta aunque hayáis contestado')
        : b.pausaTrasHumanoHoras >= 720 ? t('En cuanto contestáis, la conversación es vuestra')
          : t('Se calla {plazo} después de que contestéis', { plazo: plazoTxt(b.pausaTrasHumanoHoras) }),
      explicacion: t('En cuanto alguien del despacho contesta (desde Dominica o desde Instagram), la conversación pasa a ser suya y el asistente no se mete. Tampoco se adelanta si alguien está escribiendo, y antes de enviar vuelve a comprobarlo. Para devolvérsela al asistente, pulsa «Lo lleváis vosotros» en el chat. También se puede pausar en cada conversación.'),
      ajustes: (
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta={t('Callarse tras vuestra respuesta')}>
            <select className={campoCls} value={b.pausaTrasHumanoHoras} onChange={(e) => set('pausaTrasHumanoHoras', Number(e.target.value))}>
              {[720, 168, 48, 24, 12, 2, 0].map((h) => <option key={h} value={h}>{h === 0 ? t('No') : h >= 720 ? t('Hasta reactivarlo (30 días)') : plazoTxt(h)}</option>)}
            </select>
          </Campo>
          <Campo etiqueta={t('Máximo al día por conversación')}>
            <select className={campoCls} value={b.maxRespuestasDia} onChange={(e) => set('maxRespuestasDia', Number(e.target.value))}>
              {[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{tn(n, '{n} respuesta', '{n} respuestas')}</option>)}
            </select>
          </Campo>
        </div>
      ),
    },
    {
      id: 'ia', clase: 'accion', icono: Sparkles, titulo: t('La IA contesta lo básico'),
      resumen: tn(b.faq.length, 'Contacto, horario, citas y {n} pregunta frecuente', 'Contacto, horario, citas y {n} preguntas frecuentes'),
      explicacion: t('Solo contesta con lo que pongas aquí: datos de contacto, horario, cómo pedir cita y vuestras preguntas frecuentes. Nunca da asesoramiento jurídico, plazos, probabilidades ni precios que no estén aquí. Contesta en el idioma del cliente.'),
      ajustes: (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta={t('Nombre del asistente')}>
              <input className={campoCls} value={b.nombreAsistente} placeholder={t(datos.nombrePorDefecto)} onChange={(e) => set('nombreAsistente', e.target.value)} />
            </Campo>
            <label className="mt-6 flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={b.presentarse} onChange={(e) => set('presentarse', e.target.checked)} />
              {t('Decir que es un asistente automático')}
            </label>
          </div>
          <p className="text-xs font-bold text-slate-700">{t('Datos de contacto')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Campo etiqueta={t('Teléfono')}><input className={campoCls} value={b.contacto.telefono} placeholder={k.telefono} onChange={(e) => setContacto('telefono', e.target.value)} /></Campo>
            <Campo etiqueta={t('Correo electrónico')}><input className={campoCls} value={b.contacto.email} placeholder={k.email} onChange={(e) => setContacto('email', e.target.value)} /></Campo>
            <Campo etiqueta={t('Dirección')}><input className={campoCls} value={b.contacto.direccion} onChange={(e) => setContacto('direccion', e.target.value)} /></Campo>
            <Campo etiqueta={t('Web')}><input className={campoCls} value={b.contacto.web} placeholder={k.web} onChange={(e) => setContacto('web', e.target.value)} /></Campo>
          </div>
          <Campo etiqueta={t('Horario de atención')}>
            <input className={campoCls} value={b.contacto.horario} placeholder={t('Lunes a viernes de 9:00 a 14:00 y de 16:00 a 19:00')} onChange={(e) => setContacto('horario', e.target.value)} />
          </Campo>
          <Campo etiqueta={t('Cómo pedir cita')}>
            <input className={campoCls} value={b.contacto.citas} placeholder={t('Llamando al teléfono, o dejando aquí tu nombre y un teléfono')} onChange={(e) => setContacto('citas', e.target.value)} />
          </Campo>
          <p className="text-[11px] text-slate-400">{t('Lo que dejes vacío se toma de Mi Despacho (teléfono, correo y web).')}</p>

          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-slate-700">{t('Preguntas frecuentes')}</p>
            <button type="button" disabled={b.faq.length >= 40} onClick={() => set('faq', [...b.faq, { pregunta: '', respuesta: '' }])}
              className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline disabled:opacity-40"><Plus size={13} />{t('Añadir pregunta')}</button>
          </div>
          {!b.faq.length && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{t('Por ejemplo: «¿Cuánto cuesta la primera consulta?», «¿Qué áreas lleváis?», «¿Atendéis por videollamada?».')}</p>}
          {b.faq.map((f, i) => (
            <div key={i} className="space-y-2 rounded-xl border border-slate-200 p-3">
              <div className="flex items-start gap-2">
                <input className={campoCls} value={f.pregunta} placeholder={t('Pregunta')} onChange={(e) => set('faq', b.faq.map((x, j) => (j === i ? { ...x, pregunta: e.target.value } : x)))} />
                <button type="button" onClick={() => set('faq', b.faq.filter((_, j) => j !== i))} aria-label={t('Quitar pregunta')} title={t('Quitar pregunta')}
                  className="mt-1.5 text-slate-400 hover:text-red-600"><Trash2 size={15} /></button>
              </div>
              <textarea rows={2} className={campoCls} value={f.respuesta} placeholder={t('Respuesta aprobada por el despacho')}
                onChange={(e) => set('faq', b.faq.map((x, j) => (j === i ? { ...x, respuesta: e.target.value } : x)))} />
            </div>
          ))}
          <Campo etiqueta={t('Otras indicaciones (opcional)')} ayuda={t('Tono, temas que no debe tocar… Nunca puede saltarse lo de no asesorar.')}>
            <textarea rows={3} className={campoCls} value={b.instrucciones} placeholder={t('Tutea al cliente. No hables de casos de otros clientes.')} onChange={(e) => set('instrucciones', e.target.value)} />
          </Campo>

          <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-violet-800"><Bot size={14} />{t('Probar el asistente')}</p>
            <div className="flex gap-2">
              <input className={campoCls} value={pregunta} onChange={(e) => setPregunta(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void probar(); }}
                placeholder={t('Me han despedido, ¿cuánto me corresponde?')} />
              <button type="button" onClick={() => void probar()} disabled={probando || !pregunta.trim()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-xs font-bold text-white hover:bg-violet-700 disabled:opacity-50">
                {probando ? <Loader2 size={13} className="animate-spin" /> : <MessageCircle size={13} />}{t('Probar')}
              </button>
            </div>
            {prueba && (
              <p className="mt-2 whitespace-pre-wrap rounded-2xl bg-[#3797f0] px-4 py-2 text-sm leading-5 text-white" data-sin-traducir>
                {prueba.responder ? prueba.texto : t('(No contestaría: no hace falta)')}
              </p>
            )}
            <p className="mt-1.5 text-[11px] text-violet-700/70">{t('Con lo que tienes sin guardar. No se envía nada a Instagram.')}</p>
          </div>
        </>
      ),
    },
    {
      id: 'derivar', clase: 'accion', icono: Scale, titulo: t('Siempre lo deja para el abogado'),
      resumen: b.derivacion || t(datos.derivacionPorDefecto),
      explicacion: t('Toda respuesta termina con este texto (traducido si el cliente escribe en otro idioma): la consulta siempre queda incompleta para que la revise el abogado de turno.'),
      ajustes: (
        <Campo etiqueta={t('Texto de cierre')}>
          <textarea rows={3} className={campoCls} value={b.derivacion} placeholder={t(datos.derivacionPorDefecto)} onChange={(e) => set('derivacion', e.target.value)} />
        </Campo>
      ),
    },
    {
      id: 'abogado', clase: 'accion', icono: BellRing, titulo: t('Avisar al abogado de turno'),
      resumen: abogadosTxt.length ? abogadosTxt.join(' → ') : t('Elige quién está de turno'),
      explicacion: t('Cada conversación nueva se asigna al siguiente de la lista (por turnos) y le llega un aviso para que la revise. La misma conversación sigue siempre con el mismo.'),
      opcional: { activo: b.avisarAbogado, cambiar: (v) => set('avisarAbogado', v) },
      ajustes: (
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-slate-600">{t('Abogados de turno (en orden)')}</span>
          <div className="flex flex-wrap gap-2">
            {datos.miembros.map((m) => {
              const pos = b.abogados.indexOf(m.userId);
              return (
                <button key={m.userId} type="button" onClick={() => set('abogados', pos >= 0 ? b.abogados.filter((x) => x !== m.userId) : [...b.abogados, m.userId])}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${pos >= 0 ? 'border-red-300 bg-red-50 text-red-700' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                  {pos >= 0 && <span className="flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[10px] text-white">{pos + 1}</span>}
                  <span data-sin-traducir>{m.nombre}</span>
                </button>
              );
            })}
          </div>
        </div>
      ),
    },
  ];

  return (
    <FlujoEditor vinculada="instagramBot" titulo={t('Asistente de Instagram')} subtitulo={t('Mensaje por Instagram → respuesta básica y abogado de turno')} icono={Bot}
      pasos={pasos} puedeEditar={puedeEditar} sucio={sucio} guardando={guardando} error={error} onGuardar={onGuardar} onCerrar={onCerrar}
      descripcion={t('Un asistente con IA (Gemini) que atiende los mensajes de Instagram: da los datos básicos y siempre deja la consulta para que la revise el abogado de turno. Pulsa cada paso para ajustarlo.')} />
  );
}
