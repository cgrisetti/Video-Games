/**
 * Skill-tree SVG icons (keys match `icon` in shared/skillTrees.ts), drawn in the same chunky,
 * ink-outlined comic style as ShopIcons.ts. Minor nodes and secondary keystones share <=18 glyphs
 * (tinted per hero by CSS); exactly 24 unique keystone SVGs exist (3 per hero: both Lv 9 capstones
 * + each hero's signature Lv 6 keystone).
 */
import { shopIcon } from './ShopIcons';

const INK = '#1b130c';
const CREAM = '#fff7e0';
const GOLD = '#f0c25d';
const GOLD_DARK = '#b8862f';
const RED = '#ef4444';
const SKIN = '#f2b48a';
const SKIN_DARK = '#c9825a';
const GREEN = '#4ade80';
const GREEN_DARK = '#15803d';
const MOSS = '#84cc16';
const ORANGE = '#fb923c';
const YELLOW = '#fde047';
const SKY = '#38bdf8';
const SKY_DARK = '#0e86c2';
const ICE = '#e0f2fe';
const STEEL = '#cbd5e1';
const STEEL_DARK = '#7b8796';
const STONE = '#8f877d';
const WOOD = '#9a5b2c';
const VIOLET = '#a78bfa';
const CRIMSON_FLASH = '#D93829';

const O = `stroke="${INK}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"`;
const T = `stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"`;
const wrap = (body: string): string =>
  `<svg class="skill-svg" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">${body}</svg>`;

