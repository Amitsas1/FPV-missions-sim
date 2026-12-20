import { defineConfig } from 'vitest/config';

// base './' keeps every asset path relative, so the build works under
// https://<user>.github.io/<Repo-Name>/ whatever the repo's capitalisation.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  // the simulations (traffic, delivery drones, bots) run for a while: 30 s each, so a slow CI machine doesn't fail them
  test: { include: ['src/**/*.test.ts'], passWithNoTests: true, testTimeout: 30_000 },
});
