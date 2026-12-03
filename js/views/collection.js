// Colección: fichas compactas expandibles, filtros combinados visuales, selección y exportación.
import { h, clear, icon, debounce, norm, toast, modal, fmtDate } from '../util.js';
import { t } from '../i18n.js';
import * as store from '../store.js';
import { settings, setSetting, tagLabel, tagAliases } from '../settings.js';
import { genreLabel } from '../genres.js';
import { rewatchChip, rewatchButton, similarLink, listButton, listChips, askText } from '../components.js';
import { poster, statusChip, ratingBadge, ratingControl, statusControl, typeLabel } from '../components.js';
import { openPrint } from './print.js';
import { resultCard } from '../components.js';
import { hasKey } from '../tmdb.js';
import { suggestForTag, addWithTag, tagWork } from '../tagsuggest.js';

// Estado de filtros: tri-estado para géneros y etiquetas (incluir / excluir), con modo "todas" o "alguna".
export const F = {
  status: 'all', q: '', type: 'all',
  inc: { genres: [], tags: [] }, exc: { genres: [], tags: [] },
  mode: { genres: 'all', tags: 'all' },
  yearFrom: '', yearTo: '', rMin: '', rMax: '', unrated: false,
  sort: 'added', shown: 80, open: new Set(), selecting: false, selected: new Set(), showFilters: false,
};

export function emptyFilter() {
  return { status: 'all', q: '', type: 'all', inc: { genres: [], tags: [] }, exc: { genres: [], tags: [] }, mode: { genres: 'all', tags: 'all' },
    yearFrom: '', yearTo: '', rMin: '', rMax: '', unrated: false, sort: 'title' };
}
// Abre la colección mostrando sólo las obras con una etiqueta (desde una ficha o desde Listas).
export function openTag(tag) {
  Object.assign(F, { status: 'all', q: '', type: 'all', inc: { genres: [], tags: [tag] }, exc: { genres: [], tags: [] },
    yearFrom: '', yearTo: '', rMin: '', rMax: '', unrated: false, shown: 80, open: new Set(), showFilters: false });
  if (location.hash === '#/c') window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = '#/c';
}

const filterOf = f => JSON.parse(JSON.stringify(Object.fromEntries(Object.keys(emptyFilter()).map(k => [k, f[k]]))));

async function saveAsList() {
  const name = await askText(t('lists.saveauto'), filterSummary(), t('lists.auto.ph'));
  if (!name) return;
  const l = store.createList(name, { auto: true, filter: filterOf(F) });
  toast(t('lists.created'));
  location.hash = '#/listas/' + encodeURIComponent(l.uid);
}

export function applyFilter(list, f = F) {
  const q = norm(f.q);
  return list.filter(w => {
    if (f.status === 'want' ? !(w.status === 'want' || w.rewatch) : f.status !== 'all' && (f.status === 'none' ? w.status : w.status !== f.status)) return false;
    if (f.type !== 'all') {
      const isDoc = w.data?.isDoc;
      if (f.type === 'doc' ? !isDoc : f.type === 'movie' ? (w.mediaType !== 'movie' || isDoc) : (w.mediaType !== 'tv' || isDoc)) return false;
    }
    for (const field of ['genres', 'tags']) {
      const vals = w[field] || [];
      const inc = f.inc[field];
      if (inc.length && (f.mode[field] === 'all' ? !inc.every(x => vals.includes(x)) : !inc.some(x => vals.includes(x)))) return false;
      if (f.exc[field].some(x => vals.includes(x))) return false;
    }
    const y = Number(store.displayYear(w)) || 0;
    if (f.yearFrom && y < Number(f.yearFrom)) return false;
    if (f.yearTo && y > Number(f.yearTo)) return false;
    if (f.unrated && w.rating) return false;
    if (f.rMin && !(w.rating >= Number(f.rMin))) return false;
    if (f.rMax && !(w.rating <= Number(f.rMax))) return false;
    if (q && !store.searchText(w).includes(q) && !themeMatch(w, q)) return false;
    return true;
  });
}

