// Login, registration (with organisation proof), forgot password and reset password.
import { $, h, fill, icon, shake, readFileAsDataUrl } from './lib/dom.js';
import { api } from './lib/api.js';
import { S, firstName } from './lib/state.js';
import { openModal, closeAllModals, toast, page, pageHead } from './components.js';

const DEMOS = [['Donor', 'arun@sharecare.demo', 'Demo@1234'], ['Organisation', 'anbuillam@sharecare.demo', 'Demo@1234'], ['Coordinator', 'coordinator@sharecare.demo', 'Coordinator@123']];
const MAX_DOC = 4 * 1024 * 1024;

export function openAuth(mode = 'login', note = '') {
  let tab = mode;
  let role = 'donor';
  let doc = null;
  const box = h('div', { class: 'auth' });
  let close = () => {};

  const draw = () => {
    const err = h('div', { class: 'err', hidden: true, role: 'alert' });
    const f = {};
    const field = (id, label, attrs = {}) => {
      f[id] = h('input', { id: 'a_' + id, required: true, ...attrs });
      return h('label', { class: 'f', for: 'a_' + id }, label, f[id]);
    };
    const form = h('form', { class: 'form', novalidate: true });
    if (tab === 'register') {
      form.append(h('div', { class: 'roles' }, ['donor', 'organization'].map((r) => h('button', { type: 'button', class: 'role', 'aria-pressed': String(role === r), onclick: () => { role = r; draw(); } },
        h('b', { text: r === 'donor' ? 'I want to give' : 'We are an organisation' }),
        h('span', { text: r === 'donor' ? 'Share items you no longer need' : 'Orphanage, school, care home or NGO' })))));
      form.append(field('name', role === 'donor' ? 'Your name' : 'Contact person', { maxlength: 60, autocomplete: 'name' }));
    }
    form.append(field('email', 'Email', { type: 'email', autocomplete: 'email', maxlength: 120 }),
      field('password', 'Password', { type: 'password', autocomplete: tab === 'login' ? 'current-password' : 'new-password', minlength: 8, placeholder: tab === 'register' ? 'At least 8 characters, with a number' : '' }));
    if (tab === 'register') {
      form.append(h('div', { class: 'two' }, field('phone', 'Phone', { type: 'tel', maxlength: 20, autocomplete: 'tel' }), field('city', 'City', { maxlength: 60 })));
      if (role === 'organization') {
        f.org_name = h('input', { id: 'a_org_name', required: true, maxlength: 80 });
        f.org_type = h('select', { id: 'a_org_type' }, S.config.orgTypes.map((t) => h('option', { text: t })));
        f.about = h('textarea', { id: 'a_about', required: true, maxlength: 300, placeholder: 'Who you support and what you need most.' });
        const fileLabel = h('span', { class: 'meta', text: doc ? doc.name : 'No file chosen' });
        const file = h('input', { type: 'file', id: 'a_doc', accept: 'image/jpeg,image/png,image/webp,application/pdf', class: 'sr' });
        file.addEventListener('change', async () => {
          const picked = file.files[0];
          if (!picked) return;
          if (picked.size > MAX_DOC) { toast('Please choose a file under 4 MB.', true); file.value = ''; return; }
          doc = { name: picked.name, data: await readFileAsDataUrl(picked) };
          fileLabel.textContent = doc.name;
        });
        form.append(h('label', { class: 'f', for: 'a_org_name' }, 'Organisation name', f.org_name),
          h('label', { class: 'f', for: 'a_org_type' }, 'Type', f.org_type),
          h('label', { class: 'f', for: 'a_about' }, 'About your organisation', f.about),
          h('div', { class: 'f' }, h('span', { class: 'lbl', text: 'Proof of registration' + (S.config.requireOrgDocument ? '' : ' (optional)') }),
            h('div', { class: 'filepick' }, h('label', { class: 'btn ghost small', for: 'a_doc', text: 'Choose file' }), file, fileLabel),
            h('small', { class: 'meta', text: 'A certificate, licence or letterhead (PDF or photo). Only coordinators can see it. They use it to verify you.' })));
      }
    }
    const go = h('button', { class: 'btn', type: 'submit', text: tab === 'login' ? 'Log in' : 'Create account' });
    form.append(err, go);
    if (tab === 'login') form.append(h('button', { type: 'button', class: 'linkbtn', onclick: () => { close(); openForgot(); }, text: 'Forgot your password?' }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault(); err.hidden = true; go.disabled = true;
      const body = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value]));
      if (tab === 'register') { body.role = role; if (role === 'organization') body.document = doc?.data; }
      try {
        const out = await api(tab === 'login' ? '/api/login' : '/api/register', { method: 'POST', body });
        close(); afterLogin(out.user, tab === 'register');
      } catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); go.disabled = false; }
    });

    fill(box,
      h('h2', { text: tab === 'login' ? 'Welcome back' : 'Join ShareCare', style: 'font-size:1.5rem' }),
      note ? h('div', { class: 'meta', text: note }) : null,
      h('div', { class: 'seg', role: 'tablist' },
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'login'), onclick: () => { tab = 'login'; draw(); }, text: 'Log in' }),
        h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === 'register'), onclick: () => { tab = 'register'; draw(); }, text: 'Create account' })),
      form);

    if (tab === 'login' && S.config.demo) {
      box.append(h('div', { class: 'demo' }, h('h4', { text: 'Try a demo account' }),
        h('div', { class: 'row' }, DEMOS.map(([label, em, pw]) => h('button', { type: 'button', class: 'btn ghost small', onclick: async () => {
          try { const out = await api('/api/login', { method: 'POST', body: { email: em, password: pw } }); close(); afterLogin(out.user, false); }
          catch (ex) { toast(ex.message, true); }
        }, text: label })))));
    }
    f.email?.focus();
  };
  draw();
  close = openModal(box, { narrow: true, label: 'Log in or create an account' });
}

