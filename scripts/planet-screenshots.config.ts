import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

/**
 * Takes the spherical-regions screenshots against a build of this checkout,
 * never of a server that happens to be running:
 *
 *   SHOTS=after npx playwright test -c scripts/planet-screenshots.config.ts
 */
export default defineConfig({
	testDir: '.',
	testMatch: 'planet-screenshots.run.ts',
	timeout: 0,
	workers: 1,
	reporter: 'line',
	webServer: {
		command: 'npm run build && npm run preview -- --port 4175 --strictPort',
		cwd: fileURLToPath(new URL('..', import.meta.url)),
		port: 4175,
		timeout: 180_000,
		reuseExistingServer: false
	}
});
