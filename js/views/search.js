// Pantalla inicial: búsqueda de obras existentes y exploración por filtros.
import { h, clear, debounce, toast, icon } from '../util.js';
import { t } from '../i18n.js';
import * as tmdb from '../tmdb.js';
import * as store from '../store.js';
import { settings, setSetting } from '../settings.js';
import { resultCard, errorBox, spinner, countrySelect, poster } from '../components.js';
import { genresFromIds } from '../genres.js';
import { PLATFORMS } from '../watch.js';

const S = {
  q: '', type: 'all', page: 1, res: null, people: [], totalPages: 0,
  ex: { mediaType: 'movie', withGenres: [], withoutGenres: [], genreMode: 'all', keywords: [], keywordMode: 'any', yearFrom: '', yearTo: '', provider: '', sort: 'popularity.desc', minVote: '' },
  exRes: null, exPage: 1, exTotal: 0, scroll: 0,
  forYou: null, fyShift: 0, fyLoading: null,
  top: null, topKey: '', topLoading: null,
};

export async function addFromBasic(b, status) {
  try {
    const data = await tmdb.details(b.mediaType, b.tmdbId);
    const w = store.addWork(data, status);
    toast(t('added', { code: w.code, status: t('status.' + status) }));
    return w;
  } catch (e) { toast(t('err.generic') + ': ' + e.message, 'bad'); }
}

export function render(root) {
  rootRef = root;
  clear(root);
  root.className = 'view view-search';
  if (!tmdb.hasKey()) { root.appendChild(keySetup(() => render(root))); return; }

  const input = h('input', { type: 'search', class: 'big-search', value: S.q, placeholder: t('search.placeholder'), 'aria-label': t('search.placeholder'), enterkeyhint: 'search', autocomplete: 'off' });
  const typeSeg = h('div', { class: 'seg' }, ['all', 'movie', 'tv'].map(k =>
    h('button', { class: 'seg-b' + (S.type === k ? ' on' : ''), onclick: () => { S.type = k; S.page = 1; render(root); if (S.q) run(); } }, t('search.type.' + k))));
  const results = h('div', { class: 'results' });
  root.appendChild(h('div', { class: 'search-head' }, h('div', { class: 'search-box' }, icon('search'), input), typeSeg));
  root.appendChild(results);

  const run = async (more = false) => {
    const q = S.q.trim();
    if (!q) { renderExplore(results); return; }
    if (!more) { S.page = 1; clear(results).appendChild(spinner()); }
    try {
      const [r, theme] = await Promise.all([
        tmdb.search(q, { type: S.type, page: S.page }),
        more ? Promise.resolve(S.theme) : themeResults(q),
      ]);
      if (q !== S.q.trim()) return;
      S.theme = theme;
      S.totalPages = r.totalPages;
      if (more) { const have = new Set(S.res.map(b => b.mediaType + ':' + b.tmdbId)); const fresh = r.works.filter(b => !have.has(b.mediaType + ':' + b.tmdbId)); S.res = S.res.concat(fresh); appendMore(results, fresh, run); }
      else { S.res = r.works; S.people = r.people; renderResults(results, run); }
    } catch (e) { clear(results).appendChild(errorBox(e, () => run())); }
  };
  const deb = debounce(() => run(), 350);
  input.addEventListener('input', () => { S.q = input.value; deb(); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { S.q = input.value; run(); input.blur(); } });

  if (S.q && S.res) renderResults(results, run);
  else if (S.q) run();
  else renderExplore(results);
  if (window.matchMedia('(pointer:fine)').matches && !S.q) setTimeout(() => input.focus(), 0);
}

