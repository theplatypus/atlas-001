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
	import { biomeById } from '$world/biome/biomes.js';
	import type { BiomeId } from '$world/biome/biomes.js';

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
		const attributes = graph.getEdgeAttributes(id) as Record<string, unknown>;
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
		editor.setPlateMotion(plate.id, Number(speedDraft), Number(headingDraft));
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

	/** Lengths and areas read best rounded to what they can mean. */
	function km(value: number): string {
		return value >= 10 ? `${Math.round(value)} km` : `${value.toFixed(1)} km`;
	}

	const point = $derived.by(() => {
		trackWorld();
		const id = editor.selectedControlPointId;
		const graph = editor.world.graphs.get(GRAPH_CONTROL_POINTS);
		if (!id || !graph?.hasNode(id)) return null;
		return { id, attributes: graph.getNodeAttributes(id) as Record<string, unknown> };
	});

	function fmt(value: unknown): string {
		if (typeof value === 'number') return value.toFixed(4).replace(/\.?0+$/, '');
		if (Array.isArray(value)) return value.map(fmt).join(', ');
		if (value && typeof value === 'object') {
			return Object.entries(value as Record<string, unknown>)
				.map(([k, v]) => `${k} ${fmt(v)}`)
				.join(' · ');
		}
		return String(value);
	}

	/** Elevation reads better in metres than in the generic attribute formatter. */
	function metres(value: unknown): string {
		return typeof value === 'number' ? `${Math.round(value)} m` : '—';
	}
</script>

