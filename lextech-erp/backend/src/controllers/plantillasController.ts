import { Response } from 'express';
import path from 'path';
import { rutaPlantillaOrg, nombrePlantillaOrg } from './filesController';
import { camposDePlantilla, rellenarPlantilla, leerComoDocx, claveCanonica, parrafosDePlantilla } from '../services/plantillasWord';
import { tieneLlaves, estructuraLlaves, marcarLlaves } from '../services/plantillasLlaves';
import { preguntarIA, iaDisponible } from '../utils/iaVantia';
import { contextoPlantilla, valoresGuardados, guardarValores, grupoDe, etiquetaDe, esDeDespacho, esCampoLogo, logoDespacho, logoDespachoConAviso, configParaPlantilla, ajustesDePlantilla, refPlantilla, resolverValor } from '../services/plantillasDatos';
import { logActivityForReq } from './activityController';

// ── Rellenar plantillas Word (15/10/2026) ───────────────────────────────────
// GET  /api/files/templates/campos?path=&expedienteId=
//      Qué campos usa la plantilla y con qué valor saldría cada uno.
// POST /api/files/templates/generar  { path, expedienteId, valores }
//      Devuelve el .docx relleno y recuerda lo escrito a mano.
// Las plantillas .doc antiguas se convierten antes a .docx (LibreOffice).

const ORDEN_GRUPOS = ['Opciones del escrito', 'Variables del despacho', 'Expediente', 'Cliente', 'Contrario', 'Juzgado', 'Procurador', 'Procurador contrario', 'Abogado', 'Abogado contrario', 'Despacho', 'Otros'];

function clienteDeLaPeticion(req: any): string | null {
  const id = String(req.query.clienteId || req.body?.clienteId || '').trim();
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

async function expedienteDeLaOrg(req: any): Promise<string | null> {
  const id = String(req.query.expedienteId || req.body?.expedienteId || '').trim();
  return /^[0-9a-f-]{36}$/i.test(id) ? id : null;
}

export const camposPlantilla = async (req: any, res: Response) => {
  const ruta = await rutaPlantillaOrg(req.organizacionId, req.query.path as string | undefined);
  if (!ruta) return res.status(404).json({ success: false, error: 'Plantilla no encontrada.' });
  try {
    const expedienteId = await expedienteDeLaOrg(req);
    const docx = await leerComoDocx(ruta);
    const nombres = camposDePlantilla(docx);
    const clienteId = expedienteId ? null : clienteDeLaPeticion(req);
    const ctx = await contextoPlantilla(req.organizacionId, expedienteId, clienteId);
    if (expedienteId && !ctx.exp) return res.status(404).json({ success: false, error: 'Expediente no encontrado.' });
    if (clienteId && !(ctx as any).clienteEncontrado) return res.status(404).json({ success: false, error: 'Cliente no encontrado.' });
    const guardados = await valoresGuardados(req.organizacionId, expedienteId);
    // Lo general del despacho con los ajustes de esta plantilla encima.
    const config = await configParaPlantilla(req.organizacionId, req.query.path as string);
    const ajustes = await ajustesDePlantilla(req.organizacionId, req.query.path as string);
    const { logo, aviso: avisoLogo } = nombres.some(esCampoLogo) ? await logoDespachoConAviso(req.organizacionId) : { logo: null, aviso: null };
    // Plantillas con {{llaves}}: qué datos deciden qué trozos salen (con sus
    // opciones), qué listas se repiten y cuándo hace falta cada dato.
    const llaves = tieneLlaves(docx) ? estructuraLlaves(docx) : null;
    const orden = new Map(nombres.map((n, i) => [claveCanonica(n), i]));
    const campos = nombres.map((nombre) => {
      const clave = claveCanonica(nombre);
      const cond = llaves?.condiciones.get(clave);
      const lista = llaves?.listas.get(clave);
      const formatoLlaves = cond
        ? (cond.opciones.every((o) => ['SI', 'NO'].includes(claveCanonica(o)))
          ? { tipo: 'si_no' }
          : { tipo: 'opciones', opciones: cond.opciones })
        : lista ? { tipo: 'lista', columnas: lista.columnas } : null;
      const extraLlaves = llaves ? {
        visibleSi: llaves.visibleSi.get(clave) || null,
        decide: !!cond,
        ...(cond ? { grupo: 'Opciones del escrito' } : {}),
      } : {};
      // El logo es una imagen: sale de Mi Despacho, no se escribe.
      if (esCampoLogo(nombre)) {
        return {
          nombre, clave, etiqueta: etiquetaDe(nombre), grupo: grupoDe(clave).grupo,
          valor: logo ? 'Logo de Mi Despacho' : '', origen: logo ? 'vantia' : 'vacio',
          conoceVantia: true, deDespacho: true, imagen: true, imagenUrl: logo?.url || null, avisoImagen: avisoLogo,
        };
      }
      // Ver resolverValor: valor fijo del despacho, desactivada, lo escrito a
      // mano (salvo lo que ya está en Mi Despacho) y si no, lo de Vantia.
      const cfg = config.get(clave);
      const r = resolverValor(nombre, ctx, guardados, config);
      return {
        nombre, clave,
        etiqueta: cfg?.etiqueta || etiquetaDe(nombre),
        grupo: cfg?.propia ? 'Variables del despacho' : grupoDe(clave).grupo,
        valor: r.valor ?? '',
        origen: r.origen,
        conoceVantia: r.deVantia !== undefined,
        deDespacho: esDeDespacho(nombre) && !cfg?.propia,
        // Variables propias: cómo se escriben (fecha, opciones...).
        formato: cfg?.propia && cfg.modo === 'expediente' ? (cfg.formato || null) : formatoLlaves,
        // Ajuste solo de esta plantilla (null = como en general).
        enPlantilla: ajustes.has(clave) ? { estado: ajustes.get(clave)!.estado, valor: ajustes.get(clave)!.valor ?? '' } : null,
        ...extraLlaves,
      };
    }).sort((a, b) => ORDEN_GRUPOS.indexOf(a.grupo) - ORDEN_GRUPOS.indexOf(b.grupo)
      // Con llaves, en el orden en que salen en el escrito (se leen como un formulario).
      || (llaves ? (orden.get(a.clave)! - orden.get(b.clave)!) : a.etiqueta.localeCompare(b.etiqueta, 'es')));
    res.json({ success: true, data: {
      campos, convertida: !ruta.toLowerCase().endsWith('.docx'),
      plantilla: refPlantilla(req.query.path as string),
      canManage: ['propietario', 'admin'].includes(req.organizacionRol),
    } });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e?.message || 'No se pudo leer la plantilla.' });
  }
};

