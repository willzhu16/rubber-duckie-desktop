import { readFile, writeFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('picomatch/package.json'));
const filename = join(root, 'lib', 'parse.js');
if ((await stat(filename)).size > 100000) throw new Error('Unexpected picomatch source size.');
const source = await readFile(filename, 'utf8');
const marker = '// GHSA-fc5q-39xc-vjpf: reject nested wildcard repetition.';
const anchor = '  const branches = splitTopLevel(body).map(branch => branch.trim());';
if (!source.includes(marker)) {
  if (!source.includes(anchor)) throw new Error('Review the picomatch security patch against this version.');
  const patched = source.replace(anchor, `${anchor}\n\n  ${marker}\n`
    + '  if (branches.length === 1 && branches[0].includes(\'*\')) {\n'
    + '    return { risky: true };\n  }');
  await writeFile(filename, patched);
}
