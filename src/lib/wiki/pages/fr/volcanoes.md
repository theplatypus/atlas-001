<!-- Made from the English page abd806b323c3e58a. -->

# Volcans et îles

## Dans le monde réel

La plupart des volcans se dressent au bord des plaques tectoniques, mais certains s’élèvent en plein milieu, loin de toute limite. En 1963, J. Tuzo Wilson a proposé que les îles Hawaï se soient formées au passage de la plaque pacifique sur une source de chaleur fixe, loin en dessous d’elle ([USGS : Hotspots](https://pubs.usgs.gov/gip/dynamic/hotspots.html)). En 1971, W. Jason Morgan a suggéré que ces sources étaient des [panaches mantelliques](https://fr.wikipedia.org/wiki/Panache_mantellique), des colonnes de roche chaude montant des profondeurs du manteau ([Morgan 1971](https://doi.org/10.1038/230042a0)). Un volcan grandit au-dessus du panache, la plaque l’emporte et le coupe de son alimentation, puis un autre naît à sa place. Il en résulte une chaîne de volcans rangés par âge, active à un bout et éteinte sur le reste de sa longueur ([Point chaud](https://fr.wikipedia.org/wiki/Point_chaud_%28g%C3%A9ologie%29)).

La [chaîne sous-marine Hawaï-Empereur](https://fr.wikipedia.org/wiki/Cha%C3%AEne_sous-marine_Hawa%C3%AF-Empereur) en est l’exemple classique. Les volcans actifs se trouvent sur la grande île d’Hawaï, à son extrémité sud-est ; les îles sont de plus en plus vieilles vers le nord-ouest, puis laissent place à des monts sous-marins, et la chaîne tourne vers le nord pour devenir celle des monts sous-marins de l’Empereur, dont le plus ancien est daté de 81 millions d’années. Le coude de la chaîne marque un changement de direction de la plaque pacifique, il y a environ 47 millions d’années : le sillage d’un point chaud garde la trace des mouvements de sa plaque. Les volcans de points chauds peuvent être énormes : mesuré depuis sa base au fond de la mer, le [Mauna Kea](https://fr.wikipedia.org/wiki/Mauna_Kea) est plus haut que ne l’est l’Everest au-dessus du niveau de la mer.

Les volcans les plus vieux d’une chaîne sont plus bas, pour deux raisons. Autour d’un point chaud, la plaque est soulevée en un large bombement ; en s’éloignant, elle refroidit et s’enfonce : la profondeur du fond marin augmente à peu près comme la racine carrée de son âge ([Dorsale](https://fr.wikipedia.org/wiki/Dorsale_%28g%C3%A9ologie%29)). Pendant ce temps, la pluie et les vagues usent le volcan. Beaucoup de volcans éteints finissent en [monts sous-marins](https://fr.wikipedia.org/wiki/Mont_sous-marin) qui n’atteindront plus jamais la surface, et certains en [guyots](https://fr.wikipedia.org/wiki/Guyot_%28g%C3%A9ologie%29), des monts sous-marins au sommet plat, que les vagues ont raboté du temps où ils étaient des îles et qui se trouvent aujourd’hui loin sous l’eau. Dans les mers chaudes, le récif de corail qui pousse autour d’une île en train de s’enfoncer peut croître au même rythme : de récif frangeant, il devient récif-barrière, puis [atoll](https://fr.wikipedia.org/wiki/Atoll), comme Charles Darwin l’a proposé le premier.

![Une plaque qui passe au-dessus d’un panache mantellique fixe emporte une chaîne de volcans, d’autant plus bas qu’ils sont vieux, du volcan actif aux îles, aux monts sous-marins et au guyot](img/hotspot-track.svg 'Le sillage d’un point chaud : la plaque avance, le panache reste, et les volcans laissés derrière s’enfoncent en vieillissant.')

Une seconde sorte d’île volcanique naît là où des plaques se rencontrent. Quand deux plaques océaniques convergent, la plus dense s’enfonce sous l’autre dans une fosse. L’eau chassée de la plaque plongeante abaisse le point de fusion du manteau situé au-dessus, et le magma monte là où cette plaque atteint environ 120 km de profondeur : une ligne de volcans s’élève sur la plaque restée au-dessus, à quelque distance de la fosse ([Arc volcanique](https://fr.wikipedia.org/wiki/Arc_volcanique)). En pleine mer, ces volcans forment une chaîne d’îles incurvée, un [arc insulaire](https://fr.wikipedia.org/wiki/Arc_insulaire), comme les [îles Mariannes](https://fr.wikipedia.org/wiki/%C3%8Eles_Mariannes) ou les Aléoutiennes. Là où un océan s’enfonce sous un continent, le même processus élève plutôt un arc continental, comme les Andes ou la chaîne des Cascades.

Toutes les îles ne sont pas volcaniques. Les îles continentales, comme la Grande-Bretagne ou la Tasmanie, sont des morceaux de continent coupés par un détroit (voir [Terres et mers](#topic:land)). Et quand la mer monte sur une côte vallonnée, les sommets et les crêtes des collines deviennent des îles, et les vallées qui les séparent, des bras de mer : des vallées fluviales noyées, appelées [rias](https://fr.wikipedia.org/wiki/Ria_%28hydrographie%29), ou bien, là où les crêtes sont parallèles à la côte, les longues îles d’une côte dalmate, sur l’Adriatique ([Concordant coastline](https://en.wikipedia.org/wiki/Concordant_coastline)).

### Pour aller plus loin

- [Hawaiian Volcano Observatory](https://www.usgs.gov/observatories/hvo), USGS : les volcans du bout actif de la chaîne d’Hawaï.
- [Subduction](https://fr.wikipedia.org/wiki/Subduction) : ce que devient une plaque qui s’enfonce, et les volcans qu’elle alimente.
- [Île](https://fr.wikipedia.org/wiki/%C3%8Ele) : les sortes d’îles et la formation de chacune.

## Comment procède le générateur

Les îles ont quatre origines : les îles continentales, découpées par le masque des terres, et les volcans de points chauds, les volcans d’arc et le relief côtier noyé, qu’élève l’étape de l’altitude. Les volcans de points chauds et d’arc ont besoin des plaques décrites dans [Plaques et montagnes](#topic:plates). Cinq étapes interviennent, dans cet ordre :

1. **Masque des terres** détache des îles continentales au bout des terres émergées, avant que la moindre altitude existe (voir [Terres et mers](#topic:land) pour la façon dont les terres sont prévues).
2. **Tectonique** cherche où deux régions marines de plaques différentes convergent. Derrière chacune de ces limites, sur la plaque la moins dense, celle qui ne s’enfonce pas, elle place des volcans d’arc le long d’une ligne en retrait de la limite, bien espacés, à intervalles tirés au hasard ; la hauteur de chacun suit la force du rapprochement, avec une part de hasard.
3. **Points chauds** place les points chauds d’après la seule graine, répartis sur le monde et tenus à distance les uns des autres. Rien de ce que font les plaques ne les déplace, et vous pouvez en déplacer, en ajouter ou en retirer à la main.
4. **Relief intraplaque** trace le sillage de chaque point chaud. Toute plaque tourne autour d’un pôle ; en faisant tourner la position du point chaud autour du pôle de sa plaque, sur toute la durée de l’âge des sillages, on trouve où la plaque a emporté ce qui s’est formé au-dessus de lui. Le sillage s’arrête là où il quitte la plaque. L’étape élève un large bombement et un volcan actif au point chaud, puis des volcans plus vieux le long du sillage, à intervalles tirés au hasard, d’autant plus bas qu’ils sont vieux, avec une part de hasard.
5. **Altitude** convertit ces formes en mètres. À terre, un volcan se pose sur le terrain. En mer, il repose sur le fond ; avec les îles volcaniques activées, il perce la surface là où il est plus haut que l’eau n’est profonde. Près de chaque côte, les collines du terrain, prolongées sous la mer, peuvent émerger en îles côtières, qu’un chenal sépare alors de la terre voisine. Les îles de moins de deux cellules restent des hauts-fonds, juste sous la surface.

Chaque cellule d’île retient ce qui l’a le plus élevée : point chaud, arc ou relief côtier. Une île née à l’étape de l’altitude est une terre pour toutes les étapes suivantes, mais elle ne change pas le masque des terres et ne fait pas de sa région une terre.

**Simplifications du modèle.**

- Les points chauds sont parfaitement fixes et les plaques tournent à vitesse constante : chaque sillage est donc un seul arc régulier. Les vrais points chauds dérivent un peu, et les plaques changent de cap : le coude de la chaîne Hawaï-Empereur n’a pas d’équivalent ici.
- Les vieux volcans sont abaissés par une règle fixe, d’une part de leur hauteur qui croît comme la racine carrée de leur âge le long du sillage. La plaque ne refroidit pas et ne s’enfonce pas ; rien n’érode ces volcans, n’y fait pousser de récifs ni ne les rabote en guyots.
- Les volcans sont des cônes lisses. Là où deux se chevauchent, le plus haut l’emporte ; ils ne s’accumulent pas en volcan bouclier.
- Les volcans d’arc ne se forment que là où deux plaques océaniques se rencontrent. Là où un océan s’enfonce sous un continent, le générateur élève une chaîne de montagnes dans les terres, sans volcans distincts.
- C’est le masque des terres qui dit quelle croûte est océanique : une région en mer est océan, une région à terre est continent.
- Les îles côtières sont les sommets d’un bruit prolongé sous la mer, non un paysage de vallées qu’une mer montante aurait noyées : il n’y a donc pas de rias.

## Paramètres

### hotspots.count

Le nombre de points chauds sous les plaques. Chacun élève un volcan sur un large bombement et laisse, à mesure que sa plaque avance, un sillage de volcans plus vieux et plus bas ; en mer, ce sont des monts sous-marins, ou des îles là où le réglage [îles volcaniques](#height.hotspotIslands) les laisse émerger. Ils sont tirés uniformément sur toute la surface, tenus à distance les uns des autres, sous les terres comme sous les mers, et placés d’après la seule graine : changer les plaques ne les déplace donc pas. Avec les poignées des points chauds, vous pouvez les glisser, en ajouter un par Maj + clic ou en retirer un, et ces modifications survivent à un changement de nombre. Leur hauteur se règle avec le [relief des points chauds](#height.hotspotRelief), et la longueur de leurs sillages avec l’[âge des sillages](#intraplate.trackAge).

### height.hotspotRelief

La hauteur du volcan qu’élève un point chaud : à terre, au-dessus du terrain environnant ; en mer, au-dessus du fond marin. Il repose sur un bombement environ trois fois moins haut et bien plus large, et les volcans plus vieux du sillage sont plus bas à proportion. Comme celle des chaînes de montagnes, cette hauteur est modulée par l’[influence tectonique](#height.tectonicInfluence) : elle est entière à partir d’une influence d’un demi, et à 0 il n’y a aucun volcan de point chaud. Elle ne dépend pas de l’[altitude maximale](#height.maxElevation) : relever les plus hauts sommets ne relève pas les volcans, même si rien ne dépasse cette limite. Qu’un volcan en mer devienne ou non une île dépend de cette hauteur, comparée à la [profondeur maximale](#height.maxDepth) de la mer qui l’entoure.

### height.hotspotIslands

Laisse émerger les volcans de points chauds et d’arcs situés en mer. Le fond marin est posé d’abord, maintenu sous la mer comme toujours, puis le volcan est posé dessus : là où son cône est plus haut que l’eau n’est profonde, il perce la surface. Cela se produit au-dessus des bassins peu profonds, sur les dorsales qui rehaussent le fond, et au bout jeune d’une chaîne, où les volcans sont les plus hauts ; les plus vieux ou les plus profonds restent des monts sous-marins. Quand ce réglage est désactivé, les volcans rendent encore la mer moins profonde, mais aucun ne perce la surface. Les [îles côtières](#height.coastalIslands) ne dépendent pas de ce réglage.

### height.arcVolcanoes

La hauteur des volcans élevés derrière une fosse là où deux plaques océaniques convergent, sur la plaque qui ne s’enfonce pas. Chacun en reçoit une part, plus grande là où les plaques se rapprochent plus vite, avec un peu de hasard ; ils sont bien espacés, pour qu’un arc émerge en chapelet d’îles plutôt qu’en une longue crête. Avec les [îles volcaniques](#height.hotspotIslands) activées, ceux qui sont plus hauts que l’eau n’est profonde deviennent des îles ; sinon, ils forment une ligne de monts sous-marins. Cette hauteur est modulée par l’[influence tectonique](#height.tectonicInfluence) comme celle des chaînes ; à 0, il n’y en a aucun. L’emplacement de l’arc dépend des plaques, et sa distance à la fosse de la [largeur des ceintures](#tectonics.beltWidth).

### height.coastalIslands

La part du relief noyé au large d’une côte qui émerge en îles. Le générateur prolonge les collines du terrain sous la mer, sur la moitié intérieure de la [largeur du plateau continental](#height.shelfWidth), et laisse émerger leurs plus hauts sommets ; un chenal sépare ensuite chaque île de la terre voisine. À 0, il n’y en a aucune. Des valeurs plus élevées laissent passer des sommets plus bas, pour des îles plus nombreuses et plus grandes. Les provinces accidentées et les ceintures de montagnes actives se morcellent en archipels, tandis que les plaines côtières calmes en gardent peu. La hauteur que ces îles peuvent atteindre suit le [relief des hautes terres](#height.baseRelief), et le [contraste du relief](#height.reliefVariation) décide de la finesse que gardent leurs contours au large des côtes calmes.

### landMask.continentalIslands

La part des extrémités de terres émergées qu’un détroit coupe de leur terre d’origine, comme la Grande-Bretagne ou la Tasmanie. Une candidate est un groupe d’une à trois régions de terre situé sur la côte et relié au reste de sa terre émergée par un court isthme. Une terre émergée de trois régions ou moins garde ses extrémités, et une coupure ne divise jamais ce qui reste, ni n’en laisse moins qu’elle n’en prend. Chaque candidate tire son propre nombre de la graine : augmenter la part ne fait donc qu’ajouter des îles, et la même graine détache toujours les mêmes. Les régions détachées restent des terres. Il n’y a aucune île à 0, ni quand l’[influence des régions](#landMask.regionInfluence) est à 0, puisque les régions ne façonnent alors rien. Leur taille suit celle des régions, que fixe le [nombre de points de contrôle](#controlPoints.count).

### intraplate.trackAge

Jusqu’où remontent les sillages des points chauds, en millions d’années. Une plaque qui avance de 5 cm/an emporte un volcan à 50 km en un million d’années : des plaques rapides et des sillages anciens font donc de longues chaînes. Un sillage s’arrête plus tôt s’il atteint le bord de sa plaque ou du monde, et à 0, chaque point chaud n’a que son volcan actif. L’abaissement des vieux volcans se mesure à l’âge total des sillages : sur un sillage qui va jusqu’au bout, le plus vieux volcan finit à environ un quart de la hauteur du volcan actif, moins une part de hasard, quel que soit l’âge ; un sillage plus long étale la même descente sur plus de volcans. Modifier le mouvement d’une plaque, dans [Plaques et montagnes](#topic:plates), courbe les sillages qu’elle porte.

### landMask.straitWidth

La largeur du détroit entre une [île continentale](#landMask.continentalIslands) et sa terre d’origine, en unités du monde (en degrés) : elle ne change donc pas avec la [résolution de la grille](#height.resolution). Elle n’est jamais inférieure à deux cellules. Des détroits étroits donnent des îles qui touchent presque leur terre d’origine, comme la Grande-Bretagne au pas de Calais ; des détroits larges les placent loin en mer. Quelle que soit la largeur, aucun pont de terre ne subsiste : l’étape supprime tous ceux que feraient le bruit ou le découpage des côtes, et une région mise ensuite en terre à la main rétrécit le détroit sans jamais le fermer.
