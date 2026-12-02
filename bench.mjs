// Local validation only. Entry code never imports this measurement harness.
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { solvePuzzle, readPuzzle, gridText } from './main.ts';
import { solveFast } from './fast.ts';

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

function official() {
  const r = spawnSync(process.execPath, [join(kit, 'program/scorer/score.ts')], {
    env: { ...process.env, MAKEFUN_OUTPUT_DIR: join(root, 'output'), MAKEFUN_REFERENCE_DIR: resolve(source, '../reference'), MAKEFUN_SCORES_DIR: join(root, 'scores') },
    encoding: 'utf8'
  });
  if (r.status !== 0) throw new Error(r.stderr || 'Official scorer failed');
  const scores = JSON.parse(readFileSync(join(root, 'scores/scores.json'), 'utf8'));
  console.log(JSON.stringify({ official: scores }));
  return scores;
}

if (mode === 'solve' || mode === 'baseline' || mode === 'floor' || mode === 'fast') {
  let baseline;
  if (mode === 'baseline') baseline = await import(join(kit, 'baselines/line-guess/strategy.mjs'));
  let solver = solvePuzzle;
  if (mode === 'fast') solver = Number(process.argv[8] ?? 9) === 17 ? solvePuzzle : (p, budget) => solveFast(p, budget, Number(process.argv[8] ?? 9) !== 8, Number(process.argv[9] ?? Infinity));
  if (mode === 'floor') {
    const { stripTypeScriptTypes } = await import('node:module');
    const r = spawnSync('git', ['show', 'd3baf82:main.ts'], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    const code = stripTypeScriptTypes(r.stdout.replace('if (process.argv[1] &&', 'if (false &&'));
    solver = (await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))).solvePuzzle;
  }
  const rows = [], begin = now();
  for (const id of readdirSync(source).sort()) {
    const p = readPuzzle(readFileSync(join(source, id, 'puzzle.txt'), 'utf8'));
    const start = now();
    const r = baseline ? baseline.solveHouse({ width: p.width, height: p.height, rows: p.clues.slice(0, p.height), cols: p.clues.slice(p.height) }) : solver(p, Number(arg), Number(probeLimit));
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
  if (official().score !== result.score) throw new Error('Official score disagrees with independent check');
} else if (mode === 'replay') {
  for (const name of readdirSync('.bench').sort().filter(s => s.startsWith(label) && existsSync(resolve('.bench', s, 'input')))) {
    const variant = process.argv[8] ?? '8';
    const r = spawnSync(process.execPath, ['bench.mjs', 'fast', name + '-guide' + variant + '-' + arg, resolve('.bench', name, 'input'), arg, probeLimit, process.argv[7] ?? '0', variant], { stdio: 'inherit' });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
} else if (mode === 'suite') {
  for (let i = 0; i < Number(source); i++) {
    const name = label + '-' + i;
    for (const args of [['draw', name], ['fast', name + '-solve', resolve('.bench', name, 'input'), arg, probeLimit, process.argv[7] ?? '0', process.argv[8] ?? '9']]) {
      const r = spawnSync(process.execPath, ['bench.mjs', ...args], { stdio: 'inherit' });
      if (r.status !== 0) process.exit(r.status ?? 1);
    }
  }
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
} else if (mode === 'runtime') {
  const { createHash } = await import('node:crypto');
  const base = 'https://nodejs.org/dist/latest-v22.x/';
  const response = await fetch(base + 'SHASUMS256.txt');
  if (!response.ok) throw new Error('Cannot obtain runtime checksums');
  const sums = await response.text();
  const match = sums.match(/^([a-f0-9]{64})\s+(node-v22\.[0-9.]+-linux-x64\.tar\.xz)$/m);
  if (!match) throw new Error('Node 22 archive missing from checksum list');
  const archiveResponse = await fetch(base + match[2]);
  if (!archiveResponse.ok) throw new Error('Cannot obtain Node 22');
  const bytes = Buffer.from(await archiveResponse.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== match[1]) throw new Error('Runtime checksum mismatch');
  const archive = join(root, match[2]);
  writeFileSync(archive, bytes, { flag: 'wx' });
  const r = spawnSync('tar', ['--no-same-owner', '-xf', archive, '-C', root], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
  console.log(join(root, match[2].replace('.tar.xz', ''), 'bin/node'));
} else if (mode === 'run') {
  const start = now();
  const memoryHook = 'data:text/javascript,' + encodeURIComponent('process.once("exit", () => console.error(JSON.stringify({ maxRSSKiB: process.resourceUsage().maxRSS })));');
  const r = spawnSync(process.execPath, ['--import', memoryHook, 'main.ts'], { env: { ...process.env, MAKEFUN_INPUT_DIR: source, MAKEFUN_OUTPUT_DIR: join(root, 'output') }, encoding: 'utf8' });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr);
  const wall = seconds(start);
  if (r.status !== 0) process.exit(r.status ?? 1);
  const rows = readdirSync(source).sort().map(id => {
    const p = readPuzzle(readFileSync(join(source, id, 'puzzle.txt'), 'utf8'));
    return { id, solved: check(p, readFileSync(join(root, 'output', id, 'solution.txt'), 'utf8')) };
  });
  const maxRSSKiB = JSON.parse(r.stderr.trimEnd().split('\n').at(-1)).maxRSSKiB;
  const result = { mode, node: process.version, wall, maxRSSKiB, rows, score: rows.filter(r => r.solved).length * 100000 };
  writeFileSync(join(root, 'results.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(result));
  if (official().score !== result.score) throw new Error('Official score disagrees with independent check');
} else if (mode === 'compare') {
  const a = resolve('.bench', label, 'output'), b = resolve('.bench', source, 'output');
  for (const id of readdirSync(a).sort()) {
    if (!readFileSync(join(a, id, 'solution.txt')).equals(readFileSync(join(b, id, 'solution.txt')))) throw new Error('Different output: ' + id);
  }
  console.log('Byte-identical outputs: ' + label + ' / ' + source);
} else throw new Error('Unknown benchmark mode');