// Temas de TMDB de la obra (en inglés): coinciden sólo palabras completas, para no ensuciar las búsquedas por título.
// «zombies» también encuentra el tema «zombie».
function themeMatch(w, q) {
  const kws = w.data?.keywords;
  if (!kws?.length || q.length < 3) return false;
  const qs = [...new Set([q, q.replace(/s$/, ''), q.replace(/es$/, '')])].filter(x => x.length >= 3);
  return kws.some(k => { const s = ' ' + norm(k).replace(/[^a-z0-9]+/g, ' ') + ' '; return qs.some(x => s.includes(' ' + x + ' ')); });
}

export function sortWorks(list, how = F.sort) {
  const by = {
    added: (a, b) => (b.addedAt || 0) - (a.addedAt || 0),
    title: (a, b) => store.displayTitle(a).localeCompare(store.displayTitle(b), settings.uiLang),
    year: (a, b) => (Number(store.displayYear(b)) || 0) - (Number(store.displayYear(a)) || 0),
    yearAsc: (a, b) => (Number(store.displayYear(a)) || 0) - (Number(store.displayYear(b)) || 0),
    rating: (a, b) => (b.rating || 0) - (a.rating || 0) || store.displayTitle(a).localeCompare(store.displayTitle(b)),
    code: (a, b) => a.code.localeCompare(b.code),
    lastSeen: (a, b) => lastView(b).localeCompare(lastView(a)),
  };
  return list.slice().sort(by[how] || by.added);
}
const lastView = w => (w.views || []).map(v => v.date || '').sort().pop() || '';

export function filterSummary(f = F) {
  const parts = [];
  if (f.status !== 'all') parts.push(t('status.' + f.status));
  if (f.type !== 'all') parts.push(t('ctype.' + f.type));
  for (const field of ['genres', 'tags']) {
    const lab = field === 'tags' ? tagLabel : genreLabel;
    if (f.inc[field].length) parts.push(f.inc[field].map(lab).join(f.mode[field] === 'all' ? ' + ' : ' / '));
    if (f.exc[field].length) parts.push(t('without') + ' ' + f.exc[field].map(lab).join(', '));
  }
  if (f.yearFrom || f.yearTo) parts.push(`${f.yearFrom || '…'}–${f.yearTo || '…'}`);
  if (f.rMin || f.rMax) parts.push(`${t('rating.short')} ${f.rMin || 1}–${f.rMax || 10}`);
  if (f.unrated) parts.push(t('unrated'));
  if (f.q) parts.push(`“${f.q}”`);
  return parts.join(' · ');
}

