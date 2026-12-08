'use strict';

const MIN_SEARCH_QUERY_LENGTH = 2;
const MAX_SEARCH_QUERY_LENGTH = 100;

const normalizeSearchQuery = (query) => {
  if (typeof query !== 'string') return '';

  return query
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/gu, ' ')
    .trim();
};

const buildSearchPattern = (query) => `%${query.replace(/[\\%_]/g, '\\$&')}%`;

// The expression is a named bind or a value escaped by Sequelize.
const buildVariantSkuMatchSql = (expression, { exact = false } = {}) => `EXISTS (
  SELECT 1 FROM "product_variants" AS "search_variants"
  WHERE "search_variants"."product_id" = "Product"."id"
    AND "search_variants"."is_active" = TRUE
    AND "search_variants"."deleted_at" IS NULL
    AND LOWER("search_variants"."sku") ${exact ? '=' : 'LIKE'} LOWER(${expression})
)`;

module.exports = {
  MIN_SEARCH_QUERY_LENGTH,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchQuery,
  buildSearchPattern,
  buildVariantSkuMatchSql,
};
