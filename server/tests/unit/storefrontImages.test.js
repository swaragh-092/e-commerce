import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const { getPageBySlug } = require('../../src/modules/page/page.service');
const { getPostBySlug } = require('../../src/modules/blog/blog.service');
const { attachProductImageText, applyContentImages, settingsImageText } = require('../../src/modules/media/storefrontImages');
const { tabImageFields } = require('../../src/modules/product/productTab.service');
const { getCart } = require('../../src/modules/cart/cart.service');
const { getWishlist } = require('../../src/modules/wishlist/wishlist.service');
const settings = require('../../src/modules/settings/settings.service');
const { updateMedia } = require('../../src/modules/media/media.service');
const { search } = require('../../src/modules/search/search.service');
const searchRepository = require('../../src/modules/search/search.repository');

const photo = { url: '/uploads/rose.jpg', alt: 'Red rose', title: 'Spring "bloom" & garden' };
const content = '<img src="/uploads/rose.jpg?mediaVersion=editable1" alt="Old text" title="Old title" width="400">';

beforeEach(() => {
  vi.stubEnv('CLIENT_URL', 'https://shop.test');
  vi.spyOn(db.Media, 'findAll').mockResolvedValue([photo]);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('storefront Media Library text', () => {
  it('refreshes cached search images after a Media Library edit', async () => {
    vi.spyOn(settings, 'getFeatures').mockResolvedValue({ features: { brands: false } });
    vi.spyOn(db.Setting, 'findOne').mockResolvedValue(null);
    vi.spyOn(searchRepository, 'searchProducts').mockResolvedValue({ rows: [], count: 0 });
    vi.spyOn(searchRepository, 'searchCategories').mockImplementation(async () => [{ image: photo.url }]);
    vi.spyOn(db.Media, 'findByPk').mockResolvedValue({ update: vi.fn() });
    expect((await search('rose')).categories[0].imageMedia.title).toBe(photo.title);
    expect((await search('rose')).fromCache).toBe(true);
    await updateMedia('rose', { title: 'New bloom' });
    db.Media.findAll.mockResolvedValue([{ ...photo, title: 'New bloom' }]);
    expect((await search('rose')).categories[0].imageMedia.title).toBe('New bloom');
  });

  it('reads page and banner text together, keeps other hosts separate and leaves saved markup alone', async () => {
    const page = {
      bannerUrl: 'uploads/rose.jpg',
      content: content + '<img src="https://shop.test/uploads/rose.jpg#top"><img src="https://other.test/uploads/rose.jpg" alt="Original">',
    };
    vi.spyOn(db.Page, 'findOne').mockResolvedValue(page);
    const result = await getPageBySlug('flowers');
    expect(db.Media.findAll).toHaveBeenCalledOnce();
    expect(db.Media.findAll.mock.calls[0][0].attributes).toEqual(['url', 'alt', 'title']);
    expect(result.bannerMedia).toEqual({ alt: photo.alt, title: photo.title });
    expect(result.content.match(/alt="Red rose"/g)).toHaveLength(2);
    expect(result.content).toContain('title="Spring &quot;bloom&quot; &amp; garden"');
    expect(result.content).toContain('width="400"');
    expect(result.content).toContain('alt="Original"');
    expect((await getPageBySlug('flowers', { adminView: true })).content).toContain('Old title');
    db.Media.findAll.mockResolvedValueOnce([{ ...photo, alt: null, title: 'New title' }]);
    expect((await getPageBySlug('flowers')).content).toContain('alt="Old text" title="New title"');
  });

  it('resolves inline blog images while keeping featured and gallery photos', async () => {
    vi.spyOn(db.BlogPost.sequelize.getQueryInterface(), 'describeTable').mockResolvedValue({ gallery_id: {} });
    const post = { content, featuredImage: photo, gallery: { items: [{ media: photo }] } };
    vi.spyOn(db.BlogPost, 'findOne').mockResolvedValue(post);
    const result = await getPostBySlug('flowers');
    expect(result.content).toContain('alt="Red rose"');
    expect(result.content).not.toContain('Old title');
    expect(result.featuredImage).toEqual(photo);
    expect(result.gallery.items[0].media).toEqual(photo);
    expect(post.content).toBe(content);
  });

  it('keeps product tabs sanitized and resolves all of them in one lookup', async () => {
    const tabs = [{ content }, { content: '<img src="/uploads/rose.jpg" onerror="bad()">' }];
    await applyContentImages(tabImageFields(tabs));
    expect(db.Media.findAll).toHaveBeenCalledOnce();
    for (const tab of tabs) {
      expect(tab.content).toContain('alt="Red rose"');
      expect(tab.content).toContain('title="Spring &quot;bloom&quot; &amp; garden"');
      expect(tab.content).not.toContain('onerror');
    }
  });

  it('resolves URL-only and swatch images without replacing linked media', async () => {
    const product = {
      images: [{ url: photo.url, media: { title: 'Linked' } }, { url: photo.url }],
      variants: [{ options: [{ value: { imageUrl: photo.url } }] }],
    };
    await attachProductImageText([product]);
    expect(product.images[0].media).toEqual({ title: 'Linked' });
    expect(product.images[1].media).toEqual({ alt: photo.alt, title: photo.title });
    expect(product.variants[0].options[0].value.imageMedia).toEqual(product.images[1].media);
    expect(db.Media.findAll).toHaveBeenCalledOnce();
  });

  it('looks up only referenced uploads for published theme blocks', async () => {
    expect(await settingsImageText({ homepage: { image: '/themes/example.jpg' } })).toEqual({});
    expect(db.Media.findAll).not.toHaveBeenCalled();
    const blocks = [{ props: { image: photo.url } }, { props: { image: photo.url } }];
    expect(await settingsImageText({ storefrontDesign: { blocks } })).toEqual({
      [photo.url]: { alt: photo.alt, title: photo.title },
    });
    expect(db.Media.findAll).toHaveBeenCalledOnce();
  });

  it.each(['cart', 'wishlist'])('loads nested product and variant image text for the %s', async (kind) => {
    vi.spyOn(db.sequelize, 'transaction').mockImplementation((callback) => callback({}));
    vi.spyOn(settings, 'getFeatures').mockResolvedValue({ features: { wishlist: true } });
    vi.spyOn(db.Setting, 'findOne').mockResolvedValue(null);
    let includes;
    if (kind === 'cart') {
      vi.spyOn(db.Cart, 'findOne').mockResolvedValue({ id: 'cart' });
      const find = vi.spyOn(db.Cart, 'findByPk').mockResolvedValue({ id: 'cart', items: [] });
      await getCart('user');
      includes = find.mock.calls[0][1].include[0].include;
    } else {
      vi.spyOn(db.Wishlist, 'findOrCreate').mockResolvedValue([{ id: 'wishlist' }, false]);
      const find = vi.spyOn(db.WishlistItem, 'findAll').mockResolvedValue([]);
      await getWishlist('user');
      includes = find.mock.calls[0][0].include;
    }
    const product = includes.find((entry) => entry.model === db.Product);
    const variant = includes.find((entry) => entry.as === 'variant');
    for (const group of [product, variant]) {
      const images = group.include.find((entry) => entry.as === 'images');
      expect(images.include[0].attributes).toEqual(expect.arrayContaining(['url', 'alt', 'title']));
    }
    expect(variant.include.find((entry) => entry.as === 'media').attributes).toEqual(expect.arrayContaining(['url', 'alt', 'title']));
    expect(db.Media.findAll).not.toHaveBeenCalled();
  });
});
