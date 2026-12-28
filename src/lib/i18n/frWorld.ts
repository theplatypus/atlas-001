import type { WorldTexts } from './worldTexts.js';

/**
 * The French texts of the stages, parameters, biomes and sizes the world
 * declares. The terms are those of `docs/languages/glossary.md`. A summary has
 * at most 110 characters.
 */
export const frenchWorld: WorldTexts = {
	stages: {
		controlPoints: {
			label: 'Points de contrôle',
			description: 'Sème dans le monde des points de contrôle bien répartis.'
		},
		regions: {
			label: 'Régions de Voronoï',
			description:
				'Construit les cellules de Voronoï et le graphe des régions voisines à partir des points de contrôle.'
		},
		landMask: {
			label: 'Masque des terres',
			description:
				'Répartit terres et océans d’après un bruit continental, sur la grille des altitudes.'
		},
		plates: {
			label: 'Plaques',
			description: 'Regroupe les régions en plaques tectoniques et met chacune en mouvement.'
		},
		tectonics: {
			label: 'Tectonique',
			description:
				'Détermine où les plaques se heurtent, s’écartent et coulissent, et le soulèvement qui en résulte.'
		},
		hotspots: {
			label: 'Points chauds',
			description:
				'Place des points chauds sous les plaques ; ils se déplacent, s’ajoutent et se retirent à la main.'
		},
		intraplate: {
			label: 'Relief intraplaque',
			description:
				'Trace les sillages des points chauds et les sutures d’un cycle de plaques antérieur.'
		},
		skeleton: {
			label: 'Squelette du relief',
			description:
				'Façonne les chaînes en crêtes et en un arbre de vallées, d’après le soulèvement des plaques.'
		},
		height: {
			label: 'Altitude',
			description: 'Génère le champ des altitudes et résume l’altitude de chaque région.'
		},
		coastline: {
			label: 'Trait de côte',
			description:
				'Trace les terres en polygones vectoriels et leur rivage, entre les cellules du masque.'
		},
		relief: {
			label: 'Tranches de relief',
			description:
				'Trace en formes vectorielles le sol au-dessus de chaque niveau, pour un relief par tranches.'
		},
		flow: {
			label: 'Écoulement',
			description:
				'Comble les dépressions, puis cherche où l’eau s’écoule et combien il s’en rassemble.'
		},
		climate: {
			label: 'Climat',
			description:
				'Température selon la latitude et l’altitude ; humidité portée vers l’intérieur par le vent.'
		},
		water: {
			label: 'Lacs et débits',
			description: 'Ruissellement dû au climat, pertes dans les sols secs et lacs dans les bassins.'
		},
		rivers: {
			label: 'Cours d’eau',
			description:
				'Extrait de l’écoulement un graphe orienté des cours d’eau : sources, confluents et embouchures.'
		},
		biomes: {
			label: 'Biomes',
			description:
				'Classe chaque cellule et chaque région selon sa température et ses précipitations.'
		},
		biomeMap: {
			label: 'Carte des biomes',
			description:
				'Trace chaque biome en formes vectorielles lisses qui se rejoignent sans laisser de vide.'
		}
	},
	params: {
		'controlPoints.count': {
			label: 'Nombre de points de contrôle',
			summary:
				'Germes des régions ; moins de points font des régions plus grandes et des terres plus massives.',
			aliases: ['régions', 'cellules']
		},
		'controlPoints.minSpacing': {
			label: 'Espacement minimal',
			summary:
				'Plus petite distance entre points de contrôle, en unités du monde ; 0 laisse le nombre décider.'
		},
		'controlPoints.margin': {
			label: 'Marge au bord',
			summary: 'Bande laissée sans point de contrôle le long du bord du monde, en unités du monde.'
		},
		'controlPoints.attemptsPerPoint': {
			label: 'Essais par point',
			summary:
				'Essais autour de chaque point avant de passer au suivant ; plus d’essais resserrent les points.'
		},
		'controlPoints.sampler': {
			label: 'Tirage des points',
			summary:
				'Façon de répartir les points ; le lancer de fléchettes est celle des mondes plus anciens.',
			options: { poisson: 'Disques de Poisson', dart: 'Lancer de fléchettes' },
			aliases: ['poisson', 'fléchette', 'hasard', 'aléatoire', 'échantillonnage']
		},
		'controlPoints.latitudeLimit': {
			label: 'Limite de latitude',
			summary:
				'Jusqu’où vont, depuis l’équateur, les points de contrôle et les points chauds d’une planète.',
			aliases: ['pôle', 'pôles', 'planète']
		},
		'regions.relaxation': {
			label: 'Relaxation de Lloyd',
			summary:
				'Passes qui égalisent la taille des régions ; 0 garde les cellules brutes du hasard.',
			aliases: ['lloyd', 'voronoï']
		},
		'regions.clipMargin': {
			label: 'Marge de découpe',
			summary: 'Espace gardé autour du monde pour découper les cellules, en unités du monde.',
			aliases: ['voronoï']
		},
		'regions.curvature': {
			label: 'Courbure des limites',
			summary: 'De combien les limites des régions s’écartent de la ligne droite.',
			aliases: ['voronoï', 'frontière']
		},
		'regions.borderNoise': {
			label: 'Bruit des limites',
			summary:
				'Petites ondulations irrégulières des limites de régions, pour un tracé moins rectiligne.',
			aliases: ['frontière']
		},
		'regions.borderPoints': {
			label: 'Points par limite',
			summary:
				'Points le long de chaque limite courbe ; plus il y en a, plus c’est lisse. Refait presque tout.',
			aliases: ['détail', 'voronoï', 'frontière']
		},
		'landMask.seaLevel': {
			label: 'Part de mer',
			summary:
				'Seuil du bruit pour la mer : plus haut, plus de mer et moins de terre. Ce n’est pas une altitude.',
			aliases: ['océan', 'eau', 'niveau de la mer']
		},
		'landMask.noiseScale': {
			label: 'Échelle du bruit continental',
			summary:
				'Taille des formes du bruit qui dessine les terres ; plus grande, continents plus vastes.'
		},
		'landMask.octaves': {
			label: 'Octaves du bruit continental',
			summary: 'Couches de détail de plus en plus fin dans le bruit continental.'
		},
		'landMask.persistence': {
			label: 'Persistance du bruit continental',
			summary: 'Poids de chaque couche plus fine du bruit continental par rapport à la précédente.'
		},
		'landMask.lacunarity': {
			label: 'Lacunarité du bruit continental',
			summary: 'Finesse de chaque couche du bruit continental par rapport à la précédente.'
		},
		'landMask.continentBias': {
			label: 'Biais continental',
			summary:
				'Pousse les bords du monde vers la mer ; sur une planète, abaisse partout les terres autant.',
			aliases: ['bord', 'cadre']
		},
		'landMask.regionInfluence': {
			label: 'Influence des régions',
			summary: 'À quel point la côte suit les limites des régions plutôt que le bruit seul.'
		},
		'landMask.coastRoughness': {
			label: 'Découpage des côtes',
			summary: 'Plie la côte en promontoires, criques, caps et baies.',
			aliases: ['littoral', 'rivage', 'fjord', 'baie']
		},
		'landMask.closedEdges': {
			label: 'Bords fermés',
			summary:
				'Met en mer les régions du bord du monde : les continents finissent sur leur propre côte.',
			aliases: ['bordure', 'cadre']
		},
		'landMask.continentalIslands': {
			label: 'Îles continentales',
			summary:
				'Part des extrémités de terres coupées par un détroit, comme la Grande-Bretagne ou la Tasmanie.',
			aliases: ['détroit', 'archipel']
		},
		'landMask.straitWidth': {
			label: 'Largeur des détroits',
			summary:
				'Largeur du détroit entre une île continentale et sa terre d’origine, en unités du monde.',
			aliases: ['îles continentales']
		},
		'plates.plateCount': {
			label: 'Nombre de plaques',
			summary:
				'Plaques qui regroupent les régions ; plus il y en a, plus de chaînes, de fosses et de rifts.',
			aliases: ['tectonique']
		},
		'plates.coastAffinity': {
			label: 'Affinité avec les côtes',
			summary:
				'À quel point les limites de plaques suivent les côtes au lieu de couper les continents.',
			aliases: ['tectonique', 'frontière']
		},
		'tectonics.beltWidth': {
			label: 'Largeur des ceintures',
			summary:
				'Largeur des chaînes de montagnes, des fosses et des dorsales, en espacements de régions.',
			aliases: ['orogenèse', 'orogène']
		},
		'hotspots.count': {
			label: 'Nombre de points chauds',
			summary:
				'Points chauds volcaniques sous les plaques ; chacun laisse un sillage de volcans plus vieux.',
			aliases: ['panache']
		},
		'intraplate.trackAge': {
			label: 'Âge des sillages',
			summary:
				'Jusqu’où remontent les sillages des points chauds ; plus ils sont anciens, plus ils sont longs.',
			aliases: ['chaîne', 'volcan']
		},
		'intraplate.olderPlateCount': {
			label: 'Plaques anciennes',
			summary: 'Plaques d’un cycle antérieur, dont les collisions ont laissé des chaînes usées.',
			aliases: ['suture', 'vieilles montagnes']
		},
		'intraplate.sutureWidth': {
			label: 'Largeur des sutures',
			summary:
				'Étendue des chaînes anciennes de part et d’autre d’une suture, en espacements de régions.',
			aliases: ['vieilles montagnes']
		},
		'skeleton.erosion': {
			label: 'Érosion',
			summary: 'Profondeur à laquelle l’eau creuse les vallées sous les crêtes des montagnes.',
			aliases: ['vallées', 'canyon', 'gorge']
		},
		'skeleton.glaciation': {
			label: 'Glaciation',
			summary:
				'À quel point les glaciers élargissent en auges les vallées au-dessus de la limite des neiges.',
			aliases: ['glace', 'auge']
		},
		'skeleton.strikeAlignment': {
			label: 'Alignement sur la chaîne',
			summary: 'À quel point la direction d’une chaîne oriente ses vallées dans sa longueur.',
			aliases: ['plissement', 'structural']
		},
		'skeleton.variation': {
			label: 'Irrégularité',
			summary: 'Irrégularité des vallées et des crêtes : courbes, largeurs et hauteurs.',
			aliases: ['variation']
		},
		'skeleton.pointBudget': {
			label: 'Budget de points',
			summary: 'Nombre maximal de points du squelette ; plus il est élevé, plus c’est fin et lent.',
			aliases: ['performance', 'vitesse']
		},
		'skeleton.snowline': {
			label: 'Limite des neiges',
			summary:
				'Ce qui décide où croissent les glaciers : la neige contre la fonte, ou la latitude seule.',
			options: { climate: 'Climat', latitude: 'Latitude' },
			aliases: ['glace', 'névé']
		},
		'skeleton.rainErosion': {
			label: 'Érosion par la pluie',
			summary:
				'De combien les versants arrosés sont plus creusés ; à 0, seule compte la surface drainée.',
			aliases: ['précipitations', 'ruissellement', 'climat']
		},
		'height.resolution': {
			label: 'Résolution de la grille',
			summary:
				'Cellules sur le grand côté du monde, pour le masque des terres comme pour l’altitude.',
			aliases: ['performance', 'vitesse']
		},
		'height.maxElevation': {
			label: 'Altitude maximale',
			summary: 'Hauteur des plus hauts sommets, là où les plaques se heurtent le plus fort.',
			aliases: ['montagnes', 'pics', 'élévation']
		},
		'height.baseRelief': {
			label: 'Relief des hautes terres',
			summary: 'Hauteur des collines et des plateaux loin des limites de plaques.'
		},
		'height.maxDepth': {
			label: 'Profondeur maximale',
			summary:
				'Profondeur des bassins océaniques les plus creux ; les fosses descendent plus bas encore.',
			aliases: ['abysse', 'bathymétrie']
		},
		'height.noiseScale': {
			label: 'Échelle du bruit du terrain',
			summary: 'Taille des formes du bruit dans le relief ; plus grande, collines plus larges.'
		},
		'height.octaves': {
			label: 'Octaves du bruit du terrain',
			summary: 'Couches de détail de plus en plus fin dans le bruit du terrain.'
		},
		'height.persistence': {
			label: 'Persistance du bruit du terrain',
			summary: 'Poids de chaque couche plus fine du bruit du terrain par rapport à la précédente.'
		},
		'height.lacunarity': {
			label: 'Lacunarité du bruit du terrain',
			summary: 'Finesse de chaque couche du bruit du terrain par rapport à la précédente.'
		},
		'height.ridgeWeight': {
			label: 'Poids des crêtes',
			summary: 'Fait passer de collines arrondies à des crêtes vives.',
			aliases: ['arêtes']
		},
		'height.coastFalloff': {
			label: 'Pente côtière',
			summary: 'Distance sur laquelle la terre s’élève depuis le rivage, en unités du monde.',
			aliases: ['plage', 'littoral']
		},
		'height.shelfWidth': {
			label: 'Largeur du plateau continental',
			summary:
				'Largeur du plateau peu profond avant que le fond marin ne plonge, en unités du monde.',
			aliases: ['haut-fond']
		},
		'height.reliefVariation': {
			label: 'Contraste du relief',
			summary:
				'Écart de hauteur entre provinces calmes et accidentées ; à 0, toutes ont le plein relief.',
			aliases: ['variation']
		},
		'height.reliefScale': {
			label: 'Taille des provinces',
			summary: 'Taille des provinces calmes et accidentées, en unités du monde.'
		},
		'height.redistribution': {
			label: 'Redistribution',
			summary:
				'Exposant de l’altitude des terres ; au-dessus de 1, plaines plus larges et sommets plus rares.',
			aliases: ['plaines']
		},
		'height.terraceStrength': {
			label: 'Étagement',
			summary: 'Taille les provinces calmes en plateaux étagés.',
			aliases: ['terrasses', 'mesa']
		},
		'height.terraceSteps': {
			label: 'Nombre d’étages',
			summary: 'Nombre de niveaux de plateau que fait l’étagement.',
			aliases: ['terrasses']
		},
		'height.warpStrength': {
			label: 'Distorsion',
			summary: 'Plie le bruit pour que les chaînes n’aient plus l’air d’un simple bruit.',
			aliases: ['déformation', 'domaine']
		},
		'height.warpScale': {
			label: 'Échelle de la distorsion',
			summary: 'Taille des plis que fait la distorsion, en unités du monde.',
			aliases: ['déformation']
		},
		'height.tectonicInfluence': {
			label: 'Influence tectonique',
			summary: 'À quel point les plaques façonnent les terres ; à 0, ni chaînes ni volcans.',
			aliases: ['montagnes', 'soulèvement']
		},
		'height.trenchDepth': {
			label: 'Profondeur des fosses',
			summary: 'Ce qu’une fosse de subduction de pleine force ajoute sous le fond de l’océan.'
		},
		'height.microRelief': {
			label: 'Microrelief',
			summary: 'Petites bosses et creux qui rassemblent l’eau d’une plaine en vallées.',
			aliases: ['plaines', 'cuvettes']
		},
		'height.microScale': {
			label: 'Taille du microrelief',
			summary: 'Largeur de ces bosses et de ces creux, en unités du monde.'
		},
		'height.hotspotRelief': {
			label: 'Relief des points chauds',
			summary: 'Hauteur d’un volcan de point chaud à terre ; en mer, de son mont sous-marin.'
		},
		'height.hotspotIslands': {
			label: 'Îles volcaniques',
			summary:
				'Laisse les volcans de points chauds et d’arcs émerger là où ils dépassent la hauteur de l’eau.',
			aliases: ['archipel']
		},
		'height.coastalIslands': {
			label: 'Îles côtières',
			summary: 'Part du relief noyé au large d’une côte qui émerge en îles.',
			aliases: ['archipel']
		},
		'height.islandsOffEdges': {
			label: 'Terres à l’écart des bords',
			summary:
				'Avec des bords fermés, abaisse caps et îles près du bord, pour qu’il n’en coupe aucun.',
			aliases: ['bordure', 'cadre']
		},
		'height.arcVolcanoes': {
			label: 'Volcans d’arc',
			summary:
				'Hauteur des volcans derrière une fosse, là où deux plaques océaniques se rencontrent.',
			aliases: ['subduction', 'archipel']
		},
		'height.ancientRelief': {
			label: 'Hauteur des chaînes anciennes',
			summary: 'Hauteur des vieilles chaînes usées, le long des sutures d’un cycle antérieur.',
			aliases: ['vieilles montagnes']
		},
		'height.deposition': {
			label: 'Dépôt',
			summary:
				'Part de la roche érodée qui se redépose en cônes, fonds de bassins et lobes de deltas.',
			aliases: ['sédiments', 'sédimentation', 'alluvions']
		},
		'coastline.simplify': {
			label: 'Simplification des côtes',
			summary: 'Écart permis à la côte pour retirer un sommet ; 0 garde chaque croisement.',
			aliases: ['détail', 'sommets']
		},
		'relief.simplify': {
			label: 'Simplification des tranches de relief',
			summary: 'Écart permis au contour des tranches de relief pour retirer un sommet.',
			aliases: ['détail', 'sommets']
		},
		'flow.fillEpsilon': {
			label: 'Pente de comblement',
			summary: 'Pente laissée à travers un bassin comblé, pour que l’eau le traverse encore.',
			aliases: ['dépression', 'epsilon']
		},
		'flow.drainAtBorder': {
			label: 'Écoulement au bord du monde',
			summary: 'Laisse l’eau sortir par le bord du monde, et pas seulement dans la mer.',
			aliases: ['exutoire']
		},
		'flow.wander': {
			label: 'Errance',
			summary:
				'Liberté de l’eau à choisir entre des pentes presque égales, ce qui réunit les ruisseaux.',
			aliases: ['drainage']
		},
		'flow.diffuseFlow': {
			label: 'Écoulement diffus',
			summary: 'À quel point l’eau s’étale en terrain doux avant de se rassembler en chenaux.',
			aliases: ['nappe', 'étalement']
		},
		'flow.channelArea': {
			label: 'Surface de naissance d’un chenal',
			summary: 'Terrain qu’il faut pour former un chenal ; en dessous, l’eau s’étale encore.',
			aliases: ['source', 'étalement']
		},
		'climate.meanTemperature': {
			label: 'Température moyenne',
			summary: 'Température moyenne de toute la planète : le niveau, pas le contraste.',
			aliases: ['chaleur', 'effet de serre']
		},
		'climate.axialTilt': {
			label: 'Inclinaison de l’axe',
			summary:
				'Obliquité, qui fixe le contraste entre équateur et pôles. Celle de la Terre est de 23,4.',
			aliases: ['saisons']
		},
		'climate.heatTransport': {
			label: 'Transport de chaleur',
			summary: 'À quel point l’air et les océans adoucissent le contraste entre les latitudes.',
			aliases: ['gradient']
		},
		'climate.lapseRate': {
			label: 'Gradient d’altitude',
			summary:
				'Vitesse à laquelle il fait plus froid en montant, ce qui met de la glace sur les montagnes.',
			aliases: ['gradient thermique', 'froid']
		},
		'climate.microclimate': {
			label: 'Microclimat',
			summary:
				'Rend irrégulières les limites des biomes sur les pentes, au-delà de ce qu’une cellule montre.'
		},
		'climate.temperatureNoise': {
			label: 'Bruit de température',
			summary:
				'Brise les bandes de latitude, pour que les isothermes ne soient pas des lignes droites.'
		},
		'climate.temperatureNoiseScale': {
			label: 'Échelle du bruit de température',
			summary: 'Taille de ces irrégularités, en degrés.',
			aliases: ['isotherme']
		},
		'climate.baseRainfall': {
			label: 'Précipitations de base',
			summary: 'Ce que l’air saturé laisse tomber en un an sur un terrain plat.',
			aliases: ['pluie', 'humidité']
		},
		'climate.circulationStrength': {
			label: 'Force de la circulation',
			summary:
				'Vigueur des cellules de l’atmosphère, qui font les ceintures de pluie et de déserts.',
			aliases: ['hadley', 'vent']
		},
		'climate.orographicRainfall': {
			label: 'Précipitations orographiques',
			summary: 'Pluie en plus par kilomètre gravi. Sans effet quand l’humidité est conservée.',
			aliases: ['pluie', 'au vent']
		},
		'climate.dryingPerDegree': {
			label: 'Assèchement par degré',
			summary:
				'Part d’humidité que l’air perd par degré sur terre ; plus haute, intérieurs plus secs.',
			aliases: ['désert', 'continental']
		},
		'climate.orographicDrying': {
			label: 'Assèchement orographique',
			summary: 'Humidité perdue en plus par kilomètre d’ascension : l’ombre pluviométrique.',
			aliases: ['abri', 'foehn']
		},
		'climate.evaporationPerDegree': {
			label: 'Évaporation par degré',
			summary: 'Vitesse à laquelle l’air reprend de l’humidité en traversant l’eau.',
			aliases: ['océan']
		},
		'climate.moistureMixing': {
			label: 'Brassage de l’humidité',
			summary:
				'Distance de brassage de l’air entre latitudes par les tourbillons, contre les traînées est-ouest.'
		},
		'climate.conserveMoisture': {
			label: 'Conserver l’humidité',
			summary:
				'La pluie est exactement l’eau que perd l’air : lacs et forêts arrosent les terres sous le vent.',
			aliases: ['bilan', 'cycle de l’eau']
		},
		'climate.recycling': {
			label: 'Recyclage',
			summary: 'Part de l’eau évaporée des terres qui revient à l’air et arrose l’intérieur.',
			aliases: ['évapotranspiration', 'forêt']
		},
		'climate.evaporationModel': {
			label: 'Modèle d’évaporation',
			summary:
				'Compte l’évaporation mois par mois, ou d’après la seule température moyenne de l’année.',
			options: { seasonal: 'Saisonnier', mean: 'Température moyenne' },
			aliases: ['thornthwaite', 'saisons', 'lacs']
		},
		'climate.eccentricity': {
			label: 'Excentricité',
			summary:
				'Allongement de l’orbite : saisons plus rudes dans un hémisphère. Celle de la Terre est de 0,0167.'
		},
		'climate.perihelion': {
			label: 'Périhélie',
			summary: 'Moment de l’année où la planète passe au plus près de son étoile.',
			aliases: ['orbite', 'saisons']
		},
		'climate.seasonalDamping': {
			label: 'Amortissement des saisons',
			summary:
				'Résistance de la planète aux écarts de saison ; plus faible, saisons plus extrêmes.',
			aliases: ['hiver', 'été']
		},
		'climate.oceanHeatDepth': {
			label: 'Couche de mélange océanique',
			summary: 'Épaisseur d’eau qui suit les saisons ; plus elle est épaisse, moins l’eau varie.',
			aliases: ['hiver', 'été', 'mer']
		},
		'climate.landHeatDepth': {
			label: 'Inertie thermique des terres',
			summary:
				'Capacité thermique des terres, en épaisseur d’eau ; petite, les hivers sont brutaux.',
			aliases: ['été', 'continental']
		},
		'climate.maritimeReach': {
			label: 'Portée maritime',
			summary: 'Jusqu’où dans les terres la mer adoucit les saisons, dans le sens du vent.',
			aliases: ['côte', 'océanique', 'doux']
		},
		'water.climateInfluence': {
			label: 'Influence du climat',
			summary: 'À quel point la pluie et la chaleur décident où l’eau coule et s’évapore.',
			aliases: ['débit', 'évaporation']
		},
		'water.channelLoss': {
			label: 'Pertes en chemin',
			summary:
				'Vitesse à laquelle les cours d’eau perdent leur eau dans un sol sec ; plus haute, plus à sec.',
			aliases: ['débit', 'infiltration']
		},
		'water.sillErosion': {
			label: 'Érosion des seuils',
			summary:
				'Profondeur dont le trop-plein entaille le bord d’un bassin ; moindre, lacs plus grands et nombreux.',
			aliases: ['déversoir']
		},
		'rivers.minCatchment': {
			label: 'Bassin versant minimal',
			summary:
				'Bassin versant nécessaire pour qu’un cours d’eau naisse ; plus petit, réseau plus dense.',
			aliases: ['drainage', 'densité', 'ruisseaux']
		},
		'rivers.smoothing': {
			label: 'Passes de lissage des cours d’eau',
			summary:
				'Passes qui arrondissent le tracé des cours d’eau ; plus il y en a, plus il est lisse.',
			aliases: ['détail', 'chaikin']
		},
		'rivers.meander': {
			label: 'Méandres',
			summary: 'De combien les cours d’eau s’écartent d’un côté et de l’autre en serpentant.',
			aliases: ['boucles']
		},
		'rivers.meandersOnGround': {
			label: 'Méandres égaux jusqu’aux pôles',
			summary:
				'Mesure les méandres au sol, pour que les cours d’eau ne zigzaguent pas près des pôles.',
			aliases: ['zigzag', 'boucles']
		},
		'rivers.simplify': {
			label: 'Simplification des cours d’eau',
			summary:
				'Écart permis à un cours d’eau pour retirer un sommet ; sans effet dans les vallées de montagne.',
			aliases: ['détail']
		},
		'rivers.deltaCatchment': {
			label: 'Bassin versant des deltas',
			summary:
				'Taille d’un cours d’eau à la mer pour qu’il se divise en delta ; 0 n’en fait aucun.',
			aliases: ['embouchure']
		},
		'biomes.moistureBias': {
			label: 'Décalage des précipitations',
			summary:
				'Ajouté aux précipitations pour choisir les biomes seulement ; le climat ne change pas.',
			aliases: ['végétation', 'luxuriant', 'aride']
		},
		'biomes.temperatureBias': {
			label: 'Décalage de température',
			summary:
				'Ajouté à la température pour choisir les biomes seulement ; le climat ne change pas.',
			aliases: ['végétation']
		},
		'biomes.shapes': {
			label: 'Limites des biomes',
			summary:
				'Biomes cellule par cellule, ou un par région pour qu’ils se touchent aux limites des régions.',
			options: { cells: 'Cellule par cellule', regions: 'Suivre les régions' },
			aliases: ['végétation', 'frontière']
		},
		'biomeMap.smoothing': {
			label: 'Lissage des biomes',
			summary:
				'À quel point le contour des biomes est arrondi ; les plus petites taches disparaissent.',
			aliases: ['détail']
		},
		'biomeMap.simplify': {
			label: 'Simplification des biomes',
			summary: 'Écart permis au contour d’un biome pour retirer un sommet.',
			aliases: ['détail']
		}
	},
	biomes: {
		ocean: 'Océan',
		seaIce: 'Banquise',
		ice: 'Calotte glaciaire',
		tundra: 'Toundra',
		coldDesert: 'Désert froid',
		taiga: 'Taïga',
		temperateForest: 'Forêt tempérée',
		temperateRainforest: 'Forêt humide tempérée',
		grassland: 'Prairie',
		desert: 'Désert',
		savanna: 'Savane',
		tropicalSeasonalForest: 'Forêt tropicale sèche',
		tropicalRainforest: 'Forêt tropicale humide'
	},
	sizes: {
		region: 'Région (60 x 40)',
		continent: 'Continent (120 x 80)',
		planet: 'Planète (globe entier)'
	}
};
