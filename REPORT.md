# Nonogram solver measurements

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
- Repeated the 1,000,000 practice run: byte comparison is pending. Tail probing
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
  puzzles. Rechecking the eight calibration sets with the retry solved 74/80
  (scores 900k, 700k, 1M, 1M, 900k, 900k, 900k, 1M), versus 71/80 without it.
  B improved from 800k to 900k. Final isolated timing remains to be measured.
- Conflict-directed dependency backtracking produced no score gain and was
  removed. Reversed message sweeps, consensus scoring and a boundary bias
  did not improve generated-set coverage over the retained pair of searches;
  their code was removed too. No failed CDCL experiment remains in the entry.

Implementation and validation are in progress. All source was written in this
session; the entry has no dependencies. Local artifacts stay under `.bench/`
and are excluded from git. Nothing has been submitted to make.fun.

## Method

Use the kit's unmodified house baseline, generator and official scorer. Check
every output independently by recomputing row and column runs. Pin runs to CPU 0.
Timing is confined to `bench.mjs`; the solver uses deterministic DP work budgets.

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
