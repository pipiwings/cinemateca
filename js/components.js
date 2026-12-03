// Componentes de interfaz compartidos.
import { h, icon, norm, modal, toast } from './util.js';
import { t } from './i18n.js';
import { img, details as tmdbDetails } from './tmdb.js';
import * as store from './store.js';
import { settings, COUNTRIES } from './settings.js';

export function poster(path, size = 'w342', alt = '') {
  if (!path) return h('div', { class: 'poster ph' }, h('span', null, alt ? alt.slice(0, 1) : '·'));
  return h('div', { class: 'poster' }, h('img', { src: img(path, size), alt, loading: 'lazy', decoding: 'async' }));
}

export function typeLabel(mediaType, isDoc) {
  if (isDoc) return t('type.doc');
  return mediaType === 'tv' ? t('type.tv') : t('type.movie');
}

export function statusChip(status) {
  if (!status) return null;
  return h('span', { class: 'st st-' + status }, t('status.' + status));
}

export function rewatchChip(w) {
  return w?.rewatch ? h('span', { class: 'st st-rewatch', title: t('rewatch.chip.t') }, '↻ ' + t('rewatch.chip')) : null;
}

// Botón «Volver a ver» (sólo para obras vistas o en curso).
export function rewatchButton(w, onToggle, { small = false } = {}) {
  if (!w || !['seen', 'watching'].includes(w.status)) return null;
  return h('button', { class: 'btn ' + (small ? 'small ' : '') + 'rewatch' + (w.rewatch ? ' on' : ''), 'aria-pressed': String(!!w.rewatch), title: t('rewatch.t'),
    onclick: e => { e.stopPropagation(); onToggle(!w.rewatch); } }, '↻ ', w.rewatch ? t('rewatch.on') : t('rewatch.add'));
}

// Enlace a la pantalla de obras similares.
export function similarLink(mediaType, tmdbId, { cls = 'btn small', label = true } = {}) {
  if (!tmdbId) return null;
  return h('a', { class: cls + ' btn-sim', href: `#/similar/${mediaType}/${tmdbId}`, title: t('sim.t') }, icon('similar'), label ? h('span', null, t('sim.btn')) : null);
}

// Pedir un texto (nombre de lista, etc.) en una ventanita propia.
export function askText(title, value = '', placeholder = '') {
  return new Promise(resolve => {
    let done = false;
    const inp = h('input', { type: 'text', class: 'inp wide', value, placeholder, 'aria-label': title });
    const ok = () => { const v = inp.value.trim(); if (!v) return; done = true; m.close(); resolve(v); };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok(); });
    const m = modal(h('div', null, h('h2', null, title), inp, h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: ok }, t('save')))),
      { onClose: () => { if (!done) resolve(null); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 50);
  });
}

// Botón «Lista»: agrega o quita la obra de listas a mano. ensure() devuelve la obra (agregándola sin estado si hace falta).
export function listButton(uid, ensure, { cls = 'btn small', onChange } = {}) {
  const n = store.listsOf(uid).length;
  const btn = h('button', { class: cls + ' btn-list' + (n ? ' on' : ''), title: t('lists.add.t'), onclick: e => { e.preventDefault(); e.stopPropagation(); listMenu(btn, uid, ensure, onChange); } },
    icon('list'), h('span', null, n ? t('lists.add.n', { n }) : t('lists.add')));
  return btn;
}

