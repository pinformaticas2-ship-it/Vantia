import {
  Briefcase, Building2, FileSignature, Gavel, HeartHandshake as Handshake, Landmark, Scale, Stamp, Truck, UserCog, UserRound, Users, UserX, Wallet,
  type LucideIcon,
} from 'lucide-react';

// Base de datos del despacho (03/12/2026), como «Bases de Datos» de MN Program.
// Backend: controllers/directorioController.ts (tabla directorio_profesionales).

export type TipoFicha =
  | 'TRABAJADOR' | 'CONTACTO' | 'PROVEEDOR' | 'FINANCIADOR'
  | 'PERSONA_CONTACTO' | 'CONTRARIO' | 'ABOGADO' | 'PROCURADOR' | 'JUZGADO' | 'PODER' | 'COLIGANTE' | 'COLABORADOR' | 'ORGANISMO' | 'NOTARIA';

/** Columnas de la ficha que se pueden rellenar (las de la tabla). */
export type CampoFicha =
  | 'first_name' | 'last_name' | 'nif_cif' | 'email' | 'phone_1' | 'phone_2' | 'mobile' | 'fax' | 'website'
  | 'address_street' | 'address_cp' | 'address_town' | 'address_province' | 'address_country'
  | 'colegio' | 'num_colegiado' | 'despacho' | 'especialidad' | 'cuenta_consignaciones' | 'codigo_repre' | 'notes';

export interface DefTipo {
  tipo: TipoFicha;
  singular: string;
  plural: string;
  icono: LucideIcon;
  /** Persona (nombre + apellidos) o entidad (un solo nombre). */
  persona: boolean;
  /** Cómo se llama el campo del nombre. */
  nombre: string;
  /** Columnas propias además de las comunes. */
  campos: CampoFicha[];
  /** Datos propios guardados en «extra». */
  extra: { clave: string; etiqueta: string; tipo?: 'date' | 'text' }[];
}

const CONTACTO_EXTRA = [{ clave: 'empresa', etiqueta: 'Empresa' }, { clave: 'cargo', etiqueta: 'Cargo' }];

