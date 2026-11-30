import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { strToU8, unzipSync, zipSync } = require('fflate');
const { extractThemeSource, importThemeSource } = require('../../src/modules/theme/react-source.service');

const source = 'client/src/storefront/themes/a-test-theme/';
const definition = {
  id: 'a-test-theme', name: 'A test theme', description: 'Theme used in upload validation.',
  version: '1.0.0', category: 'general', thumbnail: 'assets/preview.svg',
};

const workshop = (changes = {}, root = 'downloaded-project/') => Buffer.from(zipSync(Object.fromEntries(
  Object.entries({
    'workshop.json': JSON.stringify({ version: 1, themeId: 'a-test-theme' }),
    'package.json': '{}',
    'preview/demo-api.mjs': 'export default null;',
    'client/src/storefront/themes/other-theme/index.jsx': 'export default {};',
    [source + 'theme.js']: `export default ${JSON.stringify(definition)};`,
    [source + 'index.jsx']: 'export default { Header: () => <header>Demo</header> };',
    [source + 'styles/Header.module.css']: '.heading { color: black; }',
    [source + 'assets/preview.svg']: '<svg xmlns="http://www.w3.org/2000/svg"/>',
    [source + 'package.json']: '{}',
    [source + 'components/Header.test.jsx']: '<invalid test',
    ...changes,
  }).filter(([, value]) => value !== undefined).map(([name, value]) => [root + name, strToU8(value)]),
)));

describe('React project upload', () => {
  it.each(['', 'downloaded-project/'])('extracts only the selected reusable files from root %j', async root => {
    const { archive, definition: parsed, fileCount } = await extractThemeSource(workshop({}, root));
    expect(parsed).toEqual(definition);
    expect(fileCount).toBe(4);
    expect(Object.keys(unzipSync(archive))).toEqual([
      'a-test-theme/assets/preview.svg', 'a-test-theme/index.jsx',
      'a-test-theme/styles/Header.module.css', 'a-test-theme/theme.js',
    ]);
  });

  it.each([
    ['workshop.json', undefined, /workshop.json/],
    [source + 'index.jsx', undefined, /contain theme.js and index.jsx/],
    [source + 'theme.js', 'export default new Object();', /literal metadata/],
    [source + 'theme.js', `export default ${JSON.stringify({ ...definition, id: 'different-id' })};`, /same valid ID/],
    [source + 'assets/preview.svg', undefined, /missing asset/],
    [source + 'index.jsx', 'export default { Header: () => <header> };', /invalid React source/],
  ])('reports an actionable error for %s', async (name, data, message) => {
    await expect(extractThemeSource(workshop({ [name]: data }))).rejects.toThrow(message);
  });

  it('rejects a built-in theme ID before saving to the library', async () => {
    const files = unzipSync(workshop({}, ''));
    const renamed = Object.fromEntries(Object.entries(files).map(([name, value]) => [
      name.replace('/a-test-theme/', '/aster-vale/'),
      strToU8(Buffer.from(value).toString('utf8').replaceAll('a-test-theme', 'aster-vale')),
    ]));
    await expect(importThemeSource(Buffer.from(zipSync(renamed)), 'unneeded')).rejects.toThrow(/already built in/);
  });
});
