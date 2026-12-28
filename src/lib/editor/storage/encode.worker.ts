/// <reference lib="webworker" />
import { WorldAssembler } from '$world/serialization/worldParts.js';
import type { WorldPart } from '$world/serialization/worldParts.js';
import { encodeAtOnce } from './encodeAtOnce.js';
import type { WorldFiles } from './encodeAtOnce.js';

/** The parts of one world, then `null`. The answer is its two files. */
export type EncodeRequest = WorldPart | null;
export type EncodeResponse = { files: WorldFiles } | { error: string };

const scope = self as unknown as DedicatedWorkerGlobalScope;
const assembler = new WorldAssembler();

scope.onmessage = async ({ data: part }: MessageEvent<EncodeRequest>) => {
	try {
		if (part) {
			assembler.add(part);
			return;
		}
		const files = await encodeAtOnce(assembler.finish());
		scope.postMessage({ files } satisfies EncodeResponse, [files.file.buffer, files.recipe.buffer]);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		scope.postMessage({ error: message } satisfies EncodeResponse);
	}
};
