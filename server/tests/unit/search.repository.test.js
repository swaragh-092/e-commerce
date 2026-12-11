import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const SearchRepository = require('../../src/modules/search/search.repository');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('search relevance', () => {
  it('returns an exact variant SKU match without adding fuzzy neighbors', async () => {
    const product = { id: 'tomato', sku: 'SEED-TOMATO', setDataValue: vi.fn() };
    vi.spyOn(db.Product, 'findAll').mockResolvedValue([product]);
    const findProducts = vi.spyOn(db.Product, 'findAndCountAll').mockResolvedValue({ rows: [product], count: 1 });

    expect(await SearchRepository.searchProducts('SEED-TOMATO-50', 10, 0)).toEqual({ rows: [product], count: 1 });
    expect(findProducts).toHaveBeenCalledTimes(1);
    const [query] = findProducts.mock.calls[0];
    expect(query.bind.queryText).toBe('SEED-TOMATO-50');
    expect(query.where[db.Sequelize.Op.and][0].val).toContain('LOWER("search_variants"."sku") = LOWER($queryText)');
    expect(query.where[db.Sequelize.Op.and][0].val).toContain('"search_variants"."is_active" = TRUE');
  });

  it('paginates ranked IDs without joins and preserves rank order after hydration', async () => {
    const first = { id: 'first', setDataValue: vi.fn() };
    const second = { id: 'second', setDataValue: vi.fn() };
    const rank = vi.spyOn(db.Product, 'findAndCountAll').mockResolvedValue({
      rows: [{ id: first.id, relevance: 30 }, { id: second.id, relevance: 20 }],
      count: 8,
    });
    const hydrate = vi.spyOn(db.Product, 'findAll').mockResolvedValue([second, first]);

    expect(await SearchRepository.searchProducts('seeds', 2, 2)).toEqual({ rows: [first, second], count: 8 });
    expect(rank.mock.calls[0][0]).toMatchObject({ limit: 2, offset: 2, raw: true });
    expect(rank.mock.calls[0][0].include).toBeUndefined();
    expect(hydrate.mock.calls[0][0].where.id[db.Sequelize.Op.in]).toEqual([first.id, second.id]);
    expect(first.setDataValue).toHaveBeenCalledWith('relevance', 30);
    expect(second.setDataValue).toHaveBeenCalledWith('relevance', 20);
  });

  it('hydrates only the final page after merging full-text and fuzzy results', async () => {
    const exact = { id: 'exact', setDataValue: vi.fn() };
    const fuzzy = { id: 'fuzzy', setDataValue: vi.fn() };
    vi.spyOn(db.Product, 'findAndCountAll')
      .mockResolvedValueOnce({ rows: [{ id: exact.id, relevance: 10 }], count: 1 })
      .mockResolvedValueOnce({
        rows: [{ id: exact.id, relevance: 8 }, { id: fuzzy.id, relevance: 5 }],
        count: 2,
      });
    const hydrate = vi.spyOn(db.Product, 'findAll').mockResolvedValue([fuzzy, exact]);

    expect(await SearchRepository.searchProducts('seed', 2, 0)).toEqual({ rows: [exact, fuzzy], count: 2 });
    expect(hydrate).toHaveBeenCalledTimes(1);
    expect(exact.setDataValue).toHaveBeenCalledWith('relevance', 10);
    expect(fuzzy.setDataValue).toHaveBeenCalledWith('relevance', 5);
  });

  it('applies the category and descendant restriction to full-text and fuzzy search', async () => {
    vi.spyOn(db.Category, 'findOne').mockResolvedValue({ id: 'parent' });
    vi.spyOn(db.Category, 'findAll').mockResolvedValue([{ id: 'child', parentId: 'parent' }]);
    const findProducts = vi.spyOn(db.Product, 'findAndCountAll').mockResolvedValue({ rows: [], count: 0 });
    await SearchRepository.searchProducts('apple', 10, 0, { category: 'fruit' });
    expect(db.Category.findOne).toHaveBeenCalledWith({ where: { slug: 'fruit' }, attributes: ['id'] });
    expect(findProducts).toHaveBeenCalledTimes(2);
    for (const [query] of findProducts.mock.calls) {
      expect(query.bind.categoryIds).toEqual(['parent', 'child']);
      expect(query.where[db.Sequelize.Op.and][1].val).toContain('ANY(CAST($categoryIds AS uuid[]))');
    }
  });

  it('matches exact categories and includes partial category matching in relevance', () => {
    const exactSql = SearchRepository.categoryMatchSql();
    const relevanceSql = SearchRepository.buildRelevanceSql('similarity("Product"."name", $queryText)');

    expect(exactSql).toContain('"product_categories"');
    expect(exactSql).toContain('LOWER("search_categories"."name") = LOWER($queryText)');
    expect(exactSql).toContain('LOWER("search_categories"."slug") = LOWER($queryText)');
    expect(relevanceSql).toContain('LOWER("search_categories"."name") LIKE LOWER($queryPattern)');
    expect(relevanceSql).toContain('LOWER("search_categories"."slug") LIKE LOWER($queryPattern)');
  });

  it('ranks exact category, exact brand, and exact product matches ahead of fuzzy relevance', () => {
    const sql = SearchRepository.buildRelevanceSql('similarity("Product"."name", $queryText)');

    expect(sql.indexOf('THEN 100000 ELSE')).toBeLessThan(sql.indexOf('THEN 90000 ELSE'));
    expect(sql.indexOf('THEN 90000 ELSE')).toBeLessThan(sql.indexOf('THEN 10000 ELSE'));
    expect(sql).toContain('THEN 9000 ELSE');
    expect(sql).toContain('THEN 1000 ELSE');
  });

  it('matches saved catalog keywords using the escaped query pattern', async () => {
    const findProducts = vi.spyOn(db.Product, 'findAndCountAll').mockResolvedValue({ rows: [], count: 4 });
    await SearchRepository.searchProducts('earth_100%', 10, 0);
    const [query] = findProducts.mock.calls[0];
    expect(query.bind.queryPattern).toBe('%earth\\_100\\%%');
    const sql = query.where[db.Sequelize.Op.and][0].val;
    for (const alias of ['Product', 'search_categories', 'search_brands']) {
      expect(sql).toContain(`"${alias}"."meta_keywords" ILIKE $queryPattern`);
    }
  });
});

describe('brand visibility', () => {
  it('omits brand SQL when brands are hidden', () => {
    const sql = SearchRepository.buildRelevanceSql('0', { includeBrands: false });

    expect(sql).not.toContain('"brands"');
    expect(sql).not.toContain('90000');
    expect(sql).not.toContain('400');
    expect(SearchRepository.buildRelevanceSql('0')).toContain('"brands"');
  });

  it('omits the brand include and brand matching from product queries', async () => {
    vi.spyOn(db.Product, 'findAndCountAll').mockResolvedValue({
      rows: [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '4' }],
      count: 4,
    });

    const hydrate = vi.spyOn(db.Product, 'findAll').mockResolvedValue([]);
    await SearchRepository.searchProducts('acme', 10, 0, { includeBrands: false });

    const options = db.Product.findAndCountAll.mock.calls[0][0];
    expect(hydrate.mock.calls[0][0].include.map((entry) => entry.as)).not.toContain('brand');
    expect(options.where[db.Sequelize.Op.and][0].val).not.toContain('"brands"');
  });
});
