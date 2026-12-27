# Design

## Context

- The world's name is `metadata.name`, "World" and the seed by default. It is in every saved file already, but nothing can set it.
- A recipe holds the metadata, parameters and edit log, and no graph or geometry.
- The identifiers of rivers and lakes come from the cells they start or drain at, so many change when the terrain does. Regions keep theirs, since they come from control points.
- Contour heights are the only text on the map, drawn with glyphs the app serves itself.

## Goals / Non-Goals

**Goals:**

- A name stays where it was put, whatever is regenerated under it.
- No new part in the file format.

**Non-Goals:**

- Attaching names to things. See decision 2.

## Decisions

### 1. Labels are read from the edit log, not stored

The labels of a world are what its label edits add up to, in order. They are worked out when the log changes and kept nowhere else. A recipe then carries them with nothing more, undoing one is dropping its edit, and no stage can lose them. Their edits aim at `@labels`, which no stage outputs, as parameters aim at `@params`.

_Alternative: a labels graph in the world._ It would have to be saved, migrated, and rebuilt for recipes, to hold what the log says already.

### 2. A label names a place, not a thing

It has a longitude and latitude. Tying a name to a river or lake would lose it whenever an edit upstream changes their identifiers, just when the user is shaping the world. A label left on dry ground by such a change is plain to see and easy to drag.

### 3. Three kinds, three sizes

| Kind  | For                        | Look                          |
| ----- | -------------------------- | ----------------------------- |
| Place | towns, summits, ruins      | a dot with the name beside it |
| Land  | countries, ranges, deserts | spaced capitals, centred      |
| Water | seas, lakes, rivers        | blue, centred                 |

Sizes are large, medium and small. Large labels show from the furthest zoom, and the others join as the map zooms in. The map library hides labels that would overlap, larger ones first. A selected label always shows.

### 4. The world's name is an edit

It is set in `metadata.name` and logged, so that it can be undone like the rest. Undoing brings back the name before, which the history keeps as it does for parameters.

File names take the world's name in lower case, with everything but letters and digits turned to hyphens, or its id if nothing is left.

### 5. More glyph ranges from the same font

Noto Sans Regular holds Latin, Greek and Cyrillic. The script takes a range as an option and builds those four more: 256 to 511, 768 to 1023, 1024 to 1279 and 7680 to 7935 (Vietnamese and other accented Latin). A character outside them is refused as it is typed, naming it, since the map would leave a gap without a word.

## Risks / Trade-offs

- [Clicks on labels compete with regions and rivers] → Labels come first, being smallest and on top, in line with "thin features over the region beneath".
- [Rewriting "Export and import" while `keep-worlds-safe` edits the same spec] → They change different requirements.
- [Many labels on a planet] → The map library draws thousands of contour heights today. Test with 1,000.