let rootEl;
export function render(root) {
  rootEl = root;
  clear(root); root.className = 'view view-col';
  const all = store.listWorks();
  const counts = { all: all.length, seen: 0, watching: 0, want: 0, dropped: 0, none: 0 };
  for (const w of all) { counts[w.status || 'none']++; if (w.rewatch && w.status !== 'want') counts.want++; }

  const tabs = h('div', { class: 'tabs', role: 'tablist' }, ['all', 'seen', 'watching', 'want'].concat(counts.dropped ? ['dropped'] : [], counts.none ? ['none'] : []).map(s =>
    h('button', { role: 'tab', class: 'tab' + (F.status === s ? ' on' : ''), 'aria-selected': String(F.status === s), onclick: () => { F.status = s; render(root); } },
      t(s === 'all' ? 'col.all' : 'status.' + s), h('span', { class: 'cnt' }, counts[s]))));

  const q = h('input', { type: 'search', class: 'inp col-q', value: F.q, placeholder: t('col.search.ph'), 'aria-label': t('col.search.ph') });
  q.addEventListener('input', debounce(() => { F.q = q.value; drawList(); }, 200));
  const summary = h('div', { class: 'fsum' });

  const toolbar = h('div', { class: 'col-tools' },
    h('div', { class: 'search-box' }, icon('search'), q),
    h('button', { class: 'icon-btn' + (F.showFilters ? ' on' : ''), title: t('filters'), 'aria-label': t('filters'), 'aria-expanded': String(F.showFilters), onclick: () => { F.showFilters = !F.showFilters; render(root); } }, icon('filter'), h('span', null, t('tool.filters'))),
    h('select', { class: 'sel', 'aria-label': t('sort'), onchange: e => { F.sort = e.target.value; drawList(); } },
      ['added', 'title', 'year', 'yearAsc', 'rating', 'lastSeen', 'code'].map(k => h('option', { value: k, selected: F.sort === k }, t('csort.' + k)))),
    h('button', { class: 'icon-btn' + (F.selecting ? ' on' : ''), title: t('select'), 'aria-label': t('select'), onclick: () => { F.selecting = !F.selecting; if (!F.selecting) F.selected.clear(); render(root); } }, icon('select'), h('span', null, t('tool.select'))),
    h('button', { class: 'icon-btn', title: t('export'), 'aria-label': t('export'), onclick: e => exportMenu(e.currentTarget) }, icon('print'), h('span', null, t('tool.print'))),
    h('button', { class: 'icon-btn', title: t('manual.add'), 'aria-label': t('manual.add'), onclick: manualAdd }, icon('plus'), h('span', null, t('tool.add'))),
  );

  root.append(tabs, toolbar);
  if (F.showFilters) root.appendChild(filterPanel(() => render(root)));
  root.appendChild(summary);
  if (F.inc.tags.length === 1 && !F.selecting && hasKey()) root.appendChild(tagSuggestBox(F.inc.tags[0], () => render(root)));
  const list = h('div', { class: 'clist' });
  root.appendChild(list);
  if (F.selecting) root.appendChild(h('div', { class: 'selbar' },
    h('span', { id: 'selcount' }), h('button', { class: 'btn small', onclick: () => { current().forEach(w => F.selected.add(w.uid)); drawList(); } }, t('select.all')),
    h('button', { class: 'btn small', onclick: () => { F.selected.clear(); drawList(); } }, t('select.none')),
    h('button', { class: 'btn small primary', onclick: () => bulkStatus(() => { F.selected.clear(); if (F.status !== 'all' && !store.listWorks().some(w => (w.status || 'none') === F.status)) F.status = 'all'; render(root); }) }, t('bulk.status')),
    h('button', { class: 'btn small primary', onclick: () => bulkTag(drawList) }, t('bulk.tag')),
    h('button', { class: 'btn small primary', onclick: () => bulkList() }, icon('list'), t('bulk.list')),
    h('button', { class: 'btn small', onclick: () => openPrint({ works: store.listWorks().filter(w => F.selected.has(w.uid)), kind: 'cards' }) }, icon('print'), t('print.cards'))));

  function drawList() {
    const items = current();
    summary.textContent = filterSummary() ? `${filterSummary()} — ${t('results.n', { n: items.length })}` : '';
    clear(list);
    if (!all.length) { list.appendChild(h('div', { class: 'empty' }, h('p', null, t('col.empty')), h('a', { class: 'btn', href: '#/' }, icon('search'), t('nav.search')))); return; }
    if (!items.length) { list.appendChild(h('p', { class: 'empty' }, t('search.none'))); return; }
    // Renderizado por tramos para colecciones grandes.
    let i = 0;
    const chunk = () => {
      const frag = document.createDocumentFragment();
      for (const end = Math.min(items.length, Math.max(i + 80, i === 0 ? F.shown : 0)); i < end; i++) frag.appendChild(row(items[i], drawList));
      F.shown = Math.max(F.shown, i);
      list.appendChild(frag);
      if (i < items.length) list.appendChild(h('button', { class: 'btn more', onclick: e => { e.target.remove(); chunk(); } }, t('more') + ` (${items.length - i})`));
    };
    chunk();
    const sc = document.getElementById('selcount');
    if (sc) sc.textContent = t('selected.n', { n: F.selected.size });
  }
  drawList();
}

export function current() { return sortWorks(applyFilter(store.listWorks())); }

