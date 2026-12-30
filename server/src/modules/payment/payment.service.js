'use strict';
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Payment, Order, OrderItem, WebhookEvent, Setting, User, UserProfile, Cart, Coupon, CouponUsage, OrderHistory, OrderStatusHistory, Shipment, ShipmentItem } = require('../index');
const { encrypt, decrypt } = require('../../utils/crypto');
const AppError = require('../../utils/AppError');
const { isGuestSessionId } = require('../../utils/guestSession');
const AuditService = require('../audit/audit.service');
const { ACTIONS, ENTITIES } = require('../../config/constants');
const logger = require('../../utils/logger');
const NotificationService = require('../notification/notification.service');
const BankOfferService = require('./bankOffer.service');

let Razorpay;
let razorpayClient = null;
const CASHFREE_API_VERSION = process.env.CASHFREE_API_VERSION || '2025-01-01';

// ─── DB-first credential reader ─────────────────────────────────────────────
// Reads from settings DB (group: 'gateway_credentials') first.
// Falls back to env vars so existing deployments keep working without changes.
const getCredential = async (dbKey, envKey) => {
    const row = await Setting.findOne({
        where: { group: 'gateway_credentials', key: dbKey },
    });
    
    let dbValue = null;
    if (row?.value) {
        if (typeof row.value === 'object' && row.value.ciphertext) {
            try {
                dbValue = decrypt(row.value);
            } catch (err) {
                console.error(`Failed to decrypt credential ${dbKey}:`, err);
                dbValue = null;
            }
        } else {
            dbValue = String(row.value).trim();
        }
    }

    return dbValue || process.env[envKey] || null;
};



// ─── Edge-case helpers ─────────────────────────────────────────────────────
// Single-row `payments` (unique orderId) means retries orphan the previous
// provider order id. We keep a bounded `attempts` list in metadata so late
// webhooks for superseded ids can still settle the order instead of losing money.
const MAX_ATTEMPTS_KEPT = 10;
const PAYMENT_RESERVATION_TTL_MS = 15 * 60 * 1000;
const isZeroTotal = (total) => Number(total || 0) <= 0.009;

const getActiveCartIdForUser = async (userId) => {
    if (!userId) return null;
    try {
        const cart = await Cart.findOne({ where: { userId, status: 'active' }, attributes: ['id'] });
        return cart?.id || null;
    } catch {
        return null;
    }
};

const buildAttemptMetadata = (existingPayment, extra = {}) => {
    const prevMeta = existingPayment?.metadata || {};
    const prevAttempts = Array.isArray(prevMeta.attempts) ? prevMeta.attempts : [];
    const superseded = existingPayment?.transactionId ? [existingPayment.transactionId] : [];
    const attempts = [...prevAttempts, ...superseded]
        .filter(Boolean)
        .filter((v, i, a) => a.indexOf(v) === i)
        .slice(-MAX_ATTEMPTS_KEPT);
    return { ...prevMeta, ...extra, ...(attempts.length ? { attempts } : {}) };
};

// A dedupe marker only becomes visible when its business changes commit too.
// This prevents a provider retry from being acknowledged after a partial failure.
const processWebhookEvent = async (eventId, eventType, handler) => {
    let duplicateEvent = false;
    try {
        return await sequelize.transaction(async (transaction) => {
            try {
                await WebhookEvent.create({ id: eventId, eventType, processedAt: new Date() }, { transaction });
            } catch (err) {
                if (err.name === 'SequelizeUniqueConstraintError') duplicateEvent = true;
                throw err;
            }
            return (await handler(transaction)) || { received: true };
        });
    } catch (err) {
        if (duplicateEvent) return { received: true, duplicate: true };
        throw err;
    }
};

const extractOrderIdFromCashfreeId = (cashfreeOrderId) => {
    if (!cashfreeOrderId || typeof cashfreeOrderId !== 'string') return null;
    const m = cashfreeOrderId.match(/^cf_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_/i);
    return m ? m[1] : null;
};

const extractOrderIdFromPayUTxn = (txnid) => {
    if (!txnid || typeof txnid !== 'string') return null;
    const m = txnid.match(/^pu_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})_/i);
    return m ? m[1] : null;
};

const candidateCashfreeIds = (payment) => {
    const ids = [
        payment?.metadata?.cashfreeOrderId,
        payment?.transactionId,
        ...(Array.isArray(payment?.metadata?.attempts) ? payment.metadata.attempts : []),
    ].filter(Boolean);
    return [...new Set(ids)];
};

const ensureCashfreeConfig = async () => {
    const appId  = await getCredential('cashfree.appId', 'CASHFREE_APP_ID');
    const secret = await getCredential('cashfree.secretKey', 'CASHFREE_SECRET_KEY');
    if (!appId || !secret) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Cashfree configuration missing. Add your App ID and Secret Key in Payment Gateways settings.');
    }
    return { appId, secret };
};

const cashfreeRequest = async (path, { method = 'GET', body, headers: extraHeaders = {} } = {}) => {
    const { appId, secret } = await ensureCashfreeConfig();
    const cfEnv = await getCredential('cashfree.mode', 'CASHFREE_ENV') || 'sandbox';
    const baseUrl = cfEnv === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg';
    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            'x-api-version': CASHFREE_API_VERSION,
            'x-client-id': appId,
            'x-client-secret': secret,
            ...extraHeaders,
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new AppError(
            'PAYMENT_ERROR',
            response.status,
            data?.message || data?.error_description || 'Cashfree request failed'
        );
    }
    return data;
};

const refundNotSent = (message) => Object.assign(new AppError('PAYMENT_ERROR', 409, message), { refundNotSent: true });

const normalizeRefundStatus = (status) => {
    const value = String(status || '').toLowerCase();
    if (['succeeded', 'success', 'processed', 'refunded'].includes(value)) return 'succeeded';
    if (['failed', 'failure', 'rejected', 'cancelled', 'canceled'].includes(value)) return 'failed';
    return 'pending';
};

const initiateProviderRefund = async ({ payment, order, refundId, amount, reason }) => {
    const provider = String(payment.provider || '').toLowerCase();
    if (provider === 'razorpay') {
        const paymentId = payment.transactionId;
        if (!paymentId || !paymentId.startsWith('pay_')) throw refundNotSent('The captured Razorpay payment ID is unavailable; refund was not sent.');
        const razorpay = await getRazorpayClient(order?.shippingAddressSnapshot?.downloadSandbox === true);
        const result = await razorpay.payments.refund(paymentId, {
            amount: Math.round(Number(amount) * 100),
            notes: { refund_id: refundId, reason: String(reason || '').slice(0, 200) },
        });
        return { providerRefundId: result.id, status: normalizeRefundStatus(result.status) };
    }
    if (provider === 'stripe') {
        const { secret } = await ensureStripeConfig();
        const stripe = require('stripe')(secret);
        let paymentIntent = payment.transactionId;
        if (paymentIntent?.startsWith('cs_')) {
            const session = await stripe.checkout.sessions.retrieve(paymentIntent, { expand: ['payment_intent'] });
            paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
        }
        if (!paymentIntent?.startsWith('pi_')) throw refundNotSent('The captured Stripe payment intent is unavailable; refund was not sent.');
        const result = await stripe.refunds.create({
            payment_intent: paymentIntent,
            amount: Math.round(Number(amount) * 100),
            metadata: { order_id: String(order.id), refund_id: String(refundId) },
        }, { idempotencyKey: `order-refund-${refundId}` });
        return { providerRefundId: result.id, status: normalizeRefundStatus(result.status) };
    }
    if (provider === 'cashfree') {
        const cashfreeOrderId = payment.metadata?.cashfreeOrderId || payment.transactionId;
        if (!cashfreeOrderId) throw refundNotSent('The Cashfree order ID is unavailable; refund was not sent.');
        const result = await cashfreeRequest(`/orders/${encodeURIComponent(cashfreeOrderId)}/refunds`, {
            method: 'POST',
            headers: { 'x-idempotency-key': String(refundId) },
            body: { refund_id: String(refundId), refund_amount: Number(amount), refund_note: String(reason || '').slice(0, 200) },
        });
        return { providerRefundId: result.cf_refund_id || result.refund_id || String(refundId), status: normalizeRefundStatus(result.refund_status) };
    }
    if (provider === 'payu') {
        const key = await getCredential('payu.key', 'PAYU_MERCHANT_KEY');
        const salt = await getCredential('payu.salt', 'PAYU_MERCHANT_SALT');
        const mode = await getCredential('payu.mode', null) || 'test';
        const payuId = payment.metadata?.payuId;
        if (!key || !salt || !payuId) throw refundNotSent('PayU refund credentials or captured PayU transaction ID are unavailable; refund was not sent.');
        const command = 'cancel_refund_transaction';
        const token = String(refundId).replace(/-/g, '').slice(0, 20);
        const hash = crypto.createHash('sha512').update(`${key}|${command}|${payuId}|${salt}`).digest('hex');
        const body = new URLSearchParams({ key, command, var1: String(payuId), var2: token, var3: Number(amount).toFixed(2), var9: JSON.stringify({ refundDetails: { remarks: String(reason || '').slice(0, 200) } }), hash });
        const endpoint = mode === 'production' ? 'https://info.payu.in/merchant/postservice.php?form=2' : 'https://test.payu.in/merchant/postservice.php?form=2';
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || Number(result.status) !== 1) throw new AppError('PAYMENT_ERROR', response.status || 502, result.msg || 'PayU did not accept the refund request');
        return { providerRefundId: result.request_id || token, status: 'pending' };
    }
    throw refundNotSent(`Refunds are not supported for payment provider "${provider}". Use the provider dashboard and record the refund reference.`);
};