function listMenu(anchor, uid, ensure, onChange) {
  document.querySelectorAll('.popmenu').forEach(x => x.remove());
  const toggle = async (l, inIt) => {
    menu.remove();
    try {
      const w = await ensure();
      if (!w) return;
      if (inIt) { store.removeFromList(l.uid, w.uid); toast(t('lists.removed', { l: store.listName(l) })); }
      else { store.addToList(l.uid, w.uid); toast(t('lists.added', { l: store.listName(l) })); }
      onChange && onChange();
    } catch (e) { toast(t('err.generic') + ': ' + e.message, 'bad'); }
  };
  const manual = store.listLists().filter(l => !l.auto);
  const menu = h('div', { class: 'popmenu listmenu', role: 'menu' },
    h('div', { class: 'pm-h' }, t('lists.add.t')),
    manual.map(l => { const inIt = (l.items || []).includes(uid); return h('button', { role: 'menuitemcheckbox', 'aria-checked': String(inIt), class: inIt ? 'on' : '', onclick: () => toggle(l, inIt) }, h('span', { class: 'lm-c' }, inIt ? '✓' : ''), store.listName(l)); }),
    h('button', { role: 'menuitem', class: 'lm-new', onclick: async () => { menu.remove(); const name = await askText(t('lists.new'), '', t('lists.name.ph')); if (name) toggle(store.createList(name), false); } }, '+ ', t('lists.newfrom')));
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(window.innerWidth - 240, r.left + window.scrollX)) + 'px';
  menu.style.top = (r.bottom + window.scrollY + 4) + 'px';
  setTimeout(() => document.addEventListener('click', function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', off); } }), 0);
}

// Listas a mano en las que está la obra (enlaces).
export function listChips(uid) {
  const ls = store.listsOf(uid);
  return ls.length ? ls.map(l => h('a', { class: 'st st-list', href: '#/listas/' + encodeURIComponent(l.uid) }, '≡ ' + store.listName(l))) : null;
}

export function ratingBadge(r) {
  if (!r) return null;
  return h('span', { class: 'myrating', title: t('rating.mine') }, String(r));
}

// Selector de estado. Si la obra no está en la colección, tocar un estado la agrega.
export function statusControl(current, onPick, { allowClear = true } = {}) {
  const wrap = h('div', { class: 'seg status-seg', role: 'group', 'aria-label': t('status.label') });
  for (const s of store.STATUSES) {
    wrap.appendChild(h('button', {
      class: 'seg-b' + (current === s ? ' on st-' + s : ''), 'aria-pressed': String(current === s),
      onclick: () => onPick(current === s && allowClear ? null : s),
    }, t('status.' + s)));
  }
  return wrap;
}

// Valoración 1 a 10, siempre a la vista.
export function ratingControl(current, onPick, { small = false } = {}) {
  const wrap = h('div', { class: 'rating' + (small ? ' small' : ''), role: 'group', 'aria-label': t('rating.mine') });
  for (let i = 1; i <= 10; i++) {
    wrap.appendChild(h('button', {
      class: 'rt' + (current && i <= current ? ' fill' : '') + (current === i ? ' cur' : ''),
      'aria-label': `${i}/10`, 'aria-pressed': String(current === i),
      onclick: e => { e.stopPropagation(); onPick(current === i ? null : i); },
    }, String(i)));
  }
  return wrap;
}

// Editor de etiquetas / géneros personales con autocompletado.
export function tokenEditor(values, suggestions, onChange, { placeholder = '', cls = '', label = v => v, aliases = v => [v], onOpen = null } = {}) {
  const same = (s, q) => aliases(s).some(a => norm(a) === q);
  let vals = [...values];
  const box = h('div', { class: 'tokens ' + cls });
  const input = h('input', { type: 'text', placeholder, 'aria-label': placeholder, autocomplete: 'off' });
  const list = h('div', { class: 'suggest' });
  const render = () => {
    [...box.querySelectorAll('.token')].forEach(x => x.remove());
    for (const v of vals) {
      box.insertBefore(h('span', { class: 'token' }, onOpen ? h('button', { class: 'token-open', title: t('tags.open'), onclick: () => onOpen(v) }, label(v)) : label(v),
        h('button', { class: 'token-x', 'aria-label': t('remove') + ' ' + label(v), onclick: () => { vals = vals.filter(x => x !== v); render(); onChange(vals); } }, '×')), input);
    }
  };
  const add = v => {
    v = v.trim().replace(/\s+/g, ' ');
    if (!v) return;
    const existing = suggestions().find(s => same(s, norm(v)));
    if (existing) v = existing;
    if (!vals.includes(v)) { vals.push(v); render(); onChange(vals); }
    input.value = ''; list.innerHTML = '';
  };
  const showSug = () => {
    const q = norm(input.value);
    list.innerHTML = '';
    if (!q) return;
    const opts = suggestions().filter(s => !vals.includes(s) && aliases(s).some(a => norm(a).includes(q))).slice(0, 8);
    for (const o of opts) list.appendChild(h('button', { class: 'sug', onmousedown: e => { e.preventDefault(); add(o); } }, label(o)));
    if (!opts.some(o => same(o, q))) list.appendChild(h('button', { class: 'sug new', onmousedown: e => { e.preventDefault(); add(input.value); } }, t('tags.create', { v: input.value.trim() })));
  };
  input.addEventListener('input', showSug);
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(input.value); }
    else if (e.key === 'Backspace' && !input.value && vals.length) { vals.pop(); render(); onChange(vals); }
  });
  input.addEventListener('blur', () => setTimeout(() => { list.innerHTML = ''; }, 150));
  box.appendChild(input);
  render();
  return h('div', { class: 'token-wrap' }, box, list);
}

