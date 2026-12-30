'use strict';
const { auditLog } = require('../audit/audit.middleware');

const router = require('express').Router();
const Joi = require('joi');
const { createHash, timingSafeEqual } = require('node:crypto');
const { success } = require('../../utils/response');
const { validate } = require('../../middleware/validate.middleware');
const { createLimiter, webhookLimiter } = require('../../middleware/rateLimiter.middleware');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const { featureGate } = require('../../middleware/featureGate.middleware');
const AppError = require('../../utils/AppError');
const service = require('./giftCard.service');
const designs = require('../../../../shared/gift-cards/designs.json');

const limit = createLimiter(15, 30, 'Too many gift card requests. Try again later.', { prefix: 'gift-cards' });
const { isGuestSessionId } = require('../../utils/guestSession');
const statusLimit = createLimiter(1, 30, 'Too many status requests.', { prefix: 'gift-card-status' });
const admin = (permission) => [authenticate, featureGate('checkout'), authorizePermissions(permission)];
const endpoint = (handler) => async (req, res, next) => {
    try {
        res.set('Cache-Control', 'no-store');
        return success(res, await handler(req));
    } catch (error) { next(error); }
};
const email = Joi.string().trim().lowercase().email().max(254);
const id = Joi.string().uuid().required();
const amount = Joi.number().integer().min(1).max(1000000);

const authenticateBounce = (req, res, next) => {
    const secret = process.env.GIFT_CARD_BOUNCE_WEBHOOK_SECRET;
    if (!secret || secret.length < 32) return next(new AppError('NOT_FOUND', 404, 'Webhook is unavailable.'));
    const hash = (value) => createHash('sha256').update(value).digest();
    if (!timingSafeEqual(hash(req.get('authorization') || ''), hash('Bearer ' + secret))) {
        return next(new AppError('UNAUTHORIZED', 401, 'Webhook authentication failed.'));
    }
    next();
};
router.post('/delivery-bounce', authenticateBounce, webhookLimiter, validate(Joi.object({
    messageId: Joi.string().trim().max(512).required(),
})), endpoint(async (req) => {
    await service.recordBounce(req.validated.messageId);
    return { received: true };
}));
router.post('/admin/issue', ...admin(PERMISSIONS.GIFT_CARDS_ISSUE), featureGate('giftCards'),
    validate(Joi.object({
        id, amount: amount.required(), recipientEmail: email.required(),
        message: Joi.string().trim().max(500).allow('').default(''),
        reason: Joi.string().trim().min(3).max(250).required(),
    })), endpoint((req) => service.issueManually({ ...req.validated, actor: req.user.id }, { ipAddress: req.ip, userAgent: req.get('user-agent') })));

const promoCode = Joi.string().trim().uppercase().pattern(/^[A-Z0-9-]{3,32}$/);
router.get('/my-purchases', authenticate, validate(Joi.object({
    offset: Joi.number().integer().min(0).max(100000).default(0),
}), 'query'), endpoint(req => {
    if (!req.user.emailVerified) throw new AppError('BUYER_EMAIL_VERIFICATION_REQUIRED', 403, 'Verify your account email to see your gift card purchases.');
    return service.listPurchases(req.user.email, req.query.offset);
}));
router.post('/promo-quote', limit, featureGate('giftCards'), validate(Joi.object({
    amount: amount.required(), promoCode: promoCode.required(),
})), endpoint(req => service.pricePurchase(req.validated.amount, req.validated.promoCode)));
router.get('/admin/promos', ...admin(PERMISSIONS.GIFT_CARDS_READ), endpoint(() =>
    service.query('SELECT code, percent_off, active FROM gift_card_promos ORDER BY code')));
router.put('/admin/promos', ...admin(PERMISSIONS.GIFT_CARDS_MANAGE), validate(Joi.object({
    code: promoCode.required(), percentOff: Joi.number().integer().min(1).max(90).required(), active: Joi.boolean().required(),
})), auditLog('GiftCardPromo', { entityId: () => '1', changes: req => ({ percentOff: req.validated.percentOff, active: req.validated.active }) }),
endpoint(req => service.one(`INSERT INTO gift_card_promos (code, percent_off, active)
    VALUES ($code, $percentOff, $active) ON CONFLICT (code) DO UPDATE
    SET percent_off = EXCLUDED.percent_off, active = EXCLUDED.active
    RETURNING code, percent_off, active`, req.validated)));

