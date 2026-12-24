# Measurements for `planet-grid-interface`

The change moves every stage onto a grid interface without changing what is
generated. These files are the proof, taken on v0.20.0 (`before`) and with the
change (`after`).

- `hashes-before.json`, `hashes-saved-before.json`: `npm run hashes -- --contents`,
  the second with `--saved`. The change gives the same hashes for all three
  presets and seeds, inline, with `--threads` and with `--saved`.
- `bench-before.txt`, `bench-after.txt`: `npm run bench`, three runs each;
  `bench-*-threads.txt` with `--threads`.

The `before` and `after` runs were taken at different times on a busy machine, and one
threaded `before` run was slowed by other work. A fairer comparison generates
`bench-1` with both versions in turn and keeps each one's fastest run:

| Fastest whole run, ms | before | after | change |
| --------------------- | -----: | ----: | -----: |
| region, inline        |   1092 |  1064 |  -2.6% |
| continent, inline     |   2133 |  2042 |  -4.2% |
| planet, inline        |   9370 |  8864 |  -5.4% |
| region, 9 threads     |    943 |   911 |  -3.3% |
| continent, 9 threads  |   1789 |  1721 |  -3.8% |
| planet, 9 threads     |   6462 |  5630 | -12.9% |

One stage at a time, rerun on a finished planet, again in turn:

| Fastest run, ms   | before | after |               change |
| ----------------- | -----: | ----: | -------------------: |
| height, inline    |   2164 |  2020 |                -6.6% |
| height, 9 threads |    948 |   816 |               -13.9% |
| flow              |    507 |   295 |               -41.8% |
| water             |    313 |   195 |               -37.8% |
| skeleton          |    948 |   947 |                -0.1% |
| land mask         |   1434 |  1460 |                +1.8% |
| tectonics         |    352 |   382 | +8.7% (median +3.8%) |
| intraplate        |    159 |   168 | +5.5% (median -1.8%) |
| rivers            |    717 |   768 | +7.1% (median +2.5%) |

The last four may be a few percent slower, which is about the noise of this
measurement; no preset is slower as a whole.
