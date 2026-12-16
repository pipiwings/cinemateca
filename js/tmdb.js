// Cliente de The Movie Database (TMDB). Datos cinematográficos reales y disponibilidad (JustWatch vía TMDB).
import { settings, apiLang } from './settings.js';
import { cached } from './db.js';
import { norm } from './util.js';

const BASE = 'https://api.themoviedb.org/3';
export const IMG = 'https://image.tmdb.org/t/p/';

export class TmdbError extends Error {}

export function hasKey() { return !!settings.tmdbKey.trim(); }

async function get(path, params = {}) {
  const key = settings.tmdbKey.trim();
  if (!key) throw new TmdbError('NO_KEY');
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) url.searchParams.set(k, v);
  const headers = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else url.searchParams.set('api_key', key);
  let r;
  for (let attempt = 0; ; attempt++) {
    try { r = await fetch(url, { headers }); } catch { throw new TmdbError('NETWORK'); }
    if (r.status !== 429 || attempt >= 4) break;
    // Límite de consultas por segundo: esperar y reintentar.
    await new Promise(res => setTimeout(res, (Number(r.headers.get('retry-after')) || 1) * 1000 + attempt * 500));
  }
  if (r.status === 401) throw new TmdbError('BAD_KEY');
  if (!r.ok) throw new TmdbError('HTTP_' + r.status);
  return r.json();
}

const H = 3600e3, D = 24 * H;
const c = (key, ttl, fn) => cached('tmdb:' + key, ttl, fn).then(x => x.value);

export function img(path, size = 'w342') { return path ? (path.startsWith('http') ? path : IMG + size + path) : ''; }

// Idioma de las consultas de búsqueda según la preferencia de títulos.
function searchLang() {
  const tl = settings.titleLang;
  if (tl === 'original') return apiLang();
  return tl === 'es-AR' ? 'es-MX' : tl;
}

function yearOf(d) { return d ? Number(d.slice(0, 4)) : null; }

export function basic(r, forcedType) {
  const mediaType = forcedType || r.media_type;
  return {
    mediaType, tmdbId: r.id,
    title: r.title || r.name || '',
    originalTitle: r.original_title || r.original_name || '',
    year: yearOf(r.release_date || r.first_air_date),
    poster: r.poster_path || null,
    overview: r.overview || '',
    genreIds: r.genre_ids || [],
    vote: r.vote_average || 0,
    votes: r.vote_count || 0,
    popularity: r.popularity || 0,
  };
}

// Búsqueda por título o persona. La primera página de la app reúne dos páginas de TMDB y pone primero
// los títulos que empiezan con lo escrito («The rock» → The Rock, The Rocker…); «Ver más» sigue desde la tercera.
export async function search(query, { type = 'all', page = 1 } = {}) {
  let q = query.trim(), year;
  const m = q.match(/^(.*?)[\s(]+((?:19|20)\d{2})\)?$/);
  if (m && m[1].trim()) { q = m[1].trim(); year = m[2]; }
  const lang = searchLang();
  const path = type === 'movie' ? '/search/movie' : type === 'tv' ? '/search/tv' : '/search/multi';
  const params = { query: q, language: lang, include_adult: 'false' };
  if (year && type === 'movie') params.year = year;
  if (year && type === 'tv') params.first_air_date_year = year;
  const fetchPage = p => c(`s:${path}:${lang}:${q}:${year}:${p}`, H, () => get(path, { ...params, page: p }));
  const tmdbPages = page === 1 ? [1, 2] : [page + 1];
  const datas = await Promise.all(tmdbPages.map((p, i) => i === 0 ? fetchPage(p) : fetchPage(p).catch(() => ({}))));
  const total = datas[0].total_pages || 1;
  const people = [];
  let works = [];
  const seen = new Set();
  for (const r of datas.flatMap(d => d.results || [])) {
    const mt = r.media_type || (type === 'all' ? null : type);
    if (seen.has(mt + ':' + r.id)) continue;
    seen.add(mt + ':' + r.id);
    if (mt === 'person') { people.push({ id: r.id, name: r.name, dept: r.known_for_department, profile: r.profile_path, knownFor: (r.known_for || []).map(k => k.title || k.name).slice(0, 3) }); continue; }
    if (mt !== 'movie' && mt !== 'tv') continue;
    const b = basic(r, mt);
    if (year && type === 'all' && b.year && Math.abs(b.year - year) > 1) continue;
    works.push(b);
  }
  if (page === 1) works = rankByPrefix(works, q);
  return { works, people, page, totalPages: Math.max(1, total - 1) };
}

