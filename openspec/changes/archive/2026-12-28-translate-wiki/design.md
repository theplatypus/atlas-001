# Design

## Context

| Page    | Words | Page      | Words |
| ------- | ----: | --------- | ----: |
| valleys | 3,308 | rivers    | 2,150 |
| land    | 3,209 | volcanoes | 2,086 |
| climate | 2,884 | drawing   | 1,719 |
| terrain | 2,732 | biomes    | 1,583 |
| plates  | 2,323 | quality   | 1,146 |

- Pages are Markdown. A parameter's section is headed by its key (`climate.axialTilt`), and the app puts its label, range and default there, already in the chosen language after `add-languages`.
- Six of the diagrams contain text: hotspot track, octaves, rain shadow, sea share, simplification and Whittaker.

## Goals / Non-Goals

**Goals:**

- French that reads as if written in French, by someone who knows the subject.
- No page that falls behind the other language unseen.

**Non-Goals:**

- Word-for-word equality.

## Decisions

### 1. A folder for each language

`pages/fr/climate.md` beside `pages/climate.md`, which stays the English one. Links between pages use keys, so they are the same in both.

_Alternative: both languages in one file._ It would keep them side by side, but doubles each download and makes the pages hard to edit.

### 2. Noticing when a page falls behind

Each French page records the hash of the English page it was made from. A test fails when the English one has changed since, until the French is looked at and the hash renewed. Without this, an edit to one language alone would go unnoticed, since the tests only see that sections exist.

_Alternative: a reminder in the README._ It would be forgotten.

### 3. A page at a time

Until its French page exists, a topic shows the English one with a note, which `add-languages` provides. Each page can then be merged as it is ready, starting with those most opened: climate, land and terrain.

### 4. Diagrams are copied, not generated

Each of the six gets a French file under `img/fr/`. An image without one is shared by both languages.

## Risks / Trade-offs

- [A translation that is fluent but wrong on the science] → The owner reads each page before it is merged, and terms come from the glossary.
- [The hash makes every small English fix a task in French too] → Renewing it takes one command when the French needs no change.
