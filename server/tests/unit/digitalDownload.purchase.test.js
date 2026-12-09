import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { sequelize } = require('../../src/modules');
const downloads = require('../../src/modules/digitalDownload/digitalDownload.service');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('leaves legacy checkout alone when download checkout is disabled', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'false');
  const query = vi.spyOn(sequelize, 'query');
  await expect(downloads.findCheckoutAsset({ id: 'product', requiresShipping: false }, null)).resolves.toBeNull();
  expect(query).not.toHaveBeenCalled();
});

it('snapshots the exact variant file inside the order transaction', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'true');
  const transaction = {};
  const query = vi.spyOn(sequelize, 'query').mockResolvedValueOnce([[{ id: 'version-1' }]]).mockResolvedValueOnce([]);
  const assetId = await downloads.findCheckoutAsset({ id: 'product', requiresShipping: false }, 'variant', transaction);
  await downloads.recordPurchase('line', assetId, transaction);

  expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('AND active'), expect.objectContaining({
    bind: { productId: 'product', variantId: 'variant' }, transaction,
  }));
  expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('INSERT INTO digital_download_purchases'), expect.objectContaining({
    bind: { orderItemId: 'line', assetId: 'version-1' }, transaction,
  }));
});
