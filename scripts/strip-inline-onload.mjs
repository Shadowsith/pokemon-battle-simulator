// Post-build: remove the inline onload="this.media='all'" handler that Angular's
// critical-CSS inlining adds to <link rel="stylesheet" media="print">. The handler
// is blocked by the Electron CSP (script-src-attr). In a local Electron app the
// render-blocking concern is negligible, so we just switch media to "all" directly.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const indexPath = join(root, 'www', 'index.html');

const html = readFileSync(indexPath, 'utf8');
const patched = html.replace(
  /media="print"\s+onload="this\.media='all'"/g,
  'media="all"'
);

if (patched !== html) {
  writeFileSync(indexPath, patched);
  console.log('[strip-inline-onload] Removed inline onload handler from www/index.html');
} else {
  console.log('[strip-inline-onload] No inline onload handler found (already clean)');
}