function row(w, redraw) {
  // Actualiza sólo esta ficha: la lista no se redibuja y la posición en pantalla no cambia.
  const refresh = () => {
    el.replaceWith(row(store.getWork(w.uid) || w, redraw));
    const sc = document.getElementById('selcount');
    if (sc) sc.textContent = t('selected.n', { n: F.selected.size });
  };
  const open = F.open.has(w.uid);
  const title = store.displayTitle(w);
  const href = w.tmdbId ? `#/t/${w.mediaType}/${w.tmdbId}` : `#/w/${encodeURIComponent(w.uid)}`;
  const el = h('article', { class: 'crow' + (open ? ' open' : '') });
  const headBtn = h('button', { class: 'crow-h', 'aria-expanded': String(open), onclick: () => {
    if (F.selecting) { F.selected.has(w.uid) ? F.selected.delete(w.uid) : F.selected.add(w.uid); refresh(); return; }
    open ? F.open.delete(w.uid) : F.open.add(w.uid); refresh();
  } },
    F.selecting ? h('span', { class: 'selbox' + (F.selected.has(w.uid) ? ' on' : '') }, F.selected.has(w.uid) ? icon('check') : null) : null,
    poster(store.displayPoster(w), 'w92', title),
    h('span', { class: 'crow-t' }, h('b', null, title), h('small', null, [store.displayYear(w), typeLabel(w.mediaType, w.data?.isDoc), w.code].filter(Boolean).join(' · ')), w.rewatch ? h('small', { class: 'rw-m' }, '↻ ' + t('rewatch.chip')) : null),
    h('span', { class: 'crow-s' }, statusChip(w.status), rewatchChip(w), w.mediaType === 'tv' && w.status === 'watching' ? progressMini(w) : null),
    h('span', { class: 'crow-r' }, w.rating ? ratingBadge(w.rating) : h('span', { class: 'muted' }, '—')),
  );
  el.appendChild(headBtn);
  if (open && !F.selecting) {
    const d = w.data || {};
    el.appendChild(h('div', { class: 'crow-x' },
      h('div', { class: 'cx-info' },
        h('div', { class: 'small muted' }, [store.displayOriginal(w) !== title ? store.displayOriginal(w) : null, store.displayDirectors(w), store.displayCountries(w), store.displayRuntime(w) ? store.displayRuntime(w) + ' min' : null].filter(Boolean).join(' · ')),
        h('p', { class: 'cx-ov' }, clip(store.displayOverview(w), 320)),
        (w.genres?.length || w.tags?.length) ? h('div', { class: 'chips' }, (w.genres || []).map(g => h('span', { class: 'chip g' }, genreLabel(g))), (w.tags || []).map(x => h('button', { class: 'chip tag', title: t('tags.open'), onclick: e => { e.stopPropagation(); openTag(x); } }, tagLabel(x)))) : null,
        w.views?.length ? h('div', { class: 'small muted' }, t('views') + ': ' + w.views.map(v => fmtDate(v.date, settings.uiLang)).join(', ')) : null,
        store.listsOf(w.uid).length ? h('div', { class: 'cx-lists' }, listChips(w.uid)) : null,
        w.notes ? h('p', { class: 'cx-notes' }, clip(w.notes, 280)) : null,
        store.relationsOf(w.uid).length ? h('div', { class: 'small muted' }, t('relations') + ': ' + store.relationsOf(w.uid).length) : null),
      h('div', { class: 'cx-act' },
        h('div', { class: 'status-row' }, statusControl(w.status, s => { store.setStatus(w.uid, s); refresh(); }),
          rewatchButton(w, on => { store.setRewatch(w.uid, on); refresh(); }, { small: true })),
        h('div', { class: 'rating-row' }, ratingControl(w.rating, r => { store.setRating(w.uid, r); refresh(); }, { small: true })),
        h('div', { class: 'row' },
          h('a', { class: 'btn small primary', href }, t('open.card')),
          d.tmdbId ? h('a', { class: 'btn small', href: href + '?watch' }, icon('play'), t('watch.short')) : null,
          similarLink(w.mediaType, d.tmdbId),
          listButton(w.uid, () => store.getWork(w.uid), { onChange: refresh }),
          h('button', { class: 'icon-btn small', title: t('print.this'), 'aria-label': t('print.this'), onclick: () => openPrint({ works: [w], kind: 'cards' }) }, icon('print'))))));
  }
  return el;
}

function progressMini(w) {
  const p = store.progress(w);
  return h('span', { class: 'pmini small muted' }, p.next ? `${p.seen}/${p.aired} · ${t('ep.nextshort', { s: p.next.s, e: p.next.e })}` : `${p.seen}/${p.aired}`);
}

