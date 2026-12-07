// ── Lectura fiable del DNI (07/12/2026) ─────────────────────────────────────
// Lo que leen la IA y el OCR se contrasta con lo que el propio documento
// permite comprobar:
//   · la zona de lectura mecánica (MRZ) del reverso, con sus dígitos de control
//     (ICAO 9303, TD1: 3 líneas de 30). Si cuadra, manda sobre todo lo demás;
//   · la letra del DNI / NIE (módulo 23);
//   · el código postal: el DNI no lo lleva impreso, así que solo vale si es un
//     CP español real y coincide con la provincia del domicilio;
//   · la nacionalidad («ESP» → «Española») y fechas razonables.

export interface DatosDni {
  first_name: string | null;
  last_name: string | null;
  nif_cif: string | null;
  birth_date: string | null;
  address_town: string | null;
  address_street: string | null;
  address_cp: string | null;
  address_province: string | null;
  address_country: string | null;
  gender: string | null;
  nationality: string | null;
  expedition_country: string | null;
  document_type: string | null;
}

export interface Mrz {
  tipo: 'DNI' | 'NIE' | 'TIE' | 'Pasaporte' | null;
  numeroSoporte: string | null;
  nif: string | null;
  apellidos: string | null;
  nombre: string | null;
  nacimiento: string | null;
  caducidad: string | null;
  sexo: 'M' | 'F' | null;
  nacionalidad: string | null;
  /** Todos los dígitos de control cuadran. */
  verificada: boolean;
  controles: { soporte: boolean; nacimiento: boolean; caducidad: boolean; global: boolean };
}

export const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const mayus = (s: string | null | undefined) => sinTildes(String(s || '')).toUpperCase().replace(/\s+/g, ' ').trim();

// ── DNI / NIE ───────────────────────────────────────────────────────────────
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';
export function letraDni(numero: string): string {
  return LETRAS[parseInt(numero, 10) % 23];
}
/** «12345678Z» / «X1234567L» si la letra cuadra; si no, null. */
export function nifValido(raw: string | null | undefined): string | null {
  const v = mayus(raw).replace(/[^A-Z0-9]/g, '');
  if (/^\d{8}[A-Z]$/.test(v)) return letraDni(v.slice(0, 8)) === v[8] ? v : null;
  if (/^[XYZ]\d{7}[A-Z]$/.test(v)) return letraDni(`${'XYZ'.indexOf(v[0])}${v.slice(1, 8)}`) === v[8] ? v : null;
  return null;
}

// ── MRZ (ICAO 9303) ─────────────────────────────────────────────────────────
function valorMrz(c: string): number {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  return 0; // '<'
}
export function digitoControl(campo: string): number {
  const pesos = [7, 3, 1];
  let suma = 0;
  for (let i = 0; i < campo.length; i += 1) suma += valorMrz(campo[i]) * pesos[i % 3];
  return suma % 10;
}
const cuadra = (campo: string, control: string) => /\d/.test(control) && digitoControl(campo) === Number(control);

