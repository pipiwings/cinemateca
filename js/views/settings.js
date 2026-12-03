// Ajustes: idiomas y país independientes, claves de datos, impresión, respaldo y sincronización.
import { h, clear, toast, download, fmtDateTime, icon } from '../util.js';
import { tvPref, setTvPref } from '../tvnav.js';
import { t } from '../i18n.js';
import { settings, setSetting, COUNTRIES, TITLE_LANGS } from '../settings.js';
import * as store from '../store.js';
import * as tmdb from '../tmdb.js';
import * as sync from '../sync.js';
import { cacheDrop } from '../db.js';
import { PLATFORMS } from '../watch.js';

export function render(root) {
  clear(root); root.className = 'view view-settings';
  const sel = (key, opts) => h('select', { class: 'sel', onchange: e => { setSetting({ [key]: e.target.value }); } },
    opts.map(([v, l]) => h('option', { value: v, selected: settings[key] === v }, l)));
  const row = (label, hint, control) => h('div', { class: 'set-row' }, h('div', { class: 'set-l' }, h('b', null, label), hint ? h('small', { class: 'muted' }, hint) : null), h('div', { class: 'set-c' }, control));

  root.appendChild(h('h1', { class: 'page-t' }, t('nav.settings')));

  root.appendChild(h('section', { class: 'set-sec' }, h('h2', null, t('settings.lang')),
    row(t('settings.ui'), t('settings.ui.h'), sel('uiLang', [['es', 'Español'], ['en', 'English (US)']])),
    row(t('settings.titles'), t('settings.titles.h'), sel('titleLang', TITLE_LANGS)),
    row(t('settings.overview'), t('settings.overview.h'), sel('overviewLang', [['es-AR', 'Español (Latinoamérica)'], ['es-ES', 'Español (España)'], ['en-US', 'English (US)'], ['original', 'Original']])),
    row(t('settings.country'), t('settings.country.h'), sel('country', COUNTRIES.map(([c, n]) => [c, `${c} · ${n}`]))),
    row(t('settings.topplat'), t('settings.topplat.h'), platformChips('topPlatforms')),
    row(t('settings.myplat'), t('settings.myplat.h'), platformChips('myPlatforms')),
    row(t('settings.tv'), t('settings.tv.h'), h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: tvPref(), onchange: e => setTvPref(e.target.checked) }), ' ', t('settings.tv.on'))),
  ));

  const keyInp = h('input', { type: 'password', class: 'inp wide', value: settings.tmdbKey, autocomplete: 'off', spellcheck: false, 'aria-label': 'TMDB' });
  const keyMsg = h('small', { class: 'muted' });
  const saInp = h('input', { type: 'password', class: 'inp wide', value: settings.saKey, autocomplete: 'off', spellcheck: false, 'aria-label': 'Streaming Availability' });
  root.appendChild(h('section', { class: 'set-sec' }, h('h2', null, t('settings.data')),
    row(t('settings.tmdb'), t('settings.tmdb.h'), h('div', null, keyInp, h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: async () => { setSetting({ tmdbKey: keyInp.value.trim() }); keyMsg.textContent = '…'; try { await tmdb.validateKey(); keyMsg.textContent = t('key.ok'); } catch (e) { keyMsg.textContent = e.message === 'BAD_KEY' ? t('err.badkey') : t('err.network'); } } }, t('save')),
      h('button', { class: 'btn small ghost', onclick: e => { const show = keyInp.type === 'password'; keyInp.type = show ? 'text' : 'password'; e.currentTarget.textContent = t(show ? 'key.hide' : 'key.show'); } }, t('key.show')),
      h('button', { class: 'btn small ghost', onclick: async () => { const v = keyInp.value.trim(); if (!v) return; try { await navigator.clipboard.writeText(v); } catch { keyInp.type = 'text'; keyInp.select(); document.execCommand('copy'); } toast(t('key.copied')); } }, t('key.copy')),
      h('a', { class: 'small', href: 'https://www.themoviedb.org/settings/api', target: '_blank', rel: 'noopener' }, t('key.get'))), keyMsg)),
    row(t('settings.sa'), t('settings.sa.h'), h('div', null, saInp, h('div', { class: 'row' },
      h('button', { class: 'btn small', onclick: async () => { setSetting({ saKey: saInp.value.trim() }); await cacheDrop('sa:'); toast(t('saved')); } }, t('save')),
      h('a', { class: 'small', href: 'https://rapidapi.com/movie-of-the-night-movie-of-the-night-default/api/streaming-availability', target: '_blank', rel: 'noopener' }, t('key.get'))))),
    row(t('settings.cache'), t('settings.cache.h'), h('button', { class: 'btn small ghost', onclick: async () => { await cacheDrop('tmdb:'); await cacheDrop('sa:'); toast(t('done')); } }, t('settings.cache.clear'))),
  ));

  root.appendChild(h('section', { class: 'set-sec' }, h('h2', null, t('settings.print')),
    row(t('settings.printfmt'), t('settings.printfmt.h'), sel('printFormat', [['a5', 'A5 (148 × 210 mm)'], ['a4x2', 'A4 · 2 × A5']])),
    row(t('settings.flip'), t('settings.flip.h'), sel('printFlip', [['short', t('print.flip.short')], ['long', t('print.flip.long')]])),
  ));

  // Respaldo independiente.
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const n = await store.importJSON(await f.text()); toast(t('backup.imported', { n })); } catch (err) { toast(err.message, 'bad'); }
    file.value = '';
  } });
  root.appendChild(h('section', { class: 'set-sec' }, h('h2', null, t('settings.backup')),
    row(t('backup.export'), t('backup.export.h', { n: store.listWorks().length }), h('button', { class: 'btn small', onclick: () => download(`cinemateca-${new Date().toISOString().slice(0, 10)}.json`, store.exportJSON()) }, t('backup.download'))),
    row(t('imp.title'), t('imp.settings.h'), h('a', { class: 'btn small', href: '#/importar' }, t('imp.open'))),
    row(t('backup.import'), t('backup.import.h'), h('div', null, file, h('button', { class: 'btn small', onclick: () => file.click() }, t('backup.choose')))),
  ));

  root.appendChild(syncSection());
  root.appendChild(h('section', { class: 'set-sec' }, h('h2', null, t('settings.about')),
    h('p', { class: 'small muted' }, t('attrib.tmdb')), h('p', { class: 'small muted' }, t('attrib.jw'))));
}

