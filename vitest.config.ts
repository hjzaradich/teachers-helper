// CommonJS syntax, because Vite warns about `export` in a package that is not "type": "module".
module.exports = {
  test: {
    // Keeps the Playwright specs in e2e/ out of Vitest.
    include: ['src/**/*.test.ts'],
  },
} satisfies import('vitest/config').ViteUserConfig;
