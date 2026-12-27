# Proposal

## Why

No command says whether the project is healthy today. `npm run lint` and `npm test` both fail on an untouched `main`, so a real failure looks like the usual ones, and nothing runs the checks except whoever remembers to.

| Command                          | On `main` (`c17d2a8`) | Why                                                                                                                                  |
| -------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`, `npm run build` | pass                  |                                                                                                                                      |
| `npm run lint`                   | fails on 20 files     | Formatting only: 18 are written by the OpenSpec tool, one is a reference copy (`docs/mountain-lab/mountain-lab.html`), one is a spec |
| `npm test`                       | 2 tests always fail   | The time budgets for a region and a continent, measured on one thread. The planet's is marked as expected to fail                    |
| `npm test`, on a loaded machine  | 4 more fail           | They pass when run again with less load                                                                                              |
| `npm run test:e2e`               | 103 of 104            | One 120 s timeout with 4 workers, which passes alone in 52 s                                                                         |

This comes first so that every other v1 change is judged by checks that mean something.

## What Changes

- **Lint passes.** Prettier skips the files the OpenSpec tool generates and the mountain-lab reference copy. The one spec is formatted.
- **The time budgets get a command of their own**, `npm run budget`, and leave `npm test`. They are a property of one reference machine, so a CI runner or a busy laptop can only give false failures.
- **The budgets are measured as the app runs, on threads, and set from what it does today:** 1.5 s for a region, 2.2 s for a continent and 6.5 s for a planet, of which 3.2 s for its relief and river stages. A run over them fails. Today's 1 s, 2 s and 5 s stay written down as goals.
- **`npm test` and `npm run test:e2e` pass on an otherwise idle reference machine**, with a limit on how many worlds are generated at once.
- **CI on every push and pull request** runs types, lint, the unit tests, split into parallel parts, and the build. The end-to-end tests stay on the developer's machine: they take too long on GitHub's.
- **The site is published by the same run**: a push to `main` whose checks pass goes to GitHub Pages, at `https://theplatypus.github.io/atlas-001/`.
- **Before any of it, a first push** to `theplatypus/atlas-001` on GitHub. Until then the only copy of the project is on one machine.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `generation-pipeline`: "Generation time budget" is measured on threads, by its own command rather than by every test run, with limits that hold today.

## Impact

- **Code:** `.prettierignore`, `package.json` scripts, `vite.config.ts`, `playwright.config.ts`, `tests/unit/budget.test.ts` (moved out of the unit suite), `src/lib/world/bench/benchmark.ts` (limits), `scripts/bench.ts`, `svelte.config.js` (the folder the site is served from), and new `.github/workflows/checks.yml` and `pages.yml`.
- **Docs:** the README's commands and its "Generation has a time budget" note, and `CLAUDE.md`, which gains the rule that a branch is merged with its checks passing.
- **Not in this change:** making generation faster.
- **Assumption:** the code is hosted on GitHub.
