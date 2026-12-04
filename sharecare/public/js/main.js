// App shell: header with notification bell, hash router, live polling.
import { $, h, fill, icon, svg, ago } from './lib/dom.js';
import { api } from './lib/api.js';
import { S, runCleanup, onLeave } from './lib/state.js';
import { toast, closeAllModals, page, emptyState } from './components.js';
import { openAuth, logout, viewReset } from './auth.js';
import { viewHome } from './views/home.js';
import { viewGive, viewOrgs, viewProfile, viewNotFound } from './views/simple.js';
import { viewMy } from './views/my.js';
import { viewRequest } from './views/request.js';
import { viewConsole } from './views/console.js';

document.documentElement.classList.add('js');

const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c5cff"/><stop offset="1" stop-color="#10b981"/></linearGradient></defs><rect width="64" height="64" rx="16" fill="url(#lg)"/><path d="M32 49C18 40 12 32 12 24a10 10 0 0 1 20-3 10 10 0 0 1 20 3c0 8-6 16-20 25z" fill="#fff"/></svg>';
const TITLES = { '': 'Give what you no longer need', give: 'Give an item', organizations: 'Organisations', my: 'My activity', request: 'Request', console: 'Coordinator console', profile: 'Profile', reset: 'Reset password' };

/* ---------- header ---------- */
let bell = null;
let lastSummary = null;

function navLinks() {
  const u = S.user;
  const links = [['/', 'Browse items']];
  if (!u || u.role === 'donor') links.push(['/give', 'Give an item']);
  links.push(['/organizations', 'Organisations']);
  if (u?.role === 'donor') links.push(['/my', 'My items']);
  if (u?.role === 'organization') links.push(['/my', 'My requests']);
  if (u?.role === 'coordinator') links.push(['/console', 'Console']);
  return links;
}

function renderHeader() {
  const path = currentPath();
  const nav = h('nav', { class: 'nav', 'aria-label': 'Main', id: 'nav' },
    navLinks().map(([p, label]) => h('a', { href: '#' + p, class: path === p || (p !== '/' && path.startsWith(p)) ? 'on' : '', 'aria-current': path === p ? 'page' : null, text: label, onclick: () => $('.top').classList.remove('open') })));
  const who = h('div', { class: 'who' });
  if (S.user) {
    bell = makeBell();
    who.append(bell.el, h('a', { class: 'chip', href: '#/profile', title: 'Your profile' }, icon('user'), h('span', { text: S.user.name })));
  } else {
    bell = null;
    who.append(h('button', { class: 'btn light small', onclick: () => openAuth('login'), text: 'Log in' }), h('button', { class: 'btn sun small', onclick: () => openAuth('register'), text: 'Join ShareCare' }));
  }
  const burger = h('button', { class: 'burger', type: 'button', 'aria-label': 'Menu', 'aria-expanded': 'false', 'aria-controls': 'nav', onclick: (e) => {
    const open = $('.top').classList.toggle('open');
    e.currentTarget.setAttribute('aria-expanded', String(open));
  } }, icon('menu'));
  return h('header', { class: 'top' }, h('div', { class: 'wrap' }, h('a', { class: 'logo', href: '#/', 'aria-label': 'ShareCare home' }, svg(LOGO), 'ShareCare'), nav, who, burger));
}

function updateHeader() {
  const old = $('.top');
  if (old) old.replaceWith(renderHeader());
}

