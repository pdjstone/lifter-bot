// Level files. Version 2 (current) keeps everything about a cell in its stack:
//
//   {"v":2, "id", "w", "h", "floor"?, "bot":[x,y,dir], "cells":{"x,y":[codes, bottom first]},
//    "noLift"?, "yaw"?, "tip"?, "best"?, "solution"?}
//
// Cell codes: w wall · c crate · aR arrow crate · bR double-arrow crate · lR / hR movable ramp crate, lower / upper
// piece · LR / HR fixed ramp, lower / upper half · p:<crate code> pad that needs that crate. R is a direction (0 N,
// 1 E, 2 S, 3 W; for ramps, uphill); a crate's colour is an optional digit after that (0 orange, 1 blue, 2 pink, 3 teal);
// P is a platform wall: a thin plate at a wall's height with space under it; a fixed ramp half with a trailing p
// (L2p, H2p) is a platform ramp. The bot can drive into an empty slot under a platform wall or a platform ramp's upper half.
// e is an empty space (a spacer in the editor, or a slot a box was pulled out of): walls, fixed ramps or a box slot
// can sit on it, and a box can go into it in play. Spacers left on top of a stack are dropped for play.
// a trailing r makes any box rugged (c1r, a13r, l2r): it can be put down from a height and drops onto what's below.
// A pad sits on the walls of its cell, before any crates: ["w","p:a12","c"] is a pink arrow pad facing E on a wall,
// with an orange crate on it. A trailing d makes a double pad (p:c1d): it needs two of those crates stacked on it. "solution" is a shortest known solution as actions FBLRGTUD (see rules.ts ACODE).
//
// Version 1 (the prototype's) kept fixed ramps in "ramps":[[x,y,dir]] (the lower cell; the upper is next to it
// uphill, at the same height) and pads in "pads":[[x,y,symbol?,dir?,colour?,count?]] (count 2 for a double pad; a 7th entry, layer, puts it under empty space, e.g. under a platform). toV2 converts it; toV1 converts back
// for the prototype while it's still in use.
import { DX, DY } from './rules.ts';

export interface Level {
  v: 2;
  id?: string;
  w?: number;
  h?: number;
  floor?: string[];
  bot: [number, number, number];
  cells: Record<string, string[]>;
  noLift?: boolean;
  yaw?: number;
  tip?: string;
  best?: number;
  solution?: string;
}

export interface LevelV1 {
  v?: 1;
  id?: string;
  w?: number;
  h?: number;
  floor?: string[];
  bot: [number, number, number];
  cells: Record<string, string[]>;
  /** [x, y, uphill, platform?]: a 4th entry 1 makes it a platform ramp */
  ramps?: ([number, number, number] | [number, number, number, number])[];
  /** [x, y, symbol?, dir?, colour?, count?, layer?]: a layer puts the pad at that height in its stack, on the floor (or
   * wall) under an empty space, such as under a platform (Paul 2027-01-02); without one it sits on top of the walls */
  pads?: [number, number, (string | null)?, number?, number?, number?, number?][];
  noLift?: boolean;
  yaw?: number;
  tip?: string;
  best?: number;
  solution?: string;
}

const SYM_CODE: Record<string, string> = { arrow: 'a', bar: 'b' };
const CODE_SYM: Record<string, string> = { a: 'arrow', b: 'bar' };

/** the fields in the order they're written */
const ORDER = ['id', 'v', 'w', 'h', 'floor', 'bot', 'cells', 'noLift', 'yaw', 'tip', 'best', 'solution'] as const;
function ordered(L: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const k of ORDER) if (L[k] !== undefined) o[k] = L[k];
  for (const k in L) if (!(k in o) && L[k] !== undefined) o[k] = L[k];
  return o;
}
/** cells sorted by row, then column, so files diff well */
function sortCells(cells: Record<string, string[]>): Record<string, string[]> {
  const key = (k: string) => { const [x, y] = k.split(',').map(Number); return y * 1000 + x; };
  return Object.fromEntries(Object.keys(cells).sort((a, b) => key(a) - key(b)).map(k => [k, cells[k]]));
}

export function isV1(L: Level | LevelV1): L is LevelV1 { return L.v !== 2; }