function clip(s, n) { s = s || ''; return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; }

// Géneros propios de programas de TV, poco usados: van al final, detrás de «Más géneros».
const MINOR_GENRES = new Set(['Infantil', 'Noticias', 'Política', 'Reality', 'Telenovela', 'Entrevistas', 'Película de TV']);
let showMinor = false;

export function filterPanel(rerender, f = F) {
  const panel = h('div', { class: 'fpanel' });
  const triChips = (field, counts) => {
    const wrap = h('div', { class: 'chips' });
    const lab = field === 'tags' ? tagLabel : genreLabel;
    const sorted = [...counts].sort((a, b) => lab(a[0]).localeCompare(lab(b[0]), settings.uiLang));
    const minor = field === 'genres' ? sorted.filter(([g]) => MINOR_GENRES.has(g) && !f.inc.genres.includes(g) && !f.exc.genres.includes(g)) : [];
    const shown = sorted.filter(x => !minor.includes(x)).concat(showMinor ? minor : []);
    for (const [name, n] of shown) {
      const st = f.inc[field].includes(name) ? 'inc' : f.exc[field].includes(name) ? 'exc' : '';
      wrap.appendChild(h('button', { class: 'chip tri ' + st + (field === 'tags' ? ' tag' : ''), title: t('chip.tri'), onclick: () => {
        if (st === '') f.inc[field].push(name);
        else if (st === 'inc') { f.inc[field] = f.inc[field].filter(x => x !== name); f.exc[field].push(name); }
        else f.exc[field] = f.exc[field].filter(x => x !== name);
        rerender();
      } }, st === 'exc' ? '− ' : st === 'inc' ? '+ ' : '', lab(name), h('small', null, ' ' + n)));
    }
    if (minor.length) wrap.appendChild(h('button', { class: 'chip more-g', onclick: () => { showMinor = !showMinor; rerender(); } }, showMinor ? t('genres.less') : t('genres.more', { n: minor.length })));
    if (f.inc[field].length > 1) wrap.appendChild(h('button', { class: 'chip mode', onclick: () => { f.mode[field] = f.mode[field] === 'all' ? 'any' : 'all'; rerender(); } }, t('mode.' + f.mode[field])));
    if (!counts.size) wrap.appendChild(h('span', { class: 'muted small' }, t('none.yet')));
    return wrap;
  };
  const num = (k, ph, min, max) => h('input', { type: 'number', class: 'inp num', min, max, value: f[k], placeholder: ph, 'aria-label': ph, onchange: e => { f[k] = e.target.value; rerender(); } });
  panel.append(
    h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('type')),
      h('div', { class: 'seg' }, ['all', 'movie', 'tv', 'doc'].map(k => h('button', { class: 'seg-b' + (f.type === k ? ' on' : ''), onclick: () => { f.type = k; rerender(); } }, t('ctype.' + k))))),
    h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('genres')), triChips('genres', store.genreCounts())),
    h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('tags')), triChips('tags', store.tagCounts())),
    h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('years')), num('yearFrom', t('from'), 1880, 2100), '–', num('yearTo', t('to'), 1880, 2100),
      h('span', { class: 'ex-l' }, t('rating.mine')), num('rMin', t('min'), 1, 10), '–', num('rMax', t('max'), 1, 10),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: f.unrated, onchange: e => { f.unrated = e.target.checked; rerender(); } }), t('unrated'))),
    h('div', { class: 'frow' }, h('span', { class: 'muted small' }, t('chip.tri')),
      h('button', { class: 'link small', onclick: () => { Object.assign(f, { type: 'all', inc: { genres: [], tags: [] }, exc: { genres: [], tags: [] }, yearFrom: '', yearTo: '', rMin: '', rMax: '', unrated: false, q: '' }); rerender(); } }, t('filters.clear')),
      f === F ? h('button', { class: 'link small', onclick: tagManager }, t('tags.manage')) : null,
      f === F ? h('button', { class: 'link small', onclick: saveAsList }, t('lists.saveauto')) : null),
  );
  return panel;
}