function renderResults(el, run) {
  clear(el);
  if (S.people.length && S.type === 'all') {
    el.appendChild(h('div', { class: 'people' }, S.people.slice(0, 8).map(p =>
      h('a', { class: 'person-chip', href: `#/p/${p.id}` },
        p.profile ? h('img', { src: tmdb.img(p.profile, 'w92'), alt: '', loading: 'lazy' }) : h('span', { class: 'pc-ph' }),
        h('span', null, h('b', null, p.name), h('small', null, [p.dept && t('dept.' + p.dept, {}, p.dept), p.knownFor.join(', ')].filter(Boolean).join(' · ')))))));
  }
  if (S.theme?.works.length) {
    const kw = S.theme.kw;
    el.appendChild(h('div', { class: 'res-h' }, h('h2', null, t('theme.about', { t: kw.name })),
      h('button', { class: 'btn small', onclick: () => openThemeInExplore(kw) }, t('theme.all'))));
    el.appendChild(h('div', { class: 'grid' }, S.theme.works.slice(0, 12).map(card)));
    if (S.res.length) el.appendChild(h('div', { class: 'res-h' }, h('h2', null, t('theme.titles', { q: S.q.trim() }))));
  }
  if (!S.res.length) { if (!S.theme?.works.length) el.appendChild(h('p', { class: 'empty' }, t('search.none'))); return; }
  el.appendChild(h('div', { class: 'grid titles' }, S.res.map(card)));
  moreButton(el, run);
}

// Búsqueda por tema: si lo escrito corresponde a una palabra clave de TMDB (p. ej. «zombies» → zombie).
async function themeResults(q) {
  try {
    const kw = await tmdb.themeFor(q);
    if (!kw) return null;
    const r = await tmdb.byTheme(kw, S.type);
    return { kw, works: r.works };
  } catch { return null; }
}

let rootRef;
function openThemeInExplore(kw) {
  Object.assign(S.ex, { mediaType: S.type === 'tv' ? 'tv' : 'movie', keywords: [kw], withGenres: [], withoutGenres: [], provider: '' });
  S.q = ''; S.res = null; S.theme = null; S.exRes = null;
  render(rootRef);
  window.scrollTo(0, 0);
}

// Agrega la página siguiente debajo, sin redibujar lo ya mostrado (la posición de desplazamiento no cambia).
function appendMore(el, works, run) {
  const grid = el.querySelector('.grid.titles');
  if (!grid) { renderResults(el, run); return; }
  works.forEach(b => grid.appendChild(card(b)));
  moreButton(el, run);
}

function moreButton(el, run) {
  el.querySelector('.btn.more')?.remove();
  if (S.page >= S.totalPages) return;
  el.appendChild(h('button', { class: 'btn more', onclick: e => { e.currentTarget.disabled = true; e.currentTarget.textContent = '…'; S.page++; run(true); } }, t('more')));
}

// Tarjeta que, al agregarse a la colección, se reemplaza sólo a sí misma.
function card(b, compact = false) {
  const el = resultCard(b, { compact, onAdd: async (b, s) => { await addFromBasic(b, s); el.replaceWith(card(b, compact)); } });
  return el;
}

// ---------- Exploración sin conocer títulos ----------
let genreCache = { movie: [], tv: [] };
let providerCache = {};

