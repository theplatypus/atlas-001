<!-- Made from the English page d43db3b89377736a. -->

# Qualité

## Dans le monde réel

Les cartes du terrain réel sont elles aussi des grilles. Un [modèle numérique de terrain](https://fr.wikipedia.org/wiki/Mod%C3%A8le_num%C3%A9rique_de_terrain) enregistre l’altitude du sol en des points régulièrement espacés, et sa **résolution** est l’espacement de ces points. Tout le reste découle de ce seul nombre.

- [GTOPO30](https://en.wikipedia.org/wiki/GTOPO30), un modèle mondial réalisé par l’Institut d’études géologiques des États-Unis (USGS), a un pas de 30 secondes d’arc, soit environ 1 km.
- La [Shuttle Radar Topography Mission](https://fr.wikipedia.org/wiki/Shuttle_Radar_Topography_Mission) (SRTM) a cartographié les terres situées entre 56° S et 60° N depuis la navette spatiale Endeavour, lors d’un vol de 11 jours en février 2000. Ses données ont d’abord été diffusées à 3 secondes d’arc, environ 90 m, puis à 1 seconde d’arc, environ 30 m, pour le monde entier.
- Le [Copernicus DEM](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) couvre le globe à 30 m et à 90 m, et l’Europe à 10 m.
- La grille [GEBCO](https://www.gebco.net/data-products/gridded-bathymetry-data), qui couvre le fond des océans aussi bien que les terres, a un point toutes les 15 secondes d’arc, environ 460 m à l’équateur.

La finesse a un prix. Diviser le pas par deux quadruple le nombre de points : à surface égale, un modèle à 1 seconde d’arc en contient neuf fois plus qu’un modèle à 3 secondes, et chaque calcul qui le parcourt, des pentes au drainage, s’alourdit au moins en proportion. Chacun choisit donc la grille la plus grossière qui montre encore ce dont il a besoin. Un modèle d’inondation réclame des mètres ; un modèle de climat mondial se contente de dizaines de kilomètres, voire plus.

Ce qu’une grille ne peut pas montrer, elle ne fait pas que le perdre. Selon le [théorème d’échantillonnage de Nyquist-Shannon](https://fr.wikipedia.org/wiki/Th%C3%A9or%C3%A8me_d%27%C3%A9chantillonnage), un signal ne peut être restitué que s’il est échantillonné à plus de deux fois sa fréquence la plus élevée : sur une carte, une forme doit faire au moins deux cellules de large pour apparaître. Ce qui est plus fin se fond dans la moyenne, et les sommets en ressortent plus bas et les pentes plus douces qu’en réalité, ou bien se change en faux motifs : c’est le [repliement de spectre](https://fr.wikipedia.org/wiki/Repliement_de_spectre). La côte, les cours d’eau et les vallées dessinés à partir d’une grille grossière sont des versions généralisées des vrais (voir [Tracé de la carte](#topic:drawing)).

### Pour aller plus loin

- [SRTM 1 Arc-Second Global](https://www.usgs.gov/centers/eros/science/usgs-eros-archive-digital-elevation-shuttle-radar-topography-mission-srtm-1), USGS : le modèle à 30 m et comment se le procurer.
- [GEBCO : Gridded bathymetry data](https://www.gebco.net/data-products/gridded-bathymetry-data), la grille mondiale des fonds marins.
- [Résolution spatiale](https://en.wikipedia.org/wiki/Spatial_resolution), l’idée générale, en imagerie comme en cartographie.

## Comment procède le générateur

Deux réglages décident de la quantité de détails que calcule le générateur, et donc du temps qu’il y met.

**La grille.** Presque tout est calculé sur une seule et même grille de cellules : les étapes **Masque des terres**, **Altitude**, **Écoulement**, **Climat**, **Lacs et débits**, **Cours d’eau** et **Biomes** y travaillent toutes. Sa taille est la [résolution de la grille](#height.resolution) : le nombre de cellules sur le grand côté du monde, l’autre côté suivant les proportions du monde pour que les cellules soient à peu près carrées en degrés. Une planète n’a pas de tels côtés. Ses cellules sont posées sur un cube gonflé en sphère : six faces carrées dont chaque arête compte un quart de la résolution, si bien que quatre faces à la suite font le tour de l’équateur. Les cellules ont alors presque la même taille partout, pôles compris. L’étape **Masque des terres** s’exécute avant l’étape **Altitude**, mais c’est chez celle-ci qu’elle lit la résolution : la changer régénère donc presque tout le monde.

Un nouveau monde tire sa résolution de sa taille, pour que les cellules fassent toujours environ 0,23° de large, soit quelque 26 km du nord au sud : 256 cellules pour une région, 512 pour un continent, 1 536 pour une planète, ce qui est aussi le maximum donné à un nouveau monde. Le coût de la plupart des étapes croît avec le nombre de cellules, qui croît lui-même comme le carré de la résolution : la doubler, c’est quadrupler le nombre de cellules.

La grille limite aussi le bruit. Chaque octave des bruits du terrain et des continents est plus petite que la précédente, d’un facteur égal à la lacunarité, et dès que les formes d’une octave feraient moins de deux cellules, la grille ne peut plus les échantillonner. Les étapes laissent alors ces octaves de côté, ce qui donne un résultat plus net et moins de calcul. Au-delà d’un certain nombre, les [octaves du bruit du terrain](#height.octaves) et les [octaves du bruit continental](#landMask.octaves) n’ont donc plus d’effet à basse résolution.

**Le squelette du relief.** Les montagnes sont construites autrement. L’étape **Squelette du relief** calcule des crêtes et un arbre de vallées sur des points dispersés plutôt que sur la grille, et seulement en terrain montagneux : là où la formation des montagnes pourrait élever le sol de plus de 400 m, plus une marge et un anneau d’exutoires tout autour. Les points sont les plus denses là où les montagnes pourraient monter le plus haut et s’éclaircissent vers le bord, leur espacement doublant jusqu’à quatre fois de suite. Leur espacement le plus fin est le plus petit échelon d’une échelle fixe, où chaque échelon vaut environ 1,4 fois le précédent et où aucun n’est inférieur à 4,5 km, pour lequel le nombre de points attendu tient dans le [budget de points](#skeleton.pointBudget). L’étape **Altitude** élève ensuite les montagnes le long du squelette. Au plus 60 000 ancres de vallées et de crêtes sont enregistrées, pour qu’un monde sauvegardé garde une taille raisonnable.

**En zoom rapproché.** Quand on zoome au-delà de la grille, la carte ajoute des détails calculés à partir du monde enregistré, de la position et du zoom, et jamais enregistrés : des côtes, un terrain et des limites de régions plus fins. C’est la grille qui décide de ce qui est enregistré et de ce sur quoi travaillent toutes les étapes suivantes ; le détail du zoom rapproché ne fait que l’orner.

**Simplifications du modèle.**

- Une seule résolution sert à tous les champs. Le climat et les biomes n’ont pas besoin de cellules aussi fines que le terrain, mais ils reçoivent la même grille.
- Les cellules ne sont pas tout à fait égales. Sur une planète, la plus grande, au milieu d’une face, couvre 1,4 fois le terrain de la plus petite, à un coin. Sur une région ou un continent, les cellules sont égales en degrés et se resserrent donc en s’éloignant de l’équateur : à 60°, une cellule est deux fois moins large au sol. Les étapes qui mesurent des distances tiennent compte des deux, mais le détail par kilomètre n’est pas uniforme.
- Un monde généré à une autre résolution n’est pas le même monde avec plus de détails. Les grandes formes viennent pour l’essentiel du même bruit, mais les côtes, les cours d’eau et les vallées sont recalculés sur la nouvelle grille et diffèrent dans le détail.

## Paramètres

### height.resolution

Nombre de cellules sur le grand côté du monde, pour le masque des terres comme pour l’altitude ; l’autre côté suit les proportions du monde. Sur une planète, c’est le nombre de cellules sur le tour de l’équateur. Des valeurs plus élevées donnent des côtes et un terrain plus fins et des cours d’eau au tracé plus précis, à un coût qui croît comme le carré de la valeur, en temps, en mémoire et en taille des mondes sauvegardés. Un nouveau monde la tire de sa taille, pour que les cellules soient à peu près les mêmes, qu’il s’agisse d’une région, d’un continent ou d’une planète. Plusieurs réglages se mesurent en cellules et varient avec elle, dont les simplifications de la page [Tracé de la carte](#topic:drawing), le [lissage des biomes](#biomeMap.smoothing) et les [méandres](#rivers.meander) ; d’autres en sont indépendants à dessein, comme le [bassin versant minimal](#rivers.minCatchment) et la [largeur des détroits](#landMask.straitWidth).

### skeleton.pointBudget

Nombre maximal de points sur lesquels est calculé le squelette du relief. Plus de points donnent des vallées et des crêtes plus fines dans les grands mondes, et demandent plus de temps. L’espacement entre les points ne descend jamais sous 4,5 km : un petit monde peut donc avoir déjà atteint sa plus grande finesse bien en deçà du budget, et augmenter celui-ci n’y change plus rien. Les espacements vont en outre par échelons, si bien qu’un petit changement du budget laisse souvent le squelette exactement tel qu’il était. Ce réglage ne concerne que les terrains montagneux, et il interagit avec la [résolution de la grille](#height.resolution), puisque les points les plus écartés du squelette, au bord des montagnes, sont distants d’environ deux cellules de la grille. Le changer régénère le squelette et tout ce qui en dépend, à partir de l’altitude.