/** Generic minor glyphs use currentColor so the node's hero accent tints them. */
const MINOR: Record<string, string> = {
  stun: wrap(`
    <circle cx="24" cy="26" r="13" fill="currentColor" ${O}/>
    <path d="M18 22 L22 26 M22 22 L18 26 M26 22 L30 26 M30 22 L26 26" fill="none" ${T}/>
    <path d="M19 32 Q24 29 29 32" fill="none" ${T}/>
    <path d="M10 10 L13 13 M38 10 L35 13 M24 5 V9" fill="none" stroke="${YELLOW}" stroke-width="3" stroke-linecap="round"/>
    <circle cx="12" cy="9" r="2.4" fill="${YELLOW}" ${T}/><circle cx="36" cy="9" r="2.4" fill="${YELLOW}" ${T}/>
  `),
  regen: wrap(`
    <path d="M24 42 C12 33 6 26 6 18 A9 9 0 0 1 24 14 A9 9 0 0 1 42 18 C42 26 36 33 24 42 Z" fill="currentColor" ${O}/>
    <path d="M24 19 V33 M17 26 H31" stroke="${CREAM}" stroke-width="4.2" stroke-linecap="round"/>
  `),
  pull: wrap(`
    <path d="M5 11 L16 19 M43 11 L32 19 M5 37 L16 29 M43 37 L32 29" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round"/>
    <path d="M5 11 L16 19 M43 11 L32 19 M5 37 L16 29 M43 37 L32 29" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M16 19 L10 19 M16 19 L15 13 M32 19 L38 19 M32 19 L33 13 M16 29 L10 29 M16 29 L15 35 M32 29 L38 29 M32 29 L33 35" fill="none" stroke="${CREAM}" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="24" cy="24" r="7" fill="${SKIN}" ${O}/>
  `),
  radius: wrap(`
    <circle cx="24" cy="24" r="17" fill="none" stroke="currentColor" stroke-width="4" stroke-dasharray="5 4"/>
    <circle cx="24" cy="24" r="17" fill="none" stroke="${INK}" stroke-width="1" opacity="0.5"/>
    <circle cx="24" cy="24" r="7" fill="currentColor" ${O}/>
    <path d="M30 18 L38 10 M38 10 H32 M38 10 V16" fill="none" ${T}/>
  `),
  fang: wrap(`
    <path d="M8 12 H40 C40 20 35 23 30 23 L27 38 L24 25 L21 38 L18 23 C13 23 8 20 8 12 Z" fill="${CREAM}" ${O}/>
    <path d="M30 30 C33 33 33 37 30 40 C27 37 27 33 30 30 Z" fill="${RED}" ${T}/>
    <path d="M8 12 H40" stroke="currentColor" stroke-width="4"/>
  `),
  crit: wrap(`
    <path d="M24 4 L28 18 L43 18 L31 27 L36 42 L24 33 L12 42 L17 27 L5 18 L20 18 Z" fill="${YELLOW}" ${O}/>
    <circle cx="24" cy="24" r="5" fill="currentColor" ${T}/>
  `),
  thorn: wrap(`
    <path d="M6 34 C14 26 22 30 26 22 C30 14 38 14 42 10" fill="none" stroke="${GREEN_DARK}" stroke-width="5" stroke-linecap="round"/>
    <path d="M6 34 C14 26 22 30 26 22 C30 14 38 14 42 10" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M13 29 L10 22 L17 27 Z M22 26 L24 34 L27 26 Z M30 16 L28 9 L34 14 Z M37 12 L42 18 L40 11 Z" fill="${CREAM}" ${T}/>
  `),
  snowflake: wrap(`
    <path d="M24 5 V43 M7.5 14.5 L40.5 33.5 M40.5 14.5 L7.5 33.5" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>
    <path d="M24 5 V43 M7.5 14.5 L40.5 33.5 M40.5 14.5 L7.5 33.5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
    <path d="M19 9 L24 13 L29 9 M19 39 L24 35 L29 39" fill="none" ${T}/>
    <circle cx="24" cy="24" r="4.5" fill="${ICE}" ${T}/>
  `),
  flame: wrap(`
    <path d="M24 43 C13 43 8 35 10 26 C12 19 18 17 17 8 C25 12 29 18 28 24 C31 22 32 19 32 16 C38 21 40 28 38 34 C36 40 31 43 24 43 Z" fill="currentColor" ${O}/>
    <path d="M24 42 C19 42 17 38 18 34 C19 31 22 30 22 26 C26 29 29 32 28 37 C27 40 26 42 24 42 Z" fill="${YELLOW}" ${T}/>
  `),
  tower: wrap(`
    <path d="M12 42 V18 H16 V12 H21 V18 H27 V12 H32 V18 H36 V42 Z" fill="${STONE}" ${O}/>
    <path d="M20 42 V33 A4 4 0 0 1 28 33 V42" fill="${INK}"/>
    <path d="M30 10 C33 4 40 6 38 12 C42 12 42 18 37 18" fill="currentColor" ${T}/>
    <path d="M8 30 L40 22" stroke="${RED}" stroke-width="3.4" stroke-linecap="round"/>
  `),
  cloak: wrap(`
    <path d="M24 6 C18 6 14 11 13 17 L7 40 Q24 44 41 40 L35 17 C34 11 30 6 24 6 Z" fill="currentColor" ${O}/>
    <path d="M17 16 Q24 22 31 16 Q28 10 24 10 Q20 10 17 16 Z" fill="${INK}"/>
    <path d="M18 22 L14 39 M30 22 L34 39" fill="none" stroke="${CREAM}" stroke-width="2" stroke-linecap="round" opacity="0.65"/>
  `),
  dagger: wrap(`
    <path d="M38 8 L28 11 L15 24 L24 33 L37 20 Z" fill="${STEEL}" ${O}/>
    <path d="M36 10 L21 25" fill="none" stroke="${CREAM}" stroke-width="2" stroke-linecap="round"/>
    <path d="M12 21 L27 36" stroke="${GOLD}" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M12 21 L27 36" fill="none" ${T}/>
    <path d="M16 32 L8 40" stroke="${WOOD}" stroke-width="4.5" stroke-linecap="round"/>
    <circle cx="8" cy="40" r="3" fill="${GOLD}" ${T}/>
  `),
  star: wrap(`
    <path d="M24 5 L29.5 17.5 L43 19 L33 28.5 L35.8 42 L24 35.5 L12.2 42 L15 28.5 L5 19 L18.5 17.5 Z" fill="currentColor" ${O}/>
    <path d="M24 12 L27 20 L35 21 L29 26.5 L30.5 34.5 L24 30.5 L17.5 34.5 L19 26.5 L13 21 L21 20 Z" fill="${YELLOW}" ${T}/>
  `),
  bolt: wrap(`
    <path d="M28 4 L11 26 H23 L18 44 L37 21 H25 Z" fill="${YELLOW}" ${O}/>
    <path d="M25 10 L17 23 H25 L22 36" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  `),
  crown: wrap(`
    <path d="M7 35 L5 15 L16 24 L24 10 L32 24 L43 15 L41 35 Z" fill="${GOLD}" ${O}/>
    <rect x="7" y="34" width="34" height="6" rx="2" fill="${GOLD_DARK}" ${O}/>
    <circle cx="24" cy="24" r="3" fill="currentColor" ${T}/>
    <circle cx="14" cy="28" r="2.2" fill="${RED}" ${T}/>
    <circle cx="34" cy="28" r="2.2" fill="${SKY}" ${T}/>
  `),
  skull: wrap(`
    <path d="M24 6 C14 6 8 13 8 22 C8 28 11 32 15 34 V40 H33 V34 C37 32 40 28 40 22 C40 13 34 6 24 6 Z" fill="${CREAM}" ${O}/>
    <circle cx="17.5" cy="22" r="4.2" fill="${INK}"/>
    <circle cx="30.5" cy="22" r="4.2" fill="${INK}"/>
    <path d="M24 27 L21.5 31 H26.5 Z" fill="${INK}"/>
    <path d="M19 35 V40 M24 35 V40 M29 35 V40" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>
  `),
  hammer: wrap(`
    <rect x="21" y="20" width="6" height="23" rx="2" fill="${WOOD}" ${O}/>
    <rect x="9" y="8" width="30" height="14" rx="3" fill="currentColor" ${O}/>
    <path d="M13 11 V19 M35 11 V19" stroke="${CREAM}" stroke-width="2.2" stroke-linecap="round" opacity="0.75"/>
  `),
  coin: wrap(`
    <circle cx="24" cy="24" r="17" fill="${GOLD}" ${O}/>
    <circle cx="24" cy="24" r="11.5" fill="${GOLD_DARK}" ${T}/>
    <path d="M24 16 V32 M20 19.5 C20 17.5 28 17.5 28 20.5 C28 23.5 20 24 20 27.5 C20 30.5 28 30.5 28 28.5" fill="none" stroke="${CREAM}" stroke-width="2.6" stroke-linecap="round"/>
  `),
};

