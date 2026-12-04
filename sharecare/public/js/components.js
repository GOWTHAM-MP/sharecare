// Reusable UI pieces: toasts, modals with focus trap, confirm dialog, badges, cards, stepper.
import { $, h, fill, icon, svg, ago, shake, reducedMotion } from './lib/dom.js';
import { api } from './lib/api.js';
import { S } from './lib/state.js';

/* ---------- toasts + celebration ---------- */
export function toast(msg, bad = false) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : ''), role: bad ? 'alert' : 'status' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), 4600);
}

export function hearts() {
  if (reducedMotion()) return;
  const box = h('div', { class: 'hearts', 'aria-hidden': 'true' });
  for (let i = 0; i < 24; i++) {
    const s = h('i', { text: '♥' });
    s.style.left = 10 + Math.random() * 80 + '%';
    s.style.setProperty('--dx', (Math.random() * 120 - 60) + 'px');
    s.style.setProperty('--rot', (Math.random() * 60 - 30) + 'deg');
    s.style.animationDelay = Math.random() * 0.7 + 's';
    s.style.fontSize = 18 + Math.random() * 22 + 'px';
    s.style.color = ['#ff6b57', '#ffc233', '#7c5cff', '#10b981'][i % 4];
    box.append(s);
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3600);
}

/* ---------- labels ---------- */
export const ITEM_STATUS = { available: ['Available', ''], reserved: ['Reserved', 'amber'], handed_over: ['Handed over', 'blue'] };
export const REQ_STATUS = { pending: ['Waiting for review', 'amber'], approved: ['Approved', ''], rejected: ['Declined', 'red'], completed: ['Handed over', 'blue'], cancelled: ['Cancelled', 'grey'] };
export const MOD_STATUS = { pending: ['In review', 'amber'], approved: ['Approved', ''], rejected: ['Needs changes', 'red'] };
export const badge = (map, key) => h('span', { class: 'badge ' + (map[key]?.[1] || ''), text: map[key]?.[0] || key });

const AVATAR_COLORS = ['#0e9f6e', '#3b6fe0', '#e5624d', '#7c5cff', '#d98a00', '#0d8aa8'];
const avatarColor = (s) => AVATAR_COLORS[[...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_COLORS.length];
const initials = (s) => String(s).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
export function avatar(name) {
  const a = h('div', { class: 'avatar', 'aria-hidden': 'true', text: initials(name) });
  a.style.background = avatarColor(name);
  return a;
}
export const verifiedMark = () => h('span', { class: 'badge', title: 'Verified by a coordinator' }, icon('check'), 'Verified');
export const unverifiedMark = () => h('span', { class: 'badge amber', text: 'Not verified yet' });

/* ---------- layers: modals and confirm dialogs, with focus trap ---------- */
const stack = [];
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function layer(content, { narrow = false, label = 'Dialog', onClose, id } = {}) {
  const opener = document.activeElement;
  const close = () => {
    const i = stack.findIndex((l) => l.scrim === scrim);
    if (i === -1) return;
    stack.splice(i, 1);
    scrim.remove();
    if (!stack.length) document.body.style.overflow = '';
    if (opener && document.contains(opener)) opener.focus();
    onClose?.();
  };
  const dialog = h('div', { class: 'modal' + (narrow ? ' narrow' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': label },
    h('button', { class: 'x', type: 'button', 'aria-label': 'Close', onclick: close }, icon('close')), content);
  const scrim = h('div', { class: 'scrim', onmousedown: (e) => { if (e.target === scrim) close(); } }, dialog);
  if (id) scrim.id = id;
  stack.push({ scrim, dialog, close });
  document.body.append(scrim);
  document.body.style.overflow = 'hidden';
  const first = dialog.querySelector('input, textarea, select, .btn') || dialog.querySelector(FOCUSABLE);
  (first || dialog).focus();
  return close;
}

document.addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1];
  if (!top) return;
  if (e.key === 'Escape') { e.preventDefault(); top.close(); return; }
  if (e.key !== 'Tab') return;
  const items = [...top.dialog.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});

export const openModal = (content, opts) => layer(content, opts);
export function closeAllModals() { [...stack].reverse().forEach((l) => l.close()); }

/** Ask before anything that cannot be undone. Resolves true or false. */
export function confirmDialog({ title, body, confirmText = 'Confirm', danger = false, field }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const input = field ? h(field.multiline ? 'textarea' : 'input', { id: 'cf_field', type: field.type, maxlength: field.max || 300, placeholder: field.placeholder || '', autocomplete: 'off' }) : null;
    const err = h('div', { class: 'err', hidden: true, role: 'alert' });
    const ok = h('button', { class: 'btn ' + (danger ? 'danger-solid' : ''), type: 'submit', text: confirmText });
    const form = h('form', { class: 'confirm', novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      if (field?.required && !input.value.trim()) { err.textContent = field.required; err.hidden = false; shake(form); input.focus(); return; }
      done = true; close(); resolve(field ? input.value : true);
    } },
      h('h2', { text: title }), body ? h('p', { text: body }) : null,
      field ? h('label', { class: 'f', for: 'cf_field' }, field.label, input) : null, err,
      h('div', { class: 'row' }, h('button', { class: 'btn ghost', type: 'button', onclick: () => close(), text: 'Not now' }), ok));
    const close = layer(form, { narrow: true, label: title, onClose: () => finish(false) });
  });
}