function exportMenu(anchor) {
  document.querySelectorAll('.popmenu').forEach(x => x.remove());
  const works = current();
  const opts = [
    ['print.filtered', () => openPrint({ works, kind: 'cards', label: filterSummary() })],
    ['print.all', () => openPrint({ works: sortWorks(store.listWorks(), 'code'), kind: 'cards' })],
    ['index.alpha', () => openPrint({ works, kind: 'index', by: 'alpha', label: filterSummary() })],
    ['index.genres', () => openPrint({ works, kind: 'index', by: 'genres', label: filterSummary() })],
    ['index.tags', () => openPrint({ works, kind: 'index', by: 'tags', label: filterSummary() })],
    ['index.relations', () => openPrint({ works, kind: 'index', by: 'relations', label: filterSummary() })],
    ['index.codes', () => openPrint({ works, kind: 'index', by: 'codes', label: filterSummary() })],
  ];
  const menu = h('div', { class: 'popmenu', role: 'menu' },
    h('div', { class: 'pm-h' }, t('results.n', { n: works.length })),
    opts.map(([k, fn]) => h('button', { role: 'menuitem', onclick: () => { menu.remove(); fn(); } }, t(k))));
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(window.innerWidth - 240, r.right - 240 + window.scrollX)) + 'px';
  menu.style.top = (r.bottom + window.scrollY + 4) + 'px';
  setTimeout(() => document.addEventListener('click', function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', off); } }), 0);
}

// ---------- «Podrían ir en esta etiqueta» ----------
let sugOpen = null;
function tagSuggestBox(tag, redraw) {
  const name = '#' + tagLabel(tag);
  const box = h('section', { class: 'tagsug' });
  const closed = () => {
    clear(box);
    box.appendChild(h('button', { class: 'btn tagsug-btn', onclick: () => { sugOpen = tag; opened(); } }, '✨ ', t('tagsug.btn', { t: name })));
  };
  const opened = async () => {
    clear(box);
    box.appendChild(h('div', { class: 'res-h' },
      h('div', null, h('h2', null, t('tagsug.btn', { t: name })), h('small', { class: 'muted' }, t('tagsug.h'))),
      h('button', { class: 'btn small ghost', onclick: () => { sugOpen = null; closed(); } }, t('tagsug.close'))));
    const body = h('div', null, h('p', { class: 'muted small' }, t('tagsug.loading')));
    box.appendChild(body);
    let r;
    try { r = await suggestForTag(tag); } catch { r = { items: [], kws: [] }; }
    clear(body);
    if (r.kws.length) body.appendChild(h('p', { class: 'muted small' }, t('tagsug.kws', { k: r.kws.join(', ') })));
    if (!r.items.length) { body.appendChild(h('p', { class: 'muted small' }, t('tagsug.none'))); return; }
    const done = (item, w) => { item.remove(); toast(t('tagsug.added', { t: name, title: store.displayTitle(w) })); redraw(); };
    body.appendChild(h('div', { class: 'fy-row' }, r.items.map(e => {
      const owned = store.findWork(e.b.mediaType, e.b.tmdbId);
      const item = h('div', { class: 'fy-item' });
      item.append(...[
        resultCard(e.b, { compact: true, addStatuses: [...store.STATUSES, null], onAdd: async (b, s) => done(item, await addWithTag(b, s, tag)) }),
        h('small', { class: 'fy-why' }, e.kws.length ? t('tagsug.theme', { k: e.kws.slice(0, 2).join(', ') }) : t('tagsug.like', { t: e.recs[0] })),
        owned ? h('button', { class: 'btn small tagsug-tag', onclick: () => { tagWork(owned.uid, tag); done(item, owned); } }, '+ ', name) : null].filter(Boolean));
      return item;
    })));
  };
  sugOpen === tag ? opened() : closed();
  return box;
}

// ---------- Acciones sobre las obras seleccionadas ----------
function selectedWorks() {
  const sel = store.listWorks().filter(w => F.selected.has(w.uid));
  if (!sel.length) toast(t('select.first'), 'bad');
  return sel;
}

// Pasar todas las seleccionadas a un mismo estado (por ejemplo, para ordenar las «Sin estado»).
function bulkStatus(redraw) {
  const sel = selectedWorks(); if (!sel.length) return;
  const apply = s => {
    for (const w of sel) if (w.status !== s) store.setStatus(w.uid, s);
    m.close(); toast(t('bulk.statused', { s: t('status.' + s), n: sel.length })); redraw();
  };
  const m = modal(h('div', { class: 'bulk' },
    h('h2', null, t('bulk.status')),
    h('p', { class: 'muted small' }, t('bulk.status.h', { n: sel.length })),
    h('div', { class: 'bulk-lists' }, store.STATUSES.map(s => h('button', { class: 'btn', onclick: () => apply(s) }, t('status.' + s))))));
}

// Agregar una etiqueta (existente o nueva) a todas las seleccionadas.
function bulkTag(redraw) {
  const sel = selectedWorks(); if (!sel.length) return;
  const apply = name => {
    name = (name || '').trim().replace(/\s+/g, ' '); if (!name) return;
    const tag = [...store.tagCounts().keys()].find(k => tagAliases(k).some(a => norm(a) === norm(name))) || name;
    let n = 0;
    for (const w of sel) if (!(w.tags || []).includes(tag)) { store.update(w.uid, x => { x.tags = [...(x.tags || []), tag]; }); n++; }
    m.close(); toast(t('bulk.tagged', { t: tagLabel(tag), n })); redraw();
  };
  const inp = h('input', { type: 'text', class: 'inp wide', placeholder: t('bulk.tag.new'), 'aria-label': t('bulk.tag.new') });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') apply(inp.value); });
  const tags = [...store.tagCounts().keys()].sort((a, b) => tagLabel(a).localeCompare(tagLabel(b), settings.uiLang));
  const m = modal(h('div', { class: 'bulk' },
    h('h2', null, t('bulk.tag')),
    h('p', { class: 'muted small' }, t('bulk.tag.h', { n: sel.length })),
    tags.length ? h('div', { class: 'chips' }, tags.map(k => h('button', { class: 'chip tag', onclick: () => apply(k) }, tagLabel(k)))) : null,
    inp,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: () => apply(inp.value) }, t('add')))));
}