const fetchProviderRefundStatus = async ({ payment, refund }) => {
    const provider = String(payment.provider || '').toLowerCase();
    if (provider === 'stripe') {
        const { secret } = await ensureStripeConfig();
        const stripe = require('stripe')(secret);
        if (refund.providerRefundId) {
            const result = await stripe.refunds.retrieve(refund.providerRefundId);
            return { status: normalizeRefundStatus(result.status), providerRefundId: result.id };
        }
        let intent = payment.transactionId;
        if (intent?.startsWith('cs_')) {
            const session = await stripe.checkout.sessions.retrieve(intent, { expand: ['payment_intent'] });
            intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
        }
        if (!intent?.startsWith('pi_')) return { status: 'pending' };
        const results = await stripe.refunds.list({ payment_intent: intent, limit: 100 });
        const match = results.data.find((item) => item.metadata?.refund_id === refund.id);
        return match ? { status: normalizeRefundStatus(match.status), providerRefundId: match.id } : { status: 'pending' };
    }
    if (provider === 'razorpay') {
        const keyId = await getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID');
        const keySecret = await getCredential('razorpay.keySecret', 'RAZORPAY_KEY_SECRET');
        if (!keyId || !keySecret) throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Razorpay credentials are missing.');
        const endpoint = refund.providerRefundId
            ? `https://api.razorpay.com/v1/refunds/${encodeURIComponent(refund.providerRefundId)}`
            : `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.transactionId)}/refunds`;
        const response = await fetch(endpoint, { headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}` } });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new AppError('PAYMENT_ERROR', response.status, result.error?.description || 'Razorpay refund status could not be fetched');
        const refunds = result.items || [result];
        const match = refunds.find((item) => (refund.providerRefundId && item.id === refund.providerRefundId) || item.notes?.refund_id === refund.id);
        return match ? { status: normalizeRefundStatus(match.status), providerRefundId: match.id } : { status: 'pending' };
    }
    if (provider === 'cashfree') {
        const orderId = payment.metadata?.cashfreeOrderId || payment.transactionId;
        if (!orderId) return { status: 'pending' };
        // The GET route uses the merchant refund ID sent at creation, not
        // Cashfree's separate cf_refund_id stored as the provider reference.
        const refundId = String(refund.id);
        const result = await cashfreeRequest(`/orders/${encodeURIComponent(orderId)}/refunds/${encodeURIComponent(refundId)}`);
        if (result.order_id !== orderId || result.refund_id !== refundId) {
            throw new AppError('PAYMENT_ERROR', 502, 'Cashfree refund lookup returned a different order or refund');
        }
        return { status: normalizeRefundStatus(result.refund_status), providerRefundId: result.cf_refund_id || result.refund_id };
    }
    if (provider === 'payu') {
        const key = await getCredential('payu.key', 'PAYU_MERCHANT_KEY');
        const salt = await getCredential('payu.salt', 'PAYU_MERCHANT_SALT');
        const mode = await getCredential('payu.mode', null) || 'test';
        const payuId = payment.metadata?.payuId;
        if (!key || !salt || !payuId) throw new AppError('PAYMENT_UNAVAILABLE', 503, 'PayU refund credentials or transaction ID are missing.');
        const command = 'getAllRefundsFromTxnIds';
        const hash = crypto.createHash('sha512').update(`${key}|${command}|${payuId}|${salt}`).digest('hex');
        const body = new URLSearchParams({ key, command, var1: String(payuId), hash });
        const endpoint = mode === 'production' ? 'https://info.payu.in/merchant/postservice.php?form=2' : 'https://test.payu.in/merchant/postservice.php?form=2';
        const response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || Number(result.status) !== 1) throw new AppError('PAYMENT_ERROR', response.status || 502, result.msg || 'PayU refund status could not be fetched');
        const flattened = [];
        const visit = (value) => {
            if (Array.isArray(value)) return value.forEach(visit);
            if (!value || typeof value !== 'object') return;
            if (value.request_id || value.RefundToken || value.refund_token) flattened.push(value);
            Object.values(value).forEach(visit);
        };
        visit(result);
        const payuToken = String(refund.id).replace(/-/g, '').slice(0, 20);
        const match = flattened.find((item) => (refund.providerRefundId && String(item.request_id) === String(refund.providerRefundId))
            || String(item.RefundToken || item.refund_token || '') === payuToken);
        return match ? { status: normalizeRefundStatus(match.Status || match.status), providerRefundId: match.request_id || refund.providerRefundId } : { status: 'pending' };
    }
    return { status: 'unsupported' };
};

const getErrorMessage = (error, fallback = 'Unexpected payment provider error') => {
    if (!error) return fallback;
    if (typeof error === 'string') return error;
    return (
        error.message ||
        error.description ||
        error.error?.description ||
        error.error?.message ||
        error.response?.data?.message ||
        error.response?.data?.error_description ||
        fallback
    );
};

const getRazorpayClient = async (sandboxOnly = false) => {
    const keyId     = await getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID');
    const keySecret = await getCredential('razorpay.keySecret', 'RAZORPAY_KEY_SECRET');

    if (sandboxOnly && !/^rzp_test_[A-Za-z0-9]+$/.test(keyId || '')) {
        throw new AppError('DIGITAL_SANDBOX_GATEWAY', 409, 'Configure Razorpay test credentials before running a sandbox order.');
    }

    if (!keyId || !keySecret) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Razorpay configuration missing. Add your Key ID and Secret in Payment Gateways settings.');
    }

    try {
        Razorpay = Razorpay || require('razorpay');
    } catch (error) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Razorpay SDK is not installed');
    }

    // Don't cache client since credentials may change via admin UI
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
};

/**
 * Creates a Razorpay Order
 */
const razorpayDuePaise = (order) => Math.round(Number(order.total) * 100) - (order.giftCardAmountPaise || 0);

const createRazorpayOrder = async (userId, order) => {
    const sandbox = order.shippingAddressSnapshot?.downloadSandbox === true;
    const razorpay = await getRazorpayClient(sandbox);
    const mode = /^rzp_(test|live)_/.exec(razorpay.key_id || '')?.[1];
    const trackOffers = BankOfferService.tracksRazorpay(mode);

    // Read currency from settings, fallback to 'INR'
    const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' } });
    const currency = (currencySetting?.value || 'INR').toUpperCase();

    // Razorpay expects amount in subunits (paise for INR, cents for USD)
    const amountInSubunits = razorpayDuePaise(order);

    const open = async (transaction) => {
        const paymentOptions = { where: { orderId: order.id } };
        if (transaction) {
            Object.assign(paymentOptions, { transaction, lock: transaction.LOCK.UPDATE });
        }
        const existing = transaction ? await Payment.findOne(paymentOptions) : null;
        if (existing?.metadata?.bankOfferReview) {
            throw new AppError('PAYMENT_REVIEW', 409, 'Your payment is under review. Please do not pay again.');
        }
        const previousSnapshot = existing?.metadata?.bankOfferAttempts?.[existing.transactionId];
        const reusableOfferAttempt = previousSnapshot?.mode === mode
            && previousSnapshot?.currency === currency && previousSnapshot?.expectedPaise === amountInSubunits;
        if (existing?.transactionId?.startsWith('order_') && (order.giftCardAmountPaise || reusableOfferAttempt)) {
            return {
                provider: 'razorpay', id: existing.transactionId, amount: amountInSubunits, currency,
                keyId: sandbox ? razorpay.key_id : await getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID'),
            };
        }
        const bankOfferSnapshot = trackOffers
            ? await BankOfferService.snapshotForRazorpay({ order, mode, expectedPaise: amountInSubunits, currency, transaction })
            : null;
        const razorpayOrder = await razorpay.orders.create({
            amount: amountInSubunits,
            currency,
            receipt: order.giftCardAmountPaise ? order.id : `order_rcptid_${order.id}`,
            notes: {
                orderId: order.id,
                ...(userId ? { userId } : {}),
            },
            ...(bankOfferSnapshot?.offers.length ? { offers: bankOfferSnapshot.offers.map(({ id }) => id) } : {}),
        });
        const previous = transaction ? existing : await Payment.findOne(paymentOptions);
        const cartId = await getActiveCartIdForUser(userId);
        const metadata = buildAttemptMetadata(previous, { ...(cartId ? { cartId } : {}) });
        if (bankOfferSnapshot || metadata.bankOfferAttempts) {
            const existingSnapshots = metadata.bankOfferAttempts || {};
            const snapshots = Object.fromEntries((metadata.attempts || [])
                .filter((id) => existingSnapshots[id])
                .map((id) => [id, existingSnapshots[id]]));
            if (bankOfferSnapshot) snapshots[razorpayOrder.id] = bankOfferSnapshot;
            metadata.bankOfferAttempts = snapshots;
        }
        await Payment.upsert({
            orderId: order.id,
            provider: 'razorpay',
            transactionId: razorpayOrder.id,
            amount: transaction ? amountInSubunits / 100 : order.total,
            currency,
            status: 'payment_pending',
            expiresAt: previous?.expiresAt || null,
            metadata,
        }, ...(transaction ? [{ transaction }] : []));

        return {
            provider: 'razorpay',
            id: razorpayOrder.id,
            amount: razorpayOrder.amount,
            currency: razorpayOrder.currency,
            keyId: sandbox ? razorpay.key_id : await getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID'),
        };
    };

    try {
        if (!order.giftCardAmountPaise && !trackOffers) return await open();
        return await sequelize.transaction(async (transaction) => {
            const lockedOrder = await Order.findByPk(order.id, { transaction, lock: transaction.LOCK.UPDATE });
            const payableStatuses = order.giftCardAmountPaise ? ['pending_payment'] : ['pending_payment', 'confirmed', 'on_hold'];
            if (!lockedOrder || !payableStatuses.includes(lockedOrder.status)) {
                throw new AppError('PAYMENT_UNAVAILABLE', 409, 'This order can no longer accept payment.');
            }
            return open(transaction);
        });
    } catch (err) {
        if (err instanceof AppError) throw err;
        throw new AppError('PAYMENT_ERROR', 400, `Razorpay Order Creation Failed: ${getErrorMessage(err)}`);
    }
};

const createCashfreeOrder = async (userId, order) => {
    const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' } });
    const currency = (currencySetting?.value || 'INR').toUpperCase();
    const customer = await User.findByPk(userId, { attributes: ['id', 'firstName', 'lastName', 'email'] });
    const address = order.shippingAddressSnapshot || {};
    const customerName = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ') || address.fullName || 'Customer';
    const digitsOnly = (address.phone || '').replace(/\D/g, '');
    const customerPhone = digitsOnly.length === 10 ? digitsOnly : (digitsOnly.length > 10 ? digitsOnly.slice(-10) : '9999999999');
    const appUrl = process.env.CLIENT_URL?.split(',')?.[0] || process.env.APP_URL || 'http://localhost:3000';
    const apiUrl = process.env.API_PUBLIC_URL || process.env.SERVER_URL || 'http://localhost:5000/api';

    const cashfreeOrderId = `cf_${order.id}_${Date.now()}`;
    const cashfreeOrder = await cashfreeRequest('/orders', {
        method: 'POST',
        body: {
            order_id: cashfreeOrderId,
            order_amount: Number(Number(order.total).toFixed(2)),
            order_currency: currency,
            customer_details: {
                customer_id: userId || order.id,
                customer_name: customerName,
                customer_email: customer?.email || order.guestEmail || undefined,
                customer_phone: customerPhone,
            },
            order_meta: {
                return_url: `${appUrl}/payment/${order.id}?provider=cashfree&order_id=${cashfreeOrderId}`,
                notify_url: `${apiUrl}/payments/webhook/cashfree`,
            },
            order_note: `Order ${order.orderNumber || order.id}`,
        },
    });

    const existingCashfreePayment = await Payment.findOne({ where: { orderId: order.id } });
    const cashfreeCartId = await getActiveCartIdForUser(userId);
    await Payment.upsert({
        orderId: order.id,
        provider: 'cashfree',
        transactionId: cashfreeOrder.order_id,
        amount: order.total,
        currency,
        status: 'payment_pending',
        expiresAt: existingCashfreePayment?.expiresAt || null,
        metadata: buildAttemptMetadata(
            existingCashfreePayment,
            {
                cfOrderId: cashfreeOrder.cf_order_id,
                cashfreeOrderId: cashfreeOrder.order_id,
                orderStatus: cashfreeOrder.order_status,
                ...(cashfreeCartId ? { cartId: cashfreeCartId } : {}),
            }
        ),
    });

    return {
        provider: 'cashfree',
        orderId: cashfreeOrder.order_id,
        paymentSessionId: cashfreeOrder.payment_session_id,
        amount: Math.round(Number(order.total) * 100),
        currency,
        mode: (await getCredential('cashfree.mode', 'CASHFREE_ENV') || 'sandbox') === 'production' ? 'production' : 'sandbox',
    };
};

/**
 * Creates a provider payment order/session.
 */

const ensureStripeConfig = async () => {
    const secret = await getCredential('stripe.secretKey', 'STRIPE_SECRET_KEY');
    if (!secret) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Stripe configuration missing.');
    }
    return { secret };
};

const createStripeOrder = async (userId, order) => {
    const { secret } = await ensureStripeConfig();
    const stripe = require('stripe')(secret);
    const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' } });
    const currency = (currencySetting?.value || 'INR').toLowerCase();
    const amountInSubunits = Math.round(Number(order.total) * 100);
    const appUrl = process.env.CLIENT_URL?.split(',')?.[0] || process.env.APP_URL || 'http://localhost:3000';

    try {
        const session = await stripe.checkout.sessions.create({
            payment_method_types: ['card'],
            line_items: [{
                price_data: {
                    currency: currency,
                    product_data: { name: `Order #${order.orderNumber || order.id}` },
                    unit_amount: amountInSubunits,
                },
                quantity: 1,
            }],
            mode: 'payment',
            success_url: `${appUrl}/payment/${order.id}?provider=stripe&session_id={CHECKOUT_SESSION_ID}`,
            cancel_url: `${appUrl}/payment/failure?orderId=${order.id}`,
            client_reference_id: order.id,
            metadata: { orderId: order.id, ...(userId ? { userId } : {}) }
        });

        const existingStripePayment = await Payment.findOne({ where: { orderId: order.id } });
        const stripeCartId = await getActiveCartIdForUser(userId);
        await Payment.upsert({
            orderId: order.id,
            provider: 'stripe',
            transactionId: session.id,
            amount: order.total,
            currency: currency.toUpperCase(),
            status: 'payment_pending',
            expiresAt: existingStripePayment?.expiresAt || null,
            metadata: buildAttemptMetadata(existingStripePayment, { sessionId: session.id, ...(stripeCartId ? { cartId: stripeCartId } : {}) }),
        });

        return { provider: 'stripe', url: session.url, sessionId: session.id };
    } catch (err) {
        throw new AppError('PAYMENT_ERROR', 400, `Stripe Error: ${err.message}`);
    }
};

