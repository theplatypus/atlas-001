<!-- Made from the English page 104b881f9607e8a7. -->

# Plaques et montagnes

## Dans le monde réel

L’enveloppe rigide de la Terre, la lithosphère, est morcelée en sept ou huit grandes plaques et beaucoup de plus petites, portées par le manteau, chaud et lentement mobile, qui se trouve dessous ([Tectonique des plaques](https://fr.wikipedia.org/wiki/Tectonique_des_plaques)). Elles se déplacent de quelques centimètres par an : d’un à quatre au niveau de la dorsale médio-atlantique, à peu près la vitesse à laquelle poussent les ongles, jusqu’à seize environ pour la plaque de Nazca, au large de l’Amérique du Sud.

Une plaque rigide posée sur une sphère ne peut pas avancer en ligne droite. Tout mouvement qui lui est possible est une rotation autour d’un axe passant par le centre de la Terre ; cet axe perce la surface au **pôle d’Euler** de la plaque, et ce pôle, avec une vitesse de rotation, suffit à décrire entièrement le mouvement ([Reconstitution des plaques tectoniques](https://fr.wikipedia.org/wiki/Reconstitution_des_plaques_tectoniques)). Les points éloignés du pôle sont les plus rapides ; ceux qui en sont proches bougent à peine. La vitesse à laquelle deux plaques se rencontrent, et même la direction, changent donc le long d’une seule et même limite.

Ce qui se passe à une limite dépend du mouvement relatif des deux plaques et de la croûte que porte chaque côté ([USGS : Understanding plate motions](https://pubs.usgs.gov/gip/dynamic/understanding.html)) :

- **Convergence, océan contre continent.** La lithosphère océanique, plus dense que la lithosphère continentale, s’enfonce dessous : c’est la subduction. Une fosse profonde se forme au large et une chaîne volcanique s’élève sur le continent : la fosse du Pérou-Chili et les Andes ([Convergence](https://fr.wikipedia.org/wiki/Convergence_%28g%C3%A9ologie%29)).
- **Convergence, océan contre océan.** La plaque la plus froide et la plus dense s’enfonce sous l’autre. Une fosse se forme là où elle ploie, et une chaîne de volcans incurvée, un [arc insulaire](https://fr.wikipedia.org/wiki/Arc_insulaire), s’élève sur la plaque restée au-dessus. La fosse des Mariannes, dont le point connu le plus profond est à environ 10 935 m, s’étend devant les îles Mariannes ([Fosse des Mariannes](https://fr.wikipedia.org/wiki/Fosse_des_Mariannes)). Un plancher océanique vieux et froid s’enfonce plus bas qu’un jeune : la fosse du Pérou-Chili, où plonge une plaque jeune, n’a que 7 à 8 km de profondeur environ ([Fosse océanique](https://fr.wikipedia.org/wiki/Fosse_oc%C3%A9anique)).
- **Convergence, continent contre continent.** Aucun des deux côtés ne s’enfonce facilement : la croûte se plisse et s’épaissit pour former les plus hautes chaînes de la Terre, comme l’Himalaya, qui s’élève depuis 65 millions d’années ([Orogenèse](https://fr.wikipedia.org/wiki/Orogen%C3%A8se)).
- **Divergence, en mer.** Un nouveau plancher océanique surgit le long d’une dorsale océanique, dont la crête se trouve en général à environ 2 600 m de profondeur, à peu près 2 000 m au-dessus des parties les plus profondes du bassin voisin ([Dorsale](https://fr.wikipedia.org/wiki/Dorsale_%28g%C3%A9ologie%29)).
- **Divergence, à terre.** Un continent qui s’étire s’affaisse le long d’une vallée centrale, souvent flanquée d’épaulements surélevés, comme dans le rift est-africain ([Rift](https://fr.wikipedia.org/wiki/Rift)).
- **Coulissement.** Les plaques qui frottent l’une contre l’autre le long d’une faille transformante créent peu de relief : la faille de San Andreas en est l’exemple le plus connu à terre ([Faille transformante](https://fr.wikipedia.org/wiki/Faille_transformante)).

Les montagnes ne tiennent qu’en partie grâce au soulèvement lui-même. La croûte épaissie flotte sur le manteau plus dense grâce à une racine légère, comme un iceberg ; à mesure que l’érosion use une chaîne, celle-ci remonte un peu, et s’érode encore ([Isostasie](https://fr.wikipedia.org/wiki/Isostasie)).

Quand le soulèvement s’arrête, l’érosion l’emporte. Les Appalaches sont nées d’une série d’orogenèses commencée il y a environ 480 millions d’années, et elles ont été aussi hautes que les Alpes ; après quelque 240 millions d’années d’usure, leur point culminant, le mont Mitchell, atteint 2 037 m ([Appalaches](https://fr.wikipedia.org/wiki/Appalaches)). L’Oural s’est élevé lors d’une collision qui a duré près de 90 millions d’années, de la fin du Carbonifère au début du Trias, et il est remarquablement bien conservé pour son âge ([Oural](https://fr.wikipedia.org/wiki/Oural)). De telles chaînes marquent souvent une **suture**, la couture le long de laquelle deux anciennes plaques se sont soudées ([Suture](https://en.wikipedia.org/wiki/Suture_%28geology%29)). Les océans s’ouvrent et se referment sans cesse, selon ce que l’on appelle le [cycle de Wilson](https://fr.wikipedia.org/wiki/Cycle_de_Wilson) : les plaques d’aujourd’hui ne sont que la dernière génération, et leurs continents portent les cicatrices des précédentes.

### Pour aller plus loin

- [This Dynamic Earth](https://pubs.usgs.gov/gip/dynamic/dynamic.html), l’introduction de l’USGS à la tectonique des plaques.
- [Liste de plaques tectoniques](https://fr.wikipedia.org/wiki/Liste_de_plaques_tectoniques), avec les plaques majeures, les mineures, les microplaques et le modèle PB2002 de Peter Bird.
- [Subduction](https://fr.wikipedia.org/wiki/Subduction) : pourquoi les plaques océaniques s’enfoncent, et ce qui en naît.

## Comment procède le générateur

L’étape **Masque des terres** a déjà décidé où sont les terres et les mers ([Terres et mers](#topic:land)). Les plaques viennent ensuite et composent avec ce trait de côte au lieu de le créer. Quatre étapes élèvent alors les montagnes.

**Plaques.** Les régions sont regroupées en plaques.

1. Des régions de départ, une par plaque, sont tirées au hasard mais éloignées les unes des autres.
2. Toutes les plaques s’étendent en même temps à partir de leur région de départ, de voisine en voisine, en commençant par le pas le moins coûteux. Chaque plaque grandit à son propre rythme, tiré au hasard, et chaque pas coûte un peu plus ou un peu moins, au hasard aussi : les plaques ont donc des tailles différentes et des contours déchiquetés, qui suivent les limites des régions. Franchir une côte coûte plus cher, selon l’[affinité avec les côtes](#plates.coastAffinity).
3. Une plaque dont la surface compte au moins 35 % de terres est dite continentale, les autres océaniques.
4. Chaque plaque reçoit un pôle d’Euler, placé au hasard sur la sphère, et une vitesse de rotation qui déplace son centre de 2 à 10 cm/an, comme les plaques de la Terre. Elle reçoit aussi un rang de densité au hasard. La vitesse et le cap d’une plaque se modifient à la main, et toutes les étapes suivantes en tiennent compte.

**Tectonique.** Pour chaque paire de régions voisines situées sur des plaques différentes, l’étape calcule la vitesse de chaque plaque à leur limite, d’après sa rotation. Elle décompose ensuite la différence entre les deux : à quelle vitesse les plaques se rapprochent, et à quelle vitesse elles coulissent. Sur la carte, un tronçon de limite est tracé comme convergent ou divergent quand au moins 35 % de son mouvement relatif est frontal, et comme transformant sinon.

Le soulèvement ne dépend pas de ces étiquettes, qui changeraient d’un coup : il est dosé selon les vitesses et atteint sa pleine force à 6 cm/an de rapprochement ou d’écartement. Une limite qui devient oblique passe ainsi peu à peu de la chaîne à la faille, au lieu de s’arrêter net. Les vitesses sont moyennées le long de la limite sur la moitié d’un espacement de régions, si bien qu’une chaîne varie aussi doucement que la rotation des plaques. La croûte de chaque côté dépend simplement de la région, terre ou mer, et c’est elle qui détermine le profil en travers de la limite :

- deux continents qui se heurtent élèvent une seule large chaîne, des deux côtés de la limite ;
- un océan qui rencontre un continent creuse une fosse côté mer et élève une chaîne côté terre, en retrait à l’intérieur ;
- deux océans qui se heurtent creusent une fosse du côté de la plaque au rang de densité le plus élevé et dressent derrière elle un arc sur l’autre plaque, avec les cônes distincts des [volcans d’arc](#height.arcVolcanoes) ;
- un continent qui s’ouvre s’affaisse en une vallée de rift entre des épaulements bas ;
- un océan qui s’ouvre se bombe en dorsale océanique ;
- des plaques qui coulissent n’élèvent qu’une crête basse.

Les largeurs découlent de la [largeur des ceintures](#tectonics.beltWidth). Le long de chaque ceinture, un bruit lent hausse certains tronçons en massifs et en abaisse d’autres en cols. Le résultat est un champ de soulèvement, positif dans les chaînes, les dorsales et les arcs, négatif dans les fosses et les rifts.

**Relief intraplaque.** Outre les points chauds de [Volcans et îles](#topic:volcanoes), cette étape fait croître sur les mêmes régions un second jeu de plaques, plus ancien, avec ses propres régions de départ et sans égard pour les côtes. Leurs limites sont les sutures, et elles traversent les continents d’aujourd’hui. Le long de celles-ci, à terre seulement, l’étape pose de larges chaînes, qu’un bruit morcelle en tronçons séparés, de sorte que la plus grande partie d’une suture est faite de vides ; elles s’effacent là où se dresse déjà une ceinture active.

**Altitude.** Le soulèvement devient des mètres. À terre, une chaîne ajoute aux hautes terres de [Texture du terrain](#topic:terrain) jusqu’à la différence entre l’[altitude maximale](#height.maxElevation) et le [relief des hautes terres](#height.baseRelief). Le soulèvement est accentué : les chaînes se dressent au cœur de la ceinture et retombent en contreforts, et il faut à peu près les collisions les plus fortes pour atteindre la pleine hauteur. Les crêtes et les cols d’une chaîne viennent du même bruit de crêtes que les hautes terres ; même à plein soulèvement, une crête atteint donc entre la moitié environ et la totalité de cette hauteur. Les chaînes s’élèvent vite depuis le rivage, en moins de la moitié de la distance que fixe la pente côtière. Les rifts abaissent le sol, mais jamais sous la mer. En mer, dorsales et arcs rendent l’eau moins profonde, et les fosses ajoutent la [profondeur des fosses](#height.trenchDepth). Le long des sutures, les vieilles chaînes prennent la [hauteur des chaînes anciennes](#height.ancientRelief), avec des crêtes arrondies plutôt que vives. Rien ne dépasse l’altitude maximale.

L’étape **Squelette du relief**, qui passe avant **Altitude** et part des mêmes règles de terrain, façonne ces montagnes à terre : à l’intérieur de son domaine, l’altitude retenue est celle du squelette, dont les vallées et les crêtes sont taillées dans les chaînes ([Vallées et érosion](#topic:valleys)).

**Simplifications du modèle.** C’est un instantané du mouvement des plaques, pas une simulation.

- Rien ne bouge au fil du temps. Le soulèvement dépend de la vitesse à laquelle les plaques se rencontrent aujourd’hui, non de la durée de leur collision : une collision lente mais très ancienne donne une chaîne basse.
- Les terres et les mers viennent d’abord, et les plaques s’y adaptent. Sur Terre, les continents sont là où se trouve la croûte continentale, et cette croûte voyage avec sa plaque. Ici, la croûte d’une limite dépend seulement de la région voisine : terre ou mer.
- De deux plaques océaniques, celle qui s’enfonce est désignée par un rang tiré au hasard, non par l’âge et la température du plancher océanique.
- Les plaques sont rigides et ne font que tourner. Il n’y a ni microplaques, ni déformation à l’intérieur d’une plaque, ni limites qui se rompent ou se déplacent d’un bond.
- Les hauteurs sont une formule du soulèvement. Il n’y a ni épaisseur de croûte, ni isostasie, ni rebond.
- Les plaques anciennes sont un jeu tiré au hasard, sans lien avec les plaques d’aujourd’hui : ce n’est pas le passé qui y aurait mené.

## Paramètres

### plates.plateCount

Le nombre de plaques qui regroupent les régions. Plus de plaques, c’est plus de limites, donc plus de chaînes de montagnes, de fosses, de dorsales et de rifts, avec des plaques plus petites et des limites plus rapprochées. Peu de plaques donnent un monde de vastes intérieurs calmes et une poignée de longues ceintures ; beaucoup donnent une mosaïque serrée de chaînes courtes. Un nouveau monde part d’un nombre adapté à sa taille, environ 15 pour une planète entière, et ce nombre ne peut jamais dépasser celui des régions ([nombre de points de contrôle](#controlPoints.count)). La taille des plaques varie d’elle-même, puisque chacune grandit à un rythme tiré au hasard.

### plates.coastAffinity

À quel point les limites de plaques préfèrent longer les côtes. Pendant que les plaques grandissent, passer de la terre à la mer, ou l’inverse, coûte jusqu’à quatre fois plus que rester du même côté. À 0, les plaques ignorent le trait de côte : leurs limites coupent les continents, et les collisions élèvent des chaînes loin dans les terres. Des valeurs élevées gardent chaque continent sur une seule plaque et placent plus de limites au rivage, où elles élèvent des chaînes côtières comme les Andes et creusent des fosses au large. Ce réglage change aussi le nombre de plaques dites continentales, puisqu’il faut pour cela 35 % de terres.

### height.tectonicInfluence

À quel point les plaques façonnent les terres. Ce réglage a deux effets. Les chaînes, les volcans de points chauds, les volcans d’arc et les chaînes anciennes grandissent avec lui jusqu’à la moitié de l’influence, où ils atteignent leur pleine hauteur ; à 0, il n’y a aucune montagne, seulement le [relief des hautes terres](#height.baseRelief). Sur toute son étendue, il fixe aussi la part des plaques, plutôt que du bruit, dans le choix des terrains accidentés, la profondeur à laquelle descendent fosses et rifts, et de combien dorsales et arcs rehaussent le fond de la mer. Au-dessus d’un demi, il ne change donc plus la hauteur des chaînes, mais détache plus nettement les ceintures de plaines calmes et aplanies.

### height.maxElevation

Hauteur des plus hauts sommets, atteinte seulement là où les plaques se heurtent le plus fort et où le bruit des crêtes est au plus haut. C’est aussi un plafond que rien ne dépasse. Relever cette valeur rend les chaînes plus hautes, pas les plaines : ce qu’ajoute une chaîne est l’écart entre cette altitude et le [relief des hautes terres](#height.baseRelief), si bien que les hautes terres gardent leur hauteur. Les volcans de points chauds et les chaînes anciennes ont leur propre hauteur et ne la suivent pas non plus. Le plus haut sommet de la Terre approche 8 850 m, mais peu de chaînes s’en approchent.

### tectonics.beltWidth

La largeur des ceintures de montagnes, des fosses, des dorsales et des rifts, en espacements de régions, c’est-à-dire la distance habituelle entre les centres de deux régions voisines. Des ceintures étroites donnent des chaînes abruptes, dressées comme des murs, et des fosses en forme de fente ; des ceintures larges donnent de vastes massifs montagneux et des dorsales en pente douce. L’influence d’une limite s’étend jusqu’à trois largeurs de ceinture. Ce réglage fixe aussi la distance entre un arc insulaire et sa fosse. Les chaînes anciennes le long des sutures ont leur propre largeur, la [largeur des sutures](#intraplate.sutureWidth).

### height.trenchDepth

La profondeur qu’une fosse de subduction de pleine force ajoute sous le fond marin environnant, à proportion de l’[influence tectonique](#height.tectonicInfluence). Les fosses se forment du côté qui s’enfonce, là où un océan rencontre un continent, ou bien sur la plus dense de deux plaques océaniques ; elles sont les plus profondes là où les plaques se rapprochent le plus vite. Une fosse commence au pied du plateau continental : elle atteint sa pleine profondeur à la moitié de la [largeur du plateau continental](#height.shelfWidth) depuis le rivage, si bien qu’une fosse collée à la côte est moins profonde. Comme elle s’ajoute au fond du bassin, les fosses les plus creuses descendent sous la [profondeur maximale](#height.maxDepth).

### intraplate.olderPlateCount

Le nombre de plaques du cycle antérieur. Là où elles se sont heurtées, de vieilles chaînes usées traversent les continents d’aujourd’hui, sur les sutures qui les séparent. Ces plaques sont formées à part, à partir des mêmes régions, avec leurs propres tirages et sans égard pour les côtes : leurs limites passent donc n’importe où, quoi qu’en dise l’[affinité avec les côtes](#plates.coastAffinity). Plus de plaques anciennes, c’est plus de sutures, donc plus de chaînes anciennes. Comme pour le [nombre de plaques](#plates.plateCount), un nouveau monde part d’un nombre adapté à sa taille. À 1, il n’y a pas de suture, donc pas de chaîne ancienne.

### intraplate.sutureWidth

Jusqu’où les chaînes anciennes s’étendent de part et d’autre d’une suture, en espacements de régions. Une chaîne ancienne est large : à une demi-largeur de la suture, elle garde plus de la moitié de sa hauteur. Des valeurs faibles donnent de minces crêtes qui suivent les coutures ; des valeurs élevées, de hautes terres ondulées qui peuvent se confondre là où les sutures sont proches. C’est l’équivalent de la [largeur des ceintures](#tectonics.beltWidth) pour les limites actives.

### height.ancientRelief

Hauteur des vieilles chaînes usées le long des sutures, là où les plaques d’un cycle antérieur se sont heurtées, comme les Appalaches ou l’Oural. Leurs crêtes sont arrondies, tirées du bruit des collines plutôt que de celui des crêtes, et elles ne se dressent jamais qu’à terre. Une suture est faite pour l’essentiel de vides entre des chaînes séparées, et près d’une ceinture active, la vieille chaîne cède la place à la nouvelle. Cette hauteur est modulée par l’[influence tectonique](#height.tectonicInfluence) comme celle des chaînes, mais ne suit pas l’[altitude maximale](#height.maxElevation) ; à 0, il n’y en a aucune.
