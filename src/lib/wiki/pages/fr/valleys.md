<!-- Made from the English page 80eb7422488b68a5. -->

# Vallées et érosion

## Dans le monde réel

Une chaîne de montagnes est ce qui reste d’une lutte entre deux forces : le soulèvement tectonique, qui élève la roche, et l’érosion, qui l’use. L’essentiel de cette usure revient à l’eau courante. Un cours d’eau creuse son lit d’autant plus vite qu’il porte plus d’eau et que sa pente est plus forte. Les géomorphologues le résument par la [loi de puissance fluviale](https://en.wikipedia.org/wiki/Stream_power_law), E = K·A^m·S^n : la vitesse d’érosion croît comme une puissance de la surface drainée en amont, A, et de la pente du chenal, S. Les cours d’eau qui semblent en équilibre avec le soulèvement donnent un rapport m/n d’environ un demi. Là où soulèvement et incision s’équilibrent, la chaîne cesse de grandir et garde sa forme, tandis que la roche continue de monter à travers elle.

L’eau ne creuse pas au hasard. Chaque vallée draine un bassin versant délimité par une [ligne de partage des eaux](https://fr.wikipedia.org/wiki/Ligne_de_partage_des_eaux), la crête de part et d’autre de laquelle l’eau s’en va d’un côté ou de l’autre, et les vallées se rejoignent en arbres. Ces arbres ont des proportions régulières, les mêmes sur tous les continents :

- la longueur du plus long cours d’eau d’un bassin croît comme la surface de ce bassin élevée à une puissance un peu inférieure à 0,6 : c’est la [loi de Hack](https://fr.wikipedia.org/wiki/Loi_de_Hack). En grandissant, les bassins deviennent donc relativement plus longs et plus étroits ;
- les cours d’eau se classent selon l’[ordre de Horton-Strahler](https://fr.wikipedia.org/wiki/Nombre_de_Strahler) : deux cours d’eau d’ordre 1 se réunissent en un cours d’eau d’ordre 2, deux de ceux-ci en un cours d’eau d’ordre 3, et ainsi de suite. Chaque ordre compte moins de cours d’eau que l’ordre inférieur, selon un rapport de bifurcation compris entre 3 et 5 pour la plupart des cours d’eau britanniques ;
- dans les montagnes plissées, la structure de la roche guide l’eau : de longues vallées suivent les bandes tendres dans le sens de la chaîne, et de courts affluents descendent à angle droit des crêtes de roche dure. C’est le [réseau en treillis](https://fr.wikipedia.org/wiki/R%C3%A9seau_de_drainage_%28g%C3%A9omorphologie%29) des Appalaches, par opposition au réseau ramifié, dit dendritique, des roches homogènes.

Un cours d’eau creuse une [vallée en V](https://fr.wikipedia.org/wiki/Vall%C3%A9e) : il scie la roche au fond, et les versants s’éboulent de chaque côté jusqu’à la plus forte pente qu’ils peuvent tenir. La glace agit autrement. Au-dessus de la [limite des neiges](https://fr.wikipedia.org/wiki/%C3%89tage_nival), il tombe chaque année plus de neige qu’il n’en fond ; elle se tasse en glaciers, qui descendent jusqu’à un terrain assez chaud pour les faire fondre. Le gain en haut et la perte en bas forment le [bilan de masse](https://fr.wikipedia.org/wiki/Bilan_de_masse_d%27un_glacier) du glacier. Un glacier remplit toute sa vallée et en racle les parois autant que le fond. Il laisse une [vallée en U](https://fr.wikipedia.org/wiki/Vall%C3%A9e_glaciaire), ou auge : un fond large et plat entre des parois raides et droites. À la différence de l’eau, la glace n’est pas tenue de suivre la pente de son lit ; elle peut donc creuser des cuvettes des centaines de mètres plus bas que la vallée en aval. Ce [surcreusement](https://fr.wikipedia.org/wiki/Ombilic_glaciaire) laisse des bassins qui se remplissent de lacs une fois la glace partie et, là où l’auge atteint la mer, un [fjord](https://fr.wikipedia.org/wiki/Fjord).

La roche arrachée ne disparaît pas. Les cours d’eau l’emportent sous forme de graviers, de sable et de vase, et la déposent partout où ils ralentissent. Là où une vallée raide débouche sur une plaine, le cours d’eau étale sa charge en [cône alluvial](https://fr.wikipedia.org/wiki/C%C3%B4ne_de_d%C3%A9jection). Dans un [bassin fermé](https://fr.wikipedia.org/wiki/Endor%C3%A9isme), tout reste sur place et le fond s’aplanit. Ce qui atteint une mer peu profonde s’accumule en [delta](https://fr.wikipedia.org/wiki/Delta_%28hydrologie%29), une terre nouvelle que le cours d’eau traverse en plusieurs bras.

Un bassin qui se remplit d’eau déborde par le point le plus bas de son pourtour, et l’eau qui s’en échappe approfondit cette entaille, ce qui vide le lac en partie ou en totalité. Cela peut être soudain : il y a environ 17 000 ans, le lac Bonneville, bien plus vaste que l’actuel Grand Lac Salé dont il occupait le bassin, rompit le barrage naturel de Red Rock Pass et déversa une crue gigantesque dans la vallée de la Snake River ([crue de Bonneville](https://en.wikipedia.org/wiki/Bonneville_flood)).

Déterminer où va l’eau sur une carte est un problème en soi. Sur un modèle d’altitude en grille, la réponse classique consiste à envoyer l’eau de chaque cellule vers celle de ses huit voisines où la pente est la plus forte : c’est la méthode D8 d’[O’Callaghan et Mark (1984)](https://doi.org/10.1016/S0734-189X%2884%2980011-0). Les creux sans issue arrêtent cette eau ; on commence donc par les combler jusqu’au niveau où ils déborderaient. L’algorithme [Priority-Flood](https://doi.org/10.1016/j.cageo.2013.04.024) (Barnes, Lehman et Mulla, 2014) le fait en une seule passe : il inonde le terrain vers l’intérieur à partir des exutoires, en commençant par les plus bas, et peut laisser une pente infime à travers chaque creux comblé, pour que l’eau sache encore de quel côté aller.

### Pour aller plus loin

- [Braun et Willett (2013)](https://doi.org/10.1016/j.geomorph.2012.10.008), la résolution implicite et rapide de la loi de puissance fluviale qu’utilise le squelette du relief.
- [Processus fluviaux](https://en.wikipedia.org/wiki/Fluvial_processes) : comment les cours d’eau érodent, transportent et déposent les sédiments.
- [Cirque glaciaire](https://fr.wikipedia.org/wiki/Cirque_glaciaire), l’amphithéâtre qu’un glacier creuse à la tête d’une vallée, et [lac glaciaire](https://fr.wikipedia.org/wiki/Lac_glaciaire), le lac qui le remplit.

## Comment procède le générateur

Les vallées naissent de quatre étapes. Le **Squelette du relief** décide où passent les vallées et les crêtes des montagnes, et à quelle profondeur les vallées sont creusées. L’étape **Altitude** fait de ce squelette un terrain. L’étape **Écoulement** cherche ensuite où va l’eau sur la grille enregistrée, et l’étape **Lacs et débits** décide quels creux contiennent un lac et jusqu’où leur trop-plein en a entaillé le bord. Les plaines n’ont pas de squelette : leur relief vient de la [texture du terrain](#topic:terrain).

**Le squelette du relief.**

1. L’étape couvre les terres montagneuses, c’est-à-dire partout où le soulèvement des plaques, les chaînes anciennes ou les volcans de points chauds élèveraient le sol de plus de 400 m, plus une marge. Elle y sème des points, plus serrés dans les plus hautes montagnes, autant que le permet le [budget de points](#skeleton.pointBudget).
2. Elle calcule un premier climat sur les montagnes telles qu’elles sont avant toute vallée, avec le modèle et les réglages mêmes du [climat](#topic:climate), sur une grille dont les cellules font environ 100 km de large. L’étape du climat proprement dite ne peut s’exécuter qu’une fois le relief terminé.
3. Sur ces points, elle fait tourner un modèle d’évolution du relief. Le soulèvement élève chaque point en proportion de ce que les montagnes y ajouteraient, et l’eau courante l’use selon la loi de puissance fluviale, d’après la racine carrée de l’eau qu’il draine et la pente vers le point suivant en aval. L’eau se mesure à la surface drainée, qui compte davantage là où la pluie du premier climat ruisselle le plus, selon l’[érosion par la pluie](#skeleton.rainErosion). Le modèle avance de 24 pas implicites, à la manière de Braun et Willett, et recalcule tous les quatre pas vers où chaque point se draine. L’[alignement sur la chaîne](#skeleton.strikeAlignment) permet aux grands cours d’eau d’éroder plus facilement dans le sens d’une chaîne qu’en travers.
4. Le modèle donne la disposition des vallées et des crêtes, mais pas leur profondeur en mètres. Le lit de chaque vallée est ensuite abaissé d’une part de la hauteur des montagnes au-dessus des hautes terres qui les portent, part que règle l’[érosion](#skeleton.erosion) : la part entière près du débouché de la vallée, moins vers sa tête. Les lits sont enfin abaissés là où il le faut, pour qu’aucun ne remonte vers l’aval.
5. La glace creuse les vallées dont le terrain se trouve près de la limite des neiges ou au-dessus : l’altitude où la neige et la fonte du premier climat s’équilibrent, la neige d’une année étant la pluie des mois de gel, et chaque jour de dégel faisant fondre 6 mm de glace par degré au-dessus de zéro. Quand la [limite des neiges](#skeleton.snowline) est réglée sur Latitude, elle ne dépend que de la latitude. La glace s’accumule au-dessus de cette limite, descend l’arbre des vallées et fond en dessous. Là où elle est passée, le lit est abaissé en proportion de la racine carrée de la quantité de glace, jamais sous 200 m d’altitude ni à plus de 500 m sous le lit situé en aval. Là où un glacier se termine, le lit reste où il était, si bien qu’un bassin peut s’ouvrir derrière. La quantité de glace passée est enregistrée sur chaque vallée, pour lui donner la forme d’une auge.
6. Les vallées qui drainent plus qu’une petite surface sont enregistrées en arbres d’ancres, et les crêtes sont tracées le long des lignes de partage entre leurs bassins versants, avec au plus 60 000 ancres en tout.

Le squelette est comparé aux chaînes réelles sur des mondes d’étalonnage fixes : la longueur des vallées suit la loi de Hack avec un exposant compris entre 0,5 et 0,62, chaque ordre de Strahler compte trois à cinq fois moins de vallées que l’ordre inférieur, et les vallées sortent d’une chaîne rectiligne à l’intervalle régulier que Hovius (1996) a mesuré pour les chaînes de montagnes linéaires.

**L’altitude.** Dans les montagnes, l’altitude se déduit du squelette. Chaque vallée et chaque crête est une courbe lisse qui passe par ses ancres, et que l’[irrégularité](#skeleton.variation) fait dévier entre elles. Le terrain s’élève jusqu’aux lignes de crête, et chaque vallée l’abaisse jusqu’à son lit : un fond qui s’élargit avec la surface drainée, deux versants façonnés indépendamment, avec leurs éperons et leurs ravines, et un chenal peu profond qui serpente au fond. Là où la glace est passée, le fond est plus large et les versants ne se redressent que plus loin, mais plus raides, en U. Au bord des montagnes, ce relief se fond dans celui des plaines. En zoom rapproché, neuf passes supplémentaires d’érosion selon la loi de puissance fluviale entaillent les montagnes de ravines plus fines, et toute pente encore supérieure à 45° s’éboule.

**Les sédiments.** La roche arrachée aux montagnes descend ensuite les vallées, comme le règle le [dépôt](#height.deposition).

1. Chaque cellule des montagnes fournit une part de la roche que ses vallées ont perdue. Cette roche suit vers l’aval le même drainage que les cours d’eau.
2. Un cours d’eau peut transporter davantage là où il a plus d’eau et une pente plus forte. Quand la pente s’adoucit, il ne peut plus porter toute sa charge et en dépose une partie, ce qui rehausse le sol : au pied des montagnes, cela forme des cônes. Entre les versants d’une vallée, un cours d’eau transporte bien plus qu’en terrain ouvert, si bien que les vallées restent creusées.
3. Un creux fermé garde tout ce qui lui parvient, jusqu’au niveau où il déborderait. La plupart en reçoivent trop peu pour se combler.
4. Ce qui atteint la mer construit un lobe de terre nouvelle, haut de 3 m au plus et avancé de six cellules au plus au large de la côte, sauf si l’eau a plus de 120 m de profondeur. Le reste se perd dans les grands fonds. Un lobe ne ferme jamais le chenal qui entoure une île.

**L’écoulement.**

1. Les vallées du squelette sont gravées dans une copie de l’altitude : chaque cellule de la grille que traverse une vallée est abaissée au niveau du lit de cette vallée, pour que l’eau puisse suivre des vallées plus étroites qu’une cellule.
2. Les creux sont comblés par l’algorithme Priority-Flood, en laissant la pente que fixe la [pente de comblement](#flow.fillEpsilon). La mer et, si vous le voulez, le bord du monde ([écoulement au bord du monde](#flow.drainAtBorder)) servent d’exutoires.
3. Chaque cellule de terre envoie son eau vers la voisine plus basse où la pente est la plus forte, chaque pente ayant d’abord été un peu brouillée par l’[errance](#flow.wander). Là où une vallée du squelette mène à une cellule située plus loin en aval, l’eau prend plutôt ce chemin.
4. Le nombre de cellules situées en amont s’additionne au fil de la descente : c’est l’accumulation, dont partent les [cours d’eau et lacs](#topic:rivers).
5. En terrain ouvert, tant qu’il s’est rassemblé moins que la [surface de naissance d’un chenal](#flow.channelArea), l’eau s’étale vers toutes les voisines plus basses au lieu de suivre la plus forte pente : largement sur les pentes douces, et presque entièrement vers la voisine la plus pentue au-delà de 10 m par km ([écoulement diffus](#flow.diffuseFlow)). Les creux comblés, les vallées du squelette et les chenaux envoient toujours leur eau dans une seule direction.

L’étape **Lacs et débits** place ensuite un lac dans chaque creux comblé qui retient de l’eau, comme l’explique la page de ce thème. Un lac qui déborde voit son bord entaillé par l’[érosion des seuils](#water.sillErosion) et s’établit au niveau de l’entaille.

**Simplifications du modèle.** Il ne s’agit pas d’une simulation de l’érosion au fil du temps.

- Sur la grille enregistrée, seules les montagnes ont des vallées creusées. Les cours d’eau des plaines coulent sur le relief du terrain lui-même, et leurs vallées n’apparaissent qu’en zoom rapproché, creusées le long des cours d’eau tracés.
- Le modèle d’évolution du relief ne sert qu’à trouver où passent les vallées. Leur profondeur vient d’une formule proportionnelle à la hauteur des montagnes, afin que les plus hauts sommets gardent l’altitude réglée.
- Les sédiments sont déposés en une fois, sur les montagnes achevées, et non au fil de leur usure. Seul un vingtième environ de la roche arrachée est conservé, car l’essentiel aurait depuis longtemps gagné les grands fonds marins, et les cours d’eau n’entaillent plus jamais ces dépôts sur la grille enregistrée.
- Toute la roche a la même dureté, à l’exception de la structure orientée dans le sens des chaînes que représente l’alignement sur la chaîne.
- La glace ne suit que les vallées : les basses terres ne portent donc jamais d’inlandsis. Elle vient en outre du climat actuel, et non d’une ère glaciaire passée. Le climat qui façonne les montagnes n’est pas recalculé une fois leurs vallées creusées.
- La glace ne creuse jamais sous 200 m d’altitude : les auges ne sont donc jamais envahies par la mer pour devenir des fjords. Les côtes à fjords viennent plutôt du [découpage des côtes](#landMask.coastRoughness).
- Une fois rassemblée dans un chenal, l’eau ne va plus que vers une seule voisine. Le bord d’un lac est entaillé une seule fois, par une formule, au lieu de s’user avec le temps.

## Paramètres

### skeleton.erosion

Profondeur à laquelle l’eau courante creuse les vallées sous les crêtes. À 1, le lit d’une vallée principale, près de son débouché, est creusé d’environ deux tiers de la hauteur qui sépare la surface des montagnes des hautes terres qui les portent ; les têtes de vallées le sont moins. Chaque unité de plus enlève les deux tiers de ce qui reste : environ 89 % à 2 et 96 % à 3, pour des gorges profondes entre des crêtes en lame de couteau. À 0, aucune vallée n’est creusée et les chaînes restent telles que le soulèvement les a élevées, en longs renflements lisses. L’érosion abaisse les vallées plutôt que les crêtes : les plus hauts sommets, que fixe l’[altitude maximale](#height.maxElevation), changent peu.

### skeleton.glaciation

À quel point les glaciers creusent les vallées qui montent près de la limite des neiges ou au-dessus, limite que le paramètre [Limite des neiges](#skeleton.snowline) tire du climat ou de la latitude seule. Là où la glace est passée, les vallées deviennent de larges auges aux parois raides, et là où un glacier s’est terminé, son lit est abaissé derrière un verrou, ce qui laisse un bassin où un lac peut se loger. Des valeurs plus élevées creusent plus profond, jusqu’à 500 m sous le lit en aval, mais jamais sous 200 m au-dessus du niveau de la mer. Au-dessus de 1, les auges s’approfondissent encore, mais ne s’élargissent plus. À 0, les vallées restent telles que l’eau les a creusées. Les montagnes qui n’atteignent jamais la limite des neiges ne changent pas ; les chaînes tropicales ont donc besoin d’une [altitude maximale](#height.maxElevation) élevée pour porter des glaciers. Les bassins ainsi formés gardent mieux leurs lacs quand l’[érosion des seuils](#water.sillErosion) est faible.

### height.deposition

Part de la roche arrachée aux montagnes par les cours d’eau qui se redépose sur les terres et le long des côtes. À 1, il s’en dépose à peu près autant que sur Terre : des cônes là où les vallées sortent des montagnes, des fonds plats dans les bassins fermés, et des lobes de terre nouvelle à l’embouchure des cours d’eau qui en transportent assez. Des valeurs plus élevées recouvrent davantage de terrain. À 0, rien ne se dépose. Les cartes **Sédiments** et **Terres de delta** montrent où la roche est allée. C’est le [bassin versant des deltas](#rivers.deltaCatchment) qui décide si les cours d’eau se divisent en bras sur un lobe ; à 0, il n’y a pas de delta.

### skeleton.snowline

Ce qui décide où la glace s’accumule. Avec **Climat**, un glacier croît là où il tombe en un an plus de neige qu’il n’en fond : une chaîne humide porte donc plus de glace qu’une chaîne sèche à la même latitude, et une planète plus froide en a davantage partout. Avec **Latitude**, la glace s’accumule au-dessus d’une limite des neiges qui ne dépend que de la latitude, environ 600 m aux pôles et 5 200 m à l’équateur, quel que soit le climat, comme dans les mondes créés avant l’existence de ce réglage.

### skeleton.rainErosion

Poids de la pluie dans la profondeur des vallées. À 1, le pouvoir érosif d’un cours d’eau vient de l’eau qui ruisselle de son bassin versant : le côté arrosé d’une chaîne est donc creusé plus profondément que le côté sec. Cette pluie est celle d’un premier climat grossier, calculé avant que les vallées soient creusées. À 0, ce pouvoir ne vient que de la surface drainée, qu’elle soit humide ou sèche.

### skeleton.strikeAlignment

À quel point la direction d’une chaîne oriente ses vallées. L’augmenter facilite l’érosion des grands cours d’eau dans le sens de la chaîne plutôt qu’en travers, tandis que les petits ruisseaux descendent toujours tout droit les flancs ; le soulèvement se ride aussi en plis parallèles. Il en résulte le réseau en treillis des montagnes plissées : de longues vallées dans le sens de la chaîne, alimentées à angle droit par de courts affluents. À 0, l’eau ignore la direction de la chaîne et les vallées se ramifient comme un arbre. Vers 0,2, les vallées sortent d’une chaîne rectiligne à des intervalles d’environ la moitié de sa demi-largeur, l’espacement observé dans les chaînes linéaires réelles ; à partir de 0,35 environ, elles se drainent toutes dans le sens de la chaîne.

### skeleton.variation

De combien les vallées et les crêtes dévient entre leurs ancres. Chaque courbe passe toujours exactement par ses ancres, et les déviations s’amortissent jusqu’à s’annuler à chacune. Ce même réglage rend aussi irréguliers, d’un bout à l’autre, la largeur des fonds et des versants des vallées et la hauteur des crêtes. À 0, chaque vallée et chaque crête est une spline lisse passant par ses ancres, d’aspect trop net et artificiel ; des valeurs plus élevées donnent les tracés irréguliers et coudés des vraies vallées de montagne.

### flow.wander

Liberté de l’eau à choisir entre des descentes presque équivalentes. Avant le choix de la voisine la plus pentue, chaque pente est multipliée par un facteur aléatoire fixe, compris entre un demi et un et demi quand le réglage est à 1 ; une descente un peu plus douce l’emporte donc parfois. L’eau ne va jamais que vers une cellule plus basse : elle finit toujours par s’évacuer. À 0, elle suit toujours la plus forte pente, ce qui donne, sur un versant régulier, des rangées de ruisseaux parallèles qui ne se rencontrent jamais ; des valeurs plus élevées les laissent errer et se réunir en réseaux ramifiés. Dans les montagnes, l’eau suit les vallées du squelette partout où elles mènent plus bas : l’errance compte donc surtout dans les plaines et les collines. Les peignes de ruisseaux qu’elle évite se voient surtout quand le [bassin versant minimal](#rivers.minCatchment) est petit.

### flow.diffuseFlow

À quel point l’eau s’étale en terrain doux avant de se rassembler en chenal. À 1, chaque cellule de terrain ouvert envoie son eau à toutes ses voisines plus basses, les plus pentues en recevant davantage : les plaines se drainent alors en larges nappes qui se rassemblent en cours d’eau. Sur les pentes fortes, presque toute l’eau suit la plus forte pente, quel que soit le réglage. À 0, chaque cellule s’écoule partout vers une seule voisine. Les vallées des montagnes et les creux n’étalent jamais leur eau.

### flow.channelArea

Surface de terrain qu’il faut pour former un chenal. L’eau cesse de s’étaler dès que cette surface se draine par un même endroit, et coule à partir de là en un seul filet. De petites valeurs font naître les chenaux près des lignes de partage des eaux ; de grandes valeurs laissent de larges nappes sur les plaines. Aucun cours d’eau ne naît sur moins de terrain que cela, même là où le [bassin versant minimal](#rivers.minCatchment) le permettrait. Ce réglage ne compte que si l’[écoulement diffus](#flow.diffuseFlow) est supérieur à 0.

### water.sillErosion

Profondeur à laquelle l’eau qui déborde d’un bassin en a entaillé le bord. L’entaille croît comme la racine carrée du trop-plein : elle atteint ce nombre de mètres pour un débit équivalant à cent cellules, si bien qu’un lac alimenté par un grand cours d’eau est abaissé davantage. Le lac s’établit alors au niveau de l’entaille, et un creux moins profond qu’elle se vide et ne garde pas de lac. Un bassin fermé, dont le lac évapore tout ce qui lui parvient, n’est jamais entaillé. Des valeurs plus faibles conservent des lacs plus nombreux et plus grands ; à 0, tout bassin qui déborde est plein à ras bord. Ce réglage agit de concert avec la [glaciation](#skeleton.glaciation), dont les bassins profonds résistent à de grandes entailles, et avec l’[influence du climat](#water.climateInfluence) et les [pertes en chemin](#water.channelLoss), qui décident de la quantité d’eau qui déborde.

### flow.fillEpsilon

Pente laissée à travers chaque creux comblé, en mètres par cellule, pour que l’eau le traverse encore. Le comblement élève un creux au niveau de son exutoire le plus bas ; sans pente, la surface comblée serait parfaitement plane, et l’eau n’y trouverait aucune voisine plus basse où aller. La valeur par défaut est d’un centième de mètre, assez pour donner une direction sans changer le terrain. À 0, chaque pas monte encore de la plus petite quantité qu’une altitude puisse représenter, de sorte que l’eau s’évacue toujours. Des valeurs plus grandes font monter sensiblement la surface comblée des creux étendus, et effacent les vraies bosses du terrain plus petites que cette pente. C’est un réglage technique, qu’il est rarement utile de changer.

### flow.drainAtBorder

Indique si l’eau peut quitter la carte par son bord, et pas seulement gagner la mer. Activé, la carte se comporte comme une fenêtre ouverte sur un territoire plus vaste : les cours d’eau peuvent sortir par le bord, et les terres basses de la bordure s’y drainent. Désactivé, la carte est un monde clos : chaque goutte doit atteindre la mer ou finir dans un lac, et les terres basses de la bordure deviennent un bassin qui peut en contenir un. Une planète n’a pas de bord : ce réglage n’y change donc rien. Il ne concerne que l’étape Écoulement : le squelette du relief laisse toujours ses vallées sortir par un bord qui ne se referme pas sur lui-même.
