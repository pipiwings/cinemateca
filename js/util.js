// Utilidades generales: construcción de DOM, formato, eventos.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

export function debounce(fn, ms) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

export function uid(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(iso, lang) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!m) return String(y);
  const date = new Date(y, m - 1, d || 1);
  return date.toLocaleDateString(lang === 'en' ? 'en-US' : 'es-AR', { year: 'numeric', month: 'short', day: d ? 'numeric' : undefined });
}

export function fmtDateTime(ts, lang) {
  return new Date(ts).toLocaleString(lang === 'en' ? 'en-US' : 'es-AR', { dateStyle: 'medium', timeStyle: 'short' });
}

export function norm(s) {
  return (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export class Emitter {
  constructor() { this.l = new Map(); }
  on(ev, fn) { if (!this.l.has(ev)) this.l.set(ev, new Set()); this.l.get(ev).add(fn); return () => this.l.get(ev).delete(fn); }
  emit(ev, data) { (this.l.get(ev) || []).forEach(fn => fn(data)); }
}

let toastTimer;
export function toast(msg, kind = '') {
  let el = document.getElementById('toast');
  if (!el) { el = h('div', { id: 'toast' }); document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 2600);
}

export function icon(name) {
  const paths = {
    search: 'M10.5 3a7.5 7.5 0 015.9 12.1l4.3 4.3-1.4 1.4-4.3-4.3A7.5 7.5 0 1110.5 3zm0 2a5.5 5.5 0 100 11 5.5 5.5 0 000-11z',
    shelf: 'M4 4h3v16H4zM9 4h3v16H9zM14.2 4.6l2.9-.8 4.1 15.5-2.9.8z',
    gear: 'M12 8.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7zm8.2 4.6l1.8 1.4-2 3.4-2.2-.8a7.6 7.6 0 01-1.9 1.1L15.6 21h-4l-.3-2.3a7.6 7.6 0 01-1.9-1.1l-2.2.8-2-3.4 1.8-1.4a7.6 7.6 0 010-2.2L5.2 9.9l2-3.4 2.2.8a7.6 7.6 0 011.9-1.1L11.6 4h4l.3 2.3a7.6 7.6 0 011.9 1.1l2.2-.8 2 3.4-1.8 1.4a7.6 7.6 0 010 2.2z',
    print: 'M7 3h10v4H7zM5 8h14a2 2 0 012 2v6h-4v4H7v-4H3v-6a2 2 0 012-2zm4 7v3h6v-3z',
    plus: 'M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z',
    close: 'M6.4 5l5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6 10.6 12 5 6.4z',
    back: 'M14.7 5.3l1.4 1.4L10.8 12l5.3 5.3-1.4 1.4L8 12z',
    chevron: 'M8.6 9.3L12 12.7l3.4-3.4 1.4 1.4L12 15.5l-4.8-4.8z',
    check: 'M9.5 16.2L5.3 12l-1.4 1.4 5.6 5.6L20.1 8.4 18.7 7z',
    play: 'M8 5v14l11-7z',
    link: 'M10.6 13.4a4 4 0 010-5.7l3-3a4 4 0 015.7 5.7l-1.5 1.5-1.4-1.4 1.5-1.5a2 2 0 00-2.9-2.9l-3 3a2 2 0 000 2.9zm2.8-2.8a4 4 0 010 5.7l-3 3a4 4 0 01-5.7-5.7l1.5-1.5 1.4 1.4-1.5 1.5a2 2 0 002.9 2.9l3-3a2 2 0 000-2.9z',
    edit: 'M4 17.2V20h2.8l8.3-8.3-2.8-2.8zm14.7-7.6a1 1 0 000-1.4l-2.9-2.9a1 1 0 00-1.4 0l-1.6 1.6 4.3 4.3z',
    trash: 'M8 4V3h8v1h4v2H4V4zm-2 3h12l-1 14H7z',
    filter: 'M3 5h18l-7 8v6l-4 2v-8z',
    select: 'M5 3h14a2 2 0 012 2v14a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2zm4.5 13.2L18 7.7l-1.4-1.4-7.1 7.1-3.1-3.1L5 11.7z',
    image: 'M4 5h16v14H4zm2 2v8l3.5-3.5L12 14l3-3 3 3V7z',
    remote: 'M8 2h8a2 2 0 012 2v16a2 2 0 01-2 2H8a2 2 0 01-2-2V4a2 2 0 012-2zm4 3a2 2 0 100 4 2 2 0 000-4z',
    similar: 'M8 4a6 6 0 110 12A6 6 0 018 4zm0 2a4 4 0 100 8 4 4 0 000-8zm8 2a6 6 0 110 12 6 6 0 010-12zm0 2a4 4 0 100 8 4 4 0 000-8z',
    list: 'M4 6h2v2H4zm4 0h12v2H8zM4 11h2v2H4zm4 0h12v2H8zM4 16h2v2H4zm4 0h12v2H8z',
    sync: 'M12 4a8 8 0 017.7 6h-2.1A6 6 0 006.3 8.6L9 11H3V5l1.9 1.9A8 8 0 0112 4zm-7.7 10h2.1a6 6 0 0011.3 1.4L15 13h6v6l-1.9-1.9A8 8 0 014.3 14z',
  };
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', paths[name] || '');
  svg.appendChild(p);
  return svg;
}

export function modal(content, { onClose, wide } = {}) {
  const back = h('div', { class: 'modal-back' });
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog' });
  const close = () => { back.remove(); document.removeEventListener('keydown', esc); onClose && onClose(); };
  const esc = e => { if (e.key === 'Escape') close(); };
  box.appendChild(h('button', { class: 'icon-btn modal-x', 'aria-label': 'Cerrar', onclick: close }, icon('close')));
  box.appendChild(content);
  back.appendChild(box);
  back.addEventListener('click', e => { if (e.target === back) close(); });
  document.addEventListener('keydown', esc);
  document.body.appendChild(back);
  return { close, box };
}

export function download(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const a = h('a', { href: URL.createObjectURL(blob), download: filename });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
