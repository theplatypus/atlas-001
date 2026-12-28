<script lang="ts">
	import { editor, trackWorld } from '../stores/editorStore.svelte.js';
	import {
		GRAPH_CONTROL_POINTS,
		GRAPH_HOTSPOT_TRACKS,
		GRAPH_HOTSPOTS,
		GRAPH_PLATES,
		GRAPH_REGIONS,
		GRAPH_RIVERS,
		ISLAND_HOTSPOT
	} from '$world/model/types.js';
	import type { HotspotAttributes } from '$world/generation/steps/hotspots.js';
	import type { HotspotTrackAttributes } from '$world/generation/steps/intraplate.js';
	import { islandAt } from '$world/generation/land.js';
	import { MAX_PLATE_SPEED } from '$world/generation/steps/plates.js';
	import type { PlateAttributes } from '$world/generation/steps/plates.js';
	import type { RegionId, ValleyId } from '$world/model/ids.js';
	import { ridgeFacts, valleyFacts } from '$world/skeleton/inspect.js';
	import { writeAttribute } from '../attributeText.js';
	import NumberField from './NumberField.svelte';
	import { language } from '$i18n/language.svelte.js';
	import type { RiverEdgeAttributes } from '$world/generation/steps/rivers.js';
	import { biomeById } from '$world/biome/biomes.js';
	import type { BiomeId } from '$world/biome/biomes.js';

	const text = $derived(language.text);
	const said = $derived(text.inspector);
	const n = $derived(text.numbers);

	/**
	 * A region is shown here as a graph node; the map shows the same region as a
	 * polygon. Selection is shared, so the two views are two readings of one
	 * object.
	 */
	const summary = $derived.by(() => {
		trackWorld();
		const regions = editor.world.graphs.get(GRAPH_REGIONS);
		const points = editor.world.graphs.get(GRAPH_CONTROL_POINTS);
		return {
			regionNodes: regions?.order ?? 0,
			regionEdges: regions?.size ?? 0,
			pointNodes: points?.order ?? 0,
			geometries: editor.world.geometries.size,
			edits: editor.world.edits.length
		};
	});

	const region = $derived.by(() => {
		trackWorld();
		const id = editor.selectedRegionId;
		const graph = editor.world.graphs.get(GRAPH_REGIONS);
		if (!id || !graph?.hasNode(id)) return null;
		const attributes = graph.getNodeAttributes(id) as Record<string, unknown>;
		const neighbors = graph.neighbors(id).map((neighborId) => ({
			id: neighborId as RegionId,
			area: graph.getNodeAttribute(neighborId, 'area') as number,
			length: graph.getEdgeAttribute(graph.edge(id, neighborId)!, 'length') as number
		}));
		neighbors.sort((a, b) => a.id.localeCompare(b.id));
		const elevation = attributes.elevation as
			{ min: number; mean: number; max: number } | undefined;
		// Present only once the climate stage has run.
		const climate =
			attributes.temperatureMean === undefined
				? undefined
				: {
						temperature: attributes.temperatureMean as number,
						moisture: attributes.moistureMean as number,
						biome: attributes.biome as BiomeId | undefined
					};
		return { id, attributes, neighbors, elevation, climate };
	});

	/** The selected river segment, with the nodes it runs between. */
	const riverEdge = $derived.by(() => {
		trackWorld();
		const id = editor.selectedRiverEdgeId;
		const graph = editor.world.graphs.get(GRAPH_RIVERS);
		if (!id || !graph?.hasEdge(id)) return null;
		const attributes = graph.getEdgeAttributes(id) as unknown as RiverEdgeAttributes;
		const source = graph.source(id);
		const target = graph.target(id);
		return {
			id,
			attributes,
			source,
			target,
			sourceKind: graph.getNodeAttribute(source, 'kind') as string,
			targetKind: graph.getNodeAttribute(target, 'kind') as string,
			upstream: graph.inEdges(source),
			downstream: graph.outEdges(target)
		};
	});

	const riverNode = $derived.by(() => {
		trackWorld();
		const id = editor.selectedRiverNodeId;
		const graph = editor.world.graphs.get(GRAPH_RIVERS);
		if (!id || !graph?.hasNode(id)) return null;
		return {
			id,
			kind: graph.getNodeAttribute(id, 'kind') as string,
			attributes: graph.getNodeAttributes(id) as Record<string, unknown>,
			upstream: graph.inEdges(id),
			downstream: graph.outEdges(id)
		};
	});

	const pathToMouth = $derived(editor.riverPathToMouth);
	const riverStats = $derived(editor.riverStats);

	/** The selected plate, or the one under the selected region. */
	const plate = $derived.by(() => {
		trackWorld();
		const id = editor.selectedPlateId;
		const graph = editor.world.graphs.get(GRAPH_PLATES);
		if (!id || !graph?.hasNode(id)) return null;
		return { id, attributes: graph.getNodeAttributes(id) as unknown as PlateAttributes };
	});

	// Draft values for the motion form, reset whenever another plate, or a new
	// motion for this one, comes in.
	let speedDraft = $state(0);
	let headingDraft = $state(0);
	$effect(() => {
		if (!plate) return;
		speedDraft = plate.attributes.speed;
		headingDraft = plate.attributes.heading;
	});

	function applyMotion(): void {
		if (!plate) return;
		editor.setPlateMotion(
			plate.id,
			Math.min(MAX_PLATE_SPEED, Math.max(0, speedDraft)),
			((headingDraft % 360) + 360) % 360
		);
	}

	/**
	 * The selected hotspot: where it is from the hotspots, and what the
	 * intra-plate stage made of it - its plate, its track - once that has run.
	 */
	const hotspot = $derived.by(() => {
		trackWorld();
		if (editor.selection?.kind !== 'hotspot') return null;
		const id = editor.selection.id;
		const graph = editor.world.graphs.get(GRAPH_HOTSPOTS);
		if (!graph?.hasNode(id)) return null;
		const attributes = graph.getNodeAttributes(id) as unknown as HotspotAttributes;
		const tracks = editor.world.graphs.get(GRAPH_HOTSPOT_TRACKS);
		const track = tracks?.hasNode(id)
			? (tracks.getNodeAttributes(id) as unknown as HotspotTrackAttributes)
			: undefined;
		const [x, y] = attributes.position;
		return {
			id,
			attributes,
			track,
			island: track && !track.land ? islandAt(editor.world, x, y, ISLAND_HOTSPOT) : false
		};
	});

	/** The selected valley or ridge of the relief skeleton. */
	const valley = $derived.by(() => {
		trackWorld();
		return editor.selection?.kind === 'valley'
			? valleyFacts(editor.world, editor.selection.id)
			: undefined;
	});
	const ridge = $derived.by(() => {
		trackWorld();
		return editor.selection?.kind === 'ridge'
			? ridgeFacts(editor.world, editor.selection.id)
			: undefined;
	});

	const point = $derived.by(() => {
		trackWorld();
		const id = editor.selectedControlPointId;
		const graph = editor.world.graphs.get(GRAPH_CONTROL_POINTS);
		if (!id || !graph?.hasNode(id)) return null;
		return { id, attributes: graph.getNodeAttributes(id) as Record<string, unknown> };
	});
