// Importar clientes y expedientes desde Excel o CSV (04/12/2026): lib/hojaCalculo,
// ClientCsvImport, ExpedienteList.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  'Carga masiva desde Excel o CSV (Paso 1 de 3)': 'Bulk upload from Excel or CSV (Step 1 of 3)',
  'Selecciona o arrastra aquí tu Excel o CSV': 'Select or drag your Excel or CSV file here',
  'Columna en tu archivo': 'Column in your file',
  'Indica qué columna de tu archivo corresponde a cada campo del sistema. Los campos obligatorios deben estar asignados para poder continuar. Hemos detectado automáticamente las columnas que mejor coinciden.':
    'Indicate which column of your file matches each system field. Required fields must be assigned to continue. We have automatically detected the columns that match best.',
  'No se pudo leer el archivo. Comprueba que es un Excel o un CSV.': 'The file could not be read. Check that it is an Excel or CSV file.',
  'El archivo no tiene filas para importar (la primera fila deben ser los títulos de las columnas).':
    'The file has no rows to import (the first row must contain the column titles).',
});

// Archivos repetidos al subir adjuntos (AvisoRepetidos)
registrarEn({
  'Archivos repetidos': 'Duplicate files',
  '1 de los archivos ya está en {donde} o se repite en lo que has elegido.': '1 of the files is already in {donde} or is repeated in your selection.',
  '{n} de los {total} archivos ya están en {donde} o se repiten en lo que has elegido.': '{n} of the {total} files are already in {donde} or are repeated in your selection.',
  'Ya está subido (mismo nombre y tamaño)': 'Already uploaded (same name and size)',
  'Ya hay otro con este nombre (contenido distinto)': 'There is another one with this name (different content)',
  'Lo has elegido dos veces': 'You chose it twice',
  'Omitir': 'Skip', 'Subir igualmente': 'Upload anyway', 'Omitir todos': 'Skip all', 'Subir todos': 'Upload all',
  'Subir 1 archivo': 'Upload 1 file', 'Subir {n} archivos': 'Upload {n} files', 'No subir nada': 'Upload nothing',
  'este expediente': 'this case', 'este cliente': 'this client',
});

// Adjuntos más rápidos (FilesTabPanel / AdjuntosModal)
registrarEn({
  'No se pudo subir «{name}».': 'Could not upload “{name}”.',
  'No se pudieron subir: {lista}': 'Could not upload: {lista}',
  'No se pudo borrar el archivo.': 'Could not delete the file.',
  'No se pudo guardar el cambio del archivo.': 'Could not save the change to the file.',
});

// Borrar con confirmación y progreso al subir varios (FilesTabPanel, PanelSubida)
registrarEn({
  'este documento': 'this document',
  '¿Eliminar el documento?': 'Delete the document?',
  'Se eliminará «{nombre}» de Dominica (y de Drive o Dropbox si está allí). No se puede deshacer.':
    '“{nombre}” will be deleted from Dominica (and from Drive or Dropbox if it is there). This cannot be undone.',
  'Subiendo archivos… {n} de {total} listos': 'Uploading files… {n} of {total} done',
  '{ok} subidos, {mal} con error': '{ok} uploaded, {mal} with errors',
  '1 archivo subido': '1 file uploaded', '{n} archivos subidos': '{n} files uploaded',
  'Ver archivos': 'Show files', 'Ocultar archivos': 'Hide files',
});