const verifyStripePayment = async (owner, orderId, sessionId) => {
    const { secret } = await ensureStripeConfig();
    const stripe = require('stripe')(secret);

    if (!sessionId) throw new AppError('VALIDATION_ERROR', 400, 'Missing Stripe session id');

    const order = await Order.findOne({ where: { id: orderId, ...owner } });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    // Bind session to this order — a `paid` session for another order must not settle this one.
    const sessionOrderId = session.metadata?.orderId || session.client_reference_id;
    if (sessionOrderId && String(sessionOrderId) !== String(order.id)) {
        throw new AppError('PAYMENT_ERROR', 400, 'Stripe session does not belong to this order');
    }
    // Amount binding: Stripe bills in subunits.
    const expectedSubunits = Math.round(Number(order.total) * 100);
    if (session.amount_total != null && Number(session.amount_total) !== expectedSubunits) {
        throw new AppError('PAYMENT_ERROR', 400, 'Stripe session amount does not match order total');
    }
    const stripePayment = await Payment.findOne({ where: { orderId: order.id, provider: 'stripe' } });
    if (stripePayment?.currency && session.currency) {
        if (String(session.currency).toUpperCase() !== String(stripePayment.currency).toUpperCase()) {
            throw new AppError('PAYMENT_ERROR', 400, 'Stripe session currency does not match order');
        }
    }
    if (session.payment_status === 'paid') {
        const settlement = await markOrderPaid({
            orderId: order.id,
            provider: 'stripe',
            transactionId: session.payment_intent || session.id,
            metadata: { sessionId: session.id, paymentStatus: session.payment_status },
        });
        return settlement.lateSettlement
            ? { success: true, status: 'late_settlement', orderCancelled: true, message: 'Payment was captured after this order was cancelled. Contact support for refund handling.' }
            : { success: true, status: 'paid' };
    }
    return { success: false, status: session.payment_status };
};

const handleStripeWebhook = async (rawBody, signature) => {
    const secret = await getCredential('stripe.webhookSecret', 'STRIPE_WEBHOOK_SECRET');
    if (!secret) return { received: true, skipped: true };
    const stripe = require('stripe')(await getCredential('stripe.secretKey', 'STRIPE_SECRET_KEY'));
    
    let event;
    try {
        event = stripe.webhooks.constructEvent(rawBody, signature, secret);
    } catch (err) {
        throw new AppError('VALIDATION_ERROR', 400, `Webhook Error: ${err.message}`);
    }

    const giftSession = event.data.object;
    const giftCards = require('../giftCard/giftCard.service');
    const giftId = giftSession.metadata?.giftCardPurchaseId;
    if (giftId && event.type === 'checkout.session.completed') {
        const payment = require('../giftCard/giftCardGateways').stripeCapture(giftSession);
        if (payment) await giftCards.capture(giftId, payment);
        return { received: true };
    }
    if (giftId && event.type === 'checkout.session.expired') {
        await giftCards.failed(giftId, giftSession.id);
        return { received: true };
    }
    if (event.type === 'charge.dispute.created' && typeof giftSession.payment_intent === 'string'
        && await giftCards.dispute(giftSession.payment_intent, giftSession.id)) {
        return { received: true };
    }

    const eventId = `stripe:${event.id}`;
    return processWebhookEvent(eventId, event.type, async (transaction) => {
        if (event.type === 'checkout.session.completed') {
            const session = event.data.object;
            const orderId = session.metadata?.orderId || session.client_reference_id;
            if (session.payment_status !== 'paid' || !orderId) return { received: true, skipped: true };

            // Amount and currency checks remain inside the same transaction as
            // the event marker and settlement state.
            const webhookOrder = await Order.findByPk(orderId, { transaction });
            if (webhookOrder && session.amount_total != null) {
                const expected = Math.round(Number(webhookOrder.total) * 100);
                if (Number(session.amount_total) !== expected) {
                    logger.error('Stripe webhook amount mismatch', { orderId, expected, received: session.amount_total });
                    return { received: true, skipped: true };
                }
            }
            if (webhookOrder && session.currency) {
                const paymentRow = await Payment.findOne({ where: { orderId, provider: 'stripe' }, transaction });
                if (paymentRow?.currency && String(session.currency).toUpperCase() !== String(paymentRow.currency).toUpperCase()) {
                    logger.error('Stripe webhook currency mismatch', { orderId });
                    return { received: true, skipped: true };
                }
            }
            await markOrderPaid({
                orderId,
                provider: 'stripe',
                transactionId: session.payment_intent || session.id,
                metadata: { sessionId: session.id, paymentStatus: session.payment_status },
                transaction,
            });
        } else if (event.type === 'checkout.session.expired' || event.type === 'payment_intent.payment_failed') {
            const session = event.data.object;
            const orderId = session.metadata?.orderId || session.client_reference_id;
            if (orderId) {
                const order = await Order.findByPk(orderId, { transaction });
                if (order?.status === 'pending_payment') {
                    await markPaymentFailed({ orderId, provider: 'stripe', reason: event.type, transaction });
                }
            }
        }
        return { received: true };
    });
};

const ensurePayUConfig = async () => {
    const key = await getCredential('payu.key', 'PAYU_MERCHANT_KEY');
    const salt = await getCredential('payu.salt', 'PAYU_MERCHANT_SALT');
    if (!key || !salt) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'PayU configuration missing.');
    }
    return { key, salt };
};

const createPayUOrder = async (userId, order) => {
    const { key, salt } = await ensurePayUConfig();
    const customer = await User.findByPk(userId, { attributes: ['id', 'firstName', 'lastName', 'email'] });
    const address = order.shippingAddressSnapshot || {};
    const customerName = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ') || address.fullName || 'Customer';
    const digitsOnly = (address.phone || '').replace(/\D/g, '');
    const phone = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : '9999999999';
    const email = customer?.email || order.guestEmail || 'customer@example.com';
    const txnid = `pu_${order.id}_${Date.now()}`;
    const amount = Number(order.total).toFixed(2);
    const productinfo = `Order ${order.id}`;
    const firstname = customerName.split(' ')[0] || 'Customer';
    const apiUrl = process.env.API_PUBLIC_URL || process.env.SERVER_URL || 'http://localhost:5000/api';
    const surl = `${apiUrl}/payments/payu/return`;
    const furl = `${apiUrl}/payments/payu/return`;
    const hashString = `${key}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|||||||||||${salt}`;
    const hash = crypto.createHash('sha512').update(hashString).digest('hex');
    const mode = await getCredential('payu.mode', null);

    const existingPayUPayment = await Payment.findOne({ where: { orderId: order.id } });
    const payuCartId = await getActiveCartIdForUser(userId);
    await Payment.upsert({
        orderId: order.id,
        provider: 'payu',
        transactionId: txnid,
        amount: order.total,
        currency: 'INR',
        status: 'payment_pending',
        expiresAt: existingPayUPayment?.expiresAt || null,
        metadata: buildAttemptMetadata(existingPayUPayment, { payuTxnId: txnid, ...(payuCartId ? { cartId: payuCartId } : {}) }),
    });

    return {
        provider: 'payu',
        action: mode === 'production' ? 'https://secure.payu.in/_payment' : 'https://test.payu.in/_payment',
        fields: { key, txnid, amount, productinfo, firstname, email, phone, surl, furl, hash }
    };
};

const handlePayUReturn = async (payload) => {
    const { key, salt } = await ensurePayUConfig();
    const { txnid, amount, productinfo, firstname, email, status, hash, mihpayid } = payload || {};
    if (!txnid || !hash) return { success: false, error: 'Missing PayU return data' };
    
    // reverse hash: salt|status|||||||||||email|firstname|productinfo|amount|txnid|key
    const hashString = `${salt}|${status}|||||||||||${email}|${firstname}|${productinfo}|${amount}|${txnid}|${key}`;
    const expectedHash = crypto.createHash('sha512').update(hashString).digest('hex');

    const payment = await Payment.findOne({ where: { provider: 'payu', transactionId: txnid } });
    // Retry orphan: upsert overwrote transactionId, but old id lives in attempts.
    const resolvedPayment = payment || await (async () => {
        const orderIdFromTxn = extractOrderIdFromPayUTxn(txnid);
        if (!orderIdFromTxn) return null;
        const byOrder = await Payment.findOne({ where: { orderId: orderIdFromTxn, provider: 'payu' } });
        const attempts = Array.isArray(byOrder?.metadata?.attempts) ? byOrder.metadata.attempts : [];
        if (byOrder && (byOrder.transactionId === txnid || attempts.includes(txnid))) return byOrder;
        return null;
    })();
    if (!resolvedPayment) return { success: false, error: 'Payment not found' };
    const paymentForPayU = resolvedPayment;

    if (expectedHash === hash && status === 'success') {
        // Amount binding: posted amount must match what we quoted for this txn.
        const postedAmount = Number(amount);
        const quotedAmount = Number(paymentForPayU.amount);
        if (Number.isFinite(postedAmount) && Number.isFinite(quotedAmount) && Number(postedAmount.toFixed(2)) !== Number(quotedAmount.toFixed(2))) {
            return { success: false, orderId: paymentForPayU.orderId, status: 'amount_mismatch' };
        }
        const settlement = await markOrderPaid({
            orderId: paymentForPayU.orderId,
            provider: 'payu',
            transactionId: mihpayid || txnid,
            metadata: { payuTxnId: txnid, payuId: mihpayid, status },
        });
        return settlement.lateSettlement
            ? { success: true, orderId: paymentForPayU.orderId, status: 'late_settlement', orderCancelled: true, message: 'Payment was captured after this order was cancelled. Contact support for refund handling.' }
            : { success: true, orderId: paymentForPayU.orderId, status: 'paid' };
    }
    return { success: false, orderId: paymentForPayU.orderId, status };
};


const checkoutOwner = (userId, guestSessionId) => guestSessionId
    ? { userId: null, guestSessionId, giftCardAmountPaise: { [Op.gt]: 0 } }
    : { userId };

// Keep guest download checkout separate from gift-card and signed-in payments.
// Bind each provider lookup (including the locked retry) to this guest session.
const guestDownloadPayment = async (orderId, guestSessionId, verification = null) => {
    if (!isGuestSessionId(guestSessionId)) throw new AppError('NOT_FOUND', 404, 'Order not found');
    const owner = { userId: null, guestSessionId };
    const order = await Order.findOne({
        attributes: ['id'],
        where: { id: orderId, ...owner },
        include: [{ model: OrderItem, as: 'items', attributes: [], required: true, where: { unlimitedStock: true } }],
    });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    return verification === null
        ? createOrderForOwner(owner, orderId)
        : verifyPaymentForOwner(owner, orderId, verification);
};

const createOrder = (userId, orderId, guestSessionId = null) =>
    createOrderForOwner(checkoutOwner(userId, guestSessionId), orderId);

