// Listas: a mano (ordenadas, independientes del estado) y automáticas (un filtro guardado de la colección).
import { h, clear, icon, toast, modal } from '../util.js';
import { t } from '../i18n.js';
import * as store from '../store.js';
import { poster, statusChip, rewatchChip, ratingBadge, typeLabel, askText } from '../components.js';
import { applyFilter, sortWorks, filterSummary, filterPanel, emptyFilter, openTag } from './collection.js';
import { tagLabel, settings } from '../settings.js';
import { openPrint } from './print.js';
import { allFamilies, familyCard } from './family.js';

const ui = { hideSeen: false };

export function worksOf(l) {
  if (!l.auto) return (l.items || []).map(store.getWork).filter(Boolean);
  const f = { ...emptyFilter(), ...l.filter };
  return sortWorks(applyFilter(store.listWorks(), f), f.sort);
}

const seenCount = ws => ws.filter(w => w.status === 'seen').length;

// ---------- Todas las listas ----------
export function render(root) {
  clear(root); root.className = 'view view-lists';
  const all = store.listLists();
  root.appendChild(h('div', { class: 'lists-head' },
    h('h1', null, t('lists.title')),
    h('p', { class: 'muted small' }, t('lists.intro')),
    h('div', { class: 'row' },
      h('button', { class: 'btn primary', onclick: newManual }, icon('plus'), t('lists.new')),
      h('button', { class: 'btn', onclick: () => autoBuilder() }, icon('filter'), t('lists.newauto')))));
  if (!all.length) root.appendChild(h('p', { class: 'empty' }, t('lists.empty')));
  else root.appendChild(h('div', { class: 'lgrid' }, all.map(listCard)));
  const fams = allFamilies();
  if (fams.length) {
    root.appendChild(h('div', { class: 'lists-head tags-head' }, h('h2', null, t('fam.section')), h('p', { class: 'muted small' }, t('fam.section.h'))));
    root.appendChild(h('div', { class: 'lgrid' }, fams.map(familyCard)));
  }
  // Etiquetas como punto de partida: cada una se abre como una lista más.
  const tags = [...store.tagCounts()].sort((a, b) => tagLabel(a[0]).localeCompare(tagLabel(b[0]), settings.uiLang));
  if (tags.length) {
    root.appendChild(h('div', { class: 'lists-head tags-head' }, h('h2', null, t('tags.section')), h('p', { class: 'muted small' }, t('tags.section.h'))));
    root.appendChild(h('div', { class: 'lgrid' }, tags.map(([tag]) => tagCard(tag))));
  }
}

function tagCard(tag) {
  const ws = store.listWorks().filter(w => (w.tags || []).includes(tag));
  const posters = ws.map(store.displayPoster).filter(Boolean).slice(0, 4);
  return h('a', { class: 'lcard tcard', href: '#/c', onclick: e => { e.preventDefault(); openTag(tag); } },
    h('div', { class: 'lc-posters' }, posters.length ? posters.map(p => poster(p, 'w154')) : h('div', { class: 'lc-ph' }, '#')),
    h('div', { class: 'lc-body' },
      h('b', null, '# ' + tagLabel(tag)),
      h('small', { class: 'muted' }, [t('lists.n', { n: ws.length }), t('lists.seen', { s: seenCount(ws), n: ws.length })].join(' · '))));
}

function listCard(l) {
  const ws = worksOf(l);
  const posters = ws.map(store.displayPoster).filter(Boolean).slice(0, 4);
  return h('a', { class: 'lcard', href: '#/listas/' + encodeURIComponent(l.uid) },
    h('div', { class: 'lc-posters' }, posters.length ? posters.map(p => poster(p, 'w154')) : h('div', { class: 'lc-ph' }, icon(l.auto ? 'filter' : 'list'))),
    h('div', { class: 'lc-body' },
      h('b', null, store.listName(l)),
      h('small', { class: 'muted' }, [l.auto ? t('lists.auto') : t('lists.manual'), t('lists.n', { n: ws.length }), ws.length ? t('lists.seen', { s: seenCount(ws), n: ws.length }) : null].filter(Boolean).join(' · ')),
      l.auto ? h('small', { class: 'lc-f muted' }, filterSummary({ ...emptyFilter(), ...l.filter }) || t('col.all')) : null));
}

async function newManual() {
  const name = await askText(t('lists.new'), '', t('lists.name.ph'));
  if (!name) return;
  const l = store.createList(name);
  location.hash = '#/listas/' + encodeURIComponent(l.uid);
}

