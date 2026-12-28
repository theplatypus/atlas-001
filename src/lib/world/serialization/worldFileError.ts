/** Why a file did not open as a world. */
export type WorldFileProblem =
	| { kind: 'notWorld' }
	/** `detail` names the part that cannot be read. */
	| { kind: 'damaged'; detail: string }
	| { kind: 'newer'; version: number };

/**
 * A file that is no world, or one this version cannot open. The editor says so
 * in the language of the interface, going by `problem`; the message is for
 * scripts and logs.
 */
export class WorldFileError extends Error {
	constructor(
		readonly problem: WorldFileProblem,
		message: string,
		options?: ErrorOptions
	) {
		super(message, options);
		this.name = 'WorldFileError';
	}
}

export function notWorld(cause?: unknown): WorldFileError {
	return new WorldFileError({ kind: 'notWorld' }, 'Not a world file', { cause });
}

export function damaged(detail: string, cause?: unknown): WorldFileError {
	return new WorldFileError({ kind: 'damaged', detail }, `The world file is damaged: ${detail}`, {
		cause
	});
}

export function newer(version: number, known: number): WorldFileError {
	return new WorldFileError(
		{ kind: 'newer', version },
		`Unsupported world format version ${version} (expected ${known} or earlier)`
	);
}