export const TIPOS_FICHA: Record<TipoFicha, DefTipo> = {
  TRABAJADOR: { tipo: 'TRABAJADOR', singular: 'Trabajador', plural: 'Trabajadores', icono: UserCog, persona: true, nombre: 'Nombre', campos: ['especialidad'],
    extra: [{ clave: 'cargo', etiqueta: 'Cargo' }, { clave: 'departamento', etiqueta: 'Departamento' }, { clave: 'fecha_alta', etiqueta: 'Fecha de alta', tipo: 'date' }] },
  CONTACTO: { tipo: 'CONTACTO', singular: 'Contacto', plural: 'Contactos', icono: UserRound, persona: true, nombre: 'Nombre', campos: [], extra: CONTACTO_EXTRA },
  PROVEEDOR: { tipo: 'PROVEEDOR', singular: 'Proveedor', plural: 'Proveedores', icono: Truck, persona: false, nombre: 'Nombre o razón social', campos: [],
    extra: [{ clave: 'actividad', etiqueta: 'Actividad' }, { clave: 'persona_contacto', etiqueta: 'Persona de contacto' }, { clave: 'iban', etiqueta: 'IBAN' }] },
  FINANCIADOR: { tipo: 'FINANCIADOR', singular: 'Financiador', plural: 'Financiadores', icono: Wallet, persona: false, nombre: 'Nombre o razón social', campos: [],
    extra: [{ clave: 'tipo_financiacion', etiqueta: 'Tipo de financiación' }, { clave: 'persona_contacto', etiqueta: 'Persona de contacto' }, { clave: 'iban', etiqueta: 'IBAN' }] },
  PERSONA_CONTACTO: { tipo: 'PERSONA_CONTACTO', singular: 'Persona de contacto', plural: 'Personas de contacto', icono: Users, persona: true, nombre: 'Nombre', campos: [],
    extra: [...CONTACTO_EXTRA, { clave: 'relacion', etiqueta: 'De quién es contacto' }] },
  CONTRARIO: { tipo: 'CONTRARIO', singular: 'Contrario', plural: 'Contrarios', icono: UserX, persona: false, nombre: 'Nombre o razón social', campos: [], extra: [] },
  ABOGADO: { tipo: 'ABOGADO', singular: 'Abogado', plural: 'Abogados', icono: Gavel, persona: true, nombre: 'Nombre', campos: ['colegio', 'num_colegiado', 'despacho', 'especialidad'], extra: [] },
  PROCURADOR: { tipo: 'PROCURADOR', singular: 'Procurador', plural: 'Procuradores', icono: Scale, persona: true, nombre: 'Nombre',
    campos: ['colegio', 'num_colegiado', 'despacho', 'cuenta_consignaciones', 'codigo_repre'], extra: [] },
  JUZGADO: { tipo: 'JUZGADO', singular: 'Juzgado', plural: 'Juzgados', icono: Landmark, persona: false, nombre: 'Juzgado u órgano', campos: ['cuenta_consignaciones'],
    extra: [{ clave: 'partido_judicial', etiqueta: 'Partido judicial' }, { clave: 'jurisdiccion', etiqueta: 'Jurisdicción' }, { clave: 'codigo_organo', etiqueta: 'Código del órgano (DIR3)' }] },
  PODER: { tipo: 'PODER', singular: 'Poder', plural: 'Poderes', icono: FileSignature, persona: false, nombre: 'Poderdante', campos: [],
    extra: [{ clave: 'tipo_poder', etiqueta: 'Tipo de poder' }, { clave: 'apoderados', etiqueta: 'Apoderados' }, { clave: 'notario', etiqueta: 'Notario' },
      { clave: 'fecha', etiqueta: 'Fecha', tipo: 'date' }, { clave: 'protocolo', etiqueta: 'Nº de protocolo' }] },
  COLIGANTE: { tipo: 'COLIGANTE', singular: 'Coligante', plural: 'Coligantes', icono: Handshake, persona: false, nombre: 'Nombre o razón social', campos: [],
    extra: [{ clave: 'relacion', etiqueta: 'Relación con el cliente' }] },
  COLABORADOR: { tipo: 'COLABORADOR', singular: 'Colaborador', plural: 'Colaboradores', icono: Briefcase, persona: true, nombre: 'Nombre', campos: ['despacho', 'especialidad'],
    extra: [{ clave: 'profesion', etiqueta: 'Profesión' }] },
  ORGANISMO: { tipo: 'ORGANISMO', singular: 'Organismo', plural: 'Organismos', icono: Building2, persona: false, nombre: 'Nombre del organismo', campos: [],
    extra: [{ clave: 'tipo_organismo', etiqueta: 'Tipo de organismo' }, { clave: 'departamento', etiqueta: 'Departamento' }] },
  NOTARIA: { tipo: 'NOTARIA', singular: 'Notaría', plural: 'Notarías', icono: Stamp, persona: false, nombre: 'Nombre de la notaría', campos: ['colegio'],
    extra: [{ clave: 'notario', etiqueta: 'Notario titular' }] },
};

/** El árbol, en el orden de MN Program. */
export const ARBOL_PRINCIPAL: TipoFicha[] = ['TRABAJADOR', 'CONTACTO', 'PROVEEDOR', 'FINANCIADOR'];
export const ARBOL_FICHEROS: TipoFicha[] = ['PERSONA_CONTACTO', 'CONTRARIO', 'ABOGADO', 'PROCURADOR', 'JUZGADO', 'PODER', 'COLIGANTE', 'COLABORADOR', 'ORGANISMO', 'NOTARIA'];

export const ETIQUETA_CAMPO: Record<CampoFicha, string> = {
  first_name: 'Nombre', last_name: 'Apellidos', nif_cif: 'NIF/CIF', email: 'Correo electrónico', phone_1: 'Teléfono', phone_2: 'Teléfono 2',
  mobile: 'Móvil', fax: 'Fax', website: 'Web', address_street: 'Dirección', address_cp: 'Código postal', address_town: 'Población',
  address_province: 'Provincia', address_country: 'País', colegio: 'Colegio', num_colegiado: 'Nº de colegiado', despacho: 'Despacho / empresa',
  especialidad: 'Especialidad', cuenta_consignaciones: 'Cuenta de consignaciones', codigo_repre: 'Código de representación', notes: 'Observaciones',
};
export const CAMPOS_COMUNES: CampoFicha[] = ['nif_cif', 'email', 'phone_1', 'mobile', 'phone_2', 'fax', 'website', 'address_street', 'address_cp', 'address_town', 'address_province', 'address_country'];

export function nombreFicha(f: { first_name?: string | null; last_name?: string | null }) {
  return `${f.first_name || ''} ${f.last_name || ''}`.trim();
}

