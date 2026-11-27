// Ajustes. Cuatro configuraciones de idioma/país independientes entre sí.
import { Emitter } from './util.js';

const KEY = 'cinemateca.settings';

const DEFAULTS = {
  uiLang: 'es',            // idioma de la interfaz: es | en
  titleLang: 'es-AR',      // títulos: original | es-AR | es-MX | es-ES | en-US
  overviewLang: 'es-AR',   // sinopsis: es-AR | es-ES | en-US | original
  country: 'AR',           // país de catálogos de streaming
  tmdbKey: '',
  saKey: '',
  myPlatforms: [],         // plataformas donde buscar siempre, aunque JustWatch no las informe               // Streaming Availability (RapidAPI), opcional: enlaces directos
  printFormat: 'a5',       // a5 | a4x2
  printFlip: 'short',      // short | long
  printImages: true,
  supabaseUrl: '',
  supabaseAnon: '',
  updatedAt: 0,
};

// Ajustes que no viajan en la sincronización (credenciales del propio servicio de sincronización).
export const LOCAL_ONLY = ['supabaseUrl', 'supabaseAnon'];

export const settings = Object.assign({}, DEFAULTS, safeParse(localStorage.getItem(KEY)));
export const settingsEvents = new Emitter();

function safeParse(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

export function setSetting(patch, { fromSync = false } = {}) {
  Object.assign(settings, patch);
  if (!fromSync) settings.updatedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(settings));
  settingsEvents.emit('change', { patch, fromSync });
}

export function syncableSettings() {
  const o = {};
  for (const k of Object.keys(DEFAULTS)) if (!LOCAL_ONLY.includes(k)) o[k] = settings[k];
  return o;
}

export const COUNTRIES = [
  ['AR', 'Argentina'], ['US', 'Estados Unidos / United States'], ['MX', 'México'], ['ES', 'España'],
  ['CL', 'Chile'], ['UY', 'Uruguay'], ['CO', 'Colombia'], ['PE', 'Perú'], ['BR', 'Brasil'],
  ['GB', 'Reino Unido / United Kingdom'], ['CA', 'Canadá'], ['FR', 'Francia'], ['DE', 'Alemania'],
  ['IT', 'Italia'], ['JP', 'Japón'], ['AU', 'Australia'],
];

export const TITLE_LANGS = [
  ['original', 'Original'], ['es-AR', 'Español (Argentina)'], ['es-MX', 'Español (Latinoamérica)'],
  ['es-ES', 'Español (España)'], ['en-US', 'English (US)'],
];

// Idioma para pedir a TMDB (nombres de géneros, etc.) según la interfaz.
export function apiLang() { return settings.uiLang === 'en' ? 'en-US' : 'es-MX'; }