// Orden estable: título exacto, después los que empiezan con lo escrito, después los que tienen una palabra
// que empieza así; dentro de cada grupo se respeta el orden de TMDB.
function rankByPrefix(works, q) {
  const nq = norm(q).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!nq) return works;
  const clean = s => norm(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const score = b => Math.max(...[b.title, b.originalTitle].filter(Boolean).map(clean).map(tt =>
    tt === nq ? 3 : tt.startsWith(nq) ? 2 : (' ' + tt).includes(' ' + nq) ? 1 : 0), 0);
  return works.map((b, i) => ({ b, i, s: score(b) })).sort((x, y) => y.s - x.s || x.i - y.i).map(x => x.b);
}

// Coincidencia de un título importado (Letterboxd, Netflix) con una obra de TMDB.
// kind: 'movie' | 'tv' | 'any'. Devuelve el resultado básico o null.
export async function matchTitle(name, { year = null, kind = 'any' } = {}) {
  const lang = searchLang();
  const q = name.trim();
  if (!q) return null;
  const run = (path, extra = {}) => c(`m:${path}:${lang}:${q}:${JSON.stringify(extra)}`, 7 * D, () => get(path, { query: q, language: lang, include_adult: 'false', ...extra }));
  const pickYear = (list) => {
    if (!year || !list.length) return list[0] || null;
    return list.find(b => b.year === year) || list.find(b => b.year && Math.abs(b.year - year) <= 1) || null;
  };
  if (kind === 'movie') {
    let d = await run('/search/movie', year ? { primary_release_year: year } : {});
    let list = (d.results || []).map(r => basic(r, 'movie'));
    if (!list.length && year) { d = await run('/search/movie'); list = (d.results || []).map(r => basic(r, 'movie')); return pickYear(list); }
    if (list[0]) return list[0];
    d = await run('/search/tv', year ? { first_air_date_year: year } : {});
    return pickYear((d.results || []).map(r => basic(r, 'tv')));
  }
  if (kind === 'tv') {
    const d = await run('/search/tv');
    const list = (d.results || []).map(r => basic(r, 'tv'));
    if (list[0]) return list[0];
    return matchTitle(name, { year, kind: 'any' });
  }
  const d = await run('/search/multi');
  const list = (d.results || []).filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => basic(r));
  // Preferir coincidencia exacta del título sobre la más popular.
  const n = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  return list.find(b => n(b.title) === n(q) || n(b.originalTitle) === n(q)) || list[0] || null;
}

export async function genres(mediaType) {
  const lang = apiLang();
  const d = await c(`g:${mediaType}:${lang}`, 7 * D, () => get(`/genre/${mediaType}/list`, { language: lang }));
  return d.genres || [];
}

export async function allGenres() {
  const [m, t] = await Promise.all([genres('movie'), genres('tv')]);
  const map = new Map();
  for (const g of [...m, ...t]) if (!map.has(g.id)) map.set(g.id, g.name);
  return map;
}

export async function searchKeywords(q) {
  if (!q.trim()) return [];
  const d = await c(`kw:${q}`, 7 * D, () => get('/search/keyword', { query: q }));
  return (d.results || []).slice(0, 12);
}

