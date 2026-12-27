# Proposal

## Why

The app has never been put in front of anyone. It runs from a development server, has no licence, says nowhere which version it is, and its README is 800 lines about how it works, not what it is for. Planets, its most striking feature, have streaks at the poles and will change when `spherical-grid` lands, and nobody is told.

This is the last v1 change: what turns the finished work into a release.

## What Changes

- **Planets are marked as a preview** where the size is chosen, with what that means: they stop short of the poles, and a planet saved now will change in detail in a later version. Regions, continents and custom sizes are the stable part of v1.
- **A published site**, built from `main` by CI, served with the two headers that let generation threads share memory. The lab page stays a development tool and is not published.
- **An About panel** with the version, the licence, and the licences of the libraries and font the app ships, which their terms ask for.
- **A README for users**: what it is, a picture, how to run it, how to export, known limits. Today's text moves whole to `docs/architecture.md`.
- **A licence**, chosen by the owner.
- **Version 1.0.0**, the same in `package.json`, the About panel and the tag.
- **Supported browsers, tried and listed.** The end-to-end tests run in Chromium only today.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `editor-session`: planets are marked as a preview, and the app says its version and licences.
- `generation-pipeline`: the published app is served so that threads share memory.

## Impact

- **Code:** `SizePicker.svelte`, a small About dialog, `src/routes/lab/` (development only), `static/_headers`, a build step that gathers licences, `.github/workflows/`, `playwright.config.ts` (a short run in Firefox and WebKit).
- **Docs:** `README.md`, `docs/architecture.md`, `LICENSE`, `CLAUDE.md` (its tag rule covers `v0.<N>.0` only).
- **Order:** last. It needs `run-checks-in-ci`, `connect-lakes`, `add-languages`, `keep-worlds-safe`, `undo-edits` and `export-images-and-heightmaps`. `name-worlds-and-places` and `translate-wiki` should be in, but need not hold it back.
- **Coordination:** `spherical-grid` takes the preview mark off when it lands. Its saved-planet upgrade is what the mark warns about.
- **Not in this change:** touch and phone support, analytics, accounts, languages other than English and French.
