// Ficha detallada de una obra: datos cinematográficos, dónde verla, información personal, series, relaciones.
import { h, clear, icon, debounce, toast, today, fmtDate, fmtDateTime, uid as mkid, modal, norm } from '../util.js';
import { openTag } from './collection.js';
import { t } from '../i18n.js';
import * as tmdb from '../tmdb.js';
import * as store from '../store.js';
import { settings, tagLabel, tagAliases } from '../settings.js';
import { unifyGenres, genreLabel, genreAliases } from '../genres.js';
import { availability, searchUrlFor, PLATFORMS } from '../watch.js';
import { rewatchChip, rewatchButton, similarLink, listButton, listChips } from '../components.js';
import { poster, statusControl, ratingControl, tokenEditor, countrySelect, section, errorBox, spinner, typeLabel, statusChip, ratingBadge } from '../components.js';
import { openPrint } from './print.js';
import { hasFamily, familyHref } from './family.js';

const openState = {};   // secciones abiertas/cerradas por id, se conserva entre redibujos

export async function render(root, { mediaType, id, wuid, query }) {
  clear(root); root.className = 'view view-detail';
  let w = wuid ? store.getWork(wuid) : store.findWork(mediaType, id);
  let data = w?.data;
  if (!data) {
    root.appendChild(spinner());
    try { data = await tmdb.details(mediaType, id); }
    catch (e) { clear(root).appendChild(errorBox(e, () => render(root, { mediaType, id, wuid, query }))); return; }
  } else if (w.tmdbId && Date.now() - (data.fetchedAt || 0) > 7 * 864e5) {
    // Actualización silenciosa de datos públicos; los datos personales y las ediciones no se tocan.
    tmdb.details(w.mediaType, w.tmdbId, { fresh: true }).then(d => { store.refreshData(w.uid, d); }).catch(() => {});
  }
  const ctx = { root, data, mediaType: data.mediaType, id: data.tmdbId, get w() { return store.getWork(w?.uid || store.workUid(data.mediaType, data.tmdbId)) || (wuid ? store.getWork(wuid) : null); } };
  draw(ctx);
  if (query?.has('watch')) setTimeout(() => document.getElementById('sec-watch')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

function ensure(ctx, status = null) {
  let w = ctx.w;
  if (!w) { w = store.addWork(ctx.data, status); toast(t('added', { code: w.code, status: status ? t('status.' + status) : t('status.none') })); }
  return w;
}

function keepOpen(d, key) {
  if (key in openState) d.open = openState[key];
  d.addEventListener('toggle', () => { openState[key] = d.open; });
  return d;
}

function draw(ctx) {
  const y = window.scrollY;
  const { root, data } = ctx;
  const w = ctx.w;
  clear(root);
  const title = w ? store.displayTitle(w) : store.titleFor(data);
  const orig = w ? store.displayOriginal(w) : data.originalTitle;
  const year = w ? store.displayYear(w) : data.year;
  const posterPath = w ? store.displayPoster(w) : data.poster;
  const isTv = data.mediaType === 'tv';
  document.title = `${title} — CINEMATECA`;

  const meta = [
    year && (isTv && data.endYear && data.endYear !== year ? `${year}–${['Ended', 'Canceled'].includes(data.tvStatus) ? data.endYear : ''}` : year),
    typeLabel(data.mediaType, data.isDoc),
    (w ? store.displayRuntime(w) : data.runtime) ? `${w ? store.displayRuntime(w) : data.runtime} min${isTv ? ' ' + t('per.ep') : ''}` : null,
    w ? store.displayCountries(w) : data.countries.join(', '),
  ].filter(Boolean).join(' · ');

  const head = h('header', { class: 'd-head' },
    h('div', { class: 'd-poster' }, poster(posterPath, 'w500', title)),
    h('div', { class: 'd-id' },
      w ? h('div', { class: 'd-code' }, h('span', { class: 'code' }, w.code), statusChip(w.status), rewatchChip(w), w.rating ? ratingBadge(w.rating) : null, listChips(w.uid)) : null,
      h('h1', { class: 'd-title' }, title),
      orig && norm(orig) !== norm(title) ? h('div', { class: 'd-orig' }, orig) : null,
      h('div', { class: 'd-meta' }, meta),
      (w ? store.displayDirectors(w) : data.directors.join(', ')) ? h('div', { class: 'd-dir' }, h('span', { class: 'muted' }, isTv ? t('creators') + ' ' : t('directedby') + ' '), w ? store.displayDirectors(w) : data.directors.join(', ')) : null,
      isTv ? h('div', { class: 'd-meta' }, [data.networks?.join(', '), data.tvStatus && t('tvstatus.' + data.tvStatus, {}, data.tvStatus), data.seasons?.length && t('seasons.n', { n: data.seasons.length })].filter(Boolean).join(' · ')) : null,
      h('div', { class: 'chips' }, unifyGenres(data.genres.map(g => g.name)).map(g => h('span', { class: 'chip g' }, genreLabel(g)))),
      data.vote ? h('div', { class: 'public' }, h('span', { class: 'public-v' }, data.vote.toFixed(1)), h('span', { class: 'muted' }, ` TMDB · ${data.votes.toLocaleString()} ${t('votes')}`)) : null,
      h('div', { class: 'd-actions' },
        h('div', { class: 'status-row' },
          statusControl(w?.status || null, s => {
            if (!ctx.w) ensure(ctx, s); else store.setStatus(ctx.w.uid, s);
            if (s === 'seen' && data.mediaType === 'movie' && !ctx.w.views?.length) store.update(ctx.w.uid, x => { x.views = [{ id: mkid(), date: today(), note: '' }]; });
            draw(ctx);
          }, { allowClear: !!w }),
          rewatchButton(w, on => { store.setRewatch(ctx.w.uid, on); toast(on ? t('rewatch.added') : t('rewatch.removed')); draw(ctx); })),
        h('div', { class: 'rating-row' }, h('span', { class: 'lbl' }, t('rating.mine')),
          ratingControl(w?.rating || null, r => { const x = ensure(ctx, 'seen'); store.setRating(x.uid, r); draw(ctx); })),
        h('div', { class: 'd-tools' },
          similarLink(data.mediaType, data.tmdbId),
          hasFamily(w) || data.collection ? h('a', { class: 'btn small', href: familyHref(w?.uid || store.workUid(data.mediaType, data.tmdbId)) }, '🌳 ' + t('fam.btn')) : null,
          listButton(w?.uid || (data.tmdbId ? store.workUid(data.mediaType, data.tmdbId) : ''), () => ensure(ctx, null), { onChange: () => draw(ctx) }),
          w ? h('button', { class: 'icon-btn', title: t('print.this'), 'aria-label': t('print.this'), onclick: () => openPrint({ works: [ctx.w], kind: 'cards' }) }, icon('print')) : null,
          w ? h('button', { class: 'icon-btn', title: t('edit'), 'aria-label': t('edit'), onclick: () => { openState.edit = true; draw(ctx); document.getElementById('sec-edit')?.scrollIntoView({ behavior: 'smooth' }); } }, icon('edit')) : null,
          w ? h('button', { class: 'icon-btn danger', title: t('remove.work'), 'aria-label': t('remove.work'), onclick: () => { if (confirm(t('remove.confirm', { t: title }))) { store.removeWork(ctx.w.uid); toast(t('removed')); draw(ctx); } } }, icon('trash')) : null,
        ),
      ),
    ));
  if (data.backdrop) head.style.setProperty('--bd', `url(${tmdb.img(data.backdrop, 'w1280')})`);

  const main = h('div', { class: 'd-main' });
  const overview = w ? store.displayOverview(w) : store.overviewFor(data);
  main.appendChild(h('section', { class: 'd-overview' },
    data.tagline ? h('p', { class: 'tagline' }, data.tagline) : null,
    h('p', null, overview || h('span', { class: 'muted' }, t('no.overview')))));

  if (isTv) main.appendChild(keepOpen(seriesSection(ctx), 'series'));
  if (w) main.appendChild(personalSection(ctx));
  else main.appendChild(h('p', { class: 'muted hint' }, t('detail.addhint')));
  main.appendChild(keepOpen(section(t('cast'), castList(data), { collapsed: false }), 'cast'));
  main.appendChild(keepOpen(section(t('credits'), creditsBlock(data), { collapsed: true }), 'credits'));
  main.appendChild(keepOpen(section(t('alt.titles'), altTitles(ctx), { collapsed: true }), 'alt'));
  if (w) main.appendChild(keepOpen(section(t('edit.data'), editBlock(ctx), { collapsed: true, id: 'sec-edit' }), 'edit'));
  main.appendChild(keepOpen(gallery(ctx), 'gallery'));

  const watch = h('aside', { class: 'd-watch' }, watchSection(ctx));
  const sugg = h('aside', { class: 'd-sugg' });
  suggestions(ctx, sugg);

  root.appendChild(h('div', { class: 'detail' }, head, h('div', { class: 'd-cols' }, watch, main, sugg)));
  if (data.tmdbId) root.appendChild(h('p', { class: 'attrib' }, t('attrib.tmdb')));
  if (ctx.drawn) requestAnimationFrame(() => window.scrollTo(0, y));
  ctx.drawn = true;
}

// ---------- Dónde ver ----------
const MONETIZATION_ALL = ['flatrate', 'free', 'ads', 'rent', 'buy'];
function watchSection(ctx) {
  const box = h('section', { class: 'watch', id: 'sec-watch' });
  if (!ctx.data.tmdbId) { box.appendChild(h('p', { class: 'muted' }, t('watch.manual'))); return box; }
  let country = ctx.watchCountry || settings.country;
  const body = h('div', { class: 'watch-b' });
  const load = async (fresh = false) => {
    clear(body).appendChild(spinner());
    try {
      const a = await availability(ctx.data.mediaType, ctx.data.tmdbId, country, { fresh });
      clear(body);
      const title = ctx.w ? store.displayOriginal(ctx.w) || store.displayTitle(ctx.w) : ctx.data.originalTitle;
      const localTitle = ctx.w ? store.displayTitle(ctx.w) : store.titleFor(ctx.data);
      // Alquiler y compra suelen ser las mismas tiendas: se muestran juntas, sin repetir.
      const rb = [];
      for (const p of [...a.groups.rent, ...a.groups.buy]) if (!rb.some(x => x.name === p.name)) rb.push(p);
      a.groups.rentbuy = rb;
      const groups = [['flatrate', 'watch.flatrate'], ['free', 'watch.free'], ['ads', 'watch.ads'], ['rentbuy', 'watch.rentbuy']];
      if (a.empty) body.appendChild(h('p', { class: 'watch-none' }, t('watch.none', { c: country })));
      for (const [k, label] of groups) {
        const list = a.groups[k];
        if (!list.length) continue;
        body.appendChild(h('div', { class: 'wgroup' }, h('div', { class: 'wg-t' }, t(label)),
          list.map(p => {
            const sUrl = searchUrlFor(p.name, settings.titleLang === 'original' ? title : localTitle);
            return h('div', { class: 'prov' },
              p.logo ? h('img', { src: tmdb.img(p.logo, 'w92'), alt: '', class: 'prov-logo' }) : h('span', { class: 'prov-logo ph' }, p.name.slice(0, 2)),
              h('span', { class: 'prov-n' }, p.name, p.price ? h('small', null, ' ' + p.price) : null),
              p.link ? h('a', { class: 'btn small primary', href: p.link, target: '_blank', rel: 'noopener', title: t('watch.direct.t') }, icon('play'), t('watch.open'))
                : sUrl ? h('a', { class: 'btn small', href: sUrl, target: '_blank', rel: 'noopener', title: t('watch.search.t') }, icon('search'), t('watch.searchin'))
                  : h('span', { class: 'muted small', title: t('watch.nolink.t') }, t('watch.nolink')));
          })));
      }
      // Mis plataformas: búsqueda siempre a mano, aunque JustWatch no informe la obra en ellas.
      const listed = MONETIZATION_ALL.flatMap(k => a.groups[k]).map(p => p.name);
      const mine = PLATFORMS.filter(p => (settings.myPlatforms || []).includes(p.id) && !listed.some(n => p.re.test(n)));
      const q = encodeURIComponent(settings.titleLang === 'original' ? title : localTitle);
      body.appendChild((settings.myPlatforms || []).length
        ? (mine.length ? h('div', { class: 'wgroup also' }, h('div', { class: 'wg-t' }, t('watch.also')),
            h('div', { class: 'also-b' }, mine.map(p => h('a', { class: 'btn small', href: p.url(q), target: '_blank', rel: 'noopener', title: t('watch.also.h') }, icon('search'), p.name)))) : h('span'))
        : h('div', { class: 'muted small also-hint' }, t('watch.also.none'), ' ', h('a', { href: '#/ajustes' }, t('watch.also.set'))));
      body.appendChild(h('div', { class: 'watch-foot' },
        a.justwatchLink ? h('a', { href: a.justwatchLink, target: '_blank', rel: 'noopener' }, t('watch.alloptions')) : null,
        h('div', { class: 'muted small' }, t('watch.source'), ' · ', t('watch.checked', { d: fmtDateTime(a.fetchedAt, settings.uiLang) }), ' · ',
          h('button', { class: 'link', onclick: () => load(true) }, t('watch.refresh'))),
        h('details', { class: 'watch-info muted small' }, h('summary', null, 'ⓘ ', t('watch.info')),
          h('p', null, t('watch.also.h')),
          h('p', null, a.deep ? t('watch.deep.on') : t('watch.deep.off')),
          h('p', null, t('watch.disclaimer', { c: country }))),
      ));
    } catch (e) { clear(body).appendChild(errorBox(e, () => load())); }
  };
  box.appendChild(h('div', { class: 'watch-h' }, h('h2', null, t('watch.where')), countrySelect(country, c => { country = c; ctx.watchCountry = c; load(); })));
  box.appendChild(body);
  load();
  return box;
}

// ---------- Información personal ----------
function personalSection(ctx) {
  const w = ctx.w;
  const wrap = h('section', { class: 'personal' });
  wrap.appendChild(h('h2', { class: 'ps-t' }, t('personal')));

  // Visionados (una sola ficha, varias fechas).
  const viewsBox = h('div', { class: 'views' });
  const drawViews = () => {
    clear(viewsBox);
    const cur = ctx.w;
    (cur.views || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach(v => {
      viewsBox.appendChild(h('div', { class: 'view-row' },
        h('input', { type: 'date', class: 'inp date', value: v.date || '', 'aria-label': t('views.date'), onchange: e => { store.update(cur.uid, x => { x.views.find(q => q.id === v.id).date = e.target.value; }); } }),
        h('input', { type: 'text', class: 'inp grow', value: v.note || '', placeholder: t('views.note'), 'aria-label': t('views.note'), oninput: debounce(e => { store.update(cur.uid, x => { x.views.find(q => q.id === v.id).note = e.target.value; }); }, 500) }),
        h('button', { class: 'icon-btn', 'aria-label': t('remove'), onclick: () => { store.update(cur.uid, x => { x.views = x.views.filter(q => q.id !== v.id); }); drawViews(); } }, icon('close'))));
    });
    viewsBox.appendChild(h('button', { class: 'btn small', onclick: () => {
      store.update(cur.uid, x => { x.views = [...(x.views || []), { id: mkid(), date: today(), note: '' }]; if (!x.status || x.status === 'want') x.status = 'seen'; x.rewatch = false; });
      drawViews();
    } }, icon('plus'), t('views.add')));
  };
  drawViews();
  wrap.appendChild(h('div', { class: 'pfield' }, h('div', { class: 'pf-l' }, t('views')), viewsBox));

  // Anotaciones libres, sin límite.
  const saved = h('span', { class: 'saved muted small' });
  const ta = h('textarea', { class: 'notes', rows: 6, placeholder: t('notes.ph'), 'aria-label': t('notes') }, w.notes || '');
  const save = debounce(() => { store.update(ctx.w.uid, x => { x.notes = ta.value; }); saved.textContent = t('saved'); setTimeout(() => saved.textContent = '', 1500); }, 600);
  ta.addEventListener('input', () => { autosize(ta); save(); });
  requestAnimationFrame(() => autosize(ta));
  wrap.appendChild(h('div', { class: 'pfield' }, h('div', { class: 'pf-l' }, t('notes'), saved), ta));

  wrap.appendChild(h('div', { class: 'pfield' }, h('div', { class: 'pf-l' }, t('tags'), h('small', { class: 'muted' }, t('tags.hint'))),
    tokenEditor(w.tags || [], () => [...store.tagCounts().keys()], v => store.update(ctx.w.uid, x => { x.tags = v; }), { placeholder: t('tags.ph'), cls: 'tags', label: tagLabel, aliases: tagAliases, onOpen: openTag })));
  wrap.appendChild(h('div', { class: 'pfield' }, h('div', { class: 'pf-l' }, t('genres')),
    tokenEditor(w.genres || [], () => [...new Set([...store.genreCounts().keys(), ...unifyGenres(ctx.data.genres.map(g => g.name))])], v => store.update(ctx.w.uid, x => { x.genres = unifyGenres(v); }), { placeholder: t('genres.ph'), cls: 'genres', label: genreLabel, aliases: genreAliases })));

  wrap.appendChild(relationsBlock(ctx));
  return wrap;
}

function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.max(120, ta.scrollHeight + 2) + 'px'; }

// ---------- Relaciones ----------
export function relLabel(rel, dir) {
  if (rel.type === 'custom') return rel.label || t('rel.custom.fwd');
  return t(`rel.${rel.type}.${dir}`);
}

function relationsBlock(ctx) {
  const w = ctx.w;
  const box = h('div', { class: 'pfield rels' });
  const items = store.relationsOf(w.uid);
  const groups = new Map();
  for (const it of items) {
    const label = relLabel(it.rel, it.dir);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(it);
  }
  box.appendChild(h('div', { class: 'pf-l' }, t('relations'),
    h('span', { class: 'pf-tools' },
      items.length ? h('button', { class: 'icon-btn small', title: t('print.related'), 'aria-label': t('print.related'), onclick: () => openPrint({ works: store.relatedCluster(w.uid), kind: 'cards' }) }, icon('print')) : null,
      h('button', { class: 'btn small', onclick: () => relationModal(ctx) }, icon('plus'), t('rel.add')))));
  if (!items.length) box.appendChild(h('p', { class: 'muted small' }, t('rel.none')));
  for (const [label, list] of groups) {
    box.appendChild(h('div', { class: 'relgroup' }, h('div', { class: 'rg-t' }, label),
      list.map(({ rel, other }) => h('div', { class: 'relitem' },
        h('a', { class: 'ri-link', href: other.tmdbId ? `#/t/${other.mediaType}/${other.tmdbId}` : `#/w/${encodeURIComponent(other.uid)}` },
          poster(store.displayPoster(other), 'w92'),
          h('span', null, h('b', null, store.displayTitle(other)), h('small', null, [store.displayYear(other), other.code].filter(Boolean).join(' · ')), rel.note ? h('small', { class: 'ri-note' }, rel.note) : null)),
        h('button', { class: 'icon-btn small', 'aria-label': t('remove'), onclick: () => { store.removeRelation(rel.uid); draw(ctx); } }, icon('close'))))));
  }
  return box;
}

function relationModal(ctx, preset = null) {
  const w = ensure(ctx);
  let target = preset;
  let type = 'sequel';
  const content = h('div', { class: 'relmodal' });
  const typeSel = h('select', { class: 'sel', onchange: e => { type = e.target.value; labelInp.hidden = type !== 'custom'; } },
    store.REL_TYPES.map(k => h('option', { value: k }, t('rel.' + k + '.pick'))));
  const labelInp = h('input', { type: 'text', class: 'inp', placeholder: t('rel.custom.ph'), hidden: true });
  const noteInp = h('input', { type: 'text', class: 'inp', placeholder: t('rel.note.ph') });
  const q = h('input', { type: 'search', class: 'inp wide', placeholder: t('rel.search.ph') });
  const res = h('div', { class: 'relres' });
  const chosen = h('div', { class: 'relchosen' });
  const showChosen = () => {
    clear(chosen);
    if (!target) return;
    chosen.appendChild(h('div', { class: 'relitem sel' }, poster(target.poster, 'w92'), h('span', null, h('b', null, target.title), h('small', null, [target.year, target.code].filter(Boolean).join(' · ')))));
  };
  const search = debounce(async () => {
    const s = norm(q.value);
    clear(res);
    if (!s) return;
    const local = store.listWorks().filter(x => x.uid !== w.uid && store.searchText(x).includes(s)).slice(0, 8)
      .map(x => ({ uid: x.uid, title: store.displayTitle(x), year: store.displayYear(x), poster: store.displayPoster(x), code: x.code }));
    for (const it of local) res.appendChild(pick(it));
    if (tmdb.hasKey()) {
      try {
        const r = await tmdb.search(q.value, { type: 'all' });
        for (const b of r.works.slice(0, 10)) {
          const u = store.workUid(b.mediaType, b.tmdbId);
          if (u === w.uid || local.some(l => l.uid === u)) continue;
          const inCol = store.getWork(u);
          res.appendChild(pick({ uid: u, basic: b, title: inCol ? store.displayTitle(inCol) : b.title, year: b.year, poster: b.poster, code: inCol?.code, external: !inCol }));
        }
      } catch { /* solo resultados locales */ }
    }
  }, 300);
  const pick = it => h('button', { class: 'relitem pick', onclick: () => { target = it; showChosen(); clear(res); q.value = ''; } },
    poster(it.poster, 'w92'), h('span', null, h('b', null, it.title), h('small', null, [it.year, it.code, it.external ? t('rel.willadd') : null].filter(Boolean).join(' · '))));
  q.addEventListener('input', search);
  const m = modal(content);
  content.append(
    h('h2', null, t('rel.add')),
    h('label', { class: 'fl' }, t('rel.target')), q, res, chosen,
    h('label', { class: 'fl' }, t('rel.is', { t: store.displayTitle(w) })), typeSel, labelInp, noteInp,
    h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: async () => {
      if (!target) { toast(t('rel.pickfirst'), 'bad'); return; }
      let tu = target.uid;
      if (!store.getWork(tu)) {
        try { const d = await tmdb.details(target.basic.mediaType, target.basic.tmdbId); tu = store.addWork(d, null).uid; }
        catch (e) { toast(e.message, 'bad'); return; }
      }
      store.addRelation(w.uid, tu, type, labelInp.value.trim(), noteInp.value.trim());
      m.close(); draw(ctx);
    } }, t('save'))));
  showChosen();
  setTimeout(() => (target ? typeSel : q).focus(), 50);
}

