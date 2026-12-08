import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { assetPattern, validateThemeDefinition } from '../shared/react-theme-definition.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = path.join(root, 'client/src/storefront/themes');
const target = path.join(root, 'shared/react-storefront-themes.json');
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const themes = [];
for (const folder of readdirSync(source, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort()) {
  const directory = path.join(source, folder);
  const manifest = path.join(directory, 'theme.js');
  if (!existsSync(manifest)) continue;
  const definition = (await import(pathToFileURL(manifest).href)).default;
  assert(existsSync(path.join(directory, 'index.jsx')), `React theme ${folder} is missing index.jsx.`);
  const images = path.join(directory, 'assets');
  const assets = new Set(existsSync(images) ? readdirSync(images, { withFileTypes: true })
    .filter(entry => entry.isFile() && assetPattern.test(`assets/${entry.name}`)).map(entry => `assets/${entry.name}`) : []);
  validateThemeDefinition(definition, folder, assets);
  themes.push({ ...definition, assets: [...assets].sort() });
}
const contents = JSON.stringify({
  group: 'storefrontDesign',
  selection: 'reactTheme',
  configPrefix: 'reactTheme:',
  themes,
}, null, 2) + '\n';
if (process.argv.includes('--check')) {
  assert(existsSync(target) && readFileSync(target, 'utf8') === contents, 'Regenerate React theme metadata with node scripts/generate-react-themes.mjs');
} else {
  writeFileSync(target, contents);
}
