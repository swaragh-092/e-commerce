'use strict';

const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  Product,
  ProductVariant,
  Category,
  Brand,
  Gallery,
  BlogPost,
  Page,
  SeoOverride,
  Setting,
  ProductImage,
  Media,
} = require('../index');
const tagService = require('../product/tag.service');
const { isGalleryPath, categoryCataloguePath, normalizeSeoPath } = require('./seoPaths');
const { isDesignPageSlug, registry: designRegistry } = require('../settings/storefrontDesign');
const { parseSchemaOverride } = require('./schemaOverride');
const featureGate = require('../../middleware/featureGate.middleware');
const settingsService = require('../settings/settings.service');
const galleryService = require('../gallery/gallery.service');
const { imageTextByUrl } = require('../media/storefrontImages');
const { getCategoryAncestors } = require('../category/category.service');
const { getPopulatedCategoryIds } = require('../category/category.visibility');
const utilityPageTitles = require('../../../../shared/storefront-noindex.json');
const { isBrandVisible } = require('../../utils/brandVisibility');
const { getEffectivePrice, getVariantUnitPrice, isSaleActive, resolveSaleLabel } = require('../product/product.pricing');
const AppError = require('../../utils/AppError');

const reservedCmsPageSlugs = new Set([...designRegistry.reservedPageSlugs, ...designRegistry.reservedCmsPageSlugs,
  ...Object.values(designRegistry.routes).map(({ path: route }) => route.split('/')[1]),
]);
const isCmsPageSlug = (slug) => slug.length <= 255 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
  && !reservedCmsPageSlugs.has(slug);
const legacyCmsPagePath = (slug) => `/p/${encodeURIComponent(slug)}`;
const cmsPagePath = (slug, design) => isCmsPageSlug(slug) && !Object.hasOwn(design?.pages || {}, slug)
  ? `/${slug}` : legacyCmsPagePath(slug);

const publicSeoFields = (override) => {
  const data = typeof override?.toJSON === 'function' ? override.toJSON() : override;
  return Object.fromEntries(['metaTitle', 'metaDescription', 'metaKeywords', 'ogImage', 'canonicalUrl', 'noIndex']
    .filter((key) => data?.[key] != null && (typeof data[key] !== 'string' || data[key].trim()))
    .map((key) => [key, typeof data[key] === 'string' ? data[key].trim() : data[key]]));
};

