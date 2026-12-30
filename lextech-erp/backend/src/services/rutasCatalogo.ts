// ── Catálogo de rutas de tramitación (16/12/2026) ───────────────────────────
// Cada procedimiento tiene sus propias etapas: un juicio ordinario no pasa por
// las mismas fases que una provisión de medidas de apoyo o un despido. Estas
// son las rutas que trae Dominica de serie; cada despacho las recibe la primera
// vez que abre las rutas y puede cambiarlas, duplicarlas o crear las suyas.
//
// Cada texto lleva su traducción al inglés: el nombre de la etapa y el título
// de las tareas se muestran o se crean en el idioma de quien las usa.
//
// AVISO: los plazos son una ayuda para no olvidarse, no un cómputo oficial;
// el despacho los ajusta a cada caso.

export interface TareaCat { titulo: string; en: string; tipo_tarea: string; dias: number | null; habiles: boolean; prioridad: 'alta' | 'media' | 'baja' }
export interface EtapaCat { nombre: string; en: string; tareas: TareaCat[] }
export interface RutaCat {
  clave: string; nombre: string; en: string; descripcion: string; descripcion_en: string;
  tipo: string; palabras: string[]; al_abrir: TareaCat[]; etapas: EtapaCat[];
}

const T = (titulo: string, en: string, tipo_tarea = 'otro', dias: number | null = null, prioridad: TareaCat['prioridad'] = 'media', habiles = true): TareaCat =>
  ({ titulo, en, tipo_tarea, dias, habiles, prioridad });
const E = (nombre: string, en: string, ...tareas: TareaCat[]): EtapaCat => ({ nombre, en, tareas });

// Etapas que se repiten en muchas rutas.
const ESTUDIO = (...t: TareaCat[]) => E('Estudio y encargo', 'Assessment and engagement', ...t);
const ARCHIVO = E('Cierre y archivo', 'Closing and archiving',
  T('Devolver la documentación original al cliente', 'Return the original documents to the client', 'gestion', 10, 'baja'),
  T('Liquidar provisión de fondos y emitir factura final', 'Settle the retainer and issue the final invoice', 'pago', 10));
const HOJA_ENCARGO = T('Firmar la hoja de encargo y pedir provisión de fondos', 'Sign the engagement letter and request a retainer', 'gestion', 3, 'alta');
// Normas habituales de los despachos en la primera reunión y con los papeles (30/12/2026).
const TOMA_REQUISITOS = T('Hacer el Informe de Toma de Requisitos en la primera reunión', 'Write the requirements report at the first meeting', 'escrito', 2, 'alta');
const FIRMA_AMBAS_PARTES = T('Comprobar que la hoja de encargo está firmada por el despacho y por el cliente', 'Check the engagement letter is signed by both the firm and the client', 'gestion', 7);
const AUTORIZACIONES = T('Firmar las autorizaciones (bancos, administraciones…) a favor del despacho', 'Sign the authorisations (banks, public bodies…) in favour of the firm', 'gestion', 10);
const DIGITALIZAR = T('Escanear la documentación en papel y devolver los originales al cliente (salvo que haya que presentarlos)', 'Scan the paper documents and give the originals back to the client (unless they must be filed)', 'gestion', 3, 'baja');
const INFORMAR_SENTENCIA = T('Analizar la sentencia e informar al cliente', 'Review the judgment and report to the client', 'escrito', 3, 'alta');
const APELACION = (dias = 20) => E('Recurso de apelación', 'Appeal',
  T('Interponer recurso de apelación (si se decide recurrir)', 'File the appeal (if the client decides to appeal)', 'plazo_procesal', dias, 'alta'));

