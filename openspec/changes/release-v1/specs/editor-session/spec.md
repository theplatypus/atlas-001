# Spec Delta

## ADDED Requirements

### Requirement: Planets are marked as a preview

Wherever the world's size is chosen, the Planet size SHALL be marked as a preview. While it is chosen, the control SHALL say that planets stop short of the poles, and that a planet saved now may change in a later version. The mark SHALL not limit what can be done with a planet.

#### Scenario: Choosing a planet

- **WHEN** Planet is chosen on the welcome card or in the World panel
- **THEN** the control marks it as a preview and says what that means, and a planet can be generated, edited and exported as before

#### Scenario: Other sizes

- **WHEN** Region, Continent or Custom is chosen
- **THEN** nothing is marked as a preview

### Requirement: The app says what it is

The editor SHALL offer an About panel, from the welcome card and the World panel, with the app's version, its licence, and the licences of everything it ships that asks for its notice to be kept. The version SHALL be the one the app was released under.

#### Scenario: What version is this

- **WHEN** the About panel is opened in the app published from tag `v1.0.0`
- **THEN** it says version 1.0.0, names the app's licence, and leads to the licences of the libraries and the font it ships
