import { defineConfig } from 'vite';

// The benchmark runs the generation code under Node, outside SvelteKit: no
// plugin is needed, and SvelteKit's file-system allow list would refuse the
// script itself.
export default defineConfig({});