// ── Importar desde Excel: reconocer las columnas ────────────────────────────

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Nombres habituales de cada columna (MN Program, Excel de despachos…). */
const SINONIMOS: Record<CampoFicha, string[]> = {
  first_name: ['nombre', 'nombre razon social', 'razon social', 'denominacion', 'nombre completo', 'nombre y apellidos', 'juzgado', 'organo', 'organismo', 'notaria', 'empresa nombre', 'poderdante', 'descripcion'],
  last_name: ['apellidos', 'apellido', 'apellido 1', 'apellido 2', 'primer apellido', 'segundo apellido'],
  nif_cif: ['nif', 'cif', 'dni', 'nie', 'nif cif', 'cif nif', 'dni nif', 'documento', 'n i f'],
  email: ['email', 'e mail', 'correo', 'correo electronico', 'mail'],
  phone_1: ['telefono', 'tel', 'tlf', 'telefono 1', 'telefono fijo', 'tfno'],
  phone_2: ['telefono 2', 'tel 2', 'otro telefono'],
  mobile: ['movil', 'telefono movil', 'celular'],
  fax: ['fax'],
  website: ['web', 'pagina web', 'sitio web', 'url'],
  address_street: ['direccion', 'domicilio', 'calle', 'via', 'direccion postal'],
  address_cp: ['cp', 'c p', 'codigo postal', 'cod postal'],
  address_town: ['poblacion', 'localidad', 'ciudad', 'municipio', 'partido'],
  address_province: ['provincia'],
  address_country: ['pais'],
  colegio: ['colegio', 'colegio profesional', 'icam'],
  num_colegiado: ['n colegiado', 'num colegiado', 'numero colegiado', 'colegiado', 'n de colegiado', 'numero de colegiado'],
  despacho: ['despacho', 'bufete', 'empresa'],
  especialidad: ['especialidad', 'area', 'materia'],
  cuenta_consignaciones: ['cuenta consignaciones', 'cuenta de consignaciones', 'consignaciones'],
  codigo_repre: ['codigo repre', 'codigo representacion', 'codigo de representacion'],
  notes: ['observaciones', 'notas', 'comentarios', 'obs'],
};

export type Destino = { campo: CampoFicha } | { extra: string } | null;

/** Qué campo de la ficha es cada columna del Excel (null = no importar). */
export function adivinarColumna(cabecera: string, tipo: TipoFicha): Destino {
  const c = norm(cabecera);
  if (!c) return null;
  for (const e of TIPOS_FICHA[tipo].extra) if (norm(e.etiqueta) === c || norm(e.clave) === c) return { extra: e.clave };
  for (const [campo, lista] of Object.entries(SINONIMOS) as [CampoFicha, string[]][]) {
    if (lista.includes(c) || norm(ETIQUETA_CAMPO[campo]) === c) return { campo };
  }
  return null;
}

/**
 * Excel de expedientes de MN Program (columnas Contrario, Abogado Propio,
 * Juzgado Principal…): de qué tipo de ficha es cada columna.
 */
export function tipoDeColumnaExpedientes(cabecera: string): TipoFicha | null {
  const c = norm(cabecera);
  if (/^contrario|^parte contraria/.test(c)) return 'CONTRARIO';
  if (/^abogado/.test(c)) return 'ABOGADO';
  if (/^procurador/.test(c)) return 'PROCURADOR';
  if (/^juzgado|^organo judicial|^tribunal/.test(c)) return 'JUZGADO';
  if (/^notari/.test(c)) return 'NOTARIA';
  if (/^usuario$|^responsable$|^trabajador/.test(c)) return 'TRABAJADOR';
  if (/^persona de contacto|^persona contacto/.test(c)) return 'PERSONA_CONTACTO';
  if (/^colaborador/.test(c)) return 'COLABORADOR';
  return null;
}

/** «… PLAZA Nº 9 DE VIGO» → «VIGO» (solo si va detrás de un número, para no confundir «DE LO SOCIAL»). */
export function poblacionDeJuzgado(nombre: string): string | null {
  // Lo que va detrás del último número («nº 5 - CIVIL de Málaga»): su último «de X».
  const tras = /\d([^\d]*)$/.exec(nombre.trim())?.[1] || '';
  const m = /\bde\s+([^.;]+)$/i.exec(tras);
  if (!m) return null;
  // MN repite a veces la ciudad («… nº 1 de Oviedo de Oviedo»): se queda la última.
  const pob = (m[1].split(/\s+de\s+/i).pop() || '').trim();
  // «nº 2 DE LO SOCIAL» no es una población.
  return pob && !/^(lo|la|los|las|el|primera|instancia|instrucci[oó]n)\b/i.test(pob) ? pob : null;
}
