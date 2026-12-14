import { randomUUID } from 'node:crypto';
import { access, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { PERMISSIONS } = require('../../src/config/permissions');
const socket = process.env.MEDIA_TEST_POSTGRES_SOCKET;

describe.skipIf(!socket)('media usage on a migrated PostgreSQL database', () => {
  let db;
  let media;
  let products;
  let variants;
  let uploads;
  const mediaIds = [];
  const productIds = [];
  const tagIds = [];
  const contentOwners = [];

  beforeAll(async () => {
    if (!socket.startsWith('/tmp/') || process.env.NODE_ENV !== 'test') {
      throw new Error('Use a disposable PostgreSQL instance with a socket under /tmp.');
    }
    uploads = await mkdtemp('/tmp/ecommerce-media-uploads-');
    vi.stubEnv('DB_HOST', socket);
    vi.stubEnv('DB_PORT', '55439');
    vi.stubEnv('DB_USER', userInfo().username);
    vi.stubEnv('DB_NAME', 'ecommerce_media_usage');
    vi.stubEnv('DB_PASSWORD', '');
    vi.stubEnv('CLIENT_URL', 'https://shop.example.test, https://admin.example.test');
    vi.stubEnv('STORAGE_PROVIDER', 'local');
    vi.stubEnv('UPLOAD_DIR', uploads);
    db = require('../../src/modules');
    media = require('../../src/modules/media/media.service');
    products = require('../../src/modules/product/product.service');
    variants = require('../../src/modules/attribute/attribute.service');
    await require('../../src/utils/storage').getStorageProvider('local').ensureDirs();
  });

  afterAll(async () => {
    try {
      if (db) {
        for (const [model, id] of contentOwners.reverse()) {
          await model.destroy({ where: { id }, force: true });
        }
        await db.Tag.destroy({ where: { id: tagIds } });
        await db.Product.destroy({ where: { id: productIds }, force: true });
        await db.Media.destroy({ where: { id: mediaIds } });
      }
    } finally {
      if (db) await db.sequelize.close();
      if (uploads) await rm(uploads, { recursive: true, force: true });
      vi.unstubAllEnvs();
    }
  });

  async function upload() {
    const buffer = await require('sharp')({ create: { width: 16, height: 16, channels: 3, background: 'red' } }).png().toBuffer();
    const image = await media.uploadMedia({ buffer, size: buffer.length, originalname: 'usage-test.png' }, 'image', { allowDuplicate: true });
    mediaIds.push(image.id);
    return { url: image.url, mediaId: image.id, filename: image.filename };
  }

  async function createProduct(images, type = 'simple') {
    const product = await products.createProduct({ name: `Media usage ${randomUUID()}`, type, price: 10, images });
    productIds.push(product.id);
    return product;
  }

  async function expectUsage(image, count) {
    const list = (usage) => media.listMedia(1, 1000, 'createdAt', 'DESC', 'image', usage);
    const find = ({ data }) => data.find((row) => row.id === image.mediaId);
    expect(Number(find(await list('all')).get('usageCount'))).toBe(count);
    expect(Boolean(find(await list('used')))).toBe(count > 0);
    expect(Boolean(find(await list('unused')))).toBe(count === 0);
    const details = await media.getMediaUsage(image.mediaId, 1, Object.values(PERMISSIONS));
    expect(details.data.reduce((sum, item) => sum + item.count, 0)).toBe(count);
  }

  function track(model, row) {
    contentOwners.push([model, row.id]);
    return row;
  }

  it('tracks product image replacement, removal, single deletion and restoration', async () => {
    const original = await upload();
    const replacement = await upload();
    await expectUsage(original, 0);
    const product = await createProduct([original]);
    expect(product.status).toBe('draft');
    await expectUsage(original, 1);
    await expect(media.deleteMedia(original.mediaId)).rejects.toMatchObject({ statusCode: 409 });
    await expect(access(join(uploads, original.filename))).resolves.toBeUndefined();
    await products.updateProduct(product.id, { isEnabled: false });
    await expectUsage(original, 1);

    await products.updateProduct(product.id, { images: [replacement] });
    await expectUsage(original, 0);
    await expectUsage(replacement, 1);
    await products.updateProduct(product.id, { images: [] });
    await expectUsage(replacement, 0);
    await products.updateProduct(product.id, { images: [original] });

    await products.deleteProduct(product.id);
    await expectUsage(original, 0);
    await (await db.Product.findByPk(product.id, { paranoid: false })).restore();
    await expectUsage(original, 1);
    await products.deleteProduct(product.id);
    await expect(media.deleteMedia(original.mediaId)).resolves.toBe(true);
    expect(await db.Media.findByPk(original.mediaId)).toBeNull();
    await expect(access(join(uploads, original.filename))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('keeps shared images protected until all product and tag references are gone', async () => {
    const image = await upload();
    const first = await createProduct([image]);
    const second = await createProduct([image]);
    const third = await createProduct([image]);
    const tag = await db.Tag.create({ name: randomUUID(), slug: randomUUID(), imageId: image.mediaId });
    tagIds.push(tag.id);
    await expectUsage(image, 4);
    await products.deleteProduct(first.id);
    await expectUsage(image, 3);
    await products.bulkDeleteProducts([second.id, third.id]);
    await expectUsage(image, 1);
    await expect(media.deleteMedia(image.mediaId)).rejects.toMatchObject({ statusCode: 409 });
    await tag.destroy();
    await expectUsage(image, 0);
  });

  it('tracks variant image rows and legacy variant media through edits and deletion', async () => {
    const first = await upload();
    const second = await upload();
    const legacy = await upload();
    const product = await createProduct([], 'variable');
    const attribute = track(db.AttributeTemplate, await db.AttributeTemplate.create({ name: randomUUID(), slug: randomUUID() }));
    const value = await db.AttributeValue.create({ attributeId: attribute.id, value: 'Sample option', slug: 'sample-option' });
    const option = { attributeId: attribute.id, valueId: value.id };
    await db.ProductAttribute.create({ productId: product.id, ...option, isVariantAttr: true });
    const variant = await variants.addProductVariant(product.id, { options: [option], price: 10, images: [first] });
    const legacyVariant = await db.ProductVariant.create({ productId: product.id, price: 10, mediaId: legacy.mediaId });
    await expectUsage(first, 1);
    await expectUsage(legacy, 1);

    await variants.updateProductVariant(product.id, variant.id, { images: [second] });
    await expectUsage(first, 0);
    await expectUsage(second, 1);
    await variants.updateProductVariant(product.id, variant.id, { images: [] });
    await expectUsage(second, 0);
    await variants.updateProductVariant(product.id, variant.id, { images: [first] });

    await variants.deleteProductVariant(product.id, variant.id);
    await expectUsage(first, 0);
    await (await db.ProductVariant.findByPk(variant.id, { paranoid: false })).restore();
    await expectUsage(first, 1);
    await variants.deleteProductVariant(product.id, legacyVariant.id);
    await expectUsage(legacy, 0);
    await (await db.ProductVariant.findByPk(legacyVariant.id, { paranoid: false })).restore();
    await expectUsage(legacy, 1);
    await products.bulkDeleteProducts([product.id]);
    await expectUsage(first, 0);
    await expectUsage(legacy, 0);
  });

  it('tracks all category image fields and brand logos until the last owner clears them', async () => {
    const categories = require('../../src/modules/category/category.service');
    const brands = require('../../src/modules/brand/brand.service');
    const image = await upload();
    const replacement = await upload();
    const fields = { image: image.url, icon: image.url, bannerImage: image.url, ogImage: image.url };
    const category = track(db.Category, await categories.createCategory({ name: randomUUID(), ...fields }));
    const brand = track(db.Brand, await brands.createBrand({ name: randomUUID(), image: image.url }));
    const product = await createProduct([image]);
    const details = await media.getMediaUsage(image.mediaId, 1, [
      PERMISSIONS.BRANDS_READ, PERMISSIONS.CATEGORIES_READ, PERMISSIONS.PRODUCTS_READ,
    ]);
    expect(details.data).toEqual([
      { type: 'Brand', id: brand.id, name: brand.name, placements: ['Logo'], count: 1 },
      { type: 'Category', id: category.id, name: category.name, placements: ['Banner', 'Icon', 'Photo', 'Social image'], count: 4 },
      { type: 'Product', id: product.id, name: product.name, placements: ['Product photo'], count: 1 },
    ]);
    const restricted = await media.getMediaUsage(image.mediaId, 1, [PERMISSIONS.MEDIA_READ]);
    expect(restricted.data).toEqual([
      { type: 'Brand', id: null, name: null, placements: null, count: 1 },
      { type: 'Category', id: null, name: null, placements: null, count: 4 },
      { type: 'Product', id: null, name: null, placements: null, count: 1 },
    ]);
    await products.deleteProduct(product.id);
    await expectUsage(image, 5);
    await expect(media.deleteMedia(image.mediaId)).rejects.toMatchObject({ statusCode: 409 });

    await categories.updateCategory(category.id, { image: replacement.url, icon: null, bannerImage: null, ogImage: null });
    await expectUsage(image, 1);
    await expectUsage(replacement, 1);
    await brands.updateBrand(brand.id, { image: null });
    await expectUsage(image, 0);
    await brands.updateBrand(brand.id, { image: replacement.url, isActive: false });
    await categories.deleteCategory(category.id);
    await expectUsage(replacement, 1);
    await brands.deleteBrand(brand.id);
    await expectUsage(replacement, 0);
  });

  it('releases gallery covers, gallery items and blog photos independently', async () => {
    const galleries = require('../../src/modules/gallery/gallery.service');
    const blogs = require('../../src/modules/blog/blog.service');
    const cover = await upload();
    const photo = await upload();
    const gallery = track(db.Gallery, await galleries.createGallery({ title: randomUUID(), slug: randomUUID(), coverMediaId: cover.mediaId }));
    const withPhoto = await galleries.addItems(gallery.id, [photo.mediaId]);
    const post = track(db.BlogPost, await blogs.createPost({
      title: randomUUID(), content: `<img src="https://admin.example.test${cover.url}?mediaVersion=editable1">`,
      featuredImageId: cover.mediaId, galleryMediaIds: [photo.mediaId],
    }));
    track(db.Gallery, { id: post.galleryId });
    const galleryAndBlog = [PERMISSIONS.GALLERY_READ, PERMISSIONS.BLOGS_READ];
    expect((await media.getMediaUsage(cover.mediaId, 1, galleryAndBlog)).data).toEqual([
      { type: 'Blog', id: post.id, name: post.title, placements: ['Blog content', 'Featured image'], count: 2 },
      { type: 'Gallery', id: gallery.id, name: gallery.title, placements: ['Cover'], count: 1 },
    ]);
    expect((await media.getMediaUsage(photo.mediaId, 1, [PERMISSIONS.GALLERY_READ])).data).toEqual([
      { type: 'Blog', id: null, name: null, placements: null, count: 1 },
      { type: 'Gallery', id: gallery.id, name: gallery.title, placements: ['Gallery item'], count: 1 },
    ]);
    expect((await media.getMediaUsage(photo.mediaId, 1, galleryAndBlog)).data[0]).toEqual(
      { type: 'Blog', id: post.id, name: post.title, placements: ['Gallery item'], count: 1 },
    );
    await expectUsage(cover, 3);
    await expectUsage(photo, 2);

    await galleries.updateGallery(gallery.id, { coverMediaId: null });
    await galleries.removeItem(gallery.id, withPhoto.items[0].id);
    await expectUsage(cover, 2);
    await expectUsage(photo, 1);
    await blogs.updatePost(post.id, { featuredImageId: null, galleryMediaIds: [] });
    await expectUsage(cover, 1);
    await expectUsage(photo, 0);
    await blogs.updatePost(post.id, { content: '<p>Updated</p>' });
    await expectUsage(cover, 0);

    await galleries.updateGallery(gallery.id, { coverMediaId: cover.mediaId });
    await galleries.addItems(gallery.id, [photo.mediaId]);
    const updatedPost = await blogs.updatePost(post.id, { featuredImageId: cover.mediaId, galleryMediaIds: [photo.mediaId] });
    track(db.Gallery, { id: updatedPost.galleryId });
    await galleries.deleteGallery(gallery.id);
    await expectUsage(cover, 1);
    await expectUsage(photo, 1);
    await blogs.deletePost(post.id);
    await expectUsage(cover, 0);
    await expectUsage(photo, 0);
  });

  it('tracks page banners and links, and exact URLs in nested storefront settings', async () => {
    const pages = require('../../src/modules/page/page.service');
    const image = await upload();
    const page = track(db.Page, await pages.createPage({
      title: randomUUID(), bannerUrl: image.url,
      content: `<p><a href="${image.url}">Download</a> <img src="${image.url}.other"> <img src="https://another-store.example.test${image.url}"> ${image.url}</p>`,
    }));
    const setting = track(db.Setting, await db.Setting.create({
      key: randomUUID(), group: 'homepage', value: { slides: [{ image: image.url }, { image: `${image.url}.other` }] },
    }));
    await expectUsage(image, 3);
    await pages.updatePage(page.id, { bannerUrl: null, content: '<p>Updated</p>' });
    await expectUsage(image, 1);
    await pages.updatePage(page.id, { bannerUrl: image.url });
    await pages.deletePage(page.id);
    await expectUsage(image, 1);
    await setting.update({ value: { slides: [] } });
    await expectUsage(image, 0);
  });

  it('tracks saved themes, active design drafts, SEO images and direct menu links', async () => {
    const image = await upload();
    const theme = track(db.ThemePackage, await db.ThemePackage.create({
      slug: randomUUID(), name: 'Usage theme', version: '1.0.0', previewImage: image.url,
      packageData: { meta: { previewImage: image.url }, hero: { image: image.url } },
    }));
    const draft = track(db.DesignDraft, await db.DesignDraft.create({
      draftKey: randomUUID(), payload: [{ value: image.url }], baseSnapshot: { image: image.url },
    }));
    const seo = track(db.SeoOverride, await db.SeoOverride.create({ path: `/${randomUUID()}`, ogImage: image.url }));
    const menu = track(db.Menu, await db.Menu.create({ name: 'Usage menu', slug: randomUUID() }));
    await db.MenuItem.create({ menuId: menu.id, label: 'Media link', targetType: 'custom_url', url: image.url });
    await expectUsage(image, 5);
    await draft.update({ status: 'published' });
    await theme.destroy();
    await seo.update({ ogImage: null });
    await expectUsage(image, 1);
    await menu.destroy();
    await expectUsage(image, 0);
  });

  it('protects a legacy product URL, its rich content and order history while each is used', async () => {
    const image = await upload();
    const product = await createProduct([{ url: image.url }]);
    await products.updateProduct(product.id, { ogImage: image.url, description: `<img src="${image.url}">` });
    await db.ProductTab.create({ productId: product.id, title: 'Media tab', content: `<a href="${image.url}">Download</a>` });
    const order = track(db.Order, await db.Order.create({ orderNumber: randomUUID(), subtotal: 10, total: 10 }));
    await db.OrderItem.create({ orderId: order.id, productId: product.id, snapshotName: 'Media product', snapshotPrice: 10,
      snapshotImage: image.url, quantity: 1, total: 10 });
    await expectUsage(image, 5);
    await products.deleteProduct(product.id);
    await expectUsage(image, 1);
    await expect(media.deleteMedia(image.mediaId)).rejects.toMatchObject({ statusCode: 409 });
    await order.destroy({ force: true });
    await expectUsage(image, 0);
  });

  it('tracks attribute swatches, attribute gallery images and account avatars', async () => {
    const image = await upload();
    const attribute = track(db.AttributeTemplate, await db.AttributeTemplate.create({ name: randomUUID(), slug: randomUUID() }));
    const value = await db.AttributeValue.create({
      attributeId: attribute.id, value: 'Media swatch', slug: 'media-swatch', imageUrl: image.url,
      metadata: { images: [{ url: image.url }, { mediaId: image.mediaId, url: image.url }] },
    });
    const user = track(db.User, await db.User.create({ email: `${randomUUID()}@example.test`, password: randomUUID() }));
    const profile = await db.UserProfile.create({ userId: user.id, avatar: image.url });
    await expectUsage(image, 4);
    await value.update({ imageUrl: null, metadata: { images: [] } });
    await expectUsage(image, 1);
    await profile.update({ avatar: null });
    await expectUsage(image, 0);
    await profile.update({ avatar: image.url });
    await user.destroy();
    await expectUsage(image, 0);
  });

  it('paginates named owners without hiding the remaining references', async () => {
    const image = await upload();
    const prefix = randomUUID();
    const rows = await db.Brand.bulkCreate(Array.from({ length: 26 }, (_, index) => {
      const name = `${prefix}-${String(index).padStart(2, '0')}`;
      return { name, slug: name, image: image.url };
    }));
    rows.forEach((row) => track(db.Brand, row));
    const first = await media.getMediaUsage(image.mediaId, 1, [PERMISSIONS.BRANDS_READ]);
    const second = await media.getMediaUsage(image.mediaId, 2, [PERMISSIONS.BRANDS_READ]);
    expect(first).toMatchObject({ totalItems: 26, totalPages: 2, currentPage: 1 });
    expect(first.data.map(({ id }) => id)).toEqual(rows.slice(0, 25).map(({ id }) => id));
    expect(second.data).toEqual([
      { type: 'Brand', id: rows[25].id, name: rows[25].name, count: 1, placements: ['Logo'] },
    ]);
    expect(await media.getMediaUsage(image.mediaId, 3, [PERMISSIONS.BRANDS_READ])).toMatchObject({
      data: [], totalItems: 26, totalPages: 2, currentPage: 3,
    });
    await expect(media.getMediaUsage(randomUUID(), 1, [])).rejects.toMatchObject({ statusCode: 404 });
  });
});
