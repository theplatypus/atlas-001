# Spec Delta

## ADDED Requirements

### Requirement: The published app generates at full speed

The app SHALL be published so that its generation threads share one copy of a world's fields, as they do in development. It SHALL load everything it needs from the address it is served from, and nothing from elsewhere.

#### Scenario: Threads share memory

- **WHEN** the published app is opened
- **THEN** the page is isolated from other origins, and the threads share a world's fields rather than copying them

#### Scenario: Nothing from elsewhere

- **WHEN** a world is generated, explored on every map, edited and exported in the published app
- **THEN** every request the page makes is to its own address
