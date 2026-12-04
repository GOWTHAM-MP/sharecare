// One request: details, coordinator controls, two-way hand over, thank-you note and live chat.
import { h, fill, icon, ago, shake } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S, onLeave } from '../lib/state.js';
import { page, pageHead, emptyState, toast, badge, REQ_STATUS, verifiedMark, unverifiedMark, stepper, handoverButton, handoverChips, confirmDialog, loginPrompt } from '../components.js';

export async function viewRequest(main, id) {
  const u = S.user;
  if (!u) { main.append(loginPrompt('Log in to open this request')); return; }
  const left = h('div', { class: 'panel' }), right = h('div', { class: 'panel chat' });
  const back = u.role === 'coordinator' ? '#/console' : '#/my';
  main.append(page(h('a', { href: back, class: 'back', text: '← Back' }), pageHead('Request details'), h('div', { class: 'detail' }, left, right)));

  const log = h('div', { class: 'chat-b', role: 'log', 'aria-live': 'polite', 'aria-label': 'Messages' });
  const input = h('input', { id: 'chatIn', maxlength: 600, placeholder: 'Write a message', autocomplete: 'off', 'aria-label': 'Message' });
  const sendBtn = h('button', { class: 'btn', type: 'submit', text: 'Send' });
  const chatHead = h('div', { class: 'chat-h' });
  const form = h('form', { class: 'chat-f', onsubmit: async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body) return;
    sendBtn.disabled = true;
    try { await api('/api/requests/' + id + '/messages', { method: 'POST', body: { body } }); input.value = ''; await pull(true); }
    catch (ex) { toast(ex.message, true); shake(form); }
    sendBtn.disabled = false; input.focus();
  } }, input, sendBtn);
  right.append(chatHead, log, form);

  let lastId = 0, signature = '', current = null;

  async function pull(scroll) {
    const { messages } = await api('/api/requests/' + id + '/messages?after=' + lastId);
    if (!messages.length) return;
    const stick = scroll || log.scrollTop + log.clientHeight >= log.scrollHeight - 60;
    messages.forEach((m) => {
      lastId = Math.max(lastId, m.id);
      if (m.kind === 'system') log.append(h('div', { class: 'msg sys', text: m.body }));
      else log.append(h('div', { class: 'msg' + (m.sender_id === u.id ? ' me' : '') }, h('small', { text: (m.sender_id === u.id ? 'You' : m.sender_name) + ' · ' + ago(m.created_at) }), m.body));
    });
    if (stick) log.scrollTop = log.scrollHeight;
  }

  async function loadDetail() {
    const data = await api('/api/requests/' + id);
    const r = data.request;
    // Only redraw when something that matters changed, so a half-typed note is never wiped.
    const sig = [r.status, r.updated_at, r.donor_confirmed_at, r.org_confirmed_at, r.thanks_note, r.org_verified, data.contactsHidden].join('|');
    current = r;
    if (sig === signature) return;
    signature = sig;
    drawDetail(data);
  }

  function drawDetail({ request: r, contacts, contactsHidden }) {
    const closed = ['rejected', 'cancelled'].includes(r.status);
    fill(chatHead, h('div', {}, h('b', { text: 'Chat' }), h('div', { class: 'meta', text: 'Between donor, organisation and coordinator' })), badge(REQ_STATUS, r.status));
    input.disabled = sendBtn.disabled = closed;
    input.placeholder = closed ? 'This request is closed' : 'Write a message';
    const refresh = async () => { await loadDetail(); await pull(true); };
    const run = (action, msg, note) => async () => {
      try { await api('/api/requests/' + id + '/status', { method: 'POST', body: { action, note: note?.() } }); toast(msg); signature = ''; await refresh(); } catch (ex) { toast(ex.message, true); }
    };

    fill(left,
      h('div', { class: 'req-top' },
        h('div', { class: 'thumb' }, r.item_image ? h('img', { src: r.item_image, alt: r.item_title }) : null),
        h('div', {}, h('h2', { text: r.item_title, style: 'font-size:1.25rem' }), h('div', { class: 'meta' }, h('span', { text: r.item_quantity + ' pieces' }), h('span', { text: r.item_category }), h('span', { text: r.item_city })))),
      stepper(r),
      r.status === 'approved' || r.status === 'completed' ? handoverChips(r) : null,
      h('div', { class: 'kv' }, h('div', { class: 'k', text: 'Requested by' }), h('div', { class: 'inline' }, h('b', { text: r.org_name }), h('span', { class: 'meta', text: r.org_type + ' · ' + r.org_city }), r.org_verified ? verifiedMark() : unverifiedMark())),
      h('div', { class: 'kv' }, h('div', { class: 'k', text: 'Their message' }), h('p', { text: r.message })),
      r.coordinator_note ? h('div', { class: 'kv' }, h('div', { class: 'k', text: 'Coordinator note' }), h('p', { text: r.coordinator_note })) : null,
      h('div', { class: 'kv' }, h('div', { class: 'k', text: 'Contact details' }),
        contactsHidden ? h('div', { class: 'locked' }, icon('lock'), 'Phone and email stay private until a coordinator approves this request.')
          : h('div', { class: 'contacts' }, Object.entries(contacts).map(([who, c]) => h('div', { class: 'contact' }, h('b', { text: (who === 'donor' ? 'Donor: ' : 'Organisation: ') + c.name }), h('span', { text: c.phone }), h('span', { text: c.email }), h('span', { text: c.city }))))),
      r.thanks_note ? h('div', { class: 'kv' }, h('div', { class: 'k', text: 'Thank-you note from the organisation' }), h('blockquote', { class: 'thanks', text: '“' + r.thanks_note + '”' })) : null);

    // Coordinator: decide on pending requests
    if (u.role === 'coordinator' && r.status === 'pending') {
      const note = h('textarea', { id: 'cnote', maxlength: 300, placeholder: 'Optional note for everyone on this request' });
      left.append(h('div', { class: 'note-box' }, h('label', { class: 'f', for: 'cnote' }, 'Coordinator note', note),
        h('div', { class: 'btnrow' },
          h('button', { class: 'btn', disabled: !r.org_verified, title: r.org_verified ? '' : 'Verify this organisation first', onclick: run('approve', 'Approved. Contacts are now visible.', () => note.value), text: 'Approve' }),
          h('button', { class: 'btn danger', onclick: run('reject', 'Request declined.', () => note.value), text: 'Decline' })),
        r.org_verified ? null : h('div', { class: 'meta', text: 'This organisation is not verified. Verify it in the console (Organisations tab) before approving.' })));
    }

    const acts = h('div', { class: 'btnrow mt' });
    const hb = handoverButton(r, refresh, false);
    if (hb) acts.append(hb);
    if (u.role === 'coordinator' && r.status === 'approved') acts.append(h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog({ title: 'Withdraw approval?', body: 'The item becomes available again and contact details are hidden.', confirmText: 'Withdraw', danger: true })) run('reject', 'Approval withdrawn.')(); }, text: 'Withdraw approval' }));
    if (u.role === 'organization' && ['pending', 'approved'].includes(r.status)) acts.append(h('button', { class: 'btn danger', onclick: async () => { if (await confirmDialog({ title: 'Cancel this request?', body: 'The item becomes available to other organisations.', confirmText: 'Cancel request', danger: true })) run('cancel', 'Request cancelled.')(); }, text: 'Cancel request' }));
    if (acts.children.length) left.append(acts);

    // Organisation: say thanks once the hand over is complete
    if (u.role === 'organization' && r.status === 'completed' && !r.thanks_note) {
      const note = h('textarea', { id: 'thanks', maxlength: 400, placeholder: 'How will this help? A few kind words appear on the home page as a story.' });
      const err = h('div', { class: 'err', hidden: true, role: 'alert' });
      const tf = h('form', { class: 'form thanks-form', novalidate: true, onsubmit: async (e) => {
        e.preventDefault(); err.hidden = true;
        try { await api('/api/requests/' + id + '/thanks', { method: 'POST', body: { note: note.value } }); toast('Thank you! Your story is now on the home page.'); signature = ''; await loadDetail(); }
        catch (ex) { fill(err, ex.message); err.hidden = false; shake(tf); }
      } }, h('h3', { text: 'Say thank you' }), h('label', { class: 'f', for: 'thanks' }, 'Your note', note), err, h('button', { class: 'btn sun', type: 'submit', text: 'Share thank-you story' }));
      left.append(tf);
    }
  }

  try { await loadDetail(); await pull(true); }
  catch (ex) { left.replaceChildren(emptyState('Cannot open this request', ex.message)); right.remove(); return; }

  // Chat and status stay current without a page reload.
  const tick = () => { if (document.visibilityState === 'visible') { loadDetail().catch(() => {}); pull(false).catch(() => {}); } };
  const timer = setInterval(tick, 4000);
  onLeave(() => clearInterval(timer));
  S.refresh = tick;
}
