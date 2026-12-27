import { defineConfig, mergeConfig } from 'vitest/config';
import app from './vite.config.js';

// The generation time budgets, apart from the unit tests: they need the
// machine to themselves.
const config = mergeConfig(app, defineConfig({ test: { fileParallelism: false } }));
config.test!.include = ['tests/budget/**/*.test.ts'];
export default config;