// Temas: las palabras clave de TMDB están en inglés; se traducen los temas frecuentes escritos en español.
const THEMES_ES = {
  'zombi': 'zombie', 'zombie': 'zombie', 'muertos vivientes': 'zombie', 'vampiro': 'vampire', 'hombre lobo': 'werewolf',
  'inteligencia artificial': 'artificial intelligence', 'ia': 'artificial intelligence', 'androide': 'android', 'robot': 'robot', 'cyborg': 'cyborg', 'ciborg': 'cyborg',
  'viaje en el tiempo': 'time travel', 'viajes en el tiempo': 'time travel', 'paradoja temporal': 'time paradox', 'bucle temporal': 'time loop',
  'distopia': 'dystopia', 'utopia': 'utopia', 'apocalipsis': 'apocalypse', 'postapocaliptico': 'post-apocalyptic future', 'post apocaliptico': 'post-apocalyptic future', 'fin del mundo': 'end of the world',
  'extraterrestre': 'alien', 'alienigena': 'alien', 'invasion extraterrestre': 'alien invasion', 'ovni': 'ufo', 'espacio': 'space', 'viaje espacial': 'space travel',
  'universo paralelo': 'parallel world', 'universos paralelos': 'parallel world', 'realidad alternativa': 'alternate reality', 'realidad virtual': 'virtual reality', 'multiverso': 'multiverse',
  'memoria': 'memory', 'perdida de memoria': 'memory loss', 'amnesia': 'amnesia', 'identidad': 'identity', 'conciencia': 'consciousness', 'suenos': 'dream', 'sueno': 'dream',
  'supervivencia': 'survival', 'pandemia': 'pandemic', 'epidemia': 'epidemic', 'virus': 'virus', 'tecnologia': 'technology', 'clonacion': 'cloning', 'clon': 'clone',
  'fantasma': 'ghost', 'casa embrujada': 'haunted house', 'posesion': 'possession', 'exorcismo': 'exorcism', 'demonio': 'demon', 'bruja': 'witch', 'brujeria': 'witchcraft',
  'asesino en serie': 'serial killer', 'mafia': 'mafia', 'atraco': 'heist', 'robo': 'heist', 'venganza': 'revenge', 'carcel': 'prison', 'prision': 'prison', 'espia': 'spy', 'espionaje': 'espionage',
  'guerra': 'war', 'segunda guerra mundial': 'world war ii', 'primera guerra mundial': 'world war i', 'nazi': 'nazi', 'guerra fria': 'cold war',
  'superheroe': 'superhero', 'dinosaurio': 'dinosaur', 'tiburon': 'shark', 'monstruo': 'monster', 'kaiju': 'kaiju', 'dragon': 'dragon',
  'boxeo': 'boxing', 'futbol': 'soccer', 'musica': 'music', 'cine': 'filmmaking', 'periodismo': 'journalism', 'politica': 'politics', 'religion': 'religion',
  'adolescencia': 'coming of age', 'mayoria de edad': 'coming of age', 'amistad': 'friendship', 'familia': 'family', 'soledad': 'loneliness', 'locura': 'insanity', 'paranoia': 'paranoia',
};

function singular(s) {
  if (s.endsWith('es') && s.length > 4 && !s.endsWith('ses')) return [s.slice(0, -2), s.slice(0, -1)];
  if (s.endsWith('s') && s.length > 3) return [s.slice(0, -1)];
  return [];
}

// Devuelve la palabra clave de TMDB que mejor corresponde a lo escrito, o null si no hay un tema claro.
export async function themeFor(query) {
  const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (q.length < 3 || /\b(19|20)\d{2}\b/.test(q)) return null;
  const words = q.split(/\s+/);
  const variants = [q, ...singular(q), words.map(w => singular(w)[0] || w).join(' ')];
  const candidates = [...new Set(variants.map(v => THEMES_ES[v]).filter(Boolean).concat(variants))];
  for (const term of candidates) {
    const list = await searchKeywords(term).catch(() => []);
    const exact = list.find(k => k.name.toLowerCase() === term);
    if (exact) return { id: exact.id, name: exact.name };
  }
  return null;
}

// Obras de un tema, películas y series mezcladas por popularidad.
export async function byTheme(kw, type = 'all') {
  const types = type === 'all' ? ['movie', 'tv'] : [type];
  const res = await Promise.all(types.map(mt => discover(mt, { keywords: [kw], sort: 'popularity.desc' }, 1).catch(() => ({ works: [], totalPages: 0 }))));
  const works = res.flatMap(r => r.works).filter(w => w.votes >= 20 || w.poster).sort((a, b) => b.popularity - a.popularity);
  return { works, total: res.reduce((n, r) => n + (r.totalPages || 0), 0) };
}

