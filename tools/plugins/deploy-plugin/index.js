/**
 * A custom Nx inference plugin that infers a `deploy` target on every
 * package by loading its environment configurations from disk.
 *
 * The interesting part — and the source of the bug we are reproducing — is
 * that the configs are loaded in parallel via `Promise.all`. The order in
 * which the promises resolve dictates the key insertion order of the final
 * `configurations` (and `options`) objects on the inferred target.
 *
 * In a deterministic micro-benchmark the order would be stable, but on a
 * real CI agent, with a real disk and real plugins fanning out work, the
 * resolution order varies between runs of the same logical workspace.
 *
 * That is exactly how plugins like @nx/jest, @nx/eslint, @nx/cypress,
 * @nx/storybook, and many user-authored plugins end up emitting the same
 * project graph in different key orders across CI runs — which used to be
 * harmless until that JS-side key order started leaking into the Rust
 * `ProjectConfiguration` hash via `transformProjectGraphForRust`.
 *
 * See: nrwl/nx#35298
 */
const { readFile } = require('node:fs/promises');
const { dirname, join } = require('node:path');

exports.createNodesV2 = [
  '**/package.json',
  async (configFiles, _options, context) => {
    return (
      await Promise.all(
        configFiles.map(async (file) => {
          const projectRoot = dirname(file);

          // Skip the workspace root.
          if (projectRoot === '.' || projectRoot === '') return null;

          let pkg;
          try {
            const raw = await readFile(
              join(context.workspaceRoot, file),
              'utf8'
            );
            pkg = JSON.parse(raw);
          } catch {
            return null;
          }
          if (!pkg.name || !pkg.name.startsWith('@nx-cache-miss-repro/')) {
            return null;
          }

          const envs = ['development', 'staging', 'production', 'preview'];
          // Realistic plugin options. `command` carries a fixed, valid value
          // so the target is actually runnable; all keys are inserted in
          // completion order, so the JSON serialisation order varies.
          const optionFields = [
            'cwd',
            'command',
            'env',
            'forwardAllArgs',
            'parallel',
          ];
          const optionValueFor = (key) => {
            if (key === 'command') return `echo "deploying ${pkg.name}"`;
            if (key === 'cwd') return projectRoot;
            if (key === 'env') return { NODE_ENV: 'production' };
            if (key === 'forwardAllArgs') return false;
            if (key === 'parallel') return false;
            return `value-of-${key}`;
          };

          // Simulate per-environment config loading where each entry's
          // callback fires when its I/O completes — and the object is
          // populated in completion order, not declaration order.
          // This mirrors what happens in real plugins that walk a directory
          // and merge per-file results as their `fs.readFile` calls return.
          const buildInCompletionOrder = (keys, valueFor) =>
            new Promise((resolve) => {
              const out = {};
              let remaining = keys.length;
              for (const k of keys) {
                setTimeout(() => {
                  out[k] = valueFor(k);
                  if (--remaining === 0) resolve(out);
                }, Math.random() * 10);
              }
            });

          const configurations = await buildInCompletionOrder(envs, (env) => ({
            mode: env,
            project: pkg.name,
          }));
          const options = await buildInCompletionOrder(
            optionFields,
            optionValueFor
          );

          return [
            file,
            {
              projects: {
                [projectRoot]: {
                  targets: {
                    deploy: {
                      executor: 'nx:run-commands',
                      cache: true,
                      inputs: ['production', '^production'],
                      outputs: [],
                      options,
                      configurations,
                    },
                  },
                },
              },
            },
          ];
        })
      )
    ).filter(Boolean);
  },
];
