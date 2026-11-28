// Colección impresa: fichas A5 a doble cara, hojas complementarias, índices e imposición 2 × A5 en A4.
// La composición se arma con páginas de tamaño físico real y se imprime/guarda como PDF desde el navegador.
import { h, clear, icon, fmtDate, toast } from '../util.js';
import { t } from '../i18n.js';
import * as tmdb from '../tmdb.js';
import * as store from '../store.js';
import { settings, setSetting, tagLabel } from '../settings.js';
import { genreLabel } from '../genres.js';
import { relLabel } from './detail.js';

let job = null;

export function openPrint(j) {
  if (!j.works?.length) { toast(t('print.empty'), 'bad'); return; }
  job = j;
  if (location.hash === '#/print') window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = '#/print';
}

export function render(root) {
  clear(root); root.className = 'view view-print';
  if (!job) { root.appendChild(h('div', { class: 'empty' }, h('p', null, t('print.nojob')), h('a', { class: 'btn', href: '#/c' }, t('nav.collection')))); return; }

  const pagesBox = h('div', { class: 'print-area', id: 'print-area' });
  const status = h('span', { class: 'muted small' });
  const printBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => window.print() }, icon('print'), t('print.go'));
  const seg = (key, opts) => h('div', { class: 'seg' }, opts.map(([v, label]) =>
    h('button', { class: 'seg-b' + (settings[key] === v ? ' on' : ''), onclick: () => { setSetting({ [key]: v }); render(root); } }, label)));

  root.appendChild(h('div', { class: 'print-bar noprint' },
    h('button', { class: 'icon-btn', 'aria-label': t('back'), onclick: () => history.back() }, icon('back')),
    h('div', { class: 'pb-t' }, h('b', null, job.kind === 'index' ? t('index.' + job.by) : t('print.cards')), h('small', { class: 'muted' }, ' ' + t('results.n', { n: job.works.length }) + (job.label ? ' · ' + job.label : ''))),
    seg('printFormat', [['a5', 'A5'], ['a4x2', 'A4 · 2×A5']]),
    settings.printFormat === 'a4x2' ? seg('printFlip', [['short', t('print.flip.short')], ['long', t('print.flip.long')]]) : null,
    job.kind === 'cards' ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: settings.printImages, onchange: e => { setSetting({ printImages: e.target.checked }); render(root); } }), t('print.images')) : null,
    status, printBtn));
  root.appendChild(h('p', { class: 'print-help noprint muted small' }, t('print.help'), settings.printFormat === 'a4x2' ? ' ' + t('print.help.a4') : ''));
  root.appendChild(pagesBox);

  setPageSize(settings.printFormat === 'a4x2' ? '297mm 210mm' : '148mm 210mm');
  // Componer después de que la vista exista en el DOM (la paginación mide alturas reales).
  requestAnimationFrame(async () => {
    const work = h('div', { class: 'compose' });
    pagesBox.appendChild(work);
    let pages;
    if (job.kind === 'index') pages = composeIndex(work, job);
    else { pages = []; for (const w of job.works) pages.push(...composeCard(work, w)); }
    work.remove();
    const out = settings.printFormat === 'a4x2' ? impose(pages, settings.printFlip) : pages;
    out.forEach(p => pagesBox.appendChild(p));
    status.textContent = settings.printFormat === 'a4x2' ? t('print.sheets', { n: out.length / 2, p: pages.length }) : t('print.pages', { n: pages.length });
    await Promise.all([...pagesBox.querySelectorAll('img')].map(i => i.decode ? i.decode().catch(() => {}) : null));
    printBtn.disabled = false;
  });
}

function setPageSize(size) {
  let st = document.getElementById('page-size');
  if (!st) { st = h('style', { id: 'page-size' }); document.head.appendChild(st); }
  st.textContent = `@page { size: ${size}; margin: 0; }`;
}

