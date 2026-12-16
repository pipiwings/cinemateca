// Modelo de la colección: obras, relaciones, etiquetas, identificadores permanentes.
import { db } from './db.js';
import { Emitter, uid as mkid, norm } from './util.js';
import { settings, tagAliases } from './settings.js';
import { unifyGenres, genreAliases } from './genres.js';

export const events = new Emitter();
const works = new Map();   // uid -> obra
const rels = new Map();    // uid -> relación
const lists = new Map();   // uid -> lista
const byUid = u => works.get(u) || rels.get(u) || lists.get(u);

export const STATUSES = ['seen', 'watching', 'want', 'dropped'];

// "B es <tipo> de A" se guarda como { from: A, to: B, type }.
export const REL_TYPES = ['sequel', 'prequel', 'spinoff', 'crossover', 'remake', 'adaptation', 'inspiration', 'universe', 'similar', 'custom'];
export const SYMMETRIC = new Set(['universe', 'similar', 'custom', 'crossover']);

export async function init() {
  const all = await db.all('items');
  for (const it of all) {
    if (it.kind === 'work') works.set(it.uid, it);
    else if (it.kind === 'rel') rels.set(it.uid, it);
    else if (it.kind === 'list') lists.set(it.uid, it);
  }
  unifyAllGenres();
}

// Géneros guardados de una sola forma (ver genres.js). Corrige las obras agregadas antes o desde otro dispositivo.
// Sólo en este dispositivo y sin cambiar la fecha de modificación, para no pisar cambios más nuevos de otro dispositivo.
function unifyAllGenres() {
  const fixed = [];
  for (const w of works.values()) {
    if (w.deleted || !w.genres?.length) continue;
    const u = unifyGenres(w.genres);
    if (u.join('|') !== w.genres.join('|')) { w.genres = u; fixed.push(w); }
  }
  if (fixed.length) db.putMany('items', fixed).catch(e => console.error(e));
}

function persist(rec) {
  rec.updatedAt = Date.now();
  rec._dirty = true;
  db.put('items', rec).catch(e => console.error(e));
  events.emit('change', rec);
}

// ---------- Obras ----------
export function workUid(mediaType, tmdbId) { return `${mediaType}:${tmdbId}`; }
export function getWork(u) { const w = works.get(u); return w && !w.deleted ? w : null; }
export function findWork(mediaType, tmdbId) { return getWork(workUid(mediaType, tmdbId)); }
export function listWorks() { return [...works.values()].filter(w => !w.deleted); }
export function workByCode(code) { return listWorks().find(w => w.code === code); }

export function prefixFor(mediaType, isDoc) { return isDoc ? 'D' : mediaType === 'tv' ? 'S' : 'F'; }

function nextCode(prefix) {
  let max = 0;
  for (const w of works.values()) {
    if (w.code && w.code.startsWith(prefix + '-')) max = Math.max(max, parseInt(w.code.slice(2), 10) || 0);
  }
  return `${prefix}-${String(max + 1).padStart(4, '0')}`;
}

export function addWork(data, status = null) {
  const u = data.tmdbId ? workUid(data.mediaType, data.tmdbId) : 'manual:' + mkid();
  const prev = works.get(u);
  if (prev && !prev.deleted) { if (status) setStatus(u, status); return prev; }
  const rec = {
    uid: u, kind: 'work',
    code: prev?.code || nextCode(prefixFor(data.mediaType, data.isDoc)),   // un código dado de baja se reutiliza para la misma obra
    mediaType: data.mediaType, tmdbId: data.tmdbId || null,
    status, rating: null, views: [], notes: '', tags: [],
    genres: unifyGenres((data.genres || []).map(g => g.name)),
    edits: {}, images: [], seasons: {},
    data, addedAt: Date.now(), deleted: false,
  };
  if (status === 'seen' && data.mediaType === 'movie') rec.views = [];
  works.set(u, rec);
  persist(rec);
  return rec;
}

export function update(u, fn) {
  const w = byUid(u);
  if (!w) return null;
  fn(w);
  persist(w);
  return w;
}

export function setStatus(u, status) { return update(u, w => { w.status = status; }); }
export function setRating(u, rating) { return update(u, w => { w.rating = rating; }); }
// «Volver a ver»: marca independiente del estado; la obra sigue figurando como vista.
export function setRewatch(u, on) { return update(u, w => { w.rewatch = !!on; w.rewatchSince = on ? new Date().toISOString().slice(0, 10) : null; }); }

export function removeWork(u) {
  update(u, w => { w.deleted = true; });
  for (const r of rels.values()) if (!r.deleted && (r.from === u || r.to === u)) update(r.uid, x => { x.deleted = true; });
}

