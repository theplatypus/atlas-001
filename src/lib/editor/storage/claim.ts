/** Another tab does not let go of a world; this one, just leaving it, takes a moment to. */
const LETTING_GO_MS = 200;

/**
 * Takes a saved world for this tab, so that a second tab opening it saves its
 * own copy instead of overwriting this one's. Returns what gives it back, or
 * null when another tab has it. Closing the tab gives it back too.
 *
 * Also null where the browser cannot tell, which is only on pages served
 * without HTTPS: a copy too many is better than a world overwritten.
 */
export async function claimWorld(key: string): Promise<(() => void) | null> {
	const claimed = await claimNow(key);
	if (claimed) return claimed;
	await new Promise((resolve) => setTimeout(resolve, LETTING_GO_MS));
	return claimNow(key);
}

function claimNow(key: string): Promise<(() => void) | null> {
	const locks = globalThis.navigator?.locks;
	if (!locks) return Promise.resolve(null);
	return new Promise((resolve) => {
		locks
			.request(`atlas-001:world:${key}`, { ifAvailable: true }, (lock) => {
				if (lock) return new Promise<void>((release) => resolve(release));
				resolve(null);
				return undefined;
			})
			.catch(() => resolve(null));
	});
}
