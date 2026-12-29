# Glossary: English and French

The terms used more than once in the interface, and to be used in the wiki. One
English term has one French term; where English uses one word for two things,
both are listed. The French texts are in `src/lib/i18n/fr.ts` and
`src/lib/i18n/frWorld.ts`.

**Status:** in use since 2026-12-28, when the owner read the interface in French.

## The world and the application

| English           | French              | Note                                            |
| ----------------- | ------------------- | ----------------------------------------------- |
| world             | monde               |                                                 |
| seed              | graine              | the text a world is generated from              |
| stage             | étape               | of the generation                               |
| stale             | à refaire           | a stage whose inputs changed                    |
| valid             | à jour              |                                                 |
| overridden        | modifié             | changed by hand                                 |
| generate, run     | générer, exécuter   |                                                 |
| regenerate        | régénérer           |                                                 |
| parameter         | paramètre           |                                                 |
| default           | valeur par défaut   |                                                 |
| topic             | thème               | of the parameters and the wiki                  |
| heightmap         | carte des hauteurs  | the exported image of the elevation             |
| recipe            | recette             | a file with the seed, parameters and edits      |
| edit              | modification        |                                                 |
| handle            | poignée             | what is dragged on the map                      |
| layer             | couche              | of the map                                      |
| graph, node, edge | graphe, nœud, arête |                                                 |
| vertex            | sommet              | of a drawn line; a mountain's is a "sommet" too |

## Regions and land

| English             | French              | Note                                                               |
| ------------------- | ------------------- | ------------------------------------------------------------------ |
| control point       | point de contrôle   |                                                                    |
| region              | région              | a Voronoi cell                                                     |
| border, boundary    | limite              | of regions, plates and biomes; not "frontière", which is political |
| edge (of the world) | bord                |                                                                    |
| land mask           | masque des terres   |                                                                    |
| landmass            | terre émergée       |                                                                    |
| coastline           | trait de côte       | "côte" in running text                                             |
| shelf               | plateau continental |                                                                    |
| strait              | détroit             |                                                                    |
| continental island  | île continentale    | cut off from a mainland                                            |
| warp                | distorsion          | of a noise                                                         |

## Plates and mountains

| English         | French                | Note                               |
| --------------- | --------------------- | ---------------------------------- |
| plate           | plaque                |                                    |
| uplift          | soulèvement           |                                    |
| subsidence      | affaissement          |                                    |
| belt            | ceinture              | the strip a plate boundary deforms |
| range           | chaîne                | of mountains                       |
| ridge (on land) | crête                 | crest line: "ligne de crête"       |
| ridge (at sea)  | dorsale               | where plates part                  |
| trench          | fosse                 |                                    |
| rift            | rift                  |                                    |
| hotspot         | point chaud           |                                    |
| track           | sillage               | the older volcanoes of a hotspot   |
| seamount        | mont sous-marin       |                                    |
| arc volcano     | volcan d’arc          |                                    |
| suture          | suture                |                                    |
| ancient range   | chaîne ancienne       |                                    |
| skeleton        | squelette (du relief) | ridges and valleys                 |
| anchor          | ancre                 | a point of a ridge or valley       |
| glacial trough  | auge                  |                                    |
| snowline        | limite des neiges     |                                    |

## Height

| English     | French            | Note                                          |
| ----------- | ----------------- | --------------------------------------------- |
| elevation   | altitude          | not "élévation", which is found by the search |
| height      | hauteur           | of one thing: a volcano, a range              |
| relief      | relief            |                                               |
| relief slab | tranche de relief |                                               |
| contour     | courbe de niveau  |                                               |
| deposition  | dépôt             |                                               |
| sediment    | sédiments         |                                               |

## Water

| English           | French         | Note                                              |
| ----------------- | -------------- | ------------------------------------------------- |
| river             | cours d’eau    | any size, so not "fleuve" or "rivière"            |
| flow (of water)   | écoulement     | where water goes                                  |
| flow, discharge   | débit          | how much passes, in m³/s                          |
| catchment         | bassin versant |                                                   |
| basin             | bassin         | a hollow, not a catchment                         |
| segment (reach)   | tronçon        |                                                   |
| confluence        | confluent      |                                                   |
| mouth             | embouchure     | of a river; a mountain valley's is its "débouché" |
| sink, dry end     | perte          | where a river ends on land                        |
| upstream          | amont          |                                                   |
| downstream        | aval           | "étapes suivantes" for stages                     |
| outlet            | exutoire       |                                                   |
| sill              | seuil          | the lowest point of a basin's rim                 |
| salt flat (playa) | désert de sel  |                                                   |

## Climate and biomes

| English                  | French                 | Note                         |
| ------------------------ | ---------------------- | ---------------------------- |
| rainfall                 | précipitations         | "pluie" in running text      |
| moisture                 | humidité               |                              |
| axial tilt               | inclinaison de l’axe   | "obliquité" in explanations  |
| lapse rate               | gradient d’altitude    |                              |
| rain shadow              | ombre pluviométrique   |                              |
| orographic               | orographique           |                              |
| recycling                | recyclage              | of moisture                  |
| growing season           | saison de croissance   |                              |
| sea ice                  | banquise               |                              |
| ice cap                  | calotte glaciaire      |                              |
| tropical seasonal forest | forêt tropicale sèche  | the usual name of this biome |
| tropical rainforest      | forêt tropicale humide |                              |
| temperate rainforest     | forêt humide tempérée  |                              |

## In the wiki

| English                   | French                       | Note                                 |
| ------------------------- | ---------------------------- | ------------------------------------ |
| shortcuts                 | simplifications du modèle    | what the generator leaves out        |
| close zoom                | zoom rapproché               |                                      |
| drainage divide           | ligne de partage des eaux    |                                      |
| trunk valley              | vallée principale            |                                      |
| overdeepening             | surcreusement                |                                      |
| lip (glacial)             | verrou                       |                                      |
| alluvial fan              | cône alluvial                |                                      |
| distributary              | défluent                     | "bras" for those the generator draws |
| delta apex                | tête de delta                |                                      |
| outflow (of a lake)       | émissaire                    |                                      |
| losing stream             | cours d’eau perdant          |                                      |
| runoff                    | ruissellement                |                                      |
| potential evaporation     | évaporation potentielle      |                                      |
| stream power law          | loi de puissance fluviale    | no settled French name               |
| landscape evolution model | modèle d’évolution du relief |                                      |
| hill shading              | ombrage du relief            |                                      |
| aliasing                  | repliement de spectre        |                                      |

## How the texts are written

- The user is addressed as "vous", and buttons are infinitives: "Générer un
  monde".
- Apostrophes are ’ and quotation marks « ». The spaces before `:`, `;`, `?`,
  `!` and inside « » are typed as plain spaces: the catalogue turns them into
  ones where no line breaks.
- Labels start with a capital, and only their first word has one.
