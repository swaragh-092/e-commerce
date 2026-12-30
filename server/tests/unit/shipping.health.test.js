import { createRequire } from 'node:module';
import { it, expect, afterEach, vi } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../../src/modules');
const { inspect, assertAvailable } = require('../../src/modules/shipping/readiness');
const { rateSummary, checkServiceability } = require('../../src/modules/shipping/ratePolicy');
const { validateShippingSetting } = require('../../src/modules/shipping/shipping.settings');
const health = require('../../src/modules/shipping/shippingHealth');
const audit = require('../../src/modules/audit/audit.service');
const settings = require('../../src/modules/settings/settings.service');
const cart = require('../../src/modules/cart/cart.service');
const { validateShippingReadiness } = require('../../src/modules/product/product.service');
const box = { id: 'box', name: 'Measured', lengthCm: 12, breadthCm: 8, heightCm: 5, maxItems: 2, emptyWeightGrams: 10, maxContentsWeightGrams: 100 };
const measurements = { weightGrams: 100, lengthCm: 5, breadthCm: 12, heightCm: 8 };
const product = { id: '68c5e718-987f-4977-bd01-fd79b62c7751', status: 'published', requiresShipping: true, ...measurements };
const profile = { ...measurements, id: '21f2409a-7191-433f-b13f-46188e07ba6e', name: 'Sample' };
afterEach(() => vi.restoreAllMocks());

