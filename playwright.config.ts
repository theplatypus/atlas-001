import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests/e2e',
	// Only to end a test that hangs: how long a world takes to generate and
	// draw depends on the machine and on what else it runs. GitHub's have no
	// graphics card, and one can be half as fast as the next.
	timeout: process.env.CI ? 300_000 : 180_000,
	expect: { timeout: 60_000 },
	// Speed is only checked on the reference machine.
	grepInvert: process.env.CI ? /@speed/ : undefined,
	// Tests share nothing, and some files take ten times as long as others.
	fullyParallel: true,
	// Each page generates worlds on several threads of its own.
	workers: process.env.CI ? 1 : 4,
	forbidOnly: Boolean(process.env.CI),
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
	use: {
		baseURL: 'http://localhost:4173',
		trace: process.env.CI ? 'retain-on-failure' : 'off'
	},
	webServer: {
		command: 'npm run build && npm run preview -- --port 4173',
		port: 4173,
		reuseExistingServer: !process.env.CI
	}
});