/** any level (v1 or v2) as v2 */
export function toV2(L: Level | LevelV1, keepTopSpacers = false): Level {
  if (!isV1(L)) return L;
  const cells: Record<string, string[]> = {};
  for (const k in L.cells) cells[k] = [...L.cells[k]];
  const at = (x: number, y: number) => (cells[x + ',' + y] ||= []);
  const w = L.w || 10, h = L.h || 10, inGrid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h;
  for (const [x, y, r, plat] of L.ramps || []) {
    if (!inGrid(x, y)) continue;
    const lo = at(x, y), b = lo.length, ux = x + DX[r], uy = y + DY[r], pl = plat ? 'p' : '';
    lo.push('L' + r + pl);
    if (!inGrid(ux, uy)) continue;
    const up = at(ux, uy);
    // v1 puts the upper half at the lower half's height, whatever is under it
    if (up.length !== b || up.some(c => c !== 'w' && c !== 'P' && c !== 'e')) throw new Error(`Ramp at ${x},${y}: its upper cell ${ux},${uy} isn't ${b} walls high`);
    up.push('H' + r + pl);
  }
  for (const [x, y, s, r, k, n, z] of L.pads || []) {
    const st = at(x, y);
    let i = 0; while (st[i] === 'w' || st[i] === 'P' || st[i] === 'e') i++;
    if (z != null && z < i && st[z] === 'e' && (z === 0 || st[z - 1] === 'w' || st[z - 1] === 'P')) i = z; // a pad under empty space
    const crate = s ? SYM_CODE[s] + (r || 0) + (k ? k : '') : 'c' + (k ? k : '');
    st.splice(i, 0, 'p:' + crate + (n === 2 ? 'd' : ''));
  }
  // spacers ('e', the editor's empty space that walls or ramps can sit on) left on top of a stack mean nothing in play
  if (!keepTopSpacers) for (const k in cells) { const st = cells[k]; while (st[st.length - 1] === 'e') st.pop(); if (!st.length) delete cells[k]; }
  const { ramps, pads, ...rest } = L;
  return ordered({ ...rest, v: 2, cells: sortCells(cells) }) as unknown as Level;
}

/** a v2 level in the prototype's v1 format. Throws for fixed ramps v1 can't express (a lone half, or halves at
 * different heights). */
export function toV1(L: Level): LevelV1 {
  const cells: Record<string, string[]> = {}, ramps: NonNullable<LevelV1['ramps']> = [];
  const pads: NonNullable<LevelV1['pads']> = [];
  const halves = new Map<string, { part: 'L' | 'H'; r: number; b: number; p: boolean }>();
  for (const k in L.cells) {
    const [x, y] = k.split(',').map(Number), st: string[] = [], all = L.cells[k];
    const ter = all.filter(c => !c.startsWith('p:')); let top = 0; while (ter[top] === 'w' || ter[top] === 'P' || ter[top] === 'e') top++; // where a pad sits unless it has a layer
    for (const c of all) {
      if (c.startsWith('p:')) {
        const dbl = c.endsWith('d'), p = c.slice(2, dbl ? -1 : undefined), k2 = (n: number) => +(p[n] || 0);
        const pad: NonNullable<LevelV1['pads']>[number] = p[0] === 'c' ? [x, y, null, 0, k2(1)] : [x, y, CODE_SYM[p[0]], +p[1], k2(2)];
        if (dbl || st.length < top) pad.push(dbl ? 2 : 1);
        if (st.length < top) pad.push(st.length);
        pads.push(pad);
      } else if (/^[LH]\dp?$/.test(c)) halves.set(k, { part: c[0] as 'L' | 'H', r: +c[1], b: st.length, p: c.endsWith('p') });
      else st.push(c);
    }
    if (st.length) cells[k] = st;
  }
  for (const [k, hf] of halves) {
    if (hf.part !== 'L') continue;
    const [x, y] = k.split(',').map(Number), uk = (x + DX[hf.r]) + ',' + (y + DY[hf.r]), up = halves.get(uk);
    const w = L.w || 10, h = L.h || 10, ux = x + DX[hf.r], uy = y + DY[hf.r];
    const offGrid = ux < 0 || uy < 0 || ux >= w || uy >= h;
    if (!offGrid && (!up || up.part !== 'H' || up.r !== hf.r || up.b !== hf.b)) throw new Error(`Fixed ramp at ${k} has no matching upper half`);
    ramps.push(hf.p ? [x, y, hf.r, 1] : [x, y, hf.r]);
    halves.delete(uk);
  }
  for (const [k, hf] of halves) if (hf.part === 'H') throw new Error(`Fixed ramp upper half at ${k} has no lower half`);
  const { v, cells: _c, ...rest } = L;
  return ordered({ v: 1, ...rest, cells, ramps, pads }) as unknown as LevelV1;
}
