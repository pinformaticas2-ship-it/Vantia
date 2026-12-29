// Selectores de opciones (Mes / Semana / Día, Lista / Cuadrícula, filtros…):
// al cambiar de opción, la pastilla del botón activo se desliza hasta el nuevo
// en vez de apagarse en uno y encenderse en otro a la vez (23/12/2026).
//
// No hace falta tocar cada pantalla: se vigilan los cambios de clase y, cuando
// un fondo (bg-white, bg-slate-800…) pasa de un botón a otro botón hermano, se
// dibuja durante un instante una pastilla que va del viejo al nuevo. Al acabar
// se quita y el botón vuelve a pintar su propio fondo, así que nada cambia en
// cómo queda la pantalla. Con «Menos animaciones» no se hace nada.
// 28/12/2026: lo mismo con las pestañas de raya: si el color del borde de
// abajo (border-red-600…) pasa de una pestaña a otra, la raya se desliza.

const DURACION = 260;
const CURVA = 'cubic-bezier(0.3, 0.7, 0.2, 1)';
const MAX_BOTONES = 10;

type Guardado = { el: HTMLElement; props: Record<string, string> };
const enCurso = new WeakMap<HTMLElement, () => void>();

function menosMovimiento(): boolean {
  return document.documentElement.getAttribute('data-movimiento') === 'reducido'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function esBoton(el: Element): el is HTMLElement {
  return el instanceof HTMLElement && (el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'radio');
}

// Fondos «de verdad» (no hover:, no focus:, no transparentes).
function fondos(clases: string): Set<string> {
  const s = new Set<string>();
  for (const c of clases.split(/\s+/)) {
    if (/^bg-(?!transparent|none|opacity|gradient|clip|origin|fixed|local|scroll|cover|contain|center|no-repeat|repeat)/.test(c) && !c.includes(':')) s.add(c);
  }
  return s;
}

// Colores de borde (border-red-600, border-slate-900/50…), no anchos ni estilos.
function bordes(clases: string): Set<string> {
  const s = new Set<string>();
  for (const c of clases.split(/\s+/)) {
    if (c.includes(':')) continue;
    if (/^border-(black|white|current)$/.test(c) || /^border-[a-z]+-\d{2,3}(\/\d+)?$/.test(c)) s.add(c);
  }
  return s;
}

function ponerEstilo(guardados: Guardado[], el: HTMLElement, props: Record<string, string>) {
  const previo: Record<string, string> = {};
  for (const k of Object.keys(props)) previo[k] = el.style.getPropertyValue(k);
  guardados.push({ el, props: previo });
  for (const [k, v] of Object.entries(props)) el.style.setProperty(k, v);
}

function animar(padre: HTMLElement, viejo: HTMLElement, nuevo: HTMLElement) {
  enCurso.get(padre)?.();
  const rp = padre.getBoundingClientRect();
  const rv = viejo.getBoundingClientRect();
  const rn = nuevo.getBoundingClientRect();
  if (!rv.width || !rn.width || !rp.width) return;
  // Si los botones están lejos (listas largas, filas de una tabla) no se desliza.
  if (Math.abs(rv.left - rn.left) > 700 || Math.abs(rv.top - rn.top) > 400) return;

  // Sin transición para leer el fondo final (con transition-colors, al
  // empezar el cambio el fondo aún es el de antes).
  const guardados: Guardado[] = [];
  ponerEstilo(guardados, nuevo, { transition: 'none' });
  ponerEstilo(guardados, viejo, { transition: 'none' });
  const cs = getComputedStyle(nuevo);
  const fondo = cs.backgroundColor;
  if (!fondo || fondo === 'transparent' || fondo === 'rgba(0, 0, 0, 0)') {
    for (const g of guardados.reverse()) for (const [k, v] of Object.entries(g.props)) { if (v) g.el.style.setProperty(k, v); else g.el.style.removeProperty(k); }
    return;
  }
  const sombra = cs.boxShadow, radio = cs.borderRadius, bEstilo = cs.borderStyle, bAncho = cs.borderWidth, bColor = cs.borderColor;
  if (getComputedStyle(padre).position === 'static') ponerEstilo(guardados, padre, { position: 'relative' });
  const bordeIzq = padre.clientLeft, bordeArr = padre.clientTop;
  const sitio = (r: DOMRect) => ({
    left: `${r.left - rp.left - bordeIzq + padre.scrollLeft}px`,
    top: `${r.top - rp.top - bordeArr + padre.scrollTop}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
  });

  const pastilla = document.createElement('span');
  pastilla.setAttribute('aria-hidden', 'true');
  pastilla.dataset.pastilla = '1';
  Object.assign(pastilla.style, {
    position: 'absolute', margin: '0', pointerEvents: 'none', zIndex: '0', boxSizing: 'border-box',
    background: fondo, boxShadow: sombra, borderRadius: radio,
    borderStyle: bEstilo, borderWidth: bAncho, borderColor: bColor,
    willChange: 'transform',
    ...sitio(rn),
  } as Partial<CSSStyleDeclaration>);

  // Los botones por encima de la pastilla mientras pasa por debajo de ellos.
  for (const hijo of Array.from(padre.children)) {
    if (!(hijo instanceof HTMLElement)) continue;
    const pos = getComputedStyle(hijo).position;
    if (pos === 'static') ponerEstilo(guardados, hijo, { position: 'relative', 'z-index': '1' });
    else if (pos === 'relative' && getComputedStyle(hijo).zIndex === 'auto') ponerEstilo(guardados, hijo, { 'z-index': '1' });
  }
  // El nuevo no pinta su fondo hasta que llega la pastilla; el viejo lo quita ya.
  ponerEstilo(guardados, nuevo, { 'background-color': 'transparent', 'box-shadow': 'none', 'border-color': 'transparent' });
  padre.appendChild(pastilla);

  // Texto: el nuevo conserva el color de «inactivo» hasta que llega la
  // pastilla. Si se pusiera ya «activo» (p. ej. blanco) quedaría blanco sobre
  // blanco durante el recorrido. El viejo pasa a inactivo al momento: siempre
  // se lee, aunque la página esté ocupada pintando la vista nueva.
  const colorNuevo = cs.color, colorViejo = getComputedStyle(viejo).color;
  let colores: (() => void) | null = null;
  if (colorNuevo && colorViejo && colorNuevo !== colorViejo) {
    const prevN = nuevo.style.getPropertyValue('color');
    nuevo.style.setProperty('color', colorViejo);
    const t = window.setTimeout(() => colores?.(), DURACION * 0.7);
    colores = () => {
      colores = null; clearTimeout(t);
      if (prevN) nuevo.style.setProperty('color', prevN); else nuevo.style.removeProperty('color');
    };
  }

  let hecho = false;
  const fin = () => {
    if (hecho) return; hecho = true;
    colores?.();
    enCurso.delete(padre);
    pastilla.remove();
    const volver = (g: Guardado) => { for (const [k, v] of Object.entries(g.props)) { if (v) g.el.style.setProperty(k, v); else g.el.style.removeProperty(k); } };
    const conTransicion = guardados.filter((g) => 'transition' in g.props);
    guardados.filter((g) => !('transition' in g.props)).reverse().forEach(volver);
    // Que el botón recupere su fondo sin transición; luego vuelve la suya.
    void getComputedStyle(nuevo).backgroundColor; void getComputedStyle(viejo).backgroundColor;
    conTransicion.reverse().forEach(volver);
  };
  enCurso.set(padre, fin);
  // El desplazamiento va con transform: el navegador lo anima aparte, así que
  // sigue suave aunque la página esté ocupada pintando la vista nueva (p. ej.
  // Lista → Gantt). El cambio de tamaño va en otra animación.
  const dx = rv.left - rn.left, dy = rv.top - rn.top;
  const anim = pastilla.animate(
    [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0px, 0px)' }],
    { duration: DURACION, easing: CURVA, fill: 'forwards' },
  );
  if (Math.abs(rv.width - rn.width) > 0.5 || Math.abs(rv.height - rn.height) > 0.5) {
    pastilla.animate(
      [{ width: `${rv.width}px`, height: `${rv.height}px` }, { width: `${rn.width}px`, height: `${rn.height}px` }],
      { duration: DURACION, easing: CURVA, fill: 'forwards' },
    );
  }
  anim.onfinish = fin;
  anim.oncancel = fin;
  window.setTimeout(fin, DURACION + 400);
}

// Raya de una pestaña: se dibuja una barra del ancho del borde que va de la
// pestaña vieja a la nueva. Solo si la raya es de 2 px o más (abajo) o hay
// borde arriba (pestañas tipo Instagram).
function animarRaya(padre: HTMLElement, viejo: HTMLElement, nuevo: HTMLElement) {
  enCurso.get(padre)?.();
  const guardados: Guardado[] = [];
  ponerEstilo(guardados, nuevo, { transition: 'none' });
  ponerEstilo(guardados, viejo, { transition: 'none' });
  const deshacer = () => { for (const g of guardados.reverse()) for (const [k, v] of Object.entries(g.props)) { if (v) g.el.style.setProperty(k, v); else g.el.style.removeProperty(k); } };
  const cs = getComputedStyle(nuevo);
  // Solo rayas: con borde por los cuatro lados (muestras de color, tarjetas) no.
  const lados = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
  const abajo = !lados && parseFloat(cs.borderTopWidth) === 0 && parseFloat(cs.borderBottomWidth) >= 2;
  const arriba = !lados && !abajo && parseFloat(cs.borderBottomWidth) === 0 && parseFloat(cs.borderTopWidth) >= 1;
  const color = abajo ? cs.borderBottomColor : cs.borderTopColor;
  const grosor = parseFloat(abajo ? cs.borderBottomWidth : cs.borderTopWidth);
  if ((!abajo && !arriba) || !color || color === 'rgba(0, 0, 0, 0)' || color === 'transparent') { deshacer(); return; }
  const rp = padre.getBoundingClientRect(), rv = viejo.getBoundingClientRect(), rn = nuevo.getBoundingClientRect();
  if (!rv.width || !rn.width || Math.abs(rv.top - rn.top) > 4 || Math.abs(rv.left - rn.left) > 900) { deshacer(); return; }
  if (getComputedStyle(padre).position === 'static') ponerEstilo(guardados, padre, { position: 'relative' });
  const sitio = (r: DOMRect) => ({
    left: `${r.left - rp.left - padre.clientLeft + padre.scrollLeft}px`,
    top: `${(abajo ? r.bottom - grosor : r.top) - rp.top - padre.clientTop + padre.scrollTop}px`,
    width: `${r.width}px`,
  });
  const raya = document.createElement('span');
  raya.setAttribute('aria-hidden', 'true');
  raya.dataset.pastilla = '1';
  Object.assign(raya.style, { position: 'absolute', margin: '0', pointerEvents: 'none', zIndex: '2', height: `${grosor}px`, background: color, borderRadius: `${grosor}px`, willChange: 'transform', ...sitio(rn) } as Partial<CSSStyleDeclaration>);
  ponerEstilo(guardados, nuevo, abajo ? { 'border-bottom-color': 'transparent' } : { 'border-top-color': 'transparent' });
  padre.appendChild(raya);
  let hecho = false;
  const fin = () => {
    if (hecho) return; hecho = true;
    enCurso.delete(padre);
    raya.remove();
    const volver = (g: Guardado) => { for (const [k, v] of Object.entries(g.props)) { if (v) g.el.style.setProperty(k, v); else g.el.style.removeProperty(k); } };
    const conTransicion = guardados.filter((g) => 'transition' in g.props);
    guardados.filter((g) => !('transition' in g.props)).reverse().forEach(volver);
    void getComputedStyle(nuevo).borderBottomColor;
    conTransicion.reverse().forEach(volver);
  };
  enCurso.set(padre, fin);
  const anim = raya.animate([{ transform: `translateX(${rv.left - rn.left}px)` }, { transform: 'translateX(0px)' }], { duration: DURACION, easing: CURVA, fill: 'forwards' });
  if (Math.abs(rv.width - rn.width) > 0.5) raya.animate([{ width: `${rv.width}px` }, { width: `${rn.width}px` }], { duration: DURACION, easing: CURVA, fill: 'forwards' });
  anim.onfinish = fin; anim.oncancel = fin;
  window.setTimeout(fin, DURACION + 400);
}

let instalado = false;
export function instalarPastillaDeslizante() {
  if (instalado || typeof MutationObserver === 'undefined' || !document.body) return;
  instalado = true;
  new MutationObserver((cambios) => {
    if (menosMovimiento()) return;
    // Por cada padre: qué botón ha ganado un fondo y cuál lo ha perdido.
    type Mov = { gana: Map<string, HTMLElement>; pierde: Map<string, HTMLElement>; ganaB: Map<string, HTMLElement>; pierdeB: Map<string, HTMLElement> };
    const porPadre = new Map<HTMLElement, Mov>();
    const nuevoMov = (): Mov => ({ gana: new Map(), pierde: new Map(), ganaB: new Map(), pierdeB: new Map() });
    for (const m of cambios) {
      const el = m.target as Element;
      if (m.attributeName !== 'class' || !esBoton(el)) continue;
      // El menú lateral cambia con la página entera: ahí no se desliza nada.
      if (/erp-sidebar/.test(m.oldValue || '') || /erp-sidebar/.test(el.getAttribute('class') || '')) continue;
      const padre = el.parentElement;
      if (!padre || padre.children.length < 2 || padre.children.length > MAX_BOTONES + 1) continue;
      const clasesAhora = el.className && typeof el.className === 'string' ? el.className : el.getAttribute('class') || '';
      const antes = fondos(m.oldValue || '');
      const ahora = fondos(clasesAhora);
      const antesB = bordes(m.oldValue || '');
      const ahoraB = bordes(clasesAhora);
      let g = porPadre.get(padre);
      for (const c of ahora) if (!antes.has(c)) { g ??= nuevoMov(); g.gana.set(c, el); }
      for (const c of antes) if (!ahora.has(c)) { g ??= nuevoMov(); g.pierde.set(c, el); }
      for (const c of ahoraB) if (!antesB.has(c)) { g ??= nuevoMov(); g.ganaB.set(c, el); }
      for (const c of antesB) if (!ahoraB.has(c)) { g ??= nuevoMov(); g.pierdeB.set(c, el); }
      if (g) porPadre.set(padre, g);
    }
    for (const [padre, { gana, pierde, ganaB, pierdeB }] of porPadre) {
      let hecho = false;
      for (const [clase, nuevo] of gana) {
        const viejo = pierde.get(clase);
        if (viejo && viejo !== nuevo && padre.isConnected) { animar(padre, viejo, nuevo); hecho = true; break; }
      }
      if (hecho) continue;
      for (const [clase, nuevo] of ganaB) {
        const viejo = pierdeB.get(clase);
        if (viejo && viejo !== nuevo && padre.isConnected) { animarRaya(padre, viejo, nuevo); break; }
      }
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
}
