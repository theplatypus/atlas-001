// Builds the map's font glyphs: `static/glyphs/Noto Sans Regular/0-255.pbf`.
//
//   node scripts/build-glyphs.mjs <NotoSans-Regular.ttf>
//
// MapLibre draws text only from signed distance field (SDF) glyphs, fetched
// as protobuf files of 256 codepoints per font stack. This renders Noto Sans
// Regular's Latin-1 range once, in Playwright's Chromium (for its canvas),
// with TinySDF and MapLibre's own glyph settings, and writes the file the
// app serves. The font is not kept in the repository; the file is checked
// against the release it was built from.
//
// Font: Noto Sans Regular, SIL Open Font License 1.1 (OFL.txt beside the glyphs).
// Source: FONT_URL below, the Noto project's published build.

import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { PbfWriter } from 'pbf';

export const FONT_URL =
	'https://raw.githubusercontent.com/notofonts/notofonts.github.io/main/fonts/NotoSans/hinted/ttf/NotoSans-Regular.ttf';
export const FONT_SHA256 = '478c558ea716033cd60c03438f628dfa75694dcf6b5f6d505a2f05fd2b4f3823';
export const FONT_STACK = 'Noto Sans Regular';

/** MapLibre's glyph settings: a 24 px font, a 3 px border, distances out to 8 px. */
const SDF = { fontSize: 24, buffer: 3, radius: 8, cutoff: 0.25 };
/**
 * How far MapLibre moves a TinySDF glyph's top to line it up with server
 * glyphs (its `topAdjustment`, 27.5), rounded to the whole pixel the
 * protobuf holds.
 */
const TOP_ADJUSTMENT = 27;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

async function main() {
	const fontPath = process.argv[2];
	if (!fontPath) {
		console.error('Usage: node scripts/build-glyphs.mjs <NotoSans-Regular.ttf>');
		console.error(`Font: ${FONT_URL}`);
		process.exit(1);
	}
	const font = await readFile(fontPath);
	const sha = createHash('sha256').update(font).digest('hex');
	if (sha !== FONT_SHA256) {
		console.error(`Unexpected font: SHA-256 ${sha}, expected ${FONT_SHA256} (${FONT_URL}).`);
		process.exit(1);
	}

	const tinySdf = await readFile(require.resolve('@mapbox/tiny-sdf'), 'utf8');
	const browser = await chromium.launch();
	try {
		const page = await browser.newPage();
		await page.setContent('<!doctype html><html><body></body></html>');
		await page.addScriptTag({
			content: tinySdf.replace('export default class TinySDF', 'window.TinySDF = class TinySDF')
		});
		const glyphs = await page.evaluate(
			async ({ base64, sdf }) => {
				const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
				const face = new FontFace('GlyphBuild', bytes);
				await face.load();
				document.fonts.add(face);
				const tiny = new window.TinySDF({ ...sdf, fontFamily: 'GlyphBuild' });
				const out = [];
				for (let id = 0; id < 256; id++) {
					// Control characters have no glyph; the browser would draw a fallback's.
					if (id < 32 || (id >= 127 && id < 160)) continue;
					const g = tiny.draw(String.fromCharCode(id));
					out.push({
						id,
						bitmap: Array.from(g.data),
						width: g.glyphWidth,
						height: g.glyphHeight,
						left: g.glyphLeft,
						glyphTop: g.glyphTop,
						advance: g.glyphAdvance
					});
				}
				return out;
			},
			{ base64: font.toString('base64'), sdf: SDF }
		);

		const pbf = new PbfWriter();
		pbf.writeMessage(1, (_, out) => {
			out.writeStringField(1, FONT_STACK);
			out.writeStringField(2, '0-255');
			for (const g of glyphs) {
				out.writeMessage(3, (__, o) => {
					o.writeVarintField(1, g.id);
					o.writeBytesField(2, Uint8Array.from(g.bitmap));
					o.writeVarintField(3, g.width);
					o.writeVarintField(4, g.height);
					o.writeSVarintField(5, g.left);
					o.writeSVarintField(6, g.glyphTop - TOP_ADJUSTMENT);
					o.writeVarintField(7, Math.round(g.advance));
				});
			}
		});
		const dir = resolve(root, 'static/glyphs', FONT_STACK);
		await mkdir(dir, { recursive: true });
		const file = resolve(dir, '0-255.pbf');
		const data = pbf.finish();
		await writeFile(file, data);
		console.log(`Wrote ${glyphs.length} glyphs, ${data.length} bytes, to ${file}`);
	} finally {
		await browser.close();
	}
}

await main();
