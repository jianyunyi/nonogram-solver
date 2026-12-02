# Nonogram solver measurements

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