async function suggestions(ctx, box) {
  const d = ctx.data;
  if (!d.tmdbId || !tmdb.hasKey()) return;
  try {
    if (d.collection) {
      const parts = (await tmdb.collectionParts(d.collection.id)).filter(p => p.tmdbId !== d.tmdbId);
      if (parts.length) box.appendChild(section(t('sugg.saga', { n: d.collection.name }), suggList(ctx, parts, true), { collapsed: false }));
    }
    const { results } = await tmdb.similar(d.mediaType, d.tmdbId);
    if (results.length) box.appendChild(keepOpen(section(t('sim.title'), h('div', null, suggList(ctx, results.slice(0, 8), false),
      h('a', { class: 'btn small sim-all', href: `#/similar/${d.mediaType}/${d.tmdbId}` }, t('sim.all'))), { collapsed: false }), 'rec'));
  } catch { /* sin sugerencias */ }
}

function suggList(ctx, list, saga) {
  return h('div', { class: 'sugg' }, list.map(b => {
    const inCol = store.findWork(b.mediaType, b.tmdbId);
    const related = inCol && ctx.w && store.relationsOf(ctx.w.uid).some(r => r.other?.uid === inCol.uid);
    return h('div', { class: 'relitem' },
      h('a', { class: 'ri-link', href: `#/t/${b.mediaType}/${b.tmdbId}` }, poster(b.poster, 'w92'),
        h('span', null, h('b', null, inCol ? store.displayTitle(inCol) : b.title), h('small', null, [b.year, inCol?.code].filter(Boolean).join(' · ')))),
      related ? h('span', { class: 'muted small' }, icon('check')) :
        h('button', { class: 'btn small', title: t('rel.add'), onclick: () => relationModal(ctx, { uid: store.workUid(b.mediaType, b.tmdbId), basic: b, title: b.title, year: b.year, poster: b.poster, code: inCol?.code }) }, t('rel.relate')));
  }));
}

