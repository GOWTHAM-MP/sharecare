'use strict';
// First start: creates the coordinator account and, unless SEED_DEMO=0, friendly demo data.
const config = require('./config');
const log = require('./log');
const { db, tx } = require('./db');
const { hashPassword } = require('./auth');

const DEMO_PASSWORD = 'Demo@1234';
const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString();

function user(role, name, email, password, phone, city, createdAt) {
  const info = db.prepare('INSERT INTO users (role, name, email, password_hash, phone, city, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(role, name, email, hashPassword(password), phone, city, createdAt);
  return Number(info.lastInsertRowid);
}

function org(userId, name, type, city, about, verified, createdAt) {
  db.prepare('INSERT INTO organizations (user_id, org_name, org_type, city, about, verified, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(userId, name, type, city, about, verified, createdAt);
}

function item(donorId, title, category, quantity, condition, city, description, image, status, createdAt, moderation = 'approved') {
  const info = db.prepare(`INSERT INTO items (donor_id, title, category, quantity, condition, city, description, image, status, moderation, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(donorId, title, category, quantity, condition, city, description, image, status, moderation, createdAt);
  return Number(info.lastInsertRowid);
}

function request(itemId, orgUserId, message, status, coordinatorId, note, createdAt, extra = {}) {
  const info = db.prepare(`INSERT INTO requests (item_id, org_user_id, message, status, coordinator_id, coordinator_note, created_at, updated_at,
      donor_confirmed_at, org_confirmed_at, thanks_note) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(itemId, orgUserId, message, status, coordinatorId, note, createdAt, extra.updatedAt || createdAt,
      extra.donorAt || null, extra.orgAt || null, extra.thanks || null);
  return Number(info.lastInsertRowid);
}

function message(requestId, senderId, kind, body, createdAt) {
  db.prepare('INSERT INTO messages (request_id, sender_id, kind, body, created_at) VALUES (?,?,?,?,?)').run(requestId, senderId, kind, body, createdAt);
}

function bell(userId, type, title, body, link, createdAt, read = false) {
  db.prepare('INSERT INTO notifications (user_id, type, title, body, link, read_at, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(userId, type, title, body, link, read ? createdAt : null, createdAt);
}

function seedIfEmpty() {
  if (db.prepare('SELECT COUNT(*) n FROM users').get().n > 0) return;

  tx(() => {
    const coord = user('coordinator', 'Meera Sundar', config.adminEmail, config.adminPassword, '+91 98400 11122', 'Chennai', ago(900));
    if (!config.seedDemo) return;

    const arun = user('donor', 'Arun Kumar', 'arun@sharecare.demo', DEMO_PASSWORD, '+91 98410 22233', 'Chennai', ago(800));
    const priya = user('donor', 'Priya Nair', 'priya@sharecare.demo', DEMO_PASSWORD, '+91 98420 33344', 'Coimbatore', ago(760));

    const anbu = user('organization', 'Lakshmi Devi', 'anbuillam@sharecare.demo', DEMO_PASSWORD, '+91 98430 44455', 'Chennai', ago(700));
    org(anbu, 'Anbu Illam Children’s Home', 'Orphanage', 'Chennai', 'Home for 42 children aged 5 to 17. We always need books, bags and school supplies.', 1, ago(700));
    const hope = user('organization', 'Ramesh Babu', 'hopetrust@sharecare.demo', DEMO_PASSWORD, '+91 98440 55566', 'Madurai', ago(690));
    org(hope, 'Hope Trust Elders Care', 'Old age home', 'Madurai', 'Care home for 30 elders. Clothes, blankets and kitchen items help us the most.', 1, ago(690));
    const sunrise = user('organization', 'Fatima Begum', 'sunrise@sharecare.demo', DEMO_PASSWORD, '+91 98450 66677', 'Chennai', ago(680));
    org(sunrise, 'Sunrise Learning Centre', 'School', 'Chennai', 'Free evening classes for 120 children from nearby communities.', 1, ago(680));
    const leaf = user('organization', 'Karthik S', 'greenleaf@sharecare.demo', DEMO_PASSWORD, '+91 98460 77788', 'Tiruchirappalli', ago(20));
    org(leaf, 'Green Leaf Foundation', 'NGO', 'Tiruchirappalli', 'New NGO supporting rural families. Waiting for verification.', 0, ago(20));

    const clothes = item(arun, 'Winter clothes for adults', 'Clothes', 12, 'Good', 'Chennai',
      'Washed and folded. Sweaters, shirts and two jackets. Adult sizes M and L.', '/img/demo-clothes.svg', 'handed_over', ago(600));
    const books = item(arun, 'School books, classes 6 to 10', 'Books', 25, 'Good', 'Chennai',
      'Tamil Nadu state board textbooks and notebooks with a few blank pages left.', '/img/demo-books.svg', 'available', ago(300));
    const bag = item(priya, 'Blue school backpack', 'Bags', 3, 'Like new', 'Coimbatore',
      'Three strong backpacks with two zips each. Used for one year only.', '/img/demo-bag.svg', 'reserved', ago(200));
    item(priya, 'Steel water bottles', 'Bottles', 8, 'Good', 'Coimbatore',
      'Eight 1 litre steel bottles. Cleaned and ready to use.', '/img/demo-bottles.svg', 'available', ago(120));
    item(arun, 'Soft toys and a teddy bear', 'Toys', 6, 'Good', 'Chennai',
      'Clean soft toys for small children. Washed last week.', '/img/demo-toys.svg', 'available', ago(90));
    item(priya, 'Notebooks and geometry boxes', 'Stationery', 20, 'Like new', 'Coimbatore',
      'Unused notebooks, pencils and 5 geometry boxes.', '/img/demo-stationery.svg', 'available', ago(60));
    item(arun, 'Kids school shoes, sizes 3 to 6', 'Footwear', 4, 'Good', 'Chennai',
      'Four pairs of black school shoes in good shape.', '/img/demo-shoes.svg', 'available', ago(30));
    item(priya, 'Steel plates and cooking utensils', 'Kitchen', 15, 'Good', 'Coimbatore',
      'Plates, tumblers and two cooking pots. Suitable for a hostel or care home.', '/img/demo-utensils.svg', 'available', ago(12));
    const storybooks = item(priya, 'Story books for young readers', 'Books', 18, 'Good', 'Coimbatore',
      'Colourful Tamil and English story books for ages 6 to 12.', '/img/demo-books.svg', 'handed_over', ago(500));
    item(priya, 'Winter blankets', 'Clothes', 5, 'Good', 'Coimbatore',
      'Five thick blankets, washed. Waiting for review.', '/img/demo-clothes.svg', 'available', ago(3), 'pending');

    // 1. Pending request on the books (coordinator has to review it)
    const r1 = request(books, anbu, 'We teach 30 children in classes 6 to 10 every evening. These books would go straight into our study room.', 'pending', null, null, ago(40));
    message(r1, null, 'system', 'Request sent. A coordinator will review it soon.', ago(40));

    // 2. Approved request on the bags. The donor already confirmed, the school has not yet.
    const r2 = request(bag, sunrise, 'Three of our students walk to school with plastic covers. Backpacks would help them a lot.', 'approved', coord, 'Verified organisation. Good match.', ago(150), { donorAt: ago(30), updatedAt: ago(30) });
    message(r2, null, 'system', 'Request sent. A coordinator will review it soon.', ago(150));
    message(r2, coord, 'system', 'Approved by coordinator Meera Sundar. Contact details are now visible. Please arrange pickup or courier here.', ago(140));
    message(r2, priya, 'user', 'Hi! The bags are ready. I can courier them or you can collect from Coimbatore.', ago(135));
    message(r2, sunrise, 'user', 'Thank you so much. Courier to our centre in Chennai works. We will pay the charges.', ago(130));
    message(r2, priya, 'system', 'The donor confirmed the item was handed over. Waiting for the organisation to confirm it was received.', ago(30));

    // 3 and 4. Completed hand overs with thank-you notes (shown as stories on the home page)
    const r3 = request(clothes, hope, 'Our elders need warm clothes for the cold season. Many only have thin shirts.', 'completed', coord, 'Approved.', ago(580),
      { donorAt: ago(520), orgAt: ago(515), updatedAt: ago(500), thanks: 'Our elders loved the warm jackets. Some wore them to bed the same night. Thank you so much!' });
    message(r3, null, 'system', 'Request sent. A coordinator will review it soon.', ago(580));
    message(r3, coord, 'system', 'Approved by coordinator Meera Sundar. Contact details are now visible. Please arrange pickup or courier here.', ago(570));
    message(r3, arun, 'user', 'I will drop the bundle at the Madurai bus stand courier counter tomorrow.', ago(560));
    message(r3, hope, 'user', 'Received with thanks. The elders loved the jackets!', ago(520));
    message(r3, null, 'system', 'Both sides confirmed the hand over. Thank you for sharing!', ago(515));

    const r4 = request(storybooks, anbu, 'Our children read in the evening hall. Story books would make that hour special.', 'completed', coord, 'Approved.', ago(480),
      { donorAt: ago(430), orgAt: ago(428), updatedAt: ago(420), thanks: 'The children finished the first book in one evening and asked for more. Thank you!' });
    message(r4, null, 'system', 'Request sent. A coordinator will review it soon.', ago(480));
    message(r4, null, 'system', 'Both sides confirmed the hand over. Thank you for sharing!', ago(428));

    // Bell notifications so each demo account has something to look at on first run
    bell(arun, 'request_new', 'Someone asked for your item', 'Anbu Illam Children’s Home requested "School books, classes 6 to 10".', `/request/${r1}`, ago(40));
    bell(coord, 'request_new', 'New request to review', 'Anbu Illam Children’s Home requested "School books, classes 6 to 10".', `/request/${r1}`, ago(40));
    bell(coord, 'item_pending', 'New item to review', 'Priya posted "Winter blankets".', '/console/items', ago(3));
    bell(coord, 'org_registered', 'New organisation to verify', 'Green Leaf Foundation registered and is waiting for verification.', '/console/orgs', ago(20));
    bell(sunrise, 'handover_confirm', 'Please confirm you received it', 'Priya says "Blue school backpack" was handed over. Confirm if you have it.', `/request/${r2}`, ago(30));
    bell(hope, 'thanks', 'Welcome to ShareCare', 'Your organisation is verified. Browse items and send requests.', '/', ago(690), true);
    bell(priya, 'thanks', 'Anbu Illam Children’s Home said thank you', 'The children finished the first book in one evening and asked for more. Thank you!', `/request/${r4}`, ago(420), true);
  });

  log.info(config.seedDemo ? 'Created the coordinator account and demo data.' : 'Created the coordinator account.');
}

module.exports = { seedIfEmpty };