<section class="panel">
	<h2>Graph inspector</h2>

	<div class="modes" role="group" aria-label="Graph">
		<button
			class:active={editor.graphMode === 'regions'}
			data-testid="mode-regions"
			onclick={() => (editor.graphMode = 'regions')}>Regions</button
		>
		<button
			class:active={editor.graphMode === 'rivers'}
			data-testid="mode-rivers"
			onclick={() => (editor.graphMode = 'rivers')}>Rivers</button
		>
	</div>

	{#if editor.graphMode === 'rivers'}
		{#if riverStats}
			<dl class="counts" data-testid="river-counts">
				<dt>River nodes</dt>
				<dd data-testid="river-node-count">{riverStats.nodes}</dd>
				<dt>Segments</dt>
				<dd data-testid="river-edge-count">{riverStats.edges}</dd>
				<dt>Sources</dt>
				<dd>{riverStats.sources}</dd>
				<dt>Confluences</dt>
				<dd>{riverStats.junctions}</dd>
				<dt>Mouths</dt>
				<dd>{riverStats.mouths}</dd>
				<dt>Dry ends</dt>
				<dd data-testid="river-sink-count">{riverStats.sinks}</dd>
				<dt>Deltas</dt>
				<dd data-testid="river-delta-count">{riverStats.deltas}</dd>
				<dt>Lakes</dt>
				<dd data-testid="lake-count">{riverStats.lakes}</dd>
				<dt>Max order</dt>
				<dd data-testid="river-max-order">{riverStats.maxOrder}</dd>
			</dl>
		{:else}
			<p class="hint">Run the river stage to build the network.</p>
		{/if}

		{#if !riverEdge && !riverNode && riverStats}
			<p class="hint">
				Click a river on the map. Its path to the sea is highlighted, and you can walk the graph
				upstream or downstream from here.
			</p>
		{/if}

		{#if riverNode}
			<article data-testid="river-node-inspector">
				<h3>{riverNode.attributes.kind} <span class="mono">{riverNode.id}</span></h3>
				<dl>
					{#each Object.entries(riverNode.attributes) as [key, value] (key)}
						<dt>{key}</dt>
						<dd>{fmt(value)}</dd>
					{/each}
				</dl>
			</article>
		{/if}

		{#if riverEdge}
			<article data-testid="river-edge-inspector">
				<h3>Segment <span class="mono" data-testid="river-edge-id">{riverEdge.id}</span></h3>
				<dl>
					<dt>from</dt>
					<dd class="mono">{riverEdge.source} ({riverEdge.sourceKind})</dd>
					<dt>to</dt>
					<dd class="mono">{riverEdge.target} ({riverEdge.targetKind})</dd>
					<dt>order</dt>
					<dd data-testid="river-edge-order">{riverEdge.attributes.order}</dd>
					<dt>length</dt>
					<dd>{fmt(riverEdge.attributes.length)}</dd>
					<dt>drop</dt>
					<dd>{metres(riverEdge.attributes.drop)}</dd>
					<dt>slope</dt>
					<dd>{fmt(riverEdge.attributes.slope)} m/unit</dd>
					<dt>discharge proxy</dt>
					<dd>{fmt(riverEdge.attributes.accumulation)} cells</dd>
				</dl>

				<h4>Path to the sea</h4>
				<p class="path" data-testid="river-path-length">
					{pathToMouth.length} segment{pathToMouth.length === 1 ? '' : 's'} downstream
				</p>

				{#if riverEdge.upstream.length}
					<h4>Upstream</h4>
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
					<h4>Downstream</h4>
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
			<dt>Region nodes</dt>
			<dd data-testid="region-node-count">{summary.regionNodes}</dd>
			<dt>Region edges</dt>
			<dd data-testid="region-edge-count">{summary.regionEdges}</dd>
			<dt>Control points</dt>
			<dd data-testid="control-point-count">{summary.pointNodes}</dd>
			<dt>Geometries</dt>
			<dd data-testid="geometry-count">{summary.geometries}</dd>
			<dt>Manual edits</dt>
			<dd data-testid="edit-count">{summary.edits}</dd>
		</dl>

		{#if !region && !point && !hotspot && !valley && !ridge}
			<p class="hint">
				{#if editor.handles === 'hotspots'}
					Click a hotspot on the map. Shift-click adds one; drag one to move it.
				{:else if editor.handles === 'skeleton'}
					Click a valley or a ridge on the map. Drag an anchor to move it.
				{:else}
					Click a region or a control point on the map. Shift-click adds a point; drag a point to
					move it.
				{/if}
			</p>
		{/if}

		{#if plate}
			<article data-testid="plate-inspector">
				<h3>Plate <span class="mono" data-testid="plate-id">{plate.id}</span></h3>
				<dl>
					<dt>kind</dt>
					<dd>{plate.attributes.kind}</dd>
					<dt>regions</dt>
					<dd>{plate.attributes.regionCount}</dd>
					<dt>land</dt>
					<dd>{Math.round(plate.attributes.landShare * 100)}%</dd>
					<dt>motion</dt>
					<dd data-testid="plate-motion">
						{plate.attributes.speed.toFixed(1)} cm/yr towards {plate.attributes.heading.toFixed(0)}°
						{#if plate.attributes.motionEdited}(set by hand){/if}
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
						Speed (cm/yr)
						<input
							type="number"
							min="0"
							max={MAX_PLATE_SPEED}
							step="0.5"
							bind:value={speedDraft}
							data-testid="plate-speed"
						/>
					</label>
					<label>
						Heading (°)
						<input
							type="number"
							min="0"
							max="359"
							step="5"
							bind:value={headingDraft}
							data-testid="plate-heading"
						/>
					</label>
					<button type="submit" data-testid="apply-plate-motion">Set motion</button>
				</form>
				<p class="hint">
					Or drag the tip of the plate's arrow on the map, with plate boundaries shown.
				</p>
			</article>
		{/if}

		{#if hotspot}
			<article data-testid="hotspot-inspector">
				<h3>Hotspot <span class="mono" data-testid="hotspot-id">{hotspot.id}</span></h3>
				<dl>
					<dt>position</dt>
					<dd data-testid="hotspot-position">
						{hotspot.attributes.position[0].toFixed(2)}°, {hotspot.attributes.position[1].toFixed(
							2
						)}°
						{#if hotspot.attributes.manual}(added by hand){:else if hotspot.attributes.moved}(moved
							by hand){/if}
					</dd>
					{#if hotspot.track}
						<dt>plate</dt>
						<dd data-testid="hotspot-plate">{hotspot.track.plate}</dd>
						<dt>under</dt>
						<dd data-testid="hotspot-surface">
							{#if hotspot.track.land}land{:else if hotspot.island}sea, rising into an island{:else}sea,
								a seamount{/if}
						</dd>
						<dt>track</dt>
						<dd data-testid="hotspot-track">{Math.round(hotspot.track.trackLength)} km</dd>
						<dt>volcanoes</dt>
						<dd data-testid="hotspot-volcanoes">{hotspot.track.volcanoes}</dd>
					{:else}
						<dt>track</dt>
						<dd>not traced yet: regenerate the intra-plate relief</dd>
					{/if}
				</dl>
				<div class="actions">
					<button data-testid="remove-hotspot" onclick={() => editor.removeHotspot(hotspot.id)}
						>Remove hotspot</button
					>
				</div>
				<p class="hint">Drag it on the map, with hotspot handles shown, to move it.</p>
			</article>
		{/if}

		{#if valley}
			<article data-testid="valley-inspector">
				<h3>Valley <span class="mono" data-testid="valley-id">{valley.id}</span></h3>
				<dl>
					<dt>order</dt>
					<dd data-testid="valley-order">{valley.order}</dd>
					<dt>length</dt>
					<dd data-testid="valley-length">{km(valley.lengthKm)}</dd>
					<dt>drains</dt>
					<dd data-testid="valley-area">{Math.round(valley.areaKm2).toLocaleString('en')} km²</dd>
					<dt>bed</dt>
					<dd data-testid="valley-bed">
						{metres(valley.mouthZ)} at its mouth, {metres(valley.headZ)} at its head
					</dd>
					<dt>ice</dt>
					<dd data-testid="valley-ice">
						{#if valley.glacial >= 0.05}glaciers carved it ({Math.round(valley.glacial * 100)}% at
							most){:else}none: water cut it{/if}
					</dd>
					<dt>joins</dt>
					<dd data-testid="valley-joins">
						{#if valley.joins}
							<button
								data-testid="valley-parent"
								onclick={() => editor.selectValley(valley.joins!)}
							>
								<span class="mono">{valley.joins}</span>
							</button>
						{:else}nothing: it leaves the mountains here{/if}
					</dd>
					<dt>tributaries</dt>
					<dd data-testid="valley-tributaries">
						{valley.tributaries}{#if valley.upstream > valley.tributaries}, {valley.upstream} valleys
							upstream in all{/if}
					</dd>
					{#if valley.moved}
						<dt>edited</dt>
						<dd>an anchor was moved by hand</dd>
					{/if}
				</dl>
				<div class="actions">
					<button
						data-testid="remove-valley"
						onclick={() => editor.removeValley(valley.id as ValleyId)}>Remove valley</button
					>
				</div>
				<p class="hint">
					Removing it takes {valley.upstream === 0
						? 'no other valley'
						: valley.upstream === 1
							? 'the valley upstream of it'
							: `the ${valley.upstream} valleys upstream of it`} with it, and leaves the high ground where
					it ran.
				</p>
			</article>
		{/if}

		{#if ridge}
			<article data-testid="ridge-inspector">
				<h3>Ridge <span class="mono" data-testid="ridge-id">{ridge.id}</span></h3>
				<dl>
					<dt>length</dt>
					<dd data-testid="ridge-length">{km(ridge.lengthKm)}</dd>
					<dt>crest</dt>
					<dd data-testid="ridge-crest">
						{metres(ridge.highestZ)} at its highest, {metres(ridge.lowestZ)} at its lowest
					</dd>
					{#if ridge.moved}
						<dt>edited</dt>
						<dd>an anchor was moved by hand</dd>
					{/if}
				</dl>
				<p class="hint">Drag its anchors on the map, with skeleton handles shown, to move it.</p>
			</article>
		{/if}

		{#if point}
			<article data-testid="point-inspector">
				<h3>Control point <span class="mono">{point.id}</span></h3>
				<dl>
					{#each Object.entries(point.attributes) as [key, value] (key)}
						<dt>{key}</dt>
						<dd>{fmt(value)}</dd>
					{/each}
				</dl>
				<div class="actions">
					<button onclick={() => editor.toggleControlPointLock(point.id)}>
						{point.attributes.locked ? 'Unlock' : 'Lock'}
					</button>
					<button onclick={() => editor.removeControlPoint(point.id)}>Remove point</button>
				</div>
			</article>
		{/if}

		{#if region}
			<article data-testid="region-inspector">
				<h3>Region <span class="mono" data-testid="region-id">{region.id}</span></h3>
				<dl>
					{#each Object.entries(region.attributes) as [key, value] (key)}
						{#if key !== 'elevation' && key !== 'temperatureMean' && key !== 'moistureMean' && key !== 'biome'}
							<dt>{key}</dt>
							<dd class:mono={key === 'geometryId' || key === 'sourceControlPointId'}>
								{fmt(value)}
							</dd>
						{/if}
					{/each}
					<dt>degree</dt>
					<dd data-testid="region-degree">{region.neighbors.length}</dd>
				</dl>

				{#if region.elevation}
					<h4>Elevation</h4>
					<dl data-testid="region-elevation">
						<dt>min</dt>
						<dd>{metres(region.elevation.min)}</dd>
						<dt>mean</dt>
						<dd data-testid="region-elevation-mean">{metres(region.elevation.mean)}</dd>
						<dt>max</dt>
						<dd>{metres(region.elevation.max)}</dd>
					</dl>
				{/if}

				{#if region.climate}
					<h4>Climate</h4>
					<dl data-testid="region-climate">
						<dt>temperature</dt>
						<dd data-testid="region-temperature">{region.climate.temperature.toFixed(1)} °C</dd>
						<dt>rainfall</dt>
						<dd data-testid="region-moisture">{Math.round(region.climate.moisture)} mm</dd>
						{#if region.climate.biome}
							<dt>biome</dt>
							<dd data-testid="region-biome">
								<span
									class="swatch"
									style="background: rgb({biomeById(region.climate.biome as BiomeId).color.join(
										','
									)})"
								></span>
								{biomeById(region.climate.biome as BiomeId).label}
							</dd>
						{/if}
					</dl>
				{/if}

				{#if region.attributes.land !== undefined}
					<div class="actions">
						<button onclick={() => editor.toggleRegionLand(region.id)} data-testid="toggle-land">
							Set to {region.attributes.land ? 'ocean' : 'land'}
						</button>
					</div>
				{/if}

				<h4>Adjacent nodes</h4>
				<ul class="neighbors" data-testid="region-neighbors">
					{#each region.neighbors as neighbor (neighbor.id)}
						<li>
							<button onclick={() => editor.selectRegion(neighbor.id)}>
								<span class="mono">{neighbor.id}</span>
								<span class="meta"
									>area {neighbor.area.toFixed(2)} · d {neighbor.length.toFixed(2)}</span
								>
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
	.motion input {
		width: 100%;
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
		grid-template-columns: auto 1fr;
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