// ---------- Paginación genérica ----------
// blocks: elementos a volcar; firstBody: cuerpo de la primera página; makeNext(): crea página nueva y devuelve { page, body }.
function paginate(blocks, firstBody, makeNext) {
  const pages = [];
  let body = firstBody;
  const overflow = () => body.scrollHeight > body.clientHeight + 1;
  const queue = [...blocks];
  let guard = 0;
  while (queue.length && guard++ < 5000) {
    const b = queue.shift();
    body.appendChild(b);
    if (!overflow()) continue;
    body.removeChild(b);
    // Texto divisible: se reparte por palabras.
    if (b.dataset.split === 'text' && b.textContent.trim()) {
      const words = b.textContent.split(/(\s+)/);
      let lo = 0, hi = words.length, best = 0;
      const probe = b.cloneNode(false);
      body.appendChild(probe);
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        probe.textContent = words.slice(0, mid).join('');
        if (overflow()) hi = mid - 1; else { best = mid; lo = mid + 1; }
      }
      if (best > 0 && words.slice(0, best).join('').trim()) {
        probe.textContent = words.slice(0, best).join('').trimEnd();
        probe.classList.add('cont-next');
        const rest = b.cloneNode(false);
        rest.textContent = words.slice(best).join('').trimStart();
        rest.classList.add('cont-prev');
        queue.unshift(rest);
      } else { body.removeChild(probe); queue.unshift(b); }
    } else if (body.children.length === 0) {
      // Un bloque más alto que una página entera: se coloca igual (recortado) para no entrar en un bucle.
      body.appendChild(b); b.classList.add('clipped');
    } else queue.unshift(b);
    // No dejar un título huérfano al pie.
    const last = body.lastElementChild;
    if (last && last.dataset.keep === 'next' && queue.length) { body.removeChild(last); queue.unshift(last); }
    const n = makeNext();
    pages.push(n.page);
    body = n.body;
  }
  return pages;
}

const SERIF = 'serif';

function pageShell(kind, w, side) {
  const page = h('div', { class: 'pg pg-' + kind });
  const body = h('div', { class: 'pg-body' });
  page.appendChild(body);
  if (w) page.appendChild(h('div', { class: 'pg-foot' }, h('span', null, 'CINEMATECA'), h('span', null, side), h('span', { class: 'pg-code' }, w.code)));
  return { page, body };
}

function contPage(compose, w, n) {
  const { page, body } = pageShell('cont', w, t('print.cont') + ' ' + n());
  page.insertBefore(h('div', { class: 'pg-head' }, h('span', { class: 'pg-code' }, w.code), h('span', { class: 'pg-ht' }, store.displayTitle(w)), h('span', null, store.displayYear(w))), body);
  compose.appendChild(page);
  return { page, body };
}

