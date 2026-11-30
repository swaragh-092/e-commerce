import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const service = require('../../src/modules/product/product.service');
const controller = require('../../src/modules/product/product.controller');
const { productListQuerySchema } = require('../../src/modules/product/product.validation');
const { Product } = require('../../src/modules');
const SettingsService = require('../../src/modules/settings/settings.service');

afterEach(() => vi.restoreAllMocks());

describe('featured product listing', () => {
  it('validates and forwards the featured filter to the product service', async () => {
    const { value, error } = productListQuerySchema.validate({ featured: 'true', status: 'published' });
    expect(error).toBeUndefined();
    const getProducts = vi.spyOn(service, 'getProducts').mockResolvedValue({
      data: [], totalItems: 0, currentPage: 1, totalPages: 0,
    });
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    const next = vi.fn();
    await controller.list({ query: value }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(getProducts).toHaveBeenCalledWith(expect.objectContaining({ featured: true, status: 'published' }), 1, 20, false);
  });

  it('rejects invalid featured filters', () => {
    expect(productListQuerySchema.validate({ featured: 'arbitrary' }).error).toBeDefined();
  });
});

describe('paginated arrivals listing', () => {
  it.each([false, true])('projects the arrival timestamp for both query levels (discoveryRow=%s)', async (discoveryRow) => {
    vi.spyOn(SettingsService, 'getFeatures').mockResolvedValue({ features: {} });
    vi.spyOn(SettingsService, 'getByGroup').mockResolvedValue({});
    const find = vi.spyOn(Product, 'findAndCountAll').mockResolvedValue({ rows: [], count: 0 });
    vi.spyOn(Product, 'findOne').mockResolvedValue(null);
    await service.getProducts({ sort: 'arrivals', discoveryRow, status: 'published' }, 1, 4);
    const options = find.mock.calls[0][0];
    expect(options.attributes.include).toEqual([[expect.objectContaining({ val: expect.stringContaining('first_published_at') }), 'discoveryArrival']]);
    expect(options.order[0]).toEqual([expect.objectContaining({ col: 'discoveryArrival' }), 'DESC']);
  });
});
