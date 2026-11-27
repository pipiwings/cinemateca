// Envoltorio mínimo de IndexedDB.
// Stores: items (registros sincronizables: obras, relaciones, ajustes), cache (respuestas de API).

const DB_NAME = 'cinemateca';
const VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('items')) db.createObjectStore('items', { keyPath: 'uid' });
      if (!db.objectStoreNames.contains('cache')) db.createObjectStore('cache', { keyPath: 'key' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(v => { out = v; });
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}

function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export const db = {
  all: store => tx(store, 'readonly', s => reqP(s.getAll())),
  get: (store, key) => tx(store, 'readonly', s => reqP(s.get(key))),
  put: (store, val) => tx(store, 'readwrite', s => { s.put(val); }),
  putMany: (store, vals) => tx(store, 'readwrite', s => { vals.forEach(v => s.put(v)); }),
  del: (store, key) => tx(store, 'readwrite', s => { s.delete(key); }),
  clear: store => tx(store, 'readwrite', s => { s.clear(); }),
};

// Caché con vencimiento para respuestas de API.
export async function cached(key, ttlMs, loader) {
  try {
    const hit = await db.get('cache', key);
    if (hit && Date.now() - hit.t < ttlMs) return { value: hit.v, fetchedAt: hit.t, cached: true };
  } catch { /* sin caché */ }
  const v = await loader();
  const t = Date.now();
  db.put('cache', { key, v, t }).catch(() => {});
  return { value: v, fetchedAt: t, cached: false };
}

export async function cacheDrop(prefix) {
  const all = await db.all('cache');
  await tx('cache', 'readwrite', s => { all.filter(x => x.key.startsWith(prefix)).forEach(x => s.delete(x.key)); });
}
