import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const moduleDir = join(root, 'modules', '3d-flood');
const dest = join(root, 'frontend', 'public', 'simulation');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
function run(args) {
  const result = spawnSync(npm, args, { cwd: moduleDir, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.error || result.status !== 0) throw new Error(`Simulation command failed: ${args.join(' ')}`);
}
if (!existsSync(join(moduleDir, 'node_modules', 'vite'))) run(['ci']);
run(['run', 'build']);
if (!existsSync(join(moduleDir, 'dist', 'index.html'))) throw new Error('Simulation build missing index.html');
mkdirSync(dest, { recursive: true });
cpSync(join(moduleDir, 'dist'), dest, { recursive: true, force: true });
console.log('Simulation ready:', dest);
