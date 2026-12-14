import { copyFile, mkdir, mkdtemp, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const root = resolve('.');
const require = createRequire(import.meta.url);
let copied = 0;

async function copy(source: string, target: string) {
  if (++copied > 1000) throw new Error('Package exceeds the 1,000-entry safety limit.');
  const metadata = await stat(source);
  if (!metadata.isFile()) throw new Error(`Expected a package file: ${source}`);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target);
}

async function tree(source: string, target: string) {
  if (++copied > 1000) throw new Error('Package exceeds the 1,000-entry safety limit.');
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error('Package inputs must not contain symbolic links.');
    if (entry.name === 'default_app.asar') continue;
    const from = join(source, entry.name), to = join(target, entry.name);
    if (entry.isDirectory()) await tree(from, to);
    else await copy(from, to);
  }
}

async function selected(directory: string, pattern: RegExp, app: string) {
  for (const entry of await readdir(join(root, directory), { withFileTypes: true })) {
    if (entry.isFile() && pattern.test(entry.name)) {
      await copy(join(root, directory, entry.name), join(app, directory, entry.name));
    }
  }
}

async function packageDesktop() {
  if (process.platform !== 'win32') throw new Error('The portable desktop build currently targets Windows.');
  if ((await stat(join(root, 'package.json'))).size > 65536) throw new Error('Package metadata is too large.');
  const { version } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as { version: string };
  await mkdir(join(root, 'artifacts/packages'), { recursive: true });
  const output = await mkdtemp(join(root, 'artifacts/packages/rubber-duckie-win32-'));
  const app = join(output, 'resources/app');
  await tree(dirname(require('electron') as string), output);
  await rename(join(output, 'electron.exe'), join(output, 'Rubber Duckie.exe'));
  await tree(join(root, 'dist'), join(app, 'dist'));
  await selected('desktop', /\.cjs$/, app);
  await selected('server', /\.(ts|py)$/, app);
  for (const file of ['src/audio-limits.ts', 'desktop/bin/duckie-process-job.exe', 'desktop/bin/duckie-push-to-talk.exe']) {
    await copy(join(root, file), join(app, file));
  }
  for (const file of ['.env.example', 'speech-requirements.txt', 'CHARACTER-LICENSE.txt']) {
    await copy(join(root, file), join(output, file));
  }
  await copy(join(root, 'LICENSE'), join(output, 'LICENSE.duckie.txt'));
  await copy(join(root, 'node_modules/three/LICENSE'), join(output, 'LICENSE.three.txt'));
  await writeFile(join(app, 'package.json'), JSON.stringify({ name: 'rubber-duckie', version,
    private: true, type: 'module', main: 'desktop/main.cjs' }, null, 2));
  await writeFile(join(output, 'START-HERE.txt'),
    'Open Rubber Duckie.exe. No Node installation is needed.\r\n'
    + 'For local conversation/voice, install your engines and models separately.\r\n'
    + 'Copy .env.example to .env beside the executable and fill in absolute paths, then restart Duckie.\r\n'
    + 'This is an unsigned portable testing build. Keep the whole folder together.\r\n');
  await writeFile(join(root, 'artifacts/package-latest.json'), JSON.stringify({ directory: output }, null, 2));
  console.log(`Portable desktop: ${output}`);
}

await packageDesktop();
