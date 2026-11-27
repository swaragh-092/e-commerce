'use strict';

const path = require('node:path');
const { existsSync } = require('node:fs');
require('dotenv').config({ path: path.resolve(__dirname, '../../../.env'), quiet: true });

const groups = [
  { name: 'Fruit', crops: [
    ['Muskmelon', 'muskmelon'], ['Papaya'], ['Watermelon', 'watermelon'],
  ] },
  { name: 'Vegetables', crops: [
    ['Cherry Tomato', 'tomato-photo'], ['Beetroot'], ['Bitter Gourd', 'bitter-gourd'],
    ['Bottle Gourd', 'bottle-gourd'], ['Broccoli'], ['Eggplant', 'eggplant'], ['Carrot'],
    ['Cabbage', 'cabbage'], ['Cauliflower', 'cauliflower-icon'], ['Cucumber', 'cucumber'],
    ['Habanero', 'pepper-icon'], ['Hot Pepper', 'pepper-icon'], ['Jalapeno', 'pepper-icon'],
    ['Knol Khol'], ['Okra', 'okra'], ['Pumpkin', 'pumpkin'], ['Radish'],
    ['Ridge Gourd', 'ridge-gourd'], ['Snacky Pepper', 'pepper-icon'], ['Sponge Gourd'],
    ['Sweet Corn', 'corn-icon'], ['Tomato', 'tomato-photo'], ['Turnip'], ['Zucchini', 'zucchini'],
  ] },
  { name: 'Flowers', crops: [['Cosmos'], ['Marigold']] },
];

const themeRoot = '/themes/orbi';
const specialImages = {
  'tomato-photo': `${themeRoot}/about-us.jpg`,
  'cauliflower-icon': `${themeRoot}/editorial/variety-of-seeds-cauliflower.webp`,
  'pepper-icon': `${themeRoot}/editorial/variety-of-seeds-chillie.webp`,
  'corn-icon': `${themeRoot}/editorial/variety-of-seeds-sweet-corn.webp`,
};
const genericImage = `${themeRoot}/editorial/about-us-small-img-1.webp`;
const imagePath = (key) => !key ? genericImage : specialImages[key] || `${themeRoot}/demo/${key}.webp`;
const illustratedCrops = ['muskmelon', 'papaya', 'watermelon', 'cherry-tomato', 'beetroot', 'bitter-gourd', 'bottle-gourd', 'marigold'];
const cropArtwork = (crop) => `${themeRoot}/editorial/crops/${crop}.webp`;
const demoCategoryDescription = 'Orbi storefront demo category';
const slugify = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
const prefix = 'orbi-demo-';
const skuPrefix = 'ORBI-DEMO-';

async function seed() {
  const { sequelize, Category, AttributeTemplate, AttributeValue, Product, User } = require('../modules');
  const { createProduct } = require('../modules/product/product.service');
  sequelize.options.logging = false;
  try {
    const actor = await User.findOne({ where: { role: 'super_admin', status: 'active' }, attributes: ['id'] });
    const [attribute] = await AttributeTemplate.findOrCreate({
      where: { slug: `${prefix}packet-size` },
      defaults: { name: 'Demo Packet Size', displayType: 'button', valueType: 'text' },
    });
    const sizes = await Promise.all([25, 50, 100].map(async (size, index) => {
      const [value] = await AttributeValue.findOrCreate({
        where: { attributeId: attribute.id, slug: `${size}-seeds` },
        defaults: { value: `${size} seeds`, sortOrder: index },
      });
      return value;
    }));

    let created = 0;
    let existing = 0;
    let updatedIcons = 0;
    for (const [groupIndex, group] of groups.entries()) {
      const [parent] = await Category.findOrCreate({
        where: { slug: `${prefix}${slugify(group.name)}` },
        defaults: { name: group.name, description: demoCategoryDescription, sortOrder: groupIndex,
          image: imagePath(group.crops[0][1]) },
      });
      for (const [index, [crop, photo]] of group.crops.entries()) {
        const cropSlug = slugify(crop);
        const slug = `${prefix}${cropSlug}`;
        const image = imagePath(photo);
        const icon = illustratedCrops.includes(cropSlug) ? cropArtwork(cropSlug) : cropSlug === 'cosmos' ? 'mui:local-florist' : undefined;
        const [category, categoryCreated] = await Category.findOrCreate({
          where: { slug },
          defaults: { name: crop, parentId: parent.id, sortOrder: index, image, icon, description: demoCategoryDescription },
        });
        if (!categoryCreated && icon && !category.icon && category.image === image && category.description === demoCategoryDescription) {
          await category.update({ icon });
          updatedIcons += 1;
        }
        const sku = `${skuPrefix}${cropSlug.toUpperCase()}`;
        if (await Product.findOne({ where: { slug }, attributes: ['id'] })) {
          existing += 1;
          continue;
        }
        const variable = crop === 'Cherry Tomato';
        const name = `Demo ${crop}${variable ? ' F1' : ''} Seeds`;
        await createProduct({
          name, slug, sku, type: variable ? 'variable' : 'simple', status: 'published', isEnabled: true,
          isFeatured: index === 0, price: variable ? 4.5 : (290 + index * 10) / 100,
          shortDescription: `Sample ${crop.toLowerCase()} seed packet for local storefront testing.`,
          description: '<p>Sample product for testing the local storefront catalogue, search and enquiries.</p>',
          requiresShipping: true, weightGrams: 30, lengthCm: 10, breadthCm: 7, heightCm: 2,
          categoryIds: [category.id], images: [{ url: image, alt: crop, isPrimary: true }],
          ...(variable ? {
            variants: sizes.map((value, sizeIndex) => ({
              sku: `${sku}-${[25, 50, 100][sizeIndex]}`, price: 4.5 + 2 * sizeIndex,
              stockQty: sizeIndex === 2 ? 0 : 40 - 10 * sizeIndex,
              sortOrder: sizeIndex, options: [{ attributeId: attribute.id, valueId: value.id }],
            })),
          } : { quantity: crop === 'Radish' ? 0 : 35 + index }),
        }, actor ? { userId: actor.id } : undefined);
        created += 1;
      }
    }
    console.log(`Orbi demo catalogue: ${created} products created, ${existing} retained, ${groups.length} category groups, ${updatedIcons} existing demo category icons updated.`);
  } finally {
    await sequelize.close();
  }
}

if (!['localhost', '127.0.0.1', '::1'].includes(process.env.DB_HOST)
    || !/^http:\/\/(localhost|127\.0\.0\.1):3000\/?$/.test(process.env.CLIENT_URL || '')
    || (process.env.NODE_ENV && process.env.NODE_ENV !== 'development')) {
  console.error('Run this seed against the loopback development storefront.');
  process.exitCode = 1;
} else {
  const clientPublic = path.resolve(__dirname, '../../../client/public');
  const images = groups.flatMap(({ crops }) => crops.map(([, photo]) => imagePath(photo)));
  const missing = [...images, ...illustratedCrops.map(cropArtwork)]
    .filter((image) => !existsSync(path.join(clientPublic, image)));
  if (missing.length) {
    console.error(`Missing sample images: ${[...new Set(missing)].join(', ')}`);
    process.exitCode = 1;
  } else {
    seed().catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
