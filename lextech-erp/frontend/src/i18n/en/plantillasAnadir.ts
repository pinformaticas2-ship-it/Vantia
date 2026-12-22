// Plantillas con {{llaves}} y añadir plantillas propias (03/12/2026):
// RellenarPlantilla, FormatoCampo (listas), AnadirPlantilla, PlantillasNubeConfig.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  // Rellenar
  'Opciones del escrito': 'Document options',
  '{n} no salen con las opciones elegidas': '{n} not used with the chosen options',
  'Elige primero las «Opciones del escrito»: según lo que elijas salen unas partes u otras y se piden unos datos u otros. Lo que no elijas se queda en el documento tal cual, con sus {{marcas}}, para decidirlo en Word.':
    'Choose the “Document options” first: depending on what you pick, different parts of the document appear and different details are asked for. Anything not chosen stays in the document as it is, with its {{marks}}, so you can decide it in Word.',
  'Añadir fila…': 'Add row…', 'Quitar fila': 'Remove row',
  // Elegir plantilla (SelectorPlantillas) y Ajustes → Plantillas
  'Todavía no hay plantillas: añade la primera con «Añadir plantilla».': 'There are no templates yet: add the first one with “Add template”.',
  'Elige una plantilla: se rellena con los datos de este expediente': 'Choose a template: it is filled in with this case’s details',
  'Elige una plantilla: se rellena con los datos de este cliente': 'Choose a template: it is filled in with this client’s details',
  'Elige una plantilla': 'Choose a template',
  'Propias del despacho': 'The firm’s own',
  'Elige una plantilla a la izquierda para verla': 'Choose a template on the left to see it',
  'Se adjunta el Word tal cual, con sus variables, para completarlo a mano': 'The Word file is attached as it is, with its fields, to complete by hand',
  'Adjuntar sin rellenar': 'Attach without filling in',
  'Rellenar con los datos': 'Fill in with the details',
  'Quitar plantilla': 'Remove template',
  'También puedes arrastrar archivos de Word encima de la lista. Se guardan en «Propias del despacho»: solo las ve este despacho.':
    'You can also drop Word files onto the list. They are saved in “The firm’s own”: only this firm sees them.',
  'Se usan las plantillas integradas de Dominica y las propias del despacho. Si conectáis una carpeta de vuestra nube, se usarán las de esa carpeta en lugar de las integradas.':
    'Dominica’s built-in templates and the firm’s own are used. If you connect a folder in your cloud, its templates are used instead of the built-in ones.',
  'Se usan las plantillas que añada el despacho. También podéis conectar una carpeta de vuestra nube y usar las de esa carpeta.':
    'The templates the firm adds are used. You can also connect a folder in your cloud and use the ones in it.',
  'Se usarán solo las plantillas propias del despacho. La carpeta y sus archivos no se borran.':
    'Only the firm’s own templates will be used. The folder and its files are not deleted.',
  'Carpeta desconectada': 'Folder disconnected',
  'Las mismas que salen al elegir una plantilla. «Añadir plantilla» guarda vuestros Word en «Propias del despacho» (solo las ve este despacho) y con «Variables» eliges con qué se rellena cada dato.':
    'The same ones shown when choosing a template. “Add template” saves your Word files in “The firm’s own” (only this firm sees them), and with “Variables” you choose what fills each field.',
  'Para esta actuación: se rellena con los datos del expediente': 'For this proceeding: it is filled in with the case’s details',
  'Para esta actuación': 'For this proceeding',
  // Editor de variables de una plantilla
  'se elige al generar': 'chosen when generating',
  'se escribe al generar y se recuerda en el expediente': 'typed when generating and remembered in the case',
  '«{etiqueta}» se pedirá en cada expediente, en «Datos para documentos»': '“{etiqueta}” will be asked for in each case, in “Data for documents”',
  'Pedirla en cada expediente (Datos para documentos)': 'Ask for it in each case (Data for documents)',
  'decide qué partes salen': 'decides which parts appear',
  'lista: una fila por elemento': 'list: one row per item',
  // Rellenar con IA
  'Rellenar con IA': 'Fill in with AI', 'Leyendo el expediente…': 'Reading the case…',
  'Busca en el expediente (datos, actuaciones, notas y documentos) lo que falta y lo rellena para que lo revises':
    'Looks in the case (details, proceedings, notes and documents) for what is missing and fills it in for you to review',
  'La IA ha rellenado 1 dato con lo que consta en el expediente. Revísalo antes de generar.':
    'The AI filled in 1 detail from what is in the case. Review it before generating.',
  'La IA ha rellenado {n} datos con lo que consta en el expediente. Revísalos antes de generar.':
    'The AI filled in {n} details from what is in the case. Review them before generating.',
  'La IA no ha encontrado más datos en el expediente (notas, actuaciones y documentos).':
    'The AI found no more details in the case (notes, proceedings and documents).',
  'No se pudo rellenar con la IA.': 'Could not fill in with the AI.',
  'Sacado del expediente por la IA: revísalo': 'Taken from the case by the AI: review it',
  'IA · revisar': 'AI · review',
  // Servidor (IA)
  'La IA rellena a partir de un expediente: abre la plantilla desde el expediente.': 'The AI fills in from a case: open the template from the case.',
  'La IA no ha devuelto una respuesta válida. Vuelve a intentarlo.': 'The AI did not return a valid answer. Try again.',
  // Añadir plantillas
  'No se pudo añadir la plantilla.': 'The template could not be added.',
  'Plantilla «{nombre}» añadida.': 'Template “{nombre}” added.',
  '{n} plantillas añadidas.': '{n} templates added.',
  'Añade un Word tuyo como plantilla del despacho': 'Add your own Word file as a firm template',
  'Añadir plantilla': 'Add template',
  'Plantillas añadidas por el despacho': 'Templates added by the firm',
  'Las que se añadieron antes de conectar la carpeta. Lo que añadas ahora irá a tu carpeta en la nube.':
    'The ones added before connecting the folder. Anything you add now goes to your cloud folder.',
  'Tus propios Word. Salen en «Usar plantilla» de cualquier expediente, solo en este despacho. Pueden llevar «Campos» o {{Campos}} para rellenarse solos.':
    'Your own Word files. They appear in “Use template” on any case, only in this firm. They can contain «Fields» or {{Fields}} to fill in automatically.',
  'Añadiendo…': 'Adding…', 'O arrastra aquí los Word (.docx o .doc)': 'Or drop the Word files here (.docx or .doc)',
  '¿Quitar la plantilla «{nombre}»? Los documentos ya generados con ella no cambian.': 'Remove the template “{nombre}”? Documents already generated with it don’t change.',
  'No se pudo quitar la plantilla.': 'The template could not be removed.',
  'Con «Variables» eliges con qué se rellena cada dato de una plantilla. Las vuestras se añaden arriba, en «Plantillas añadidas por el despacho».':
    'With “Variables” you choose what fills each field of a template. Your own templates are added above, in “Templates added by the firm”.',
  // Servidor
  'Solo se pueden añadir documentos de Word (.docx o .doc).': 'Only Word documents (.docx or .doc) can be added.',
  'Elige al menos un documento de Word.': 'Choose at least one Word document.',
  'El archivo está vacío o pasa de 25 MB.': 'The file is empty or larger than 25 MB.',
  'Solo quien la añadió o un administrador puede quitarla.': 'Only the person who added it or an administrator can remove it.',
});
