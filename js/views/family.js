// Árbol de familia: la saga de TMDB más las relaciones de la colección (precuelas, spin-offs, cruces…).
import { h, clear, icon, debounce, toast, modal, norm } from '../util.js';
import { t } from '../i18n.js';
import * as tmdb from '../tmdb.js';
import * as store from '../store.js';
import { poster, spinner } from '../components.js';

// Relaciones que hacen «familia». Los cruces unen familias distintas sin mezclarlas.
const FAMILY = new Set(['sequel', 'prequel', 'remake', 'spinoff', 'universe']);
const LINE = new Set(['sequel', 'prequel']);
const INVERSE = { sequel: 'prequel', prequel: 'sequel', remake: 'original', spinoff: 'origin', universe: 'universe' };
const colOf = w => w?.data?.collection?.id || null;
const yearOf = w => Number(store.displayYear(w)) || 9999;

// «Alien - Colección», «Alien Collection», «Colección Alien» → «Alien».
export function colName(n) {
  return (n || '').replace(/^(Colecci[oó]n|Saga)\s+(de\s+)?/i, '').replace(/\s*[-–:]?\s*(Colecci[oó]n|Collection|Saga)$/i, '').trim();
}

function index() {
  const byCol = new Map(), adj = new Map();
  for (const w of store.listWorks()) {
    const c = colOf(w);
    if (c) { if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push(w.uid); }
  }
  for (const r of store.listRels()) {
    for (const [a, b, dir] of [[r.from, r.to, 'fwd'], [r.to, r.from, 'inv']]) {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ rel: r, other: b, dir });
    }
  }
  return { byCol, adj };
}

// Obras de la colección que forman familia con las de partida.
function component(starts, idx) {
  const seen = new Set(starts), q = [...starts];
  while (q.length && seen.size < 200) {
    const x = q.shift();
    const next = [...(idx.byCol.get(colOf(store.getWork(x))) || [])];
    for (const e of idx.adj.get(x) || []) if (FAMILY.has(e.rel.type)) next.push(e.other);
    for (const n of next) if (!seen.has(n)) { seen.add(n); q.push(n); }
  }
  return [...seen].map(store.getWork).filter(Boolean);
}

// Saga principal: la que empezó todo (la de la obra más antigua); si empatan, la que más obras tiene.
function mainCol(ws) {
  const cnt = new Map();
  for (const w of ws) { const c = colOf(w); if (c) cnt.set(c, (cnt.get(c) || 0) + 1); }
  const first = c => Math.min(...ws.filter(w => colOf(w) === c).map(yearOf));
  return [...cnt.keys()].sort((a, b) => first(a) - first(b) || cnt.get(b) - cnt.get(a))[0] || null;
}

function familyName(ws) {
  const c = mainCol(ws);
  const w = c ? ws.find(x => colOf(x) === c) : [...ws].sort((a, b) => yearOf(a) - yearOf(b))[0];
  return c ? colName(w.data.collection.name) : store.displayTitle(w);
}

function familySeed(ws) {
  const c = mainCol(ws);
  return [...ws].filter(w => !c || colOf(w) === c).sort((a, b) => yearOf(a) - yearOf(b))[0];
}

