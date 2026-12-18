import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';

const require = createRequire(import.meta.url);
const { Setting, OrderItem, Order, Payment, Cart, OrderStatusHistory, WebhookEvent, sequelize } = require('../../src/modules');
const PaymentService = require('../../src/modules/payment/payment.service');
const AuditService = require('../../src/modules/audit/audit.service');
const Razorpay = require('razorpay');
const { list, save, snapshotForRazorpay, reconcileRazorpay } = require('../../src/modules/payment/bankOffer.service');
const { bankOfferSchema } = require('../../src/modules/payment/payment.validation');

const offer = {
    offerId: 'offer_Bank100',
    provider: 'razorpay',
    mode: 'test',
    type: 'instant_discount',
    enabled: true,
    allowWithSaleItems: false,
    allowWithStoreCoupons: false,
};
const entry = { id: offer.offerId, type: offer.type, captureReductionPaise: 1000 };
const order = { id: 'order-1' };
const checkout = { order, mode: 'test', expectedPaise: 10000, currency: 'INR' };
const profiles = { 'razorpay:test:offer_Bank100': { type: offer.type, captureReductionPaise: 1000 } };

beforeEach(() => vi.stubEnv('VERIFIED_RAZORPAY_BANK_OFFERS', JSON.stringify(profiles)));
afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
});

describe('Bank offer configuration', () => {
    it('defaults a new offer to disabled and blocks unsupported activations', async () => {
        const { error, value } = bankOfferSchema.validate({ offerId: offer.offerId, mode: 'test', type: offer.type });
        expect(error).toBeUndefined();
        expect(value).toMatchObject({ enabled: false, allowWithSaleItems: false, allowWithStoreCoupons: false });
        const upsert = vi.spyOn(Setting, 'upsert').mockResolvedValue([]);
        await expect(save('cashfree', { ...value, enabled: true }, 'admin')).rejects.toMatchObject({ code: 'BANK_OFFER_UNVERIFIED' });
        await expect(save('razorpay', { ...value, mode: 'live', enabled: true }, 'admin')).rejects.toMatchObject({ code: 'BANK_OFFER_UNVERIFIED' });
        expect(upsert).not.toHaveBeenCalled();
        await expect(save('razorpay', { ...value, enabled: true }, 'admin')).resolves.toMatchObject({ enabled: true, verified: true });
        vi.spyOn(Setting, 'findAll').mockResolvedValue([{ value: offer }, { value: { ...offer, provider: 'cashfree' } }]);
        await expect(list('cashfree')).resolves.toEqual([expect.objectContaining({ provider: 'cashfree', verified: false })]);
    });
});