export function refreshData(u, data) {
  return update(u, w => { w.data = data; });
}

// ---------- Presentación (respeta las preferencias de idioma independientes) ----------
const LATAM = new Set(['AR', 'MX', 'CL', 'UY', 'CO', 'PE', 'VE', 'EC', 'BO', 'PY', 'CR', 'GT']);

function pickTranslation(data, pref, field) {
  const tr = data.translations || {};
  const [lang, country] = pref.split('-');
  const order = [pref];
  if (lang === 'es') order.push(LATAM.has(country) ? 'es-MX' : 'es-ES', LATAM.has(country) ? 'es-ES' : 'es-MX');
  if (lang === 'en') order.push('en-US', 'en-GB');
  for (const k of order) if (tr[k]?.[field]) return tr[k][field];
  for (const [k, v] of Object.entries(tr)) if (k.startsWith(lang + '-') && v[field]) return v[field];
  return '';
}

export function titleFor(data, pref = settings.titleLang) {
  if (!data) return '';
  if (pref === 'original') return data.originalTitle || data.apiTitle || data.title || '';
  const [lang, country] = pref.split('-');
  if (data.originalLang === lang && data.originalTitle) return data.originalTitle;
  const exact = data.translations?.[pref]?.title;
  if (exact) return exact;
  const alt = (data.alt || []).find(a => a.country === country && !a.type);
  if (alt && lang === 'es' && country === 'AR') return alt.title;
  return pickTranslation(data, pref, 'title') || data.apiTitle || data.title || data.originalTitle || '';
}

export function displayTitle(w) { return w.edits?.title || titleFor(w.data); }
export function displayOriginal(w) { return w.edits?.originalTitle || w.data?.originalTitle || ''; }
export function displayYear(w) { return w.edits?.year || w.data?.year || ''; }
export function displayPoster(w) { return w.edits?.poster || w.data?.poster || null; }

export function overviewFor(data, pref = settings.overviewLang) {
  if (!data) return '';
  if (pref === 'original') return pickTranslation(data, `${data.originalLang}-XX`, 'overview') || data.apiOverview || '';
  return pickTranslation(data, pref, 'overview') || data.apiOverview || pickTranslation(data, 'en-US', 'overview') || '';
}
export function displayOverview(w) { return w.edits?.overview ?? overviewFor(w.data); }
export function displayDirectors(w) { return w.edits?.directors ?? (w.data?.directors || []).join(', '); }
export function displayCountries(w) { return w.edits?.countries ?? (w.data?.countries || []).join(', '); }
export function displayRuntime(w) { return w.edits?.runtime ?? w.data?.runtime ?? ''; }

// Todos los títulos por los que puede encontrarse una obra.
export function searchText(w) {
  const d = w.data || {};
  return norm([
    w.code, displayTitle(w), d.originalTitle, d.apiTitle, w.edits?.originalTitle,
    ...Object.values(d.translations || {}).map(t => t.title), ...(d.alt || []).map(a => a.title),
    ...(d.directors || []), ...(d.cast || []).map(c => c.name), ...(w.tags || []).flatMap(tagAliases), ...(w.genres || []).flatMap(genreAliases), displayYear(w),
  ].filter(Boolean).join(' | '));
}

