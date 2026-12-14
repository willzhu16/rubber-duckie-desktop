import { copyFile, lstat, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';

const root = resolve('.');
const release = join(root, 'src-tauri/target/release');
const runtime = join(release, 'runtime');

async function packageTauri() {
  if (process.platform !== 'win32') throw new Error('The Tauri portable build currently targets Windows.');
  const manifest = join(runtime, 'runtime-files.json');
  if ((await lstat(manifest)).size > 32768) throw new Error('Runtime manifest is too large.');
  const files: unknown = JSON.parse(await readFile(manifest, 'utf8'));
  if (!Array.isArray(files) || files.length > 500 || !files.includes('node.exe')) {
    throw new Error('Invalid runtime manifest. Build Tauri before packaging.');
  }
  await mkdir(join(root, 'artifacts/packages'), { recursive: true });
  const output = await mkdtemp(join(root, 'artifacts/packages/rubber-duckie-tauri-win32-'));
  for (const file of files) {
    if (typeof file !== 'string' || file.split('/').some((part) => !part || part.startsWith('.'))
      || file.includes('\\') || file.includes(':')) throw new Error('Invalid runtime file path.');
    const source = resolve(runtime, file);
    if (!source.startsWith(runtime + sep) || !(await lstat(source)).isFile()) {
      throw new Error('Runtime file is missing or is not a regular file.');
    }
    const target = join(output, 'runtime', file);
    await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
  }
  await copyFile(join(release, 'rubber-duckie-tauri.exe'), join(output, 'Rubber Duckie.exe'));
  for (const file of ['.env.example', 'speech-requirements.txt', 'CHARACTER-LICENSE.txt']) {
    await copyFile(join(root, file), join(output, file));
  }
  await copyFile(join(root, 'LICENSE'), join(output, 'LICENSE.duckie.txt'));
  await copyFile(join(root, 'node_modules/three/LICENSE'), join(output, 'LICENSE.three.txt'));
  await writeFile(join(output, 'START-HERE.txt'),
    'Open Rubber Duckie.exe. Keep the whole folder together.\r\n'
    + 'Requires Microsoft Edge WebView2. No Node or Rust installation is needed.\r\n'
    + 'Install inference engines and models separately.\r\n'
    + 'Copy .env.example to .env beside the executable and use absolute engine/model paths. Restart after changes.\r\n'
    + 'This is an unsigned experimental testing build, without an installer or automatic updates.\r\n');
  await writeFile(join(root, 'artifacts/tauri-package-latest.json'), JSON.stringify({ directory: output }, null, 2));
  console.log(`Portable Tauri desktop: ${output}`);
}

await packageTauri();
