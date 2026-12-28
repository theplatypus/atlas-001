# parameter-wiki Specification

## Purpose

Defines the parameter wiki: one page per parameter topic explaining the real-world science behind it, with sources, and how the generator models it and what it simplifies, with a section per parameter. Also covers how the wiki is opened from the parameter panel, navigated, and closed.

## Requirements

### Requirement: One page per topic

The wiki SHALL have one page for each parameter topic in each language of the interface, titled with the topic's name in that language. Each page SHALL have, in this order and under names in its language:

- an "In the real world" part that explains the science behind the topic and links to at least one outside source;
- a "How the generator does it" part that names the stages involved and says what they simplify compared with the real process;
- a "Parameters" part with exactly one section for each parameter of the topic.

A page SHALL NOT have a section for a parameter that does not exist or that belongs to another topic. An outside source in another language than the page's SHALL be marked with its language. When a page changes in one language, the checks SHALL fail until the other languages have been reviewed.

#### Scenario: Every topic has its page

- **WHEN** the wiki's pages are listed
- **THEN** there is one per topic, from Land & sea to Quality, and each has its three parts in order

#### Scenario: Every parameter has its section

- **WHEN** the parameters of every topic are compared with the sections of its page
- **THEN** each parameter has exactly one section, in its own topic's page, and no section names anything else

#### Scenario: Sources from outside

- **WHEN** the "In the real world" part of any page is read
- **THEN** it links to at least one source outside the application

#### Scenario: Every topic in every language

- **WHEN** the interface is in French and each topic's page is opened
- **THEN** each is in French, with the same three parts and the same parameter sections as in English

#### Scenario: A page that fell behind

- **WHEN** an English page is edited and the French one is not reviewed
- **THEN** the checks fail and name the page

### Requirement: Parameter facts from the parameter itself

Each parameter section SHALL be headed with the parameter's current label, in the interface's language. Under its heading it SHALL show the facts the parameter itself declares: for a number, its range, unit and default; for a choice, its options and default; for a switch, its default. They SHALL be written in the interface's language. These facts SHALL follow the parameter's declaration, so that changing a label, range or default changes the wiki without editing the page.

#### Scenario: A renamed parameter

- **WHEN** a parameter's label is changed in its declaration and its wiki section is opened
- **THEN** the section is headed with the new label, though its page was not edited

#### Scenario: Range and default

- **WHEN** the axial tilt's section is shown
- **THEN** it shows its range in degrees and its default of 23.4

#### Scenario: Facts in French

- **WHEN** the interface is in French and the axial tilt's section is shown
- **THEN** its heading and facts are in French, with its default written "23,4"

### Requirement: Opening the wiki on a parameter

Every parameter in the parameter panel and in search results SHALL offer to open the wiki. Doing so SHALL show that parameter's topic page, with its section in view and marked as the one asked for. The parameter's one-line summary SHALL stay under its control.

#### Scenario: From a parameter to its section

- **WHEN** the wiki is opened from the glaciation parameter
- **THEN** the Valleys & erosion page is shown with the glaciation section in view

#### Scenario: Parameters that had no help

- **WHEN** the wiki is opened from a parameter that had no long help before
- **THEN** its section is shown, as for any other parameter

### Requirement: Opening the wiki on a topic

An open topic in the parameter panel SHALL offer to open its wiki page at the top.

#### Scenario: About a topic

- **WHEN** the Climate topic is open and its wiki page is asked for
- **THEN** the Climate page is shown from its beginning

### Requirement: Moving through the wiki

While the wiki is open, it SHALL list every topic page and the sections of the current page, and choosing one SHALL show it. A link from one page to a parameter or topic SHALL show that page and section without leaving the wiki. A link to an outside source SHALL open in a new browser tab, leaving the editor as it was.

#### Scenario: Another topic

- **WHEN** the Climate page is shown and Biomes is chosen from the list of topics
- **THEN** the Biomes page is shown from its beginning

#### Scenario: A link to another page

- **WHEN** a link to the base rainfall parameter is followed from the Biomes page
- **THEN** the Climate page is shown with the base rainfall section in view

#### Scenario: An outside source

- **WHEN** an outside source is followed from a page
- **THEN** it opens in a new tab, and the editor, its world and the wiki stay as they were

### Requirement: Closing the wiki

The wiki SHALL cover the editor until it is closed, and SHALL close with its close button, with Escape, or with a click outside it. Closing it SHALL return focus to the control that opened it. Escape pressed in the wiki SHALL NOT also clear the selection on the map.

#### Scenario: Escape closes only the wiki

- **WHEN** a region is selected on the map, the wiki is opened from a parameter, and Escape is pressed
- **THEN** the wiki closes, focus is back on that parameter's wiki button, and the region is still selected

### Requirement: Illustrations

A page MAY include images. Every image a page uses SHALL be available with the application and SHALL carry a text alternative in the page's language. An image that contains words SHALL have them in the page's language.

#### Scenario: Images resolve

- **WHEN** every image used by every page is looked up
- **THEN** each exists and has a text alternative

#### Scenario: Diagrams in French

- **WHEN** the climate page is shown in French
- **THEN** the words in its rain shadow diagram are in French

### Requirement: Loaded on demand

The wiki's pages, images and rendering SHALL NOT be part of what the editor downloads to start. They SHALL be fetched when the wiki is first opened, and the wiki SHALL say it is loading until the page is ready.

#### Scenario: Not fetched at start

- **WHEN** the editor is loaded and the wiki is never opened
- **THEN** no wiki page is fetched

### Requirement: Pages without a translation

A page that does not exist in the interface's language SHALL be shown in English, with a note in the interface's language that says so. The wiki's own buttons, lists and messages SHALL be in the interface's language whichever page is shown.

#### Scenario: A page not translated yet

- **WHEN** the interface is in French and a page that exists only in English is opened
- **THEN** the page is shown in English under a note in French, and the list of topics is in French
