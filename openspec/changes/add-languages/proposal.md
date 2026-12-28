# Proposal

## Why

The app speaks English only, and its texts are written straight into the code: about 200 in the components, 107 parameters with a label and a summary each, 17 stages, and the messages of the editor store. Numbers follow no single rule either. Some are grouped the American way, some the way the browser prefers, and most not at all, so one panel can show "12,345 km²" beside "2350 m".

Every v1 change still to come adds texts of its own. Making room for a second language before them costs much less than going back over all of them.

## What Changes

- **Preferences.** A menu beside the layers menu holds what belongs to the user rather than to a world: the language, and the map detail, which moves there from the layers menu and is remembered in the browser for the worlds generated from then on.
- **English and French.** English is the default. A menu on the welcome card and the preferences beside the layers menu offer the choice, which applies at once, without reloading or touching the world, and is remembered in the browser.
- **The whole interface is translated:** panels, menus, buttons and their tooltips, parameters, stages, biomes, place details, status messages and the errors a user can cause.
- **Numbers, units, dates and lists follow the language, through the browser's `Intl`:** "12,345.6 km" and "25 mm/y" in English, "12 345,6 km" and "25 mm/an" in French. Typed numbers are read the same way, so a decimal comma works in French.
- **Units stay metric in both languages.** The language changes how a value is written, not what it is measured in. The code says what each number is (an elevation, a temperature difference) rather than its unit, so that `add-imperial-units` can add feet and miles without going over every number again.
- **Parameter search** finds words of the chosen language.
- **A missing translation fails the type check**, so a later change cannot forget one. Adding a third language is adding its files.

## Capabilities

### New Capabilities

- `interface-language`: choosing the language, what is translated, and how numbers and units are written and read.

### Modified Capabilities

- `parameter-panel`: typed numbers and search follow the language.
- `parameter-wiki`: a parameter's facts are in the chosen language, and a page that has no translation yet is shown in English and says so.

## Impact

- **Code:** a new `src/lib/i18n/`. Every component, `editorStore.svelte.ts`, `placeDetails.ts`, `measure.ts`, `paramValues.ts`, `paramLayout.ts`, `paramSearch.ts` and `wiki/anchors.ts`. `src/lib/world` keeps its English texts and gains no notion of language; its parameters take their unit from a fixed list and say when a temperature is a difference.
- **Worlds and files:** unchanged, and the same in both languages.
- **Dependencies:** none added.
- **Tests:** most end-to-end tests find things by test id, and English stays the default, so few should change.
- **Order:** before `keep-worlds-safe`, `undo-edits`, `export-images-and-heightmaps`, `name-worlds-and-places` and `release-v1`, which then write each text in both languages as they go. It touches every component, so nothing else that does should be open at the same time.
- **Not in this change:** the wiki's ten pages (`translate-wiki`), miles, feet and Fahrenheit (`add-imperial-units`), the `/lab` development page, languages written from right to left, and translating seeds or the names of worlds.
