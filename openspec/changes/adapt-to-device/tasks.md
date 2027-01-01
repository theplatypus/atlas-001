# Tasks

## 1. The grid

- [x] 1.1 Compare planets of three seeds on 1536 and 768 cells: the share of the globe where land and sea agree, and how they look side by side. Record it in the design. Stop and ask if the coarser planet is not recognisably the same one.
- [x] 1.2 Add `suggestedGrid.ts` (design §2). Verify with unit tests for every scenario of "Weak devices" and "Suggested grid".
- [x] 1.3 Add `gridSize` to the editor store and make new worlds with it. Verify with unit tests for every scenario of "Grid beside the seed".
- [x] 1.4 Show the field and its note in the World panel and on the welcome card, in English and French. Verify end to end that both agree, that a planet is made on a typed grid, that the field has an accessible name, and that both fit a 375 px wide page.

## 2. Noticing a crash

- [x] 2.1 Add `crashWatch.ts` (design §3) with storage, locks and page events passed in. Verify with unit tests for a crash, a reload, a hidden page, another tab, a failed run, a browser without locks and "It works after all".
- [x] 2.2 Connect it to runs, to opening a saved world and to the map's first idle after drawing, and say so on the welcome card. Verify end to end by killing the renderer during a run and during the first drawing, and by reloading during a run.

## 3. Check

- [x] 3.1 In Safari on the iOS simulator, end the page's process while it makes a planet, open the editor again, and check the note, the grid shown and the next planet.
- [x] 3.2 Update the README. Run `npm run check`, lint, the unit and end-to-end suites, the build and `openspec validate adapt-to-device --strict`.
