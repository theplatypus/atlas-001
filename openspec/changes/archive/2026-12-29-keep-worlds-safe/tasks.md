# Tasks

## 1. Storage

- [x] 1.1 Add the store of saved worlds: put, list, open, remove, and the limits of design §1. Verify with unit tests on an in-memory IndexedDB: ten records kept of twelve, whole files on the latest two only, and two worlds of one seed kept apart.
- [x] 1.2 Measure the longest stall of the page while a region and a planet are saved, in the built app. Verify that it is under 100 ms, moving the encoding to a worker if not, and record the figures in the design.

## 2. Saving

- [x] 2.1 Save after runs and edits as design §2 says, with the state (saved, saving, not saved) in the store. Verify with "An edit survives a reload", "A run is not saved half made" and a unit test for a change during a save.
- [x] 2.2 Ask for persistent storage on the first edit, and warn on closing only while changes are unsaved. Verify with "Leaving" in an end-to-end test.
- [x] 2.3 Handle storage that is missing, full or refused: say so once, and ask before replacing or leaving a world with unexported edits. Verify with "A browser that stores nothing", with IndexedDB made to fail.

## 3. Opening

- [x] 3.1 Add "Continue" and the recent worlds to the welcome card. Verify with "Coming back" and that a first visit looks as it does today.
- [x] 3.2 Add the recent worlds to the World panel, with remove, and the way back in the status line. Verify with "A slip of the dice", "An older world" and by keyboard alone.

## 4. Check

- [x] 4.1 Update the existing end-to-end tests that reload the page, listing them here. Verify that `npm run test:e2e` passes.
      Only "reloading a recipe" in `world-files.spec.ts` opens the page a second time. It imports a file rather than use the card, and passes unchanged.
- [x] 4.2 Try it by hand in Chrome, Firefox and Safari, with a planet, and note the storage each reports.
      So far by script, with a planet generated, saved, and continued after a reload, 42 MB stored. Chrome 159: 10.8 GB offered. WebKit 27.2, Playwright's and not Safari: 1.0 GB. Neither had granted persistent storage, which is only asked for on the first edit.
      Firefox and Safari: tried by hand by the owner on 2026-12-29, before the French interface was merged in. Both work. The storage they offer was not noted.
- [x] 4.3 Update the README, and run `npm run check`, lint, the unit suite and `openspec validate keep-worlds-safe --strict`.
