import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const script = fileURLToPath(new URL('screenshots-planet.mjs', import.meta.url));

test('screenshots of the bench-1 planet', async () => {
	const args = [script, process.env.SHOTS ?? 'after', 'http://localhost:4175'];
	const status = await new Promise((done) =>
		spawn('node', args, { stdio: 'inherit' }).on('exit', done)
	);
	expect(status).toBe(0);
});
