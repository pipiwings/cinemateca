// Importación desde Letterboxd (zip o csv) y Netflix (NetflixViewingHistory.csv).
// Flujo: leer archivos → buscar coincidencias en TMDB → revisar → incorporar.
import { h, clear, icon, toast } from '../util.js';
import { t } from '../i18n.js';
import * as tmdb from '../tmdb.js';
import * as store from '../store.js';
import { poster, typeLabel, errorBox } from '../components.js';
import { db } from '../db.js';

let state = null;   // { items: [...], stage: 'files'|'matching'|'review'|'importing'|'done' }

// ---------- Lectura de archivos ----------
export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(f); f = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += ch;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  const [head, ...body] = rows.filter(r => r.some(x => x.trim() !== ''));
  if (!head) return [];
  return body.map(r => Object.fromEntries(head.map((k, i) => [k.trim(), (r[i] ?? '').trim()])));
}

async function unzip(buf) {
  const dv = new DataView(buf);
  let e = buf.byteLength - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP');
  const n = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = {};
  for (let i = 0; i < n; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), loff = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    const start = loff + 30 + dv.getUint16(loff + 26, true) + dv.getUint16(loff + 28, true);
    const data = buf.slice(start, start + csize);
    if (name.endsWith('.csv')) {
      if (method === 0) out[name] = dec.decode(data);
      else if (method === 8) out[name] = await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

// Reúne { nombreDeArchivo: textoCSV } a partir de lo elegido (zip y/o csv sueltos).
async function readFiles(files) {
  const out = {};
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) Object.assign(out, await unzip(await f.arrayBuffer()));
    else out[f.name] = await f.text();
  }
  return out;
}