// ---------- Series: temporadas y episodios ----------
function seriesSection(ctx) {
  const d = ctx.data;
  const w = ctx.w;
  const body = h('div', { class: 'series' });
  const pr = w ? store.progress(w) : null;
  body.appendChild(h('div', { class: 'progress' },
    pr ? h('div', null,
      h('div', { class: 'bar' }, h('span', { style: { width: (pr.aired ? Math.round(100 * pr.seen / pr.aired) : 0) + '%' } })),
      h('div', { class: 'small' }, t('ep.progress', { s: pr.seen, a: pr.aired, r: Math.max(0, pr.aired - pr.seen) }),
        pr.next ? h('b', null, ' · ' + t('ep.next', { s: pr.next.s, e: pr.next.e })) : null,
        pr.caughtUp && !pr.ended ? h('b', null, ' · ' + t('ep.caughtup')) : null,
        pr.finished ? h('b', null, ' · ' + t('ep.finished')) : null)) : h('div', { class: 'muted small' }, t('ep.hint')),
    h('div', { class: 'muted small' }, [t('tvstatus.' + d.tvStatus, {}, d.tvStatus), d.nextAir ? t('ep.nextair', { s: d.nextAir.s, e: d.nextAir.e, d: fmtDate(d.nextAir.date, settings.uiLang) }) : null].filter(Boolean).join(' · '))));

  for (const s of d.seasons || []) body.appendChild(seasonBlock(ctx, s));
  return section(t('seasons'), body, { collapsed: false, cls: 'sec-series' });
}