// ---------- Etiquetas y géneros ----------
export function tagCounts() {
  const m = new Map();
  for (const w of listWorks()) for (const t of w.tags || []) m.set(t, (m.get(t) || 0) + 1);
  return new Map([...m.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}
export function genreCounts() {
  const m = new Map();
  for (const w of listWorks()) for (const t of w.genres || []) m.set(t, (m.get(t) || 0) + 1);
  return new Map([...m.entries()].sort((a, b) => a[0].localeCompare(b[0])));
}
export function renameTag(oldName, newName, field = 'tags') {
  for (const w of listWorks()) if ((w[field] || []).includes(oldName)) {
    update(w.uid, x => { x[field] = [...new Set(x[field].map(t => t === oldName ? newName : t))].filter(Boolean); });
  }
}

// ---------- Relaciones ----------
export function listRels() { return [...rels.values()].filter(r => !r.deleted && getWork(r.from) && getWork(r.to)); }

export function addRelation(from, to, type, label = '', note = '') {
  if (from === to) return null;
  const dup = listRels().find(r => r.type === type && ((r.from === from && r.to === to) || (SYMMETRIC.has(type) && r.from === to && r.to === from)));
  if (dup && type !== 'custom') return dup;
  const rec = { uid: 'rel:' + mkid(), kind: 'rel', from, to, type, label, note, deleted: false };
  rels.set(rec.uid, rec);
  persist(rec);
  return rec;
}
export function removeRelation(u) { update(u, r => { r.deleted = true; }); }

// Relaciones vistas desde una obra: { rel, other, dir: 'fwd'|'inv' }
export function relationsOf(u) {
  const out = [];
  for (const r of listRels()) {
    if (r.from === u) out.push({ rel: r, other: getWork(r.to), dir: 'fwd' });
    else if (r.to === u) out.push({ rel: r, other: getWork(r.from), dir: SYMMETRIC.has(r.type) ? 'fwd' : 'inv' });
  }
  return out;
}

// Conjunto conectado (para exportar obras relacionadas).
export function relatedCluster(u, depth = 3) {
  const seen = new Set([u]);
  let frontier = [u];
  for (let i = 0; i < depth; i++) {
    const next = [];
    for (const x of frontier) for (const { other } of relationsOf(x)) if (other && !seen.has(other.uid)) { seen.add(other.uid); next.push(other.uid); }
    frontier = next;
  }
  return [...seen].map(getWork).filter(Boolean);
}

// ---------- Series ----------
export function seasonState(w, n) { return (w.seasons && w.seasons[n]) || { rating: null, notes: '', seen: [], epNotes: {} }; }

export function updateSeason(u, n, fn) {
  return update(u, w => {
    w.seasons = w.seasons || {};
    const s = w.seasons[n] || { rating: null, notes: '', seen: [], epNotes: {} };
    fn(s);
    w.seasons[n] = s;
    autoStatus(w);
  });
}

// Cantidad de episodios ya emitidos por temporada (para "estar al día").
export function airedCount(data, n) {
  const s = (data.seasons || []).find(x => x.n === n);
  if (!s) return 0;
  const la = data.lastAired;
  if (!la) return s.airDate && s.airDate <= new Date().toISOString().slice(0, 10) ? s.episodes : 0;
  if (n < la.s) return s.episodes;
  if (n === la.s) return la.e;
  return 0;
}

export function progress(w) {
  const d = w.data || {};
  let seen = 0, aired = 0, total = 0, next = null;
  for (const s of d.seasons || []) {
    if (s.n === 0) continue;
    const st = seasonState(w, s.n);
    const a = airedCount(d, s.n);
    aired += a; total += s.episodes || 0;
    seen += (st.seen || []).filter(e => e <= Math.max(a, s.episodes)).length;
    if (!next) for (let e = 1; e <= a; e++) if (!(st.seen || []).includes(e)) { next = { s: s.n, e }; break; }
  }
  const ended = ['Ended', 'Canceled'].includes(d.tvStatus);
  return { seen, aired, total, next, ended, caughtUp: aired > 0 && seen >= aired, finished: ended && aired > 0 && seen >= aired };
}

function autoStatus(w) {
  if (w.mediaType !== 'tv') return;
  const p = progress(w);
  if (w.status === 'dropped' && !p.finished) return; // «La dejé» no se pisa por marcar capítulos sueltos.
  if (p.finished) w.status = 'seen';
  else if (p.seen > 0 && w.status !== 'seen') w.status = 'watching';
  else if (p.seen > 0 && w.status === 'seen' && !p.caughtUp) w.status = 'watching';
}

// ---------- Importación (Letterboxd, Netflix) ----------
const STATUS_RANK = { want: 1, watching: 2, dropped: 2, seen: 3 };

// Incorpora o completa una obra sin pisar lo que ya estaba: el estado sólo avanza, la valoración sólo se completa si faltaba.
export function importMerge(data, { status = null, rating = null, views = [], episodes = null } = {}) {
  const existed = !!getWork(workUid(data.mediaType, data.tmdbId));
  const w = existed ? getWork(workUid(data.mediaType, data.tmdbId)) : addWork(data, status);
  update(w.uid, x => {
    if (status && (STATUS_RANK[status] || 0) > (STATUS_RANK[x.status] || 0)) x.status = status;
    if (rating && !x.rating) x.rating = rating;
    const have = new Set((x.views || []).map(v => v.date));
    for (const v of views) {
      if (v.src) {   // resumen de una fuente (p. ej. Netflix): se reemplaza el anterior en lugar de acumular
        x.views = (x.views || []).filter(o => o.src !== v.src);
        x.views.push({ id: mkid(), date: v.date, note: v.note || '', src: v.src });
        have.add(v.date);
      } else if (v.date && !have.has(v.date)) {
        have.add(v.date); x.views = [...(x.views || []), { id: mkid(), date: v.date, note: v.note || '' }];
        if (x.rewatch && v.date >= (x.rewatchSince || '')) x.rewatch = false;
      }
    }
    if (episodes) {
      x.seasons = x.seasons || {};
      for (const [sn, eps] of Object.entries(episodes)) {
        const s = x.seasons[sn] || { rating: null, notes: '', seen: [], epNotes: {} };
        s.seen = [...new Set([...(s.seen || []), ...eps])].sort((a, b) => a - b);
        x.seasons[sn] = s;
      }
      autoStatus(x);
    }
  });
  return { work: w, existed };
}

// ---------- Listas ----------
// A mano: { items: [uid de obra, …] } en el orden elegido; no tocan el estado de las obras.
// Automáticas: { auto: true, filter } con los mismos filtros de la colección.
export function listLists() { return [...lists.values()].filter(l => !l.deleted).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); }
export function getList(u) { const l = lists.get(u); return l && !l.deleted ? l : null; }
export function createList(name, { auto = false, filter = null } = {}) {
  const rec = { uid: 'list:' + mkid(), kind: 'list', name, auto, items: [], filter, createdAt: Date.now(), deleted: false };
  lists.set(rec.uid, rec);
  persist(rec);
  return rec;
}
export function updateList(u, fn) { return update(u, fn); }
// Nombre de una lista: texto (en el idioma de la interfaz) o { es, en }. Se muestra según el idioma.
export function renameList(u, name) {
  return update(u, l => {
    if (typeof name === 'string') { l.name = name; if (l.names) l.names = { ...l.names, [settings.uiLang]: name }; }
    else { l.names = { es: name.es, en: name.en }; l.name = name[settings.uiLang] || name.es; }
  });
}
export function listName(l) { return l?.names?.[settings.uiLang] || l?.name || ''; }
export function deleteList(u) { return update(u, l => { l.deleted = true; }); }
export function listsOf(wu) { return listLists().filter(l => !l.auto && (l.items || []).includes(wu)); }
export function addToList(lu, wu) { return update(lu, l => { l.items = l.items || []; if (!l.items.includes(wu)) l.items.push(wu); }); }
export function removeFromList(lu, wu) { return update(lu, l => { l.items = (l.items || []).filter(x => x !== wu); }); }
export function setListOrder(lu, order) { return update(lu, l => { const rest = (l.items || []).filter(x => !order.includes(x)); l.items = [...order, ...rest]; }); }

// ---------- Sincronización / respaldo ----------
export function dirtyRecords() {
  return allRecords().filter(r => r._dirty);
}
export function allRecords() { return [...works.values(), ...rels.values(), ...lists.values()]; }

export async function markClean(uids, at) {
  const recs = [];
  for (const u of uids) {
    const r = byUid(u);
    if (r && r.updatedAt <= at) { r._dirty = false; recs.push(r); }
  }
  await db.putMany('items', recs);
}

// Fusión: gana la versión modificada más recientemente.
export async function mergeRemote(records) {
  const changed = [];
  for (const rem of records) {
    if (!rem || !rem.uid || !rem.kind) continue;
    const map = rem.kind === 'work' ? works : rem.kind === 'rel' ? rels : rem.kind === 'list' ? lists : null;
    if (!map) continue;
    const loc = map.get(rem.uid);
    if (loc && loc.updatedAt >= rem.updatedAt) continue;
    const rec = { ...rem, _dirty: false };
    map.set(rec.uid, rec);
    changed.push(rec);
  }
  resolveCodeCollisions(changed);
  if (changed.length) { await db.putMany('items', changed); unifyAllGenres(); events.emit('change', null); }
  return changed.length;
}

// Dos dispositivos sin conexión podrían asignar el mismo código a obras distintas: la obra agregada después recibe otro código.
function resolveCodeCollisions(changed) {
  const byCode = new Map();
  for (const w of listWorks()) {
    if (!byCode.has(w.code)) { byCode.set(w.code, w); continue; }
    const other = byCode.get(w.code);
    const loser = (other.addedAt || 0) <= (w.addedAt || 0) ? w : other;
    if (loser === other) byCode.set(w.code, w);
    loser.code = nextCode(loser.code[0]);
    loser.updatedAt = Date.now(); loser._dirty = true;
    changed.push(loser);
  }
}

export function exportJSON() {
  return JSON.stringify({
    app: 'CINEMATECA', format: 1, exportedAt: new Date().toISOString(),
    records: allRecords().map(({ _dirty, ...r }) => r),
  }, null, 1);
}

export async function importJSON(text) {
  const obj = JSON.parse(text);
  if (!obj || !Array.isArray(obj.records)) throw new Error('Formato no reconocido');
  const recs = obj.records.map(r => ({ ...r }));
  const n = await mergeRemote(recs);
  // Lo importado debe volver a subirse a la sincronización.
  for (const r of recs) { const loc = byUid(r.uid); if (loc) loc._dirty = true; }
  await db.putMany('items', allRecords());
  events.emit('change', null);
  return n;
}
