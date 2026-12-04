import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const tags = require('../../src/modules/product/tag.service');
const seo = require('../../src/modules/seo/seo.service');
const featureGate = require('../../src/middleware/featureGate.middleware');
const { crawlerPrerender } = require('../../src/middleware/crawlerPrerender.middleware');
const defaults = { title: 'Store', description: 'Default description', siteName: 'Store', titleSuffix: ' | Store', canonicalBaseUrl: 'https://shop.example.test' };
beforeEach(() => { vi.spyOn(db.SeoOverride, 'findOne').mockResolvedValue(null); vi.spyOn(seo, '_getGlobalDefaults').mockResolvedValue(defaults); });
afterEach(() => vi.restoreAllMocks());

describe('entity schema overrides', () => {
  it.each([
    ['product', 'Product', '/products/seed'],
    ['category', 'CollectionPage', '/category/seed'],
  ])('replaces the %s schema and retains the automatic breadcrumb', async (kind, type, path) => {
    vi.spyOn(featureGate, 'getResolvedFeature').mockResolvedValue(false);
    const settings = require('../../src/modules/settings/settings.service');
    vi.spyOn(settings, 'getFeatures').mockResolvedValue({ features: { pricing: false } });
    const base = { entity: { name: 'Seed', price: 20 }, kind, defaults, override: null };
    const custom = JSON.stringify({ '@type': type, name: 'Edited seed', description: '</script>', offers: { price: 20 } });
    const metadata = await seo.getMetadataByPath(path, { ...base, entity: { ...base.entity, schemaOverride: custom } });
    const html = seo.injectMetadataIntoHtml(metadata, '<html><head></head><body></body></html>');
    const payload = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
    const graph = JSON.parse(payload)['@graph'];
    expect(payload).not.toContain('</script>');
    expect(graph.filter((schema) => schema['@type'] === type)).toEqual([
      { '@context': 'https://schema.org', '@type': type, name: 'Edited seed', description: '</script>' },
    ]);
    expect(graph.some((schema) => schema['@type'] === 'BreadcrumbList')).toBe(true);
    expect(seo.buildPageSchema(metadata).name).toBe('Seed');
  });
});

describe('tag SEO', () => {
  it('uses tag names, descriptions and canonical paths independently of query filters', async () => {
    vi.spyOn(tags, 'getPublicTagBySlug').mockResolvedValue({ name: 'Summer Planting', slug: 'summer-planting', description: `Warm weather ${'plants '.repeat(40)}` });
    const metadata = await seo.getMetadataByPath('/tags/summer-planting?sort=price_asc');
    expect(metadata.title).toBe('Summer Planting');
    expect(metadata.description.length).toBe(160);
    expect(metadata.canonicalUrl).toBe('https://shop.example.test/tags/summer-planting');
    expect(metadata.schemaType).toBe('CollectionPage');
    expect(metadata.noIndex).toBe(false);
    const html = seo.injectMetadataIntoHtml(metadata, '<html><head></head><body><div id="root"></div></body></html>');
    expect(html).toContain('Summer Planting | Store');
    expect(html).toContain('"@type":"CollectionPage"');
  });
  it('normalizes long trailing slash runs without a regex and rejects nested tag paths', async () => {
    const getPublicTag = vi.spyOn(tags, 'getPublicTagBySlug').mockResolvedValue({ name: 'Summer', slug: 'summer', description: '' });
    const metadata = await seo.getMetadataByPath(`/tags/summer${'/'.repeat(5000)}?sort=price`);
    expect(metadata.canonicalUrl).toBe('https://shop.example.test/tags/summer');
    await expect(seo.getMetadataByPath('/tags/summer/extra')).rejects.toMatchObject({ statusCode: 404 });
    expect(getPublicTag).toHaveBeenCalledTimes(1);
  });
  it('uses a useful fallback description and excludes unavailable tags even when SEO overrides exist', async () => {
    vi.spyOn(tags, 'getPublicTagBySlug').mockResolvedValueOnce({ name: 'Summer', slug: 'summer', description: '' }).mockRejectedValue({ statusCode: 404 });
    expect((await seo.getMetadataByPath('/tags/summer')).description).toBe('Browse products tagged Summer.');
    db.SeoOverride.findOne.mockResolvedValue({ metaTitle: 'Internal campaign' });
    await expect(seo.getMetadataByPath('/tags/internal')).rejects.toMatchObject({ statusCode: 404 });
  });
  it('keeps collection metadata when a visible tag has an SEO override', async () => {
    vi.spyOn(tags, 'getPublicTagBySlug').mockResolvedValue({ name: 'Summer', slug: 'summer', description: 'Warm weather' });
    db.SeoOverride.findOne.mockResolvedValue({ metaTitle: 'Summer collection', metaDescription: 'Curated seasonal products' });
    const metadata = await seo.getMetadataByPath('/tags/summer');
    expect(metadata.title).toBe('Summer collection');
    expect(metadata.description).toBe('Curated seasonal products');
    expect(metadata.schemaType).toBe('CollectionPage');
    expect(metadata.canonicalUrl).toBe('https://shop.example.test/tags/summer');
  });
  it('adds only public tag slugs to the sitemap using the configured canonical origin', async () => {
    vi.spyOn(db.Gallery, 'findAll').mockResolvedValue([]);
  vi.spyOn(db.Setting, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.Setting, 'findOne').mockResolvedValue(null);
    vi.spyOn(db.SeoOverride, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.Page, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.BlogPost, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.Brand, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.Product, 'findAll').mockResolvedValue([]);
    vi.spyOn(db.Category, 'findAll').mockResolvedValue([]);
    vi.spyOn(tags, 'getPublicTags').mockResolvedValue([{ slug: 'summer-planting' }]);
    const xml = await seo.generateSitemap();
    expect(xml).toContain('<loc>https://shop.example.test/tags/summer-planting</loc>');
    expect(xml).not.toContain('/tags/internal');
  });
  it('escapes script boundaries in structured descriptions', () => {
    const description = '</script><script>alert(1)</script>';
    const html = seo.injectMetadataIntoHtml({ ...defaults, title: 'Summer', schemaType: 'CollectionPage', description, canonicalUrl: 'https://shop.example.test/tags/summer' }, '<html><head></head><body></body></html>');
    expect(html).not.toContain('</script><script>');
    const json = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
    expect(JSON.parse(json)['@graph'].find((node) => node['@type'] === 'CollectionPage').description).toBe(description);
  });
  it('returns a real 404 and noindex for crawler requests to unavailable tags', async () => {
    vi.spyOn(seo, 'renderHtmlForPath').mockRejectedValue({ statusCode: 404 });
    const res = { vary: vi.fn(), setHeader: vi.fn(), status: vi.fn().mockReturnThis(), send: vi.fn() };
    const next = vi.fn();
    await crawlerPrerender({ method: 'GET', originalUrl: '/tags/internal', headers: { 'user-agent': 'Googlebot' }, query: {} }, res, next);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.setHeader).toHaveBeenCalledWith('X-Robots-Tag', 'noindex');
    expect(next).not.toHaveBeenCalled();
  });
});
