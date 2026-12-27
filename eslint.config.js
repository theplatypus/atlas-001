import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default ts.config(
	js.configs.recommended,
	...ts.configs.recommended,
	...svelte.configs['flat/recommended'],
	prettier,
	...svelte.configs['flat/prettier'],
	{
		languageOptions: { globals: { ...globals.browser, ...globals.node } }
	},
	{
		files: ['**/*.svelte'],
		languageOptions: { parserOptions: { parser: ts.parser } }
	},
	{
		files: ['tests/e2e/**/*.ts'],
		rules: {
			// The map's setters return the map. Sent back to the test, all of it is
			// written out as text, which takes seconds and at times fails.
			'no-restricted-syntax': [
				'error',
				{
					selector:
						"CallExpression[callee.property.name='evaluate'] > ArrowFunctionExpression > CallExpression.body[callee.property.name=/^(jumpTo|flyTo|easeTo|rotateTo|panTo|zoomTo|fitBounds|set[A-Z].*)$/]",
					message: 'This sends the whole map back to the test. Put `void` before it.'
				}
			]
		}
	},
	{
		ignores: ['build/', '.svelte-kit/', 'node_modules/', 'test-results/', 'playwright-report/']
	}
);