const createOrderForOwner = async (owner, orderId) => {
    const { userId } = owner;
    const order = await Order.findOne({ where: { id: orderId, ...owner } });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    // Zero-total (100% coupon) online orders never touch a provider.
    // Checked first so free orders placed as `processing/paid_online` return
    // idempotently instead of hitting the pending-only guard below.
    if ((isZeroTotal(order.total) || (order.giftCardAmountPaise && razorpayDuePaise(order) === 0)) && order.paymentMethod !== 'cod') {
        const existingFree = await Payment.findOne({ where: { orderId: order.id } });
        if (existingFree?.status === 'paid_online') {
            return { provider: order.paymentMethod, freeOrder: true, amount: 0, currency: existingFree?.currency || 'INR' };
        }
        if (order.status === 'pending_payment') {
            await markOrderPaid({
                orderId: order.id,
                provider: order.paymentMethod,
                transactionId: existingFree?.transactionId || `free_${order.id}`,
                metadata: { freeOrder: true, settledAt: new Date().toISOString() },
            });
            return { provider: order.paymentMethod, freeOrder: true, amount: 0, currency: existingFree?.currency || 'INR' };
        }
    }
    if (order.status === 'cancelled' || order.status === 'closed') {
        throw new AppError('VALIDATION_ERROR', 400, `Cannot create payment for a ${order.status} order`);
    }
    // Online payments may only be (re)started while the order still awaits payment.
    // Without this, a paid `processing` order could get a fresh `payment_pending`
    // row via upsert, flipping settled state backwards (verified against
    // markOrderPaid which moves pending_payment -> processing).
    if (!['pending_payment', 'confirmed', 'on_hold'].includes(order.status)) {
        throw new AppError('VALIDATION_ERROR', 400, `Cannot create payment for a ${order.status} order`);
    }
    const existingPayment = await Payment.findOne({ where: { orderId: order.id } });
    if (existingPayment && ['paid_online', 'paid_cod', 'refunded', 'partially_refunded'].includes(existingPayment.status)) {
        throw new AppError('VALIDATION_ERROR', 400, `Payment is already ${existingPayment.status} for this order`);
    }

    // Claim a fresh payment attempt before calling the gateway. The reservation
    // expiry job uses this timestamp so it cannot release stock while a retry
    // is opening a new provider session.
    let paymentExpiresAt;
    await sequelize.transaction(async (t) => {
        const lockedOrder = await Order.findOne({ where: { id: order.id, ...owner }, transaction: t, lock: t.LOCK.UPDATE });
        if (!lockedOrder || !['pending_payment', 'confirmed', 'on_hold'].includes(lockedOrder.status)) {
            throw new AppError('VALIDATION_ERROR', 400, 'This order can no longer accept a payment attempt. Please start a new order.');
        }
        const lockedPayment = await Payment.findOne({ where: { orderId: lockedOrder.id }, transaction: t, lock: t.LOCK.UPDATE });
        if (lockedPayment?.metadata?.bankOfferReview) {
            throw new AppError('PAYMENT_REVIEW', 409, 'Your payment is under review. Please do not pay again.');
        }
        if (lockedPayment && ['paid_online', 'paid_cod', 'refunded', 'partially_refunded'].includes(lockedPayment.status)) {
            throw new AppError('VALIDATION_ERROR', 400, `Payment is already ${lockedPayment.status} for this order`);
        }
        const storedAttemptBase = lockedPayment?.status === 'payment_failed'
            ? Date.parse(lockedPayment.metadata?.failedAt || '')
            : Date.parse(lockedPayment?.metadata?.retryStartedAt || '');
        const attemptBase = Number.isFinite(storedAttemptBase) ? storedAttemptBase : new Date(lockedOrder.createdAt).getTime();
        const storedExpiry = Date.parse(lockedPayment?.expiresAt || '');
        const attemptExpired = Number.isFinite(storedExpiry)
            ? Date.now() >= storedExpiry
            : Number.isFinite(attemptBase) && Date.now() >= attemptBase + PAYMENT_RESERVATION_TTL_MS;
        if (attemptExpired) {
            throw new AppError('PAYMENT_EXPIRED', 410, 'This payment window has expired. Start a new checkout to reserve the items again.');
        }
        const attemptStartedAt = new Date().toISOString();
        paymentExpiresAt = new Date(Date.now() + PAYMENT_RESERVATION_TTL_MS);
        if (lockedPayment) {
            await lockedPayment.update({
                status: 'payment_pending',
                expiresAt: paymentExpiresAt,
                metadata: { ...(lockedPayment.metadata || {}), retryStartedAt: attemptStartedAt },
            }, { transaction: t });
        } else {
            const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' }, transaction: t });
            await Payment.create({
                orderId: lockedOrder.id,
                provider: lockedOrder.paymentMethod,
                amount: lockedOrder.giftCardAmountPaise ? razorpayDuePaise(lockedOrder) / 100 : lockedOrder.total,
                currency: (currencySetting?.value || 'INR').toUpperCase(),
                status: 'payment_pending',
                expiresAt: paymentExpiresAt,
                metadata: { retryStartedAt: attemptStartedAt },
            }, { transaction: t });
        }
    });

    if (order.paymentMethod === 'razorpay') {
        return { ...(await createRazorpayOrder(userId, order)), expiresAt: paymentExpiresAt.toISOString() };
    }
    if (order.paymentMethod === 'cashfree') {
        return { ...(await createCashfreeOrder(userId, order)), expiresAt: paymentExpiresAt.toISOString() };
    }
    if (order.paymentMethod === 'stripe') {
        return { ...(await createStripeOrder(userId, order)), expiresAt: paymentExpiresAt.toISOString() };
    }
    if (order.paymentMethod === 'payu') {
        return { ...(await createPayUOrder(userId, order)), expiresAt: paymentExpiresAt.toISOString() };
    }

    throw new AppError('PAYMENT_UNAVAILABLE', 503, `${order.paymentMethod} payment is not connected yet`);
};

/**
 * Verifies Razorpay Signature
 */
const verifyRazorpayPayment = (userId, orderId, paymentData, guestSessionId = null) =>
    verifyRazorpayForOwner(checkoutOwner(userId, guestSessionId), orderId, paymentData);

const verifyRazorpayForOwner = async (owner, orderId, paymentData) => {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = paymentData || {};

    const keySecret = await getCredential('razorpay.keySecret', 'RAZORPAY_KEY_SECRET');
    if (!keySecret) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Razorpay configuration missing');
    }

    if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
        throw new AppError('VALIDATION_ERROR', 400, 'Missing payment verification data');
    }

    const order = await Order.findOne({ where: { id: orderId, ...owner } });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    if (order.paymentMethod !== 'razorpay') {
        throw new AppError('VALIDATION_ERROR', 400, 'This order is not a Razorpay order');
    }

    const payment = await Payment.findOne({ where: { orderId: order.id, provider: 'razorpay' } });
    if (!payment) throw new AppError('NOT_FOUND', 404, 'Payment record not found for this order');
    if (payment.status === 'paid_online' || (order.giftCardAmountPaise && ['refunded', 'partially_refunded'].includes(payment.status))) {
        return payment.metadata?.lateSettlement
            ? { success: true, status: 'late_settlement', orderCancelled: true }
            : { success: true };
    }
    // Bind the verification to the provider order created for THIS order.
    // Without this, a signature from a cheap order could replay against an
    // expensive order (same key secret signs both).
    const previousAttempts = Array.isArray(payment.metadata?.attempts) ? payment.metadata.attempts : [];
    if (payment.transactionId !== razorpay_order_id && !previousAttempts.includes(razorpay_order_id)) {
        throw new AppError('PAYMENT_ERROR', 400, 'Payment order mismatch for this order');
    }

    const body = razorpay_order_id + "|" + razorpay_payment_id;
    const expectedSignature = crypto
        .createHmac("sha256", keySecret)
        .update(body.toString())
        .digest("hex");

    if (expectedSignature !== razorpay_signature) {
        throw new AppError('PAYMENT_ERROR', 400, 'Invalid payment signature');
    }

    // A signature proves this payment was created by Razorpay; it does not
    // prove that the captured amount and currency match this order.
    let settlementEvidence;
    try {
        const razorpay = await getRazorpayClient(order.shippingAddressSnapshot?.downloadSandbox === true);
        const providerPayment = await fetchRazorpayPayment(razorpay, razorpay_payment_id, Boolean(payment.metadata?.bankOfferAttempts?.[razorpay_order_id]));
        if (providerPayment?.id !== razorpay_payment_id) {
            throw new AppError('PAYMENT_ERROR', 400, 'Razorpay payment ID does not match the verification request');
        }
        settlementEvidence = await verifyRazorpayCapture(providerPayment, { order, payment, expectedOrderId: razorpay_order_id });
    } catch (err) {
        if (err instanceof AppError) throw err;
        // Provider fetch failed (network/SDK). Fail closed with provider detail
        // rather than marking paid on signature alone.
        throw new AppError('PAYMENT_ERROR', 400, `Razorpay verification failed: ${getErrorMessage(err)}`);
    }
    if (settlementEvidence.review) {
        throw new AppError('PAYMENT_REVIEW', 409, 'Your payment was captured and is under review. Please do not pay again.');
    }

    const settlement = await markOrderPaid({
        orderId: order.id,
        provider: 'razorpay',
        transactionId: razorpay_payment_id,
        metadata: { razorpay_order_id, ...settlementEvidence.metadata },
    });

    return settlement.lateSettlement
        ? { success: true, status: 'late_settlement', orderCancelled: true, message: 'Payment was captured after this order was cancelled. Contact support for refund handling.' }
        : { success: true, status: 'paid' };
};

const fetchRazorpayPayment = (razorpay, paymentId, expandOffers) => {
    if (!expandOffers) return razorpay.payments.fetch(paymentId);
    // The installed SDK helper serializes a nested expand parameter.
    return razorpay.api.get({ url: `/payments/${encodeURIComponent(paymentId)}`, data: { 'expand[]': 'offers' } });
};

const validateRazorpayPayment = (providerPayment, { order, payment, expectedOrderId }) => {
    if (!providerPayment?.id || !providerPayment?.order_id || !providerPayment?.amount || !providerPayment?.currency) {
        throw new AppError('PAYMENT_ERROR', 400, 'Razorpay returned incomplete payment details');
    }
    if (expectedOrderId && providerPayment.order_id !== expectedOrderId) {
        throw new AppError('PAYMENT_ERROR', 400, 'Razorpay payment does not belong to this order');
    }
    const snapshot = payment.metadata?.bankOfferAttempts?.[expectedOrderId];
    const expectedCurrency = snapshot?.currency || payment.currency;
    if (String(providerPayment.status || '').toLowerCase() !== 'captured') {
        throw new AppError('PAYMENT_ERROR', 400, `Razorpay payment is ${providerPayment.status || 'not captured'}`);
    }
    const capturedPaise = Number(providerPayment.amount_captured ?? providerPayment.amount);
    if (!Number.isSafeInteger(capturedPaise) || capturedPaise <= 0) {
        throw new AppError('PAYMENT_ERROR', 400, 'Invalid Razorpay capture amount');
    }
    if (String(providerPayment.currency).toUpperCase() !== String(expectedCurrency).toUpperCase()) {
        if (snapshot) return { capturedPaise, review: 'Captured currency does not match order' };
        throw new AppError('PAYMENT_ERROR', 400, 'Razorpay payment currency does not match order');
    }
    if (snapshot) return { capturedPaise, ...BankOfferService.reconcileRazorpay(snapshot, providerPayment, capturedPaise) };
    if (capturedPaise !== razorpayDuePaise(order)) {
        throw new AppError('PAYMENT_ERROR', 400, 'Razorpay payment amount does not match order total');
    }
    return {};
};