</script>

<section class="panel">
	<h2>{said.title}</h2>

	<div class="modes" role="group" aria-label={said.graph}>
		<button
			class:active={editor.graphMode === 'regions'}
			data-testid="mode-regions"
			onclick={() => (editor.graphMode = 'regions')}>{said.regions}</button
		>
		<button
			class:active={editor.graphMode === 'rivers'}
			data-testid="mode-rivers"
			onclick={() => (editor.graphMode = 'rivers')}>{said.rivers}</button
		>
	</div>

	{#if editor.graphMode === 'rivers'}
		{#if riverStats}
			<dl class="counts" data-testid="river-counts">
				<dt>{said.riverNodes}</dt>
				<dd data-testid="river-node-count">{n.plain(riverStats.nodes)}</dd>
				<dt>{said.segments}</dt>
				<dd data-testid="river-edge-count">{n.plain(riverStats.edges)}</dd>
				<dt>{said.sources}</dt>
				<dd>{n.plain(riverStats.sources)}</dd>
				<dt>{said.confluences}</dt>
				<dd>{n.plain(riverStats.junctions)}</dd>
				<dt>{said.mouths}</dt>
				<dd>{n.plain(riverStats.mouths)}</dd>
				<dt>{said.dryEnds}</dt>
				<dd data-testid="river-sink-count">{n.plain(riverStats.sinks)}</dd>
				<dt>{said.deltas}</dt>
				<dd data-testid="river-delta-count">{n.plain(riverStats.deltas)}</dd>
				<dt>{said.lakes}</dt>
				<dd data-testid="lake-count">{n.plain(riverStats.lakes)}</dd>
				<dt>{said.maxOrder}</dt>
				<dd data-testid="river-max-order">{n.plain(riverStats.maxOrder)}</dd>
			</dl>
		{:else}
			<p class="hint">{said.noRivers}</p>
		{/if}

		{#if !riverEdge && !riverNode && riverStats}
			<p class="hint">{said.riversHint}</p>
		{/if}

		{#if riverNode}
			<article data-testid="river-node-inspector">
				<h3>{text.word(riverNode.kind)} <span class="mono">{riverNode.id}</span></h3>
				<dl>
					{#each Object.entries(riverNode.attributes) as [key, value] (key)}
						<dt>{text.attribute(key)}</dt>
						<dd>{writeAttribute(text, value)}</dd>
					{/each}
				</dl>
			</article>
		{/if}

		{#if riverEdge}
			<article data-testid="river-edge-inspector">
				<h3>
					{said.segment} <span class="mono" data-testid="river-edge-id">{riverEdge.id}</span>
				</h3>
				<dl>
					<dt>{said.from}</dt>
					<dd class="mono">{riverEdge.source} ({text.word(riverEdge.sourceKind)})</dd>
					<dt>{said.to}</dt>
					<dd class="mono">{riverEdge.target} ({text.word(riverEdge.targetKind)})</dd>
					<dt>{said.order}</dt>
					<dd data-testid="river-edge-order">{n.plain(riverEdge.attributes.order)}</dd>
					<dt>{said.length}</dt>
					<dd>{n.plain(riverEdge.attributes.length, 4)}</dd>
					<dt>{said.drop}</dt>
					<dd>{n.write('elevation', riverEdge.attributes.drop)}</dd>
					<dt>{said.slope}</dt>
					<dd>{n.write('mapSlope', riverEdge.attributes.slope)}</dd>
					<dt>{said.discharge}</dt>
					<dd>{n.write('cells', riverEdge.attributes.accumulation)}</dd>
				</dl>

				<h4>{said.pathToSea}</h4>
				<p class="path" data-testid="river-path-length">
					{said.segmentsDownstream(pathToMouth.length)}
				</p>

				{#if riverEdge.upstream.length}
					<h4>{said.upstream}</h4>
					<ul class="neighbors" data-testid="river-upstream">
						{#each riverEdge.upstream as edgeId (edgeId)}
							<li>
								<button onclick={() => editor.selectRiverEdge(edgeId)}>
									<span class="mono">{edgeId}</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
				{#if riverEdge.downstream.length}
					<h4>{said.downstream}</h4>
					<ul class="neighbors" data-testid="river-downstream">
						{#each riverEdge.downstream as edgeId (edgeId)}
							<li>
								<button onclick={() => editor.selectRiverEdge(edgeId)}>
									<span class="mono">{edgeId}</span>
								</button>
							</li>
						{/each}
					</ul>
				{/if}
			</article>
		{/if}
	{:else}
		<dl class="counts">
			<dt>{said.regionNodes}</dt>
			<dd data-testid="region-node-count">{n.plain(summary.regionNodes)}</dd>
			<dt>{said.regionEdges}</dt>
			<dd data-testid="region-edge-count">{n.plain(summary.regionEdges)}</dd>
			<dt>{said.controlPoints}</dt>
			<dd data-testid="control-point-count">{n.plain(summary.pointNodes)}</dd>
			<dt>{said.geometries}</dt>
			<dd data-testid="geometry-count">{n.plain(summary.geometries)}</dd>
			<dt>{said.manualEdits}</dt>
			<dd data-testid="edit-count">{n.plain(summary.edits)}</dd>
		</dl>

		{#if !region && !point && !hotspot && !valley && !ridge}
			<p class="hint">
				{editor.handles === 'hotspots'
					? said.hotspotsHint
					: editor.handles === 'skeleton'
						? said.skeletonHint
						: said.regionsHint}
			</p>
		{/if}

		{#if plate}
			<article data-testid="plate-inspector">
				<h3>{said.plate} <span class="mono" data-testid="plate-id">{plate.id}</span></h3>
				<dl>
					<dt>{said.kind}</dt>
					<dd>{text.word(plate.attributes.kind)}</dd>
					<dt>{said.plateRegions}</dt>
					<dd>{n.plain(plate.attributes.regionCount)}</dd>
					<dt>{said.land}</dt>
					<dd>{n.write('percent', plate.attributes.landShare * 100)}</dd>
					<dt>{said.motion}</dt>
					<dd data-testid="plate-motion">
						{said.motionTowards(
							plate.attributes.speed,
							plate.attributes.heading,
							Boolean(plate.attributes.motionEdited)
						)}
					</dd>
				</dl>
				<form
					class="motion"
					onsubmit={(event) => {
						event.preventDefault();
						applyMotion();
					}}
				>
					<label>
						{said.speed}
						<span class="field">
							<NumberField
								min={0}
								max={MAX_PLATE_SPEED}
								step={0.5}
								digits={1}
								live
								value={speedDraft}
								onvalue={(next) => (speedDraft = next)}
								testid="plate-speed"
							/>
							{n.unit('plateSpeed')}
						</span>
					</label>
					<label>
						{said.heading}
						<span class="field">
							<NumberField
								min={0}
								max={359}
								step={5}
								digits={0}
								live
								value={headingDraft}
								onvalue={(next) => (headingDraft = next)}
								testid="plate-heading"
							/>
							{n.unit('angle')}
						</span>
					</label>
					<button type="submit" data-testid="apply-plate-motion">{said.setMotion}</button>
				</form>
				<p class="hint">{said.motionHint}</p>
			</article>
		{/if}

		{#if hotspot}
			<article data-testid="hotspot-inspector">
				<h3>{said.hotspot} <span class="mono" data-testid="hotspot-id">{hotspot.id}</span></h3>
				<dl>
					<dt>{said.position}</dt>
					<dd data-testid="hotspot-position">
						{n.place(hotspot.attributes.position[0], hotspot.attributes.position[1])}
						{hotspot.attributes.manual
							? said.addedByHand
							: hotspot.attributes.moved
								? said.movedByHand
								: ''}
					</dd>
					{#if hotspot.track}
						<dt>{said.plateOf}</dt>
						<dd data-testid="hotspot-plate">{hotspot.track.plate}</dd>
						<dt>{said.under}</dt>
						<dd data-testid="hotspot-surface">
							{hotspot.track.land
								? said.underLand
								: hotspot.island
									? said.underIsland
									: said.underSeamount}
						</dd>
						<dt>{said.track}</dt>
						<dd data-testid="hotspot-track">{n.write('distance', hotspot.track.trackLength)}</dd>
						<dt>{said.volcanoes}</dt>
						<dd data-testid="hotspot-volcanoes">{n.plain(hotspot.track.volcanoes)}</dd>
					{:else}
						<dt>{said.track}</dt>
						<dd>{said.noTrack}</dd>
					{/if}
				</dl>
				<div class="actions">
					<button data-testid="remove-hotspot" onclick={() => editor.removeHotspot(hotspot.id)}
						>{said.removeHotspot}</button
					>
				</div>
				<p class="hint">{said.moveHotspotHint}</p>
			</article>
		{/if}

		{#if valley}
			<article data-testid="valley-inspector">
				<h3>{said.valley} <span class="mono" data-testid="valley-id">{valley.id}</span></h3>
				<dl>
					<dt>{said.order}</dt>
					<dd data-testid="valley-order">{n.plain(valley.order)}</dd>
					<dt>{said.length}</dt>
					<dd data-testid="valley-length">{n.write('distance', valley.lengthKm)}</dd>
					<dt>{said.drains}</dt>
					<dd data-testid="valley-area">{n.write('area', valley.areaKm2)}</dd>
					<dt>{said.bed}</dt>
					<dd data-testid="valley-bed">{said.bedHeights(valley.mouthZ, valley.headZ)}</dd>
					<dt>{said.ice}</dt>
					<dd data-testid="valley-ice">
						{valley.glacial >= 0.05 ? said.glacial(valley.glacial * 100) : said.notGlacial}
					</dd>
					<dt>{said.joins}</dt>
					<dd data-testid="valley-joins">
						{#if valley.joins}
							<button
								data-testid="valley-parent"
								onclick={() => editor.selectValley(valley.joins!)}
							>
								<span class="mono">{valley.joins}</span>
							</button>
						{:else}{said.joinsNothing}{/if}
					</dd>
					<dt>{said.tributaries}</dt>
					<dd data-testid="valley-tributaries">
						{said.tributaryCount(valley.tributaries, valley.upstream)}
					</dd>
					{#if valley.moved}
						<dt>{said.edited}</dt>
						<dd>{said.anchorMoved}</dd>
					{/if}
				</dl>
				<div class="actions">
					<button
						data-testid="remove-valley"
						onclick={() => editor.removeValley(valley.id as ValleyId)}>{said.removeValley}</button
					>
				</div>
				<p class="hint">{said.removeValleyHint(valley.upstream)}</p>
			</article>
		{/if}

		{#if ridge}
			<article data-testid="ridge-inspector">
				<h3>{said.ridge} <span class="mono" data-testid="ridge-id">{ridge.id}</span></h3>
				<dl>
					<dt>{said.length}</dt>
					<dd data-testid="ridge-length">{n.write('distance', ridge.lengthKm)}</dd>
					<dt>{said.crest}</dt>
					<dd data-testid="ridge-crest">{said.crestHeights(ridge.highestZ, ridge.lowestZ)}</dd>
					{#if ridge.moved}
						<dt>{said.edited}</dt>
						<dd>{said.anchorMoved}</dd>
					{/if}
				</dl>
				<p class="hint">{said.moveRidgeHint}</p>
			</article>
		{/if}

		{#if point}
			<article data-testid="point-inspector">
				<h3>{said.controlPoint} <span class="mono">{point.id}</span></h3>
				<dl>
					{#each Object.entries(point.attributes) as [key, value] (key)}
						<dt>{text.attribute(key)}</dt>
						<dd>{writeAttribute(text, value)}</dd>
					{/each}
				</dl>
				<div class="actions">
					<button onclick={() => editor.toggleControlPointLock(point.id)}>
						{point.attributes.locked ? said.unlock : said.lock}
					</button>
					<button onclick={() => editor.removeControlPoint(point.id)}>{said.removePoint}</button>
				</div>
			</article>
		{/if}

		{#if region}
			<article data-testid="region-inspector">
				<h3>{said.region} <span class="mono" data-testid="region-id">{region.id}</span></h3>
				<dl>
					{#each Object.entries(region.attributes) as [key, value] (key)}
						{#if key !== 'elevation' && key !== 'temperatureMean' && key !== 'moistureMean' && key !== 'biome'}
							<dt>{text.attribute(key)}</dt>
							<dd class:mono={key === 'geometryId' || key === 'sourceControlPointId'}>
								{writeAttribute(text, value)}
							</dd>
						{/if}
					{/each}
					<dt>{said.degree}</dt>
					<dd data-testid="region-degree">{n.plain(region.neighbors.length)}</dd>
				</dl>

				{#if region.elevation}
					<h4>{said.elevation}</h4>
					<dl data-testid="region-elevation">
						<dt>{said.min}</dt>
						<dd>{n.write('elevation', region.elevation.min)}</dd>
						<dt>{said.mean}</dt>
						<dd data-testid="region-elevation-mean">
							{n.write('elevation', region.elevation.mean)}
						</dd>
						<dt>{said.max}</dt>
						<dd>{n.write('elevation', region.elevation.max)}</dd>
					</dl>
				{/if}

				{#if region.climate}
					<h4>{said.climate}</h4>
					<dl data-testid="region-climate">
						<dt>{said.temperature}</dt>
						<dd data-testid="region-temperature">
							{n.write('temperature', region.climate.temperature)}
						</dd>
						<dt>{said.rainfall}</dt>
						<dd data-testid="region-moisture">{n.write('rainfall', region.climate.moisture)}</dd>
						{#if region.climate.biome}
							<dt>{said.biome}</dt>
							<dd data-testid="region-biome">
								<span
									class="swatch"
									style="background: rgb({biomeById(region.climate.biome).color.join(',')})"
								></span>
								{text.world.biomes[region.climate.biome]}
							</dd>
						{/if}
					</dl>
				{/if}

				{#if region.attributes.land !== undefined}
					<div class="actions">
						<button onclick={() => editor.toggleRegionLand(region.id)} data-testid="toggle-land">
							{region.attributes.land ? said.setToOcean : said.setToLand}
						</button>
					</div>
				{/if}

				<h4>{said.adjacentNodes}</h4>
				<ul class="neighbors" data-testid="region-neighbors">
					{#each region.neighbors as neighbor (neighbor.id)}
						<li>
							<button onclick={() => editor.selectRegion(neighbor.id)}>
								<span class="mono">{neighbor.id}</span>
								<span class="meta">{said.neighbour(neighbor.area, neighbor.length)}</span>
							</button>
						</li>
					{/each}
				</ul>
			</article>
		{/if}
	{/if}
</section>

<style>
	.motion {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 0.4rem;
		align-items: end;
		margin-top: 0.4rem;
	}
	.motion label {
		display: grid;
		gap: 0.15rem;
		font-size: 0.75rem;
	}
	.motion .field {
		display: grid;
		grid-template-columns: 1fr auto;
		align-items: center;
		gap: 0.3rem;
	}
	.motion button {
		grid-column: span 2;
	}
	.hint {
		font-size: 0.72rem;
		opacity: 0.7;
		margin: 0.3rem 0 0;
	}
	.panel {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}
	h2 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		margin: 0;
		color: var(--muted);
	}
	h3 {
		font-size: 0.85rem;
		margin: 0 0 0.4rem;
	}
	h4 {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		margin: 0.6rem 0 0.3rem;
	}
	dl {
		display: grid;
		/* A long name wraps rather than squeeze its value out. */
		grid-template-columns: fit-content(50%) 1fr;
		gap: 0.15rem 0.6rem;
		margin: 0;
		font-size: 0.78rem;
	}
	dt {
		color: var(--muted);
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.counts {
		padding-bottom: 0.5rem;
		border-bottom: 1px solid var(--border);
	}
	.hint {
		font-size: 0.78rem;
		color: var(--muted);
		margin: 0;
	}
	.mono {
		font-family: ui-monospace, monospace;
		font-size: 0.74rem;
	}
	.swatch {
		display: inline-block;
		width: 0.6rem;
		height: 0.6rem;
		border-radius: 2px;
		margin-right: 0.3rem;
		vertical-align: -1px;
	}
	.neighbors {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		max-height: 16rem;
		overflow: auto;
	}
	.neighbors button {
		width: 100%;
		display: flex;
		justify-content: space-between;
		gap: 0.5rem;
		text-align: left;
		background: var(--surface);
		border: 1px solid transparent;
		color: var(--text);
		padding: 0.3rem 0.45rem;
		border-radius: 3px;
		cursor: pointer;
	}
	.neighbors button:hover {
		border-color: var(--border);
	}
	.meta {
		color: var(--muted);
		font-size: 0.7rem;
	}
	.actions {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.5rem;
	}
	.modes {
		display: flex;
		gap: 2px;
	}
	.modes button {
		flex: 1;
		font-size: 0.74rem;
		padding: 0.25rem 0.4rem;
	}
	.modes button.active {
		background: #24406b;
		border-color: #3f6ea8;
	}
	.path {
		margin: 0;
		font-size: 0.78rem;
		color: var(--muted);
	}
</style>
