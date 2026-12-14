/**
 * Hand-drawn-ish comic SVG icons for the shops (keys match `icon` / `emblem` in shared/shopCatalog.ts).
 * Every icon is a 48x48 inline SVG: chunky shapes, a dark ink outline and 2-3 flat palette colours.
 */

const INK = '#1b130c';
const GOLD = '#f0c25d';
const GOLD_DARK = '#b8862f';
const GOLD_LIGHT = '#fde68a';
const STEEL = '#cbd5e1';
const STEEL_DARK = '#7b8796';
const WOOD = '#9a5b2c';
const WOOD_DARK = '#5c3a1e';
const CREAM = '#fff7e0';
const SKY = '#38bdf8';
const SKY_DARK = '#0e86c2';
const RED = '#ef4444';
const RED_DARK = '#a61b1b';
const GREEN = '#4ade80';
const GREEN_DARK = '#15803d';
const ORANGE = '#fb923c';
const ORANGE_DARK = '#c2410c';
const VIOLET = '#a78bfa';
const VIOLET_DARK = '#6d28d9';
const STONE = '#8f877d';
const STONE_DARK = '#5b544c';

/** Outline attributes shared by every inked shape. */
const O = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`;

const wrap = (body: string): string =>
  `<svg class="shop-svg" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

/** Round-bottom potion flask with a cork, a liquid fill and a symbol floating in it. */
const flask = (liquid: string, liquidDark: string, symbol: string): string =>
  wrap(`
    <path d="M20 8 H28 V17.2 A13 13 0 1 1 20 17.2 Z" fill="#e9f3f7" fill-opacity="0.55"/>
    <path d="M11.2 28 C15 25.5 19 30 24 28 C29 26 33 29.5 36.8 28 A13 13 0 1 1 11.2 28 Z" fill="${liquid}"/>
    <path d="M24 42.7 A13 13 0 0 0 36.8 28 C35 28.8 33.5 29 32 28.6 C33 35 30 40 24 42.7 Z" fill="${liquidDark}"/>
    ${symbol}
    <path d="M20 8 H28 V17.2 A13 13 0 1 1 20 17.2 Z" fill="none" ${O}/>
    <rect x="18" y="3" width="12" height="7" rx="2.2" fill="${WOOD}" ${O}/>
    <path d="M15.5 25 C14.5 27.5 14.5 30 15.5 32" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" opacity="0.85"/>
  `);

/** 12-point scalloped rosette edge for the Brag Ribbon. */
const rosettePoints = (cx: number, cy: number, rOuter: number, rInner: number, points: number): string => {
  const out: string[] = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    out.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return out.join(' ');
};

