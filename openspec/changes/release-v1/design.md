# Design

## Context

- The app is a static site (`adapter-static`) with no server.
- Threads share a world's fields only if the page is served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `npm run dev` and `preview` send them. Without them each thread gets its own copy, which gives the same world up to about 10% slower (measured on the reference machine, December 2026: a planet in 9.7 to 11.1 s against 8.6 to 10.3 s).
- `spherical-grid` has 41 tasks, none started, and touches every grid-bound stage. When it lands, planets saved earlier regenerate on the new grid: seed, parameters, regions and plates stay; coast, climate and rivers change in detail.
- The libraries shipped are under MIT, ISC and BSD-3-Clause, and the font under the SIL Open Font License. All ask for their notice to go with copies.

## Goals / Non-Goals

**Goals:**

- Anyone with the link can use v1, and knows what to rely on.
- Releasing again is one push.

**Non-Goals:**

- Supporting two versions at once.

## Decisions

### 1. Planets ship, as a preview

_Alternative: wait for `spherical-grid`._ It is the largest change open, and nothing else in v1 depends on it. Waiting would keep saving, undo and exports from users for a flaw seen only at the poles.

_Alternative: leave planets out of v1._ They work well up to 85°, and are the best first impression the app has.

The mark is worded for users: "Preview: planets stop short of the poles, and planets you save may change in a later version."

### 2. GitHub Pages, from `main`

The site is at `https://theplatypus.github.io/atlas-001/`, published by `.github/workflows/pages.yml` for every push to `main` whose checks pass. `run-checks-in-ci` sets it up. `main` only receives finished features, so the site always shows the latest release. An older one is put back by running its deployment again from GitHub's Actions page.

GitHub Pages cannot send the two headers, so threads copy the fields there. About 10% is not worth a second host.

_Alternative: a service worker that adds the headers._ It reloads the page on the first visit and can keep serving an old version after a mistake, all for the same 10%.

_Alternative: Cloudflare Pages with a `_headers` file._ Full speed, but one more account. It stays possible: only the publishing step changes.

### 3. Licences gathered at build time

A build step writes one text file from the installed packages the bundle contains, the font's `OFL.txt` and the app's own licence, and fails when a package has none. The About panel links to it. A list kept by hand would go stale with the first update.

### 4. The architecture text moves whole

Moving it without editing keeps its history readable, and links into it are checked. The new README stays under 150 lines.

### 5. Browsers

A short run (generate, edit, reload, export) in Firefox and WebKit joins `npm run test:e2e`, which runs locally. Safari itself is tried by hand, since Playwright's WebKit is not Safari. A browser that fails is fixed if it is small, or else listed as not supported.

## Risks / Trade-offs

- [WebKit or Firefox may show problems nobody has looked for] → Do task 1.1 early, before the other v1 changes are done.
- [`require-corp` blocks anything loaded from another origin] → The app loads nothing from elsewhere: its glyphs were made local for this reason. A test checks that no request leaves the site.
- [Someone relies on a preview planet] → The upgrade of `spherical-grid` keeps their seed, parameters and edits, and reports edits that no longer apply.

## Migration Plan

Go through the checklist on the published site, then tag `v1.0.0`. Rolling back is running the deployment before again.

## Open Questions

- The site's address.