export const generarPlantilla = async (req: any, res: Response) => {
  const ruta = await rutaPlantillaOrg(req.organizacionId, req.body?.path);
  if (!ruta) return res.status(404).json({ success: false, error: 'Plantilla no encontrada.' });
  try {
    const expedienteId = await expedienteDeLaOrg(req);
    const clienteId = expedienteId ? null : clienteDeLaPeticion(req);
    const ctx = await contextoPlantilla(req.organizacionId, expedienteId, clienteId);
    if (expedienteId && !ctx.exp) return res.status(404).json({ success: false, error: 'Expediente no encontrado.' });
    if (clienteId && !(ctx as any).clienteEncontrado) return res.status(404).json({ success: false, error: 'Cliente no encontrado.' });
    const docx = await leerComoDocx(ruta);
    const nombres = camposDePlantilla(docx);
    const enviados: Record<string, string> = req.body?.valores && typeof req.body.valores === 'object' ? req.body.valores : {};
    const enviadosPorClave = new Map(Object.entries(enviados).map(([k, v]) => [claveCanonica(k), String(v ?? '')]));
    const guardados = await valoresGuardados(req.organizacionId, expedienteId);
    const config = await configParaPlantilla(req.organizacionId, req.body?.path);

    const valores: Record<string, string> = {};
    const aGuardar: Record<string, string> = {};
    const logo = nombres.some(esCampoLogo) ? await logoDespacho(req.organizacionId) : null;
    const imagenes: Record<string, { buffer: Buffer; mime: string }> = {};
    for (const nombre of nombres) {
      const clave = claveCanonica(nombre);
      if (esCampoLogo(nombre)) { if (logo) imagenes[clave] = logo; continue; }
      const enviado = enviadosPorClave.get(clave);
      const { valor, deVantia } = resolverValor(nombre, ctx, guardados, config, enviado);
      // Lo que sale vacío (Vantia no lo tiene, sin elegir...) no se rellena: la
      // variable se queda tal cual en el documento, sin dejar un hueco. Solo se
      // deja en blanco si se ha enviado vacío a propósito (sin «Dejar marcados»).
      if (valor !== undefined && (valor.trim() !== '' || enviado !== undefined)) valores[clave] = valor;
      // Se recuerda lo que difiere de lo que Vantia ya sabe (o lo que Vantia no sabe).
      // Las de valor fijo no: ese valor se cambia en Variables de documentos.
      const cfg = config.get(clave);
      if (cfg?.activa && (cfg.modo === 'fijo' || cfg.modo === 'formula' || cfg.modo === 'dato')) continue;
      // Si se deja el valor por defecto tal cual, no se guarda (así sigue calculándose).
      if (enviado !== undefined && cfg?.propia && cfg.formato?.defecto) {
        const sin = resolverValor(nombre, ctx, guardados, config);
        if (sin.origen === 'defecto' && sin.valor === enviado) continue;
      }
      if (enviado !== undefined && enviado !== (deVantia ?? '')) aGuardar[nombre] = enviado;
      else if (enviado !== undefined && guardados.has(clave) && enviado === (deVantia ?? '')) aGuardar[nombre] = ''; // vuelve a lo de Vantia
    }
    if (Object.keys(aGuardar).length) await guardarValores(req.organizacionId, expedienteId, req.auth?.userId || '', aGuardar);

    const salida = rellenarPlantilla(docx, valores, imagenes);
    const nombreTpl = await nombrePlantillaOrg(req.organizacionId, req.body.path);
    const nombreArchivo = nombreTpl.replace(/\.docx?$/i, '') + '.docx';
    if (expedienteId) {
      logActivityForReq(req, `Documento generado desde la plantilla «${nombreTpl}»`, 'EXPEDIENTE', expedienteId).catch(() => {});
    } else if (clienteId) {
      logActivityForReq(req, `Documento generado desde la plantilla «${nombreTpl}»`, 'CLIENT', clienteId).catch(() => {});
    }
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(nombreArchivo)}`);
    res.send(salida);
  } catch (e: any) {
    res.status(500).json({ success: false, error: e?.message || 'No se pudo generar el documento.' });
  }
};

// ── Rellenar con IA (03/12/2026) ────────────────────────────────────────────
// POST /api/files/templates/ia  { path, expedienteId, valores }
// Lo que Vantia no tiene en sus fichas (hechos, situación de la persona,
// resolución anterior...) se busca en el propio expediente: datos, actuaciones,
// notas y el texto de sus documentos (el mismo dosier que «Llévalo a Claude»).
// Devuelve propuestas para los campos vacíos; nada se genera sin que se revise.

const MAX_DOSIER = 400_000;     // caracteres del expediente que se mandan
const MAX_PLANTILLA = 60_000;   // caracteres del texto de la plantilla

/** La respuesta de la IA, ajustada a lo que admite cada campo. */
function ajustarValorIA(v: any, formato: any): string {
  if (Array.isArray(v)) v = v.map((x) => (Array.isArray(x) ? x.join(' | ') : String(x ?? ''))).join('\n');
  let s = String(v ?? '').trim();
  if (!s || /^(null|undefined|n\/a|no consta|desconocido)$/i.test(s)) return '';
  if (formato?.tipo === 'si_no') {
    const c = claveCanonica(s);
    return c === 'SI' || c === 'S' ? 'Sí' : c === 'NO' || c === 'N' ? 'No' : '';
  }
  if (formato?.tipo === 'opciones') {
    // Solo una de las opciones, tal como se escribe en la plantilla.
    return (formato.opciones as string[]).find((o) => claveCanonica(o) === claveCanonica(s)) || '';
  }
  if (formato?.tipo === 'lista') s = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).join('\n');
  return s.slice(0, 5000);
}

export const rellenarConIA = async (req: any, res: Response) => {
  const ruta = await rutaPlantillaOrg(req.organizacionId, req.body?.path);
  if (!ruta) return res.status(404).json({ success: false, error: 'Plantilla no encontrada.' });
  const expedienteId = await expedienteDeLaOrg(req);
  if (!expedienteId) return res.status(400).json({ success: false, error: 'La IA rellena a partir de un expediente: abre la plantilla desde el expediente.' });
  if (!iaDisponible()) return res.status(503).json({ success: false, error: 'La IA de Vantia no está configurada en el servidor.' });
  try {
    const { prepararDosier } = await import('./dosierClaudeController');
    const dosier = await prepararDosier(expedienteId, req.organizacionId);
    if (!dosier) return res.status(404).json({ success: false, error: 'Expediente no encontrado.' });
    const docx = await leerComoDocx(ruta);
    const nombres = camposDePlantilla(docx);
    const llaves = tieneLlaves(docx) ? estructuraLlaves(docx) : null;
    const actuales: Record<string, string> = req.body?.valores && typeof req.body.valores === 'object' ? req.body.valores : {};
    const yaTiene = new Set(Object.entries(actuales).filter(([, v]) => String(v ?? '').trim()).map(([k]) => claveCanonica(k)));

    // Qué se pide: lo que está vacío (sin el logo), con lo que admite cada uno.
    const pedidos = nombres.filter((n) => !esCampoLogo(n) && !yaTiene.has(claveCanonica(n))).map((nombre) => {
      const clave = claveCanonica(nombre);
      const cond = llaves?.condiciones.get(clave);
      const lista = llaves?.listas.get(clave);
      const formato = cond
        ? (cond.opciones.every((o) => ['SI', 'NO'].includes(claveCanonica(o))) ? { tipo: 'si_no' } : { tipo: 'opciones', opciones: cond.opciones })
        : lista ? { tipo: 'lista', columnas: lista.columnas } : null;
      return { nombre, etiqueta: etiquetaDe(nombre), formato };
    });
    if (!pedidos.length) return res.json({ success: true, data: { valores: {}, documentos: dosier.documentos } });

    const textoPlantilla = parrafosDePlantilla(llaves ? marcarLlaves(docx) : docx).map((p) => p.texto).join('\n').slice(0, MAX_PLANTILLA);
    const describir = (p: typeof pedidos[number]) => {
      const f: any = p.formato;
      const como = !f ? 'texto'
        : f.tipo === 'si_no' ? 'exactamente "Sí" o "No"'
        : f.tipo === 'opciones' ? `exactamente una de: ${f.opciones.map((o: string) => `"${o}"`).join(', ')}`
        : `lista: una línea por elemento${f.columnas.length > 1 ? `, columnas separadas por " | " en este orden: ${f.columnas.join(' | ')}` : ''}`;
      return `- ${p.nombre} (${p.etiqueta}) → ${como}`;
    };
    const prompt = [
      'Vas a rellenar los campos vacíos de una plantilla de escrito jurídico con los datos de un expediente del despacho.',
      '',
      '## Texto de la plantilla',
      'Los campos van como «Nombre_Del_Campo». Los trozos {{#si Campo="A|B"}}…{{/si}} solo salen si el campo vale una de esas opciones; {{#cada Lista}}…{{/cada}} se repite por cada línea de la lista.',
      '```', textoPlantilla, '```',
      '',
      '## Campos que hay que rellenar',
      ...pedidos.map(describir),
      '',
      '## Expediente',
      dosier.contenido.slice(0, MAX_DOSIER),
      '',
      '## Cómo responder',
      'Devuelve solo un objeto JSON: {"valores": {"Nombre_Del_Campo": "valor", ...}} con los nombres exactamente como arriba.',
      '- Usa SOLO lo que consta en el expediente. Si un dato no consta, pon "" (no lo supongas ni lo inventes).',
      '- Cada valor tiene que encajar en la frase de la plantilla donde va: mismo género, número y tiempo verbal, sin repetir el texto que ya hay alrededor y sin punto final si la frase sigue.',
      '- Nombres de personas y entidades tal como constan; fechas como "12 de marzo de 2024" salvo que la frase pida otro formato; DNI/NIE tal cual.',
      '- En los campos de opciones o Sí/No, contesta solo si el expediente lo dice expresamente (que algo no se mencione NO es un "No"); si no, "".',
      '- Datos concretos (fechas, números, nombres, domicilios, normas, pruebas): solo si constan tal cual; nunca los deduzcas.',
      '- Los textos largos (hechos, situación, razones) redáctalos en el estilo de un escrito judicial, a partir de lo que consta.',
    ].join('\n');

    const salida = await preguntarIA({
      prompt, json: true, temperatura: 0.1, maxTokens: 16000,
      sistema: 'Eres un abogado español que prepara escritos a partir del expediente. Eres preciso: nunca inventas datos.',
    });
    let datos: any;
    try { datos = JSON.parse(salida.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { throw new Error('La IA no ha devuelto una respuesta válida. Vuelve a intentarlo.'); }
    const recibidos: Record<string, any> = datos?.valores && typeof datos.valores === 'object' ? datos.valores : (datos || {});
    const porClave = new Map(Object.entries(recibidos).map(([k, v]) => [claveCanonica(k), v]));
    const valores: Record<string, string> = {};
    for (const p of pedidos) {
      const v = ajustarValorIA(porClave.get(claveCanonica(p.nombre)), p.formato);
      if (v) valores[claveCanonica(p.nombre)] = v;
    }
    logActivityForReq(req, `Plantilla «${await nombrePlantillaOrg(req.organizacionId, req.body.path)}» rellenada con IA (${Object.keys(valores).length} datos)`, 'EXPEDIENTE', expedienteId).catch(() => {});
    res.json({ success: true, data: { valores, pedidos: pedidos.length, documentos: dosier.documentos } });
  } catch (e: any) {
    res.status(500).json({ success: false, error: e?.message || 'No se pudo rellenar con la IA.' });
  }
};