/** Re-used shop icons (they already fit the style). */
const FROM_SHOP: Record<string, string> = {
  heart: 'heart',
  sword: 'sword',
  boot: 'boot',
  shield: 'shield',
  clock: 'hourglass',
};

const KEYSTONE: Record<string, string> = {
  // ---- Barney (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_garrik_nothing_to_hide: wrap(`
    <path d="M9 44 C9 30 13 20 24 20 C35 20 39 30 39 44 Z" fill="${SKIN}" ${O}/>
    <path d="M17 30 C19 33 22 33 23 30 M25 30 C26 33 29 33 31 30" fill="none" stroke="${SKIN_DARK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M24 3 L36 8 V16 C36 23 30 27 24 29 C18 27 12 23 12 16 V8 Z" fill="${STEEL}" fill-opacity="0.85" ${O}/>
    <path d="M24 9 V22 M18 14 H30" stroke="${GOLD}" stroke-width="3" stroke-linecap="round"/>
  `),
  ks_garrik_earthshaker: wrap(`
    <path d="M4 40 H44" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    <path d="M24 40 L18 46 M24 40 L31 46 M24 40 L12 42 M24 40 L37 42" stroke="${ORANGE}" stroke-width="2.6" stroke-linecap="round"/>
    <rect x="21.5" y="16" width="5" height="22" rx="1.5" fill="${WOOD}" ${O}/>
    <rect x="10" y="6" width="28" height="12" rx="2.5" fill="${STEEL}" ${O}/>
    <path d="M14 9 V15 M34 9 V15" stroke="${STEEL_DARK}" stroke-width="2"/>
    <path d="M4 30 Q8 26 12 30 M36 30 Q40 26 44 30" fill="none" stroke="${YELLOW}" stroke-width="2.6" stroke-linecap="round"/>
  `),
  ks_garrik_berserk: wrap(`
    <path d="M24 44 C12 44 6 36 8 26 C9 20 13 17 12 9 C18 13 20 17 20 21 C22 15 26 11 26 4 C34 11 40 20 40 30 C40 38 33 44 24 44 Z" fill="${RED}" ${O}/>
    <path d="M14 26 L21 29 M34 26 L27 29" stroke="${INK}" stroke-width="3.4" stroke-linecap="round"/>
    <circle cx="19" cy="31" r="2.4" fill="${YELLOW}"/><circle cx="29" cy="31" r="2.4" fill="${YELLOW}"/>
    <path d="M17 38 Q24 34 31 38" fill="none" ${T}/>
  `),

  // ---- Fungalina (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_lyra_fungal_bloom: wrap(`
    <path d="M18 44 V28 H30 V44 Z" fill="${CREAM}" ${O}/>
    <path d="M5 28 C5 14 14 6 24 6 C34 6 43 14 43 28 Z" fill="${RED}" ${O}/>
    <circle cx="16" cy="18" r="3.2" fill="${CREAM}" ${T}/><circle cx="28" cy="13" r="2.6" fill="${CREAM}" ${T}/><circle cx="34" cy="21" r="3" fill="${CREAM}" ${T}/>
    <path d="M10 44 L14 38 M38 44 L34 38" stroke="${GREEN_DARK}" stroke-width="3" stroke-linecap="round"/>
  `),
  ks_lyra_apocalypse: wrap(`
    <path d="M20 44 V30 C17 29 16 26 18 24 H30 C32 26 31 29 28 30 V44 Z" fill="${MOSS}" ${O}/>
    <path d="M8 22 C2 22 2 12 9 12 C9 5 18 3 21 8 C24 2 34 3 34 10 C42 9 46 19 38 22 Z" fill="${MOSS}" ${O}/>
    <path d="M12 16 C14 14 17 14 18 16 M26 13 C28 11 31 11 32 14" fill="none" stroke="${GREEN_DARK}" stroke-width="2" stroke-linecap="round"/>
    <path d="M4 44 H44" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
  `),
  ks_lyra_hunters_volley: wrap(`
    <path d="M24 44 V10 M24 44 L10 14 M24 44 L38 14" stroke="${INK}" stroke-width="5.4" stroke-linecap="round"/>
    <path d="M24 44 V10 M24 44 L10 14 M24 44 L38 14" stroke="${YELLOW}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M24 4 L19 12 H29 Z M8 8 L6 17 L14 14 Z M40 8 L34 14 L42 17 Z" fill="${STEEL}" ${T}/>
    <circle cx="24" cy="40" r="4" fill="${GREEN}" ${T}/>
  `),

  // ---- Abuelo (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_vaelen_immolation: wrap(`
    <path d="M24 46 C12 46 6 38 8 28 C9 22 14 19 13 10 C20 14 22 19 22 23 C24 17 28 12 28 5 C36 12 42 21 42 31 C42 40 34 46 24 46 Z" fill="${ORANGE}" ${O}/>
    <circle cx="24" cy="27" r="6" fill="${SKIN}" ${T}/>
    <path d="M18 34 C18 42 30 42 30 34 Z" fill="${STEEL}" ${T}/>
    <path d="M21 27 H22 M26 27 H27" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
  `),
  ks_vaelen_meteor_shower: wrap(`
    <path d="M4 44 H44" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    ${[
      [12, 34],
      [24, 26],
      [36, 18],
    ]
      .map(
        ([x, y]) => `
      <path d="M${x - 2} ${y - 2} L${x - 9} ${y - 13}" stroke="${ORANGE}" stroke-width="4" stroke-linecap="round"/>
      <circle cx="${x}" cy="${y}" r="5" fill="${STONE}" ${O}/>
      <circle cx="${x + 1.5}" cy="${y - 1}" r="1.4" fill="${YELLOW}"/>`
      )
      .join('')}
  `),
  ks_vaelen_phoenix: wrap(`
    <path d="M24 38 C18 30 8 32 3 22 C11 24 15 22 18 26 C14 18 14 12 20 6 C21 14 24 18 24 22 C24 18 27 14 28 6 C34 12 34 18 30 26 C33 22 37 24 45 22 C40 32 30 30 24 38 Z" fill="${ORANGE}" ${O}/>
    <path d="M24 38 L20 46 M24 38 L28 46 M24 38 V46" stroke="${YELLOW}" stroke-width="2.6" stroke-linecap="round"/>
    <circle cx="24" cy="26" r="3" fill="${YELLOW}" ${T}/>
  `),

  // ---- Brrr-gitta (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_mirella_circulation: wrap(`
    <path d="M8 30 L10 14 L17 22 L24 10 L31 22 L38 14 L40 30 Z" fill="${GOLD}" ${O}/>
    <path d="M8 30 H40 V35 H8 Z" fill="${GOLD_DARK}" ${O}/>
    <circle cx="24" cy="21" r="2.4" fill="${SKY}" ${T}/>
    <path d="M4 40 C10 36 14 44 20 40 C26 36 30 44 36 40 C40 37 42 39 44 40" fill="none" stroke="${SKY}" stroke-width="3" stroke-linecap="round"/>
    <path d="M6 8 L9 5 M42 8 L39 5" stroke="${ICE}" stroke-width="2.4" stroke-linecap="round"/>
  `),
  ks_mirella_absolute_zero: wrap(`
    <rect x="19" y="4" width="10" height="30" rx="5" fill="${CREAM}" ${O}/>
    <circle cx="24" cy="37" r="7.5" fill="${SKY}" ${O}/>
    <path d="M24 30 V12" stroke="${SKY}" stroke-width="4" stroke-linecap="round"/>
    <path d="M32 10 H36 M32 16 H35 M32 22 H36" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M8 12 V24 M3 15 L13 21 M13 15 L3 21" stroke="${SKY_DARK}" stroke-width="2.2" stroke-linecap="round"/>
  `),
  ks_mirella_diamond_dust: wrap(`
    <path d="M14 14 H34 L42 22 L24 44 L6 22 Z" fill="${ICE}" ${O}/>
    <path d="M6 22 H42 M14 14 L19 22 L24 44 L29 22 L34 14 M19 22 L24 14 L29 22" fill="none" ${T}/>
    <path d="M40 4 V10 M37 7 H43 M8 4 V8 M6 6 H10 M44 36 V40 M42 38 H46" stroke="${VIOLET}" stroke-width="2.2" stroke-linecap="round"/>
  `),

  // ---- Sister Bedpania (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_bedpania_contagious_hiccups: wrap(`
    <circle cx="24" cy="24" r="18" fill="none" stroke="#2dd4bf" stroke-width="4" stroke-dasharray="6 4"/>
    <circle cx="24" cy="24" r="11" fill="#5eead4" ${O}/>
    <circle cx="13" cy="11" r="4" fill="${YELLOW}" ${T}/>
    <circle cx="37" cy="12" r="3.5" fill="${YELLOW}" ${T}/>
    <circle cx="38" cy="36" r="4" fill="${CREAM}" ${T}/>
    <path d="M20 22 H21 M27 22 H28 M20 28 Q24 25 28 28" fill="none" ${T}/>
  `),
  ks_bedpania_miracle_elixir: wrap(`
    <rect x="20" y="5" width="8" height="7" rx="1.5" fill="${GOLD}" ${O}/>
    <path d="M19 12 H29 L38 28 C40 35 35 42 24 42 C13 42 8 35 10 28 Z" fill="#2dd4bf" ${O}/>
    <path d="M24 21 V35 M17 28 H31" stroke="${CREAM}" stroke-width="3.8" stroke-linecap="round"/>
    <path d="M9 12 L13 10 M39 12 L35 10 M24 2 V4" stroke="${YELLOW}" stroke-width="2.6" stroke-linecap="round"/>
  `),
  ks_bedpania_doctors_orders: wrap(`
    <ellipse cx="26" cy="26" rx="14" ry="10" fill="${STEEL}" ${O}/>
    <ellipse cx="26" cy="26" rx="8" ry="5" fill="${STEEL_DARK}" ${T}/>
    <path d="M4 34 L14 28" stroke="${WOOD}" stroke-width="5.5" stroke-linecap="round"/>
    <path d="M10 10 L15 15 M38 8 L34 14 M24 5 V11" stroke="${YELLOW}" stroke-width="3" stroke-linecap="round"/>
  `),

  // ---- Sneaksworth (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_sneaksworth_backstab: wrap(`
    <path d="M24 6 C17 6 12 12 11 20 L7 40 Q24 44 41 40 L37 20 C36 12 31 6 24 6 Z" fill="${VIOLET}" ${O}/>
    <path d="M38 10 L20 28 L25 33 L43 15 Z" fill="${GOLD}" ${O}/>
    <path d="M15 33 L25 23" stroke="${CRIMSON_FLASH}" stroke-width="3" stroke-linecap="round"/>
    <path d="M24 14 L26 19 L31 20 L27 23 L28 28 L24 25 L20 28 L21 23 L17 20 L22 19 Z" fill="${YELLOW}" ${T}/>
  `),
  ks_sneaksworth_encore: wrap(`
    <circle cx="24" cy="26" r="16" fill="${VIOLET}" fill-opacity="0.35" stroke="${VIOLET}" stroke-width="2.5"/>
    <path d="M10 38 L34 10 L38 14 L14 42 Z" fill="${GOLD}" ${O}/>
    <path d="M38 38 L14 10 L10 14 L34 42 Z" fill="${STEEL}" ${O}/>
    <path d="M24 4 L26.5 10.5 L33 11.5 L28 16 L29.5 22.5 L24 19 L18.5 22.5 L20 16 L15 11.5 L21.5 10.5 Z" fill="${YELLOW}" ${T}/>
  `),
  ks_sneaksworth_grand_finale: wrap(`
    <path d="M24 4 L8 42 H40 Z" fill="${YELLOW}" fill-opacity="0.28" stroke="${GOLD}" stroke-width="2"/>
    <path d="M10 30 L7 14 L17 22 L24 9 L31 22 L41 14 L38 30 Z" fill="${GOLD}" ${O}/>
    <rect x="10" y="30" width="28" height="6" rx="2" fill="${GOLD_DARK}" ${O}/>
    <path d="M16 40 L32 34 M32 40 L16 34" stroke="${STEEL}" stroke-width="3.2" stroke-linecap="round"/>
  `),

  // ---- Barnaby (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_barnaby_audit_penalty: wrap(`
    <path d="M24 6 L38 12 V23 C38 32 31 39 24 43 C17 39 10 32 10 23 V12 Z" fill="${STEEL}" ${O}/>
    <path d="M24 8 L20 20 L27 25 L22 36" fill="none" stroke="${RED}" stroke-width="3.2" stroke-linecap="round"/>
    <rect x="15" y="18" width="18" height="9" rx="2" fill="${WOOD}" ${O}/>
    <path d="M18 22 H30" stroke="${RED}" stroke-width="2.6" stroke-linecap="round"/>
  `),
  ks_barnaby_severance_package: wrap(`
    <rect x="9" y="10" width="30" height="32" rx="3" fill="${CREAM}" ${O}/>
    <path d="M14 18 H34 M14 25 H30 M14 32 H26" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M7 22 L41 14" stroke="${RED}" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M33 6 C37 11 39 16 35 21 C31 18 30 12 33 6 Z" fill="${ORANGE}" ${T}/>
  `),
  ks_barnaby_executive_bonus: wrap(`
    <path d="M24 7 C15 7 10 13 10 21 C10 26 13 30 16 32 V37 H32 V32 C35 30 38 26 38 21 C38 13 33 7 24 7 Z" fill="${CREAM}" ${O}/>
    <circle cx="18.5" cy="20" r="3.6" fill="${GREEN}" ${T}/>
    <circle cx="29.5" cy="20" r="3.6" fill="${GREEN}" ${T}/>
    <path d="M24 37 L20 45 H28 Z" fill="${RED}" ${T}/>
    <path d="M12 10 L16 4 L24 8 L32 4 L36 10 Z" fill="${GOLD}" ${T}/>
  `),

  // ---- Reginald (3): Signature Lv 6 + both Lv 9 capstones ----
  ks_reginald_compound_interest: wrap(`
    <rect x="8" y="18" width="32" height="22" rx="3" fill="${WOOD}" ${O}/>
    <path d="M14 18 V40 M34 18 V40" stroke="${GOLD}" stroke-width="3.2"/>
    <circle cx="18" cy="14" r="6" fill="${GOLD}" ${O}/>
    <circle cx="29" cy="11" r="6.5" fill="${YELLOW}" ${O}/>
    <path d="M29 7.5 V14.5 M25.5 11 H32.5" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>
  `),
  ks_reginald_vip_express: wrap(`
    <rect x="8" y="16" width="32" height="24" rx="3.5" fill="${WOOD}" ${O}/>
    <path d="M14 16 V40 M34 16 V40" stroke="${GOLD}" stroke-width="3.5"/>
    <path d="M19 16 V11 A5 5 0 0 1 29 11 V16" fill="none" stroke="${GOLD}" stroke-width="3.2" stroke-linecap="round"/>
    <rect x="20" y="24" width="8" height="6" rx="1.5" fill="${GOLD}" ${T}/>
    <path d="M15 8 L17 4 L24 7 L31 4 L33 8 Z" fill="${YELLOW}" ${T}/>
  `),
  ks_reginald_custom_duty: wrap(`
    <rect x="21" y="18" width="6" height="25" rx="2" fill="${WOOD}" ${O}/>
    <rect x="9" y="7" width="30" height="14" rx="3" fill="${GOLD}" ${O}/>
    <path d="M13 10 V18 M35 10 V18" stroke="${GOLD_DARK}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M24 3 L27 9 L33 10 L28 14 L29 20 L24 17 L19 20 L20 14 L15 10 L21 9 Z" fill="${YELLOW}" ${T}/>
  `),
};

/** Dropped secondary keystone keys from Heroes 1-5 reuse shared tinted glyphs (Q12). */
const KEYSTONE_SHARED_ALIAS: Record<string, string> = {
  ks_garrik_come_at_me: 'stun',
  ks_garrik_blood_up: 'fang',
  ks_garrik_glass_torso: 'shield',
  ks_lyra_unwashed_aura: 'thorn',
  ks_lyra_rhythm: 'boot',
  ks_lyra_downwind: 'snowflake',
  ks_vaelen_chain_reaction: 'flame',
  ks_vaelen_shared_salve: 'regen',
  ks_vaelen_controlled_burn: 'heart',
  ks_mirella_ice_prison: 'snowflake',
  ks_mirella_shatter: 'crit',
  ks_mirella_colder_heart: 'regen',
  ks_bedpania_double_dosage: 'shield',
  ks_bedpania_triage_economy: 'coin',
  ks_bedpania_spicy_poultice: 'flame',
};

/** Maps Heroes 6-8 signature Lv 6 + both Lv 9 capstone node IDs to their unique keystone SVGs. */
const NODE_KEYSTONE_OVERRIDE: Record<string, string> = {
  sneaksworth_A4k: 'ks_sneaksworth_backstab',
  sneaksworth_A6k: 'ks_sneaksworth_encore',
  sneaksworth_B6k: 'ks_sneaksworth_grand_finale',
  barnaby_B4k: 'ks_barnaby_audit_penalty',
  barnaby_A6k: 'ks_barnaby_severance_package',
  barnaby_B6k: 'ks_barnaby_executive_bonus',
  reginald_A4k: 'ks_reginald_compound_interest',
  reginald_A6k: 'ks_reginald_vip_express',
  reginald_B6k: 'ks_reginald_custom_duty',
};

export const KEYSTONE_ICON_KEYS = Object.keys(KEYSTONE);
export const MINOR_ICON_KEYS = Object.keys(MINOR);

/** SVG markup for a skill node icon key (and optional nodeId for Heroes 6-8 unique keystones). */
export function skillIcon(key: string, nodeId?: string): string {
  if (nodeId && NODE_KEYSTONE_OVERRIDE[nodeId]) {
    const k = NODE_KEYSTONE_OVERRIDE[nodeId];
    if (KEYSTONE[k]) return KEYSTONE[k];
  }
  if (KEYSTONE[key]) return KEYSTONE[key];
  const alias = KEYSTONE_SHARED_ALIAS[key];
  if (alias) {
    if (MINOR[alias]) return MINOR[alias];
    if (FROM_SHOP[alias]) return shopIcon(FROM_SHOP[alias]);
  }
  if (MINOR[key]) return MINOR[key];
  if (FROM_SHOP[key]) return shopIcon(FROM_SHOP[key]);
  return MINOR.crit;
}

/** Every key the trees use resolves to a real drawing (used by a dev check). */
export function hasSkillIcon(key: string): boolean {
  return Boolean(KEYSTONE[key] || KEYSTONE_SHARED_ALIAS[key] || MINOR[key] || FROM_SHOP[key]);
}

/** Header crest per hero: a keystone drawing that sums the hero up. */
export const HERO_SKILL_CREST: Record<string, string> = {
  garrik: 'ks_garrik_earthshaker',
  lyra: 'ks_lyra_fungal_bloom',
  vaelen: 'ks_vaelen_phoenix',
  mirella: 'ks_mirella_circulation',
  bedpania: 'ks_bedpania_miracle_elixir',
  sneaksworth: 'ks_sneaksworth_encore',
  barnaby: 'ks_barnaby_executive_bonus',
  reginald: 'ks_reginald_vip_express',
};