describe('Razorpay bank offer checkout', () => {
    it.each([
        { allowSale: false, allowCoupon: false, eligible: false },
        { allowSale: true, allowCoupon: false, eligible: false },
        { allowSale: false, allowCoupon: true, eligible: false },
        { allowSale: true, allowCoupon: true, eligible: true },
    ])('checks both switches for mixed carts with an applied coupon ($allowSale, $allowCoupon)', async ({ allowSale, allowCoupon, eligible }) => {
        vi.spyOn(Setting, 'findAll').mockResolvedValue([{ value: { ...offer, allowWithSaleItems: allowSale, allowWithStoreCoupons: allowCoupon } }]);
        vi.spyOn(OrderItem, 'findAll').mockResolvedValue([
            { variantInfo: { isSaleItem: false } },
            { variantInfo: { isSaleItem: true } },
        ]);
        const snapshot = await snapshotForRazorpay({ ...checkout, order: { ...order, appliedDiscounts: [{ type: 'free_shipping' }] } });
        expect(snapshot.offers).toEqual(eligible ? [entry] : []);
    });

    it('offers on ordinary carts and excludes split tenders, legacy orders, currencies and other modes', async () => {
        vi.spyOn(Setting, 'findAll').mockResolvedValue([{ value: offer }]);
        const items = vi.spyOn(OrderItem, 'findAll').mockResolvedValue([{ variantInfo: { isSaleItem: false } }]);
        await expect(snapshotForRazorpay(checkout)).resolves.toMatchObject({ offers: [entry] });
        await expect(snapshotForRazorpay({ ...checkout, order: { ...order, giftCardAmountPaise: 100 } })).resolves.toMatchObject({ offers: [] });
        await expect(snapshotForRazorpay({ ...checkout, currency: 'USD' })).resolves.toMatchObject({ offers: [] });
        await expect(snapshotForRazorpay({ ...checkout, mode: 'live' })).resolves.toBeNull();
        items.mockResolvedValue([{ variantInfo: {} }]);
        await expect(snapshotForRazorpay(checkout)).resolves.toMatchObject({ offers: [] });
    });

    it('reconciles only the approved offer and its exact capture reduction', () => {
        const snapshot = { expectedPaise: 10000, offers: [entry] };
        const payment = { offers: { count: 1, items: [{ id: offer.offerId }] } };
        expect(reconcileRazorpay(snapshot, payment, 9000)).toEqual({
            bankOffer: { id: offer.offerId, type: offer.type, capturedPaise: 9000, discountPaise: 1000 },
        });
        expect(reconcileRazorpay(snapshot, payment, 8999)).toHaveProperty('review');
        expect(reconcileRazorpay({ ...snapshot, offers: [] }, payment, 10000)).toHaveProperty('review');
        expect(reconcileRazorpay(snapshot, {}, 10000)).toEqual({});
        expect(reconcileRazorpay(snapshot, {}, 9000)).toHaveProperty('review');
        expect(reconcileRazorpay(snapshot, { offers: { items: [entry, entry] } }, 9000)).toHaveProperty('review');
    });
});

