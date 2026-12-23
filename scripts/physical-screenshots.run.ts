import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const script = fileURLToPath(new URL('physical-screenshots.mjs', import.meta.url));

test.describe.configure({ mode: 'parallel' });

/** One set of images per `;`-separated entry of SHOTS, taken side by side. */
for (const set of (process.env.SHOTS ?? '').split(';').filter((s) => s.trim())) {
	test(set.trim(), async () => {
		const args = [script, ...set.trim().split(/\s+/), '--base', 'http://localhost:4174'];
		const status = await new Promise((done) =>
			spawn('node', args, { stdio: 'inherit' }).on('exit', done)
		);
		expect(status).toBe(0);
	});
}