function seasonBlock(ctx, s) {
  const d = ctx.data;
  const w = ctx.w;
  const st = w ? store.seasonState(w, s.n) : { seen: [], rating: null, notes: '' };
  const aired = store.airedCount(d, s.n);
  const det = h('details', { class: 'season' });
  keepOpen(det, 'season' + s.n);
  det.appendChild(h('summary', null,
    h('span', { class: 'se-n' }, s.name || t('season.n', { n: s.n })),
    h('span', { class: 'se-c small muted' }, `${(st.seen || []).length}/${aired || s.episodes}`, aired < s.episodes ? ` (${s.episodes})` : ''),
    st.rating ? ratingBadge(st.rating) : null,
    (st.seen || []).length >= aired && aired > 0 ? h('span', { class: 'se-done' }, icon('check')) : null,
    icon('chevron')));
  const body = h('div', { class: 'se-b' });
  det.appendChild(body);
  let loaded = false;
  const load = async () => {
    if (loaded) return; loaded = true;
    body.appendChild(spinner());
    let eps = [];
    try { eps = d.tmdbId ? await tmdb.season(d.tmdbId, s.n) : []; } catch { /* sin conexión: numeración simple */ }
    if (!eps.length) eps = Array.from({ length: s.episodes || 0 }, (_, i) => ({ n: i + 1, name: '' }));
    clear(body);
    const todayIso = new Date().toISOString().slice(0, 10);
    body.appendChild(h('div', { class: 'se-tools' },
      h('button', { class: 'btn small', onclick: () => { const x = ensure(ctx, 'watching'); store.updateSeason(x.uid, s.n, ss => { ss.seen = eps.filter(e => !e.airDate || e.airDate <= todayIso).map(e => e.n); }); draw(ctx); } }, icon('check'), t('season.markall')),
      (st.seen || []).length ? h('button', { class: 'btn small ghost', onclick: () => { store.updateSeason(ctx.w.uid, s.n, ss => { ss.seen = []; }); draw(ctx); } }, t('season.unmark')) : null,
      h('div', { class: 'rating-row' }, h('span', { class: 'lbl' }, t('season.rating')),
        ratingControl(st.rating, r => { const x = ensure(ctx, 'watching'); store.updateSeason(x.uid, s.n, ss => { ss.rating = r; }); draw(ctx); }, { small: true }))));
    const list = h('ol', { class: 'eps' });
    for (const e of eps) {
      const isSeen = (st.seen || []).includes(e.n);
      const future = e.airDate && e.airDate > todayIso;
      const epNote = st.epNotes?.[e.n] || '';
      const noteBox = h('textarea', { class: 'ep-note', rows: 2, hidden: !epNote, placeholder: t('ep.note.ph') }, epNote);
      noteBox.addEventListener('input', debounce(() => { const x = ensure(ctx, 'watching'); store.updateSeason(x.uid, s.n, ss => { ss.epNotes = ss.epNotes || {}; if (noteBox.value) ss.epNotes[e.n] = noteBox.value; else delete ss.epNotes[e.n]; }); }, 600));
      list.appendChild(h('li', { class: 'ep' + (isSeen ? ' seen' : '') + (future ? ' future' : '') },
        h('label', { class: 'ep-l' },
          h('input', { type: 'checkbox', checked: isSeen, disabled: future && !isSeen, onchange: ev => {
            const x = ensure(ctx, 'watching');
            store.updateSeason(x.uid, s.n, ss => { ss.seen = ev.target.checked ? [...new Set([...(ss.seen || []), e.n])].sort((a, b) => a - b) : (ss.seen || []).filter(n => n !== e.n); });
            draw(ctx);
          } }),
          h('span', { class: 'ep-n' }, `${s.n}×${String(e.n).padStart(2, '0')}`),
          h('span', { class: 'ep-t' }, e.name || ''),
          e.airDate ? h('span', { class: 'ep-d muted small' }, fmtDate(e.airDate, settings.uiLang)) : null),
        h('button', { class: 'icon-btn small' + (epNote ? ' on' : ''), title: t('ep.note'), 'aria-label': t('ep.note'), onclick: () => { noteBox.hidden = !noteBox.hidden; if (!noteBox.hidden) noteBox.focus(); } }, icon('edit')),
        noteBox));
    }
    body.appendChild(list);
    const sn = h('textarea', { class: 'notes small', rows: 3, placeholder: t('season.notes.ph') }, st.notes || '');
    sn.addEventListener('input', debounce(() => { const x = ensure(ctx, 'watching'); store.updateSeason(x.uid, s.n, ss => { ss.notes = sn.value; }); }, 600));
    body.appendChild(h('div', { class: 'pfield' }, h('div', { class: 'pf-l' }, t('season.notes')), sn));
  };
  det.addEventListener('toggle', () => { if (det.open) load(); });
  if (det.open) load();
  return det;
}

