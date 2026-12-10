// Base de datos del despacho (03/12/2026): pages/BaseDatos.tsx y lib/baseDatos.ts.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  'Base de datos': 'Database', 'Bases de datos': 'Databases',
  'Fichas del despacho que no dependen de ningún expediente. Salen al crear un expediente.': 'Firm records that don’t belong to any case. They show up when creating a case.',
  'Fichas del despacho en árbol: trabajadores, contrarios, abogados, juzgados, notarías…': 'Firm records as a tree: staff, opposing parties, lawyers, courts, notaries…',
  'Buscar ficha': 'Search records', 'Ficheros': 'Files', 'Papelera de reciclaje': 'Recycle bin',
  // Tipos
  'Trabajador': 'Staff member', 'Trabajadores': 'Staff', 'Contacto': 'Contact', 'Contactos': 'Contacts', 'Proveedor': 'Supplier', 'Proveedores': 'Suppliers',
  'Financiador': 'Funder', 'Financiadores': 'Funders', 'Persona de contacto': 'Contact person', 'Personas de contacto': 'Contact people',
  'Contrario': 'Opposing party', 'Contrarios': 'Opposing parties', 'Juzgado': 'Court', 'Juzgados': 'Courts', 'Poder': 'Power of attorney', 'Poderes': 'Powers of attorney',
  'Coligante': 'Co-litigant', 'Coligantes': 'Co-litigants', 'Colaborador': 'Collaborator', 'Colaboradores': 'Collaborators',
  'Organismo': 'Public body', 'Organismos': 'Public bodies', 'Notaría': 'Notary’s office', 'Notarías': 'Notary’s offices', 'Cliente': 'Client',
  // Campos
  'Nombre o razón social': 'Name or company name', 'Juzgado u órgano': 'Court or body', 'Poderdante': 'Grantor', 'Nombre del organismo': 'Body name',
  'Nombre de la notaría': 'Notary’s office name', 'Teléfono 2': 'Phone 2', 'Código postal': 'Postcode', 'Población': 'Town',
  'Despacho / empresa': 'Firm / company', 'Cuenta de consignaciones': 'Court deposit account',
  'Código de representación': 'Representation code', 'Departamento': 'Department',
  'Actividad': 'Activity', 'IBAN': 'IBAN', 'Tipo de financiación': 'Type of funding', 'De quién es contacto': 'Whose contact', 'Partido judicial': 'Judicial district',
  'Jurisdicción': 'Jurisdiction', 'Código del órgano (DIR3)': 'Body code (DIR3)', 'Tipo de poder': 'Type of power', 'Apoderados': 'Attorneys-in-fact',
  'Notario': 'Notary', 'Nº de protocolo': 'Protocol number', 'Relación con el cliente': 'Relationship with the client', 'Profesión': 'Profession',
  'Tipo de organismo': 'Type of body', 'Notario titular': 'Notary in charge', 'Datos de contacto': 'Contact details',
  // Lista y ficha
  'Importar Excel': 'Import Excel', 'Nueva ficha': 'New record', '{n} ficha': '{n} record', '{n} fichas': '{n} records',
  'Buscar por nombre, NIF, teléfono, correo…': 'Search by name, tax ID, phone, email…', 'Todavía no hay fichas': 'No records yet',
  'Añádelas a mano con «Nueva ficha» o de golpe desde un Excel (también el de expedientes de MN Program).': 'Add them by hand with “New record” or all at once from an Excel file (the MN Program cases file works too).',
  'Ver más ({n} de {total})': 'Show more ({n} of {total})', 'Nueva ficha: {tipo}': 'New record: {tipo}',
  'El nombre es obligatorio': 'The name is required', 'Ficha guardada.': 'Record saved.', 'Ficha creada.': 'Record created.',
  '¿Mandar a la papelera?': 'Move to the recycle bin?', 'Podrás recuperarla desde «Papelera de reciclaje». Los expedientes que ya la usan no cambian.': 'You can restore it from “Recycle bin”. Cases already using it don’t change.',
  'A la papelera': 'To the recycle bin', 'Ficha en la papelera.': 'Record moved to the recycle bin.',
  // Importar
  'Importar desde Excel': 'Import from Excel', 'Si ya existe:': 'If it already exists:', 'no tocarla': 'leave it', 'completar lo que le falte': 'fill in what’s missing',
  'Importar {n} ficha': 'Import {n} record', 'Importar {n} fichas': 'Import {n} records', '{n} ficha nueva': '{n} new record', '{n} fichas nuevas': '{n} new records',
  'Ya existían: {c} completadas, {o} sin tocar.': 'Already existed: {c} completed, {o} left as they were.',
  '{n} fila no se pudo importar.': '{n} row could not be imported.', '{n} filas no se pudieron importar.': '{n} rows could not be imported.',
  'Elige o arrastra un Excel o CSV': 'Choose or drop an Excel or CSV file',
  'Una fila por ficha y una cabecera con los nombres de las columnas. También vale el Excel de expedientes de MN Program: se sacan de él los contrarios, abogados, procuradores y juzgados.':
    'One row per record and a header row with the column names. The MN Program cases Excel works too: opposing parties, lawyers, court agents and courts are taken from it.',
  '{n} fila': '{n} row', '{n} filas': '{n} rows', 'Cambiar archivo': 'Change file', 'Una ficha por fila': 'One record per row', 'Excel de expedientes (MN)': 'Cases Excel (MN)',
  'Revisa a qué dato va cada columna (ya están emparejadas por su nombre). Las que no quieras, déjalas en «No importar».': 'Check where each column goes (they’re already matched by name). Leave the ones you don’t want as “Don’t import”.',
  'Elige qué columna es el nombre.': 'Choose which column is the name.', 'Columna del Excel': 'Excel column', 'Ejemplo': 'Example', 'Se guarda en': 'Saved as', 'No importar': 'Don’t import',
  'De cada columna se crea una ficha por cada nombre distinto (sin repetir). Elige en qué carpeta va cada columna. Los clientes se importan aparte, desde Clientes.':
    'Each column creates one record per distinct name (no repeats). Choose which folder each column goes to. Clients are imported separately, from Clients.',
  '{n} distinto': '{n} distinct', '{n} distintos': '{n} distinct', 'Se crearán (si no existen ya):': 'Will be created (if they don’t exist yet):',
  'El archivo no tiene datos.': 'The file has no data.', 'No se pudo leer el archivo.': 'The file could not be read.',
  // Buscar, clientes, papelera
  'En todas las carpetas a la vez: clientes, contrarios, abogados, juzgados…': 'In every folder at once: clients, opposing parties, lawyers, courts…',
  'Nombre, NIF, teléfono o correo…': 'Name, tax ID, phone or email…', 'Importar clientes': 'Import clients', 'Nuevo cliente': 'New client',
  'Las fichas que se mandan a la papelera. Puedes recuperarlas o borrarlas del todo.': 'Records moved to the recycle bin. You can restore them or delete them for good.',
  'La papelera está vacía.': 'The recycle bin is empty.', 'Borrar del todo': 'Delete for good', 'Ficha recuperada.': 'Record restored.',
  '¿Borrar del todo?': 'Delete for good?', '«{nombre}» se borrará para siempre. No se puede deshacer.': '“{nombre}” will be deleted forever. This can’t be undone.',
  // Servidor
  'Tipo de ficha no válido.': 'Invalid record type.', 'No hay filas que importar.': 'There are no rows to import.',
  'Solo se puede borrar del todo lo que está en la papelera.': 'Only records in the recycle bin can be deleted for good.',
  'No se pudo completar': 'Could not be completed',
  // Listas de procuradores, abogados y partes contrarias
  'Enviado a la papelera de Base de datos': 'Moved to the Database recycle bin',
  'No se pudo eliminar': 'Could not delete',
  'Nombre, NIF, correo o teléfono…': 'Name, tax ID, email or phone…',
  'Nombre, colegio, nº, correo, teléfono…': 'Name, bar, no., email, phone…',
  'Quitar filtros': 'Clear filters',
  'del directorio. Irá a la papelera de reciclaje de Base de datos, desde donde se puede recuperar.': 'from the directory. It will go to the Database recycle bin, where it can be restored.',
});
