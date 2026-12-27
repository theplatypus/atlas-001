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
		alias: {
			$world: 'src/lib/world',
			$rendering: 'src/lib/rendering',
			$editor: 'src/lib/editor'
		}
	}
};

export default config;