/* ---------- photo, card, stepper ---------- */
export function photo(item, cls = 'ph') {
  const box = h('div', { class: cls });
  if (item.image) box.append(h('img', { src: item.image, alt: item.title, loading: 'lazy' }));
  else box.append(h('div', { class: 'fallback', text: item.category }));
  return box;
}

export function itemCard(item, onOpen) {
  const ph = photo(item);
  ph.append(h('span', { class: 'tag' }, badge(ITEM_STATUS, item.status)),
    h('span', { class: 'qty', text: item.quantity + (item.quantity === 1 ? ' piece' : ' pieces') }));
  return h('button', { class: 'card reveal', type: 'button', onclick: () => onOpen(item), 'aria-label': 'Open ' + item.title },
    ph, h('div', { class: 'cbody' },
      h('h3', { text: item.title }),
      h('div', { class: 'meta' }, h('span', { text: item.category }), h('span', { text: item.condition }), h('span', { text: item.city })),
      h('div', { class: 'meta', text: 'Shared by ' + item.donor_name + ' · ' + ago(item.created_at) })));
}

export function stepper(r) {
  const stopped = ['rejected', 'cancelled'].includes(r.status);
  const idx = { pending: 1, approved: 2, completed: 3, rejected: 1, cancelled: 1 }[r.status];
  const out = [];
  ['Requested', 'Approved', 'Handed over'].forEach((l, i) => {
    const done = i < idx;
    const now = !stopped && i === idx;
    out.push(h('div', { class: 's ' + (done ? 'done' : now ? 'now' : '') }, h('span', { class: 'dot' }, done ? icon('check') : String(i + 1)), l));
    if (i < 2) out.push(h('div', { class: 'bar' + (i + 1 < idx ? ' done' : '') }));
  });
  const el = h('div', { class: 'stepper' + (stopped ? ' stopped' : ''), role: 'img', 'aria-label': 'Request progress: ' + (REQ_STATUS[r.status]?.[0] || r.status) }, out);
  if (stopped) el.append(h('span', { style: 'margin-left:12px' }, badge(REQ_STATUS, r.status)));
  return el;
}

/* ---------- two-way hand over ---------- */
export function handoverChips(r) {
  const chip = (done, yes, no) => h('span', { class: 'hchip' + (done ? ' done' : '') }, done ? icon('check') : h('i', { class: 'wait' }), done ? yes : no);
  return h('div', { class: 'hchips' },
    chip(r.donor_confirmed_at, 'Donor handed it over', 'Donor has not confirmed'),
    chip(r.org_confirmed_at, 'Organisation received it', 'Organisation has not confirmed'));
}

/** The right button for the current person, or null. `after` runs once the server accepts. */
export function handoverButton(r, after, small = true) {
  const u = S.user;
  if (!u || r.status !== 'approved') return null;
  const mine = u.role === 'donor' ? r.donor_confirmed_at : u.role === 'organization' ? r.org_confirmed_at : false;
  if (mine) return h('span', { class: 'meta', text: 'You confirmed. Waiting for the other side.' });
  const label = { donor: 'I handed it over', organization: 'I received it', coordinator: 'Confirm for both sides' }[u.role];
  const body = {
    donor: 'Only confirm once the organisation has actually collected or received the item.',
    organization: 'Only confirm once the item is really in your hands.',
    coordinator: 'This marks the hand over as done for both the donor and the organisation.',
  }[u.role];
  return h('button', { class: 'btn sun' + (small ? ' small' : ''), type: 'button', text: label, onclick: async (e) => {
    const btn = e.currentTarget;
    if (!(await confirmDialog({ title: label + '?', body, confirmText: 'Yes, confirm' }))) return;
    btn.disabled = true;
    try {
      const out = await api('/api/requests/' + r.id + '/status', { method: 'POST', body: { action: 'confirm' } });
      if (out.request?.status === 'completed') { hearts(); toast('Hand over complete. Thank you!'); } else toast('Confirmed. We told the other side.');
      await after();
    } catch (ex) { toast(ex.message, true); btn.disabled = false; }
  } });
}

/* ---------- misc ---------- */
export function watchReveals(root) {
  const els = [...root.querySelectorAll('.reveal:not(.in)')];
  if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); return; }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
  }, { threshold: 0.12 });
  els.forEach((e) => io.observe(e));
  setTimeout(() => els.forEach((e) => e.classList.add('in')), 1800);
}

export function countUp(el, to) {
  if (reducedMotion() || to === 0) { el.textContent = to; return; }
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / 1100);
    el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export const emptyState = (title, text, ...actions) => h('div', { class: 'empty' }, h('h3', { text: title }), text ? h('p', { text }) : null, ...actions);
export const page = (...kids) => h('div', { class: 'page' }, h('div', { class: 'wrap' }, ...kids));
export const pageHead = (title, text, ...actions) => h('div', { class: 'head' }, h('div', {}, h('h1', { class: 'h2', text: title }), text ? h('p', { text }) : null), ...actions);
export const skeletons = (n, height = 300) => [...Array(n)].map(() => h('div', { class: 'skeleton', style: `height:${height}px` }));

export function loginPrompt(title, text) {
  return page(emptyState(title, text, h('button', { class: 'btn', onclick: () => S.hooks.openAuth('login'), text: 'Log in' })));
}

export { fill, svg };
