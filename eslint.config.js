// CommonJS, like every .js file here: package.json cannot set "type": "module" without
// changing how electron-vite builds the preload.
const js = require('@eslint/js');
const { defineConfig, globalIgnores } = require('eslint/config');
const tseslint = require('typescript-eslint');

module.exports = defineConfig(
  globalIgnores(['out/', 'dist/', 'test-results/', 'playwright-report/', '.superpowers/']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { require: 'readonly', module: 'writable' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    files: ['e2e/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      // Playwright fixtures must destructure their first argument, even when they need nothing.
      'no-empty-pattern': 'off',
    },
  },
);