// ---------- Reparto, créditos, títulos ----------
function castList(d) {
  if (!d.cast?.length) return h('p', { class: 'muted small' }, '—');
  return h('div', { class: 'cast' }, d.cast.map(c => h('a', { class: 'castm', href: c.id ? `#/p/${c.id}` : null },
    c.profile ? h('img', { src: tmdb.img(c.profile, 'w92'), alt: '', loading: 'lazy' }) : h('span', { class: 'pc-ph' }),
    h('span', null, h('b', null, c.name), h('small', null, c.character)))));
}

function creditsBlock(d) {
  const rows = [[t('cr.writers'), d.writers], [t('cr.photo'), d.photo], [t('cr.music'), d.music], [t('cr.keywords'), d.keywords]];
  return h('dl', { class: 'credits' }, rows.filter(([, v]) => v?.length).map(([k, v]) => [h('dt', null, k), h('dd', null, [...new Set(v)].join(', '))]));
}

function altTitles(ctx) {
  const d = ctx.data;
  const rows = [];
  const seen = new Set();
  for (const [k, v] of Object.entries(d.translations || {})) if (v.title && !seen.has(v.title)) { seen.add(v.title); rows.push([v.title, k]); }
  for (const a of d.alt || []) if (!seen.has(a.title)) { seen.add(a.title); rows.push([a.title, a.country + (a.type ? ' · ' + a.type : '')]); }
  if (!rows.length) return h('p', { class: 'muted small' }, '—');
  return h('ul', { class: 'alts' }, rows.map(([title, where]) => h('li', null,
    h('span', null, title), h('small', { class: 'muted' }, ' ' + where),
    ctx.w ? h('button', { class: 'link small', onclick: () => { store.update(ctx.w.uid, x => { x.edits = { ...x.edits, title }; }); draw(ctx); } }, t('alt.use')) : null)));
}

