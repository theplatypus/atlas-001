import type * as maplibregl from 'maplibre-gl';

/** Times the screen's resolution a map image can have. */
export const IMAGE_SCALES = [1, 2, 3] as const;
export type ImageScale = (typeof IMAGE_SCALES)[number];

/**
 * How long the tiles in view may take before the image is given up. At three
 * times the resolution, high mountains take half a minute on a busy machine.
 */
const LONGEST_WAIT_MS = 300_000;

/** What the capture reads and sets of MapLibre's map that it does not type publicly. */
interface CanvasLimits {
	_maxCanvasSize: [number, number];
	_overridePixelRatio?: number | null;
}

export interface MapImage {
	blob: Blob;
	width: number;
	height: number;
	/** Whether it has the size asked for, rather than the largest the device can draw. */
	full: boolean;
}

export interface CaptureOptions {
	scale: ImageScale;
	/** Gets the map ready to be drawn for the image, and returns what puts it back. */
	prepare(): () => void;
	/** Whether everything drawn outside MapLibre's tiles is as it will stay. */
	settled(): boolean;
	/** The colour behind the map, which shows where it draws nothing: around a globe. */
	backdrop: string;
	/** Pixels a side the canvas may have, when it is less than the graphics card allows. */
	limit?: number;
}

/**
 * The map as it is on screen, as a PNG at so many times the screen's
 * resolution. The map is drawn again for it, so lines and labels are sharper
 * and not enlarged, then put back as it was, also when this fails.
 */
export async function captureMap(
	map: maplibregl.Map,
	{ scale, prepare, settled, backdrop, limit = Infinity }: CaptureOptions
): Promise<MapImage> {
	const limits = map as unknown as CanvasLimits;
	const canvas = map.getCanvas();
	// Setting the resolution stops a moving camera where it is.
	if (map.isMoving()) await new Promise<unknown>((resolve) => map.once('moveend', resolve));

	const before = { size: limits._maxCanvasSize, ratio: limits._overridePixelRatio ?? null };
	const ratio = map.getPixelRatio() * scale;
	const wanted = [
		Math.floor(canvas.clientWidth * ratio),
		Math.floor(canvas.clientHeight * ratio)
	] as const;
	let restore: (() => void) | undefined;
	try {
		restore = prepare();
		const [widest, highest] = largestCanvas(canvas);
		limits._maxCanvasSize = [Math.min(widest, limit), Math.min(highest, limit)];
		map.setPixelRatio(ratio);
		await allDrawn(map, settled);
		const picture = nextFrame(map, canvas, backdrop);
		const { width, height } = canvas;
		const blob = await picture;
		return { blob, width, height, full: width >= wanted[0] && height >= wanted[1] };
	} finally {
		limits._maxCanvasSize = before.size;
		// None when the map went away meanwhile.
		if (canvas.isConnected) {
			map.setPixelRatio(before.ratio as number);
			restore?.();
		}
	}
}

/** The largest canvas the graphics card can draw to, in pixels each way. */
function largestCanvas(canvas: HTMLCanvasElement): [number, number] {
	const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
	if (!gl) return [4096, 4096];
	const side = Math.min(
		gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
		gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number
	);
	const [width, height] = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array;
	return [Math.min(side, width!), Math.min(side, height!)];
}

/** Resolves once the map rests with every tile in view drawn. */
async function allDrawn(map: maplibregl.Map, settled: () => boolean): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let late = false;
	const tooLate = new Promise<never>((_, reject) => {
		timer = setTimeout(() => {
			late = true;
			reject(new Error('The map took too long to draw'));
		}, LONGEST_WAIT_MS);
	});
	const drawn = async () => {
		do {
			await new Promise<void>((resolve) => {
				map.once('idle', () => resolve());
				map.triggerRepaint();
			});
			// What is not MapLibre's may end without another frame.
			if (!settled()) await new Promise((resolve) => setTimeout(resolve, 50));
		} while (!late && !(settled() && map.loaded()));
	};
	try {
		await Promise.race([drawn(), tooLate]);
	} finally {
		clearTimeout(timer);
	}
}

/** Reads the canvas in the frame that draws it: it is cleared after. */
function nextFrame(
	map: maplibregl.Map,
	canvas: HTMLCanvasElement,
	backdrop: string
): Promise<Blob> {
	return new Promise((resolve, reject) => {
		map.once('render', () => {
			try {
				const picture = document.createElement('canvas');
				picture.width = canvas.width;
				picture.height = canvas.height;
				const context = picture.getContext('2d')!;
				context.fillStyle = backdrop;
				context.fillRect(0, 0, picture.width, picture.height);
				context.drawImage(canvas, 0, 0);
				picture.toBlob(
					(blob) => (blob ? resolve(blob) : reject(new Error('The image could not be written'))),
					'image/png'
				);
			} catch (error) {
				reject(error as Error);
			}
		});
		map.triggerRepaint();
	});
}