// Agregar todas las seleccionadas a una lista a mano (existente o nueva).
function bulkList() {
  const sel = selectedWorks(); if (!sel.length) return;
  const apply = l => {
    const ids = sel.map(w => w.uid);
    store.updateList(l.uid, x => { x.items = x.items || []; for (const u of ids) if (!x.items.includes(u)) x.items.push(u); });
    m.close(); toast(t('lists.added', { l: store.listName(l) }));
  };
  const manual = store.listLists().filter(l => !l.auto);
  const m = modal(h('div', { class: 'bulk' },
    h('h2', null, t('bulk.list')),
    h('p', { class: 'muted small' }, t('bulk.list.h', { n: sel.length })),
    h('div', { class: 'bulk-lists' },
      manual.map(l => h('button', { class: 'btn', onclick: () => apply(l) }, icon('list'), store.listName(l))),
      h('button', { class: 'btn ghost', onclick: async () => { const name = await askText(t('lists.new'), '', t('lists.name.ph')); if (name) apply(store.createList(name)); } }, '+ ', t('lists.new')))));
}

// Gestión de etiquetas: renombrar o fusionar en toda la colección.
function tagManager() {
  const content = h('div', { class: 'tagman' }, h('h2', null, t('tags.manage')));
  const draw = () => {
    [...content.querySelectorAll('.tm-row, .tm-sec')].forEach(x => x.remove());
    for (const [field, counts] of [['tags', store.tagCounts()], ['genres', store.genreCounts()]]) {
      content.appendChild(h('div', { class: 'tm-sec ex-l' }, t(field)));
      if (field === 'tags') {
        if (counts.size) content.appendChild(h('p', { class: 'tm-row small muted' }, t('tags.trhint')));
        for (const [name, n] of counts) content.appendChild(tagRow(name, n, draw));
        continue;
      }
      for (const [name, n] of counts) {
        const inp = h('input', { type: 'text', class: 'inp', value: genreLabel(name) });
        content.appendChild(h('div', { class: 'tm-row' }, inp, h('small', { class: 'muted' }, n),
          h('button', { class: 'btn small', onclick: () => { if (inp.value.trim() && inp.value !== genreLabel(name)) { store.renameTag(name, inp.value.trim(), field); toast(t('saved')); draw(); } } }, t('rename')),
          h('button', { class: 'icon-btn small', 'aria-label': t('remove'), onclick: () => { if (confirm(t('tags.delconfirm', { t: genreLabel(name), n }))) { store.renameTag(name, '', field); draw(); } } }, icon('trash'))));
      }
    }
  };
  draw();
  modal(content, { onClose: () => rootEl && render(rootEl) });
}

