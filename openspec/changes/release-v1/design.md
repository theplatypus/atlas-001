# Design

## Context

- The app is a static site (`adapter-static`) with no server.
- Threads share a world's fields only if the page is served with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. `npm run dev` and `preview` send them. Without them each thread gets its own copy, which is slower and gives the same world.
- `spherical-grid` has 41 tasks, none started, and touches every grid-bound stage. When it lands, planets saved earlier regenerate on the new grid: seed, parameters, regions and plates stay; coast, climate and rivers change in detail.
- The libraries shipped are under MIT, ISC and BSD-3-Clause, and the font under the SIL Open Font License. All ask for their notice to go with copies.

## Goals / Non-Goals

**Goals:**

- Anyone with the link can use v1, and knows what to rely on.
- Releasing again is one tag.

**Non-Goals:**

- Supporting two versions at once.

## Decisions

### 1. Planets ship, as a preview

_Alternative: wait for `spherical-grid`._ It is the largest change open, and nothing else in v1 depends on it. Waiting would keep saving, undo and exports from users for a flaw seen only at the poles.

_Alternative: leave planets out of v1._ They work well up to 85°, and are the best first impression the app has.

The mark is worded for users: "Preview: planets stop short of the poles, and planets you save may change in a later version."

### 2. A host that sets headers

`static/_headers` holds the two headers, in the format Cloudflare Pages and Netlify read. GitHub Pages cannot send custom headers, so there the app would run slower.

Cloudflare Pages is assumed. Another host changes only that file and the publishing step. The site is published when a version tag is pushed, after the checks pass, and the version before can be put back from the host's own list.

### 3. Licences gathered at build time

A build step writes one text file from the installed packages the bundle contains, the font's `OFL.txt` and the app's own licence, and fails when a package has none. The About panel links to it. A list kept by hand would go stale with the first update.

### 4. The architecture text moves whole

Moving it without editing keeps its history readable, and links into it are checked. The new README stays under 150 lines.

### 5. Browsers

A short run (generate, edit, reload, export) in Firefox and WebKit joins CI. Safari itself is tried by hand, since WebKit on Linux is not Safari. A browser that fails is fixed if it is small, or else listed as not supported.

## Risks / Trade-offs

- [WebKit or Firefox may show problems nobody has looked for] → Do task 1.1 early, before the other v1 changes are done.
- [`require-corp` blocks anything loaded from another origin] → The app loads nothing from elsewhere: its glyphs were made local for this reason. A test checks that no request leaves the site.
- [Someone relies on a preview planet] → The upgrade of `spherical-grid` keeps their seed, parameters and edits, and reports edits that no longer apply.

## Migration Plan

Publish to a preview address, go through the checklist there, then tag `v1.0.0`. Rolling back is republishing the build before.

## Open Questions

- Which licence. It decides the text of one file and one line of the About panel, and nothing else here.
- The site's address.
