// Géneros unificados. TMDB los entrega en el idioma de la consulta (Comedia / Comedy) y las series traen
// algunos combinados (Action & Adventure). Se guardan siempre con el nombre en español de esta tabla
// y se muestran en el idioma de la interfaz.
import { norm } from './util.js';
import { settings } from './settings.js';

// [nombre guardado (español), inglés, otras formas en que puede llegar]
const LIST = [
  ['Acción', 'Action'], ['Aventura', 'Adventure'], ['Animación', 'Animation'], ['Comedia', 'Comedy'],
  ['Crimen', 'Crime'], ['Documental', 'Documentary'], ['Drama', 'Drama'], ['Familia', 'Family'],
  ['Fantasía', 'Fantasy'], ['Historia', 'History'], ['Terror', 'Horror'], ['Música', 'Music'],
  ['Misterio', 'Mystery'], ['Romance', 'Romance'], ['Ciencia ficción', 'Science Fiction', 'Sci-Fi', 'Ciencia-ficción'],
  ['Película de TV', 'TV Movie', 'Película de televisión'], ['Suspenso', 'Thriller', 'Suspense'],
  ['Bélica', 'War', 'Guerra'], ['Western', 'Western'], ['Infantil', 'Kids', 'Niños'], ['Noticias', 'News'],
  ['Reality', 'Reality'], ['Telenovela', 'Soap'], ['Entrevistas', 'Talk', 'Talk show'], ['Política', 'Politics'],
];
// Géneros combinados de las series: se separan en sus partes.
const COMBINED = {
  'action & adventure': ['Acción', 'Aventura'], 'accion y aventura': ['Acción', 'Aventura'], 'accion & aventura': ['Acción', 'Aventura'],
  'sci-fi & fantasy': ['Ciencia ficción', 'Fantasía'], 'ciencia ficcion y fantasia': ['Ciencia ficción', 'Fantasía'], 'ciencia ficcion & fantasia': ['Ciencia ficción', 'Fantasía'],
  'war & politics': ['Bélica', 'Política'], 'guerra y politica': ['Bélica', 'Política'], 'guerra & politica': ['Bélica', 'Política'],
};

const BY = new Map();
const EN = new Map();
for (const [es, en, ...rest] of LIST) {
  for (const n of [es, en, ...rest]) BY.set(norm(n), es);
  EN.set(es, en);
}

// Nombres tal como llegan → nombres guardados (sin repetidos). Los que no figuran en la tabla quedan igual.
export function unifyGenres(names) {
  return [...new Set((names || []).filter(Boolean).flatMap(n => COMBINED[norm(n)] || [BY.get(norm(n)) || n]))];
}
export function genreLabel(g) { return settings.uiLang === 'en' ? EN.get(g) || g : g; }
export function genreAliases(g) { return EN.has(g) ? [g, EN.get(g)] : [g]; }
