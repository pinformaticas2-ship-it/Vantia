// Controles propios en vez de los del navegador (29/12/2026).
//
// Sin tocar cada pantalla: se escuchan los clics en toda la app y, en lugar
// de la lista de Windows/Chrome, se abre una nuestra.
// - Desplegables (<select>): lista con la opción marcada, buscador si hay
//   muchas, teclado (flechas, Intro, Esc, letras).
// - Fechas y horas (<input type="date|datetime-local|time">): calendario y
//   lista de horas propios. Se sigue pudiendo escribir la fecha a mano.
// - Etiquetas al pasar el ratón (title="…"): recuadro propio.
// El valor se cambia como si lo hubiera elegido la persona (eventos input y
// change), así que React y los formularios funcionan igual que antes.
// Para dejar uno con el del navegador: data-nativo en él o en un padre.

import { t, locale } from './i18n';

const SETTER_SELECT_INDEX = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex')!.set!;
const SETTER_INPUT = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;

type Abierto = { cerrar: () => void; dueno: HTMLElement; pop: HTMLElement };
let abierto: Abierto | null = null;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, clase = '', texto?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (clase) e.className = clase;
  if (texto != null) e.textContent = texto;
  return e;
}

function avisarCambio(inp: HTMLElement) {
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function nativo(e: Element) { return !!e.closest('[data-nativo]'); }

// ── Ventanita flotante común ───────────────────────────────────────────────
function abrirPop(dueno: HTMLElement, pop: HTMLElement, alCerrar?: () => void, anchoMin = true): Abierto {
  abierto?.cerrar();
  pop.classList.add('dm-pop');
  pop.style.position = 'fixed';
  pop.style.visibility = 'hidden';
  // Que los «clic fuera» de los modales no lo cuenten como fuera.
  for (const ev of ['mousedown', 'pointerdown', 'touchstart', 'click', 'mouseup']) pop.addEventListener(ev, (e) => e.stopPropagation());
  document.body.appendChild(pop);
  let ult = '';
  const colocar = () => {
    const r = dueno.getBoundingClientRect();
    const clave = `${r.left},${r.top},${r.width},${r.height},${innerWidth},${innerHeight}`;
    if (clave === ult) return; ult = clave;
    const m = 8;
    if (anchoMin) pop.style.minWidth = `${Math.round(r.width)}px`;
    pop.style.maxHeight = '';
    const alto = Math.min(pop.scrollHeight + 2, 340);
    const abajo = innerHeight - r.bottom - m, arriba = r.top - m;
    const haciaArriba = alto > abajo && arriba > abajo;
    const disponible = Math.max(120, (haciaArriba ? arriba : abajo) - 6);
    pop.style.maxHeight = `${Math.min(340, disponible)}px`;
    const h = Math.min(alto, disponible);
    const w = pop.offsetWidth;
    pop.style.left = `${Math.round(Math.min(Math.max(m, r.left), innerWidth - w - m))}px`;
    pop.style.top = `${Math.round(haciaArriba ? r.top - 6 - h : r.bottom + 6)}px`;
    pop.style.transformOrigin = haciaArriba ? 'bottom' : 'top';
  };
  colocar();
  pop.style.visibility = '';
  pop.classList.add('dm-pop-entra');
  // Sigue al campo si se desplaza la página o un panel; se cierra si desaparece.
  let raf = 0;
  const vigilar = () => {
    if (!dueno.isConnected || dueno.getClientRects().length === 0) { cerrar(); return; }
    colocar();
    raf = requestAnimationFrame(vigilar);
  };
  raf = requestAnimationFrame(vigilar);
  const fuera = (e: Event) => {
    const tg = e.target as Node;
    if (pop.contains(tg) || dueno.contains(tg)) return;
    cerrar();
  };
  document.addEventListener('mousedown', fuera, true);
  document.addEventListener('touchstart', fuera, true);
  window.addEventListener('blur', cerrarSiVentana);
  function cerrarSiVentana() { cerrar(); }
  let hecho = false;
  function cerrar() {
    if (hecho) return; hecho = true;
    cancelAnimationFrame(raf);
    document.removeEventListener('mousedown', fuera, true);
    document.removeEventListener('touchstart', fuera, true);
    window.removeEventListener('blur', cerrarSiVentana);
    if (abierto?.pop === pop) abierto = null;
    alCerrar?.();
    pop.classList.add('dm-pop-sale');
    setTimeout(() => pop.remove(), 120);
  }
  abierto = { cerrar, dueno, pop };
  return abierto;
}

// ── Desplegables ───────────────────────────────────────────────────────────
function selectPropio(s: Element | null): s is HTMLSelectElement {
  return s instanceof HTMLSelectElement && !s.multiple && s.size <= 1 && !s.disabled && !nativo(s);
}

const normal = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function abrirSelect(sel: HTMLSelectElement) {
  if (abierto?.dueno === sel) { abierto.cerrar(); return; }
  const pop = el('div', 'dm-lista');
  pop.setAttribute('role', 'listbox');
  type Item = { opt: HTMLOptionElement; nodo: HTMLElement; grupo: HTMLElement | null };
  const items: Item[] = [];
  const cuerpo = el('div', 'dm-lista-cuerpo');
  const pintarOpcion = (opt: HTMLOptionElement, grupo: HTMLElement | null) => {
    if (opt.hidden) return;
    const n = el('div', 'dm-opcion');
    n.setAttribute('role', 'option');
    const marcada = opt.index === sel.selectedIndex;
    n.setAttribute('aria-selected', String(marcada));
    if (marcada) n.classList.add('dm-marcada');
    if (opt.disabled) n.classList.add('dm-desactivada');
    const tx = el('span', 'dm-opcion-texto', opt.text || '\u00a0');
    if (opt.value === '' && items.length === 0) n.classList.add('dm-vacia');
    n.appendChild(tx);
    n.addEventListener('mousemove', () => activar(items.findIndex((i) => i.nodo === n), false));
    n.addEventListener('click', () => elegir(opt));
    items.push({ opt, nodo: n, grupo });
    cuerpo.appendChild(n);
  };
  for (const hijo of Array.from(sel.children)) {
    if (hijo instanceof HTMLOptGroupElement) {
      const g = el('div', 'dm-grupo', hijo.label);
      cuerpo.appendChild(g);
      for (const o of Array.from(hijo.children)) if (o instanceof HTMLOptionElement) pintarOpcion(o, g);
    } else if (hijo instanceof HTMLOptionElement) pintarOpcion(hijo, null);
  }
  let buscador: HTMLInputElement | null = null;
  if (items.length > 10) {
    const caja = el('div', 'dm-buscador');
    buscador = el('input');
    buscador.type = 'text';
    buscador.placeholder = t('Buscar…');
    buscador.setAttribute('autocomplete', 'off');
    caja.appendChild(buscador);
    pop.appendChild(caja);
    const vacio = el('div', 'dm-sin', t('Sin resultados'));
    vacio.style.display = 'none';
    buscador.addEventListener('input', () => {
      const q = normal(buscador!.value.trim());
      let visibles = 0;
      const gruposConAlgo = new Set<HTMLElement>();
      for (const it of items) {
        const ok = !q || normal(it.opt.text).includes(q);
        it.nodo.style.display = ok ? '' : 'none';
        if (ok) { visibles++; if (it.grupo) gruposConAlgo.add(it.grupo); }
      }
      cuerpo.querySelectorAll<HTMLElement>('.dm-grupo').forEach((g) => { g.style.display = !q || gruposConAlgo.has(g) ? '' : 'none'; });
      vacio.style.display = visibles ? 'none' : '';
      activar(items.findIndex((i) => i.nodo.style.display !== 'none' && !i.opt.disabled), true);
    });
    cuerpo.appendChild(vacio);
  }
  pop.appendChild(cuerpo);

  let activo = -1;
  function activar(i: number, desplazar: boolean) {
    if (activo >= 0) items[activo]?.nodo.classList.remove('dm-activa');
    activo = i;
    const it = items[i];
    if (!it) return;
    it.nodo.classList.add('dm-activa');
    if (desplazar) it.nodo.scrollIntoView({ block: 'nearest' });
  }
  function elegir(opt: HTMLOptionElement) {
    if (opt.disabled) return;
    const cambia = opt.index !== sel.selectedIndex;
    ab.cerrar();
    sel.focus({ preventScroll: true });
    if (cambia) { SETTER_SELECT_INDEX.call(sel, opt.index); avisarCambio(sel); }
  }
  const visible = (i: number) => items[i] && items[i].nodo.style.display !== 'none' && !items[i].opt.disabled;
  const mover = (d: number) => {
    let i = activo;
    for (let k = 0; k < items.length; k++) { i = (i + d + items.length) % items.length; if (visible(i)) { activar(i, true); return; } }
  };
  let tecleado = '', tTecleo = 0;
  const teclas = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); mover(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1); }
    else if (e.key === 'Home' && !buscador) { e.preventDefault(); activo = -1; mover(1); }
    else if (e.key === 'End' && !buscador) { e.preventDefault(); activo = items.length; mover(-1); }
    else if (e.key === 'Enter' || (e.key === ' ' && !buscador)) { e.preventDefault(); const it = items[activo]; if (it) elegir(it.opt); else ab.cerrar(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); ab.cerrar(); sel.focus({ preventScroll: true }); }
    else if (e.key === 'Tab') { ab.cerrar(); }
    else if (!buscador && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      clearTimeout(tTecleo); tecleado += normal(e.key); tTecleo = window.setTimeout(() => { tecleado = ''; }, 700);
      const i = items.findIndex((it) => !it.opt.disabled && normal(it.opt.text).startsWith(tecleado));
      if (i >= 0) activar(i, true);
    }
  };
  window.addEventListener('keydown', teclas, true);
  const ab = abrirPop(sel, pop, () => window.removeEventListener('keydown', teclas, true));
  const ini = items.findIndex((i) => i.opt.index === sel.selectedIndex);
  activar(ini >= 0 ? ini : items.findIndex((_, i) => visible(i)), false);
  if (ini >= 0) {
    // La marcada, a la vista y más o menos en medio.
    const n = items[ini].nodo;
    cuerpo.scrollTop = Math.max(0, n.offsetTop - cuerpo.clientHeight / 2 + n.offsetHeight / 2);
  }
  if (buscador) setTimeout(() => buscador!.focus({ preventScroll: true }), 0);
}

