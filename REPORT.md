# Nonogram solver measurements

## Round 2 verified result

Production entry: **1,000,000**, passed=1, answered=10, compared with the
official house baseline's **200,000** and the committed floor's **600,000**.
All ten practice puzzles satisfy independently recomputed row and column runs.
Two packaged runs on CPU 0 / Node 24.22.1 took **4.358 s** and **4.421 s**;
all output files were byte-identical. Peak RSS was **114,424 KiB (111.7 MiB)**.

Per-puzzle timings below come from the isolated CPU-0 direct-call harness;
its full-set time was 3.993 s. The packaged timing above includes process startup.
Work includes exact and weighted DP passes, charged `(line length + 2) *
(clue count + 1)` per call; decisions count both DFS branches, excluding probes.

| Puzzle | Size | Solved | Work | Decisions | Wall (s) |
|---|---:|:---:|---:|---:|---:|
| i001 | 22×17 | yes | 37,974 | 0 | 0.043 |
| i002 | 23×20 | yes | 141,538 | 1 | 0.029 |
| i003 | 30×24 | yes | 62,522 | 0 | 0.001 |
| i004 | 26×21 | yes | 49,288 | 1 | 0.001 |
| i005 | 44×43 | yes | 20,540,663 | 153 | 0.362 |
| i006 | 49×40 | yes | 3,071,382 | 36 | 0.032 |
| i007 | 61×66 | yes | 81,335,912 | 436 | 0.814 |
| i008 | 60×67 | yes | 72,842,693 | 392 | 0.612 |
| i009 | 65×69 | yes | 102,622,809 | 557 | 0.956 |
| i010 | 65×68 | yes | 123,654,406 | 649 | 1.106 |

Total practice work: **404,359,187**, 2,225 decisions. Rechecked unmodified
baseline: 200,000 in 3.147 s. Rechecked committed floor: 600,000 in 5.108 s.

The main improvement is batched, damped sum-product guidance across row and
column constraints. It uses weighted block DP to rank guesses, retains messages
between decisions, and refreshes every 16 decisions (or after undo). Exact line
support, dirty-line propagation, and DFS establish correctness. At fewer than
300 unknown cells, two-way probes examine at most 12 candidates on eight
low-slack lines, committing failed literals and common consequences. A bounded
message-only retry covers cases where these probes lead to a worse search order.
Both DP passes share cached clue bounds and preallocated scratch storage; no
line placements are enumerated and no line-result hash cache is used.

### Generated sets and limits

Eight calibration sets from the unmodified kit generator solved **73/80** with
the production retry, compared with 71/80 for the first search alone. Scores:
900k, 700k, 1M, 1M, 900k, 900k, 900k, 1M. Each set passed the official scorer's
all-answered gate and independent clue checks. Their per-puzzle size, status,
work, decisions and timing records are in
`.bench/r2-calib-{a,b}-{0,1,2,3}-guide17-500000000/results.json`.

Two additional seeds were generated **after freezing the implementation**:

| Set | Seed (SHA-256 hex) | Score | CPU-0 wall (s) |
|---|---|---:|---:|
| frozen-d | e3fad93622f70599665e6d8d739fa2d3aab6a8399648024f7aafb42625491fcc | 900,000 | 5.804 |
| frozen-e | f70da9c8d706a157a57b82472477048d2578f2b5abdda22267aacc68bfb469f2 | 900,000 | 6.822 |

Both fresh sets answered all ten puzzles and passed independent clue checks.
Their remaining unsolved instance was i008. Each full set was run twice;
the outputs were byte-identical. Repeat walls were 6.027 s and 6.806 s.
Per-puzzle size/status/work/timing records are retained in
`.bench/r2-frozen-{d,e}-table/results.json`; those outputs also match the
packaged runs byte for byte.

Production limits use the calibration data reported below: first attempt
900 decisions / 160M work, second attempt at most 1,800 decisions, and area-based
total work caps of 1M (<500 cells), 3M (<1,000), 60M (<3,000), or 500M.
The shared pool is 2B work, with 160M reserved for each remaining large puzzle,
20M per medium puzzle and 200k per small puzzle. Unused work stays in the pool.
Budget exhaustion emits the best partial board using the required format.

Empirical budget check: the slower packaged practice run processes 404.36M work
in 4.421 s, about 91.5M work/s. The prescribed rate × 60 × 0.65 gives 3.57B;
the production 2B pool is lower still (about 21.9 s at that measured rate).
An isolated packaged run of the hardest calibration set (`r2-calib-a-1`) used
1,510,052,117 work in **12.599 s**, scored 700,000 and peaked at 111,968 KiB RSS.
These are local calibration measurements, not a timing guarantee for Node 22.
The tracked repository is under 40 KiB; the limit is 1 MiB.