function escapeHtml(string) {
  if (string == null) return '';
  return String(string)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtml(string) {
  if (string == null) return '';
  return String(string)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const getPublicBaseUrl = (defaults = {}) => {
  for (const candidate of [defaults.canonicalBaseUrl, defaults.canonicalUrl, process.env.CLIENT_URL, 'http://localhost:5173']) {
    const firstCandidate = String(candidate || '').split(',')[0].trim();
    try {
      const url = new URL(firstCandidate);
      if (['http:', 'https:'].includes(url.protocol)) return url.origin;
    } catch (_) { /* Try the next configured base. */ }
  }
  return 'http://localhost:5173';
};

const xmlEscape = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

const toAbsoluteUrl = (baseUrl, pathname) => {
  try {
    return new URL(pathname, `${baseUrl}/`).toString();
  } catch (_) {
    return `${baseUrl}${pathname}`;
  }
};

function resolveWebUrl(value, baseUrl, { stripFragment = false } = {}) {
  if (!value?.trim()) return '';
  try {
    const url = new URL(value, baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
    if (stripFragment) url.hash = '';
    return url.href;
  } catch (_) {
    return '';
  }
}

async function getPublishedDesign() {
  const row = await Setting.findOne({ where: { group: designRegistry.group, key: designRegistry.key } });
  return row?.value?.schemaVersion === designRegistry.version ? row.value : null;
}

const formatPageTitle = (title, defaults = {}) => {
  const pageTitle = String(title || defaults.title || defaults.siteName || 'Store').trim();
  if (pageTitle.toLowerCase() === String(defaults.siteName || '').trim().toLowerCase()) return pageTitle;
  const template = String(defaults.titleTemplate || '').trim();
  if (template.includes('%s')) return template.replace(/%s/g, () => pageTitle);

  const suffix = String(defaults.titleSuffix || '').trim();
  if (suffix) {
    return pageTitle.toLowerCase().endsWith(suffix.toLowerCase()) ? pageTitle : `${pageTitle} ${suffix}`;
  }
  return pageTitle;
};

class SeoService {
  constructor() {
    this._cachedTemplate = null;
  }

  async generateSitemap() {
    const defaults = await this._getGlobalDefaults();
    const clientUrl = getPublicBaseUrl(defaults);
    const { features, visibility } = await settingsService.getFeatures();
    const products = await Product.findAll({
      where: { status: 'published', isEnabled: true },
      attributes: ['slug', 'updatedAt']
    });

    const categories = await Category.findAll({ attributes: ['id', 'parentId', 'slug', 'updatedAt'], raw: true });
    const populatedCategoryIds = categories.length ? await getPopulatedCategoryIds(categories) : new Set();
    const overrides = await SeoOverride.findAll({ attributes: ['path', 'noIndex', 'canonicalUrl'] });
    const overridesByPath = new Map(overrides.map((item) => [item.path, item]));
    const seen = new Set();

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    // Static pages
    const addUrl = (pathname, updatedAt = null, changefreq = 'weekly', priority = '0.5', alias) => {
      const override = overridesByPath.get(pathname) || overridesByPath.get(alias);
      const url = toAbsoluteUrl(clientUrl, pathname);
      const canonical = resolveWebUrl(override?.canonicalUrl, clientUrl, { stripFragment: true });
      if (seen.has(url) || override?.noIndex || (canonical && canonical !== url)) return;
      seen.add(url);
      xml += `  <url>\n    <loc>${xmlEscape(url)}</loc>\n`;
      if (updatedAt) {
        const date = new Date(updatedAt);
        if (!Number.isNaN(date.getTime())) xml += `    <lastmod>${date.toISOString()}</lastmod>\n`;
      }
      xml += `    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>\n`;
    };
    addUrl('/', null, 'daily', '1.0');
    addUrl('/products', null, 'daily', '0.8');
    if (features.blogs) addUrl('/blogs', null, 'weekly', '0.6', '/resources');
    if (features.brands) addUrl('/brands', null, 'weekly', '0.6');
    if (features.gallery) {
      addUrl('/gallery');
      const albums = await Gallery.findAll({
        where: { isActive: true, isShowcase: true }, attributes: ['slug', 'updatedAt'],
      });
      for (const album of albums) addUrl(`/gallery/${encodeURIComponent(album.slug)}`, album.updatedAt);
    }
    if (visibility?.storefront?.pricing) addUrl('/sale');

    // Categories
    for (const category of categories) {
      if (populatedCategoryIds.has(category.id)) {
        addUrl(`/category/${encodeURIComponent(category.slug)}`, category.updatedAt, 'weekly', '0.7', categoryCataloguePath(category.slug));
      }
    }

    // Products
    for (const product of products) {
      const slug = encodeURIComponent(product.slug);
      addUrl(`/products/${slug}`, product.updatedAt, 'weekly', '0.6', `/product/${slug}`);
    }

    const tags = await tagService.getPublicTags();
    if (tags.length) {
      for (const tag of tags) {
        addUrl(`/tags/${encodeURIComponent(tag.slug)}`, tag.updatedAt, 'weekly', '0.5');
      }
    }

    const pages = features.pages ? await Page.findAll({
      where: { status: 'published' },
      attributes: ['slug', 'updatedAt'],
    }) : [];
    if (features.pages) {
      const design = await getPublishedDesign();
      for (const page of pages) {
        const pathname = cmsPagePath(page.slug, design);
        addUrl(pathname, page.updatedAt, 'monthly', '0.4', legacyCmsPagePath(page.slug));
      }
      for (const slug of Object.keys(design?.pages || {}).filter(isDesignPageSlug)) addUrl(`/${slug}`, null, 'monthly', '0.4');
    }

    const blogPosts = features.blogs ? await BlogPost.findAll({
      where: { status: 'published', publishedAt: { [Op.lte]: new Date() } },
      attributes: ['slug', 'updatedAt', 'publishedAt'],
    }) : [];
    for (const post of blogPosts) {
      const slug = encodeURIComponent(post.slug);
      addUrl(`/blogs/${slug}`, post.updatedAt || post.publishedAt, 'monthly', '0.5', `/resources/${slug}`);
    }

    const brands = features.brands ? await Brand.findAll({
      where: { isActive: true },
      attributes: ['slug', 'updatedAt'],
      include: [{
        model: Product,
        as: 'products',
        attributes: [],
        where: { status: 'published', isEnabled: true },
        required: true,
      }],
      distinct: true,
    }) : [];
    for (const brand of brands) addUrl(`/brands/${encodeURIComponent(brand.slug)}`, brand.updatedAt, 'monthly', '0.4');

    // Overrides customize existing routes; they do not create public pages.
    // Their noindex flags above filter the known, published URL candidates.

    xml += `</urlset>`;
    return xml;
  }

  async generateRobots() {
    const clientUrl = getPublicBaseUrl(await this._getGlobalDefaults());
    let robots = `User-agent: *\n`;
    robots += `Allow: /\n`;
    robots += `Disallow: /admin\n`;
    robots += `Disallow: /api\n`;
    if (await featureGate.getResolvedFeature('seo')) robots += `\nSitemap: ${clientUrl}/sitemap.xml\n`;
    return robots;
  }

  async getMetadataByPath(urlPath, context = {}) {
    if (typeof urlPath !== 'string' || !urlPath.startsWith('/') || urlPath.startsWith('//') || urlPath.includes('\\')) {
      throw new AppError('VALIDATION_ERROR', 400, 'A local page path is required.');
    }
    urlPath = normalizeSeoPath(urlPath);
    const section = urlPath.toLowerCase().split('/')[1];
    if (!context.entity && Object.hasOwn(utilityPageTitles, section)) {
      return this._formatMetadata({ metaTitle: utilityPageTitles[section], noIndex: true }, 'utility', urlPath);
    }
    // Validate public visibility before resolving overrides for tag URLs.
    let tag = null;
    if (urlPath.startsWith('/tags/')) {
      const tagSlugPath = urlPath.slice('/tags/'.length);
      if (!tagSlugPath || tagSlugPath.includes('/')) throw new AppError('NOT_FOUND', 404, 'Tag not found.');
      let slug;
      try { slug = decodeURIComponent(tagSlugPath); }
      catch (_) { throw new AppError('NOT_FOUND', 404, 'Tag not found.'); }
      tag = await tagService.getPublicTagBySlug(slug);
    }
    // Merge overrides only after resolving a publicly available entity, so an
    // override cannot expose draft content or remove its product/article type.
    const override = context.override !== undefined
      ? context.override
      : await SeoOverride.findOne({ where: { path: urlPath } });
    const formatEntity = (entity, type, pathname, defaults = null, seoOverride = override) => this._formatMetadata({
      ...(typeof entity.toJSON === 'function' ? entity.toJSON() : entity), ...publicSeoFields(seoOverride),
      ...(context.noIndex && { noIndex: true }),
    }, type, context.publicPath ?? pathname, context.defaults || defaults);
    const formatAlias = async (entity, kind, pathname, alias, defaults = null) => {
      const alternate = urlPath === pathname ? alias : pathname;
      const alternateOverride = context.override === undefined && alternate !== urlPath && (urlPath !== pathname || !override)
        ? await SeoOverride.findOne({ where: { path: alternate } }) : null;
      return formatEntity(entity, kind, pathname, defaults, alternateOverride || override);
    };
    const formatCmsPage = (page, slug, design) =>
      formatAlias(page, 'page', cmsPagePath(slug, design), legacyCmsPagePath(slug));

    if (context.entity) return formatEntity(context.entity, context.kind, urlPath);

    if (tag) return formatEntity(tag, 'tag', `/tags/${encodeURIComponent(tag.slug)}`);

    const url = new URL(urlPath, 'http://localhost');
    const galleryMatch = url.pathname.match(/^\/gallery(?:\/([^/]+))?$/);
    if (galleryMatch || isGalleryPath(url.pathname)) {
      if (!(await featureGate.getResolvedFeature('gallery'))) throw new AppError('NOT_FOUND', 404, 'Gallery not found.');
      let slug = galleryMatch ? galleryMatch[1] : url.searchParams.get('album');
      if (galleryMatch && slug) {
        try { slug = decodeURIComponent(slug); }
        catch (_) { throw new AppError('NOT_FOUND', 404, 'Gallery not found.'); }
      }
      if (slug) {
        const [gallery] = await galleryService.listPublic(slug);
        if (!gallery) throw new AppError('NOT_FOUND', 404, 'Gallery not found.');
        return formatEntity(gallery, 'gallery', galleryMatch ? `/gallery/${encodeURIComponent(slug)}` : urlPath);
      }
      return formatEntity({ metaTitle: 'Gallery', metaDescription: 'Browse our photo galleries.', schemaType: 'CollectionPage' }, 'general', urlPath);
    }

    // 2. Resolve public content metadata used by crawlers before the app loads.
    // Extract slug from common patterns: /products/slug or the legacy /product/slug
    const productMatch = urlPath.match(/^\/products?\/([^/]+)$/);
    const categorySlugParam = url.pathname === '/products' && url.searchParams.get('category');
    const categoryMatch = url.pathname.match(/^\/category\/([^/]+)$/);
    const blogMatch = urlPath.match(/^\/(?:blogs|resources)\/([^/]+)$/);
    const pageMatch = urlPath.match(/^\/p\/([^/]+)$/);
    const brandMatch = urlPath.match(/^\/brands\/([^/]+)$/);

    if (productMatch) {
      let slug = productMatch[1];
      try {
        slug = decodeURIComponent(slug);
      } catch (e) {
        // Fallback to raw slug if decoding fails
      }
      const product = await Product.findOne({
        where: { slug, status: 'published', isEnabled: true },
        include: [
          {
            model: ProductImage,
            as: 'images',
            where: { variantId: null },
            attributes: ['url', 'alt', 'isPrimary', 'sortOrder'],
            include: [{ model: Media, as: 'media', attributes: ['url', 'alt', 'title'], required: false }],
            required: false,
          },
          {
            model: ProductVariant,
            as: 'variants',
            attributes: ['id', 'sku', 'price', 'stockQty', 'reservedQty', 'isActive'],
            where: { isActive: true },
            required: false,
          },
          {
            model: Brand,
            as: 'brand',
            attributes: ['name'],
            required: false,
          },
        ],
      });
      if (product) {
        return formatAlias(product, 'product', `/products/${encodeURIComponent(slug)}`, `/product/${encodeURIComponent(slug)}`);
      }
      throw new AppError('NOT_FOUND', 404, 'Product not found.');
    }

    if (categorySlugParam || categoryMatch) {
      let slug = categorySlugParam || categoryMatch[1];
      if (categoryMatch) {
        try { slug = decodeURIComponent(slug); } catch (_) { /* Keep the raw path segment. */ }
      }
      const category = await Category.findOne({ where: { slug } });
      if (category) {
        const metadata = await formatAlias(category, 'category', `/category/${encodeURIComponent(slug)}`, categoryCataloguePath(slug));
        if (metadata.canonicalUrl && category.parentId) {
          const ancestors = await getCategoryAncestors(category.id);
          if (ancestors.length > 1) {
            const baseUrl = metadata.siteOrigin;
            metadata.breadcrumbs = [
              { name: 'Home', item: toAbsoluteUrl(baseUrl, '/') },
              ...ancestors.slice(0, -1).map((parent) => ({
                name: parent.name, item: toAbsoluteUrl(baseUrl, `/category/${encodeURIComponent(parent.slug)}`),
              })),
              { name: category.name, item: metadata.canonicalUrl },
            ];
          }
        }
        return metadata;
      }
      throw new AppError('NOT_FOUND', 404, 'Category not found.');
    }

    if (blogMatch) {
      if (!(await featureGate.getResolvedFeature('blogs'))) throw new AppError('NOT_FOUND', 404, 'Blog post not found.');
      let slug;
      try { slug = decodeURIComponent(blogMatch[1]); } catch (_) { slug = blogMatch[1]; }
      const post = await BlogPost.findOne({
        where: { slug, status: 'published', publishedAt: { [Op.lte]: new Date() } },
        include: [{ model: Media, as: 'featuredImage', attributes: ['url', 'alt', 'title'], required: false }],
      });
      if (post) return formatAlias(post, 'blog', `/blogs/${encodeURIComponent(slug)}`, `/resources/${encodeURIComponent(slug)}`);
      throw new AppError('NOT_FOUND', 404, 'Blog post not found.');
    }

    if (pageMatch) {
      if (!(await featureGate.getResolvedFeature('pages'))) throw new AppError('NOT_FOUND', 404, 'Page not found.');
      let slug;
      try { slug = decodeURIComponent(pageMatch[1]); } catch (_) { slug = pageMatch[1]; }
      const page = await Page.findOne({ where: { slug, status: 'published' } });
      if (page) return formatCmsPage(page, slug, await getPublishedDesign());
      throw new AppError('NOT_FOUND', 404, 'Page not found.');
    }

    if (brandMatch) {
      if (!(await featureGate.getResolvedFeature('brands'))) throw new AppError('NOT_FOUND', 404, 'Brand not found.');
      let slug;
      try { slug = decodeURIComponent(brandMatch[1]); } catch (_) { slug = brandMatch[1]; }
      const brand = await Brand.findOne({ where: { slug, isActive: true } });
      if (brand) return formatEntity(brand, 'brand', `/brands/${encodeURIComponent(slug)}`);
      throw new AppError('NOT_FOUND', 404, 'Brand not found.');
    }

    if (['/blogs', '/resources'].includes(urlPath) && !(await featureGate.getResolvedFeature('blogs'))) {
      throw new AppError('NOT_FOUND', 404, 'Blog page not found.');
    }
    if (urlPath === '/brands' && !(await featureGate.getResolvedFeature('brands'))) {
      throw new AppError('NOT_FOUND', 404, 'Brand page not found.');
    }
    if (urlPath === '/sale') {
      const { visibility } = await settingsService.getFeatures();
      if (!visibility?.storefront?.pricing) throw new AppError('NOT_FOUND', 404, 'Sale page not found.');
    }

    const designSlug = urlPath.slice(1);
    if ((isDesignPageSlug(designSlug) || isCmsPageSlug(designSlug)) && await featureGate.getResolvedFeature('pages')) {
      const design = await getPublishedDesign();
      const page = Object.hasOwn(design?.pages || {}, designSlug) && design.pages[designSlug];
      if (page) return formatEntity({ metaTitle: page.title, metaDescription: page.description, ogImage: page.coverImage }, 'page', urlPath);
      if (isCmsPageSlug(designSlug)) {
        const cmsPage = await Page.findOne({ where: { slug: designSlug, status: 'published' } });
        if (cmsPage) return formatCmsPage(cmsPage, designSlug, design);
      }
    }

    const defaults = await this._getGlobalDefaults();
    const listingMetadata = {
      '/': { title: defaults.homeTitle, description: defaults.homeDescription, path: '/' },
      '/products': { title: 'Products', description: 'Browse our products', path: '/products' },
      '/blogs': { title: 'Blogs', description: 'Read the latest stories, updates, and guides from our store.', path: '/blogs' },
      '/resources': { title: 'Resources', description: 'Read the latest stories, updates, and guides from our store.', path: '/blogs' },
      '/brands': { title: 'Brands', description: 'Browse brands available in our store', path: '/brands' },
      '/sale': { title: 'Current Sales & Offers', description: 'Browse products on sale.', path: '/sale' },
    }[urlPath];
    if (listingMetadata) {
      const entity = {
        metaTitle: listingMetadata.title,
        metaDescription: listingMetadata.description || defaults.description,
        metaKeywords: defaults.keywords,
        ...((urlPath !== '/') && { schemaType: 'CollectionPage' }),
      };
      return listingMetadata.path === '/blogs'
        ? formatAlias(entity, 'general', '/blogs', '/resources', defaults)
        : formatEntity(entity, 'general', listingMetadata.path, defaults);
    }

    // Unknown SPA routes render the not-found view; keep crawler metadata out
    // of the index instead of presenting the store homepage as a soft 404.
    throw new AppError('NOT_FOUND', 404, 'Page not found.');
  }

  async _formatMetadata(entity, type = 'general', urlPath = '', defaults = null) {
    defaults = defaults || await this._getGlobalDefaults();
    const baseUrl = getPublicBaseUrl(defaults);

    let description = entity.metaDescription?.trim();
    if (!description && type === 'product') {
      description = stripHtml(entity.shortDescription || entity.description || '');
      if (description.length > 160) {
        description = `${description.slice(0, 157)}...`;
      }
    } else if (!description && ['category', 'tag', 'gallery'].includes(type)) {
      description = stripHtml(entity.description || '');
      if (description.length > 160) {
        description = `${description.slice(0, 157)}...`;
      }
    } else if (!description && type === 'brand') {
      description = stripHtml(entity.description || `Shop products from ${entity.name}.`);
      if (description.length > 160) description = `${description.slice(0, 157)}...`;
    } else if (!description && type === 'blog') {
      description = stripHtml(entity.summary || entity.content || '');
      if (description.length > 160) description = `${description.slice(0, 157)}...`;
    } else if (!description && type === 'page') {
      description = stripHtml(entity.content || '');
      if (description.length > 160) description = `${description.slice(0, 157)}...`;
    }
    if (!description) {
      description = type === 'tag' ? `Browse products tagged ${entity.name}.` : defaults.description;
    }

    const mediaBaseUrl = defaults.mediaBaseUrl || baseUrl;
    let ogImage = resolveWebUrl(entity.ogImage, mediaBaseUrl);
    let ogImageAlt;
    let ogImageTitle;
    let image;
    if (type === 'product' && Array.isArray(entity.images)) {
      const images = entity.images
        .filter((image) => !image.variantId && (image.url || image.media?.url))
        .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      image = ogImage ? images.find((item) => resolveWebUrl(item.url || item.media?.url, mediaBaseUrl) === ogImage)
        : images.find((item) => item.isPrimary) || images[0];
    } else if (type === 'blog') {
      image = entity.featuredImage;
    } else if (type === 'gallery') {
      image = entity.coverImage;
    } else if (type === 'tag') {
      image = entity.image;
    }
    const imageUrl = resolveWebUrl(image?.url || image?.media?.url, mediaBaseUrl);
    if (imageUrl && (!ogImage || ogImage === imageUrl)) {
      ogImage = imageUrl;
      ogImageAlt = [image.media?.alt, image.alt].map((alt) => alt?.trim()).find((alt) => alt &&
        !/\.(?:avif|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(alt) && !/^product image$/i.test(alt))
        || entity.name || entity.title;
      ogImageTitle = image.media?.title?.trim() || image.title?.trim();
    } else if (!ogImage && type === 'category') {
      ogImage = entity.bannerImage || entity.image || null;
    } else if (!ogImage && type === 'brand') {
      ogImage = entity.image || null;
    } else if (!ogImage && type === 'page') {
      ogImage = entity.bannerUrl || null;
    }
    ogImage = resolveWebUrl(ogImage, mediaBaseUrl);
    if (!ogImage) {
      ogImage = resolveWebUrl(defaults.ogImage, mediaBaseUrl);
      ogImageAlt = defaults.ogImageAlt;
    }
    // URL-only covers and explicit social images also appear in the crawler's image preview.
    if (ogImage && (ogImage !== imageUrl || (type === 'product' && !image?.media))) {
      const src = [entity.ogImage, image?.url, entity.bannerUrl, entity.bannerImage, entity.image, defaults.ogImage]
        .find((url) => typeof url === 'string' && resolveWebUrl(url, mediaBaseUrl) === ogImage);
      if (src && /(?:^|\/)uploads\//.test(src)) {
        const text = (await imageTextByUrl([src])).get(src);
        ogImageAlt = text?.alt || ogImageAlt;
        ogImageTitle = text?.title || ogImageTitle;
      }
    }

    let canonicalUrl = resolveWebUrl(entity.canonicalUrl, baseUrl, { stripFragment: true });
    if (!canonicalUrl && urlPath) canonicalUrl = toAbsoluteUrl(baseUrl, urlPath);

    const metadata = {
      title: entity.metaTitle?.trim() || (type === 'category' ? entity.customHeading || entity.name : (entity.name || entity.title || defaults.title)),
      description,
      keywords: entity.metaKeywords?.trim() || defaults.keywords,
      ogImage: ogImage || '',
      ogImageAlt: ogImageAlt || '',
      ogImageTitle: ogImageTitle || '',
      canonicalUrl: entity.noIndex ? '' : (canonicalUrl || baseUrl),
      noIndex: entity.noIndex || false,
      siteName: defaults.siteName,
      twitterHandle: defaults.twitterHandle,
      titleSuffix: defaults.titleSuffix,
      titleTemplate: defaults.titleTemplate,
      canonicalBaseUrl: defaults.canonicalBaseUrl,
      siteOrigin: baseUrl,
      type: type === 'product' ? 'product' : (type === 'blog' ? 'article' : 'website'),
      path: urlPath,
      pageKind: type,
      ...(type === 'tag' && { schemaType: 'CollectionPage' }),
      ...(type === 'brand' && { schemaType: 'CollectionPage' }),
      ...(type === 'category' && { schemaType: 'CollectionPage' }),
      ...(type === 'page' && { schemaType: 'WebPage' }),
      ...(type === 'gallery' && { schemaType: 'ImageGallery' }),
      ...(entity.schemaType && { schemaType: entity.schemaType }),
      ...(defaults.organizationType && { organizationType: defaults.organizationType }),
      ...(defaults.siteUrl && { siteUrl: defaults.siteUrl }),
      ...(type === 'blog' && { articleTitle: entity.title, publishedAt: entity.publishedAt, modifiedAt: entity.updatedAt }),
    };

    let includePricing = false;
    if (type === 'product') {
      const { features, visibility } = await settingsService.getFeatures();
      includePricing = features.pricing === true && features.showPrice === true && visibility?.storefront?.pricing !== false;
      const variants = Array.isArray(entity.variants) ? entity.variants.filter((variant) => variant.isActive !== false) : [];
      const pricedEntity = { ...entity, saleLabelResolved: entity.saleLabelResolved || resolveSaleLabel(entity.saleLabel, defaults.saleLabels || []) };
      const available = variants.length
        ? variants.some((variant) => Number(variant.stockQty || 0) - Number(variant.reservedQty || 0) > 0)
        : Number(entity.quantity || 0) - Number(entity.reservedQty || 0) > 0;
      const hasProductPrice = entity.price != null || isSaleActive(pricedEntity);
      const priceFor = (variant) => {
        if (!includePricing || (variant?.price == null && !hasProductPrice)) return null;
        const price = variant ? getVariantUnitPrice(pricedEntity, variant) : getEffectivePrice(pricedEntity);
        return Number.isFinite(price) ? price : null;
      };
      const variantPrices = variants.map(priceFor).filter(Number.isFinite);
      metadata.productData = {
        price: variantPrices.length ? Math.min(...variantPrices) : priceFor(),
        availability: available ? 'in stock' : 'out of stock',
        currency: defaults.currency || 'INR',
        sku: entity.sku || '',
        name: entity.name || '',
        brand: isBrandVisible(features) ? entity.brand?.name || '' : '',
        groupId: entity.sku || entity.id || '',
        variants: variants.map((variant) => ({
          key: variant.sku || variant.id,
          sku: variant.sku || '',
          price: priceFor(variant),
          availability: Number(variant.stockQty || 0) - Number(variant.reservedQty || 0) > 0 ? 'in stock' : 'out of stock',
        })),
      };
    }

    if (entity.schemaOverride && !metadata.noIndex) {
      metadata.schemaOverride = parseSchemaOverride(entity.schemaOverride, type, { includePricing });
    }

    metadata.formattedTitle = formatPageTitle(metadata.title, metadata);
    return metadata;
  }

  async _getGlobalDefaults(fallback = {}) {
    const settings = await Setting.findAll({ where: { group: { [Op.in]: ['seo', 'general', 'homepage', 'sales'] } } });

    const settingsMap = {};
    settings.forEach((setting) => (settingsMap[`${setting.group}.${setting.key}`] = setting.value));

    const seoSiteName = String(settingsMap['seo.siteName'] || '').trim();
    const titleSuffix = String(settingsMap['seo.titleSuffix'] || '').trim();
    const titleTemplate = String(settingsMap['seo.titleTemplate'] || '').trim();
    // Older installations may have persisted the starter SEO settings.
    const siteName = (/^my store$/i.test(seoSiteName) ? '' : seoSiteName)
      || String(settingsMap['general.storeName'] || '').trim() || fallback.siteName || 'E-Commerce Store';
    let heroSlides = settingsMap['homepage.heroSlides'];
    if (typeof heroSlides === 'string') {
      try { heroSlides = JSON.parse(heroSlides); } catch (_) { heroSlides = []; }
    }
    const homeTitle = settingsMap['homepage.seoTitle'] || settingsMap['seo.defaultTitle'] || fallback.title || 'Best Products Online';
    return {
      siteName,
      title: homeTitle,
      homeTitle,
      homeDescription: settingsMap['homepage.seoDescription'] || heroSlides?.[0]?.subtitle || settingsMap['seo.defaultDescription'] || fallback.description || 'Shop the best products online at our store.',
      titleSuffix: (/^(?:\|\s*)?my store$/i.test(titleSuffix) ? '' : titleSuffix) || `| ${siteName}`,
      titleTemplate: /^%s\s*\|\s*my store$/i.test(titleTemplate) ? '' : titleTemplate,
      description: settingsMap['seo.defaultDescription'] || fallback.description || 'Shop the best products online at our store.',
      keywords: settingsMap['seo.defaultKeywords'] || (fallback.keywords ?? 'ecommerce, shop, online'),
      ogImage: settingsMap['seo.defaultOgImage'] || settingsMap['seo.ogImage'] || '',
      twitterHandle: settingsMap['seo.twitterHandle'] || '',
      currency: settingsMap['general.currency'] || 'INR',
      saleLabels: Array.isArray(settingsMap['sales.sale_labels']) ? settingsMap['sales.sale_labels'] : [],
      canonicalBaseUrl: settingsMap['seo.canonicalBaseUrl'] || '',
    };
  }

  getHtmlTemplate() {
    if (this._cachedTemplate) {
      return this._cachedTemplate;
    }

    const candidatePaths = [
      path.resolve(__dirname, '../../../../client/dist/index.html'),
      path.resolve(process.cwd(), 'client/dist/index.html'),
      path.resolve(process.cwd(), '../client/dist/index.html'),
      path.resolve(__dirname, '../../../../client/index.html'),
      path.resolve(process.cwd(), 'client/index.html'),
      path.resolve(process.cwd(), '../client/index.html'),
    ];

    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        try {
          const content = fs.readFileSync(p, 'utf8');
          if (content && content.includes('<html')) {
            if (process.env.NODE_ENV === 'production') {
              this._cachedTemplate = content;
            }
            return content;
          }
        } catch (e) {
          // ignore error and try next candidate
        }
      }
    }

    return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Store</title>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;
  }

  buildPageSchema(metadata) {
    const rawTitle = metadata.title || metadata.siteName || 'Store';
    // Schema.org JSON-LD
    let pageSchema = null;
    if (metadata.type === 'product' && metadata.productData) {
      const offer = (data) => data.price == null ? undefined : {
        '@type': 'Offer',
        price: data.price,
        priceCurrency: metadata.productData.currency,
        availability: data.availability === 'in stock' ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        url: metadata.canonicalUrl,
      };
      const variants = metadata.productData.variants || [];
      pageSchema = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        '@id': `${metadata.canonicalUrl}#product`,
        name: metadata.productData.name || rawTitle,
        description: metadata.description,
        image: metadata.ogImage ? [metadata.ogImage] : [],
        ...(metadata.productData.sku ? { sku: metadata.productData.sku } : {}),
        ...(metadata.productData.brand ? { brand: { '@type': 'Brand', name: metadata.productData.brand } } : {}),
        offers: offer(metadata.productData),
      };
      if (variants.length) {
        pageSchema = {
          '@context': 'https://schema.org',
          '@type': 'ProductGroup',
          '@id': `${metadata.canonicalUrl}#product-group`,
          name: metadata.productData.name || rawTitle,
          description: metadata.description,
          ...(metadata.productData.groupId ? { productGroupID: metadata.productData.groupId } : {}),
          ...(metadata.productData.brand ? { brand: { '@type': 'Brand', name: metadata.productData.brand } } : {}),
          ...(metadata.ogImage ? { image: [metadata.ogImage] } : {}),
          hasVariant: variants.map((variant) => {
            const url = metadata.canonicalUrl ? new URL(metadata.canonicalUrl) : null;
            if (variant.key) url?.searchParams.set('variant', variant.key);
            const variantUrl = url?.href;
            const variantOffer = offer(variant);
            return {
              '@type': 'Product',
              ...(variant.key && variantUrl && { '@id': `${variantUrl}#product`, url: variantUrl }),
              name: metadata.productData.name || rawTitle,
              ...(variant.sku && { sku: variant.sku }),
              ...(metadata.productData.groupId && { inProductGroupWithID: metadata.productData.groupId }),
              ...(metadata.ogImage && { image: [metadata.ogImage] }),
              offers: variantOffer && { ...variantOffer, url: variantUrl },
            };
          }),
        };
      }
    } else if (metadata.schemaType === 'CollectionPage') {
      pageSchema = {
        '@context': 'https://schema.org', '@type': 'CollectionPage',
        name: rawTitle, description: metadata.description, url: metadata.canonicalUrl,
      };
    } else if (metadata.type === 'article') {
      pageSchema = {
        '@context': 'https://schema.org', '@type': 'BlogPosting',
        headline: metadata.articleTitle || rawTitle,
        description: metadata.description,
        ...(metadata.ogImage ? { image: [metadata.ogImage] } : {}),
        ...(metadata.publishedAt ? { datePublished: metadata.publishedAt } : {}),
        ...(metadata.modifiedAt ? { dateModified: metadata.modifiedAt } : {}),
        mainEntityOfPage: metadata.canonicalUrl,
      };
    } else {
      pageSchema = {
        '@context': 'https://schema.org',
        '@type': metadata.schemaType || 'WebPage',
        name: rawTitle,
        url: metadata.canonicalUrl,
        description: metadata.description,
        ...(metadata.schemaType === 'ImageGallery' && metadata.ogImage ? { image: metadata.ogImage } : {}),
      };
    }
    return pageSchema;
  }

  buildSchemaGraph(metadata) {
    if (metadata.noIndex) return null;
    const rawTitle = metadata.title || metadata.siteName || 'Store';
    const pageSchema = this.buildPageSchema(metadata);
    const siteUrl = metadata.siteUrl || metadata.siteOrigin || getPublicBaseUrl(metadata);
    const websiteSchema = {
      '@type': 'WebSite',
      '@id': `${siteUrl}#website`,
      name: metadata.siteName,
      url: siteUrl,
    };
    const organizationSchema = {
      '@type': metadata.organizationType || 'OnlineStore',
      '@id': `${siteUrl}#organization`,
      name: metadata.siteName,
      url: siteUrl,
    };
    const schemaGraphItems = [websiteSchema, organizationSchema, metadata.schemaOverride || pageSchema];
    const pathSegments = metadata.path?.split('/').filter(Boolean) || [];
    const collectionCrumb = {
      products: { name: 'Products', path: '/products' },
      product: { name: 'Products', path: '/products' },
      tags: { name: 'Products', path: '/products' },
      blogs: { name: 'Blogs', path: '/blogs' },
      gallery: { name: 'Gallery', path: '/gallery' },
      brands: { name: 'Brands', path: '/brands' },
    }[pathSegments[0]];
    if (metadata.breadcrumbs?.length && metadata.canonicalUrl) {
      schemaGraphItems.push({
        '@type': 'BreadcrumbList',
        itemListElement: metadata.breadcrumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, ...crumb })),
      });
    } else if (!metadata.siteUrl && pathSegments.length > 1 && metadata.canonicalUrl) {
      const baseUrl = metadata.siteOrigin || getPublicBaseUrl(metadata);
      const crumbs = [{ name: 'Home', item: `${baseUrl}/` }];
      if (collectionCrumb) crumbs.push({ name: collectionCrumb.name, item: `${baseUrl}${collectionCrumb.path}` });
      crumbs.push({ name: rawTitle, item: metadata.canonicalUrl });
      schemaGraphItems.push({
        '@type': 'BreadcrumbList',
        itemListElement: crumbs.map((crumb, index) => ({ '@type': 'ListItem', position: index + 1, ...crumb })),
      });
    }
    return { '@context': 'https://schema.org', '@graph': schemaGraphItems };
  }

  buildHead(metadata) {
    const rawTitle = metadata.title || metadata.siteName || 'Store';
    const fullTitle = formatPageTitle(rawTitle, metadata);

    const tags = [];

    // Core SEO tags
    tags.push(`<meta name="description" content="${escapeHtml(metadata.description)}" />`);
    if (metadata.keywords) {
      tags.push(`<meta name="keywords" content="${escapeHtml(metadata.keywords)}" />`);
    }
    if (metadata.canonicalUrl) {
      tags.push(`<link rel="canonical" href="${escapeHtml(metadata.canonicalUrl)}" />`);
    }
    tags.push(`<meta name="robots" content="${metadata.noIndex ? 'noindex, nofollow' : 'index, follow'}" />`);

    // Open Graph
    tags.push(`<meta property="og:site_name" content="${escapeHtml(metadata.siteName)}" />`);
    tags.push(`<meta property="og:title" content="${escapeHtml(fullTitle)}" />`);
    tags.push(`<meta property="og:description" content="${escapeHtml(metadata.description)}" />`);
    tags.push(`<meta property="og:type" content="${escapeHtml(metadata.type || 'website')}" />`);
    if (metadata.canonicalUrl) {
      tags.push(`<meta property="og:url" content="${escapeHtml(metadata.canonicalUrl)}" />`);
    }
    if (metadata.ogImage) {
      tags.push(`<meta property="og:image" content="${escapeHtml(metadata.ogImage)}" />`);
      tags.push(`<meta property="og:image:alt" content="${escapeHtml(metadata.ogImageAlt || rawTitle)}" />`);
    }
    if (metadata.type === 'article' && metadata.publishedAt && !Number.isNaN(new Date(metadata.publishedAt).getTime())) {
      tags.push(`<meta property="article:published_time" content="${escapeHtml(new Date(metadata.publishedAt).toISOString())}" />`);
    }

    // Twitter Card
    tags.push(`<meta name="twitter:card" content="${metadata.ogImage ? 'summary_large_image' : 'summary'}" />`);
    tags.push(`<meta name="twitter:title" content="${escapeHtml(fullTitle)}" />`);
    tags.push(`<meta name="twitter:description" content="${escapeHtml(metadata.description)}" />`);
    if (metadata.ogImage) {
      tags.push(`<meta name="twitter:image" content="${escapeHtml(metadata.ogImage)}" />`);
      tags.push(`<meta name="twitter:image:alt" content="${escapeHtml(metadata.ogImageAlt || rawTitle)}" />`);
    }
    if (metadata.twitterHandle) {
      tags.push(`<meta name="twitter:site" content="${escapeHtml(metadata.twitterHandle)}" />`);
    }

    // Product rich tags for WhatsApp / FB Product Catalog / Google
    if (!metadata.noIndex && metadata.type === 'product' && metadata.productData) {
      if (metadata.productData.price != null) {
        tags.push(`<meta property="product:price:amount" content="${escapeHtml(metadata.productData.price)}" />`);
      }
      if (metadata.productData.price != null && metadata.productData.currency) {
        tags.push(`<meta property="product:price:currency" content="${escapeHtml(metadata.productData.currency)}" />`);
      }
      if (metadata.productData.price != null && metadata.productData.availability) {
        tags.push(`<meta property="product:availability" content="${escapeHtml(metadata.productData.availability)}" />`);
      }
    }

    const schemaGraph = this.buildSchemaGraph(metadata);
    if (schemaGraph) tags.push(`<script type="application/ld+json">${JSON.stringify(schemaGraph).replace(/</g, '\\u003c')}</script>`);

    return { title: fullTitle, tags: tags.join('\n    ') };
  }

  injectMetadataIntoHtml(metadata, template = null, { managed = false } = {}) {
    const rawTitle = metadata.title || metadata.siteName || 'Store';
    const { title: fullTitle, tags } = this.buildHead(metadata);
    const injectedMeta = '\n    ' + (managed ? tags.replace(/<(meta|link|script) /g, '<$1 data-rh="true" ') : tags) + '\n  ';
    let html = template || this.getHtmlTemplate();

    // Replace or insert <title>
    if (/<title>[\s\S]*?<\/title>/i.test(html)) {
      html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeHtml(fullTitle)}</title>`);
    } else {
      html = html.replace(/<\/head>/i, () => `  <title>${escapeHtml(fullTitle)}</title>\n</head>`);
    }

    // Strip default placeholder meta description if present
    html = html.replace(/<meta\s+name=["']description["'][^>]*>/gi, '');

    // Insert all meta tags before </head>
    html = html.replace(/<\/head>/i, () => `${injectedMeta}</head>`);

    // Add semantic noscript preview inside #root for crawlers that don't execute JS
    const imageTitle = metadata.ogImageTitle ? ` title="${escapeHtml(metadata.ogImageTitle)}"` : '';
    const noscriptContent = `<noscript><div style="padding:20px;font-family:sans-serif;"><h1>${escapeHtml(fullTitle)}</h1><p>${escapeHtml(metadata.description)}</p>${metadata.ogImage ? `<p><img src="${escapeHtml(metadata.ogImage)}" alt="${escapeHtml(metadata.ogImageAlt || rawTitle)}"${imageTitle} style="max-width:320px;" /></p>` : ''}${!metadata.noIndex && metadata.productData?.price != null ? `<p>Price: ${escapeHtml(metadata.productData.currency)} ${escapeHtml(metadata.productData.price)} &middot; Status: ${escapeHtml(metadata.productData.availability)}</p>` : ''}</div></noscript>`;

    if (html.includes('<div id="root"></div>')) {
      html = html.replace('<div id="root"></div>', () => `<div id="root">${noscriptContent}</div>`);
    } else {
      const rootPos = html.indexOf('id="root"');
      if (rootPos !== -1) {
        const openEnd = html.indexOf('>', rootPos);
        if (openEnd !== -1) {
          const closePos = html.indexOf('</div>', openEnd);
          if (closePos !== -1) {
            html = html.slice(0, openEnd + 1) + noscriptContent + html.slice(closePos);
          }
        }
      }
    }

    return html;
  }

  async renderHtmlForPath(urlPath = '/') {
    let cleanPath = '/';
    try {
      const parsed = new URL(String(urlPath || '/'), 'http://localhost');
      cleanPath = normalizeSeoPath(parsed.pathname + parsed.search);
    } catch {
      cleanPath = '/';
    }
    const metadata = await this.getMetadataByPath(cleanPath);
    if (!metadata.noIndex && !(await featureGate.getResolvedFeature('seo'))) return this.getHtmlTemplate();
    return this.injectMetadataIntoHtml(metadata, null, { managed: true });
  }
}

module.exports = new SeoService();
