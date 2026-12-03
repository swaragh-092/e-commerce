// @vitest-environment node
import { fileURLToPath } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { expect, it } from 'vitest';
import { storefrontWorkshop } from '../../../workshop/archive.mjs';

it('builds a standalone storefront archive with its runtime dependencies', async () => {
  const plugin = storefrontWorkshop();
  plugin.configResolved({ root: fileURLToPath(new URL('../../../', import.meta.url)), command: 'build' });
  const emitted = [];
  await plugin.load.call({
    emitFile(asset) { return emitted.push(asset); },
  }, plugin.resolveId('virtual:storefront-workshop'));

  expect(emitted.length).toBeGreaterThan(0);
  for (const { source } of emitted) {
    const files = unzipSync(source);
    const paths = Object.keys(files);
    const pkg = JSON.parse(strFromU8(files['package.json']));
    const lock = JSON.parse(strFromU8(files['package-lock.json']));
    expect(files['client/workshop/preview.jsx']).toBeDefined();
    expect(files['client/src/storefront/features/checkout/useCheckoutOrder.js']).toBeDefined();
    expect(paths.some(name => /(?:^|\/)(?:admin\/|AdminRoutes\.|AdminLayout\.|adminService\.|test\/)/i.test(name))).toBe(false);
    expect(paths.some(name => name.startsWith('client/src/storefront/themes/aster-vale/'))).toBe(false);
    expect(pkg.dependencies['@emotion/styled']).toBeDefined();
    expect(pkg.dependencies['@mui/x-data-grid']).toBeUndefined();
    expect(lock.packages[''].dependencies).toEqual(pkg.dependencies);
    expect(lock.packages['node_modules/@emotion/styled']).toBeDefined();
  }
});
