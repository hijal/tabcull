import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import { getNextBuildVersion } from './versioning.js';

const rootDir = resolve(import.meta.dirname, '..');
const manifestPath = resolve(rootDir, 'public/manifest.json');
const packagePath = resolve(rootDir, 'package.json');

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));

const existingDirs = readdirSync(rootDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);

const { version, folder } = getNextBuildVersion({
  manifestVersion: manifest.version,
  existingDirs
});

if (manifest.version !== version) {
  manifest.version = version;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

if (pkg.version !== version) {
  pkg.version = version;
  writeFileSync(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

process.env.TABCULL_OUT_DIR = folder;

console.log(`Building TabCull v${version} -> ${folder}/`);
await build({
  configFile: resolve(rootDir, 'vite.config.js')
});
console.log(`Ready to load in Chrome: ${folder}/`);
