'use strict';
// Generates the simple illustrated demo photos used by the seed data.
// Run: node scripts/make-demo-images.js
const fs = require('node:fs');
const path = require('node:path');

const out = path.join(__dirname, '..', 'public', 'img');
fs.mkdirSync(out, { recursive: true });

const frame = (bg1, bg2, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" role="img">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>
<filter id="s" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000" flood-opacity=".18"/></filter></defs>
<rect width="800" height="600" fill="url(#g)"/>
<ellipse cx="400" cy="500" rx="260" ry="26" fill="#000" opacity=".12"/>
${body}</svg>`;

const files = {
  'demo-clothes.svg': frame('#fde7c8', '#f7c98a', `
<g filter="url(#s)">
<path d="M250 190 L330 150 Q400 200 470 150 L550 190 L600 280 L535 305 L520 270 L520 470 Q520 490 500 490 L300 490 Q280 490 280 470 L280 270 L265 305 L200 280 Z" fill="#2f7d6d"/>
<path d="M330 150 Q400 200 470 150 L450 140 Q400 175 350 140 Z" fill="#1f5a4e"/>
<rect x="280" y="440" width="240" height="30" fill="#1f5a4e"/>
<path d="M300 330 h200 M300 365 h200 M300 400 h200" stroke="#3f9a87" stroke-width="10" opacity=".6"/>
</g>
<g filter="url(#s)" transform="translate(560 380) rotate(8)">
<rect x="0" y="0" width="170" height="110" rx="10" fill="#d9822b"/><rect x="0" y="0" width="170" height="26" rx="10" fill="#b86a1d"/>
<path d="M20 50 h130 M20 70 h130 M20 90 h130" stroke="#f3b36a" stroke-width="6"/></g>`),

  'demo-books.svg': frame('#dff1ea', '#a9d8c8', `
<g filter="url(#s)">
<rect x="190" y="400" width="420" height="52" rx="6" fill="#2f4858"/><rect x="190" y="400" width="420" height="12" fill="#3d6076"/>
<rect x="205" y="340" width="390" height="52" rx="6" fill="#d9822b"/><rect x="205" y="340" width="390" height="12" fill="#eaa04f"/>
<rect x="225" y="280" width="350" height="52" rx="6" fill="#0f766e"/><rect x="225" y="280" width="350" height="12" fill="#2a9a90"/>
<rect x="200" y="460" width="400" height="14" rx="4" fill="#1d2b36"/>
<g transform="translate(300 150) rotate(-6)"><rect width="150" height="120" rx="6" fill="#b3372f"/><rect x="14" y="14" width="122" height="14" fill="#f5d6d3" opacity=".9"/><rect x="14" y="40" width="80" height="8" fill="#f5d6d3" opacity=".6"/></g>
<g transform="translate(470 175) rotate(5)"><rect width="140" height="110" rx="6" fill="#4b6cb7"/><rect x="14" y="14" width="112" height="14" fill="#d6e0f5" opacity=".9"/><rect x="14" y="40" width="70" height="8" fill="#d6e0f5" opacity=".6"/></g>
<path d="M250 306 h300 M240 366 h320 M230 426 h340" stroke="#fff" stroke-width="4" opacity=".35"/>
</g>`),

  'demo-bag.svg': frame('#d7e9ff', '#9cc3f2', `
<g filter="url(#s)">
<path d="M330 190 Q330 110 400 110 Q470 110 470 190" fill="none" stroke="#1f4e8c" stroke-width="22" stroke-linecap="round"/>
<path d="M250 250 Q250 180 330 180 L470 180 Q550 180 550 250 L560 470 Q560 500 530 500 L270 500 Q240 500 240 470 Z" fill="#2f6fc4"/>
<path d="M250 250 Q250 180 330 180 L470 180 Q550 180 550 250 Z" fill="#3b82db"/>
<rect x="300" y="340" width="200" height="120" rx="16" fill="#1f4e8c"/>
<rect x="320" y="372" width="160" height="10" rx="5" fill="#9cc3f2"/>
<path d="M290 270 h220" stroke="#9cc3f2" stroke-width="8" stroke-linecap="round"/>
<circle cx="505" cy="270" r="13" fill="#d9822b"/>
<rect x="215" y="300" width="28" height="130" rx="14" fill="#1f4e8c"/><rect x="557" y="300" width="28" height="130" rx="14" fill="#1f4e8c"/>
</g>`),

  'demo-bottles.svg': frame('#e6f4f1', '#b8ddd5', `
<g filter="url(#s)">
<g transform="translate(210 120)"><rect x="40" y="0" width="60" height="50" rx="10" fill="#37474f"/><path d="M30 50 h80 q18 0 18 22 v250 q0 40 -40 40 h-36 q-40 0 -40 -40 v-250 q0 -22 18 -22z" fill="#90a4ae"/><rect x="20" y="130" width="100" height="90" fill="#0f766e"/><path d="M45 170 h50 M45 190 h50" stroke="#d6efe9" stroke-width="7" stroke-linecap="round"/><path d="M42 72 v240" stroke="#fff" stroke-width="8" opacity=".35" stroke-linecap="round"/></g>
<g transform="translate(360 150)"><rect x="40" y="0" width="60" height="46" rx="10" fill="#6b4a14"/><path d="M30 46 h80 q18 0 18 22 v240 q0 40 -40 40 h-36 q-40 0 -40 -40 v-240 q0 -22 18 -22z" fill="#cfd8dc"/><rect x="20" y="120" width="100" height="90" fill="#d9822b"/><path d="M45 160 h50 M45 180 h50" stroke="#fff3e0" stroke-width="7" stroke-linecap="round"/><path d="M42 68 v230" stroke="#fff" stroke-width="8" opacity=".5" stroke-linecap="round"/></g>
<g transform="translate(510 110)"><rect x="40" y="0" width="60" height="50" rx="10" fill="#1f4e8c"/><path d="M30 50 h80 q18 0 18 22 v260 q0 40 -40 40 h-36 q-40 0 -40 -40 v-260 q0 -22 18 -22z" fill="#b0bec5"/><rect x="20" y="140" width="100" height="90" fill="#3b82db"/><path d="M45 180 h50 M45 200 h50" stroke="#e3f0ff" stroke-width="7" stroke-linecap="round"/><path d="M42 72 v250" stroke="#fff" stroke-width="8" opacity=".4" stroke-linecap="round"/></g>
</g>`),

  'demo-toys.svg': frame('#ffe9d6', '#ffc89b', `
<g filter="url(#s)">
<circle cx="260" cy="190" r="48" fill="#a0673a"/><circle cx="228" cy="150" r="22" fill="#a0673a"/><circle cx="292" cy="150" r="22" fill="#a0673a"/>
<circle cx="228" cy="150" r="11" fill="#e3b58a"/><circle cx="292" cy="150" r="11" fill="#e3b58a"/>
<ellipse cx="260" cy="205" rx="22" ry="17" fill="#e3b58a"/><circle cx="260" cy="198" r="7" fill="#3b2415"/>
<circle cx="244" cy="178" r="6" fill="#3b2415"/><circle cx="276" cy="178" r="6" fill="#3b2415"/>
<ellipse cx="260" cy="330" rx="78" ry="95" fill="#a0673a"/><ellipse cx="260" cy="345" rx="48" ry="62" fill="#e3b58a"/>
<ellipse cx="170" cy="310" rx="26" ry="55" fill="#a0673a" transform="rotate(25 170 310)"/><ellipse cx="350" cy="310" rx="26" ry="55" fill="#a0673a" transform="rotate(-25 350 310)"/>
<ellipse cx="215" cy="430" rx="36" ry="30" fill="#a0673a"/><ellipse cx="305" cy="430" rx="36" ry="30" fill="#a0673a"/>
<path d="M232 252 L260 270 L288 252 L288 290 L260 275 L232 290Z" fill="#b3372f"/>
</g>
<g filter="url(#s)">
<rect x="470" y="330" width="130" height="130" rx="14" fill="#3b82db"/><text x="535" y="425" font-family="Arial Black, Arial" font-size="86" fill="#fff" text-anchor="middle">A</text>
<rect x="580" y="260" width="120" height="120" rx="14" fill="#d9822b" transform="rotate(10 640 320)"/><text x="640" y="350" font-family="Arial Black, Arial" font-size="80" fill="#fff" text-anchor="middle" transform="rotate(10 640 320)">B</text>
<circle cx="540" cy="230" r="46" fill="#0f766e"/><path d="M500 230 h80 M540 190 v80" stroke="#7fd3c6" stroke-width="6" opacity=".7"/>
</g>`),

  'demo-stationery.svg': frame('#e8e5ff', '#c7c0f7', `
<g filter="url(#s)">
<g transform="translate(200 170) rotate(-5)"><rect width="230" height="300" rx="10" fill="#5b4bc4"/><rect x="0" y="0" width="30" height="300" rx="10" fill="#43359a"/><rect x="60" y="50" width="130" height="60" rx="6" fill="#ece9ff"/><path d="M75 75 h100 M75 92 h70" stroke="#5b4bc4" stroke-width="6" stroke-linecap="round"/></g>
<g transform="translate(400 200) rotate(6)"><rect width="230" height="300" rx="10" fill="#0f766e"/><rect x="0" y="0" width="30" height="300" rx="10" fill="#0a5a54"/><rect x="60" y="50" width="130" height="60" rx="6" fill="#d7f1ec"/><path d="M75 75 h100 M75 92 h70" stroke="#0f766e" stroke-width="6" stroke-linecap="round"/></g>
<g transform="translate(520 380) rotate(-20)"><rect width="200" height="20" rx="10" fill="#f2b632"/><polygon points="200,0 235,10 200,20" fill="#f1d3a3"/><polygon points="223,6 235,10 223,14" fill="#333"/><rect x="0" y="0" width="22" height="20" rx="8" fill="#e08a8a"/></g>
<g transform="translate(560 130) rotate(15)"><polygon points="0,0 120,0 0,120" fill="#e8c36a" opacity=".95"/><polygon points="14,14 80,14 14,80" fill="#c7c0f7"/></g>
</g>`),

  'demo-shoes.svg': frame('#e5ecee', '#b4c4ca', `
<g filter="url(#s)">
<g transform="translate(130 250)"><path d="M0 120 Q0 40 60 30 L120 20 Q150 70 230 80 Q300 90 300 140 L300 170 L0 170 Z" fill="#1f2a30"/><rect x="0" y="150" width="300" height="34" rx="10" fill="#0b1114"/><path d="M130 30 l70 36 M110 50 l60 34" stroke="#8fa3ad" stroke-width="6" stroke-linecap="round"/><circle cx="125" cy="30" r="6" fill="#8fa3ad"/><circle cx="150" cy="44" r="6" fill="#8fa3ad"/></g>
<g transform="translate(400 330) scale(.85)"><path d="M0 120 Q0 40 60 30 L120 20 Q150 70 230 80 Q300 90 300 140 L300 170 L0 170 Z" fill="#2c3b43"/><rect x="0" y="150" width="300" height="34" rx="10" fill="#0b1114"/><path d="M130 30 l70 36 M110 50 l60 34" stroke="#8fa3ad" stroke-width="6" stroke-linecap="round"/></g>
</g>`),

  'demo-utensils.svg': frame('#f4efe6', '#dccfb7', `
<g filter="url(#s)">
<ellipse cx="260" cy="400" rx="150" ry="42" fill="#b0bec5"/><ellipse cx="260" cy="390" rx="150" ry="42" fill="#cfd8dc"/><ellipse cx="260" cy="388" rx="108" ry="26" fill="#b0bec5"/>
<ellipse cx="270" cy="350" rx="150" ry="42" fill="#b0bec5"/><ellipse cx="270" cy="340" rx="150" ry="42" fill="#cfd8dc"/><ellipse cx="270" cy="338" rx="108" ry="26" fill="#b0bec5"/>
<g transform="translate(440 190)"><rect x="0" y="40" width="190" height="200" rx="14" fill="#90a4ae"/><rect x="0" y="40" width="190" height="30" rx="10" fill="#b0bec5"/><rect x="-36" y="90" width="36" height="22" rx="10" fill="#37474f"/><rect x="190" y="90" width="36" height="22" rx="10" fill="#37474f"/><path d="M30 100 v110" stroke="#fff" stroke-width="10" opacity=".35" stroke-linecap="round"/></g>
<g transform="translate(430 440)"><path d="M0 0 h70 l-8 70 q-2 14 -14 14 h-26 q-12 0 -14 -14z" fill="#b0bec5"/><path d="M95 0 h70 l-8 70 q-2 14 -14 14 h-26 q-12 0 -14 -14z" fill="#cfd8dc"/></g>
</g>`),
};

for (const [name, svg] of Object.entries(files)) {
  fs.writeFileSync(path.join(out, name), svg);
}
console.log('Wrote', Object.keys(files).length, 'demo images to', out);