export async function regionProviders(mediaType, region) {
  const lang = apiLang();
  const d = await c(`rp:${mediaType}:${region}:${lang}`, 7 * D, () => get(`/watch/providers/${mediaType}`, { watch_region: region, language: lang }));
  return (d.results || []).sort((a, b) => (a.display_priorities?.[region] ?? 999) - (b.display_priorities?.[region] ?? 999));
}

export async function discover(mediaType, f, page = 1) {
  const p = { language: searchLang(), include_adult: 'false', page, sort_by: f.sort || 'popularity.desc' };
  if (f.withGenres?.length) p.with_genres = f.withGenres.join(f.genreMode === 'any' ? '|' : ',');
  if (f.withoutGenres?.length) p.without_genres = f.withoutGenres.join(',');
  if (f.keywords?.length) p.with_keywords = f.keywords.map(k => k.id).join(f.keywordMode === 'all' ? ',' : '|');
  const dk = mediaType === 'movie' ? 'primary_release_date' : 'first_air_date';
  if (f.yearFrom) p[dk + '.gte'] = `${f.yearFrom}-01-01`;
  if (f.yearTo) p[dk + '.lte'] = `${f.yearTo}-12-31`;
  if (f.minVote) p['vote_average.gte'] = f.minVote;
  if (f.sort === 'vote_average.desc') p['vote_count.gte'] = 200;
  if (f.provider) { p.with_watch_providers = f.provider; p.watch_region = settings.country; p.with_watch_monetization_types = 'flatrate|free|ads|rent|buy'; }
  if (f.lang) p.with_original_language = f.lang;
  // Sólo lo actual: películas estrenadas desde «since»; series con capítulos emitidos desde «since».
  if (f.since) {
    const today = new Date().toISOString().slice(0, 10);
    if (mediaType === 'movie') { p['primary_release_date.gte'] = f.since; p['primary_release_date.lte'] = today; }
    else { p['air_date.gte'] = f.since; p['air_date.lte'] = today; }
  }
  if (f.minVotes) p['vote_count.gte'] = f.minVotes;
  const d = await c(`d:${mediaType}:${JSON.stringify(p)}`, 6 * H, () => get(`/discover/${mediaType}`, p));
  return { works: (d.results || []).map(r => basic(r, mediaType)), page: d.page, totalPages: d.total_pages };
}

export async function person(id) {
  const lang = apiLang();
  const d = await c(`p:${id}:${lang}`, 3 * D, () => get(`/person/${id}`, { language: lang, append_to_response: 'combined_credits' }));
  const seen = new Map();
  const add = (r, role, kind) => {
    if (r.media_type !== 'movie' && r.media_type !== 'tv') return;
    const k = r.media_type + r.id;
    if (!seen.has(k)) { const b = basic(r, r.media_type); b.roles = new Set(); b.isCast = false; b.isDir = false; seen.set(k, b); }
    const b = seen.get(k);
    if (role) b.roles.add(role);
    if (kind === 'cast') b.isCast = true;
    if (kind === 'crew' && (role === 'Director' || role === 'Creator')) b.isDir = true;
  };
  (d.combined_credits?.cast || []).forEach(r => add(r, r.character || '', 'cast'));
  (d.combined_credits?.crew || []).forEach(r => add(r, r.job, 'crew'));
  const works = [...seen.values()].map(w => ({ ...w, roles: [...w.roles] }))
    .sort((a, b) => (b.year || 0) - (a.year || 0));
  return { id: d.id, name: d.name, bio: d.biography, profile: d.profile_path, dept: d.known_for_department, birthday: d.birthday, works };
}

