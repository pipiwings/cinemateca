// «Podrían ir en esta etiqueta»: se buscan los temas (palabras clave de TMDB) que comparten las obras
// de una etiqueta y lo que TMDB recomienda a partir de ellas. Gana lo que aparece por más de un camino.
import * as tmdb from './tmdb.js';
import * as store from './store.js';

// Palabras clave demasiado generales para decir algo de una etiqueta.
const GENERIC = /stinger|woman director|based on (novel|book|comic|short story|play|true story|manga|video game)|sequel|remake|^\d{4}s$|, (california|england|usa)|new york city|independent film|biography|duringcredits|aftercredits/i;
// Infantil, noticias, reality, telenovela, entrevistas.
const SKIP_G = new Set([10762, 10763, 10764, 10766, 10767]);
const cache = new Map();
const key = (mt, id) => mt + ':' + id;

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(() => null); }
  }));
  return out;
}

export async function suggestForTag(tag) {
  const inTag = store.listWorks().filter(w => (w.tags || []).includes(tag));
  // Se recalcula sólo si la etiqueta creció mucho; lo ya etiquetado se saca al mostrar.
  const ck = tag + ':' + Math.floor(inTag.length / 5);
  if (cache.has(ck)) return { ...cache.get(ck), items: cache.get(ck).items.filter(e => !(store.findWork(e.b.mediaType, e.b.tmdbId)?.tags || []).includes(tag)) };
  const seeds = inTag.filter(w => w.tmdbId).slice(0, 30);
  if (!seeds.length) return { items: [], kws: [] };

  const per = (await pool(seeds, 6, async w => {
    const [kw, rec] = await Promise.all([
      tmdb.keywordsOf(w.mediaType, w.tmdbId).catch(() => []),
      tmdb.recommendations(w.mediaType, w.tmdbId).catch(() => []),
    ]);
    return { w, kw, rec };
  })).filter(Boolean);

  // Temas en común: con etiquetas de 3 obras o más, sólo los que se repiten.
  const kc = new Map();
  for (const x of per) for (const k of x.kw) {
    if (GENERIC.test(k.name)) continue;
    const e = kc.get(k.id) || { ...k, n: 0 }; e.n++; kc.set(k.id, e);
  }
  const small = seeds.length < 3;
  const kws = [...kc.values()].filter(k => small || k.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6);

  const cand = new Map();
  const add = (b, pts, why) => {
    if (!b.poster || b.votes < 30 || b.genreIds.some(g => SKIP_G.has(g))) return;
    const k = key(b.mediaType, b.tmdbId);
    const e = cand.get(k) || { b, score: 0, kws: [], recs: [] };
    e.score += pts;
    if (why.kw && !e.kws.includes(why.kw)) e.kws.push(why.kw);
    if (why.rec && !e.recs.includes(why.rec)) e.recs.push(why.rec);
    cand.set(k, e);
  };
  for (const x of per) for (const b of x.rec) add(b, 1.5, { rec: store.displayTitle(x.w) });
  const found = await Promise.all(kws.flatMap(k => ['movie', 'tv'].map(mt =>
    tmdb.discover(mt, { keywords: [k], sort: 'vote_count.desc' }).then(r => ({ k, works: r.works })).catch(() => ({ k, works: [] })))));
  for (const r of found) for (const b of r.works) add(b, 1 + 2 * r.k.n / seeds.length, { kw: r.k.name });

  const tagged = new Set(inTag.filter(w => w.tmdbId).map(w => key(w.mediaType, w.tmdbId)));
  const items = [...cand.entries()]
    .filter(([k, e]) => !tagged.has(k) && (small || e.score >= 2))
    .map(([, e]) => e)
    .sort((a, b) => b.score - a.score || b.b.votes - a.b.votes)
    .slice(0, 18);
  const res = { items, kws: kws.map(k => k.name) };
  cache.set(ck, res);
  return res;
}

// Agrega la obra a la colección (con el estado elegido) y ya etiquetada.
export async function addWithTag(b, status, tag) {
  const w = store.findWork(b.mediaType, b.tmdbId) || store.addWork(await tmdb.details(b.mediaType, b.tmdbId), status);
  tagWork(w.uid, tag);
  return w;
}

export function tagWork(uid, tag) {
  store.update(uid, x => { if (!(x.tags || []).includes(tag)) x.tags = [...(x.tags || []), tag]; });
}
