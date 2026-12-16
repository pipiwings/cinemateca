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

// Nombres de las sagas en el idioma de los títulos (se completan al abrir un árbol).
const colNames = new Map();
async function loadColName(id) {
  if (!id || colNames.has(id) || !tmdb.hasKey()) return;
  try { const n = await tmdb.collectionName(id); if (n) colNames.set(id, n); } catch { /* queda el guardado */ }
}

function familyName(ws) {
  const c = mainCol(ws);
  const w = c ? ws.find(x => colOf(x) === c) : [...ws].sort((a, b) => yearOf(a) - yearOf(b))[0];
  return c ? colName(colNames.get(c) || w.data.collection.name) : store.displayTitle(w);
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

// ¿Es una película de cruce dentro de la saga de su propia familia?
function standaloneCross(u, idx) {
  const fam = new Set(component([u], idx).map(x => x.uid));
  return (idx.adj.get(u) || []).some(e => e.rel.type === 'crossover' && fam.has(e.other));
}

export const familyHref = u => '#/familia/' + encodeURIComponent(u);

// ---------- Armado del árbol ----------
const byYear = (a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999);
const mkOwned = w => ({ key: w.uid, w, col: colOf(w), title: store.displayTitle(w), year: store.displayYear(w), poster: store.displayPoster(w), status: w.status || null, owned: true, href: w.tmdbId ? `#/t/${w.mediaType}/${w.tmdbId}` : `#/w/${encodeURIComponent(w.uid)}` });
const mkFree = b => ({ key: store.workUid(b.mediaType, b.tmdbId), col: null, title: b.title, year: b.year, poster: b.poster, status: null, owned: false, href: `#/t/${b.mediaType}/${b.tmdbId}` });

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
  owned.forEach(w => nodes.set(w.uid, mkOwned(w)));

  const cols = new Map();
  for (const w of owned) if (colOf(w)) cols.set(colOf(w), w.data.collection.name);
  if (seedCol) cols.set(seedCol.id, seedCol.name);
  await Promise.all([...cols.keys()].map(loadColName));
  for (const id of cols.keys()) if (colNames.has(id)) cols.set(id, colNames.get(id));
  if (tmdb.hasKey()) {
    await Promise.all([...cols.keys()].map(async id => {
      try {
        for (const b of await tmdb.collectionParts(id)) {
          const u = store.workUid(b.mediaType, b.tmdbId);
          const n = nodes.get(u);
          if (n) n.col = id;
          else nodes.set(u, { ...mkFree(b), col: id });
        }
      } catch { /* sin la saga completa */ }
    }));
  }

  // Un cruce marcado a mano gana sobre la saga de TMDB (p. ej. Freddy vs. Jason figura en la saga de Viernes 13).
  const crossIn = new Set();
  for (const r of store.listRels()) if (r.type === 'crossover' && inFam.has(r.from) && inFam.has(r.to)) crossIn.add(r.to);
  for (const u of crossIn) nodes.delete(u);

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
      if (g.startsWith('r:') && !how.has(g)) how.set(g, kind);
      changed = true;
    }
  }
  for (const n of nodes.values()) if (!group.has(n.key)) { group.set(n.key, 'r:universe'); how.set('r:universe', 'universe'); }
  // Una película de la saga marcada como precuela de otra de la saga (Prey) pasa a «Precuelas».
  for (const n of nodes.values()) {
    if (!n.owned || group.get(n.key) !== mainKey) continue;
    if ((idx.adj.get(n.key) || []).some(e => e.rel.type === 'prequel' && e.dir === 'inv' && group.get(e.other) === mainKey && !n.prequelOf)) {
      n.prequelOf = true; group.set(n.key, 'r:prequel'); how.set('r:prequel', 'prequel');
    }
  }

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

  // Cruces: cada película que cruza con otra saga se muestra con su propia saga y con las sagas con las que se cruza.
  const xg = new Map();
  for (const u of crossIn) {
    const w = store.getWork(u);
    if (w) xg.set(u, { key: u, colId: null, col: null, members: new Map([[u, w]]), others: new Map() });
  }
  for (const u of inFam) for (const e of idx.adj.get(u) || []) {
    if (crossIn.has(u) || e.rel.type !== 'crossover' || inFam.has(e.other)) continue;
    const w = store.getWork(e.other);
    if (!w) continue;
    // Una película de cruce que TMDB mete en la saga de otra familia (Freddy vs. Jason) va sola, sin esa saga.
    const alone = standaloneCross(w.uid, idx);
    const k = alone ? w.uid : colOf(w) || w.uid;
    if (!xg.has(k)) xg.set(k, { key: k, alone, colId: alone ? null : colOf(w), col: !alone && colOf(w) ? w.data.collection.name : null, members: new Map(), others: new Map() });
    xg.get(k).members.set(w.uid, w);
  }
  for (const g of xg.values()) {
    await Promise.all([g.colId, ...[...g.members.values()].flatMap(w => (idx.adj.get(w.uid) || []).filter(e => e.rel.type === 'crossover').map(e => component([e.other], idx)).flat().map(colOf))].map(loadColName));
    if (g.colId && colNames.has(g.colId)) g.col = colNames.get(g.colId);
    const own = crossIn.has(g.key) || g.alone ? new Set([g.key]) : new Set(component([...g.members.keys()], idx).map(x => x.uid));
    for (const w of g.members.values()) for (const e of idx.adj.get(w.uid) || []) {
      if (e.rel.type !== 'crossover' || inFam.has(e.other) || own.has(e.other)) continue;
      const ws = component([e.other], idx);
      if (!ws.length) continue;
      const name = familyName(ws);
      if (!g.others.has(name)) g.others.set(name, familySeed(ws).uid);
    }
    const ns = new Map([...g.members.values()].map(w => [w.uid, mkOwned(w)]));
    if (g.colId && tmdb.hasKey()) {
      try {
        for (const b of await tmdb.collectionParts(g.colId)) {
          const u = store.workUid(b.mediaType, b.tmdbId);
          if (!ns.has(u)) ns.set(u, store.getWork(u) ? mkOwned(store.getWork(u)) : mkFree(b));
        }
      } catch { /* sólo las que están en la colección */ }
    }
    g.nodes = [...ns.values()].sort(byYear);
  }

  const groups = new Map();
  for (const n of nodes.values()) {
    const g = group.get(n.key);
    if (!groups.has(g)) groups.set(g, { key: g, nodes: [] });
    groups.get(g).nodes.push(n);
  }
  const order = ['prequel', 'sequel', 'spinoff', 'universe', 'remake', 'original', 'origin'];
  // Una sola columna por tipo: dos ramas de remakes (una a mano y otra que TMDB agrupa como saga) se juntan.
  const byHow = new Map();
  for (const g of groups.values()) {
    g.main = g.key === mainKey;
    g.col = g.key.startsWith('c:') ? cols.get(Number(g.key.slice(2))) || null : null;
    g.how = g.key.startsWith('r:') ? g.key.slice(2) : how.get(g.key) || (g.main ? null : 'universe');
    const k = g.main ? 'main' : g.how;
    const prev = byHow.get(k);
    if (prev) { prev.nodes.push(...g.nodes); prev.col = null; }
    else byHow.set(k, g);
  }
  const branches = [...byHow.values()].map(g => {
    g.nodes.sort(byYear);
    return g;
  }).sort((a, b) => (b.main - a.main) || order.indexOf(a.how) - order.indexOf(b.how) || byYear(a.nodes[0], b.nodes[0]));

  const famWorks = owned;
  const mainName = main ? colName(cols.get(main)) : famWorks.length ? familyName(famWorks) : '';
  return { name: mainName, branches, cross: [...xg.values()], nodes: [...nodes.values()], mainKey, mainCol: main };
}

