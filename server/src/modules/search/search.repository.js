'use strict';

/**
 * Search Repository — raw database queries for product search.
 *
 * WHY a separate repository layer:
 * - Isolates raw SQL / Sequelize query logic from business logic (service).
 * - Makes it easy to swap the search backend later (e.g. Elasticsearch)
 *   without touching the service or controller layers.
 * - Keeps the service layer testable with simple mocks.
 *
 * SECURITY:
 * - All user input goes through Sequelize bind parameters ($queryText).
 * - plainto_tsquery() is inherently safe — it treats the entire input as
 *   plain text, not as tsquery syntax. No metacharacters are interpreted.
 * - This is fundamentally different from to_tsquery() which DOES interpret
 *   operators like | & ! and could be abused.
 */

const {
  Product,
  ProductImage,
  Media,
  Brand,
  Category,
  Tag,
  Sequelize,
} = require('../index');
const logger = require('../../utils/logger');
const { buildSearchPattern, buildVariantSkuMatchSql } = require('./search.utils');
const { buildCategorySearchSql } = require('./search.category');
const { getCategoryAndDescendantIds } = require('../category/category.service');

const { Op } = Sequelize;

const PRODUCT_IMAGE_INCLUDE = {
  model: ProductImage,
  as: 'images',
  separate: true,
  attributes: ['id', 'url', 'alt', 'isPrimary', 'sortOrder', 'mediaId'],
  include: [{ model: Media, as: 'media', attributes: ['url', 'alt', 'title'], required: false }],
};

const BRAND_INCLUDE = {
  model: Brand,
  as: 'brand',
  attributes: ['id', 'name', 'slug'],
};

const CATEGORY_INCLUDE = {
  model: Category,
  as: 'categories',
  attributes: ['id', 'name', 'slug'],
  through: { attributes: [] },
};

const TAG_INCLUDE = {
  model: Tag,
  as: 'tags',
  attributes: ['id', 'name', 'slug'],
  through: { attributes: [] },
};

const buildIncludes = (includeBrands) => [
  PRODUCT_IMAGE_INCLUDE,
  ...(includeBrands ? [BRAND_INCLUDE] : []),
  CATEGORY_INCLUDE,
  TAG_INCLUDE,
];

const PUBLISHED_WHERE = {
  status: 'published',
  isEnabled: true,
  deletedAt: null,
};

// Threshold below which we activate the trigram similarity fallback.
// 3 or fewer FTS results suggests the user may have a typo or the product
// name uses a non-standard spelling that stemming can't match.
const TRIGRAM_FALLBACK_THRESHOLD = 3;

// Minimum similarity score for a trigram match to be considered relevant.
const TRIGRAM_MIN_SIMILARITY = 0.2;

// Category, brand, and tag data are stored outside products.search_vector.
// Match them directly so the full search and catalog filter use the same terms.
const categoryMatchSql = () => buildCategorySearchSql('$queryText', { exact: true });
const categoryPartialMatchSql = () => buildCategorySearchSql('$queryPattern');

const exactBrandMatchSql = () => `EXISTS (
  SELECT 1
  FROM "brands" AS "search_brands"
  WHERE "search_brands"."id" = "Product"."brand_id"
    AND (
      LOWER("search_brands"."name") = LOWER($queryText)
      OR LOWER("search_brands"."slug") = LOWER($queryText)
    )
)`;

const brandMatchSql = () => `EXISTS (
  SELECT 1
  FROM "brands" AS "search_brands"
  WHERE "search_brands"."id" = "Product"."brand_id"
    AND (
      LOWER("search_brands"."name") LIKE LOWER($queryPattern)
      OR LOWER("search_brands"."slug") LIKE LOWER($queryPattern)
      OR "search_brands"."meta_keywords" ILIKE $queryPattern
    )
)`;

const tagMatchSql = () => `EXISTS (
  SELECT 1
  FROM "product_tags" AS "search_product_tags"
  INNER JOIN "tags" AS "search_tags"
    ON "search_tags"."id" = "search_product_tags"."tag_id"
  WHERE "search_product_tags"."product_id" = "Product"."id"
    AND (
      LOWER("search_tags"."name") LIKE LOWER($queryPattern)
      OR LOWER("search_tags"."slug") LIKE LOWER($queryPattern)
    )
)`;

