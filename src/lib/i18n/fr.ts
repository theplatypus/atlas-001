import type { Catalogue } from './en.js';
import { spaced } from './french.js';
import { frenchWorld } from './frWorld.js';
import { numbersFor } from './numbers.js';
import type { Numbers, UnitWords } from './numbers.js';

const units: UnitWords = {
	squareKilometres: 'km²',
	cubicMetresPerSecond: 'm³/s',
	perKilometre: '/km',
	cells: 'cellules',
	squareDegrees: 'deg²',
	millionYears: 'Ma',
	heatExchange: 'W/m²/K',
	mapSlope: 'm/unité'
};

const n: Numbers = numbersFor('fr', units);

/** What the inspector lists of an entity, by the name the world stores it under. */
export const ATTRIBUTES: Readonly<Record<string, string>> = {
	accumulation: 'accumulation',
	area: 'aire',
	centroid: 'centre',
	continentalIsland: 'île continentale',
	discharge: 'débit',
	elevation: 'altitude',
	geometryId: 'géométrie',
	into: 'se jette dans',
	kind: 'type',
	lake: 'lac',
	land: 'terre',
	landBiome: 'biome des terres',
	landOverridden: 'terre modifiée',
	locked: 'verrouillé',
	manual: 'ajouté à la main',
	max: 'max',
	mean: 'moyenne',
	min: 'min',
	moved: 'déplacé',
	order: 'ordre',
	plate: 'plaque',
	site: 'site',
	sourceControlPointId: 'point de contrôle',
	surfaceArea: 'surface',
	temperatureSummer: 'température d’été',
	temperatureWinter: 'température d’hiver',
	x: 'x',
	y: 'y'
};

/** Values the world stores as words. */
export const WORDS: Readonly<Record<string, string>> = {
	continental: 'continentale',
	delta: 'delta',
	edge: 'bord du monde',
	false: 'non',
	junction: 'confluent',
	lake: 'lac',
	mouth: 'embouchure',
	null: 'aucun',
	oceanic: 'océanique',
	sea: 'mer',
	sink: 'perte',
	source: 'source',
	true: 'oui',
	undefined: 'aucune'
};

/** What stages count, for one and for more. */
export const COUNTED: Readonly<Record<string, readonly [one: string, more: string]>> = {
	adjacencies: ['voisinage', 'voisinages'],
	arcVolcanoes: ['volcan d’arc', 'volcans d’arc'],
	biomes: ['biome', 'biomes'],
	boundaries: ['limite', 'limites'],
	cells: ['cellule', 'cellules'],
	continental: ['continentale', 'continentales'],
	continentalIslands: ['île continentale', 'îles continentales'],
	deltas: ['delta', 'deltas'],
	distinct: ['biome distinct', 'biomes distincts'],
	filledCells: ['cellule comblée', 'cellules comblées'],
	fresh: ['d’eau douce', 'd’eau douce'],
	hotspots: ['point chaud', 'points chauds'],
	intermittent: ['intermittent', 'intermittents'],
	islandCells: ['cellule d’île', 'cellules d’îles'],
	junctions: ['confluent', 'confluents'],
	lakeCells: ['cellule de lac', 'cellules de lacs'],
	lakes: ['lac', 'lacs'],
	land: ['à terre', 'à terre'],
	landmasses: ['terre émergée', 'terres émergées'],
	levels: ['niveau', 'niveaux'],
	lobeCells: ['cellule de delta', 'cellules de deltas'],
	maxAccumulation: ['d’accumulation maximale', 'd’accumulation maximale'],
	maxElevation: ['au plus haut', 'au plus haut'],
	maxOrder: ['d’ordre maximal', 'd’ordre maximal'],
	maxRainfall: ['au plus humide', 'au plus humide'],
	maxTemperature: ['au plus chaud', 'au plus chaud'],
	minElevation: ['au plus bas', 'au plus bas'],
	minTemperature: ['au plus froid', 'au plus froid'],
	mouths: ['embouchure', 'embouchures'],
	ocean: ['en mer', 'en mer'],
	plates: ['plaque', 'plaques'],
	playa: ['désert de sel', 'déserts de sel'],
	points: ['point', 'points'],
	regions: ['région', 'régions'],
	requested: ['demandé', 'demandés'],
	ridgeAnchors: ['ancre de crête', 'ancres de crêtes'],
	rivers: ['cours d’eau', 'cours d’eau'],
	saline: ['salé', 'salés'],
	segments: ['tronçon', 'tronçons'],
	sinks: ['perte', 'pertes'],
	sources: ['source', 'sources'],
	sutures: ['suture', 'sutures'],
	valleyAnchors: ['ancre de vallée', 'ancres de vallées'],
	vertices: ['sommet', 'sommets'],
	volcanoes: ['volcan', 'volcans'],
	waterBodies: ['étendue d’eau', 'étendues d’eau']
};