/** AAMMDD → AAAA-MM-DD. `futuro`: una caducidad puede caer en los próximos años. */
export function fechaMrz(aammdd: string, futuro = false): string | null {
  if (!/^\d{6}$/.test(aammdd)) return null;
  const aa = Number(aammdd.slice(0, 2)), mm = Number(aammdd.slice(2, 4)), dd = Number(aammdd.slice(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const actual = new Date().getUTCFullYear() % 100;
  const siglo = futuro ? 2000 : aa > actual ? 1900 : 2000;
  const fecha = new Date(Date.UTC(siglo + aa, mm - 1, dd));
  if (fecha.getUTCMonth() !== mm - 1) return null;
  return fecha.toISOString().slice(0, 10);
}

/** Corrige confusiones típicas del OCR en posiciones que solo pueden ser dígitos. */
const aDigitos = (s: string) => s.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8').replace(/G/g, '6');

function nombresMrz(linea: string): { apellidos: string | null; nombre: string | null } {
  const [ap = '', no = ''] = linea.split('<<');
  const limpiar = (s: string) => s.replace(/<+/g, ' ').replace(/[^A-Z ]/g, '').replace(/\s+/g, ' ').trim() || null;
  return { apellidos: limpiar(ap), nombre: limpiar(no.replace(/<<+.*$/, '')) };
}

/** Deja una línea de MRZ en 30 posiciones quitando o poniendo «<» en el tramo
 *  de relleno más largo. En la línea 2 el último carácter (control global) se respeta. */
function a30(linea: string, conControlFinal: boolean): string {
  let s = linea;
  if (s.length === 30) return s;
  const fin = conControlFinal && s.length > 1 ? s.slice(-1) : '';
  let cuerpo = fin ? s.slice(0, -1) : s;
  const objetivo = 30 - fin.length;
  const tramos = [...cuerpo.matchAll(/<{2,}/g)].sort((a, b) => b[0].length - a[0].length);
  if (cuerpo.length > objetivo && tramos.length) {
    const t = tramos[0]; const quitar = Math.min(cuerpo.length - objetivo, t[0].length - 1);
    cuerpo = cuerpo.slice(0, t.index!) + t[0].slice(quitar) + cuerpo.slice(t.index! + t[0].length);
  } else if (cuerpo.length < objetivo) {
    const t = tramos[0];
    const relleno = '<'.repeat(objetivo - cuerpo.length);
    cuerpo = t ? cuerpo.slice(0, t.index!) + relleno + cuerpo.slice(t.index!) : cuerpo + relleno;
  }
  s = cuerpo.slice(0, objetivo).padEnd(objetivo, '<') + fin;
  return s;
}

/** Lee una MRZ TD1 (DNI, TIE) de las líneas que se le pasen (de la IA o del OCR). */
export function leerMrz(lineas: string[] | null | undefined): Mrz | null {
  if (!Array.isArray(lineas) || !lineas.length) return null;
  const l = lineas.map((x) => mayus(x).replace(/\s+/g, '').replace(/[«‹]/g, '<').replace(/[^A-Z0-9<]/g, '')).filter((x) => x.length >= 5);
  for (let i = 0; i + 1 < l.length; i += 1) {
    // Quien copia la MRZ (IA u OCR) suele contar mal los «<» de relleno: se
    // ajusta el relleno para que cada línea tenga sus 30 posiciones.
    const l1 = a30(l[i], false);
    const l2 = a30(l[i + 1], true);
    // La de los nombres puede venir cortada: los controles están en las dos primeras.
    const l3 = l[i + 2] && l[i + 2].includes('<') && !/^\d{6}/.test(l[i + 2]) ? l[i + 2] : '';
    if (!/^[IAC][A-Z<][A-Z<]{3}/.test(l1) || !/^[0-9OQDILZSBG]{7}[MF<]/.test(l2)) continue;
    // Línea 2: solo dígitos donde tocan.
    const l2f = aDigitos(l2.slice(0, 7)) + l2[7] + aDigitos(l2.slice(8, 15)) + l2.slice(15, 29) + aDigitos(l2[29]);
    const soporte = l1.slice(5, 14), cSoporte = l1[14], opcional1 = l1.slice(15, 30);
    const nac = l2f.slice(0, 6), cNac = l2f[6], sexo = l2f[7], cad = l2f.slice(8, 14), cCad = l2f[14];
    const nacionalidad = l2f.slice(15, 18).replace(/</g, '') || null;
    const global = l1.slice(5, 30) + l2f.slice(0, 7) + l2f.slice(8, 15) + l2f.slice(18, 29);
    const controles = {
      soporte: cuadra(soporte, cSoporte),
      nacimiento: cuadra(nac, cNac),
      caducidad: cuadra(cad, cCad),
      global: cuadra(global, l2f[29]),
    };
    const { apellidos, nombre } = l3.includes('<<') ? nombresMrz(l3) : { apellidos: null, nombre: null };
    // El DNI va en el campo opcional de la línea 1; en un TIE, el NIE.
    const nifCampo = opcional1.replace(/</g, '');
    const nif = nifValido(nifCampo.slice(0, 9)) || nifValido(aDigitos(nifCampo.slice(0, 8)) + nifCampo.slice(8, 9))
      || nifValido(nifCampo[0] + aDigitos(nifCampo.slice(1, 8)) + nifCampo.slice(8, 9));
    const esp = l1.slice(2, 5) === 'ESP';
    const tipo: Mrz['tipo'] = !esp ? null : l1.startsWith('ID') ? 'DNI' : (l1[0] === 'I' || l1[0] === 'A' || l1[0] === 'C') && nif && /^[XYZ]/.test(nif) ? 'TIE' : 'DNI';
    return {
      tipo,
      numeroSoporte: soporte.replace(/</g, '') || null,
      nif,
      apellidos, nombre,
      nacimiento: fechaMrz(nac),
      caducidad: fechaMrz(cad, true),
      sexo: sexo === 'M' || sexo === 'F' ? sexo : null,
      nacionalidad,
      verificada: controles.soporte && controles.nacimiento && controles.caducidad && controles.global,
      controles,
    };
  }
  return null;
}

// ── Nacionalidad ────────────────────────────────────────────────────────────
const NACIONALIDADES: Record<string, string> = {
  ESP: 'Española', ESPANA: 'Española', ESPANOLA: 'Española', ESPANOL: 'Española', SPAIN: 'Española', SPANISH: 'Española',
  FRA: 'Francesa', ITA: 'Italiana', PRT: 'Portuguesa', DEU: 'Alemana', D: 'Alemana', GBR: 'Británica', IRL: 'Irlandesa',
  NLD: 'Neerlandesa', BEL: 'Belga', ROU: 'Rumana', BGR: 'Búlgara', POL: 'Polaca', UKR: 'Ucraniana', RUS: 'Rusa',
  MAR: 'Marroquí', DZA: 'Argelina', SEN: 'Senegalesa', NGA: 'Nigeriana', CHN: 'China', PAK: 'Pakistaní', IND: 'India',
  COL: 'Colombiana', VEN: 'Venezolana', ECU: 'Ecuatoriana', PER: 'Peruana', BOL: 'Boliviana', ARG: 'Argentina',
  URY: 'Uruguaya', PRY: 'Paraguaya', CHL: 'Chilena', MEX: 'Mexicana', CUB: 'Cubana', DOM: 'Dominicana', HND: 'Hondureña',
  NIC: 'Nicaragüense', BRA: 'Brasileña', USA: 'Estadounidense',
};
export function nacionalidad(raw: string | null | undefined): string | null {
  const v = mayus(raw).replace(/[^A-Z]/g, '');
  if (!v) return null;
  if (NACIONALIDADES[v]) return NACIONALIDADES[v];
  const t = String(raw).trim().toLowerCase();
  return t.length > 3 ? t.charAt(0).toUpperCase() + t.slice(1) : null;
}

// ── Código postal ↔ provincia ───────────────────────────────────────────────
const PROVINCIA_CP: Record<string, string> = {
  '01': 'Álava', '02': 'Albacete', '03': 'Alicante', '04': 'Almería', '05': 'Ávila', '06': 'Badajoz', '07': 'Illes Balears',
  '08': 'Barcelona', '09': 'Burgos', '10': 'Cáceres', '11': 'Cádiz', '12': 'Castellón', '13': 'Ciudad Real', '14': 'Córdoba',
  '15': 'La Coruña', '16': 'Cuenca', '17': 'Girona', '18': 'Granada', '19': 'Guadalajara', '20': 'Guipúzcoa', '21': 'Huelva',
  '22': 'Huesca', '23': 'Jaén', '24': 'León', '25': 'Lleida', '26': 'La Rioja', '27': 'Lugo', '28': 'Madrid', '29': 'Málaga',
  '30': 'Murcia', '31': 'Navarra', '32': 'Ourense', '33': 'Asturias', '34': 'Palencia', '35': 'Las Palmas', '36': 'Pontevedra',
  '37': 'Salamanca', '38': 'Santa Cruz de Tenerife', '39': 'Cantabria', '40': 'Segovia', '41': 'Sevilla', '42': 'Soria',
  '43': 'Tarragona', '44': 'Teruel', '45': 'Toledo', '46': 'Valencia', '47': 'Valladolid', '48': 'Vizcaya', '49': 'Zamora',
  '50': 'Zaragoza', '51': 'Ceuta', '52': 'Melilla',
};
// Nombres oficiales y antiguos de la misma provincia.
const ALIAS_PROVINCIA: Record<string, string> = {
  ALACANT: 'ALICANTE', ARABA: 'ALAVA', 'ARABA/ALAVA': 'ALAVA', 'A CORUNA': 'LA CORUNA', CORUNA: 'LA CORUNA', BALEARES: 'ILLES BALEARS',
  'ISLAS BALEARES': 'ILLES BALEARS', GIPUZKOA: 'GUIPUZCOA', BIZKAIA: 'VIZCAYA', VALENCIA: 'VALENCIA', 'VALENCIA/VALENCIA': 'VALENCIA',
  CASTELLO: 'CASTELLON', 'CASTELLON DE LA PLANA': 'CASTELLON', GERONA: 'GIRONA', LERIDA: 'LLEIDA', ORENSE: 'OURENSE',
  'S.C. TENERIFE': 'SANTA CRUZ DE TENERIFE', TENERIFE: 'SANTA CRUZ DE TENERIFE', 'GRAN CANARIA': 'LAS PALMAS', OVIEDO: 'ASTURIAS',
  SANTANDER: 'CANTABRIA', LOGRONO: 'LA RIOJA', PAMPLONA: 'NAVARRA', IRUNA: 'NAVARRA',
};
const claveProvincia = (p: string | null | undefined) => { const k = mayus(p).replace(/^PROVINCIA DE /, ''); return ALIAS_PROVINCIA[k] || k; };
export const provinciaDeCp = (cp: string) => PROVINCIA_CP[cp.slice(0, 2)] || null;
export function cpCuadraConProvincia(cp: string, provincia: string | null | undefined): boolean {
  if (!provincia) return true;
  const deCp = provinciaDeCp(cp);
  return !!deCp && claveProvincia(deCp) === claveProvincia(provincia);
}
/** Nombre de provincia normalizado («ALICANTE» → «Alicante», «A Coruña» → «La Coruña»). */
export function provinciaNormalizada(p: string | null | undefined): string | null {
  const k = claveProvincia(p);
  if (!k) return null;
  return Object.values(PROVINCIA_CP).find((n) => claveProvincia(n) === k) || null;
}

// ── Fechas ──────────────────────────────────────────────────────────────────
export function nacimientoRazonable(iso: string | null | undefined): boolean {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const edad = (Date.now() - d.getTime()) / (365.25 * 86400000);
  return edad >= 0 && edad <= 120;
}

// ── Conciliar todas las lecturas ────────────────────────────────────────────
export interface Comprobacion { clave: string; ok: boolean; texto: string; fecha?: string }
export interface ResultadoConciliado {
  datos: DatosDni;
  fuentes: Partial<Record<keyof DatosDni, string>>;
  comprobaciones: Comprobacion[];
  /** 0-100: cuántas comprobaciones del propio documento se han superado. */
  confianza: number;
  mrz: Mrz | null;
}

const vacio = (v: any) => v === null || v === undefined || String(v).trim() === '';
const mismoNombre = (a: string | null, b: string | null) => !!a && !!b && mayus(a).replace(/[^A-Z]/g, '') === mayus(b).replace(/[^A-Z]/g, '');
const titulo = (s: string | null) => s ? s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_m, p, c) => p + c.toUpperCase()) : null;

