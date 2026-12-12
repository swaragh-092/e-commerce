'use strict';
const Joi = require('joi');
const { MAX_CHECKOUT_COUPONS } = require('../../config/constants');
const CANCELLATION_REASONS = require('../../../../shared/cancellation-reasons.json');
const { isGuestSessionId } = require('../../utils/guestSession');
const {
    ORDER_STATUS_VALUES,
    SHIPMENT_STATUS_VALUES,
    ORDER_SHIPPING_STATUS_VALUES,
    PUT_BACK_RECORD_STATUS_VALUES,
    LEGACY_PUT_BACK_STATUS_VALUES,
    REFUND_STATUS_VALUES,
} = require('../../utils/orderWorkflow');

const placeOrderSchema = Joi.object({
    billingState: Joi.string().trim().min(1).max(100).optional(),
    shippingAddressId: Joi.string().uuid().optional().allow(null, ''),
    giftCardCode: Joi.string().trim().hex().length(36).optional(),
    couponCode: Joi.string().trim().max(50).uppercase().optional().allow(null, ''),
    couponCodes: Joi.array().items(Joi.string().trim().max(50).uppercase()).max(MAX_CHECKOUT_COUPONS).optional().default([]),
    notes: Joi.string().allow(null, ''),
    paymentMethod: Joi.string().valid('razorpay', 'stripe', 'payu', 'cashfree', 'cod').default('razorpay'),
    shippingQuoteId: Joi.string().uuid().optional(),
    checkoutSessionId: Joi.string().uuid().optional(),
    utmSource: Joi.string().trim().max(255).optional().allow(null, ''),
    utmMedium: Joi.string().trim().max(255).optional().allow(null, ''),
    utmCampaign: Joi.string().trim().max(255).optional().allow(null, ''),
    idempotencyKey: Joi.string().uuid().optional(),
    sessionId: Joi.string().custom((value, helpers) => isGuestSessionId(value) ? value : helpers.error('string.guid')).optional(),
    guestEmail: Joi.string().trim().email().max(255).optional(),
    buyNowItem: Joi.object({
        productId: Joi.string().uuid().required(),
        variantId: Joi.string().uuid().allow(null),
        quantity: Joi.number().integer().min(1).default(1),
    }).optional(),
});

const adminCancellationReasonSchema = Joi.string().trim().max(500).required().label('Cancellation reason');
const updateOrderStatusSchema = Joi.object({
    status: Joi.string().valid(...ORDER_STATUS_VALUES).required(),
    cancellationReason: Joi.when('status', {
        is: 'cancelled',
        then: adminCancellationReasonSchema,
        otherwise: Joi.forbidden(),
    }),
});
const updateOrderContactEmailSchema = Joi.object({
    email: Joi.string().trim().email().max(255).required(),
});
const updateOrderDetailsSchema = Joi.object({
    shippingAddress: Joi.object({
        fullName: Joi.string().trim().min(1).max(255),
        phone: Joi.string().trim().allow('').max(20),
        addressLine1: Joi.string().trim().min(1).max(255),
        addressLine2: Joi.string().trim().allow('').max(255),
        city: Joi.string().trim().min(1).max(100),
        state: Joi.string().trim().allow('').max(100),
        postalCode: Joi.string().trim().min(1).max(20),
        country: Joi.string().trim().min(1).max(100),
        email: Joi.string().trim().email().max(255),
    }).min(1),
    notes: Joi.string().trim().allow('', null).max(1000),
}).or('shippingAddress', 'notes');
const cancelOrderSchema = Joi.object({
    reason: Joi.string().valid(...Object.keys(CANCELLATION_REASONS)).required(),
    reasonDetails: Joi.string().trim().max(500).allow('').when('reason', {
        is: 'other',
        then: Joi.string().trim().min(3).max(500).required(),
        otherwise: Joi.optional(),
    }),
});

const FULFILLMENT_STATUS_VALUES = ['pending', ...SHIPMENT_STATUS_VALUES.filter((status) => status !== 'cancelled')];

