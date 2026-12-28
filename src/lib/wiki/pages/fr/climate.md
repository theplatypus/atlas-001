<!-- Made from the English page 3a80b081875cd31a. -->

# Climat

## Dans le monde réel

Le climat d’une planète commence par la lumière de son étoile. En moyenne sur l’année, l’équateur reçoit environ 2,4 fois plus d’énergie par mètre carré que les pôles. Si chaque latitude se contentait de rayonner ce qu’elle absorbe, les tropiques seraient torrides et les pôles bien plus froids qu’ils ne le sont. Il n’en est rien, car l’atmosphère et les océans transportent vers les pôles une quantité de chaleur énorme, de l’ordre de cinq pétawatts aux latitudes moyennes, qui réduit l’écart ([NASA Earth Observatory : le bilan énergétique de la Terre](https://earthobservatory.nasa.gov/features/EnergyBalance)).

L’**inclinaison de l’axe**, ou obliquité, décide de la répartition de cette lumière. L’axe de la Terre penche de 23,4° par rapport à la perpendiculaire au plan de son orbite, ce qui crée les saisons et adoucit le contraste entre l’équateur et les pôles. C’est sur une planète sans inclinaison que ce contraste est le plus fort. Vers 54,7°, toutes les latitudes reçoivent autant de lumière sur l’année ; au-delà, les pôles en reçoivent plus que l’équateur ([Inclinaison de l’axe](https://fr.wikipedia.org/wiki/Inclinaison_de_l%27axe)). La forme de l’orbite compte aussi : son **excentricité** et la saison où la planète passe au plus près de son étoile (le **périhélie**) sont, avec l’inclinaison, les trois [paramètres de Milankovitch](https://fr.wikipedia.org/wiki/Cycles_de_Milankovitch), dont les cycles rythment les glaciations terrestres.

La glace refroidit encore les régions froides. La neige et la banquise renvoient la plus grande partie de la lumière qui les atteint, alors que l’océan libre l’absorbe presque toute : une latitude gelée perd donc davantage du peu de chaleur qu’elle reçoit. Cette [rétroaction glace-albédo](https://fr.wikipedia.org/wiki/R%C3%A9troaction_glace-alb%C3%A9do) explique pour beaucoup le froid des pôles.

L’air se refroidit en s’élevant, d’environ 6,5 °C par kilomètre en moyenne : c’est le **gradient d’altitude** ([Gradient thermique](https://en.wikipedia.org/wiki/Lapse_rate)). L’air humide se refroidit moins vite que l’air sec, car l’eau libère de la chaleur en se condensant. Voilà pourquoi des montagnes sont enneigées sous l’équateur, et pourquoi la limite des arbres est plus haute sur un versant humide que sur un versant sec.

La pluie dépend de deux choses : la quantité d’eau que contient l’air, et son mouvement, ascendant ou non. L’air chaud peut contenir bien plus d’eau que l’air froid, environ 7 % de plus par degré ([relation de Clausius-Clapeyron](https://fr.wikipedia.org/wiki/Formule_de_Clausius-Clapeyron)) : c’est la principale raison pour laquelle les tropiques sont humides et les pôles, des déserts. L’air qui monte se refroidit et son eau se condense ; l’air qui descend se réchauffe et s’assèche. L’atmosphère circule en trois cellules par hémisphère ([Circulation atmosphérique](https://fr.wikipedia.org/wiki/Circulation_atmosph%C3%A9rique)) :

- l’air monte à l’équateur, dans la zone de convergence intertropicale, la ceinture la plus arrosée de la Terre ;
- il redescend vers 30°, sous les anticyclones subtropicaux, là où s’étendent le Sahara, l’Arabie et l’arrière-pays australien ([Cellule de Hadley](https://fr.wikipedia.org/wiki/Cellule_de_Hadley)) ;
- il remonte vers 60°, le long du front polaire, qui amène les dépressions de la ceinture tempérée humide ;
- il redescend sur les pôles, qui sont secs.

Les vents de surface suivent ces cellules : alizés venus de l’est sous les tropiques, vents d’ouest aux latitudes moyennes, vents d’est polaires au-delà de 60°. L’air qui vient de la mer apporte de l’eau. Quand il rencontre une chaîne de montagnes, il est forcé de s’élever ([soulèvement orographique](https://fr.wikipedia.org/wiki/Soul%C3%A8vement_orographique)) et se déleste en pluie sur le versant au vent, puis redescend sec de l’autre côté. Il laisse là une [ombre pluviométrique](https://fr.wikipedia.org/wiki/Ombre_pluviom%C3%A9trique), comme celle de l’Atacama derrière les Andes ou du Grand Bassin derrière la Sierra Nevada.

![L’air humide venu de la mer s’élève au-dessus d’une chaîne, arrose le versant au vent et redescend sec du côté sous le vent](img/rain-shadow.svg 'Une ombre pluviométrique : le versant au vent est détrempé, le versant sous le vent est sec.')

Enfin, la mer tempère les saisons. L’eau emmagasine la chaleur dans une couche de surface brassée sur plusieurs dizaines de mètres, tandis que le sol ne se réchauffe et ne se refroidit que sur ses premiers mètres. À latitude égale, une côte a donc des hivers doux et des étés frais, et l’intérieur d’un continent des étés chauds et des hivers rigoureux : comparez la douceur des hivers de Dublin à ceux de Moscou ([Climat continental](https://fr.wikipedia.org/wiki/Climat_continental), [Climat océanique](https://fr.wikipedia.org/wiki/Climat_oc%C3%A9anique)).

### Pour aller plus loin

- [Global atmospheric circulations](https://www.noaa.gov/jetstream/global/global-atmospheric-circulations), NOAA JetStream.
- [Modèle climatique](https://fr.wikipedia.org/wiki/Mod%C3%A8le_climatique) : des modèles simples de bilan d’énergie, auxquels ressemble cette étape, jusqu’aux simulations complètes.
- [Classification de Köppen](https://fr.wikipedia.org/wiki/Classification_de_K%C3%B6ppen) : comment la température et les précipitations se combinent en types de climats.

## Comment procède le générateur

À partir des altitudes, l’étape **Climat** calcule plusieurs champs sur la grille de la carte : la température moyenne de l’année, celles de l’été et de l’hiver, la durée de la saison de croissance, les précipitations annuelles et l’évaporation potentielle, c’est-à-dire la quantité d’eau que l’air pourrait prendre en un an à un sol qui ne sécherait jamais. Elle donne aussi à chaque région ses moyennes. Ses résultats alimentent les [biomes](#topic:biomes) et le bilan d’eau des [cours d’eau et lacs](#topic:rivers).

**Température.**

1. L’ensoleillement annuel de chaque latitude se déduit de l’inclinaison de l’axe, par une formule exacte employée dans les modèles de bilan d’énergie.
2. L’étape calcule un profil de températures où chaque latitude absorbe ce que permettent sa lumière et son pouvoir réfléchissant. Les latitudes gelées sont rendues plus réfléchissantes : c’est une rétroaction glace-albédo à une dimension. Le transport de chaleur rapproche ensuite chaque latitude de la température moyenne de la planète, sans l’y amener tout à fait.
3. Le profil est calé sur la température moyenne que vous avez choisie, puis rendu un peu irrégulier par un léger bruit, pour que les isothermes ne soient pas des lignes droites. La température baisse enfin avec la hauteur, selon un gradient d’altitude plus faible là où l’air est humide.

**Pluie.**

1. L’air parcourt chaque parallèle dans le sens du vent dominant : vers l’ouest en dessous de 30°, vers l’est entre 30° et 60°, vers l’ouest au-delà. Tout près des pôles, où l’est et l’ouest n’ont plus de sens, on fait la moyenne de toutes les directions.
2. Au-dessus de l’eau, il se charge d’humidité, en se rapprochant de ce que l’air peut contenir à cette température.
3. Au-dessus des terres, il laisse tomber à chaque pas une part de ce qu’il porte, plus grande là où le terrain monte. Il perd de l’humidité en chemin, et bien davantage quand il s’élève plus haut que toutes les crêtes déjà franchies.
4. Un coefficient de pluie propre à chaque latitude, tiré de la circulation en trois cellules, crée les ceintures humides et sèches.
5. Des tourbillons étalent ensuite les précipitations d’une latitude à l’autre, et dans ce sens seulement, pour que deux lignes voisines ne gardent pas chacune leur propre histoire.
6. Quand [conserver l’humidité](#climate.conserveMoisture) est activé, l’air refait le parcours pour établir les précipitations et tient cette fois le compte de son eau. La pluie de chaque cellule est l’eau que l’air y perd ; la mer et les lacs ajoutent ce qui s’en évapore ; les terres rendent une partie de leur propre évaporation. Les températures, elles, s’en tiennent à la pluie du premier parcours.

**Évaporation.** Chaque mois reçoit une température, prise sur une courbe régulière entre le mois le plus froid et le plus chaud, et la durée du jour à sa latitude. La [formule de Thornthwaite](https://fr.wikipedia.org/wiki/%C3%89vapotranspiration_potentielle) les convertit en millimètres, et les douze mois sont additionnés. Un mois qui reste gelé n’ajoute rien.

**Saisons.**

1. Le même parcours mesure à quelle distance de la mer se trouve chaque lieu, dans le sens du vent.
2. La variation saisonnière de l’ensoleillement, où entrent l’excentricité de l’orbite et le périhélie, est amortie par la capacité thermique de la surface : grande pour l’océan, petite pour les terres, intermédiaire près des côtes.
3. On obtient ainsi un été et un hiver de part et d’autre d’une moyenne annuelle inchangée.

**Simplifications du modèle.** Ce n’est pas une simulation de l’atmosphère.

- Chaque ligne n’est parcourue qu’une fois, avec un vent fixe. La pression atmosphérique, les moussons, les courants marins, les nuages et le temps qu’il fait ne sont pas modélisés, et la pluie n’agit jamais en retour sur la température.
- La neige au sol n’éclaircit pas la surface. C’est pourquoi le cœur des continents est moins froid que la vraie Sibérie.
- Les lacs qui humidifient l’air sont prévus, et non lus sur la carte. L’étape qui les fixe a d’abord besoin du climat ; le climat les détermine donc par la même règle, à partir de la pluie qui tomberait s’il n’y avait pas de lacs. Sur un continent, les lacs de la carte peuvent couvrir une fois et demie la surface des lacs prévus, ou seulement la moitié.
- Au-dessus d’une mer chaude, on suppose que l’air peut contenir moins d’eau là où il descend, et c’est ce qui garde les régions subtropicales sèches. En réalité, l’air descendant coiffe une mince couche humide : c’est l’inversion des alizés.
- L’évaporation se calcule d’après la température et la durée du jour seules. En réalité, le vent et l’air sec l’augmentent : elle est donc sous-estimée dans les déserts chauds.
- Les vents ne soufflent que vers l’est ou vers l’ouest. Une chaîne orientée d’est en ouest ne projette aucune ombre pluviométrique, alors que sur Terre la pluie y arriverait par le nord ou par le sud.

## Paramètres

### climate.meanTemperature

La température moyenne de la planète au niveau de la mer, qui résume à elle seule la puissance de l’étoile et l’effet de serre. Elle réchauffe ou refroidit tous les lieux d’autant et ne touche pas aux contrastes : l’écart entre les latitudes, le refroidissement avec l’altitude et les saisons gardent leur ampleur. Celle de la Terre est d’environ 15 °C. Comme l’air plus chaud porte aussi plus d’eau, un monde chaud est plus humide.

### climate.axialTilt

L’angle dont penche l’axe de la planète. Il règle à la fois le contraste annuel entre l’équateur et les pôles et la force des saisons. À 0°, il n’y a pas de saisons et le contraste est le plus marqué. Les 23,4° de la Terre donnent des saisons modérées. À 54,7°, toutes les latitudes reçoivent autant de lumière sur l’année ; au-delà, les pôles sont en moyenne plus chauds que l’équateur, avec des saisons extrêmes. Associez une forte inclinaison à un fort [amortissement des saisons](#climate.seasonalDamping) pour que celles-ci restent vivables.

### climate.eccentricity

L’allongement de l’orbite : 0 est un cercle, et la Terre est à 0,0167. Sur une orbite excentrique, la planète est plus près de son étoile pendant une partie de l’année et avance alors plus vite : un hémisphère a un été court et intense et un long hiver, et l’autre l’inverse. La moyenne annuelle n’en est pas changée. L’effet dépend du [périhélie](#climate.perihelion).

### climate.perihelion

Le moment de l’année où la planète passe au plus près de son étoile, donné par un angle compté depuis l’équinoxe de printemps de l’hémisphère nord. À 270°, ce passage tombe au solstice d’hiver boréal, à peu près comme sur la Terre d’aujourd’hui (environ 283°) : les hivers du nord sont un peu plus doux et les étés du sud un peu plus ardents. À 90°, c’est l’inverse. Le périhélie n’a aucun effet sur une orbite circulaire.

### climate.heatTransport

La part du contraste entre latitudes que l’atmosphère et les océans effacent. À 0, chaque latitude a la température que lui donne sa propre lumière, avec des pôles gelés et un équateur brûlant. À 1, la température est la même sur toute la planète. Ajustée aux températures observées sur Terre selon la latitude, la valeur est proche d’un tiers. Une valeur plus basse étend les glaces polaires et les ceintures tropicales ; une valeur plus haute donne une planète tempérée d’un pôle à l’autre.

### climate.lapseRate

La vitesse à laquelle il fait plus froid en montant, pour un air d’humidité moyenne. L’étape la réduit dans l’air humide et l’augmente dans l’air sec, comme le fait la condensation en réalité : un versant au vent, bien arrosé, reste donc doux plus haut que le côté sec de la même crête. La moyenne terrestre est de 6,5 °C/km. Augmentez le gradient pour faire descendre la limite des neiges et celle des arbres, réduisez-le pour laisser les forêts monter plus haut.

### climate.microclimate

L’ampleur des écarts de température dus à la pente, à l’exposition et aux autres détails trop petits pour une cellule de la carte. À 0, la température dépend exactement de la latitude, de la hauteur et de la pluie : sur une montagne, les limites des biomes suivent les courbes de niveau en anneaux bien nets. Une valeur plus haute ajoute un motif fin qui rend ces limites irrégulières, comme le font en réalité les versants ensoleillés et les versants à l’ombre.

### climate.temperatureNoise

L’ampleur des irrégularités à grande échelle ajoutées aux bandes de latitude. Sans elles, les isothermes traversent la carte en lignes droites, et avec elles, sur terrain plat, les limites de la toundra, de la forêt et du désert. Quelques degrés, comme les écarts de la Terre à la symétrie des latitudes, suffisent à les courber de façon crédible. La taille du motif se règle avec l’[échelle du bruit de température](#climate.temperatureNoiseScale).

### climate.temperatureNoiseScale

La taille des irrégularités de température, en degrés de latitude et de longitude. De petites valeurs donnent une mosaïque de taches ; de grandes valeurs courbent les bandes en larges ondulations sur des milliers de kilomètres. Ce réglage ne compte que si le [bruit de température](#climate.temperatureNoise) est supérieur à zéro.

### climate.baseRainfall

La pluie que laisse tomber en un an, sur un terrain plat, un air saturé à 15 °C, avant que les ceintures de latitude et l’éloignement de la mer ne la corrigent. Elle fixe l’humidité générale du monde, et tous les autres paramètres de pluie s’y rapportent. L’air plus chaud porte davantage d’eau et l’air froid moins : les tropiques sont donc plus arrosés, et les côtes polaires plus sèches, que ce chiffre ne le laisse penser. Réduisez-la pour un monde plus sec, avec plus de déserts et de prairies ; augmentez-la pour plus de forêts et pour des [cours d’eau et lacs](#topic:rivers) mieux remplis.

### climate.circulationStrength

La vigueur des trois cellules de l’atmosphère, donc la netteté des ceintures humides et sèches. À 0, il n’y a pas de ceintures, et les précipitations ne dépendent que de la température et de l’éloignement de la mer. Les ceintures les plus humides reçoivent e^(2 × force) fois la pluie des plus sèches : avec la valeur par défaut, l’équateur et les régions de dépressions vers 60° sont environ trois fois plus arrosés que les déserts subtropicaux voisins de 30°. Augmentez-la pour des ceintures de déserts plus tranchées et des forêts tropicales plus humides.

### climate.orographicRainfall

La pluie supplémentaire qui tombe pour chaque kilomètre que l’air gravit. C’est elle qui détrempe les versants au vent et fait d’une chaîne côtière l’endroit le plus humide d’un continent. À 0, les montagnes ne reçoivent pas plus de pluie que les plaines, mais elles assèchent toujours l’air qui les franchit, par l’[assèchement orographique](#climate.orographicDrying). Ce réglage ne sert pas tant que [conserver l’humidité](#climate.conserveMoisture) est activé : la pluie d’un versant est alors l’eau que l’ascension prend à l’air, et c’est l’assèchement orographique qui la règle.

### climate.dryingPerDegree

La part de son humidité qu’une masse d’air perd pour chaque degré parcouru au-dessus des terres, plus ou moins grande selon que l’air y monte ou y descend. Une valeur plus haute rend l’intérieur des continents plus sec ; à 0, l’air traverse n’importe quel continent sans s’assécher, hormis ce que lui prennent les montagnes. Ce réglage va de pair avec l’[évaporation par degré](#climate.evaporationPerDegree), qui recharge l’air au-dessus de l’eau.

### climate.orographicDrying

L’humidité que l’air perd en plus pour chaque kilomètre gravi au-dessus de tout ce qu’il a franchi depuis la mer. C’est ce qui laisse une ombre pluviométrique derrière une chaîne. Seule compte la hauteur nouvelle : une fois l’air essoré par une première chaîne, une deuxième de même hauteur ne lui prend plus rien. Augmentez-le pour des déserts plus rudes derrière les montagnes. Quand [conserver l’humidité](#climate.conserveMoisture) est activé, l’eau que prend l’ascension tombe sur le versant : une valeur plus haute arrose alors aussi davantage le côté au vent.

### climate.evaporationPerDegree

La vitesse à laquelle l’air reprend de l’humidité en traversant l’eau. Avec une valeur haute, une mer même étroite suffit à recharger l’air : les îles et les côtes d’en face sont humides. Avec une valeur basse, il faut à l’air un vaste océan pour se refaire après la traversée d’un continent, et les mers intérieures donnent peu de pluie à leurs rivages.

### climate.moistureMixing

La distance, en degrés, sur laquelle les tourbillons brassent l’air entre les latitudes. Comme le vent parcourt chaque ligne de la carte séparément, deux lignes voisines peuvent se retrouver avec un air très différent dès que leurs terres diffèrent un peu ; sans brassage, cela se voit en minces traînées de pluie d’est en ouest. Un degré ou deux les font disparaître ; bien plus, et ce sont les vrais contrastes entre ceintures humides et sèches qui commencent à s’estomper.

### climate.conserveMoisture

Décide si l’air tient le compte de son eau. Activé, la pluie qui tombe en un lieu est exactement l’eau qu’y perd l’air qui passe, la mer et les lacs ajoutent ce qui s’en évapore, et les terres rendent une partie de leur pluie ([recyclage](#climate.recycling)). Un grand lac arrose alors les terres sous son vent, et une côte qui retient l’essentiel de la pluie en laisse moins à l’intérieur. Désactivé, la pluie et l’assèchement suivent deux taux distincts qui ne concordent pas forcément, comme dans les mondes créés avant ce réglage.

### climate.recycling

La part de l’eau évaporée des terres, de leur sol et de leurs plantes, qui retourne à l’air et retombe plus loin. À 0, toute la pluie d’un continent vient directement de la mer. Une valeur plus haute porte la pluie plus loin dans les terres, comme le fait la forêt amazonienne pour les régions situées à l’ouest. Ce réglage ne compte que si [conserver l’humidité](#climate.conserveMoisture) est activé.

### climate.evaporationModel

La façon dont l’étape calcule combien d’eau l’air pourrait prendre en un an à un sol humide. **Saisonnier** additionne les douze mois, chacun d’après sa propre température et la durée du jour : un lieu aux étés chauds perd plus d’eau qu’un lieu de même moyenne annuelle aux saisons peu marquées, et les mois sans dégel ne lui en prennent pas. **Température moyenne** ne lit que la moyenne de l’année, comme dans les mondes créés avant ce réglage. Plus d’évaporation, c’est moins d’eau dans les cours d’eau et des lacs plus petits, plus souvent fermés et salés.

### climate.seasonalDamping

La résistance de la planète aux écarts de température entre saisons, qui réunit le rayonnement vers l’espace et la chaleur emportée par l’atmosphère. Une valeur plus basse donne partout des saisons plus violentes, même sur les côtes ; une valeur plus haute les aplanit. C’est le pendant des capacités thermiques ([couche de mélange océanique](#climate.oceanHeatDepth), [inertie thermique des terres](#climate.landHeatDepth)), qui décident du retard d’un lieu sur l’ensoleillement et de la part de la variation qu’il ressent.

### climate.oceanHeatDepth

L’épaisseur d’eau de mer qui prend part au cycle des saisons : de quelques dizaines de mètres à une centaine sur Terre. Une couche épaisse varie peu et suit l’ensoleillement avec des mois de retard ; les océans et les côtes sous leur influence ont donc des saisons douces, qui culminent tard. Avec une couche mince, la mer suit les saisons presque d’aussi près que les terres.

### climate.landHeatDepth

La capacité thermique du sol et de l’air qui le surmonte, exprimée en épaisseur d’eau équivalente. Les terres retiennent peu de chaleur, si bien que leur température suit l’ensoleillement de près. De petites valeurs donnent à l’intérieur des continents des étés torrides et des hivers rigoureux ; avec de grandes valeurs, les terres se comportent davantage comme la mer.

### climate.maritimeReach

Jusqu’où, dans les terres, la mer adoucit les saisons, en degrés mesurés dans le sens du vent. Une côte où le vent arrive de la mer reste océanique sur cette distance, avant que le climat continental ne prenne le dessus ; une côte où le vent souffle vers le large est continentale presque jusqu’au rivage. Augmentez-la pour de larges franges océaniques comme celle de l’Europe de l’Ouest ; réduisez-la pour des contrastes marqués entre la côte et l’intérieur.