export function afterLogin(user, isNew) {
  S.user = user;
  toast(isNew ? 'Welcome to ShareCare, ' + firstName(user.name) + '!' : 'Welcome back, ' + firstName(user.name) + '.');
  if (isNew && user.role === 'organization') toast('A coordinator will verify your documents soon.');
  location.hash = user.role === 'coordinator' ? '#/console' : user.role === 'donor' ? '#/my' : '#/';
  S.hooks.render();
}

export async function logout() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  S.user = null;
  closeAllModals();
  location.hash = '#/';
  S.hooks.render();
  toast('You are logged out.');
}

/* ---------- forgot password ---------- */
export function openForgot() {
  const err = h('div', { class: 'err', hidden: true, role: 'alert' });
  const email = h('input', { id: 'fg_email', type: 'email', required: true, autocomplete: 'email', maxlength: 120 });
  const go = h('button', { class: 'btn', type: 'submit', text: 'Send reset link' });
  const box = h('div', { class: 'auth' });
  const form = h('form', { class: 'form', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true; go.disabled = true;
    try {
      await api('/api/forgot', { method: 'POST', body: { email: email.value } });
      fill(box, h('h2', { text: 'Check your email', style: 'font-size:1.5rem' }),
        h('p', { text: 'If an account exists for that address, a reset link is on its way. It works for one hour.' }),
        S.config.mailMode === 'console' ? h('div', { class: 'locked' }, icon('tip'), 'Email is not set up on this server yet, so the link was printed in the server console (the terminal running npm start).') : null);
    } catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); go.disabled = false; }
  } }, h('label', { class: 'f', for: 'fg_email' }, 'Your email', email), err, go);
  fill(box, h('h2', { text: 'Reset your password', style: 'font-size:1.5rem' }), h('p', { class: 'meta', text: 'Enter your email and we will send you a link to choose a new password.' }), form);
  openModal(box, { narrow: true, label: 'Reset your password' });
}

/* ---------- reset password page (#/reset/<token>) ---------- */
export function viewReset(main, token) {
  const err = h('div', { class: 'err', hidden: true, role: 'alert' });
  const pw = h('input', { id: 'rs_pw', type: 'password', required: true, minlength: 8, autocomplete: 'new-password', placeholder: 'At least 8 characters, with a number' });
  const go = h('button', { class: 'btn', type: 'submit', text: 'Save new password' });
  const form = h('form', { class: 'form panel narrow-panel', novalidate: true, onsubmit: async (e) => {
    e.preventDefault(); err.hidden = true; go.disabled = true;
    try {
      await api('/api/reset', { method: 'POST', body: { token, password: pw.value } });
      toast('Password changed. Please log in.');
      location.hash = '#/';
      openAuth('login');
    } catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); go.disabled = false; }
  } }, h('label', { class: 'f', for: 'rs_pw' }, 'New password', pw), err, go);
  main.append(page(pageHead('Choose a new password', 'You will be signed out everywhere else once this is saved.'), form));
  pw.focus();
}
