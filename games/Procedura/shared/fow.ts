/**
 * Shared Fog-of-War (FoW) grid constants, vision radii, coordinate transforms,
 * and fast RLE mask encoding/decoding shared between server and client.
 *
 * Grid covers [-FOW_WORLD_HALF, +FOW_WORLD_HALF) = [-224, +224) in XZ,
 * enclosing the entire 19-socket TILE_SIZE=64 hex-diamond ([-160, +160]) with margin.
 */

export const FOW_GRID_SIZE = 112;
export const FOW_CELL_SIZE = 4;
export const FOW_WORLD_HALF = 224;
export const FOW_WORLD_SPAN = 448;
export const FOW_TOTAL_CELLS = FOW_GRID_SIZE * FOW_GRID_SIZE; // 12544

export const HERO_VISION_RADIUS = 22;
export const FOUNTAIN_VISION_RADIUS = 32;
export const TURRET_VISION_RADIUS = 16.5;
export const ACE_VISION_RADIUS = 24;
export const INTERN_VISION_BONUS_PER_STACK = 1.5;
export const BEACON_VISION_RADIUS = 14;
export const COLLAPSE_VISION_MULT = 0.6;
export const COMBAT_REVEAL_RADIUS = 6;
export const COMBAT_REVEAL_SEC = 2.5;

/** 0 = unexplored, 1 = explored (memory fog), 2 = currently visible. */
export type FowCellState = 0 | 1 | 2;

export interface FowCellCoord {
  cx: number;
  cz: number;
}

export interface FowWorldPoint {
  x: number;
  z: number;
}

export interface FowVisionSource {
  x: number;
  z: number;
  radius: number;
}

const CHAR_UNEXPLORED = 'u';
const CHAR_EXPLORED = 'e';
const CHAR_VISIBLE = 'v';

function clampCellCoord(c: number): number {
  if (c <= 0) return 0;
  if (c >= FOW_GRID_SIZE) return FOW_GRID_SIZE - 1;
  return c;
}

export function fowCellIndex(cx: number, cz: number): number {
  return cz * FOW_GRID_SIZE + cx;
}

export function worldToFowCell(x: number, z: number): FowCellCoord {
  const cx = clampCellCoord(Math.floor((x + FOW_WORLD_HALF) / FOW_CELL_SIZE));
  const cz = clampCellCoord(Math.floor((z + FOW_WORLD_HALF) / FOW_CELL_SIZE));
  return { cx, cz };
}

export function fowCellToWorld(cx: number, cz: number): FowWorldPoint {
  return {
    x: -FOW_WORLD_HALF + (cx + 0.5) * FOW_CELL_SIZE,
    z: -FOW_WORLD_HALF + (cz + 0.5) * FOW_CELL_SIZE,
  };
}

export function createFowGrid(initialState: FowCellState = 0): Uint8Array {
  const grid = new Uint8Array(FOW_TOTAL_CELLS);
  if (initialState !== 0) {
    grid.fill(initialState);
  }
  return grid;
}

export function getFowStateAtWorld(
  grid: Uint8Array | ArrayLike<number>,
  x: number,
  z: number
): FowCellState {
  if (grid.length < FOW_TOTAL_CELLS) return 0;
  const { cx, cz } = worldToFowCell(x, z);
  const raw = grid[fowCellIndex(cx, cz)];
  return raw === 2 ? 2 : raw === 1 ? 1 : 0;
}

function stateToRleChar(val: number): string {
  if (val === 2) return CHAR_VISIBLE;
  if (val === 1) return CHAR_EXPLORED;
  return CHAR_UNEXPLORED;
}

/**
 * Encodes a 112x112 FoW grid into compact RLE format `<count?><u|e|v>`.
 * Digits precede the state char and are omitted when count === 1 (e.g. `12v3u` or `v3u`).
 */
export function encodeFowMask(grid: Uint8Array | ArrayLike<number>): string {
  if (grid.length !== FOW_TOTAL_CELLS) {
    throw new Error(
      `[FOW] Expected grid length ${FOW_TOTAL_CELLS}, received ${grid.length}`
    );
  }

  const tokens: string[] = [];
  let prev = grid[0] === 2 ? 2 : grid[0] === 1 ? 1 : 0;
  let run = 1;

  for (let i = 1; i < FOW_TOTAL_CELLS; i++) {
    const cur = grid[i] === 2 ? 2 : grid[i] === 1 ? 1 : 0;
    if (cur === prev) {
      run++;
    } else {
      const ch = stateToRleChar(prev);
      tokens.push(run === 1 ? ch : `${run}${ch}`);
      prev = cur;
      run = 1;
    }
  }
  const tailCh = stateToRleChar(prev);
  tokens.push(run === 1 ? tailCh : `${run}${tailCh}`);

  return tokens.join('');
}

/**
 * Decodes an RLE `<count?><u|e|v>` mask into `out` (zero allocations when `out` is provided).
 * Validates that the decoded cell count equals `FOW_TOTAL_CELLS` (12544).
 */
export function decodeFowMask(encoded: string, out?: Uint8Array): Uint8Array {
  if (out && out.length !== FOW_TOTAL_CELLS) {
    throw new Error(
      `[FOW] Output buffer length must be ${FOW_TOTAL_CELLS}, received ${out.length}`
    );
  }
  const target = out ?? new Uint8Array(FOW_TOTAL_CELLS);

  let writeIdx = 0;
  let runCount = 0;
  let hasDigits = false;

  for (let i = 0; i < encoded.length; i++) {
    const code = encoded.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      runCount = runCount * 10 + (code - 48);
      hasDigits = true;
      continue;
    }

    let state: FowCellState;
    if (code === 117) {
      // 'u'
      state = 0;
    } else if (code === 101) {
      // 'e'
      state = 1;
    } else if (code === 118) {
      // 'v'
      state = 2;
    } else {
      throw new Error(
        `[FOW] Invalid RLE token char "${encoded[i]}" at index ${i}`
      );
    }

    const count = hasDigits ? runCount : 1;
    if (count <= 0) {
      throw new Error(`[FOW] Invalid RLE zero run count at index ${i}`);
    }
    const end = writeIdx + count;
    if (end > FOW_TOTAL_CELLS) {
      throw new Error(
        `[FOW] RLE mask exceeds ${FOW_TOTAL_CELLS} cells (at index ${i})`
      );
    }
    target.fill(state, writeIdx, end);
    writeIdx = end;
    runCount = 0;
    hasDigits = false;
  }

  if (hasDigits) {
    throw new Error('[FOW] Trailing count without state character in RLE mask');
  }
  if (writeIdx !== FOW_TOTAL_CELLS) {
    throw new Error(
      `[FOW] RLE mask decoded ${writeIdx} cells, expected ${FOW_TOTAL_CELLS}`
    );
  }

  return target;
}
