# Tasks

## 1. Somewhere to push

- [ ] 1.1 **Owner:** create a private GitHub repository, add it as `origin`, and push `main`, the tags and the unmerged branches. Verify that `git ls-remote origin` lists `main` at the local commit and tag `v0.21.0`.

## 2. Checks that pass

- [ ] 2.1 Add the generated `.agents/skills`, `.claude/skills` and `.claude/commands/opsx` files and `docs/mountain-lab/mountain-lab.html` to `.prettierignore`, and format `openspec/specs/parameter-wiki/spec.md`. Verify that `npm run lint` passes and that the spec's diff changes only its layout.
- [ ] 2.2 Move the time budgets to `npm run budget`, on threads, with the limits of design §1, and remove `it.fails`. Verify that it passes three times in a row on the reference machine, and fails with a limit set below its measured median.
- [ ] 2.3 Cap the unit suite's workers (design §2). Verify that `npm test` passes three times in a row on the reference machine, and record the time next to today's 284 s.
- [ ] 2.4 Give `contourLabels.spec.ts` › "labels show in both styles, on the globe and in 3D relief" room under parallel load by splitting it by style, not by raising its timeout. Verify that `npm run test:e2e` passes three times in a row.

## 3. CI

- [ ] 3.1 Add `.github/workflows/checks.yml` with the jobs of design §3. Verify that a pushed branch passes, and that a branch with a deliberate type error, and one with a failing test, each fail the `checks` job.
- [ ] 3.2 Record each job's duration in the pull request. Verify that the slowest is under 15 minutes.

## 4. Docs

- [ ] 4.1 Update the README's commands and budget note, `docs/relief-skeleton/performance.md` (the goals) and `CLAUDE.md` (merge only with passing checks). Verify that every command they name exists in `package.json`.
- [ ] 4.2 Run `openspec validate run-checks-in-ci --strict`.