// Ficha completa normalizada: es la "instantánea" que se guarda dentro de la colección.
export async function details(mediaType, id, { fresh = false } = {}) {
  const lang = apiLang();
  const append = mediaType === 'movie'
    ? 'credits,alternative_titles,translations,images,external_ids,keywords,release_dates'
    : 'aggregate_credits,credits,alternative_titles,translations,images,external_ids,keywords';
  const loader = () => get(`/${mediaType}/${id}`, { language: lang, append_to_response: append, include_image_language: 'es,en,null' });
  const r = fresh ? await loader() : await c(`det:${mediaType}:${id}:${lang}`, 2 * D, loader);
  return normalize(r, mediaType);
}

function normalize(r, mediaType) {
  const isTv = mediaType === 'tv';
  const translations = {};
  for (const t of r.translations?.translations || []) {
    const k = `${t.iso_639_1}-${t.iso_3166_1}`;
    translations[k] = { title: t.data?.title || t.data?.name || '', overview: t.data?.overview || '' };
  }
  const altRaw = r.alternative_titles?.titles || r.alternative_titles?.results || [];
  const alt = altRaw.map(a => ({ title: a.title, country: a.iso_3166_1, type: a.type || '' }));
  const crew = r.credits?.crew || [];
  const directors = isTv
    ? (r.created_by || []).map(p => p.name)
    : crew.filter(p => p.job === 'Director').map(p => p.name);
  const castSrc = isTv && r.aggregate_credits?.cast?.length ? r.aggregate_credits.cast : (r.credits?.cast || []);
  const cast = castSrc.slice(0, 18).map(p => ({ id: p.id, name: p.name, character: p.character || p.roles?.[0]?.character || '', profile: p.profile_path }));
  const writers = crew.filter(p => ['Screenplay', 'Writer', 'Novel', 'Story'].includes(p.job)).map(p => p.name);
  const music = crew.filter(p => p.job === 'Original Music Composer').map(p => p.name);
  const photo = crew.filter(p => p.job === 'Director of Photography').map(p => p.name);
  const genresList = (r.genres || []).map(g => ({ id: g.id, name: g.name }));
  const images = {
    posters: (r.images?.posters || []).slice(0, 30).map(i => i.file_path),
    backdrops: (r.images?.backdrops || []).slice(0, 40).map(i => i.file_path),
  };
  const data = {
    mediaType, tmdbId: r.id,
    imdbId: r.imdb_id || r.external_ids?.imdb_id || null,
    originalTitle: r.original_title || r.original_name || '',
    originalLang: r.original_language || '',
    apiTitle: r.title || r.name || '',
    apiOverview: r.overview || '',
    translations, alt,
    releaseDate: r.release_date || r.first_air_date || '',
    year: yearOf(r.release_date || r.first_air_date),
    countries: (r.production_countries || []).map(x => x.name).concat(isTv && !(r.production_countries || []).length ? (r.origin_country || []) : []),
    runtime: isTv ? (r.episode_run_time?.[0] || null) : (r.runtime || null),
    directors, writers, music, photo, cast,
    genres: genresList,
    isDoc: genresList.some(g => g.id === 99),
    poster: r.poster_path || null,
    backdrop: r.backdrop_path || null,
    images,
    vote: r.vote_average || 0, votes: r.vote_count || 0,
    keywords: ((r.keywords?.keywords || r.keywords?.results) || []).map(k => k.name),
    tagline: r.tagline || '',
    collection: r.belongs_to_collection ? { id: r.belongs_to_collection.id, name: r.belongs_to_collection.name } : null,
    fetchedAt: Date.now(),
  };
  if (isTv) {
    Object.assign(data, {
      tvStatus: r.status || '',              // Returning Series | Ended | Canceled | In Production
      inProduction: !!r.in_production,
      endYear: yearOf(r.last_air_date),
      networks: (r.networks || []).map(n => n.name),
      seasons: (r.seasons || []).filter(s => s.season_number > 0 || (r.seasons || []).length === 1)
        .map(s => ({ n: s.season_number, name: s.name, episodes: s.episode_count, airDate: s.air_date, poster: s.poster_path })),
      lastAired: r.last_episode_to_air ? { s: r.last_episode_to_air.season_number, e: r.last_episode_to_air.episode_number, date: r.last_episode_to_air.air_date } : null,
      nextAir: r.next_episode_to_air ? { s: r.next_episode_to_air.season_number, e: r.next_episode_to_air.episode_number, date: r.next_episode_to_air.air_date } : null,
      numberOfEpisodes: r.number_of_episodes || 0,
    });
  }
  return data;
}