// Todas las familias con dos obras o más (para Listas).
export function allFamilies() {
  const idx = index(), done = new Set(), out = [];
  for (const w of store.listWorks()) {
    if (done.has(w.uid)) continue;
    const ws = component([w.uid], idx);
    ws.forEach(x => done.add(x.uid));
    if (ws.length >= 2) out.push({ name: familyName(ws), seed: familySeed(ws), works: ws.sort((a, b) => yearOf(a) - yearOf(b)) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// ¿Tiene sentido ofrecer el árbol desde esta obra?
export function hasFamily(w) {
  if (!w) return false;
  if (colOf(w)) return true;
  return store.relationsOf(w.uid).some(r => FAMILY.has(r.rel.type) || r.rel.type === 'crossover');
}

export const familyHref = u => '#/familia/' + encodeURIComponent(u);

// ---------- Armado del árbol ----------
async function build(seedUid) {
  const idx = index();
  let seedW = store.getWork(seedUid);
  let seedCol = null;
  if (!seedW) {
    // Obra que no está en la colección: se parte de su saga.
    const [mt, id] = seedUid.split(':');
    const d = await tmdb.details(mt, Number(id));
    if (d.collection) seedCol = d.collection;
  }
  const starts = seedW ? [seedUid] : seedCol ? (idx.byCol.get(seedCol.id) || []) : [];
  const owned = component(starts, idx);
  const inFam = new Set(owned.map(w => w.uid));

  const nodes = new Map();   // clave (tipo:id o uid) → nodo
  const addOwned = (w, extra = {}) => {
    if (!nodes.has(w.uid)) nodes.set(w.uid, { key: w.uid, w, col: colOf(w), title: store.displayTitle(w), year: store.displayYear(w), poster: store.displayPoster(w), status: w.status || null, owned: true, href: w.tmdbId ? `#/t/${w.mediaType}/${w.tmdbId}` : `#/w/${encodeURIComponent(w.uid)}` });
    return Object.assign(nodes.get(w.uid), extra);
  };
  owned.forEach(w => addOwned(w));

  const cols = new Map();
  for (const w of owned) if (colOf(w)) cols.set(colOf(w), w.data.collection.name);
  if (seedCol) cols.set(seedCol.id, seedCol.name);
  if (tmdb.hasKey()) {
    await Promise.all([...cols.keys()].map(async id => {
      try {
        for (const b of await tmdb.collectionParts(id)) {
          const u = store.workUid(b.mediaType, b.tmdbId);
          const n = nodes.get(u);
          if (n) n.col = id;
          else nodes.set(u, { key: u, col: id, title: b.title, year: b.year, poster: b.poster, status: null, owned: false, href: `#/t/${b.mediaType}/${b.tmdbId}` });
        }
      } catch { /* sin la saga completa */ }
    }));
  }

  // Grupos: cada saga es una rama; la principal es la que empezó todo.
  const count = new Map();
  for (const n of nodes.values()) if (n.col) count.set(n.col, (count.get(n.col) || 0) + 1);
  const minYear = c => Math.min(...[...nodes.values()].filter(n => n.col === c).map(n => Number(n.year) || 9999));
  const main = [...count.keys()].sort((a, b) => minYear(a) - minYear(b) || count.get(b) - count.get(a))[0] || null;
  const group = new Map();   // clave de nodo → clave de grupo
  for (const n of nodes.values()) if (n.col) group.set(n.key, 'c:' + n.col);
  if (!main && nodes.has(seedUid)) group.set(seedUid, 'main');
  const mainKey = main ? 'c:' + main : 'main';
  const how = new Map();     // grupo → cómo se une al resto («precuelas», «spin-offs»…)

  // Una secuela se suma a la línea de su pariente; una precuela de la línea principal va a «Precuelas»; el resto forma ramas por tipo.
  const rank = k => k === 'sequel' ? 0 : k === 'prequel' ? 1 : 2;
  for (let changed = true; changed;) {
    changed = false;
    for (const n of nodes.values()) {
      if (group.has(n.key) || !n.owned) continue;
      const es = (idx.adj.get(n.key) || []).filter(e => FAMILY.has(e.rel.type) && group.has(e.other))
        .map(e => ({ e, kind: e.dir === 'inv' ? e.rel.type : INVERSE[e.rel.type] })).sort((a, b) => rank(a.kind) - rank(b.kind));
      if (!es.length) continue;
      const { e, kind } = es[0];
      const og = group.get(e.other);
      const g = kind === 'sequel' || (kind === 'prequel' && og !== mainKey) ? og : 'r:' + kind;
      group.set(n.key, g);
      if (g.startsWith('r:')) how.set(g, kind);
      changed = true;
    }
  }
  for (const n of nodes.values()) if (!group.has(n.key)) { group.set(n.key, 'r:universe'); how.set('r:universe', 'universe'); }

  // Cómo se une cada saga secundaria al resto.
  for (const [k] of count) {
    const gk = 'c:' + k;
    if (gk === mainKey || how.has(gk)) continue;
    for (const n of nodes.values()) {
      if (group.get(n.key) !== gk) continue;
      const e = (idx.adj.get(n.key) || []).find(e => FAMILY.has(e.rel.type) && group.has(e.other) && group.get(e.other) !== gk);
      if (e) { how.set(gk, e.dir === 'fwd' ? INVERSE[e.rel.type] : e.rel.type); break; }
    }
  }

  // Cruces: obras de otras familias unidas por un «cruce».
  const cross = new Map(), links = new Map();
  for (const u of inFam) for (const e of idx.adj.get(u) || []) {
    if (e.rel.type !== 'crossover' || inFam.has(e.other)) continue;
    const w = store.getWork(e.other);
    if (w) cross.set(w.uid, w);
  }
  for (const w of cross.values()) {
    addOwned(w, { cross: true });
    group.set(w.uid, 'x');
    // Familias a las que lleva el cruce: la propia y las que también cruza.
    const others = [w.uid, ...(idx.adj.get(w.uid) || []).filter(e => e.rel.type === 'crossover' && !inFam.has(e.other)).map(e => e.other)];
    for (const o of others) {
      const ws = component([o], idx);
      if (ws.some(x => inFam.has(x.uid))) continue;
      const name = familyName(ws);
      if (ws.length && !links.has(name)) links.set(name, familySeed(ws).uid);
    }
  }

  const groups = new Map();
  for (const n of nodes.values()) {
    const g = group.get(n.key);
    if (!groups.has(g)) groups.set(g, { key: g, nodes: [] });
    groups.get(g).nodes.push(n);
  }
  const byYear = (a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999);
  const order = ['prequel', 'sequel', 'spinoff', 'universe', 'remake', 'original', 'origin'];
  const branches = [...groups.values()].map(g => {
    g.nodes.sort(byYear);
    g.main = g.key === mainKey;
    g.col = g.key.startsWith('c:') ? cols.get(Number(g.key.slice(2))) || null : null;
    g.how = g.key === 'x' ? 'crossover' : how.get(g.key) || (g.main ? null : 'universe');
    return g;
  }).sort((a, b) => (b.main - a.main) || (a.key === 'x') - (b.key === 'x') || order.indexOf(a.how) - order.indexOf(b.how) || byYear(a.nodes[0], b.nodes[0]));

  const famWorks = owned;
  const mainName = main ? colName(cols.get(main)) : famWorks.length ? familyName(famWorks) : '';
  return { name: mainName, branches, links: [...links], nodes: [...nodes.values()].filter(n => !n.cross), mainKey };
}

// ---------- Pantalla ----------
export async function render(root, uid) {
  clear(root); root.className = 'view view-family';
  root.appendChild(spinner());
  let fam;
  try { fam = await build(uid); }
  catch (e) { clear(root).appendChild(h('p', { class: 'empty' }, e.message)); return; }
  clear(root);
  const redraw = () => render(root, uid);
  document.title = t('fam.title', { n: fam.name }) + ' — CINEMATECA';
  const seen = fam.nodes.filter(n => n.status === 'seen').length;
  const total = fam.nodes.length;
  root.appendChild(h('div', { class: 'list-head' },
    h('a', { class: 'link small', href: '#/listas' }, '← ' + t('fam.all')),
    h('h1', null, '🌳 ' + t('fam.title', { n: fam.name })),
    total ? h('div', { class: 'progress' }, h('div', { class: 'bar' }, h('span', { style: { width: Math.round(100 * seen / total) + '%' } })), h('div', { class: 'small' }, t('fam.seen', { s: seen, n: total }))) : null,
    h('div', { class: 'fam-legend small' }, ['seen', 'watching', 'want', 'dropped'].map(s => h('span', { class: 'fl-i st-' + s }, t('status.' + s))), h('span', { class: 'fl-i fl-none' }, t('fam.notmine')))));

  // La raíz es la primera obra de la línea principal; las ramas cuelgan de ella.
  const main = fam.branches.find(b => b.main) || fam.branches[0];
  const rootNode = main?.nodes[0];
  const rest = main ? main.nodes.slice(1) : [];
  const anchor = () => ensureOwned(fam.branches.find(b => b.main)?.nodes.find(n => n.owned) || rootNode);
  const before = fam.branches.filter(b => !b.main && b.how === 'prequel');
  const after = fam.branches.filter(b => !b.main && b.how !== 'prequel');

  const col = (b, nodes) => h('div', { class: 'ft-col' + (b.main ? ' main' : '') },
    h('div', { class: 'ft-label' }, h('b', null, b.main ? t('fam.main') : t('fam.b.' + b.how)), b.col && !b.main ? h('small', { class: 'muted' }, colName(b.col)) : null),
    h('div', { class: 'ft-stack' }, nodes.map(n => h('div', { class: 'ft-cell' }, node(n, uid),
      b.key === 'x' && n.owned ? h('button', { class: 'ft-mini', onclick: () => pickWork(t('fam.crosswith', { t: n.title }), async u => { store.addRelation(n.key, u, 'crossover'); }, redraw) }, '＋ ' + t('fam.crossbtn')) : null))),
    b.key === 'x' && fam.links.length ? h('div', { class: 'fb-links' }, fam.links.map(([name, u]) =>
      h('a', { class: 'btn small', href: familyHref(u) }, '↪ ' + t('fam.title', { n: name })))) : null,
    h('button', { class: 'ft-add', onclick: () => addToBranch(b, fam, anchor, redraw) }, '＋ ' + t('fam.addhere')));

  const cols = [...before.map(b => col(b, b.nodes)), main ? col(main, rest) : null, ...after.map(b => col(b, b.nodes)),
    h('div', { class: 'ft-col ft-new' }, h('button', { class: 'ft-add big', onclick: () => newBranch(fam, anchor, redraw) }, '＋ ' + t('fam.newbranch')))].filter(Boolean);

  const scroller = h('div', { class: 'ft-scroll' },
    h('div', { class: 'ft' },
      rootNode ? h('div', { class: 'ft-root' }, node(rootNode, uid)) : null,
      h('div', { class: 'ft-kids' }, cols)));
  root.appendChild(scroller);
  // Centrar la raíz cuando el árbol no entra a lo ancho.
  requestAnimationFrame(() => { scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2; });
}

function node(n, seedUid) {
  return h('a', { class: 'fam-node' + (n.owned ? '' : ' notmine') + (n.status ? ' st-' + n.status : '') + (n.key === seedUid ? ' here' : ''), href: n.href },
    poster(n.poster, 'w92', n.title),
    h('span', { class: 'fn-t' }, h('b', null, n.title),
      h('small', null, [n.year || t('fam.soon'), n.status ? t('status.' + n.status) : n.owned ? t('status.none') : t('fam.notmine')].join(' · '))));
}

// Una obra que todavía no está en la colección se agrega sin estado para poder relacionarla.
async function ensureOwned(n) {
  if (!n) return null;
  const w = store.getWork(n.key);
  if (w) return w.uid;
  const [mt, id] = n.key.split(':');
  return store.addWork(await tmdb.details(mt, Number(id)), null).uid;
}

// ＋ al pie de una rama: la obra nueva continúa esa rama.
function addToBranch(b, fam, anchor, redraw) {
  const label = b.main ? t('fam.main') : t('fam.b.' + b.how);
  pickWork(t('fam.addto', { b: label }), async u => {
    if (b.key === 'x') { store.addRelation(await anchor(), u, 'crossover'); return; }
    const last = [...b.nodes].reverse().find(n => n.owned) || b.nodes[b.nodes.length - 1];
    store.addRelation(await ensureOwned(last), u, 'sequel');
  }, redraw);
}

// ＋ Nueva rama: primero el tipo, después la película.
function newBranch(fam, anchor, redraw) {
  const types = ['prequel', 'sequel', 'spinoff', 'remake', 'universe', 'crossover'];
  const box = h('div', { class: 'ft-modal' });
  const m = modal(box);
  box.append(h('h2', null, t('fam.newbranch')), h('p', { class: 'muted small' }, t('fam.pick.type', { t: fam.name })),
    h('div', { class: 'ft-types' }, types.map(k => h('button', { class: 'btn ft-type', onclick: () => {
      m.close();
      pickWork(t('fam.b.' + k), async u => { store.addRelation(await anchor(), u, k); }, redraw);
    } }, t('fam.b.' + k)))));
  setTimeout(() => box.querySelector('button.ft-type')?.focus(), 50);
}

// Buscador: colección + TMDB. Lo elegido que no está en la colección se agrega sin estado.
function pickWork(title, onPick, redraw) {
  const box = h('div', { class: 'ft-modal' });
  const q = h('input', { type: 'search', class: 'inp wide', placeholder: t('rel.search.ph') });
  const res = h('div', { class: 'relres' });
  const m = modal(box);
  const choose = async it => {
    try {
      let u = it.uid;
      if (!store.getWork(u)) u = store.addWork(await tmdb.details(it.basic.mediaType, it.basic.tmdbId), null).uid;
      await onPick(u);
      m.close(); toast(t('fam.added', { t: it.title })); redraw();
    } catch (e) { toast(e.message, 'bad'); }
  };
  const row = it => h('button', { class: 'relitem pick', onclick: () => choose(it) }, poster(it.poster, 'w92'),
    h('span', null, h('b', null, it.title), h('small', null, [it.year, it.code, it.external ? t('rel.willadd') : null].filter(Boolean).join(' · '))));
  const search = debounce(async () => {
    const s = norm(q.value);
    clear(res);
    if (!s) return;
    const local = store.listWorks().filter(x => store.searchText(x).includes(s)).slice(0, 6)
      .map(x => ({ uid: x.uid, title: store.displayTitle(x), year: store.displayYear(x), poster: store.displayPoster(x), code: x.code }));
    local.forEach(it => res.appendChild(row(it)));
    if (!tmdb.hasKey()) return;
    try {
      const r = await tmdb.search(q.value, { type: 'all' });
      for (const b of r.works.slice(0, 10)) {
        const u = store.workUid(b.mediaType, b.tmdbId);
        if (local.some(l => l.uid === u)) continue;
        res.appendChild(row({ uid: u, basic: b, title: b.title, year: b.year, poster: b.poster, external: !store.getWork(u) }));
      }
    } catch { /* sólo resultados locales */ }
  }, 300);
  q.addEventListener('input', search);
  box.append(h('h2', null, title), q, res);
  setTimeout(() => q.focus(), 50);
}

// Tarjeta para Listas.
export function familyCard(f) {
  const posters = f.works.map(store.displayPoster).filter(Boolean).slice(0, 4);
  const s = f.works.filter(w => w.status === 'seen').length;
  return h('a', { class: 'lcard', href: familyHref(f.seed.uid) },
    h('div', { class: 'lc-posters' }, posters.map(p => poster(p, 'w154'))),
    h('div', { class: 'lc-body' },
      h('b', null, '🌳 ' + t('fam.title', { n: f.name })),
      h('small', { class: 'muted' }, t('fam.card', { n: f.works.length, s }))));
}
