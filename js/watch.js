// Disponibilidad en plataformas de streaming por país.
// Fuente principal: TMDB (datos de JustWatch). Enlaces directos opcionales: Streaming Availability API (RapidAPI).
import { watchProviders } from './tmdb.js';
import { settings } from './settings.js';
import { cached } from './db.js';

export const MONETIZATION = ['flatrate', 'free', 'ads', 'rent', 'buy'];

// Páginas de búsqueda de cada plataforma: NO son enlaces directos; se rotulan como búsqueda.
export const PLATFORMS = [
  { id: 'netflix', name: 'Netflix', re: /netflix/i, url: q => `https://www.netflix.com/search?q=${q}` },
  { id: 'prime', name: 'Prime Video', re: /amazon|prime video/i, url: q => `https://www.primevideo.com/search/ref=atv_nb_sug?phrase=${q}` },
  { id: 'disney', name: 'Disney+', re: /disney/i, url: q => `https://www.disneyplus.com/search?q=${q}` },
  { id: 'max', name: 'Max', re: /^max$|hbo max|^hbo/i, url: q => `https://play.max.com/search?q=${q}` },
  { id: 'apple', name: 'Apple TV', re: /apple tv/i, url: q => `https://tv.apple.com/search?term=${q}` },
  { id: 'mercadoplay', name: 'Mercado Play', re: /mercado/i, url: q => `https://play.mercadolibre.com.ar/buscar/${q}` },
  { id: 'paramount', name: 'Paramount+', re: /paramount/i, url: q => `https://www.paramountplus.com/search/?q=${q}` },
  { id: 'mubi', name: 'MUBI', re: /mubi/i, url: q => `https://mubi.com/search/films?query=${q}` },
  { id: 'crunchyroll', name: 'Crunchyroll', re: /crunchyroll/i, url: q => `https://www.crunchyroll.com/search?q=${q}` },
  { id: 'pluto', name: 'Pluto TV', re: /pluto/i, url: q => `https://pluto.tv/search/details?query=${q}` },
  { id: 'youtube', name: 'YouTube', re: /youtube/i, url: q => `https://www.youtube.com/results?search_query=${q}` },
  { id: 'plex', name: 'Plex', re: /plex/i, url: q => `https://watch.plex.tv/search?query=${q}` },
  // Runtime no acepta el título en la dirección: se abre su buscador vacío.
  { id: 'runtime', name: 'Runtime', re: /runtime/i, url: () => 'https://www.runtime.tv/search' },
  { id: 'googleplay', name: 'Google Play', re: /google play/i, url: q => `https://play.google.com/store/search?q=${q}&c=movies` },
];

export function searchUrlFor(providerName, title) {
  const q = encodeURIComponent(title);
  const p = PLATFORMS.find(x => x.re.test(providerName));
  return p ? p.url(q) : null;
}

function nameKey(s) { return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/plus$/, '').replace(/^(amazon)?primevideo.*/, 'primevideo').replace(/^hbomax|^max.*/, 'max'); }

// Opcional: enlaces directos (deep links) desde Streaming Availability API.
async function deepLinks(mediaType, tmdbId, country) {
  if (!settings.saKey.trim()) return null;
  const key = `sa:${mediaType}:${tmdbId}:${country}`;
  try {
    const res = await cached(key, 12 * 3600e3, async () => {
      const url = `https://streaming-availability.p.rapidapi.com/shows/${mediaType}/${tmdbId}?country=${country.toLowerCase()}`;
      const r = await fetch(url, { headers: { 'x-rapidapi-key': settings.saKey.trim(), 'x-rapidapi-host': 'streaming-availability.p.rapidapi.com' } });
      if (r.status === 404) return { streamingOptions: {} };
      if (!r.ok) throw new Error('SA ' + r.status);
      return r.json();
    });
    const opts = res.value?.streamingOptions?.[country.toLowerCase()] || [];
    return opts.map(o => ({ service: o.service?.name || o.service?.id || '', type: o.type, link: o.link || o.videoLink, price: o.price?.formatted || '', expiresSoon: !!o.expiresSoon }));
  } catch (e) {
    console.warn('Streaming Availability', e);
    return null;
  }
}

const SA_TYPE = { subscription: 'flatrate', rent: 'rent', buy: 'buy', free: 'free', addon: 'flatrate' };

export async function availability(mediaType, tmdbId, country = settings.country, { fresh = false } = {}) {
  const { all, fetchedAt } = await watchProviders(mediaType, tmdbId, { fresh });
  const region = all[country] || null;
  const groups = {};
  for (const m of MONETIZATION) {
    groups[m] = (region?.[m] || []).sort((a, b) => a.display_priority - b.display_priority)
      .map(p => ({ id: p.provider_id, name: p.provider_name, logo: p.logo_path, link: null }));
  }
  const dl = await deepLinks(mediaType, tmdbId, country);
  if (dl) {
    for (const o of dl) {
      const m = SA_TYPE[o.type] || 'flatrate';
      const k = nameKey(o.service);
      const match = groups[m].find(p => nameKey(p.name) === k || nameKey(p.name).startsWith(k) || k.startsWith(nameKey(p.name)));
      if (match) { if (!match.link) { match.link = o.link; match.price = o.price; } }
      else groups[m].push({ id: 'sa:' + k + m, name: o.service, logo: null, link: o.link, price: o.price });
    }
  }
  const empty = MONETIZATION.every(m => !groups[m].length);
  return { country, groups, empty, justwatchLink: region?.link || null, fetchedAt, deep: !!dl, countriesAvailable: Object.keys(all) };
}
