import { copyFile, lstat, mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';

const root = resolve('.');
const output = join(root, 'src-tauri/runtime');
let entries = 0;
const files: string[] = [];
async function copy(source: string, target: string) {
  if (++entries > 500) throw new Error('Tauri runtime exceeds the 500-entry limit.');
  if (!(await lstat(source)).isFile()) throw new Error(`Expected a regular runtime file: ${source}`);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
  files.push(relative(output, target).replaceAll('\\', '/'));
}
async function tree(directory: string) {
  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    if (++entries > 500) throw new Error('Tauri runtime exceeds the 500-entry limit.');
    if (entry.isSymbolicLink()) throw new Error('Runtime inputs cannot be symbolic links.');
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await tree(path);
    else await copy(join(root, path), join(output, path));
  }
}
await tree('dist');
for (const entry of await readdir(join(root, 'server'))) {
  if (/\.(ts|py)$/.test(entry)) await copy(join(root, 'server', entry), join(output, 'server', entry));
}
for (const file of ['src/audio-limits.ts', 'desktop/tauri-gateway.cjs']) {
  await copy(join(root, file), join(output, file));
}
await copy(process.execPath, join(output, 'node.exe'));
await writeFile(join(output, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
files.push('package.json');
await writeFile(join(output, 'runtime-files.json'), JSON.stringify(files));
console.log('Prepared the Node gateway and built client for Tauri.');