const verifyRazorpayCapture = async (providerPayment, context) => {
    const result = validateRazorpayPayment(providerPayment, context);
    if (!result.review) {
        return {
            metadata: result.bankOffer
                ? { bankOffer: result.bankOffer }
                : {},
        };
    }

    const { order } = context;
    await sequelize.transaction(async (transaction) => {
        await Order.findByPk(order.id, { transaction, lock: transaction.LOCK.UPDATE });
        const payment = await Payment.findOne({
            where: { orderId: order.id, provider: 'razorpay' }, transaction, lock: transaction.LOCK.UPDATE,
        });
        if (!payment) return;
        const existingReview = payment.metadata?.bankOfferReview;
        if (existingReview || ['paid_online', 'refunded', 'partially_refunded'].includes(payment.status)) {
            if (existingReview?.providerPaymentId !== providerPayment.id && payment.transactionId !== providerPayment.id) {
                logger.error('Additional Razorpay capture requires payment reconciliation', {
                    orderId: order.id,
                    providerOrderId: providerPayment.order_id,
                    providerPaymentId: providerPayment.id,
                    capturedPaise: result.capturedPaise,
                    currency: providerPayment.currency,
                    reason: result.review,
                });
            }
            return;
        }
        const bankOfferReview = {
            reason: result.review,
            providerOrderId: providerPayment.order_id,
            providerPaymentId: providerPayment.id,
            capturedPaise: result.capturedPaise,
            currency: providerPayment.currency,
        };
        await payment.update({ metadata: { ...payment.metadata, bankOfferReview } }, { transaction });
        await OrderStatusHistory.create({
            orderId: order.id, entityType: 'Payment', entityId: payment.id, statusGroup: 'payment',
            fromStatus: payment.status, toStatus: payment.status, changedBy: null, metadata: { bankOfferReview },
        }, { transaction });
    });
    return { review: true };
};

const resolveBankOfferReview = async (orderId, userId) => {
    const payment = await Payment.findOne({ where: { orderId, provider: 'razorpay' } });
    const review = payment?.metadata?.bankOfferReview;
    if (!review) throw new AppError('NOT_FOUND', 404, 'No bank-offer payment is under review.');
    const razorpay = await getRazorpayClient();
    const refunded = await razorpay.payments.fetch(review.providerPaymentId);
    if (refunded?.id !== review.providerPaymentId || refunded.order_id !== review.providerOrderId
        || refunded.status !== 'refunded' || Number(refunded.amount_refunded) !== review.capturedPaise
        || String(refunded.currency).toUpperCase() !== String(review.currency).toUpperCase()) {
        throw new AppError('PAYMENT_REVIEW', 409, 'Razorpay has not confirmed a full refund for this capture.');
    }
    return sequelize.transaction(async (transaction) => {
        await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
        const locked = await Payment.findOne({ where: { id: payment.id }, transaction, lock: transaction.LOCK.UPDATE });
        if (locked?.metadata?.bankOfferReview?.providerPaymentId !== review.providerPaymentId) {
            throw new AppError('PAYMENT_REVIEW', 409, 'The payment review has changed. Reload the order.');
        }
        const metadata = buildAttemptMetadata(locked);
        delete metadata.bankOfferReview;
        await locked.update({ transactionId: null, metadata }, { transaction });
        await OrderStatusHistory.create({
            orderId, entityType: 'Payment', entityId: payment.id, statusGroup: 'payment',
            fromStatus: payment.status, toStatus: locked.status, changedBy: userId,
            metadata: { bankOfferReviewRefunded: review },
        }, { transaction });
        return { success: true };
    });
};

const markOrderPaid = async ({ orderId, provider, transactionId, metadata = {}, transaction = null }) => {
    let sendOrderPlacedNotification = false;
    let notificationPayload = null;
    let lateSettlement = false;

    const applySettlement = async (t) => {
        const lockedOrder = await Order.findByPk(orderId, {
            transaction: t,
            lock: t.LOCK.UPDATE,
        });

        if (!lockedOrder) {
            throw new AppError('NOT_FOUND', 404, 'Order not found');
        }

        const previousOrderStatus = lockedOrder.status;
        const shouldFinalizePendingOrder = lockedOrder.status === 'pending_payment';
        const payment = await Payment.findOne({
            where: { orderId: lockedOrder.id, provider },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });
        if (payment?.metadata?.bankOfferReview) {
            throw new AppError('PAYMENT_REVIEW', 409, 'A captured payment is under review for this order.');
        }
        const paymentAttemptExpired = Boolean(payment?.expiresAt && new Date(payment.expiresAt).getTime() <= Date.now());
        const previousPaymentStatus = payment?.status;
        const paymentWasAlreadyPaid = previousPaymentStatus === 'paid_online';
        const refundedPayment = ['refunded', 'partially_refunded'].includes(payment?.status);
        const previousCaptureId = payment?.metadata?.cfPaymentId;
        const incomingCaptureId = metadata.cfPaymentId;
        const distinctCapture = Boolean((transactionId && payment?.transactionId && transactionId !== payment.transactionId)
            || (provider === 'cashfree' && previousCaptureId && incomingCaptureId && String(previousCaptureId) !== String(incomingCaptureId)));
        if (refundedPayment || (paymentWasAlreadyPaid && distinctCapture)) {
            lateSettlement = Boolean(payment.metadata?.lateSettlement);
            if (distinctCapture) {
                logger.error('Different capture reported for settled payment; reconcile with provider', {
                    orderId, provider, transactionId, recordedTransactionId: payment.transactionId,
                    incomingCaptureId, recordedCaptureId: previousCaptureId,
                });
            }
            return;
        }
        // A browser verification can settle Cashfree before its webhook arrives.
        // Record the first known capture identifier without reopening the order.
        if (paymentWasAlreadyPaid && provider === 'cashfree' && incomingCaptureId && !previousCaptureId) {
            await payment.update({ metadata: { ...payment.metadata, cfPaymentId: incomingCaptureId } }, { transaction: t });
        }
        if (['pending_payment', 'confirmed', 'on_hold'].includes(lockedOrder.status)) {
            if (lockedOrder.giftCardAmountPaise) {
                await require('../giftCard/giftCard.service').settle(lockedOrder.id, 'captured', t);
            }
            await lockedOrder.update({ status: 'processing' }, { transaction: t });
        }
        lateSettlement = !paymentWasAlreadyPaid && ['cancelled', 'closed'].includes(previousOrderStatus);

        if (payment && payment.status !== 'paid_online') {
            const lateSettlementMetadata = lateSettlement ? {
                detectedAt: new Date().toISOString(),
                reason: `payment_captured_after_order_${previousOrderStatus}`,
                previousOrderStatus,
                paymentExpiresAt: payment.expiresAt ? new Date(payment.expiresAt).toISOString() : null,
                actionRequired: previousOrderStatus === 'cancelled'
                    ? 'Review captured funds and issue a refund if appropriate. Do not fulfill this order.'
                    : 'Review this capture against prior payment records. Do not reopen or duplicate fulfillment.',
            } : null;
            await payment.update({
                status: 'paid_online',
                ...(metadata.bankOffer ? { amount: metadata.bankOffer.capturedPaise / 100 } : {}),
                expiresAt: null,
                transactionId: transactionId || payment.transactionId,
                metadata: {
                    ...(payment.metadata || {}),
                    ...metadata,
                    ...(paymentAttemptExpired ? {
                        settlementObservedAfterAttemptExpiry: true,
                        expiredPaymentAttemptAt: new Date(payment.expiresAt).toISOString(),
                    } : {}),
                    ...(lateSettlementMetadata ? { lateSettlement: lateSettlementMetadata } : {}),
                },
            }, { transaction: t });
            // Late money (e.g. delayed webhook) on a cancelled/closed order is
            // recorded as paid so it can be refunded, but the order must not
            // silently flip — surface it for ops.
            if (['cancelled', 'closed'].includes(previousOrderStatus)) {
                logger.error('Payment captured for non-payable order', {
                    orderId: lockedOrder.id,
                    provider,
                    previousOrderStatus,
                    transactionId,
                });
                await OrderStatusHistory.create({
                    orderId: lockedOrder.id,
                    entityType: 'Payment',
                    entityId: payment.id,
                    statusGroup: 'payment',
                    fromStatus: previousPaymentStatus,
                    toStatus: 'paid_online',
                    changedBy: null,
                    metadata: { lateSettlement: true, previousOrderStatus, provider, transactionId },
                }, { transaction: t });
            }
        }

        if (shouldFinalizePendingOrder && !paymentWasAlreadyPaid) {
            await OrderStatusHistory.create({
                orderId: lockedOrder.id,
                entityType: 'Order',
                entityId: lockedOrder.id,
                statusGroup: 'order',
                fromStatus: previousOrderStatus,
                toStatus: 'processing',
                changedBy: lockedOrder.userId,
                metadata: { paymentProvider: provider, paymentCaptured: true },
            }, { transaction: t });

            await OrderHistory.create({
                orderId: lockedOrder.id,
                eventType: 'order_placed',
                description: 'Payment completed successfully. Order was placed successfully.',
                actorId: lockedOrder.userId,
                actorType: 'customer',
                metadata: { paymentProvider: provider, transactionId },
            }, { transaction: t });

            const appliedCouponIds = Array.from(new Set(
                (Array.isArray(lockedOrder.appliedDiscounts) ? lockedOrder.appliedDiscounts : [])
                    .map((item) => item.couponId)
                    .filter(Boolean)
            ));

            if (appliedCouponIds.length > 0) {
                const existingCoupons = await Coupon.findAll({
                    where: { id: { [Op.in]: appliedCouponIds } },
                    attributes: ['id'],
                    transaction: t,
                });
                const validCouponIds = existingCoupons.map((c) => c.id);

                if (validCouponIds.length > 0) {
                    const existingUsages = await CouponUsage.findAll({
                        where: { orderId: lockedOrder.id, couponId: { [Op.in]: validCouponIds } },
                        attributes: ['couponId'],
                        transaction: t,
                    });

                    const recordedCouponIds = new Set(existingUsages.map(({ couponId }) => couponId));
                    const missingCouponIds = validCouponIds.filter((id) => !recordedCouponIds.has(id));
                    if (missingCouponIds.length > 0) {
                        await CouponUsage.bulkCreate(
                            missingCouponIds.map((couponId) => ({
                                couponId,
                                userId: lockedOrder.userId,
                                guestSessionId: lockedOrder.userId ? null : lockedOrder.guestSessionId,
                                orderId: lockedOrder.id,
                            })),
                            { transaction: t }
                        );
                        await Coupon.update(
                            { usedCount: sequelize.literal('used_count + 1') },
                            { where: { id: { [Op.in]: missingCouponIds } }, transaction: t }
                        );
                    }
                }
            }

            sendOrderPlacedNotification = true;
            notificationPayload = {
                orderId: lockedOrder.id,
                orderNumber: lockedOrder.orderNumber,
                orderDate: lockedOrder.createdAt,
                paymentMethod: lockedOrder.paymentMethod,
                total: metadata.bankOffer ? metadata.bankOffer.capturedPaise / 100 : lockedOrder.total,
                userId: lockedOrder.userId,
            };
        }

        if (!lateSettlement && payment?.status === 'paid_online' && lockedOrder.shippingAddressSnapshot?.downloadOnly) {
            await require('../order/order.service').syncOrderClosureIfComplete(lockedOrder, t);
        }

        if (previousOrderStatus === lockedOrder.status && previousPaymentStatus === payment?.status) return;

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: null,
                    action: ACTIONS.STATUS_CHANGE,
                    entity: ENTITIES.PAYMENT,
                    entityId: payment?.id || transactionId || orderId,
                    changes: {
                        source: metadata.freeOrder ? 'system' : 'payment_provider',
                        customerId: lockedOrder.userId,
                        orderId: lockedOrder.id,
                        orderStatus: { before: previousOrderStatus, after: lockedOrder.status },
                        paymentStatus: { before: previousPaymentStatus ?? null, after: payment?.status ?? null },
                        provider,
                        transactionId,
                    },
                }, t);
            }
        } catch (err) {
            logger.error('Payment status audit log failed', {
                orderId,
                provider,
                errorMessage: err.message,
            });
        }
    };
    if (transaction) await applySettlement(transaction);
    else await sequelize.transaction(applySettlement);

    const sendNotification = async () => {
      if (!sendOrderPlacedNotification || !notificationPayload) return;
        try {
            const user = await User.findByPk(notificationPayload.userId, {
                include: [{ model: UserProfile, as: 'profile', required: false }],
            });
            if (NotificationService?.sendToUser) {
                await NotificationService.sendToUser(
                    'order_placed',
                    ['email', 'sms', 'whatsapp'],
                    user,
                    {
                        orderNumber: notificationPayload.orderNumber,
                        orderDate: notificationPayload.orderDate,
                        paymentMethod: notificationPayload.paymentMethod,
                        total: notificationPayload.total,
                        firstName: user?.firstName || 'Customer',
                    },
                    notificationPayload.orderId
                );
            }
        } catch (err) {
            logger.error('Failed to send order placement notifications after payment', {
                orderId: notificationPayload.orderId,
                error: err.message,
            });
        }
    };
    if (transaction) transaction.afterCommit(sendNotification);
    else await sendNotification();
    return { lateSettlement };
};