router.get('/policy', endpoint(() => service.getPolicy()));
router.post('/purchases', limit, featureGate('payments'), featureGate('giftCards'), validate(Joi.object({
    amount: amount.required(), buyerEmail: email.required(), recipientEmail: email.required(),
    promoCode, expectedPaidAmount: Joi.number().integer().positive(),
    provider: Joi.string().valid('razorpay', 'stripe', 'cashfree').default('razorpay'),
    buyerPhone: Joi.string().pattern(/^[6-9][0-9]{9}$/).when('provider', { is: Joi.valid('cashfree').required(), then: Joi.required(), otherwise: Joi.forbidden() }),
    design: Joi.string().valid(...Object.keys(designs)).default('classic'),
    senderName: Joi.string().trim().max(100).allow('').default(''),
    message: Joi.string().trim().max(500).allow('').default(''),
    expectedValidityDays: Joi.number().integer().allow(null).required(),
    deliveryDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow('', null),
})), endpoint((req) => service.purchase(req.validated)));
const purchaseAccess = Joi.object({ id, token: Joi.string().hex().length(64).required() });
router.post('/status', statusLimit, validate(purchaseAccess),
    endpoint((req) => service.purchaseStatus(req.validated.id, req.validated.token)));
router.post('/resume', limit, featureGate('checkout'), validate(purchaseAccess), endpoint((req) => service.resume(req.validated)));
router.post('/verify', limit, validate(purchaseAccess.keys({
    paymentId: Joi.string().pattern(/^pay_[A-Za-z0-9]+$/).max(80).required(),
})), endpoint((req) => service.verify(req.validated)));
const guestSession = (req) => {
    const session = req.headers['x-session-id'] || req.cookies?.sessionId;
    if (!isGuestSessionId(session)) throw new AppError('UNAUTHORIZED', 401, 'A valid guest checkout session is required.');
    return session;
};
router.post('/guest-payment', limit, featureGate('payments'), featureGate('guestCheckout'),
    validate(Joi.object({ orderId: id })),
    endpoint((req) => require('../payment/payment.service').createOrder(null, req.validated.orderId, guestSession(req))));
router.post('/guest-verify/:id', limit, featureGate('payments'), featureGate('guestCheckout'),
    validate(Joi.object({ id }), 'params'),
    validate(require('../payment/payment.validation').verifyPaymentSchema),
    endpoint((req) => require('../payment/payment.service').verifyRazorpayPayment(null, req.params.id, req.validated, guestSession(req))));
router.post('/balance', limit, featureGate('checkout'), validate(Joi.object({ code: Joi.string().hex().length(36).required() })),
    endpoint(async (req) => {
        const card = await service.findCard(req.validated.code);
        return { available: card.balance - card.held, suffix: card.suffix };
    }));
router.get('/admin/policy', ...admin(PERMISSIONS.GIFT_CARDS_READ), endpoint(() => service.getPolicy({ admin: true })));
router.put('/admin/policy', ...admin(PERMISSIONS.GIFT_CARDS_MANAGE), validate(Joi.object({
    enabled: Joi.boolean().required(), minimum: amount.required(),
    maximum: amount.min(Joi.ref('minimum')).required(),
    validityDays: Joi.number().integer().min(1).max(36500).allow(null).required(),
})), auditLog('GiftCardPolicy', { entityId: () => '1', changes: (req) => req.validated }), endpoint((req) => service.one(`UPDATE gift_card_policy SET enabled = $enabled, minimum = $minimum,
    maximum = $maximum, validity_days = $validityDays WHERE id = 1 RETURNING *`, req.validated)));
router.get('/admin/health', ...admin(PERMISSIONS.GIFT_CARDS_READ), endpoint(() => service.one(`SELECT
    (SELECT count(*)::int FROM gift_card_purchases p WHERE captured_at IS NOT NULL AND NOT EXISTS
        (SELECT 1 FROM gift_cards c WHERE c.purchase_id = p.id)) AS missing_issuance,
    (SELECT count(*)::int FROM gift_card_deliveries d JOIN gift_cards c ON c.purchase_id = d.purchase_id
        AND NOT c.revoked AND NOT c.suspended WHERE d.status = 'pending' AND d.due_at < now() - interval '5 minutes') AS overdue_delivery,
    (SELECT count(*)::int FROM gift_card_deliveries WHERE status IN ('failed', 'bounced')) AS delivery_review,
    (SELECT count(*)::int FROM gift_card_purchases WHERE refund_status IN ('failed', 'pending')) AS refund_review,
    (SELECT count(*)::int FROM gift_cards c WHERE c.balance <> (SELECT COALESCE(sum(balance_delta), 0)
        FROM gift_card_ledger WHERE card_id = c.id) OR c.held <> (SELECT COALESCE(sum(hold_delta), 0)
        FROM gift_card_ledger WHERE card_id = c.id)) AS ledger_discrepancies`)));