// ---------- Ficha de obra ----------
function composeCard(compose, w) {
  const d = w.data || {};
  const title = store.displayTitle(w);
  const orig = store.displayOriginal(w);
  const isTv = w.mediaType === 'tv';
  let contN = 0;
  const nextN = () => ++contN;

  // ANVERSO: presentación de la obra.
  const front = pageShell('front', w, t('print.front'));
  compose.appendChild(front.page);
  const posterPath = store.displayPoster(w);
  const facts = [
    [isTv ? t('creators') : t('edit.directors'), store.displayDirectors(w)],
    [t('edit.countries'), store.displayCountries(w)],
    [t('print.runtime'), store.displayRuntime(w) ? store.displayRuntime(w) + ' min' + (isTv ? ' ' + t('per.ep') : '') : ''],
    isTv ? [t('seasons'), [d.seasons?.length && t('seasons.n', { n: d.seasons.length }), d.numberOfEpisodes && t('eps.n', { n: d.numberOfEpisodes }), d.tvStatus && t('tvstatus.' + d.tvStatus, {}, d.tvStatus)].filter(Boolean).join(' · ')] : null,
    [t('cast'), (d.cast || []).slice(0, 6).map(c => c.name).join(', ')],
    [t('cr.writers'), [...new Set(d.writers || [])].slice(0, 3).join(', ')],
    [t('cr.photo'), (d.photo || []).slice(0, 2).join(', ')],
    [t('cr.music'), (d.music || []).slice(0, 2).join(', ')],
  ].filter(x => x && x[1]);
  const top = h('div', { class: 'fr-top' + (settings.printImages && posterPath ? '' : ' noimg') },
    settings.printImages && posterPath ? h('div', { class: 'fr-poster' }, h('img', { src: tmdb.img(posterPath, 'w500'), alt: '' })) : null,
    h('div', { class: 'fr-id' },
      h('div', { class: 'fr-kicker' }, [w.code, typeLabel(w), store.displayYear(w)].filter(Boolean).join('  ·  ')),
      h('h1', { class: 'fr-title' }, title),
      orig && orig !== title ? h('div', { class: 'fr-orig' }, orig) : null,
      h('dl', { class: 'fr-facts' }, facts.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])),
      (w.genres || []).length ? h('div', { class: 'fr-genres' }, w.genres.map(genreLabel).join(' · ')) : null));
  front.body.appendChild(top);
  const overview = store.displayOverview(w);
  const ovBlocks = [h('div', { class: 'p-h', 'data-keep': 'next' }, t('print.synopsis'))]
    .concat((overview || '—').split(/\n+/).filter(Boolean).map(p => h('p', { class: 'p-text', 'data-split': 'text' }, p)));
  const frontCont = paginate(ovBlocks, front.body, () => contPage(compose, w, nextN));

  // REVERSO: experiencia y clasificación personal.
  const back = pageShell('back', w, t('print.back'));
  back.page.insertBefore(h('div', { class: 'pg-head' }, h('span', { class: 'pg-code' }, w.code), h('span', { class: 'pg-ht' }, title), h('span', null, store.displayYear(w))), back.body);
  compose.appendChild(back.page);
  const blocks = [];
  blocks.push(h('div', { class: 'bk-rating' },
    h('div', { class: 'bk-r' }, h('span', { class: 'bk-rv' }, w.rating ? String(w.rating) : '—'), h('span', { class: 'bk-rl' }, '/10')),
    h('div', { class: 'bk-ticks' }, Array.from({ length: 10 }, (_, i) => h('span', { class: w.rating && i < w.rating ? 'on' : '' }))),
    h('div', { class: 'bk-meta' },
      h('div', null, h('b', null, t('status.label') + ': '), w.status ? t('status.' + w.status) : '—', w.rewatch ? ' · ↻ ' + t('rewatch.chip') : ''),
      d.vote ? h('div', { class: 'muted' }, t('print.public', { v: d.vote.toFixed(1) })) : null)));
  if (w.views?.length) {
    blocks.push(h('div', { class: 'p-h', 'data-keep': 'next' }, t('views')));
    for (const v of w.views.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
      blocks.push(h('div', { class: 'bk-view' }, h('span', { class: 'bk-vd' }, fmtDate(v.date, settings.uiLang)), v.note ? h('span', { class: 'bk-vn' }, v.note) : null));
    }
  }
  const cls = [[t('genres'), (w.genres || []).map(genreLabel)], [t('tags'), (w.tags || []).map(tagLabel)]].filter(([, v]) => v?.length);
  if (cls.length) blocks.push(h('dl', { class: 'bk-cls' }, cls.map(([k, v]) => [h('dt', null, k), h('dd', null, v.join(' · '))])));
  if (isTv && d.seasons?.length) {
    blocks.push(h('div', { class: 'p-h', 'data-keep': 'next' }, t('seasons')));
    const pr = store.progress(w);
    blocks.push(h('div', { class: 'bk-prog' }, t('ep.progress', { s: pr.seen, a: pr.aired, r: Math.max(0, pr.aired - pr.seen) }), pr.finished ? ' · ' + t('ep.finished') : ''));
    for (const s of d.seasons) {
      const st = store.seasonState(w, s.n);
      blocks.push(h('div', { class: 'bk-season' },
        h('span', { class: 'bs-n' }, t('season.short', { n: s.n })),
        h('span', { class: 'bs-y' }, s.airDate ? s.airDate.slice(0, 4) : ''),
        h('span', { class: 'bs-e' }, `${(st.seen || []).length}/${s.episodes}`),
        h('span', { class: 'bs-r' }, st.rating ? st.rating + '/10' : '')));
      if (st.notes) blocks.push(h('p', { class: 'p-text small', 'data-split': 'text' }, `${t('season.short', { n: s.n })} — ${st.notes}`));
    }
  }
  const rels = store.relationsOf(w.uid);
  if (rels.length) {
    blocks.push(h('div', { class: 'p-h', 'data-keep': 'next' }, t('relations')));
    for (const { rel, other, dir } of rels) {
      blocks.push(h('div', { class: 'bk-rel' }, h('span', { class: 'br-l' }, relLabel(rel, dir)),
        h('span', { class: 'br-t' }, store.displayTitle(other), h('small', null, ' (' + (store.displayYear(other) || '—') + ')')), h('span', { class: 'br-c' }, other.code)));
    }
  }
  if (w.notes?.trim()) {
    blocks.push(h('div', { class: 'p-h', 'data-keep': 'next' }, t('notes')));
    for (const p of w.notes.split(/\n+/).filter(x => x.trim())) blocks.push(h('p', { class: 'p-text', 'data-split': 'text' }, p));
  }
  const epNotes = isTv ? Object.entries(w.seasons || {}).flatMap(([sn, st]) => Object.entries(st.epNotes || {}).map(([e, n]) => [Number(sn), Number(e), n])) : [];
  if (epNotes.length) {
    blocks.push(h('div', { class: 'p-h', 'data-keep': 'next' }, t('ep.notes')));
    for (const [sn, e, n] of epNotes.sort((a, b) => a[0] - b[0] || a[1] - b[1])) blocks.push(h('p', { class: 'p-text small', 'data-split': 'text' }, `${sn}×${String(e).padStart(2, '0')} — ${n}`));
  }
  const backCont = paginate(blocks, back.body, () => contPage(compose, w, nextN));

  const pages = [front.page, back.page, ...frontCont, ...backCont];
  if (pages.length % 2) pages.push(blankPage(w));   // cada hoja física: anverso + reverso
  return pages;
}

