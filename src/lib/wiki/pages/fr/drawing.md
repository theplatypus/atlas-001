<!-- Made from the English page 72dcabd31457c5d4. -->

# Tracé de la carte

## Dans le monde réel

Aucune carte ne montre le monde tel qu’il est. Un trait de côte mesuré avec une règle plus courte se révèle plus long, car la règle suit davantage de baies et de caps : Lewis Fry Richardson avait remarqué que le Portugal et l’Espagne attribuaient à leur frontière commune des longueurs de 987 km et de 1 214 km ([paradoxe du littoral](https://fr.wikipedia.org/wiki/Paradoxe_du_littoral)). Il y a des détails à toutes les échelles, et une carte ne peut en contenir que quelques-uns. Choisir lesquels, et comment les dessiner, c’est la [généralisation cartographique](https://fr.wikipedia.org/wiki/G%C3%A9n%C3%A9ralisation_cartographique).

Les cartographes en ont dressé l’inventaire des opérations depuis l’étude d’Eduard Imhof sur les plans de villes, en 1937. Celles qui comptent pour les lignes sont :

- **La sélection** : écarter des objets entiers, par exemple toutes les îles sauf les plus grandes sur une carte du monde.
- **La simplification** : retirer des sommets aux lignes et aux contours des surfaces en conservant leur forme.
- **Le lissage** : donner à une ligne un aspect plus simple en arrondissant ses petits coudes, ce qui peut demander plus de sommets que l’original. La simplification tend à rendre anguleuse une ligne courbe ; le lissage fait l’inverse.

Le même monde se dessine donc différemment à chaque échelle. [Natural Earth](https://www.naturalearthdata.com/), un jeu de données cartographiques du domaine public, publie ses tracés en trois versions, généralisées pour les échelles 1:10 000 000, 1:50 000 000 et 1:110 000 000.

La méthode de simplification classique est l’[algorithme de Ramer-Douglas-Peucker](https://fr.wikipedia.org/wiki/Algorithme_de_Douglas-Peucker), publié par Urs Ramer en 1972 puis par David Douglas et Thomas Peucker en 1973, et toujours le plus répandu. Il prend pour réglage une **tolérance**, qui est une distance. On garde les deux extrémités de la ligne et on les relie par un segment de droite. On cherche alors le point qui en est le plus éloigné : s’il est dans la tolérance, tous les points intermédiaires peuvent disparaître ; sinon, on garde ce point et on recommence sur les deux moitiés. L’écart entre un point retiré et le segment qui l’a remplacé ne dépasse donc jamais la tolérance.

![Une ligne brisée de 24 points et sa simplification de Douglas-Peucker à 8 points, qui court au milieu d’une bande ombrée large de la tolérance de chaque côté](img/simplification.svg 'Simplification de Douglas-Peucker : chaque point retiré se trouve dans la tolérance de la ligne simplifiée.')

D’autres méthodes jugent les points autrement. Celle de [Visvalingam-Whyatt](https://en.wikipedia.org/wiki/Visvalingam%E2%80%93Whyatt_algorithm) retire d’abord le point dont le triangle formé avec ses deux voisins a la plus petite aire : les ondulations les moins significatives partent donc les premières, mais elle ne sait pas distinguer une pointe aiguë, qui compte, d’une pointe peu marquée. Pour le lissage, la coupe des angles de George Chaikin ([Chaikin 1974](https://doi.org/10.1016/0146-664X%2874%2990028-8)) remplace chaque segment par deux points placés au quart et aux trois quarts de sa longueur. Répétée, elle arrondit tous les angles, et la ligne converge vers une courbe lisse, une B-spline quadratique.

Les lignes d’une carte générée sont au départ des valeurs sur une grille, et l’algorithme des [marching squares](https://fr.wikipedia.org/wiki/Marching_squares) est la façon habituelle de tracer l’endroit où un champ franchit une valeur : chaque carré de quatre échantillons est rapporté à l’un de seize cas, et le point de franchissement est placé le long de chaque côté par interpolation. Tracées à une série d’altitudes, les formes s’empilent en [teintes hypsométriques](https://fr.wikipedia.org/wiki/Carte_hypsom%C3%A9trique), les couleurs par tranches des cartes de relief imprimées.

### Pour aller plus loin

- [Natural Earth : Features](https://www.naturalearthdata.com/features/), le même monde généralisé pour trois échelles.
- [Niveau de détail](https://fr.wikipedia.org/wiki/Niveau_de_d%C3%A9tail), le même compromis entre détail et coût dans les images en 3D.
- [Surface de subdivision](https://fr.wikipedia.org/wiki/Surface_de_subdivision), la coupe des angles étendue des courbes aux surfaces.

## Comment procède le générateur

Le monde est calculé sur une grille. La carte, elle, est dessinée à partir de formes vectorielles que produisent cinq étapes, chacune avec ses propres réglages de détail. Ils sont réunis sur cette page, sauf ceux des limites de régions, qui façonnent les régions elles-mêmes et se trouvent dans [Terres et mers](#topic:land).

**Les étapes, dans l’ordre de la génération.**

1. **Régions de Voronoï** : l’étape incurve chaque limite de région en une courbe de Bézier cubique échantillonnée en un nombre fixé de points, et y ajoute au besoin une ondulation.
2. **Trait de côte** : l’étape trace les terres avec les marching squares, à partir du champ continu dans lequel le masque des terres a été découpé plutôt qu’à partir des blocs du masque : le rivage passe ainsi entre les cellules, en courbe et non en escalier. Les terres et l’eau sont tracées à partir des mêmes valeurs, puis simplifiées.
3. **Tranches de relief** : l’étape trace le sol au-dessus de chacune d’une série d’altitudes fixes, plus rapprochées dans les basses terres, en formes empilées qui donnent un relief par tranches. L’ombrage du relief, lui, reste une image matricielle.
4. **Cours d’eau** : l’étape part de chemins qui vont de cellule en cellule. Chaque chemin est d’abord redressé à une demi-cellule près, ce qui supprime l’escalier des pas d’une cellule et garde les vrais virages. Des passes de Chaikin arrondissent ensuite ces virages, les méandres s’y ajoutent, et le résultat est simplifié. Là où un cours d’eau descend une vallée du squelette du relief, il est plutôt tracé le long du chenal de cette vallée, simplifié au cinquième de la demi-largeur du fond de la vallée, et sans méandres.
5. **Carte des biomes** : l’étape transforme chaque biome, par un flou, en un score, la part qu’il occupe des terres alentour, et trace la ligne où ce score égale celui du plus fort des autres biomes. Les catégories du champ des biomes deviennent ainsi des formes arrondies qui se rejoignent sans laisser de vide.

**La simplification.** Toutes les étapes qui tracent utilisent Douglas-Peucker avec des ancres fixes : un point où une forme touche ou quitte le bord du monde, ou en contourne un coin, est toujours gardé, si bien que la simplification n’écarte jamais une forme du bord qui la ferme. Les tolérances sont données en cellules de la grille et converties en degrés d’après la plus grande des deux dimensions d’une cellule, largeur ou hauteur : un réglage garde donc le même sens par rapport à la grille, quelle que soit la [résolution](#height.resolution). Les coordonnées enregistrées sont ensuite arrondies à cinq décimales, soit environ un mètre à l’équateur, et tout point qui tombe sur son voisin est retiré.

**Le réglage Détail.** Le thème s’ouvre sur un réglage unique, **Détail** (Fin, Standard ou Grossier), le même que **Détail de la carte** dans le menu **Préférences**, à côté du menu des couches de la carte. Il change à lui seul plusieurs paramètres ordinaires des étapes : la simplification des côtes, du relief, du contour des biomes et des cours d’eau, les passes de lissage des cours d’eau et les points par limite de région. Il fixe aussi la finesse de simplification des courbes de niveau, qui est un réglage d’affichage et non un paramètre d’étape. Standard correspond aux valeurs par défaut des étapes. Changer l’un de ces paramètres à la main affiche Personnalisé. Le [lissage des biomes](#biomeMap.smoothing) figure sur cette page, mais ne dépend pas de ce réglage.

**Ce qui est refait.** Trait de côte, Tranches de relief, Cours d’eau et Carte des biomes sont en bout de chaîne : changer leurs réglages les retrace, et rien d’autre. Les limites de régions sont un cas à part, car les étapes **Masque des terres** et **Biomes** lisent les polygones des régions ; voir [points par limite](#regions.borderPoints).

**En zoom rapproché.** Ces formes sont celles que montre la carte à l’échelle enregistrée. Quand on zoome au-delà du point où une cellule de la grille couvre environ huit pixels de l’écran, la côte et les limites de régions sont dessinées tuile par tuile à partir du modèle de détail du zoom rapproché, qui ajoute des détails que la grille ne contient pas.

**Simplifications du modèle.** La généralisation se réduit ici à une distance par couche.

- Il n’y a pas de sélection selon l’importance. Une île ou un lac dont le contour se réduit, sous l’effet de la tolérance, à moins de trois points disparaît ; rien d’autre ne décide des petits objets qui restent.
- Chaque couche est simplifiée séparément, sans tenir compte des autres : à des réglages élevés, la côte, les tranches de relief, les formes des biomes et les cours d’eau peuvent donc s’écarter les uns des autres, dans la limite de leurs tolérances.
- Les tolérances sont fixées en cellules de la grille, et non en pixels de l’écran : les formes enregistrées ne se simplifient pas quand on dézoome.
- Rien n’est déplacé ni exagéré pour la lisibilité, alors qu’un cartographe élargirait un détroit resserré ou écarterait un peu une route d’un cours d’eau.

## Paramètres

### coastline.simplify

De combien la côte peut s’écarter pour retirer un sommet, en cellules de la grille. À 0, chaque point de franchissement trouvé par les marching squares est gardé : c’est le contour le plus fidèle et le plus lourd. De faibles valeurs retirent les points qui n’apportent rien ; des valeurs plus élevées donnent une côte plus légère et plus anguleuse, et de très élevées font perdre de petites îles et de petits lacs, dont le contour s’effondre. L’eau est simplifiée avec la même tolérance. Ce qu’il y a à simplifier dépend du [découpage des côtes](#landMask.coastRoughness), et la taille d’une cellule dépend de la [résolution de la grille](#height.resolution).

### relief.simplify

De combien le contour de chaque tranche de relief peut s’écarter pour retirer un sommet, en cellules de la grille. 0 garde chaque point de franchissement. Les tranches sont dessinées empilées, le sol au-dessus de chaque altitude recouvrant celui d’en dessous : les simplifier déplace donc l’endroit où une teinte cède la place à la suivante. Cela ne touche ni à l’altitude elle-même ni à l’ombrage du relief, qui reste une image matricielle. Un terrain accidenté a les contours les plus longs, et donc le plus à perdre.

### rivers.simplify

De combien un cours d’eau peut s’écarter de sa ligne lissée pour retirer un sommet, en cellules de la grille. Cette simplification vient en dernier, après les [passes de lissage](#rivers.smoothing) et les [méandres](#rivers.meander), et décide pour beaucoup du poids des tracés : lisser un chemin de cellules laisse de longues suites de points presque alignés, qu’elle supprime. Des valeurs plus élevées donnent des cours d’eau plus légers et plus anguleux, et une tolérance aussi grande que l’amplitude des méandres commence à les effacer. Les cours d’eau tracés le long d’une vallée du squelette du relief ont leur propre tolérance, plus fine, et ignorent celle-ci.

### biomeMap.simplify

De combien le contour d’un biome peut s’écarter pour retirer un sommet, en cellules de la grille. 0 garde chaque point de franchissement. Les contours sont tracés à partir de scores lissés : ils sont donc déjà arrondis, et la simplification retire surtout des points le long de courbes douces ; à des valeurs élevées, les courbes deviennent des polygones. Elle agit après le [lissage des biomes](#biomeMap.smoothing), qui décide de la quantité de détails à conserver.

### rivers.smoothing

Nombre de passes de coupe des angles, selon la méthode de Chaikin, que reçoit chaque cours d’eau. Avant la première, l’escalier que dessinent ses pas de cellule en cellule est redressé à une demi-cellule près, de sorte qu’il ne reste que ses vrais virages ; chaque passe coupe ensuite tous les angles au quart et aux trois quarts de chaque segment, ce qui double le nombre de sommets. À 0, les cours d’eau sont tracés en segments droits aux virages brusques ; une ou deux passes les arrondissent ; davantage donnent de larges courbes fluides. Les confluents sont ramenés sur la ligne lissée, si bien que les affluents rejoignent toujours exactement leur cours d’eau. Les méandres sont ajoutés après le lissage : les passes ne les aplatissent donc pas. La [simplification des cours d’eau](#rivers.simplify) retire ensuite les points que les passes ont ajoutés le long des parties droites.

### biomeMap.smoothing

À quel point le contour des biomes est arrondi, en cellules de la grille : c’est la largeur du flou qui transforme chaque biome en score avant que son contour soit tracé. À 0, il n’y a pas de flou et les contours suivent les cellules, avec des angles coupés à quarante-cinq degrés. Des valeurs plus élevées donnent des formes plus rondes et plus simples, et les taches plus petites qu’environ trois fois cette largeur disparaissent de la carte, mais pas du champ des biomes : les détails d’un lieu les indiquent toujours. Le réglage Détail ne le change pas. Quand les [limites des biomes](#biomes.shapes) suivent les régions, les taches sont des régions entières et y perdent peu.