router.get('/admin/cards', ...admin(PERMISSIONS.GIFT_CARDS_READ), validate(Joi.object({
    search: Joi.string().trim().max(36).pattern(/^[0-9a-f-]+$/i).allow('').default(''),
}), 'query'), endpoint((req) => service.query(`SELECT p.id, p.amount, coalesce(p.paid_amount, p.amount) AS paid_amount, p.issued_manually, p.captured_at, p.failed_at, p.refund_status, p.provider_refund, p.provider_order, p.due_at,
    c.id AS card_id, c.suffix, c.balance, c.held, c.expires_at, c.suspended, d.status AS delivery_status, d.attempts AS delivery_attempts, d.sent_at,
    (p.provider_payment IS NOT NULL AND p.refund_status IS NULL AND c.balance = p.amount AND c.held = 0
        AND NOT EXISTS (SELECT 1 FROM gift_card_ledger l WHERE l.card_id = c.id AND l.kind IN ('capture', 'replace'))) AS refundable
    FROM gift_card_purchases p LEFT JOIN gift_cards c ON c.purchase_id = p.id AND NOT c.revoked
    LEFT JOIN gift_card_deliveries d ON d.purchase_id = p.id AND d.kind = 'recipient'
    WHERE $search = '' OR p.id::text ILIKE '%' || $search || '%' OR c.suffix ILIKE '%' || $search || '%'
    ORDER BY p.created_at DESC LIMIT 100`, { search: req.query.search })));
router.get('/admin/card/:id', ...admin(PERMISSIONS.GIFT_CARDS_READ), validate(Joi.object({ id }), 'params'), endpoint((req) => service.query(
    'SELECT kind, reference, balance_delta, hold_delta, actor_id, reason, created_at FROM gift_card_ledger WHERE card_id = $id ORDER BY id',
    { id: req.params.id })));
router.get('/admin/reconciliation', ...admin(PERMISSIONS.GIFT_CARDS_READ), endpoint(() => service.query(`SELECT c.id, c.suffix, c.balance, c.held, p.id AS purchase_id, p.amount AS purchase_amount, p.issued_manually,
    p.provider_payment, p.captured_at, p.refund_status, p.provider_refund,
    c.revoked, c.expires_at, SUM(l.balance_delta)::integer AS ledger_balance, SUM(l.hold_delta)::integer AS ledger_held,
    COALESCE(SUM(-l.balance_delta) FILTER (WHERE l.kind = 'capture'), 0)::integer AS redeemed,
    COALESCE(SUM(l.balance_delta) FILTER (WHERE l.kind = 'refund'), 0)::integer AS restored
    FROM gift_cards c JOIN gift_card_purchases p ON c.purchase_id = p.id
    LEFT JOIN gift_card_ledger l ON c.id = l.card_id GROUP BY c.id, p.id ORDER BY c.id`)));
router.post('/recipient', limit, validate(purchaseAccess.keys({ recipientEmail: email.required() })),
    endpoint((req) => service.changeDelivery(req.validated)));
router.post('/admin/delivery', ...admin(PERMISSIONS.GIFT_CARDS_MANAGE), validate(Joi.object({
    id, recipientEmail: email, reason: Joi.string().trim().min(3).max(250).required(),
})), auditLog('GiftCardPurchase', { action: 'UPDATE', entityId: (req) => req.validated.id, changes: () => ({ operation: 'change_delivery' }) }), endpoint((req) => service.changeDelivery({ ...req.validated, actor: req.user.id })));
router.post('/admin/refund', ...admin(PERMISSIONS.GIFT_CARDS_REFUND), validate(Joi.object({
    id, reason: Joi.string().trim().min(3).max(250).required(),
})), auditLog('GiftCardPurchase', { action: 'STATUS_CHANGE', entityId: (req) => req.validated.id, changes: () => ({ operation: 'refund_requested' }) }), endpoint((req) => service.refundPurchase({ ...req.validated, actor: req.user.id })));
router.post('/admin/suspension', ...admin(PERMISSIONS.GIFT_CARDS_MANAGE), validate(Joi.object({
    id, suspended: Joi.boolean().required(), reason: Joi.string().trim().min(3).max(250).required(),
})), auditLog('GiftCard', { action: 'STATUS_CHANGE', entityId: (req) => req.validated.id, changes: (req) => ({ suspended: req.validated.suspended }) }), endpoint(async (req) => {
    const { sequelize } = require('../index');
    return sequelize.transaction(async (transaction) => {
        const card = await service.one('UPDATE gift_cards SET suspended = $suspended WHERE id = $id AND NOT revoked RETURNING id',
            { id: req.validated.id, suspended: req.validated.suspended }, transaction);
        if (!card) throw new AppError('NOT_FOUND', 404, 'Gift card not found.');
        await service.entry(card.id, req.validated.suspended ? 'suspend' : 'resume',
            require('node:crypto').randomUUID(), 0, 0, transaction, req.user.id, req.validated.reason);
        return card;
    });
}));

module.exports = router;
