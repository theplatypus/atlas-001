# Design

## Context

- The app is a static site drawn in the browser only (`ssr = false`), so the language can be chosen at run time.
- `src/lib/world` holds the texts of stages and parameters. It must import neither Svelte nor anything of the editor.
- Stages also write notes, such as "seasons swing up to 31°C", which are saved in the world's provenance.
- What `Intl.NumberFormat` gives for the app's units:

| Unit                  | English     | French      |
| --------------------- | ----------- | ----------- |
| `kilometer`           | 12,345.6 km | 12 345,6 km |
| `celsius`             | 12.5°C      | 12,5 °C     |
| `celsius`, as a range | -4 – 18°C   | -4 – 18 °C  |
| `millimeter-per-year` | 25 mm/y     | 25 mm/an    |
| `degree`, short       | 23.4 deg    | 23,4°       |
| `degree`, narrow      | 23.4°       | 23,4°       |
| km², m³/s             | refused     | refused     |

- `Intl` neither converts units nor says which ones a country uses.

## Goals / Non-Goals

**Goals:**

- One place that writes numbers, and one that holds texts.
- No text forgotten, by construction.

**Non-Goals:**

- Translating while keeping several versions of a text in the world file.
- A translation service or files for outside translators.

## Decisions

### 1. Typed catalogues of our own

`en.ts` is an object of texts, and of functions where a text holds a value: `savedWorlds: (n) => …`. `fr.ts` must have its type, so a missing or misspelt entry is a compile error, and so is a wrong argument. Plurals go through `Intl.PluralRules`, since French says "0 île" where English says "0 islands". Catalogues other than English load when chosen.

_Alternative: a library such as Paraglide or svelte-i18n._ They bring message files for translators and a compile step. With two languages and a developer who writes both, a few dozen lines do the same without a dependency. The catalogue can be moved to one later, since components only call it.

### 2. The world keeps its English, the editor translates it

Stages, parameters and biomes keep their labels where they are declared, which stay the English ones. The French ones are keyed by the same ids (`climate.axialTilt`), with a type or a test that asks for every one. The editor reads these texts through one function and never from the declaration.

_Alternative: move all texts out of `src/lib/world`._ A parameter would then be declared in two files even in English, and the scripts and tests that read labels would need the editor.

### 3. English until chosen otherwise

The first visit is in English, whatever the browser prefers. The language control on the welcome card is written so that anyone finds it: "English" and "Français", each in its own language.

_Alternative: follow the browser's preference._ Friendlier to French visitors, and one line to change. It is left out because English was asked for as the default.

### 4. One module writes numbers and units

It wraps `Intl.NumberFormat`, `DateTimeFormat` and `ListFormat`, and keeps the formatters, which are slow to create. `Intl` writes the units it knows. For km², m³/s, W/m²/K, deg², /km, Myr and cells it writes the number, and the catalogue holds the unit. Angles use the narrow form, and months the long one ("7.5 months", "7,5 mois"). A test forbids `toFixed` and `toLocaleString` on what is shown elsewhere in the editor.

Callers never name a unit. They say what kind of quantity a value is, and give it in the unit the world stores: `write('elevation', 3000)`, `write('distance', 12345)`. One table gives each kind its unit and its decimals. The kinds are elevation, depth or thickness, distance, area, temperature, temperature difference, lapse rate, rainfall in a year, rainfall per distance, drying per distance, water flow and plate speed. Reading typed text goes through the same table and gives back the stored unit. No text in the catalogue contains a unit: "Speed (cm/yr)" becomes "Speed", with the unit beside the field.

Parameters keep declaring `unit`, but from a fixed list, so that a unit the table lacks is a compile error. °C stands for two kinds, so the noise and the biome shift also declare `difference: true`; the mean temperature does not.

Metric needs none of this: a temperature and a difference are written alike. It is done now because this change goes over every number anyway, and `add-imperial-units` then changes the table instead of its callers.

_Alternative: pass the unit, `write(3000, 'meter')`._ Shorter, but °C would not say which kind it is, and every caller would be visited again for a second set of units.

Coordinates and winds use the language's compass: 12.30° W is 12,30° O in French, and NNW is NNO.

### 5. Number fields become text fields that hold numbers

With `type="number"` the browser picks the decimal sign, and Chrome goes by its own language rather than the page's. The seven number fields become text fields with a decimal keypad, arrow keys as before, and one function that reads what was typed. In French both a comma and a point are decimal signs; in English a comma groups thousands. Spaces are ignored. Anything else puts back the value before.

### 6. What stays in English

- **Seeds.** `pale-lagoon-63` is a key, and must give the same world to everyone.
- **Ids.** `hs_g0002` or `vl_v1_12_8` names one thing in the world file, whatever the language. The word before it is translated: "Region rg_g0012" is "Région rg_g0012". A status message that shows a parameter's key today (`axialTilt = 23.4`) shows its label instead, since a parameter has one.
- **The notes stages save**, shown in the pipeline's stage details. Translating them would mean saving codes and values instead of sentences, which changes the file format for a detail few open.
- **Technical errors:** a damaged file's cause, a bug. The sentence around them is translated.
- **Contour heights** are plain digits, the same in both languages.
- **The `/lab` page.** It is a development page, and `release-v1` takes it out of the published site. Its texts and its number field stay as they are, and the tests that look for forgotten texts and other formatting skip it.

## Risks / Trade-offs

- [French texts are usually longer than English ones, and the panels are narrow] → French summaries may have 110 characters, against 90. Every panel is looked at in French at the smallest supported width.
- [Text built outside Svelte does not change by itself: the pin's popup, the map's own buttons] → They are rebuilt or retitled when the language changes, with a test for each.
- [Terms drift: is a "ridge" a _crête_ or a _dorsale_?] → A glossary of the terms used more than once, settled before translating and used by `translate-wiki` too.
- [Different browsers write `Intl` texts slightly differently] → Tests compare against `Intl` itself, not fixed strings, except in one test of the wrapper.
