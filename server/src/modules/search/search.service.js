'use strict';

/**
 * Search Service — business logic for global search.
 *
 * WHY a service layer:
 * - Owns pagination logic and response shaping.
 * - Applies product pricing serialization (sale prices, labels).
 * - Runs product, brand, and category searches in parallel for
 *   a single-response multi-entity search (Amazon-style).
 * - Caches search responses to reduce database load on repeated queries.
 */

const { getPagination, getPagingData } = require('../../utils/pagination');
const { serializeProductPricing } = require('../product/product.pricing');
const { getSaleLabels } = require('../settings/saleLabel.service');
const SettingsService = require('../settings/settings.service');
const SearchRepository = require('./search.repository');
const { events, PRODUCT_EVENTS, MEDIA_EVENTS } = require('../../utils/events');
const { normalizeSearchQuery } = require('./search.utils');
const { stripBrandFields } = require('../../utils/brandVisibility');
const { getPopulatedCategoryIds } = require('../category/category.visibility');
const { attachImageText, attachProductImageText } = require('../media/storefrontImages');

// ── Search response cache ────────────────────────────────────────────────
// Follows the same 60s TTL pattern used by saleLabelCache and featureCache.
// Avoids hitting PostgreSQL for identical searches within the TTL window —
// common when users paginate, re-submit, or type variations that debounce
// to the same query.
const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 200;
const _cache = new Map();

const buildCacheKey = (query, page, limit, brandsVisible = true, hideEmpty = false, category = '') =>
  JSON.stringify([normalizeSearchQuery(query).toLowerCase(), page, limit, brandsVisible, hideEmpty, category]);

/**
 * Redacts brand identity from search payloads when the brands feature is OFF.
 * Cached payloads are stored without brand data, and the cache key includes the
 * brands flag so toggling the feature never serves stale brand details.
 */
const redactBrands = (payload, brandsVisible) => {
  if (brandsVisible || !payload) return payload;
  return {
    ...payload,
    products: Array.isArray(payload.products?.data)
      ? { ...payload.products, data: payload.products.data.map(stripBrandFields) }
      : payload.products,
    brands: [],
  };
};

const cacheGet = (key) => {
  const entry = _cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > CACHE_TTL_MS) {
    _cache.delete(key);
    return null;
  }
  // LRU-ish: re-insert to move to end of iteration order
  _cache.delete(key);
  _cache.set(key, entry);
  return entry.data;
};

const cacheSet = (key, data) => {
  if (_cache.size >= MAX_CACHE_ENTRIES) {
    // Evict oldest entry (Map preserves insertion / re-insertion order)
    const oldest = _cache.keys().next().value;
    _cache.delete(oldest);
  }
  _cache.set(key, { data, cachedAt: Date.now() });
};

// ── Cache invalidation ────────────────────────────────────────────────────
// Clear the entire cache when any product is mutated. We could be more
// surgical (clear only keys that match affected product names), but the
// cache is small and 60s TTL means full-clear is cheap and safe.

const invalidateCache = () => {
  _cache.clear();
};

// Searches contain the current text for product, brand and category images.
// Brands and categories don't emit events yet, but their TTL handles them.
events.on(MEDIA_EVENTS.UPDATED, invalidateCache);
events.on(PRODUCT_EVENTS.CREATED, invalidateCache);
events.on(PRODUCT_EVENTS.UPDATED, invalidateCache);
events.on(PRODUCT_EVENTS.DELETED, invalidateCache);
events.on(PRODUCT_EVENTS.BULK_UPDATED, invalidateCache);
events.on(PRODUCT_EVENTS.BULK_DELETED, invalidateCache);
// ──────────────────────────────────────────────────────────────────────────

/**
 * Global search across products, brands, and categories.
 *
 * Responses are cached for 60s. Cache is automatically invalidated
 * when products change or Media Library text is edited.
 *
 * @param {string} query - Search query text
 * @param {number} page - Page number (1-indexed)
 * @param {number} limit - Items per page
 * @returns {object} { products, brands, categories, suggestion?, fromCache }
 */
const search = async (query, page = 1, limit = 20, { hideEmpty = false, category } = {}) => {
  const normalizedQuery = normalizeSearchQuery(query);
  const { features } = await SettingsService.getFeatures();
  const brandsVisible = features.brands !== false;
  const cacheKey = buildCacheKey(normalizedQuery, page, limit, brandsVisible, hideEmpty, category);

  // Serve from cache if available (hot path)
  const cached = cacheGet(cacheKey);
  if (cached) {
    return { ...redactBrands(cached, brandsVisible), fromCache: true };
  }

  const { limit: queryLimit, offset } = getPagination(page, limit);
  const categoryOptions = hideEmpty && !category ? { populatedCategoryIds: await getPopulatedCategoryIds() } : {};

  // Run product, brand, and category searches in parallel
  const [productResults, brands, categories, labelPresets] =
    await Promise.all([
      SearchRepository.searchProducts(normalizedQuery, queryLimit, offset, { includeBrands: brandsVisible, category }),
      brandsVisible && !category ? SearchRepository.searchBrands(normalizedQuery, 5) : [],
      category ? [] : SearchRepository.searchCategories(normalizedQuery, 5, categoryOptions),
      getSaleLabels().catch(() => []),
    ]);

  // Apply pricing serialization so sale prices and labels are consistent
  const serialized = productResults.rows.map((product) =>
    serializeProductPricing(product, { adminView: false, features }, labelPresets)
  );

  await attachImageText([...brands, ...categories]);
  await attachProductImageText(serialized);
  const productsPaged = getPagingData(serialized, productResults.count, page, queryLimit);

  // If everything came back empty, suggest a spelling correction
  const isEmpty =
    productResults.count === 0 && brands.length === 0 && categories.length === 0;

  const suggestion = isEmpty && !category
    ? await SearchRepository.suggestCorrection(normalizedQuery, { includeBrands: brandsVisible, ...categoryOptions })
    : null;

  const result = redactBrands({
    products: productsPaged,
    brands,
    categories,
    ...(suggestion && { suggestion }),
    fromCache: false,
  }, brandsVisible);

  // Cache the response (but not zero-result typo queries — they're unique)
  if (!isEmpty || suggestion) {
    cacheSet(cacheKey, result);
  }

  return result;
};

module.exports = { search, invalidateSearchCache: invalidateCache };