// ---------- Letterboxd ----------
function letterboxdItems(csvs) {
  const byKey = new Map();
  const get = (r) => {
    const key = r['Letterboxd URI'] || `${r.Name}|${r.Year}`;
    if (!byKey.has(key)) byKey.set(key, { source: 'letterboxd', name: r.Name, year: Number(r.Year) || null, kind: 'movie', watched: false, watchlist: false, rating: null, views: [] });
    return byKey.get(key);
  };
  for (const [path, text] of Object.entries(csvs)) {
    if (/(^|\/)(deleted|orphaned|likes)\//.test(path)) continue;
    const base = path.split('/').pop().toLowerCase();
    const rows = parseCSV(text);
    if (!rows.length || !('Name' in rows[0])) continue;
    if (base.startsWith('watchlist')) rows.forEach(r => { get(r).watchlist = true; });
    else if (base.startsWith('watched')) rows.forEach(r => { get(r).watched = true; });
    else if (base.startsWith('ratings')) rows.forEach(r => { const it = get(r); it.watched = true; const v = parseFloat(r.Rating); if (v) it.rating = Math.max(1, Math.round(v * 2)); });
    else if (base.startsWith('diary')) rows.forEach(r => {
      const it = get(r); it.watched = true;
      const v = parseFloat(r.Rating); if (v && !it.rating) it.rating = Math.max(1, Math.round(v * 2));
      const d = r['Watched Date'] || r.Date;
      if (d) it.views.push({ date: d, note: r.Rewatch === 'Yes' ? t('imp.rewatch') : '' });
    });
  }
  return [...byKey.values()].map(it => ({
    ...it,
    status: it.watched ? 'seen' : 'want',
    label: `${it.name}${it.year ? ' (' + it.year + ')' : ''}`,
    detail: [it.watched ? t('status.seen') : t('status.want'), it.rating ? `${it.rating}/10` : null, it.views.length ? t('imp.dates', { n: it.views.length }) : null].filter(Boolean).join(' · '),
  }));
}

// ---------- Netflix ----------
const SEASON_RE = /^(?:temporada|season|parte|part|volumen|volume|vol\.|libro|book|cap[ií]tulo|chapter|serie limitada|limited series|miniserie|colecci[oó]n|collection)\b\s*(\d+)?/i;
const EP_RE = /(?:episodio|ep\.|episode|cap[ií]tulo|chapter)\s*(\d+)/i;

function netflixItems(text) {
  const rows = parseCSV(text).filter(r => r.Title);
  // Formato de fecha según la cuenta: M/D/AA o D/M/AA.
  let dmy = false;
  for (const r of rows) { const [a, b] = (r.Date || '').split(/[/.-]/).map(Number); if (a > 12) { dmy = true; break; } if (b > 12) break; }
  const iso = (s) => {
    const p = (s || '').split(/[/.-]/).map(Number);
    if (p.length !== 3 || p.some(isNaN)) return '';
    let [m, d, y] = dmy ? [p[1], p[0], p[2]] : p;
    if (p[0] > 1900) [y, m, d] = p;
    if (y < 100) y += 2000;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };
  const parsed = rows.map(r => {
    const parts = r.Title.split(': ');
    const si = parts.findIndex((x, i) => i > 0 && SEASON_RE.test(x));
    if (si > 0) {
      const m = parts[si].match(SEASON_RE);
      const rest = parts.slice(si + 1).join(': ');
      const ep = (rest.match(EP_RE) || parts[si].match(EP_RE) || [])[1];
      return { series: parts.slice(0, si).join(': '), season: Number(m[1]) || 1, ep: ep ? Number(ep) : null, date: iso(r.Date) };
    }
    return { title: r.Title, first: parts.length > 1 ? parts[0] : null, date: iso(r.Date) };
  });
  // Títulos con «:» cuyo prefijo se repite: episodios de una serie sin número de temporada.
  const prefixCount = new Map();
  for (const p of parsed) if (p.first) prefixCount.set(p.first, (prefixCount.get(p.first) || 0) + 1);
  const groups = new Map();
  for (const p of parsed) {
    let key, kind;
    if (p.series) { key = 'tv:' + p.series; kind = 'tv'; }
    else if (p.first && prefixCount.get(p.first) > 1) { key = 'tv:' + p.first; kind = 'tv'; p.series = p.first; }
    else { key = 'any:' + p.title; kind = 'any'; }
    if (!groups.has(key)) groups.set(key, { source: 'netflix', name: p.series || p.title, kind, plays: 0, dates: new Set(), episodes: {} });
    const g = groups.get(key);
    g.plays++;
    if (p.date) g.dates.add(p.date);
    if (p.season && p.ep) (g.episodes[p.season] = g.episodes[p.season] || new Set()).add(p.ep);
  }
  return [...groups.values()].map(g => {
    const dates = [...g.dates].sort();
    const episodes = Object.fromEntries(Object.entries(g.episodes).map(([s, set]) => [s, [...set]]));
    const isTv = g.kind === 'tv';
    return {
      source: 'netflix', name: g.name, year: null, kind: g.kind,
      status: isTv ? 'watching' : 'seen', rating: null,
      views: isTv ? (dates.length ? [{ date: dates[dates.length - 1], src: 'netflix', note: t('imp.nfnote', { n: g.plays, a: dates[0], b: dates[dates.length - 1] }) }] : [])
        : dates.map(d => ({ date: d, note: '' })),
      dates,
      episodes: Object.keys(episodes).length ? episodes : null,
      label: g.name,
      detail: isTv ? t('imp.nfeps', { n: g.plays }) : dates.length > 1 ? t('imp.dates', { n: dates.length }) : (dates[0] || ''),
    };
  });
}

// ---------- Vista ----------
export function render(root) {
  clear(root); root.className = 'view view-import';
  root.appendChild(h('div', { class: 'imp-head' },
    h('a', { class: 'icon-btn', href: '#/ajustes', 'aria-label': t('back') }, icon('back')),
    h('h1', { class: 'page-t' }, t('imp.title'))));
  if (!tmdb.hasKey()) { root.appendChild(errorBox(new Error('NO_KEY'))); return; }
  if (!state || state.stage === 'files') return renderFiles(root);
  if (state.stage === 'review') return renderReview(root);
  if (state.stage === 'done') return renderDone(root);
}

function renderFiles(root) {
  const msg = h('p', { class: 'muted small' });
  const pick = (accept, multiple, onFiles) => {
    const inp = h('input', { type: 'file', accept, multiple, hidden: true, onchange: async e => { const fs = [...e.target.files]; inp.value = ''; if (fs.length) onFiles(fs); } });
    return inp;
  };
  const start = async (items, sourceLabel) => {
    if (!items.length) { msg.textContent = t('imp.nothing'); return; }
    state = { stage: 'matching', items: items.map((it, i) => ({ ...it, id: i, match: null, checked: true, done: false })) };
    await matchAll(root, sourceLabel);
  };
  const lbIn = pick('.zip,.csv', true, async fs => {
    try { const items = letterboxdItems(await readFiles(fs)); await start(items, 'Letterboxd'); }
    catch (e) { msg.textContent = t('imp.readerr') + ' ' + e.message; }
  });
  const nfIn = pick('.csv', false, async fs => {
    try { const text = await fs[0].text(); if (!/^﻿?"?Title"?,"?Date/i.test(text)) throw new Error(t('imp.notnetflix')); await start(netflixItems(text), 'Netflix'); }
    catch (e) { msg.textContent = t('imp.readerr') + ' ' + e.message; }
  });
  root.append(
    h('p', { class: 'muted' }, t('imp.intro')),
    h('div', { class: 'imp-cards' },
      h('div', { class: 'imp-card' }, h('h2', null, 'Letterboxd'), h('p', { class: 'small muted' }, t('imp.lb.h')), lbIn,
        h('button', { class: 'btn primary', onclick: () => lbIn.click() }, t('imp.choose'))),
      h('div', { class: 'imp-card' }, h('h2', null, 'Netflix'), h('p', { class: 'small muted' }, t('imp.nf.h')), nfIn,
        h('button', { class: 'btn primary', onclick: () => nfIn.click() }, t('imp.choose')))),
    msg);
}

// ---------- Memoria entre importaciones y detección de novedades ----------
const itemKey = it => `${it.kind}|${it.name}|${it.year || ''}`;
const mapKey = source => 'importmap:' + source.toLowerCase();

async function loadMap(source) {
  try { return (await db.get('cache', mapKey(source)))?.v || null; } catch { return null; }
}

async function saveMap(source, items) {
  const prev = (await loadMap(source)) || {};
  for (const it of items) {
    const m = it.match ? { mediaType: it.match.mediaType, tmdbId: it.match.tmdbId, title: it.match.title, originalTitle: it.match.originalTitle, year: it.match.year, poster: it.match.poster } : null;
    prev[itemKey(it)] = { match: m, ignored: !it.checked && !it.done };
  }
  await db.put('cache', { key: mapKey(source), v: prev, t: Date.now() });
}

const RANK = { want: 1, watching: 2, dropped: 2, seen: 3 };

// Qué aporta este elemento respecto de lo que ya hay en la colección.
function newness(it) {
  if (it.prevIgnored) return { isNew: false, why: t('imp.ignored') };
  if (!it.match) return { isNew: true, why: '' };
  const w = store.findWork(it.match.mediaType, it.match.tmdbId);
  if (!w) return { isNew: true, why: t('imp.new.work') };
  const why = [];
  const have = new Set((w.views || []).map(v => v.date));
  const last = [...have].sort().pop() || '';
  const dates = it.dates || (it.views || []).map(v => v.date);
  const newDates = it.match.mediaType === 'tv' ? dates.filter(d => d > last) : dates.filter(d => d && !have.has(d));
  if (newDates.length) why.push(t(newDates.length === 1 ? 'imp.new.date1' : 'imp.new.dates', { n: newDates.length }));
  if (it.episodes && it.match.mediaType === 'tv') {
    let n = 0;
    for (const [sn, eps] of Object.entries(it.episodes)) { const seen = new Set(store.seasonState(w, Number(sn)).seen || []); n += eps.filter(e => !seen.has(e)).length; }
    if (n) why.push(t(n === 1 ? 'imp.new.ep1' : 'imp.new.eps', { n }));
  }
  if (it.rating && !w.rating) why.push(t('imp.new.rating', { r: it.rating }));
  if ((RANK[it.status] || 0) > (RANK[w.status] || 0) && !(it.match.mediaType === 'tv' && it.source === 'netflix')) why.push(t('status.' + it.status));
  return { isNew: why.length > 0, why: why.join(' · ') };
}

async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

async function matchAll(root, sourceLabel) {
  clear(root);
  const bar = h('div', { class: 'bar' }, h('span', { style: { width: '0%' } }));
  const txt = h('p', { class: 'muted small' });
  root.append(h('h1', { class: 'page-t' }, t('imp.title') + ' · ' + sourceLabel), h('p', null, t('imp.matching')), bar, txt);
  let done = 0;
  const items = state.items;
  const memory = await loadMap(sourceLabel);
  state.hadMemory = !!memory;
  try {
    await pool(items, 5, async it => {
      const mem = memory?.[itemKey(it)];
      if (mem) {
        it.match = mem.match; it.prevIgnored = mem.ignored;
        if (it.match?.mediaType === 'tv' && it.source === 'netflix') it.status = 'watching';
      } else try {
        it.match = await tmdb.matchTitle(it.name, { year: it.year, kind: it.kind });
        // «Serie: Episodio» sin número de temporada: probar con la parte anterior a los dos puntos.
        if (!it.match && it.source === 'netflix' && it.name.includes(': ')) {
          it.match = await tmdb.matchTitle(it.name.split(': ')[0], { kind: 'tv' });
          if (it.match) { it.status = 'watching'; it.label = it.name; }
        }
      } catch (e) { if (e.message === 'BAD_KEY' || e.message === 'NETWORK') throw e; it.match = null; }
      done++;
      bar.firstChild.style.width = Math.round(100 * done / items.length) + '%';
      txt.textContent = `${done} / ${items.length}`;
    });
  } catch (e) { root.appendChild(errorBox(e, () => matchAll(root, sourceLabel))); return; }
  for (const it of items) {
    const n = newness(it);
    it.isNew = n.isNew; it.why = n.why;
    it.checked = !!it.match && n.isNew;
  }
  state.stage = 'review';
  state.source = sourceLabel;
  renderReview(root);
}

function renderReview(root) {
  clear(root);
  const items = state.items;
  const matched = items.filter(i => i.match);
  const unmatched = items.filter(i => !i.match);
  const already = it => it.match && store.findWork(it.match.mediaType, it.match.tmdbId);
  const count = h('span', { class: 'muted small' });
  const upd = () => { count.textContent = t('imp.selected', { n: items.filter(i => i.checked && i.match).length }); };
  const fresh = items.filter(i => i.isNew);
  let filter = fresh.length < items.length ? 'new' : 'all';
  const list = h('div', { class: 'imp-list' });

  const row = it => {
    const ex = already(it);
    const cb = h('input', { type: 'checkbox', checked: it.checked, disabled: !it.match, 'aria-label': it.label, onchange: e => { it.checked = e.target.checked; upd(); } });
    const fix = h('input', { type: 'text', class: 'inp', value: it.name, 'aria-label': t('imp.fix') });
    const kindSel = h('select', { class: 'sel' }, ['any', 'movie', 'tv'].map(k => h('option', { value: k, selected: it.kind === k }, t('imp.kind.' + k))));
    const el = h('div', { class: 'imp-row' + (it.match ? '' : ' nomatch') },
      h('label', { class: 'imp-src' }, cb, h('span', null, h('b', null, it.label), h('small', { class: 'muted' }, it.detail),
        it.why ? h('small', { class: it.isNew ? 'imp-new' : 'muted' }, it.why) : null)),
      it.match ? h('a', { class: 'imp-match', href: `#/t/${it.match.mediaType}/${it.match.tmdbId}`, target: '_blank' },
        poster(it.match.poster, 'w92'),
        h('span', null, h('b', null, it.match.title), h('small', { class: 'muted' }, [it.match.originalTitle !== it.match.title ? it.match.originalTitle : null, it.match.year, typeLabel(it.match.mediaType)].filter(Boolean).join(' · ')),
          ex ? h('small', { class: 'imp-ex' }, it.isNew ? t('imp.already', { c: ex.code }) : t('imp.uptodate', { c: ex.code })) : null))
        : h('span', { class: 'muted small' }, t('imp.nomatch')),
      h('details', { class: 'imp-fix' }, h('summary', { class: 'link small' }, t('imp.change')),
        h('div', { class: 'row' }, fix, kindSel, h('button', { class: 'btn small', onclick: async () => {
          try {
            const m = await tmdb.matchTitle(fix.value, { year: null, kind: kindSel.value });
            if (!m) { toast(t('imp.nomatch'), 'bad'); return; }
            it.match = m; it.checked = true; it.kind = kindSel.value;
            if (m.mediaType === 'tv' && it.status === 'seen' && it.source === 'netflix') it.status = 'watching';
            el.replaceWith(row(it)); upd();
          } catch (e) { toast(e.message, 'bad'); }
        } }, t('imp.search')))));
    return el;
  };
  const draw = () => {
    clear(list);
    const shown = filter === 'new' ? fresh : filter === 'nomatch' ? unmatched : filter === 'tv' ? matched.filter(i => i.match.mediaType === 'tv') : filter === 'movie' ? matched.filter(i => i.match.mediaType === 'movie') : items;
    let i = 0;
    const chunk = () => { const end = Math.min(shown.length, i + 150); for (; i < end; i++) list.appendChild(row(shown[i])); if (i < shown.length) list.appendChild(h('button', { class: 'btn more', onclick: e => { e.target.remove(); chunk(); } }, t('more') + ` (${shown.length - i})`)); };
    chunk();
  };
  const tabs = h('div', { class: 'tabs' }, [['new', fresh.length], ['all', items.length], ['movie', matched.filter(i => i.match.mediaType === 'movie').length], ['tv', matched.filter(i => i.match.mediaType === 'tv').length], ['nomatch', unmatched.length]].map(([k, n]) =>
    h('button', { class: 'tab' + (filter === k ? ' on' : ''), onclick: e => { filter = k; tabs.querySelectorAll('.tab').forEach(b => b.classList.remove('on')); e.currentTarget.classList.add('on'); draw(); } }, t('imp.tab.' + k), h('span', { class: 'cnt' }, n))));

  root.append(...[
    h('h1', { class: 'page-t' }, t('imp.title') + ' · ' + state.source),
    h('p', { class: 'muted small' }, t('imp.review', { m: matched.length, u: unmatched.length })),
    filter === 'new' ? h('p', { class: 'small' }, t('imp.newsummary', { n: fresh.length, o: items.length - fresh.length })) : null,
    tabs,
    h('div', { class: 'imp-bar' }, count,
      h('button', { class: 'btn small ghost', onclick: () => { (filter === 'new' ? fresh : items).forEach(i => { if (i.match) i.checked = true; }); draw(); upd(); } }, t('select.all')),
      h('button', { class: 'btn small ghost', onclick: () => { items.forEach(i => { i.checked = false; }); draw(); upd(); } }, t('select.none')),
      h('button', { class: 'btn small ghost', onclick: () => { state = null; render(root); } }, t('imp.cancel')),
      h('button', { class: 'btn primary', onclick: () => importChecked(root) }, icon('plus'), t('imp.go'))),
    list].filter(Boolean));
  draw(); upd();
}

async function importChecked(root) {
  const todo = state.items.filter(i => i.checked && i.match && !i.done);
  if (!todo.length) { await saveMap(state.source, state.items); toast(t('imp.nothing'), 'bad'); return; }
  clear(root);
  const bar = h('div', { class: 'bar' }, h('span', { style: { width: '0%' } }));
  const txt = h('p', { class: 'muted small' });
  root.append(h('h1', { class: 'page-t' }, t('imp.importing')), bar, txt);
  let n = 0, added = 0, merged = 0, failed = 0;
  await pool(todo, 4, async it => {
    try {
      const data = await tmdb.details(it.match.mediaType, it.match.tmdbId);
      const status = data.mediaType === 'tv' && it.source === 'netflix' ? 'watching' : it.status;
      const r = store.importMerge(data, { status, rating: it.rating, views: it.views || [], episodes: data.mediaType === 'tv' ? it.episodes : null });
      r.existed ? merged++ : added++;
      it.done = true;
    } catch { failed++; }
    n++;
    bar.firstChild.style.width = Math.round(100 * n / todo.length) + '%';
    txt.textContent = `${n} / ${todo.length}`;
  });
  await saveMap(state.source, state.items);
  state.stage = 'done';
  state.result = { added, merged, failed };
  renderDone(root);
}

function renderDone(root) {
  clear(root);
  const r = state.result;
  root.append(...[h('h1', { class: 'page-t' }, t('imp.done')),
    h('p', null, t('imp.result', { a: r.added, m: r.merged })),
    r.failed ? h('p', { class: 'bad' }, t('imp.failed', { n: r.failed })) : null,
    h('p', { class: 'muted small' }, t('imp.after')),
    h('div', { class: 'row' },
      h('a', { class: 'btn primary', href: '#/c' }, t('nav.collection')),
      h('button', { class: 'btn', onclick: () => { state = null; render(root); } }, t('imp.another')))].filter(Boolean));
}
