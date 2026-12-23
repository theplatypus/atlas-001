import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

/**
 * Takes the physical-processes screenshots against a build of this checkout,
 * never of a server that happens to be running:
 *
 *   SHOTS="before --recipes docs/physical-processes/recipes" \
 *     npx playwright test -c scripts/physical-screenshots.config.ts
 *
 * Separate several sets with `;` to take them from one build.
 */
export default defineConfig({
	testDir: '.',
	testMatch: 'physical-screenshots.run.ts',
	timeout: 0,
	workers: 2,
	reporter: 'line',
	webServer: {
		command: 'npm run build && npm run preview -- --port 4174 --strictPort',
		cwd: fileURLToPath(new URL('..', import.meta.url)),
		port: 4174,
		timeout: 180_000,
		reuseExistingServer: false
	}
});
