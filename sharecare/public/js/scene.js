import { svg } from './lib/dom.js';

// Animated hero: a bag, books and a shirt travel from a donor's home to a children's home.
export function heroScene() {
  const path = 'M130 250 C 200 70, 380 70, 450 235';
  const mover = (inner, begin) => `
    <g opacity="0">
      ${inner}
      <animateMotion dur="6s" begin="${begin}s" repeatCount="indefinite" path="${path}" rotate="auto" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".45 .05 .55 .95"/>
      <animate attributeName="opacity" dur="6s" begin="${begin}s" repeatCount="indefinite" values="0;1;1;0" keyTimes="0;.08;.9;1"/>
    </g>`;
  return svg(`
  <svg class="scene" viewBox="0 0 580 380" role="img" aria-label="A donor's home sends a bag, books and clothes to a children's home">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14795d"/><stop offset="1" stop-color="#0b4d3c"/></linearGradient>
      <linearGradient id="roofA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd569"/><stop offset="1" stop-color="#ffc233"/></linearGradient>
    </defs>
    <circle cx="290" cy="190" r="178" fill="url(#sky)" opacity=".55"/>
    <circle cx="470" cy="70" r="26" fill="#ffc233"><animate attributeName="r" values="26;29;26" dur="4s" repeatCount="indefinite"/></circle>
    <path d="M130 250 C 200 70, 380 70, 450 235" fill="none" stroke="#7fe0bb" stroke-width="3" stroke-dasharray="3 12" stroke-linecap="round" opacity=".65">
      <animate attributeName="stroke-dashoffset" values="0;-30" dur="1.4s" repeatCount="indefinite"/></path>
    <ellipse cx="290" cy="330" rx="260" ry="22" fill="#021a14" opacity=".35"/>
    <!-- donor home -->
    <g>
      <rect x="62" y="236" width="136" height="96" rx="8" fill="#e8fff5"/>
      <path d="M50 244 L130 176 L210 244 Z" fill="url(#roofA)"/>
      <rect x="112" y="276" width="34" height="56" rx="6" fill="#0b4d3c"/>
      <rect x="76" y="258" width="26" height="26" rx="5" fill="#9de3c8"/><rect x="156" y="258" width="26" height="26" rx="5" fill="#9de3c8"/>
      <circle cx="136" cy="306" r="3" fill="#ffc233"/>
      <text x="130" y="354" font-family="Sora, Arial" font-size="15" font-weight="700" fill="#d9f5e8" text-anchor="middle">Donor</text>
    </g>
    <!-- organisation building -->
    <g>
      <rect x="388" y="214" width="136" height="118" rx="8" fill="#ffffff"/>
      <rect x="388" y="214" width="136" height="22" rx="8" fill="#10b981"/>
      <rect x="402" y="252" width="26" height="26" rx="5" fill="#bfe9d8"/><rect x="448" y="252" width="26" height="26" rx="5" fill="#bfe9d8"/><rect x="494" y="252" width="22" height="26" rx="5" fill="#bfe9d8"/>
      <rect x="440" y="292" width="34" height="40" rx="6" fill="#0b4d3c"/>
      <path d="M456 182 L456 214" stroke="#d9f5e8" stroke-width="3"/>
      <path d="M456 184 h34 l-8 12 l8 12 h-34z" fill="#ff6b57"><animateTransform attributeName="transform" type="skewY" values="0;5;0;-4;0" dur="2.8s" repeatCount="indefinite"/></path>
      <text x="456" y="354" font-family="Sora, Arial" font-size="15" font-weight="700" fill="#d9f5e8" text-anchor="middle">Children's home</text>
    </g>
    ${mover('<g transform="translate(-16 -16)"><rect width="32" height="34" rx="9" fill="#3b82db"/><rect x="6" y="14" width="20" height="12" rx="4" fill="#1f4e8c"/><path d="M9 3 Q16 -8 23 3" fill="none" stroke="#1f4e8c" stroke-width="3"/></g>', 0)}
    ${mover('<g transform="translate(-18 -14)"><rect width="36" height="28" rx="4" fill="#d9822b"/><rect x="0" y="0" width="8" height="28" rx="3" fill="#a8621b"/><rect x="14" y="8" width="16" height="4" rx="2" fill="#ffe3b8"/></g>', 2)}
    ${mover('<g transform="translate(-17 -17)"><path d="M6 6 L12 2 Q17 8 22 2 L28 6 L34 14 L28 17 L27 14 L27 32 L7 32 L7 14 L6 17 L0 14 Z" fill="#ff6b57"/></g>', 4)}
    <!-- arrival hearts -->
    <g fill="#ff6b57" font-family="Arial" font-size="18" text-anchor="middle">
      <text x="440" y="196" opacity="0">&#9829;<animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" begin="1.5s"/><animate attributeName="y" values="205;165" dur="2s" repeatCount="indefinite" begin="1.5s"/></text>
      <text x="470" y="190" opacity="0">&#9829;<animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite" begin="3.5s"/><animate attributeName="y" values="205;160" dur="2s" repeatCount="indefinite" begin="3.5s"/></text>
    </g>
  </svg>`);
}
