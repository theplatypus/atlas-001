# Changelog

Every release of atlas-001, latest first. Written by git-cliff from the commit messages: do not edit by hand.

## [0.30.1] - 2027-01-02

### Fixed

- **editor:** pick the grid in steps, in the World panel only ([8566359](https://github.com/theplatypus/atlas-001/commit/85663597d8cda38625f5059cbcb8a17e27fb1a1a))

## [0.30.0] - 2027-01-02

### Added

- **editor:** set a world's grid beside its seed, to suit the device ([4722552](https://github.com/theplatypus/atlas-001/commit/4722552632214d4df4d5b74774d5004eee59dd64))

## [0.29.0] - 2027-01-01

### Added

- **editor:** show how far generation is ([757dd10](https://github.com/theplatypus/atlas-001/commit/757dd10ff8ff8d1b41051a7e905a1dec37d86103))

### Fixed

- **world:** keep planets within a phone's memory ([fb191cb](https://github.com/theplatypus/atlas-001/commit/fb191cb090a1ba133ece5665fc073847d2cf74ab))

## [0.28.0] - 2026-12-29

### Added

- **editor:** undo and redo every edit ([4ffe6ff](https://github.com/theplatypus/atlas-001/commit/4ffe6ffa4228dd0082ea58f966c464ddae033dd5))

## [0.27.0] - 2026-12-29

### Added

- **editor:** export the map as an image and the world as a heightmap ([e6b957d](https://github.com/theplatypus/atlas-001/commit/e6b957d8dc3a28e10f21cc9e442b20ac346e9406))

## [0.26.1] - 2026-12-29

### Fixed

- **map:** keep illuminated contours from crashing a planet ([0f0a08e](https://github.com/theplatypus/atlas-001/commit/0f0a08e8ed5530e9689a611ffe7f153d16cf6580))
- **map:** keep a planet from filling the browser's memory ([e4fc9f4](https://github.com/theplatypus/atlas-001/commit/e4fc9f43f8414b8301e06fefee73922382ab4d36))

## [0.26.0] - 2026-12-29

### Added

- **editor:** save worlds in the browser and keep the last ten ([1280edd](https://github.com/theplatypus/atlas-001/commit/1280edd71a20c45f345b36d2f494796d75db39a5))

## [0.25.0] - 2026-12-29

### Added

- **editor:** offer the interface in French ([35de0f1](https://github.com/theplatypus/atlas-001/commit/35de0f131b5eb7f77d0507a3fe99a7cacc1b147f))

### Documentation

- **wiki:** translate the parameter wiki into French ([815f041](https://github.com/theplatypus/atlas-001/commit/815f041793813ce8ccee1f36fda22da3092b6c40))

## [0.24.0] - 2026-12-28

### Added

- **world:** put planets on a sphere that reaches both poles ([6ca8ee1](https://github.com/theplatypus/atlas-001/commit/6ca8ee1bad85cdddf6d2a7fe2ef20907594fc776))

## [0.23.0] - 2026-12-28

### Added

- **hydrology:** make every lake one body of water ([e123511](https://github.com/theplatypus/atlas-001/commit/e1235115198099e61e67d80fe53dfef1ae3ff416))

## [0.22.0] - 2026-12-27

### Fixed

- **release:** name builds by their commit, not by the time ([5af12f6](https://github.com/theplatypus/atlas-001/commit/5af12f6a7ce54f052d8d7a6837b8b96217b90912))

### Project

- **release:** leave the end-to-end tests to local runs ([8549ff5](https://github.com/theplatypus/atlas-001/commit/8549ff54d82decc2b32daf75e346d91b22f8c059))
- **release:** give the 3D tests parts of their own ([ee45c03](https://github.com/theplatypus/atlas-001/commit/ee45c03d658aae85534f5f0d59d0955b93926322))
- **release:** allow for how GitHub's machines round and draw ([b2131a3](https://github.com/theplatypus/atlas-001/commit/b2131a3b2391764245795b15fc422f29cb46712d))
- **release:** make the checks pass on GitHub's machines ([954b06f](https://github.com/theplatypus/atlas-001/commit/954b06fe2459be3dbe94a401e325b8668df6dc5b))
- **release:** test every push and publish main to GitHub Pages ([5bc23ac](https://github.com/theplatypus/atlas-001/commit/5bc23ac79300ad2b941c8a131da6929f01bc8b25))
- **editor:** fix the end-to-end tests that failed under load ([09502e3](https://github.com/theplatypus/atlas-001/commit/09502e3083b337584612c68fa8c3b78f7141cced))
- **pipeline:** keep the unit tests independent of speed ([6b4fc64](https://github.com/theplatypus/atlas-001/commit/6b4fc6467fd76a94b72e9e6b1c21a2c5f5618faa))
- **openspec:** leave generated files to their own formatting ([3f593df](https://github.com/theplatypus/atlas-001/commit/3f593df1c7ebc152d05380d8b7349d88a1dff479))
- **release:** write the changelog with git-cliff ([d8e5830](https://github.com/theplatypus/atlas-001/commit/d8e5830b4831946ea74d8a07681fa5af3b876e17))
- **editor:** reformat the lines the project's new name shortened ([027667e](https://github.com/theplatypus/atlas-001/commit/027667ed88a7ab6c3ce30e7684dc9ef3d93c5e65))
- **editor:** keep screenshots in the test output folder ([92117f5](https://github.com/theplatypus/atlas-001/commit/92117f524536f8f28e4ad8f30c083fc0074f7de0))

## [0.21.0] - 2026-12-25

### Added

- **world:** add a grid interface for fields ([b90a15d](https://github.com/theplatypus/atlas-001/commit/b90a15dae85f815465b316a0c7d6ed5f59b723da))
- **editor:** open planets on the globe, behind a globe placeholder ([e142263](https://github.com/theplatypus/atlas-001/commit/e142263a2fa506781ab98832823a3cdc2613f660))

### Faster

- **tectonics:** speed up the boundary and skeleton density loops ([9298f8f](https://github.com/theplatypus/atlas-001/commit/9298f8f235b2f496cae24b80724d7fd220b4d3e4))

### Changed inside

- **zoom-detail:** move close zoom and the views onto the grid ([a7c05cf](https://github.com/theplatypus/atlas-001/commit/a7c05cfe7f5fc2b0788f84881c8ab4ab1bee56f1))
- **world:** move the skeleton and shapes onto the grid ([51bbb1b](https://github.com/theplatypus/atlas-001/commit/51bbb1b3456f2a3fd164945de72683dc0f1a89dc))
- **world:** move the kernels and most stages onto the grid ([fd83013](https://github.com/theplatypus/atlas-001/commit/fd830135564e09cdfa800895895162bc6787875f))
- **world:** read fields through their grid ([35282b0](https://github.com/theplatypus/atlas-001/commit/35282b0d0c9f6d8dd01a690c60196f248721c0e6))

## [0.20.0] - 2026-12-24

### Added

- **regions:** build a planet's regions on the sphere ([7ef7b1c](https://github.com/theplatypus/atlas-001/commit/7ef7b1c0a2eb32ba1ea8d810b970074926975138))

### Fixed

- **rivers:** stop rivers zigzagging near the poles ([77d3fe9](https://github.com/theplatypus/atlas-001/commit/77d3fe9990be34188aaf69e10512daad69d195e0))
- **terrain:** keep headlands off the edge of bounded worlds ([3533765](https://github.com/theplatypus/atlas-001/commit/353376505d773244a2d15652a5c9c806215e4d5a))
- **terrain:** keep islands off the edge of bounded worlds ([9e2d236](https://github.com/theplatypus/atlas-001/commit/9e2d236f84e5ca36672109a0b71556c5c3db5487))

## [0.19.0] - 2026-12-23

### Added

- **zoom-detail:** keep sediment flat at close zoom, cut by water ([dd128e9](https://github.com/theplatypus/atlas-001/commit/dd128e978610ea8d5293bc2c3aedbbab03d52518))
- **zoom-detail:** detail water at close zoom, light 3D from the screen ([945fd58](https://github.com/theplatypus/atlas-001/commit/945fd584dd4249c619af07b4bfb9ec39a1815f67))
- **world:** shape climate, relief and rivers by physical processes ([f4ab65b](https://github.com/theplatypus/atlas-001/commit/f4ab65b22725934318962baa6a82ca9298d9421a))

### Fixed

- **rivers:** keep rivers from doubling back at a valley's mouth ([cb72809](https://github.com/theplatypus/atlas-001/commit/cb7280933fdecc1233ed724296631ae58bf9df69))
- **rivers:** join side rivers where their valleys come in ([934b3ed](https://github.com/theplatypus/atlas-001/commit/934b3edfb25fd47d7b93ad2598ccb28fc4282130))

## [0.18.0] - 2026-12-23

### Added

- **rivers:** join rivers where their lines first meet ([cc549b6](https://github.com/theplatypus/atlas-001/commit/cc549b64cfada7612ac3b281a704ef954e7d5f18))

### Fixed

- **terrain-3d:** keep the zoom asked for as the relief eases ([857a1d3](https://github.com/theplatypus/atlas-001/commit/857a1d3c9b661cbf4e43be5a0f25d3985510862f))

## [0.17.0] - 2026-12-22

### Added

- **world:** save worlds as binary files and recipes ([2a93b5a](https://github.com/theplatypus/atlas-001/commit/2a93b5a8e21ec699f0db86e391cfa5db6347d854))

## [0.16.0] - 2026-12-21

### Added

- **editor:** explain every parameter in a wiki, one page per topic ([7568bf1](https://github.com/theplatypus/atlas-001/commit/7568bf1b92573a8ee75b5e2e2d89484f24740da4))

### Fixed

- **hydrology:** drain filled hollows at any fill epsilon ([738b093](https://github.com/theplatypus/atlas-001/commit/738b093ece67c6ad143d14ed17d486878d468e97))

## [0.15.0] - 2026-12-21

### Added

- **editor:** group stage parameters by topic, with sliders and search ([e4a48bd](https://github.com/theplatypus/atlas-001/commit/e4a48bd43ab8c37b1a1011e51df1b5c875fd2b06))

## [0.14.0] - 2026-12-21

### Added

- **terrain:** read land from the elevation on a single grid ([b9dfb06](https://github.com/theplatypus/atlas-001/commit/b9dfb068f9da9dce8f53547e7080c5ff6122fb21))

## [0.13.0] - 2026-12-21

### Added

- **regions:** cut continental islands off across straits ([d5ec37a](https://github.com/theplatypus/atlas-001/commit/d5ec37a1307b7858327cffda03a7ace48507f2cc))

## [0.12.0] - 2026-12-21

### Added

- **editor:** show an island's origin in the place details ([70927a1](https://github.com/theplatypus/atlas-001/commit/70927a19babeb6fa742e6a3e5015c9f868e6b068))
- **terrain:** raise island arcs and drowned coastal islands ([3f56753](https://github.com/theplatypus/atlas-001/commit/3f56753c6cbe54be969b075017b237443a80cd30))

## [0.11.0] - 2026-12-21

### Added

- **terrain:** tune the relief skeleton to real mountain ranges ([529a17d](https://github.com/theplatypus/atlas-001/commit/529a17d66ec8ee9c752b46fdfc34fed55484373e))
- **zoom-detail:** add finer tributaries by level down to 0.4 km ([7d36676](https://github.com/theplatypus/atlas-001/commit/7d36676b77635e93fa21c1feb291e0926c009b1b))
- **terrain:** measure the relief skeleton against real ranges ([79a5283](https://github.com/theplatypus/atlas-001/commit/79a52833a1e8267fdca1277e902c13d9d5fff64f))

### Changed inside

- **zoom-detail:** grow finer tributaries to any depth ([6845e1b](https://github.com/theplatypus/atlas-001/commit/6845e1b1e091f338642d7724752b1fba0f40d269))

### Documentation

- **world:** describe the branch, worktree and tag workflow ([8126208](https://github.com/theplatypus/atlas-001/commit/8126208c5e3316d695ed5f9dddd52c6f2d361a0c))
- **terrain:** record the relief skeleton's calibration results ([85d7efd](https://github.com/theplatypus/atlas-001/commit/85d7efd900abf7e0cbcda8b82c1c1ab696172f05))
- **world:** describe the relief skeleton in the readme ([038f67d](https://github.com/theplatypus/atlas-001/commit/038f67de846ebadc67eddb59501f24531cdee977))

### Project

- **openspec:** format the proposed changes with prettier ([4b20100](https://github.com/theplatypus/atlas-001/commit/4b20100928e3dd677e1433fac5389d52483cef13))

## [0.10.0] - 2026-12-15

Relief skeleton: mountains, valleys and rivers from the plates' uplift.

### Added

- **editor:** inspect skeleton valleys and ridges, and remove valleys ([69a6f32](https://github.com/theplatypus/atlas-001/commit/69a6f3286f82a32d013b9eff1cd46dc74ddd1c63))
- **editor:** drag relief skeleton anchors on the map ([1eafee5](https://github.com/theplatypus/atlas-001/commit/1eafee5a4488443aac859306c93c285694a6b444))
- **world:** move skeleton anchors and remove valleys as edits ([a0e4a12](https://github.com/theplatypus/atlas-001/commit/a0e4a12e2be73dfda8bbf0aecbe3ce24bcce7c16))
- **zoom-detail:** wear close-zoom mountains with finishing erosion ([eb8e0da](https://github.com/theplatypus/atlas-001/commit/eb8e0da5a25ee98fe340f9de16b9f3e6e78984de))
- **zoom-detail:** grow finer tributaries in close zoom ([12e6ad3](https://github.com/theplatypus/atlas-001/commit/12e6ad3a875dfe2610d7d7a1f9be23e399e5db26))
- **zoom-detail:** draw mountains from the relief skeleton in close zoom ([be45151](https://github.com/theplatypus/atlas-001/commit/be45151ca1187fd1e2fcfc971bb00089f0b7fbfd))
- **rivers:** draw mountain rivers along their valley's channel ([a6b06eb](https://github.com/theplatypus/atlas-001/commit/a6b06ebaaef9c329e98e66fdb86f5ec5a6c6bf3d))
- **terrain:** calibrate the skeleton's relief against the mountain lab ([424c7e3](https://github.com/theplatypus/atlas-001/commit/424c7e3b95eb8b6b9d156ef07591b0ac0dee259b))
- **hydrology:** route mountain water down the skeleton's valleys ([d19ebb7](https://github.com/theplatypus/atlas-001/commit/d19ebb779718fc72bfaaa370ba8cb86c3cce36c4))
- **terrain:** store the skeleton's mountains in the height field ([c6e49bf](https://github.com/theplatypus/atlas-001/commit/c6e49bfe3a10b5bb96659be8ef87e316fff74e6b))
- **terrain:** evaluate mountain elevation from the skeleton ([7348ce9](https://github.com/theplatypus/atlas-001/commit/7348ce99865dcab0c3c6dedc1396f9698abc72c1))
- **pipeline:** run the relief skeleton as a pipeline stage ([7572eca](https://github.com/theplatypus/atlas-001/commit/7572eca0c51b3eff5d576a8b354c404c1cb033b4))
- **terrain:** generate a relief skeleton from the plates' uplift ([acf0e51](https://github.com/theplatypus/atlas-001/commit/acf0e51b804673607d53b1bba7dd1e36e8db1295))
- **terrain:** port the mountain lab and show it at /lab ([55c8a4b](https://github.com/theplatypus/atlas-001/commit/55c8a4b2ed226de72e32ab7ca8a1d2e4eef4c168))

### Fixed

- **map:** let close-zoom contour labels bend up to 45 degrees ([0b782c9](https://github.com/theplatypus/atlas-001/commit/0b782c9be63b1ba21d500ff181edb2ce6eaed55e))
- **rivers:** keep valley rivers in their valleys down to their junction ([5c49950](https://github.com/theplatypus/atlas-001/commit/5c499506a2cae5a6358095490794659631017f68))

### Faster

- **pipeline:** speed up the planet without changing its output ([43dafa9](https://github.com/theplatypus/atlas-001/commit/43dafa98ba2f85baccebb9c88c13e68b6c8fdacf))
- **terrain-3d:** build tiles on four workers and raise their budget ([b970090](https://github.com/theplatypus/atlas-001/commit/b970090f0d31b9b1cc57273283f97fe352cde693))
- **zoom-detail:** skip valleys that cannot lower a place ([c2d51f0](https://github.com/theplatypus/atlas-001/commit/c2d51f060e3e360525483624f4ddaabc8842018e))
- **world:** speed up the chamfer distance transform ([62d1c60](https://github.com/theplatypus/atlas-001/commit/62d1c6004530e9d21b60ee6965548f11028dbe98))

### Changed inside

- **terrain:** retire the grid erosion and glaciation kernels ([abe1883](https://github.com/theplatypus/atlas-001/commit/abe18835cacf035b5d6f3574bb29e25a050d0445))
- **terrain:** move the land terrain into its own module ([857efc2](https://github.com/theplatypus/atlas-001/commit/857efc24620b099906911d1005b1dfde195bd9ab))

### Documentation

- **pipeline:** profile the planet and record where its time goes ([1cc8a18](https://github.com/theplatypus/atlas-001/commit/1cc8a18f501f98412afd67158f832765b0125489))
- **terrain:** record relief screenshots after the skeleton ([2538c96](https://github.com/theplatypus/atlas-001/commit/2538c966e2c0d6b1354ca901336678954958a502))
- **terrain:** record relief screenshots before the skeleton ([2a48ded](https://github.com/theplatypus/atlas-001/commit/2a48ded52afce517c796c1a5150c148dc318d397))

### Project

- **world:** cover every relief-skeleton spec scenario ([3d13519](https://github.com/theplatypus/atlas-001/commit/3d13519d283cf567e6111beb92a24e128643fe62))
- **terrain-3d:** click steady ground on summits and scale by level ([f45201d](https://github.com/theplatypus/atlas-001/commit/f45201dace887f61c822a5fd37d08fc1d83c6025))
- add a generation benchmark and time budget tests ([21ebf28](https://github.com/theplatypus/atlas-001/commit/21ebf284b68c0b54d4335cc473ed7cd4fe941f1d))
- init openspec ([f0eaa08](https://github.com/theplatypus/atlas-001/commit/f0eaa08c5f9bd8546fca468a6408aa853ee1a9ba))

## [0.9.0] - 2026-12-07

Auto 3D exaggeration, intra-plate relief, editable hotspots and volcanic islands.

### Added

- **terrain:** make hotspots editable and raise volcanic islands ([8676def](https://github.com/theplatypus/atlas-001/commit/8676def3b6d5c34a3bb553b9b463dd6c87d23ff7))
- **terrain:** raise hotspot volcanoes and worn old ranges inside plates ([d0a061c](https://github.com/theplatypus/atlas-001/commit/d0a061c5c21790c2cd71e84e0fb7b2f4cbd63d1c))
- **terrain-3d:** stretch 3D relief by the zoom once the camera rests ([0c2db4e](https://github.com/theplatypus/atlas-001/commit/0c2db4ee5d442f2aa275a7d9002d310038ae4474))

### Documentation

- **claude:** record the git conventions in CLAUDE.md ([a7f9eb8](https://github.com/theplatypus/atlas-001/commit/a7f9eb80d2e160fc2d9895ce98ad0db61e9c406b))

## [0.8.0] - 2026-11-22

Stored, glacial and noise-calmed erosion.

### Added

- **zoom-detail:** calm the detail relief in stored valleys ([c8b7e6a](https://github.com/theplatypus/atlas-001/commit/c8b7e6a01f9d72c5f3376254ad8caaadcfa453bd))
- **terrain:** let glaciers deepen valleys and dig basins ([04d35d6](https://github.com/theplatypus/atlas-001/commit/04d35d62008471f562fd8f37e4be2d502a6a096d))
- **terrain:** erode the stored elevation by the water that drains it ([13119ee](https://github.com/theplatypus/atlas-001/commit/13119ee815ff861a82aa79f364fa1afa4ccda8e7))

## [0.7.0] - 2026-11-20

Close-zoom detail, 3D relief view, mountain relief, contour labels.

### Added

- **map:** label index contours with their height ([ed6e809](https://github.com/theplatypus/atlas-001/commit/ed6e809dcb1112291adf695546f1e5fac75f758f))
- **terrain:** mountain relief, snow and rock by climate ([c92adb4](https://github.com/theplatypus/atlas-001/commit/c92adb4de3f2b8a37f497176f849d417b6e5404c))
- **terrain-3d:** 3D relief view ([cb7e40a](https://github.com/theplatypus/atlas-001/commit/cb7e40a0045d25529789dfea722a8392ade4a126))
- **map:** close-zoom detail and a better relief map ([5114503](https://github.com/theplatypus/atlas-001/commit/5114503fac4acb76b8715cd68092ef5143432685))

### Fixed

- **pipeline:** hash what each artifact is actually made of in provenance ([9027ae8](https://github.com/theplatypus/atlas-001/commit/9027ae8bf0ddbee003cabc1d75b42cf6dd6ba17f))

## [0.6.0] - 2026-11-17

Vector map, regions, tectonic plates, lakes, baseline OpenSpec specs, custom world size.

### Added

- **editor:** custom world size alongside the presets ([904e437](https://github.com/theplatypus/atlas-001/commit/904e4377e7d44f61b72350dd442fbf25c3bd3823))
- **editor:** welcome visitors with a world from a random seed ([60ff685](https://github.com/theplatypus/atlas-001/commit/60ff685823e86ab9177bc5a65c028e50d9cbf4f8))
- **editor:** add a ruler beside the zoom buttons ([79351fb](https://github.com/theplatypus/atlas-001/commit/79351fb8279506df961e6594129f61336035064a))
- **regions:** close bounded worlds with a ring of sea regions ([5a4ec3d](https://github.com/theplatypus/atlas-001/commit/5a4ec3d35d8a3c411117fff0bdf0cfd9f4225f3d))
- **map:** make contours a view, closing a stage restores the last one ([2acbec6](https://github.com/theplatypus/atlas-001/commit/2acbec61ee86a8cf1420d597f0e63c5f51924cd8))
- **terrain:** mountains only from tectonics, views follow the stage ([8fe58c9](https://github.com/theplatypus/atlas-001/commit/8fe58c98f53018b624b570b350406aa6185761ca))
- **terrain:** micro-relief for plains, contours in the default view ([55941ce](https://github.com/theplatypus/atlas-001/commit/55941cefbab49c92dd56df8c70b0d276f77cfb67))
- **hydrology:** lakes, deltas and rivers that dry up ([56af110](https://github.com/theplatypus/atlas-001/commit/56af110f6a80ba64abb01457f381954188d55947))
- **editor:** move the view into a layers menu on the map ([4f6067a](https://github.com/theplatypus/atlas-001/commit/4f6067a168b6a111812f45644ee041778e68e812))
- **regions:** make regions the unit of the map ([f04033a](https://github.com/theplatypus/atlas-001/commit/f04033a6d698b9ac61a3b39058891b60a3d3d9e0))
- **tectonics:** add editable tectonic plates, region cells in Mercator ([b2e6a94](https://github.com/theplatypus/atlas-001/commit/b2e6a94a574d07374e056a53abef6ecbe353bbb5))
- **regions:** let the regions decide the land ([03cbef7](https://github.com/theplatypus/atlas-001/commit/03cbef7e7f84ae751ba967c7678aad9110cc3870))
- **rivers:** meandering rivers and draggable river nodes ([6736734](https://github.com/theplatypus/atlas-001/commit/6736734189f480dfac12f2d503ee352fd6bddf21))
- **map:** draw relief, biomes and regions as vector shapes ([6ea2729](https://github.com/theplatypus/atlas-001/commit/6ea2729c79a6f10826dafdd20f785e3e73f1ee00))
- **map:** trace the coastline and contour lines as vectors ([da0c6c8](https://github.com/theplatypus/atlas-001/commit/da0c6c89ae73bf4c2269abaf4fbe90af4b8899c2))

### Fixed

- **rivers:** fix the zigzag streams on flat plains ([ba4d7f5](https://github.com/theplatypus/atlas-001/commit/ba4d7f55637f82c40b181e6f13fb3ea92237424b))

### Changed inside

- **pipeline:** pay down the parameter-guard and provenance debt ([86142c0](https://github.com/theplatypus/atlas-001/commit/86142c00cb8289b921de1a3d6abca210887f36e3))

## [0.5.0] - 2026-10-07

Climate: axial tilt, seasons, calibrated rainfall and temperatures.

### Added

- **climate:** give the world seasons ([cb03ec4](https://github.com/theplatypus/atlas-001/commit/cb03ec4f6058ed6b491a7384e1909b9f74ad1edd))
- **editor:** wire the climate parameters to the panel ([ee8ec7e](https://github.com/theplatypus/atlas-001/commit/ee8ec7e50110a053c5e3bf4f65bef72d881cc1f4))
- **climate:** drive the temperature gradient from axial tilt ([f0b84ba](https://github.com/theplatypus/atlas-001/commit/f0b84ba69d3b59669892db17157b039af4c1fa9d))

### Fixed

- **climate:** fix the high-latitude and polar seasons and the streaks ([eb24b9c](https://github.com/theplatypus/atlas-001/commit/eb24b9cb2208704c95f4cca5e79186e048e544a8))
- **climate:** calibrate the rainfall against observations ([4de62f2](https://github.com/theplatypus/atlas-001/commit/4de62f26993360b2e468a969b252c6e21fb2ada4))

## [0.4.0] - 2026-09-27

Milestone D, ecological world on a sphere.

### Added

- **world:** milestone D, ecological world ([c13ed54](https://github.com/theplatypus/atlas-001/commit/c13ed54034727a03724f40de41e3eefa0d5d1015))
- **world:** wrap worlds onto a sphere, planets without a seam ([5e0028b](https://github.com/theplatypus/atlas-001/commit/5e0028babc64092cbb0ad946f5c5e07a83265329))

### Fixed

- **world:** keep detail density constant as the world grows ([bf3c614](https://github.com/theplatypus/atlas-001/commit/bf3c614b45dfed17125acba05b50c7997b05d107))
- **editor:** stop the side panels from squeezing the map off screen ([086acc5](https://github.com/theplatypus/atlas-001/commit/086acc5550bb68ff1f8fb1d74b1b68bdae98e345))

### Project

- **openspec:** initialise OpenSpec (opsx) ([d95e94c](https://github.com/theplatypus/atlas-001/commit/d95e94c9080b1dcaa038b3b08ce7e0a18d062816))

## [0.3.0] - 2026-09-04

Milestone C, hydrological world.

### Added

- **hydrology:** milestone C, hydrological world ([a7b0496](https://github.com/theplatypus/atlas-001/commit/a7b0496570e0478174095b849e3db32ef9088c39))
- **terrain:** give terrain distinct provinces instead of a coastal dome ([6ecf69e](https://github.com/theplatypus/atlas-001/commit/6ecf69e71e8c3841d6834b47582245800fddfe9a))

## [0.2.0] - 2026-09-03

Milestone B, procedural physical world.

### Added

- **world:** milestone B, procedural physical world ([1e13cf8](https://github.com/theplatypus/atlas-001/commit/1e13cf8beb448b4ec5369a667ece684505459db6))

## [0.1.0] - 2026-09-02

Milestone A, interactive graph geography.

### Added

- **world:** milestone A, interactive graph geography ([e97256f](https://github.com/theplatypus/atlas-001/commit/e97256f9ea49dd893313250e4b2aa7ec93c0e4fb))

[0.30.1]: https://github.com/theplatypus/atlas-001/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/theplatypus/atlas-001/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/theplatypus/atlas-001/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/theplatypus/atlas-001/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/theplatypus/atlas-001/compare/v0.26.1...v0.27.0
[0.26.1]: https://github.com/theplatypus/atlas-001/compare/v0.26.0...v0.26.1
[0.26.0]: https://github.com/theplatypus/atlas-001/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/theplatypus/atlas-001/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/theplatypus/atlas-001/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/theplatypus/atlas-001/compare/v0.22.0...v0.23.0
[0.22.0]: https://github.com/theplatypus/atlas-001/compare/v0.21.0...v0.22.0
[0.21.0]: https://github.com/theplatypus/atlas-001/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/theplatypus/atlas-001/compare/v0.19.0...v0.20.0
[0.19.0]: https://github.com/theplatypus/atlas-001/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/theplatypus/atlas-001/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/theplatypus/atlas-001/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/theplatypus/atlas-001/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/theplatypus/atlas-001/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/theplatypus/atlas-001/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/theplatypus/atlas-001/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/theplatypus/atlas-001/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/theplatypus/atlas-001/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/theplatypus/atlas-001/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/theplatypus/atlas-001/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/theplatypus/atlas-001/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/theplatypus/atlas-001/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/theplatypus/atlas-001/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/theplatypus/atlas-001/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/theplatypus/atlas-001/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/theplatypus/atlas-001/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/theplatypus/atlas-001/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/theplatypus/atlas-001/releases/tag/v0.1.0

