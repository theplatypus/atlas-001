# Plan for v1

v1 is a desktop web app that people other than its author can use: they can shape a world without losing it, take it elsewhere, and know what to rely on. The generator is close to that already. What is missing is mostly around it.

Nine OpenSpec changes cover it. Each can be reviewed, built and merged alone. The first two are done, released as v0.22.0 and v0.23.0, so are the third and the eighth, released together as v0.25.0, the fourth, released as v0.26.0, the sixth, released as v0.27.0, and the fifth, released as v0.28.0.

| Order | Change                                                                                                            | What a user gets                                                              | Tasks | Needs  |
| ----: | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | ----: | ------ |
|     1 | [`run-checks-in-ci`](../openspec/changes/archive/2026-12-27-run-checks-in-ci/proposal.md)                         | Nothing to see: a backup off this machine, and checks that pass and mean it   |     9 |        |
|     2 | [`connect-lakes`](../openspec/changes/archive/2026-12-28-connect-lakes/proposal.md)                               | No more striped lakes                                                         |     8 | 1      |
|     3 | [`add-languages`](../openspec/changes/archive/2026-12-28-add-languages/proposal.md)                               | The interface in English and French, with numbers and units written to match  |    13 | 1      |
|     4 | [`keep-worlds-safe`](../openspec/changes/archive/2026-12-29-keep-worlds-safe/proposal.md)                         | Worlds saved as they are worked on, and the last ten to go back to            |    10 | 1, 3   |
|     5 | [`undo-edits`](../openspec/changes/archive/2026-12-29-undo-edits/proposal.md)                                     | Undo and redo for every edit and parameter                                    |     8 | 1, 3   |
|     6 | [`export-images-and-heightmaps`](../openspec/changes/archive/2026-12-29-export-images-and-heightmaps/proposal.md) | A map image and a 16-bit heightmap                                            |     9 | 1, 3   |
|     7 | [`name-worlds-and-places`](../openspec/changes/name-worlds-and-places/proposal.md)                                | A name for the world, and labels on the map                                   |     7 | 5      |
|     8 | [`translate-wiki`](../openspec/changes/archive/2026-12-28-translate-wiki/proposal.md)                             | The parameter wiki in French                                                  |     7 | 3      |
|     9 | [`release-v1`](../openspec/changes/release-v1/proposal.md)                                                        | A public site, version 1.0.0, a README for users, planets marked as a preview |    10 | 1 to 6 |

- **Languages come early on purpose.** `add-languages` touches every component. Once it is in, the changes after it write each text in both languages as they go, and the type check catches one that is forgotten.
- **At the same time:** 2 and 8 can run beside any other. 4 and 6 meet only in the World panel. 4 and 5 both change the editor store, so one goes after the other. While 3 is open, nothing else should touch the interface.
- **If time runs short:** 7 can follow v1.
- **Early:** task 1.1 of `release-v1`, trying Firefox and Safari, since neither has been tested.

## Decisions for the owner

The proposals assume an answer to each. Another answer changes the change named.

| Decision             | Assumed                                                                                                               | Changes                           |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Planets in v1        | Shipped, marked as a preview; `spherical-grid` comes after                                                            | `release-v1`                      |
| Generation time      | The limits become what the app does today (1.5, 2.2 and 6.5 s) and catch anything slower; 1, 2 and 5 s stay as goals  | `run-checks-in-ci`                |
| Replacing a world    | No question asked, since the one before is kept                                                                       | `keep-worlds-safe`                |
| Same seed, new lakes | Accepted, as for earlier river fixes                                                                                  | `connect-lakes`                   |
| Languages            | English for everyone until French is chosen, whatever the browser prefers; the owner reads the French                 | `add-languages`, `translate-wiki` |
| Units                | Metric in both languages; feet and miles come after v1                                                                | `add-languages`                   |
| Hosting              | Code on GitHub, `theplatypus/atlas-001`, public; site on GitHub Pages, `theplatypus.github.io/atlas-001`, from `main` | `run-checks-in-ci`, `release-v1`  |
| Licence              | Settled: MIT                                                                                                          | `release-v1`                      |

## Left out of v1

- **[`spherical-grid`](../openspec/changes/archive/2026-12-28-spherical-grid/proposal.md):** planets to the poles. Planned for after v1, but done already, released as v0.24.0. `release-v1` still counts on it coming later, and so marks planets as a preview.
- **Land cover symbols:** set aside on their own branch.
- **More geology or climate realism, and faster generation.**
- **[`add-imperial-units`](../openspec/changes/add-imperial-units/proposal.md):** feet, miles and Fahrenheit, as a setting apart from the language. It has 10 tasks and can follow `add-languages` at any time; v1 does not wait for it.
- **Phones and touch editing, accounts, sync, and other languages.**
- **More export formats:** GeoTIFF, meshes, vectors, print layouts.
