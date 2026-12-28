<!-- Made from the English page 69b66f15d16255c5. -->

# Terres et mers

## Dans le monde réel

Environ 29 % de la surface de la Terre est émergée ; le reste est océan ([Terre](https://fr.wikipedia.org/wiki/Terre)). Le tracé de cette limite ne doit rien au hasard du niveau de la mer. Il existe deux sortes de croûte : la [croûte continentale](https://fr.wikipedia.org/wiki/Cro%C3%BBte_continentale), épaisse et légère, et la croûte océanique, mince et dense. Toutes deux flottent sur le manteau comme des blocs de bois d’épaisseurs différentes sur l’eau, un équilibre qu’on appelle l’[isostasie](https://fr.wikipedia.org/wiki/Isostasie) : les continents se dressent haut, et les fonds océaniques se trouvent des kilomètres plus bas. Si l’on trace la part de la planète qui se situe à chaque hauteur, on obtient non pas une seule cloche, mais deux pics, l’un pour les continents, l’autre pour les fonds océaniques ([Courbe hypsométrique](https://fr.wikipedia.org/wiki/Courbe_hypsom%C3%A9trique)).

Le niveau de la mer ne décide que des détails : quelle part de la marge basse de chaque continent est inondée. Ces marges inondées sont les [plateaux continentaux](https://fr.wikipedia.org/wiki/Plateau_continental), des replats peu profonds qui s’interrompent à une profondeur remarquablement constante, vers 140 m, avant que la pente ne plonge vers le grand fond. Lors du [dernier maximum glaciaire](https://fr.wikipedia.org/wiki/Dernier_maximum_glaciaire), il y a 21 000 ans, les calottes glaciaires retenaient tant d’eau que la mer était environ 125 m plus bas, et la plupart des plateaux étaient à sec. La Grande-Bretagne était reliée au continent par le [Doggerland](https://fr.wikipedia.org/wiki/Doggerland), que la montée de la mer a noyé il y a 10 000 à 7 000 ans. La Tasmanie est restée rattachée à l’Australie jusqu’à l’inondation du [détroit de Bass](https://fr.wikipedia.org/wiki/D%C3%A9troit_de_Bass), il y a environ 8 000 ans. De telles îles, morceaux de continent posés sur son plateau, sont des **îles continentales**, par opposition aux îles océaniques, qui n’ont jamais fait partie d’un continent ([Île](https://fr.wikipedia.org/wiki/%C3%8Ele)).

Les côtes sont irrégulières à toutes les échelles. Lewis Fry Richardson avait remarqué que l’Espagne et le Portugal n’attribuaient pas la même longueur à leur frontière commune : une règle plus courte suit davantage de ses sinuosités. Benoît Mandelbrot a repris l’idée dans un article célèbre de 1967 ([How Long Is the Coast of Britain?](https://fr.wikipedia.org/wiki/Paradoxe_du_littoral)) : une côte n’a pas de longueur définie, seulement une **dimension fractale**, qui dit à quelle vitesse la longueur mesurée augmente quand la règle raccourcit ([Paradoxe du littoral](https://fr.wikipedia.org/wiki/Paradoxe_du_littoral)). Une côte vue de l’espace et un de ses tronçons vu du haut d’une falaise se ressemblent : des baies dans les baies, des caps sur les caps.

C’est à cause de cette ressemblance d’une échelle à l’autre que les générateurs de terrain façonnent les terres avec du bruit fractal. Le [mouvement brownien fractionnaire](https://fr.wikipedia.org/wiki/Mouvement_brownien_fractionnaire), en pratique le plus souvent des couches de [bruit de Perlin](https://fr.wikipedia.org/wiki/Bruit_de_Perlin) ou d’un de ses descendants, additionne le même motif à des tailles de plus en plus petites. Chaque couche, ou **octave**, est plus fine que la précédente d’un facteur appelé **lacunarité**, et plus faible d’un facteur appelé **persistance**. Coupez un tel champ à une valeur fixe : le contour obtenu a des continents, des péninsules et des îles, jusqu’à la taille de la plus petite octave ([Terrain fractal](https://fr.wikipedia.org/wiki/Terrain_fractal)).

Les générateurs de cartes empruntent aussi un outil à la géométrie pour diviser le monde en régions. Dispersez des points sur un plan et donnez à chacun le terrain plus proche de lui que de tout autre point : vous obtenez un [diagramme de Voronoï](https://fr.wikipedia.org/wiki/Diagramme_de_Vorono%C3%AF), une mosaïque de cellules convexes. Des points tirés au hasard donnent des cellules de tailles très inégales. L’[algorithme de Lloyd](https://fr.wikipedia.org/wiki/Algorithme_de_Lloyd-Max) les égalise en déplaçant chaque point au centre de sa cellule, puis en reconstruisant le diagramme, encore et encore.

### Pour aller plus loin

- [Making maps with noise functions](https://www.redblobgames.com/maps/terrain-from-noise/), Red Blob Games : les octaves, la persistance et la façon dont le bruit devient des terres.
- [Polygonal map generation for games](https://simblob.blogspot.com/2010/09/polygon-map-generation-part-1.html), Amit Patel : régions de Voronoï, relaxation de Lloyd et terres choisies région par région, comme dans ce générateur.
- [Cycle de Wilson](https://fr.wikipedia.org/wiki/Cycle_de_Wilson) : comment les continents se rassemblent et se disloquent sur des centaines de millions d’années.

## Comment procède le générateur

Trois étapes décident où sont les terres : **Points de contrôle**, **Régions de Voronoï** et **Masque des terres**. L’étape **Altitude** construit ensuite le relief autour des terres ainsi prévues.

**Régions.**

1. **Points de contrôle** disperse des points sur le monde par un [tirage en disques de Poisson](https://en.wikipedia.org/wiki/Supersampling#Poisson_disk), dans la version rapide publiée par Robert Bridson en 2007. À partir d’un premier point pris au hasard, le semis s’étend de proche en proche : l’étape essaie des emplacements situés entre une et deux fois l’espacement d’un point déjà posé et garde ceux qui n’ont aucun autre point plus près que l’espacement, jusqu’à ce que plus rien ne tienne. Elle remplit le monde avec un espacement qui laisse place à quelques pour cent de points de plus que demandé, puis retire le surplus au hasard. Sur une planète, les distances se mesurent le long de la sphère : les points se répartissent également sur le sol, au lieu de se presser vers les pôles.
2. **Régions de Voronoï** donne à chaque point sa cellule de Voronoï. Sur une planète, le diagramme est construit sur la sphère elle-même : chaque limite est à égale distance, au sol, des points de part et d’autre, y compris à travers le méridien 180° et par-dessus les pôles. Sur un monde à bords, il est construit en projection de Mercator, qui étire en tout point la latitude exactement autant que la longitude, de sorte que les cellules gardent leur forme au sol même aux hautes latitudes, puis il est reporté sur la carte. Une relaxation de Lloyd peut d’abord égaliser les cellules.
3. Chaque limite commune est courbée en douceur et reçoit une ondulation irrégulière, calculée d’après la limite seule, pour que les deux régions qu’elle sépare concordent exactement. Les régions voisines sont reliées dans un graphe qui sert aux étapes suivantes : c’est par exemple en regroupant des régions que se forment les [plaques](#topic:plates).

**Terres.**

1. Un champ continental est tiré d’un bruit fractal, diminué d’un biais qui abaisse les bords d’un monde qui en a (sur une planète, ce biais est réparti partout).
2. Chaque région est terre ou mer selon que le champ, à l’endroit de son point, dépasse ou non la part de mer. Avec des bords fermés, toute région qui touche le cadre est mer.
3. Ce choix est peint sur la grille des altitudes. Chaque cellule lit sa région à une courte distance d’elle, variable selon un bruit, ce qui plie les limites en promontoires et en criques ; le résultat est ensuite flouté, pour que la côte arrondisse les angles.
4. Ce champ est mélangé au bruit lui-même, selon l’influence des régions, et de petits caps et baies larges de quelques cellules y sont ajoutés. Là où la somme est positive, c’est la terre. La somme est également conservée, pour que l’étape **Trait de côte** puisse placer le rivage entre les cellules plutôt que sur leurs arêtes.
5. Avant le flou, un détroit coupe certaines extrémités de terres émergées, qui deviennent des îles continentales ; leurs rivages sont donc façonnés comme tous les autres.

![Une ligne du bruit continental coupée par le seuil de la part de mer : les points de région au-dessus sont à terre, ceux d’en dessous sont en mer](img/sea-share.svg 'La part de mer est un seuil appliqué au bruit, comparé à sa valeur au point de chaque région.')

**Après le masque.** L’étape **Altitude** garde au-dessus de la mer toutes les cellules du masque, et peut faire émerger d’autres terres : les îles volcaniques et côtières, décrites dans [Volcans et îles](#topic:volcanoes). À partir de là, pour toutes les étapes, la terre est simplement le sol au-dessus de 0 m. Le masque lui-même, et le choix des régions qui comptent comme terres, restent tels que cette étape les a faits.

**Simplifications du modèle.**

- Il n’y a pas de croûte. Les terres et les mers viennent d’un seuil sur un bruit, et non d’une croûte épaisse ou mince qui flotte sur le manteau. Les étapes de [Plaques et montagnes](#topic:plates) tiennent ensuite les régions de terre pour continentales et les régions de mer pour océaniques : sur cette planète, la côte vient d’abord et la tectonique la suit, à l’inverse de la Terre.
- Le niveau de la mer est fixe. Aucune glaciation ne vient découvrir les plateaux continentaux puis les noyer à nouveau ; le plateau est une pente de largeur donnée, réglée dans [Texture du terrain](#topic:terrain).
- La côte n’est irrégulière qu’à quelques tailles choisies : les plis des limites de régions, les caps et baies de quelques cellules, et le bruit qui s’y mélange. Les vagues, les cours d’eau, les glaciers et les vallées noyées ne la façonnent pas.
- Les îles continentales sont coupées là où une terre émergée se resserre, d’après une règle sur sa forme, et non là où une mer montante inonderait un isthme bas.
- Sur un monde à bords, l’espacement des points de contrôle se mesure en degrés sur la carte, et non au sol : loin de l’équateur, les régions sont plus étroites qu’elles n’en ont l’air.

## Paramètres

### landMask.seaLevel

Le seuil que le bruit continental doit dépasser pour qu’une région soit une terre. Ce n’est pas une hauteur : le niveau de la mer, en mètres, est toujours 0, et ce réglage décide seulement quelle part du monde est en mer. Le bruit y est comparé au point de chaque région. L’augmenter met donc d’abord en mer les régions où le bruit est le plus bas : les continents rétrécissent et se séparent à leurs étranglements les plus bas ; le réduire les réunit. Comme le bruit se concentre autour de sa valeur centrale, un petit changement vers le milieu déplace beaucoup de côtes. Sur un monde à bords, il se combine au [biais continental](#landMask.continentBias), qui abaisse le bruit vers les bords.

### landMask.regionInfluence

À quel point la côte suit les limites des régions plutôt que le bruit seul. À 1, les régions dessinent les terres : chacune est tout entière terre ou mer. Moins de [points de contrôle](#controlPoints.count) donnent alors des continents plus massifs, et déplacer un point déplace la côte avec lui. À 0, la côte passe là où le bruit continental croise la [part de mer](#landMask.seaLevel), sans autre irrégularité que les petits caps du [découpage des côtes](#landMask.coastRoughness), et les régions n’y sont pour rien. Entre les deux, on obtient un mélange. Les [îles continentales](#landMask.continentalIslands) ont besoin des régions : à 0, il n’y en a pas.

### landMask.coastRoughness

À quel point la côte s’écarte du contour des régions. Ce réglage fait deux choses. Il plie les limites de régions en promontoires et en criques, par des plis de la taille d’une région environ, qui peuvent la traverser sur une bonne partie de sa largeur ; et il ajoute de petits caps et baies larges de quelques cellules de la grille. À 0, la côte suit exactement les limites, à peine arrondies par un léger lissage. Comme les petits caps se mesurent en cellules, ils deviennent plus fins quand la [résolution de la grille](#height.resolution) augmente. Les limites pliées sont conservées, et l’étape des plaques lit les mêmes : une ceinture de montagnes le long d’une côte en suit donc les sinuosités.

### controlPoints.count

Le nombre de points de contrôle qui servent de germes aux régions, donc le nombre de régions. Peu de points font de grandes régions et des continents massifs aux contours simples ; beaucoup de points font de petites régions et des terres capables de suivre le bruit en fines péninsules et en îles. La taille d’une région sert d’étalon au générateur en bien des endroits : le cône et le bombement d’un volcan de point chaud, la largeur des vieilles [sutures](#intraplate.sutureWidth) et la taille des [îles continentales](#landMask.continentalIslands), qui font une à trois régions, changent tous avec elle. Le monde reçoit exactement ce nombre de points, sauf si l’[espacement minimal](#controlPoints.minSpacing) est trop grand pour qu’ils tiennent tous.

### landMask.closedEdges

Met en mer toutes les régions qui touchent le cadre d’un monde à bords : chaque continent finit ainsi sur sa propre côte au lieu d’être coupé par le bord de la carte. Comme les terres sont toujours choisies région par région, un continent qui aurait débordé de la carte s’arrête une région avant le bord, sur une côte pliée et découpée comme les autres. Un promontoire ou une île peuvent encore atteindre le bord depuis la région suivante ; le réglage [terres à l’écart des bords](#height.islandsOffEdges) les en empêche aussi. Désactivé, les continents et les îles peuvent buter droit sur le cadre. Ce réglage est sans effet sur une planète dont on fait tout le tour, puisqu’elle n’a pas de bord.

### height.islandsOffEdges

Évite que le bord d’un monde ne coupe des promontoires et des îles. Les [bords fermés](#landMask.closedEdges) mettent en mer les régions du cadre, mais le [découpage des côtes](#landMask.coastRoughness) peut plier la côte d’une région voisine jusqu’à les traverser, et les îles [volcaniques](#height.hotspotIslands) et [côtières](#height.coastalIslands) s’élèvent du fond marin où qu’elles se trouvent. Quand ce réglage est activé, les terres s’abaissent à l’approche du bord, sur une demi-région environ : un promontoire s’arrête avant, et une île est plus petite, avec un rivage arrondi bien à elle, ou reste sous la mer. Les terres plus éloignées du bord ne changent pas. Il n’agit qu’avec les [bords fermés](#landMask.closedEdges), laisse telle quelle une région changée en terre à la main et n’a aucun effet sur une planète, qui n’a pas de bord. Avec une [influence des régions](#landMask.regionInfluence) de 0, la côte vient du seul bruit, et seules les îles sont tenues à l’écart. Un monde enregistré avant ce réglage s’ouvre avec lui désactivé, pour que ses côtes et ses îles restent ce qu’elles étaient ; activez-le pour dégager ses bords.

### landMask.continentBias

Abaisse le bruit continental vers les bords d’un monde qui en a, pour que les terres se rassemblent au milieu. L’abaissement est nul près du centre, augmente vers les bords et atteint son maximum dans les coins. À 0, la terre est aussi probable au bord qu’ailleurs ; aux valeurs hautes, le monde devient un seul continent central entouré d’océan. Une planète n’a pas de bord d’où écarter les terres : environ un tiers du biais y est appliqué partout également, ce qui revient à une [part de mer](#landMask.seaLevel) plus grande. Ce réglage compte moins avec les [bords fermés](#landMask.closedEdges), qui mettent déjà le cadre en mer.

### landMask.noiseScale

La taille des plus grandes formes du bruit continental, en unités du monde (des degrés). Une valeur plus grande donne des continents plus vastes et des océans plus larges ; une valeur plus petite morcelle les terres en de nombreuses masses plus petites. Avec une forte [influence des régions](#landMask.regionInfluence), le bruit n’est lu qu’au point de chaque région : des formes bien plus petites qu’une région ne font alors guère que basculer au hasard des régions voisines entre terre et mer, ce qui éparpille de petites îles.

### landMask.octaves

Le nombre de couches de détail, de plus en plus fines, du bruit continental. Une seule octave donne des taches lisses ; en ajouter fait apparaître des péninsules, des baies et des îles de plus en plus petites. Les couches plus fines que deux cellules de la grille environ ne peuvent pas être dessinées : elles sont écartées, et l’étape indique combien elle en a utilisé. La taille et le poids de chaque couche viennent de la [lacunarité](#landMask.lacunarity) et de la [persistance](#landMask.persistence).

### landMask.persistence

Le poids de chaque couche plus fine du bruit continental par rapport à la précédente. Une valeur basse laisse dominer la plus grande couche, pour des continents compacts aux côtes lisses ; une valeur haute donne aux couches fines presque autant de poids, pour des terres déchiquetées, morcelées, avec beaucoup d’îles. Ce réglage ne compte qu’avec plus d’une [octave](#landMask.octaves).

### landMask.lacunarity

La finesse de chaque couche du bruit continental par rapport à la précédente : à 2, les formes d’une couche sont deux fois plus petites que celles de la couche d’avant. Une valeur plus haute passe vite aux petits détails et laisse un vide entre les grandes formes et les fines ; une valeur plus basse remplit les tailles intermédiaires. Une valeur plus haute atteint aussi en moins de couches la taille la plus fine de la grille, si bien que moins d’[octaves](#landMask.octaves) sont utilisées.

### controlPoints.minSpacing

La plus petite distance permise entre deux points de contrôle, en unités du monde. À 0, l’étape calcule l’espacement d’après la surface du monde et le [nombre de points](#controlPoints.count), pour que les points remplissent tout juste le monde. Avec le [tirage](#controlPoints.sampler) en disques de Poisson, c’est un minimum : une valeur inférieure à cet espacement ne change rien, puisque les points sont déjà plus éloignés. Une valeur supérieure ne laisse pas de place pour tous, et le monde a moins de régions que demandé : autant qu’il peut en tenir. Avec le lancer de fléchettes, toute valeur remplace l’espacement calculé, et une petite valeur laisse des points tomber près les uns des autres.

### controlPoints.margin

La largeur, en unités du monde, de la bande sans point de contrôle qui longe les bords d’un monde qui en a. Les régions atteignent toujours le bord, mais leurs points restent à l’intérieur : les cellules le long du cadre s’étirent donc plus loin de leur point. Une planète n’a pas de bord, et ses points vont jusqu’aux pôles ; la marge n’y compte que si la [limite de latitude](#controlPoints.latitudeLimit) les arrête avant.

### controlPoints.attemptsPerPoint

L’obstination de l’étape à chercher de la place pour chaque point. Le [tirage](#controlPoints.sampler) en disques de Poisson essaie ce nombre d’emplacements autour d’un point avant de conclure que plus rien n’y tient. Une trentaine d’essais trouve presque toute la place disponible ; davantage range les points un peu plus régulièrement, pour un peu plus de temps. Avec quelques essais seulement, l’étape renonce alors qu’il reste de la place et doit recommencer avec un espacement plus petit jusqu’à atteindre le nombre voulu : les points sont alors moins bien répartis. Le lancer de fléchettes essaie ce nombre de positions au hasard pour chaque point, et renonce au point si toutes sont trop proches d’un autre.

### controlPoints.sampler

La façon de disperser les points de contrôle. **Disques de Poisson** étend le semis à partir du premier point jusqu’à ce que le monde soit plein : les points sont bien répartis, sans grand vide ni points trop proches, et il y en a autant que demandé. **Lancer de fléchettes** jette des points au hasard et garde ceux qui sont assez loin des autres. Il est plus lent, laisse des vides plus inégaux et, sur une planète, donne environ un huitième de points en moins que demandé. Il est conservé pour les mondes enregistrés avant le tirage en disques de Poisson : ils s’ouvrent avec lui, pour que leurs régions restent en place quand on les régénère et que leurs modifications s’appliquent toujours. Passer un tel monde aux disques de Poisson déplace tous les points de contrôle, et les continents avec eux.

### controlPoints.latitudeLimit

Jusqu’où vont, depuis l’équateur, les points de contrôle d’une planète, en degrés de latitude. À 90, ils se répartissent sur toute la sphère, pôles compris. En dessous, aucun point n’est plus près d’un pôle que cette limite, diminuée de la [marge au bord](#controlPoints.margin) : les régions les plus proches des pôles s’agrandissent alors pour les couvrir. Les points chauds que place le générateur respectent la même limite ; ceux que vous ajoutez à la main peuvent aller n’importe où. Une planète enregistrée quand les cartes s’arrêtaient à 85° s’ouvre avec 85, ce qui laisse ses points de contrôle où ils étaient. Les mondes à bords n’en tiennent pas compte.

### regions.relaxation

Le nombre de passes de relaxation de Lloyd qui égalisent les régions. Chaque passe déplace le point de chaque région au centre de sa cellule et reconstruit le diagramme. À 0, les cellules gardent les tailles irrégulières de points tirés au hasard ; quelques passes les rendent presque uniformes, proches d’un nid d’abeilles, et les côtes qui en découlent plus régulières. Ce sont les points déplacés que lisent le masque des terres et les étapes suivantes ; les points de contrôle eux-mêmes restent où ils ont été placés.

### regions.clipMargin

L’espace laissé autour du monde, en unités du monde, quand les cellules des régions sont découpées dans le diagramme de Voronoï. À 0, les cellules remplissent le monde ; au-dessus, une bande le long du cadre n’appartient à aucune région. Là, le bruit décide seul entre terre et mer, ou bien c’est la mer si les [bords fermés](#landMask.closedEdges) sont activés, et aucun point chaud n’y est placé. Une planète n’a pas de cadre : ce qui est laissé de côté est une calotte de ce nombre de degrés autour de chaque pôle.

### regions.curvature

De combien les limites des régions s’incurvent par rapport aux arêtes droites du diagramme de Voronoï. À 0, les cellules sont des polygones à côtés droits, et les côtes et les limites qu’on en tire ont l’air d’un maillage posé sur le monde. Une valeur plus haute courbe chaque limite, jamais au point d’en croiser une autre ou de retourner une cellule. Ce réglage façonne tout ce qui est tracé le long des limites de régions, y compris la côte quand l’[influence des régions](#landMask.regionInfluence) est forte.

### regions.borderNoise

Une petite ondulation irrégulière le long de chaque limite de région, pour que les régions, et les cartes qui les suivent, aient moins l’air tracées à la règle. Elle s’efface là où les limites se rejoignent et tient dans le même espace que la courbe : une limite ondulée ne peut donc pas non plus en croiser une autre. À 0, les limites sont des courbes lisses. Elle s’ajoute à la [courbure des limites](#regions.curvature), et la finesse avec laquelle elle apparaît dépend des [points par limite](#regions.borderPoints).

### regions.borderPoints

Le nombre approximatif de points tracés le long de chaque limite courbe ; quelques-uns s’y ajoutent quand le [bruit des limites](#regions.borderNoise) est actif, pour que l’ondulation ait de quoi se montrer. Plus de points donnent des limites plus lisses et une géométrie plus lourde. Ce réglage ne compte que si la [courbure des limites](#regions.curvature) ou le bruit des limites est supérieur à zéro, et les limites très courtes restent droites quoi qu’il arrive. Le [réglage Détail](#topic:drawing) le change aussi, mais il ne touche pas qu’au tracé : le masque des terres et les biomes sont établis à partir des polygones des régions, si bien que le modifier refait presque toutes les étapes et peut faire passer quelques cellules d’une région à sa voisine.
