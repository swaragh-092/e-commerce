import { createRequire } from 'node:module';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { Setting, sequelize } = require('../../src/modules');
const downloads = require('../../src/modules/digitalDownload/digitalDownload.service');

beforeEach(() => vi.spyOn(Setting, 'findOne').mockResolvedValue(null));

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

it('does not offer downloads using leftover physical inventory when digital sales are paused', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'false');
  const products = [
    { id: 'simple', downloadEnabled: true, requiresShipping: false, quantity: 4 },
    { id: 'variable', downloadEnabled: true, requiresShipping: false, type: 'variable', variants: [{ stockQty: 5 }] },
    { id: 'physical', quantity: 8 },
  ];
  await downloads.markUnlimitedStock(products);
  expect(products[0]).toMatchObject({ quantity: 0, unlimitedStock: false });
  expect(products[1].variants[0]).toMatchObject({ stockQty: 0, unlimitedStock: false });
  expect(products[2].quantity).toBe(8);
});

it('snapshots the exact variant file inside the order transaction', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'true');
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'true');
  const transaction = {};
  const query = vi.spyOn(sequelize, 'query').mockResolvedValueOnce([[{ id: 'version-1' }]]).mockResolvedValueOnce([]);
  const assetId = await downloads.findCheckoutAsset({ id: 'product', downloadEnabled: true, requiresShipping: false }, 'variant', transaction);
  await downloads.recordPurchase('line', assetId, transaction);

  expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('AND active'), expect.objectContaining({
    bind: { productId: 'product', variantId: 'variant' }, transaction,
  }));
  expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('INSERT INTO digital_download_purchases'), expect.objectContaining({
    bind: { orderItemId: 'line', assetId: 'version-1' }, transaction,
  }));
});

it('marks only configured non-shipping products and active variants as unlimited', async () => {
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'true');
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'true');
  const query = vi.spyOn(sequelize, 'query').mockResolvedValue([[
    { productId: 'file', variantId: null },
    { productId: 'variable', variantId: 'configured' },
    { productId: 'variable', variantId: 'disabled' },
  ]]);
  const products = [
    { id: 'file', type: 'simple', downloadEnabled: true, requiresShipping: false },
    { id: 'variable', type: 'variable', downloadEnabled: true, requiresShipping: false,
      variants: [{ id: 'configured' }, { id: 'without-file' }, { id: 'disabled', isActive: false }] },
    { id: 'physical', type: 'simple', requiresShipping: true },
    { id: 'legacy', type: 'simple', requiresShipping: false },
  ];
  await downloads.markUnlimitedStock(products);
  expect(products[0].unlimitedStock).toBe(true);
  expect(products[1].variants.map(({ unlimitedStock }) => Boolean(unlimitedStock))).toEqual([true, false, false]);
  expect(products[2].unlimitedStock).toBeUndefined();
  expect(products[3].unlimitedStock).toBeUndefined();
  expect(query.mock.calls[0][1].bind.ids).toEqual(['file', 'variable']);
});

it('authorizes download setup only in Ecommerce and requires a scanned file before publishing', async () => {
  const draft = { type: 'simple', requiresShipping: false, downloadEnabled: true, status: 'draft' };
  await expect(downloads.validateDownloadProduct(draft, null, false)).rejects.toMatchObject({ code: 'DIGITAL_SETUP_UNAVAILABLE' });
  await expect(downloads.validateDownloadProduct(draft, null, true)).resolves.toBeUndefined();
  await expect(downloads.validateDownloadProduct({ ...draft, status: 'published' }, null, true))
    .rejects.toMatchObject({ code: 'DIGITAL_FILE_REQUIRED' });

  const product = { ...draft, id: 'product' };
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'true');
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'true');
  const query = vi.spyOn(sequelize, 'query').mockResolvedValueOnce([[{ ready: false }]]).mockResolvedValueOnce([[{ ready: true }]]);
  await expect(downloads.validateDownloadProduct({ status: 'published' }, product, true))
    .rejects.toMatchObject({ code: 'DIGITAL_FILE_REQUIRED' });
  await expect(downloads.validateDownloadProduct({ status: 'published' }, product, true)).resolves.toBeUndefined();
  expect(query.mock.calls[1][1].bind).toMatchObject({ productId: 'product', variable: false });
});

it('rejects explicitly configured downloads when access is disabled or the selected variant has no file', async () => {
  const product = { id: 'product', type: 'variable', downloadEnabled: true, requiresShipping: false };
  vi.stubEnv('DIGITAL_DOWNLOAD_CHECKOUT', 'true');
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'false');
  const query = vi.spyOn(sequelize, 'query').mockResolvedValue([[]]);
  await expect(downloads.findCheckoutAsset(product, 'variant')).rejects.toMatchObject({ code: 'DIGITAL_DOWNLOAD_UNAVAILABLE' });
  expect(query).not.toHaveBeenCalled();
  vi.stubEnv('DIGITAL_DOWNLOAD_BUYER_ACCESS', 'true');
  await expect(downloads.findCheckoutAsset(product, 'variant')).rejects.toMatchObject({ code: 'DIGITAL_DOWNLOAD_UNAVAILABLE' });
});

it('permits an explicit sandbox file lookup while keeping public checkout off', async () => {
  vi.spyOn(Setting, 'findOne').mockResolvedValue({ value: { checkout: false, buyerAccess: true } });
  vi.spyOn(sequelize, 'query').mockResolvedValue([[{ id: 'file' }]]);
  const product = { id: 'test-product', downloadEnabled: true, requiresShipping: false };
  await expect(downloads.findCheckoutAsset(product, null)).rejects.toMatchObject({ code: 'DIGITAL_DOWNLOAD_UNAVAILABLE' });
  await expect(downloads.findCheckoutAsset(product, null, null, { sandboxDownload: true })).resolves.toBe('file');
});

it('rejects live Razorpay credentials for sandbox orders', async () => {
  vi.stubEnv('RAZORPAY_KEY_ID', 'rzp_live_example');
  vi.stubEnv('RAZORPAY_KEY_SECRET', 'example');
  const { getRazorpayClient } = require('../../src/modules/payment/payment.service');
  await expect(getRazorpayClient(true)).rejects.toMatchObject({ code: 'DIGITAL_SANDBOX_GATEWAY' });
});