// ---------- Una lista ----------
export function renderList(root, uid) {
  const l = store.getList(uid);
  clear(root); root.className = 'view view-list';
  if (!l) { root.appendChild(h('div', { class: 'empty' }, h('p', null, t('lists.gone')), h('a', { class: 'btn', href: '#/listas' }, t('nav.lists')))); return; }
  document.title = store.listName(l) + ' — CINEMATECA';
  const ws = worksOf(l);
  const s = seenCount(ws);
  const head = h('div', { class: 'list-head' },
    h('a', { class: 'link small', href: '#/listas' }, '← ' + t('nav.lists')),
    h('h1', null, store.listName(l)),
    h('p', { class: 'muted small' }, [l.auto ? t('lists.auto') : t('lists.manual'), l.auto ? (filterSummary({ ...emptyFilter(), ...l.filter }) || t('col.all')) : null].filter(Boolean).join(' · ')),
    ws.length ? h('div', { class: 'progress' }, h('div', { class: 'bar' }, h('span', { style: { width: Math.round(100 * s / ws.length) + '%' } })), h('div', { class: 'small' }, t('lists.seen', { s, n: ws.length }))) : null,
    h('div', { class: 'row list-tools' },
      h('button', { class: 'btn small', onclick: () => renameDialog(l, () => renderList(root, uid)) }, icon('edit'), t('lists.rename')),
      l.auto ? h('button', { class: 'btn small', onclick: () => autoBuilder(l, () => renderList(root, uid)) }, icon('filter'), t('lists.editfilter')) : null,
      h('button', { class: 'btn small', onclick: () => openPrint({ works: worksOf(l), kind: 'index', by: 'list', label: store.listName(l) }) }, icon('print'), t('lists.print.index')),
      h('button', { class: 'btn small', onclick: () => openPrint({ works: worksOf(l), kind: 'cards', label: store.listName(l) }) }, icon('print'), t('lists.print.cards')),
      h('button', { class: 'icon-btn small danger', title: t('lists.delete'), 'aria-label': t('lists.delete'), onclick: () => { if (confirm(t('lists.delconfirm', { l: store.listName(l) }))) { store.deleteList(l.uid); toast(t('removed')); location.hash = '#/listas'; } } }, icon('trash'))),
    ws.length ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: ui.hideSeen, onchange: e => { ui.hideSeen = e.target.checked; drawRows(); } }), ' ', t('lists.hideseen')) : null,
    !l.auto && ws.length > 1 ? h('p', { class: 'muted small' }, t('lists.drag')) : null);
  const box = h('div', { class: 'lrows' });
  root.append(head, box);

  function drawRows() {
    clear(box);
    const cur = store.getList(uid);
    const all = worksOf(cur);
    if (!all.length) { box.appendChild(h('p', { class: 'empty' }, cur.auto ? t('lists.emptyauto') : t('lists.emptylist'))); return; }
    const order = all.map(w => w.uid);
    all.forEach((w, i) => { if (!(ui.hideSeen && w.status === 'seen')) box.appendChild(lrow(cur, w, i, order, drawRows)); });
  }
  drawRows();
}

function lrow(l, w, i, order, redraw) {
  const title = store.displayTitle(w);
  const href = w.tmdbId ? `#/t/${w.mediaType}/${w.tmdbId}` : `#/w/${encodeURIComponent(w.uid)}`;
  const move = to => {
    if (to < 0 || to >= order.length) return;
    const o = order.slice(); o.splice(i, 1); o.splice(to, 0, w.uid);
    store.setListOrder(l.uid, o); redraw();
  };
  const el = h('div', { class: 'lrow' + (w.status === 'seen' ? ' seen' : '') },
    h('span', { class: 'lr-n' }, String(i + 1)),
    h('a', { class: 'lr-link', href }, poster(store.displayPoster(w), 'w92', title),
      h('span', { class: 'lr-t' }, h('b', null, title), h('small', null, [store.displayYear(w), typeLabel(w.mediaType, w.data?.isDoc), w.code].filter(Boolean).join(' · ')))),
    h('span', { class: 'lr-s' }, statusChip(w.status), rewatchChip(w), ratingBadge(w.rating)),
    l.auto ? null : h('span', { class: 'lr-act' },
      h('button', { class: 'icon-btn small', title: t('lists.up'), 'aria-label': t('lists.up'), disabled: i === 0, onclick: () => move(i - 1) }, '↑'),
      h('button', { class: 'icon-btn small', title: t('lists.down'), 'aria-label': t('lists.down'), disabled: i === order.length - 1, onclick: () => move(i + 1) }, '↓'),
      h('button', { class: 'icon-btn small', title: t('lists.remove'), 'aria-label': t('lists.remove'), onclick: () => { store.removeFromList(l.uid, w.uid); toast(t('lists.removed', { l: store.listName(l) })); redraw(); } }, icon('close'))));
  if (!l.auto) {
    // Arrastrar para ordenar (con mouse); en el celular, las flechas.
    el.draggable = true;
    el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; el.classList.add('dragging'); });
    el.addEventListener('dragend', () => el.classList.remove('dragging'));
    el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dropto'); });
    el.addEventListener('dragleave', () => el.classList.remove('dropto'));
    el.addEventListener('drop', e => {
      e.preventDefault(); el.classList.remove('dropto');
      const from = Number(e.dataTransfer.getData('text/plain'));
      if (Number.isNaN(from) || from === i) return;
      const o = order.slice(); const [x] = o.splice(from, 1); o.splice(i, 0, x);
      store.setListOrder(l.uid, o); redraw();
    });
  }
  return el;
}

