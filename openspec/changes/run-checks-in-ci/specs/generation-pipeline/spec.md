# Spec Delta

## MODIFIED Requirements

### Requirement: Generation time budget

A benchmark SHALL generate each size preset from fixed seeds, without a browser, and report the duration of every stage and of the whole pipeline, as the median of three runs. On the reference development machine, an Apple M3 Pro, with the per-cell kernels split across threads as in the browser, the whole pipeline SHALL take at most 1.5 s for a region, 2.2 s for a continent and 6.5 s for a planet. The relief skeleton, height, flow and rivers stages together SHALL take at most 3.2 s for a planet. A command of its own SHALL check these budgets, scaled by a factor that the run may set for slower machines, and SHALL fail when one is exceeded. The unit test run SHALL NOT depend on how fast the machine is.

#### Scenario: Budgets hold on the reference machine

- **WHEN** the benchmark runs on the reference machine
- **THEN** each preset's whole pipeline and the planet's relief and river stages are within their budgets

#### Scenario: The benchmark reports per stage

- **WHEN** the benchmark runs
- **THEN** it prints every stage's median duration for each preset, and the totals

#### Scenario: A stage gets slower

- **WHEN** a change makes a region take 2 s on the reference machine and the budget command runs
- **THEN** the command fails and names the region's budget

#### Scenario: Unit tests on a slower machine

- **WHEN** the unit tests run on a machine half as fast as the reference machine
- **THEN** no test fails because a world took longer to generate than its budget
