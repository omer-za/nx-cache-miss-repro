# Nx ProjectConfiguration hash non-determinism — reproduction

A real Nx 22 monorepo that reliably reproduces the cache-miss bug fixed by
[nrwl/nx#35298](https://github.com/nrwl/nx/pull/35298).

## TL;DR

Run two consecutive `nx run` commands on this workspace, with no file
changes in between, and the second run is a **cache miss** instead of a
cache hit. With the patch applied, it becomes a cache hit.

```bash
npm install
npm run demo
```

Expected output (summary):

```
  stock — hashes equal across runs              ✅  observed=false expected=false
  stock — second run was a cache hit            ✅  observed=false expected=false
  patched — hashes equal across runs            ✅  observed=true  expected=true
  patched — second run was a cache hit          ✅  observed=true  expected=true
```

## Why this matters

Nx Cloud's remote cache, distributed task execution, and Self-Healing AI all
key off the `ProjectConfiguration` hash that comes out of
[`transformProjectGraphForRust`](https://github.com/nrwl/nx/blob/master/packages/nx/src/native/transform-objects.ts).
That function used to take several object-typed fields directly from the
JS-side project graph — preserving JS object key insertion order — and pass
them to the Rust hasher via `JSON.stringify` (or napi serialisation).

Whenever a real plugin produced the same logical configuration in a
different key order across CI runs, the resulting hash differed and the
remote cache was missed. We saw this on a 1500-project Nx workspace as
seemingly random `typecheck` cache misses on consecutive runs of an
unchanged commit, costing real CI minutes.

## How this repo reproduces it

```
nx-cache-miss-repro/
├── nx.json                          # registers the inference plugin
├── packages/
│   ├── api/                         # @nx/js libraries
│   ├── auth/
│   ├── core/
│   ├── utils/
│   └── web/
├── tools/plugins/deploy-plugin/     # custom Nx inference plugin
│   └── index.js                     # ← the realistic source of variance
└── scripts/
    ├── demo.mjs                     # end-to-end demonstration
    ├── print-hash.mjs               # prints per-project hashes
    └── apply-patch.mjs              # toggles the proposed fix
```

The plugin is a stripped-down model of what real plugins do: it walks every
`package.json`, infers a `deploy` target on each project, and assembles
that target's `options` and `configurations` objects from per-environment
config loaded **in parallel**. Because the resulting object is populated
in I/O completion order — the same way `@nx/jest`, `@nx/eslint`,
`@nx/cypress`, and many user-authored plugins build their target shapes —
the JS object's key insertion order varies between runs of the same
workspace.

That's it. No file edits, no env var differences, no flag changes. Just
plain non-determinism leaking through `transformProjectGraphForRust` into
the hash that Nx Cloud uses for cache key lookups.

## Reproducing manually

```bash
npm install
npx nx reset

# Stock nx@22.6.3
node scripts/print-hash.mjs > /tmp/run1.txt
npx nx reset
node scripts/print-hash.mjs > /tmp/run2.txt
diff /tmp/run1.txt /tmp/run2.txt   # ← differs

# Apply proposed fix from PR #35298
npm run patch
npx nx reset
node scripts/print-hash.mjs > /tmp/run3.txt
npx nx reset
node scripts/print-hash.mjs > /tmp/run4.txt
diff /tmp/run3.txt /tmp/run4.txt   # ← identical
```

Or watch an actual `nx run` cache miss on stock and a cache hit on
patched:

```bash
npm run unpatch
rm -rf .nx/cache
npx nx run @nx-cache-miss-repro/utils:deploy   # cold cache, runs echo
npx nx run @nx-cache-miss-repro/utils:deploy   # ⛔ runs echo again

npm run patch
rm -rf .nx/cache
npx nx run @nx-cache-miss-repro/utils:deploy   # cold cache, runs echo
npx nx run @nx-cache-miss-repro/utils:deploy   # ✅ "Nx read the output from the cache"
```

## What the patch does

`packages/nx/src/native/transform-objects.ts`: deep-sort every object-typed
field that flows into the Rust hash before passing it on:

- `target.inputs`            (entries are often objects: `{ env }`, `{ runtime }`, `{ externalDependencies }`, `{ dependentTasksOutputFiles }`, `{ fileset }`)
- `target.outputs`
- `target.options`           (already partly handled in the original PR commit)
- `target.configurations`    (already partly handled in the original PR commit)
- `projectNode.data.namedInputs`

`scripts/apply-patch.mjs` writes the patched version of
`node_modules/nx/src/native/transform-objects.js` so you can flip the fix
on and off without `patch-package`.

## Versions

- Nx: `22.6.3`
- Node: `>= 18`
- npm: `>= 9`

## Links

- Upstream PR: <https://github.com/nrwl/nx/pull/35298>
- File under review: [`packages/nx/src/native/transform-objects.ts`](https://github.com/nrwl/nx/blob/master/packages/nx/src/native/transform-objects.ts)