async function renderExplore(el) {
  clear(el);
  const f = S.ex;
  forYouRow(el);
  topRow(el);
  const panel = h('div', { class: 'explore' });
  const out = h('div', { class: 'explore-res' });
  el.appendChild(panel); el.appendChild(out);

  try {
    if (!genreCache[f.mediaType].length) genreCache[f.mediaType] = await tmdb.genres(f.mediaType);
    const pk = f.mediaType + settings.country;
    if (!providerCache[pk]) providerCache[pk] = await tmdb.regionProviders(f.mediaType, settings.country);
  } catch (e) { el.appendChild(errorBox(e, () => renderExplore(el))); return; }

  const rerun = () => { S.exRes = null; S.exPage = 1; renderExplore(el); };
  // En el teléfono los filtros quedan plegados detrás de un botón que indica cuántos hay puestos.
  const active = f.withGenres.length + f.withoutGenres.length + f.keywords.length + (f.yearFrom || f.yearTo ? 1 : 0) + (f.provider ? 1 : 0);
  if (S.exOpen) panel.classList.add('open');
  const toggle = h('button', { class: 'btn small ex-toggle' + (active ? ' on' : ''), 'aria-expanded': String(!!S.exOpen), onclick: () => { S.exOpen = !S.exOpen; panel.classList.toggle('open', S.exOpen); toggle.setAttribute('aria-expanded', String(S.exOpen)); } },
    t('filters') + (active ? ` · ${active}` : ''));

  panel.appendChild(h('div', { class: 'ex-row' },
    h('span', { class: 'ex-l' }, t('explore.title')),
    h('div', { class: 'seg' }, ['movie', 'tv'].map(k => h('button', { class: 'seg-b' + (f.mediaType === k ? ' on' : ''), onclick: () => { f.mediaType = k; f.withGenres = []; f.withoutGenres = []; f.provider = ''; rerun(); } }, t('search.type.' + k)))),
    h('select', { class: 'sel', 'aria-label': t('sort'), onchange: e => { f.sort = e.target.value; rerun(); } },
      [['popularity.desc', 'sort.popular'], ['vote_average.desc', 'sort.vote'], [f.mediaType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc', 'sort.newest'], [f.mediaType === 'movie' ? 'primary_release_date.asc' : 'first_air_date.asc', 'sort.oldest']]
        .map(([v, k]) => h('option', { value: v, selected: f.sort === v }, t(k)))),
    toggle,
    active ? h('button', { class: 'link small ex-clear', onclick: () => { Object.assign(f, { withGenres: [], withoutGenres: [], keywords: [], yearFrom: '', yearTo: '', provider: '' }); rerun(); } }, t('filters.clear')) : null,
  ));

  // Géneros: tocar alterna incluir → excluir → neutro.
  panel.appendChild(h('div', { class: 'ex-row wrap ex-more' },
    h('span', { class: 'ex-l' }, t('genres')),
    genreCache[f.mediaType].map(g => {
      const st = f.withGenres.includes(g.id) ? 'inc' : f.withoutGenres.includes(g.id) ? 'exc' : '';
      return h('button', { class: 'chip tri ' + st, title: t('chip.tri'), onclick: () => {
        if (st === '') f.withGenres.push(g.id);
        else if (st === 'inc') { f.withGenres = f.withGenres.filter(x => x !== g.id); f.withoutGenres.push(g.id); }
        else f.withoutGenres = f.withoutGenres.filter(x => x !== g.id);
        rerun();
      } }, st === 'exc' ? '− ' : st === 'inc' ? '+ ' : '', g.name);
    }),
    f.withGenres.length > 1 ? h('button', { class: 'chip mode', onclick: () => { f.genreMode = f.genreMode === 'all' ? 'any' : 'all'; rerun(); } }, t('mode.' + f.genreMode)) : null,
  ));

  // Temas (palabras clave de TMDB).
  const kwInput = h('input', { type: 'text', class: 'inp', placeholder: t('explore.themes.ph'), 'aria-label': t('explore.themes') });
  const kwSug = h('div', { class: 'suggest' });
  kwInput.addEventListener('input', debounce(async () => {
    kwSug.innerHTML = '';
    const list = await tmdb.searchKeywords(kwInput.value).catch(() => []);
    for (const k of list) kwSug.appendChild(h('button', { class: 'sug', onclick: () => { if (!f.keywords.some(x => x.id === k.id)) f.keywords.push({ id: k.id, name: k.name }); rerun(); } }, k.name));
  }, 300));
  panel.appendChild(h('div', { class: 'ex-row wrap ex-more' },
    h('span', { class: 'ex-l' }, t('explore.themes')),
    f.keywords.map(k => h('span', { class: 'chip inc' }, k.name, h('button', { class: 'token-x', onclick: () => { f.keywords = f.keywords.filter(x => x.id !== k.id); rerun(); } }, '×'))),
    f.keywords.length > 1 ? h('button', { class: 'chip mode', onclick: () => { f.keywordMode = f.keywordMode === 'all' ? 'any' : 'all'; rerun(); } }, t('mode.' + f.keywordMode)) : null,
    h('div', { class: 'token-wrap' }, kwInput, kwSug),
  ));

  const yr = (k) => h('input', { type: 'number', class: 'inp num', min: 1890, max: 2100, value: f[k], placeholder: k === 'yearFrom' ? t('from') : t('to'), 'aria-label': t(k === 'yearFrom' ? 'from' : 'to'), onchange: e => { f[k] = e.target.value; rerun(); } });
  const provs = providerCache[f.mediaType + settings.country] || [];
  panel.appendChild(h('div', { class: 'ex-row wrap ex-more' },
    h('span', { class: 'ex-l' }, t('years')), yr('yearFrom'), h('span', { class: 'muted' }, '–'), yr('yearTo'),
    h('span', { class: 'ex-l' }, t('explore.platform')),
    h('select', { class: 'sel', 'aria-label': t('explore.platform'), onchange: e => { f.provider = e.target.value; rerun(); } },
      h('option', { value: '' }, t('explore.anyplatform')),
      provs.slice(0, 60).map(p => h('option', { value: p.provider_id, selected: String(f.provider) === String(p.provider_id) }, p.provider_name))),
    countrySelect(settings.country, c => { setSetting({ country: c }); f.provider = ''; rerun(); }),
  ));

  if (!S.exRes) {
    out.appendChild(spinner());
    try {
      const r = await tmdb.discover(f.mediaType, f, 1);
      S.exRes = r.works; S.exTotal = r.totalPages; S.exPage = 1;
    } catch (e) { clear(out).appendChild(errorBox(e, rerun)); return; }
  }
  clear(out);
  if (!S.exRes.length) { out.appendChild(h('p', { class: 'empty' }, t('search.none'))); return; }
  const grid = h('div', { class: 'grid' }, S.exRes.map(card));
  out.appendChild(grid);
  if (S.exPage < S.exTotal) out.appendChild(h('button', { class: 'btn more', onclick: async e => {
    e.target.disabled = true;
    try { const r = await tmdb.discover(f.mediaType, f, S.exPage + 1); S.exPage++; S.exRes = S.exRes.concat(r.works); r.works.forEach(b => grid.appendChild(card(b))); }
    catch (err) { toast(err.message, 'bad'); }
    e.target.disabled = false;
    if (S.exPage >= S.exTotal) e.target.remove();
  } }, t('more')));
}

// ---------- Para vos ----------
// Recomendaciones de TMDB a partir de lo que la persona puntuó alto, sin lo que ya está en la colección,
// con un piso de calidad y ajustadas a su gusto por género (lo que casi nunca puntúa alto, baja o queda afuera).
const KIDS = new Set(['Animación', 'Familia', 'Infantil']);

function genreTaste() {
  const rated = store.listWorks().filter(w => w.rating);
  const by = new Map();
  let liked = 0;
  for (const w of rated) {
    const good = w.rating >= 8;
    if (good) liked++;
    for (const g of w.genres || []) { const x = by.get(g) || { r: 0, l: 0 }; x.r++; if (good) x.l++; by.set(g, x); }
  }
  const base = (liked + 1) / (rated.length + 2);
  // Coeficiente de 0 a 1,5: cuánto le gustan a la persona los géneros de la obra, comparado con su promedio.
  return genreIds => {
    let f = 1.5;
    for (const g of genresFromIds(genreIds)) {
      const x = by.get(g);
      const p = x && x.r >= 2 ? ((x.l + 1) / (x.r + 2)) / base : (KIDS.has(g) ? 0.3 : 1);
      f = Math.min(f, p);
    }
    return Math.min(f, 1.5);
  };
}

async function forYou(shift) {
  const top = w => w.tmdbId && w.rating >= 9;
  const noDoc = w => !w.isDoc && !(w.genres || []).includes('Documental') && !w.data?.isDoc;
  let rated = store.listWorks().filter(w => top(w) && noDoc(w));
  if (rated.length < 8) rated = store.listWorks().filter(w => w.tmdbId && w.rating >= 8 && noDoc(w));
  rated.sort((a, b) => b.rating - a.rating || (b.addedAt || 0) - (a.addedAt || 0));
  if (!rated.length) return [];
  // Cada día, y con «Otras», se toman otras obras de referencia.
  const n = Math.min(8, rated.length);
  const start = ((Math.floor(Date.now() / 864e5) + shift * 3) * n) % rated.length;
  const seeds = Array.from({ length: n }, (_, i) => rated[(start + i) % rated.length]);
  const lists = await Promise.all(seeds.map(w => tmdb.recommendations(w.mediaType, w.tmdbId).catch(() => [])));
  const fit = genreTaste();
  const score = new Map();
  lists.forEach((l, si) => l.slice(0, 20).forEach((b, i) => {
    if (store.findWork(b.mediaType, b.tmdbId)) return;
    if (b.votes < (b.mediaType === 'tv' ? 80 : 200) || b.vote < 6.5 || b.genreIds.includes(99)) return;
    const k = b.mediaType + ':' + b.tmdbId;
    const cur = score.get(k) || { b, s: 0, why: store.displayTitle(seeds[si]) };
    cur.s += 1 - i / 25;
    score.set(k, cur);
  }));
  return [...score.values()].map(x => ({ ...x, f: fit(x.b.genreIds) })).filter(x => x.f >= 0.6)
    .sort((a, b) => b.s * b.f - a.s * a.f).slice(0, 20);
}

function forYouRow(el) {
  if (!store.listWorks().some(w => w.tmdbId && w.rating >= 8)) return;
  const box = h('section', { class: 'foryou' });
  el.appendChild(box);
  const draw = () => {
    clear(box);
    box.appendChild(h('div', { class: 'res-h' },
      h('div', null, h('h2', null, t('foryou.title')), h('small', { class: 'muted' }, t('foryou.h'))),
      h('button', { class: 'btn small ghost', onclick: () => { S.fyShift++; S.forYou = null; draw(); } }, icon('sync'), t('foryou.more'))));
    if (!S.forYou) {
      box.appendChild(spinner());
      const shift = S.fyShift;
      if (S.fyLoading?.shift !== shift) S.fyLoading = { shift, p: forYou(shift) };
      S.fyLoading.p.then(r => { if (shift !== S.fyShift) return; S.forYou = r; if (box.isConnected) draw(); });
      return;
    }
    if (!S.forYou.length) { box.appendChild(h('p', { class: 'muted small' }, t('foryou.none'))); return; }
    box.appendChild(h('div', { class: 'fy-row' }, S.forYou.map(x =>
      h('div', { class: 'fy-item' }, card(x.b, true), h('small', { class: 'fy-why' }, t('foryou.why', { t: x.why }))))));
  };
  draw();
}

// ---------- Lo más visto en cada plataforma (al estilo de los rankings de JustWatch) ----------
function topKey() { return settings.country + ':' + (settings.topPlatforms || []).join(','); }

// Se parte de las tendencias de la semana en TMDB (lo que la gente busca ahora) y se reparte según dónde está
// cada título en el país. Quedan afuera los dibujos animados, lo infantil y los programas de TV (noticias,
// entrevistas, realities, telenovelas), que inflan la popularidad sin ser lo que se está mirando.
const TOP_SKIP = new Set([16, 10762, 10763, 10764, 10766, 10767]);
const RENTAL_ONLY = new Set(['googleplay']);

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); }
  }));
  return out;
}

