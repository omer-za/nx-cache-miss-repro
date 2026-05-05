/**
 * Loads the real workspace project graph (the same way `nx run` does
 * internally) and prints the ProjectConfiguration hash that `nx` would
 * feed to the Rust hasher for each project.
 *
 * Designed to be invoked twice in a row: the two outputs should be
 * byte-identical for any healthy workspace, because the workspace did not
 * change between invocations. On stock nx@22.6.3 with a plugin that emits
 * objects in completion order they are not — that is the bug from
 * nrwl/nx#35298.
 */
import { createHash } from 'node:crypto';
import { transformProjectGraphForRust } from 'nx/src/native/transform-objects.js';
import { createProjectGraphAsync } from 'nx/src/project-graph/project-graph.js';

const graph = await createProjectGraphAsync({ exitOnError: true });
const transformed = transformProjectGraphForRust(graph);

const hashOf = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);

const ourProjects = Object.keys(transformed.nodes)
  .filter((name) => name.startsWith('@nx-cache-miss-repro/'))
  .sort();

console.log('# Per-project ProjectConfiguration hashes');
console.log('# (the JSON Nx feeds to the Rust hasher — must be stable across runs)');
console.log();
for (const project of ourProjects) {
  console.log(`${project.padEnd(32)} ${hashOf(transformed.nodes[project])}`);
}
console.log();
console.log(`overall transform hash : ${hashOf(transformed)}`);
