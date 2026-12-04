import { $, h, fill, icon, debounce } from '../lib/dom.js';
import { api } from '../lib/api.js';
import { S } from '../lib/state.js';
import { itemCard, watchReveals, countUp, photo, avatar, emptyState } from '../components.js';
import { heroScene } from '../scene.js';
import { openItem } from './item.js';

const PAGE = 12;

export async function viewHome(main) {
  const statEls = {};
  const stat = (key, label) => h('div', { class: 'stat' }, (statEls[key] = h('b', { text: '0' })), h('span', { text: label }));

  const hero = h('section', { class: 'hero' },
    h('div', { class: 'wrap' },
      h('div', {},
        h('div', { class: 'eyebrow' }, h('i'), 'Free to use. Every request is reviewed.'),
        h('h1', {}, 'Old things.', h('br'), h('em', { text: 'New hope.' })),
        h('p', { class: 'lead', text: 'Post the bags, books, bottles and clothes you no longer use. Orphanages, schools and care homes request what they need, and a coordinator connects you both.' }),
        h('div', { class: 'cta' },
          h('a', { class: 'btn sun', href: '#/give', text: 'Give an item' }),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => $('#browse').scrollIntoView({ behavior: 'smooth' }), text: 'Browse items' }))),
      heroScene()),
    h('div', { class: 'wrap stats' },
      stat('available', 'Items waiting for a home'), stat('handedOver', 'Items handed over'),
      stat('organizations', 'Verified organisations'), stat('donors', 'Generous donors')));

  const steps = h('section', { class: 'block' }, h('div', { class: 'wrap' },
    h('div', { class: 'head' }, h('div', {}, h('h2', { text: 'How ShareCare works' }), h('p', { text: 'Four simple steps from your cupboard to a child, a student or an elder.' }))),
    h('div', { class: 'steps four' }, [
      ['1', 'Post with a photo', 'Add what you give, how many, the condition and your city. A coordinator checks it quickly.'],
      ['2', 'Organisations request', 'Verified organisations send a short message about who will use the item.'],
      ['3', 'Coordinator connects', 'The best match is approved. Only then do you both see contact details and can chat.'],
      ['4', 'Both confirm hand over', 'The donor and the organisation each confirm. Then a thank-you story can be shared.'],
    ].map(([n, t, d]) => h('div', { class: 'step reveal' }, h('div', { class: 'n', text: n }), h('h3', { text: t }), h('p', { text: d }))))));

  /* ----- browse ----- */
  const grid = h('div', { class: 'grid' }, [1, 2, 3, 4].map(() => h('div', { class: 'skeleton' })));
  const more = h('div', { class: 'more' });
  const count = h('div', { class: 'meta', 'aria-live': 'polite' });
  let category = 'All', q = '', loaded = 0, total = 0, seq = 0;
  const pills = h('div', { class: 'pills', role: 'group', 'aria-label': 'Categories' });
  const drawPills = () => pills.replaceChildren(...['All', ...S.config.categories].map((c) =>
    h('button', { class: 'pill-btn', type: 'button', 'aria-pressed': String(c === category), onclick: () => { category = c; drawPills(); load(true); }, text: c })));
  const search = h('input', { type: 'search', placeholder: 'Search items or city', 'aria-label': 'Search items', oninput: debounce((e) => { q = e.target.value; load(true); }, 250) });

  async function load(reset) {
    const mine = ++seq;
    if (reset) { loaded = 0; grid.replaceChildren(...[1, 2, 3, 4].map(() => h('div', { class: 'skeleton' }))); more.replaceChildren(); }
    try {
      const data = await api(`/api/items?category=${encodeURIComponent(category)}&q=${encodeURIComponent(q)}&limit=${PAGE}&offset=${loaded}`);
      if (mine !== seq) return;
      if (reset) grid.replaceChildren();
      total = data.total;
      loaded += data.items.length;
      if (!total) grid.append(h('div', { style: 'grid-column:1/-1' }, emptyState('Nothing here yet', 'Try another category, or be the first to share something.', h('a', { class: 'btn', href: '#/give', text: 'Give an item' }))));
      data.items.forEach((it) => grid.append(itemCard(it, openItem)));
      count.textContent = total ? `Showing ${loaded} of ${total} items` : '';
      fill(more, loaded < total ? h('button', { class: 'btn ghost', type: 'button', text: 'Load more', onclick: (e) => { e.currentTarget.disabled = true; load(false); } }) : null);
      watchReveals(grid);
    } catch (ex) {
      if (mine === seq) grid.replaceChildren(h('div', { style: 'grid-column:1/-1' }, emptyState('Could not load items', ex.message)));
    }
  }
  drawPills();

  const browse = h('section', { class: 'block', id: 'browse', style: 'padding-top:8px' }, h('div', { class: 'wrap' },
    h('div', { class: 'head' }, h('div', {}, h('h2', { text: 'Available now' }), h('p', { text: 'Tap an item to see details. Organisations can request it right away.' })), count),
    h('div', { class: 'filters' }, h('div', { class: 'search' }, icon('search'), search), pills), grid, more));

  const stories = h('section', { class: 'block stories', hidden: true });
  const band = h('section', { class: 'block', style: 'padding-top:0' }, h('div', { class: 'wrap' },
    h('div', { class: 'band' }, h('div', {}, h('h2', { text: 'Run a home, school or care centre?' }), h('p', { text: 'Join as an organisation, get verified, and request what your people need.' })),
      h('button', { class: 'btn sun', onclick: () => S.hooks.openAuth('register'), text: 'Register your organisation' }))));

  main.append(hero, steps, browse, stories, band);
  watchReveals(main);
  load(true);
  S.refresh = async () => { if (loaded <= PAGE && !q) await load(true); };

  api('/api/stats').then((s) => Object.entries(statEls).forEach(([k, el]) => countUp(el, s[k] || 0))).catch(() => {});
  api('/api/stories').then(({ stories: list }) => {
    if (!list.length) return;
    stories.hidden = false;
    stories.append(h('div', { class: 'wrap' },
      h('div', { class: 'head' }, h('div', {}, h('h2', { text: 'Stories of impact' }), h('p', { text: 'Notes from organisations after an item reached them. Donors appear by first name only.' }))),
      h('div', { class: 'story-grid' }, list.map((s) => h('figure', { class: 'story reveal' },
        photo(s, 'ph short'),
        h('blockquote', { text: '“' + s.thanks_note + '”' }),
        h('figcaption', {}, avatar(s.org_name), h('div', {}, h('b', { text: s.org_name }), h('div', { class: 'meta', text: `${s.quantity} × ${s.title} · from ${s.donor_name}` }))))))));
    watchReveals(stories);
  }).catch(() => {});
}
