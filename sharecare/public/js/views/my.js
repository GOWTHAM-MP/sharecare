import { h, ago, isTyping } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S } from '../lib/state.js';
import { page, pageHead, emptyState, skeletons, toast, badge, ITEM_STATUS, REQ_STATUS, MOD_STATUS, avatar, verifiedMark,
  stepper, handoverButton, handoverChips, watchReveals, confirmDialog, openModal, loginPrompt } from '../components.js';
import { itemForm } from './item.js';

export async function viewMy(main) {
  const u = S.user;
  if (!u) { main.append(loginPrompt('Log in to see your activity')); return; }
  if (u.role === 'coordinator') { location.hash = '#/console'; return; }
  const isDonor = u.role === 'donor';
  const list = h('div', { class: 'stack' }, skeletons(1, 140));
  main.append(page(pageHead(isDonor ? 'My items' : 'My requests',
    isDonor ? 'See who asked for each item, follow the progress and open the chat once a coordinator approves.' : 'Track every request, from review to hand over.',
    isDonor ? h('a', { class: 'btn', href: '#/give', text: 'Give another item' }) : h('a', { class: 'btn', href: '#/', text: 'Browse items' })), list));

  let signature = '';
  async function load(force) {
    const data = isDonor ? await api('/api/my/items') : await api('/api/requests');
    const sig = JSON.stringify(data);
    if (!force && sig === signature) return;
    signature = sig;
    list.replaceChildren();
    if (isDonor) drawDonor(data.items); else drawOrg(data.requests);
    watchReveals(list);
  }
  const reload = () => load(true);

  function drawDonor(items) {
    if (!items.length) { list.append(emptyState('You have not posted anything yet', 'Your first item can help a child or an elder this week.', h('a', { class: 'btn', href: '#/give', text: 'Give an item' }))); return; }
    items.forEach((it) => {
      const active = it.requests.filter((r) => ['pending', 'approved', 'completed'].includes(r.status));
      const canEdit = ['available'].includes(it.status) && !active.length;
      const acts = h('div', { class: 'acts' },
        canEdit ? h('button', { class: 'btn ghost small', onclick: () => editItem(it), text: it.moderation === 'rejected' ? 'Edit and resubmit' : 'Edit' }) : null,
        it.status !== 'handed_over' && !active.length ? h('button', { class: 'btn danger small', onclick: () => removeItem(it), text: 'Remove' }) : null);
      const head = h('div', { class: 'mine-head' },
        h('div', { class: 'thumb' }, it.image ? h('img', { src: it.image, alt: it.title }) : null),
        h('div', {}, h('h3', { text: it.title }), h('div', { class: 'meta' }, h('span', { text: it.quantity + ' pieces' }), h('span', { text: it.category }), h('span', { text: 'Posted ' + ago(it.created_at) })),
          h('div', { class: 'badges' }, badge(ITEM_STATUS, it.status), it.moderation !== 'approved' ? badge(MOD_STATUS, it.moderation) : null)),
        acts);
      const card = h('div', { class: 'mine reveal' }, head);
      if (it.moderation === 'pending') card.append(h('div', { class: 'noreq amber', text: 'A coordinator is reviewing this post. It will appear publicly once approved.' }));
      else if (it.moderation === 'rejected') card.append(h('div', { class: 'noreq red' }, h('b', { text: 'A coordinator asked for changes: ' }), it.moderation_note || 'Please update the details.'));
      else if (!active.length) card.append(h('div', { class: 'noreq', text: it.status === 'available' ? 'No requests yet. Organisations can see this item on the home page.' : 'No active requests.' }));
      if (active.length) card.append(h('div', { class: 'reqs' }, h('h4', { text: 'Requests for this item' }), active.map((r) => requestBox(r, reload))));
      list.append(card);
    });
  }

  function drawOrg(requests) {
    if (!requests.length) { list.append(emptyState('No requests yet', 'Find an item your people need and tap Request.', h('a', { class: 'btn', href: '#/', text: 'Browse items' }))); return; }
    if (u.org && !u.org.verified) list.append(h('div', { class: 'locked' }, 'Your organisation is waiting for verification. A coordinator can approve your requests only after that.'));
    requests.forEach((r) => list.append(h('div', { class: 'mine reveal' },
      h('div', { class: 'mine-head' }, h('div', { class: 'thumb' }, r.item_image ? h('img', { src: r.item_image, alt: r.item_title }) : null),
        h('div', {}, h('h3', { text: r.item_title }), h('div', { class: 'meta' }, h('span', { text: r.item_quantity + ' pieces' }), h('span', { text: r.item_city }), h('span', { text: 'Sent ' + ago(r.created_at) }))),
        h('div', { class: 'acts' }, h('a', { class: 'btn small', href: '#/request/' + r.id, text: ['approved', 'completed'].includes(r.status) ? 'Open chat' : 'View' }))),
      h('div', { class: 'reqs' }, stepper(r),
        r.status === 'approved' ? [handoverChips(r), handoverButton(r, reload)] : null,
        r.status === 'completed' && !r.thanks_note ? h('a', { class: 'btn sun small', href: '#/request/' + r.id, text: 'Say thank you' }) : null,
        r.coordinator_note ? h('div', { class: 'meta', text: 'Coordinator note: ' + r.coordinator_note }) : null))));
  }

  function requestBox(r, after) {
    const box = h('div', { class: 'reqbox' },
      h('div', { class: 'row' }, h('div', { class: 'who-o' }, avatar(r.org_name), h('div', { style: 'min-width:0' }, h('div', { text: r.org_name }), h('div', { class: 'meta' }, h('span', { text: r.org_type }), h('span', { text: r.org_city })))),
        r.org_verified ? verifiedMark() : null),
      h('blockquote', { text: r.message }), stepper(r),
      r.status === 'approved' ? handoverChips(r) : null,
      r.status === 'pending' ? h('div', { class: 'meta', text: 'A coordinator is reviewing this request. You will see contact details after approval.' }) : null,
      h('div', { class: 'row' }, h('span', { class: 'meta', text: 'Requested ' + ago(r.created_at) }),
        h('div', { class: 'btnrow' },
          h('a', { class: 'btn small ' + (r.status === 'approved' ? '' : 'ghost'), href: '#/request/' + r.id, text: ['approved', 'completed'].includes(r.status) ? 'Open chat' : 'View' }),
          handoverButton(r, after))));
    return box;
  }

  async function removeItem(it) {
    if (!(await confirmDialog({ title: 'Remove "' + it.title + '"?', body: 'It will disappear from the public list.', confirmText: 'Remove item', danger: true }))) return;
    try { await api('/api/items/' + it.id, { method: 'DELETE' }); toast('Item removed.'); reload(); } catch (ex) { toast(ex.message, true); }
  }
  function editItem(it) {
    let close = () => {};
    const form = itemForm({ item: it, onCancel: () => close(), onDone: async () => { close(); toast('Saved. A coordinator will review the changes.'); await reload(); } });
    form.classList.add('pad');
    close = openModal(h('div', { class: 'auth' }, h('h2', { text: 'Edit item', style: 'font-size:1.5rem' }), form), { label: 'Edit item' });
  }

  try { await load(true); } catch (ex) { list.replaceChildren(emptyState('Could not load', ex.message)); return; }
  S.refresh = async () => { if (!isTyping(main) && !document.querySelector('.scrim')) await load(false); };
}
