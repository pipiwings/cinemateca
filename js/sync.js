// Sincronización entre dispositivos mediante Supabase (proyecto propio, gratuito).
// Cada registro (obra, relación, ajustes) es una fila; gana la modificación más reciente.
import * as store from './store.js';
import { settings, setSetting, syncableSettings } from './settings.js';
import { Emitter, debounce } from './util.js';

const SKEY = 'cinemateca.sync';
export const syncEvents = new Emitter();
let session = load();
let busy = false;
let lastError = '';

function load() { try { return JSON.parse(localStorage.getItem(SKEY)) || null; } catch { return null; } }
function save() { localStorage.setItem(SKEY, JSON.stringify(session)); }

export function configured() { return !!(settings.supabaseUrl && settings.supabaseAnon); }
export function signedIn() { return !!session?.access_token; }
export function state() { return { configured: configured(), signedIn: signedIn(), email: session?.email, lastSync: session?.lastSync || 0, busy, error: lastError }; }

const base = () => settings.supabaseUrl.replace(/\/+$/, '');
function headers(auth = true) {
  const hd = { apikey: settings.supabaseAnon, 'Content-Type': 'application/json' };
  if (auth && session?.access_token) hd.Authorization = 'Bearer ' + session.access_token;
  return hd;
}

// Una fila para la tabla. Se quitan caracteres nulos (\u0000), que Postgres no acepta en jsonb.
function row(uid, data, updatedAt, deleted) {
  const clean = JSON.parse(JSON.stringify(data, (k, v) => typeof v === 'string' ? v.replace(/\u0000/g, '') : v));
  return { user_id: session.user_id, uid, data: clean, updated_at: Math.round(Number(updatedAt) || Date.now()), deleted };
}

async function authCall(path, body) {
  const r = await fetch(base() + '/auth/v1/' + path, { method: 'POST', headers: headers(false), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.msg || j.message || ('HTTP ' + r.status));
  return j;
}

function setSession(j, email) {
  session = { ...(session || {}), access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user_id: j.user?.id || session?.user_id, email: email || j.user?.email || session?.email };
  save();
}

export async function signUp(email, password) {
  const j = await authCall('signup', { email, password });
  if (j.access_token) { setSession(j, email); return 'in'; }
  return 'confirm';   // hay que confirmar el correo
}
export async function signIn(email, password) {
  const j = await authCall('token?grant_type=password', { email, password });
  setSession(j, email);
  await syncNow();
}
export function signOut() { session = null; localStorage.removeItem(SKEY); syncEvents.emit('state'); }

async function refresh() {
  if (!session?.refresh_token) throw new Error('AUTH');
  const j = await authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
  setSession(j);
}

async function rest(method, path, body, extra = {}) {
  if (session && Date.now() > session.expires_at - 60e3) await refresh();
  let r = await fetch(base() + '/rest/v1/' + path, { method, headers: { ...headers(), ...extra }, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { await refresh(); r = await fetch(base() + '/rest/v1/' + path, { method, headers: { ...headers(), ...extra }, body: body ? JSON.stringify(body) : undefined }); }
  if (!r.ok) { const tx = await r.text(); throw new Error(`HTTP ${r.status} ${tx.slice(0, 200)}`); }
  return r.status === 204 ? null : r.json().catch(() => null);
}

export async function syncNow() {
  if (!configured() || !signedIn() || busy) return;
  busy = true; lastError = ''; syncEvents.emit('state');
  try {
    // 1) Traer cambios del servidor desde la última sincronización.
    const since = session.cursor || '1970-01-01T00:00:00Z';
    let rows = [], offset = 0;
    for (;;) {
      const page = await rest('GET', `cinemateca_items?select=uid,data,updated_at,changed_at&changed_at=gt.${encodeURIComponent(since)}&order=changed_at.asc&limit=1000&offset=${offset}`);
      rows = rows.concat(page || []);
      if (!page || page.length < 1000) break;
      offset += 1000;
    }
    let cursor = since;
    const recs = [];
    for (const r of rows) {
      if (r.changed_at > cursor) cursor = r.changed_at;
      if (r.uid === 'settings') {
        const s = r.data || {};
        if ((s.updatedAt || 0) > (settings.updatedAt || 0)) setSetting({ ...s }, { fromSync: true });
      } else recs.push(r.data);
    }
    if (recs.length) await store.mergeRemote(recs);
    // 2) Subir lo modificado localmente.
    const startedAt = Date.now();
    const dirty = store.dirtyRecords();
    const payload = dirty.map(({ _dirty, ...r }) => row(r.uid, r, r.updatedAt || r.addedAt || startedAt, !!r.deleted));
    const pushSettings = !session.settingsPushed || session.settingsPushed < settings.updatedAt;
    if (pushSettings) payload.push(row('settings', syncableSettings(), settings.updatedAt || startedAt, false));
    // Por partes; si una parte falla se divide, para que un registro con problemas no frene al resto.
    const failed = new Set();
    let failMsg = '';
    const send = async part => {
      try { await rest('POST', 'cinemateca_items?on_conflict=user_id,uid', part, { Prefer: 'resolution=merge-duplicates,return=minimal' }); }
      catch (e) {
        if (part.length === 1) { failed.add(part[0].uid); failMsg = e.message; console.warn('sync: no se pudo subir', part[0].uid, e.message); return; }
        if (/HTTP 40[13]/.test(e.message)) throw e;
        const mid = Math.ceil(part.length / 2);
        await send(part.slice(0, mid)); await send(part.slice(mid));
      }
    };
    for (let i = 0; i < payload.length; i += 100) {
      await send(payload.slice(i, i + 100));
      lastError = `↑ ${Math.min(i + 100, payload.length)} / ${payload.length}`; syncEvents.emit('state');
    }
    lastError = failed.size ? `${failed.size} sin subir: ${failMsg.slice(0, 160)}` : '';
    await store.markClean(dirty.map(r => r.uid).filter(u => !failed.has(u)), startedAt);
    if (pushSettings && !failed.has('settings')) session.settingsPushed = settings.updatedAt;
    session.cursor = cursor;
    session.lastSync = Date.now();
    save();
  } catch (e) {
    lastError = e.message;
    console.warn('sync', e);
  } finally {
    busy = false; syncEvents.emit('state');
  }
}

export const scheduleSync = debounce(() => syncNow(), 2500);

export function startAutoSync() {
  store.events.on('change', rec => { if (!rec || rec._dirty) scheduleSync(); });
  window.addEventListener('focus', () => syncNow());
  window.addEventListener('online', () => syncNow());
  setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, 60e3);
  syncNow();
}