const verifyCashfreePayment = async (owner, orderId) => {
    const order = await Order.findOne({ where: { id: orderId, ...owner } });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    if (order.paymentMethod !== 'cashfree') {
        throw new AppError('VALIDATION_ERROR', 400, 'This order is not a Cashfree order');
    }

    const payment = await Payment.findOne({ where: { orderId, provider: 'cashfree' } });
    if (!payment) throw new AppError('NOT_FOUND', 404, 'Payment record not found for this order');
    if (payment.status === 'paid_online') return { success: true, status: 'paid' };
    // Retry orphan: the latest transactionId may be unpaid while an older
    // attempt (in metadata.attempts) was actually paid. Check all candidates.
    const candidates = candidateCashfreeIds(payment);
    if (candidates.length === 0) candidates.push(`cf_${order.id}`);
    let lastStatus = 'pending';
    for (const cashfreeOrderId of candidates) {
        const cashfreeOrder = await cashfreeRequest(`/orders/${encodeURIComponent(cashfreeOrderId)}`);

        // Amount binding when the provider echoes it back.
        if (cashfreeOrder.order_amount != null) {
            const providerAmount = Number(Number(cashfreeOrder.order_amount).toFixed(2));
            const orderAmount = Number(Number(order.total).toFixed(2));
            if (providerAmount !== orderAmount) {
                throw new AppError('PAYMENT_ERROR', 400, 'Cashfree order amount does not match order total');
            }
        }
        if (payment.currency && cashfreeOrder.order_currency) {
            if (String(cashfreeOrder.order_currency).toUpperCase() !== String(payment.currency).toUpperCase()) {
                throw new AppError('PAYMENT_ERROR', 400, 'Cashfree order currency does not match order');
            }
        }
        lastStatus = cashfreeOrder.order_status || lastStatus;
        if (cashfreeOrder.order_status === 'PAID') {
            const settlement = await markOrderPaid({
                orderId: order.id,
                provider: 'cashfree',
                transactionId: cashfreeOrder.order_id,
                metadata: {
                    cashfreeOrderId: cashfreeOrder.order_id,
                    cfOrderId: cashfreeOrder.cf_order_id,
                    orderStatus: cashfreeOrder.order_status,
                    verifiedAt: new Date().toISOString(),
                },
            });
            return settlement.lateSettlement
                ? { success: true, status: 'late_settlement', orderCancelled: true, message: 'Payment was captured after this order was cancelled. Contact support for refund handling.' }
                : { success: true, status: 'paid' };
        }
    }

    return { success: false, status: lastStatus || 'pending' };
};

const parseRawJsonBody = (rawBody) => {
    if (Buffer.isBuffer(rawBody)) {
        return JSON.parse(rawBody.toString('utf8'));
    }
    if (typeof rawBody === 'string') {
        return JSON.parse(rawBody);
    }
    return rawBody;
};

const handleCashfreeWebhook = async (rawBody, headers = {}) => {
    const { secret } = await ensureCashfreeConfig();
    const signature = headers['x-webhook-signature'];
    const timestamp = headers['x-webhook-timestamp'];
    const rawPayload = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');

    if (!signature || !timestamp || !rawPayload) {
        throw new AppError('VALIDATION_ERROR', 400, 'Missing Cashfree webhook signature data');
    }

    const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(`${timestamp}${rawPayload}`)
        .digest('base64');

    if (expectedSignature !== signature) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid Cashfree webhook signature');
    }

    const payload = parseRawJsonBody(rawPayload);
    const eventType = payload?.type || payload?.event_type || 'cashfree.webhook';
    const orderEntity = payload?.data?.order || payload?.order || {};
    const paymentEntity = payload?.data?.payment || payload?.payment || {};
    const cashfreeOrderId = orderEntity.order_id || payload?.order_id || paymentEntity.order_id;
    const cashfreePaymentId = paymentEntity.cf_payment_id || paymentEntity.payment_id || payload?.cf_payment_id;
    const eventId = `cashfree:${eventType}:${cashfreePaymentId || cashfreeOrderId || timestamp}`;

    if (!cashfreeOrderId) {
        return { received: true, skipped: true };
    }

    const orderStatus = orderEntity.order_status || payload?.order_status;
    const paymentStatus = paymentEntity.payment_status || payload?.payment_status;

    if (String(cashfreeOrderId).startsWith('gift_')) {
        if (paymentStatus === 'SUCCESS' || orderStatus === 'PAID') {
            const giftCards = require('../giftCard/giftCard.service');
            const purchase = await giftCards.purchaseForProviderOrder(cashfreeOrderId);
            const { payment } = await require('../giftCard/giftCardGateways').inspect(cashfreeOrderId);
            if (!purchase || !payment) throw new AppError('PAYMENT_ERROR', 503, 'Gift card payment is awaiting confirmation.');
            await giftCards.capture(purchase.id, payment);
        }
        return { received: true };
    }

    return processWebhookEvent(eventId, eventType, async (transaction) => {
        if (orderStatus === 'PAID' || paymentStatus === 'SUCCESS') {
            let payment = await Payment.findOne({
                where: { provider: 'cashfree', transactionId: cashfreeOrderId },
                transaction,
            });
            // Retry orphan fallback: superseded ids live in metadata.attempts.
            if (!payment) {
                const orderIdFromCf = extractOrderIdFromCashfreeId(cashfreeOrderId);
                if (orderIdFromCf) {
                    const byOrder = await Payment.findOne({
                        where: { orderId: orderIdFromCf, provider: 'cashfree' },
                        transaction,
                    });
                    const attempts = Array.isArray(byOrder?.metadata?.attempts) ? byOrder.metadata.attempts : [];
                    if (byOrder && (byOrder.transactionId === cashfreeOrderId || attempts.includes(cashfreeOrderId))) {
                        payment = byOrder;
                    }
                }
            }

            if (!payment) {
                throw new AppError('PAYMENT_ERROR', 503, 'Cashfree payment does not match a local order yet');
            }
            const providerOrder = await cashfreeRequest(`/orders/${encodeURIComponent(cashfreeOrderId)}`);
            if (providerOrder.order_id !== cashfreeOrderId || providerOrder.order_status !== 'PAID') {
                throw new AppError('PAYMENT_ERROR', 503, 'Cashfree order settlement is not confirmed');
            }
            const order = await Order.findByPk(payment.orderId, { transaction, lock: transaction.LOCK.UPDATE });
            if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
            if (providerOrder.order_amount == null || !Number.isFinite(Number(providerOrder.order_amount))
                || Math.round(Number(providerOrder.order_amount) * 100) !== Math.round(Number(order.total) * 100)
                || !providerOrder.order_currency || !payment.currency
                || String(providerOrder.order_currency).toUpperCase() !== String(payment.currency).toUpperCase()) {
                throw new AppError('PAYMENT_ERROR', 400, 'Cashfree order amount or currency does not match');
            }
            await markOrderPaid({
                orderId: payment.orderId,
                provider: 'cashfree',
                transactionId: cashfreeOrderId,
                metadata: {
                    ...(payment.metadata || {}),
                    cashfreeOrderId,
                    cfPaymentId: cashfreePaymentId,
                    orderStatus,
                    paymentStatus,
                    webhookEventType: eventType,
                    webhookAt: new Date().toISOString(),
                },
                transaction,
            });
        } else if (orderStatus === 'FAILED' || paymentStatus === 'FAILED') {
            // Record terminal failure so the order does not sit in limbo; the
            // reservation-timeout job still owns inventory/coupon release.
            const failed = await Payment.findOne({
                where: { provider: 'cashfree', transactionId: cashfreeOrderId },
                transaction,
            });
            if (failed && !['paid_online', 'refunded', 'partially_refunded'].includes(failed.status)) {
                const failedOrder = await Order.findByPk(failed.orderId, { transaction });
                if (failedOrder?.status === 'pending_payment') {
                    await markPaymentFailed({
                        orderId: failed.orderId,
                        provider: 'cashfree',
                        reason: orderStatus === 'FAILED' ? 'Cashfree payment failed' : 'Cashfree payment was declined',
                        transaction,
                    });
                } else if (!failedOrder) {
                    throw new AppError('PAYMENT_ERROR', 503, 'Cashfree webhook order is not available yet');
                } else {
                    await failed.update({
                        status: 'payment_failed',
                        metadata: { ...(failed.metadata || {}), orderStatus, paymentStatus, failedAt: new Date().toISOString() },
                    }, { transaction });
                }
            }
        }
        return { received: true };
    });
};

const verifyPayment = (userId, orderId, paymentData) =>
    verifyPaymentForOwner({ userId }, orderId, paymentData);

const verifyPaymentForOwner = async (owner, orderId, paymentData) => {
    const order = await Order.findOne({ where: { id: orderId, ...owner } });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

    if (order.paymentMethod === 'cashfree') {
        return verifyCashfreePayment(owner, orderId);
    }
    if (order.paymentMethod === 'stripe') {
        return verifyStripePayment(owner, orderId, paymentData?.session_id);
    }

    // Default to Razorpay
    return verifyRazorpayForOwner(owner, orderId, paymentData || {});
};

