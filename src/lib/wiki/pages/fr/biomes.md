<!-- Made from the English page 9d67fe4811f89a48. -->

# Biomes

## Dans le monde réel

Un [biome](https://fr.wikipedia.org/wiki/Biome) est une vaste communauté de plantes et d’animaux façonnée par un même climat : toundra, taïga, savane, forêt tropicale humide. L’idée est que des climats semblables font pousser partout une végétation de même allure, quelles que soient les espèces présentes : les cactus des déserts américains et les euphorbes succulentes des déserts africains ne sont pas apparentés, mais ils se ressemblent parce qu’ils résolvent le même problème.

Deux chiffres suffisent presque à prédire le biome d’un lieu : la chaleur qu’il y fait et l’eau qu’il reçoit. C’est exactement sur ces deux facteurs, la température moyenne et les précipitations de l’année, que l’écologue américain [Robert Whittaker](https://fr.wikipedia.org/wiki/Robert_Harding_Whittaker) a classé les biomes. Le graphique des biomes du monde qu’il a tracé sur ces deux axes, dans son manuel _Communities and Ecosystems_, est encore largement reproduit. Il forme à peu près un triangle : les lieux chauds vont du désert à la forêt tropicale humide, mais les lieux froids ne sont jamais très arrosés, car l’air froid contient peu d’eau (voir [Climat](#topic:climate)).

[Leslie Holdridge](https://fr.wikipedia.org/wiki/Syst%C3%A8me_des_zones_de_vie_de_Holdridge) a publié en 1947 un système plus fin, révisé en 1967. Il emploie la **biotempérature**, une température calculée sur la saison de croissance, avec les précipitations et le rapport entre l’évapotranspiration potentielle et les précipitations ; on le dessine d’ordinaire en hexagones dans un cadre triangulaire. Ce troisième axe a son importance : l’[évapotranspiration](https://fr.wikipedia.org/wiki/%C3%89vapotranspiration), c’est-à-dire l’eau que l’évaporation et les plantes rendent à l’air, augmente avec la température. Les mêmes 300 mm de pluie gardent humide la toundra arctique et font d’une plaine tropicale un désert.

La [classification de Köppen](https://fr.wikipedia.org/wiki/Classification_de_K%C3%B6ppen) a été conçue par un botaniste autour des grands types de végétation. Ses limites méritent d’être connues, car elles s’appuient sur les saisons plutôt que sur la moyenne annuelle :

- **Calotte glaciaire** là où la moyenne de tous les mois est inférieure à 0 °C ; **toundra** là où celle du mois le plus chaud est comprise entre 0 et 10 °C. Ce seuil de 10 °C pour le mois le plus chaud tient lieu de [limite des arbres](https://fr.wikipedia.org/wiki/Limite_des_arbres) vers les pôles, au-delà de laquelle les étés sont trop courts et trop frais pour eux. Du point de vue physiologique, la limite des arbres suit une moyenne d’environ 6 °C pendant la saison de croissance.
- Les climats **continentaux**, avec leur forêt boréale ou [taïga](https://fr.wikipedia.org/wiki/Ta%C3%AFga), se distinguent des climats tempérés par le mois le plus froid : moins de 0 °C, ou de −3 °C dans le tracé d’origine de Köppen. Ce qui sépare une forêt de chênes d’une forêt d’épicéas, c’est la rigueur de l’hiver, et non la moyenne de l’année.
- Les climats **arides** se définissent par un seuil qui s’élève avec la chaleur : 20 mm par degré de température moyenne annuelle, plus un supplément quand la pluie tombe en été. En dessous de la moitié du seuil, c’est le désert ; entre la moitié et le seuil entier, la [steppe](https://fr.wikipedia.org/wiki/Steppe) semi-aride.

Les vraies limites entre biomes ne sont pas des lignes. La zone où deux communautés se rencontrent et se mêlent est un [écotone](https://fr.wikipedia.org/wiki/%C3%89cotone), et elle peut être large : dans le nord-ouest du Canada, la transition entre forêt et toundra s’étend en moyenne sur 145 km environ, avec des arbres rabougris le long des cours d’eau et dans les endroits abrités, et de la toundra ouverte entre eux. Le climat n’explique pas tout non plus. Le sol, le feu, les herbivores, l’histoire et les humains déplacent tous ces limites, et une carte des biomes montre en général la [végétation naturelle potentielle](https://fr.wikipedia.org/wiki/V%C3%A9g%C3%A9tation_naturelle_potentielle), celle qui pousserait sans intervention humaine, plutôt que les champs et les villes qui s’y trouvent vraiment.

### Pour aller plus loin

- [Mission: Biomes](https://earthobservatory.nasa.gov/biome), NASA Earth Observatory : un tour des grands biomes et de leurs climats.
- [Zones de vie de Holdridge](https://fr.wikipedia.org/wiki/Syst%C3%A8me_des_zones_de_vie_de_Holdridge) : la classification qui ajoute l’évapotranspiration à la température et à la pluie.
- [Écorégion](https://fr.wikipedia.org/wiki/%C3%89cor%C3%A9gion) : la division plus fine des terres, fondée sur les espèces, qu’emploient les cartes de protection de la nature.

## Comment procède le générateur

Deux étapes produisent les biomes. **Biomes** classe chaque cellule et chaque région d’après le climat ; **Carte des biomes** trace le résultat en formes vectorielles pour la carte. Toutes deux s’exécutent après **Climat**, et ce sont les seules que les paramètres des biomes font refaire : décaler les biomes ne touche ni à la température, ni à la pluie, ni aux cours d’eau.

**Classement.** L’étape **Biomes** lit quatre champs du climat pour chaque cellule : la température moyenne de l’année, celles du mois le plus chaud et du mois le plus froid, et les précipitations annuelles. L’altitude dit si une cellule est à terre ou en mer. L’étape suit alors une courte liste de règles, proche du diagramme de Whittaker, sauf pour les climats froids, repris de Köppen :

1. **Mer.** L’eau est de la banquise si son mois le plus froid est en dessous de −2 °C, de l’océan sinon.
2. **Pas d’été.** Une terre dont le mois le plus chaud reste en dessous de 0 °C est une calotte glaciaire.
3. **Pas de saison assez chaude pour les arbres.** Quand le mois le plus chaud est en dessous de 10 °C, la limite des arbres, la terre est de la toundra, ou un désert froid si elle est sèche. « Sèche » se juge ici à un seuil qui s’élève de 20 mm par degré du mois le plus chaud, sans descendre sous 30 mm, dans l’esprit du seuil d’aridité de Köppen : l’Arctique, froid et sec, reste ainsi de la toundra au lieu de compter comme un désert.
4. **Hivers froids.** Là où le mois le plus froid est en dessous de −3 °C, la forêt est boréale : désert froid sous la moitié de ce même seuil de sécheresse, prairie jusqu’au seuil, taïga au-dessus.
5. **Tempéré.** Sinon, quand la moyenne annuelle est inférieure à 20 °C : désert sous 250 mm, prairie sous 600 mm, forêt tempérée sous 1 400 mm, forêt humide tempérée au-delà.
6. **Tropical.** Quand la moyenne annuelle dépasse 20 °C : désert sous 250 mm, savane sous 700 mm, forêt tropicale sèche sous 1 800 mm, forêt tropicale humide au-delà.

![Un graphique des précipitations annuelles selon la température moyenne annuelle, divisé entre les onze biomes terrestres du générateur](img/whittaker.svg 'Les biomes terrestres du générateur sur les axes de Whittaker, tracés d’après ses propres règles, avec un été et un hiver pris à 10 °C de part et d’autre de la moyenne annuelle. D’autres saisons déplacent les limites froides. Contrairement au graphique d’origine de Whittaker, qui est un triangle, chaque combinaison a son biome, même celles, froides et humides, que le climat produit rarement.')

L’altitude ne fait pas l’objet d’une règle à part. Le climat refroidit déjà les hauteurs par le [gradient d’altitude](#climate.lapseRate) : une montagne passe donc d’elle-même à la toundra puis à la glace, à la hauteur où son été devient trop frais, et ses biomes ne peuvent jamais contredire sa température.

**Régions.** Chaque région de terre prend le biome terrestre qui couvre la plus grande part de ses terres, compté sur les cellules à l’intérieur de son polygone et pondéré par le terrain que couvre chacune, puisque les cellules n’ont pas toutes la même taille. Une région sans terre à compter, en mer, est classée d’après son climat moyen. Quand les [limites des biomes](#biomes.shapes) suivent les régions, ce choix est reporté sur chaque cellule de terre : la carte, les détails d’un lieu et tout le reste s’accordent alors pour que les biomes ne changent qu’aux limites des régions.

**Tracé.** L’étape **Carte des biomes** transforme ce champ de catégories en formes lisses. Chaque biome devient un score, sa part des terres à courte distance, et son contour est tracé là où ce score égale celui du plus fort des autres biomes : les voisins se rejoignent sans vide ni recouvrement. Les biomes terrestres débordent un peu sur la mer, et l’eau tracée par **Trait de côte** les recouvre, ce qui arrête chaque biome exactement au rivage. Les taches trop petites pour le lissage disparaissent de la carte mais restent dans le champ des biomes. Les paramètres de cette étape sont à la page [Tracé de la carte](#topic:drawing).

**Simplifications du modèle.** C’est une table de correspondance, pas un écosystème.

- Les limites sont des seuils nets. Il n’y a pas d’écotones : une cellule est de la forêt ou de la toundra, jamais un état intermédiaire.
- Les précipitations ne sont rapportées à l’évaporation que dans les climats froids. Dans les climats tempérés et tropicaux, le seuil du désert est fixé à 250 mm, que le lieu soit doux ou torride.
- La saison des pluies ne compte pas. Il n’y a ni maquis méditerranéen, avec ses étés secs, ni forêt de mousson distincte des autres forêts tropicales sèches.
- Le sol, le feu, le pâturage et les humains n’interviennent pas : la carte est celle de la végétation naturelle potentielle.
- Les cours d’eau et les lacs n’arrosent pas leurs rives. Un grand cours d’eau qui traverse un désert reste dans le désert, sans ruban de verdure sur ses bords.
- Il y a treize biomes, dont onze sur terre. Les montagnes n’ont pas de biome alpin à elles : elles empruntent aux pôles la toundra et la glace.

## Paramètres

### biomes.temperatureBias

S’ajoute à la température avant le choix des biomes, sans changer le climat lui-même. Le décalage est le même pour la moyenne annuelle, le mois le plus chaud et le mois le plus froid : c’est tout le cycle des saisons qui se déplace. Une valeur positive repousse la limite des arbres vers les pôles et vers les sommets, réduit les calottes glaciaires, la toundra et la banquise, et laisse les biomes tropicaux s’étendre au-delà de leurs latitudes habituelles. Une valeur négative fait l’inverse. Comme le seuil de sécheresse des climats froids s’élève avec la chaleur de l’été, réchauffer une côte polaire sèche peut changer sa toundra en désert froid. Pour changer le climat lui-même, avec sa pluie et ses cours d’eau, utilisez plutôt la [température moyenne](#climate.meanTemperature).

### biomes.moistureBias

S’ajoute aux précipitations annuelles avant le classement, en millimètres, tandis que le climat et les cours d’eau gardent la vraie valeur. Une valeur positive donne un monde plus luxuriant, une valeur négative un monde plus sec. Comme c’est une quantité fixe et non une proportion, elle compte surtout là où la pluie est rare : deux cents millimètres peuvent changer un désert en prairie, mais déplacent à peine la limite entre forêt tropicale sèche et forêt tropicale humide. Pour un monde réellement plus humide, avec des [cours d’eau et lacs](#topic:rivers) mieux remplis, augmentez plutôt les [précipitations de base](#climate.baseRainfall).

### biomes.shapes

Où passent les limites des biomes. « Cellule par cellule », la valeur par défaut, classe chaque cellule d’après son propre climat : les biomes suivent les isothermes et les précipitations où qu’elles aillent, et une montagne montre des anneaux de forêt, de toundra et de glace. « Suivre les régions » donne à chaque région le biome de la plus grande part de ses terres : les biomes ne changent qu’aux limites des régions, ce qui convient aux cartes où chaque région doit avoir un seul caractère. Dans les deux cas, la banquise suit le froid. Avec les régions, la taille et la forme des taches viennent du [nombre de points de contrôle](#controlPoints.count), de la [courbure des limites](#regions.curvature) et du [bruit des limites](#regions.borderNoise) ; le [lissage des biomes](#biomeMap.smoothing) arrondit toujours les contours sur la carte.
