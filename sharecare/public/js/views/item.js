// Item detail modal, plus the form used both to post a new item and to edit one.
import { h, fill, icon, ago, shake, resizeImage } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S } from '../lib/state.js';
import { openModal, toast, hearts, badge, ITEM_STATUS, photo, confirmDialog } from '../components.js';

export function openItem(item) {
  const u = S.user;
  const side = h('div', { class: 'txt' },
    h('div', {}, badge(ITEM_STATUS, item.status)),
    h('h2', { text: item.title }),
    h('div', { class: 'meta' }, h('span', { text: item.quantity + (item.quantity === 1 ? ' piece' : ' pieces') }), h('span', { text: item.category }), h('span', { text: item.condition }), h('span', { text: item.city })),
    item.description ? h('p', { text: item.description }) : null,
    h('div', { class: 'meta', text: 'Shared by ' + item.donor_name + ' · ' + ago(item.created_at) }));
  let close = () => {};

  if (item.status !== 'available') {
    side.append(h('div', { class: 'locked' }, icon('lock'), 'This item is already reserved for an organisation.'));
  } else if (!u) {
    side.append(h('button', { class: 'btn', onclick: () => { close(); S.hooks.openAuth('login', 'Log in as an organisation to request this item.'); }, text: 'Log in to request' }),
      h('div', { class: 'meta', text: 'Organisations such as orphanages, schools and care homes can request items.' }));
  } else if (u.role === 'organization') {
    const msg = h('textarea', { id: 'reqMsg', maxlength: 400, placeholder: 'Tell the donor who will use this and how it will help.' });
    const err = h('div', { class: 'err', hidden: true, role: 'alert' });
    const send = h('button', { class: 'btn sun', type: 'submit', text: 'Send request' });
    const form = h('form', { class: 'form', onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true; send.disabled = true;
      try {
        await api('/api/requests', { method: 'POST', body: { item_id: item.id, message: msg.value } });
        close(); hearts(); toast('Request sent. A coordinator will review it soon.');
        location.hash = '#/my';
      } catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); send.disabled = false; }
    } }, h('label', { class: 'f', for: 'reqMsg' }, 'Your message', msg), err, send);
    side.append(form);
  } else if (u.role === 'donor') {
    side.append(h('div', { class: 'locked' }, icon('lock'), 'Only organisations can request items. Log in with an organisation account to try it.'));
  } else {
    side.append(h('button', { class: 'btn danger', onclick: async () => {
      if (!(await confirmDialog({ title: 'Remove this item?', body: 'It disappears from the public list. The donor is not told automatically.', confirmText: 'Remove item', danger: true }))) return;
      try { await api('/api/items/' + item.id, { method: 'DELETE' }); close(); toast('Item removed.'); S.hooks.render(); } catch (ex) { toast(ex.message, true); }
    }, text: 'Remove this item' }));
  }
  close = openModal(h('div', { class: 'item-modal' }, photo(item, 'big'), side), { label: item.title });
}

/**
 * Form for posting or editing an item.
 * `item` is set when editing. `onDone(item)` is called after the server accepts.
 */
export function itemForm({ item = null, onDone, onCancel }) {
  const u = S.user;
  const editing = !!item;
  let imageData; // undefined = unchanged, string = new photo
  const hasPhoto = !!item?.image;
  const preview = h('div', { class: 'drop', tabindex: 0, role: 'button', 'aria-label': 'Add or change the photo' });
  const showPreview = (src) => fill(preview, src ? [h('img', { src, alt: 'Selected photo' }), h('span', { text: 'Tap to change the photo' })]
    : [icon('camera'), h('b', { text: 'Add a photo' }), h('span', { text: 'Tap to choose. JPEG or PNG.' })]);
  showPreview(hasPhoto ? item.image : null);
  const file = h('input', { type: 'file', accept: 'image/*', class: 'sr', tabindex: -1, 'aria-hidden': 'true' });
  const pick = () => file.click();
  preview.addEventListener('click', pick);
  preview.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    try { imageData = await resizeImage(file.files[0]); showPreview(imageData); } catch (ex) { toast(ex.message, true); }
  });

  const pre = editing ? 'e' : 'g';
  const f = {
    title: h('input', { id: pre + '_title', required: true, maxlength: 80, value: item?.title || '', placeholder: 'e.g. School bags for children' }),
    category: h('select', { id: pre + '_cat' }, S.config.categories.map((c) => h('option', { text: c, selected: c === item?.category }))),
    quantity: h('input', { id: pre + '_qty', type: 'number', min: 1, max: 999, value: item?.quantity || 1, required: true }),
    condition: h('select', { id: pre + '_cond' }, S.config.conditions.map((c) => h('option', { text: c, selected: c === (item?.condition || 'Good') }))),
    city: h('input', { id: pre + '_city', required: true, maxlength: 60, value: item?.city || u.city || '' }),
    description: h('textarea', { id: pre + '_desc', maxlength: 300, value: item?.description || '', placeholder: 'Sizes, brand, what is included, pickup or courier options.' }),
  };
  const err = h('div', { class: 'err', hidden: true, role: 'alert' });
  const label = editing ? 'Save and send for review' : 'Post item';
  const go = h('button', { class: 'btn', type: 'submit', text: label });
  const form = h('form', { class: 'form', novalidate: true },
    h('label', { class: 'f', for: pre + '_title' }, 'What are you giving?', f.title),
    h('div', { class: 'two' }, h('label', { class: 'f', for: pre + '_cat' }, 'Category', f.category), h('label', { class: 'f', for: pre + '_qty' }, 'How many pieces?', f.quantity)),
    h('div', { class: 'two' }, h('label', { class: 'f', for: pre + '_cond' }, 'Condition', f.condition), h('label', { class: 'f', for: pre + '_city' }, 'City', f.city)),
    h('label', { class: 'f', for: pre + '_desc' }, h('span', {}, 'Details ', h('small', { text: '(optional)' })), f.description),
    h('div', { class: 'f' }, h('span', { class: 'lbl', text: 'Photo' }), preview, file),
    S.config.moderation ? h('div', { class: 'meta', text: 'A coordinator quickly checks every post before it appears publicly.' }) : null,
    err,
    h('div', { class: 'row end' }, onCancel ? h('button', { class: 'btn ghost', type: 'button', onclick: onCancel, text: 'Cancel' }) : null, go));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true; go.disabled = true; go.textContent = 'Saving...';
    const body = { title: f.title.value, category: f.category.value, quantity: Number(f.quantity.value), condition: f.condition.value, city: f.city.value, description: f.description.value };
    if (imageData !== undefined) body.image = imageData;
    try {
      const out = await api(editing ? '/api/items/' + item.id : '/api/items', { method: editing ? 'PATCH' : 'POST', body });
      await onDone(out.item);
    } catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); go.disabled = false; go.textContent = label; }
  });
  return form;
}
