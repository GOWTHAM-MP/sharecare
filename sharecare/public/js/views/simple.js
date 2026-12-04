// Smaller pages: give an item, organisation directory, profile, not found.
import { h, fill, icon, shake } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S, isRole } from '../lib/state.js';
import { page, pageHead, emptyState, skeletons, toast, hearts, avatar, verifiedMark, watchReveals, confirmDialog, loginPrompt } from '../components.js';
import { itemForm } from './item.js';
import { logout } from '../auth.js';

/* ---------- give ---------- */
export function viewGive(main) {
  const u = S.user;
  const head = pageHead('Give an item', 'A clear photo and honest details help organisations decide quickly.');
  if (!u) { main.append(loginPrompt('Log in to give an item', 'Create a free donor account. It takes less than a minute.')); return; }
  if (u.role !== 'donor') { main.append(page(head, emptyState('Only donor accounts can post items', 'You are logged in as ' + (u.role === 'organization' ? 'an organisation' : 'a coordinator') + '.'))); return; }
  const form = itemForm({ onDone: () => { hearts(); toast(S.config.moderation ? 'Posted. A coordinator will review it shortly.' : 'Posted. Thank you for sharing!'); location.hash = '#/my'; } });
  form.classList.add('panel');
  const tips = h('div', { class: 'panel tips' }, h('h3', { text: 'Good to know' }), h('ul', {},
    ['Clean items get requested faster.', 'Your phone number stays private until a coordinator approves a request.', 'You can edit or remove an item until someone requests it.', 'Organisations may arrange pickup or courier. You choose what works for you.']
      .map((t) => h('li', {}, icon('tip'), t))));
  main.append(page(head, h('div', { class: 'give-grid' }, form, tips)));
}

/* ---------- organisations ---------- */
export async function viewOrgs(main) {
  const grid = h('div', { class: 'grid' }, skeletons(3, 200));
  main.append(page(pageHead('Organisations on ShareCare', 'Homes, schools and centres that receive items through ShareCare. A tick means a coordinator has verified them.'), grid));
  try {
    const { organizations } = await api('/api/organizations');
    if (!organizations.length) { grid.replaceChildren(h('div', { style: 'grid-column:1/-1' }, emptyState('No organisations yet', 'Be the first to register.'))); return; }
    grid.replaceChildren(...organizations.map((o) => h('div', { class: 'card org reveal' },
      h('div', { class: 'top-row' }, avatar(o.org_name), h('div', {}, h('h3', { text: o.org_name }), h('div', { class: 'meta' }, h('span', { text: o.org_type }), h('span', { text: o.city })))),
      h('p', { text: o.about }),
      h('div', { class: 'foot' }, o.verified ? verifiedMark() : h('span', { class: 'badge amber', text: 'Awaiting verification' }),
        h('span', { text: o.received + (o.received === 1 ? ' item received' : ' items received') })))));
    watchReveals(grid);
  } catch (ex) { grid.replaceChildren(h('div', { style: 'grid-column:1/-1' }, emptyState('Could not load organisations', ex.message))); }
}

