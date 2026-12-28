import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// The editor is a browser-only application: no backend, no SSR.
		adapter: adapter({ fallback: 'index.html' }),
		// The folder the app is served from, such as `/atlas-001` on GitHub Pages.
		paths: { base: process.env.BASE_PATH ?? '' },
		// Named by its commit on GitHub. The default is the time, which differs
		// between commands: `check` or the tests run beside a build then left a
		// page that never started.
		version: { name: process.env.GITHUB_SHA ?? 'local' },
		alias: {
			$world: 'src/lib/world',
			$rendering: 'src/lib/rendering',
			$editor: 'src/lib/editor',
			$i18n: 'src/lib/i18n'
		}
	}
};

export default config;
