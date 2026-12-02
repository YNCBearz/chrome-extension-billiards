import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('release');
const archive = resolve(directory, 'billiards-chrome.zip');
mkdirSync(directory, { recursive: true });
rmSync(archive, { force: true });
const result = process.platform === 'win32'
  ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Compress-Archive -Path * -DestinationPath $env:BILLIARDS_RELEASE_ARCHIVE'], {
    cwd: 'dist', env: { ...process.env, BILLIARDS_RELEASE_ARCHIVE: archive }, stdio: 'inherit',
  })
  : spawnSync('zip', ['-q', '-r', archive, '.'], { cwd: 'dist', stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error('Unable to package the extension');
for (const installer of ['install.sh', 'install.ps1']) {
  cpSync(resolve('scripts', installer), resolve(directory, installer));
}
console.log(`Release assets written to ${directory}`);
