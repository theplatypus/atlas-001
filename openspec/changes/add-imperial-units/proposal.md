# Proposal

## Why

The app measures in metres, kilometres and degrees Celsius, whatever the language. Someone who thinks in feet and Fahrenheit has to convert every elevation, distance and temperature, and cannot type "10,000 ft" for a mountain. English is the default language, and part of its readers are used to those units.

`add-languages` leaves one table that says how each kind of quantity is written. A second set of units is now mostly a second column in it.

## What Changes

- **A units setting, metric or imperial,** in the preferences. It is separate from the language, starts as metric for everyone, applies at once and is remembered in the browser.
- **Everything measured is shown in the chosen units:** place details, the inspector, the ruler, legends, parameters and the facts the wiki shows about them. Imperial means feet, miles, square miles, inches, cubic feet a second and degrees Fahrenheit.
- **Parameters are typed and slid in the chosen units.** 20 of the 98 number parameters have a unit that changes. Their steps are round in imperial too: 200 ft for the highest elevation, where metric has 100 m.
- **Contours at round heights.** In imperial they are drawn every 200, 500, 1,000, 2,000 or 5,000 ft and labelled in feet.
- **Switching units changes no value.** Worlds, files and parameters stay metric inside.
- **A parameter counts as changed as soon as it differs from its default.** Today a difference of up to half a step is ignored, even when it was typed on purpose.

## Capabilities

### New Capabilities

- `measurement-units`: choosing the units, what follows them, and what stays metric.

### Modified Capabilities

- `interface-language`, which `add-languages` creates: quantities are no longer always metric.
- `parameter-panel`: number parameters work in the chosen units.
- `parameter-wiki`: a parameter's facts are in the chosen units.
- `map-interaction`: the ruler measures in feet and miles.
- `vector-map`: contour intervals and heights in feet.

## Impact

- **Code:** the number module of `add-languages`, `paramValues.ts`, `ParamControl.svelte`, `WorldPanel.svelte`, `MapLayers.svelte`, the contour label layer of `MapView.svelte`, `measure.ts`, `wiki/anchors.ts` and the tile addresses of `tileService.ts`. The generator and the tile workers are unchanged.
- **Worlds and files:** unchanged, and the same in both units.
- **Dependencies:** none added.
- **Order:** after `add-languages`, which it cannot do without. v1 does not wait for it.
- **Coordination:** the heightmaps of `export-images-and-heightmaps` keep their heights in metres, since other tools read them.
- **Not in this change:** choosing each unit on its own (miles with Celsius, say), nautical miles and knots, following the browser's country, and the figures written in the wiki's pages.