// Modo edición (se mantiene al redibujar el mismo árbol).
let editing = null;

// ---------- Pantalla ----------
export async function render(root, uid) {
  clear(root); root.className = 'view view-family';
  root.appendChild(spinner());
  let fam;
  try { fam = await build(uid); }
  catch (e) { clear(root).appendChild(h('p', { class: 'empty' }, e.message)); return; }
  clear(root);
  const redraw = () => render(root, uid);
  const ed = editing === uid;
  document.title = t('fam.title', { n: fam.name }) + ' — CINEMATECA';
  const seen = fam.nodes.filter(n => n.status === 'seen').length;
  const total = fam.nodes.length;
  root.appendChild(h('div', { class: 'list-head' },
    h('a', { class: 'link small', href: '#/listas' }, '← ' + t('fam.all')),
    h('h1', null, '🌳 ' + t('fam.title', { n: fam.name })),
    total ? h('div', { class: 'progress' }, h('div', { class: 'bar' }, h('span', { style: { width: Math.round(100 * seen / total) + '%' } })), h('div', { class: 'small' }, t('fam.seen', { s: seen, n: total }))) : null,
    h('div', { class: 'fam-legend small' }, ['seen', 'watching', 'want', 'dropped'].map(s => h('span', { class: 'fl-i st-' + s }, t('status.' + s))), h('span', { class: 'fl-i fl-none' }, t('fam.notmine'))),
    h('button', { class: 'btn small' + (ed ? ' primary' : ''), onclick: () => { editing = ed ? null : uid; redraw(); } }, ed ? '✓ ' + t('fam.done') : '✎ ' + t('fam.edit')),
    ed ? h('p', { class: 'muted small' }, t('fam.edit.h')) : null));

  // La raíz es la primera obra de la línea principal; las ramas cuelgan de ella.
  const main = fam.branches.find(b => b.main) || fam.branches[0];
  const rootNode = main?.nodes[0];
  const rest = main ? main.nodes.slice(1) : [];
  const anchor = () => ensureOwned(fam.branches.find(b => b.main)?.nodes.find(n => n.owned) || rootNode);
  const before = fam.branches.filter(b => !b.main && b.how === 'prequel');
  const after = fam.branches.filter(b => !b.main && b.how !== 'prequel');

  // Cada columna: lugar de la raíz (sólo la principal la tiene, justo encima), unión con la línea horizontal y la rama.
  const column = (cls, top, ...body) => h('div', { class: 'ft-col' + cls }, h('div', { class: 'ft-top' }, top), h('div', { class: 'ft-join' }), ...body);
  // En modo edición, cada película de la saga puede pasar a «Precuelas» y volver.
  const mainUid = () => ensureOwned(rootNode);
  // Sacar del árbol: se borran los lazos de familia con el resto (lo que vino de la saga de TMDB queda).
  const unlink = keys => {
    const ks = new Set(keys);
    for (const k of ks) for (const r of store.relationsOf(k)) if (FAMILY.has(r.rel.type) && !ks.has(r.other?.uid)) store.removeRelation(r.rel.uid);
  };
  const sameCol = c => fam.nodes.filter(x => x.col === c).length;
  const removable = n => n.owned && !(n.col && sameCol(n.col) > 1) && store.relationsOf(n.key).some(r => FAMILY.has(r.rel.type));
  const rmBtn = n => removable(n) ? h('button', { class: 'ft-mini ft-mv ft-rm', onclick: () => {
    if (!confirm(t('fam.rm.q', { t: n.title }))) return;
    unlink([n.key]); toast(t('fam.rm.done', { t: n.title })); redraw();
  } }, '✕ ' + t('fam.rm')) : null;
  const edNode = (n, b) => {
    if (!ed || n === rootNode) return node(n, uid);
    let btn = null;
    if (b.main) btn = h('button', { class: 'ft-mini ft-mv', onclick: async () => {
      try { store.addRelation(await mainUid(), await ensureOwned(n), 'prequel'); toast(t('fam.mv.done', { t: n.title })); redraw(); } catch (e) { toast(e.message, 'bad'); }
    } }, '⟵ ' + t('fam.mv.pre'));
    else if (n.prequelOf) btn = h('button', { class: 'ft-mini ft-mv', onclick: () => {
      for (const r of store.relationsOf(n.key)) if (r.rel.type === 'prequel' && r.rel.to === n.key) store.removeRelation(r.rel.uid);
      redraw();
    } }, t('fam.mv.back') + ' ⟶');
    const rm = n.prequelOf ? null : rmBtn(n);
    return btn || rm ? h('div', { class: 'ft-ed' }, node(n, uid), btn, rm) : node(n, uid);
  };
  const rmBranch = b => {
    const label = t('fam.b.' + b.how);
    if (!confirm(t('fam.rmb.q', { b: label }))) return;
    unlink(b.nodes.map(n => n.key)); toast(t('fam.rmb.done', { b: label })); redraw();
  };
  const col = (b, nodes) => column(b.main ? ' main' : '', b.main && rootNode ? node(rootNode, uid) : null,
    h('div', { class: 'ft-label' }, h('b', null, b.main ? t('fam.main') : t('fam.b.' + b.how)), b.col && !b.main ? h('small', { class: 'muted' }, colName(b.col)) : null,
      ed && !b.main ? h('button', { class: 'ft-mini ft-mv ft-rm', onclick: () => rmBranch(b) }, '✕ ' + t('fam.rmb')) : null),
    h('div', { class: 'ft-stack' }, nodes.map(n => edNode(n, b))),
    h('button', { class: 'ft-add', onclick: () => addToBranch(b, fam, anchor, redraw) }, '＋ ' + t('fam.addhere')));

  const crossCol = fam.cross.length || before.length + after.length ? column(' cross', null,
    h('div', { class: 'ft-label' }, h('b', null, t('fam.b.crossover')), h('small', { class: 'muted' }, t('fam.x.h', { n: fam.name }))),
    fam.cross.map(g => {
      const first = g.nodes.find(n => n.owned);
      return h('div', { class: 'ft-x' },
        h('div', { class: 'ft-x-h' }, h('b', null, [fam.name, ...g.others.keys()].join(' + ')), g.col ? h('small', { class: 'muted' }, t('fam.xsaga', { n: colName(g.col) })) : null),
        h('div', { class: 'ft-stack' }, g.nodes.map(n => node(n, uid))),
        g.others.size ? h('div', { class: 'fb-links' }, [...g.others].map(([name, u]) => h('a', { class: 'btn small', href: familyHref(u) }, '↪ ' + t('fam.title', { n: name })))) : null,
        first ? h('button', { class: 'ft-mini', onclick: () => pickWork(t('fam.crosswith', { t: first.title }), async u => { store.addRelation(first.key, u, 'crossover'); }, redraw) }, '＋ ' + t('fam.crossbtn')) : null);
    }),
    h('button', { class: 'ft-add', onclick: () => pickWork(t('fam.b.crossover'), async u => { store.addRelation(await anchor(), u, 'crossover'); }, redraw) }, '＋ ' + t('fam.addcross'))) : null;

  const mainEl = main ? col(main, rest) : null;
  const cols = [...before.map(b => col(b, b.nodes)), mainEl, ...after.map(b => col(b, b.nodes)), fam.cross.length ? crossCol : null,
    column(' ft-new', null, h('button', { class: 'ft-add big', onclick: () => newBranch(fam, anchor, redraw) }, '＋ ' + t('fam.newbranch')))].filter(Boolean);

  const scroller = h('div', { class: 'ft-scroll' }, h('div', { class: 'ft' }, h('div', { class: 'ft-kids' }, cols)));
  root.appendChild(scroller);
  // Si el árbol no entra a lo ancho, se muestra centrado en la raíz y la línea principal.
  requestAnimationFrame(() => {
    if (!mainEl) return;
    scroller.scrollLeft = Math.max(0, mainEl.offsetLeft - (scroller.clientWidth - mainEl.offsetWidth) / 2);
  });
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

// Receta: un enlace arma una familia entera de un toque.
// #/armar/<nombre>/<desde>><hasta>:<tipo>,…  (ids de TMDB; las series llevan «tv» adelante). Las que faltan se agregan sin estado.
export function renderRecipe(root, name, spec) {
  clear(root); root.className = 'view view-family';
  // «218» es una película; «tv433», una serie.
  const uidOf = x => x.startsWith('tv') ? store.workUid('tv', Number(x.slice(2))) : store.workUid('movie', Number(x));
  const links = (spec || '').split(',').map(s => s.match(/^((?:tv)?\d+)>((?:tv)?\d+):(\w+)$/)).filter(m => m && FAMILY.has(m[3]))
    .map(m => ({ from: uidOf(m[1]), to: uidOf(m[2]), type: m[3] }));
  const ids = [...new Set(links.flatMap(l => [l.from, l.to]))];
  const missing = ids.filter(u => !store.getWork(u)).length;
  const go = h('button', { class: 'btn primary' }, '🌳 ' + t('fam.r.go'));
  const msg = h('p', { class: 'muted small' });
  root.append(h('div', { class: 'list-head' },
    h('h1', null, '🌳 ' + t('fam.title', { n: name })),
    h('p', null, t('fam.r.h', { n: links.length, m: missing })), go, msg));
  if (!links.length || !tmdb.hasKey()) { go.disabled = true; msg.textContent = t('fam.r.bad'); return; }
  go.onclick = async () => {
    go.disabled = true;
    try {
      let i = 0;
      for (const u of ids) {
        msg.textContent = t('fam.r.wait', { i: ++i, n: ids.length });
        const [mt, id] = u.split(':');
        if (!store.getWork(u)) store.addWork(await tmdb.details(mt, Number(id)), null);
      }
      // Se empieza de cero: se borran los lazos de familia anteriores de estas películas y se ponen los de la receta.
      for (const r of store.listRels()) if (FAMILY.has(r.type) && (ids.includes(r.from) || ids.includes(r.to))) store.removeRelation(r.uid);
      for (const l of links) store.addRelation(l.from, l.to, l.type);
      toast(t('fam.r.done', { n: name }));
      location.hash = familyHref(links[0].from);
    } catch (e) { go.disabled = false; msg.textContent = e.message; }
  };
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