// ── Fechas y horas ─────────────────────────────────────────────────────────
const TIPOS_FECHA = new Set(['date', 'datetime-local', 'time']);
function fechaPropia(x: Element | null): x is HTMLInputElement {
  return x instanceof HTMLInputElement && TIPOS_FECHA.has(x.type) && !x.disabled && !x.readOnly && !nativo(x);
}

const dos = (n: number) => String(n).padStart(2, '0');
const aISO = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
function leerISO(v: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v || '');
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d.getTime()) ? null : d;
}

function poner(inp: HTMLInputElement, v: string) {
  if (inp.value === v) return;
  SETTER_INPUT.call(inp, v);
  avisarCambio(inp);
}

function abrirCalendario(inp: HTMLInputElement) {
  if (abierto?.dueno === inp) return;
  const conHora = inp.type === 'datetime-local';
  const elegida = () => leerISO(inp.value);
  const hoy = new Date();
  const min = leerISO(inp.min), max = leerISO(inp.max);
  const base = elegida() || (min && min > hoy ? min : hoy);
  let vista = new Date(base.getFullYear(), base.getMonth(), 1);

  const pop = el('div', 'dm-calendario');
  const cab = el('div', 'dm-cal-cab');
  const atras = el('button', 'dm-cal-flecha', '‹'); atras.type = 'button'; atras.setAttribute('aria-label', t('Mes anterior'));
  const titulo = el('div', 'dm-cal-titulo');
  const alante = el('button', 'dm-cal-flecha', '›'); alante.type = 'button'; alante.setAttribute('aria-label', t('Mes siguiente'));
  cab.append(atras, titulo, alante);
  const semana = el('div', 'dm-cal-semana');
  const fmtDia = new Intl.DateTimeFormat(locale(), { weekday: 'narrow' });
  for (let i = 0; i < 7; i++) semana.appendChild(el('span', '', fmtDia.format(new Date(2024, 0, 1 + i)))); // 1/1/2024 fue lunes
  const rejilla = el('div', 'dm-cal-rejilla');
  pop.append(cab, semana, rejilla);

  let hora: HTMLInputElement | null = null;
  if (conHora) {
    const fila = el('label', 'dm-cal-hora');
    fila.appendChild(el('span', '', t('Hora')));
    hora = el('input');
    hora.type = 'text'; hora.inputMode = 'numeric'; hora.placeholder = '09:00'; hora.maxLength = 5;
    hora.value = (inp.value.split('T')[1] || '').slice(0, 5);
    fila.appendChild(hora);
    pop.appendChild(fila);
    const aplicarHora = () => {
      const m = /^(\d{1,2})[:.,h ]?(\d{2})?$/.exec(hora!.value.trim());
      if (!m || +m[1] > 23 || +(m[2] || 0) > 59) { hora!.classList.add('dm-mal'); return; }
      hora!.classList.remove('dm-mal');
      const hhmm = `${dos(+m[1])}:${dos(+(m[2] || 0))}`;
      hora!.value = hhmm;
      poner(inp, `${aISO(elegida() || hoy)}T${hhmm}`);
      pintar();
    };
    hora.addEventListener('change', aplicarHora);
    hora.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); aplicarHora(); ab.cerrar(); } });
  }

  const pie = el('div', 'dm-cal-pie');
  const bHoy = el('button', 'dm-cal-boton', t('Hoy')); bHoy.type = 'button';
  pie.appendChild(bHoy);
  if (!inp.required) {
    const bQuitar = el('button', 'dm-cal-boton dm-cal-quitar', t('Quitar fecha')); bQuitar.type = 'button';
    bQuitar.addEventListener('click', () => { poner(inp, ''); ab.cerrar(); });
    pie.appendChild(bQuitar);
  }
  if (conHora) {
    const bListo = el('button', 'dm-cal-boton dm-cal-listo', t('Listo')); bListo.type = 'button';
    bListo.addEventListener('click', () => { if (hora && hora.value) hora.dispatchEvent(new Event('change')); ab.cerrar(); });
    pie.appendChild(bListo);
  }
  pop.appendChild(pie);

  const fmtMes = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' });
  const fuera = (d: Date) => (min && d < min) || (max && d > max);
  const elegirDia = (d: Date) => {
    if (fuera(d)) return;
    if (conHora) {
      const hh = /^\d{2}:\d{2}$/.test(hora?.value || '') ? hora!.value : '09:00';
      if (hora) hora.value = hh;
      poner(inp, `${aISO(d)}T${hh}`);
      pintar();
    } else { poner(inp, aISO(d)); ab.cerrar(); inp.focus({ preventScroll: true }); }
  };
  bHoy.addEventListener('click', () => { vista = new Date(hoy.getFullYear(), hoy.getMonth(), 1); elegirDia(new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())); });
  function pintar() {
    const tx = fmtMes.format(vista);
    titulo.textContent = tx.charAt(0).toUpperCase() + tx.slice(1);
    rejilla.textContent = '';
    const sel = elegida();
    const desfase = (vista.getDay() + 6) % 7;
    const inicio = new Date(vista.getFullYear(), vista.getMonth(), 1 - desfase);
    for (let i = 0; i < 42; i++) {
      const d = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i);
      const b = el('button', 'dm-cal-dia', String(d.getDate()));
      b.type = 'button';
      if (d.getMonth() !== vista.getMonth()) b.classList.add('dm-otro-mes');
      if (aISO(d) === aISO(hoy)) b.classList.add('dm-hoy');
      if (sel && aISO(d) === aISO(sel)) b.classList.add('dm-elegido');
      if (fuera(d)) { b.disabled = true; }
      b.addEventListener('click', () => elegirDia(d));
      rejilla.appendChild(b);
    }
  }
  atras.addEventListener('click', () => { vista = new Date(vista.getFullYear(), vista.getMonth() - 1, 1); pintar(); });
  alante.addEventListener('click', () => { vista = new Date(vista.getFullYear(), vista.getMonth() + 1, 1); pintar(); });
  pintar();
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); ab.cerrar(); } };
  window.addEventListener('keydown', esc, true);
  // Si se escribe la fecha a mano, el calendario la sigue.
  const alEscribir = () => { const d = elegida(); if (d) vista = new Date(d.getFullYear(), d.getMonth(), 1); pintar(); };
  inp.addEventListener('input', alEscribir);
  const ab = abrirPop(inp, pop, () => { window.removeEventListener('keydown', esc, true); inp.removeEventListener('input', alEscribir); }, false);
}

