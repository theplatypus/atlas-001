# CLAUDE.md

## Git conventions

### Commit messages: Conventional Commits

Every commit on `main` uses the [Conventional Commits](https://www.conventionalcommits.org/) format:

```
<type>(<scope>): <description>

<body>

<trailers>
```

- **type**: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `style`, `build`, `ci` or `chore`.
- **scope**: the area touched, in kebab-case. Scopes used so far: `world`, `pipeline`, `terrain`, `terrain-3d`, `zoom-detail`, `hydrology`, `rivers`, `climate`, `regions`, `tectonics`, `map`, `editor`, `openspec`, `release`.
- **description**: imperative mood, lower-case first word, no trailing full stop, subject line at most 72 characters.
- **body**: optional, wrapped at about 72 columns, explains what changed and why.
- **OpenSpec changes**: a commit implementing an OpenSpec change names it in an `OpenSpec-Change: <change-name>` trailer, not in the subject. Proposing or archiving a change is `docs(openspec): propose <change>` / `docs(openspec): archive <change>`.
- Keep the `Co-Authored-By:` trailer as the last line(s).

Examples:

```
feat(terrain): let glaciers deepen valleys and dig basins
fix(rivers): fix the zigzag streams on flat plains
docs(openspec): archive erosion-noise
```

### Branches, worktrees and tags

- Work happens on feature branches, never directly on `main`. A finished feature branch is merged into `main` as described below.
- `main` is checked out in its own plain worktree, `../world_builder_claude-main` (beside the main checkout), not in a feature worktree. Merge and tag from there: `git -C ../world_builder_claude-main merge --ff-only <branch>`. If that worktree is missing, recreate it with `git worktree add ../world_builder_claude-main main`.
- A merge that completes a feature (typically an archived OpenSpec change) is a release: see below.

### Versions and changelog

- The `version` in `package.json` and `package-lock.json` always equals the latest `v<version>` tag on `main`. The tagged commit is the one that sets it.
- A completed feature raises the minor version: `v0.<N+1>.0` after `v0.<N>.0`. A release with fixes only raises the patch version.
- `CHANGELOG.md` is written by [git-cliff](https://git-cliff.org) from the commit messages, as `cliff.toml` says. Never edit it by hand. `npm run changelog` prints what the next release would add.
- To release, once the feature branch is up to date with `main` and ready to merge:
  1. `npm version minor --no-git-tag-version` (or `patch`) sets the version in both files and rewrites `CHANGELOG.md`.
  2. Commit the three files as the branch's last commit, `chore(release): v<version>`.
  3. Fast-forward `main` to the branch, then tag that commit with a lightweight tag, `git tag v<version>`.
- Push `main` and the tag only when asked. A push to `main` also publishes the site, https://theplatypus.github.io/atlas-001/, once its checks pass.

### Merging branches into `main`

- Merge a branch only when its checks pass: `npm run check`, `npm run lint`, `npm test`, `npm run build` and `npm run test:e2e`. GitHub runs the first four on every push (`.github/workflows/checks.yml`), and its `checks` job passes only when all four do.
- GitHub does not run the end-to-end tests, and publishes `main` without them: run `npm run test:e2e` locally before every merge.
- A change that touches a generation stage also passes `npm run budget`, on the reference machine with little else running. GitHub does not check it.
- Prefer a fast-forward (`git merge --ff-only <branch>`) when the branch is ahead of `main`; its commits must then already follow the format above.
- When a real merge commit is needed, keep it as an explicit merge commit (`--no-ff`) titled:

  ```
  Merge <branch-name> -> main (N commits)
  ```

  where N is the number of commits the branch brings in.

### Rewording history

- When tidying commit messages on `main`, reword only the commits made on `main` (including those brought in by a fast-forward). Leave untouched the commits that came in through a merge commit from another branch, and keep the merge commits themselves.
- Never change a commit's content while rewording: the tree, author and dates stay identical. Make a backup branch before rewriting, and move tags onto the rewritten commits.
