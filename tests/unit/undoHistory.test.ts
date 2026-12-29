import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { editor } from '../../src/lib/editor/stores/editorStore.svelte.js';
import { language } from '../../src/lib/i18n/language.svelte.js';
import type { ControlPointId } from '../../src/lib/world/model/ids.js';
import {
	ARTIFACT_CONTROL_POINTS,
	ARTIFACT_REGIONS,
	GRAPH_CONTROL_POINTS,
	GRAPH_HOTSPOTS
} from '../../src/lib/world/model/types.js';
import { customExtent } from '../../src/lib/world/model/world.js';
import { allArtifactIds, getStep } from '../../src/lib/world/pipeline/registry.js';
import { hashesOf } from './worldHashes.js';

// Small, so that it regenerates quickly.
const EXTENT = customExtent({ width: 24, height: 16, centerLon: 0, centerLat: 40 });

const positionOf = (id: string) => {
	const { x, y } = editor.world.graphs.require(GRAPH_CONTROL_POINTS).getNodeAttributes(id);
	return [x, y] as [number, number];
};
const aPoint = () =>
	editor.world.graphs.require(GRAPH_CONTROL_POINTS).nodes()[10] as ControlPointId;
const hasHotspot = (id: string) => editor.world.graphs.require(GRAPH_HOTSPOTS).hasNode(id);
const allValid = () => allArtifactIds().every((id) => editor.stateOf(id) === 'valid');
/** Counts the runs of a stage from now on. */
const runsOf = (stage: string) => vi.spyOn(getStep(stage), 'run');
/** Until what an edit started has ended. */
const settled = () => vi.waitUntil(() => !editor.busy, { timeout: 60_000, interval: 2 });

beforeEach(async () => {
	editor.liveUpdate = true;
	await editor.newWorld('undo', EXTENT);
});
afterEach(async () => {
	vi.restoreAllMocks();
	await language.choose('en');
});

describe('steps', () => {
	it('undoes a topic reset at once, and regenerates once', async () => {
		editor.liveUpdate = false;
		editor.setParam('climate', 'axialTilt', 40);
		editor.setParam('climate', 'baseRainfall', 900);
		editor.setParam('climate', 'lapseRate', 9);
		editor.liveUpdate = true;
		await editor.runAll();
		const before = hashesOf(editor.world);
		editor.resetTopic('climate');
		await settled();
		expect(editor.world.edits).toHaveLength(6);

		const runs = runsOf('climate');
		await editor.undo();
		expect(editor.paramsOf('climate')).toMatchObject({
			axialTilt: 40,
			baseRainfall: 900,
			lapseRate: 9
		});
		expect(editor.world.edits).toHaveLength(3);
		expect(runs).toHaveBeenCalledTimes(1);
		expect(allValid()).toBe(true);
		expect(hashesOf(editor.world)).toEqual(before);

		await editor.redo();
		expect(editor.changedCount('climate')).toBe(0);
	});

	it('undoes a geometry detail at once', async () => {
		const before = editor.geometryDetail;
		const edits = editor.world.edits.length;
		editor.setGeometryDetail('coarse');
		await settled();
		expect(editor.geometryDetail).toBe('coarse');
		await editor.undo();
		expect(editor.geometryDetail).toBe(before);
		expect(editor.world.edits).toHaveLength(edits);
		expect(editor.undoable).toBeNull();
	});

	it('redoes nothing once another edit is made', async () => {
		editor.liveUpdate = false;
		editor.setParam('climate', 'axialTilt', 40);
		await editor.undo();
		expect(editor.redoable).not.toBeNull();
		editor.setParam('climate', 'lapseRate', 9);
		expect(editor.redoable).toBeNull();
		await editor.redo();
		expect(editor.isChanged('climate', 'axialTilt')).toBe(false);
		expect(editor.isChanged('climate', 'lapseRate')).toBe(true);
	});

	it('names what it would do, and says what it did, in either language', async () => {
		editor.liveUpdate = false;
		const id = aPoint();
		editor.moveControlPoint(id, 1, 40);
		expect([editor.undoable, editor.redoable]).toEqual([`Moved ${id}`, null]);
		await editor.undo();
		expect([editor.undoable, editor.redoable]).toEqual([null, `Moved ${id}`]);
		expect(editor.message).toBe(`Undone: Moved ${id}.`);
		await language.choose('fr');
		expect(editor.redoable).toBe(`Déplacement de ${id}`);
		await language.choose('en');
		await editor.redo();
		expect(editor.message).toBe(`Redone: Moved ${id}.`);
		expect(positionOf(id)).toEqual([1, 40]);
	});

	it('still says what was undone once the world has regenerated', async () => {
		const id = aPoint();
		editor.moveControlPoint(id, 1, 40);
		await settled();
		const undoing = editor.undo();
		expect(editor.message).toBe(`Undoing: Moved ${id}…`);
		await undoing;
		expect(allValid()).toBe(true);
		expect(editor.message).toBe(`Undone: Moved ${id}.`);
	});

	it('forgets them when the world is replaced', async () => {
		editor.liveUpdate = false;
		editor.setParam('climate', 'axialTilt', 40);
		editor.setParam('climate', 'lapseRate', 9);
		await editor.undo();
		await editor.newWorld('undo-other', EXTENT);
		expect([editor.undoable, editor.redoable]).toEqual([null, null]);
		await editor.undo();
		expect(editor.world.edits).toEqual([]);
	});
});

