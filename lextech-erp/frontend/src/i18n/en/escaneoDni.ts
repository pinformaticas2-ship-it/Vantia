// Animación de escaneo del DNI (07/12/2026): EscaneoDni y el botón de ClientForm.
import { registrarEn } from '../../lib/i18n';

registrarEn({
  'Leyendo el anverso': 'Reading the front',
  'Leyendo el reverso': 'Reading the back',
  'Escaneando DNI…': 'Scanning ID…',
  'Localizando el documento…': 'Finding the document…',
  'Leyendo nombre y apellidos…': 'Reading the full name…',
  'Leyendo el número del DNI…': 'Reading the ID number…',
  'Comprobando fechas…': 'Checking the dates…',
  'Leyendo el domicilio…': 'Reading the address…',
  'Leyendo la zona de lectura mecánica…': 'Reading the machine-readable zone…',
  'Comprobando los datos…': 'Checking the details…',
  'Fiabilidad': 'Reliability',
  'La letra del DNI/NIE es correcta': 'The DNI/NIE check letter is correct',
  'No se ha podido leer un DNI/NIE con letra válida': 'No DNI/NIE with a valid check letter could be read',
  'Zona MRZ del reverso verificada (dígitos de control)': 'Machine-readable zone on the back verified (check digits)',
  'La zona MRZ no se ha leído entera: revisa los datos': 'The machine-readable zone could not be fully read: check the details',
  'El número coincide en anverso y reverso': 'The number matches on the front and back',
  'El número del anverso y el del reverso no coinciden': 'The numbers on the front and back do not match',
  'Documento en vigor hasta el {fecha}': 'Document valid until {fecha}',
  'Documento caducado el {fecha}': 'Document expired on {fecha}',
  'Fecha de nacimiento válida': 'Valid date of birth',
  'Falta la fecha de nacimiento': 'The date of birth is missing',
  'Nombre y apellidos leídos': 'Name and surnames read',
  'Falta el nombre o los apellidos': 'The name or surnames are missing',
});
