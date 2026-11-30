import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';

const next = process.argv[2];
if (!/^[a-z][a-z0-9-]{0,63}$/.test(next || '')) throw new Error('Usage: npm run rename -- my-template-id');
const configPath = 'workshop.json';
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const root = 'client/src/storefront/themes';
const oldFolder = path.join(root, config.themeId);
const newFolder = path.join(root, next);
if (existsSync(newFolder)) throw new Error('The new theme directory already exists.');
const themePath = path.join(oldFolder, 'theme.js');
const definition = readFileSync(themePath, 'utf8');
const renamed = definition.replace(/((?:\bid\b|"id"|'id')\s*:\s*)(['"])([a-z0-9-]+)\2/, (match, key, quote, id) =>
  id === config.themeId ? key + quote + next + quote : match);
if (renamed === definition) throw new Error('Update the ID in theme.js and workshop.json to the new folder name.');
writeFileSync(themePath, renamed);
const styles = path.join(oldFolder, 'theme.css');
if (existsSync(styles)) {
  writeFileSync(styles, readFileSync(styles, 'utf8')
    .replaceAll(`data-react-store-theme="${config.themeId}"`, `data-react-store-theme="${next}"`)
    .replaceAll(`data-react-store-theme='${config.themeId}'`, `data-react-store-theme='${next}'`));
}
renameSync(oldFolder, newFolder);
config.themeId = next;
writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n');
console.log(`Theme ID is now ${next}.`);