function abrirHoras(inp: HTMLInputElement) {
  if (abierto?.dueno === inp) return;
  const pop = el('div', 'dm-lista dm-horas');
  const cuerpo = el('div', 'dm-lista-cuerpo');
  pop.appendChild(cuerpo);
  const actual = (inp.value || '').slice(0, 5);
  let marcado: HTMLElement | null = null, cercano: HTMLElement | null = null;
  const [ah, am] = actual.split(':').map(Number);
  const minActual = isNaN(ah) ? 9 * 60 : ah * 60 + (am || 0);
  let mejor = Infinity;
  for (let m = 0; m < 24 * 60; m += 15) {
    const v = `${dos(Math.floor(m / 60))}:${dos(m % 60)}`;
    if ((inp.min && v < inp.min.slice(0, 5)) || (inp.max && v > inp.max.slice(0, 5))) continue;
    const n = el('div', 'dm-opcion', v);
    if (v === actual) { n.classList.add('dm-marcada'); marcado = n; }
    if (Math.abs(m - minActual) < mejor) { mejor = Math.abs(m - minActual); cercano = n; }
    n.addEventListener('click', () => { poner(inp, v); ab.cerrar(); inp.focus({ preventScroll: true }); });
    cuerpo.appendChild(n);
  }
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); ab.cerrar(); } };
  window.addEventListener('keydown', esc, true);
  const ab = abrirPop(inp, pop, () => window.removeEventListener('keydown', esc, true));
  const ver = marcado || cercano;
  if (ver) cuerpo.scrollTop = Math.max(0, ver.offsetTop - cuerpo.clientHeight / 2 + ver.offsetHeight / 2);
}

