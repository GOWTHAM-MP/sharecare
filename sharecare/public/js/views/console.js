import { h, icon, ago, shake, isTyping, debounce, fill } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S } from '../lib/state.js';
import { page, pageHead, emptyState, skeletons, toast, badge, ITEM_STATUS, REQ_STATUS, MOD_STATUS, avatar, verifiedMark, unverifiedMark, confirmDialog, openModal } from '../components.js';

const TABS = [['requests', 'Requests', '/console'], ['items', 'Items', '/console/items'], ['orgs', 'Organisations', '/console/orgs'], ['team', 'Team', '/console/team']];

export async function viewConsole(main, sub) {
  const u = S.user;
  if (!u || u.role !== 'coordinator') {
    main.append(page(emptyState('Coordinator access only', 'Log in with a coordinator account to manage requests.', h('button', { class: 'btn', onclick: () => S.hooks.openAuth('login'), text: 'Log in' }))));
    return;
  }
  let tab = TABS.some(([k]) => k === sub) ? sub : 'requests';
  let reqFilter = 'pending', itemFilter = 'pending', orgQuery = '', orgFilter = 'all';
  const tiles = h('div', { class: 'tiles' });
  const tabs = h('div', { class: 'tabs', role: 'tablist' });
  const body = h('div', { 'aria-live': 'polite' });
  let stats = null;
  main.append(page(pageHead('Coordinator console', 'Review posts, verify organisations, approve matches and keep hand overs moving.'), tiles, tabs, body));

  const n = (o, k) => (o && o[k]) || 0;
  async function drawTiles() {
    stats = await api('/api/admin/stats');
    const t = (cls, v, label, to) => h('a', { class: 'tile ' + cls, href: '#' + to }, h('b', { text: v }), h('span', { text: label }));
    tiles.replaceChildren(
      t('amber', n(stats.requests, 'pending'), 'Requests to review', '/console'),
      t('violet', stats.itemsToReview, 'Posts to review', '/console/items'),
      t('coral', stats.unverified, 'Organisations to verify', '/console/orgs'),
      t('', n(stats.requests, 'approved'), 'Approved, in progress', '/console'),
      t('blue', n(stats.requests, 'completed'), 'Handed over', '/console'));
    drawTabs();
  }
  function drawTabs() {
    const count = { requests: n(stats?.requests, 'pending'), items: stats?.itemsToReview || 0, orgs: stats?.unverified || 0 };
    tabs.replaceChildren(...TABS.map(([k, l, path]) => h('a', { role: 'tab', href: '#' + path, 'aria-selected': String(tab === k), class: 'tabbtn' }, l, count[k] ? h('span', { class: 'count', text: count[k] }) : null)));
  }

  const rowThumb = (it) => h('div', { class: 'thumb sm' }, it.image ? h('img', { src: it.image, alt: '' }) : null);
  const pills = (options, current, set) => h('div', { class: 'pills', role: 'group' }, options.map(([k, l]) => h('button', { class: 'pill-btn', type: 'button', 'aria-pressed': String(current === k), onclick: () => set(k), text: l })));

  /* ----- requests ----- */
  async function drawRequests() {
    const { requests } = await api('/api/requests?status=' + reqFilter);
    const list = h('div', { class: 'stack' });
    if (!requests.length) list.append(emptyState('All caught up', 'No requests in this view.'));
    requests.forEach((r) => list.append(h('div', { class: 'row-card' },
      h('div', { class: 'info' }, h('h3', { text: r.item_title }),
        h('div', { class: 'meta' }, h('span', { text: r.org_name }), r.org_verified ? verifiedMark() : unverifiedMark(), h('span', { text: ago(r.updated_at) })),
        h('p', { class: 'meta quote', text: '“' + r.message + '”' })),
      h('div', { class: 'btnrow' }, badge(REQ_STATUS, r.status), h('a', { class: 'btn small', href: '#/request/' + r.id, text: r.status === 'pending' ? 'Review' : 'Open' })))));
    body.replaceChildren(pills([['pending', 'To review'], ['approved', 'Approved'], ['completed', 'Handed over'], ['rejected', 'Declined'], ['all', 'All']], reqFilter, (k) => { reqFilter = k; draw(); }), list);
  }

  /* ----- items (review queue) ----- */
  async function drawItems() {
    const { items } = await api('/api/admin/items');
    const shown = items.filter((i) => itemFilter === 'all' || i.moderation === itemFilter);
    const list = h('div', { class: 'stack' });
    if (!shown.length) list.append(emptyState(itemFilter === 'pending' ? 'No posts waiting' : 'Nothing here', itemFilter === 'pending' ? 'New posts from donors will appear here for review.' : ''));
    shown.forEach((it) => list.append(h('div', { class: 'row-card' },
      h('div', { class: 'media' }, rowThumb(it), h('div', { class: 'info' }, h('h3', { text: it.title }),
        h('div', { class: 'meta' }, h('span', { text: it.quantity + ' pcs' }), h('span', { text: it.category }), h('span', { text: it.condition }), h('span', { text: it.city }), h('span', { text: 'by ' + it.donor_name })),
        it.description ? h('p', { class: 'meta', text: it.description }) : null,
        it.moderation_note ? h('p', { class: 'meta', text: 'Note: ' + it.moderation_note }) : null)),
      h('div', { class: 'btnrow' }, badge(MOD_STATUS, it.moderation), badge(ITEM_STATUS, it.status),
        it.moderation !== 'approved' ? h('button', { class: 'btn small', onclick: () => moderate(it, 'approve'), text: 'Approve' }) : null,
        it.moderation !== 'rejected' && it.status === 'available' ? h('button', { class: 'btn danger small', onclick: () => moderate(it, 'reject'), text: 'Ask for changes' }) : null,
        it.status !== 'handed_over' ? h('button', { class: 'btn ghost small', onclick: () => removeItem(it), text: 'Remove' }) : null))));
    body.replaceChildren(pills([['pending', 'To review (' + items.filter((i) => i.moderation === 'pending').length + ')'], ['approved', 'Approved'], ['rejected', 'Needs changes'], ['all', 'All']], itemFilter, (k) => { itemFilter = k; draw(); }), list);
  }
  async function moderate(it, decision) {
    let note = '';
    if (decision === 'reject') {
      note = await confirmDialog({ title: 'Ask the donor for changes', body: 'The donor sees this note and can edit and resubmit.', confirmText: 'Send note',
        field: { label: 'What should change?', multiline: true, required: 'Please tell the donor what to fix.', placeholder: 'e.g. The photo is blurry. Please add a clearer one.' } });
      if (!note) return;
    }
    try { await api('/api/admin/items/' + it.id + '/moderate', { method: 'POST', body: { decision, note } }); toast(decision === 'approve' ? 'Approved. It is now public.' : 'Donor notified.'); await drawTiles(); draw(); }
    catch (ex) { toast(ex.message, true); }
  }
  async function removeItem(it) {
    if (!(await confirmDialog({ title: 'Remove "' + it.title + '"?', body: 'Any open requests for it will be closed.', confirmText: 'Remove item', danger: true }))) return;
    try { await api('/api/items/' + it.id, { method: 'DELETE' }); toast('Item removed.'); await drawTiles(); draw(); } catch (ex) { toast(ex.message, true); }
  }

  /* ----- organisations ----- */
  let orgs = null;
  function paintOrgs(listEl) {
    const q = orgQuery.trim().toLowerCase();
    const shown = orgs.filter((o) => (orgFilter === 'all' || (orgFilter === 'verified') === !!o.verified) && (!q || [o.org_name, o.city, o.org_type, o.contact_name, o.email].join(' ').toLowerCase().includes(q)));
    listEl.replaceChildren(...(shown.length ? shown.map((o) => h('div', { class: 'row-card' },
      h('div', { class: 'media' }, avatar(o.org_name), h('div', { class: 'info' }, h('h3', { text: o.org_name }),
        h('div', { class: 'meta' }, h('span', { text: o.org_type }), h('span', { text: o.city }), h('span', { text: o.contact_name + ' · ' + o.phone }), h('span', { text: o.email })),
        h('p', { class: 'meta', text: o.about }))),
      h('div', { class: 'btnrow' }, o.verified ? verifiedMark() : unverifiedMark(),
        o.has_document ? h('a', { class: 'btn ghost small', href: '/api/admin/organizations/' + o.id + '/document', target: '_blank', rel: 'noopener' }, icon('file'), 'View proof') : h('span', { class: 'badge grey', text: 'No document' }),
        h('button', { class: 'btn small ' + (o.verified ? 'danger' : ''), onclick: () => toggleVerify(o), text: o.verified ? 'Remove tick' : 'Verify' }))))
      : [emptyState('No organisations match', '')]));
  }
  async function drawOrgs() {
    orgs = (await api('/api/admin/organizations')).organizations;
    const list = h('div', { class: 'stack' });
    const search = h('input', { type: 'search', placeholder: 'Search by name, city, contact or email', 'aria-label': 'Search organisations', value: orgQuery, oninput: debounce((e) => { orgQuery = e.target.value; paintOrgs(list); }, 150) });
    paintOrgs(list);
    body.replaceChildren(h('div', { class: 'filters' }, h('div', { class: 'search' }, icon('search'), search),
      pills([['all', 'All'], ['unverified', 'To verify'], ['verified', 'Verified']], orgFilter, (k) => { orgFilter = k; draw(); })), list);
  }
  async function toggleVerify(o) {
    if (o.verified && !(await confirmDialog({ title: 'Remove verification?', body: o.org_name + ' will not be able to receive new approvals until verified again.', confirmText: 'Remove tick', danger: true }))) return;
    try { await api('/api/admin/organizations/' + o.id + '/verify', { method: 'POST', body: { verified: !o.verified } }); toast(o.verified ? 'Verification removed.' : o.org_name + ' is now verified.'); await drawTiles(); draw(); }
    catch (ex) { toast(ex.message, true); }
  }

  /* ----- team ----- */
  async function drawTeam() {
    const { team } = await api('/api/admin/team');
    const f = {};
    const fld = (k, label, attrs) => h('label', { class: 'f', for: 't_' + k }, label, (f[k] = h('input', { id: 't_' + k, required: true, ...attrs })));
    const err = h('div', { class: 'err', hidden: true, role: 'alert' });
    const form = h('form', { class: 'form panel', novalidate: true, onsubmit: async (e) => {
      e.preventDefault(); err.hidden = true;
      try { await api('/api/admin/team', { method: 'POST', body: Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])) }); toast('Coordinator added.'); draw(); }
      catch (ex) { fill(err, ex.message); err.hidden = false; shake(form); }
    } }, h('h3', { text: 'Add a coordinator' }), h('div', { class: 'two' }, fld('name', 'Name', { maxlength: 60 }), fld('email', 'Email', { type: 'email' })),
      h('div', { class: 'two' }, fld('phone', 'Phone', { type: 'tel' }), fld('city', 'City', { maxlength: 60 })),
      fld('password', 'Temporary password', { type: 'password', minlength: 8, autocomplete: 'new-password' }), err, h('button', { class: 'btn', type: 'submit', text: 'Add coordinator' }));
    body.replaceChildren(h('div', { class: 'give-grid' }, h('div', { class: 'stack' }, team.map((t) => h('div', { class: 'row-card' }, h('div', { class: 'media' }, avatar(t.name), h('div', {}, h('h3', { text: t.name }), h('div', { class: 'meta' }, h('span', { text: t.email }), h('span', { text: t.city }))))))), form));
  }

  async function draw() {
    drawTabs();
    try { await ({ requests: drawRequests, items: drawItems, orgs: drawOrgs, team: drawTeam }[tab])(); }
    catch (ex) { body.replaceChildren(emptyState('Could not load', ex.message)); }
  }

  body.replaceChildren(...skeletons(1, 120));
  await drawTiles().catch(() => {});
  await draw();
  // Background refresh keeps counts and lists live, but never while a form is being used.
  S.refresh = async () => { if (document.querySelector('.scrim') || (tab === 'team') || isTyping(main)) { drawTiles().catch(() => {}); return; } await drawTiles().catch(() => {}); await draw(); };
}
