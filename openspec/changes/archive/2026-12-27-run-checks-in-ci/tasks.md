# Tasks

## 1. Somewhere to push

- [x] 1.1 Push `main` and the tags to `origin`, `theplatypus/atlas-001`, once the owner agrees. Verify that `git ls-remote origin` lists `main` at the local commit and tag `v0.21.0`.

## 2. Checks that pass

- [x] 2.1 Add the generated `.agents/skills`, `.claude/skills` and `.claude/commands/opsx` files and `docs/mountain-lab/mountain-lab.html` to `.prettierignore`, and format `openspec/specs/parameter-wiki/spec.md`. Verify that `npm run lint` passes and that the spec's diff changes only its layout.
- [x] 2.2 Move the time budgets to `npm run budget`, on threads, with the limits of design §1, and remove `it.fails`. Verify that it passes three times in a row on the reference machine, and fails with a limit set below its measured median.
- [x] 2.3 Cap the unit suite's workers (design §2). Verify that `npm test` passes three times in a row on the reference machine, and record the time next to today's 284 s. Recorded: 190 to 194 s with 6 workers.
- [x] 2.4 Give `contourLabels.spec.ts` › "labels show in both styles, on the globe and in 3D relief" room under parallel load by splitting it by style, and make the other end-to-end tests independent of load (design §3). Verify that `npm run test:e2e` passes three times in a row.

## 3. CI

- [x] 3.1 Add `.github/workflows/checks.yml` with the jobs of design §4. Verify that a pushed branch passes, and that a branch with a deliberate type error, and one with a failing test, each fail the `checks` job.
- [x] 3.2 Record each job's duration here. Verify that the slowest is under 15 minutes. Recorded on 27 December 2026: static 65 to 112 s, unit 120 to 294 s. The end-to-end tests, 129 to 848 s in ten parts, then left CI (design §4).
- [x] 3.3 Add `.github/workflows/pages.yml` (design §5). Verify that the app generates a world, with its labels and tiles, when served from `/atlas-001` without the isolation headers, that a push to `main` publishes it, and that a failed check does not. Recorded: the first two were seen on the live site. The last was not tried on `main`: it rests on `publish` needing the `checks` job, which failed as it should on the trial branches.

## 4. Docs

- [x] 4.1 Update the README's commands and budget note, `docs/relief-skeleton/performance.md` (the goals) and `CLAUDE.md` (merge only with passing checks). Verify that every command they name exists in `package.json`.
- [x] 4.2 Run `openspec validate run-checks-in-ci --strict`.
