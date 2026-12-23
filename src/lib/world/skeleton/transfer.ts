import type { SkeletonInput, SkeletonOutput } from './types.js';

/** The buffers of a skeleton result, to transfer rather than copy. */
export function skeletonTransfers(output: SkeletonOutput): ArrayBuffer[] {
	const { valleys, ridges } = output;
	return [
		...(output.runoff ? [output.runoff.data] : []),
		valleys.x,
		valleys.y,
		valleys.z,
		valleys.area,
		valleys.glacial,
		valleys.outlet,
		valleys.down,
		valleys.order,
		valleys.stem,
		valleys.cell,
		ridges.x,
		ridges.y,
		ridges.z,
		ridges.cells,
		ridges.links,
		ridges.linkRidge
	].map((array) => array.buffer as ArrayBuffer);
}

/**
 * A copy of the input whose buffers may be transferred: transferring the
 * caller's own would detach the fields the world still owns.
 */
export function copyForTransfer(input: SkeletonInput): {
	input: SkeletonInput;
	transfer: ArrayBuffer[];
} {
	const copy: SkeletonInput = { ...input, landMask: new Float32Array(input.landMask) };
	if (input.tectonics) copy.tectonics = new Float32Array(input.tectonics);
	if (input.hotspotRelief) copy.hotspotRelief = new Float32Array(input.hotspotRelief);
	if (input.sutureRelief) copy.sutureRelief = new Float32Array(input.sutureRelief);
	const transfer = [copy.landMask, copy.tectonics, copy.hotspotRelief, copy.sutureRelief]
		.filter((array): array is Float32Array => array !== undefined)
		.map((array) => array.buffer as ArrayBuffer);
	return { input: copy, transfer };
}
