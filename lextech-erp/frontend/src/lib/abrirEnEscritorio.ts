// ── Abrir un archivo con el programa del equipo (09/12/2026) ─────────────────
// Word, Excel, PowerPoint, PDF Studio o el lector de PDF que tenga cada uno:
// el conector de Dominica (vantia-setup.ps1, protocolo «vantia:») baja el archivo
// a una carpeta temporal, lo abre con su programa y, al guardar, sube los
// cambios a Dominica (syncUrl). Así no se descarga nada a «Descargas».
//
// Si el conector no está instalado, el navegador no hace nada: se detecta
// porque la ventana no pierde el foco y se avisa (AvisoConectorEscritorio)
// con la opción de instalarlo o, si no, de descargar el archivo.

export interface AbrirEnEscritorio {
  /** URL temporal del archivo (…/dl/<token>), sin cabeceras de autenticación. */
  url: string;
  nombre: string;
  /** Programa concreto; si no, el que tenga el equipo para esa extensión. */
  app?: 'pdfstudio';
  /** Si no hay conector: descargar el archivo como alternativa. */
  descargar?: () => void | Promise<void>;
}

const CLAVE_OK = 'vantia.conector.ok';
export const EVENTO_FALTA_CONECTOR = 'vantia:conector-escritorio';
export const EVENTO_CONECTOR_OK = 'vantia:conector-ok';

function codificar(payload: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

/** ¿Este equipo ya abrió algo con el conector alguna vez? */
export const conectorConfirmado = () => { try { return localStorage.getItem(CLAVE_OK) === '1'; } catch { return false; } };
export const marcarConector = (ok: boolean) => { try { if (ok) localStorage.setItem(CLAVE_OK, '1'); else localStorage.removeItem(CLAVE_OK); } catch { /* sin almacenamiento */ } };

/**
 * Abre el archivo en el programa del equipo. Devuelve true si el conector
 * respondió (la ventana perdió el foco al lanzar el programa).
 */
export function abrirEnEscritorio(o: AbrirEnEscritorio): Promise<boolean> {
  const enlace = `vantia:${codificar({ url: o.url, syncUrl: `${o.url}/sync`, name: o.nombre, ...(o.app ? { preferredApp: o.app } : {}) })}`;
  return new Promise((resolve) => {
    let hecho = false;
    const terminar = (ok: boolean) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(espera);
      if (ok) { quitar(); marcarConector(true); }
      // Si ya funcionó alguna vez en este equipo, no se molesta: puede que
      // Chrome esté preguntando «¿Abrir Dominica?» y aún no se haya contestado.
      else if (!conectorConfirmado()) window.dispatchEvent(new CustomEvent(EVENTO_FALTA_CONECTOR, { detail: { nombre: o.nombre, descargar: o.descargar } }));
      resolve(ok);
    };
    // Word puede tardar unos segundos en salir. Si sale después del aviso,
    // el aviso se cierra solo y el conector queda dado por bueno.
    const alPerderFoco = () => {
      if (!hecho) { terminar(true); return; }
      quitar(); marcarConector(true); window.dispatchEvent(new Event(EVENTO_CONECTOR_OK));
    };
    const quitar = () => {
      window.removeEventListener('blur', alPerderFoco);
      document.removeEventListener('visibilitychange', alPerderFoco);
      clearTimeout(tarde);
    };
    window.addEventListener('blur', alPerderFoco);
    document.addEventListener('visibilitychange', alPerderFoco);
    const espera = window.setTimeout(() => terminar(false), 7000);
    // Solo un rato: luego, cambiar de ventana (p. ej. para instalar el conector) no cuenta.
    const tarde = window.setTimeout(quitar, 15000);
    // Un enlace en vez de location.href: no corta las peticiones de la página.
    const a = document.createElement('a');
    a.href = enlace;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}

/** URL del instalador del conector (una vez por equipo, sin permisos de administrador). */
export const URL_INSTALADOR_CONECTOR = '/api/files/setup/vantia-protocol.ps1';

// ── Word, Excel y PowerPoint: sin conector (09/12/2026) ─────────────────────
// Office abre de serie «ms-word:ofe|u|<url>» y guarda en esa misma dirección
// (WebDAV del backend, services/officeDav). No hay que instalar nada: como
// mucho, la primera vez el navegador pregunta si abrir Word.
export interface AbrirEnOffice {
  esquema: 'ms-word' | 'ms-excel' | 'ms-powerpoint';
  url: string;
  nombre: string;
  descargar?: () => void | Promise<void>;
}
const NOMBRE_APP: Record<AbrirEnOffice['esquema'], string> = { 'ms-word': 'Word', 'ms-excel': 'Excel', 'ms-powerpoint': 'PowerPoint' };

export function abrirEnOffice(o: AbrirEnOffice): Promise<boolean> {
  return new Promise((resolve) => {
    let hecho = false;
    const alPerderFoco = () => {
      if (!hecho) { hecho = true; quitar(); resolve(true); return; }
      quitar(); window.dispatchEvent(new Event(EVENTO_CONECTOR_OK));
    };
    const quitar = () => {
      window.removeEventListener('blur', alPerderFoco);
      document.removeEventListener('visibilitychange', alPerderFoco);
      clearTimeout(espera); clearTimeout(tarde);
    };
    window.addEventListener('blur', alPerderFoco);
    document.addEventListener('visibilitychange', alPerderFoco);
    // Si Office no sale (no instalado, o el navegador aún pregunta), se avisa.
    const espera = window.setTimeout(() => {
      if (hecho) return;
      hecho = true;
      window.dispatchEvent(new CustomEvent(EVENTO_FALTA_CONECTOR, { detail: { nombre: o.nombre, descargar: o.descargar, office: NOMBRE_APP[o.esquema] } }));
      resolve(false);
    }, 9000);
    const tarde = window.setTimeout(quitar, 20000);
    const a = document.createElement('a');
    a.href = `${o.esquema}:ofe|u|${o.url}`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });
}
