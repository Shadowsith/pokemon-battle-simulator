import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEARNSETS_FILE, resolveLearnsetsPath } from '../src/room/room-dex';

const here = dirname(fileURLToPath(import.meta.url)); // server/test
const serverDir = join(here, '..');
const repoRoot = join(serverDir, '..');

/**
 * Learnsets path resolution for both layouts (REVIEW-OS-W2-code M2): under
 * `tsx` the module-relative path works; the bundled `dist/main.js` sits one
 * directory shallower, so the module-relative candidate misses and a cwd
 * candidate must hit.
 */
describe('room-dex resolveLearnsetsPath (both layouts)', () => {
  it('resolves the learnsets file under tsx (module-relative candidate)', () => {
    const resolved = resolveLearnsetsPath();
    assert.ok(existsSync(resolved), `expected ${resolved} to exist`);
    assert.ok(resolved.endsWith(LEARNSETS_FILE));
  });

  it('resolves the learnsets file for the bundled dist layout (cwd = server/)', () => {
    const fakeDistBundle = pathToFileURL(join(serverDir, 'dist', 'main.js')).href;
    const resolved = resolveLearnsetsPath({ moduleUrl: fakeDistBundle, cwd: serverDir });
    assert.ok(existsSync(resolved), `expected ${resolved} to exist`);
    assert.ok(resolved.endsWith(LEARNSETS_FILE));
  });

  it('an explicit DATA_DIR wins over every other candidate', () => {
    const publicDir = join(repoRoot, 'public'); // DATA_DIR holds assets/data/…
    const fakeDistBundle = pathToFileURL(join(serverDir, 'dist', 'main.js')).href;
    const resolved = resolveLearnsetsPath({ dataDir: publicDir, moduleUrl: fakeDistBundle, cwd: '/nonexistent' });
    assert.equal(resolved, join(publicDir, LEARNSETS_FILE));
    assert.ok(existsSync(resolved));
  });
});
