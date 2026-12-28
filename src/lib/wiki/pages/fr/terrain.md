<!-- Made from the English page 6e4b16aa36633833. -->

# Texture du terrain

## Dans le monde réel

Un terrain réel est rugueux à toutes les échelles, et beaucoup de surfaces naturelles sont statistiquement autosimilaires : un petit morceau ressemble fort à un grand. Benoît Mandelbrot a le premier proposé de modéliser les surfaces rugueuses de la Terre par un mouvement brownien fractionnaire, une surface aléatoire dont la rugosité garde le même aspect quand on s’en approche ([Fractal landscape](https://en.wikipedia.org/wiki/Fractal_landscape)).

La même source en souligne les limites. Les paysages réels ne se comportent en fractales que sur quelques ordres de grandeur, et différemment selon les lieux : une plage de sable n’a pas les statistiques d’une chaîne de montagnes. Ils comptent très peu de dépressions fermées, des lacs pour la plupart, alors qu’une surface fractale a autant de creux que de sommets. Enfin, l’eau et la glace qui s’y écoulent y laissent des marques qu’aucune fractale simple ne reproduit.

C’est pourquoi les géographes divisent les continents en **provinces physiographiques**, des régions au relief caractéristique, qui ont souvent leurs propres roches et leur propre structure. Dans l’est de l’Amérique du Nord, la plaine côtière atlantique, toute plate, le Piedmont et ses ondulations, les montagnes Blue Ridge et le plateau des Appalaches se côtoient, chacun avec sa texture ([Physiographic province](https://en.wikipedia.org/wiki/Physiographic_province)).

Une part de cette texture vient de la roche elle-même. Là où une couche dure coiffe des couches tendres et horizontales, l’érosion laisse des sommets plats bordés de falaises abruptes : une **mesa**, ou un plateau tabulaire quand la surface est vaste ([Mesa](https://fr.wikipedia.org/wiki/Mesa_%28g%C3%A9omorphologie%29)). Un empilement de couches plus ou moins dures donne tout un escalier de falaises et de replats, comme le Grand Staircase, qui monte, en allant vers le nord, du Grand Canyon à Bryce Canyon ([Grand Staircase](https://fr.wikipedia.org/wiki/Grand_Staircase)).

Le fond des mers a ses formes à lui. Les altitudes de la Terre se groupent autour de deux niveaux, les continents et le fond des océans, ce que l’on attribue à la croûte continentale, plus légère que la croûte océanique ([Hypsometry](https://en.wikipedia.org/wiki/Hypsometry)). Au large de la plupart des côtes, un **plateau continental** large d’environ 80 km en moyenne s’étend sous une eau peu profonde jusqu’à une rupture de pente, à une profondeur remarquablement constante d’environ 140 m, puis le fond plonge le long du talus continental. Certaines côtes n’ont presque pas de plateau, notamment là où une plaque s’enfonce sous le continent tout près du rivage, comme au Chili ([Plateau continental](https://fr.wikipedia.org/wiki/Plateau_continental)). Au-delà s’étendent les plaines abyssales, entre 3 000 et 6 000 m de profondeur, qui comptent parmi les endroits les plus plats de la Terre ([Plaine abyssale](https://fr.wikipedia.org/wiki/Plaine_abyssale)).

C’est par le **bruit procédural** que l’infographie imite cette rugosité. Ken Perlin a mis au point son bruit de gradient en 1983, l’a publié en 1985 et a reçu plus tard un Oscar pour ce travail ([Bruit de Perlin](https://fr.wikipedia.org/wiki/Bruit_de_Perlin)). En 2001, il lui a donné un successeur, le bruit simplex, moins coûteux et moins sujet aux artefacts directionnels ([Simplex noise](https://en.wikipedia.org/wiki/Simplex_noise)). Une couche de bruit seule est une ondulation douce, d’une taille unique. Le bruit fractal, appelé fBm d’après le nom anglais du mouvement brownien fractionnaire, additionne plusieurs couches, ou **octaves**. Chacune est plus fine que la précédente d’un facteur appelé **lacunarité**, et plus faible d’un facteur appelé **persistance**, ou gain. Avec le choix courant d’une persistance de 0,5 et d’une lacunarité de 2, une montagne deux fois plus haute est aussi deux fois plus large, ce qui convient bien au terrain ([Inigo Quilez : fBm](https://iquilezles.org/articles/fbm/)).

![Quatre rangées d’ondes, chacune plus fine et plus faible que celle du dessus, s’additionnent en un profil rugueux](img/octaves.svg 'Le bruit fractal : chaque octave est plus fine selon la lacunarité et plus faible selon la persistance, et leur somme est rugueuse à toutes les échelles.')

Quelques astuces tirent du bruit brut des formes de relief ([Red Blob Games : Making maps with noise functions](https://www.redblobgames.com/maps/terrain-from-noise/)). Replier le bruit autour de zéro change des collines arrondies en **crêtes** vives. Élever la hauteur à une puissance supérieure à 1 rabaisse les altitudes moyennes en larges vallées plates : c’est la **redistribution**. Arrondir la hauteur à quelques niveaux donne des **terrasses**. La **distorsion de domaine**, enfin, déplace le point où le bruit est lu à l’aide d’un autre bruit, ce qui en courbe et en étire les formes ([Inigo Quilez : Domain warping](https://iquilezles.org/articles/warp/)).

### Pour aller plus loin

- [Fractal Brownian Motion](https://thebookofshaders.com/13/), un chapitre interactif de The Book of Shaders.
- [Brownian surface](https://en.wikipedia.org/wiki/Brownian_surface), les mathématiques derrière les terrains en fBm.
- [Marge continentale](https://fr.wikipedia.org/wiki/Marge_continentale), du plateau au talus, puis à la plaine abyssale.

## Comment procède le générateur

L’étape **Altitude** construit le champ des altitudes à partir du trait de côte du thème [Terres et mers](#topic:land), du soulèvement de [Plaques et montagnes](#topic:plates) et des volcans de [Volcans et îles](#topic:volcanoes). Ce thème-ci traite de la part qui vient du bruit : les collines, les hautes terres, les plateaux, la forme des côtes et la profondeur de la mer.

L’étape puise dans sept canaux de bruit distincts, chacun avec sa propre graine : le relief, les crêtes, les provinces, les bassins marins, le microrelief et deux pour la distorsion. C’est du bruit simplex. Pour une planète entière, il est lu sur une sphère : il n’y a donc ni raccord visible à l’antiméridien, ni pincement aux pôles. Les tailles sont en unités du monde, c’est-à-dire en degrés : sur un globe, une unité vaut un degré d’arc.

Ces réglages du bruit du terrain sont distincts de ceux du bruit continental du masque des terres ([échelle du bruit continental](#landMask.noiseScale), ainsi que ses octaves, sa persistance et sa lacunarité), qui décide seulement où sont les terres et les mers. Le bruit du terrain décide de la hauteur des terres et de la profondeur de la mer, à l’intérieur du trait de côte que le masque des terres a dessiné.

**À terre**, en chaque point :

1. **Distorsion.** Deux bruits doux écartent le point où le bruit est lu ; crêtes et vallées, en se courbant, perdent les formes rondes et pâteuses du bruit.
2. **Province.** Un bruit grossier, de trois octaves au plus, décide si l’endroit est calme ou accidenté. Ses valeurs moyennes sont écartées les unes des autres, pour que les provinces soient franchement calmes ou franchement accidentées plutôt que toutes vaguement moyennes. Avec des plaques, une ceinture de soulèvement est un terrain accidenté quoi qu’en dise le bruit, et loin des ceintures, les provinces du bruit sont atténuées vers la plaine.
3. **Relief.** Le bruit fractal est mêlé d’un bruit de crêtes, d’autant plus que la province est accidentée. Une province calme garde une moindre part du relief : moins de hauteur, et une persistance plus faible, si bien que ses octaves fines s’effacent. C’est ce second effet qui donne un sol plat. Avec une persistance de 0,5 et une lacunarité de 2, chaque octave ajoute autant de pente : réduire la seule hauteur laisserait le sol tout aussi bosselé.
4. **Mise en forme.** Le relief est posé sur un socle, élevé à l’exposant de redistribution, puis étagé, mais seulement dans les provinces calmes.
5. **Hauteur.** Le résultat est mis à l’échelle du [relief des hautes terres](#height.baseRelief) et multiplié par une rampe qui part de 0 au rivage. La rampe est plus longue dans les provinces calmes, plus courte dans les provinces accidentées.
6. **Microrelief.** De petites bosses s’ajoutent, les plus marquées dans les plaines, et rien au rivage même.
7. **Montagnes.** Les chaînes, les rifts, les volcans et les chaînes anciennes de [Plaques et montagnes](#topic:plates) viennent en dernier, après l’étagement : les plateaux ne les aplatissent donc jamais.

Tout, sauf le microrelief, varie lentement ; le calcul se fait donc sur une grille deux fois moins fine, puis s’interpole entre ses points. Le microrelief, lui, est ajouté cellule par cellule. Les terres du masque restent toujours au-dessus de la mer. Dans les chaînes de montagnes, le squelette du relief, du thème [Vallées et érosion](#topic:valleys), taille ensuite vallées et crêtes dans cette altitude.

**En mer**, la profondeur part de zéro au rivage et atteint le fond du bassin au bout de la [largeur du plateau continental](#height.shelfWidth). Ce fond se situe entre environ un tiers de la [profondeur maximale](#height.maxDepth) et sa totalité, selon un bruit des bassins qui suit les réglages du bruit du terrain et la distorsion. Les dorsales, les arcs et les fosses des plaques, ainsi que les volcans et le relief côtier noyé de [Volcans et îles](#topic:volcanoes), se posent par-dessus.

**Simplifications du modèle.** C’est du bruit mis en forme, pas de la géologie.

- Aucune roche n’est modélisée. Les plateaux naissent de l’étagement de la hauteur, non de couches dures : leurs marches sont partout horizontales et ne s’inclinent jamais avec les strates.
- Provinces mises à part, les statistiques sont les mêmes partout. Le bruit a autant de dépressions fermées que de sommets ; seul le squelette du relief creuse des vallées, dans les montagnes. Les sédiments comblent une partie des dépressions ([dépôt](#height.deposition)), et le reste est laissé aux étapes d’écoulement de [Vallées et érosion](#topic:valleys) et de [Cours d’eau et lacs](#topic:rivers).
- Les crêtes sont une somme d’octaves de bruit repliées. Elles ne se ramifient pas comme de vraies lignes de partage des eaux.
- Le plateau continental est une rampe douce jusqu’au fond du bassin, sans vrai replat, ni rupture de pente nette, ni talus continental ; et le fond des océans n’a ni collines abyssales, ni zones de fracture, ni sédiments.

## Paramètres

### height.baseRelief

Hauteur des collines et des plateaux loin des limites de plaques : le relief que le bruit fait à lui seul, avant l’ajout de toute montagne. Les provinces calmes restent des plaines basses quelle que soit la valeur, puisqu’elles gardent peu du relief ; les provinces accidentées en utilisent l’essentiel. Ce réglage est indépendant des sommets : relever l’[altitude maximale](#height.maxElevation) rend les chaînes plus hautes mais laisse les hautes terres où elles sont, et il ne peut jamais dépasser ce maximum. Il fixe aussi l’ampleur du relief noyé d’où émergent les [îles côtières](#height.coastalIslands), et de combien un rift abaisse le sol.

### height.reliefVariation

Le contraste entre provinces calmes et accidentées. Une province calme ne garde qu’une part de la hauteur et des détails fins du relief, et ce réglage dit combien cette part est petite : à 1, les provinces les plus calmes sont des plaines presque plates ; à 0, toutes gardent le plein relief. Même à 0, les provinces décident encore où se forment les crêtes et les étages, et à quelle vitesse la terre s’élève depuis la côte : le terrain est alors uniforme en hauteur, mais pas en caractère. L’étendue des provinces se règle avec la [taille des provinces](#height.reliefScale).

### height.redistribution

Un exposant appliqué à la hauteur des terres, après le bruit et avant l’étagement. Au-dessus de 1, il rabaisse les hauteurs moyennes : les plaines s’élargissent et seul le relief le plus haut reste haut, si bien que les sommets se font rares. En dessous de 1, il relève les hauteurs moyennes, ce qui donne de hautes terres ondulées et de vastes plateaux. À 1, le bruit reste tel quel. Il ne façonne que les hautes terres, pas les chaînes qu’ajoutent les plaques.

### height.microRelief

De petites bosses et de petits creux à la surface des terres, hauts par défaut de quelques dizaines de mètres, plus marqués dans les plaines et nuls au rivage même. Ils ne font jamais que rehausser le sol. Dans une plaine, ils guident l’eau vers des vallées peu profondes où les ruisseaux se rassemblent en réseaux. Les provinces calmes perdent leurs octaves fines : sans microrelief, une plaine côtière est une rampe régulière, où l’eau descend en rangs de ruisseaux parallèles qui ne se rejoignent jamais. La largeur de ces formes est la [taille du microrelief](#height.microScale) ; voyez [Cours d’eau et lacs](#topic:rivers) pour ce qu’elles alimentent.

### height.reliefScale

La taille des provinces calmes et accidentées, en unités du monde. De petites valeurs donnent une mosaïque de plaines et de pays de collines de quelques degrés chacun ; de grandes valeurs donnent des bassins de basses terres et des blocs de hautes terres entiers, à l’échelle d’un continent. Les provinces sont grossières à dessein, trois octaves au plus, car elles décident du genre de terrain d’un lieu, non de son détail. Avec des plaques, les ceintures de soulèvement ajoutent leurs propres provinces accidentées partout où elles passent ([influence tectonique](#height.tectonicInfluence)).

### height.ridgeWeight

Fait passer des collines douces, issues du bruit fractal simple, à des crêtes vives, issues d’un bruit replié autour de zéro. Les crêtes ne se forment que là où la province est accidentée : le dosage est ce poids multiplié par la rudesse de la province, si bien que les plaines calmes restent arrondies quelle que soit la valeur. À 0, les hautes terres accidentées sont des collines arrondies ; à 1, ce sont des crêtes en lame de couteau et des ravins encaissés. Les crêtes des chaînes dues aux plaques viennent du même bruit de crêtes, quel que soit ce poids.

### height.terraceStrength

Taille les provinces calmes en plateaux à sommet plat, séparés par des ressauts abrupts, comme des mesas et des plateaux tabulaires. L’effet s’efface dans les provinces accidentées : les montagnes ne sont jamais étagées, et les chaînes et volcans des plaques, posés ensuite, restent lisses. À 0, il n’y a aucun étage ; à 1, le sol calme s’aligne entièrement sur ses niveaux. Leur nombre est le [nombre d’étages](#height.terraceSteps). Les étages sont taillés dans la hauteur des hautes terres avant la rampe côtière : ils s’amenuisent donc vers le rivage.

### height.terraceSteps

Le nombre de niveaux de plateau que fait l’étagement, répartis régulièrement sur toute la hauteur des hautes terres, du sol le plus bas au [relief des hautes terres](#height.baseRelief). Peu d’étages donnent quelques larges et hauts gradins ; beaucoup donnent un fin escalier de petits ressauts, qui se lit comme une texture plus que comme des plateaux. Ne compte que si l’[étagement](#height.terraceStrength) est supérieur à 0.

### height.warpStrength

Déplace le point où le bruit est lu : collines et chaînes n’ont plus l’air d’un simple bruit, elles se courbent, s’étirent et tourbillonnent. La valeur est à peu près le plus grand déplacement, en unités du monde. À 0, le relief a l’aspect rond et pâteux du bruit brut. Des valeurs modérées donnent des crêtes sinueuses et des vallées allongées. De grandes valeurs étalent le terrain en traînées marbrées. Le relief, les provinces et les bassins marins sont déplacés ensemble, mais pas le microrelief ni les ceintures des plaques. La taille des plis est l’[échelle de la distorsion](#height.warpScale).

### height.warpScale

La taille des plis que fait la distorsion de domaine, en unités du monde. De petites valeurs froissent finement le relief, comme du papier chiffonné ; de grandes valeurs font tourner des chaînes et des bassins entiers en larges courbes. À accorder avec la [distorsion](#height.warpStrength) : un déplacement bien plus grand que les plis eux-mêmes replie les formes sur elles-mêmes. Ne compte que si la distorsion est supérieure à 0.

### height.microScale

La largeur des bosses et des creux du [microrelief](#height.microRelief), en unités du monde (en degrés). La valeur par défaut, un degré, donne des bosses larges de quelques cellules à la résolution habituelle. Des valeurs plus petites donnent un grain plus fin, jusqu’à devenir trop fin pour que la grille le montre ; des valeurs plus grandes donnent de longues ondulations douces, qui commencent à passer pour des collines.

### height.coastFalloff

La distance sur laquelle la terre s’élève du rivage à sa pleine hauteur, en unités du monde. La rampe est plus longue dans les provinces calmes, jusqu’à 1,6 fois cette valeur, et plus courte dans les provinces accidentées, jusqu’à 0,4 fois : les côtes montagneuses s’élèvent vite, tandis que les plaines s’enfoncent à plat dans les terres. À terre, montagnes et volcans atteignent leur hauteur en une demi-rampe, si bien qu’une chaîne côtière peut se dresser près de la mer. De petites valeurs donnent des côtes abruptes ; de grandes valeurs, de larges plaines côtières basses.

### height.shelfWidth

La distance sur laquelle le fond marin descend du rivage au fond du bassin, en unités du monde. Des valeurs faibles donnent une eau profonde tout près de la côte, comme au Chili ; des valeurs élevées, de vastes mers peu profondes, comme autour de la mer du Nord ou de la Sibérie. Ce réglage fixe aussi où les fosses atteignent leur pleine profondeur, à la moitié de cette largeur, et la bande où peuvent surgir les [îles côtières](#height.coastalIslands), la moitié intérieure du plateau.

### height.maxDepth

La profondeur du fond de bassin le plus creux. Le fond varie entre environ un tiers de cette valeur et sa totalité, selon un bruit des bassins qui suit les réglages du bruit du terrain : bassins profonds et fonds moins creux alternent donc à travers l’océan. Les plaines abyssales de la Terre se trouvent entre 3 000 et 6 000 m. Les dorsales océaniques et les arcs insulaires rendent la mer moins profonde ; les fosses, dues à la [profondeur des fosses](#height.trenchDepth), descendent plus bas.

### height.noiseScale

La taille des plus grandes formes du bruit du terrain, en unités du monde : à peu près celle des ondulations de sa première octave. De grandes valeurs donnent des collines plus larges et des hautes terres plus étendues ; de petites valeurs, un relief plus serré et plus chargé. À ne pas confondre avec l’[échelle du bruit continental](#landMask.noiseScale), qui fixe la taille des terres elles-mêmes. Elle limite aussi le détail : les octaves fines doivent encore mesurer au moins deux cellules, et une petite échelle laisse donc de la place pour moins d’octaves.

### height.octaves

Le nombre de couches de détail qui s’ajoutent dans le bruit du terrain, chacune plus fine selon la [lacunarité](#height.lacunarity) et plus faible selon la [persistance](#height.persistence). Une seule octave donne des ondulations douces et sans traits ; les suivantes ajoutent des collines sur les collines et des ravines sur les pentes. Les provinces en utilisent trois au plus : en dessous de 3, elles se simplifient donc aussi. La grille impose un plafond : les octaves plus fines que deux cellules sont écartées, car elles n’ajouteraient que du crénelage, et le panneau Étapes le signale quand cela arrive. Celles du masque des terres sont les [octaves du bruit continental](#landMask.octaves).

### height.persistence

Le poids de chaque octave plus fine par rapport à la précédente. Des valeurs faibles laissent dominer les premières octaves, pour un sol doux et ondulé ; des valeurs élevées gardent aux octaves fines leur force, pour un sol rude et rocailleux. À la valeur par défaut de 0,5, avec une lacunarité de 2, chaque octave ajoute autant de pente. Les provinces calmes la diminuent encore : c’est ainsi qu’elles perdent leur détail fin et deviennent des plaines ([contraste du relief](#height.reliefVariation)). Celle du masque des terres est la [persistance du bruit continental](#landMask.persistence).

### height.lacunarity

La finesse de chaque octave par rapport à la précédente : à 2, sa longueur d’onde est la moitié de celle d’avant, d’où le nom d’octave. Des valeurs plus élevées creusent l’écart entre les échelles de détail, et le relief semble alors fait de quelques tailles de bosses bien distinctes, superposées ; proches de 1, elles donnent des octaves si semblables qu’elles se confondent. Des valeurs élevées atteignent aussi la limite de la grille en moins d’octaves. Celle du masque des terres est la [lacunarité du bruit continental](#landMask.lacunarity).
