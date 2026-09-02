import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// The editor is a browser-only application: no backend, no SSR.
		adapter: adapter({ fallback: 'index.html' }),
		alias: {
			$world: 'src/lib/world',
			$rendering: 'src/lib/rendering',
			$editor: 'src/lib/editor'
		}
	}
};

export default config;
