/**
 * Computes the *actual* `ProjectConfiguration` hashes Nx Cloud keys off,
 * using the production hashing path:
 *
 *   createTaskHasher(projectGraph, nxJson) → hasher.hashTask(task)
 *
 * This is the same code path `nx run` and `nx-cloud record` use end-to-end,
 * so the per-project hashes printed here are exactly what flows into the
 * remote cache key. Designed to be invoked twice in a row: the two outputs
 * should be byte-identical for any healthy workspace, because the workspace
 * did not change between invocations.
 *
 * On stock nx@22.7.x with a plugin that emits objects in completion order,
 * they are not — that is the bug from nrwl/nx#35298. (And no, the rust
 * hasher does not normalise these fields before hashing — the JS-side
 * non-determinism flows straight into the production cache key. This
 * script proves it by reading from the production hasher itself, not via
 * a JS-side proxy.)
 */
import { createProjectGraphAsync } from 'nx/src/project-graph/project-graph.js';
import { readNxJson } from 'nx/src/config/nx-json.js';
import { createTaskHasher } from 'nx/src/hasher/create-task-hasher.js';

const projectGraph = await createProjectGraphAsync({ exitOnError: true });
const nxJson = readNxJson();
const hasher = createTaskHasher(projectGraph, nxJson);

const ourProjects = Object.keys(projectGraph.nodes)
  .filter((name) => name.startsWith('@nx-cache-miss-repro/'))
  .sort();

if (ourProjects.length === 0) {
  console.error('No @nx-cache-miss-repro/* projects found — did you forget to install?');
  process.exit(1);
}

const env = { ...process.env, NX_DAEMON: 'false' };
const projectConfigHashes = {};
const taskHashes = {};

for (const project of ourProjects) {
  const task = {
    id: `${project}:deploy`,
    target: { project, target: 'deploy' },
    overrides: {},
    outputs: [],
    parallelism: true,
  };
  const taskGraph = {
    roots: [task.id],
    tasks: { [task.id]: task },
    dependencies: { [task.id]: [] },
    continuousDependencies: { [task.id]: [] },
  };
  const hash = await hasher.hashTask(task, taskGraph, env);
  taskHashes[project] = hash.value;
  projectConfigHashes[project] = hash.details.nodes[`${project}:ProjectConfiguration`];
}

console.log('# Per-project ProjectConfiguration hashes (production path)');
console.log('# Source: createTaskHasher → hashTask → Hash.details.nodes[":ProjectConfiguration"]');
console.log('# This is the value Nx Cloud keys its remote cache off — must be stable across runs.');
console.log();
for (const project of ourProjects) {
  console.log(`${project.padEnd(40)} ${projectConfigHashes[project]}`);
}

console.log();
console.log('# Overall task hashes (Hash.value) — same data, full task hash:');
for (const project of ourProjects) {
  console.log(`${(`${project}:deploy`).padEnd(40)} ${taskHashes[project]}`);
}
