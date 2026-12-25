'use strict';
const router = require('express').Router();
const paymentController = require('./payment.controller');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { createOrderSchema, gatewayIdParamSchema, verifyPaymentSchema, markFailedSchema, codConfirmSchema, bankOfferProviderSchema, bankOfferSchema } = require('./payment.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { orderIdParamSchema } = require('../../utils/common.validation');


const { featureGate } = require('../../middleware/featureGate.middleware');
const { webhookLimiter } = require('../../middleware/rateLimiter.middleware');

// Provider webhooks must stay reachable even when the `payments` feature is
// off (fail-closed gate would otherwise force providers into retry storms)
// and get a dedicated limiter instead of the global API bucket.
router.post('/webhook/cashfree', webhookLimiter, paymentController.handleCashfreeWebhook);
router.post('/webhook/stripe', webhookLimiter, paymentController.handleStripeWebhook);
router.post('/webhook', webhookLimiter, paymentController.handleWebhook);

// PayU front-channel return (browser redirect, urlencoded form)
router.post('/payu/return', paymentController.handlePayUReturn);

// Customer payment actions: gated by payments feature
router.post('/create-order', featureGate('payments'), authenticate, authorizePermissions(PERMISSIONS.CHECKOUT_SELF), validate(createOrderSchema), paymentController.createOrder);
router.post('/verify/:orderId', featureGate('payments'), authenticate, authorizePermissions(PERMISSIONS.CHECKOUT_SELF), validate(orderIdParamSchema, 'params'), validate(verifyPaymentSchema), paymentController.verifyPayment);
router.post('/fail/:orderId', featureGate('payments'), authenticate, authorizePermissions(PERMISSIONS.CHECKOUT_SELF), validate(orderIdParamSchema, 'params'), validate(markFailedSchema), paymentController.markFailed);

// Admin: confirm cash was collected for a COD order (accessible in catalog mode / when payments is disabled to process past orders)
router.post('/cod/confirm/:orderId', authenticate, authorizePermissions(PERMISSIONS.ORDERS_UPDATE_STATUS), validate(orderIdParamSchema, 'params'), validate(codConfirmSchema), paymentController.confirmCodPayment);
router.post('/bank-offer-review/:orderId/confirm-refund', authenticate, authorizePermissions(PERMISSIONS.ORDERS_REFUND), validate(orderIdParamSchema, 'params'), paymentController.resolveBankOfferReview);


// Admin: gateway manager — list statuses + save credentials
router.get('/gateways', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_READ), paymentController.getGatewayStatuses);
router.post('/gateways/razorpay/verify', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_MANAGE), paymentController.verifySavedRazorpay);
router.post('/gateways/:id/configure', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_MANAGE), validate(gatewayIdParamSchema, 'params'), paymentController.saveGatewayCredentials);
router.get('/gateways/:id/bank-offers', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_READ), validate(bankOfferProviderSchema, 'params'), paymentController.listBankOffers);
router.put('/gateways/:id/bank-offers', authenticate, authorizePermissions(PERMISSIONS.SETTINGS_MANAGE), validate(bankOfferProviderSchema, 'params'), validate(bankOfferSchema), paymentController.saveBankOffer);


module.exports = router;
