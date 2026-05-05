/**
 * End-to-end demonstration of the bug from nrwl/nx#35298.
 *
 *   1. Revert to stock nx@22.6.3.
 *   2. Twice in a row, compute the per-project ProjectConfiguration hash
 *      that Nx feeds to the Rust hasher. Show that they differ.
 *   3. Cold-start the cache, run `nx run @utils:deploy` twice. The second
 *      run should be a cache hit because the workspace did not change —
 *      but on stock Nx it is a cache miss because the hash differs.
 *   4. Apply the proposed patch, repeat. Hashes match, second run is a
 *      cache hit.
 *
 * Exits non-zero only if reality disagrees with the bug prediction.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const work = mkdtempSync(resolve(tmpdir(), 'nx-cache-miss-demo-'));
const node = process.execPath;

function run(cmd, args, opts = {}) {
  return spawnSync(cmd, args, {
    cwd: root,
    env: { ...process.env, NX_DAEMON: 'false' },
    encoding: 'utf8',
    ...opts,
  });
}

function header(title) {
  const bar = '═'.repeat(title.length + 4);
  console.log(`\n${bar}\n  ${title}\n${bar}`);
}

function step(label) {
  console.log(`\n→ ${label}`);
}

function captureHashes(file) {
  step(`nx reset && node scripts/print-hash.mjs > ${file}`);
  run('npx', ['nx', 'reset'], { stdio: 'ignore' });
  const r = run(node, [resolve(here, 'print-hash.mjs')]);
  if (r.status !== 0) {
    console.error(r.stderr);
    throw new Error('print-hash.mjs failed');
  }
  writeFileSync(file, r.stdout);
}

function hashesMatch() {
  const a = resolve(work, 'run1.txt');
  const b = resolve(work, 'run2.txt');
  captureHashes(a);
  captureHashes(b);
  const sa = readFileSync(a, 'utf8');
  const sb = readFileSync(b, 'utf8');
  console.log('--- run 1 ---');
  console.log(sa);
  console.log('--- run 2 ---');
  console.log(sb);
  return sa === sb;
}

function deployRunIsCacheHit() {
  step('rm -rf .nx/cache');
  run('rm', ['-rf', '.nx/cache']);
  step('nx run @nx-cache-miss-repro/utils:deploy  (run 1, cold cache)');
  const r1 = run('npx', ['nx', 'run', '@nx-cache-miss-repro/utils:deploy']);
  process.stdout.write(r1.stdout ?? '');
  process.stderr.write(r1.stderr ?? '');
  step('nx run @nx-cache-miss-repro/utils:deploy  (run 2, must be cache hit)');
  const r2 = run('npx', ['nx', 'run', '@nx-cache-miss-repro/utils:deploy']);
  process.stdout.write(r2.stdout ?? '');
  process.stderr.write(r2.stderr ?? '');
  return /read the output from the cache/i.test(r2.stdout ?? '');
}

header('Step 1 — stock nx@22.6.3 (unpatched)');
run(node, [resolve(here, 'apply-patch.mjs'), '--revert'], { stdio: 'inherit' });

header('Step 1a — hash determinism on real workspace');
const stockHashesEqual = hashesMatch();
console.log(`hashes equal across two runs : ${stockHashesEqual}`);

header('Step 1b — `nx run :deploy` cache behaviour');
const stockCacheHit = deployRunIsCacheHit();
console.log(`run 2 was a cache hit         : ${stockCacheHit}`);

header('Step 2 — apply patch from nrwl/nx#35298');
run(node, [resolve(here, 'apply-patch.mjs')], { stdio: 'inherit' });

header('Step 2a — hash determinism on real workspace');
const patchedHashesEqual = hashesMatch();
console.log(`hashes equal across two runs : ${patchedHashesEqual}`);

header('Step 2b — `nx run :deploy` cache behaviour');
const patchedCacheHit = deployRunIsCacheHit();
console.log(`run 2 was a cache hit         : ${patchedCacheHit}`);

header('Step 3 — revert (leave repo clean)');
run(node, [resolve(here, 'apply-patch.mjs'), '--revert'], { stdio: 'inherit' });

header('Summary');
const fmt = (label, observed, expected) => {
  const ok = observed === expected;
  return `  ${label.padEnd(45)} ${ok ? '✅' : '❌'}  observed=${observed} expected=${expected}`;
};
console.log(fmt('stock — hashes equal across runs',     stockHashesEqual,   false));
console.log(fmt('stock — second run was a cache hit',   stockCacheHit,      false));
console.log(fmt('patched — hashes equal across runs',   patchedHashesEqual, true));
console.log(fmt('patched — second run was a cache hit', patchedCacheHit,    true));

const ok =
  stockHashesEqual === false &&
  stockCacheHit === false &&
  patchedHashesEqual === true &&
  patchedCacheHit === true;
process.exit(ok ? 0 : 1);
