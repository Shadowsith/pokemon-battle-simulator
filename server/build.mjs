// Bundles the server entry point with the shared code from ../src/app/core.
// npm packages stay external (installed as production dependencies), so only
// the server sources and the shared engine land in dist/main.js.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node24',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
});