export const SHOP_ICONS: Record<string, string> = {
  // --- Permanent upgrades ---
  sword: wrap(`
    <g transform="rotate(45 24 24)">
      <path d="M24 2 L29 8.5 V30 H19 V8.5 Z" fill="${STEEL}" ${O}/>
      <path d="M24 8 V28" stroke="${STEEL_DARK}" stroke-width="2.2" stroke-linecap="round"/>
      <rect x="21.5" y="35" width="5" height="8" rx="1.5" fill="${WOOD}" ${O}/>
      <rect x="12.5" y="29.5" width="23" height="6" rx="3" fill="${GOLD}" ${O}/>
      <circle cx="24" cy="45" r="3.2" fill="${GOLD}" ${O}/>
    </g>
  `),
  heart: wrap(`
    <path d="M24 42 C10 32 5 25 5 16.5 C5 10 10 6 15.5 6 C19.5 6 22.5 8.5 24 11.5 C25.5 8.5 28.5 6 32.5 6 C38 6 43 10 43 16.5 C43 25 38 32 24 42 Z" fill="${RED}"/>
    <path d="M43 16.5 C43 25 38 32 24 42 C30 34 36 26 36 17 C36 12 34 9 31 7.2 C38 6.5 43 10.5 43 16.5 Z" fill="${RED_DARK}"/>
    <path d="M24 42 C10 32 5 25 5 16.5 C5 10 10 6 15.5 6 C19.5 6 22.5 8.5 24 11.5 C25.5 8.5 28.5 6 32.5 6 C38 6 43 10 43 16.5 C43 25 38 32 24 42 Z" fill="none" ${O}/>
    <path d="M11.5 14.5 C12 11.5 14 10 16.5 10" fill="none" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" opacity="0.9"/>
    <path d="M20 22 H28 M24 18 V26" stroke="${CREAM}" stroke-width="3" stroke-linecap="round"/>
  `),
  boot: wrap(`
    <path d="M15 14 C9 9 4 10 2.5 13 C6 13.5 6.5 15.5 4 17.5 C8 17.5 8.5 19.5 6.5 21.5 C10 22 13 21 15 19.5 Z" fill="${CREAM}" ${O}/>
    <path d="M14 8 H27 V27 L37 31 C41 32.5 43 35 43 38 V41 H11 V35 L14 30 Z" fill="${WOOD}" ${O}/>
    <path d="M27 27 L37 31 C41 32.5 43 35 43 38 V41 H34 C35 36 32 32 27 30.5 Z" fill="${WOOD_DARK}"/>
    <path d="M14 8 H27 V27 L37 31 C41 32.5 43 35 43 38 V41 H11 V35 L14 30 Z" fill="none" ${O}/>
    <rect x="12" y="5" width="17" height="6.5" rx="2.4" fill="${GOLD}" ${O}/>
    <rect x="9.5" y="40" width="35" height="5" rx="2.4" fill="${WOOD_DARK}" ${O}/>
    <path d="M16 18 H24 M16 23 H24" stroke="${GOLD_LIGHT}" stroke-width="2" stroke-linecap="round"/>
  `),

  // --- Fountain consumables ---
  flask_green: flask(
    GREEN,
    GREEN_DARK,
    `<path d="M26 27 L21 33.5 H25 L22 39.5 L29 32 H25 L27.5 27 Z" fill="${CREAM}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
     <circle cx="17" cy="34" r="1.7" fill="${CREAM}"/><circle cx="31.5" cy="37" r="1.3" fill="${CREAM}"/>`
  ),
  flask_orange: flask(
    ORANGE,
    ORANGE_DARK,
    `<path d="M24 26 C27 29.5 30 32 29.5 35.5 C29 38.5 26.5 40 24 40 C21.5 40 19 38.5 18.5 35.5 C18.2 33 20 31.5 21 30 C21.5 32 22.5 33 23.5 33 C23 30.5 23 28 24 26 Z" fill="${GOLD_LIGHT}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>`
  ),
  flask_red: flask(
    RED,
    RED_DARK,
    `<rect x="21.6" y="28" width="4.8" height="12" rx="1.2" fill="${CREAM}" stroke="${INK}" stroke-width="1.6"/>
     <rect x="18" y="31.6" width="12" height="4.8" rx="1.2" fill="${CREAM}" stroke="${INK}" stroke-width="1.6"/>
     <rect x="22.6" y="32.4" width="2.8" height="3.2" fill="${CREAM}"/>`
  ),
  shield: wrap(`
    <path d="M24 9 C20 2 14 4 15 8" fill="none" stroke="${WOOD_DARK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M24 9 C28 2 34 4 33 8" fill="none" stroke="${WOOD_DARK}" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M24 7 L40 12 V24 C40 33 33 40 24 45 C15 40 8 33 8 24 V12 Z" fill="${SKY}"/>
    <path d="M24 7 L40 12 V24 C40 33 33 40 24 45 Z" fill="${SKY_DARK}"/>
    <path d="M24 7 L40 12 V24 C40 33 33 40 24 45 C15 40 8 33 8 24 V12 Z" fill="none" ${O}/>
    <path d="M24 12.5 L35 16 V24 C35 30 31 35 24 39 C17 35 13 30 13 24 V16 Z" fill="none" stroke="${GOLD}" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="24" cy="25" r="4.6" fill="${GOLD}" ${O}/>
  `),

  // --- War Forge ---
  whetstone: wrap(`
    <g transform="rotate(-18 22 28)">
      <rect x="6" y="21" width="32" height="15" rx="6" fill="${STONE}" ${O}/>
      <rect x="9" y="22.5" width="26" height="5" rx="2.5" fill="#b9b1a6"/>
      <path d="M12 32 H20 M25 31 H31" stroke="${STONE_DARK}" stroke-width="2" stroke-linecap="round"/>
    </g>
    <path d="M37 13 L42 7 M39 17 L46 15 M33 10 L33 3" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
    <path d="M37 13 L42 7 M39 17 L46 15 M33 10 L33 3" stroke="${ORANGE}" stroke-width="2.4" stroke-linecap="round"/>
  `),
  tankard: wrap(`
    <path d="M14 7 C15 4 18 4 18.5 6 M24 6 C25 3 28 3 28.5 5" fill="none" stroke="${STEEL}" stroke-width="2" stroke-linecap="round"/>
    <path d="M32 21 H36 C39.5 21 42 23.5 42 27 V32 C42 35.5 39.5 38 36 38 H32" fill="none" stroke="${INK}" stroke-width="7.5" stroke-linecap="round"/>
    <path d="M32 21 H36 C39.5 21 42 23.5 42 27 V32 C42 35.5 39.5 38 36 38 H32" fill="none" stroke="${GOLD_DARK}" stroke-width="3" stroke-linecap="round"/>
    <rect x="9" y="14" width="24" height="30" rx="3.5" fill="${WOOD}" ${O}/>
    <rect x="25" y="16" width="6" height="26" fill="${WOOD_DARK}"/>
    <rect x="9" y="19" width="24" height="4.5" fill="${GOLD}" ${O}/>
    <rect x="9" y="36" width="24" height="4.5" fill="${GOLD}" ${O}/>
    <path d="M7.5 16.5 C5 11 11 7.5 14.5 9.5 C16.5 5.5 24 5.5 25.5 9.5 C29 7 35.5 9.5 34 14.5 C36 16.5 34.5 19.5 32 18.5 C31 22 28 22 27.5 19 H10 C8 19.5 6.5 18.5 7.5 16.5 Z" fill="${CREAM}" ${O}/>
  `),
  anvil: wrap(`
    <rect x="18" y="5.5" width="13" height="6" rx="2" fill="${ORANGE}" ${O}/>
    <path d="M20.5 7.8 H28" stroke="${GOLD_LIGHT}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M4 13 H41 V20 H35 C32 20 31 22 31 25 V32 H35 C37 32 38.5 34 38.5 36 V41 H10 V36 C10 34 11.5 32 13.5 32 H18 V25 C18 22 16 21 13 20.5 C8.5 19.5 5 17 4 13 Z" fill="${STEEL_DARK}" ${O}/>
    <path d="M7 14.5 H39" stroke="${STEEL}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M31 25 V32 H35 C37 32 38.5 34 38.5 36 V39 H32 C32 35 28 33 26 33 V25 Z" fill="#4b5563"/>
    <path d="M4 13 H41 V20 H35 C32 20 31 22 31 25 V32 H35 C37 32 38.5 34 38.5 36 V41 H10 V36 C10 34 11.5 32 13.5 32 H18 V25 C18 22 16 21 13 20.5 C8.5 19.5 5 17 4 13 Z" fill="none" ${O}/>
  `),

  // --- Wellspring ---
  droplet: wrap(`
    <path d="M24 3.5 C24 3.5 39 20 39 30.5 C39 38.6 32.3 45 24 45 C15.7 45 9 38.6 9 30.5 C9 20 24 3.5 24 3.5 Z" fill="${SKY}"/>
    <path d="M24 3.5 C24 3.5 39 20 39 30.5 C39 38.6 32.3 45 24 45 C30 42 33 37 33 30.5 C33 22 27 12 24 3.5 Z" fill="${SKY_DARK}"/>
    <path d="M24 3.5 C24 3.5 39 20 39 30.5 C39 38.6 32.3 45 24 45 C15.7 45 9 38.6 9 30.5 C9 20 24 3.5 24 3.5 Z" fill="none" ${O}/>
    <path d="M15.5 27 C16 23 18 19.5 20 17" fill="none" stroke="#ffffff" stroke-width="2.8" stroke-linecap="round" opacity="0.9"/>
    <path d="M17 41 C17 36 31 36 31 41 Z" fill="${GREEN}" ${O}/>
    <circle cx="20" cy="36.5" r="2.6" fill="${GREEN}" ${O}/>
    <circle cx="28" cy="36.5" r="2.6" fill="${GREEN}" ${O}/>
    <circle cx="20.4" cy="36.3" r="1" fill="${INK}"/>
    <circle cx="28.4" cy="36.3" r="1" fill="${INK}"/>
  `),
  bottle_wind: wrap(`
    <path d="M19.5 9 H28.5 V14 C28.5 16 35 18 35 24 V40 C35 42.8 33 44.5 30.5 44.5 H17.5 C15 44.5 13 42.8 13 40 V24 C13 18 19.5 16 19.5 14 Z" fill="#e0f2fe" fill-opacity="0.7" ${O}/>
    <path d="M17 33 C19.5 27 30 26.5 30.5 32.5 C31 37.5 23.5 38.5 22.5 34 C22 31.5 25.5 30.5 26.5 32.5" fill="none" stroke="${SKY_DARK}" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M16.5 23.5 C16.5 21.5 18 20 19.5 19.5" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="18" y="3.5" width="12" height="7" rx="2.2" fill="${WOOD}" ${O}/>
    <path d="M37.5 16 C42 16 44.5 13 42 10.5 M38.5 22 C44 22 46.5 25 44 27.5" fill="none" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
  `),
  salts: wrap(`
    <path d="M15 7 C15 4 17 3.5 18 5 M18 5 L21 15" fill="none" stroke="${GREEN_DARK}" stroke-width="2" stroke-linecap="round"/>
    <circle cx="15.2" cy="7.2" r="2" fill="${VIOLET}" ${O}/>
    <circle cx="17.5" cy="10.5" r="2" fill="${VIOLET}" ${O}/>
    <path d="M18 18 L21 12.5 L24.5 17 L27.5 11.5 L31 17.5 Z" fill="#fbcfe8" ${O}/>
    <path d="M13 19.5 C10 29 9.5 39 16 44 H32 C38.5 39 38 29 35 19.5 Z" fill="${VIOLET}" ${O}/>
    <path d="M30 20 C33 29 33 38 28 44 H32 C38.5 39 38 29 35 19.5 Z" fill="${VIOLET_DARK}"/>
    <path d="M13 19.5 C10 29 9.5 39 16 44 H32 C38.5 39 38 29 35 19.5 Z" fill="none" ${O}/>
    <rect x="11.5" y="16.5" width="25" height="5" rx="2.5" fill="${GOLD}" ${O}/>
    <circle cx="18.5" cy="31" r="1.6" fill="${CREAM}"/><circle cx="24" cy="36" r="1.6" fill="${CREAM}"/><circle cx="21" cy="40" r="1.2" fill="${CREAM}"/>
  `),

  // --- Vein ---
  ore: wrap(`
    <path d="M6 31 L11 16 L22 9 L35 11 L43 22 L41 36 L28 43 L13 41 Z" fill="${STONE}"/>
    <path d="M35 11 L43 22 L41 36 L28 43 L30 30 Z" fill="${STONE_DARK}"/>
    <path d="M11 16 L22 9 L35 11 L30 18 L17 20 Z" fill="#b3aba1"/>
    <path d="M6 31 L11 16 L22 9 L35 11 L43 22 L41 36 L28 43 L13 41 Z" fill="none" ${O}/>
    <path d="M17 26 L21 22 L25 26 L21 30 Z" fill="#e0f2fe" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M29 30 L32 27 L35 30 L32 33 Z" fill="#e0f2fe" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M14 34 L16 32 L18 34 L16 36 Z" fill="#e0f2fe" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round"/>
    <path d="M40 4 V10 M37 7 H43" stroke="${GOLD_LIGHT}" stroke-width="2.2" stroke-linecap="round"/>
  `),
  crystal: wrap(`
    <path d="M12 43 L7 27 L12 22 L17 31 Z" fill="${VIOLET}" ${O}/>
    <path d="M36 43 L41 29 L37 24 L31 32 Z" fill="${VIOLET_DARK}" ${O}/>
    <path d="M24 3 L32 14 L29.5 43 H18.5 L16 14 Z" fill="${VIOLET}"/>
    <path d="M24 3 L32 14 L29.5 43 H24 Z" fill="${VIOLET_DARK}"/>
    <path d="M24 3 L32 14 L29.5 43 H18.5 L16 14 Z" fill="none" ${O}/>
    <path d="M16 14 H32 M24 3 V43" stroke="${INK}" stroke-width="1.4" opacity="0.55"/>
    <path d="M19.5 18 L20.5 32" stroke="#ede9fe" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M5 43 H43" stroke="${INK}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M40 6 L41.3 9.7 L45 11 L41.3 12.3 L40 16 L38.7 12.3 L35 11 L38.7 9.7 Z" fill="${GOLD_LIGHT}" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
  `),
  pickaxe: wrap(`
    <path d="M24.5 12 L37 44" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
    <path d="M24.5 12 L37 44" stroke="${WOOD}" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M4.5 21 C11 8.5 28 3 44 8.5 L42.5 13 C30 9.5 17.5 12.5 9.5 24 Z" fill="${STEEL}" ${O}/>
    <path d="M10 21.5 C17 13 28 10 38 10.8" fill="none" stroke="${STEEL_DARK}" stroke-width="2" stroke-linecap="round"/>
    <rect x="20.5" y="8" width="8" height="8" rx="2" transform="rotate(-21 24.5 12)" fill="${GOLD}" ${O}/>
    <circle cx="35" cy="38" r="1.3" fill="${GOLD_LIGHT}"/><circle cx="32.5" cy="31.5" r="1.3" fill="${GOLD_LIGHT}"/>
  `),

  // --- Champion ---
  pauldron: wrap(`
    <path d="M9 38 C14 35.5 34 35.5 39 38 L37.5 43.5 C32 41.5 16 41.5 10.5 43.5 Z" fill="${GOLD_DARK}" ${O}/>
    <path d="M7 31 C13 27.5 35 27.5 41 31 L39 37.5 C33 34.5 15 34.5 9 37.5 Z" fill="${GOLD}" ${O}/>
    <path d="M5 26 C5 13.5 13.5 5 24 5 C34.5 5 43 13.5 43 26 C36 22.5 12 22.5 5 26 Z" fill="${GOLD}"/>
    <path d="M24 5 C34.5 5 43 13.5 43 26 C40 24.6 36 23.7 32 23.3 C33 16 30 9 24 5 Z" fill="${GOLD_DARK}"/>
    <path d="M5 26 C5 13.5 13.5 5 24 5 C34.5 5 43 13.5 43 26 C36 22.5 12 22.5 5 26 Z" fill="none" ${O}/>
    <path d="M12 17 C13.5 12.5 17 9.5 21 8.5" fill="none" stroke="${GOLD_LIGHT}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="14" cy="31.5" r="1.6" fill="${INK}"/><circle cx="24" cy="30.5" r="1.6" fill="${INK}"/><circle cx="34" cy="31.5" r="1.6" fill="${INK}"/>
  `),
  ribbon: wrap(`
    <path d="M18 26 L12 45 L16.5 42 L19.5 46 L24 29 Z" fill="${RED}" ${O}/>
    <path d="M30 26 L36 45 L31.5 42 L28.5 46 L24 29 Z" fill="${RED_DARK}" ${O}/>
    <polygon points="${rosettePoints(24, 19, 16, 12.5, 12)}" fill="${GOLD}" ${O}/>
    <circle cx="24" cy="19" r="9" fill="${RED}" ${O}/>
    <circle cx="24" cy="19" r="4.4" fill="${GOLD_LIGHT}" ${O}/>
  `),
  drumstick: wrap(`
    <path d="M23 26 L11 38" stroke="${INK}" stroke-width="8.5" stroke-linecap="round"/>
    <path d="M23 26 L11 38" stroke="${CREAM}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="7.5" cy="37.5" r="3.6" fill="${CREAM}" ${O}/>
    <circle cx="11.5" cy="41.5" r="3.6" fill="${CREAM}" ${O}/>
    <path d="M11 38 L9 40" stroke="${CREAM}" stroke-width="4" stroke-linecap="round"/>
    <path d="M21.5 26.5 C16.5 16 23 4.5 34 5 C37.5 5.2 40.5 7.5 41 10 C37.8 10 36.5 13 38.8 15.2 C41.2 15 43.5 16.5 43.5 19 C43.5 28 34 34 25.5 30.5 Z" fill="#c26a1c"/>
    <path d="M43.5 19 C43.5 28 34 34 25.5 30.5 C33 30 39 25 39.6 17.6 C41.6 16 43.5 17 43.5 19 Z" fill="${ORANGE_DARK}"/>
    <path d="M21.5 26.5 C16.5 16 23 4.5 34 5 C37.5 5.2 40.5 7.5 41 10 C37.8 10 36.5 13 38.8 15.2 C41.2 15 43.5 16.5 43.5 19 C43.5 28 34 34 25.5 30.5 Z" fill="none" ${O}/>
    <path d="M25 18 C25.5 13.5 28.5 10 32 9.5" fill="none" stroke="${GOLD_LIGHT}" stroke-width="2.6" stroke-linecap="round"/>
  `),

  // --- Emblems & UI ---
  fountain: wrap(`
    <path d="M24 11 C17 11 13 14 12.5 20 M24 11 C31 11 35 14 35.5 20" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
    <path d="M24 11 C17 11 13 14 12.5 20 M24 11 C31 11 35 14 35.5 20" fill="none" stroke="${SKY}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M24 3 C26.5 6.5 26.5 9.5 24 11.5 C21.5 9.5 21.5 6.5 24 3 Z" fill="${SKY}" ${O}/>
    <rect x="20.5" y="21" width="7" height="15" fill="${STEEL_DARK}" ${O}/>
    <path d="M11 19.5 H37 C37 24 31.5 27 24 27 C16.5 27 11 24 11 19.5 Z" fill="${STEEL}" ${O}/>
    <ellipse cx="24" cy="19.8" rx="11" ry="2" fill="${SKY}"/>
    <path d="M5 33.5 H43 C43 40 35 45 24 45 C13 45 5 40 5 33.5 Z" fill="${STEEL}" ${O}/>
    <path d="M30 34 H43 C43 40 35 45 24 45 C31 42 31.5 38 30 34 Z" fill="${STEEL_DARK}"/>
    <path d="M5 33.5 H43 C43 40 35 45 24 45 C13 45 5 40 5 33.5 Z" fill="none" ${O}/>
    <ellipse cx="24" cy="33.8" rx="17.5" ry="2.6" fill="${SKY}" ${O}/>
    <path d="M9 39 H39" stroke="${GOLD}" stroke-width="2.4" stroke-linecap="round"/>
  `),
  coin: wrap(`
    <circle cx="24" cy="24" r="19" fill="${GOLD}" ${O}/>
    <path d="M24 5 A19 19 0 0 1 24 43 A15 19 0 0 0 24 5 Z" fill="${GOLD_DARK}"/>
    <circle cx="24" cy="24" r="19" fill="none" ${O}/>
    <circle cx="24" cy="24" r="13.5" fill="none" stroke="${GOLD_DARK}" stroke-width="2.4"/>
    <path d="M24 14.5 L26.8 20.6 L33.3 21.1 L28.3 25.3 L29.9 31.7 L24 28.2 L18.1 31.7 L19.7 25.3 L14.7 21.1 L21.2 20.6 Z" fill="${GOLD_LIGHT}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M11.5 18 C13 13.5 16.5 10.5 20.5 9.5" fill="none" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round" opacity="0.85"/>
  `),
  lock: wrap(`
    <path d="M15 22 V15 C15 9.5 19 6 24 6 C29 6 33 9.5 33 15 V22" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>
    <path d="M15 22 V15 C15 9.5 19 6 24 6 C29 6 33 9.5 33 15 V22" fill="none" stroke="${STEEL}" stroke-width="3.6" stroke-linecap="round"/>
    <rect x="9" y="20" width="30" height="24" rx="4.5" fill="${GOLD}" ${O}/>
    <rect x="29" y="22" width="8" height="20" fill="${GOLD_DARK}"/>
    <rect x="9" y="20" width="30" height="24" rx="4.5" fill="none" ${O}/>
    <circle cx="24" cy="30" r="3.4" fill="${INK}"/>
    <path d="M24 31 V37" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
  `),
  check: wrap(`
    <path d="M8 25 L19 36 L40 12" fill="none" stroke="${INK}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M8 25 L19 36 L40 12" fill="none" stroke="${GREEN}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  hourglass: wrap(`
    <rect x="9" y="4" width="30" height="6" rx="2.5" fill="${WOOD}" ${O}/>
    <rect x="9" y="38" width="30" height="6" rx="2.5" fill="${WOOD}" ${O}/>
    <path d="M13 10 H35 C35 18 26 21 26 24 C26 27 35 30 35 38 H13 C13 30 22 27 22 24 C22 21 13 18 13 10 Z" fill="#e0f2fe" fill-opacity="0.75" ${O}/>
    <path d="M17 15 H31 C30 18 25 20.5 24 22 C23 20.5 18 18 17 15 Z" fill="${GOLD}"/>
    <path d="M24 26 V31 M17 36 C19 32.5 29 32.5 31 36 Z" fill="${GOLD}" stroke="${GOLD}" stroke-width="2" stroke-linecap="round"/>
  `),
  close: wrap(`
    <path d="M13 13 L35 35 M35 13 L13 35" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>
    <path d="M13 13 L35 35 M35 13 L13 35" stroke="${CREAM}" stroke-width="4.5" stroke-linecap="round"/>
  `),
};

/** Inline SVG markup for an icon key; falls back to the coin so a card never renders empty. */
export function shopIcon(key: string): string {
  return SHOP_ICONS[key] ?? SHOP_ICONS.coin;
}
