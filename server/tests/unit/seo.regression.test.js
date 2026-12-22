import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const seo = require('../../src/modules/seo/seo.service');
const tags = require('../../src/modules/product/tag.service');
const controller = require('../../src/modules/seo/seo.controller');
const featureMiddleware = require('../../src/middleware/featureGate.middleware');
const settings = require('../../src/modules/settings/settings.service');
const defaults = {
  siteName: 'Shop', title: 'Seeds', titleSuffix: ' | Shop', description: 'Garden seeds',
  canonicalBaseUrl: 'https://shop.test', currency: 'INR',
};
const graph = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const template = '<html><head></head><body><div id="root"></div></body></html>';
beforeEach(() => {
  vi.spyOn(seo, '_getGlobalDefaults').mockResolvedValue(defaults);
  vi.spyOn(db.Gallery, 'findAll').mockResolvedValue([]);
  vi.spyOn(db.Setting, 'findAll').mockResolvedValue([]);
  vi.spyOn(db.Setting, 'findOne').mockResolvedValue(null);
  vi.spyOn(db.SeoOverride, 'findOne').mockResolvedValue(null);
  vi.spyOn(db.SeoOverride, 'findAll').mockResolvedValue([]);
  for (const model of [db.Product, db.Category, db.Page, db.BlogPost, db.Brand]) {
    vi.spyOn(model, 'findAll').mockResolvedValue([]);
    vi.spyOn(model, 'findOne').mockResolvedValue(null);
  }
  vi.spyOn(tags, 'getPublicTags').mockResolvedValue([]);
  vi.spyOn(featureMiddleware, 'getResolvedFeature').mockResolvedValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('SEO regression coverage', () => {
  it('reads grouped settings and retains the legacy social image', async () => {
    seo._getGlobalDefaults.mockRestore();
    db.Setting.findAll.mockResolvedValue([
      { group: 'general', key: 'storeName', value: 'Garden Store' },
      { group: 'seo', key: 'ogImage', value: '/uploads/legacy.png' },
      { group: 'seo', key: 'canonicalBaseUrl', value: 'https://garden.test' },
      { group: 'seo', key: 'titleTemplate', value: '%s — Garden' },
    ]);
    expect(await seo._getGlobalDefaults()).toMatchObject({ siteName: 'Garden Store', ogImage: '/uploads/legacy.png', titleTemplate: '%s — Garden' });
  });
  it('uses the page canonical origin for graph identities when no base URL is supplied', () => {
    const nodes = graph(seo.injectMetadataIntoHtml({ title: 'Seeds', siteName: 'Shop', canonicalUrl: 'https://garden.test/products/seeds' }, template));
    expect(nodes.find((node) => node['@type'] === 'WebSite').url).toBe('https://garden.test');
  });
  it('keeps the store identity when a page has a cross-domain canonical override', async () => {
    vi.stubEnv('CLIENT_URL', 'https://shop.test');
    const metadata = await seo._formatMetadata({ name: 'Seeds', canonicalUrl: 'https://other.test/seeds' },
      'category', '/category/seeds', { ...defaults, canonicalBaseUrl: '' });
    const nodes = seo.buildSchemaGraph(metadata)['@graph'];
    expect(nodes.find((node) => node['@type'] === 'OnlineStore').url).toBe('https://shop.test');
    expect(nodes.find((node) => node['@type'] === 'CollectionPage').url).toBe('https://other.test/seeds');
  });
  it.each(['/tags/summer', '/category/flowers', '/p/about'])('emits breadcrumbs with real links at %s', (path) => {
    const nodes = graph(seo.injectMetadataIntoHtml({ ...defaults, title: 'Current page', path, canonicalUrl: `https://shop.test${path}` }, template));
    const crumbs = nodes.find((node) => node['@type'] === 'BreadcrumbList').itemListElement;
    for (const invalidUrl of ['https://shop.test/tags', 'https://shop.test/category', 'https://shop.test/p']) {
      expect(crumbs.map((item) => item.item)).not.toContain(invalidUrl);
    }
    if (path.startsWith('/tags')) expect(crumbs[1].item).toBe('https://shop.test/products');
  });
  it('does not turn utility, unknown, or unavailable entity overrides into sitemap URLs', async () => {
    db.Product.findAll.mockResolvedValue([{ slug: 'visible' }]);
    db.SeoOverride.findAll.mockResolvedValue([
      { path: '/products/visible', noIndex: true },
      { path: '/admin', noIndex: false },
      { path: '/account/enquiries', noIndex: false },
      { path: '/products/draft', noIndex: false },
      { path: '/made-up-route', noIndex: false },
    ]);
    const xml = await seo.generateSitemap();
    for (const path of ['/admin', '/products/visible', '/products/draft', '/made-up-route']) expect(xml).not.toContain(`https://shop.test${path}</loc>`);
    expect(xml).not.toContain('/account/enquiries</loc>');
    expect(await seo.getMetadataByPath('/account/enquiries')).toMatchObject({ noIndex: true });
    expect(xml).toContain('<loc>https://shop.test/</loc>');
  });
  it('includes only enabled public content types and applies publication filters', async () => {
    db.Setting.findAll.mockResolvedValue(['pages', 'blogs', 'brands'].map((key) => ({ key, value: true })));
    db.Page.findAll.mockResolvedValue([{ slug: 'about' }]);
    db.BlogPost.findAll.mockResolvedValue([{ slug: 'growing-tips' }]);
    db.Brand.findAll.mockResolvedValue([{ slug: 'garden' }]);
    const xml = await seo.generateSitemap();
    for (const path of ['/about', '/blogs/growing-tips', '/brands/garden']) expect(xml).toContain(`https://shop.test${path}</loc>`);
    expect(xml).not.toContain('/p/about');
    expect(db.Page.findAll.mock.calls[0][0].where.status).toBe('published');
    expect(db.BlogPost.findAll.mock.calls[0][0].where.publishedAt[db.Sequelize.Op.lte]).toBeInstanceOf(Date);
    expect(db.Brand.findAll.mock.calls[0][0].where).toEqual({ isActive: true });
  });
  it('lists public galleries, sale, and populated category ancestors, and excludes redirected canonicals', async () => {
    db.Setting.findAll.mockResolvedValue([{ key: 'gallery', value: true }]);
    db.Category.findAll.mockResolvedValueOnce([
      { id: 'parent', slug: 'parent' },
      { id: 'child', slug: 'child', parentId: 'parent' },
      { id: 'empty', slug: 'empty' },
    ]).mockResolvedValueOnce([{ id: 'child' }]);
    db.Gallery.findAll.mockResolvedValue([{ slug: 'published-album' }, { slug: 'duplicate-album' }]);
    db.Product.findAll.mockResolvedValue([{ slug: 'legacy-override' }]);
    db.SeoOverride.findAll.mockResolvedValue([
      { path: '/gallery/duplicate-album', canonicalUrl: '/gallery/published-album#top' },
      { path: '/product/legacy-override', noIndex: true },
    ]);
    const xml = await seo.generateSitemap();
    for (const path of ['/gallery', '/gallery/published-album', '/sale', '/category/parent', '/category/child']) {
      expect(xml).toContain(`https://shop.test${path}</loc>`);
    }
    for (const path of ['/gallery/duplicate-album', '/products/legacy-override', '/category/empty']) {
      expect(xml).not.toContain(`https://shop.test${path}</loc>`);
    }
    expect(db.Gallery.findAll.mock.calls[0][0].where).toEqual({ isActive: true, isShowcase: true });
    expect(db.Category.findAll.mock.calls[1][0].include[0].where).toEqual({ status: 'published', isEnabled: true });
  });
  it('preserves a noindex override saved on a legacy product URL across canonical links', async () => {
    db.Product.findOne.mockResolvedValue({ name: 'Seeds', price: 100 });
    db.SeoOverride.findOne.mockImplementation(async ({ where }) => where.path === '/product/seeds'
      ? { noIndex: true, metaTitle: 'Campaign seeds' } : null);
    for (const path of ['/products/seeds?variant=ONE', '/product/seeds/']) {
      const metadata = await seo.getMetadataByPath(path);
      expect(metadata).toMatchObject({ noIndex: true, canonicalUrl: '', title: 'Campaign seeds' });
      expect(seo.buildSchemaGraph(metadata)).toBeNull();
    }
  });
  it('uses saved category metadata for catalogue filters and the canonical category URL', async () => {
    vi.spyOn(db.Media, 'findAll').mockResolvedValue([{ url: '/uploads/vegetables.png', alt: 'A basket of vegetables', title: 'Harvest' }]);
    db.Category.findOne.mockResolvedValue({
      name: 'Vegetables', metaTitle: 'Vegetable Seeds', metaDescription: 'Explore our vegetable seeds',
      metaKeywords: 'vegetable seeds', ogImage: '/uploads/vegetables.png',
      schemaOverride: '{"@type":"CollectionPage","name":"Vegetable seed collection"}',
    });
    const path = '/products/?sort=newest&category=veget%61bles&utm_source=menu';
    const metadata = await seo.getMetadataByPath(path);
    expect(metadata).toEqual(await seo.getMetadataByPath('/category/vegetables'));
    expect(db.Category.findOne).toHaveBeenCalledWith({ where: { slug: 'vegetables' } });
    expect(metadata).toMatchObject({
      pageKind: 'category', title: 'Vegetable Seeds', description: 'Explore our vegetable seeds',
      keywords: 'vegetable seeds', ogImage: 'https://shop.test/uploads/vegetables.png',
      ogImageAlt: 'A basket of vegetables', ogImageTitle: 'Harvest',
      canonicalUrl: 'https://shop.test/category/vegetables',
    });
    expect(seo.buildSchemaGraph(metadata)['@graph']).toContainEqual({
      '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Vegetable seed collection',
    });
    expect(await seo.getMetadataByPath('/products?sort=newest')).toMatchObject({ title: 'Products', pageKind: 'general' });
  });
  it('applies category URL overrides consistently across the category and catalogue URLs', async () => {
    const alias = '/products?category=vegetables';
    const canonical = '/category/vegetables';
    db.Category.findOne.mockResolvedValue({ name: 'Vegetables', description: 'Our vegetables' });
    db.SeoOverride.findOne.mockImplementation(async ({ where }) => where.path === alias
      ? { metaDescription: 'Catalogue override', noIndex: true } : null);
    for (const path of [alias, canonical]) {
      expect(await seo.getMetadataByPath(path)).toMatchObject({
        title: 'Vegetables', description: 'Catalogue override', noIndex: true, canonicalUrl: '',
      });
    }
    db.Category.findAll.mockResolvedValueOnce([{ id: 'vegetables', slug: 'vegetables' }])
      .mockResolvedValueOnce([{ id: 'vegetables' }]);
    db.SeoOverride.findAll.mockResolvedValue([{ path: alias, noIndex: true }]);
    expect(await seo.generateSitemap()).not.toContain(`https://shop.test${canonical}</loc>`);

    db.SeoOverride.findOne.mockImplementation(async ({ where }) => where.path === canonical
      ? { metaTitle: 'Category override' } : { metaTitle: 'Catalogue override' });
    expect(await seo.getMetadataByPath(alias)).toMatchObject({ title: 'Category override', canonicalUrl: `https://shop.test${canonical}` });
    db.Category.findOne.mockResolvedValue(null);
    await expect(seo.getMetadataByPath(alias)).rejects.toMatchObject({ statusCode: 404 });
  });
  it('renders the category head for crawler requests forwarded by Nginx', async () => {
    db.Category.findOne.mockResolvedValue({ name: 'Vegetables', metaTitle: 'Vegetable Seeds', metaDescription: 'Explore our vegetable seeds' });
    vi.spyOn(seo, 'getHtmlTemplate').mockReturnValue(template);
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), send: vi.fn() };
    await controller.prerender({
      query: {}, headers: { 'x-storefront-request-uri': '/products?utm_source=share&category=vegetables' },
    }, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    const html = res.send.mock.calls[0][0];
    expect(html).toContain('<title>Vegetable Seeds | Shop</title>');
    expect(html).toContain('rel="canonical" href="https://shop.test/category/vegetables"');
    expect(html).toContain('property="og:description" content="Explore our vegetable seeds"');
  });
  it.each(['/enquiry-list', '/thank-you?reference=1', '/gift-cards', '/verify-email-change', '/oauth/callback'])(
    'keeps %s out of the index even if an operator adds an override',
    async (path) => {
      db.SeoOverride.findOne.mockResolvedValue({ metaTitle: 'Override', canonicalUrl: '/', noIndex: false });
      expect(await seo.getMetadataByPath(path)).toMatchObject({ pageKind: 'utility', noIndex: true, canonicalUrl: '' });
    },
  );
  it('resolves published custom page metadata and filters noindex pages from the sitemap', async () => {
    db.Setting.findAll.mockResolvedValue([{ key: 'pages', value: true }]);
    db.Setting.findOne.mockImplementation(async ({ where }) => where.group === 'storefrontDesign' ? {
      value: { schemaVersion: 1, pages: {
        'our-story': { title: 'Our story', description: 'Meet our growers', blocks: [] },
        'private-note': { title: 'Private note', blocks: [] },
      } },
    } : null);
    db.SeoOverride.findAll.mockResolvedValue([{ path: '/private-note', noIndex: true }]);
    const metadata = await seo.getMetadataByPath('/our-story/');
    expect(metadata).toMatchObject({ type: 'website', title: 'Our story', description: 'Meet our growers', canonicalUrl: 'https://shop.test/our-story' });
    const xml = await seo.generateSitemap();
    expect(xml).toContain('<loc>https://shop.test/our-story</loc>');
    expect(xml).not.toContain('/private-note');
    await expect(seo.getMetadataByPath('/unpublished-story')).rejects.toMatchObject({ statusCode: 404 });
  });
  it('uses the clean CMS canonical for new and legacy links and honors existing SEO overrides', async () => {
    db.Page.findOne.mockResolvedValue({ slug: 'about', title: 'About our shop' });
    db.SeoOverride.findOne.mockImplementation(async ({ where }) => where.path === '/p/about' ? { metaTitle: 'About our seeds' } : null);
    for (const path of ['/about', '/p/about']) {
      expect(await seo.getMetadataByPath(path)).toMatchObject({
        title: 'About our seeds', canonicalUrl: 'https://shop.test/about',
      });
    }
    expect(db.Page.findOne).toHaveBeenCalledWith({ where: { slug: 'about', status: 'published' } });
  });
  it('keeps conflicting CMS slugs accessible under their legacy address', async () => {
    db.Page.findOne.mockResolvedValue({ slug: 'about', title: 'CMS About' });
    db.Setting.findOne.mockResolvedValue({ value: { schemaVersion: 1, pages: { about: { title: 'Theme About' } } } });
    expect(await seo.getMetadataByPath('/about')).toMatchObject({ title: 'Theme About', canonicalUrl: 'https://shop.test/about' });
    expect(await seo.getMetadataByPath('/p/about')).toMatchObject({ title: 'CMS About', canonicalUrl: 'https://shop.test/p/about' });
  });
  it('validates CMS keywords and publishes them through clean and legacy page URLs', async () => {
    const { updatePageSchema } = require('../../src/modules/page/page.validation');
    expect(updatePageSchema.validate({ metaKeywords: '  growing, seeds  ' }).value.metaKeywords).toBe('growing, seeds');
    expect(updatePageSchema.validate({ metaKeywords: 'x'.repeat(501) }).error).toBeDefined();
    expect(updatePageSchema.validate({ metaKeywords: null }).error).toBeUndefined();
    expect(db.Page.rawAttributes.metaKeywords.field).toBe('meta_keywords');

    db.Page.findOne.mockResolvedValue({ slug: 'about', title: 'About our shop', metaKeywords: 'growing, seeds' });
    for (const path of ['/about', '/p/about']) {
      const metadata = await seo.getMetadataByPath(path);
      expect(metadata).toMatchObject({ canonicalUrl: 'https://shop.test/about', keywords: 'growing, seeds', schemaType: 'WebPage' });
      expect(seo.buildHead(metadata).tags).toContain('name="keywords" content="growing, seeds"');
    }
  });
  it('applies product overrides after checking public visibility and preserves the product schema', async () => {
    db.SeoOverride.findOne.mockResolvedValue({ metaTitle: 'Better seed title' });
    await expect(seo.getMetadataByPath('/products/draft')).rejects.toMatchObject({ statusCode: 404 });
    db.Product.findOne.mockResolvedValue({ name: 'Seeds', price: 100, quantity: 1 });
    expect(await seo.getMetadataByPath('/products/seeds')).toMatchObject({ title: 'Better seed title', type: 'product', productData: { price: 100 } });
  });
  it.each([
    ['/blogs', 'blogs'], ['/blogs/post', 'blogs'],
    ['/brands', 'brands'], ['/brands/brand', 'brands'], ['/p/about', 'pages'],
  ])('returns 404 for %s when its %s feature is disabled', async (path, feature) => {
    featureMiddleware.getResolvedFeature.mockResolvedValue(false);
    await expect(seo.getMetadataByPath(path)).rejects.toMatchObject({ statusCode: 404 });
    expect(featureMiddleware.getResolvedFeature).toHaveBeenCalledWith(feature);
    expect(db.BlogPost.findOne).not.toHaveBeenCalled();
    expect(db.Page.findOne).not.toHaveBeenCalled();
    expect(db.Brand.findOne).not.toHaveBeenCalled();
  });
  it('returns HTML with a real noindex 404 through the prerender endpoint', async () => {
    vi.spyOn(seo, 'renderHtmlForPath').mockRejectedValue({ statusCode: 404 });
    const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), send: vi.fn() };
    const next = vi.fn();
    await controller.prerender({ query: { path: '/products/missing' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.setHeader).toHaveBeenCalledWith('X-Robots-Tag', 'noindex');
    expect(res.send.mock.calls[0][0]).toContain('<meta name="robots" content="noindex,nofollow">');
    expect(next).not.toHaveBeenCalled();
  });
  it('generates a robots sitemap link on the configured public domain', async () => {
    expect(await seo.generateRobots()).toContain('Sitemap: https://shop.test/sitemap.xml');
  });
  it('publishes the active sale price and excludes reserved stock from availability', async () => {
    const metadata = await seo._formatMetadata({ name: 'Seeds', price: 100, salePrice: 80, quantity: 3, reservedQty: 3 }, 'product', '/products/seeds');
    expect(metadata.productData).toMatchObject({ price: 80, availability: 'out of stock' });
    const productSchema = graph(seo.injectMetadataIntoHtml(metadata, template)).find((node) => node['@type'] === 'Product');
    expect(productSchema.offers).toMatchObject({ price: 80, availability: 'https://schema.org/OutOfStock' });
  });
  it('uses the same discount rules for variable products as the storefront', async () => {
    const metadata = await seo._formatMetadata({ name: 'Seeds', price: 100, salePrice: 80, type: 'variable', variants: [
      { sku: 'ONE', price: 120, stockQty: 3, reservedQty: 3, isActive: true },
    ] }, 'product', '/products/seeds');
    expect(metadata.productData).toMatchObject({ price: 100, availability: 'out of stock', variants: [{ price: 100 }] });
  });
  it('honors inactive sale labels in the advertised price', async () => {
    const metadata = await seo._formatMetadata({ name: 'Seeds', price: 100, salePrice: 80, saleLabel: 'inactive', quantity: 1 }, 'product', '/products/seeds', {
      ...defaults, saleLabels: [{ id: 'inactive', isActive: false }],
    });
    expect(metadata.productData.price).toBe(100);
  });
  it('omits hidden prices and reserves variant availability in HTML, schema and metadata', async () => {
    const getFeatures = vi.spyOn(settings, 'getFeatures').mockResolvedValue({
      features: { pricing: true, showPrice: true }, visibility: { storefront: { pricing: false } },
    });
    const entity = { id: 'parent', name: 'Seeds', price: 123, variants: [
      { sku: 'ONE', price: 45, stockQty: 3, reservedQty: 3 },
      { sku: 'TWO', price: 67, stockQty: 5, reservedQty: 1 },
    ] };
    const hidden = await seo._formatMetadata({
      ...entity, schemaOverride: '{"@type":"Product","name":"Custom seeds","offers":{"price":123}}',
    }, 'product', '/products/seeds', defaults);
    expect(hidden.productData.price).toBeNull();
    expect(hidden.productData.variants.map((variant) => variant.price)).toEqual([null, null]);
    const hiddenHtml = seo.injectMetadataIntoHtml(hidden, template);
    expect(hiddenHtml).not.toMatch(/product:price|Price:|offers|123/);
    expect(graph(hiddenHtml)).toContainEqual({ '@context': 'https://schema.org', '@type': 'Product', name: 'Custom seeds' });

    getFeatures.mockResolvedValue({ features: { pricing: true, showPrice: true }, visibility: { storefront: { pricing: true } } });
    const visible = await seo._formatMetadata(entity, 'product', '/products/seeds', defaults);
    const group = seo.buildPageSchema(visible);
    expect(group).toMatchObject({
      '@type': 'ProductGroup', productGroupID: 'parent', hasVariant: [
        { offers: { url: 'https://shop.test/products/seeds?variant=ONE', price: 45, availability: 'https://schema.org/OutOfStock' } },
        { offers: { url: 'https://shop.test/products/seeds?variant=TWO', price: 67, availability: 'https://schema.org/InStock' } },
      ],
    });
  });
  it('returns generated sitemap XML and robots text with correct content types', async () => {
    const res = { header: vi.fn().mockReturnThis(), send: vi.fn() };
    await controller.getSitemap({ query: {} }, res, vi.fn());
    expect(res.header).toHaveBeenCalledWith('Content-Type', 'application/xml');
    expect(res.send.mock.calls[0][0]).toContain('<loc>https://shop.test/</loc>');
    res.send.mockClear();
    await controller.getRobots({ query: {} }, res, vi.fn());
    expect(res.header).toHaveBeenCalledWith('Content-Type', 'text/plain');
    expect(res.send.mock.calls[0][0]).toContain('Sitemap: https://shop.test/sitemap.xml');
  });
  it('returns a stable error code for a missing metadata path', async () => {
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await controller.getMetadata({ query: {} }, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json.mock.calls[0][0].error).toEqual({ code: 'BAD_REQUEST', message: 'Path query parameter is required' });
  });
});