describe('Razorpay payment entry points', () => {
    const providerOrderId = 'order_offer1';
    const providerPaymentId = 'pay_offer1';
    const createGatewayOrder = vi.fn();
    const fetchPayment = vi.fn();
    const expandedFetch = vi.fn();
    const checkoutOrder = {
        id: 'shop-order', userId: 'customer', status: 'confirmed', total: 100, paymentMethod: 'razorpay',
        createdAt: new Date(),
    };

    let localOrder;
    let payment;
    const captured = (amount) => ({
        id: providerPaymentId, order_id: providerOrderId, amount, currency: 'INR', status: 'captured',
        offers: { count: 1, items: [{ id: offer.offerId }] },
    });

    beforeEach(() => {
        createGatewayOrder.mockReset().mockResolvedValue({ id: providerOrderId, amount: 10000, currency: 'INR' });
        fetchPayment.mockReset();
        expandedFetch.mockReset();
        localOrder = { ...checkoutOrder, update: vi.fn(async (values) => Object.assign(localOrder, values)) };
        payment = {
            id: 'local-payment', status: 'payment_pending', currency: 'INR', amount: 100, metadata: {},
            update: vi.fn(async (values) => Object.assign(payment, values)),
        };
        vi.spyOn(Razorpay.prototype, 'addResources').mockImplementation(function () {
            this.orders = { create: createGatewayOrder };
            this.payments = { fetch: fetchPayment };
            this.api.get = expandedFetch;
        });
        vi.spyOn(Setting, 'findOne').mockImplementation(async ({ where }) => ({
            value: ({
                'razorpay.keyId': 'rzp_test_example',
                'razorpay.keySecret': 'test-secret',
                'razorpay.webhookSecret': 'test-webhook',
                currency: 'INR',
            })[where.key],
        }));
        vi.spyOn(Setting, 'findAll').mockResolvedValue([{ value: offer }]);
        vi.spyOn(OrderItem, 'findAll').mockResolvedValue([{ variantInfo: { isSaleItem: false } }]);
        vi.spyOn(Order, 'findOne').mockResolvedValue(localOrder);
        vi.spyOn(Order, 'findByPk').mockResolvedValue(localOrder);
        vi.spyOn(Payment, 'findOne').mockResolvedValue(payment);
        vi.spyOn(Payment, 'upsert').mockImplementation(async (values) => Object.assign(payment, values));
        vi.spyOn(Cart, 'findOne').mockResolvedValue(null);
        vi.spyOn(OrderStatusHistory, 'create').mockResolvedValue({});
        vi.spyOn(WebhookEvent, 'create').mockResolvedValue({});
        vi.spyOn(AuditService, 'log').mockResolvedValue({});
        vi.spyOn(sequelize, 'transaction').mockImplementation(async (handler) => handler({ LOCK: { UPDATE: 'UPDATE' } }));
    });

    it('attaches an eligible offer, saves the attempt and records the verified amount charged', async () => {
        await PaymentService.createOrder(localOrder.userId, localOrder.id);
        expect(createGatewayOrder).toHaveBeenCalledWith(expect.objectContaining({ amount: 10000, offers: [offer.offerId] }));
        expect(payment.metadata.bankOfferAttempts[providerOrderId].offers).toEqual([entry]);
        expandedFetch.mockResolvedValue(captured(9000));
        const razorpay_signature = createHmac('sha256', 'test-secret').update(`${providerOrderId}|${providerPaymentId}`).digest('hex');
        await expect(PaymentService.verifyRazorpayPayment(localOrder.userId, localOrder.id, {
            razorpay_order_id: providerOrderId, razorpay_payment_id: providerPaymentId, razorpay_signature,
        })).resolves.toMatchObject({ status: 'paid' });
        expect(expandedFetch).toHaveBeenCalledWith({ url: `/payments/${providerPaymentId}`, data: { 'expand[]': 'offers' } });
        expect(payment).toMatchObject({ amount: 90, status: 'paid_online', metadata: { bankOffer: { id: offer.offerId } } });
    });

    it('requires a recorded provider order even when the current attempt ID has been cleared', async () => {
        payment.transactionId = null;
        payment.metadata.attempts = [providerOrderId];
        const unknownId = 'order_unrecorded';
        const signature = createHmac('sha256', 'test-secret').update(`${unknownId}|${providerPaymentId}`).digest('hex');
        await expect(PaymentService.verifyRazorpayPayment(localOrder.userId, localOrder.id, {
            razorpay_order_id: unknownId, razorpay_payment_id: providerPaymentId, razorpay_signature: signature,
        })).rejects.toMatchObject({ code: 'PAYMENT_ERROR', message: 'Payment order mismatch for this order' });
        expect(fetchPayment).not.toHaveBeenCalled();
        expect(expandedFetch).not.toHaveBeenCalled();
    });

    it('holds an unexplained webhook capture and prevents a new charge until its full refund is verified', async () => {
        await PaymentService.createOrder(localOrder.userId, localOrder.id);
        fetchPayment.mockResolvedValue(captured(8500));
        expandedFetch.mockResolvedValue(captured(8500));
        const payload = JSON.stringify({
            event: 'payment.captured',
            payload: { payment: { entity: { id: providerPaymentId, notes: { orderId: localOrder.id } } } },
        });
        const signature = createHmac('sha256', 'test-webhook').update(payload).digest('hex');
        await expect(PaymentService.handleWebhook(payload, signature)).resolves.toMatchObject({ paymentReview: true });
        expect(localOrder.status).toBe('confirmed');
        expect(payment.metadata.bankOfferReview).toMatchObject({ capturedPaise: 8500, providerPaymentId });
        await expect(PaymentService.createOrder(localOrder.userId, localOrder.id)).rejects.toMatchObject({ code: 'PAYMENT_REVIEW' });
        await expect(PaymentService.resolveBankOfferReview(localOrder.id, 'admin')).rejects.toMatchObject({ code: 'PAYMENT_REVIEW' });
        fetchPayment.mockResolvedValue({ ...captured(8500), status: 'refunded', amount_refunded: 8500 });
        await expect(PaymentService.resolveBankOfferReview(localOrder.id, 'admin')).resolves.toMatchObject({ success: true });
        expect(payment.metadata.bankOfferReview).toBeUndefined();
        expect(payment.transactionId).toBeNull();
    });
});