it('accepts a rotated exact fit and rejects disabled boxes, inner limits and overloads', () => {
  expect(inspect(product, null, [box])).toEqual([]);
  for (const override of [{ enabled: false }, { maxContentsWeightGrams: 99 }, { innerLengthCm: 10, innerBreadthCm: 7, innerHeightCm: 4 }]) {
    expect(inspect(product, null, [{ ...box, ...override }])).toEqual(['noMatchingBox']);
  }
  expect(inspect(product, null, [])).toEqual(['noMatchingBox']);
});
it('checks a complete override, rejects partial sides, preserves zero as an invalid override', () => {
  expect(inspect({ ...product, weightGrams: null }, { weightGrams: 15 }, [box])).toEqual([]);
  expect(inspect(product, { weightGrams: 0 }, [box])).toEqual(['weightGrams']);
  expect(inspect(product, { lengthCm: 2 }, [box])).toContain('heightCm');
  expect(inspect({ requiresShipping: false }, null, [])).toEqual([]);
  expect(inspect({ downloadEnabled: true }, null, [])).toEqual([]);
});
it('only flags active blocked variants', () => {
  const row = health.assess({ ...product, type: 'variable', variants: [
    { sku: 'bad', isActive: true, weightGrams: 150 }, { sku: 'ok', isActive: true }, { sku: 'old', isActive: false, weightGrams: 150 },
  ] }, [box]);
  expect(row.blockedVariants).toEqual(['bad']);
});
it('rejects publishing a partial variant and allows an inherited or inactive variant', () => {
  expect(() => validateShippingReadiness({ ...product, variants: [{ lengthCm: 5 }] })).toThrow(/variant/);
  expect(() => validateShippingReadiness({ ...product, variants: [{}, { lengthCm: 5, isActive: false }] })).not.toThrow();
});
it('guards add to cart and allows disabled shipping mode', async () => {
  const features = vi.spyOn(settings, 'getFeatures').mockResolvedValue({ features: { shipping: true } });
  vi.spyOn(db.Setting, 'findOne').mockResolvedValue({ value: [box] });
  const invalid = { ...product, weightGrams: null };
  await expect(assertAvailable(invalid)).rejects.toMatchObject({ code: 'ITEM_UNAVAILABLE' });
  await assertAvailable(invalid, { weightGrams: 90 });
  features.mockResolvedValue({ features: { shipping: false } });
  await assertAvailable(invalid);
});
it('keeps verified overrides and packing preferences unless explicitly replaced', () => {
  const p = { ...product, weightGrams: 40, heightCm: null, packingMode: 'separate' };
  expect(health.changesFor(p, profile, false, 'keep')).toEqual({ heightCm: 8 });
  expect(health.changesFor(p, profile, true, 'standard')).toEqual({ heightCm: 8, weightGrams: 100, packingMode: 'standard' });
});
it.each([[profile, profile], [{ ...profile, weightGrams: 0 }], [{ ...profile, lengthCm: 0.5 }], [{ ...profile, name: '' }]].map(p => [p]))('rejects invalid profile lists %j', p => {
  expect(() => validateShippingSetting('itemProfiles', p)).toThrow();
});
it('verifies profile, version, consent and matching boxes before bulk writes', async () => {
  validateShippingSetting('itemProfiles', [profile]);
  const tx = { LOCK: { SHARE: 'share', UPDATE: 'update' } };
  vi.spyOn(db.sequelize, 'transaction').mockImplementation(fn => fn(tx));
  vi.spyOn(db.Setting, 'findOne').mockImplementation(({ where }) => ({ value: where.key === 'itemProfiles' ? [profile] : [box] }));
  const p = { ...product, weightGrams: null, updatedAt: new Date(), update: vi.fn() };
  vi.spyOn(db.Product, 'findAll').mockResolvedValue([p]);
  vi.spyOn(audit, 'log').mockResolvedValue();
  const payload = { profileId: profile.id, verified: true, replace: false, packMode: 'keep', expectedProfile: measurements,
    targets: [{ id: p.id, updatedAt: p.updatedAt.toISOString() }] };
  expect(health.applySchema.validate({ ...payload, verified: false }).error).toBeDefined();
  expect(health.applySchema.validate(payload).error).toBeUndefined();
  const next = vi.fn();
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const request = validated => health.apply({ validated, user: { id: 'staff' } }, res, next);
  await request({ ...payload, expectedProfile: { ...measurements, weightGrams: 90 } });
  await request({ ...payload, targets: [{ id: p.id, updatedAt: new Date(0).toISOString() }] });
  expect(next).toHaveBeenCalledTimes(2);
  expect(p.update).not.toHaveBeenCalled();
  await request(payload);
  expect(next).toHaveBeenCalledTimes(2);
  expect(p.update).toHaveBeenCalledWith({ weightGrams: 100 }, { transaction: tx });
  expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ entityId: p.id }), tx, { required: true });
});
it.each([false, 0, 19.95])('accepts explicit fallback %s', fee => validateShippingSetting('missingRateFee', fee));
it.each([-1, '10', true, 0.005])('rejects invalid fees %s', fee => expect(() => validateShippingSetting('missingRateFee', fee)).toThrow());
it('never replaces invalid or declined carrier results', () => {
  const q = { serviceable: true, rate: null };
  expect(rateSummary([q, { ...q, rate: 10.25 }], 20)).toEqual({ carrierCost: null, fee: 30.25, usedFallback: true });
  expect(rateSummary([q], 0).fee).toBe(0);
  for (const invalid of [{ serviceable: false }, { rate: -1 }, { rate: NaN }, { rate: false }]) {
    expect(rateSummary([{ ...q, ...invalid }], 20).fee).toBeNull();
  }
  expect(rateSummary([q], false).fee).toBeNull();
});
it('retries transient quote errors once, respecting cancellation', async () => {
  const getServiceability = vi.fn().mockRejectedValue({ code: 'ETIMEDOUT' });
  const controller = new AbortController();
  await expect(checkServiceability({ getServiceability }, {}, controller.signal)).rejects.toMatchObject({ code: 'ETIMEDOUT' });
  expect(getServiceability).toHaveBeenCalledTimes(2);
  controller.abort();
  await expect(checkServiceability({ getServiceability }, {}, controller.signal)).rejects.toThrow();
  expect(getServiceability).toHaveBeenCalledTimes(3);
});
it('scopes saved items to the current owner and refuses a foreign line', async () => {
  vi.spyOn(db.sequelize, 'transaction').mockImplementation(fn => fn({}));
  vi.spyOn(db.Cart, 'findOne').mockResolvedValueOnce({ id: 'current' }).mockResolvedValue({ id: 'saved' });
  vi.spyOn(db.Cart, 'findByPk').mockResolvedValue({});
  vi.spyOn(db.CartItem, 'findOne').mockResolvedValue(null);
  await expect(cart.moveItems('user', null, { action: 'restore', ids: ['foreign'] })).rejects.toMatchObject({ code: 'CONFLICT' });
  expect(db.Cart.findOne).toHaveBeenLastCalledWith(expect.objectContaining({ where: { userId: 'user', sessionId: null, status: 'saved' } }));
  expect(db.CartItem.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { cartId: 'saved', id: 'foreign' } }));
});
