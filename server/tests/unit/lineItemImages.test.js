import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const { imageMedia, variantImages, productImages } = require('../../src/modules/product/lineItemImages');

afterEach(() => vi.restoreAllMocks());

it.each([
  ['CartItem', [variantImages, imageMedia]],
  ['WishlistItem', [imageMedia, variantImages]],
])('joins each %s variant photo along its own association path', async (model, include) => {
  // Let Sequelize generate the actual SQL, without connecting to a database.
  const query = vi.spyOn(db.sequelize, 'query').mockResolvedValue([]);
  await db[model].findAll({
    include: [
      { model: db.Product, as: model === 'WishlistItem' ? 'Product' : 'product', include: [productImages] },
      { model: db.ProductVariant, as: 'variant', include },
    ],
  });
  const [sql] = query.mock.calls[0];
  expect(sql.match(/AS "variant->media" ON/g)).toHaveLength(1);
  expect(sql.match(/AS "variant->images->media" ON/g)).toHaveLength(1);
});