const createFulfillmentSchema = Joi.object({
    trackingNumber: Joi.string().max(255).allow(null, ''),
    trackingUrl: Joi.string().uri().max(500).allow(null, '').optional(),
    courier: Joi.string().max(100).allow(null, ''),
    expectedDeliveryDate: Joi.date().iso().allow(null).optional(),
    notes: Joi.string().allow(null, ''),
    status: Joi.string().valid(...FULFILLMENT_STATUS_VALUES).default('pending'),
    providerId: Joi.alternatives().try(Joi.string().uuid(), Joi.string().valid('manual')).allow(null).optional(),
    plannedParcelId: Joi.string().max(100).allow(null, '').optional(),
    manualPackage: Joi.object({
        packageName: Joi.string().max(100).allow(null, ''),
        lengthCm: Joi.number().greater(0.5).required(),
        breadthCm: Joi.number().greater(0.5).required(),
        heightCm: Joi.number().greater(0.5).required(),
        actualWeightGrams: Joi.number().greater(0).required(),
        weightConfirmed: Joi.boolean().optional(),
    }).optional(),
    items: Joi.array().items(Joi.object({
        orderItemId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).required(),
    })).min(1).required(),
});

const updateFulfillmentStatusSchema = Joi.object({
    status: Joi.string().valid(...FULFILLMENT_STATUS_VALUES).required()
});

const updateShipmentStatusSchema = Joi.object({
    status: Joi.string().valid(...SHIPMENT_STATUS_VALUES).optional(),
    trackingNumber: Joi.string().max(255).allow(null, '').optional(),
    trackingUrl: Joi.string().uri().max(500).allow(null, '').optional(),
    courierName: Joi.string().max(100).allow(null, '').optional(),
    expectedDeliveryDate: Joi.date().iso().optional(),
}).or('status', 'trackingNumber', 'trackingUrl', 'courierName', 'expectedDeliveryDate');

const putBackItemSchema = Joi.object({
    orderItemId: Joi.string().uuid().required(),
    shipmentItemId: Joi.string().uuid().allow(null).optional(),
    quantity: Joi.number().integer().min(1).required(),
    reason: Joi.string().allow(null, '').optional(),
    metadata: Joi.object().unknown(true).optional(),
});

const createPutBackSchema = Joi.object({
    reason: Joi.string().allow(null, '').optional(),
    metadata: Joi.object().unknown(true).optional(),
    items: Joi.array().items(putBackItemSchema).min(1).required(),
});

const updatePutBackStatusSchema = Joi.object({
    status: Joi.string().valid(...PUT_BACK_RECORD_STATUS_VALUES, ...LEGACY_PUT_BACK_STATUS_VALUES).required(),
});

const processRefundSchema = Joi.object({
    returnId: Joi.string().uuid().allow(null).optional(),
    amount: Joi.number().positive().optional(),
    status: Joi.string().valid(...REFUND_STATUS_VALUES).optional(),
    providerRefundId: Joi.string().max(255).allow(null, '').optional(),
    offlineRefundConfirmed: Joi.boolean().optional(),
    offlineRefundReference: Joi.string().max(255).trim().allow('', null).optional(),
    reason: Joi.string().allow(null, '').optional(),
    metadata: Joi.object().unknown(true).optional(),
});

const addOrderNoteSchema = Joi.object({
    note: Joi.string().max(1000).required(),
});

// Include storefront display statuses (delivered, shipped, placed) that the customer-facing UI uses as filters
const ALLOWED_STATUS_FILTER_VALUES = [...ORDER_STATUS_VALUES, 'delivered', 'shipped', 'placed', 'out_for_delivery'];

const csvEnum = (allowed) => Joi.string().max(200).custom((value, helpers) => {
    const items = value.split(',').map(s => s.trim()).filter(Boolean);
    const invalid = items.filter(s => !allowed.includes(s));
    if (invalid.length) return helpers.error('any.invalid');
    return value;
});

const listOrdersQuerySchema = Joi.object({
    page: Joi.number().integer().min(1).default(1),
    limit: Joi.number().integer().min(1).max(100).default(20),
    status: csvEnum(ALLOWED_STATUS_FILTER_VALUES).optional(),
    orderShippingStatus: csvEnum(ORDER_SHIPPING_STATUS_VALUES).optional(),
    search: Joi.string().max(200).trim().optional(),
    productId: Joi.string().uuid().optional(),
});

const claimGuestOrdersSchema = Joi.object({
    token: Joi.string().hex().length(64).required(),
});

module.exports = {
    placeOrderSchema,
    adminCancellationReasonSchema,
    updateOrderStatusSchema,
    updateOrderContactEmailSchema,
    updateOrderDetailsSchema,
    cancelOrderSchema,
    createFulfillmentSchema,
    updateFulfillmentStatusSchema,
    updateShipmentStatusSchema,
    createPutBackSchema,
    updatePutBackStatusSchema,
    processRefundSchema,
    addOrderNoteSchema,
    listOrdersQuerySchema,
    claimGuestOrdersSchema,
};