const biomes: Readonly<Record<string, string>> = frenchWorld.biomes;

const texts: Catalogue = {
	id: 'fr',
	numbers: n,
	world: frenchWorld,
	topics: {
		land: 'Terres et mers',
		plates: 'Plaques et montagnes',
		volcanoes: 'Volcans et îles',
		terrain: 'Texture du terrain',
		valleys: 'Vallées et érosion',
		rivers: 'Cours d’eau et lacs',
		climate: 'Climat',
		biomes: 'Biomes',
		drawing: 'Tracé de la carte',
		quality: 'Qualité'
	},
	groups: {
		continentNoise: 'Bruit continental',
		regions: 'Régions',
		ancientRanges: 'Chaînes anciennes',
		coasts: 'Côtes et fonds marins',
		terrainNoise: 'Bruit du terrain',
		planet: 'Planète',
		temperature: 'Température',
		rain: 'Pluie',
		seasons: 'Saisons'
	},
	states: {
		valid: 'à jour',
		dirty: 'à refaire',
		missing: 'absent',
		computing: 'en cours',
		error: 'erreur',
		overridden: 'modifié'
	},
	detail: {
		fine: 'Fin',
		standard: 'Standard',
		coarse: 'Grossier',
		custom: 'Personnalisé'
	},

	attribute: (key) => ATTRIBUTES[key] ?? key,
	word: (stored) => WORDS[stored] ?? biomes[stored]?.toLowerCase() ?? stored,
	counted: (key, count) => {
		const forms = COUNTED[key];
		if (!forms) return biomes[key] ? `en ${biomes[key].toLowerCase()}` : key;
		return n.plural(count, ...forms);
	},

	language: {
		label: 'Langue',
		failed: 'La langue n’a pas pu être chargée. Vérifiez la connexion et réessayez.'
	},
	preferences: {
		title: 'Préférences',
		detail: 'Détail de la carte',
		detailHint:
			'Finesse du tracé des côtes, du relief, des biomes, des cours d’eau et des limites. Plus fin, c’est plus lisse, mais plus lourd pour votre ordinateur. Gardé pour les mondes que vous générez ; un fichier ouvert garde le sien.'
	},
	welcome: {
		intro:
			'Continents, plaques, montagnes, climat, cours d’eau et biomes, générés à partir d’une graine et modifiables à tout moment.',
		size: 'Taille',
		generate: 'Générer un monde',
		hint: 'À partir d’une graine au hasard. Pour choisir la vôtre, passez par le panneau Monde.',
		crashed:
			'Le navigateur a fermé cette page pendant qu’elle travaillait sur un grand monde, sans doute faute de mémoire. Les grands mondes partent désormais d’une grille plus grossière.',
		crashedCoarse:
			'Le navigateur a fermé cette page pendant qu’elle travaillait sur un grand monde, sans doute faute de mémoire. Essayez une taille plus petite.'
	},
	worldPanel: {
		title: 'Monde',
		seed: 'Graine',
		random: 'Générer un monde à partir d’une graine au hasard',
		size: 'Taille',
		generate: 'Générer un nouveau monde',
		help: 'Exécute toutes les étapes avec cette graine.',
		helpKept: 'Le monde actuellement sur la carte est gardé.',
		import: 'Importer'
	},
	exportMenu: {
		title: 'Exporter',
		world: 'Fichier du monde',
		recipe: 'Recette',
		recipeHint:
			'Seulement la graine, les paramètres et les modifications : un petit fichier à partager, régénéré à l’ouverture',
		image: 'Image de la carte',
		imageScale: 'Résolution de l’image de la carte',
		times: (times) => (times === 1 ? 'Comme à l’écran' : `${n.plain(times)}x plus nette`),
		imageHint: 'La carte telle qu’elle est, sans poignées, sélection, repère ni règle.',
		heightmap: 'Carte des hauteurs',
		heightmapSize: 'Taille de la carte des hauteurs',
		pixels: (width, height) => `${n.field(width, 0)} x ${n.field(height, 0)}`,
		flattenSea: 'Aplanir la mer',
		heightmapHint:
			'L’altitude du monde entier en gris sur 16 bits, pour les moteurs de jeu, les outils 3D et les SIG. Ses altitudes minimale et maximale sont dans le nom du fichier.',
		makingImage: 'Dessin de l’image…',
		makingHeightmap: 'Création de la carte des hauteurs…',
		cancel: 'Annuler'
	},
	savedWorlds: {
		continue: 'Continuer',
		recent: 'Mondes récents',
		others: 'Autres mondes récents',
		states: {
			saved: 'Enregistré',
			saving: 'Enregistrement…',
			unsaved: 'Pas encore enregistré'
		},
		cannotSave: 'Impossible à enregistrer ici',
		onMap: 'Sur la carte',
		open: (seed) => `Ouvrir le monde « ${seed} »`,
		remove: 'Retirer de ce navigateur',
		removeWorld: (seed) => `Retirer le monde « ${seed} » de ce navigateur`,
		customSize: (width, height) => `Personnalisée (${width} x ${height})`,
		kept: (seed) => `Le monde « ${seed} » a été gardé.`,
		goBack: 'Y revenir',
		confirmLoss:
			'Ce navigateur ne peut pas enregistrer de mondes, et des modifications n’ont pas été exportées. Remplacer le monde et les perdre ?',
		problems: {
			full: 'Ce navigateur n’a plus de place pour enregistrer des mondes. Exportez ceux que vous voulez garder.',
			refused:
				'Ce navigateur ne peut pas enregistrer de mondes. Exportez ceux que vous voulez garder.'
		}
	},
	size: {
		custom: 'Personnalisée…',
		width: 'Largeur',
		height: 'Hauteur',
		latitude: 'Lat. du centre',
		longitude: 'Long. du centre'
	},
	grid: {
		label: 'Grille',
		unit: 'cellules',
		finer: 'Grille plus fine',
		coarser: 'Grille plus grossière',
		hint: 'Nombre de cellules sur le grand côté du monde. Plus il y en a, plus les côtes et le relief sont fins, et plus il faut de temps et de mémoire. Une même graine, une même taille et une même grille donnent toujours le même monde.',
		lowered: {
			device: (usual: number) =>
				`Adaptée à cet appareil. ${n.field(usual, 0)} est la valeur habituelle pour cette taille.`,
			crash: (usual: number) =>
				`Réduite après un plantage dans ce navigateur. ${n.field(usual, 0)} est la valeur habituelle pour cette taille.`
		}
	},
	page: {
		hideLeft: 'Masquer le panneau du monde et des étapes',
		showLeft: 'Afficher le panneau du monde et des étapes',
		hideRight: 'Masquer l’inspecteur de graphes',
		showRight: 'Afficher l’inspecteur de graphes'
	},
	params: {
		title: 'Paramètres',
		search: 'Chercher un paramètre',
		searchHint: 'Chercher un paramètre  ( / )',
		noMatch: (query) => `Aucun paramètre ne correspond à « ${query} ».`,
		changedCount: (count) => `${n.plain(count)} ${n.plural(count, 'modifié', 'modifiés')}`,
		about: (label) => `À propos : ${label}`,
		resetTopic: 'Réinitialiser le thème',
		detail: 'Détail',
		detailHelp:
			'Règle à la fois les simplifications des tracés, le lissage des cours d’eau et les points des limites de régions ; en changer un seul affiche Personnalisé.',
		more: (count) => `Plus (${n.plain(count)})`,
		openWiki: 'Ouvrir dans le wiki',
		changed: 'Modifié',
		changedHint: 'Différent de sa valeur par défaut',
		reset: (label) => `Remettre « ${label} » à sa valeur par défaut`,
		resetHint: 'Remettre la valeur par défaut',
		default: 'Valeur par défaut',
		on: 'oui',
		off: 'non'
	},
	pipeline: {
		title: 'Étapes',
		runStale: 'Mettre à jour',
		progress: 'Génération du monde',
		stages: 'Étapes',
		stageState: (stage, state) => `${stage} : ${state}`,
		inputs: 'Entrées',
		outputs: 'Sorties',
		seedNamespace: 'Espace de la graine',
		duration: 'Durée',
		entities: 'Entités',
		paramsHash: 'Empreinte des paramètres',
		generated: 'Générée à',
		ran: 'Exécution',
		parameters: 'Paramètres',
		regenerate: 'Régénérer l’étape',
		downstream: '+ les suivantes',
		auto: 'Régénérer après chaque modification',
		autoHint:
			'Désactivé, une modification marque seulement les étapes suivantes comme à refaire ; la carte garde le résultat précédent jusqu’à la régénération.'
	},
	wiki: {
		title: 'Wiki des paramètres',
		contents: 'Sommaire du wiki',
		topic: 'Thème',
		close: 'Fermer le wiki',
		failed: (cause) => `La page n’a pas pu être chargée : ${cause}`,
		loading: 'Chargement…',
		untranslated: 'Cette page n’est pas encore traduite : la voici en anglais.',
		unwritten: 'Cette page n’a pas encore été écrite.',
		unknownParam: (id) => `Paramètre inconnu ${id}`,
		missingImage: (name) => `Image manquante ${name}`,
		numberFacts: (range, fallback, log) =>
			`${range}, par défaut ${fallback}${log ? ' · curseur logarithmique' : ''}`,
		choiceFacts: (options) => `Au choix : ${options}`,
		defaultOption: (option) => `${option} (par défaut)`,
		onByDefault: 'Activé par défaut',
		offByDefault: 'Désactivé par défaut',
		textFacts: (fallback) => `Par défaut : « ${fallback} »`
	},
	layers: {
		toggle: 'Choisir ce que montre la carte',
		title: 'Couches de la carte',
		map: 'Carte',
		maps: {
			elevation: 'Relief',
			biomes: 'Biomes',
			temperature: 'Température',
			moisture: 'Humidité',
			growingSeason: 'Saison de croissance',
			tectonics: 'Soulèvement tectonique',
			sediment: 'Sédiments',
			deltaLand: 'Terres de delta',
			none: 'Vide'
		},
		season: 'Saison',
		seasons: { temperature: 'Année', summer: 'Mois chaud', winter: 'Mois froid' },
		sedimentNote: 'Épaisseur de la roche redéposée après l’érosion.',
		deltaLand: 'Terres que les cours d’eau ont gagnées sur la mer.',
		noDeltaLand: 'Aucune : le dépôt est désactivé, ou ce monde a été généré sans lui.',
		biomesByRegion: 'Les biomes suivent les limites des régions.',
		biomesByCell: 'Les biomes suivent le climat, cellule par cellule.',
		biomesWhere: 'Se règle dans Étapes › Biomes › Limites des biomes.',
		hillshade: 'Ombrer le relief',
		regions: 'Régions',
		tintBy: 'Teinter les régions par',
		tints: { plain: 'Rien', land: 'Terre / mer', plate: 'Plaques', debug: 'Débogage' },
		borders: 'Limites et sélection',
		onTop: 'Par-dessus',
		coastline: 'Trait de côte',
		rivers: 'Cours d’eau',
		lakes: 'Lacs',
		contours: 'Courbes de niveau',
		seaIce: 'Banquise',
		plates: 'Limites de plaques',
		intraplate: 'Points chauds et sutures',
		adjacency: 'Liens de voisinage',
		contourInterval: 'Une courbe tous les',
		contourStyle: 'Style des courbes',
		contourPlain: 'Simple',
		contourIlluminated: 'Éclairé',
		contourLabels: 'Altitude des courbes',
		handles: 'Poignées',
		handlesToDrag: 'Poignées à glisser',
		handleKinds: {
			regions: {
				label: 'Régions',
				title: 'Points de contrôle : glissez-les pour remodeler les régions'
			},
			rivers: {
				label: 'Cours d’eau',
				title: 'Nœuds des cours d’eau : glissez-les pour dévier leur tracé'
			},
			plates: {
				label: 'Plaques',
				title: 'Flèches de mouvement : glissez une pointe pour changer le déplacement d’une plaque'
			},
			hotspots: {
				label: 'Points chauds',
				title: 'Points chauds : glissez pour déplacer, Maj + clic pour ajouter, clic pour inspecter'
			},
			skeleton: {
				label: 'Squelette',
				title: 'Crêtes et vallées : glissez une ancre pour la déplacer, le terrain suit'
			},
			none: {
				label: 'Aucune',
				title: 'Pas de poignées : la carte sert seulement à regarder et à sélectionner'
			}
		},
		display: 'Affichage',
		shape: 'Forme',
		flat: 'Carte plane',
		globe: 'Globe',
		relief3d: 'Relief en 3D'
	},
	map: {
		regionsStale:
			'Les régions ne sont plus à jour : les cellules ne correspondent plus aux points de contrôle.',
		regenerate: 'Régénérer',
		pin: 'Glissez pour explorer ; fermez les détails pour retirer',
		ruler: 'Mesurer une distance',
		undo: (step) => (step === null ? 'Annuler' : `Annuler : ${step}`),
		redo: (step) => (step === null ? 'Rétablir' : `Rétablir : ${step}`),
		title: 'Carte',
		zoomIn: 'Zoomer',
		zoomOut: 'Dézoomer',
		resetBearing: 'Glissez pour tourner la carte, cliquez pour remettre le nord en haut',
		closePopup: 'Fermer les détails'
	},
	place: {
		surface: 'Surface',
		land: 'Terre',
		sea: 'Mer',
		island: 'Île',
		hotspotVolcano: 'Volcan de point chaud',
		arcVolcano: 'Volcan d’arc insulaire',
		coastalIsland: 'Relief côtier noyé',
		elevation: 'Altitude',
		biome: 'Biome',
		temperature: 'Température',
		seasons: 'Saisons',
		rainfall: 'Précipitations',
		growingSeason: 'Saison de croissance',
		region: (id) => `Région ${id}`,
		kind: 'Type',
		meanElevation: 'Altitude moyenne',
		meanTemperature: 'Température moyenne',
		meanRainfall: 'Précipitations moyennes',
		area: 'Superficie',
		lakes: {
			playa: 'Désert de sel',
			saline: 'Lac salé, sans exutoire',
			fresh: 'Lac d’eau douce'
		},
		depthHere: 'Profondeur ici',
		greatestDepth: 'Profondeur maximale',
		outlet: 'Exutoire',
		drains: 'Se déverse dans un cours d’eau',
		noOutlet: 'Aucun : l’eau part par évaporation',
		flow: 'Débit',
		plate: (id) => `Plaque ${id}`,
		plateKinds: { continental: 'Continentale', oceanic: 'Océanique' },
		motion: 'Mouvement',
		motionTowards: (speed, heading) => `${n.write('plateSpeed', speed)} vers ${n.compass(heading)}`,
		tectonics: 'Tectonique',
		uplift: 'Soulèvement (chaîne ou dorsale)',
		subsidence: 'Affaissement (fosse ou rift)',
		quiet: 'Intérieur de plaque calme',
		landmass: (id) => `Terre émergée ${id}`,
		water: (id) => `Étendue d’eau ${id}`
	},
	inspector: {
		title: 'Inspecteur de graphes',
		graph: 'Graphe',
		regions: 'Régions',
		rivers: 'Cours d’eau',
		riverNodes: 'Nœuds',
		segments: 'Tronçons',
		sources: 'Sources',
		confluences: 'Confluents',
		mouths: 'Embouchures',
		dryEnds: 'Pertes',
		deltas: 'Deltas',
		lakes: 'Lacs',
		maxOrder: 'Ordre maximal',
		noRivers: 'Exécutez l’étape des cours d’eau pour construire le réseau.',
		riversHint:
			'Cliquez sur un cours d’eau de la carte. Son trajet jusqu’à la mer est mis en évidence, et vous pouvez parcourir le graphe d’ici, vers l’amont ou vers l’aval.',
		segment: 'Tronçon',
		from: 'de',
		to: 'à',
		order: 'ordre',
		length: 'longueur',
		drop: 'dénivelé',
		slope: 'pente',
		discharge: 'débit estimé',
		pathToSea: 'Trajet jusqu’à la mer',
		segmentsDownstream: (count) =>
			`${n.plain(count)} ${n.plural(count, 'tronçon', 'tronçons')} vers l’aval`,
		upstream: 'Amont',
		downstream: 'Aval',
		regionNodes: 'Nœuds des régions',
		regionEdges: 'Arêtes des régions',
		controlPoints: 'Points de contrôle',
		geometries: 'Géométries',
		manualEdits: 'Modifications à la main',
		hotspotsHint:
			'Cliquez sur un point chaud de la carte. Maj + clic en ajoute un ; glissez-en un pour le déplacer.',
		skeletonHint:
			'Cliquez sur une vallée ou une crête de la carte. Glissez une ancre pour la déplacer.',
		regionsHint:
			'Cliquez sur une région ou un point de contrôle de la carte. Maj + clic ajoute un point ; glissez un point pour le déplacer.',
		plate: 'Plaque',
		kind: 'type',
		plateRegions: 'régions',
		land: 'terres',
		motion: 'mouvement',
		motionTowards: (speed, heading, edited) =>
			`${n.write('plateSpeed', speed)} vers ${n.write('angle', heading)}${edited ? ' (réglé à la main)' : ''}`,
		speed: 'Vitesse',
		heading: 'Cap',
		setMotion: 'Appliquer le mouvement',
		motionHint:
			'Ou glissez la pointe de la flèche de la plaque sur la carte, avec les limites de plaques affichées.',
		hotspot: 'Point chaud',
		position: 'position',
		addedByHand: '(ajouté à la main)',
		movedByHand: '(déplacé à la main)',
		plateOf: 'plaque',
		under: 'sous',
		underLand: 'la terre',
		underIsland: 'la mer, où il élève une île',
		underSeamount: 'la mer, un mont sous-marin',
		track: 'sillage',
		volcanoes: 'volcans',
		noTrack: 'pas encore tracé : régénérez le relief intraplaque',
		removeHotspot: 'Retirer le point chaud',
		moveHotspotHint:
			'Glissez-le sur la carte, avec les poignées des points chauds affichées, pour le déplacer.',
		valley: 'Vallée',
		drains: 'draine',
		bed: 'lit',
		bedHeights: (mouth, head) =>
			`${n.write('elevation', mouth)} à son débouché, ${n.write('elevation', head)} à sa tête`,
		ice: 'glace',
		glacial: (percent) => `creusée par des glaciers (${n.write('percent', percent)} au plus)`,
		notGlacial: 'aucune : l’eau l’a creusée',
		joins: 'rejoint',
		joinsNothing: 'rien : elle quitte ici les montagnes',
		tributaries: 'affluents',
		tributaryCount: (direct, upstream) =>
			n.plain(direct) +
			(upstream > direct ? `, ${n.plain(upstream)} vallées en amont en tout` : ''),
		edited: 'modifiée',
		anchorMoved: 'une ancre a été déplacée à la main',
		removeValley: 'Retirer la vallée',
		removeValleyHint: (upstream) =>
			`La retirer ${
				upstream === 0
					? 'n’emporte aucune autre vallée'
					: upstream === 1
						? 'emporte aussi la vallée en amont'
						: `emporte aussi les ${n.plain(upstream)} vallées en amont`
			} et laisse les hauteurs là où elle passait.`,
		ridge: 'Crête',
		crest: 'ligne de crête',
		crestHeights: (highest, lowest) =>
			`${n.write('elevation', highest)} au plus haut, ${n.write('elevation', lowest)} au plus bas`,
		moveRidgeHint:
			'Glissez ses ancres sur la carte, avec les poignées du squelette affichées, pour la déplacer.',
		controlPoint: 'Point de contrôle',
		lock: 'Verrouiller',
		unlock: 'Déverrouiller',
		removePoint: 'Retirer le point',
		region: 'Région',
		degree: 'degré',
		elevation: 'Altitude',
		min: 'min',
		mean: 'moyenne',
		max: 'max',
		climate: 'Climat',
		temperature: 'température',
		rainfall: 'précipitations',
		biome: 'biome',
		setToOcean: 'Changer en mer',
		setToLand: 'Changer en terre',
		adjacentNodes: 'Régions voisines',
		neighbour: (area, distance) => `aire ${n.decimal(area, 2)} · d ${n.decimal(distance, 2)}`
	},
	status: {
		empty: 'Pas encore de monde : générez-en un pour commencer.',
		newWorld: (seed) => `Nouveau monde à partir de la graine « ${seed} » : génération…`,
		stageRan: (stage, counts, ms, replayed) =>
			`${stage} : ${counts || 'terminé'} en ${n.write('duration', ms)}` +
			(replayed > 0
				? ` (${n.plain(replayed)} ${n.plural(replayed, 'modification réappliquée', 'modifications réappliquées')})`
				: ''),
		regenerated: (stages, ms) =>
			`${n.plain(stages)} ${n.plural(stages, 'étape régénérée', 'étapes régénérées')} en ${n.write('duration', ms)}.`,
		computed: (stages, ms) =>
			`${n.plain(stages)} ${n.plural(stages, 'étape calculée', 'étapes calculées')} en ${n.write('duration', ms)}.`,
		upToDate: 'Tout est déjà à jour.',
		imageSaved: (width, height) =>
			`Carte enregistrée en image de ${n.field(width, 0)} x ${n.field(height, 0)} pixels.`,
		imageSmaller: (width, height) =>
			`Carte enregistrée en image de ${n.field(width, 0)} x ${n.field(height, 0)} pixels, le plus que cet appareil puisse dessiner.`,
		heightmapSaved: (min, max) =>
			`Carte des hauteurs enregistrée : le noir vaut ${n.write('elevation', min)}, le blanc ${n.write('elevation', max)}.`,
		heightmapCancelled: 'Carte des hauteurs annulée.',
		heightmapStopped:
			'Le monde a changé pendant la création de sa carte des hauteurs : rien n’a été enregistré.',
		paramSet: (stage, param, value) => `${stage} : ${param} = ${value}`,
		detailSet: (level) => `Détail du tracé : ${level.toLowerCase()}.`,
		topicReset: (topic, count) =>
			`${topic} : ${n.plain(count)} ${n.plural(count, 'paramètre réinitialisé', 'paramètres réinitialisés')}.`,
		riverNodeMoved: (id) => `Nœud de cours d’eau ${id} déplacé.`,
		plateMotion: (id, speed, heading) =>
			`Plaque ${id} réglée à ${n.write('plateSpeed', speed)} vers ${n.write('angle', heading)}.`,
		moved: (id) => `Déplacement de ${id}.`,
		added: (id) => `Ajout de ${id}.`,
		removed: (id) => `Retrait de ${id}.`,
		valleyRemoved: (id) => `Retrait de ${id} et des vallées en amont.`,
		locked: (id) => `Point ${id} verrouillé.`,
		unlocked: (id) => `Point ${id} déverrouillé.`,
		setToLand: (id) => `Région ${id} changée en terre.`,
		setToOcean: (id) => `Région ${id} changée en mer.`,
		undoing: (step) => `Annulation : ${step}…`,
		undone: (step) => `Annulé : ${step}.`,
		redoing: (step) => `Rétablissement : ${step}…`,
		redone: (step) => `Rétabli : ${step}.`,
		loadingRecipe: (name) => `Chargement de la recette « ${name} »…`,
		openingSaved: 'Ouverture du monde enregistré…',
		backToWorld: (name) => `Retour au monde « ${name} ».`,
		loadedWorld: (name) => `Monde « ${name} » chargé.`,
		loadedRecipe: (name) => `Recette « ${name} » chargée.`,
		recipeDiffers: (name, stages) =>
			`Recette « ${name} » chargée ; régénérée avec des différences dans : ${stages}.`,
		upgradingPlanet: (name) => `Mise à jour de la planète « ${name} »…`,
		upgradedPlanet: (name, lost) => {
			const edits =
				lost === 0
					? 'Toutes ses modifications s’appliquent encore.'
					: `${n.plain(lost)} de ses modifications ${n.plural(lost, 'ne trouve plus ce qu’elle désigne, et reste', 'ne trouvent plus ce qu’elles désignent, et restent')} dans le journal.`;
			return `Planète « ${name} » étendue jusqu’à ses pôles et régénérée. ${edits}`;
		}
	},
	errors: {
		exportFailed: (why) => `Échec de l’export : ${why}`,
		importFailed: (why) => `Échec de l’import : ${why}`,
		openFailed: (why) => `Le monde enregistré n’a pas pu être ouvert : ${why}`,
		notWorld: 'ce fichier n’est pas un monde',
		damaged: (cause) => `le fichier du monde est endommagé (${cause})`,
		newer: (version) =>
			`ce fichier vient d’une version plus récente de l’application (format de monde ${n.plain(version)})`,
		stageFailed: (stage, cause) => `${stage} : cette étape a échoué. ${cause}`,
		other: (cause) => `Erreur : ${cause}`
	}
};

/**
 * Sets French's spaces in every text and in what every function gives, so that
 * the catalogue above can be written with plain ones.
 */
function typeset<T>(value: T): T {
	if (typeof value === 'string') {
		return spaced(value) as T;
	}
	if (typeof value === 'function') {
		return ((...args: unknown[]) => typeset(value(...args) as unknown)) as T;
	}
	if (value && typeof value === 'object' && !Array.isArray(value)) {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeset(v)])) as T;
	}
	return value;
}

export const fr: Catalogue = { ...typeset(texts), numbers: n };
