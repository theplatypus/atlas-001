// Records that the French page of a topic was reviewed against the English one
// as it stands: `npm run wiki:reviewed -- climate`, or no name for every page.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';

const pages = new URL('../src/lib/wiki/pages/', import.meta.url);
const topics = process.argv.slice(2);
const all = readdirSync(pages)
	.filter((name) => name.endsWith('.md'))
	.map((name) => name.slice(0, -3));

for (const topic of topics.length > 0 ? topics : all) {
	const translation = new URL(`fr/${topic}.md`, pages);
	if (!existsSync(translation)) {
		console.log(`${topic}: no French page`);
		continue;
	}
	const english = readFileSync(new URL(`${topic}.md`, pages), 'utf8');
	const hash = createHash('sha256').update(english).digest('hex').slice(0, 16);
	const mark = `<!-- Made from the English page ${hash}. -->`;
	const old = readFileSync(translation, 'utf8');
	const body = old.replace(/^<!-- Made from the English page .*-->\n+/, '');
	writeFileSync(translation, `${mark}\n\n${body}`);
	console.log(`${topic}: ${hash}`);
}