Correctness tests cover all 512 planted 3×3 boards, 160 deterministic rectangular
boards, five boundary cases, both search modes and zero-budget determinism.
The entry uses erasable TypeScript and built-in Node modules only. It never
reads a clock or uses randomness. Timing and RSS measurements occur only in
the local harness. Node 22 was deliberately left for the dispatcher's re-test;
all measurements here use local Node 24.22.1. No submission was made.

Session token usage is not exposed by this runtime.

## Round 2 progress

- Independently reproduced commit `d3baf82`: official score **600,000**,
  passed=1, answered=10, 5.11 s on CPU 0 / Node 24.22.1. Baseline is 200,000.
- Rechecked both leftover experiments at 60M work per puzzle. The impact/list
  probing refinement and CDCL/Luby experiment each scored **500,000** on
  practice and **500,000** on fresh held-out seed B; neither will ship.
- Restricted-range block DP, flat cached clues and scratch arrays, and shallow
  selective probing let DFS reach thousands of nodes, but scored 500,000.
  Static slack branching also scored 500,000. More branching alone did not help.
- Weighted sum-product row/column messages with exact line propagation changed
  the branching behavior substantially. Reinitializing messages every decision
  was too expensive. Retaining messages and refreshing every 16 decisions solved
  **9/10** practice and **9/10** fresh held-out B at 400M work per puzzle.
- Exact selective probing when fewer than 300 cells remain solved **all 10
  practice puzzles (1,000,000)**, officially scored and independently checked.
  It used 72.8M–123.7M work on the four large puzzles. Validation and production
  budget calibration are continuing. These are development measurements, not
  yet final production limits.
- Repeated the 1,000,000 practice run: outputs were byte-identical. Tail probing
  scored **800,000 on held-out B** and **1,000,000 on held-out C**, strictly above
  the 600,000 floor. B reveals a useful tradeoff: the message-only variant solves
  one puzzle on which tail probing stalls. Production scheduling will include
  a bounded fallback rather than relying on one search order.
- The repeated practice outputs were byte-identical. Eight additional generated
  sets (80 puzzles) measured p90 solved-case nodes/work by tier:
  1 / 47,306; 1 / 131,787; 179 / 13,722,606; 703 / 137,837,379.
  All 48 small/medium cases solved. Of 32 large cases, 23 solved at the 400M
  cap and 9 were censored; these percentiles describe solved cases, not a claim
  that 90% of every large puzzle solves below that cap.
- Production first attempts allow 900 decisions / 160M work, followed by a
  message-only retry capped at 1,800 decisions. Total per-puzzle caps are
  1M / 3M / 60M / 500M work, with a shared 2B pool and reservations for later
  puzzles. Rechecking the eight calibration sets with the retry solved 73/80
  (scores 900k, 700k, 1M, 1M, 900k, 900k, 900k, 1M), versus 71/80 without it.
  B improved from 800k to 900k. Final isolated timings are reported above.
- Conflict-directed dependency backtracking produced no score gain and was
  removed. Reversed message sweeps, consensus scoring and a boundary bias
  did not improve generated-set coverage over the retained pair of searches;
  their code was removed too. No failed CDCL experiment remains in the entry.

Round 2 implementation and local validation are complete. The entry has no
dependencies. Local artifacts stay under `.bench/`
and are excluded from git. Nothing has been submitted to make.fun.

## Method

Use the kit's unmodified house baseline, generator and official scorer. Check
every output independently by recomputing row and column runs. Pin runs to CPU 0.
Timing is confined to `bench.mjs`; the solver uses deterministic DP work budgets.
Development calibration runs also used other pinned cores concurrently; their
work/node counts calibrate limits. Final reported timings use CPU 0 in isolation.

## Development log

- First implementation: exact block DP with forward reachability and backward
  support, dirty-line queue, reversible cell trail, nested DFS, constrained-line
  branching. Baseline scored **200,000** (i001 and i003), 4.65 s on CPU 0.
  Plain DFS scored **500,000** in 8.88 s on CPU 1 with 100 million DP-entry
  budgets per puzzle. It solved i001–i004 and i006. The five others exhausted
  their budgets: the constrained-line heuristic alone explores unproductive
  trees. Both sets passed independent validation and the official scorer.
- Two-way probing (48 candidate cells per decision), failed literals, common
  consequences and gain-product branching: **600,000**, 21.99 s, with 300 million
  DP entries per puzzle. All six smaller puzzles solved; all four large puzzles
  exhausted their caps. First independent generated seed also scored 600,000,
  20.67 s. This confirms the remaining bottleneck is large-grid search.