function editBlock(ctx) {
  const w = ctx.w;
  const d = ctx.data;
  const wrap = h('div', { class: 'editb' });
  const field = (key, label, current, original, { area = false, type = 'text' } = {}) => {
    const has = w.edits && key in w.edits;
    const el = area ? h('textarea', { class: 'inp', rows: 5 }, current ?? '') : h('input', { type, class: 'inp wide', value: current ?? '' });
    el.addEventListener('change', () => { store.update(w.uid, x => { x.edits = { ...x.edits, [key]: type === 'number' ? Number(el.value) || '' : el.value }; }); draw(ctx); });
    return h('div', { class: 'ef' }, h('label', { class: 'fl' }, label, has ? h('button', { class: 'link small', onclick: () => { store.update(w.uid, x => { const e = { ...x.edits }; delete e[key]; x.edits = e; }); draw(ctx); } }, ' ' + t('edit.reset')) : null), el,
      has && original ? h('small', { class: 'muted' }, t('edit.orig') + ': ' + String(original).slice(0, 140)) : null);
  };
  wrap.append(
    field('title', t('edit.title'), store.displayTitle(w), store.titleFor(d)),
    field('originalTitle', t('edit.otitle'), store.displayOriginal(w), d.originalTitle),
    field('year', t('edit.year'), store.displayYear(w), d.year, { type: 'number' }),
    field('directors', ctx.data.mediaType === 'tv' ? t('creators') : t('edit.directors'), store.displayDirectors(w), d.directors.join(', ')),
    field('countries', t('edit.countries'), store.displayCountries(w), d.countries.join(', ')),
    field('runtime', t('edit.runtime'), store.displayRuntime(w), d.runtime, { type: 'number' }),
    field('overview', t('edit.overview'), store.displayOverview(w), store.overviewFor(d), { area: true }),
  );
  // Póster: alternativos de TMDB o una URL propia.
  const posters = [...new Set([d.poster, ...(d.images?.posters || []), ...(w.images || [])].filter(Boolean))];
  const cur = store.displayPoster(w);
  const url = h('input', { type: 'url', class: 'inp wide', placeholder: t('edit.posterurl') });
  wrap.appendChild(h('div', { class: 'ef' }, h('label', { class: 'fl' }, t('edit.poster')),
    h('div', { class: 'posterpick' }, posters.slice(0, 24).map(p => h('button', { class: 'pp' + (p === cur ? ' on' : ''), onclick: () => { store.update(w.uid, x => { x.edits = { ...x.edits, poster: p }; }); draw(ctx); } }, h('img', { src: tmdb.img(p, 'w154'), alt: '', loading: 'lazy' })))),
    h('div', { class: 'row' }, url, h('button', { class: 'btn small', onclick: () => { if (!url.value) return; store.update(w.uid, x => { x.edits = { ...x.edits, poster: url.value }; x.images = [...new Set([...(x.images || []), url.value])]; }); draw(ctx); } }, t('use')))));
  if (w.tmdbId) wrap.appendChild(h('div', { class: 'row' }, h('button', { class: 'btn small ghost', onclick: async () => {
    try { const nd = await tmdb.details(w.mediaType, w.tmdbId, { fresh: true }); store.refreshData(w.uid, nd); ctx.data = nd; toast(t('edit.refreshed')); draw(ctx); } catch (e) { toast(e.message, 'bad'); }
  } }, icon('sync'), t('edit.refresh'))));
  return wrap;
}

