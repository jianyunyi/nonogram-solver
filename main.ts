import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { solveFast } from './fast.ts';

export interface Puzzle {
  width: number;
  height: number;
  clues: number[][];
}

export function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split(/\r?\n/);
  const [width, height] = lines[0].trim().split(/\s+/).map(Number);
  const clues = lines.slice(1).map(s => s.trim() === '0' ? [] : s.trim().split(/\s+/).map(Number));
  if (clues.length !== width + height) throw new Error('Wrong clue count');
  return { width, height, clues };
}

export interface SolveResult {
  grid: Uint8Array;
  solved: boolean;
  work: number;
  lines: number;
  nodes: number;
  probes: number;
  unknown: number;
}

export function solvePuzzle(p: Puzzle, budget = 500_000_000): SolveResult {
  // Calibration: solved large cases p90 = 703 nodes / 138M work.
  // Retry with a different search order instead of extending a stalled tree.
  const first = solveFast(p, Math.min(budget, 160_000_000), true, 900);
  if (first.solved || first.work >= budget) return first;
  const second = solveFast(p, budget - first.work, false, 1800);
  const best = second.solved || second.unknown < first.unknown ? second : first;
  return { ...best, work: first.work + second.work, lines: first.lines + second.lines,
    nodes: first.nodes + second.nodes, probes: first.probes + second.probes };
}

export function gridText(p: Puzzle, grid: Uint8Array): string {
  const rows: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === 1 ? '#' : '.';
    rows.push(row);
  }
  return rows.join('\n') + '\n';
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const input = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const output = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const puzzles = readdirSync(input).sort().map(id => ({ id, p: readPuzzle(readFileSync(join(input, id, 'puzzle.txt'), 'utf8')) }));
  puzzles.sort((a, b) => a.p.width * a.p.height - b.p.width * b.p.height || a.id.localeCompare(b.id));
  // A 2B pool is below measured rate * 60 seconds * 0.65. Reserve each
  // remaining puzzle's usual solve cost before letting an early one retry.
  let pool = 2_000_000_000;
  for (let t = 0; t < puzzles.length; t++) {
    const { id, p } = puzzles[t], area = p.width * p.height;
    let reserve = 0;
    for (let j = t + 1; j < puzzles.length; j++) {
      const a = puzzles[j].p.width * puzzles[j].p.height;
      reserve += a < 1000 ? 200_000 : a < 3000 ? 20_000_000 : 160_000_000;
    }
    const cap = area < 500 ? 1_000_000 : area < 1000 ? 3_000_000 : area < 3000 ? 60_000_000 : 500_000_000;
    const r = solvePuzzle(p, Math.min(cap, Math.max(0, pool - reserve)));
    pool -= r.work;
    mkdirSync(join(output, id), { recursive: true });
    writeFileSync(join(output, id, 'solution.txt'), gridText(p, r.grid), { flag: 'wx' });
    console.error(JSON.stringify({ id, solved: r.solved, work: r.work, lines: r.lines, nodes: r.nodes, unknown: r.unknown }));
  }
}
