// Sombra en el borde de las listas que tienen más contenido (29/12/2026).
//
// Desde que no se ven las barras de desplazamiento, no había forma de saber
// que una lista seguía por abajo (o por un lado). Ahora el borde por el que
// queda contenido se difumina un poco: en cuanto llegas al final, desaparece.
//
// Se hace con una máscara (mask-image) y no con una sombra pintada encima, para
// que valga igual en modo claro y oscuro y sobre cualquier fondo. La máscara
// la pone index.css a partir de dos variables por eje (--dm-fa/--dm-fb arriba y
// abajo, --dm-fi/--dm-fd izquierda y derecha) que se calculan aquí.
//
// Para que una zona concreta no lleve sombra: atributo data-sin-sombra en esa
// misma zona (las listas de dentro sí la llevan). Se usa en el contenedor
// principal de cada página: ahí el final de la página ya se entiende solo.

const SELECTOR = [
  '[class*="overflow-y-auto"]', '[class*="overflow-auto"]', '[class*="overflow-y-scroll"]',
  '[class*="overflow-scroll"]', '[class*="overflow-x-auto"]', '[class*="overflow-x-scroll"]',
  '.dm-lista', '[style*="overflow"]',
].join(',');
const TAM = 22; // px del difuminado

const vigilados = new Set<HTMLElement>();

function actualizar(el: HTMLElement) {
  if (!el.isConnected) { vigilados.delete(el); return; }
  const cs = getComputedStyle(el);
  const puedeY = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2;
  const puedeX = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2;
  if (!puedeY && !puedeX) {
    if (el.classList.contains('dm-desliza')) el.classList.remove('dm-desliza', 'dm-desliza-y', 'dm-desliza-x');
    return;
  }
  el.classList.add('dm-desliza');
  el.classList.toggle('dm-desliza-y', puedeY);
  el.classList.toggle('dm-desliza-x', puedeX);
  // Con cabecera fija (tablas con thead sticky) no se difumina arriba: se
  // vería la cabecera medio borrada.
  const cabeceraFija = !!el.querySelector(':scope > .sticky, :scope > * > .sticky, thead.sticky, thead .sticky, [class*="sticky top-0"]');
  const cuanto = (x: number) => `${Math.max(0, Math.min(TAM, x))}px`;
  if (puedeY) {
    const arriba = el.scrollTop;
    const abajo = el.scrollHeight - el.clientHeight - el.scrollTop;
    el.style.setProperty('--dm-fa', cabeceraFija ? '0px' : cuanto(arriba));
    el.style.setProperty('--dm-fb', cuanto(abajo));
  }
  if (puedeX) {
    const izq = Math.abs(el.scrollLeft);
    const der = el.scrollWidth - el.clientWidth - izq;
    el.style.setProperty('--dm-fi', cuanto(izq));
    el.style.setProperty('--dm-fd', cuanto(der));
  }
}

let programado = false;
function revisarTodo() {
  if (programado) return;
  programado = true;
  requestAnimationFrame(() => {
    programado = false;
    document.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
      if (el === document.body || el === document.documentElement) return;
      if (el.hasAttribute('data-sin-sombra') || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return;
      if (!vigilados.has(el)) { vigilados.add(el); observadorTam?.observe(el); }
      actualizar(el);
    });
    vigilados.forEach((el) => { if (!el.isConnected) { vigilados.delete(el); observadorTam?.unobserve(el); } });
  });
}

let observadorTam: ResizeObserver | null = null;
let instalado = false;

export function instalarSombrasDesplazamiento() {
  if (instalado || typeof window === 'undefined') return;
  instalado = true;
  observadorTam = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver((entradas) => { for (const e of entradas) actualizar(e.target as HTMLElement); })
    : null;
  // Al desplazar, solo se recalcula la lista que se mueve.
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (el instanceof HTMLElement && el.classList.contains('dm-desliza')) actualizar(el);
  }, { capture: true, passive: true });
  // Listas que aparecen, crecen o cambian de contenido. Con un temporizador
  // corto para no recalcular en cada letra que pinta React.
  let t: number | undefined;
  new MutationObserver(() => {
    window.clearTimeout(t);
    t = window.setTimeout(revisarTodo, 120);
  }).observe(document.body, { childList: true, subtree: true });
  window.addEventListener('resize', revisarTodo, { passive: true });
  revisarTodo();
}