// Nombre de la lista en español y en inglés; se muestra según el idioma de la app.
function renameDialog(l, done) {
  const es = h('input', { type: 'text', class: 'inp', value: l.names?.es || l.name, 'aria-label': 'Español' });
  const en = h('input', { type: 'text', class: 'inp', value: l.names?.en || l.name, 'aria-label': 'English' });
  const m = modal(h('div', { class: 'list-names' },
    h('h2', null, t('lists.rename')),
    h('p', { class: 'muted small' }, t('lists.names.h')),
    h('label', { class: 'tm-f' }, h('small', { class: 'muted' }, 'ES'), es),
    h('label', { class: 'tm-f' }, h('small', { class: 'muted' }, 'EN'), en),
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: () => {
      let a = es.value.trim(), b = en.value.trim();
      if (!a && !b) return;
      a = a || b; b = b || a;
      store.renameList(l.uid, { es: a, en: b }); m.close(); done();
    } }, t('save')))));
  setTimeout(() => es.focus(), 50);
}

// ---------- Armado de una lista automática ----------
export function autoBuilder(existing = null, done = null) {
  const f = existing ? { ...emptyFilter(), ...JSON.parse(JSON.stringify(existing.filter || {})) } : emptyFilter();
  const name = h('input', { type: 'text', class: 'inp wide', value: existing ? store.listName(existing) : '', placeholder: t('lists.auto.ph'), 'aria-label': t('lists.name') });
  const body = h('div', { class: 'ab-body' });
  const count = h('p', { class: 'ab-count' });
  const draw = () => {
    clear(body);
    body.append(
      h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('status.label')),
        h('div', { class: 'seg' }, ['all', 'seen', 'watching', 'want', 'dropped', 'none'].map(k => h('button', { class: 'seg-b' + (f.status === k ? ' on' : ''), onclick: () => { f.status = k; draw(); } }, t(k === 'all' ? 'col.all' : 'status.' + k))))),
      filterPanel(draw, f),
      h('div', { class: 'frow' }, h('span', { class: 'ex-l' }, t('sort')),
        h('select', { class: 'sel', onchange: e => { f.sort = e.target.value; } },
          ['added', 'title', 'year', 'yearAsc', 'rating', 'lastSeen', 'code'].map(k => h('option', { value: k, selected: f.sort === k }, t('csort.' + k))))));
    count.textContent = t('lists.match', { n: applyFilter(store.listWorks(), f).length });
  };
  draw();
  const m = modal(h('div', { class: 'autobuilder' },
    h('h2', null, existing ? t('lists.editfilter') : t('lists.newauto')),
    h('p', { class: 'muted small' }, t('lists.builder.hint')),
    name, body, count,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: () => {
      const n = name.value.trim() || filterSummary(f) || t('lists.auto');
      const filter = JSON.parse(JSON.stringify(f));
      if (existing) { store.updateList(existing.uid, x => { x.filter = filter; }); store.renameList(existing.uid, n); m.close(); done && done(); }
      else { const l = store.createList(n, { auto: true, filter }); m.close(); location.hash = '#/listas/' + encodeURIComponent(l.uid); }
    } }, t('save')))), { wide: true });
  setTimeout(() => name.focus(), 50);
}
