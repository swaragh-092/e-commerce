'use strict';
const Joi = require('joi');

const createOrderSchema = Joi.object({
    orderId: Joi.string().uuid().required()
});

const gatewayIdParamSchema = Joi.object({
    id: Joi.string().valid('razorpay', 'cashfree', 'stripe', 'payu').required(),
});

// Verify body: provider-specific shapes, unknown keys rejected to catch
// client bugs early. Cashfree needs no extra fields (server fetches status).
const verifyPaymentSchema = Joi.object({
    provider: Joi.string().valid('razorpay', 'cashfree', 'stripe', 'payu').optional(),
    razorpay_order_id: Joi.string().max(255).optional(),
    razorpay_payment_id: Joi.string().max(255).optional(),
    razorpay_signature: Joi.string().max(512).optional(),
    session_id: Joi.string().max(255).optional(),
}).unknown(false);

const markFailedSchema = Joi.object({
    reason: Joi.string().max(500).allow(null, '').optional(),
});

const codConfirmSchema = Joi.object({
    amount: Joi.number().positive().precision(2).optional(),
});

const bankOfferProviderSchema = Joi.object({ id: Joi.string().valid('razorpay', 'cashfree').required() });
const bankOfferSchema = Joi.object({
    offerId: Joi.string().trim().pattern(/^[A-Za-z0-9_-]{1,100}$/).required(),
    mode: Joi.string().valid('test', 'live').required(),
    type: Joi.string().valid('instant_discount', 'cashback', 'no_cost_emi').required(),
    enabled: Joi.boolean().strict().default(false),
    allowWithSaleItems: Joi.boolean().strict().default(false),
    allowWithStoreCoupons: Joi.boolean().strict().default(false),
});

module.exports = { createOrderSchema, gatewayIdParamSchema, verifyPaymentSchema, markFailedSchema, codConfirmSchema, bankOfferProviderSchema, bankOfferSchema };
