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
