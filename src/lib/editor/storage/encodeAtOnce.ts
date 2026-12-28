import type { World } from '$world/model/types.js';
import { worldSerializer } from '$world/serialization/serializer.js';

export interface WorldFiles {
	/** The whole world. */
	file: Uint8Array<ArrayBuffer>;
	/** What regenerates it. */
	recipe: Uint8Array<ArrayBuffer>;
}

/** The two files of a world, on this thread, which it holds up for a while. */
export async function encodeAtOnce(world: World): Promise<WorldFiles> {
	const [file, recipe] = await Promise.all([
		worldSerializer.encode(world),
		worldSerializer.encode(world, { kind: 'recipe' })
	]);
	return { file, recipe };
}
