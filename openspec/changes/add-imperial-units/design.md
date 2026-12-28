# Design

## Context

- After `add-languages`, one module writes and reads every number. Its callers give a kind of quantity and a value in the unit the world stores, and a table gives each kind its unit and decimals.
- `clampToSpec` rounds a typed or slid value to the parameter's step, counted from its minimum. `sameParamValue` treats two values as the same when they are within half a step, and a change to the "same" value is dropped.
- Four of the 98 number parameters have a default that is not on their steps: eccentricity, perihelion, the ocean's mixed layer and the land's heat depth.
- Contour levels are multiples of an interval in metres. It reaches the tile workers in the tile's address, `?interval=250`, which is read with `interval=(\d+)`. The pattern has no end, so `interval=304.8` is read as 304 without an error.
- What `Intl.NumberFormat` gives for the units needed:

| Unit                  | English     | French      |
| --------------------- | ----------- | ----------- |
| `mile`                | 12,345.6 mi | 12 345,6 mi |
| `foot`                | 9,843 ft    | 9 843 pi    |
| `inch-per-year`       | 31.5 in/y   | 31,5 po/an  |
| `fahrenheit`          | 59°F        | 59 °F       |
| `fahrenheit`, a range | 25–64°F     | 25–64 °F    |
| square miles          | refused     | refused     |
| cubic feet            | refused     | refused     |

## Goals / Non-Goals

**Goals:**

- One place that knows how units convert.
- Imperial values that are round where a person sets them.
- No rounding that builds up as units are switched back and forth.

**Non-Goals:**

- A generator that knows of units.
- More than two sets of units.

## Decisions

### 1. Two sets of units, apart from the language

One setting, kept in the browser beside the language. The languages do not settle it: English is what everyone starts with, and most of the world reads it in metric.

_Alternative: English (US) and English (UK) as languages._ It would double the catalogue for a dozen words, and still say nothing of someone who reads French and thinks in feet.

_Alternative: a choice for each kind._ It suits the British, who mix miles and Celsius. The table allows it later; one switch is what most people look for.

### 2. A second column in the table

| Kind                       | Stored    | Imperial          | Factor           |
| -------------------------- | --------- | ----------------- | ---------------- |
| Elevation, depth           | m         | ft                | ÷ 0.3048         |
| Distance                   | km        | mi, ft below 1 mi | ÷ 1.609344       |
| Area                       | km²       | sq mi             | ÷ 2.589988       |
| Temperature                | °C        | °F                | × 1.8, then + 32 |
| Temperature difference     | °C        | °F                | × 1.8            |
| Lapse rate                 | °C/km     | °F per 1,000 ft   | × 0.54864        |
| Rainfall, in a year or not | mm/yr, mm | in/yr, in         | ÷ 25.4           |
| Rainfall per distance      | mm/km     | in/mi             | × 0.0633600      |
| Drying per distance        | /km       | /mi               | × 1.609344       |
| Water flow                 | m³/s      | cu ft/s           | × 35.31467       |
| Plate speed                | cm/yr     | in/yr             | ÷ 2.54           |

Conversion happens on the way out and on the way in, nowhere else. The store, the edit log and the pipeline see metric only. The catalogue holds the units `Intl` refuses, in both languages.

The river segment's slope, in metres of drop for each unit of length on the map, converts its metres. The inspector's lists of raw attributes carry no unit and stay as the file has them.

### 3. Steps made round in the unit shown

A parameter's imperial step is the largest of 1, 2 or 5 times a power of ten that is no coarser than its metric step:

| Parameter           | Metric step | In imperial | Step used | Default shown       |
| ------------------- | ----------- | ----------- | --------- | ------------------- |
| Max elevation       | 100 m       | 328 ft      | 200 ft    | 22,966 ft           |
| Micro-relief        | 5 m         | 16.4 ft     | 10 ft     | 98 ft               |
| Mean temperature    | 0.5 °C      | 0.9 °F      | 0.5 °F    | 60.8 °F             |
| Lapse rate          | 0.5 °C/km   | 0.27        | 0.2       | 3.6 °F per 1,000 ft |
| Base rainfall       | 50 mm/yr    | 1.97 in/yr  | 1 in/yr   | 87 in/yr            |
| Orographic rainfall | 50 mm/km    | 3.17 in/mi  | 2 in/mi   | 108 in/mi           |
| Fill epsilon        | 0.005 m     | 0.016 ft    | 0.01 ft   | 0.03 ft             |

Steps are counted from zero in the unit shown, so that they land on round values, and both ends of the metric range can still be reached. The slider keeps its scale, linear or logarithmic, over the same range. Metric keeps today's steps, counted from the minimum.

The parameter stores what the imperial value is worth, unrounded: 10,000 ft is 3,048 m. In metric it then reads 3,048 m, off the 100 m steps, and stays so until someone sets it.

_Alternative: convert, then round to the metric step._ No new steps to find, but 10,000 ft becomes 3,000 m and reads back as 9,843 ft.

_Alternative: declare the imperial steps by hand._ 20 more numbers in `src/lib/world`, and one to forget with each new parameter.

### 4. The same means the same

With the half-step rule, 3,048 m would count as the default 3,000 m of the hotspot relief: it would not be marked, and typing it would do nothing. Two values are now the same only when they differ by less than a millionth of a step, enough for what arithmetic leaves behind.

The half step also hid that a field shows a rounded value. That is handled where it arises: confirming a field whose text was not edited does nothing. In metric this changes one thing: typing 285° for the perihelion, whose default is 283°, now takes effect. It is ignored today.

### 5. Contours keep metres until the label

The menu offers pairs, so that a view keeps its density when units change:

| Metric   | 50 m   | 100 m  | 250 m    | 500 m    | 1,000 m  |
| -------- | ------ | ------ | -------- | -------- | -------- |
| Imperial | 200 ft | 500 ft | 1,000 ft | 2,000 ft | 5,000 ft |

The store keeps which pair is chosen. The tiles still get an interval in metres, now with decimals: the pattern that reads the address accepts them, and refuses an address it does not read to the end. The label converts and rounds in its map expression, so tracing and the tile workers do not change. Switching units retraces, as choosing another interval does.

_Alternative: relabel the metric lines._ Nothing to retrace, but a map whose lines read 820, 1640 and 2461 is not one anybody draws.

Legends show the converted value of each stop, rounded to two digits: 0, 3.3, 33, 330 and 3,300 ft for the sediment.

## Risks / Trade-offs

- [A value shown in metric somewhere, because its caller has no kind] → `add-languages` forbids units outside the module, by a test. One more test shows every panel in imperial and looks for a metric unit.
- [A temperature difference converted as a temperature] → The two are separate kinds, tested apart.
- [Two people compare the same world and read different numbers] → Every number has its unit beside it, and files are in metres.
- [Notes saved by a stage stay in metric: "seasons swing up to 31°C"] → Accepted, for the reason `add-languages` leaves them in English.
