import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { strToU8, unzipSync, zipSync } = require('fflate');
const { extractThemeSource, validateReactSource } = require('../../src/modules/theme/react-source.service');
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
    'client/src/storefront/features/checkout/useCheckoutOrder.js': 'invalid storefront edits',
    'client/src/routes/AdminRoutes.jsx': 'invalid admin edits',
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

describe('React project validation', () => {
  it.each(['', 'downloaded-project/'])('extracts only the selected reusable files from root %j', async root => {
    const { files, definition: parsed, fileCount } = await extractThemeSource(workshop({}, root));
    expect(parsed).toEqual(definition);
    expect(fileCount).toBe(4);
    expect(Object.keys(files).sort()).toEqual([
      'assets/preview.svg', 'index.jsx', 'styles/Header.module.css', 'theme.js',
    ]);
  });

  it.each([
    ['workshop.json', undefined, /workshop.json/],
    [source + 'index.jsx', undefined, /contain theme.js and index.jsx/],
    [source + 'theme.js', 'export default new Object();', /literal metadata/],
    [source + 'theme.js', `export default ${JSON.stringify({ ...definition, id: 'different-id' })};`, /same valid ID/],
    [source + 'assets/preview.svg', undefined, /missing asset/],
  ])('reports an actionable error for %s', async (name, data, message) => {
    await expect(validateReactSource(workshop({ [name]: data }))).rejects.toThrow(message);
  });

  it('validates updates to a built-in theme', async () => {
    const files = unzipSync(workshop({}, ''));
    const renamed = Object.fromEntries(Object.entries(files).map(([name, value]) => [
      name.replace('/a-test-theme/', '/aster-vale/'),
      strToU8(Buffer.from(value).toString('utf8').replaceAll('a-test-theme', 'aster-vale')),
    ]));
    await expect(validateReactSource(Buffer.from(zipSync(renamed)))).resolves.toMatchObject({ themeId: 'aster-vale' });
  });

  it.each([
    ['export default { Header: () => <header> };', /index.jsx:\d+:\d+/],
    ['import Header from "./missing"; export default { Header };', /Cannot find ".\/missing"/],
    ['import { useMissing } from "react"; export default { Header: useMissing };', /No matching export.*useMissing/],
    ['export const Header = () => <header />;', /No matching export.*default/],
  ])('rejects a theme that cannot compile: %s', async (index, diagnostic) => {
    await expect(validateReactSource(workshop({ [source + 'index.jsx']: index })))
      .rejects.toMatchObject({ statusCode: 400, message: expect.stringMatching(diagnostic) });
  });

  it('validates CSS and bundled artwork and returns only a summary without executing the theme', async () => {
    const result = await validateReactSource(workshop({
      [source + 'index.jsx']: `import styles from './styles/Header.module.css';
        const media = import.meta.glob('./assets/*', { eager: true, query: '?url', import: 'default' });
        throw new Error('The validator must never execute the uploaded module');
        export default { Header: () => <img className={styles.heading} src={media['./assets/preview.svg']} alt="Preview" /> };`,
    }));
    expect(result).toEqual({ valid: true, themeId: definition.id, name: definition.name, fileCount: 4 });
  });
});
