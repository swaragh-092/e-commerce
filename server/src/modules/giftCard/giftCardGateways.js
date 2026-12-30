'use strict';

const AppError = require('../../utils/AppError');
const payments = () => require('../payment/payment.service');

function providerFor(order) {
    if (order?.startsWith('cs_')) return 'stripe';
    if (order?.startsWith('gift_')) return 'cashfree';
    return 'razorpay';
}

async function available(settings) {
    const { getCredential } = payments();
    const candidates = [
        ['stripe', [['stripe.secretKey', 'STRIPE_SECRET_KEY'], ['stripe.webhookSecret', 'STRIPE_WEBHOOK_SECRET']]],
        ['cashfree', [['cashfree.appId', 'CASHFREE_APP_ID'], ['cashfree.secretKey', 'CASHFREE_SECRET_KEY']]],
    ];
    const checked = await Promise.all(candidates.map(async ([name, keys]) =>
        settings[name + 'Enabled'] === true && (await Promise.all(keys.map(key => getCredential(...key)))).every(Boolean) ? name : null));
    return checked.filter(Boolean);
}

async function stripeClient() {
    return require('stripe')(await payments().getCredential('stripe.secretKey', 'STRIPE_SECRET_KEY'));
}

async function launch(provider, { id, amount, buyerEmail, buyerPhone }) {
    const appUrl = (process.env.CLIENT_URL?.split(',')[0] || process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');
    const returnUrl = `${appUrl}/gift-cards`;
    if (provider === 'stripe') {
        const stripe = await stripeClient();
        const session = await stripe.checkout.sessions.create({
            mode: 'payment',
            payment_method_types: ['card'],
            customer_email: buyerEmail,
            line_items: [{ quantity: 1, price_data: {
                currency: 'inr', unit_amount: amount, product_data: { name: 'Digital gift card' },
            } }],
            success_url: returnUrl,
            cancel_url: returnUrl,
            metadata: { giftCardPurchaseId: id },
        }, { idempotencyKey: id });
        return { provider, providerOrder: session.id, url: session.url };
    }
    const apiUrl = (process.env.API_PUBLIC_URL || process.env.SERVER_URL || 'http://localhost:5000/api').replace(/\/$/, '');
    const orderId = 'gift_' + id;
    const order = await payments().cashfreeRequest('/orders', {
        method: 'POST',
        headers: { 'x-idempotency-key': id },
        body: {
            order_id: orderId, order_amount: amount / 100, order_currency: 'INR',
            customer_details: { customer_id: id, customer_email: buyerEmail, customer_phone: buyerPhone },
            order_meta: { return_url: returnUrl, notify_url: apiUrl + '/payments/webhook/cashfree' },
        },
    });
    if (order.order_id !== orderId || !order.payment_session_id) throw new AppError('GIFT_GATEWAY_UNAVAILABLE', 502, 'Cashfree session is unavailable.');
    return cashfreeSession(order);
}

async function cashfreeSession(order) {
    const mode = await payments().getCredential('cashfree.mode', 'CASHFREE_ENV');
    return { provider: 'cashfree', providerOrder: order.order_id, paymentSessionId: order.payment_session_id,
        mode: mode === 'production' ? 'production' : 'sandbox' };
}

function stripeCapture(session) {
    if (session.payment_status !== 'paid' || typeof session.payment_intent !== 'string') return null;
    return { id: session.payment_intent, order_id: session.id, currency: String(session.currency).toUpperCase(),
        amount: session.amount_total, status: 'captured' };
}

async function inspect(orderId) {
    if (providerFor(orderId) === 'stripe') {
        const session = await (await stripeClient()).checkout.sessions.retrieve(orderId);
        return { payment: stripeCapture(session), expired: session.status === 'expired',
            checkout: { provider: 'stripe', providerOrder: session.id, url: session.url } };
    }
    const path = '/orders/' + encodeURIComponent(orderId);
    const order = await payments().cashfreeRequest(path);
    if (order.order_id !== orderId) throw new AppError('GIFT_GATEWAY_UNAVAILABLE', 502, 'Cashfree order did not match.');
    if (order.order_status !== 'PAID') {
        return { expired: ['EXPIRED', 'TERMINATED'].includes(order.order_status), checkout: await cashfreeSession(order) };
    }
    const attempts = await payments().cashfreeRequest(path + '/payments');
    const captured = attempts.find(attempt => attempt.payment_status === 'SUCCESS');
    if (!captured?.cf_payment_id) throw new AppError('GIFT_GATEWAY_UNAVAILABLE', 502, 'Cashfree has not confirmed the payment.');
    return { payment: { id: String(captured.cf_payment_id), order_id: orderId, currency: captured.payment_currency,
        amount: Math.round(Number(captured.payment_amount) * 100), status: 'captured' } };
}

function refundPayment(purchase) {
    return { provider: providerFor(purchase.provider_order), transactionId: purchase.provider_payment,
        metadata: { cashfreeOrderId: purchase.provider_order } };
}

module.exports = { providerFor, available, launch, inspect, stripeCapture, refundPayment };