function abrirFecha(inp: HTMLInputElement) {
  if (inp.type === 'time') abrirHoras(inp); else abrirCalendario(inp);
}

// ── Etiquetas al pasar el ratón ───────────────────────────────────────────
let tip: HTMLElement | null = null;
let tipDueno: HTMLElement | null = null;
let tipTimer = 0, tipRaf = 0, tipUltimoVisto = 0, ultimoToque = 0;

function devolverTitulo(e: HTMLElement) {
  const tt = e.dataset.tituloPropio;
  if (tt != null && !e.hasAttribute('title')) e.setAttribute('title', tt);
  delete e.dataset.tituloPropio;
}

function ocultarTip() {
  clearTimeout(tipTimer); cancelAnimationFrame(tipRaf);
  if (tip?.classList.contains('dm-tip-visible')) tipUltimoVisto = Date.now();
  tip?.classList.remove('dm-tip-visible');
  if (tipDueno) devolverTitulo(tipDueno);
  tipDueno = null;
}

function mostrarTip() {
  const d = tipDueno;
  if (!d || !d.isConnected) { ocultarTip(); return; }
  const texto = d.dataset.tituloPropio || '';
  if (!texto.trim()) return;
  if (!tip) { tip = el('div', 'dm-tip'); tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
  tip.textContent = texto;
  tip.style.left = '0px'; tip.style.top = '0px';
  const r = d.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, m = 6;
  const arriba = r.top - h - 8 >= m;
  tip.style.left = `${Math.round(Math.min(Math.max(m, r.left + r.width / 2 - w / 2), innerWidth - w - m))}px`;
  tip.style.top = `${Math.round(arriba ? r.top - h - 8 : Math.min(r.bottom + 8, innerHeight - h - m))}px`;
  tip.dataset.lado = arriba ? 'arriba' : 'abajo';
  tip.classList.add('dm-tip-visible');
  const vigilar = () => { if (!tipDueno || !tipDueno.isConnected) { ocultarTip(); return; } tipRaf = requestAnimationFrame(vigilar); };
  tipRaf = requestAnimationFrame(vigilar);
}

function alEntrar(e: MouseEvent) {
  if (Date.now() - ultimoToque < 800) return;
  const tg = e.target as Element | null;
  if (!tg || !(tg instanceof Element)) return;
  const d = tg.closest<HTMLElement>('[title], [data-titulo-propio]');
  if (d === tipDueno) {
    // React ha vuelto a poner el title (texto nuevo): se recoge otra vez.
    if (d && d.hasAttribute('title')) { d.dataset.tituloPropio = d.getAttribute('title') || ''; d.removeAttribute('title'); if (tip?.classList.contains('dm-tip-visible')) mostrarTip(); }
    return;
  }
  ocultarTip();
  if (!d || !(d instanceof HTMLElement) || nativo(d) || d.closest('svg')) return;
  const texto = d.getAttribute('title') ?? d.dataset.tituloPropio ?? '';
  if (!texto.trim()) return;
  d.dataset.tituloPropio = texto;
  d.removeAttribute('title');
  tipDueno = d;
  // Si acaba de verse otra etiqueta, la siguiente sale al momento.
  tipTimer = window.setTimeout(mostrarTip, Date.now() - tipUltimoVisto < 600 ? 0 : 450);
}

// ── Instalación ────────────────────────────────────────────────────────────
let instalado = false;
export function instalarControlesPropios() {
  if (instalado || typeof document === 'undefined') return;
  instalado = true;

  document.addEventListener('mousedown', (e) => {
    ocultarTip();
    if (e.button !== 0) return;
    const tg = e.target as Element;
    if (!(tg instanceof Element)) return;
    const sel = tg.closest('select');
    if (selectPropio(sel)) {
      e.preventDefault(); // sin la lista del navegador
      sel.focus({ preventScroll: true });
      abrirSelect(sel);
    }
  }, true);

  document.addEventListener('touchend', (e) => {
    ultimoToque = Date.now();
    const tg = e.target as Element;
    if (!(tg instanceof Element)) return;
    const sel = tg.closest('select');
    if (selectPropio(sel) && e.cancelable) {
      e.preventDefault();
      sel.focus({ preventScroll: true });
      abrirSelect(sel);
    }
  }, { capture: true, passive: false });
  document.addEventListener('touchstart', () => { ultimoToque = Date.now(); ocultarTip(); }, { capture: true, passive: true });

  document.addEventListener('click', (e) => {
    const tg = e.target as Element;
    if (!(tg instanceof Element)) return;
    const inp = tg.closest('input');
    if (fechaPropia(inp)) abrirFecha(inp);
  }, true);

  document.addEventListener('keydown', (e) => {
    ocultarTip();
    const tg = e.target as Element;
    if (selectPropio(tg) && !abierto && (e.key === ' ' || e.key === 'Enter' || e.key === 'F4' || (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')))) {
      e.preventDefault(); abrirSelect(tg);
    } else if (fechaPropia(tg) && !abierto && (e.key === 'F4' || (e.altKey && e.key === 'ArrowDown') || (e.key === ' ' && tg.type !== 'text'))) {
      e.preventDefault(); abrirFecha(tg);
    }
  }, true);

  // Si algo pide el calendario del navegador, sale el nuestro.
  const showPicker = HTMLInputElement.prototype.showPicker;
  if (showPicker) {
    HTMLInputElement.prototype.showPicker = function (this: HTMLInputElement) {
      if (fechaPropia(this)) { abrirFecha(this); return; }
      return showPicker.call(this);
    };
  }

  document.addEventListener('mouseover', alEntrar, true);
  document.addEventListener('mouseout', (e) => {
    if (tipDueno && !(e.relatedTarget instanceof Node && tipDueno.contains(e.relatedTarget))) ocultarTip();
  }, true);
  window.addEventListener('scroll', ocultarTip, true);
  window.addEventListener('blur', ocultarTip);
}