export async function season(tvId, n) {
  const lang = searchLang();
  const d = await c(`season:${tvId}:${n}:${lang}`, D, () => get(`/tv/${tvId}/season/${n}`, { language: lang }));
  return (d.episodes || []).map(e => ({ n: e.episode_number, name: e.name, airDate: e.air_date, runtime: e.runtime, overview: e.overview, still: e.still_path }));
}

// Nombre de la saga en el idioma de los títulos (con títulos originales, en inglés).
export async function collectionName(id) {
  const lang = settings.titleLang === 'original' ? 'en-US' : searchLang();
  const d = await c(`col:${id}:${lang}`, 3 * D, () => get(`/collection/${id}`, { language: lang }));
  return d.name || '';
}

export async function collectionParts(id) {
  const d = await c(`col:${id}:${searchLang()}`, 3 * D, () => get(`/collection/${id}`, { language: searchLang() }));
  return (d.parts || []).map(r => basic(r, 'movie')).sort((a, b) => (a.year || 9999) - (b.year || 9999));
}

// Palabras clave con su id (las fichas guardan sólo los nombres).
export async function keywordsOf(mediaType, id) {
  const d = await c(`kwo:${mediaType}:${id}`, 30 * D, () => get(`/${mediaType}/${id}/keywords`));
  return (d.keywords || d.results || []).map(k => ({ id: k.id, name: k.name }));
}

export async function recommendations(mediaType, id) {
  const d = await c(`rec:${mediaType}:${id}:${searchLang()}`, 3 * D, () => get(`/${mediaType}/${id}/recommendations`, { language: searchLang() }));
  return (d.results || []).map(r => basic(r, mediaType)).slice(0, 12);
}

// «Similares»: primero las recomendaciones de TMDB (lo que vio gente con gustos parecidos),
// después las parecidas por género y palabras clave. Sin repetir y sin la obra misma.
export async function similar(mediaType, id, page = 1) {
  const lang = searchLang();
  const [rec, sim] = await Promise.all([
    c(`recp:${mediaType}:${id}:${page}:${lang}`, 3 * D, () => get(`/${mediaType}/${id}/recommendations`, { language: lang, page })),
    c(`simp:${mediaType}:${id}:${page}:${lang}`, 3 * D, () => get(`/${mediaType}/${id}/similar`, { language: lang, page })).catch(() => ({})),
  ]);
  const seen = new Set([id]);
  const out = [];
  for (const r of [...(rec.results || []), ...(sim.results || []).filter(r => (r.vote_count || 0) >= 20)]) {
    if (seen.has(r.id)) continue;
    seen.add(r.id); out.push(basic(r, mediaType));
  }
  return { results: out, totalPages: Math.min(10, Math.max(rec.total_pages || 0, sim.total_pages || 0)) };
}

// Tendencias de la semana en TMDB. «rank» conserva el puesto para mezclar películas y series.
export async function trending(mediaType, page = 1) {
  const lang = searchLang();
  const d = await c(`tr:${mediaType}:${page}:${lang}`, 6 * H, () => get(`/trending/${mediaType}/week`, { language: lang, page }));
  return (d.results || []).map((r, i) => ({ ...basic(r, mediaType), rank: (page - 1) * 20 + i }));
}

// Disponibilidad en plataformas (datos de JustWatch distribuidos por TMDB).
export async function watchProviders(mediaType, id, { fresh = false } = {}) {
  const key = `tmdb:wp:${mediaType}:${id}`;
  const loader = () => get(`/${mediaType}/${id}/watch/providers`);
  const res = await cached(key, fresh ? 0 : 6 * H, loader);
  return { all: res.value.results || {}, fetchedAt: res.fetchedAt };
}

export async function validateKey() { await get('/configuration'); return true; }