async function loadTop() {
  const country = settings.country;
  const plats = (settings.topPlatforms || []).map(id => PLATFORMS.find(x => x.id === id)).filter(Boolean);
  const pages = await Promise.all(['movie', 'tv'].flatMap(mt => [1, 2, 3].map(pg => tmdb.trending(mt, pg).catch(() => []))));
  const seen = new Set();
  const cand = pages.flat()
    .filter(w => w.poster && !w.genreIds.some(g => TOP_SKIP.has(g)))
    .filter(w => { const k = w.mediaType + ':' + w.tmdbId; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.rank - b.rank);
  const where = await pool(cand, 8, w => tmdb.watchProviders(w.mediaType, w.tmdbId).then(r => r.all[country] || null));
  const cols = plats.map(p => ({ p, logo: null, works: [] }));
  cand.forEach((w, i) => {
    const reg = where[i];
    if (!reg) return;
    for (const col of cols) {
      if (col.works.length >= 5) continue;
      const kinds = RENTAL_ONLY.has(col.p.id) ? ['rent', 'buy'] : ['flatrate', 'free', 'ads'];
      const hit = kinds.flatMap(k => reg[k] || []).find(x => col.p.re.test(x.provider_name) && !/amazon video|store/i.test(x.provider_name));
      if (hit) { col.works.push(w); col.logo = col.logo || hit.logo_path; col.id = col.id || hit.provider_id; }
    }
  });
  // Plataformas chicas con pocos títulos en tendencia: se completan con lo más popular de los últimos dos años.
  const provs = cols.some(c => c.works.length < 5) ? await tmdb.regionProviders('movie', country).catch(() => []) : [];
  await Promise.all(cols.filter(c => c.works.length < 5).map(async col => {
    const prov = provs.find(x => col.p.re.test(x.provider_name) && !/channel|with ads|amazon video|store/i.test(x.provider_name))
      || provs.find(x => col.p.re.test(x.provider_name));
    if (!prov) return;
    col.id = col.id || prov.provider_id; col.logo = col.logo || prov.logo_path;
    const f = { provider: prov.provider_id, yearFrom: new Date().getFullYear() - 2, minVotes: 20, withoutGenres: [...TOP_SKIP] };
    const res = await Promise.all(['movie', 'tv'].map(mt => tmdb.discover(mt, f).catch(() => ({ works: [] }))));
    const have = new Set(col.works.map(w => w.mediaType + ':' + w.tmdbId));
    const extra = res.flatMap(r => r.works).filter(w => w.poster && !have.has(w.mediaType + ':' + w.tmdbId))
      .sort((a, b) => b.popularity - a.popularity);
    col.works.push(...extra.slice(0, 5 - col.works.length));
  }));
  return cols.filter(c => c.works.length).map(c => ({ id: c.id, name: c.p.name, logo: c.logo, works: c.works }));
}

function topRow(el) {
  if (!(settings.topPlatforms || []).length) return;
  const box = h('section', { class: 'top' });
  el.appendChild(box);
  const key = topKey();
  if (S.topKey !== key) { S.top = null; S.topLoading = null; S.topKey = key; }
  box.appendChild(h('div', { class: 'res-h' },
    h('div', null, h('h2', null, t('top.title')), h('small', { class: 'muted' }, t('top.h')))));
  if (!S.top) {
    box.appendChild(spinner());
    if (!S.topLoading) S.topLoading = loadTop();
    S.topLoading.then(r => { if (S.topKey !== key) return; S.top = r; if (box.isConnected) { const n = h('div'); topRow(n); box.replaceWith(n.firstChild); } })
      .catch(() => { if (box.isConnected) box.remove(); S.topLoading = null; });
    return;
  }
  if (!S.top.length) { box.remove(); return; }
  box.appendChild(h('div', { class: 'top-row' }, S.top.map(col =>
    h('div', { class: 'top-col' },
      h('button', { class: 'top-head', title: t('top.all'), onclick: () => openProviderInExplore(col.id) },
        col.logo ? h('img', { src: tmdb.img(col.logo, 'w92'), alt: '' }) : null, h('span', null, col.name)),
      h('ol', { class: 'top-list' }, col.works.map((b, i) => {
        const inCol = store.findWork(b.mediaType, b.tmdbId);
        const title = inCol ? store.displayTitle(inCol) : b.title;
        return h('li', null, h('a', { class: 'top-it' + (inCol ? ' in' : ''), href: `#/t/${b.mediaType}/${b.tmdbId}` },
          poster(b.poster, 'w154', title),
          h('span', { class: 'top-n' }, String(i + 1)),
          h('span', { class: 'top-t' }, title, inCol ? h('small', { class: 'top-in' }, '✓ ' + t('top.in')) : null)));
      }))))));
}

function openProviderInExplore(id) {
  Object.assign(S.ex, { mediaType: 'movie', provider: String(id), withGenres: [], withoutGenres: [], keywords: [] });
  S.exRes = null;
  render(rootRef);
  document.querySelector('.explore')?.scrollIntoView({ behavior: 'smooth' });
}

export function resetExploreCaches() { genreCache = { movie: [], tv: [] }; providerCache = {}; S.exRes = null; S.res = null; S.forYou = null; S.fyLoading = null; S.top = null; S.topLoading = null; S.topKey = ''; }

function keySetup(done) {
  const inp = h('input', { type: 'text', class: 'inp wide', placeholder: t('key.ph'), 'aria-label': t('key.label'), autocomplete: 'off', spellcheck: false });
  const msg = h('p', { class: 'muted' });
  return h('div', { class: 'keysetup' },
    h('h2', null, t('key.title')),
    h('p', null, t('key.body')),
    h('ol', null, h('li', null, h('a', { href: 'https://www.themoviedb.org/signup', target: '_blank', rel: 'noopener' }, t('key.step1'))),
      h('li', null, h('a', { href: 'https://www.themoviedb.org/settings/api', target: '_blank', rel: 'noopener' }, t('key.step2'))),
      h('li', null, t('key.step3'))),
    h('div', { class: 'row' }, inp, h('button', { class: 'btn primary', onclick: async () => {
      setSetting({ tmdbKey: inp.value.trim() });
      msg.textContent = '…';
      try { await tmdb.validateKey(); done(); } catch (e) { msg.textContent = e.message === 'BAD_KEY' ? t('err.badkey') : t('err.network'); setSetting({ tmdbKey: '' }); }
    } }, t('save'))),
    msg);
}

// ---------- Persona: filmografía ----------
export async function renderPerson(root, id) {
  clear(root); root.className = 'view view-person';
  root.appendChild(spinner());
  try {
    const p = await tmdb.person(id);
    clear(root);
    const filter = { role: 'all' };
    const grid = h('div', { class: 'grid' });
    const draw = () => {
      clear(grid);
      p.works.filter(w => filter.role === 'all' || (filter.role === 'dir' ? w.isDir : w.isCast))
        .forEach(b => grid.appendChild(resultCard(b, { onAdd: async (b, s) => { await addFromBasic(b, s); draw(); } })));
    };
    root.appendChild(h('div', { class: 'person-head' },
      p.profile ? h('img', { class: 'person-img', src: tmdb.img(p.profile, 'w185'), alt: '' }) : null,
      h('div', { class: 'person-info' }, h('h1', null, p.name), h('p', { class: 'muted' }, [p.dept && t('dept.' + p.dept, {}, p.dept), p.birthday].filter(Boolean).join(' · ')),
        p.bio ? h('p', { class: 'bio' }, p.bio.length > 600 ? p.bio.slice(0, 600) + '…' : p.bio) : null,
        h('div', { class: 'seg' }, ['all', 'dir', 'cast'].map(k => h('button', { class: 'seg-b' + (filter.role === k ? ' on' : ''), onclick: e => { filter.role = k; e.target.parentNode.querySelectorAll('.seg-b').forEach(b => b.classList.remove('on')); e.target.classList.add('on'); draw(); } }, t('person.' + k))))),
    ));
    root.appendChild(grid);
    draw();
  } catch (e) { clear(root).appendChild(errorBox(e, () => renderPerson(root, id))); }
}

// ---------- Obras similares ----------
const SIM = { key: null, page: 1, totalPages: 1, items: [], hideSeen: false };

export async function renderSimilar(root, mediaType, id) {
  clear(root); root.className = 'view view-similar';
  const key = mediaType + ':' + id;
  const inCol = store.findWork(mediaType, id);
  let name = inCol ? store.displayTitle(inCol) : '';
  const head = h('div', { class: 'sim-head' });
  const grid = h('div', { class: 'grid' });
  const foot = h('div', { class: 'sim-foot' });
  root.append(head, grid, foot);
  const visible = b => !(SIM.hideSeen && store.findWork(b.mediaType, b.tmdbId)?.status === 'seen');
  const drawHead = () => {
    clear(head).append(
      h('h1', null, t('sim.of'), ' ', h('a', { href: `#/t/${mediaType}/${id}` }, name || '…')),
      h('p', { class: 'muted small' }, t('sim.how')),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: SIM.hideSeen, onchange: e => { SIM.hideSeen = e.target.checked; clear(grid); SIM.items.filter(visible).forEach(b => grid.appendChild(card(b))); } }), ' ', t('sim.hideseen')));
  };
  const more = () => {
    clear(foot);
    if (SIM.page < SIM.totalPages) foot.appendChild(h('button', { class: 'btn more', onclick: async e => {
      e.currentTarget.disabled = true; e.currentTarget.textContent = '…';
      try { await load(SIM.page + 1); } catch (err) { foot.appendChild(errorBox(err)); }
    } }, t('more')));
  };
  const load = async page => {
    const r = await tmdb.similar(mediaType, id, page);
    const have = new Set(SIM.items.map(b => b.tmdbId));
    const fresh = r.results.filter(b => !have.has(b.tmdbId));
    SIM.items.push(...fresh); SIM.page = page; SIM.totalPages = r.totalPages;
    fresh.filter(visible).forEach(b => grid.appendChild(card(b)));
    more();
  };
  drawHead();
  try {
    if (!name) { const d = await tmdb.details(mediaType, id).catch(() => null); name = (d && store.titleFor(d)) || '#' + id; drawHead(); }
    if (SIM.key === key && SIM.items.length) { SIM.items.filter(visible).forEach(b => grid.appendChild(card(b))); more(); }
    else { Object.assign(SIM, { key, page: 1, totalPages: 1, items: [] }); grid.appendChild(spinner()); await load(1); grid.querySelector('.spin')?.remove(); if (!SIM.items.length) grid.appendChild(h('p', { class: 'muted' }, t('sim.none'))); }
  } catch (e) { clear(grid).appendChild(errorBox(e, () => renderSimilar(root, mediaType, id))); }
}

export { poster };
