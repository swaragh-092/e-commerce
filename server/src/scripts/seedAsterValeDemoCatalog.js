'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const prefix = 'aster-vale-';
const collectionNames = ['Horizon', 'Nocturne', 'Solstice'];
const watches = [
  { slug: 'horizon-automatic', name: 'Horizon Automatic', collection: 'Horizon', description: 'Brushed steel with a blue sunray dial.', price: 780, variable: true },
  { slug: 'nocturne-titanium', name: 'Nocturne Titanium', collection: 'Nocturne', description: 'Black titanium with a slate dial.', price: 960, stock: 0 },
  { slug: 'solstice-classic', name: 'Solstice Classic', collection: 'Solstice', description: 'A silver dial and a hand-stitched leather strap.', price: 640, salePrice: 540, stock: 12 },
];

async function seed() {
  const { sequelize, Category, AttributeTemplate, AttributeValue, Product } = require('../modules');
  const { createProduct } = require('../modules/product/product.service');
  const { uploadMedia } = require('../modules/media/media.service');
  const { getStorageProvider } = require('../utils/storage');
  sequelize.options.logging = false;
  try {
    const mediaDirectory = path.resolve(__dirname, '../../../client/src/storefront/themes/aster-vale/assets');
    await getStorageProvider().ensureDirs();

    const [diameter] = await AttributeTemplate.findOrCreate({
      where: { slug: `${prefix}case-diameter` },
      defaults: { name: 'Case diameter', displayType: 'button', valueType: 'text' },
    });
    const diameters = [];
    for (const [index, size] of [38, 41].entries()) {
      const [value] = await AttributeValue.findOrCreate({
        where: { attributeId: diameter.id, slug: `${size}-mm` },
        defaults: { value: `${size} mm`, sortOrder: index },
      });
      diameters.push(value);
    }
    const upload = async (name) => {
      const originalname = `${name}.webp`;
      const contents = await fs.readFile(path.join(mediaDirectory, originalname));
      try { return await uploadMedia({ originalname, buffer: contents, size: contents.length }); }
      catch (error) {
        if (error.code === 'DUPLICATE_MEDIA') return error.details.media;
        throw error;
      }
    };

    let created = 0;
    const detail = await upload('detail');
    for (const [index, collection] of collectionNames.entries()) {
      const photo = await upload(collection.toLowerCase());
      const [category] = await Category.findOrCreate({
        where: { slug: prefix + collection.toLowerCase() },
        defaults: { name: collection, description: 'Aster Vale demo collection', image: photo.url, sortOrder: index },
      });
      for (const watch of watches.filter((entry) => entry.collection === collection)) {
        const slug = prefix + watch.slug;
        if (await Product.findOne({ where: { slug }, attributes: ['id'] })) continue;
        const sku = slug.toUpperCase();
        await createProduct({
          name: watch.name, sku, slug, type: watch.variable ? 'variable' : 'simple', price: watch.price,
          ...(watch.salePrice && { salePrice: watch.salePrice }),
          shortDescription: watch.description, description: `<p>${watch.description}</p>`,
          status: 'published', isEnabled: true, isFeatured: true, requiresShipping: true,
          weightGrams: 230, lengthCm: 16, breadthCm: 14, heightCm: 9, categoryIds: [category.id],
          images: [
            { mediaId: photo.id, url: photo.url, alt: watch.name, isPrimary: true },
            ...(watch.variable ? [{ mediaId: detail.id, url: detail.url, alt: 'Horizon dial and case detail' }] : []),
          ],
          ...(watch.variable ? {
            variants: diameters.map((value, sizeIndex) => ({
              sku: `${sku}-${value.slug}`, price: watch.price + sizeIndex * 40, stockQty: 8 - sizeIndex,
              sortOrder: sizeIndex, options: [{ attributeId: diameter.id, valueId: value.id }],
            })),
          } : { quantity: watch.stock }),
        });
        created += 1;
      }
    }
    console.log(`Aster Vale demo catalogue is ready. ${created} products created and ${watches.length - created} retained.`);
  } finally {
    await sequelize.close();
  }
}

if (!['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST) ||
    !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/?$/.test(process.env.CLIENT_URL || '') ||
    (process.env.NODE_ENV && process.env.NODE_ENV !== 'development')) {
  console.error('Run this seed against a loopback development database and storefront.');
  process.exitCode = 1;
} else {
  seed().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
