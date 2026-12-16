// Arranque, navegación y estructura general.
import { h, clear, icon, debounce } from './util.js';
import { t } from './i18n.js';
import * as store from './store.js';
import { settingsEvents } from './settings.js';
import * as sync from './sync.js';
import * as searchView from './views/search.js';
import * as detailView from './views/detail.js';
import * as colView from './views/collection.js';
import * as settingsView from './views/settings.js';
import * as printView from './views/print.js';
import * as importView from './views/import.js';
import * as listsView from './views/lists.js';
import * as familyView from './views/family.js';
import { initTvNav } from './tvnav.js';

const view = h('main', { id: 'view' });
let currentRoute = null;
const scrollPos = new Map();
let routeToken = 0;
let freshNav = false;
let pendingScroll = null; // posición que se está recuperando al volver   // navegación desde la barra (empezar de nuevo) frente a «volver» (retomar)
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

function shell() {
  const nav = h('nav', { class: 'nav', 'aria-label': 'CINEMATECA' },
    h('button', { class: 'icon-btn nav-back', id: 'navback', title: t('back') + ' (Alt + ←)', 'aria-label': t('back'), onclick: goBack }, icon('back')),
    h('a', { class: 'brand', href: '#/', onclick: startFresh }, 'CINEMATECA'),
    h('div', { class: 'nav-links' },
      navLink('#/', 'search', t('nav.search')),
      navLink('#/c', 'shelf', t('nav.collection')),
      navLink('#/listas', 'list', t('nav.lists')),
      navLink('#/ajustes', 'gear', t('nav.settings'))),
    h('span', { class: 'sync-dot', id: 'syncdot', title: '' }));
  document.body.prepend(nav);
  document.body.appendChild(view);
}

// Volver: historial de la ventana; si no hay a dónde volver (ventana recién abierta), ir a Buscar.
function goBack() {
  const before = location.hash;
  history.back();
  setTimeout(() => { if (location.hash === before) location.hash = '#/'; }, 200);
}

function navLink(href, ic, label) {
  return h('a', { class: 'nl', href, 'data-route': href, onclick: startFresh }, icon(ic), h('span', null, label));
}

// Barra de navegación: la pantalla elegida se abre desde arriba (la posición recordada es sólo para «volver»).
// Si ya se está en esa pantalla, sube; en Buscar, además deja el texto seleccionado para escribir una búsqueda nueva.
function startFresh(e) {
  const href = e.currentTarget.getAttribute('href');
  const here = (location.hash || '#/') === href;
  if (!here) { freshNav = true; return; }
  e.preventDefault();
  window.scrollTo(0, 0);
  if (href === '#/') {
    const inp = document.querySelector('.big-search');
    if (inp) { inp.focus({ preventScroll: true }); inp.select(); }
  }
}

function parse() {
  const raw = location.hash.slice(1) || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  return { parts, query: new URLSearchParams(qs || ''), raw };
}

async function route() {
  const { parts, query, raw } = parse();
  document.querySelectorAll('.nl').forEach(a => {
    const r = a.dataset.route.slice(1);
    a.classList.toggle('on', r === '/' ? (parts.length === 0 || parts[0] === 'p' || parts[0] === 't') : raw.startsWith(r));
  });
  document.body.classList.toggle('printing', parts[0] === 'print');
  const nb = document.getElementById('navback');
  if (nb) nb.hidden = parts.length === 0;
  const sameDetail = currentRoute === raw;
  // Memoria de desplazamiento por pantalla: al volver a una pantalla, se recupera la posición.
  if (currentRoute !== null && !sameDetail) scrollPos.set(currentRoute, window.scrollY);
  currentRoute = raw;
  const token = ++routeToken;
  // Si la misma pantalla se redibuja (p. ej. por un cambio de datos) mientras se recupera la posición, se sigue recuperando.
  const target = sameDetail ? pendingScroll : freshNav ? null : (scrollPos.get(raw) || 0);
  pendingScroll = target || null;
  freshNav = false;
  if (!sameDetail) window.scrollTo(0, 0);
  document.title = 'CINEMATECA';
  await renderRoute(parts, query);
  if (target) restoreScroll(target, token);
}

function renderRoute(parts, query) {
  if (parts.length === 0) return searchView.render(view);
  switch (parts[0]) {
    case 't': return detailView.render(view, { mediaType: parts[1], id: Number(parts[2]), query });
    case 'w': return detailView.render(view, { wuid: decodeURIComponent(parts.slice(1).join('/')), query });
    case 'p': return searchView.renderPerson(view, Number(parts[1]));
    case 'similar': return searchView.renderSimilar(view, parts[1], Number(parts[2]));
    case 'c': return colView.render(view);
    case 'listas': return parts[1] ? listsView.renderList(view, decodeURIComponent(parts[1])) : listsView.render(view);
    case 'armar': return familyView.renderRecipe(view, decodeURIComponent(parts[1] || ''), decodeURIComponent(parts[2] || ''));
    case 'familia': return familyView.render(view, decodeURIComponent(parts.slice(1).join('/')));
    case 'ajustes': return settingsView.render(view);
    case 'print': return printView.render(view);
    case 'importar': return importView.render(view);
    default: location.hash = '#/';
  }
}

// Espera a que la pantalla tenga altura suficiente (algunas cargan resultados después) y desplaza.
function restoreScroll(y, token) {
  let tries = 0;
  const go = () => {
    if (token !== routeToken) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    if (max >= y - 2 || tries++ > 40) { window.scrollTo(0, y); pendingScroll = null; return; }
    setTimeout(go, 50);
  };
  requestAnimationFrame(() => requestAnimationFrame(go));
}

function syncDot() {
  const el = document.getElementById('syncdot');
  if (!el) return;
  const st = sync.state();
  el.className = 'sync-dot ' + (!st.signedIn ? 'off' : st.busy ? 'busy' : st.error ? 'err' : 'ok');
  el.title = !st.signedIn ? t('sync.off') : st.error ? st.error : t('sync.ok');
}

async function start() {
  await store.init();
  shell();
  initTvNav();
  window.addEventListener('hashchange', route);
  // Cambios de idioma/país: se redibuja la interfaz completa.
  settingsEvents.on('change', ({ patch }) => {
    const keys = Object.keys(patch);
    if (keys.some(k => ['uiLang', 'titleLang', 'overviewLang', 'country'].includes(k))) {
      if (keys.includes('uiLang') || keys.includes('titleLang')) searchView.resetExploreCaches();
      document.documentElement.lang = patch.uiLang || document.documentElement.lang;
      if (keys.includes('uiLang')) { document.querySelector('.nav')?.remove(); view.remove(); shell(); }
      if (!location.hash.startsWith('#/ajustes')) route(); else if (keys.includes('uiLang')) route();
    }
    if (!keys.includes('updatedAt') || keys.length > 1) sync.scheduleSync();
  });
  // Cambios llegados por sincronización: redibujar listas (no las fichas en edición).
  store.events.on('change', debounce(rec => {
    if (!rec && (location.hash.startsWith('#/c') || location.hash === '' || location.hash === '#/')) route();
  }, 300));
  sync.syncEvents.on('state', syncDot);
  syncDot();
  route();
  let autoStarted = false;
  const maybeStart = () => { if (!autoStarted && sync.configured() && sync.signedIn()) { autoStarted = true; sync.startAutoSync(); } };
  sync.syncEvents.on('state', maybeStart);
  maybeStart();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}

start();
