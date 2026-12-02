import type { Puzzle, SolveResult } from './main.ts';

// Cell propagation and reversible DFS. All limits measure deterministic work.
export function solveFast(p: Puzzle, budget = 300_000_000, probeLimit = 8, probeDepth = 4, heuristic = 0): SolveResult {
  const W = p.width, H = p.height, N = W * H, L = W + H;
  const grid = new Uint8Array(N), missing = new Int16Array(L);
  const starts = new Int32Array(L), steps = new Int16Array(L), sizes = new Int16Array(L);
  const slack = new Int16Array(L), offsets = new Int16Array(L + 1);
  const counts = new Int16Array(L), lower: Int16Array[] = [], upper: Int16Array[] = [];
  let totalClues = 0, maxK = 0;
  for (let l = 0; l < L; l++) {
    const n = sizes[l] = missing[l] = l < H ? W : H, c = p.clues[l], k = counts[l] = c.length;
    starts[l] = l < H ? l * W : l - H; steps[l] = l < H ? 1 : W;
    offsets[l] = totalClues; totalClues += k; maxK = Math.max(maxK, k);
    const lo = new Int16Array(k + 1), hi = new Int16Array(k + 1);
    for (let j = 1; j <= k; j++) lo[j] = lo[j - 1] + c[j - 1] + 1;
    hi[k] = n + 1;
    for (let j = k - 1; j >= 0; j--) hi[j] = hi[j + 1] - c[j] - 1;
    slack[l] = n + 1 - lo[k]; lower.push(lo); upper.push(hi);
  }
  offsets[L] = totalClues;
  const blocks = new Int16Array(totalClues);
  for (let l = 0; l < L; l++) blocks.set(p.clues[l], offsets[l]);
  const stride = Math.max(W, H) + 2;
  const forward = new Float64Array((maxK + 1) * stride), backward = new Float64Array(forward.length);
  const cells = new Uint8Array(stride), whites = new Int16Array(stride);
  const empty = new Uint8Array(stride), diff = new Int16Array(stride), weights = new Float64Array(stride);
  const rowProb = new Float64Array(N).fill(0.5), colProb = new Float64Array(N).fill(0.5);
  const messages = new Float64Array(N * 2), product = new Float64Array(stride), marginal = new Float64Array(stride);
  const belief = new Float64Array(N);
  const impact = new Float64Array(N), trial = new Uint8Array(N), saved = new Int32Array(N);
  const trail = new Int32Array(N), queue = new Int16Array(N * 2 + L), dirty = new Uint8Array(L);
  const candidate = new Int32Array(N), rank = new Float64Array(N);
  const lineOrder = Array.from({ length: L }, (_, l) => l);
  let top = 0, head = 0, tail = 0, work = 0, lines = 0, nodes = 0, probes = 0;
  let lastBelief = -100;
  let best = grid.slice(), bestUnknown = N;

  function enqueue(l: number) {
    if (!dirty[l]) { dirty[l] = 1; queue[tail++] = l; }
  }
  function assign(v: number, value: number, source = -1) {
    grid[v] = value; trail[top++] = v;
    const r = (v / W) | 0, c = H + v % W;
    missing[r]--; missing[c]--;
    if (source !== r) enqueue(r);
    if (source !== c) enqueue(c);
  }
  function clearQueue() {
    while (head < tail) dirty[queue[head++]] = 0;
    head = tail = 0;
  }
  function undo(mark: number) {
    clearQueue();
    lastBelief = -100;
    while (top > mark) {
      const v = trail[--top]; grid[v] = 0;
      missing[(v / W) | 0]++; missing[H + v % W]++;
    }
  }
  function line(l: number): boolean {
    const n = sizes[l], k = counts[l], base = offsets[l], start = starts[l], step = steps[l];
    const lo = lower[l], hi = upper[l];
    work += (n + 2) * (k + 1); lines++;
    for (let i = 0, v = start; i < n; i++, v += step) {
      cells[i] = grid[v]; whites[i + 1] = whites[i] + (cells[i] === 2 ? 1 : 0);
    }
    cells[n] = 2;
    const used = (k + 1) * stride;
    forward.fill(0, 0, used); forward[0] = 1;
    for (let i = 0; i < hi[0] && cells[i] !== 1; i++) forward[i + 1] = 1;
    for (let j = 1; j <= k; j++) {
      const off = j * stride, prev = off - stride, len = blocks[base + j - 1];
      for (let i = lo[j]; i <= hi[j]; i++) {
        if (cells[i - 1] === 1) continue;
        const s = i - len - 1;
        forward[off + i] = forward[off + i - 1] + (whites[i - 1] === whites[s] ? forward[prev + s] : 0);
      }
    }
    const total = forward[k * stride + n + 1];
    if (!total) return false;
    if (!missing[l]) return true;
    backward.fill(0, 0, used); backward[k * stride + n + 1] = 1;
    empty.fill(0, 0, n + 1); diff.fill(0, 0, n + 1); weights.fill(0, 0, n + 1);
    for (let j = k; j >= 0; j--) {
      const off = j * stride, next = off + stride, len = blocks[base + j];
      for (let i = hi[j]; i >= lo[j]; i--) {
        if (!forward[off + i]) continue;
        let ways = 0;
        if (i <= n && cells[i] !== 1 && backward[off + i + 1]) { ways = backward[off + i + 1]; empty[i] = 1; }
        const e = i + len;
        if (j < k && e <= n && cells[e] !== 1 && whites[e] === whites[i] && backward[next + e + 1]) {
          const support = backward[next + e + 1];
          ways += support; diff[i]++; diff[e]--; empty[e] = 1;
          const weight = forward[off + i] * support;
          weights[i] += weight; weights[e] -= weight;
        }
        if (i !== n + 1) backward[off + i] = ways;
      }
    }
    let coverage = 0, weight = 0;
    const prob = l < H ? rowProb : colProb;
    for (let i = 0, v = start; i < n; i++, v += step) {
      coverage += diff[i]; weight += weights[i]; prob[v] = Math.max(0, Math.min(1, weight / total));
      if (!grid[v] && (!coverage || !empty[i])) assign(v, coverage ? 1 : 2, l);
    }
    return true;
  }
  function propagate(): number {
    while (head < tail) {
      if (work >= budget) { clearQueue(); return 2; }
      const l = queue[head++]; dirty[l] = 0;
      if (!line(l)) { clearQueue(); return 0; }
    }
    clearQueue();
    if (N - top < bestUnknown) { best.set(grid); bestUnknown = N - top; }
    return 1;
  }
  function cellRank(v: number): number {
    const x = v % W, y = (v / W) | 0;
    let neighbors = 0;
    if (x && grid[v - 1] === 1) neighbors++;
    if (x + 1 < W && grid[v + 1] === 1) neighbors++;
    if (y && grid[v - W] === 1) neighbors++;
    if (y + 1 < H && grid[v + W] === 1) neighbors++;
    if (heuristic === 1) return neighbors * 10000 - missing[y] * missing[H + x] + impact[v];
    if (heuristic === 2) return Math.abs(rowProb[v] + colProb[v] - 1) * 10000 + neighbors * 10;
    return neighbors * 10000 - missing[y] * missing[H + x];
  }
  // Sum-product messages use the same block DAG as exact line propagation.
  // Each factor receives only the opposite line's message (the cavity rule).
  function beliefs(rounds: number) {
    if (heuristic < 6) messages.fill(0);
    for (let round = 0; round < rounds && work < budget; round++) {
      let change = 0;
      for (let l = 0; l < L; l++) {
        if (!missing[l]) continue;
        const n = sizes[l], k = counts[l], base = offsets[l], start = starts[l], step = steps[l];
        const lo = lower[l], hi = upper[l], own = l < H ? 0 : N, other = l < H ? N : 0;
        work += (n + 2) * (k + 1);
        product[0] = 1;
        for (let i = 0, v = start; i < n; i++, v += step) {
          cells[i] = grid[v]; whites[i + 1] = whites[i] + (cells[i] === 2 ? 1 : 0);
          product[i + 1] = product[i] * Math.exp(grid[v] ? 0 : Math.max(-4, Math.min(4, messages[other + v])));
        }
        cells[n] = 2;
        const used = (k + 1) * stride;
        forward.fill(0, 0, used); forward[0] = 1;
        for (let i = 0; i < hi[0] && cells[i] !== 1; i++) forward[i + 1] = 1;
        for (let j = 1; j <= k; j++) {
          const off = j * stride, prev = off - stride, len = blocks[base + j - 1];
          for (let i = lo[j]; i <= hi[j]; i++) {
            if (cells[i - 1] === 1) continue;
            const s = i - len - 1;
            forward[off + i] = forward[off + i - 1] + (whites[i - 1] === whites[s] ? forward[prev + s] * product[i - 1] / product[s] : 0);
          }
        }
        const total = forward[k * stride + n + 1];
        if (!(total > 0) || !Number.isFinite(total)) continue;
        backward.fill(0, 0, used); backward[k * stride + n + 1] = 1;
        marginal.fill(0, 0, n + 1);
        for (let j = k; j >= 0; j--) {
          const off = j * stride, next = off + stride, len = blocks[base + j];
          for (let i = hi[j]; i >= lo[j]; i--) {
            if (!forward[off + i]) continue;
            let ways = i <= n && cells[i] !== 1 ? backward[off + i + 1] : 0;
            const e = i + len;
            if (j < k && e <= n && cells[e] !== 1 && whites[e] === whites[i] && backward[next + e + 1]) {
              const support = backward[next + e + 1] * product[e] / product[i];
              ways += support;
              const weight = forward[off + i] * support / total;
              marginal[i] += weight; marginal[e] -= weight;
            }
            if (i !== n + 1) backward[off + i] = ways;
          }
        }
        let probability = 0;
        for (let i = 0, v = start; i < n; i++, v += step) {
          probability += marginal[i];
          if (grid[v]) continue;
          const pr = Math.max(1e-7, Math.min(1 - 1e-7, probability));
          const incoming = Math.max(-4, Math.min(4, messages[other + v]));
          const next = Math.max(-12, Math.min(12, Math.log(pr / (1 - pr)) - incoming));
          const old = messages[own + v], updated = old * 0.5 + next * 0.5;
          change = Math.max(change, Math.abs(updated - old)); messages[own + v] = updated;
        }
      }
      if (change < 0.02) break;
    }
    for (let v = 0; v < N; v++) belief[v] = messages[v] + messages[N + v];
  }
  function choose(): number {
    if (heuristic >= 4) {
      const interval = heuristic === 6 ? 8 : heuristic >= 8 ? 16 : 1;
      if (nodes - lastBelief >= interval) {
        beliefs(heuristic === 5 ? 60 : heuristic === 7 ? 4 : heuristic === 6 ? 12 : 20);
        lastBelief = nodes;
      }
      let pick = -1, score = -Infinity;
      for (let v = 0; v < N; v++) if (!grid[v] && Math.abs(belief[v]) > score) { score = Math.abs(belief[v]); pick = v; }
      return pick;
    }
    let lbest = -1, score = Infinity;
    for (let l = 0; l < L; l++) if (missing[l]) {
      const s = heuristic === 3 ? slack[l] * 1000 + missing[l] : missing[l];
      if (s < score) { score = s; lbest = l; }
    }
    let pick = -1, max = -Infinity;
    for (let i = 0, v = starts[lbest]; i < sizes[lbest]; i++, v += steps[lbest]) if (!grid[v]) {
      const s = cellRank(v);
      if (s > max) { max = s; pick = v; }
    }
    return pick;
  }
  function lookahead(depth: number): { status: number; cell: number; value: number } {
    let pick = choose(), value = rowProb[pick] + colProb[pick] >= 1 ? 1 : 2;
    if (heuristic >= 4) value = belief[pick] >= 0 ? 1 : 2;
    const limit = heuristic >= 9 && N - top < (heuristic === 10 ? 800 : 300) ? 12 : probeLimit;
    if ((!limit || depth > probeDepth) && !(heuristic >= 9 && limit)) return { status: 1, cell: pick, value };
    let count = 0;
    lineOrder.sort((a, b) => (missing[a] ? slack[a] * 1000 + missing[a] : 1e9) - (missing[b] ? slack[b] * 1000 + missing[b] : 1e9) || a - b);
    const allowed = new Uint8Array(L);
    for (let t = 0; t < Math.min(8, L); t++) allowed[lineOrder[t]] = 1;
    for (let v = 0; v < N; v++) if (!grid[v] && (allowed[(v / W) | 0] || allowed[H + v % W])) {
      candidate[count++] = v; rank[v] = cellRank(v);
    }
    const order = Array.from(candidate.subarray(0, count)).sort((a, b) => rank[b] - rank[a] || a - b);
    let bestScore = -1;
    for (let t = 0; t < Math.min(limit, count); t++) {
      const v = order[t], mark = top;
      if (grid[v]) continue;
      assign(v, 1); probes++;
      const a = propagate(), gainA = top - mark;
      if (a === 2 || (a === 1 && top === N)) return { status: a, cell: v, value: 1 };
      let savedN = 0;
      if (a) for (let j = mark; j < top; j++) { const at = trail[j]; saved[savedN++] = at; trial[at] = grid[at]; }
      undo(mark);
      if (!a) {
        assign(v, 2); const s = propagate();
        return { status: s, cell: -1, value: 2 };
      }
      assign(v, 2); probes++;
      const b = propagate(), gainB = top - mark;
      if (b === 2 || (b === 1 && top === N)) return { status: b, cell: v, value: 2 };
      if (!b) {
        undo(mark);
        for (let j = 0; j < savedN; j++) { const at = saved[j]; assign(at, trial[at]); }
        return { status: propagate(), cell: -1, value: 1 };
      }
      let commonN = 0;
      for (let j = 0; j < savedN; j++) { const at = saved[j]; if (grid[at] === trial[at]) saved[commonN++] = at; }
      undo(mark);
      if (commonN) {
        for (let j = 0; j < commonN; j++) { const at = saved[j]; assign(at, trial[at]); }
        return { status: propagate(), cell: -1, value: 1 };
      }
      const score = (gainA + 1) * (gainB + 1); impact[v] = Math.sqrt(score) * 1000;
      if (score > bestScore) { bestScore = score; pick = v; value = gainA >= gainB ? 1 : 2; }
    }
    return { status: 1, cell: pick, value };
  }
  for (let l = 0; l < L; l++) enqueue(l);
  const marks = new Int32Array(N), choices = new Int32Array(N), values = new Uint8Array(N), second = new Uint8Array(N);
  let depth = 0, status = propagate();
  while (status !== 2) {
    if (status === 1 && top === N) return { grid: grid.slice(), solved: true, work, lines, nodes, probes, unknown: 0 };
    if (status === 1) {
      const choice = lookahead(depth); status = choice.status;
      if (status !== 1 || top === N || choice.cell < 0) continue;
      marks[depth] = top; choices[depth] = choice.cell; values[depth] = choice.value; second[depth++] = 0;
      assign(choice.cell, choice.value); nodes++;
    } else {
      while (depth && second[depth - 1]) undo(marks[--depth]);
      if (!depth) break;
      const d = depth - 1; undo(marks[d]); second[d] = 1;
      assign(choices[d], 3 - values[d]); nodes++;
    }
    status = propagate();
  }
  return { grid: best, solved: false, work, lines, nodes, probes, unknown: bestUnknown };
}
