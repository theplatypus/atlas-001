/// <reference types="vitest/config" />
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import type { Connect, Plugin } from 'vite';

/**
 * Isolates the page from other origins, so that the generation threads can
 * share one copy of a world's fields. A host that sends no such headers only
 * makes generation slower: each thread then gets its own copy.
 */
const isolate: Connect.NextHandleFunction = (_request, response, next) => {
	response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
	response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
	next();
};
const isolation: Plugin = {
	name: 'cross-origin-isolation',
	configureServer: (server) => void server.middlewares.use(isolate),
	configurePreviewServer: (server) => void server.middlewares.use(isolate)
};

export default defineConfig({
	plugins: [isolation, sveltekit()],
	build: {
		// Vite's own target rewrites private class fields as WeakMap lookups,
		// which made the flood's heap and the hashing up to ten times slower.
		target: 'es2022'
	},
	test: {
		include: ['tests/unit/**/*.test.ts'],
		environment: 'node',
		// Most tests generate whole worlds, several at once.
		testTimeout: 20_000
	}
});
