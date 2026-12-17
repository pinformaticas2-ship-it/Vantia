// Nombres de los campos para el aviso de choque al guardar (lib/guardarSinPisar).
export const ETIQUETAS_EXP: Record<string, string> = {
  ref_propia: "Ref. propia", ref_expediente: "Ref. expediente", descripcion: "Descripción", tipo: "Tipo",
  cliente_id: "Cliente", cliente_nombre: "Cliente", contrario: "Parte contraria", contrario_nif: "NIF de la parte contraria",
  procurador: "Procurador", procurador_contrario: "Procurador contrario", abogado_propio: "Abogado propio",
  abogado_contrario: "Abogado contrario", juzgado: "Juzgado", tipo_proc: "Tipo de procedimiento", num_autos: "Núm. autos",
  nig: "NIG", estado: "Estado", observaciones: "Observaciones", fecha_inicio: "Fecha de inicio", fecha_cierre: "Fecha de cierre",
  fecha_notificacion: "Fecha de notificación", importe: "Importe", tipos_asunto: "Tipo de asunto", cuantia_principal: "Cuantía principal",
  intereses: "Intereses", costas: "Costas", cuantia_total: "Cuantía total", indeterminado: "Indeterminado", etapa: "Etapa",
  persona_contacto: "Persona de contacto", contacto: "Contacto", centro: "Centro", color: "Color",
};

export const ETIQUETAS_TAREA: Record<string, string> = {
  titulo: "Título", descripcion: "Descripción", plazo: "Plazo", fecha_aviso: "Fecha de aviso", estado: "Estado",
  prioridad: "Prioridad", expediente: "Expediente", tipo: "Tipo", juzgado: "Juzgado", num_proc: "Núm. procedimiento",
  importe: "Importe", notas: "Notas", etapa: "Etapa", horas: "Horas",
};

export const ETIQUETAS_EVENTO: Record<string, string> = {
  title: "Título", description: "Descripción", start_at: "Inicio", end_at: "Fin", all_day: "Todo el día",
  type: "Tipo", status: "Estado", expediente_id: "Expediente", cliente_id: "Cliente", location: "Lugar",
  color: "Color", guests: "Invitados", related_user_id: "Persona", related_user_name: "Persona",
};

export const ETIQUETAS_FACTURA: Record<string, string> = {
  num: "Número", contacto: "Cliente", fecha: "Fecha", vencimiento: "Vencimiento", total: "Total", estado: "Estado",
  area: "Área", responsable: "Responsable", formaPago: "Forma de pago", serie: "Serie", concepto: "Concepto",
  notas: "Notas", baseUnitaria: "Base", cantidad: "Cantidad", descuentoPct: "Descuento", ivaPct: "IVA", irpfPct: "IRPF",
  clientId: "Cliente", expedienteId: "Expediente", tipoCliente: "Tipo de cliente",
};