/* ---------- notification bell ---------- */
function makeBell() {
  const count = h('span', { class: 'bell-count', hidden: true });
  const panel = h('div', { class: 'bell-panel', hidden: true, role: 'region', 'aria-label': 'Notifications' });
  const btn = h('button', { class: 'bellbtn', type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Notifications' }, icon('bell'), count);
  const el = h('div', { class: 'bell' }, btn, panel);
  const setCount = (n) => {
    count.hidden = !n;
    count.textContent = n > 9 ? '9+' : n;
    btn.setAttribute('aria-label', n ? `Notifications, ${n} unread` : 'Notifications');
  };
  const close = () => { panel.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  async function open() {
    panel.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    fill(panel, h('div', { class: 'bell-empty', text: 'Loading...' }));
    try {
      const { notifications, unread } = await api('/api/notifications?limit=15');
      setCount(unread);
      fill(panel,
        h('div', { class: 'bell-head' }, h('b', { text: 'Notifications' }),
          unread ? h('button', { class: 'linkbtn', type: 'button', text: 'Mark all read', onclick: async () => { await api('/api/notifications/read', { method: 'POST', body: { all: true } }); setCount(0); open(); } }) : null),
        notifications.length ? h('ul', { class: 'bell-list' }, notifications.map((n) => h('li', {}, h('a', { href: '#' + (n.link || '/'), class: n.read_at ? '' : 'unread', onclick: async () => {
          close();
          if (!n.read_at) api('/api/notifications/read', { method: 'POST', body: { id: n.id } }).then(() => poll()).catch(() => {});
        } }, h('b', { text: n.title }), h('span', { text: n.body }), h('small', { text: ago(n.created_at) })))))
          : h('div', { class: 'bell-empty', text: 'Nothing yet. Updates about your items and requests show up here.' }));
    } catch (ex) { fill(panel, h('div', { class: 'bell-empty', text: ex.message })); }
  }
  btn.addEventListener('click', (e) => { e.stopPropagation(); panel.hidden ? open() : close(); });
  document.addEventListener('click', (e) => { if (!el.contains(e.target)) close(); });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) { close(); btn.focus(); } });
  return { el, setCount };
}

/* ---------- live updates ---------- */
async function poll() {
  if (!S.user || document.visibilityState !== 'visible') return;
  try {
    const s = await api('/api/notifications/summary');
    bell?.setCount(s.unread);
    const changed = lastSummary && (s.latest !== lastSummary.latest || s.touched !== lastSummary.touched);
    if (changed && s.latest > lastSummary.latest) {
      const { notifications } = await api('/api/notifications?limit=1');
      if (notifications[0]) toast(notifications[0].title);
    }
    lastSummary = s;
    if (changed) S.refresh?.();
  } catch (ex) {
    if (ex.status === 401) { S.user = null; lastSummary = null; updateHeader(); toast('You were signed out. Please log in again.', true); }
  }
}
setInterval(poll, 6000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') poll(); });

/* ---------- router ---------- */
const currentPath = () => (location.hash.startsWith('#/') ? location.hash.slice(1) : '/').split('?')[0];

async function render() {
  runCleanup();
  closeAllModals();
  lastSummary = null;
  const app = $('#app');
  const main = h('main', { id: 'main', tabindex: '-1' });
  app.replaceChildren(renderHeader(), main, renderFooter());
  const [, seg = '', arg, arg2] = currentPath().split('/');
  document.title = (TITLES[seg] ?? 'Not found') + ' · ShareCare';
  window.scrollTo({ top: 0 });
  try {
    if (!seg) await viewHome(main);
    else if (seg === 'give') viewGive(main);
    else if (seg === 'organizations') await viewOrgs(main);
    else if (seg === 'my') await viewMy(main);
    else if (seg === 'profile') viewProfile(main);
    else if (seg === 'request' && /^\d+$/.test(arg || '')) await viewRequest(main, Number(arg));
    else if (seg === 'console') await viewConsole(main, arg === 'orgs' || arg === 'items' || arg === 'team' ? arg : 'requests');
    else if (seg === 'reset' && arg) viewReset(main, arg);
    else viewNotFound(main);
  } catch (ex) { main.replaceChildren(page(emptyState('Something went wrong', ex.message))); }
  if (S.user) poll();
}

function renderFooter() {
  return h('footer', {}, h('div', { class: 'wrap' },
    h('div', { class: 'foot-brand' }, h('b', { text: 'ShareCare' }), h('div', { text: 'Give what you no longer need. Reach who does.' })),
    h('div', { class: 'foot-note' }, h('div', { text: 'A coordinator reviews every post and request before contact details are shared.' }),
      h('a', { href: 'https://github.com/', target: '_blank', rel: 'noopener', text: 'Open source on GitHub' }))));
}

S.hooks = { render, openAuth, updateHeader };
window.addEventListener('hashchange', render);

// Skip link: hash routing means a plain #main anchor would break the router.
$('.skip')?.addEventListener('click', (e) => { e.preventDefault(); $('#main')?.focus(); });

(async function boot() {
  try {
    const [cfg, me] = await Promise.all([api('/api/config'), api('/api/me')]);
    S.config = cfg; S.user = me.user;
  } catch (ex) { toast(ex.message, true); }
  await render();
  $('#splash')?.remove();
})();
