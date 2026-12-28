# Proposal

## Why

`add-languages` puts the interface in French and leaves the parameter wiki in English. The wiki is where the app explains itself: what the axial tilt does to the climate, what a hotspot is, what the generator simplifies. It is also most of the text in the app, 23,140 words over ten pages, against a few thousand for all the rest. Translating it is a writing job more than a coding one, so it is a change of its own that can take its time.

## What Changes

- **The ten pages in French**, with the same parts, the same section for each parameter, and the same links.
- **The six diagrams that contain words** in French.
- **Outside sources** point to a French one where there is an equal, and otherwise stay, marked as being in English.
- **The tests that keep the wiki complete** hold for each language, so that a parameter added later needs its section in both.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `parameter-wiki`: every page and diagram exists in every language of the interface.

## Impact

- **Code:** `src/lib/wiki/pages/` and `img/` gain a French folder, and `wiki.ts` picks the page by language. `anchors.ts` names the three parts per language, and `tests/unit/wiki.test.ts` runs for each.
- **Download:** a page is still fetched only when it is opened, in one language.
- **Order:** after `add-languages`, which brings the glossary and the mechanism. It touches almost no code the other changes touch, so it can run beside them. v1 can ship without it, or with some pages done.
- **Coordination:** changes that add a parameter afterwards, such as the "Latitude limit" of `spherical-grid`, write its section in both languages.
- **Not in this change:** new content, and the README and developer docs, which stay in English.