/* ---------- profile ---------- */
export function viewProfile(main) {
  const u = S.user;
  if (!u) { main.append(loginPrompt('Log in to see your profile')); return; }

  const f = {
    name: h('input', { id: 'p_name', required: true, maxlength: 60, value: u.name, autocomplete: 'name' }),
    phone: h('input', { id: 'p_phone', type: 'tel', required: true, maxlength: 20, value: u.phone, autocomplete: 'tel' }),
    city: h('input', { id: 'p_city', required: true, maxlength: 60, value: u.city, autocomplete: 'address-level2' }),
    email_notifications: h('input', { id: 'p_mail', type: 'checkbox', checked: u.email_notifications }),
  };
  const err = h('div', { class: 'err', hidden: true, role: 'alert' });
  const go = h('button', { class: 'btn', type: 'submit', text: 'Save changes' });
  const profile = h('form', { class: 'form panel', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true; go.disabled = true;
    try {
      const out = await api('/api/me', { method: 'PATCH', body: { name: f.name.value, phone: f.phone.value, city: f.city.value, email_notifications: f.email_notifications.checked } });
      S.user = out.user; S.hooks.updateHeader(); toast('Profile saved.');
    } catch (ex) { fill(err, ex.message); err.hidden = false; shake(profile); }
    go.disabled = false;
  } },
    h('h3', { text: 'Your details' }),
    h('label', { class: 'f', for: 'p_name' }, 'Name', f.name),
    h('div', { class: 'two' }, h('label', { class: 'f', for: 'p_phone' }, 'Phone', f.phone), h('label', { class: 'f', for: 'p_city' }, 'City', f.city)),
    h('div', { class: 'f' }, h('span', { class: 'lbl', text: 'Email' }), h('div', { class: 'readonly', text: u.email }), h('small', { class: 'meta', text: 'Your email is your login and cannot be changed here.' })),
    h('label', { class: 'check', for: 'p_mail' }, f.email_notifications, h('span', {}, h('b', { text: 'Email me about activity' }), h('small', { class: 'meta', text: 'Requests, approvals and hand overs. You always see them in the bell too.' }))),
    err, go);

  const pw = { current: h('input', { id: 'pw_cur', type: 'password', required: true, autocomplete: 'current-password' }), next: h('input', { id: 'pw_new', type: 'password', required: true, minlength: 8, autocomplete: 'new-password', placeholder: 'At least 8 characters, with a number' }) };
  const pwErr = h('div', { class: 'err', hidden: true, role: 'alert' });
  const pwForm = h('form', { class: 'form panel', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); pwErr.hidden = true;
    try { await api('/api/me/password', { method: 'POST', body: { current: pw.current.value, next: pw.next.value } }); pwForm.reset(); toast('Password changed.'); }
    catch (ex) { fill(pwErr, ex.message); pwErr.hidden = false; shake(pwForm); }
  } }, h('h3', { text: 'Change password' }),
    h('label', { class: 'f', for: 'pw_cur' }, 'Current password', pw.current), h('label', { class: 'f', for: 'pw_new' }, 'New password', pw.next), pwErr,
    h('button', { class: 'btn', type: 'submit', text: 'Change password' }));

  const danger = h('div', { class: 'panel danger-zone' }, h('h3', { text: 'Delete account' }),
    h('p', { class: 'meta', text: 'Your personal details are erased and any open requests are closed. Items already handed over stay in the public stories without your name.' }),
    h('button', { class: 'btn danger', type: 'button', text: 'Delete my account', onclick: async () => {
      const password = await confirmDialog({ title: 'Delete your account?', body: 'This cannot be undone. Enter your password to confirm.', confirmText: 'Delete account', danger: true,
        field: { label: 'Password', type: 'password', required: 'Enter your password.' } });
      if (!password) return;
      try { await api('/api/me', { method: 'DELETE', body: { password } }); S.user = null; location.hash = '#/'; S.hooks.render(); toast('Your account was deleted.'); }
      catch (ex) { toast(ex.message, true); }
    } }));

  const roleText = { donor: 'Donor', organization: 'Organisation', coordinator: 'Coordinator' }[u.role];
  const org = u.org;
  main.append(page(
    h('div', { class: 'head' }, h('div', { class: 'who-big' }, avatar(u.name), h('div', {}, h('h1', { class: 'h2', text: u.name }), h('div', { class: 'meta' }, h('span', { text: roleText }), org ? h('span', { text: org.org_name }) : null, org ? (org.verified ? verifiedMark() : h('span', { class: 'badge amber', text: 'Awaiting verification' })) : null)))),
    h('div', { class: 'profile-grid' }, h('div', { class: 'stack' }, profile, danger), pwForm),
    h('div', { style: 'margin-top:18px' }, h('button', { class: 'btn ghost', type: 'button', onclick: logout, text: 'Log out' }))));
}

/* ---------- not found ---------- */
export function viewNotFound(main) {
  main.append(page(emptyState('Page not found', 'That page does not exist or has moved.', h('a', { class: 'btn', href: '#/', text: 'Back to home' }))));
}