// Una etiqueta con su nombre en español y en inglés. Si un nombre coincide con otra etiqueta, se fusionan.
function tagRow(name, n, redraw) {
  const names = settings.tagNames?.[name] || {};
  const es = h('input', { type: 'text', class: 'inp', value: names.es || name, 'aria-label': 'Español' });
  const en = h('input', { type: 'text', class: 'inp', value: names.en || name, 'aria-label': 'English' });
  const save = () => {
    let vEs = es.value.trim().replace(/\s+/g, ' '), vEn = en.value.trim().replace(/\s+/g, ' ');
    if (!vEs && !vEn) return;
    vEs = vEs || vEn; vEn = vEn || vEs;
    const all = { ...(settings.tagNames || {}) };
    const other = [...store.tagCounts().keys()].find(k => k !== name && tagAliases(k).some(a => norm(a) === norm(vEs) || norm(a) === norm(vEn)));
    if (other) {
      if (!confirm(t('tags.mergeconfirm', { a: tagLabel(name), b: tagLabel(other) }))) return;
      store.renameTag(name, other);
      delete all[name];
    } else if (vEs === name && vEn === name) delete all[name];
    else all[name] = { es: vEs, en: vEn };
    setSetting({ tagNames: all });
    toast(t('saved')); redraw();
  };
  return h('div', { class: 'tm-row tm-tag' },
    h('label', { class: 'tm-f' }, h('small', { class: 'muted' }, 'ES'), es),
    h('label', { class: 'tm-f' }, h('small', { class: 'muted' }, 'EN'), en),
    h('small', { class: 'muted' }, n),
    h('button', { class: 'btn small', onclick: save }, t('save')),
    h('button', { class: 'icon-btn small', 'aria-label': t('remove'), onclick: () => {
      if (!confirm(t('tags.delconfirm', { t: tagLabel(name), n }))) return;
      store.renameTag(name, '');
      const all = { ...(settings.tagNames || {}) }; delete all[name]; setSetting({ tagNames: all });
      redraw();
    } }, icon('trash')));
}

// Ficha manual para obras que no figuran en TMDB.
function manualAdd() {
  const ti = h('input', { type: 'text', class: 'inp wide', placeholder: t('edit.title') });
  const yr = h('input', { type: 'number', class: 'inp num', placeholder: t('edit.year') });
  let mt = 'movie';
  const seg = h('div', { class: 'seg' }, ['movie', 'tv'].map(k => h('button', { class: 'seg-b' + (k === mt ? ' on' : ''), onclick: e => { mt = k; seg.querySelectorAll('.seg-b').forEach(b => b.classList.remove('on')); e.target.classList.add('on'); } }, t('search.type.' + k))));
  const m = modal(h('div', null, h('h2', null, t('manual.add')), h('p', { class: 'muted small' }, t('manual.hint')), seg, ti, yr,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: () => {
      if (!ti.value.trim()) return;
      const data = { mediaType: mt, tmdbId: null, originalTitle: ti.value.trim(), apiTitle: ti.value.trim(), apiOverview: '', translations: {}, alt: [], year: Number(yr.value) || null, countries: [], runtime: null, directors: [], writers: [], music: [], photo: [], cast: [], genres: [], isDoc: false, poster: null, backdrop: null, images: { posters: [], backdrops: [] }, vote: 0, votes: 0, keywords: [], seasons: mt === 'tv' ? [] : undefined, fetchedAt: Date.now() };
      const w = store.addWork(data, 'want');
      m.close(); location.hash = `#/w/${encodeURIComponent(w.uid)}`;
    } }, t('save')))));
  setTimeout(() => ti.focus(), 50);
}