const handleWebhook = async (rawOrParsedBody, signature) => {
    // Razorpay Webhook — try DB first, then env
    const secret = await getCredential('razorpay.webhookSecret', 'RAZORPAY_WEBHOOK_SECRET');

    if (!secret) {
        throw new AppError('PAYMENT_UNAVAILABLE', 503, 'Razorpay webhook configuration missing');
    }

    // Razorpay signs the exact raw request bytes. Re-stringifying parsed JSON
    // (different key order/whitespace) breaks verification, so verify over raw.
    const rawString = Buffer.isBuffer(rawOrParsedBody)
        ? rawOrParsedBody.toString('utf8')
        : typeof rawOrParsedBody === 'string'
            ? rawOrParsedBody
            : JSON.stringify(rawOrParsedBody);
    const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(rawString)
        .digest('hex');

    if (expectedSignature !== signature) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid webhook signature');
    }

    const payload = Buffer.isBuffer(rawOrParsedBody)
        ? JSON.parse(rawOrParsedBody.toString('utf8'))
        : typeof rawOrParsedBody === 'string'
            ? JSON.parse(rawOrParsedBody)
            : rawOrParsedBody;
    const event = payload.event;
    const dispute = payload.payload?.dispute?.entity;
    if (event === 'payment.dispute.created' && dispute?.payment_id && dispute.id) {
        await require('../giftCard/giftCard.service').dispute(dispute.payment_id, dispute.id);
    }
    if (await require('../digitalDownload/downloadDispute').handleRazorpayDispute(event, dispute)) {
        return { received: true };
    }
    const paymentEntity = payload.payload?.payment?.entity;
    const paymentId = paymentEntity?.id;

    if (!paymentId) {
        // Malformed payload — acknowledge without processing
        return { received: true, skipped: true };
    }

    let capturedOrderId = null;
    let captureMetadata = {};
    let failedOrderId = null;
    if (event === 'payment.captured') {
        try {
            const razorpay = await getRazorpayClient();
            let providerPayment = await razorpay.payments.fetch(paymentId);
            if (String(providerPayment?.status || '').toLowerCase() !== 'captured') {
                throw new AppError('PAYMENT_ERROR', 400, 'Razorpay has not confirmed this payment as captured');
            }
            const giftCards = require('../giftCard/giftCard.service');
            const giftPurchaseId = providerPayment.notes?.giftCardPurchaseId || paymentEntity.notes?.giftCardPurchaseId
                || (!paymentEntity.notes?.orderId && (await giftCards.purchaseForProviderOrder(providerPayment.order_id))?.id);
            if (giftPurchaseId) {
                await giftCards.capture(giftPurchaseId, providerPayment);
                return { received: true };
            }
            const noteOrderId = paymentEntity.notes?.orderId;
            if (!noteOrderId) throw new AppError('PAYMENT_ERROR', 400, 'Razorpay webhook has no local order reference');
            const payment = await Payment.findOne({ where: { provider: 'razorpay', orderId: noteOrderId } });
            if (!payment) throw new AppError('PAYMENT_ERROR', 404, 'No local Razorpay payment matches this provider order');
            const order = await Order.findByPk(payment.orderId);
            if (!order || order.paymentMethod !== 'razorpay') {
                throw new AppError('PAYMENT_ERROR', 404, 'No matching Razorpay checkout order exists');
            }
            const knownProviderOrderIds = [payment.transactionId, ...(Array.isArray(payment.metadata?.attempts) ? payment.metadata.attempts : [])];
            if (!knownProviderOrderIds.includes(providerPayment.order_id)) {
                throw new AppError('PAYMENT_ERROR', 400, 'Razorpay provider order is not a recorded attempt for this checkout');
            }
            if (String(noteOrderId) !== String(order.id)) {
                throw new AppError('PAYMENT_ERROR', 400, 'Razorpay webhook order reference does not match this payment');
            }
            const expectedOrderId = providerPayment.order_id;
            if (payment.metadata?.bankOfferAttempts?.[expectedOrderId]) {
                providerPayment = await fetchRazorpayPayment(razorpay, paymentId, true);
            }
            if (providerPayment?.id !== paymentId) {
                throw new AppError('PAYMENT_ERROR', 400, 'Razorpay payment ID does not match the webhook');
            }
            const evidence = await verifyRazorpayCapture(providerPayment, { order, payment, expectedOrderId });
            if (evidence.review) return { received: true, paymentReview: true };
            captureMetadata = evidence.metadata;
            capturedOrderId = order.id;
        } catch (err) {
            if (err instanceof AppError) throw err;
            throw new AppError('PAYMENT_ERROR', 503, `Could not verify Razorpay webhook payment: ${getErrorMessage(err)}`);
        }
    } else if (event === 'payment.failed') {
        const giftCards = require('../giftCard/giftCard.service');
        const purchaseId = paymentEntity.notes?.giftCardPurchaseId || (!paymentEntity.notes?.orderId && paymentEntity.order_id
            && (await giftCards.purchaseForProviderOrder(paymentEntity.order_id))?.id);
        if (purchaseId) {
            await giftCards.failed(purchaseId, paymentEntity.order_id);
            return { received: true };
        }
        failedOrderId = paymentEntity.notes?.orderId || null;
    }

    // Dedupe per event+payment: `payment.authorized` then `payment.captured`
    // share the same payment id and must not shadow each other.
    const providerEventId = payload.id ? String(payload.id) : `${event}:${paymentId}`;
    const razorpayEventId = `razorpay:${providerEventId}`;

    return processWebhookEvent(razorpayEventId, event, async (transaction) => {
        if (capturedOrderId) {
            await markOrderPaid({
                orderId: capturedOrderId,
                provider: 'razorpay',
                transactionId: paymentEntity.id,
                metadata: { webhookEvent: event, ...captureMetadata },
                transaction,
            });
        } else if (failedOrderId) {
            const order = await Order.findByPk(failedOrderId, { transaction });
            if (order?.status === 'pending_payment') {
                await markPaymentFailed({
                    orderId: failedOrderId,
                    provider: 'razorpay',
                    reason: paymentEntity.error_description || 'payment.failed webhook',
                    transaction,
                });
            }
        }
        return { received: true };
    });
};

const markPaymentFailed = async ({ orderId, provider, reason, transaction = null }) => {
    const applyFailure = async (t) => {
        const order = await Order.findByPk(orderId, { transaction: t, lock: t.LOCK.UPDATE });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        if (order.status !== 'pending_payment') {
            throw new AppError('VALIDATION_ERROR', 400, `Cannot mark a ${order.status} order as failed`);
        }
        const payment = await Payment.findOne({ where: { orderId, provider }, transaction: t, lock: t.LOCK.UPDATE });
        if (!payment) throw new AppError('NOT_FOUND', 404, 'Payment record not found');
        if (payment.metadata?.bankOfferReview) {
            throw new AppError('PAYMENT_REVIEW', 409, 'A captured payment is under review for this order.');
        }
        if (['paid_online', 'paid_cod', 'refunded'].includes(payment.status)) {
            throw new AppError('VALIDATION_ERROR', 400, `Cannot fail a ${payment.status} payment`);
        }
        await payment.update({
            status: 'payment_failed',
            expiresAt: new Date(Date.now() + PAYMENT_RESERVATION_TTL_MS),
            metadata: { ...(payment.metadata || {}), failureReason: reason || null, failedAt: new Date().toISOString() },
        }, { transaction: t });
        await OrderStatusHistory.create({
            orderId: order.id, entityType: 'Payment', entityId: payment.id,
            statusGroup: 'payment', fromStatus: payment.status, toStatus: 'payment_failed',
            changedBy: order.userId, metadata: { reason: reason || null, provider },
        }, { transaction: t });
        return { success: true, orderId, status: 'payment_failed' };
    };
    const result = transaction ? await applyFailure(transaction) : await sequelize.transaction(applyFailure);
    const sendFailureNotifications = async () => {
      try {
        const order = await Order.findByPk(orderId);
        const payment = await Payment.findOne({ where: { orderId, provider } });
        const user = order?.userId ? await User.findByPk(order.userId) : null;
        const variables = {
            customer_name: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Customer',
            customer_email: user?.email || '',
            order_number: order?.orderNumber || orderId,
            order_date: order?.createdAt,
            order_id: orderId,
            order_total: order?.total,
            payment_method: order?.paymentMethod || provider,
            failure_reason: reason || payment?.metadata?.failureReason || 'Payment was declined',
            notification_event_id: payment ? `${payment.id}:${payment.metadata?.failedAt || ''}` : null,
        };
        if (user?.email) {
            await NotificationService.send('payment_failed_customer', user.email, variables, user.id, orderId);
        }
        await NotificationService.sendToAdmins('admin_order_failed', ['email'], variables, orderId);
      } catch (error) {
        logger.error('Failed to queue payment failure notifications', { orderId, errorMessage: error.message });
      }
    };
    if (transaction) transaction.afterCommit(sendFailureNotifications);
    else await sendFailureNotifications();
    return result;
};

const money = (value) => Number(Number(value || 0).toFixed(2));

const isCodPaymentCollectable = (payment, order) => {
    if (['pending_cod', 'pending'].includes(payment.status)) return true;
    if (['refunded', 'partially_refunded'].includes(payment.status)) {
        const refundedAmount = money(payment.metadata?.refundedAmount);
        const orderTotal = money(order.total);
        return orderTotal > 0 && refundedAmount < orderTotal;
    }
    return false;
};

const getCodCollectionState = async (orderId, transaction) => {
    const [orderItems, shipments] = await Promise.all([
        OrderItem.findAll({
            where: { orderId },
            attributes: ['id', 'quantity', 'total'],
            transaction,
        }),
        Shipment.findAll({
            where: { orderId },
            attributes: ['id', 'status'],
            include: [{ model: ShipmentItem, as: 'items' }],
            transaction,
        }),
    ]);

    const totalQuantity = orderItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const deliveredByItem = shipments
        .filter((shipment) => shipment.status === 'delivered')
        .flatMap((shipment) => shipment.items || [])
        .reduce((map, item) => {
            map[item.orderItemId] = (map[item.orderItemId] || 0) + Number(item.quantity || 0);
            return map;
        }, {});
    const deliveredQuantity = Object.values(deliveredByItem).reduce((sum, qty) => sum + qty, 0);

    const deliveredItemsAmount = orderItems.reduce((sum, item) => {
        const orderedQty = Number(item.quantity || 0);
        if (orderedQty <= 0) return sum;
        const deliveredQty = Math.min(Number(deliveredByItem[item.id] || 0), orderedQty);
        return sum + (Number(item.total || 0) * (deliveredQty / orderedQty));
    }, 0);
    const allDelivered = totalQuantity > 0 && deliveredQuantity >= totalQuantity;

    return {
        allDelivered,
        deliveredQuantity,
        totalQuantity,
        deliveredItemsAmount: money(deliveredItemsAmount),
    };
};

/**
 * Records cash collected for a COD order (admin action).
 * Partial deliveries keep payment pending_cod; final full collection marks paid_cod.
 */
