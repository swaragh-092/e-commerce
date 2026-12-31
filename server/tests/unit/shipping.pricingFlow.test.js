import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { Op } = require('sequelize');
const { Cart, Product, Address, Setting, ShippingProvider, ShippingRule, ShippingQuote } = require('../../src/modules');
const ShippingService = require('../../src/modules/shipping/shipping.service');
const ShiprocketProvider = require('../../src/modules/shipping/providers/shiprocket.provider');

describe('Customer delivery policies through quote creation and order validation', () => {
    let settings;
    let rules;
    let savedQuote;
    let carrier;
    const payload = {
        shippingAddressId: 'address-1', checkoutSessionId: 'checkout-1', paymentMethod: 'razorpay',
        buyNowItem: { productId: 'product-1', quantity: 1 },
    };
    const flatRule = {
        id: 'rule-1', name: 'Regional fee', rateType: 'flat', rateConfig: { amount: 70 },
        conditions: {}, zone: null, provider: null, codAllowed: true,
    };

    it('identifies only invalid physical lines and quotes again after measurements are restored', async () => {
        const product = await Product.findByPk('product-1');
        const items = [
            { id: 'a', productId: 'p1', product: { ...product, weightGrams: null }, quantity: 4 },
            { id: 'b', productId: 'p2', product: { ...product, lengthCm: null }, quantity: 1 },
            { id: 'c', productId: 'p3', product: { ...product, weightGrams: null }, variant: { weightGrams: 20 }, quantity: 1 },
            { id: 'd', productId: 'p4', product: { ...product, requiresShipping: false, weightGrams: null }, quantity: 1 },
        ];
        vi.spyOn(Cart, 'findOne').mockResolvedValue({ items });
        const request = { ...payload, buyNowItem: undefined };
        const error = await ShippingService.createQuote('user-1', request).catch(err => err);
        expect(error.details.invalidLines).toMatchObject([
            { productId: 'p1', fields: ['weightGrams'] },
            { productId: 'p2', fields: ['dimensions'] },
        ]);
        const mapError = require('../../src/modules/shipping/checkoutPackagingError');
        expect(mapError(error).details).toEqual({ cartItemIds: ['a', 'b'] });
        expect(carrier).not.toHaveBeenCalled();
        expect(savedQuote).toBeNull();
        items[0].product.weightGrams = 100;
        items[1].product.lengthCm = 10;
        expect(await ShippingService.createQuote('user-1', request)).toMatchObject({ serviceable: true });
    });

    it.each([
        [0, null, 'quantity'],
        [1.5, null, 'quantity'],
        [1, { weightGrams: 0 }, 'variant has incomplete or invalid shipping weight'],
        [1, { lengthCm: 12 }, 'variant has incomplete or invalid shipping dimensions'],
    ])('blocks invalid COD lines before carrier lookup (%s, %j)', async (quantity, variant, field) => {
        const product = await Product.findByPk('product-1');
        vi.spyOn(Cart, 'findOne').mockResolvedValue({ items: [
            { id: 'a', productId: product.id, product, quantity, variant },
        ] });
        const request = { ...payload, paymentMethod: 'cod', buyNowItem: undefined };
        await expect(ShippingService.createQuote('user-1', request)).rejects.toMatchObject({
            code: 'MISSING_PRODUCT_MEASUREMENTS',
            details: { invalidLines: [{ cartItemId: 'a', fields: [expect.stringContaining(field)] }] },
        });
        expect(carrier).not.toHaveBeenCalled();
        expect(savedQuote).toBeNull();
    });

    it('does not return internal product identifiers for Buy Now errors', async () => {
        Product.findByPk.mockResolvedValueOnce({ ...await Product.findByPk('product-1'), weightGrams: 0 });
        const error = await ShippingService.createQuote('user-1', payload).catch(err => err);
        expect(error.code).toBe('MISSING_PRODUCT_MEASUREMENTS');
        expect(require('../../src/modules/shipping/checkoutPackagingError')(error).details).toBeNull();
    });

    it('isolates one unmeasured line in a ten-unit COD cart with separate apparel', async () => {
        const line = (id, price, weightGrams, lengthCm, breadthCm, heightCm, packingMode, quantity = 1) => ({
            id, productId: id, quantity,
            product: { id, name: id, price, weightGrams, lengthCm, breadthCm, heightCm, packingMode, requiresShipping: true },
        });
        const items = [
            line('standard', 50, 500, 10, 5, 5, 'standard'),
            line('shirt', 500, 300, 10, 10, 5, 'separate'),
            line('unmeasured', 47, null, null, null, null, 'standard'),
            ...[1299, 1299, 1499, 699, 899, 699].map((price, index) =>
                line('polo-' + index, price, 500, 15, 10, 10, 'separate', index === 0 ? 2 : 1)),
        ];
        expect(items.reduce((sum, item) => sum + item.quantity * item.product.price, 0)).toBe(8290);
        const cart = { items };
        vi.spyOn(Cart, 'findOne').mockResolvedValue(cart);
        const request = { ...payload, paymentMethod: 'cod', buyNowItem: undefined };
        await expect(ShippingService.createQuote('user-1', request)).rejects.toMatchObject({
            code: 'MISSING_PRODUCT_MEASUREMENTS',
            details: { invalidLines: [{ cartItemId: 'unmeasured', fields: ['weightGrams', 'dimensions'] }] },
        });
        expect(carrier).not.toHaveBeenCalled();
        expect(savedQuote).toBeNull();
        cart.items = items.filter(item => item.id !== 'unmeasured');
        const quote = await ShippingService.createQuote('user-1', request);
        expect(quote.serviceable).toBe(true);
        expect(quote.parcelPlan).toHaveLength(9);
    });

    beforeEach(() => {
        savedQuote = null;
        rules = [flatRule];
        settings = {
            'shipping.pricingMode': 'standard', 'shipping.method': 'flat_rate', 'shipping.flatRate': 50,
            'shipping.freeThreshold': 1000, 'shipping.warehousePincode': '400001',
            'general.currency': 'INR', 'tax.originState': 'Maharashtra',
            'tax.enableCGST': true, 'tax.enableSGST': true, 'tax.enableIGST': true,
            'tax.cgstRate': 0.09, 'tax.sgstRate': 0.09, 'tax.igstRate': 0.18,
            'shipping.packageProfiles': [{ id: 'test-box', name: 'Test Box', lengthCm: 20, breadthCm: 20, heightCm: 20, emptyWeightGrams: 50, maxItems: 10, maxContentsWeightGrams: 5000 }],
        };
        const provider = { id: 'provider-1', code: 'shiprocket', name: 'Shiprocket', enabled: true, supportsCod: true, settings: {} };
        vi.spyOn(ShippingProvider, 'findOne').mockResolvedValue(provider);
        vi.spyOn(ShippingProvider, 'findByPk').mockResolvedValue(provider);
        vi.spyOn(ShippingRule, 'findAll').mockImplementation(async () => rules);
        // Respect the queried groups so a quote hash built from different settings cannot pass by accident.
        vi.spyOn(Setting, 'findAll').mockImplementation(async ({ where }) => Object.entries(settings)
            .map(([name, value]) => { const [group, key] = name.split('.'); return { group, key, value }; })
            .filter(({ group }) => where.group[Op.in].includes(group)));
        vi.spyOn(Product, 'findByPk').mockResolvedValue({
            id: 'product-1', name: 'Product', price: 1000, requiresShipping: true,
            weightGrams: 100, lengthCm: 10, breadthCm: 10, heightCm: 10,
        });
        vi.spyOn(Address, 'findOne').mockResolvedValue({
            id: 'address-1', fullName: 'Customer', addressLine1: 'Street', city: 'Mumbai',
            state: 'Maharashtra', postalCode: '400002', country: 'India',
        });
        vi.spyOn(ShippingQuote, 'findOne').mockImplementation(async ({ where }) => where.id ? savedQuote : null);
        vi.spyOn(ShippingQuote, 'create').mockImplementation(async (values) => {
            savedQuote = { id: 'quote-1', ...values };
            return savedQuote;
        });
        carrier = vi.spyOn(ShiprocketProvider.prototype, 'getServiceability').mockResolvedValue({
            serviceable: true, codAvailable: true, rate: 120, estimatedDeliveryDays: 3,
        });
    });
    afterEach(() => vi.restoreAllMocks());

    it.each([
        [true, 30, 60, 2],
        [false, 30, 120, 1],
        [true, null, 120, 1],
        [true, 75, 120, 1],
    ])('compares complete COD plans with eligibility %s and small parcel rate %s', async (codAvailable, rate, expected, count) => {
        settings['shipping.pricingMode'] = 'carrier';
        settings['shipping.packageProfiles'].push({
            id: 'small', name: 'Small', lengthCm: 10, breadthCm: 10, heightCm: 10,
            emptyWeightGrams: 20, maxItems: 1, maxContentsWeightGrams: 500,
        });
        carrier.mockImplementation(async ({ lengthCm }) => lengthCm === 10
            ? { serviceable: true, codAvailable, rate }
            : { serviceable: true, codAvailable: true, rate: 120 });
        const request = { ...payload, paymentMethod: 'cod', buyNowItem: { productId: 'product-1', quantity: 2 } };
        const quote = await ShippingService.createQuote('user-1', request);
        expect(quote.shippingCost).toBe(expected);
        expect(quote.parcelPlan).toHaveLength(count);
        expect(quote.parcelPlan.flatMap(p => p.items).reduce((n, item) => n + item.quantity, 0)).toBe(2);
    });

    it.each([9, 101])('mixes box sizes for %i units and shares repeated carrier lookups', async quantity => {
        settings['shipping.pricingMode'] = 'carrier';
        const [large] = settings['shipping.packageProfiles'];
        settings['shipping.packageProfiles'] = [
            { ...large, id: 'pair', maxItems: 2 },
            { ...large, id: 'single', lengthCm: 10, maxItems: 1 },
        ];
        carrier.mockImplementation(async ({ lengthCm }) => ({
            serviceable: true, codAvailable: true, rate: lengthCm === 10 ? 60 : 90,
        }));
        const request = { ...payload, paymentMethod: 'cod', buyNowItem: { productId: 'product-1', quantity } };
        const quote = await ShippingService.createQuote('user-1', request);
        const pairs = Math.floor(quantity / 2);
        expect(quote.shippingCost).toBe(pairs * 90 + 60);
        expect(quote.parcelPlan.filter(p => p.packageId === 'pair')).toHaveLength(pairs);
        expect(quote.parcelPlan.filter(p => p.packageId === 'single')).toHaveLength(1);
        expect(new Set(quote.parcelPlan.map(p => p.parcelId)).size).toBe(pairs + 1);
        expect(carrier).toHaveBeenCalledTimes(3);
        expect(carrier.mock.calls.map(([input]) => input.declaredValue).sort()).toEqual([1000, 1000, 2000]);
    });

    it('chooses a cheaper four-parcel alternative even when a single parcel fits', async () => {
        settings['shipping.pricingMode'] = 'carrier';
        const [large] = settings['shipping.packageProfiles'];
        settings['shipping.packageProfiles'].push({ ...large, id: 'single', lengthCm: 10, maxItems: 1 });
        carrier.mockImplementation(async ({ lengthCm }) => ({
            serviceable: true, codAvailable: true, rate: lengthCm === 10 ? 12.25 : 100,
        }));
        const request = { ...payload, buyNowItem: { productId: 'product-1', quantity: 4 } };
        const quote = await ShippingService.createQuote('user-1', request);
        expect(quote.shippingCost).toBe(49);
        expect(quote.parcelPlan).toHaveLength(4);
        expect(quote.parcelPlan.every(p => p.packageId === 'single')).toBe(true);
    });

    it('quotes six separately packed COD units at six carrier rates, and one rate when they fit together', async () => {
        settings['shipping.pricingMode'] = 'carrier';
        settings['shipping.packageProfiles'] = [
            { id: 's1', name: 'S1', lengthCm: 10, breadthCm: 10, heightCm: 5,
                emptyWeightGrams: 25, maxItems: 2, maxContentsWeightGrams: 1000 },
            { id: 'm2', name: 'M2', lengthCm: 25, breadthCm: 20, heightCm: 15,
                emptyWeightGrams: 500, maxItems: 8, maxContentsWeightGrams: 8000 },
        ];
        vi.mocked(Address.findOne).mockResolvedValue({
            id: 'address-1', city: 'Kurnool', state: 'Andhra Pradesh', postalCode: '518006', country: 'India',
        });
        const shirt = { id: 'product-1', name: 'T-shirt', price: 100, requiresShipping: true,
            weightGrams: 1000, lengthCm: 10, breadthCm: 10, heightCm: 5, packingMode: 'separate' };
        vi.mocked(Product.findByPk).mockResolvedValue(shirt);
        carrier.mockImplementation(async ({ weightGrams }) => ({
            serviceable: true, codAvailable: true, rate: weightGrams === 1500 ? 323.22 : 427.25,
        }));
        const request = { ...payload, paymentMethod: 'cod', buyNowItem: { productId: shirt.id, quantity: 6 } };
        const separate = await ShippingService.createQuote('user-1', request);
        expect(separate).toMatchObject({
            shippingCost: 1939.32, taxAmount: 349.08, pricingBasis: 'separate_shipments', pricingSource: 'carrier',
        });
        expect(separate.parcelPlan).toHaveLength(6);
        expect(carrier).toHaveBeenCalledTimes(2); // Two distinct box quotes for six identical units.
        for (const [parcel] of carrier.mock.calls) {
            expect(parcel).toMatchObject({ paymentMode: 'cod', weightGrams: 1500 });
        }
        carrier.mockClear();
        vi.mocked(Product.findByPk).mockResolvedValue({ ...shirt, packingMode: 'standard' });
        const combined = await ShippingService.createQuote('user-1', request);
        expect(combined).toMatchObject({ shippingCost: 427.25, taxAmount: 76.91, pricingBasis: 'ordinary_single' });
        expect(combined.parcelPlan).toHaveLength(1);
        expect(carrier).toHaveBeenCalledWith(expect.objectContaining({ paymentMode: 'cod', weightGrams: 6500 }));
    });

    it.each([[1500, 'wide', [1500]], [2000, 'narrow', [1000, 1000]]])(
        're-evaluates rule weight after a courier-specific split with a %i g threshold',
        async (weightLte, expectedProvider, expectedWeights) => {
            settings['shipping.pricingMode'] = 'rules';
            settings['shipping.packageProfiles'][0] = {
                ...settings['shipping.packageProfiles'][0], lengthCm: 10, breadthCm: 10, heightCm: 10,
            };
            const narrow = { id: 'narrow', code: 'manual', enabled: true, maxWeightKg: 1 };
            const wide = { id: 'wide', code: 'manual', enabled: true, maxWeightKg: 2 };
            rules = [
                { ...flatRule, provider: narrow, conditions: { weightLte } },
                { ...flatRule, provider: wide },
            ];
            vi.mocked(ShippingProvider.findByPk).mockImplementation(async id => id === 'narrow' ? narrow : wide);
            vi.mocked(Product.findByPk).mockResolvedValue({
                id: 'product-1', name: 'Product', price: 1000, requiresShipping: true,
                weightGrams: 600, lengthCm: 2, breadthCm: 2, heightCm: 2,
            });
            const quote = await ShippingService.createQuote('user-1', {
                ...payload, buyNowItem: { ...payload.buyNowItem, quantity: 2 },
            });
            expect(quote.serviceable).toBe(true);
            expect(savedQuote.providerId).toBe(expectedProvider);
            expect(quote.parcelPlan.map(parcel => parcel.chargeableWeightGrams)).toEqual(expectedWeights);
            const preview = await ShippingService.testCalculation({
                pincode: '400002', subtotal: 2000,
                items: [{ quantity: 2, weightGrams: 600, lengthCm: 2, breadthCm: 2, heightCm: 2 }],
            });
            expect(preview.decision.providerId).toBe(expectedProvider);
            expect(preview.parcelWeightsGrams).toEqual(expectedWeights);
        },
    );

    it('keeps quotes across unrelated edits but rejects changed shipping policy revisions', async () => {
        const quote = await ShippingService.createQuote('user-1', payload);
        const order = { ...payload, shippingQuoteId: quote.quoteId };
        settings['general.storeName'] = 'Updated name';
        await expect(ShippingService.validateQuoteForOrder('user-1', order)).resolves.toBeTruthy();
        settings['shipping.policyRevision'] = 'changed';
        await expect(ShippingService.validateQuoteForOrder('user-1', order)).rejects.toMatchObject({ code: 'SHIPPING_QUOTE_STALE' });
    });

    it('renews an expired quote without changing the original quote ID or reusing another owner’s quote', async () => {
        const first = await ShippingService.createQuote('user-1', payload);
        const expired = { ...savedQuote, expiresAt: new Date(0) };
        vi.mocked(ShippingQuote.findOne)
            .mockResolvedValueOnce(expired)
            .mockResolvedValueOnce(null);
        const retire = vi.spyOn(ShippingQuote, 'update').mockResolvedValue([1]);
        vi.mocked(ShippingQuote.create).mockImplementation(async (values) => {
            savedQuote = { ...values, id: 'quote-renewed' };
            return savedQuote;
        });

        const renewed = await ShippingService.createQuote('user-1', payload);
        expect(first.quoteId).toBe(expired.id);
        expect(renewed.quoteId).toBe('quote-renewed');
        expect(retire).toHaveBeenCalledWith(
            { idempotencyKey: expect.not.stringMatching(expired.idempotencyKey) },
            { where: expect.objectContaining({ id: expired.id, userId: 'user-1', idempotencyKey: expired.idempotencyKey }) },
        );
        expect(savedQuote.idempotencyKey).toBe(expired.idempotencyKey);
        await ShippingService.createQuote('user-2', payload);
        expect(savedQuote.idempotencyKey).not.toBe(expired.idempotencyKey);
    });

    it.each([['standard', 50, 9], ['rules', 70, 12.6], ['carrier', 120, 21.6]])(
        '%s keeps its own customer fee and accepts the fresh quote at order validation', async (mode, fee, tax) => {
            settings['shipping.pricingMode'] = mode;
            const quote = await ShippingService.createQuote('user-1', payload);
            expect(quote).toMatchObject({ serviceable: true, shippingCost: fee, taxAmount: tax, pricingSource: mode });
            expect(carrier).toHaveBeenCalledWith(expect.objectContaining({ pickupPincode: '400001', pincode: '400002' }));
            const validated = await ShippingService.validateQuoteForOrder('user-1', { ...payload, shippingQuoteId: quote.quoteId });
            expect(validated).toMatchObject({ shippingCost: fee, taxAmount: tax });
        });

    it.each([['flat_rate', 50], ['free', 0], ['free_above_threshold', 0]])(
        'standard %s ignores a matching advanced rule', async (method, fee) => {
            settings['shipping.method'] = method;
            expect(await ShippingService.createQuote('user-1', payload)).toMatchObject({ shippingCost: fee, pricingSource: 'standard' });
        });

    it('charges the fixed fee below the standard free threshold', async () => {
        settings['shipping.method'] = 'free_above_threshold';
        settings['shipping.freeThreshold'] = 1001;
        expect(await ShippingService.createQuote('user-1', payload)).toMatchObject({ shippingCost: 50 });
    });

    it('blocks advanced rules without a match instead of falling back to the standard fee', async () => {
        settings['shipping.pricingMode'] = 'rules';
        rules = [];
        expect(await ShippingService.createQuote('user-1', payload)).toMatchObject({ serviceable: false, shippingCost: 0 });
        expect(carrier).not.toHaveBeenCalled();
    });

    it.each(['standard', 'rules', 'carrier'])('blocked pincodes win in %s mode', async (mode) => {
        settings['shipping.pricingMode'] = mode;
        settings['shipping.serviceablePincodes'] = '400002';
        settings['shipping.blockedPincodes'] = '400002';
        expect(await ShippingService.createQuote('user-1', payload)).toMatchObject({ serviceable: false, shippingCost: 0, taxAmount: 0 });
        expect(carrier).not.toHaveBeenCalled();
    });

    it.each([null, undefined, '', -1, NaN])('rejects a missing or invalid carrier rate %s', async (rate) => {
        settings['shipping.pricingMode'] = 'carrier';
        carrier.mockResolvedValue({ serviceable: true, codAvailable: true, rate });
        expect(await ShippingService.createQuote('user-1', payload)).toMatchObject({ serviceable: false, shippingCost: 0 });
    });

    it('uses an approved fee only after positive carrier confirmation and keeps missing costs unknown', async () => {
        settings['shipping.pricingMode'] = 'carrier';
        settings['shipping.missingRateFee'] = 55;
        carrier.mockResolvedValue({ serviceable: true, codAvailable: true, rate: null });
        const quote = await ShippingService.createQuote('user-1', payload);
        expect(quote).toMatchObject({ serviceable: true, shippingCost: 55, pricingSource: 'merchant_fallback', message: 'Delivery available' });
        expect(quote.parcelPlan[0].carrierRate).toBeNull();
        expect(await ShippingService.validateQuoteForOrder('user-1', { ...payload, shippingQuoteId: quote.quoteId })).toMatchObject({ shippingCost: 55 });
    });

    it('does not override a negative serviceability result with a fallback fee', async () => {
        settings['shipping.pricingMode'] = 'carrier';
        settings['shipping.missingRateFee'] = 0;
        carrier.mockResolvedValue({ serviceable: false, codAvailable: false, rate: null, reason: 'Internal reason' });
        const quote = await ShippingService.createQuote('user-1', payload);
        expect(quote.serviceable).toBe(false);
        expect(quote.message).not.toContain('Internal');
    });

    it('returns a retryable error when the live carrier check fails', async () => {
        settings['shipping.pricingMode'] = 'carrier';
        carrier.mockRejectedValue(new Error('timeout'));
        await expect(ShippingService.createQuote('user-1', payload)).rejects.toMatchObject({ code: 'SHIPPING_UNAVAILABLE', statusCode: 503 });
    });

    it('blocks physical checkout when no measured package catalog exists', async () => {
        settings['shipping.packageProfiles'] = [];
        await expect(ShippingService.createQuote('user-1', payload)).rejects.toMatchObject({ code: 'SHIPPING_PACKAGE_CATALOG_MISSING' });
    });

    it.each(['shipping.flatRate', 'general.currency', 'tax.cgstRate'])('invalidates a quote when %s changes', async (key) => {
        const quote = await ShippingService.createQuote('user-1', payload);
        settings[key] = key === 'general.currency' ? 'USD' : 99;
        await expect(ShippingService.validateQuoteForOrder('user-1', { ...payload, shippingQuoteId: quote.quoteId }))
            .rejects.toMatchObject({ code: 'SHIPPING_QUOTE_STALE' });
    });
});
