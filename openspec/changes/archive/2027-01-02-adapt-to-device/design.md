# Design

## Context

See proposal.md for why. What shapes the approach:

- Resolution is a parameter of the height stage, sized to the world by `createWorld` and capped at 1536. The editor already writes its Detail setting into a new world with `startAtPreferredDetail`, so the grid needs nothing new from the world model.
- The peak comes as the map first draws the world, after the run has ended. Anything watching for a crash has to cover that too.
- `Navigator.deviceMemory` exists in Chromium only. Safari says nothing about memory, and no browser says how much a page may take.

### Measurements

Planet `bench-1`. Safari: iPhone 16 Pro simulator, iOS 18.3, 4 cores reported, development server, the page's whole footprint. Node: one run each on the development machine, row kernels inline.

| Grid | Safari peak, MB | Safari at rest, MB | Safari generation, s | Node, s | Fields, MB |
| ---- | --------------- | ------------------ | -------------------- | ------- | ---------- |
| 1536 | 1427, 1553      | 1102, 1080         | 10.4, 10.9           | 7.9     | 96         |
| 1024 | 1273, 1301      | 689, 900           | 7.6, 13.1            | 4.6     | 43         |
| 768  | 1026, 1088      | 662, 680           | 5.8, 5.7             | 3.3     | 24         |
| 512  | 1026            | 706                | 4.2                  | 2.3     | 11         |

Two runs, except one at 512. The share of land is 39.3 to 39.4 % on every grid. On three seeds, 1536 and 768 cells agree on land or sea over 98.4 to 98.8 % of the globe; continents and ranges are the same, and small islands differ. The highest peak is 110 to 1170 m lower on 768. The simulator does not enforce a phone's limit. With the page's process ended there while it made a planet, the next page reported the crash, suggested 768, and made the planet at a peak of 1054 MB.

## Goals / Non-Goals

**Goals:**

- A device that cannot hold a planet on the usual grid gets one on a coarser grid at the second try at the latest.
- The grid is always in view, and nobody gets a coarser one without being told.

**Non-Goals:**

- Predicting the memory a page may take.
- Adapting to speed alone. A slow device makes a full planet, with its progress shown. The number of threads already follows the cores.

## Decisions

### 1. The most suggested to a weak device is 768

1024 saves only some 15 % of the peak. 512 saves no more than 768: what is left is the 4000 control points, the relief skeleton and the map itself. So there is one step down. A planet that crashes on it would crash on a coarser one too, which is why the advice is then a smaller world.

_Alternative:_ fewer control points as well. It would change where the regions are, and so the planet itself, and not only how finely it is drawn.

### 2. A field, not a mode

The grid is part of what makes a world, like the seed and the size, so it stands beside them. The device only decides its first value. An earlier draft had a full and a light mode in the preferences: a seed then gave another planet on another device for a reason kept out of sight.

A module `suggestedGrid.ts`, beside `geometryDetail.ts`:

- `suggestGrid(extent, device, crashed)` gives `{ cells, usual, reason?: 'device' | 'crash' }`, where `usual` is `defaultResolutionFor(extent)`. It is pure. Wide custom worlds are covered without a case of their own.
- `thisDevice()` reads memory, cores and `isHandheld()`. Two cores count only on a phone or tablet, because browsers that protect privacy report two on any computer.

The store has one value, `gridSize`. Selecting a size sets it to the suggestion; the world on the map sets it to its own resolution. New worlds are made with it. So what is shown is always what is used, also by the dice after a finer world was opened.

_Alternative:_ time the first stages and change the grid during the run. Speed says little about memory, which is what closes the page, and the run would have to start again.

### 3. Noticing a crash

A module `crashWatch.ts` keeps `atlas-001:run`: `{ id, resolution }`.

- **Written** when a run starts, or a saved world is opened, if the world's resolution is 768 or more.
- **Cleared** when the map is first idle after drawing that world, when a run fails with an error, and on `pagehide`.
- **Out of sight:** cleared when the page is hidden, since phones close hidden pages as a matter of course, and written again if it is shown with the work still going.
- **Other tabs:** the page holds a Web Lock named after `id` for as long as the entry stands, as `claim.ts` does for saved worlds. A crash releases the lock. On opening, an entry whose lock is free is a crash; one whose lock is held belongs to another tab and is left alone. Without Web Locks there is no watch.

The entry is read and removed once, before the welcome card is shown. A crash on a grid finer than 768 is then remembered as `atlas-001:grid-crash`, which the suggestion reads. It is removed once a world finer than 768 has been made and drawn.

_Alternative:_ `sessionStorage`, which needs no lock. It is lost when the user closes the crashed tab and opens another, which is what people do.

_Alternative:_ the Reporting API's crash reports. They go to a server, and Safari has none.

### 4. Saying so

One note under the field, in both places, while it shows a lowered suggestion. One paragraph on the welcome card after a crash.

## Risks / Trade-offs

- [The browser or the computer itself goes down during a run and is taken for the page's crash] → It only lowers a suggestion that is in view, and one finer planet made without trouble undoes it.
- [A page that crashes before the entry is written] → It is written before the first stage, when the page holds under 300 MB.
- [The map never becomes idle, so that the entry stays] → `pagehide` clears it. Only a crash later in the same visit would be misread, and that one is a crash as well.
- [Exploring a planet crashes the page after the first drawing] → Not noticed. Watching the whole visit would blame the grid for anything that closes the page. To be revisited if it happens.
- [A 1536 planet opened on a weak phone, then the dice: another at 1536] → The value is in view, and a crash would be noticed.
- [A seed alone no longer names a planet] → The grid is shown with it, saved with the world and in its recipe.
- [The thresholds for a weak device are judgement, not measurement] → They are kept strict, and the crash watch covers the devices they miss.

## Migration Plan

Nothing to migrate. Going back to an earlier version leaves two unused entries in local storage.