describe('regenerating', () => {
	it('brings only what was edited up to date with auto-regeneration off', async () => {
		editor.liveUpdate = false;
		const id = aPoint();
		const before = positionOf(id);
		editor.moveControlPoint(id, before[0] + 1, before[1]);
		await editor.undo();
		expect(positionOf(id)).toEqual(before);
		expect(editor.stateOf(ARTIFACT_CONTROL_POINTS)).toBe('valid');
		expect(editor.stateOf(ARTIFACT_REGIONS)).toBe('dirty');
		await editor.runAll();
		expect(allValid()).toBe(true);
	});

	it('waits for the run under way, and regenerates once for all that was asked', async () => {
		const before = hashesOf(editor.world);
		const id = aPoint();
		const hotspot = editor.addHotspot(1, 40);
		await settled();
		editor.moveControlPoint(id, 2, 41);
		expect(editor.busy).toBe(true);

		const last = runsOf('biomeMap');
		const [first, second] = [editor.undo(), editor.undo()];
		// Not yet, but the buttons already name what comes next.
		expect(editor.world.edits).toHaveLength(2);
		expect(editor.undoable).toBeNull();
		await Promise.all([first, second]);
		await settled();
		// The run under way, then one more.
		expect(last).toHaveBeenCalledTimes(2);
		expect(editor.world.edits).toEqual([]);
		expect(hasHotspot(hotspot)).toBe(false);
		expect(allValid()).toBe(true);
		expect(hashesOf(editor.world)).toEqual(before);
		expect(editor.message).toBe(`Undone: Moved ${id}. Undone: Added ${hotspot}.`);
	});

	it('makes an edit after the undo asked for before it', async () => {
		editor.setParam('climate', 'axialTilt', 40);
		expect(editor.busy).toBe(true);
		void editor.undo();
		editor.setParam('climate', 'axialTilt', 30);
		await settled();
		expect(editor.paramsOf('climate').axialTilt).toBe(30);
		expect(editor.world.edits).toHaveLength(1);
		expect(allValid()).toBe(true);
		await editor.undo();
		expect(editor.isChanged('climate', 'axialTilt')).toBe(false);
	});

	it('leaves a world that replaced the edited one as it is', async () => {
		editor.setParam('climate', 'axialTilt', 40);
		void editor.undo();
		void editor.newWorld('undo-other', EXTENT);
		await settled();
		expect(editor.world.metadata.seed).toBe('undo-other');
		expect(editor.world.edits).toEqual([]);
		expect(editor.hasWorld).toBe(true);
		expect(allValid()).toBe(true);
	});
});

it('lets go of a hotspot whose adding is undone, and keeps one that is still there', async () => {
	const kept = editor.world.graphs.require(GRAPH_HOTSPOTS).nodes()[0]!;
	const added = editor.addHotspot(1, 40);
	await settled();
	expect(editor.selection).toEqual({ kind: 'hotspot', id: added });
	await editor.undo();
	expect(editor.selection).toBeNull();

	editor.moveHotspot(kept, 1, 40);
	await settled();
	await editor.undo();
	expect(editor.selection).toEqual({ kind: 'hotspot', id: kept });
});