const productPartialMatchSql = () => `(
  LOWER(COALESCE("Product"."name", '')) LIKE LOWER($queryPattern)
  OR LOWER(COALESCE("Product"."sku", '')) LIKE LOWER($queryPattern)
  OR ${buildVariantSkuMatchSql('$queryPattern')}
  OR LOWER(COALESCE("Product"."short_description", '')) LIKE LOWER($queryPattern)
  OR LOWER(COALESCE("Product"."description", '')) LIKE LOWER($queryPattern)
  OR "Product"."meta_keywords" ILIKE $queryPattern
)`;

const buildRelevanceSql = (baseRelevanceSql, { includeBrands = true } = {}) => `(
  CASE WHEN ${categoryMatchSql()} THEN 100000 ELSE 0 END
  ${includeBrands ? `+ CASE WHEN ${exactBrandMatchSql()} THEN 90000 ELSE 0 END` : ''}
  + CASE WHEN LOWER("Product"."name") = LOWER($queryText) THEN 10000 ELSE 0 END
  + CASE WHEN LOWER(COALESCE("Product"."sku", '')) = LOWER($queryText) THEN 9000 ELSE 0 END
  + CASE WHEN ${categoryPartialMatchSql()} THEN 500 ELSE 0 END
  ${includeBrands ? `+ CASE WHEN ${brandMatchSql()} THEN 400 ELSE 0 END` : ''}
  + CASE WHEN ${tagMatchSql()} THEN 200 ELSE 0 END
  + CASE WHEN LOWER("Product"."name") LIKE LOWER($queryText) || '%' THEN 1000 ELSE 0 END
  + CASE WHEN LOWER("Product"."name") LIKE LOWER($queryPattern) THEN 100 ELSE 0 END
  + (${baseRelevanceSql})
)`;

const ftsWhere = (queryText, { includeBrands = true } = {}) => ({
  ...PUBLISHED_WHERE,
  [Op.and]: [
    Sequelize.literal(`(
      "Product"."search_vector" @@ plainto_tsquery('simple', $queryText)
      OR ${productPartialMatchSql()}
      OR ${categoryPartialMatchSql()}
      ${includeBrands ? `OR ${brandMatchSql()}` : ''}
      OR ${tagMatchSql()}
    )`),
  ],
});

const ftsRelevance = (queryText, options = {}) => [
  Sequelize.literal(buildRelevanceSql(
    `ts_rank("Product"."search_vector", plainto_tsquery('simple', $queryText))`,
    options
  )),
  'relevance',
];

const trigramWhere = (queryText, { includeBrands = true } = {}) => ({
  ...PUBLISHED_WHERE,
  [Op.or]: [
    Sequelize.literal(productPartialMatchSql()),
    Sequelize.literal(categoryPartialMatchSql()),
    ...(includeBrands ? [Sequelize.literal(brandMatchSql())] : []),
    Sequelize.literal(tagMatchSql()),
    Sequelize.literal(`similarity("Product"."name", $queryText) > ${TRIGRAM_MIN_SIMILARITY}`),
    Sequelize.literal(`similarity("Product"."sku", $queryText) > 0.3`),
  ],
});

const trigramRelevance = (queryText, options = {}) => [
  Sequelize.literal(buildRelevanceSql(
    `GREATEST(similarity("Product"."name", $queryText), similarity("Product"."sku", $queryText))`,
    options
  )),
  'relevance',
];

const baseQueryOptions = (queryText, limit, offset, relevanceAttr, whereClause, { includeBrands = true, categoryIds } = {}) => ({
  where: categoryIds ? {
    [Op.and]: [whereClause, Sequelize.literal(`EXISTS (
      SELECT 1 FROM "product_categories"
      WHERE "product_id" = "Product"."id" AND "category_id" = ANY(CAST($categoryIds AS uuid[]))
    )`)],
  } : whereClause,
  attributes: ['id', relevanceAttr],
  bind: { queryText, queryPattern: buildSearchPattern(queryText), ...(categoryIds && { categoryIds }) },
  order: [
    [Sequelize.literal('"relevance"'), 'DESC'],
    ['createdAt', 'DESC'],
    ['id', 'ASC'],
  ],
  limit,
  offset,
  raw: true,
});

// Rank and page unique products before loading display associations.
const hydrateResults = async ({ rows, count }, includeBrands) => {
  if (!rows.length) return { rows, count };
  const products = await Product.unscoped().findAll({
    where: { ...PUBLISHED_WHERE, id: { [Op.in]: rows.map(row => row.id) } },
    attributes: { exclude: ['search_vector'] },
    include: buildIncludes(includeBrands),
  });
  const byId = new Map(products.map(product => [product.id, product]));
  const hydrated = [];
  for (const { id, relevance } of rows) {
    const product = byId.get(id);
    if (!product) continue;
    product.setDataValue('relevance', relevance);
    hydrated.push(product);
  }
  return { rows: hydrated, count };
};

