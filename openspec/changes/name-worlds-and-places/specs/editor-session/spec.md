# Spec Delta

## ADDED Requirements

### Requirement: The world has a name

The World panel SHALL show the world's name and let it be changed, to 1 to 60 characters. A new world SHALL be called "World" and its seed. Changing the name SHALL change neither the seed nor any generated output.

#### Scenario: Renaming the world

- **WHEN** a world is renamed, exported, and the file imported after a reload
- **THEN** the World panel shows the new name, and every artifact has the hash it had

## MODIFIED Requirements

### Requirement: Export and import

Export SHALL download the whole world, edit log included, as a binary file named after the world, `<world name>.world`, its name in lower case with hyphens for anything but letters and digits, or its id when that leaves nothing. "Export recipe" SHALL download the world's recipe as `<world name>.recipe.world`. Import SHALL load a `.world` file, a `.recipe.world` file or a `.world.json` file exported by an earlier build, recognising which it is from the file's first bytes rather than its name. A recipe SHALL be regenerated once it is loaded, and any stage whose output differs from the saved recipe SHALL be named in the status line. A failed import SHALL report the failure without losing the current world. A world SHALL only be exported between runs, never half made.

#### Scenario: Reloading an exported world

- **WHEN** a world is exported, the editor reloaded and the file imported
- **THEN** the same regions, geometries and edits are back

#### Scenario: Reloading an older JSON export

- **WHEN** a `.world.json` file exported by the previous build is imported
- **THEN** the same regions, geometries and edits are back

#### Scenario: Reloading a recipe

- **WHEN** a world with a moved control point is exported as a recipe, the editor reloaded in the same browser and the recipe imported
- **THEN** the world is regenerated with the control point where it was moved, the same regions as before, and no stage reported as different

#### Scenario: A file that is not a world

- **WHEN** a truncated `.world` file or a text file that is neither a world nor JSON is imported
- **THEN** the status line reports that the import failed and the world on the map is unchanged

#### Scenario: File names

- **WHEN** a world named "The Shattered Coast" is exported whole and as a recipe
- **THEN** the files are named `the-shattered-coast.world` and `the-shattered-coast.recipe.world`
