# Spec Delta

## ADDED Requirements

### Requirement: The published app stands on its own

The published app SHALL generate the same worlds as in development, whether or not its host lets generation threads share memory. It SHALL load everything it needs from the address it is served from, and nothing from elsewhere.

#### Scenario: The same world without shared memory

- **WHEN** a seed is generated in the published app, on a host that does not isolate the page from other origins
- **THEN** the world is the one the same seed and parameters give in development

#### Scenario: Nothing from elsewhere

- **WHEN** a world is generated, explored on every map, edited and exported in the published app
- **THEN** every request the page makes is to its own address
