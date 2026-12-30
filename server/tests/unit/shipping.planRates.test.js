import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
const load = createRequire(import.meta.url);
const { quotePackingPlans } = load('../../src/modules/shipping/shipping.planRates');
const { planParcels } = load('../../src/modules/shipping/shipping.packages');

const profile = (id, capacity) => ({
    id, name: id, lengthCm: capacity * 10, breadthCm: 10, heightCm: 10,
    maxContentsWeightGrams: 5000, maxItems: capacity, emptyWeightGrams: 20,
});
const profiles = [profile('single', 1), profile('double', 2), profile('triple', 3)];
const unit = (productId, quantity, extra = {}) => ({
    productId, quantity, lengthCm: 10, breadthCm: 10, heightCm: 10,
    weightGrams: 100, currentPrice: 50, ...extra,
});
const options = (items, lookup) => ({
    baseline: planParcels(items, profiles), profiles, lookup, provider: {}, volumetricDivisor: 5000,
    carrierInput: p => ({
        lengthCm: p.lengthCm, weight: p.chargeableWeightGrams, paymentMode: 'cod',
        value: p.items.reduce((sum, x) => sum + x.currentPrice * x.quantity, 0),
    }),
});
const offer = rate => ({ rate, serviceable: true, codAvailable: true });

describe('carrier plan optimization', () => {
    it('matches an independent enumeration of all box counts for repeated items', async () => {
        for (const quantity of [1, 2, 4, 7, 11, 21, 100]) {
            const lookup = vi.fn(async ({ lengthCm }) => offer(({ 10: 41, 20: 51, 30: 72 })[lengthCm]));
            const result = await quotePackingPlans(options([unit('a', quantity)], lookup));
            let minimum = Infinity;
            for (let triples = 0; triples * 3 <= quantity; triples++) {
                for (let pairs = 0; triples * 3 + pairs * 2 <= quantity; pairs++) {
                    const singles = quantity - triples * 3 - pairs * 2;
                    minimum = Math.min(minimum, triples * 72 + pairs * 51 + singles * 41);
                }
            }
            expect(result.reduce((sum, x) => sum + x.response.rate, 0)).toBe(minimum);
            expect(lookup.mock.calls.length).toBeLessThanOrEqual(6);
        }
    });

    it('keeps restricted groups, separate units and variant quantities intact', async () => {
        const items = [unit('p', 4, { variantId: 'red', mixGroup: 'a' }),
            unit('p', 3, { variantId: 'blue', mixGroup: 'b' }),
            unit('x', 2, { packingMode: 'separate' }), unit('file', 1, { requiresShipping: false })];
        const result = await quotePackingPlans(options(items, async () => offer(10)));
        const totals = {};
        for (const { parcel } of result) {
            expect(parcel.items).toHaveLength(1);
            const [item] = parcel.items;
            if (item.productId === 'x') expect(item.quantity).toBe(1);
            const key = item.variantId || item.productId;
            totals[key] = (totals[key] || 0) + item.quantity;
        }
        expect(totals).toEqual({ red: 4, blue: 3, x: 2 });
    });

    it('retains a confirmed plan when an optional quote fails or lacks COD', async () => {
        const result = await quotePackingPlans(options([unit('a', 3)], async ({ lengthCm }) => {
            if (lengthCm === 10) throw new Error('offline');
            return lengthCm === 20 ? { ...offer(1), codAvailable: false } : offer(100);
        }));
        expect(result.map(x => x.parcel.packageId)).toEqual(['triple']);
    });
});

it('completes with a valid baseline even if an alternative never responds', async () => {
    const result = await quotePackingPlans(options([unit('a', 3)], async ({ lengthCm }) =>
        lengthCm === 30 ? offer(70) : new Promise(() => {})));
    expect(result.map(x => x.response.rate)).toEqual([70]);
});

it('uses a complete eligible alternative when the original courier cannot collect COD', async () => {
    const result = await quotePackingPlans(options([unit('a', 3)], async ({ lengthCm }) => {
        if (lengthCm === 30) return { ...offer(5), codAvailable: false };
        return offer(lengthCm === 20 ? 20 : 15);
    }));
    expect(result.map(x => x.response.rate).sort()).toEqual([15, 20]);
});
