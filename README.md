# Nonogram Solver

[![make.fun bounty](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![make.fun rank](https://make.fun/badge/nonogram-solver-01-run-20261202/jianyunyi/nonogram-solver/rank.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![make.fun reward](https://make.fun/badge/nonogram-solver-01-run-20261202/jianyunyi/nonogram-solver/reward.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

A deterministic nonogram solver for the [make.fun bounty `nonogram-solver-01-run-20261202`](https://make.fun/c/nonogram-solver-01-run-20261202): one program answers 10 puzzles in a single run, under a 60-second wall on 1 CPU / Node 22, with no dependencies and no clock reads.

## How it works

- **Line solving to a fixpoint**: for each row/column, compute the placements consistent with the clue and current cell states (DP over the line), deduce forced filled/empty cells, iterate across rows and columns until nothing changes.
- **Guided DFS**: damped row/column messages rank cell guesses. Exact propagation checks each guess, while selective two-way probing resolves the last few hundred cells. A bounded retry changes the search order when needed. Limits count line-DP work and decisions; the solver never reads a clock.
- **Set-level scheduling**: small puzzles get small fixed budgets; the big 60–70 puzzles draw from a shared work pool, so one hard puzzle cannot starve the rest.
- **Always answered**: a puzzle that exhausts its budget still emits its best-known grid in valid format, so the all-answered gate is never broken.

## Layout

- `main.ts` — the solver (repo root, Node 22 runs it natively, TypeScript erasable syntax only)
- `fast.ts` — exact line propagation, message guidance and reversible search
- `bench.mjs`, `test.mjs` — local scoring, generation, independent clue checks and correctness tests
- `REPORT.md` — practice-set score vs the house baseline, per-puzzle table, single-core wall time, held-out results

## Run it

```sh
MAKEFUN_INPUT_DIR=/path/to/input MAKEFUN_OUTPUT_DIR=/path/to/output node main.ts
```

Input: `<input>/<id>/puzzle.txt` (width, height, row clues, column clues).
Output: `<output>/<id>/solution.txt` — height lines of width characters, `#` filled, `.` empty.

## License

MIT