const confirmCodPayment = async (actingUserId, orderId, payload = {}) => {
    return sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, {
            transaction: t,
            lock: t.LOCK.UPDATE,
        });

        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        if (order.paymentMethod !== 'cod') {
            throw new AppError('VALIDATION_ERROR', 400, 'This order is not a COD order');
        }
        if (!['processing', 'ready_for_shipment'].includes(order.status)) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                `Cannot confirm COD collection for a ${order.status} order`
            );
        }

        const previousStatus = order.status;

        const payment = await Payment.findOne({
            where: { orderId, provider: 'cod' },
            transaction: t,
            lock: t.LOCK.UPDATE,
        });

        if (!payment) {
            throw new AppError('NOT_FOUND', 404, 'COD payment record not found for this order');
        }

        const previousPaymentStatus = payment.status;
        if (!isCodPaymentCollectable(payment, order)) {
            throw new AppError('VALIDATION_ERROR', 400, `Cannot confirm COD from ${payment.status} payment state`);
        }

        const collectionState = await getCodCollectionState(orderId, t);
        if (collectionState.deliveredQuantity <= 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'COD can be collected only after at least one shipment is delivered');
        }

        const metadata = payment.metadata || {};
        const previouslyCollected = money(metadata.codCollectedAmount || 0);
        const orderTotal = money(order.total);
        const remainingTotal = money(orderTotal - previouslyCollected);
        const maxCollectableNow = remainingTotal;

        if (maxCollectableNow <= 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'This COD order has no remaining amount to collect');
        }

        const requestedAmount = payload.amount === undefined || payload.amount === null || payload.amount === ''
            ? maxCollectableNow
            : money(payload.amount);
        if (requestedAmount <= 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'COD collection amount must be greater than zero');
        }
        if (requestedAmount > maxCollectableNow) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                `COD collection cannot exceed the remaining balance of ${maxCollectableNow.toFixed(2)}`
            );
        }

        const nextCollectedAmount = money(previouslyCollected + requestedAmount);
        const fullyCollected = nextCollectedAmount >= orderTotal;
        const nextPaymentStatus = fullyCollected ? 'paid_cod' : 'pending_cod';

        if (payment) {
            await payment.update({
                status: nextPaymentStatus,
                amount: orderTotal,
                metadata: {
                    ...metadata,
                    codCollectedAmount: nextCollectedAmount,
                    codDueAmount: money(orderTotal - nextCollectedAmount),
                    codDeliveredItemsAmount: collectionState.deliveredItemsAmount,
                    lastCollectedAmount: requestedAmount,
                    lastCollectedBy: actingUserId,
                    lastCollectedAt: new Date().toISOString(),
                    confirmedBy: fullyCollected ? actingUserId : metadata.confirmedBy,
                    confirmedAt: fullyCollected ? new Date().toISOString() : metadata.confirmedAt,
                },
            }, { transaction: t });
        }

        await OrderStatusHistory.create({
            orderId: order.id,
            entityType: 'Payment',
            entityId: payment.id,
            statusGroup: 'payment',
            fromStatus: previousPaymentStatus,
            toStatus: nextPaymentStatus,
            changedBy: actingUserId,
            metadata: {
                adminAction: 'confirm_cod_payment',
                collectedAmount: requestedAmount,
                totalCollectedAmount: nextCollectedAmount,
                partial: !fullyCollected,
            },
        }, { transaction: t });

        await OrderHistory.create({
            orderId: order.id,
            eventType: 'payment',
            description: fullyCollected
                ? 'COD payment was fully collected.'
                : `Partial COD payment of ${requestedAmount.toFixed(2)} was collected.`,
            actorId: actingUserId,
            actorType: 'admin',
            metadata: {
                paymentStatus: nextPaymentStatus,
                collectedAmount: requestedAmount,
                totalCollectedAmount: nextCollectedAmount,
            },
        }, { transaction: t });

        if (fullyCollected && collectionState.allDelivered && ['processing', 'ready_for_shipment'].includes(order.status)) {
            await order.update({ status: 'closed' }, { transaction: t });
            await OrderStatusHistory.create({
                orderId: order.id,
                entityType: 'Order',
                entityId: order.id,
                statusGroup: 'order',
                fromStatus: previousStatus,
                toStatus: 'closed',
                changedBy: actingUserId,
                metadata: { derived: true, reason: 'cod_paid_and_all_shipments_delivered' },
            }, { transaction: t });
            await OrderHistory.create({
                orderId: order.id,
                eventType: 'status_changed',
                description: 'Order was closed automatically after COD collection and delivery completion.',
                actorId: actingUserId,
                actorType: 'admin',
                metadata: { previousStatus, paymentStatus: 'paid_cod' },
            }, { transaction: t });
        }

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                action: ACTIONS.STATUS_CHANGE,
                entity: ENTITIES.PAYMENT,
                entityId: payment?.id || orderId,
                changes: {
                    orderStatus: { before: previousStatus, after: order.status },
                    paymentStatus: { before: previousPaymentStatus, after: nextPaymentStatus },
                    collectedAmount: { before: previouslyCollected, after: nextCollectedAmount },
                },
            }, t);
            }
        } catch (err) {
            logger.error('COD confirmation audit log failed', { actingUserId, orderId, errorMessage: err.message });
        }

        return {
            success: true,
            orderId,
            status: order.status,
            paymentStatus: nextPaymentStatus,
            collectedAmount: nextCollectedAmount,
            dueAmount: money(orderTotal - nextCollectedAmount),
        };
    });
};

// ─── Gateway Status ──────────────────────────────────────────────────────────
// Returns connection status for each gateway WITHOUT exposing the actual keys.
const { keyMode, verifyKeys } = require('./razorpayCredentials');

const verifySavedRazorpay = async () => {
    const [id, secret] = await Promise.all([
        getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID'),
        getCredential('razorpay.keySecret', 'RAZORPAY_KEY_SECRET'),
    ]);
    return verifyKeys(id, secret);
};

const getGatewayStatuses = async () => {
    const [rzpKeyId, rzpSecret, rzpWebhook, rzpMode,
           cfAppId, cfSecret, cfMode,
           stripeSecret, stripePublic, stripeWebhook,
           payuKey, payuSalt, payuMode] = await Promise.all([
        getCredential('razorpay.keyId', 'RAZORPAY_KEY_ID'),
        getCredential('razorpay.keySecret', 'RAZORPAY_KEY_SECRET'),
        getCredential('razorpay.webhookSecret', 'RAZORPAY_WEBHOOK_SECRET'),
        getCredential('razorpay.mode', null),
        getCredential('cashfree.appId', 'CASHFREE_APP_ID'),
        getCredential('cashfree.secretKey', 'CASHFREE_SECRET_KEY'),
        getCredential('cashfree.mode', 'CASHFREE_ENV'),
        getCredential('stripe.secretKey', 'STRIPE_SECRET_KEY'),
        getCredential('stripe.publishableKey', 'VITE_STRIPE_PUBLIC_KEY'),
        getCredential('stripe.webhookSecret', 'STRIPE_WEBHOOK_SECRET'),
        getCredential('payu.key', 'PAYU_MERCHANT_KEY'),
        getCredential('payu.salt', 'PAYU_MERCHANT_SALT'),
        getCredential('payu.mode', null),
    ]);

    // Helper: mask a key for display ('rzp_live_abc...xyz' → 'rzp_live_abc•••xyz')
    const mask = (val) => {
        if (!val || val.length < 8) return null;
        return val.slice(0, 8) + '•••' + val.slice(-4);
    };

    return [
        {
            id: 'razorpay',
            name: 'Razorpay',
            description: 'UPI, Credit/Debit Cards, Netbanking, Wallets & EMI',
            connected: Boolean(rzpKeyId && rzpSecret),
            mode: keyMode(rzpKeyId) || rzpMode || 'test',
            maskedKey: mask(rzpKeyId),
            hasWebhookSecret: Boolean(rzpWebhook),
            fields: [
                { key: 'razorpay.keyId',        label: 'Key ID',         placeholder: 'rzp_live_…', envFallback: 'RAZORPAY_KEY_ID' },
                { key: 'razorpay.keySecret',    label: 'Key Secret',     placeholder: '••••••••', secret: true, envFallback: 'RAZORPAY_KEY_SECRET' },
                { key: 'razorpay.webhookSecret',label: 'Webhook Secret', placeholder: '••••••••', secret: true, envFallback: 'RAZORPAY_WEBHOOK_SECRET' },
            ],
        },
        {
            id: 'cashfree',
            name: 'Cashfree',
            description: 'UPI, Cards, Netbanking & Wallets — popular in India',
            connected: Boolean(cfAppId && cfSecret),
            mode: cfMode || 'sandbox',
            maskedKey: mask(cfAppId),
            hasWebhookSecret: true,
            fields: [
                { key: 'cashfree.appId',    label: 'App ID',      placeholder: 'Your Cashfree App ID', envFallback: 'CASHFREE_APP_ID' },
                { key: 'cashfree.secretKey',label: 'Secret Key',  placeholder: '••••••••', secret: true, envFallback: 'CASHFREE_SECRET_KEY' },
                { key: 'cashfree.mode',     label: 'Mode',        type: 'select', options: ['sandbox', 'production'] },
            ],
        },
        {
            id: 'stripe',
            name: 'Stripe',
            description: 'Cards, Apple Pay, Google Pay & 135+ currencies worldwide',
            connected: Boolean(stripeSecret && stripePublic),
            mode: stripeSecret?.startsWith('sk_live') ? 'live' : 'test',
            maskedKey: mask(stripePublic),
            hasWebhookSecret: Boolean(stripeWebhook),
            fields: [
                { key: 'stripe.publishableKey', label: 'Publishable Key', placeholder: 'pk_live_…', envFallback: 'VITE_STRIPE_PUBLIC_KEY' },
                { key: 'stripe.secretKey',      label: 'Secret Key',      placeholder: 'sk_live_…', secret: true, envFallback: 'STRIPE_SECRET_KEY' },
                { key: 'stripe.webhookSecret',  label: 'Webhook Secret',  placeholder: 'whsec_…', secret: true, envFallback: 'STRIPE_WEBHOOK_SECRET' },
            ],
            
        },
        {
            id: 'payu',
            name: 'PayU',
            description: 'Cards, UPI, Netbanking & Wallets — widely used in India',
            connected: Boolean(payuKey && payuSalt),
            mode: payuMode || 'test',
            maskedKey: mask(payuKey),
            hasWebhookSecret: false,
            fields: [
                { key: 'payu.key',  label: 'Merchant Key',  placeholder: 'Your PayU Key', envFallback: 'PAYU_MERCHANT_KEY' },
                { key: 'payu.salt', label: 'Merchant Salt', placeholder: '••••••••', secret: true, envFallback: 'PAYU_MERCHANT_SALT' },
                { key: 'payu.mode', label: 'Mode',          type: 'select', options: ['test', 'production'] },
            ],
            
        },
        {
            id: 'cod',
            name: 'Cash on Delivery',
            description: 'Accept payment at the door — no API keys required',
            connected: true, // always available
            mode: null,
            maskedKey: null,
            hasWebhookSecret: false,
            fields: [], // no credentials needed
        },
    ];
};

// ─── Save Gateway Credentials ────────────────────────────────────────────────
// Saves credentials for a single gateway to the settings DB.
// Never touches env vars — purely DB-driven.
const saveGatewayCredentials = async (gatewayId, credentials, actingUserId) => {
    const ALLOWED_GATEWAYS = ['razorpay', 'cashfree', 'stripe', 'payu'];
    if (!ALLOWED_GATEWAYS.includes(gatewayId)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid gateway ID');
    }

    // credentials is { 'razorpay.keyId': 'rzp_…', 'razorpay.keySecret': '…', … }
    // Validate all keys belong to this gateway
    const entries = Object.entries(credentials).filter(([k]) => k.startsWith(`${gatewayId}.`));
    if (entries.length === 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'No credentials provided');
    }

    if (gatewayId === 'razorpay' && entries.some(([key]) => ['razorpay.keyId', 'razorpay.keySecret'].includes(key))) {
        const id = credentials['razorpay.keyId'];
        const secret = credentials['razorpay.keySecret'];
        if (typeof id !== 'string' || typeof secret !== 'string') {
            throw new AppError('VALIDATION_ERROR', 400, 'Update the Razorpay Key ID and Key Secret together.');
        }
        await verifyKeys(id.trim(), secret.trim());
    }

    await sequelize.transaction(async (t) => {
        for (const [key, value] of entries) {
            if (value === null || value === undefined || String(value).trim() === '') {
                // Delete the setting to revert to env var fallback
                await Setting.destroy({ where: { group: 'gateway_credentials', key }, transaction: t });
            } else {
                const encryptedValue = encrypt(String(value).trim());
                await Setting.upsert(
                    { group: 'gateway_credentials', key, value: encryptedValue, updatedBy: actingUserId },
                    { conflictFields: ['group', 'key'], transaction: t }
                );
            }
        }

        try {
            if (AuditService?.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: ACTIONS.UPDATE,
                    entity: ENTITIES.SETTING,
                    entityId: `gateway:${gatewayId}`,
                    changes: { gateway: gatewayId, keysUpdated: entries.map(([k]) => k) },
                }, t);
            }
        } catch (err) {
            logger.error('Gateway credential audit log failed', { gatewayId, errorMessage: err.message });
        }
    });

    return { success: true, gateway: gatewayId };
};

module.exports = { cashfreeRequest, verifySavedRazorpay, guestDownloadPayment, verifyRazorpayPayment, getCredential, getRazorpayClient, createOrder, verifyPayment, handleWebhook, handleCashfreeWebhook, handleStripeWebhook, handlePayUReturn, markPaymentFailed, markOrderPaid, confirmCodPayment, getGatewayStatuses, saveGatewayCredentials, initiateProviderRefund, fetchProviderRefundStatus, resolveBankOfferReview };