export const CATALOGO_RUTAS: RutaCat[] = [
  // ── Civil ──────────────────────────────────────────────────────────────────
  {
    clave: 'civil_ordinario', tipo: 'judicial',
    nombre: 'Juicio ordinario (civil)', en: 'Ordinary civil proceedings',
    descripcion: 'Reclamaciones civiles de más de 15.000 € o por materia (arts. 249 y ss. LEC).',
    descripcion_en: 'Civil claims over €15,000 or by subject matter (arts. 249 et seq. LEC).',
    palabras: ['ordinario', 'juicio ordinario'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Reunir la documentación y estudiar la viabilidad', 'Gather the documents and assess the case', 'gestion', 10)),
      E('Reclamación previa', 'Pre-action letter', T('Enviar burofax de reclamación previa', 'Send a pre-action letter by burofax', 'escrito', 5)),
      E('Demanda', 'Statement of claim', T('Redactar y presentar la demanda', 'Draft and file the statement of claim', 'escrito', 15, 'alta')),
      E('Admisión y emplazamiento', 'Admission and summons', T('Comprobar el decreto de admisión', 'Check the admission decree', 'diligencia', 10)),
      E('Contestación a la demanda', 'Defence', T('Estudiar la contestación de la otra parte', 'Review the other party’s defence', 'escrito', 5)),
      E('Audiencia previa', 'Pre-trial hearing', T('Preparar la audiencia previa y la proposición de prueba', 'Prepare the pre-trial hearing and the evidence proposal', 'vista_juicio', null, 'alta')),
      E('Prueba', 'Evidence', T('Citar a testigos y peritos', 'Summon witnesses and experts', 'gestion', 5)),
      E('Juicio', 'Trial', T('Preparar interrogatorios y conclusiones', 'Prepare examinations and closing arguments', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(20),
      E('Ejecución', 'Enforcement', T('Presentar la demanda ejecutiva', 'File the enforcement claim', 'escrito', 20)),
      ARCHIVO,
    ],
  },
  {
    clave: 'civil_verbal', tipo: 'judicial',
    nombre: 'Juicio verbal (civil)', en: 'Small claims / oral civil proceedings',
    descripcion: 'Reclamaciones civiles de hasta 15.000 € y materias del art. 250 LEC.',
    descripcion_en: 'Civil claims up to €15,000 and matters in art. 250 LEC.',
    palabras: ['verbal', 'juicio verbal'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Reunir la documentación y estudiar la viabilidad', 'Gather the documents and assess the case', 'gestion', 10)),
      E('Demanda', 'Statement of claim', T('Redactar y presentar la demanda', 'Draft and file the statement of claim', 'escrito', 15, 'alta')),
      E('Admisión y traslado', 'Admission and service', T('Comprobar el decreto de admisión', 'Check the admission decree', 'diligencia', 10)),
      E('Contestación', 'Defence', T('Estudiar la contestación y decidir si pedimos vista', 'Review the defence and decide whether to request a hearing', 'plazo_procesal', 3, 'alta')),
      E('Vista', 'Hearing', T('Preparar la vista', 'Prepare the hearing', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(20),
      E('Ejecución', 'Enforcement', T('Presentar la demanda ejecutiva', 'File the enforcement claim', 'escrito', 20)),
      ARCHIVO,
    ],
  },
  {
    clave: 'monitorio', tipo: 'monitorio',
    nombre: 'Proceso monitorio', en: 'Order for payment procedure',
    descripcion: 'Reclamación de deudas dinerarias documentadas (arts. 812 y ss. LEC).',
    descripcion_en: 'Claims for documented monetary debts (arts. 812 et seq. LEC).',
    palabras: ['monitorio'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Comprobar los documentos que acreditan la deuda', 'Check the documents that prove the debt', 'gestion', 5)),
      E('Requerimiento extrajudicial', 'Letter before action', T('Enviar burofax reclamando el pago', 'Send a burofax demanding payment', 'escrito', 5)),
      E('Petición de monitorio', 'Payment order application', T('Presentar la petición inicial de monitorio', 'File the payment order application', 'escrito', 10, 'alta')),
      E('Requerimiento de pago', 'Demand for payment', T('Vigilar los 20 días del requerimiento de pago', 'Watch the 20-day payment period', 'plazo_procesal', 20)),
      E('Oposición', 'Opposition', T('Impugnar la oposición o presentar demanda', 'Respond to the opposition or file the claim', 'plazo_procesal', 10, 'alta')),
      E('Ejecución', 'Enforcement', T('Pedir el despacho de ejecución', 'Apply for enforcement', 'escrito', 10)),
      ARCHIVO,
    ],
  },
  {
    clave: 'desahucio', tipo: 'judicial',
    nombre: 'Desahucio por falta de pago', en: 'Eviction for non-payment',
    descripcion: 'Recuperar la vivienda o el local y reclamar las rentas debidas (juicio verbal).',
    descripcion_en: 'Recover the property and claim the unpaid rent (oral proceedings).',
    palabras: ['desahucio', 'arrendamiento', 'alquiler', 'lanzamiento'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Pedir contrato de alquiler y recibos impagados', 'Request the lease and the unpaid receipts', 'gestion', 5)),
      E('Requerimiento de pago', 'Demand for payment', T('Enviar burofax requiriendo el pago', 'Send a burofax demanding payment', 'escrito', 3, 'alta')),
      E('Demanda de desahucio', 'Eviction claim', T('Presentar la demanda de desahucio', 'File the eviction claim', 'escrito', 10, 'alta')),
      E('Requerimiento al inquilino', 'Notice to the tenant', T('Vigilar los 10 días del requerimiento', 'Watch the 10-day notice period', 'plazo_procesal', 10)),
      E('Vista', 'Hearing', T('Preparar la vista', 'Prepare the hearing', 'vista_juicio', null, 'alta')),
      E('Sentencia o decreto', 'Judgment or decree', INFORMAR_SENTENCIA),
      E('Lanzamiento', 'Repossession', T('Acudir al lanzamiento con el cliente', 'Attend the repossession with the client', 'diligencia', null, 'alta')),
      E('Reclamación de rentas', 'Rent recovery', T('Pedir la ejecución por las rentas debidas', 'Apply for enforcement of the unpaid rent', 'escrito', 20)),
      ARCHIVO,
    ],
  },
  {
    clave: 'ejecucion', tipo: 'judicial',
    nombre: 'Ejecución de títulos', en: 'Enforcement of judgments',
    descripcion: 'Hacer cumplir una sentencia, un acuerdo homologado u otro título ejecutivo.',
    descripcion_en: 'Enforce a judgment, an approved settlement or another enforceable title.',
    palabras: ['ejecución', 'ejecucion', 'ejecutivo', 'embargo'],
    al_abrir: [],
    etapas: [
      E('Demanda ejecutiva', 'Enforcement claim', T('Presentar la demanda ejecutiva', 'File the enforcement claim', 'escrito', 10, 'alta')),
      E('Despacho de ejecución', 'Enforcement order', T('Comprobar el auto que despacha ejecución', 'Check the enforcement order', 'diligencia', 10)),
      E('Averiguación patrimonial', 'Asset search', T('Pedir la averiguación de bienes', 'Request an asset search', 'escrito', 5)),
      E('Embargo', 'Seizure', T('Comprobar los embargos trabados', 'Check the seizures in place', 'diligencia', 15)),
      E('Realización de bienes', 'Sale of assets', T('Seguir la subasta o la venta', 'Follow the auction or sale', 'gestion', 30)),
      E('Pago y liquidación', 'Payment and settlement', T('Pedir la tasación de costas y la liquidación de intereses', 'Request the costs assessment and interest calculation', 'escrito', 10)),
      ARCHIVO,
    ],
  },
  // ── Familia y personas ─────────────────────────────────────────────────────
  {
    clave: 'medidas_apoyo', tipo: 'judicial',
    nombre: 'Provisión de medidas de apoyo (jurisdicción voluntaria)', en: 'Support measures for persons with disabilities (non-contentious)',
    descripcion: 'Apoyos para una persona con discapacidad según la Ley 8/2021 (arts. 42 bis a y ss. LJV): curatela, guarda de hecho, defensor judicial.',
    descripcion_en: 'Support for a person with a disability under Law 8/2021 (arts. 42 bis a et seq. LJV): curatorship, de facto guardianship, court-appointed advocate.',
    palabras: ['medidas de apoyo', 'apoyo', 'curatela', 'curador', 'discapacidad', 'incapacitación', 'incapacitacion', 'guarda de hecho', 'defensor judicial'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Entrevista con la persona y su entorno: qué apoyos necesita y quién puede prestarlos', 'Meet the person and their family: what support they need and who can provide it', 'reunion', 5, 'alta'),
        TOMA_REQUISITOS, FIRMA_AMBAS_PARTES),
      E('Documentación', 'Documents', T('Pedir informe médico actualizado', 'Request an up-to-date medical report', 'gestion', 10),
        T('Pedir certificado de discapacidad, nacimiento y empadronamiento', 'Request disability, birth and residence certificates', 'gestion', 10),
        T('Pedir informe social (si lo hay)', 'Request a social services report (if any)', 'gestion', 15, 'baja'),
        AUTORIZACIONES, DIGITALIZAR),
      E('Solicitud de medidas de apoyo', 'Application for support measures', T('Redactar y presentar la solicitud', 'Draft and file the application', 'escrito', 10, 'alta')),
      E('Admisión y citación', 'Admission and summons', T('Avisar a la persona y a los familiares de la fecha de la comparecencia', 'Tell the person and the family the hearing date', 'llamada', 3)),
      E('Comparecencia y entrevista', 'Hearing and interview', T('Preparar a la persona y a los familiares para la comparecencia', 'Prepare the person and the family for the hearing', 'vista_juicio', null, 'alta')),
      E('Informes y dictamen médico', 'Reports and medical opinion', T('Revisar el informe del médico forense', 'Review the forensic medical report', 'escrito', 5)),
      E('Auto de medidas de apoyo', 'Support measures order', T('Revisar el auto y explicárselo a la familia', 'Review the order and explain it to the family', 'reunion', 5, 'alta'),
        T('Revisión de las medidas: prepararla antes de que pasen 3 años', 'Review of the measures: prepare it before 3 years have passed', 'plazo_procesal', 1035, 'media', false)),
      E('Aceptación del cargo', 'Acceptance of the role', T('Acompañar al curador a aceptar el cargo', 'Accompany the curator to accept the role', 'diligencia', 10)),
      E('Inventario', 'Inventory', T('Presentar el inventario del patrimonio', 'File the inventory of assets', 'plazo_procesal', 60, 'alta', false)),
      E('Rendición de cuentas', 'Annual accounts', T('Preparar el informe anual de la curatela', 'Prepare the annual curatorship report', 'escrito', 365, 'media', false)),
      E('Revisión de las medidas', 'Review of the measures', T('Presentar la solicitud de revisión', 'File the review application', 'escrito', 15, 'alta')),
      ARCHIVO,
    ],
  },
  {
    clave: 'medidas_apoyo_contencioso', tipo: 'judicial',
    nombre: 'Provisión de medidas de apoyo (juicio verbal contencioso)', en: 'Support measures for persons with disabilities (contentious)',
    descripcion: 'Cuando hay oposición o no se resuelve en jurisdicción voluntaria (arts. 756 y ss. LEC).',
    descripcion_en: 'When there is opposition or it cannot be resolved as non-contentious (arts. 756 et seq. LEC).',
    palabras: ['medidas de apoyo', 'curatela', 'discapacidad', 'oposición'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Entrevista con la persona y su entorno', 'Meet the person and their family', 'reunion', 5, 'alta'), TOMA_REQUISITOS, FIRMA_AMBAS_PARTES),
      E('Documentación', 'Documents', T('Pedir informe médico y certificados', 'Request the medical report and certificates', 'gestion', 10), AUTORIZACIONES, DIGITALIZAR),
      E('Demanda', 'Statement of claim', T('Redactar y presentar la demanda', 'Draft and file the statement of claim', 'escrito', 10, 'alta')),
      E('Admisión y emplazamiento', 'Admission and summons', T('Comprobar el decreto de admisión', 'Check the admission decree', 'diligencia', 10)),
      E('Contestación', 'Defence', T('Estudiar la contestación y la del Ministerio Fiscal', 'Review the defence and the public prosecutor’s response', 'escrito', 5)),
      E('Pruebas preceptivas', 'Mandatory evidence', T('Preparar la entrevista judicial, la audiencia de parientes y el dictamen pericial', 'Prepare the judicial interview, the hearing of relatives and the expert opinion', 'diligencia', null, 'alta')),
      E('Vista', 'Hearing', T('Preparar la vista', 'Prepare the hearing', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(20),
      E('Aceptación del cargo', 'Acceptance of the role', T('Acompañar al curador a aceptar el cargo', 'Accompany the curator to accept the role', 'diligencia', 10)),
      E('Revisión de las medidas', 'Review of the measures', T('Presentar la solicitud de revisión', 'File the review application', 'escrito', 15, 'alta')),
      ARCHIVO,
    ],
  },
  {
    clave: 'divorcio_mutuo_acuerdo', tipo: 'judicial',
    nombre: 'Divorcio de mutuo acuerdo', en: 'Uncontested divorce',
    descripcion: 'Divorcio pactado con convenio regulador (art. 777 LEC).',
    descripcion_en: 'Agreed divorce with a settlement agreement (art. 777 LEC).',
    palabras: ['divorcio', 'mutuo acuerdo', 'convenio regulador', 'separación'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Pedir certificado de matrimonio, nacimiento de los hijos y empadronamiento', 'Request marriage, children’s birth and residence certificates', 'gestion', 7)),
      E('Convenio regulador', 'Settlement agreement', T('Redactar el convenio regulador', 'Draft the settlement agreement', 'escrito', 10, 'alta')),
      E('Firma del convenio', 'Signing the agreement', T('Citar a los dos cónyuges para firmar', 'Arrange for both spouses to sign', 'reunion', 7)),
      E('Demanda de divorcio', 'Divorce petition', T('Presentar la demanda con el convenio', 'File the petition with the agreement', 'escrito', 5, 'alta')),
      E('Ratificación', 'Ratification', T('Avisar a los cónyuges de la fecha de ratificación', 'Tell the spouses the ratification date', 'llamada', 3)),
      E('Informe del Ministerio Fiscal', 'Public prosecutor’s report', T('Comprobar el informe del fiscal (si hay hijos menores)', 'Check the prosecutor’s report (if there are minor children)', 'diligencia', 15, 'baja')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      E('Inscripción en el Registro Civil', 'Civil Registry entry', T('Comprobar la inscripción del divorcio', 'Check the divorce is registered', 'gestion', 30, 'baja')),
      ARCHIVO,
    ],
  },
  {
    clave: 'divorcio_contencioso', tipo: 'judicial',
    nombre: 'Divorcio contencioso', en: 'Contested divorce',
    descripcion: 'Divorcio sin acuerdo, con o sin medidas provisionales (art. 770 LEC).',
    descripcion_en: 'Divorce without agreement, with or without interim measures (art. 770 LEC).',
    palabras: ['divorcio', 'contencioso', 'custodia', 'pensión de alimentos', 'guarda y custodia'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Reunir certificados, ingresos y gastos de la familia', 'Gather certificates, family income and expenses', 'gestion', 10)),
      E('Medidas provisionales', 'Interim measures', T('Solicitar medidas provisionales (si hacen falta)', 'Apply for interim measures (if needed)', 'escrito', 5, 'alta')),
      E('Demanda', 'Petition', T('Redactar y presentar la demanda de divorcio', 'Draft and file the divorce petition', 'escrito', 15, 'alta')),
      E('Contestación', 'Defence', T('Estudiar la contestación y la reconvención', 'Review the defence and any counterclaim', 'escrito', 5)),
      E('Vista', 'Hearing', T('Preparar la vista y la prueba', 'Prepare the hearing and the evidence', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(20),
      E('Ejecución de medidas', 'Enforcement of measures', T('Pedir la ejecución si no se cumplen las medidas', 'Apply for enforcement if the measures are not complied with', 'escrito', null)),
      ARCHIVO,
    ],
  },
  {
    clave: 'modificacion_medidas', tipo: 'judicial',
    nombre: 'Modificación de medidas', en: 'Variation of family measures',
    descripcion: 'Cambiar custodia, visitas o pensiones por un cambio de circunstancias (art. 775 LEC).',
    descripcion_en: 'Change custody, contact or maintenance after a change of circumstances (art. 775 LEC).',
    palabras: ['modificación de medidas', 'modificacion de medidas', 'pensión', 'custodia', 'visitas'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Reunir pruebas del cambio de circunstancias', 'Gather evidence of the change of circumstances', 'gestion', 10)),
      E('Demanda', 'Petition', T('Redactar y presentar la demanda', 'Draft and file the petition', 'escrito', 15, 'alta')),
      E('Contestación', 'Defence', T('Estudiar la contestación', 'Review the defence', 'escrito', 5)),
      E('Vista', 'Hearing', T('Preparar la vista', 'Prepare the hearing', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(20),
      ARCHIVO,
    ],
  },
  {
    clave: 'herencia', tipo: 'extrajudicial',
    nombre: 'Herencia (aceptación y reparto)', en: 'Inheritance (acceptance and distribution)',
    descripcion: 'Desde el fallecimiento hasta la escritura de herencia y los cambios de titularidad.',
    descripcion_en: 'From the death to the inheritance deed and the transfer of assets.',
    palabras: ['herencia', 'sucesión', 'sucesion', 'testamento', 'herederos', 'partición', 'particion'],
    al_abrir: [HOJA_ENCARGO, T('Comprobar la fecha del fallecimiento: el Impuesto de Sucesiones vence a los 6 meses', 'Check the date of death: inheritance tax is due within 6 months', 'plazo_procesal', 3, 'alta')],
    etapas: [
      ESTUDIO(T('Pedir certificado de defunción, de últimas voluntades y de seguros', 'Request the death, last wills and life insurance certificates', 'gestion', 15, 'alta')),
      E('Testamento o declaración de herederos', 'Will or declaration of heirs', T('Pedir copia del testamento o tramitar la declaración de herederos ante notario', 'Get a copy of the will or obtain a declaration of heirs before a notary', 'gestion', 20)),
      E('Inventario y valoración', 'Inventory and valuation', T('Hacer inventario de bienes y deudas con su valor', 'List assets and debts with their value', 'gestion', 20)),
      E('Impuestos', 'Taxes', T('Presentar el Impuesto de Sucesiones', 'File the inheritance tax return', 'plazo_procesal', 20, 'alta', false),
        T('Presentar la plusvalía municipal de los inmuebles', 'File the municipal capital gains tax on the properties', 'plazo_procesal', 20, 'alta', false)),
      E('Escritura de herencia', 'Inheritance deed', T('Firmar la escritura de aceptación y adjudicación', 'Sign the acceptance and distribution deed', 'reunion', 20)),
      E('Cambios de titularidad', 'Transfer of assets', T('Inscribir los inmuebles y cambiar cuentas y vehículos', 'Register the properties and transfer accounts and vehicles', 'gestion', 30)),
      ARCHIVO,
    ],
  },
  // ── Laboral ────────────────────────────────────────────────────────────────
  {
    clave: 'despido', tipo: 'laboral',
    nombre: 'Despido', en: 'Unfair dismissal',
    descripcion: 'Impugnar un despido. Caduca a los 20 días hábiles desde el despido (art. 103 LRJS).',
    descripcion_en: 'Challenge a dismissal. Time-barred 20 working days after the dismissal (art. 103 LRJS).',
    palabras: ['despido', 'carta de despido', 'improcedente', 'nulo'],
    al_abrir: [T('Comprobar la fecha del despido: caduca a los 20 días hábiles', 'Check the dismissal date: it is time-barred after 20 working days', 'plazo_procesal', 1, 'alta'), HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Pedir carta de despido, contrato, nóminas y vida laboral', 'Request the dismissal letter, contract, payslips and employment record', 'gestion', 2, 'alta')),
      E('Papeleta de conciliación', 'Conciliation request', T('Presentar la papeleta de conciliación', 'File the conciliation request', 'plazo_procesal', 5, 'alta')),
      E('Acto de conciliación', 'Conciliation hearing', T('Preparar el acto de conciliación con el cliente', 'Prepare the conciliation hearing with the client', 'vista_juicio', null, 'alta')),
      E('Demanda', 'Claim', T('Presentar la demanda en el plazo que queda', 'File the claim within the time left', 'plazo_procesal', 5, 'alta')),
      E('Conciliación judicial y juicio', 'Court conciliation and trial', T('Preparar el juicio y citar testigos', 'Prepare the trial and summon witnesses', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      E('Recurso de suplicación', 'Appeal (suplicación)', T('Anunciar el recurso de suplicación (si se decide recurrir)', 'Give notice of appeal (if the client decides to appeal)', 'plazo_procesal', 5, 'alta')),
      E('Ejecución', 'Enforcement', T('Pedir la ejecución de la sentencia', 'Apply for enforcement of the judgment', 'escrito', 20)),
      ARCHIVO,
    ],
  },
  {
    clave: 'reclamacion_cantidad_laboral', tipo: 'laboral',
    nombre: 'Reclamación de cantidad (laboral)', en: 'Wage claim',
    descripcion: 'Salarios, horas extra o indemnizaciones no pagadas. Prescribe al año (art. 59 ET).',
    descripcion_en: 'Unpaid wages, overtime or compensation. Time-barred after one year (art. 59 ET).',
    palabras: ['reclamación de cantidad', 'salarios', 'nóminas', 'horas extra', 'finiquito'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Calcular lo que se debe con nóminas y convenio', 'Calculate what is owed using payslips and the collective agreement', 'gestion', 7)),
      E('Papeleta de conciliación', 'Conciliation request', T('Presentar la papeleta de conciliación', 'File the conciliation request', 'escrito', 5, 'alta')),
      E('Acto de conciliación', 'Conciliation hearing', T('Preparar el acto de conciliación', 'Prepare the conciliation hearing', 'vista_juicio', null)),
      E('Demanda', 'Claim', T('Presentar la demanda', 'File the claim', 'escrito', 10, 'alta')),
      E('Juicio', 'Trial', T('Preparar el juicio', 'Prepare the trial', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      E('Ejecución', 'Enforcement', T('Pedir la ejecución (o reclamar al FOGASA)', 'Apply for enforcement (or claim from FOGASA)', 'escrito', 20)),
      ARCHIVO,
    ],
  },
  // ── Penal ──────────────────────────────────────────────────────────────────
  {
    clave: 'penal_abreviado', tipo: 'penal',
    nombre: 'Procedimiento abreviado (penal)', en: 'Summary criminal proceedings',
    descripcion: 'Delitos con pena de hasta 9 años de prisión (arts. 757 y ss. LECrim).',
    descripcion_en: 'Offences punishable by up to 9 years in prison (arts. 757 et seq. LECrim).',
    palabras: ['abreviado', 'penal', 'diligencias previas', 'delito'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Estudiar el atestado o la denuncia con el cliente', 'Review the police report or complaint with the client', 'reunion', 3, 'alta')),
      E('Diligencias previas', 'Preliminary investigation', T('Personarse y pedir copia de lo actuado', 'Enter an appearance and request a copy of the file', 'escrito', 5, 'alta')),
      E('Declaraciones', 'Statements', T('Preparar al cliente para declarar', 'Prepare the client to give a statement', 'reunion', null, 'alta')),
      E('Auto de procedimiento abreviado', 'Order to proceed', T('Valorar recurrir el auto', 'Consider appealing the order', 'plazo_procesal', 5)),
      E('Escrito de acusación o defensa', 'Indictment or defence brief', T('Presentar el escrito de acusación o de defensa', 'File the indictment or the defence brief', 'plazo_procesal', 10, 'alta')),
      E('Apertura de juicio oral', 'Opening of trial', T('Comprobar el auto y el órgano de enjuiciamiento', 'Check the order and the trial court', 'diligencia', 5)),
      E('Juicio oral', 'Trial', T('Preparar el juicio y la conformidad (si procede)', 'Prepare the trial and any plea agreement', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      APELACION(10),
      E('Ejecutoria', 'Execution of sentence', T('Seguir la ejecutoria: suspensión, pago de multa o responsabilidad civil', 'Follow the execution: suspension, fine or civil liability', 'gestion', 30)),
      ARCHIVO,
    ],
  },
  {
    clave: 'delito_leve', tipo: 'penal',
    nombre: 'Juicio por delito leve', en: 'Minor offence trial',
    descripcion: 'Hurtos, lesiones o amenazas leves (arts. 962 y ss. LECrim).',
    descripcion_en: 'Minor theft, injuries or threats (arts. 962 et seq. LECrim).',
    palabras: ['delito leve', 'leve', 'faltas'],
    al_abrir: [],
    etapas: [
      ESTUDIO(T('Reunir partes médicos, fotos y testigos', 'Gather medical reports, photos and witnesses', 'gestion', 5)),
      E('Denuncia', 'Complaint', T('Presentar o revisar la denuncia', 'File or review the complaint', 'escrito', 3)),
      E('Citación a juicio', 'Summons to trial', T('Avisar al cliente y a los testigos de la fecha', 'Tell the client and witnesses the date', 'llamada', 2)),
      E('Juicio', 'Trial', T('Preparar el juicio', 'Prepare the trial', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      E('Recurso de apelación', 'Appeal', T('Interponer recurso de apelación (si se decide recurrir)', 'File the appeal (if the client decides to appeal)', 'plazo_procesal', 5, 'alta')),
      ARCHIVO,
    ],
  },
  // ── Administrativo ─────────────────────────────────────────────────────────
  {
    clave: 'contencioso_abreviado', tipo: 'contencioso',
    nombre: 'Contencioso-administrativo (procedimiento abreviado)', en: 'Judicial review (summary procedure)',
    descripcion: 'Recurso contra la Administración: sanciones, extranjería, personal, cuantía de hasta 30.000 € (art. 78 LJCA).',
    descripcion_en: 'Appeal against the Administration: fines, immigration, staff, up to €30,000 (art. 78 LJCA).',
    palabras: ['contencioso', 'abreviado', 'sanción', 'multa', 'administración'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Comprobar la fecha de notificación de la resolución', 'Check when the decision was notified', 'gestion', 2, 'alta')),
      E('Vía administrativa', 'Administrative appeal', T('Presentar el recurso de reposición o de alzada', 'File the administrative appeal', 'plazo_procesal', 20, 'alta')),
      E('Demanda', 'Claim', T('Presentar la demanda (2 meses desde la resolución)', 'File the claim (2 months from the decision)', 'plazo_procesal', 50, 'alta')),
      E('Vista', 'Hearing', T('Preparar la vista', 'Prepare the hearing', 'vista_juicio', null, 'alta')),
      E('Sentencia', 'Judgment', INFORMAR_SENTENCIA),
      E('Recurso', 'Appeal', T('Valorar el recurso de apelación', 'Consider an appeal', 'plazo_procesal', 15)),
      E('Ejecución', 'Enforcement', T('Pedir la ejecución de la sentencia', 'Apply for enforcement of the judgment', 'escrito', 30)),
      ARCHIVO,
    ],
  },
  {
    clave: 'extranjeria', tipo: 'otro',
    nombre: 'Extranjería (autorización de residencia)', en: 'Immigration (residence permit)',
    descripcion: 'Arraigo, reagrupación familiar, renovaciones y nacionalidad.',
    descripcion_en: 'Settlement, family reunification, renewals and nationality.',
    palabras: ['extranjería', 'extranjeria', 'arraigo', 'residencia', 'nacionalidad', 'reagrupación', 'nie', 'tie'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Comprobar requisitos y la vía adecuada', 'Check the requirements and the right route', 'reunion', 5)),
      E('Documentación', 'Documents', T('Pedir pasaporte, antecedentes penales, empadronamiento y medios económicos', 'Request passport, criminal record, residence and proof of means', 'gestion', 20)),
      E('Presentación de la solicitud', 'Application filed', T('Presentar la solicitud', 'File the application', 'escrito', 5, 'alta')),
      E('Requerimiento de documentación', 'Request for documents', T('Contestar al requerimiento', 'Answer the request', 'plazo_procesal', 10, 'alta')),
      E('Resolución', 'Decision', T('Revisar la resolución e informar al cliente', 'Review the decision and report to the client', 'escrito', 3, 'alta')),
      E('Recurso', 'Appeal', T('Presentar recurso de reposición o contencioso', 'File an administrative or judicial appeal', 'plazo_procesal', 20, 'alta')),
      E('Huellas y TIE', 'Fingerprints and residence card', T('Pedir cita para la toma de huellas', 'Book the fingerprint appointment', 'gestion', 30, 'alta', false)),
      ARCHIVO,
    ],
  },
  // ── Extrajudicial ──────────────────────────────────────────────────────────
  {
    clave: 'reclamacion_extrajudicial', tipo: 'extrajudicial',
    nombre: 'Reclamación extrajudicial', en: 'Out-of-court claim',
    descripcion: 'Reclamar sin ir a juicio: requerimiento, negociación y acuerdo.',
    descripcion_en: 'Claim without going to court: demand letter, negotiation and settlement.',
    palabras: ['extrajudicial', 'reclamación', 'burofax', 'negociación', 'acuerdo'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Reunir la documentación', 'Gather the documents', 'gestion', 5)),
      E('Requerimiento', 'Demand letter', T('Enviar burofax de requerimiento', 'Send the demand letter by burofax', 'escrito', 5, 'alta')),
      E('Negociación', 'Negotiation', T('Llamar a la otra parte si no contesta', 'Call the other party if they do not answer', 'llamada', 15)),
      E('Acuerdo', 'Settlement', T('Redactar el acuerdo transaccional', 'Draft the settlement agreement', 'escrito', 5, 'alta')),
      E('Cumplimiento', 'Compliance', T('Comprobar que se paga o se cumple lo acordado', 'Check the settlement is paid or complied with', 'gestion', 30)),
      ARCHIVO,
    ],
  },
  {
    clave: 'accidente_trafico', tipo: 'extrajudicial',
    nombre: 'Accidente de tráfico (reclamación a la aseguradora)', en: 'Traffic accident (insurance claim)',
    descripcion: 'Reclamación previa a la aseguradora, oferta o respuesta motivada en 3 meses y, si no hay acuerdo, demanda.',
    descripcion_en: 'Prior claim to the insurer, offer or reasoned reply within 3 months and, failing agreement, a claim in court.',
    palabras: ['tráfico', 'trafico', 'accidente', 'aseguradora', 'lesiones', 'siniestro'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Pedir atestado, parte amistoso e informes médicos', 'Request the police report, accident report and medical reports', 'gestion', 7, 'alta')),
      E('Tratamiento y sanidad', 'Treatment and recovery', T('Seguir el tratamiento hasta el alta médica', 'Follow the treatment until medical discharge', 'gestion', 30, 'baja')),
      E('Reclamación a la aseguradora', 'Claim to the insurer', T('Presentar la reclamación previa a la aseguradora', 'File the prior claim with the insurer', 'escrito', 10, 'alta')),
      E('Oferta o respuesta motivada', 'Offer or reasoned reply', T('Vigilar los 3 meses para la oferta motivada', 'Watch the 3 months for the reasoned offer', 'plazo_procesal', 90, 'media', false)),
      E('Valoración del daño', 'Damage assessment', T('Encargar informe pericial médico', 'Commission a medical expert report', 'gestion', 15)),
      E('Negociación', 'Negotiation', T('Negociar la indemnización con la aseguradora', 'Negotiate the compensation with the insurer', 'llamada', 15)),
      E('Demanda', 'Claim in court', T('Presentar la demanda si no hay acuerdo', 'File the claim if there is no agreement', 'escrito', 15, 'alta')),
      ARCHIVO,
    ],
  },
  {
    clave: 'segunda_oportunidad', tipo: 'judicial',
    nombre: 'Ley de Segunda Oportunidad', en: 'Personal insolvency (fresh start)',
    descripcion: 'Concurso de persona física y exoneración del pasivo insatisfecho (TRLC).',
    descripcion_en: 'Personal insolvency and discharge of remaining debt (TRLC).',
    palabras: ['segunda oportunidad', 'concurso', 'exoneración', 'deudas', 'insolvencia'],
    al_abrir: [HOJA_ENCARGO],
    etapas: [
      ESTUDIO(T('Comprobar requisitos de buena fe y lista de deudas', 'Check the good-faith requirements and the list of debts', 'reunion', 5)),
      E('Documentación', 'Documents', T('Pedir certificados de deudas, bienes, renta y vida laboral', 'Request debt, asset, income and employment certificates', 'gestion', 20)),
      E('Solicitud de concurso', 'Insolvency petition', T('Presentar la solicitud de concurso', 'File the insolvency petition', 'escrito', 10, 'alta')),
      E('Declaración de concurso', 'Insolvency declared', T('Revisar el auto y avisar a los acreedores si procede', 'Review the order and notify creditors if required', 'diligencia', 5)),
      E('Exoneración o plan de pagos', 'Discharge or payment plan', T('Pedir la exoneración del pasivo insatisfecho', 'Apply for the discharge of remaining debt', 'escrito', 10, 'alta')),
      E('Seguimiento del plan', 'Payment plan follow-up', T('Revisar que se cumple el plan de pagos', 'Check the payment plan is being followed', 'gestion', 180, 'baja', false)),
      ARCHIVO,
    ],
  },
];

/** Español → inglés de todos los textos del catálogo (nombres, etapas, tareas). */
export const TRADUCCION_CATALOGO: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const r of CATALOGO_RUTAS) {
    m.set(r.nombre, r.en); m.set(r.descripcion, r.descripcion_en);
    for (const t of r.al_abrir) m.set(t.titulo, t.en);
    for (const e of r.etapas) { m.set(e.nombre, e.en); for (const t of e.tareas) m.set(t.titulo, t.en); }
  }
  return m;
})();
