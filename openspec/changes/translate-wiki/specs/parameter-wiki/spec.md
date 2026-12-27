# Spec Delta

## MODIFIED Requirements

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

### Requirement: Illustrations

A page MAY include images. Every image a page uses SHALL be available with the application and SHALL carry a text alternative in the page's language. An image that contains words SHALL have them in the page's language.

#### Scenario: Images resolve

- **WHEN** every image used by every page is looked up
- **THEN** each exists and has a text alternative

#### Scenario: Diagrams in French

- **WHEN** the climate page is shown in French
- **THEN** the words in its rain shadow diagram are in French
