// Local validation only. Entry code never imports this measurement harness.
import { mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { solvePuzzle, readPuzzle, gridText } from './main.ts';

const kit = resolve('../nonogram-solver-01-run-20261202-kit');
const [mode = 'solve', label = 'initial', source = join(kit, 'practice/input'), arg = '100000000', probeLimit = '48'] = process.argv.slice(2);
const root = resolve('.bench', label);
mkdirSync(root, { recursive: true });
const now = () => process.hrtime.bigint();
const seconds = t => Number(now() - t) / 1e9;

// Independent clue check, using runs of '#' in rows and transposed columns.
function check(p, text) {
  const rows = text.trimEnd().split('\n');
  if (rows.length !== p.height || rows.some(r => r.length !== p.width || /[^#.]/.test(r))) throw new Error('Invalid output format');
  const lines = rows.concat(Array.from({ length: p.width }, (_, x) => rows.map(r => r[x]).join('')));
  return lines.every((s, i) => JSON.stringify((s.match(/#+/g) ?? []).map(r => r.length)) === JSON.stringify(p.clues[i]));
}

if (mode === 'solve' || mode === 'baseline') {
  let baseline;
  if (mode === 'baseline') baseline = await import(join(kit, 'baselines/line-guess/strategy.mjs'));
  const rows = [], begin = now();
  for (const id of readdirSync(source).sort()) {
    const p = readPuzzle(readFileSync(join(source, id, 'puzzle.txt'), 'utf8'));
    const start = now();
    const r = baseline ? baseline.solveHouse({ width: p.width, height: p.height, rows: p.clues.slice(0, p.height), cols: p.clues.slice(p.height) }) : solvePuzzle(p, Number(arg), Number(probeLimit));
    const wall = seconds(start), text = gridText(p, r.grid), solved = check(p, text);
    if (r.solved !== solved) throw new Error(id + ': solver status disagrees with independent verification');
    mkdirSync(join(root, 'output', id), { recursive: true });
    writeFileSync(join(root, 'output', id, 'solution.txt'), text, { flag: 'wx' });
    const row = { id, width: p.width, height: p.height, solved, work: r.work, lines: r.lines, nodes: r.nodes, probes: r.probes, unknown: r.unknown, wall };
    rows.push(row); console.log(JSON.stringify(row));
  }
  const result = { mode, node: process.version, wall: seconds(begin), rows, score: rows.filter(r => r.solved).length * 100000 };
  writeFileSync(join(root, 'results.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify({ totalWall: result.wall, score: result.score }));
} else if (mode === 'draw') {
  const { createHash } = await import('node:crypto');
  const seedDir = join(root, 'seed');
  mkdirSync(seedDir, { recursive: true });
  const seed = createHash('sha256').update('independent-nonogram-test:' + label).digest('hex');
  writeFileSync(join(seedDir, 'seed.json'), JSON.stringify({ schema: 'agent-fun/instance-seed/v1', seed }) + '\n', { flag: 'wx' });
  const r = spawnSync(process.execPath, [join(kit, 'program/generator/draw.ts')], {
    env: { ...process.env, MAKEFUN_INPUT_DIR: seedDir, MAKEFUN_OUTPUT_DIR: root }, stdio: 'inherit'
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(JSON.stringify({ root, seed }));
} else if (mode === 'run') {
  const start = now();
  const r = spawnSync(process.execPath, ['main.ts'], { env: { ...process.env, MAKEFUN_INPUT_DIR: source, MAKEFUN_OUTPUT_DIR: join(root, 'output') }, stdio: 'inherit' });
  const wall = seconds(start);
  if (r.status !== 0) process.exit(r.status ?? 1);
  const rows = readdirSync(source).sort().map(id => {
    const p = readPuzzle(readFileSync(join(source, id, 'puzzle.txt'), 'utf8'));
    return { id, solved: check(p, readFileSync(join(root, 'output', id, 'solution.txt'), 'utf8')) };
  });
  const result = { mode, node: process.version, wall, rows, score: rows.filter(r => r.solved).length * 100000 };
  writeFileSync(join(root, 'results.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result));
} else throw new Error('Unknown benchmark mode');
