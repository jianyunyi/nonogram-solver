import assert from 'node:assert/strict';
import { readPuzzle, gridText, solvePuzzle } from './main.ts';
import { solveFast } from './fast.ts';

function clues(s) { return (s.match(/#+/g) ?? []).map(x => x.length); }
function puzzle(rows) {
  const width = rows[0].length, height = rows.length;
  const all = rows.concat(Array.from({ length: width }, (_, x) => rows.map(r => r[x]).join('')));
  return readPuzzle([`${width} ${height}`, ...all.map(s => clues(s).join(' ') || '0')].join('\n'));
}
function verify(p, r) {
  assert(r.solved);
  const rows = gridText(p, r.grid).trimEnd().split('\n');
  assert.equal(rows.length, p.height);
  for (const row of rows) assert.match(row, new RegExp(`^[#.]{${p.width}}$`));
  const all = rows.concat(Array.from({ length: p.width }, (_, x) => rows.map(r => r[x]).join('')));
  assert.deepEqual(all.map(clues), p.clues);
}
let cases = 0;
for (let mask = 0; mask < 512; mask++) {
  const rows = Array.from({ length: 3 }, (_, y) => Array.from({ length: 3 }, (_, x) => mask & (1 << (y * 3 + x)) ? '#' : '.').join(''));
  const p = puzzle(rows);
  verify(p, solvePuzzle(p, 1000000));
  verify(p, solveFast(p, 1000000));
  verify(p, solveFast(p, 1000000, false));
  cases++;
}
let state = 0x12345678;
for (let t = 0; t < 160; t++) {
  const width = 4 + t % 9, height = 4 + (t * 7) % 9;
  const rows = Array.from({ length: height }, () => Array.from({ length: width }, () => {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    return (state >>> 0) % 100 < 45 + t % 20 ? '#' : '.';
  }).join(''));
  const p = puzzle(rows);
  verify(p, solvePuzzle(p, 20000000));
  verify(p, solveFast(p, 20000000));
  verify(p, solveFast(p, 20000000, false));
  cases++;
}
for (const rows of [['.'], ['#'], ['####'], ['#', '.', '#'], ['....', '....']]) {
  const p = puzzle(rows); verify(p, solvePuzzle(p)); cases++;
}
const p = puzzle(['#.#.', '.#.#', '#.#.', '.#.#']);
for (const solve of [solvePuzzle, solveFast]) {
  const a = solve(p, 0), b = solve(p, 0);
  assert(!a.solved); assert.deepEqual(a, b);
  assert.equal(gridText(p, a.grid).length, 20);
}
console.log(`Validated ${cases} planted puzzles and deterministic zero-budget fallbacks.`);
