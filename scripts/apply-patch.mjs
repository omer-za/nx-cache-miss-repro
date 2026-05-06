/**
 * Applies (or reverts) the proposed fix from PR #35298 directly to
 * node_modules/nx/dist/src/native/transform-objects.js, so anyone running
 * this repo can flip the patch on/off without dealing with patch-package.
 *
 * Note: the file moved from `src/native/` to `dist/src/native/` between
 * nx 22.6.x and 22.7.x. This script targets the 22.7.x layout. The actual
 * function body is byte-identical to 22.6.3 — the bug is unfixed in 22.7.1.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(
  here,
  '..',
  'node_modules',
  'nx',
  'dist',
  'src',
  'native',
  'transform-objects.js'
);

const ORIGINAL = `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.transformProjectGraphForRust = transformProjectGraphForRust;
function transformProjectGraphForRust(graph) {
    const dependencies = {};
    const nodes = {};
    const externalNodes = {};
    for (const [projectName, projectNode] of Object.entries(graph.nodes)) {
        const targets = {};
        for (const [targetName, targetConfig] of Object.entries(projectNode.data.targets ?? {})) {
            targets[targetName] = {
                executor: targetConfig.executor,
                inputs: targetConfig.inputs,
                outputs: targetConfig.outputs,
                options: JSON.stringify(targetConfig.options),
                configurations: JSON.stringify(targetConfig.configurations),
                parallelism: targetConfig.parallelism,
            };
        }
        nodes[projectName] = {
            root: projectNode.data.root,
            namedInputs: projectNode.data.namedInputs,
            targets,
            tags: projectNode.data.tags,
        };
        if (graph.dependencies[projectName]) {
            dependencies[projectName] = [];
            for (const dep of graph.dependencies[projectName]) {
                dependencies[projectName].push(dep.target);
            }
        }
    }
    for (const [projectName, externalNode] of Object.entries(graph.externalNodes ?? {})) {
        externalNodes[projectName] = {
            packageName: externalNode.data.packageName,
            hash: externalNode.data.hash,
            version: externalNode.data.version,
        };
        if (graph.dependencies[projectName]) {
            dependencies[projectName] = [];
            for (const dep of graph.dependencies[projectName]) {
                dependencies[projectName].push(dep.target);
            }
        }
    }
    return {
        nodes,
        externalNodes,
        dependencies,
    };
}
`;

const PATCHED = `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.transformProjectGraphForRust = transformProjectGraphForRust;
function sortObjectKeys(obj) {
    if (obj === null || obj === undefined || typeof obj !== 'object') {
        return obj;
    }
    if (Array.isArray(obj)) {
        return obj.map(sortObjectKeys);
    }
    const sorted = {};
    for (const key of Object.keys(obj).sort()) {
        sorted[key] = sortObjectKeys(obj[key]);
    }
    return sorted;
}
function transformProjectGraphForRust(graph) {
    const dependencies = {};
    const nodes = {};
    const externalNodes = {};
    for (const [projectName, projectNode] of Object.entries(graph.nodes)) {
        const targets = {};
        for (const [targetName, targetConfig] of Object.entries(projectNode.data.targets ?? {})) {
            targets[targetName] = {
                executor: targetConfig.executor,
                inputs: sortObjectKeys(targetConfig.inputs),
                outputs: sortObjectKeys(targetConfig.outputs),
                options: JSON.stringify(sortObjectKeys(targetConfig.options)),
                configurations: JSON.stringify(sortObjectKeys(targetConfig.configurations)),
                parallelism: targetConfig.parallelism,
            };
        }
        nodes[projectName] = {
            root: projectNode.data.root,
            namedInputs: sortObjectKeys(projectNode.data.namedInputs),
            targets,
            tags: projectNode.data.tags,
        };
        if (graph.dependencies[projectName]) {
            dependencies[projectName] = [];
            for (const dep of graph.dependencies[projectName]) {
                dependencies[projectName].push(dep.target);
            }
        }
    }
    for (const [projectName, externalNode] of Object.entries(graph.externalNodes ?? {})) {
        externalNodes[projectName] = {
            packageName: externalNode.data.packageName,
            hash: externalNode.data.hash,
            version: externalNode.data.version,
        };
        if (graph.dependencies[projectName]) {
            dependencies[projectName] = [];
            for (const dep of graph.dependencies[projectName]) {
                dependencies[projectName].push(dep.target);
            }
        }
    }
    return {
        nodes,
        externalNodes,
        dependencies,
    };
}
`;

const revert = process.argv.includes('--revert');
const current = readFileSync(target, 'utf8');
const isPatched = current.includes('function sortObjectKeys');

if (revert) {
  if (!isPatched) {
    console.log('Already on stock nx@22.7.1 — nothing to revert.');
    process.exit(0);
  }
  writeFileSync(target, ORIGINAL);
  console.log('Reverted node_modules/nx/dist/src/native/transform-objects.js to stock nx@22.7.1');
  process.exit(0);
}

if (isPatched) {
  console.log('Patch already applied — nothing to do.');
  process.exit(0);
}
writeFileSync(target, PATCHED);
console.log('Applied PR #35298 patch to node_modules/nx/dist/src/native/transform-objects.js');
