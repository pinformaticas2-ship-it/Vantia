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
