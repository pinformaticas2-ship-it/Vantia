// Ventanas emergentes y menús que se van con una animación suave (28/12/2026).
// Al abrir ya entraban con animación (index.css, «dmc-*-entra»); al cerrar
// desaparecían de golpe. Como React las quita del todo al cerrarlas, aquí se
// vigila qué se quita y, si es una ventana o un menú de los mismos que se
// animan al entrar, se deja un instante una copia quieta (sin clics, invisible
// para lectores de pantalla) que se desvanece y se quita sola.
// Con «Menos animaciones» o «reducir movimiento» no se hace nada.

const SELECTOR_VELO = '.fixed.inset-0.flex:not(.pointer-events-none):not([class*="animate-"])';
const SELECTOR_MENU = [
  '.absolute.bg-white.border:is(.shadow-lg, .shadow-xl, .shadow-2xl):is(.top-full, .mt-1, .mt-1\\.5, .mt-2, .bottom-full):not([class*="animate-"])',
  '.fixed.bg-white.border:is([class*="shadow-["], .shadow-lg, .shadow-xl, .shadow-2xl):not(.inset-0):not([class*="inset-x"]):not([class*="inset-y"]):not([class*="animate-"]):not(.pointer-events-none)',
  '[role="menu"]:not([class*="animate-"])',
].join(', ');

// Última posición de scroll de lo que hay dentro (al quitarse del documento se pierde).
const scrolls = new WeakMap<Element, number>();

function menosMovimiento(): boolean {
  return document.documentElement.getAttribute('data-movimiento') === 'reducido'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

function tipoDe(el: Element): 'velo' | 'menu' | null {
  try {
    if (el.matches(SELECTOR_VELO) && el.firstElementChild) return 'velo';
    if (el.matches(SELECTOR_MENU)) return 'menu';
  } catch { /* selector no soportado */ }
  return null;
}

/** La copia conserva lo escrito en los campos y por dónde iba el scroll. */
function copiar(original: Element): HTMLElement {
  const copia = original.cloneNode(true) as HTMLElement;
  const o = [original, ...Array.from(original.querySelectorAll('*'))];
  const c = [copia, ...Array.from(copia.querySelectorAll('*'))];
  for (let i = 0; i < o.length && i < c.length; i++) {
    const a = o[i] as any, b = c[i] as any;
    if ((a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) && a.type !== 'file') b.value = a.value;
    if (a instanceof HTMLSelectElement) b.value = a.value;
  }
  return copia;
}

function ponerScrolls(original: Element, copia: Element) {
  const o = [original, ...Array.from(original.querySelectorAll('*'))];
  const c = [copia, ...Array.from(copia.querySelectorAll('*'))];
  for (let i = 0; i < o.length && i < c.length; i++) {
    const top = scrolls.get(o[i]);
    if (top) (c[i] as HTMLElement).scrollTop = top;
  }
}

function despedir(original: HTMLElement, tipo: 'velo' | 'menu', padre: Node, siguiente: Node | null) {
  const copia = copiar(original);
  copia.setAttribute('aria-hidden', 'true');
  copia.setAttribute('inert', '');
  copia.dataset.saliendo = '1';
  copia.style.pointerEvents = 'none';
  // Un menú absoluto necesita a su padre de siempre; una ventana fija vale en <body>.
  const destino = padre.isConnected ? padre : (tipo === 'velo' || original.classList.contains('fixed') ? document.body : null);
  if (!destino) return;
  destino.insertBefore(copia, destino === padre && siguiente && siguiente.parentNode === padre ? siguiente : null);
  ponerScrolls(original, copia);
  const quitar = () => copia.remove();
  if (tipo === 'velo') {
    const panel = copia.firstElementChild as HTMLElement | null;
    panel?.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(4px) scale(0.98)' }], { duration: 150, easing: 'ease-in', fill: 'forwards' });
    const a = copia.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = quitar; a.oncancel = quitar;
  } else {
    const a = copia.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-3px) scale(0.98)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' });
    a.onfinish = quitar; a.oncancel = quitar;
  }
  window.setTimeout(quitar, 400);
}

let instalado = false;
export function instalarCierreSuave() {
  if (instalado || typeof MutationObserver === 'undefined' || !document.body) return;
  instalado = true;
  document.addEventListener('scroll', (e) => {
    const t = e.target;
    if (t instanceof Element && t.scrollTop) scrolls.set(t, t.scrollTop);
  }, { capture: true, passive: true });

  new MutationObserver((cambios) => {
    if (menosMovimiento()) return;
    // Si en el mismo cambio se pone otra igual en el mismo sitio (se ha vuelto
    // a pintar, no se ha cerrado), no hay despedida.
    const anadidos = new Map<Node, Set<string>>();
    for (const m of cambios) for (const n of Array.from(m.addedNodes)) {
      if (n instanceof HTMLElement && !n.dataset.saliendo) {
        const t = tipoDe(n); if (t) { const s = anadidos.get(m.target) || new Set(); s.add(t); anadidos.set(m.target, s); }
      }
    }
    for (const m of cambios) {
      for (const n of Array.from(m.removedNodes)) {
        if (!(n instanceof HTMLElement) || n.dataset.saliendo || n.dataset.pastilla) continue;
        const tipo = tipoDe(n);
        if (!tipo || anadidos.get(m.target)?.has(tipo)) continue;
        try { despedir(n, tipo, m.target, m.nextSibling); } catch { /* nada: se cierra sin animación */ }
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
}
