import { afterEach, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const gateways = require('../../src/modules/giftCard/giftCardGateways');
const paymentService = require('../../src/modules/payment/payment.service');

afterEach(() => vi.restoreAllMocks());

it('advertises only enabled providers with all required credentials', async () => {
    vi.spyOn(paymentService, 'getCredential').mockImplementation(async key => key === 'stripe.webhookSecret' ? null : 'configured');
    expect(await gateways.available({ stripeEnabled: true, cashfreeEnabled: true })).toEqual(['cashfree']);
    expect(await gateways.available({ stripeEnabled: false, cashfreeEnabled: false })).toEqual([]);
});

it('requires a paid Stripe session with a payment intent', () => {
    const session = { id: 'cs_test_123', payment_intent: 'pi_123', currency: 'inr', amount_total: 50000 };
    expect(gateways.stripeCapture({ ...session, payment_status: 'unpaid' })).toBeNull();
    expect(gateways.stripeCapture({ ...session, payment_status: 'paid', payment_intent: null })).toBeNull();
    expect(gateways.stripeCapture({ ...session, payment_status: 'paid' })).toEqual({
        id: 'pi_123', order_id: 'cs_test_123', currency: 'INR', amount: 50000, status: 'captured',
    });
});

it('confirms Cashfree capture from the provider order and successful attempt', async () => {
    const order = 'gift_purchase-123';
    const request = vi.spyOn(paymentService, 'cashfreeRequest')
        .mockResolvedValueOnce({ order_id: order, order_status: 'PAID' })
        .mockResolvedValueOnce([
            { payment_status: 'FAILED', cf_payment_id: '100' },
            { payment_status: 'SUCCESS', cf_payment_id: '101', payment_currency: 'INR', payment_amount: 500 },
        ]);
    expect(await gateways.inspect(order)).toEqual({
        payment: { id: '101', order_id: order, currency: 'INR', amount: 50000, status: 'captured' },
    });
    expect(request).toHaveBeenNthCalledWith(2, '/orders/' + order + '/payments');
});

it('cannot use a Cashfree response for a different purchase', async () => {
    vi.spyOn(paymentService, 'cashfreeRequest').mockResolvedValue({ order_id: 'gift_other', order_status: 'PAID' });
    await expect(gateways.inspect('gift_original')).rejects.toMatchObject({ code: 'GIFT_GATEWAY_UNAVAILABLE' });
});

it('keeps the provider references required for refunds', () => {
    expect(gateways.refundPayment({ provider_order: 'gift_order', provider_payment: '101' })).toMatchObject({
        provider: 'cashfree', transactionId: '101', metadata: { cashfreeOrderId: 'gift_order' },
    });
    expect(gateways.providerFor('cs_test_123')).toBe('stripe');
    expect(gateways.providerFor('order_123')).toBe('razorpay');
});

it('creates an INR Cashfree order with the submitted mobile number and returns its checkout session', async () => {
    const id = 'ae956e46-5796-43a7-9cc2-f3b9ac4bb90d';
    const orderId = 'gift_' + id;
    const request = vi.spyOn(paymentService, 'cashfreeRequest').mockResolvedValue({
        order_id: orderId, payment_session_id: 'session-test',
    });
    vi.spyOn(paymentService, 'getCredential').mockResolvedValue('sandbox');
    expect(await gateways.launch('cashfree', {
        id, amount: 50000, buyerEmail: 'buyer@example.org', buyerPhone: '9876543210',
    })).toMatchObject({
        provider: 'cashfree', providerOrder: orderId, paymentSessionId: 'session-test', mode: 'sandbox',
    });
    expect(request).toHaveBeenCalledWith('/orders', expect.objectContaining({
        method: 'POST',
        headers: { 'x-idempotency-key': id },
        body: expect.objectContaining({
            order_id: orderId, order_amount: 500, order_currency: 'INR',
            customer_details: { customer_id: id, customer_email: 'buyer@example.org', customer_phone: '9876543210' },
        }),
    }));
});
