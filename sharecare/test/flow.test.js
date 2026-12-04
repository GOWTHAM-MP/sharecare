'use strict';
// End-to-end API tests. They run the real server against a throwaway database.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { setupEnv, makeClient, dataUrl, LOGINS } = require('./helpers');

const dir = setupEnv();
const { createApp } = require('../server');
const rate = require('../src/ratelimit');

let server, base;
const newClient = makeClient(() => base);

before(async () => {
  server = createApp();
  await new Promise((r) => server.listen(0, r));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

async function login(who) {
  const c = newClient();
  const res = await c('POST', '/api/login', LOGINS[who]);
  assert.equal(res.status, 200, `login ${who}`);
  return c;
}

test('the whole journey: post, review, request, approve, chat, both confirm, thanks, story', async () => {
  const [donor, org, coord] = await Promise.all([login('arun'), login('hope'), login('coordinator')]);

  // Donor posts. Moderation is on, so it is not public yet.
  const posted = await donor('POST', '/api/items', { title: 'Lunch boxes', category: 'Kitchen', quantity: 5, condition: 'Good', city: 'Chennai', description: '', image: dataUrl.jpeg() });
  assert.equal(posted.status, 201);
  const itemId = posted.data.item.id;
  assert.equal(posted.data.item.moderation, 'pending');
  assert.match(posted.data.item.image, /^\/uploads\/.+\.jpg$/);
  const publicBefore = (await newClient()('GET', '/api/items?limit=48')).data.items;
  assert.ok(!publicBefore.some((i) => i.id === itemId), 'pending items are hidden');

  // An organisation cannot request something that is not approved
  assert.equal((await org('POST', '/api/requests', { item_id: itemId, message: 'We would love to have these.' })).status, 400);

  // Coordinator approves the item. Donor is told.
  assert.equal((await coord('POST', `/api/admin/items/${itemId}/moderate`, { decision: 'approve' })).status, 200);
  const publicAfter = (await newClient()('GET', '/api/items?limit=48')).data.items;
  assert.ok(publicAfter.some((i) => i.id === itemId));
  const donorBell = (await donor('GET', '/api/notifications')).data;
  assert.ok(donorBell.notifications.some((n) => n.type === 'item_approved'));

  // Wrong roles are blocked
  assert.equal((await org('POST', '/api/items', { title: 'x' })).status, 403);
  assert.equal((await donor('POST', '/api/requests', { item_id: itemId, message: 'Please give us this item' })).status, 403);

  // Organisation requests it. Donor and coordinators get notifications.
  const made = await org('POST', '/api/requests', { item_id: itemId, message: 'We feed 40 elders every day and need these.' });
  assert.equal(made.status, 201);
  const rid = made.data.request.id;
  assert.equal((await org('POST', '/api/requests', { item_id: itemId, message: 'Asking again for the same item' })).status, 409);
  assert.ok((await donor('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'request_new' && n.link === `/request/${rid}`));
  assert.ok((await coord('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'request_new' && n.link === `/request/${rid}`));

  // Contacts hidden until approval
  let view = await donor('GET', '/api/requests/' + rid);
  assert.equal(view.data.contactsHidden, true);
  assert.equal(view.data.contacts.organization, undefined);

  // Only a coordinator approves
  assert.equal((await donor('POST', `/api/requests/${rid}/status`, { action: 'approve' })).status, 403);
  assert.equal((await coord('POST', `/api/requests/${rid}/status`, { action: 'approve', note: 'Looks good' })).status, 200);
  view = await org('GET', '/api/requests/' + rid);
  assert.equal(view.data.contactsHidden, false);
  assert.ok(view.data.contacts.donor.phone);
  assert.ok((await org('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'request_approved'));
  assert.equal((await donor('GET', '/api/my/items')).data.items.find((i) => i.id === itemId).status, 'reserved');

  // Chat works both ways and creates one coalesced bell entry per reader
  assert.equal((await donor('POST', `/api/requests/${rid}/messages`, { body: 'I can courier it on Monday.' })).status, 201);
  assert.equal((await donor('POST', `/api/requests/${rid}/messages`, { body: 'Does 10 am work?' })).status, 201);
  assert.equal((await org('POST', `/api/requests/${rid}/messages`, { body: 'Perfect, thank you!' })).status, 201);
  const msgs = await org('GET', `/api/requests/${rid}/messages`);
  assert.equal(msgs.data.messages.filter((m) => m.kind === 'user').length, 3);
  const orgMessageBells = (await org('GET', '/api/notifications')).data.notifications.filter((n) => n.type === 'message' && n.link === `/request/${rid}`);
  assert.equal(orgMessageBells.length, 1);

  // A stranger cannot read the request
  const stranger = await login('sunrise');
  assert.equal((await stranger('GET', '/api/requests/' + rid)).status, 403);

  // Two-way hand over: one side confirming is not enough
  assert.equal((await donor('POST', `/api/requests/${rid}/status`, { action: 'confirm' })).status, 200);
  assert.equal((await donor('POST', `/api/requests/${rid}/status`, { action: 'confirm' })).status, 400);
  view = await donor('GET', '/api/requests/' + rid);
  assert.equal(view.data.request.status, 'approved');
  assert.ok(view.data.request.donor_confirmed_at && !view.data.request.org_confirmed_at);
  assert.ok((await org('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'handover_confirm'));

  // Organisation cannot thank before it is complete
  assert.equal((await org('POST', `/api/requests/${rid}/thanks`, { note: 'Thank you so much!' })).status, 400);

  assert.equal((await org('POST', `/api/requests/${rid}/status`, { action: 'confirm' })).status, 200);
  view = await org('GET', '/api/requests/' + rid);
  assert.equal(view.data.request.status, 'completed');
  assert.equal((await donor('GET', '/api/items/' + itemId)).status, 404, 'handed over items leave the public list');
  assert.equal((await donor('GET', '/api/my/items')).data.items.find((i) => i.id === itemId).status, 'handed_over');

  // Thank-you note appears as a public story, once
  assert.equal((await org('POST', `/api/requests/${rid}/thanks`, { note: 'The elders enjoyed every lunch box.' })).status, 200);
  assert.equal((await org('POST', `/api/requests/${rid}/thanks`, { note: 'Sending the note twice.' })).status, 409);
  const stories = (await newClient()('GET', '/api/stories')).data.stories;
  assert.ok(stories.some((s) => s.title === 'Lunch boxes' && s.thanks_note.includes('lunch box')));
  assert.ok(stories.every((s) => !s.donor_name.includes(' ')), 'stories show first names only');
});

test('a coordinator can confirm for both sides', async () => {
  const [org, coord] = await Promise.all([login('sunrise'), login('coordinator')]);
  const list = (await org('GET', '/api/requests')).data.requests;
  const approved = list.find((r) => r.status === 'approved');
  assert.ok(approved, 'demo data has an approved request');
  assert.equal((await coord('POST', `/api/requests/${approved.id}/status`, { action: 'confirm' })).data.request.status, 'completed');
});

test('unverified organisations cannot be approved until verified', async () => {
  const [donor, org, coord] = await Promise.all([login('priya'), login('leaf'), login('coordinator')]);
  const item = (await donor('POST', '/api/items', { title: 'Extra blankets', category: 'Clothes', quantity: 2, condition: 'Good', city: 'Coimbatore' })).data.item;
  await coord('POST', `/api/admin/items/${item.id}/moderate`, { decision: 'approve' });
  const req = (await org('POST', '/api/requests', { item_id: item.id, message: 'We support rural families in winter.' })).data.request;
  assert.equal((await coord('POST', `/api/requests/${req.id}/status`, { action: 'approve' })).status, 400);
  const leaf = (await coord('GET', '/api/admin/organizations')).data.organizations.find((o) => o.org_name === 'Green Leaf Foundation');
  assert.equal((await coord('POST', `/api/admin/organizations/${leaf.id}/verify`, { verified: true })).status, 200);
  assert.ok((await org('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'org_verified'));
  assert.equal((await coord('POST', `/api/requests/${req.id}/status`, { action: 'approve' })).status, 200);
});

test('moderation: reject with a reason, edit, resubmit; editing is locked once requested', async () => {
  const [donor, org, coord] = await Promise.all([login('arun'), login('anbu'), login('coordinator')]);
  const item = (await donor('POST', '/api/items', { title: 'Old bag', category: 'Bags', quantity: 1, condition: 'Usable', city: 'Chennai' })).data.item;
  assert.equal((await coord('POST', `/api/admin/items/${item.id}/moderate`, { decision: 'reject' })).status, 400, 'a reason is required');
  assert.equal((await coord('POST', `/api/admin/items/${item.id}/moderate`, { decision: 'reject', note: 'Photo is missing' })).status, 200);
  let mine = (await donor('GET', '/api/my/items')).data.items.find((i) => i.id === item.id);
  assert.equal(mine.moderation, 'rejected');
  assert.equal(mine.moderation_note, 'Photo is missing');

  const edited = await donor('PATCH', `/api/items/${item.id}`, { title: 'Old backpack', category: 'Bags', quantity: 1, condition: 'Usable', city: 'Chennai', description: 'Zip works.', image: dataUrl.png() });
  assert.equal(edited.status, 200);
  assert.equal(edited.data.item.moderation, 'pending');
  assert.equal(edited.data.item.moderation_note, null);

  await coord('POST', `/api/admin/items/${item.id}/moderate`, { decision: 'approve' });
  assert.equal((await org('POST', '/api/requests', { item_id: item.id, message: 'Our students need bags like this.' })).status, 201);
  assert.equal((await donor('PATCH', `/api/items/${item.id}`, { title: 'Changed', category: 'Bags', quantity: 1, condition: 'Usable', city: 'Chennai' })).status, 409);
});

test('organisation sign-up needs a real document, which only coordinators can open', async () => {
  const c = newClient();
  const body = { role: 'organization', name: 'Divya R', email: 'divya@riverside.org', password: 'strong-pass-1', phone: '+91 90000 11111', city: 'Salem', org_name: 'Riverside Care Home', org_type: 'Old age home', about: 'A care home for 20 elders in Salem.' };
  assert.equal((await c('POST', '/api/register', body)).status, 400, 'document is required');
  assert.equal((await c('POST', '/api/register', { ...body, document: dataUrl.fakePng() })).status, 400, 'a fake file is rejected');
  const ok = await c('POST', '/api/register', { ...body, document: dataUrl.pdf() });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.user.org.has_document, true);
  assert.equal(ok.data.user.org.verified, false);

  const coord = await login('coordinator');
  assert.ok((await coord('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'org_registered'));
  const org = (await coord('GET', '/api/admin/organizations')).data.organizations.find((o) => o.org_name === 'Riverside Care Home');
  assert.equal(org.has_document, 1);
  const doc = await coord('GET', `/api/admin/organizations/${org.id}/document`);
  assert.equal(doc.status, 200);
  assert.equal(doc.headers.get('content-type'), 'application/pdf');
  assert.match(doc.headers.get('cache-control'), /no-store/);

  assert.equal((await c('GET', `/api/admin/organizations/${org.id}/document`)).status, 403, 'the organisation itself cannot download others');
  assert.equal((await (await login('arun'))('GET', `/api/admin/organizations/${org.id}/document`)).status, 403);
  const fileName = fs.readdirSync(dir + '/private')[0];
  assert.equal((await fetch(`${base}/uploads/${fileName}`)).status, 404, 'private files are never served as uploads');
});

test('registration validation and duplicate emails', async () => {
  const c = newClient();
  assert.equal((await c('POST', '/api/register', { role: 'donor', name: 'A', email: 'bad', password: '123', phone: 'x', city: '' })).status, 400);
  assert.equal((await c('POST', '/api/register', { role: 'donor', name: 'Test Donor', email: 'x@example.org', password: 'allletters', phone: '+91 90000 00000', city: 'Salem' })).status, 400, 'password needs a number');
  const ok = await c('POST', '/api/register', { role: 'donor', name: 'Test Donor', email: 'new.donor@example.org', password: 'longenough1', phone: '+91 90000 00000', city: 'Salem' });
  assert.equal(ok.status, 201);
  assert.equal((await c('GET', '/api/me')).data.user.role, 'donor');
  assert.equal((await newClient()('POST', '/api/register', { role: 'donor', name: 'Test Donor', email: 'NEW.donor@example.org', password: 'longenough1', phone: '+91 90000 00000', city: 'Salem' })).status, 409);
  assert.equal((await newClient()('GET', '/api/admin/stats')).status, 401);
});

test('notifications: summary, list, mark read', async () => {
  const coord = await login('coordinator');
  const s1 = (await coord('GET', '/api/notifications/summary')).data;
  assert.ok(s1.unread > 0 && s1.latest > 0);
  const first = (await coord('GET', '/api/notifications?limit=5')).data.notifications.find((n) => !n.read_at);
  await coord('POST', '/api/notifications/read', { id: first.id });
  assert.equal((await coord('GET', '/api/notifications/summary')).data.unread, s1.unread - 1);
  await coord('POST', '/api/notifications/read', { all: true });
  assert.equal((await coord('GET', '/api/notifications/summary')).data.unread, 0);
  assert.equal((await newClient()('GET', '/api/notifications/summary')).status, 401);
});

test('password reset by email link', async () => {
  const { db } = require('../src/db');
  const c = newClient();
  assert.equal((await c('POST', '/api/register', { role: 'donor', name: 'Reset Me', email: 'reset.me@example.org', password: 'oldpass123', phone: '+91 90000 22222', city: 'Erode' })).status, 201);
  assert.equal((await c('POST', '/api/forgot', { email: 'nobody@example.org' })).status, 200, 'same answer for unknown emails');
  assert.equal((await c('POST', '/api/forgot', { email: 'reset.me@example.org' })).status, 200);
  const mail = db.prepare("SELECT * FROM outbox WHERE to_email = 'reset.me@example.org' ORDER BY id DESC").get();
  const token = /#\/reset\/([a-f0-9]{64})/.exec(mail.body)[1];
  assert.ok(mail.body.includes('http://sharecare.test/#/reset/'));

  assert.equal((await c('POST', '/api/reset', { token: 'f'.repeat(64), password: 'newpass123' })).status, 400);
  assert.equal((await c('POST', '/api/reset', { token, password: 'short' })).status, 400);
  assert.equal((await c('POST', '/api/reset', { token, password: 'newpass123' })).status, 200);
  assert.equal((await c('POST', '/api/reset', { token, password: 'another123' })).status, 400, 'a link works once');
  assert.equal((await c('GET', '/api/me')).data.user, null, 'old sessions are signed out');
  assert.equal((await newClient()('POST', '/api/login', { email: 'reset.me@example.org', password: 'oldpass123' })).status, 401);
  assert.equal((await newClient()('POST', '/api/login', { email: 'reset.me@example.org', password: 'newpass123' })).status, 200);
});

test('profile, change password and delete account', async () => {
  const donor = await login('priya');
  const me = (await donor('GET', '/api/me')).data.user;
  const upd = await donor('PATCH', '/api/me', { name: 'Priya N', phone: '+91 98420 33344', city: 'Coimbatore', email_notifications: false });
  assert.equal(upd.data.user.name, 'Priya N');
  assert.equal(upd.data.user.email_notifications, false);
  assert.equal((await donor('POST', '/api/me/password', { current: 'wrong', next: 'Demo@12345' })).status, 400);
  assert.equal((await donor('POST', '/api/me/password', { current: LOGINS.priya.password, next: 'Demo@12345' })).status, 200);
  assert.equal((await donor('GET', '/api/me')).data.user.id, me.id, 'stays logged in after changing the password');

  // Deleting closes open requests and tells the organisation
  const org = await login('anbu');
  const item = (await donor('POST', '/api/items', { title: 'Last item', category: 'Toys', quantity: 2, condition: 'Good', city: 'Coimbatore' })).data.item;
  await (await login('coordinator'))('POST', `/api/admin/items/${item.id}/moderate`, { decision: 'approve' });
  const req = (await org('POST', '/api/requests', { item_id: item.id, message: 'Toys for our youngest children please.' })).data.request;
  assert.equal((await donor('DELETE', '/api/me', { password: 'wrong' })).status, 400);
  assert.equal((await donor('DELETE', '/api/me', { password: 'Demo@12345' })).status, 200);
  assert.equal((await newClient()('POST', '/api/login', { email: 'priya@sharecare.demo', password: 'Demo@12345' })).status, 401);
  assert.equal((await org('GET', '/api/requests/' + req.id)).data.request.status, 'cancelled');
  assert.ok((await org('GET', '/api/notifications')).data.notifications.some((n) => n.type === 'request_cancelled'));
  const lastCoordinator = await login('coordinator');
  assert.equal((await lastCoordinator('DELETE', '/api/me', { password: LOGINS.coordinator.password })).status, 400, 'the last coordinator cannot leave');
});

test('security: CSRF header, rate limits, path traversal, health', async () => {
  rate.reset();
  const raw = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(LOGINS.arun) });
  assert.equal(raw.status, 403, 'POST without the security header is refused');
  assert.ok((await fetch(base + '/api/items')).ok, 'reads do not need the header');

  const c = newClient();
  let last;
  for (let i = 0; i < 11; i += 1) last = await c('POST', '/api/login', { email: 'arun@sharecare.demo', password: 'wrong-' + i });
  assert.equal(last.status, 429);
  rate.reset();

  assert.notEqual((await fetch(base + '/..%2f..%2fetc/passwd')).status, 200);
  const health = await (await fetch(base + '/healthz')).json();
  assert.equal(health.ok, true);
  assert.equal(health.schema, health.latestSchema);
  const html = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(html.status, 200);
  assert.match(html.headers.get('content-security-policy'), /default-src 'self'/);
  const css = await fetch(base + '/css/app.css', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(css.headers.get('content-encoding'), 'gzip');
  assert.equal((await fetch(base + '/', { headers: { 'If-None-Match': html.headers.get('etag') } })).status, 304);
});