// ---------- Galería: contraída para evitar spoilers ----------
function gallery(ctx) {
  const d = ctx.data;
  const w = ctx.w;
  const body = h('div', { class: 'gal' });
  const det = section(t('gallery'), body, { collapsed: true, extra: h('small', { class: 'muted' }, ' ' + t('gallery.spoiler')) });
  let loaded = false;
  det.addEventListener('toggle', () => {
    if (!det.open || loaded) return; loaded = true;
    const groups = [[t('gallery.mine'), (w?.images || []).map(u => ({ src: u, full: u }))],
      [t('gallery.stills'), (d.images?.backdrops || []).map(p => ({ src: tmdb.img(p, 'w500'), full: tmdb.img(p, 'original') }))],
      [t('gallery.posters'), (d.images?.posters || []).map(p => ({ src: tmdb.img(p, 'w185'), full: tmdb.img(p, 'original') }))]];
    for (const [label, imgs] of groups) {
      if (!imgs.length) continue;
      body.appendChild(h('div', { class: 'gal-t' }, label));
      body.appendChild(h('div', { class: 'gal-grid' }, imgs.map(i => h('button', { class: 'gal-i', onclick: () => modal(h('img', { src: i.full, class: 'gal-full', alt: '' }), { wide: true }) }, h('img', { src: i.src, alt: '', loading: 'lazy' })))));
    }
    if (w) {
      const url = h('input', { type: 'url', class: 'inp wide', placeholder: t('gallery.addurl') });
      body.appendChild(h('div', { class: 'row' }, url, h('button', { class: 'btn small', onclick: () => { if (!url.value) return; store.update(w.uid, x => { x.images = [...new Set([...(x.images || []), url.value])]; }); openState.gallery = true; draw(ctx); } }, icon('plus'), t('add'))));
    }
  });
  return det;
}