/**
 * Search products using PostgreSQL Full-Text Search with trigram fallback.
 *
 * Strategy:
 * 1. Primary: ts_rank via GIN index on search_vector — sub-millisecond.
 * 2. Fallback: If FTS returns ≤ TRIGRAM_FALLBACK_THRESHOLD results, run a
 *    trigram similarity query and merge unique results. This catches typos
 *    ("smasung"), partial SKU entries, and words outside the search_vector.
 *
 * @param {string} queryText - The user's search query (already validated/trimmed)
 * @param {number} limit - Max results per page
 * @param {number} offset - Pagination offset
 * @returns {{ rows: Product[], count: number }}
 */
const searchProducts = async (queryText, limit, offset, { includeBrands = true, category } = {}) => {
  let categoryIds;
  if (category) {
    const selected = await Category.findOne({ where: { slug: category }, attributes: ['id'] });
    if (!selected) return { rows: [], count: 0 };
    categoryIds = await getCategoryAndDescendantIds(selected.id);
  }
  // A code-shaped query can identify a single product or an active variant.
  // Prefer that result to fuzzy neighbors that share a long SKU prefix.
  if (/^[a-z\d._/-]+$/i.test(queryText) && /[\d._/-]/.test(queryText)) {
    const exactSku = Sequelize.literal(`(
      LOWER("Product"."sku") = LOWER($queryText)
      OR ${buildVariantSkuMatchSql('$queryText', { exact: true })}
    )`);
    const exact = await Product.unscoped().findAndCountAll(baseQueryOptions(
      queryText, limit, offset, [Sequelize.literal('1'), 'relevance'],
      { ...PUBLISHED_WHERE, [Op.and]: [exactSku] }, { includeBrands, categoryIds },
    ));
    if (exact.count > 0) return hydrateResults(exact, includeBrands);
  }
  const ftsResults = await Product.unscoped().findAndCountAll(
    baseQueryOptions(
      queryText,
      limit,
      offset,
      ftsRelevance(queryText, { includeBrands }),
      ftsWhere(queryText, { includeBrands }),
      { includeBrands, categoryIds }
    )
  );

  // Fast path: FTS returned enough results — no fallback needed
  if (ftsResults.count > TRIGRAM_FALLBACK_THRESHOLD) {
    return hydrateResults(ftsResults, includeBrands);
  }

  // Trigram fallback: FTS returned few results — try fuzzy matching
  try {
    const trigramResults = await Product.unscoped().findAndCountAll(
      baseQueryOptions(
        queryText,
        limit,
        offset,
        trigramRelevance(queryText, { includeBrands }),
        trigramWhere(queryText, { includeBrands }),
        { includeBrands, categoryIds }
      )
    );

    if (trigramResults.rows.length === 0) {
      return hydrateResults(ftsResults, includeBrands);
    }

    // Merge results, preferring FTS results, deduplicating by ID
    const ftsIds = new Set(ftsResults.rows.map((r) => r.id));
    const merged = [
      ...ftsResults.rows,
      ...trigramResults.rows.filter((r) => !ftsIds.has(r.id)),
    ];

    // Count: use the larger of the two totals. We can't precisely deduplicate
    // total counts without an extra query, but since FTS had ≤ threshold results,
    // the trigram count is the better estimate. Using max avoids undercounting.
    // Note: ftsResults.rows.length is page-level (≤ limit) and must NOT be
    // subtracted from total counts — that mixes page and aggregate scopes.
    return hydrateResults({
      rows: merged.slice(0, limit),
      count: Math.max(ftsResults.count, trigramResults.count),
    }, includeBrands);
  } catch (err) {
    logger.error('Trigram fallback search failed (pg_trgm may be missing):', err);
    return hydrateResults(ftsResults, includeBrands);
  }
};

/**
 * Search brands by name using trigram similarity.
 *
 * @param {string} queryText
 * @param {number} limit
 * @returns {Brand[]}
 */