export function countrySelect(value, onChange) {
  const sel = h('select', { class: 'sel', 'aria-label': t('settings.country'), onchange: () => onChange(sel.value) },
    COUNTRIES.map(([c, n]) => h('option', { value: c, selected: c === value }, `${c} · ${n}`)));
  return sel;
}

// Tarjeta de resultado (búsqueda / exploración).
export function resultCard(b, { onAdd, compact = false, addStatuses } = {}) {
  const inCol = store.findWork(b.mediaType, b.tmdbId);
  const href = `#/t/${b.mediaType}/${b.tmdbId}`;
  const title = inCol ? store.displayTitle(inCol) : (settings.titleLang === 'original' ? b.originalTitle || b.title : b.title);
  const secondary = settings.titleLang === 'original' ? b.title : b.originalTitle;
  const card = h('article', { class: 'rcard' + (inCol ? ' in' : '') },
    h('a', { href, class: 'rcard-link', 'aria-label': title },
      poster(b.poster, 'w342', title),
      h('div', { class: 'rcard-body' },
        h('div', { class: 'rcard-title' }, title),
        secondary && norm(secondary) !== norm(title) ? h('div', { class: 'rcard-orig' }, secondary) : null,
        h('div', { class: 'rcard-meta' }, [b.year, typeLabel(b.mediaType, b.genreIds?.includes(99))].filter(Boolean).join(' · ')),
        b.roles ? h('div', { class: 'rcard-roles' }, b.roles.slice(0, 2).join(', ')) : null,
      )),
    h('div', { class: 'rcard-foot' },
      inCol ? h('span', { class: 'rcard-in' }, statusChip(inCol.status) || h('span', { class: 'st' }, t('status.none')), rewatchChip(inCol), ratingBadge(inCol.rating), h('span', { class: 'code' }, inCol.code))
        : h('button', { class: 'btn-add', onclick: e => { e.preventDefault(); quickAddMenu(e.currentTarget, b, onAdd, addStatuses); } }, icon('plus'), t('add')),
      compact ? null : h('a', { class: 'btn-where', href: href + '?watch', title: t('watch.where') }, icon('play'), h('span', null, t('watch.short'))),
      compact ? null : similarLink(b.mediaType, b.tmdbId, { cls: 'btn-where' }),
      compact ? null : listButton(store.workUid(b.mediaType, b.tmdbId),
        async () => store.findWork(b.mediaType, b.tmdbId) || store.addWork(await tmdbDetails(b.mediaType, b.tmdbId), null),
        { cls: 'btn-where', onChange: () => card.replaceWith(resultCard(b, { onAdd })) }),
    ));
  return card;
}

// «null» en la lista = agregar sin estado (sólo para las sugerencias de etiquetas).
export function quickAddMenu(anchor, b, onAdd, statuses = store.STATUSES) {
  document.querySelectorAll('.popmenu').forEach(x => x.remove());
  const menu = h('div', { class: 'popmenu', role: 'menu' },
    statuses.map(s => h('button', { role: 'menuitem', onclick: () => { menu.remove(); onAdd && onAdd(b, s); } }, s ? t('status.' + s) : t('tagsug.only'))));
  document.body.appendChild(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.min(window.innerWidth - 180, r.left + window.scrollX) + 'px';
  menu.style.top = (r.bottom + window.scrollY + 4) + 'px';
  setTimeout(() => document.addEventListener('click', function off(e) { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', off); } }), 0);
}

export function section(title, body, { collapsed = false, cls = '', extra = null, id } = {}) {
  const d = h('details', { class: 'sec ' + cls, open: !collapsed, id });
  d.appendChild(h('summary', null, h('span', { class: 'sec-t' }, title), extra, icon('chevron')));
  d.appendChild(h('div', { class: 'sec-b' }, body));
  return d;
}

export function errorBox(e, retry) {
  const code = e?.message || String(e);
  const msg = code === 'NO_KEY' ? t('err.nokey') : code === 'BAD_KEY' ? t('err.badkey') : code === 'NETWORK' ? t('err.network') : t('err.generic') + ' (' + code + ')';
  return h('div', { class: 'errbox' }, h('p', null, msg),
    code === 'NO_KEY' || code === 'BAD_KEY' ? h('a', { class: 'btn', href: '#/ajustes' }, t('nav.settings')) : null,
    retry ? h('button', { class: 'btn', onclick: retry }, t('retry')) : null);
}

export function spinner() { return h('div', { class: 'spin', 'aria-label': '…' }); }
