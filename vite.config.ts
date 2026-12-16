import { defineConfig } from 'vitest/config';

// base './' keeps every asset path relative, so the build works under
// https://<user>.github.io/<Repo-Name>/ whatever the repo's capitalisation.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  test: { include: ['src/**/*.test.ts'], passWithNoTests: true },
});
