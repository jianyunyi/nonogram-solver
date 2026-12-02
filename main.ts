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

// Cells: 0 unknown, 1 filled, 2 empty. Work is charged in DP table entries.
function retiredSolver(p: Puzzle, budget = 100_000_000, probeLimit = 48): SolveResult {
  const { width: W, height: H, clues } = p;
  const grid = new Uint8Array(W * H);
  const lengths = clues.map((_, l) => l < H ? W : H);
  const steps = clues.map((_, l) => l < H ? 1 : W);
  const starts = clues.map((_, l) => l < H ? l * W : l - H);
  const missing = Int16Array.from(lengths);
  const trail: number[] = [];
  const queued = new Uint8Array(W + H);
  const queue: number[] = [];
  let head = 0, unknown = grid.length, work = 0, lineCalls = 0, nodes = 0, probes = 0;
  let best = grid.slice(), bestUnknown = unknown;
  const maxN = Math.max(W, H);
  const stride = maxN + 2;
  const maxK = Math.max(...clues.map(c => c.length));
  const forward = new Float64Array((maxK + 1) * stride);
  const backward = new Uint8Array(forward.length);
  const cells = new Uint8Array(stride);
  const emptyPrefix = new Int16Array(stride);
  const canEmpty = new Uint8Array(stride);
  const fillDiff = new Int16Array(stride);
  const trialValues = new Uint8Array(grid.length);
  const impact = new Float64Array(grid.length);

  function enqueue(l: number) {
    if (!queued[l]) { queued[l] = 1; queue.push(l); }
  }
  function setCell(i: number, value: number, source = -1) {
    grid[i] = value;
    trail.push(i);
    unknown--;
    const row = (i / W) | 0, col = i % W;
    missing[row]--; missing[H + col]--;
    if (row !== source) enqueue(row);
    if (H + col !== source) enqueue(H + col);
  }
  function resetQueue() {
    for (let i = head; i < queue.length; i++) queued[queue[i]] = 0;
    queue.length = 0; head = 0;
  }
  function undo(mark: number) {
    resetQueue();
    while (trail.length > mark) {
      const i = trail.pop()!;
      grid[i] = 0; unknown++;
      missing[(i / W) | 0]++; missing[H + i % W]++;
    }
  }

  // A path consumes either an empty cell, or a whole block and its following
  // separator. An extra empty sentinel lets the last block end at the boundary.
  // Forward reachability and backward support consider every legal placement.
  function line(l: number): boolean {
    const n = lengths[l], clue = clues[l], k = clue.length;
    work += (n + 2) * (k + 1);
    lineCalls++;
    const start = starts[l], step = steps[l];
    for (let i = 0, at = start; i < n; i++, at += step) {
      cells[i] = grid[at];
      emptyPrefix[i + 1] = emptyPrefix[i] + (cells[i] === 2 ? 1 : 0);
    }
    cells[n] = 2;
    const used = (k + 1) * stride;
    forward.fill(0, 0, used);
    forward[0] = 1;
    for (let i = 0; i <= n; i++) {
      if (cells[i] === 1) break;
      forward[i + 1] = 1;
    }
    for (let j = 1; j <= k; j++) {
      const off = j * stride, prev = off - stride, len = clue[j - 1];
      for (let i = 1; i <= n + 1; i++) {
        if (cells[i - 1] === 1) continue;
        let ways = forward[off + i - 1];
        const s = i - len - 1;
        if (s >= 0 && emptyPrefix[i - 1] === emptyPrefix[s]) ways += forward[prev + s];
        forward[off + i] = ways;
      }
    }
    if (forward[k * stride + n + 1] === 0) return false;
    if (missing[l] === 0) return true;
    backward.fill(0, 0, used);
    backward[k * stride + n + 1] = 1;
    canEmpty.fill(0, 0, n + 1);
    fillDiff.fill(0, 0, n + 1);
    for (let j = k; j >= 0; j--) {
      const off = j * stride, next = off + stride, len = clue[j];
      for (let i = n; i >= 0; i--) {
        if (forward[off + i] === 0) continue;
        let ok = false;
        if (cells[i] !== 1 && backward[off + i + 1]) {
          ok = true; canEmpty[i] = 1;
        }
        const e = i + len;
        if (j < k && e <= n && cells[e] !== 1 && emptyPrefix[e] === emptyPrefix[i] && backward[next + e + 1]) {
          ok = true; fillDiff[i]++; fillDiff[e]--; canEmpty[e] = 1;
        }
        if (ok) backward[off + i] = 1;
      }
    }
    let coverage = 0;
    for (let i = 0, at = start; i < n; i++, at += step) {
      coverage += fillDiff[i];
      if (grid[at] !== 0) continue;
      if (coverage === 0) setCell(at, 2, l);
      else if (!canEmpty[i]) setCell(at, 1, l);
    }
    return true;
  }
  // 0 contradiction, 1 fixed point, 2 work limit.
  function propagate(): number {
    while (head < queue.length) {
      if (work >= budget) { resetQueue(); return 2; }
      const l = queue[head++]; queued[l] = 0;
      if (!line(l)) { resetQueue(); return 0; }
    }
    resetQueue();
    if (unknown < bestUnknown) { best = grid.slice(); bestUnknown = unknown; }
    return 1;
  }
  function branchCell(): number {
    let bestLine = -1, min = Infinity;
    for (let l = 0; l < missing.length; l++) {
      if (missing[l] > 0 && missing[l] < min) { min = missing[l]; bestLine = l; }
    }
    let pick = -1, score = Infinity;
    for (let i = 0, at = starts[bestLine]; i < lengths[bestLine]; i++, at += steps[bestLine]) {
      if (grid[at] !== 0) continue;
      const cross = bestLine < H ? H + at % W : (at / W) | 0;
      if (missing[cross] < score) { score = missing[cross]; pick = at; }
    }
    return pick;
  }

  // Test both values. Failed literals are committed immediately; agreement
  // between the two trials is also a deduction, independent of branch order.
  function lookahead(): { status: number; cell: number; value: number } {
    const candidates: { cell: number; score: number }[] = [];
    for (let i = 0; i < grid.length; i++) {
      if (grid[i]) continue;
      const x = i % W, y = (i / W) | 0;
      let neighbors = 0;
      if (x > 0 && grid[i - 1] === 1) neighbors++;
      if (x + 1 < W && grid[i + 1] === 1) neighbors++;
      if (y > 0 && grid[i - W] === 1) neighbors++;
      if (y + 1 < H && grid[i + W] === 1) neighbors++;
      candidates.push({ cell: i, score: neighbors * 10000 - missing[y] * missing[H + x] + impact[i] });
    }
    candidates.sort((a, b) => b.score - a.score || a.cell - b.cell);
    let cell = branchCell(), value = 1, bestScore = -1;
    const choices: { cell: number; value: number; score: number }[] = [];
    for (let t = 0; t < Math.min(probeLimit, candidates.length); t++) {
      const i = candidates[t].cell, mark = trail.length;
      if (grid[i]) continue;
      setCell(i, 1); probes++;
      const a = propagate(), gainA = trail.length - mark;
      if (a === 2 || (a === 1 && unknown === 0)) return { status: a, cell: i, value: 1 };
      const assigned = trail.slice(mark);
      for (const at of assigned) trialValues[at] = grid[at];
      undo(mark);
      if (a === 0) {
        setCell(i, 2);
        const status = propagate();
        if (status !== 1 || unknown === 0) return { status, cell: i, value: 2 };
        continue;
      }
      setCell(i, 2); probes++;
      const b = propagate(), gainB = trail.length - mark;
      if (b === 2 || (b === 1 && unknown === 0)) return { status: b, cell: i, value: 2 };
      if (b === 0) {
        undo(mark);
        for (const at of assigned) setCell(at, trialValues[at]);
        const status = propagate();
        if (status !== 1 || unknown === 0) return { status, cell: i, value: 1 };
        continue;
      }
      const common = assigned.filter(at => grid[at] === trialValues[at]);
      undo(mark);
      if (common.length > 0) {
        for (const at of common) setCell(at, trialValues[at]);
        const status = propagate();
        if (status !== 1 || unknown === 0) return { status, cell: i, value: 1 };
      }
      const score = (gainA + 1) * (gainB + 1);
      impact[i] = Math.sqrt(score) * 1000;
      choices.push({ cell: i, value: gainA >= gainB ? 1 : 2, score });
    }
    for (const choice of choices) if (!grid[choice.cell] && choice.score > bestScore) {
      bestScore = choice.score; cell = choice.cell; value = choice.value;
    }
    if (grid[cell]) cell = branchCell();
    return { status: 1, cell, value };
  }

  for (let l = 0; l < clues.length; l++) enqueue(l);
  let status = propagate();
  const stack: { mark: number; cell: number; second: boolean; value: number }[] = [];
  while (status !== 2) {
    if (status === 1 && unknown === 0) return { grid: grid.slice(), solved: true, work, lines: lineCalls, nodes, probes, unknown };
    if (status === 1) {
      const choice = lookahead();
      status = choice.status;
      if (status !== 1 || unknown === 0 || choice.cell < 0) continue;
      const { cell, value } = choice;
      stack.push({ mark: trail.length, cell, second: false, value });
      setCell(cell, value); nodes++;
    } else {
      let frame = stack.at(-1);
      while (frame && frame.second) { undo(frame.mark); stack.pop(); frame = stack.at(-1); }
      if (!frame) break;
      undo(frame.mark); frame.second = true;
      setCell(frame.cell, 3 - frame.value); nodes++;
    }
    status = propagate();
  }
  return { grid: best, solved: false, work, lines: lineCalls, nodes, probes, unknown: bestUnknown };
}

export function solvePuzzle(p: Puzzle, budget = 400_000_000): SolveResult {
  return solveFast(p, budget, 0, 0, 9);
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
  let pool = 1_800_000_000;
  for (const { id, p } of puzzles) {
    const cap = p.width * p.height < 1000 ? 2_000_000 : p.width * p.height < 3000 ? 80_000_000 : 400_000_000;
    const r = solvePuzzle(p, Math.min(cap, pool));
    pool -= r.work;
    mkdirSync(join(output, id), { recursive: true });
    writeFileSync(join(output, id, 'solution.txt'), gridText(p, r.grid), { flag: 'wx' });
    console.error(JSON.stringify({ id, solved: r.solved, work: r.work, lines: r.lines, nodes: r.nodes, unknown: r.unknown }));
  }
}