/**
 * Junta las lecturas por orden de fiabilidad: la MRZ verificada, luego la IA
 * (que ve la foto entera) y por último el OCR clásico, solo para lo que falte.
 */
export function conciliar(lecturas: { origen: string; datos: Partial<DatosDni> }[], mrz: Mrz | null): ResultadoConciliado {
  const datos: DatosDni = {
    first_name: null, last_name: null, nif_cif: null, birth_date: null, address_town: null, address_street: null,
    address_cp: null, address_province: null, address_country: null, gender: null, nationality: null,
    expedition_country: null, document_type: null,
  };
  const fuentes: ResultadoConciliado['fuentes'] = {};
  const poner = (k: keyof DatosDni, v: string | null | undefined, origen: string) => {
    if (vacio(datos[k]) && !vacio(v)) { datos[k] = String(v).trim(); fuentes[k] = origen; }
  };

  // 1. La MRZ, si sus dígitos de control cuadran.
  if (mrz?.verificada) {
    poner('nif_cif', mrz.nif, 'MRZ verificada');
    poner('birth_date', mrz.nacimiento, 'MRZ verificada');
    poner('gender', mrz.sexo, 'MRZ verificada');
    poner('nationality', nacionalidad(mrz.nacionalidad), 'MRZ verificada');
    poner('document_type', mrz.tipo, 'MRZ verificada');
  }

  // 2. Cada campo, de la primera lectura que lo traiga válido.
  for (const { origen, datos: d } of lecturas) {
    poner('nif_cif', nifValido(d.nif_cif), origen);
    poner('birth_date', nacimientoRazonable(d.birth_date) ? d.birth_date : null, origen);
    poner('gender', d.gender === 'M' || d.gender === 'F' ? d.gender : null, origen);
    poner('nationality', nacionalidad(d.nationality), origen);
    poner('document_type', ['DNI', 'NIE', 'TIE', 'Pasaporte'].includes(String(d.document_type)) ? d.document_type : null, origen);
    for (const k of ['first_name', 'last_name', 'address_street', 'address_town', 'expedition_country', 'address_country'] as const) poner(k, d[k], origen);
    poner('address_province', provinciaNormalizada(d.address_province) || d.address_province, origen);
    poner('address_cp', d.address_cp, origen);
  }

  // 3. Nombre y apellidos: la MRZ no lleva tildes ni «Ñ»; si la IA dice lo
  //    mismo, se queda la versión con tildes; si no, manda la MRZ.
  if (mrz?.verificada) {
    for (const [k, v] of [['first_name', mrz.nombre], ['last_name', mrz.apellidos]] as const) {
      if (v && !mismoNombre(datos[k], v)) { datos[k] = titulo(v); fuentes[k] = 'MRZ verificada'; }
    }
  }

  // 4. Código postal: el DNI no lo trae impreso. Solo se acepta si existe y
  //    cuadra con la provincia; si no hay provincia, la da el CP.
  if (datos.address_cp) {
    const cp = String(datos.address_cp).replace(/\D/g, '');
    if (!/^\d{5}$/.test(cp) || !provinciaDeCp(cp) || /^(\d)\1{4}$/.test(cp) || !cpCuadraConProvincia(cp, datos.address_province)) {
      datos.address_cp = null; delete fuentes.address_cp;
    } else {
      datos.address_cp = cp;
      if (!datos.address_province) { datos.address_province = provinciaDeCp(cp); fuentes.address_province = 'Código postal'; }
    }
  }
  if (!datos.address_country && (datos.address_street || datos.address_town)) datos.address_country = 'España';
  if (!datos.expedition_country && (datos.document_type === 'DNI' || mrz?.tipo)) datos.expedition_country = 'España';
  if (!datos.document_type) datos.document_type = 'DNI';
  if (datos.document_type === 'DNI' && !datos.nationality) { datos.nationality = 'Española'; fuentes.nationality = 'DNI español'; }

  // 5. Comprobaciones del propio documento.
  const comprobaciones: Comprobacion[] = [];
  const nifOk = !!nifValido(datos.nif_cif);
  comprobaciones.push({ clave: 'letra', ok: nifOk, texto: nifOk ? 'La letra del DNI/NIE es correcta' : 'No se ha podido leer un DNI/NIE con letra válida' });
  if (mrz) {
    comprobaciones.push({ clave: 'mrz', ok: mrz.verificada, texto: mrz.verificada ? 'Zona MRZ del reverso verificada (dígitos de control)' : 'La zona MRZ no se ha leído entera: revisa los datos' });
    if (mrz.verificada && mrz.nif && datos.nif_cif) {
      const igual = mrz.nif === datos.nif_cif;
      comprobaciones.push({ clave: 'coincide', ok: igual, texto: igual ? 'El número coincide en anverso y reverso' : 'El número del anverso y el del reverso no coinciden' });
    }
    if (mrz.verificada && mrz.caducidad) {
      const vigente = mrz.caducidad >= new Date().toISOString().slice(0, 10);
      comprobaciones.push({ clave: 'vigente', ok: vigente, fecha: mrz.caducidad.split('-').reverse().join('/'), texto: vigente ? `Documento en vigor (hasta ${mrz.caducidad.split('-').reverse().join('/')})` : `Documento caducado el ${mrz.caducidad.split('-').reverse().join('/')}` });
    }
  }
  const fechaOk = nacimientoRazonable(datos.birth_date);
  comprobaciones.push({ clave: 'fecha', ok: fechaOk, texto: fechaOk ? 'Fecha de nacimiento válida' : 'Falta la fecha de nacimiento' });
  const nombreOk = !!datos.first_name && !!datos.last_name;
  comprobaciones.push({ clave: 'nombre', ok: nombreOk, texto: nombreOk ? 'Nombre y apellidos leídos' : 'Falta el nombre o los apellidos' });

  const puntos = comprobaciones.reduce((s, c) => s + (c.ok ? (c.clave === 'mrz' ? 2 : 1) : 0), 0);
  const total = comprobaciones.reduce((s, c) => s + (c.clave === 'mrz' ? 2 : 1), 0);
  return { datos, fuentes, comprobaciones, confianza: Math.round((puntos / Math.max(total, 1)) * 100), mrz };
}