const searchBrands = async (queryText, limit = 5) => {
  try {
    return await Brand.findAll({
      where: {
        isActive: true,
        [Op.and]: [
          Sequelize.literal(`(
            LOWER(name) LIKE LOWER($queryPattern)
            OR LOWER(slug) LIKE LOWER($queryPattern)
            OR meta_keywords ILIKE $queryPattern
            OR name % $queryText
            OR slug % $queryText
          )`),
        ],
      },
      attributes: ['id', 'name', 'slug', 'image'],
      order: [[Sequelize.literal(`
        CASE WHEN LOWER(name) = LOWER($queryText) OR LOWER(slug) = LOWER($queryText)
          THEN 1 ELSE 0 END
      `), 'DESC'], [Sequelize.literal(`similarity(name, $queryText)`), 'DESC']],
      limit,
      bind: { queryText, queryPattern: buildSearchPattern(queryText) },
    });
  } catch (err) {
    logger.error('Brand search failed:', err);
    return [];
  }
};

/**
 * Search categories by name using trigram similarity.
 *
 * @param {string} queryText
 * @param {number} limit
 * @returns {Category[]}
 */
const searchCategories = async (queryText, limit = 5, { populatedCategoryIds } = {}) => {
  try {
    const nameMatch = Sequelize.literal(`(
      LOWER(name) LIKE LOWER($queryPattern)
      OR LOWER(slug) LIKE LOWER($queryPattern)
      OR meta_keywords ILIKE $queryPattern
      OR name % $queryText
      OR slug % $queryText
    )`);
    return await Category.findAll({
      where: populatedCategoryIds
        ? { [Op.and]: [nameMatch, { id: { [Op.in]: [...populatedCategoryIds] } }] }
        : nameMatch,
      attributes: ['id', 'name', 'slug', 'image'],
      order: [
        [Sequelize.literal(`
          CASE WHEN LOWER(name) = LOWER($queryText) OR LOWER(slug) = LOWER($queryText)
            THEN 1 ELSE 0 END
        `), 'DESC'],
        [Sequelize.literal(`similarity(name, $queryText)`), 'DESC'],
      ],
      limit,
      bind: { queryText, queryPattern: buildSearchPattern(queryText) },
    });
  } catch (err) {
    logger.error('Category search failed:', err);
    return [];
  }
};

/**
 * Suggest a spelling correction for zero-result queries.
 *
 * Uses trigram similarity to find the closest matching product, brand,
 * or category name. Returns the best match if similarity exceeds a
 * minimum threshold — otherwise null.
 *
 * @param {string} queryText
 * @returns {string|null} suggested correction, or null
 */
const suggestCorrection = async (queryText, { includeBrands = true, populatedCategoryIds } = {}) => {
  const MIN_CORRECTION_SIMILARITY = 0.2; // Catch common typos even on short words
  const normalizedQuery = queryText.toLowerCase();

  try {
    // Search across all three tables in one query per table, pick best match
    // Use word_similarity for better matching against longer names
    const [productMatch] = await Product.unscoped().findAll({
      where: {
        status: 'published',
        isEnabled: true,
        deletedAt: null,
      },
      attributes: [
        'name',
        [Sequelize.literal(`word_similarity(LOWER(name), $normalizedQuery)`), 'score'],
      ],
      order: [[Sequelize.literal('score'), 'DESC']],
      limit: 1,
      bind: { normalizedQuery },
      raw: true,
    });

    const brandMatch = includeBrands
      ? (await Brand.findAll({
          where: { isActive: true },
          attributes: [
            'name',
            [Sequelize.literal(`word_similarity(LOWER(name), $normalizedQuery)`), 'score'],
          ],
          order: [[Sequelize.literal('score'), 'DESC']],
          limit: 1,
          bind: { normalizedQuery },
          raw: true,
        }))[0]
      : null;

    const [categoryMatch] = await Category.findAll({
      ...(populatedCategoryIds && { where: { id: { [Op.in]: [...populatedCategoryIds] } } }),
      // Note: Category currently lacks visibility filters (isActive/status) in the schema.
      attributes: [
        'name',
        [Sequelize.literal(`word_similarity(LOWER(name), $normalizedQuery)`), 'score'],
      ],
      order: [[Sequelize.literal('score'), 'DESC']],
      limit: 1,
      bind: { normalizedQuery },
      raw: true,
    });

    const best = [productMatch, brandMatch, categoryMatch]
      .filter(Boolean)
      .sort((a, b) => parseFloat(b.score) - parseFloat(a.score))[0];

    if (best && parseFloat(best.score) >= MIN_CORRECTION_SIMILARITY) {
      return best.name;
    }

    return null;
  } catch (err) {
    logger.error('Correction suggestion failed:', err);
    return null;
  }
};

module.exports = {
  searchProducts,
  searchBrands,
  searchCategories,
  suggestCorrection,
  categoryMatchSql,
  buildRelevanceSql,
};