function syncSection() {
  const sec = h('section', { class: 'set-sec', id: 'sync' });
  const draw = () => {
    clear(sec);
    const st = sync.state();
    sec.appendChild(h('h2', null, t('settings.sync')));
    sec.appendChild(h('p', { class: 'small muted' }, t('sync.intro')));
    const url = h('input', { type: 'url', class: 'inp wide', value: settings.supabaseUrl, placeholder: 'https://xxxx.supabase.co' });
    const anon = h('input', { type: 'password', class: 'inp wide', value: settings.supabaseAnon, placeholder: 'anon public key', autocomplete: 'off' });
    sec.appendChild(h('div', { class: 'set-row' }, h('div', { class: 'set-l' }, h('b', null, t('sync.project')), h('small', { class: 'muted' }, t('sync.project.h'))),
      h('div', { class: 'set-c' }, url, anon, h('button', { class: 'btn small', onclick: () => { setSetting({ supabaseUrl: url.value.trim(), supabaseAnon: anon.value.trim() }); draw(); } }, t('save')))));
    if (!st.configured) return;
    if (!st.signedIn) {
      const em = h('input', { type: 'email', class: 'inp wide', placeholder: 'email', autocomplete: 'username' });
      const pw = h('input', { type: 'password', class: 'inp wide', placeholder: t('sync.password'), autocomplete: 'current-password' });
      const msg = h('small', { class: 'muted' });
      const go = fn => async () => { msg.textContent = '…'; try { const r = await fn(em.value.trim(), pw.value); msg.textContent = r === 'confirm' ? t('sync.confirm') : ''; draw(); } catch (e) { msg.textContent = e.message; } };
      sec.appendChild(h('div', { class: 'set-row' }, h('div', { class: 'set-l' }, h('b', null, t('sync.account')), h('small', { class: 'muted' }, t('sync.account.h'))),
        h('div', { class: 'set-c' }, em, pw, h('div', { class: 'row' }, h('button', { class: 'btn small primary', onclick: go(sync.signIn) }, t('sync.signin')), h('button', { class: 'btn small', onclick: go(sync.signUp) }, t('sync.signup'))), msg)));
      return;
    }
    sec.appendChild(h('div', { class: 'set-row' }, h('div', { class: 'set-l' }, h('b', null, st.email), h('small', { class: 'muted' }, st.lastSync ? t('sync.last', { d: fmtDateTime(st.lastSync, settings.uiLang) }) : t('sync.never')), st.error ? h('small', { class: 'bad' }, st.error) : null),
      h('div', { class: 'set-c row' }, h('button', { class: 'btn small primary', disabled: st.busy, onclick: () => sync.syncNow() }, icon('sync'), st.busy ? '…' : t('sync.now')), h('button', { class: 'btn small ghost', onclick: () => { sync.signOut(); draw(); } }, t('sync.signout')))));
  };
  draw();
  sync.syncEvents.on('state', () => { if (sec.isConnected) draw(); });
  return sec;
}

// Elección de plataformas (para «Lo más visto» o para «Buscar también en»): tocar para elegir o quitar.
function platformChips(key) {
  const wrap = h('div', { class: 'chips' });
  const draw = () => {
    clear(wrap);
    const mine = settings[key] || [];
    for (const p of PLATFORMS) {
      const on = mine.includes(p.id);
      wrap.appendChild(h('button', { class: 'chip' + (on ? ' inc' : ''), 'aria-pressed': String(on), onclick: () => {
        setSetting({ [key]: on ? mine.filter(x => x !== p.id) : [...mine, p.id] }); draw();
      } }, on ? '✓ ' : '', p.name));
    }
  };
  draw();
  return wrap;
}
