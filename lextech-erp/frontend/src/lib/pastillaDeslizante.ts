// Selectores de opciones (Mes / Semana / Día, Lista / Cuadrícula, filtros…):
// al cambiar de opción, la pastilla del botón activo se desliza hasta el nuevo
// en vez de apagarse en uno y encenderse en otro a la vez (23/12/2026).
//
// No hace falta tocar cada pantalla: se vigilan los cambios de clase y, cuando
// un fondo (bg-white, bg-slate-800…) pasa de un botón a otro botón hermano, se
// dibuja durante un instante una pastilla que va del viejo al nuevo. Al acabar
// se quita y el botón vuelve a pintar su propio fondo, así que nada cambia en
// cómo queda la pantalla. Con «Menos animaciones» no se hace nada.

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
    ...sitio(rv),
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

  let hecho = false;
  const fin = () => {
    if (hecho) return; hecho = true;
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
  const anim = pastilla.animate([sitio(rv), sitio(rn)], { duration: DURACION, easing: CURVA, fill: 'forwards' });
  anim.onfinish = fin;
  anim.oncancel = fin;
  window.setTimeout(fin, DURACION + 200);
}

let instalado = false;
export function instalarPastillaDeslizante() {
  if (instalado || typeof MutationObserver === 'undefined' || !document.body) return;
  instalado = true;
  new MutationObserver((cambios) => {
    if (menosMovimiento()) return;
    // Por cada padre: qué botón ha ganado un fondo y cuál lo ha perdido.
    const porPadre = new Map<HTMLElement, { gana: Map<string, HTMLElement>; pierde: Map<string, HTMLElement> }>();
    for (const m of cambios) {
      const el = m.target as Element;
      if (m.attributeName !== 'class' || !esBoton(el)) continue;
      // El menú lateral cambia con la página entera: ahí no se desliza nada.
      if (/erp-sidebar/.test(m.oldValue || '') || /erp-sidebar/.test(el.getAttribute('class') || '')) continue;
      const padre = el.parentElement;
      if (!padre || padre.children.length < 2 || padre.children.length > MAX_BOTONES + 1) continue;
      const antes = fondos(m.oldValue || '');
      const ahora = fondos(el.className && typeof el.className === 'string' ? el.className : el.getAttribute('class') || '');
      let g = porPadre.get(padre);
      for (const c of ahora) if (!antes.has(c)) { g ??= { gana: new Map(), pierde: new Map() }; g.gana.set(c, el); }
      for (const c of antes) if (!ahora.has(c)) { g ??= { gana: new Map(), pierde: new Map() }; g.pierde.set(c, el); }
      if (g) porPadre.set(padre, g);
    }
    for (const [padre, { gana, pierde }] of porPadre) {
      for (const [clase, nuevo] of gana) {
        const viejo = pierde.get(clase);
        if (viejo && viejo !== nuevo && padre.isConnected) { animar(padre, viejo, nuevo); break; }
      }
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
}