function typeLabel(w) { return w.data?.isDoc ? t('type.doc') : w.mediaType === 'tv' ? t('type.tv') : t('type.movie'); }

function blankPage(w) {
  const p = h('div', { class: 'pg pg-blank' });
  if (w) p.appendChild(h('div', { class: 'pg-foot' }, h('span', null), h('span', null), h('span', { class: 'pg-code' }, w.code)));
  return p;
}

// ---------- Índices ----------
function composeIndex(compose, j) {
  const works = j.works;
  const generated = fmtDate(new Date().toISOString().slice(0, 10), settings.uiLang);
  let pageNo = 0;
  const mk = () => {
    pageNo++;
    const page = h('div', { class: 'pg pg-index' });
    page.appendChild(h('div', { class: 'pg-head' }, h('span', { class: 'pg-ht' }, t('index.' + j.by)), h('span', null, j.label || ''), h('span', null, generated)));
    const body = h('div', { class: 'pg-body idx' });
    page.appendChild(body);
    page.appendChild(h('div', { class: 'pg-foot' }, h('span', null, 'CINEMATECA'), h('span', null, t('results.n', { n: works.length })), h('span', null, String(pageNo))));
    compose.appendChild(page);
    return { page, body };
  };
  const entry = w => h('div', { class: 'ix-e' }, h('span', { class: 'ix-t' }, store.displayTitle(w), h('small', null, ' ' + (store.displayYear(w) || ''))), h('span', { class: 'ix-dots' }), h('span', { class: 'ix-c' }, w.code));
  const head = s => h('div', { class: 'ix-h', 'data-keep': 'next' }, s);
  const byTitle = (a, b) => store.displayTitle(a).localeCompare(store.displayTitle(b), settings.uiLang);
  const blocks = [];
  if (j.by === 'alpha') {
    let letter = '';
    for (const w of works.slice().sort(byTitle)) {
      const L = (store.displayTitle(w)[0] || '#').toLocaleUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      const key = /[A-Z]/.test(L) ? L : '#';
      if (key !== letter) { letter = key; blocks.push(head(key)); }
      blocks.push(entry(w));
    }
  } else if (j.by === 'list') {
    works.forEach((w, i) => blocks.push(h('div', { class: 'ix-e' }, h('span', { class: 'ix-t' }, h('small', null, (i + 1) + '. '), store.displayTitle(w), h('small', null, ' ' + (store.displayYear(w) || '') + (w.status === 'seen' ? '  ✓' : ''))), h('span', { class: 'ix-dots' }), h('span', { class: 'ix-c' }, w.code))));
  } else if (j.by === 'codes') {
    for (const w of works.slice().sort((a, b) => a.code.localeCompare(b.code))) blocks.push(entry(w));
  } else if (j.by === 'genres' || j.by === 'tags') {
    const groups = new Map();
    for (const w of works) for (const g of w[j.by] || []) { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(w); }
    const lab = j.by === 'tags' ? tagLabel : genreLabel;
    for (const g of [...groups.keys()].sort((a, b) => lab(a).localeCompare(lab(b), settings.uiLang))) {
      blocks.push(head(lab(g) + `  (${groups.get(g).length})`));
      groups.get(g).sort(byTitle).forEach(w => blocks.push(entry(w)));
    }
    const none = works.filter(w => !(w[j.by] || []).length);
    if (none.length) { blocks.push(head(t('index.unclassified'))); none.sort(byTitle).forEach(w => blocks.push(entry(w))); }
  } else if (j.by === 'relations') {
    for (const w of works.slice().sort(byTitle)) {
      const rels = store.relationsOf(w.uid);
      if (!rels.length) continue;
      blocks.push(h('div', { class: 'ix-h sub', 'data-keep': 'next' }, h('span', null, store.displayTitle(w)), h('span', { class: 'ix-c' }, w.code)));
      for (const { rel, other, dir } of rels) blocks.push(h('div', { class: 'ix-e rel' }, h('span', { class: 'ix-t' }, h('small', null, relLabel(rel, dir) + ' — '), store.displayTitle(other)), h('span', { class: 'ix-dots' }), h('span', { class: 'ix-c' }, other.code)));
    }
    if (!blocks.length) blocks.push(h('p', { class: 'p-text' }, t('rel.none')));
  }
  const first = mk();
  const rest = paginate(blocks, first.body, mk);
  const pages = [first.page, ...rest];
  if (pages.length % 2) pages.push(blankPage(null));
  return pages;
}

// ---------- Imposición: dos A5 por hoja A4 apaisada, a doble cara ----------
// pages viene en pares [anverso, reverso] por hoja A5. Cada A4 lleva dos hojas A5 (L y R).
// Volteo por el borde corto: el reverso de la hoja izquierda queda a la derecha.
function impose(pages, flip) {
  const leaves = [];
  for (let i = 0; i < pages.length; i += 2) leaves.push([pages[i], pages[i + 1]]);
  const sheets = [];
  for (let i = 0; i < leaves.length; i += 2) {
    const A = leaves[i], B = leaves[i + 1] || [blankPage(null), blankPage(null)];
    const front = h('div', { class: 'a4' }, A[0], B[0], cutMarks());
    const back = flip === 'short' ? h('div', { class: 'a4' }, B[1], A[1], cutMarks()) : h('div', { class: 'a4' }, A[1], B[1], cutMarks());
    sheets.push(front, back);
  }
  return sheets;
}

function cutMarks() { return [h('span', { class: 'cut top' }), h('span', { class: 'cut bottom' })]; }

export { SERIF };
