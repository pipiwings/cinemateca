// Manejo con el control de la tele: las flechas mueven el foco al botón o enlace más cercano en esa
// dirección y OK (Enter) lo activa. Se activa solo en dispositivos sin mouse (teles) o desde Ajustes.
const KEY = 'cinemateca.tv';   // preferencia de este dispositivo (no se sincroniza)
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const DIRS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

export function tvPref() { return localStorage.getItem(KEY) === '1'; }
export function setTvPref(on) { localStorage.setItem(KEY, on ? '1' : '0'); document.body.classList.toggle('tv', on); }
const auto = () => tvPref() || matchMedia('(hover: none)').matches || /Android TV|GoogleTV|AFT\w|BRAVIA|SmartTV|SMART-TV|\bTV\b/i.test(navigator.userAgent);

function visible(el) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none';
}

function candidates() {
  // Con un menú o una ventana abierta, el foco no sale de ahí.
  const scope = document.querySelector('.popmenu') || [...document.querySelectorAll('.modal-back')].pop() || document;
  return [...scope.querySelectorAll(FOCUSABLE)].filter(visible);
}

function focusEl(el) {
  el.focus({ preventScroll: true });
  const r = el.getBoundingClientRect();
  const navH = document.querySelector('.nav')?.getBoundingClientRect().height || 0;
  if (r.top < navH + 8 || r.bottom > innerHeight - 70) el.scrollIntoView({ block: 'center', inline: 'nearest' });
  else el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

// Último lugar con foco (en coordenadas de la página): si la pantalla se redibuja y el foco se pierde,
// se retoma desde ahí en vez de volver arriba de todo.
let last = null;
function refocusNear(list) {
  if (!last) return null;
  let best = null, bd = Infinity;
  for (const el of list) {
    const r = el.getBoundingClientRect();
    const d = Math.abs(r.top + scrollY - last.top) * 2 + Math.abs(r.left + scrollX - last.left);
    if (d < bd) { bd = d; best = el; }
  }
  return bd < 400 ? best : null;
}

function move(dir) {
  const list = candidates();
  let cur = document.activeElement;
  if ((!cur || cur === document.body || !list.includes(cur)) && (cur = refocusNear(list))) focusEl(cur);
  if (!cur || cur === document.body || !list.includes(cur)) {
    // Sin foco: el primer elemento visible en pantalla.
    const first = list.find(el => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }) || list[0];
    if (first) focusEl(first);
    return;
  }
  const a = cur.getBoundingClientRect();
  let best = null, bestScore = Infinity;
  for (const el of list) {
    if (el === cur || cur.contains(el) || el.contains(cur)) continue;
    const b = el.getBoundingClientRect();
    let main, cross;
    if (dir === 'right' || dir === 'left') {
      main = dir === 'right' ? b.left - a.right : a.left - b.right;
      if (dir === 'right' ? b.left + b.width / 2 <= a.left + a.width / 2 + 1 : b.left + b.width / 2 >= a.left + a.width / 2 - 1) continue;
      cross = Math.max(0, Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom));
    } else {
      main = dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
      if (dir === 'down' ? b.top + b.height / 2 <= a.top + a.height / 2 + 1 : b.top + b.height / 2 >= a.top + a.height / 2 - 1) continue;
      cross = Math.max(0, Math.max(a.left, b.left) - Math.min(a.right, b.right));
    }
    const score = Math.max(0, main) + cross * 3 + (cross === 0 ? 0 : 50);
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best) focusEl(best);
  else if (dir === 'up' || dir === 'down') window.scrollBy({ top: (dir === 'down' ? 1 : -1) * innerHeight * 0.6 });
}

export function initTvNav() {
  if (tvPref()) document.body.classList.add('tv');
  document.addEventListener('focusin', e => {
    if (e.target === document.body) return;
    const r = e.target.getBoundingClientRect();
    last = { top: r.top + scrollY, left: r.left + scrollX };
  });
  document.addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented) return;
    const el = document.activeElement;
    // OK sobre una casilla: marcarla (Enter no lo hace por sí solo).
    if (e.key === 'Enter' && el?.matches?.('input[type=checkbox], input[type=radio]')) { el.click(); e.preventDefault(); return; }
    // Si OK redibuja la pantalla y el foco se pierde, vuelve al elemento que quedó en el mismo lugar.
    if (e.key === 'Enter' && document.body.classList.contains('kbd')) setTimeout(() => { if (document.activeElement === document.body) { const n = refocusNear(candidates()); if (n) focusEl(n); } }, 60);
    const dir = DIRS[e.key];
    if (!dir || !auto()) return;
    // Dentro de un texto, izquierda/derecha mueven el cursor hasta llegar al borde.
    if (el?.matches?.('textarea')) return;
    if (el?.matches?.('input:not([type=checkbox]):not([type=radio])') && (dir === 'left' || dir === 'right')) {
      const atEdge = dir === 'left' ? el.selectionStart === 0 && el.selectionEnd === 0 : el.selectionStart === el.value.length;
      if (el.selectionStart !== null && !atEdge) return;
    }
    e.preventDefault();
    document.body.classList.add('kbd');
    move(dir);
  });
  // Con el mouse o el dedo, se oculta el resaltado de foco.
  document.addEventListener('pointerdown', () => document.body.classList.remove('kbd'));
}
