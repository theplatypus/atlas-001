# Design

## Context

- `worldSerializer.encode(world)` copies the world before its first `await`, so the world may be edited or replaced while it is encoded.
- Files and times from `docs/binary-world-format/measurements.md`, in Node on the reference machine:

|           | Whole file | Written |   Read | Recipe |
| --------- | ---------: | ------: | -----: | -----: |
| Region    |     4.6 MB |  0.35 s | 0.19 s | 3.7 kB |
| Continent |    10.4 MB |  0.60 s | 0.24 s | 3.8 kB |
| Planet    |    44.3 MB |  2.10 s | 0.65 s | 3.8 kB |

- A recipe regenerates the world, which takes 1.3 to 6 s, and gives a different one if the generator has changed since.
- `metadata.id` comes from the seed, so two worlds from one seed share it. It cannot name a saved world.

## Goals / Non-Goals

**Goals:**

- At most a few seconds of work at risk, and a warning for those.
- An app update never changes the world being worked on.

**Non-Goals:**

- Version history of one world. `undo-edits` covers going back within a session.
- Merging a world edited in two tabs.

## Decisions

### 1. Whole files for the last two worlds, recipes for older ones

Each save writes one record: a key made when the world was put on the map, its seed, extent and time, the whole file and the recipe. After a save, all but the two latest records drop their whole file, and all but the ten latest are removed.

The last two are the ones that matter: the world being worked on, and the one a slip of the dice replaced. Both open at once, exactly as they were. Older ones regenerate, and the existing recipe report says if a stage came out different.

_Alternative: recipes only._ Smallest, but an app update would change every saved world, the current one included.

_Alternative: whole files for all ten._ Up to 440 MB, which browsers may refuse or evict.

### 2. When to save

One second after the last run or edit, and never while a stage runs, since a world is then half made. A change during a save marks the world unsaved and starts another once it ends. Replacing a world with unsaved changes encodes it first, which the copy-first rule above makes safe.

The files are made on a thread of their own. Copying a planet to it in one go would itself hold the page up for some 300 ms, mostly to export the graphs, so the copy is made of parts of a few milliseconds, with the page free to answer in between. A change while it is copied gives the copy up, and the world is saved after that change instead. If the thread does not start, as when the site was updated since the page was opened, the page makes the files itself.

A world with stale stages, when auto-regeneration is off, is saved as it stands: the file format already keeps their state.

### 3. Continue rather than resume

Opening the editor shows the card, with "Continue" first. Loading by itself would spend up to several seconds on a world the visitor may not want, and a world that fails to load would block the way in.

### 4. No confirmation dialog

A question on every new world trains people to dismiss it, and exploring seeds is a series of new worlds. Keeping the world costs nothing and also covers the click made in haste. The dialog remains only where storage does not work.

### 5. Two tabs

Each tab writes its own record, under the key of the world it shows. Neither overwrites the other. Continuing the same world in two tabs makes a new record in the second. A tab holds a Web Lock on the key of its world, which tells the second that it is taken.

### 6. When it is on the map, and when it changed

Records are ordered by when their world was last on the map, and show when it last changed. Opening a world makes it the latest without changing it, so that it stays whole when the dice then replaces it.

## Risks / Trade-offs

- [Encoding a planet may stall the page: the 2.1 s is mostly compression, off the thread, but copying the graphs to text is not] → Task 1.2 measures the longest stall in the browser. Above 100 ms, encoding moves to a worker. It did: see the measurements below.
- [Browsers may clear storage for sites rarely visited, and Safari does so after days] → Ask for persistent storage on the first edit, and keep Export where it is. The README says the browser's copy is not a backup.
- [A record from a newer version of the app] → It fails to open with the serializer's own error, and stays in the list.

## Measurements

The longest task of the page that belongs to a save, in the built app, in headless Chromium on the reference machine (December 2026, over at least four saves each, with other work running on the machine):

|        | Encoded by the page | On a thread, copied in parts |
| ------ | ------------------: | ---------------------------: |
| Region |              253 ms |                         9 ms |
| Planet |            1,244 ms |                        21 ms |

The first column counts every long task seen during a save, redraws of the map included. The second comes from a trace, which tells them apart, and is processor time. From the end of the wait to the stored record, a region takes about 0.4 s and a planet 1 to 2 s.
