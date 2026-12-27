import { defineConfig } from '@playwright/test';

// Run before merging into main: GitHub does not run these tests.
export default defineConfig({
	testDir: 'tests/e2e',
	// Only to end a test that hangs: how long a world takes to generate and
	// draw depends on the machine and on what else it runs.
	timeout: 180_000,
	expect: { timeout: 60_000 },
	// Tests share nothing, and some files take ten times as long as others.
	fullyParallel: true,
	// Each page generates worlds on several threads of its own.
	workers: 4,
	reporter: 'list',
	use: {
		baseURL: 'http://localhost:4173'
	},
	webServer: {
		command: 'npm run build && npm run preview -- --port 4173',
		port: 4173,
		reuseExistingServer: true
	}
});
