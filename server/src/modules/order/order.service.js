'use strict';
const crypto = require('crypto');
const { loadBuyNowItem } = require('./buyNowItem');
const { attachImageText, attachProductImageText } = require('../media/storefrontImages');
const { Op, Transaction } = require('sequelize');
const {
    sequelize,
    Order,
    OrderItem,
    Cart,
    CartItem,
    Product,
    ProductImage,
    ProductVariant,
    Address,
    Coupon,
    CouponUsage,
    Setting,
    Category,
    Brand,
    User,
    Payment,
    Fulfillment,
    FulfillmentItem,
    OrderReturn,
    OrderReturnItem,
    OrderRefund,
    OrderStatusHistory,
    OrderHistory,
    GuestOrderClaimToken,
    Shipment,
    ShipmentItem,
    ShipmentEvent,
    ShippingProvider,
    ShippingOperation,
    UserProfile,
} = require('../index');
const AppError = require('../../utils/AppError');
const { isGuestSessionId } = require('../../utils/guestSession');
const logger = require('../../utils/logger');
const AuditService = require('../audit/audit.service');
const CouponService = require('../coupon/coupon.service');
const PaymentService = require('../payment/payment.service');
const TaxService = require('../tax/tax.service');
const ShippingService = require('../shipping/shipping.service');
const SettingsService = require('../settings/settings.service');
const { resolveProvider } = require('../shipping/providers');
const ShippingOperationService = require('../shipping/shippingOperation.service');
const { events, PRODUCT_EVENTS, ORDER_EVENTS } = require('../../utils/events');

const stableSerialize = (value) => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(',')}}`;
};

const hashOrderIntent = (payload) => crypto.createHash('sha256').update(stableSerialize(payload)).digest('hex');

const getOrderIdempotencyWhere = ({ userId, guestSessionId, idempotencyKey }) => userId
    ? { userId, idempotencyKey }
    : { userId: null, guestSessionId, idempotencyKey };

const assertMatchingOrderIntent = (order, payloadHash) => {
    // Rows created before payload fingerprinting remain replayable for backward compatibility.
    if (order?.idempotencyPayloadHash && order.idempotencyPayloadHash !== payloadHash) {
        throw new AppError('IDEMPOTENCY_KEY_REUSED', 422, 'This idempotency key was already used for a different order request. Start a new checkout submission.');
    }
    return order;
};

const defaultSettings = require('../../../../config/default.json');

const NotificationService = require('../notification/notification.service');
const InventoryService = require('../inventory/inventory.service');
const DigitalDownloadService = require('../digitalDownload/digitalDownload.service');
const { normalizeDateOnly, isDateOnOrAfter } = require('./orderDate.utils');
const { adminCancellationReasonSchema } = require('./order.validation');

const { getPagination } = require('../../utils/pagination');
const { ACTIONS, ENTITIES } = require('../../config/constants');
const CANCELLATION_REASONS = require('../../../../shared/cancellation-reasons.json');
const PAYMENT_METHOD_NAMES = require('../../../../shared/payment-method-names.json');
const shippingPhone = require('../../../../shared/shipping-phone.json');
const shippingMobilePattern = new RegExp(shippingPhone.mobilePattern);
const shippingPhoneCharacters = new RegExp(shippingPhone.allowedCharactersPattern);
const { getVariantPricing, resolveSaleLabel, isSaleActive } = require('../product/product.pricing');
const { getSaleLabels } = require('../settings/saleLabel.service');
const productComboService = require('../product/productCombo.service');
const {
    ORDER_DEFAULT_STATUS,
    SHIPMENT_DEFAULT_STATUS,
    RETURN_DEFAULT_STATUS,
    REPLACEMENT_DEFAULT_STATUS,
    REFUND_DEFAULT_STATUS,
    getAllowedNextStatuses,
    isCustomerCancelableOrderStatus,
    isRefundableOrderStatus,
    isFulfillableOrderStatus,
    normalizeOrderStatus,
    normalizePaymentStatus,
    normalizePutBackRecordStatus,
    ensureValidStatusTransition,
    deriveOrderShippingStatus,
    derivePutBackCache,
    isPaymentSettled,
    isShippingTerminal,
    canCloseOrder,
} = require('../../utils/orderWorkflow');

const ADMIN_ORDER_LIST_USER_ATTRIBUTES = ['id', 'firstName', 'lastName', 'email'];
const ADMIN_ORDER_PAYMENT_ATTRIBUTES = ['id', 'provider', 'status', 'amount', 'currency', 'transactionId', 'metadata', 'createdAt', 'updatedAt'];

const queueShipmentNotification = async (orderId, shipmentStatus, shipment = {}) => {
    if (!['shipped', 'out_for_delivery', 'delivered', 'delivery_failed', 'rto_initiated', 'rto_in_transit', 'rto'].includes(shipmentStatus)) return;
    try {
        const order = await Order.findByPk(orderId);
        if (!order) return;
        const eventId = shipment.id ? `${shipment.id}:${shipment.statusHistory?.slice(-1)[0]?.at || shipment.updatedAt || ''}` : null;

        if (shipmentStatus !== 'shipped') {
            await NotificationService.sendDeliveryUpdate(order.userId, order.id, shipmentStatus, eventId);
            return;
        }

        const user = await User.findByPk(order.userId, {
            include: [{ model: UserProfile, as: 'profile', required: false }],
        });
        await NotificationService.sendToUser(
            'order_shipped',
            ['email', 'sms', 'whatsapp'],
            user,
            {
                order_number: order.orderNumber,
                order_id: order.id,
                customer_name: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Customer',
                notification_event_id: eventId,
                tracking_number: shipment.trackingNumber || shipment.awb,
                tracking_url: shipment.trackingUrl,
                courier: shipment.courierName,
                order_total: order.total,
            },
            order.id
        );
    } catch (err) {
        logger.error('Failed to queue shipment notification', { orderId, shipmentStatus, error: err.message });
    }
};

const logOrderHistory = async ({
    orderId,
    entityType,
    entityId = null,
    statusGroup,
    fromStatus = null,
    toStatus,
    changedBy = null,
    metadata = {},
    transaction,
}) => {
    const history = await OrderStatusHistory.create({
        orderId, entityType, entityId, statusGroup, fromStatus, toStatus, changedBy, metadata,
    }, { transaction });
    if (transaction && statusGroup === 'order' && fromStatus && fromStatus !== toStatus) {
        await require('../notification/adminAlerts.service').capture('order_status', {
            sourceId: orderId, reference: String(orderId), before: fromStatus, after: toStatus,
        }, transaction);
    }
    return history;
};

const addOrderHistoryEvent = async ({
    orderId,
    eventType,
    description,
    actorId = null,
    actorType = 'system',
    metadata = {},
    transaction,
}) => OrderHistory.create({
    orderId,
    eventType,
    description,
    actorId,
    actorType,
    metadata,
}, { transaction });

const ensureValidOrderTransition = (currentStatus, nextStatus) => (
    ensureValidStatusTransition('order', normalizeOrderStatus(currentStatus), nextStatus)
);

const ensureValidShipmentTransition = (currentStatus, nextStatus) => (
    ensureValidStatusTransition('shipment', currentStatus, nextStatus)
);

const ensureValidPaymentTransition = (currentStatus, nextStatus) => (
    ensureValidStatusTransition('payment', currentStatus, nextStatus)
);

const appendStatusHistoryEvent = (history = [], status, source = 'admin') => {
    const entries = Array.isArray(history) ? history : [];
    const lastEntry = entries[entries.length - 1];
    if (lastEntry?.status === status) return entries;
    return [
        ...entries,
        { status, at: new Date().toISOString(), source },
    ];
};

const appendExpectedDeliveryHistory = (history = [], nextDate, actingUserId = null, source = 'admin') => {
    const date = normalizeDateOnly(nextDate);
    if (!date) return Array.isArray(history) ? history : [];
    const entries = Array.isArray(history) ? history : [];
    const previousDate = entries[entries.length - 1]?.date || null;
    return [
        ...entries,
        {
            date,
            previousDate,
            at: new Date().toISOString(),
            source,
            changedBy: actingUserId,
        },
    ];
};

const assertExpectedDeliveryDateNotBeforeOrderDate = (expectedDeliveryDate, orderDate) => {
    if (!expectedDeliveryDate) return;
    if (!isDateOnOrAfter(expectedDeliveryDate, orderDate)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Expected delivery date cannot be before the order date');
    }
};

const syncOrderShippingStatus = async (order, transaction, actingUserId = null) => {
    const isRealTx = Boolean(transaction && (typeof transaction.commit === 'function' || transaction.id || transaction.finished));
    const txOpts = isRealTx ? { transaction } : {};

    const shipments = await Shipment.findAll({
        where: { orderId: order.id },
        attributes: ['id', 'status'],
        include: [{ model: ShipmentItem, as: 'items' }],
        ...txOpts,
    });

    let orderItems = Array.isArray(order.items) ? order.items : [];
    if (!orderItems.length && isRealTx) {
        orderItems = await OrderItem.findAll({
            where: { orderId: order.id },
            attributes: ['id', 'quantity', 'productId', 'unlimitedStock'],
            include: [{
                model: Product,
                as: 'product',
                attributes: ['id', 'requiresShipping'],
                required: false,
            }],
            transaction,
        });
    }

    const nextStatus = deriveQuantityAwareOrderShippingStatus(orderItems, shipments, order.shippingAddressSnapshot?.downloadOnly);
    if (order.orderShippingStatus !== nextStatus) {
        const previous = order.orderShippingStatus;
        await order.update({ orderShippingStatus: nextStatus, shipmentStatus: nextStatus }, txOpts);
        if (isRealTx) {
            try {
                await logOrderHistory({
                    orderId: order.id,
                    entityType: 'Order',
                    entityId: order.id,
                    statusGroup: 'order_shipping',
                    fromStatus: previous,
                    toStatus: nextStatus,
                    changedBy: actingUserId,
                    metadata: { derived: true },
                    transaction,
                });
            } catch (_) {}
        }
    }
    return nextStatus;
};

const deriveQuantityAwareOrderShippingStatus = (orderItems = [], shipments = [], downloadOnly = false) => {
    if (downloadOnly) return 'not_shipped';
    const fallbackStatus = deriveOrderShippingStatus(shipments);
    const shippableItems = orderItems.filter((item) => {
        if (item.unlimitedStock || item.requiresShipping === false) return false;
        if (item.product && item.product.requiresShipping === false) return false;
        return true;
    });
    // If order has items but none require shipping, the digital order is fulfilled
    if (orderItems.length > 0 && shippableItems.length === 0) {
        return 'delivered';
    }
    const totalQuantity = shippableItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    if (totalQuantity <= 0) return fallbackStatus;

    const dispositions = new Map(shippableItems.map(item => [
        item.id, { ordered: Number(item.quantity), delivered: 0, returned: 0 },
    ]));
    for (const shipment of shipments) {
        const disposition = shipment.status === 'delivered' ? 'delivered' : shipment.status === 'rto' ? 'returned' : null;
        if (!disposition) continue;
        for (const item of shipment.items || []) {
            const line = dispositions.get(item.orderItemId);
            if (line) line[disposition] += Number(item.quantity || 0);
        }
    }
    const lines = [...dispositions.values()];
    if (lines.every(line => line.delivered >= line.ordered)) return 'delivered';
    if (lines.every(line => line.returned >= line.ordered && !line.delivered)) return 'rto';
    // Mixed outcomes remain open for settlement. Carrier tracking alone
    // cannot establish the refund or COD amount due for the returned units.
    if (lines.some(line => line.returned > 0)) return 'partially_rto';
    if (lines.some(line => line.delivered > 0) || fallbackStatus === 'delivered') return 'partially_delivered';
    return fallbackStatus === 'rto' ? 'partially_rto' : fallbackStatus;
};

const syncCodPaymentIfDelivered = async (order, transaction, actingUserId = null) => {
    if (order.paymentMethod !== 'cod') return;
    const payment = await Payment.findOne({ where: { orderId: order.id }, transaction, lock: Transaction.LOCK.UPDATE });
    if (!payment || normalizePaymentStatus(payment.status, payment.provider) !== 'pending_cod') return;
    const shippingStatus = order.orderShippingStatus || await syncOrderShippingStatus(order, transaction, actingUserId);
    if (shippingStatus !== 'delivered') return;
    const existingEligibilityEvent = await OrderHistory.findOne({
        where: {
            orderId: order.id,
            eventType: 'payment',
            description: 'COD payment is eligible to be collected because delivery is complete.',
        },
        transaction,
    });
    if (existingEligibilityEvent) return;
    await addOrderHistoryEvent({
        orderId: order.id,
        eventType: 'payment',
        description: 'COD payment is eligible to be collected because delivery is complete.',
        actorId: actingUserId,
        actorType: actingUserId ? 'admin' : 'system',
        metadata: { rule: 'cod_payment_completion', paymentStatus: payment.status },
        transaction,
    });
};

const syncOrderClosureIfComplete = async (order, transaction, actingUserId = null) => {
    if (!order || ['closed', 'cancelled'].includes(order.status)) return false;

    const payment = await Payment.findOne({
        where: { orderId: order.id },
        transaction,
        lock: Transaction.LOCK.UPDATE,
    });
    const orderShippingStatus = order.orderShippingStatus || await syncOrderShippingStatus(order, transaction, actingUserId);
    const downloadOnly = order.shippingAddressSnapshot?.downloadOnly === true;
    const canCompleteDownloads = downloadOnly && order.status === 'processing';
    if (!canCloseOrder({ order, payment, orderShippingStatus })) return false;
    if (!canCompleteDownloads && !getAllowedNextStatuses('order', normalizeOrderStatus(order.status)).includes('closed')) return false;

    const previousStatus = order.status;
    await order.update({ status: 'closed' }, { transaction });
    await logOrderHistory({
        orderId: order.id,
        entityType: 'Order',
        entityId: order.id,
        statusGroup: 'order',
        fromStatus: previousStatus,
        toStatus: 'closed',
        changedBy: actingUserId,
        metadata: { derived: true, reason: downloadOnly ? 'paid_downloads_available' : 'payment_settled_and_shipping_terminal' },
        transaction,
    });
    await addOrderHistoryEvent({
        orderId: order.id,
        eventType: 'status_changed',
        description: downloadOnly ? 'Order completed after payment. Purchased downloads are available.'
            : 'Order was closed automatically after payment settlement and delivery completion.',
        actorId: actingUserId,
        actorType: actingUserId ? 'admin' : 'system',
        metadata: { previousStatus, orderShippingStatus, paymentStatus: payment?.status || null },
        transaction,
    });
    return true;
};

const syncPutBackCache = async (order, transaction, actingUserId = null) => {
    const [orderItems, putBacks] = await Promise.all([
        OrderItem.findAll({ where: { orderId: order.id }, transaction }),
        OrderReturn.findAll({
            where: { orderId: order.id },
            include: [{ model: OrderReturnItem, as: 'items' }],
            transaction,
        }),
    ]);
    const cache = derivePutBackCache({ orderItems, putBacks });
    if (
        order.putBackStatus !== cache.putBackStatus ||
        Boolean(order.putBackProcessingStatus) !== cache.putBackProcessingStatus
    ) {
        await order.update(cache, { transaction });
        await logOrderHistory({
            orderId: order.id,
            entityType: 'Order',
            entityId: order.id,
            statusGroup: 'put_back',
            fromStatus: order.putBackStatus,
            toStatus: cache.putBackStatus || 'none',
            changedBy: actingUserId,
            metadata: { derived: true, processing: cache.putBackProcessingStatus },
            transaction,
        });
    }
    return cache;
};

const repairInvalidClosedOrder = async (order, transaction = null) => {
    if (!order || order.status !== 'closed') return order;

    const payment = order.Payment || await Payment.findOne({
        where: { orderId: order.id },
        transaction,
    });
    const shipments = order.shipments || await Shipment.findAll({
        where: { orderId: order.id },
        attributes: ['id', 'status'],
        include: [{ model: ShipmentItem, as: 'items' }],
        transaction,
    });
    const orderItems = await OrderItem.findAll({
        where: { orderId: order.id },
        attributes: ['id', 'quantity', 'productId', 'unlimitedStock'],
        include: [{
            model: Product,
            as: 'product',
            attributes: ['id', 'requiresShipping'],
            required: false,
        }],
        transaction,
    });
    const derivedShippingStatus = deriveQuantityAwareOrderShippingStatus(orderItems, shipments, order.shippingAddressSnapshot?.downloadOnly);

    if (canCloseOrder({ order, payment, orderShippingStatus: derivedShippingStatus })) {
        if (order.orderShippingStatus !== derivedShippingStatus) {
            await order.update({ orderShippingStatus: derivedShippingStatus }, { transaction });
        }
        return order;
    }

    const nextStatus = shipments.length > 0 ? 'ready_for_shipment' : 'processing';
    await order.update({
        status: nextStatus,
        orderShippingStatus: derivedShippingStatus,
    }, { transaction });
    await logOrderHistory({
        orderId: order.id,
        entityType: 'Order',
        entityId: order.id,
        statusGroup: 'order',
        fromStatus: 'closed',
        toStatus: nextStatus,
        metadata: {
            repair: true,
            reason: 'closed_without_settled_payment_or_terminal_shipping',
            paymentStatus: payment?.status || null,
            orderShippingStatus: derivedShippingStatus,
        },
        transaction,
    });
    return order;
};

const repairCompletableOrder = async (order, transaction = null) => {
    if (!order || ['closed', 'cancelled'].includes(order.status)) return order;
    const shipments = order.shipments || await Shipment.findAll({
        where: { orderId: order.id },
        attributes: ['id', 'status'],
        include: [{ model: ShipmentItem, as: 'items' }],
        transaction,
    });
    const orderItems = await OrderItem.findAll({
        where: { orderId: order.id },
        attributes: ['id', 'quantity', 'productId', 'unlimitedStock'],
        include: [{
            model: Product,
            as: 'product',
            attributes: ['id', 'requiresShipping'],
            required: false,
        }],
        transaction,
    });
    const derivedShippingStatus = deriveQuantityAwareOrderShippingStatus(orderItems, shipments, order.shippingAddressSnapshot?.downloadOnly);
    if (order.orderShippingStatus !== derivedShippingStatus) {
        await order.update({ orderShippingStatus: derivedShippingStatus }, { transaction });
    }
    await syncOrderClosureIfComplete(order, transaction);
    return order;
};

const FULFILLMENT_STATUS_TRANSITIONS = Object.freeze({
    pending: ['shipped', 'delivered'],
    shipped: ['delivered', 'returned'],
    delivered: ['returned'],
    returned: [],
});

const PAYMENT_METHODS = ['razorpay', 'stripe', 'payu', 'cashfree', 'cod'];
const DEFAULT_PAYMENT_SETTINGS = {
    razorpayEnabled: true,
    stripeEnabled: false,
    payuEnabled: false,
    cashfreeEnabled: false,
    codEnabled: true,
    defaultMethod: 'razorpay',
};

const getPrimaryProductImageUrl = (product = {}, variantId) => {
    const images = Array.isArray(product.images) ? product.images : [];
    const variantImages = variantId ? images.filter((image) => image.variantId === variantId) : [];
    const globalImages = images.filter((image) => !image.variantId);
    const image = variantImages.find((item) => item.isPrimary) || variantImages[0]
        || globalImages.find((item) => item.isPrimary) || globalImages[0];
    return image?.url || null;
};

const orderVariantOptionsInclude = {
    association: 'options',
    required: false,
    attributes: ['variantId', 'attributeId', 'valueId'],
    include: [
        { association: 'attribute', attributes: ['id', 'name', 'unit'], paranoid: false },
        { association: 'value', attributes: ['id', 'value', 'displayLabel', 'unitLabel'] },
    ],
};

const HEAVY_ORDER_INCLUDE = [
    {
        model: OrderItem,
        as: 'items',
        include: [
            {
                model: Product,
                as: 'product',
                attributes: ['id', 'name', 'slug', 'requiresShipping'],
                required: false,
                include: [{ model: ProductImage, as: 'images', attributes: ['id', 'variantId', 'url', 'alt', 'sortOrder', 'isPrimary'], required: false }],
            },
            { model: ProductVariant, as: 'variant', attributes: ['id', 'sku', 'price', 'stockQty', 'isActive'], required: false },
            { model: FulfillmentItem, as: 'fulfillmentItems', attributes: ['quantity'], required: false, include: [{ model: Fulfillment, as: 'fulfillment', attributes: ['status'] }] },
            { model: ShipmentItem, as: 'shipmentItems', attributes: ['quantity'], required: false, include: [{ model: Shipment, as: 'shipment', attributes: ['status', 'providerState'] }] },
        ],
    },
    { model: User, attributes: ADMIN_ORDER_LIST_USER_ATTRIBUTES, required: false },
    { model: Payment, attributes: ADMIN_ORDER_PAYMENT_ATTRIBUTES, required: false },
    { model: Coupon, attributes: ['id', 'code', 'name'], required: false },
    {
        model: Fulfillment,
        as: 'fulfillments',
        include: [
            {
                model: FulfillmentItem,
                as: 'items',
                include: [
                    { model: OrderItem, as: 'orderItem', attributes: ['id', 'snapshotName', 'snapshotSku', 'snapshotImage', 'variantInfo', 'quantity', 'total'] },
                ],
            },
            {
                model: Shipment,
                as: 'shipments',
                required: false,
                include: [
                    { model: ShipmentItem, as: 'items', required: false },
                    { model: ShippingProvider, as: 'provider', attributes: ['id', 'code', 'name', 'type'], required: false },
                    { model: ShipmentEvent, as: 'events', separate: true, limit: 50, attributes: ['id', 'eventStatus', 'eventTimestamp', 'createdAt'], order: [['createdAt', 'DESC']] },
                ],
            },
        ],
    },
    {
        model: Shipment,
        as: 'shipments',
        include: [
            {
                model: ShipmentItem,
                as: 'items',
                include: [
                    { model: OrderItem, as: 'orderItem', attributes: ['id', 'snapshotName', 'snapshotSku', 'snapshotImage', 'variantInfo'] },
                ],
            },
            { model: ShippingProvider, as: 'provider', attributes: ['id', 'code', 'name', 'type'], required: false },
            { model: ShipmentEvent, as: 'events', separate: true, limit: 50, attributes: ['id', 'eventStatus', 'eventTimestamp', 'createdAt'], order: [['createdAt', 'DESC']] },
        ],
    },
    {
        model: OrderReturn,
        as: 'returns',
        required: false,
        include: [
            {
                model: OrderReturnItem,
                as: 'items',
                include: [
                    { model: OrderItem, as: 'orderItem', attributes: ['id', 'snapshotName', 'snapshotSku', 'snapshotImage', 'variantInfo', 'quantity', 'total'] },
                    { model: ShipmentItem, as: 'shipmentItem', required: false },
                ],
            },
        ],
    },
    { model: OrderRefund, as: 'refunds', required: false },
    { model: OrderStatusHistory, as: 'statusHistory', required: false },
    { model: OrderHistory, as: 'history', required: false },
];

// Utility to fetch settings
const getSetting = async (key, defaultVal) => {
    const setting = await Setting.findOne({ where: { key } });
    if (setting) return setting.value;
    return defaultVal;
};


const buildSettingsSnapshot = async (groups = ['tax', 'shipping']) => {
    const rows = await Setting.findAll({ where: { group: { [Op.in]: groups } } });
    const snapshot = {};

    for (const group of groups) {
        const defaults = defaultSettings[group] || {};
        Object.entries(defaults).forEach(([key, value]) => {
            snapshot[`${group}.${key}`] = value;
        });
    }

    rows.forEach((setting) => {
        snapshot[`${setting.group}.${setting.key}`] = setting.value;
    });

    return snapshot;
};

const ensureValidFulfillmentTransition = (currentStatus, nextStatus) => {
    if (currentStatus === nextStatus) return;
    const allowedStatuses = FULFILLMENT_STATUS_TRANSITIONS[currentStatus] || [];
    if (!allowedStatuses.includes(nextStatus)) {
        throw new AppError(
            'VALIDATION_ERROR',
            400,
            `Cannot change shipment status from ${currentStatus} to ${nextStatus}`
        );
    }
};

const sumQuantityByOrderItem = (rows = []) => rows.reduce((map, row) => {
    const orderItemId = row.orderItemId || row.order_item_id;
    if (!orderItemId) return map;
    map[orderItemId] = (map[orderItemId] || 0) + Number(row.quantity || 0);
    return map;
}, {});

const calculateFulfillmentProgress = (order) => {
    const items = (order?.items || []).filter((item) => !item.unlimitedStock);
    const totalQuantity = items.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
    const dispatchedQuantity = items.reduce((sum, item) => (
        sum + getDispatchedQuantityForOrderItem(item)
    ), 0);
    const deliveredShipmentItems = (order?.shipments || [])
        .filter((shipment) => shipment.status === 'delivered')
        .flatMap((shipment) => shipment.items || []);
    const deliveredFulfillmentItems = (order?.fulfillments || [])
        .filter((fulfillment) => fulfillment.status === 'delivered')
        .flatMap((fulfillment) => fulfillment.items || []);
    const deliveredShipmentMap = sumQuantityByOrderItem(deliveredShipmentItems);
    const deliveredFulfillmentMap = sumQuantityByOrderItem(deliveredFulfillmentItems);
    const fulfilledQuantity = items.reduce((sum, item) => (
        sum + Math.max(deliveredShipmentMap[item.id] || 0, deliveredFulfillmentMap[item.id] || 0)
    ), 0);

    return {
        totalQuantity,
        dispatchedQuantity,
        fulfilledQuantity,
        remainingQuantity: Math.max(totalQuantity - fulfilledQuantity, 0),
        percent: totalQuantity > 0 ? Math.round((fulfilledQuantity / totalQuantity) * 100) : 0,
    };
};

const getDispatchedQuantityForOrderItem = (orderItem) => {
    const shipmentQuantity = (orderItem.shipmentItems || [])
        .filter((item) => item.shipment?.status !== 'cancelled')
        .reduce((sum, shipmentItem) => sum + Number(shipmentItem.quantity || 0), 0);
    const fulfillmentQuantity = (orderItem.fulfillmentItems || [])
        .filter((item) => item.fulfillment?.status !== 'cancelled')
        .reduce((sum, fulfillmentItem) => sum + Number(fulfillmentItem.quantity || 0), 0);

    // New shipments create both fulfillment_items and shipment_items. Taking the
    // larger value keeps legacy fulfillment-only or shipment-only rows counted
    // without double-counting rows created by the current shipment flow.
    return Math.max(shipmentQuantity, fulfillmentQuantity);
};

const buildOrderTimeline = (order, progress, downloadAvailable) => {
    const payment = order.Payment?.toJSON?.() || order.Payment || null;
    const rawPaymentStatus = payment?.status;
    const paymentStatus = normalizePaymentStatus(rawPaymentStatus, payment?.provider || order.paymentMethod);
    const statusHistory = order.statusHistory || [];
    const findStatusTime = (statusGroup, statuses) => {
        const statusSet = Array.isArray(statuses) ? statuses : [statuses];
        return [...statusHistory]
            .reverse()
            .find((entry) => entry.statusGroup === statusGroup && statusSet.includes(entry.toStatus))
            ?.createdAt;
    };
    const isCod = order.paymentMethod === 'cod';
    const isPendingOnlinePayment = order.status === 'pending_payment' && !isCod;
    const isCancelled = order.status === 'cancelled';
    const isRefunded = order.status === 'refunded' || rawPaymentStatus === 'refunded';
    const downloadOnly = order.shippingAddressSnapshot?.downloadOnly === true;
    const hasDownloads = downloadOnly || order.items?.some((item) => item.unlimitedStock);
    const paymentSettled = ['paid_online', 'paid_cod', 'completed', 'cod_collected', 'refunded'].includes(paymentStatus);
    const shippingStatus = order.orderShippingStatus || 'not_shipped';
    const shipped = ['partially_shipped', 'shipped', 'partially_out_for_delivery', 'out_for_delivery', 'partially_delivered', 'delivered'].includes(shippingStatus);
    const outForDelivery = ['partially_out_for_delivery', 'out_for_delivery', 'partially_delivered', 'delivered'].includes(shippingStatus);
    const delivered = shippingStatus === 'delivered';
    const partiallyDelivered = shippingStatus === 'partially_delivered';
    const processing = ['processing', 'ready_for_shipment', 'closed'].includes(order.status) || shipped || delivered;

    const steps = [
        {
            key: isPendingOnlinePayment ? 'pending_payment' : 'placed',
            label: isPendingOnlinePayment ? 'Awaiting payment' : 'Order placed',
            status: isPendingOnlinePayment ? 'active' : 'completed',
            occurredAt: order.createdAt,
        },
        ...(!isPendingOnlinePayment && !isCod ? [{
            key: 'pending_payment',
            label: paymentSettled ? 'Payment captured' : 'Pending payment',
            status: paymentSettled ? 'completed' : 'active',
            occurredAt: paymentSettled ? payment?.updatedAt : undefined,
        }] : []),
        {
            key: 'processing',
            label: 'Processing',
            status: processing ? 'completed' : 'pending',
            occurredAt: findStatusTime('order', ['processing', 'ready_for_shipment', 'closed']),
        },
        ...(hasDownloads ? [{
            key: 'digital_downloads',
            label: downloadAvailable ? 'Downloads available' : isPendingOnlinePayment ? 'Downloads pending payment' : 'Downloads unavailable',
            status: downloadAvailable ? 'completed' : isPendingOnlinePayment ? 'pending' : 'active',
        }] : []),
        ...(!downloadOnly ? [{
            key: 'shipped',
            label: shippingStatus === 'partially_shipped' ? 'Partially shipped' : 'Shipped',
            status: shipped ? 'completed' : 'pending',
            occurredAt: findStatusTime('order_shipping', ['partially_shipped', 'shipped', 'partially_out_for_delivery', 'out_for_delivery', 'partially_delivered', 'delivered']),
        },
        {
            key: 'out_for_delivery',
            label: 'Out for delivery',
            status: outForDelivery ? 'completed' : 'pending',
            occurredAt: findStatusTime('order_shipping', ['partially_out_for_delivery', 'out_for_delivery', 'partially_delivered', 'delivered']),
        },
        {
            key: 'delivered',
            label: partiallyDelivered ? 'Partially delivered' : 'Delivered',
            status: delivered ? 'completed' : partiallyDelivered ? 'active' : 'pending',
            occurredAt: findStatusTime('order_shipping', ['partially_delivered', 'delivered']),
        }] : []),
        ...(isCod ? [{
            key: 'cod_payment',
            label: paymentSettled ? 'COD collected' : delivered ? 'Collect COD payment' : 'Cash due on delivery',
            status: paymentSettled ? 'completed' : delivered ? 'active' : 'pending',
            occurredAt: paymentStatus === 'paid_cod' ? payment?.updatedAt : undefined,
        }] : []),
    ];

    if (isCancelled || isRefunded) {
        const terminalSteps = steps.filter((step) => {
            if (step.key === 'placed') return true;
            if (step.key === 'pending_payment') return !isCod;
            if (step.key === 'cod_payment') return paymentSettled;
            return false;
        });

        return [
            ...terminalSteps,
            {
                key: order.status,
                label: isRefunded ? 'Refunded' : 'Cancelled',
                status: 'terminal',
                occurredAt: order.updatedAt,
            },
        ];
    }

    return steps;
};

const restockOrderItemInventory = async ({ item, quantity, orderId, reason, createdBy = null, transaction }) => {
    const orderedQuantity = Number(quantity);
    if (!item || item.unlimitedStock || orderedQuantity <= 0) return;
    if (item.isCombo) {
        for (const constituent of Array.isArray(item.comboSnapshot) ? item.comboSnapshot : []) {
            const constituentQuantity = Number(constituent.quantity || 0) * orderedQuantity;
            if (!constituent.productId || constituentQuantity <= 0) continue;
            await InventoryService.restockReturn({
                productId: constituent.productId,
                variantId: constituent.variantId || null,
                qty: constituentQuantity,
                orderId,
                orderItemId: item.id,
                createdBy,
                metadata: { reason, comboProductItemId: item.productId },
                transaction,
            });
        }
        return;
    }
    if (!item.productId) return;
    await InventoryService.restockReturn({
        productId: item.productId,
        variantId: item.variantId || null,
        qty: orderedQuantity,
        orderId,
        orderItemId: item.id,
        createdBy,
        metadata: { reason },
        transaction,
    });
};

const releaseOrderCoupons = async (order, transaction) => {
    const appliedCouponIds = Array.from(new Set([
        ...(Array.isArray(order.appliedDiscounts) ? order.appliedDiscounts.map((item) => item.couponId).filter(Boolean) : []),
        order.couponId,
    ].filter(Boolean)));

    if (appliedCouponIds.length === 0) return;

    const usages = await CouponUsage.findAll({
        where: { orderId: order.id, couponId: { [Op.in]: appliedCouponIds } },
        transaction,
    });

    const actualCouponIds = [...new Set(usages.map((u) => u.couponId).filter(Boolean))];
    if (actualCouponIds.length > 0) {
        await CouponUsage.destroy({
            where: { orderId: order.id, couponId: { [Op.in]: actualCouponIds } },
            transaction,
        });

        await Coupon.update(
            { usedCount: sequelize.literal('GREATEST(used_count - 1, 0)') },
            { where: { id: { [Op.in]: actualCouponIds } }, transaction }
        );
    }
};

const releaseOrderReservationsAndCoupons = async (order, transaction) => {
    if (order.giftCardAmountPaise) {
        await require('../giftCard/giftCard.service').settle(order.id, 'released', transaction);
    }
    if (order.inventoryReleasedAt) {
        return [];
    }

    const orderItems = order.items || await OrderItem.findAll({
        where: { orderId: order.id },
        transaction,
    });

    const eventBuffer = [];
    const variantProductIdsToSync = new Set();
    for (const item of orderItems) {
        if (!item.productId || item.unlimitedStock || Number(item.quantity) <= 0) continue;
        if (item.isCombo) {
            await restockOrderItemInventory({ item, quantity: item.quantity, orderId: order.id, reason: 'order_cancelled_combo_constituents', transaction });
            eventBuffer.push({ name: PRODUCT_EVENTS.STOCK_CHANGED, payload: { productId: item.productId, change: item.quantity, type: 'restock' } });
            continue;
        }
        await InventoryService.release({
            productId: item.productId,
            variantId: item.variantId || null,
            qty: Number(item.quantity),
            orderId: order.id,
            orderItemId: item.id,
            metadata: {
                reason: 'order_cancel_or_release',
            },
            transaction,
            syncParent: false,
        });
        if (item.variantId) variantProductIdsToSync.add(String(item.productId));

        eventBuffer.push({
            name: PRODUCT_EVENTS.STOCK_CHANGED,
            payload: {
                productId: item.productId,
                variantId: item.variantId || null,
                change: item.quantity,
                type: 'release'
            }
        });
    }

    for (const productId of variantProductIdsToSync) {
        await InventoryService.syncParentProductFromVariants(productId, transaction);
    }

    await order.update({ inventoryReleasedAt: new Date() }, { transaction });
    await releaseOrderCoupons(order, transaction);

    return eventBuffer;
};

const FINAL_REFUND_STATUSES = Object.freeze(['refunded', 'partially_refunded']);
const OPEN_REFUND_STATUSES = Object.freeze(['refund_initiated', 'refund_processing']);
const REFUND_FIRST_CHECK_DELAY_MS = 5 * 60_000;
const REFUND_RECHECK_DELAY_MS = 15 * 60_000;
const money = (value) => Number(Number(value || 0).toFixed(2));

const getCapturedPaymentAmount = (payment, order = {}) => {
    if (!payment) return 0;
    if (payment.provider === 'cod') {
        const collected = money(payment.metadata?.codCollectedAmount);
        if (collected > 0) return collected;
        const paymentAmount = money(payment.amount);
        const orderTotal = money(order.total);
        if (normalizePaymentStatus(payment.status, payment.provider) === 'paid_cod') {
            return paymentAmount || orderTotal;
        }
        if (paymentAmount > 0 && paymentAmount < orderTotal) {
            return paymentAmount;
        }
        return 0;
    }
    if (order.giftCardAmountPaise && !payment.metadata?.lateSettlement) {
        return money(Number(payment.amount) + order.giftCardAmountPaise / 100);
    }
    return money(payment.amount || order.total);
};

const canRefundCapturedPayment = (payment, order) => {
    if (!payment) return false;
    if (payment.provider === 'cod') return getCapturedPaymentAmount(payment, order) > 0;
    const normalizedStatus = normalizePaymentStatus(payment.status, payment.provider);
    return isPaymentSettled(payment.status, payment.provider) || ['partially_refunded', 'refunded'].includes(normalizedStatus);
};

const getRestoredPaymentStatusAfterPartialRefund = (payment, order = {}) => {
    const provider = payment?.provider || order?.paymentMethod;
    if (provider === 'cod') {
        const orderTotal = money(order?.total);
        const collectedAmount = money(
            payment?.metadata?.codCollectedAmount
            || (money(payment?.metadata?.codDueAmount) === 0 ? payment?.amount : 0)
        );
        return orderTotal > 0 && collectedAmount >= orderTotal ? 'paid_cod' : 'pending_cod';
    }
    return 'paid_online';
};

const repairItemScopedPartialRefundPaymentStatus = async (order, transaction = null) => {
    if (!order) return order;
    const payment = order.Payment || await Payment.findOne({
        where: { orderId: order.id },
        transaction,
    });
    if (!payment || payment.status !== 'partially_refunded') return order;

    const refundedAmount = money(payment.metadata?.refundedAmount);
    const orderTotal = money(order.total);
    if (orderTotal <= 0 || refundedAmount >= orderTotal) return order;

    await payment.update({
        status: getRestoredPaymentStatusAfterPartialRefund(payment, order),
        metadata: {
            ...(payment.metadata || {}),
            itemScopedRefundAmount: refundedAmount,
            refundDueAmount: 0,
            orderRefundBalanceAmount: 0,
        },
    }, { transaction });
    return order;
};

const isCodPaymentShippable = (payment, order) => {
    const normalizedPaymentStatus = normalizePaymentStatus(payment?.status, payment?.provider || order?.paymentMethod);
    if (['pending_cod', 'paid_cod'].includes(normalizedPaymentStatus)) return true;
    if (['refunded', 'partially_refunded'].includes(payment?.status)) {
        const refundedAmount = money(payment?.metadata?.refundedAmount);
        const orderTotal = money(order?.total);
        return orderTotal > 0 && refundedAmount < orderTotal;
    }
    return false;
};

const getRefundedAmount = async (orderId, transaction) => {
    const refunds = await OrderRefund.findAll({
        where: {
            orderId,
            status: { [Op.in]: FINAL_REFUND_STATUSES },
        },
        attributes: ['amount'],
        transaction,
    });
    return refunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
};

const getRefundExposureForReturn = async (returnId, transaction) => {
    if (!returnId) return 0;
    const refunds = await OrderRefund.findAll({
        where: {
            returnId,
            status: { [Op.in]: [...FINAL_REFUND_STATUSES, ...OPEN_REFUND_STATUSES] },
        },
        attributes: ['amount'],
        transaction,
    });
    return money(refunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0));
};

const getReturnRequestItemAmount = (returnRequest, order = {}) => {
    const items = returnRequest?.items || [];
    const orderSubtotal = Number(order?.subtotal || 0);

    // Collect per-line discounts from order.appliedDiscounts.lineDiscounts or individual applied coupon lineDiscounts
    const combinedLineDiscounts = {};
    let orderProductDiscount = 0;

    if (order?.appliedDiscounts) {
        if (typeof order.appliedDiscounts === 'object' && !Array.isArray(order.appliedDiscounts)) {
            if (order.appliedDiscounts.lineDiscounts && typeof order.appliedDiscounts.lineDiscounts === 'object') {
                Object.assign(combinedLineDiscounts, order.appliedDiscounts.lineDiscounts);
            }
            orderProductDiscount = Number(order.appliedDiscounts.orderDiscount || 0);
        } else if (Array.isArray(order.appliedDiscounts)) {
            for (const discount of order.appliedDiscounts) {
                orderProductDiscount += Number(discount?.orderDiscount || 0);
                if (discount?.lineDiscounts && typeof discount.lineDiscounts === 'object') {
                    for (const [key, val] of Object.entries(discount.lineDiscounts)) {
                        combinedLineDiscounts[key] = (combinedLineDiscounts[key] || 0) + Number(val || 0);
                    }
                }
            }
        }
    }

    // Fallback if appliedDiscounts had no orderDiscount specified:
    // Do NOT include shipping discounts in product return calculations!
    if (orderProductDiscount <= 0 && Number(order?.discountAmount || 0) > 0) {
        const shippingDiscountAmount = Array.isArray(order?.appliedDiscounts)
            ? order.appliedDiscounts.reduce((sum, d) => sum + Number(d?.shippingDiscount || 0), 0)
            : 0;
        orderProductDiscount = Math.max(0, Number(order.discountAmount) - shippingDiscountAmount);
    }

    const hasLineDiscounts = Object.keys(combinedLineDiscounts).length > 0;

    return money(items.reduce((sum, item) => {
        const orderItem = item.orderItem || {};
        const orderedQty = Number(orderItem.quantity || 0);
        const returnedQty = Number(item.quantity || 0);
        const itemTotal = Number(orderItem.total || 0);
        if (orderedQty <= 0 || returnedQty <= 0 || itemTotal <= 0) return sum;

        const returnedRatio = returnedQty / orderedQty;
        const lineItemAmount = itemTotal * returnedRatio;

        // Deduct discount: allocate from lineDiscounts first, then fall back to product-discount proration
        let itemDiscount = 0;
        const itemKey = orderItem.variantId ? `${orderItem.productId}:${orderItem.variantId}` : orderItem.productId;

        if (hasLineDiscounts) {
            const lineDiscount = Number(combinedLineDiscounts[itemKey] ?? combinedLineDiscounts[orderItem.productId] ?? 0);
            itemDiscount = lineDiscount * returnedRatio;
        } else if (orderProductDiscount > 0 && orderSubtotal > 0) {
            itemDiscount = (lineItemAmount / orderSubtotal) * orderProductDiscount;
        }

        const netItemSubtotal = Math.max(0, lineItemAmount - itemDiscount);

        // Include proportional tax if available
        let itemTax = 0;
        if (orderItem.taxBreakdown && typeof orderItem.taxBreakdown.totalTax === 'number') {
            itemTax = Number(orderItem.taxBreakdown.totalTax) * returnedRatio;
        }

        return sum + netItemSubtotal + itemTax;
    }, 0));
};

const createRefundRecord = async ({
    order,
    payment,
    amount,
    reason,
    actingUserId,
    returnId = null,
    refundScopeAmount = null,
    metadata = {},
    transaction,
    existingRefund = null,
}) => {
    const capturedAmount = getCapturedPaymentAmount(payment, order);
    const refundedAmount = await getRefundedAmount(order.id, transaction);
    const remainingRefundable = money(Math.max(capturedAmount - refundedAmount, 0));
    const refundAmount = money(amount ?? remainingRefundable);

    if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'Refund amount must be greater than 0');
    }
    if (refundAmount > remainingRefundable) {
        throw new AppError('VALIDATION_ERROR', 400, `Refund amount cannot exceed remaining refundable amount ${remainingRefundable.toFixed(2)}`);
    }

    const orderTotal = money(order.total);
    const nextTotalRefunded = money(refundedAmount + refundAmount);
    const fullRefundBasis = payment.metadata?.bankOffer?.discountPaise > 0
        ? capturedAmount
        : orderTotal > 0 ? orderTotal : capturedAmount;
    const isFullOrderRefund = fullRefundBasis > 0 && nextTotalRefunded >= fullRefundBasis;
    const scopedRefundBasis = money(refundScopeAmount || refundAmount);
    const refundStatus = scopedRefundBasis > 0 && refundAmount >= scopedRefundBasis ? 'refunded' : 'partially_refunded';
    const nextPaymentStatus = isFullOrderRefund
        ? 'refunded'
        : getRestoredPaymentStatusAfterPartialRefund(payment, order);
    const refundAttributes = {
        orderId: order.id,
        returnId,
        paymentId: payment.id,
        amount: refundAmount,
        currency: payment.currency || 'INR',
        status: refundStatus,
        providerRefundId: metadata.providerRefundId || existingRefund?.providerRefundId || null,
        reason,
        processedAt: new Date(),
        nextReconcileAt: null,
        metadata: {
            ...metadata,
            totalRefundedAmount: nextTotalRefunded,
            capturedAmount,
            refundScopeAmount: scopedRefundBasis,
            itemScoped: Boolean(returnId),
        },
    };
    let refund = existingRefund;
    if (refund) {
        await refund.update(refundAttributes, { transaction });
    } else {
        refund = await OrderRefund.create(refundAttributes, { transaction });
    }

    await payment.update({
        status: nextPaymentStatus,
        metadata: {
            ...(payment.metadata || {}),
            refundedAmount: nextTotalRefunded,
            refundDueAmount: returnId || isFullOrderRefund ? 0 : money(Math.max(capturedAmount - nextTotalRefunded, 0)),
            orderRefundBalanceAmount: returnId || isFullOrderRefund ? 0 : money(Math.max(fullRefundBasis - nextTotalRefunded, 0)),
            itemScopedRefundAmount: returnId ? nextTotalRefunded : payment.metadata?.itemScopedRefundAmount,
            lastRefundedBy: actingUserId,
            lastRefundedAt: new Date().toISOString(),
            fullyRefundedAt: isFullOrderRefund ? new Date().toISOString() : payment.metadata?.fullyRefundedAt,
        },
    }, { transaction });

    if (isFullOrderRefund) {
        await releaseOrderCoupons(order, transaction);
    }

    await logOrderHistory({
        orderId: order.id,
        entityType: 'OrderRefund',
        entityId: refund.id,
        statusGroup: 'refund',
        toStatus: refundStatus,
        changedBy: actingUserId,
        metadata: { amount: refundAmount, totalRefundedAmount: nextTotalRefunded, reason },
        transaction,
    });

    await addOrderHistoryEvent({
        orderId: order.id,
        eventType: 'refund',
        description: `${refundStatus === 'refunded' ? 'Full' : 'Partial'} refund of ${refundAmount.toFixed(2)} recorded.`,
        actorId: actingUserId,
        actorType: 'admin',
        metadata: { refundId: refund.id, amount: refundAmount, status: refundStatus },
        transaction,
    });

    return refund;
};

const getPaymentSettings = async () => {
    const rows = await Setting.findAll({ where: { group: 'payments' } });
    return rows.reduce(
        (settings, row) => {
            let parsedValue = row.value;
            if (parsedValue === 'true') parsedValue = true;
            else if (parsedValue === 'false') parsedValue = false;
            return { ...settings, [row.key]: parsedValue };
        },
        { ...DEFAULT_PAYMENT_SETTINGS }
    );
};

const ensurePaymentMethodEnabled = async (paymentMethod) => {
    if (!PAYMENT_METHODS.includes(paymentMethod)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid payment method');
    }

    const paymentSettings = await getPaymentSettings();
    const enabledKey = `${paymentMethod}Enabled`;
    if (paymentSettings[enabledKey] !== true) {
        throw new AppError('VALIDATION_ERROR', 400, 'Selected payment method is not available');
    }

    if (paymentMethod !== 'cod') {
        const statuses = await PaymentService.getGatewayStatuses();
        const gateway = statuses.find(s => s.id === paymentMethod);
        if (gateway && !gateway.connected) {
            throw new AppError(
                'PAYMENT_UNAVAILABLE',
                503,
                `${PAYMENT_METHOD_NAMES[paymentMethod]} is enabled for display but its gateway integration is not connected yet`

            );
        }
    }
};

const placeOrder = async (userId, payload, { sandboxDownload = false } = {}) => {
    const { shippingAddressId, couponCode, couponCodes = [], notes, buyNowItem = null, paymentMethod = 'razorpay' } = payload;
    const guestSessionId = userId ? null : (payload.sessionId || null);
    if (!userId && !isGuestSessionId(guestSessionId)) {
        throw new AppError('VALIDATION_ERROR', 400, 'A valid guest session ID is required for guest checkout');
    }
    const idempotencyKey = payload.idempotencyKey || payload.checkoutSessionId || null;
    const intentPayload = { ...payload };
    if (intentPayload.giftCardCode) {
        intentPayload.giftCardCode = require('../giftCard/giftCard.service').digest('gift-card', intentPayload.giftCardCode.toUpperCase());
    }
    delete intentPayload.idempotencyKey;
    delete intentPayload.checkoutSessionId;
    delete intentPayload.utmSource;
    delete intentPayload.utmMedium;
    delete intentPayload.utmCampaign;
    delete intentPayload.sessionId;
    const idempotencyPayloadHash = idempotencyKey ? hashOrderIntent(intentPayload) : null;
    const idempotencyWhere = idempotencyKey
        ? getOrderIdempotencyWhere({ userId, guestSessionId, idempotencyKey })
        : null;
    if (idempotencyKey) {
        const priorOrder = await Order.findOne({ where: idempotencyWhere });
        if (priorOrder) return { order: assertMatchingOrderIntent(priorOrder, idempotencyPayloadHash), idempotentReplay: true };
    }
    let cart = null;
    let checkoutItems = [];

    const { features } = await SettingsService.getFeatures();
    
    if (!userId && !features.guestCheckout) {
        throw new AppError('FORBIDDEN', 403, 'Guest checkout is disabled. Please log in or register to place an order.');
    }
    let paymentMethodError;
    try {
        if (sandboxDownload && (!userId || !features.checkout || paymentMethod !== 'razorpay' || !buyNowItem)) {
        throw new AppError('DIGITAL_SANDBOX_UNAVAILABLE', 403, 'Sandbox testing requires a signed-in tester and Ecommerce mode.');
    }
    await ensurePaymentMethodEnabled(paymentMethod);
    } catch (error) {
        if (!payload.giftCardCode || !(error instanceof AppError)) throw error;
        paymentMethodError = error;
    }

    if (buyNowItem?.productId) {
        checkoutItems = [await loadBuyNowItem(buyNowItem)];
    } else {
        const cartWhere = { status: 'active' };
        if (userId) {
            cartWhere.userId = userId;
        } else {
            if (!guestSessionId) {
                throw new AppError('VALIDATION_ERROR', 400, 'Session ID is required for guest checkout');
            }
            cartWhere.sessionId = guestSessionId;
            cartWhere.userId = null;
        }

        cart = await Cart.findOne({
            where: cartWhere,
            include: [{
                model: CartItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        include: [
                            { model: Category, as: 'categories' },
                            { model: Brand, as: 'brand' },
                            { model: ProductImage, as: 'images' },
                        ],
                    },
                    { model: ProductVariant, as: 'variant' }
                ]
            }]
        });

        if (!cart || !cart.items || cart.items.length === 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'Cart is empty');
        }

        checkoutItems = cart.items;
    }

    const hasPhysicalItems = checkoutItems.some(i => i.product?.requiresShipping !== false);
    if (!hasPhysicalItems && paymentMethod === 'cod') {
        throw new AppError('COD_UNAVAILABLE', 400, 'Cash on delivery is not available for orders containing only digital products. Please select an online payment method.');
    }

    let address = null;
    let shippingAddressSnapshot = { digital: true };
    if (shippingAddressId) {
        const addressWhere = { id: shippingAddressId };
        if (userId) {
            addressWhere.userId = userId;
        } else {
            addressWhere.userId = null;
            if (guestSessionId) {
                addressWhere.sessionId = guestSessionId;
            }
        }
        address = await Address.findOne({ where: addressWhere });

        if (!address && hasPhysicalItems) {
            throw new AppError('NOT_FOUND', 404, 'Shipping address not found');
        }
        if (address) {
            shippingAddressSnapshot = address.toJSON();
        }
    } else if (hasPhysicalItems) {
        throw new AppError('VALIDATION_ERROR', 400, 'Shipping address is required for items requiring delivery');
    }
    if (hasPhysicalItems) {
        const phone = String(shippingAddressSnapshot.phone ?? '').trim();
        if (!shippingPhoneCharacters.test(phone) || !shippingMobilePattern.test(phone.replace(/\D/g, ''))) {
            const message = phone ? shippingPhone.invalidMessage : shippingPhone.missingMessage;
            throw new AppError('SHIPPING_PHONE_INVALID', 400, `${message} Edit your delivery address to continue.`);
        }
    }
    if (!userId && hasPhysicalItems) {
        if (!payload.guestEmail) {
            throw new AppError('VALIDATION_ERROR', 400, 'Enter your email address for delivery updates.');
        }
        shippingAddressSnapshot.email = payload.guestEmail.trim().toLowerCase();
    }

    const settingsMap = await buildSettingsSnapshot(['tax', 'shipping']);
    const getLocalSetting = (key, defaultVal) => settingsMap[key] !== undefined ? settingsMap[key] : defaultVal;

    const labelPresets = await getSaleLabels().catch(() => []);
        let transactionResult;
        try {
        transactionResult = await sequelize.transaction(async (t) => {
        // A cart may have been read by two checkouts before either starts its
        // order transaction. Lock and recheck it here so only one order can
        // consume the same cart snapshot.
        if (cart) {
            const lockedCart = await Cart.findByPk(cart.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
            if (!lockedCart || lockedCart.status !== 'active') {
                throw new AppError('CONFLICT', 409, 'This cart has already been submitted. Refresh your cart before placing another order.');
            }
            cart = lockedCart;
            const currentCartItems = await CartItem.findAll({
                where: { cartId: lockedCart.id },
                transaction: t,
                include: [
                    { model: Product, as: 'product', include: [{ model: Category, as: 'categories' }, { model: Brand, as: 'brand' }, { model: ProductImage, as: 'images' }] },
                    { model: ProductVariant, as: 'variant' },
                ],
            });
            checkoutItems = currentCartItems.map((item) => ({
                productId: item.productId,
                variantId: item.variantId || null,
                quantity: item.quantity,
                product: item.product,
                variant: item.variant || null,
            }));
            if (checkoutItems.length === 0) {
                throw new AppError('VALIDATION_ERROR', 400, 'Your cart is empty. Add an item before placing an order.');
            }
        }
        let subtotal = 0;

        const downloadAssets = new Set();
        for (const item of checkoutItems) {
            const product = item.product;
            if (!product) {
                throw new AppError('VALIDATION_ERROR', 400, 'One or more products in your cart are no longer available. Please clear your cart and try again.');
            }
            if ((sandboxDownload ? product.status !== 'draft' : product.status !== 'published') || product.isEnabled === false) {
                throw new AppError('VALIDATION_ERROR', 400, `"${product.name}" is not available for purchase. Please remove it from your cart.`);
            }

            const currentProduct = await Product.findByPk(product.id, { transaction: t, lock: Transaction.LOCK.UPDATE });
            if (!currentProduct || (sandboxDownload ? currentProduct.status !== 'draft' : currentProduct.status !== 'published') || currentProduct.isEnabled === false) {
                throw new AppError(
                    'VALIDATION_ERROR',
                    400,
                    `"${product.name}" is no longer available. Please remove it from your cart before checkout.`
                );
            }

            if (Boolean(product.downloadEnabled) !== Boolean(currentProduct.downloadEnabled)
                || (product.requiresShipping === false) !== (currentProduct.requiresShipping === false)) {
                throw new AppError('CONFLICT', 409, 'Delivery options changed. Refresh your cart before checkout.');
            }

            const plainCurrentProduct = typeof currentProduct.toJSON === 'function' ? currentProduct.toJSON() : { ...currentProduct };
            if (!plainCurrentProduct.saleLabelResolved && plainCurrentProduct.saleLabel) {
                plainCurrentProduct.saleLabelResolved = resolveSaleLabel(plainCurrentProduct.saleLabel, labelPresets);
            }
            
            const pricingTime = new Date();
            let pricing = getVariantPricing(plainCurrentProduct, null, pricingTime);

            if (item.variantId) {
                const currentVariant = await ProductVariant.findOne({
                    where: { id: item.variantId, productId: product.id, isActive: true },
                    include: [orderVariantOptionsInclude],
                    transaction: t,
                });
                if (!currentVariant) {
                    throw new AppError('VALIDATION_ERROR', 400, `The selected option for "${product.name}" is no longer available.`);
                }

                pricing = getVariantPricing(plainCurrentProduct, currentVariant, pricingTime);
                item.variant = currentVariant;
            } else {
                const activeVariantCount = await ProductVariant.count({
                    where: { productId: product.id, isActive: true },
                    transaction: t,
                });
                if (currentProduct.type === 'variable' || activeVariantCount > 0) {
                    throw new AppError('VALIDATION_ERROR', 400, `Please select a product option for "${product.name}" before checkout.`);
                }
            }

            // Catalog products can be saved without selling prices. A later mode
            // switch must never turn an unpriced item into a free order.
            const configuredPrice = item.variantId ? item.variant?.price : plainCurrentProduct.price;
            if (configuredPrice === null || configuredPrice === undefined || !Number.isFinite(Number(configuredPrice)) || Number(configuredPrice) <= 0) {
                throw new AppError('PRODUCT_NOT_READY', 400, `Set a price for "${product.name}" before checkout.`);
            }

            subtotal += pricing.unitPrice * item.quantity;
            item.currentPrice = pricing.unitPrice;
            item.isSaleItem = pricing.savingsAmount > 0 || isSaleActive(plainCurrentProduct, pricingTime);
            item.digitalAssetId = await DigitalDownloadService.findCheckoutAsset(currentProduct, item.variantId, t, { sandboxDownload, quantity: item.quantity });
            if (item.digitalAssetId) {
                if (downloadAssets.has(item.digitalAssetId)) {
                    throw new AppError('DIGITAL_QUANTITY_INVALID', 400, 'Remove duplicate downloads before checkout.');
                }
                downloadAssets.add(item.digitalAssetId);
            }
            if (sandboxDownload && !item.digitalAssetId) {
                throw new AppError('DIGITAL_FILE_REQUIRED', 422, 'Choose a draft download with a scanned file.');
            }
            if (item.digitalAssetId && paymentMethod === 'cod') {
                throw new AppError('COD_UNAVAILABLE', 400, 'Choose online payment for orders containing a digital download.');
            }
            item.currentProduct = {
                ...(typeof currentProduct.toJSON === 'function' ? currentProduct.toJSON() : currentProduct),
                images: product.images || [],
                categories: product.categories || [],
                brand: product.brand || null,
            };
        }

        const originState = getLocalSetting('tax.originState', '') || getLocalSetting('shipping.warehouseState', '') || getLocalSetting('general.state', '');
        const destinationState = shippingAddressSnapshot.state || '';
        const hasDownloads = checkoutItems.some((item) => item.digitalAssetId);
        const billingState = hasDownloads ? payload.billingState?.trim() : null;
        if (hasDownloads && (!billingState || billingState.length > 100)) {
            throw new AppError('BILLING_STATE_REQUIRED', 400, 'Enter your billing state or province for the digital download.');
        }
        if (hasDownloads && !userId && !payload.guestEmail) {
            throw new AppError('VALIDATION_ERROR', 400, 'Enter the email address for your downloads.');
        }

        const requestedCouponCodes = [...new Set([
            ...couponCodes,
            couponCode,
        ].filter(Boolean).map((code) => String(code).trim().toUpperCase()))];

        let shippingQuote = null;
        let shippingCost = 0;
        let shippingTaxAmount = 0;

        if (hasPhysicalItems) {
            shippingQuote = await ShippingService.validateQuoteForOrder(userId, {
                ...payload,
                shippingAddressId,
                paymentMethod,
                couponCode,
                couponCodes,
                buyNowItem,
            });
            shippingCost = Number(shippingQuote.shippingCost || 0);
            shippingTaxAmount = Number(shippingQuote.taxAmount || 0);
        }

        const quotedShippingCost = shippingCost;

        let orderDiscountAmount = 0;
        let appliedCoupon = null;
        let couponBenefits = null;

        // Harden: Check if coupons feature is enabled before resolving
        const couponCodesToResolve = features.coupons ? requestedCouponCodes : [];
        const normalizedGuestEmail = !userId && payload.guestEmail ? payload.guestEmail.trim().toLowerCase() : null;

        couponBenefits = await CouponService.resolveCoupons(couponCodesToResolve, userId, {
            cartSubtotal: subtotal,
            cartItems: checkoutItems,
            shippingCost: quotedShippingCost,
            transaction: t,
            guestSessionId,
            guestEmail: normalizedGuestEmail,
        });

        orderDiscountAmount = Number(couponBenefits?.orderDiscount || 0);
        appliedCoupon = couponBenefits?.primaryCoupon || couponBenefits?.coupon || null;

        let shippingDiscount = 0;
        if (couponBenefits?.freeShipping && shippingCost > 0) {
            shippingDiscount = Number(couponBenefits.shippingDiscount || shippingCost || 0);
            if (shippingDiscount === 0) {
                shippingDiscount = shippingCost;
            }
            shippingTaxAmount = 0;
        }

        let totalTax = 0;
        const itemTaxBreakdowns = [];
        for (const item of checkoutItems) {
            const effectiveTax = TaxService.getEffectiveTax(item.currentProduct, settingsMap);
            const itemSubtotal = item.currentPrice * item.quantity;
            const itemKey = item.variantId ? `${item.productId}:${item.variantId}` : item.productId;

            // Allocate targeted discounts only to eligible tax lines
            let itemDiscount = 0;
            if (couponBenefits?.lineDiscounts && (couponBenefits.lineDiscounts[itemKey] !== undefined || couponBenefits.lineDiscounts[item.productId] !== undefined)) {
                itemDiscount = Number(couponBenefits.lineDiscounts[itemKey] ?? couponBenefits.lineDiscounts[item.productId] ?? 0);
            } else if (orderDiscountAmount > 0) {
                const isEligible = appliedCoupon && typeof CouponService.matchesCouponTarget === 'function' ? CouponService.matchesCouponTarget(appliedCoupon, {
                    productId: item.productId,
                    brandId: item.currentProduct.brandId || item.currentProduct.brand?.id,
                    categoryIds: Array.isArray(item.currentProduct.categories) ? item.currentProduct.categories.map((c) => c.id) : [],
                    isSaleItem: item.isSaleItem,
                }) : true;
                if (isEligible) {
                    const eligibleSubtotal = checkoutItems.reduce((sum, ci) => {
                        const match = appliedCoupon && typeof CouponService.matchesCouponTarget === 'function' ? CouponService.matchesCouponTarget(appliedCoupon, {
                            productId: ci.productId,
                            brandId: ci.currentProduct.brandId || ci.currentProduct.brand?.id,
                            categoryIds: Array.isArray(ci.currentProduct.categories) ? ci.currentProduct.categories.map((c) => c.id) : [],
                            isSaleItem: ci.isSaleItem,
                        }) : true;
                        return match ? sum + (ci.currentPrice * ci.quantity) : sum;
                    }, 0);
                    itemDiscount = eligibleSubtotal > 0
                        ? Math.round((itemSubtotal / eligibleSubtotal) * orderDiscountAmount * 100) / 100
                        : 0;
                }
            }
            const taxableItemSubtotal = Math.max(0, itemSubtotal - itemDiscount);
            const itemDestinationState = item.digitalAssetId ? billingState : destinationState;

            const itemTaxBreakdown = TaxService.computeItemTax(
                effectiveTax, 
                taxableItemSubtotal,
                itemDestinationState,
                originState
            );
            
            if (!itemTaxBreakdown || typeof itemTaxBreakdown.totalTax !== 'number' || !Number.isFinite(itemTaxBreakdown.totalTax)) {
                throw new AppError('VALIDATION_ERROR', 500, `Tax calculation failed for "${item.currentProduct.name}"`);
            }
            
            item.taxBreakdown = itemTaxBreakdown;
            itemTaxBreakdowns.push({
                productId: item.productId,
                variantId: item.variantId || null,
                subtotal: Number(taxableItemSubtotal.toFixed(2)),
                ...(hasDownloads ? { destinationState: itemDestinationState } : {}),
                ...itemTaxBreakdown,
            });
            totalTax += itemTaxBreakdown.totalTax;
        }
        totalTax = Number(totalTax.toFixed(2));
        const orderTaxBreakdown = TaxService.summarizeTaxBreakdown(itemTaxBreakdowns, {
            originState,
            destinationState: hasPhysicalItems ? destinationState : billingState || destinationState,
        });

        const discountAmount = Number((orderDiscountAmount + shippingDiscount).toFixed(2));

        const total = Number(Math.max(0, subtotal + totalTax + quotedShippingCost + (shippingQuote?.taxIncluded ? 0 : shippingTaxAmount) - discountAmount).toFixed(2));

        const eventBuffer = [];

        for (const item of checkoutItems) {
            if (item.digitalAssetId) continue;
            const product = item.currentProduct;
            
            if (item.variantId) {
                await InventoryService.reserve({
                    productId: item.productId,
                    variantId: item.variantId,
                    qty: Number(item.quantity),
                    metadata: {
                        reason: 'order_placement_reserve',
                    },
                    transaction: t,
                });
            } else if (product.type === 'combo') {
                // Combo products: validate virtual stock against all constituents.
                // Stock deduction happens per-constituent after OrderItem creation.
                await productComboService.validateComboStock(product.id, item.quantity, t);
            } else {
                await InventoryService.reserve({
                    productId: product.id,
                    variantId: null,
                    qty: Number(item.quantity),
                    metadata: {
                        reason: 'order_placement_reserve',
                    },
                    transaction: t,
                });
            }
            
            eventBuffer.push({
                name: PRODUCT_EVENTS.STOCK_CHANGED,
                payload: {
                    productId: product.id,
                    variantId: item.variantId || null,
                    change: -item.quantity,
                    type: 'reservation'
                }
            });
        }

        const crypto = require('crypto');
        const dateStr = new Date().toISOString().slice(0,10).replace(/-/g,'');
        const randStr = crypto.randomBytes(3).toString('hex').toUpperCase();
        const orderNumber = `ORD-${dateStr}-${randStr}`;

        // Free orders (100% coupon): settle immediately, no provider session.
        let giftCard = null;
        let giftCardAmountPaise = null;
        const giftCards = payload.giftCardCode ? require('../giftCard/giftCard.service') : null;
        if (giftCards) {
            const currency = await Setting.findOne({ where: { group: 'general', key: 'currency' }, transaction: t });
            if (paymentMethod !== 'razorpay' || String(currency?.value || 'INR').toUpperCase() !== 'INR') {
                throw new AppError('GIFT_CARD_PAYMENT_METHOD', 422, 'Use Razorpay for INR gift card checkout.');
            }
            giftCard = await giftCards.findCard(payload.giftCardCode, t);
            giftCardAmountPaise = Math.min(Math.round(total * 100), giftCard.balance - giftCard.held) || null;
            if (paymentMethodError && (!giftCardAmountPaise || giftCardAmountPaise < Math.round(total * 100))) {
                throw paymentMethodError;
            }
        }
        const isFreeOnlineOrder = paymentMethod !== 'cod' && Math.round(total * 100) === (giftCardAmountPaise || 0);
        const downloadOnly = !hasPhysicalItems && checkoutItems.every((item) => item.digitalAssetId);
        if (downloadOnly) shippingAddressSnapshot.downloadOnly = true;
        if (sandboxDownload) {
            if (!downloadOnly || isFreeOnlineOrder) throw new AppError('DIGITAL_SANDBOX_INVALID', 422, 'Choose a priced draft download.');
            shippingAddressSnapshot.downloadSandbox = true;
        }
        const initialOrderStatus = paymentMethod === 'cod' ? ORDER_DEFAULT_STATUS : (isFreeOnlineOrder ? 'processing' : 'pending_payment');
        const initialPaymentStatus = paymentMethod === 'cod' ? 'pending_cod' : (isFreeOnlineOrder ? 'paid_online' : 'payment_pending');

        const order = await Order.create({
            orderNumber,
            userId,
            guestSessionId,
            guestEmail: !userId && payload.guestEmail ? payload.guestEmail.trim().toLowerCase() : null,
            status: initialOrderStatus,
            orderShippingStatus: hasPhysicalItems || downloadOnly ? 'not_shipped' : 'delivered',
            putBackStatus: null,
            putBackProcessingStatus: false,
            paymentMethod,
            subtotal,
            tax: totalTax,
            taxBreakdown: orderTaxBreakdown,
            shippingCost,
            shippingQuoteId: shippingQuote?.quoteId || null,
            shippingSnapshot: shippingQuote ? {
                quoteId: shippingQuote.quoteId || null,
                provider: shippingQuote.providerCode || shippingQuote.provider || 'manual',
                providerName: shippingQuote.providerName || 'Manual Shipping',
                shippingCost,
                currency: shippingQuote.currency || 'INR',
                taxIncluded: shippingQuote.taxIncluded === true,
                taxAmount: shippingTaxAmount,
                taxBreakdown: shippingQuote.taxBreakdown || null,
                codAvailable: shippingQuote.codAvailable === true,
                estimatedDeliveryDays: shippingQuote.estimatedDeliveryDays || null,
                serviceable: shippingQuote.serviceable === true,
                defaultPackage: shippingQuote.defaultPackage || null,
                parcelPlan: Array.isArray(shippingQuote.parcelPlan) ? shippingQuote.parcelPlan : [],
                pricingMode: shippingQuote.pricingMode || null,
            } : {
                quoteId: null,
                provider: 'digital',
                providerName: 'Digital Delivery',
                shippingCost: 0,
                currency: 'INR',
                taxIncluded: false,
                taxAmount: 0,
                taxBreakdown: null,
                codAvailable: false,
                serviceable: true,
                digital: true,
            },
            checkoutSessionId: shippingQuote?.checkoutSessionId || payload.checkoutSessionId || payload.sessionId || null,
            utmSource: payload.utmSource || null,
            utmMedium: payload.utmMedium || null,
            utmCampaign: payload.utmCampaign || null,
            idempotencyKey,
            idempotencyPayloadHash,
            shippingCurrency: shippingQuote?.currency || 'INR',
            shippingTaxIncluded: shippingQuote?.taxIncluded === true,
            shippingTaxAmount,
            shippingTaxBreakdown: shippingQuote?.taxBreakdown || null,
            discountAmount,
            total,
            giftCardAmountPaise,
            couponId: appliedCoupon ? appliedCoupon.id : null,
            appliedDiscounts: (couponBenefits?.appliedCoupons || []).map((coupon) => ({
                couponId: coupon.id,
                code: coupon.code,
                name: coupon.name,
                type: coupon.type,
                applicationMode: coupon.applicationMode,
                orderDiscount: Number(coupon.orderDiscount || 0),
                shippingDiscount: Number(coupon.shippingDiscount || 0),
                totalDiscount: Number(coupon.totalDiscount || 0),
                lineDiscounts: coupon.lineDiscounts || null,
            })),
            billingLocationSnapshot: hasDownloads ? { state: billingState } : null,
            shippingAddressSnapshot,
            notes
        }, { transaction: t });

        if (giftCardAmountPaise) await giftCards.reserve(order, giftCard, giftCardAmountPaise, isFreeOnlineOrder, t);

        // For COD orders, create the Payment record immediately inside the transaction.
        // This mirrors how Razorpay creates a pending Payment; it is updated to 'completed'
        // by the admin "Mark COD as Collected" endpoint later.
        if (paymentMethod === 'cod') {
            const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' }, transaction: t });
            const currency = (currencySetting?.value || 'INR').toUpperCase();
            await Payment.create({
                orderId: order.id,
                provider: 'cod',
                transactionId: null,
                amount: total,
                currency,
                status: initialPaymentStatus,
            }, { transaction: t });
        } else if (isFreeOnlineOrder) {
            const currencySetting = await Setting.findOne({ where: { group: 'general', key: 'currency' }, transaction: t });
            const currency = (currencySetting?.value || 'INR').toUpperCase();
            await Payment.create({
                orderId: order.id,
                provider: paymentMethod,
                transactionId: `${giftCardAmountPaise ? 'gift' : 'free'}_${order.id}`,
                amount: 0,
                currency,
                status: 'paid_online',
                metadata: { freeOrder: !giftCardAmountPaise, giftCardAmountPaise, settledAt: new Date().toISOString() },
            }, { transaction: t });
        }

        for (const item of checkoutItems) {
            const isCombo = item.currentProduct?.type === 'combo';
            // Capture immutable combo snapshot at order time
            const comboSnapshot = isCombo
                ? await productComboService.buildComboSnapshot(item.productId, t)
                : null;

            const orderItem = await OrderItem.create({
                orderId: order.id,
                productId: item.productId,
                variantId: item.variantId || null,
                snapshotName: item.currentProduct.name,
                snapshotPrice: item.currentPrice,
                snapshotCostPrice: item.variant?.costPrice ?? item.currentProduct.costPrice ?? null,
                snapshotImage: getPrimaryProductImageUrl(item.currentProduct, item.variantId),
                snapshotSku: item.variant?.sku || item.currentProduct.sku || null,
                variantInfo: {
                    ...Object.fromEntries(Object.entries(item.variant?.toJSON?.() ?? item.variant ?? {})
                        .filter(([key]) => key !== 'costPrice')),
                    ...(!item.digitalAssetId && item.currentProduct?.unit ? { unit: item.currentProduct.unit } : {}),
                    isSaleItem: item.isSaleItem,
                },
                quantity: item.quantity,
                total: item.currentPrice * item.quantity,
                unlimitedStock: Boolean(item.digitalAssetId),
                taxBreakdown: item.taxBreakdown || null,
                isCombo,
                comboSnapshot,
            }, { transaction: t });

            if (item.digitalAssetId) {
                await DigitalDownloadService.recordPurchase(orderItem.id, item.digitalAssetId, t);
            }

            // Atomically deduct stock from each constituent for combo products
            if (isCombo) {
                await productComboService.deductComboStock(item.productId, item.quantity, t);
            }
        }

        await logOrderHistory({
            orderId: order.id,
            entityType: 'Order',
            entityId: order.id,
            statusGroup: 'order',
            toStatus: initialOrderStatus,
            changedBy: userId,
            metadata: { notes, paymentMethod },
            transaction: t,
        });

        if (paymentMethod === 'cod' || isFreeOnlineOrder) {
            await addOrderHistoryEvent({
                orderId: order.id,
                eventType: 'order_placed',
                description: giftCardAmountPaise ? 'Order paid in full with a gift card.' : isFreeOnlineOrder ? 'Free order was placed successfully (no payment required).' : 'Order was placed successfully.',
                actorId: userId,
                actorType: 'customer',
                transaction: t,
            });
        } else {
            await addOrderHistoryEvent({
                orderId: order.id,
                eventType: 'payment',
                description: 'Online payment was initiated. The order will be confirmed after payment succeeds.',
                actorId: userId,
                actorType: 'customer',
                transaction: t,
            });
        }

        const appliedCouponIds = (couponBenefits?.appliedCoupons || []).map((coupon) => coupon.id);
        for (const appliedItem of couponBenefits?.appliedCoupons || []) {
            await CouponUsage.create({
                couponId: appliedItem.id,
                userId,
                guestSessionId: userId ? null : guestSessionId,
                orderId: order.id
            }, { transaction: t });
        }
        if (appliedCouponIds.length > 0) {
            await Coupon.update(
                { usedCount: sequelize.literal('used_count + 1') },
                { where: { id: { [Op.in]: appliedCouponIds } }, transaction: t }
            );
        }

        if (cart) {
            await cart.update({ status: 'converted' }, { transaction: t });
        }
        
        if (downloadOnly && isFreeOnlineOrder) await syncOrderClosureIfComplete(order, t);

        // Finalize transaction
        return { order, eventBuffer };
        });
        } catch (error) {
            const constraint = error.original?.constraint || error.parent?.constraint || '';
            if (idempotencyKey && /idempotency/i.test(`${constraint} ${error.message || ''}`)) {
                const priorOrder = await Order.findOne({ where: idempotencyWhere });
                if (priorOrder) return { order: assertMatchingOrderIntent(priorOrder, idempotencyPayloadHash), idempotentReplay: true };
            }
            throw error;
        }
        const { order, eventBuffer } = transactionResult;

    // Emit all buffered events after commit
    eventBuffer.forEach(evt => events.emit(evt.name, evt.payload));

    events.emit(ORDER_EVENTS.PLACED, {
        orderId: order.id,
        orderNumber: order.orderNumber,
        userId: order.userId,
        total: order.total
    });


    // For COD orders skip the payment gateway entirely — order is already confirmed.
    // For online orders the client starts the provider session via
    // POST /payments/create-order (PaymentService.createOrder) after this
    // returns, so there is intentionally no gateway call inside this transaction.


    try {
        if (AuditService && AuditService.log) {
            await AuditService.log({
                userId,
                action: ACTIONS.CREATE,
                entity: ENTITIES.ORDER,
                entityId: order.id,
                changes: {
                    status: order.status,
                    total: order.total,
                    paymentMethod,
                },
            });
        }
    } catch (err) {}

    let notificationUser = null;
    try {
        notificationUser = await User.findByPk(userId, {
            include: [{ model: UserProfile, as: 'profile', required: false }],
        });
    } catch (err) {}

    try {
        if (NotificationService && NotificationService.sendToAdmins) {
            await NotificationService.sendToAdmins(
                'admin_new_order',
                ['email', 'sms', 'whatsapp'],
                {
                    customer_name: notificationUser
                        ? `${notificationUser.firstName || ''} ${notificationUser.lastName || ''}`.trim() || notificationUser.email
                        : 'Customer',
                    customer_email: notificationUser?.email || '',
                    order_number: order.orderNumber,
                    order_date: order.createdAt,
                    order_id: order.id,
                    order_total: order.total,
                    order_subtotal: order.subtotal,
                    shipping_total: order.shippingCost,
                    tax_total: order.tax,
                    discount_total: order.discountAmount,
                    payment_method: paymentMethod,
                },
                order.id
            );
        }
    } catch (err) {
        logger.error('Failed to queue admin new order notification', { orderId: order.id, error: err.message });
    }

    if (paymentMethod === 'cod') {
        try {
            if (NotificationService && NotificationService.sendToUser) {
                const user = notificationUser;
                if (user) {
                    await NotificationService.sendToUser(
                        'order_placed',
                        ['email', 'sms', 'whatsapp'],
                        user,
                        {
                            orderNumber: order.orderNumber,
                            orderDate: order.createdAt,
                            paymentMethod: PAYMENT_METHOD_NAMES[paymentMethod] || paymentMethod,
                            total: order.total,
                            firstName: user.firstName || 'Customer',
                        },
                        order.id
                    );
                }
            }
        } catch (err) {
            logger.error('Failed to send order placement notifications', { orderId: order.id, error: err.message });
        }
    }

    return {
        order,
    };
};

const requestGuestOrderClaim = async (userId) => {
    const user = await User.findByPk(userId);
    if (!user || user.status !== 'active') throw new AppError('NOT_FOUND', 404, 'Account not found');
    if (!user.emailVerified) throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Verify your account email before looking for guest orders.');

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    await sequelize.transaction(async (transaction) => {
        await GuestOrderClaimToken.destroy({ where: { userId, usedAt: null }, transaction });
        await GuestOrderClaimToken.create({ userId, tokenHash, expiresAt }, { transaction });
    });

    const websiteUrl = (process.env.CLIENT_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/+$/, '');
    const sent = await NotificationService.send('guest_order_claim', user.email, {
        customer_name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email,
        claim_url: `${websiteUrl}/account/orders/link-guest?token=${rawToken}`,
        expiry_minutes: 30,
    }, user.id);
    if (!sent) {
        await GuestOrderClaimToken.destroy({ where: { tokenHash } });
        throw new AppError('EMAIL_UNAVAILABLE', 503, 'We could not send the verification email. Please try again later.');
    }
    return { message: 'If your account email is verified, a secure link has been sent to your email address.' };
};

const claimGuestOrders = async (userId, rawToken) => {
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    return sequelize.transaction(async (transaction) => {
        const token = await GuestOrderClaimToken.findOne({
            where: { userId, tokenHash, usedAt: null, expiresAt: { [Op.gt]: new Date() } },
            transaction,
            lock: transaction.LOCK.UPDATE,
        });
        if (!token) throw new AppError('INVALID_OR_EXPIRED_TOKEN', 400, 'This order-linking link is invalid or has expired. Request a new one.');

        const user = await User.findByPk(userId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!user || user.status !== 'active' || !user.emailVerified) {
            throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Verify your account email before linking guest orders.');
        }
        const normalizedEmail = user.email.trim().toLowerCase();
        const orders = await Order.findAll({
            where: { userId: null, guestEmail: normalizedEmail },
            attributes: ['id', 'orderNumber'],
            transaction,
            lock: transaction.LOCK.UPDATE,
        });

        for (const order of orders) {
            await order.update({ userId, guestSessionId: null }, { transaction });
            await addOrderHistoryEvent({
                orderId: order.id,
                eventType: 'guest_order_linked',
                description: 'Guest order linked to the verified customer account.',
                actorId: userId,
                actorType: 'customer',
                metadata: { orderNumber: order.orderNumber, email: normalizedEmail },
                transaction,
            });
        }

        const orderIds = orders.map((o) => o.id);
        if (orderIds.length > 0) {
            await CouponUsage.update(
                { userId, guestSessionId: null },
                {
                    where: {
                        orderId: { [Op.in]: orderIds },
                        userId: null,
                    },
                    transaction,
                }
            );
        }
        await token.update({ usedAt: new Date() }, { transaction });
        return { linkedCount: orders.length };
    });
};

const getOrders = async (userId, isAdmin, page = 1, limit = 20, filters = {}) => {
    const { limit: lmt, offset } = getPagination(page, limit);
    const where = isAdmin ? {} : { userId };
    const andClauses = [];

    const normalizedStatus = typeof filters.status === 'string' ? filters.status.trim() : '';
    const normalizedShippingStatus = typeof filters.orderShippingStatus === 'string' ? filters.orderShippingStatus.trim() : '';
    const normalizedSearch = typeof filters.search === 'string' ? filters.search.trim() : '';
    const productId = filters.productId;
    // Apply product filter with EXISTS so list query and grouped count query
    // can share identical predicates without fragile include/group behavior.
    if (productId) {
        andClauses.push(
            sequelize.where(
                sequelize.literal(`EXISTS (
                    SELECT 1
                    FROM order_items AS oi
                    WHERE oi.order_id = "Order"."id"
                      AND oi.product_id = ${sequelize.escape(productId)}
                )`),
                true
            )
        );
    }


    // if (normalizedStatus) {
    //     where.status = normalizedStatus;
    // }

    if (normalizedStatus) {
        const requested = normalizedStatus.split(',').map(s => s.trim()).filter(Boolean);
        const displayShippingStatus = {
            shipped: ['shipped', 'partially_shipped', 'in_transit'],
            out_for_delivery: ['out_for_delivery', 'partially_out_for_delivery'],
            partially_delivered: ['partially_delivered'],
            delivered: ['delivered'],
        };
        const displayStatuses = requested.filter((status) => Object.prototype.hasOwnProperty.call(displayShippingStatus, status));
        const orderStatuses = requested.filter((status) => !Object.prototype.hasOwnProperty.call(displayShippingStatus, status) && status !== 'placed');
        const statusClauses = [];
        if (orderStatuses.length) statusClauses.push({ status: orderStatuses.length === 1 ? orderStatuses[0] : { [Op.in]: orderStatuses } });
        for (const status of displayStatuses) {
            statusClauses.push({ orderShippingStatus: { [Op.in]: displayShippingStatus[status] } });
        }
        if (requested.includes('placed')) {
            statusClauses.push({ status: { [Op.in]: ['confirmed', 'on_hold'] }, orderShippingStatus: 'not_shipped' });
        }
        if (statusClauses.length === 1) Object.assign(where, statusClauses[0]);
        else if (statusClauses.length > 1) andClauses.push({ [Op.or]: statusClauses });
    }

    if (normalizedShippingStatus) {
        const shippingStatuses = normalizedShippingStatus.split(',').map(s => s.trim()).filter(Boolean);
        where.orderShippingStatus = shippingStatuses.length === 1 ? shippingStatuses[0] : { [Op.in]: shippingStatuses };
    }

    const include = [];

    if (isAdmin) {
        include.push({
            model: User,
            attributes: ADMIN_ORDER_LIST_USER_ATTRIBUTES,
            required: false,
        });
        include.push({
            model: Payment,
            attributes: ADMIN_ORDER_PAYMENT_ATTRIBUTES,
            required: false,
        });

    } 

    // Always include OrderItem → Product for the user's order list
    include.push({
        model: OrderItem,
        as: 'items',
        required: false,
        include: [
            {
                model: Product,
                as: 'product',
                attributes: ['id', 'name'],
                required: false,
            },
        ],
    });

    if (normalizedSearch) {
        const searchPattern = `%${normalizedSearch}%`;
        const searchClauses = [
            { orderNumber: { [Op.iLike]: searchPattern } },
            { status: { [Op.iLike]: searchPattern } },
            // Avoid fragile nested-include alias references in paginated/count queries.
            // Use EXISTS against order_items/products so Postgres always has a valid FROM path.
            sequelize.where(
                sequelize.literal(`EXISTS (
                    SELECT 1
                    FROM order_items AS oi
                    INNER JOIN products AS p ON p.id = oi.product_id
                    WHERE oi.order_id = "Order"."id"
                      AND p.name ILIKE ${sequelize.escape(searchPattern)}
                )`),
                true
            ),
        ];
        if (isAdmin) {
            searchClauses.push(
                sequelize.where(
                    sequelize.literal(`EXISTS (
                        SELECT 1
                        FROM users AS u
                        WHERE u.id = "Order"."user_id"
                          AND (
                            u.first_name ILIKE ${sequelize.escape(searchPattern)}
                            OR u.last_name ILIKE ${sequelize.escape(searchPattern)}
                            OR (u.first_name || ' ' || u.last_name) ILIKE ${sequelize.escape(searchPattern)}
                            OR u.email ILIKE ${sequelize.escape(searchPattern)}
                          )
                    )`),
                    true
                )
            );
            // Search by phone in shipping address snapshot
            searchClauses.push(
                sequelize.where(
                    sequelize.literal(`"Order"."shipping_address_snapshot"->>'phone' ILIKE ${sequelize.escape(searchPattern)}`),
                    true
                )
            );
        }
        where[Op.or] = searchClauses;
    }

    if (andClauses.length) {
        where[Op.and] = andClauses;
    }

    logger.debug('OrderService.getOrders: start', {
        userId,
        isAdmin,
        page,
        limit,
        hasSearch: Boolean(normalizedSearch),
        hasStatus: Boolean(normalizedStatus),
        hasShippingStatus: Boolean(normalizedShippingStatus),
        hasProductId: Boolean(productId),
    });

    let pagedIds = [];
    let totalCount = 0;
    try {
        [pagedIds, totalCount] = await Promise.all([
            Order.findAll({
                where,
                attributes: ['id'],
                limit: lmt,
                offset,
                order: [['createdAt', 'DESC']],
                raw: true,
            }),
            Order.count({
                where,
                distinct: true,
                col: 'id',
            }),
        ]);
    } catch (err) {
        logger.error('OrderService.getOrders: id/count query failed', {
            error: err.message,
            name: err.name,
            sql: err.sql,
            original: err.original?.message,
        });
        throw err;
    }

    const orderIds = pagedIds.map((row) => row.id);
    let rows = [];
    if (orderIds.length > 0) {
        try {
            rows = await Order.findAll({
                where: { id: { [Op.in]: orderIds } },
                include,
                order: [['createdAt', 'DESC']],
            });
        } catch (err) {
            logger.error('OrderService.getOrders: rows query failed', {
                error: err.message,
                name: err.name,
                sql: err.sql,
                original: err.original?.message,
            });
            throw err;
        }
    }

    let counts = {};
    if (isAdmin) {
        try {
            const countWhere = { ...where };
            delete countWhere.status;

            const statusCounts = await Order.findAll({
                where: countWhere,
                attributes: [
                    [sequelize.col('Order.status'), 'status'],
                    [sequelize.fn('COUNT', sequelize.fn('DISTINCT', sequelize.col('Order.id'))), 'count']
                ],
                group: [sequelize.col('Order.status')],
                raw: true
            });
            counts = statusCounts.reduce((acc, curr) => {
                acc[curr.status] = parseInt(curr.count, 10);
                return acc;
            }, {});
        } catch (err) {
            logger.error('Order status counts query failed; continuing without counts', {
                error: err.message,
            });
            counts = {};
        }
    }

    if (!isAdmin) await attachImageText(rows.flatMap((order) => order.items || []), { snapshotImage: 'snapshotMedia' });
    return {
        rows,
        count: totalCount,
        counts
    };
};

const buildOrderLookupWhere = (id, userId, isAdmin, guestSessionId = null) => isAdmin
        ? { id }
        : userId
            ? { id, userId }
            : guestSessionId
                ? { id, userId: null, guestSessionId }
                : { id: null };

const loadUnsnapshottedVariantOptions = async (items) => {
    const legacyItems = items.filter(({ variantId, variantInfo }) =>
        variantId && !Array.isArray(variantInfo?.options) && !variantInfo?.optionLabel);
    if (!legacyItems.length) return;

    const variants = await ProductVariant.findAll({
        where: { id: { [Op.in]: [...new Set(legacyItems.map(({ variantId }) => variantId))] } },
        attributes: ['id'],
        include: [orderVariantOptionsInclude],
        paranoid: false,
    });
    const optionsByVariantId = new Map(variants.map((variant) => {
        const { id, options } = variant.toJSON();
        return [id, options];
    }));
    for (const item of legacyItems) {
        item.setDataValue('variantOptions', optionsByVariantId.get(item.variantId) || []);
    }
};

const getOrderById = async (id, userId, isAdmin, guestSessionId = null) => {
    const where = buildOrderLookupWhere(id, userId, isAdmin, guestSessionId);
    let order = await Order.findOne({
        where,
        include: HEAVY_ORDER_INCLUDE,
    });

    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    if (order.status === 'closed') {
        await sequelize.transaction(async (t) => {
            const lockedOrder = await Order.findByPk(order.id, {
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
            await repairInvalidClosedOrder(lockedOrder, t);
        });
        order = await Order.findOne({ where, include: HEAVY_ORDER_INCLUDE });
    }
    if (order.status !== 'closed' && order.status !== 'cancelled') {
        await sequelize.transaction(async (t) => {
            const lockedOrder = await Order.findByPk(order.id, {
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
            await repairCompletableOrder(lockedOrder, t);
            await repairItemScopedPartialRefundPaymentStatus(lockedOrder, t);
        });
        order = await Order.findOne({ where, include: HEAVY_ORDER_INCLUDE });
    } else {
        await sequelize.transaction(async (t) => {
            const lockedOrder = await Order.findByPk(order.id, {
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
            await repairItemScopedPartialRefundPaymentStatus(lockedOrder, t);
        });
        order = await Order.findOne({ where, include: HEAVY_ORDER_INCLUDE });
    }
    await loadUnsnapshottedVariantOptions(order.items || []);
    if (!isAdmin) {
        const items = order.items || [];
        await attachImageText(items, { snapshotImage: 'snapshotMedia' });
        await attachProductImageText(items.filter((item) => !item.snapshotImage && item.product).map((item) => item.product));
    }
    if (isAdmin) {
        const shipments = (order.fulfillments || []).flatMap((fulfillment) => fulfillment.shipments || []);
        if (shipments.length) {
            const operations = await ShippingOperation.findAll({
                where: { shipmentId: { [Op.in]: shipments.map((shipment) => shipment.id) }, operationType: 'create' },
                order: [['createdAt', 'DESC']],
            });
            const latestByShipment = new Map();
            for (const operation of operations) {
                if (!latestByShipment.has(operation.shipmentId)) latestByShipment.set(operation.shipmentId, operation);
            }
            for (const shipment of shipments) {
                const operation = latestByShipment.get(shipment.id);
                if (!operation) continue;
                shipment.setDataValue('operationId', operation.id);
                shipment.setDataValue('operationStatus', operation.status);
                shipment.setDataValue('operationError', operation.lastError || null);
            }
        }
    } else if (order.Payment?.metadata?.bankOfferAttempts || order.Payment?.metadata?.bankOfferReview) {
        const { bankOfferAttempts, bankOfferReview, ...metadata } = order.Payment.metadata;
        order.Payment.setDataValue('metadata', {
            ...metadata,
            ...(bankOfferReview ? { bankOfferReview: true } : {}),
        });
    }
    return order;
};

const updateContactEmail = async (orderId, email) => sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: Transaction.LOCK.UPDATE });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    if (order.userId) throw new AppError('VALIDATION_ERROR', 400, 'Only guest orders use an order contact email.');
    const contactEmail = email.trim().toLowerCase();
    await order.update({ shippingAddressSnapshot: { ...(order.shippingAddressSnapshot || {}), email: contactEmail }, guestEmail: contactEmail }, { transaction });
    const shipments = await Shipment.findAll({ where: { orderId }, attributes: ['id'], transaction });
    if (shipments.length > 0) {
        const operations = await ShippingOperation.findAll({
            where: { shipmentId: { [Op.in]: shipments.map((shipment) => shipment.id) }, operationType: 'create', status: { [Op.in]: ['queued', 'processing', 'failed'] } },
            transaction,
            lock: Transaction.LOCK.UPDATE,
        });
        for (const operation of operations) {
            const payload = operation.requestPayload || {};
            await operation.update({ requestPayload: {
                ...payload,
                order: { ...(payload.order || {}), user: { ...(payload.order?.user || {}), email: contactEmail } },
                address: { ...(payload.address || {}), email: contactEmail },
            } }, { transaction });
        }
    }
    return order;
});

const ORDER_DETAILS_EDITABLE_STATUSES = ['pending_payment', 'confirmed', 'on_hold', 'processing', 'ready_for_shipment'];
const ORDER_ADDRESS_FIELDS = ['fullName', 'phone', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'country', 'email'];
const normalizeAddressValue = (value) => String(value ?? '').trim().toLowerCase();

const updateOrderDetails = async (orderId, payload, actorId) => sequelize.transaction(async (transaction) => {
    const order = await Order.findByPk(orderId, { transaction, lock: Transaction.LOCK.UPDATE });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
    const status = normalizeOrderStatus(order.status);
    if (!ORDER_DETAILS_EDITABLE_STATUSES.includes(status)) {
        throw new AppError('VALIDATION_ERROR', 400, 'Cancelled or closed orders can no longer be edited.');
    }

    const updates = {};
    const changedFields = [];

    if (payload.shippingAddress) {
        const current = order.shippingAddressSnapshot || {};
        if (current.digital) throw new AppError('VALIDATION_ERROR', 400, 'Digital orders have no shipping address to edit.');
        const incoming = {};
        for (const field of ORDER_ADDRESS_FIELDS) {
            if (payload.shippingAddress[field] !== undefined) incoming[field] = payload.shippingAddress[field];
        }
        if (incoming.email !== undefined && order.userId) {
            throw new AppError('VALIDATION_ERROR', 400, 'Only guest orders use an order contact email.');
        }
        if (incoming.email !== undefined) incoming.email = incoming.email.trim().toLowerCase();
        for (const field of ['city', 'postalCode', 'state', 'country']) {
            if (incoming[field] !== undefined && normalizeAddressValue(incoming[field]) !== normalizeAddressValue(current[field])) {
                throw new AppError('VALIDATION_ERROR', 400, 'City, postal code, state and country cannot be changed because shipping eligibility and tax were calculated for the original destination. Cancel and re-place the order instead.');
            }
            delete incoming[field];
        }
        const addressChanged = Object.keys(incoming).filter((field) => String(incoming[field] ?? '') !== String(current[field] ?? ''));
        if (addressChanged.length > 0) {
            const shipments = await Shipment.findAll({ where: { orderId }, attributes: ['id', 'status'], transaction });
            if (shipments.some((shipment) => shipment.status !== 'cancelled')) {
                throw new AppError('VALIDATION_ERROR', 400, 'The shipping address cannot be changed after a shipment has been created.');
            }
            updates.shippingAddressSnapshot = { ...current, ...incoming };
            if (incoming.email !== undefined) updates.guestEmail = incoming.email;
            changedFields.push(...addressChanged.map((field) => `shipping ${field}`));
        }
    }

    if (payload.notes !== undefined) {
        const nextNotes = (payload.notes || '').trim() || null;
        if (nextNotes !== (order.notes || null)) {
            updates.notes = nextNotes;
            changedFields.push('order notes');
        }
    }

    if (changedFields.length === 0) return order;

    await order.update(updates, { transaction });

    await addOrderHistoryEvent({
        orderId,
        eventType: 'order_edited',
        description: `Order details edited by admin: ${changedFields.join(', ')}`,
        actorId,
        actorType: 'admin',
        metadata: { changedFields },
        transaction,
    });
    return order;
});

const { fitsCourierDimensions } = require('../shipping/shipping.packages');

const calculateShipmentAmounts = ({ order, parcelItems, allocateOrderShipping, priorAllocatedTotal = 0, isFinalShipment = false }) => {
    const subtotal = Number(parcelItems.reduce((sum, item) => sum + Number(item.unitPrice || 0) * Number(item.quantity || 0), 0).toFixed(2));
    const orderSubtotal = Number(order.subtotal || 0);
    const share = orderSubtotal > 0 ? Math.min(1, subtotal / orderSubtotal) : 0;
    const discountAmount = Number((Number(order.discountAmount || 0) * share).toFixed(2));
    const productTax = Number((Number(order.tax || 0) * share).toFixed(2));
    const shippingCost = allocateOrderShipping ? Number(order.shippingCost || 0) : 0;
    const shippingTax = allocateOrderShipping && !order.shippingTaxIncluded ? Number(order.shippingTaxAmount || 0) : 0;
    const tax = Number((productTax + shippingTax).toFixed(2));
    let total = Number(Math.max(0, subtotal - discountAmount + tax + shippingCost).toFixed(2));

    if (order.paymentMethod === 'cod') {
        const orderTotal = Number(order.total || 0);
        if (isFinalShipment) {
            total = Number(Math.max(0, orderTotal - priorAllocatedTotal).toFixed(2));
        } else {
            total = Number(Math.min(total, Math.max(0, orderTotal - priorAllocatedTotal)).toFixed(2));
        }
    }

    return { subtotal, shippingCost, discountAmount, tax, total };
};

// Sum of COD collectable already promised by earlier parcels of the same order.
// Prefers each parcel's persisted actual allocation; legacy rows without one
// are recomputed with the order shipping fee on the earliest parcel (matching
// creation order). Recomputing every prior parcel without shipping understated
// the first parcel and let split COD collect more than the order total.
const getPriorCodAllocatedTotal = (priorShipments = [], order, orderItemMap = {}) => {
    const ordered = [...(priorShipments || [])].sort(
        (a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0)
    );
    let total = 0;
    let shippingConsumed = false;
    for (const prior of ordered) {
        const rawPersisted = prior.codCollectableAmount;
        const persisted = rawPersisted == null || rawPersisted === '' ? NaN : Number(rawPersisted);
        if (Number.isFinite(persisted)) {
            total += persisted;
            continue;
        }
        const priorItems = ((prior.items || []).map((si) => {
            const info = orderItemMap[si.orderItemId];
            return {
                quantity: Number(si.quantity),
                unitPrice: Number(info?.snapshotPrice || 0),
            };
        })).filter((entry) => Number.isFinite(entry.quantity) && entry.quantity > 0);
        if (!priorItems.length) continue;
        const amounts = calculateShipmentAmounts({
            order,
            parcelItems: priorItems,
            allocateOrderShipping: !shippingConsumed,
        });
        shippingConsumed = true;
        total += amounts.total;
    }
    return Number(total.toFixed(2));
};

const createFulfillment = async (orderId, payload, actingUserId, auditContext = null) => {
    // payload: { trackingNumber, trackingUrl, courier, notes, status, items: [{ orderItemId, quantity }], providerId }
    const { trackingNumber, trackingUrl: payloadTrackingUrl, courier, expectedDeliveryDate, notes, status, items, providerId, plannedParcelId, manualPackage } = payload;
    if (status === 'cancelled') {
        throw new AppError('VALIDATION_ERROR', 400, 'Create the shipment first, then use the shipment cancellation action.');
    }
    const normalizedExpectedDeliveryDate = normalizeDateOnly(expectedDeliveryDate);
    const normalizedTrackingUrl = typeof payloadTrackingUrl === 'string' && payloadTrackingUrl.trim()
        ? payloadTrackingUrl.trim()
        : null;

    if (items && new Set(items.map(item => item.orderItemId)).size !== items.length) {
        throw new AppError('VALIDATION_ERROR', 400, 'Include each order item only once per shipment.');
    }

    if (!items || items.length === 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'At least one item is required for a shipment');
    }

    const fulfillment = await sequelize.transaction(async (t) => {
        // Lock the order row to prevent concurrent fulfillment races
        // We split this from item fetching because FOR UPDATE cannot be applied to outer joins in some DBs (e.g. Postgres)
        const order = await Order.findByPk(orderId, {
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });

        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        assertExpectedDeliveryDateNotBeforeOrderDate(normalizedExpectedDeliveryDate, order.createdAt);

        // Fetch items associated with the locked order
        const orderItems = await OrderItem.findAll({
            where: { orderId: order.id },
            include: [
                { model: FulfillmentItem, as: 'fulfillmentItems', required: false, include: [{ model: Fulfillment, as: 'fulfillment', attributes: ['status'] }] },
                { model: ShipmentItem, as: 'shipmentItems', required: false, include: [{ model: Shipment, as: 'shipment', attributes: ['status'] }] },
            ],
            transaction: t,
        });
        
        // Manually attach items to the order object for compatibility with downstream logic
        order.items = orderItems;

        // Hard block: check if order is in a fulfillable state
        if (!isFulfillableOrderStatus(order.status)) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                `Cannot create a shipment for a ${order.status} order`
            );
        }

        const payment = await Payment.findOne({
            where: { orderId: order.id },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        if (order.paymentMethod !== 'cod' && !isPaymentSettled(payment?.status, payment?.provider || order.paymentMethod)) {
            throw new AppError('VALIDATION_ERROR', 400, 'Cannot ship an unpaid online order');
        }
        if (order.paymentMethod === 'cod' && !isCodPaymentShippable(payment, order)) {
            throw new AppError('VALIDATION_ERROR', 400, 'COD shipment requires pending COD or paid COD payment state');
        }

        // Build map: orderItemId → { totalQty, alreadyShipped, remaining, productId, snapshotName }
        const orderItemMap = {};
        for (const oi of order.items) {
            const alreadyShipped = getDispatchedQuantityForOrderItem(oi);
            orderItemMap[oi.id] = {
                totalQty:      oi.quantity,
                alreadyShipped,
                remaining:     oi.quantity - alreadyShipped,
                productId:     oi.productId,
                variantId:     oi.variantId,
                isCombo:       Boolean(oi.isCombo),
                unlimitedStock: oi.unlimitedStock,
                taxBreakdown:  oi.taxBreakdown || null,
                snapshotName:  oi.snapshotName,
                snapshotSku:   oi.snapshotSku,
                snapshotPrice: oi.snapshotPrice,
            };
        }

        // Validate every item in the request — Number() coercion on all quantities
        for (const item of items) {
            const qty = Number(item.quantity);
            const info = orderItemMap[item.orderItemId];

            if (!info) {
                throw new AppError(
                    'VALIDATION_ERROR',
                    400,
                    `Order item ${item.orderItemId} does not belong to this order`
                );
            }
            if (info.unlimitedStock) {
                throw new AppError('VALIDATION_ERROR', 400, 'Digital downloads cannot be shipped.');
            }
            if (Number.isNaN(qty)) {
                throw new AppError('VALIDATION_ERROR', 400, 'Shipment item quantity must be a valid number greater than 0');
            }
            if (qty <= 0) {
                throw new AppError('VALIDATION_ERROR', 400, 'Shipment item quantity must be greater than 0');
            }
            if (qty > info.remaining) {
                throw new AppError(
                    'CONFLICT',
                    409,
                    `Cannot ship ${qty} of "${info.snapshotName}": only ${info.remaining} remaining`
                );
            }
            // Track consumption within this request to catch duplicate orderItemId entries
            info.remaining      -= qty;
            info.alreadyShipped += qty;
        }

        // Determine Provider
        let provider = null;
        let adapter = null;
        if (providerId === 'manual') {
            provider = await ShippingProvider.findOne({ where: { code: 'manual' }, transaction: t });
        } else if (providerId) {
            provider = await ShippingProvider.findByPk(providerId, { transaction: t });
            if (!provider || !provider.enabled) {
                throw new AppError('VALIDATION_ERROR', 400, 'The selected shipping provider is unavailable. Refresh providers and choose an enabled option.');
            }
        }
        if (!provider && providerId !== 'manual' && order?.shippingSnapshot?.provider) {
            provider = await ShippingProvider.findOne({
                where: {
                    enabled: true,
                    ...(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(order.shippingSnapshot.provider)
                        ? { id: order.shippingSnapshot.provider }
                        : { code: order.shippingSnapshot.provider }),
                },
                transaction: t,
            });
        }
        if (!provider && providerId !== 'manual') {
            provider = await ShippingProvider.findOne({
                where: { isDefault: true, enabled: true },
                transaction: t,
            });
        }
        if (!provider && providerId !== 'manual') {
            provider = await ShippingProvider.findOne({ where: { code: 'manual' }, transaction: t });
        }
        if (provider) {
            adapter = resolveProvider(provider);
        }
        const manualDeliverySelected = providerId === 'manual' || provider?.code === 'manual';
        if (order.paymentMethod === 'cod' && provider && provider.supportsCod === false) {
            throw new AppError('VALIDATION_ERROR', 400, `${provider.name} does not support cash on delivery. Choose another provider.`);
        }
        // Allow staff to record measured package dimensions for both manual and carrier delivery

        const productIds = items.map(reqItem => orderItemMap[reqItem.orderItemId]?.productId).filter(Boolean);
        const products = await Product.findAll({
            where: { id: productIds },
            attributes: ['id', 'weightGrams', 'lengthCm', 'breadthCm', 'heightCm', 'requiresShipping'],
            transaction: t
        });
        const productMap = products.reduce((map, p) => {
            map[p.id] = p;
            return map;
        }, {});
        const variantIds = [...new Set(items.map((item) => orderItemMap[item.orderItemId]?.variantId).filter(Boolean))];
        const variants = variantIds.length ? await ProductVariant.findAll({ where: { id: variantIds }, transaction: t }) : [];
        const variantMap = Object.fromEntries(variants.map((variant) => [variant.id, variant]));
        const fulfillmentItemsForDims = items.map(reqItem => ({
            product: productMap[orderItemMap[reqItem.orderItemId]?.productId],
            variant: variantMap[orderItemMap[reqItem.orderItemId]?.variantId],
            quantity: reqItem.quantity
        })).filter(i => i.product);

        const hasShippableProducts = products.some(p => p.requiresShipping !== false);

        if (hasShippableProducts && provider?.code === 'shiprocket') {
            const issues = adapter.validateShippingAddress(order.shippingAddressSnapshot || {});
            if (issues.length) {
                throw new AppError('SHIPROCKET_ADDRESS_INVALID', 400, `${issues.join(' ')} Use Edit Order to correct the shipping address before booking Shiprocket.`);
            }
        }


        const orderParcelPlan = Array.isArray(order.shippingSnapshot?.parcelPlan) ? order.shippingSnapshot.parcelPlan : [];
        if (orderParcelPlan.length > 1) {
            const workflow = ShippingService.resolveWorkflow({
                parcelCount: orderParcelPlan.length,
                provider,
                manualSelected: manualDeliverySelected,
            });
            if (workflow.status === 'blocked') {
                throw new AppError('MULTI_PARCEL_BOOKING_UNAVAILABLE', 409, workflow.message);
            }
        }
        if (hasShippableProducts && provider && provider.code !== 'manual') {
            if (!manualPackage || !manualPackage.actualWeightGrams || !manualPackage.lengthCm || !manualPackage.breadthCm || !manualPackage.heightCm) {
                throw new AppError('ACTUAL_PARCEL_MEASUREMENTS_REQUIRED', 400, 'Confirmed outside dimensions and packed scale weight are required before booking a carrier shipment.');
            }
            // A typed-in number alone does not prove a scale reading: staff must
            // explicitly confirm the packed weight was weighed for this parcel.
            if (manualPackage.weightConfirmed !== true) {
                throw new AppError('SCALE_WEIGHT_CONFIRMATION_REQUIRED', 400, 'Confirm the packed scale weight reading before booking a carrier shipment.');
            }
        }

        let selectedPlannedParcel = null;
        // A checkout recommendation is linked only when staff explicitly select
        // it (plannedParcelId). Custom packing without a selection is governed
        // by remaining item quantities and confirmed measurements and must
        // never consume a recommendation or trigger a conflict on it later.
        if (orderParcelPlan.length > 0 && hasShippableProducts && plannedParcelId) {
            selectedPlannedParcel = orderParcelPlan.find((parcel) => parcel.parcelId === plannedParcelId);
            if (!selectedPlannedParcel) {
                throw new AppError('INVALID_PLANNED_PARCEL', 400, 'The selected package is not part of this order’s saved checkout plan.');
            }
            if (selectedPlannedParcel) {
                const bookedParcel = await Shipment.findOne({
                    where: { orderId: order.id, plannedParcelId: selectedPlannedParcel.parcelId, status: { [Op.ne]: 'cancelled' } },
                    transaction: t,
                    lock: Transaction.LOCK.UPDATE,
                });
                if (bookedParcel) throw new AppError('CONFLICT', 409, 'This planned package already has a shipment. Select another package.');
                const requestedContents = new Map();
                for (const reqItem of items) {
                    const info = orderItemMap[reqItem.orderItemId];
                    const product = productMap[info?.productId];
                    if (!product || product.requiresShipping === false) continue;
                    const key = `${info.productId}:${info.variantId || ''}`;
                    requestedContents.set(key, (requestedContents.get(key) || 0) + Number(reqItem.quantity));
                }
                const plannedContents = new Map();
                for (const parcelItem of selectedPlannedParcel.items || []) {
                    const key = `${parcelItem.productId}:${parcelItem.variantId || ''}`;
                    plannedContents.set(key, (plannedContents.get(key) || 0) + Number(parcelItem.quantity));
                }
                const matches = requestedContents.size === plannedContents.size && [...requestedContents].every(([key, quantity]) => plannedContents.get(key) === quantity);
                if (!matches && !manualPackage) {
                    // Keep fulfillment strictness optional: log deviation vs blocking 409 (Warehouse reality > checkout plan)
                    const strictMatching = order.shippingSnapshot?.strictParcelMatching === true || process.env.STRICT_PARCEL_MATCHING === 'true';
                    if (strictMatching) {
                        throw new AppError('FULFILLMENT_DOES_NOT_MATCH_PACKAGE_PLAN', 409, 'The shipment item quantities must exactly match the selected package from the checkout plan.');
                    }
                    logger.warn('Fulfillment package items deviate from checkout parcel plan; adapting dimensions to actual packed items', {
                        orderId: order.id,
                        plannedParcelId: selectedPlannedParcel.parcelId,
                        requested: Object.fromEntries(requestedContents),
                        planned: Object.fromEntries(plannedContents),
                    });
                    selectedPlannedParcel = null;
                }
            }
        }

        const shippingSettings = await SettingsService.getByGroup('shipping', { maskSensitive: false });
        const computedDims = selectedPlannedParcel || manualPackage ? null : ShippingService.computePackageDimensions(fulfillmentItemsForDims, Number(shippingSettings.packagingWeightGrams ?? 50));
        const dims = manualPackage ? {
            maxL: Number(manualPackage.lengthCm),
            maxB: Number(manualPackage.breadthCm),
            totalH: Number(manualPackage.heightCm),
            totalWeightGrams: Math.ceil(Number(manualPackage.actualWeightGrams)),
            volumeCm3: Number(manualPackage.lengthCm) * Number(manualPackage.breadthCm) * Number(manualPackage.heightCm),
            hasMissingMeasurements: false,
        } : selectedPlannedParcel ? {
            maxL: Number(selectedPlannedParcel.lengthCm),
            maxB: Number(selectedPlannedParcel.breadthCm),
            totalH: Number(selectedPlannedParcel.heightCm),
            totalWeightGrams: Number(selectedPlannedParcel.actualWeightGrams),
            volumeCm3: Number(selectedPlannedParcel.lengthCm) * Number(selectedPlannedParcel.breadthCm) * Number(selectedPlannedParcel.heightCm),
            hasMissingMeasurements: false,
        } : computedDims;
        const totalWeightGrams = dims.totalWeightGrams;
        if (hasShippableProducts && provider?.code === 'shiprocket' && !fitsCourierDimensions({
            lengthCm: dims.maxL, breadthCm: dims.maxB, heightCm: dims.totalH,
        }, provider)) {
            throw new AppError('VALIDATION_ERROR', 400, 'The measured package exceeds the courier dimension limits.');
        }
        const volumetricWeightGrams = Math.ceil(dims.volumeCm3 / (Number(shippingSettings.volumetricDivisor) || 5000) * 1000);
        const limitWeightGrams = provider?.code === 'shiprocket'
            ? Math.max(totalWeightGrams, volumetricWeightGrams) : totalWeightGrams;
        if (provider?.maxWeightKg && limitWeightGrams > Number(provider.maxWeightKg) * 1000) {
            throw new AppError('VALIDATION_ERROR', 400, `This package exceeds ${provider.name}'s ${provider.maxWeightKg} kg per-package weight limit.`);
        }

        let providerOrderId = null;
        let providerShipmentId = null;
        let providerRequestId = null;
        // API-integrated couriers assign the AWB, tracking URL and courier during
        // booking. Ignore any staff-entered tracking/courier/date/status for them so
        // hidden form values (or direct API calls) can never fabricate them.
        // Manual fulfillment keeps the optional staff-entered values.
        const isApiBooking = Boolean(hasShippableProducts && provider && provider.code !== 'manual');
        const effectiveExpectedDeliveryDate = isApiBooking ? null : normalizedExpectedDeliveryDate;
        let awbCode = isApiBooking ? null : (typeof trackingNumber === 'string' && trackingNumber.trim() ? trackingNumber.trim() : (trackingNumber || null));
        let trackingUrl = isApiBooking ? null : normalizedTrackingUrl;
        let labelUrl = null;
        let manifestUrl = null;
        let invoiceUrl = null;
        let finalStatus = isApiBooking
            ? SHIPMENT_DEFAULT_STATUS
            : (status === 'pending' ? SHIPMENT_DEFAULT_STATUS : (status || SHIPMENT_DEFAULT_STATUS));
        let courierName = isApiBooking
            ? (provider ? provider.name : 'Manual Shipping')
            : (typeof courier === 'string' && courier.trim() ? courier.trim() : (!hasShippableProducts ? 'Digital Fulfillment' : (provider ? provider.name : 'Manual Shipping')));
        let rawResponse = null;
        let providerState = hasShippableProducts && provider && provider.code !== 'manual' ? 'pending' : 'not_required';
        let providerRequestPayload = null;

        // Create the fulfillment record
        ensureValidShipmentTransition(SHIPMENT_DEFAULT_STATUS, finalStatus);
        // Group total deduction by product/variant key
        const stockDeductions = new Map(); // "productId:variantId" -> total qty to deduct
        for (const item of items) {
            const qty  = Number(item.quantity);
            const info = orderItemMap[item.orderItemId];
            if (!info?.productId) continue;
            if (info.isCombo) continue;

            const key = `${info.productId}:${info.variantId || ''}`;
            stockDeductions.set(
                key,
                (stockDeductions.get(key) || 0) + qty
            );
        }

        // Row-lock each product/variant then perform strict atomic stock deduction
        for (const [key, qty] of stockDeductions) {
            const [productId, variantIdStr] = key.split(':');
            const variantId = variantIdStr || null;

            await InventoryService.shipDeduct({
                productId,
                variantId,
                qty,
                orderId,
                metadata: {
                    reason: 'shipment_created',
                },
                transaction: t,
            });
        }

        const fulfillment = await Fulfillment.create({
            orderId,
            trackingNumber: awbCode,
            courier:        courierName,
            notes:          notes || null,
            status:         finalStatus === SHIPMENT_DEFAULT_STATUS ? 'pending' : finalStatus,
        }, { transaction: t });

        // Parcel value allocation for every shippable parcel (carrier or manual).
        // COD parcels persist their actual collectable so later parcels reuse
        // real allocations instead of recomputed ones that dropped the first
        // parcel's shipping fee and over-allocated the order total.
        let priorShipments = [];
        let allItemsFulfilled = false;
        let parcelAmounts = null;
        let amountItems = [];
        if (hasShippableProducts) {
            amountItems = items.map((reqItem) => {
                const info = orderItemMap[reqItem.orderItemId];
                return {
                    quantity: Number(reqItem.quantity),
                    snapshotName: info.snapshotName,
                    sku: info.snapshotSku || 'SKU',
                    unitPrice: Number(info.snapshotPrice || 0),
                    discountAmount: Number((Number(order.discountAmount || 0) * (Number(info.snapshotPrice || 0) * Number(reqItem.quantity)) / Math.max(Number(order.subtotal || 0), 1)).toFixed(2)),
                    taxAmount: Number(((Number(info.taxBreakdown?.totalTax || 0) / Math.max(Number(info.totalQty || 0), 1)) * Number(reqItem.quantity)).toFixed(2)),
                };
            });
            priorShipments = await Shipment.findAll({
                where: { orderId: order.id, status: { [Op.ne]: 'cancelled' } },
                include: [{ model: ShipmentItem, as: 'items' }],
                order: [['createdAt', 'ASC']],
                transaction: t,
            });

            allItemsFulfilled = order.items.every((oi) => {
                const alreadyShipped = getDispatchedQuantityForOrderItem(oi);
                const reqItem = items.find((i) => i.orderItemId === oi.id);
                const addingNow = reqItem ? Number(reqItem.quantity) : 0;
                return (alreadyShipped + addingNow) >= Number(oi.quantity);
            });

            const priorAllocatedTotal = order.paymentMethod === 'cod'
                ? getPriorCodAllocatedTotal(priorShipments, order, orderItemMap)
                : 0;
            parcelAmounts = calculateShipmentAmounts({
                order,
                parcelItems: amountItems,
                allocateOrderShipping: priorShipments.length === 0,
                priorAllocatedTotal,
                isFinalShipment: allItemsFulfilled,
            });
        }

        // External provider calls are queued after this transaction commits.
        // Local order/inventory state must never be held open while waiting on
        // Shiprocket, and retries must operate on a durable shipment record.
        if (hasShippableProducts && adapter && provider.code !== 'manual') {
            const user = order.userId ? await User.findByPk(order.userId, { transaction: t }) : null;
            order.user = user;

            const address = order.shippingAddressSnapshot || {};
            const deliveryPincode = String(address.postalCode || address.pincode || '').trim();

            const providerItems = amountItems;
            providerRequestId = `${order.orderNumber}-${fulfillment.id}`;
            providerRequestPayload = {
                order: {
                    orderNumber: order.orderNumber,
                    createdAt: order.createdAt,
                    ...parcelAmounts,
                    paymentMethod: order.paymentMethod,
                    user: { email: user?.email || address.email || '' },
                },
                shipment: {
                    providerRequestId,
                    actualWeightGrams: totalWeightGrams,
                    lengthCm: dims.maxL,
                    breadthCm: dims.maxB,
                    heightCm: dims.totalH,
                    volumetricWeightGrams,
                    quotedRate: selectedPlannedParcel?.carrierRate ?? null,
                    courierCompanyId: selectedPlannedParcel?.courierCompanyId || null,
                    hasMissingMeasurements: Boolean(dims.hasMissingMeasurements),
                },
                address: {
                    ...address,
                    firstName: address.fullName?.split(' ')[0] || address.firstName || 'Customer',
                    lastName: address.fullName?.split(' ').slice(1).join(' ') || address.lastName || '',
                    line1: address.addressLine1 || address.line1 || '',
                    line2: address.addressLine2 || address.line2 || '',
                    postalCode: deliveryPincode,
                },
                items: providerItems,
            };
        }

        const shipment = await Shipment.create({
            orderId,
            fulfillmentId: fulfillment.id,
            providerId: provider?.id || null,
            plannedParcelId: selectedPlannedParcel?.parcelId || null,
            packageProfileId: selectedPlannedParcel?.packageId || null,
            packageName: selectedPlannedParcel?.packageName || manualPackage?.packageName?.trim() || (manualPackage ? 'Staff packed' : null),
            providerOrderId,
            providerShipmentId,
            providerRequestId,
            providerState,
            awb: awbCode,
            courierName: courierName,
            trackingNumber: awbCode,
            trackingUrl: trackingUrl,
            expectedDeliveryDate: effectiveExpectedDeliveryDate,
            expectedDeliveryHistory: effectiveExpectedDeliveryDate
                ? appendExpectedDeliveryHistory([], effectiveExpectedDeliveryDate, actingUserId)
                : [],
            labelUrl: labelUrl,
            manifestUrl,
            invoiceUrl,
            codCollectableAmount: order.paymentMethod === 'cod' && hasShippableProducts && parcelAmounts
                ? parcelAmounts.total
                : null,
            status: finalStatus,
            statusHistory: [{
                status: finalStatus,
                at: new Date().toISOString(),
                source: 'admin',
            }],
            actualWeightGrams: totalWeightGrams,
            volumetricWeightGrams,
            lengthCm: dims.maxL,
            breadthCm: dims.maxB,
            heightCm: dims.totalH,
            rawResponse: rawResponse,
        }, { transaction: t });

        // Create all fulfillment items
        for (const item of items) {
            const qty = Number(item.quantity);
            await FulfillmentItem.create({
                fulfillmentId: fulfillment.id,
                orderItemId:   item.orderItemId,
                quantity:      qty,
            }, { transaction: t });
            await ShipmentItem.create({
                shipmentId: shipment.id,
                orderItemId: item.orderItemId,
                quantity: qty,
            }, { transaction: t });
        }

        if (hasShippableProducts && providerRequestPayload && provider) {
            await ShippingOperationService.enqueueCreateOperation({
                shipment,
                provider,
                requestPayload: providerRequestPayload,
                transaction: t,
            });
        }

        // Recalculate overall order fulfillment status
        const totalOrderQty   = order.items.reduce((sum, oi) => sum + oi.quantity, 0);
        const totalShippedQty = Object.values(orderItemMap).reduce((sum, m) => sum + m.alreadyShipped, 0);

        const nextOrderStatus = order.status === 'processing' ? 'ready_for_shipment' : order.status;
        if (order.status !== nextOrderStatus) {
            const previousOrderStatus = order.status;
            ensureValidOrderTransition(order.status, nextOrderStatus);
            await order.update({ status: nextOrderStatus }, { transaction: t });
            await logOrderHistory({
                orderId: order.id,
                entityType: 'Order',
                entityId: order.id,
                statusGroup: 'order',
                fromStatus: previousOrderStatus,
                toStatus: nextOrderStatus,
                changedBy: actingUserId,
                metadata: { event: 'shipment_created' },
                transaction: t,
            });
        }
        const newStatus = await syncOrderShippingStatus(order, t, actingUserId);
        if (effectiveExpectedDeliveryDate) {
            await addOrderHistoryEvent({
                orderId,
                eventType: 'shipment_expected_delivery',
                description: `Expected delivery date set to ${effectiveExpectedDeliveryDate}.`,
                actorId: actingUserId,
                actorType: 'admin',
                metadata: { shipmentId: shipment.id, expectedDeliveryDate: effectiveExpectedDeliveryDate },
                transaction: t,
            });
        }

        await AuditService.log({
            userId:   actingUserId,
            action:   ACTIONS.CREATE,
            entity:   'Fulfillment',
            entityId: fulfillment.id,
            changes:  {
                orderId,
                trackingNumber: awbCode,
                trackingUrl,
                expectedDeliveryDate: effectiveExpectedDeliveryDate,
                shipmentId: shipment.id,
                fulfillmentStatus: finalStatus === SHIPMENT_DEFAULT_STATUS ? 'pending' : finalStatus,
                newOrderShippingStatus: newStatus,
                method: auditContext?.method,
                path: auditContext?.path,
            },
            ipAddress: auditContext?.ip,
            userAgent: auditContext?.userAgent,
        }, t, { required: true });

        fulfillment.setDataValue('shipments', [shipment]);
        return {
            fulfillment,
            operationId: providerRequestPayload
                ? (await ShippingOperation.findOne({
                    where: { shipmentId: shipment.id, operationType: 'create' },
                    transaction: t,
                }))?.id
                : null,
        };
    });

    const createdFulfillment = fulfillment.fulfillment || fulfillment;
    const createdShipment = createdFulfillment.get('shipments')?.[0];
    if (fulfillment.operationId) {
        const operationResult = await ShippingOperationService.processOperation(fulfillment.operationId);
        if (createdShipment) {
            const shipmentOperationData = {
                operationId: operationResult.operationId || fulfillment.operationId,
                operationStatus: operationResult.success ? 'completed' : (operationResult.skipped ? 'queued' : (operationResult.terminal ? 'failed' : 'retrying')),
                providerState: operationResult.success ? 'completed' : (operationResult.skipped ? 'pending' : (operationResult.terminal ? 'failed' : 'retrying')),
                lastProviderError: operationResult.error || null,
            };
            for (const [key, value] of Object.entries(shipmentOperationData)) {
                if (typeof createdShipment.setDataValue === 'function') createdShipment.setDataValue(key, value);
                else createdShipment[key] = value;
            }
        }
        if (operationResult.success && operationResult.result && createdShipment) {
            const providerData = {
                providerOrderId: operationResult.result.providerOrderId || createdShipment.providerOrderId,
                providerShipmentId: operationResult.result.providerShipmentId || createdShipment.providerShipmentId,
                awb: operationResult.result.awbCode || createdShipment.awb,
                trackingNumber: operationResult.result.awbCode || createdShipment.trackingNumber,
                trackingUrl: operationResult.result.trackingUrl || createdShipment.trackingUrl,
                labelUrl: operationResult.result.label || createdShipment.labelUrl,
                manifestUrl: operationResult.result.manifest || createdShipment.manifestUrl,
                invoiceUrl: operationResult.result.invoice || createdShipment.invoiceUrl,
                providerState: 'completed',
            };
            for (const [key, value] of Object.entries(providerData)) {
                if (typeof createdShipment.setDataValue === 'function') createdShipment.setDataValue(key, value);
                else createdShipment[key] = value;
            }
        }
    }
    await queueShipmentNotification(orderId, createdShipment?.status, createdShipment);
    return createdFulfillment;
};


const updateStatus = async (id, status, actingUserId, auditContext = null, cancellationReason) => {
    const isCancellation = status === 'cancelled';
    let cancellationMetadata;
    if (isCancellation) {
        const { error, value } = adminCancellationReasonSchema.validate(cancellationReason);
        if (error) throw new AppError('VALIDATION_ERROR', 400, error.message);
        cancellationMetadata = { cancellationReason: value };
    }
    let orderRecord, beforeStatus, eventBuffer = [];

    await sequelize.transaction(async (t) => {
        const order = await Order.findByPk(id, {
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

        beforeStatus = order.status;
        if (isCancellation && beforeStatus === status) return;
        if (status === 'refunded') {
            throw new AppError('VALIDATION_ERROR', 400, 'Use the refund action so payment state and audit metadata stay consistent');
        }

        ensureValidOrderTransition(order.status, status);
        const payment = await Payment.findOne({
            where: { orderId: id },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        if (payment?.metadata?.bankOfferReview) {
            throw new AppError('PAYMENT_REVIEW', 409, 'Resolve the captured payment review before changing this order status.');
        }
        const derivedShippingStatus = await syncOrderShippingStatus(order, t, actingUserId);
        if (status === 'closed' && !canCloseOrder({ order, payment, orderShippingStatus: derivedShippingStatus })) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                'Cannot close order until payment is settled and shipment lifecycle is delivered or RTO'
            );
        }
        if (
            status === 'processing' &&
            order.paymentMethod !== 'cod' &&
            (!payment || !isPaymentSettled(payment.status, payment.provider))
        ) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                'Online orders can move to processing only after payment is completed'
            );
        }
        if (isCancellation) {
            const activeShipmentCount = await Shipment.count({
                where: { orderId: order.id, status: { [Op.ne]: 'cancelled' } },
                transaction: t,
            });
            if (activeShipmentCount > 0) {
                throw new AppError('VALIDATION_ERROR', 400, 'Cannot cancel an order after shipment has been created');
            }
            eventBuffer = await releaseOrderReservationsAndCoupons(order, t);
        }
        await order.update({ status }, { transaction: t });
        await logOrderHistory({
            orderId: order.id,
            entityType: 'Order',
            entityId: order.id,
            statusGroup: 'order',
            fromStatus: beforeStatus,
            toStatus: status,
            changedBy: actingUserId,
            metadata: cancellationMetadata,
            transaction: t,
        });

        await addOrderHistoryEvent({
            orderId: order.id,
            eventType: 'status_changed',
            description: `Order status changed from ${beforeStatus} to ${status}.`,
            actorId: actingUserId,
            actorType: 'admin',
            transaction: t,
        });
        
        // Normalize a legacy COD pending state only. Online payments must be
        // settled by the provider callback, never by an admin status change.
        if (status === 'processing') {
            if (order.paymentMethod === 'cod' && payment?.provider === 'cod' && ['payment_pending', 'pending'].includes(payment.status)) {
                await payment.update({ 
                    status: 'pending_cod',
                    metadata: {
                        ...(payment.metadata || {}),
                        codPendingNormalizedBy: actingUserId,
                        codPendingNormalizedAt: new Date().toISOString()
                    }
                }, { transaction: t });
            }
        } else if (isCancellation) {
            if (payment && isPaymentSettled(payment.status, payment.provider)) {
                await addOrderHistoryEvent({
                    orderId: order.id,
                    eventType: 'refund_required',
                    description: 'Payment was captured before cancellation. Initiate a gateway refund and verify its provider status.',
                    actorId: actingUserId,
                    actorType: 'admin',
                    transaction: t,
                });
            } else if (payment && ['payment_pending', 'pending_cod', 'pending'].includes(payment.status)) {
                await payment.update({ 
                    status: 'payment_failed',
                    metadata: {
                        ...(payment.metadata || {}),
                        cancelledAt: new Date().toISOString()
                    }
                }, { transaction: t });
            }
        }

        await AuditService.log({
            userId: actingUserId,
            action: 'STATUS_CHANGE',
            entity: 'Order',
            entityId: id,
            changes: {
                before: beforeStatus,
                after: status,
                method: auditContext?.method,
                path: auditContext?.path
            },
            ipAddress: auditContext?.ip,
            userAgent: auditContext?.userAgent,
        }, t, { required: true });
        
        orderRecord = await Order.findByPk(id, {
            include: HEAVY_ORDER_INCLUDE,
            transaction: t,
        });
    });

    if (isCancellation && beforeStatus === status) {
        return Order.findByPk(id, { include: HEAVY_ORDER_INCLUDE });
    }

    // Emit events after commit
    eventBuffer.forEach(evt => events.emit(evt.name, evt.payload));

    events.emit(ORDER_EVENTS.STATUS_CHANGED, {
        orderId: id,
        previousStatus: beforeStatus,
        newStatus: status
    });

    if (isCancellation) {
        try {
            const user = await User.findByPk(orderRecord.userId, {
                include: [{ model: UserProfile, as: 'profile', required: false }],
            });
            const variables = {
                customer_name: `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || user?.email || 'Customer',
                customer_email: user?.email || '',
                order_number: orderRecord.orderNumber,
                order_id: orderRecord.id,
                cancel_reason: cancellationMetadata.cancellationReason,
                order_total: orderRecord.total,
            };
            await NotificationService.sendToUser('order_cancelled', ['email', 'sms', 'whatsapp'], user, variables, orderRecord.id);
            await NotificationService.sendToAdmins('admin_order_cancelled', ['email', 'sms', 'whatsapp'], variables, orderRecord.id);
        } catch (err) {
            logger.error('Failed to queue admin cancellation notifications', { orderId: id, error: err.message });
        }
    }

    return orderRecord;
};

const refundOrder = async (id, actingUserId, isAdmin, auditContext = null) => {
    if (!isAdmin) {
        throw new AppError('FORBIDDEN', 403, 'You do not have permission to refund orders');
    }
    await processRefund(id, { reason: 'Manual full-order refund' }, actingUserId, true, auditContext);
    return getOrderById(id, actingUserId, true);
};

const cancelOrder = async (id, userId, cancellation = {}, guestSessionId = null) => {
    const reasonCode = cancellation?.reason;
    const reasonLabel = CANCELLATION_REASONS[reasonCode];
    const reasonDetails = String(cancellation?.reasonDetails || '').trim();
    if (!reasonLabel || (reasonCode === 'other' && reasonDetails.length < 3) || reasonDetails.length > 500) {
        throw new AppError('VALIDATION_ERROR', 400, 'Select a cancellation reason and add details for “Other”.');
    }
    const cancellationReason = reasonDetails ? `${reasonLabel}: ${reasonDetails}` : reasonLabel;
    let orderRecord, prevStatus, eventsToEmit;

    if (!userId && !isGuestSessionId(guestSessionId)) {
        throw new AppError('UNAUTHORIZED', 401, 'A valid guest checkout session is required to cancel this order');
    }

    await sequelize.transaction(async (t) => {
        const ownerConditions = userId ? [{ id, userId }] : [];
        if (isGuestSessionId(guestSessionId)) {
            ownerConditions.push({ id, userId: null, guestSessionId });
        }
        const order = await Order.findOne({
            where: { [Op.or]: ownerConditions },
            include: [{ model: OrderItem, as: 'items' }],
            transaction: t,
            // Lock only the order row. Locking the joined items applies FOR UPDATE
            // to the nullable side of Sequelize's outer join, which PostgreSQL rejects.
            lock: { level: Transaction.LOCK.UPDATE, of: Order },
        });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

        prevStatus = order.status;

        if (!isCustomerCancelableOrderStatus(order.status)) {
            throw new AppError('VALIDATION_ERROR', 400, 'Only pending or processing orders can be cancelled');
        }
        const activeShipmentCount = await Shipment.count({
            where: { orderId: order.id, status: { [Op.ne]: 'cancelled' } },
            transaction: t,
        });
        if (activeShipmentCount > 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'Cannot cancel an order after shipment has been created');
        }


        ensureValidOrderTransition(prevStatus, 'cancelled');
        eventsToEmit = await releaseOrderReservationsAndCoupons(order, t);

        await order.update({ status: 'cancelled' }, { transaction: t });
        await logOrderHistory({
            orderId: order.id,
            entityType: 'Order',
            entityId: order.id,
            statusGroup: 'order',
            fromStatus: prevStatus,
            toStatus: 'cancelled',
            changedBy: userId,
            metadata: { cancellationReason, cancellationReasonCode: reasonCode, cancellationReasonDetails: reasonDetails || null },
            transaction: t,
        });

        await addOrderHistoryEvent({
            orderId: order.id,
            eventType: 'customer_order_cancelled',
            description: `Customer cancelled the order. Reason: ${cancellationReason}`,
            actorId: userId,
            actorType: 'customer',
            metadata: { reason: cancellationReason, reasonCode, reasonDetails: reasonDetails || null },
            transaction: t,
        });

        // Sync payment status
        const payment = await Payment.findOne({
            where: { orderId: order.id },
            transaction: t,
            lock: Transaction.LOCK.UPDATE
        });
        if (payment && ['pending', 'payment_pending', 'pending_cod'].includes(payment.status)) {
            await payment.update({
                status: 'payment_failed',
                metadata: {
                    ...(payment.metadata || {}),
                    cancelledBy: 'customer',
                    cancelledAt: new Date().toISOString()
                }
            }, { transaction: t });
        } else if (payment && isPaymentSettled(payment.status, payment.provider)) {
            await addOrderHistoryEvent({
                orderId: order.id,
                eventType: 'refund_required',
                description: 'Payment was captured before cancellation. The store must initiate and verify a gateway refund.',
                actorId: userId,
                actorType: 'customer',
                transaction: t,
            });
        }

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId,
                    action: ACTIONS.STATUS_CHANGE,
                    entity: ENTITIES.ORDER,
                    entityId: order.id,
                    changes: { before: prevStatus, after: 'cancelled' },
                }, t);
            }
        } catch (err) {}

        orderRecord = await Order.findByPk(id, {
            include: HEAVY_ORDER_INCLUDE,
            transaction: t,
        });
    });

    // Emit events after commit
    if (eventsToEmit) {
        eventsToEmit.forEach(evt => events.emit(evt.name, evt.payload));
    }

    events.emit(ORDER_EVENTS.STATUS_CHANGED, {
        orderId: id,
        previousStatus: prevStatus,
        newStatus: 'cancelled'
    });

    try {
        const user = userId ? await User.findByPk(userId, {
            include: [{ model: UserProfile, as: 'profile', required: false }],
        }) : null;
        const guestAddress = orderRecord?.shippingAddressSnapshot || {};
        const guestName = [guestAddress.firstName, guestAddress.lastName].filter(Boolean).join(' ').trim();
        const variables = {
            customer_name: user
                ? `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email
                : guestName || guestAddress.name || 'Guest customer',
            customer_email: user?.email || guestAddress.email || '',
            order_number: orderRecord.orderNumber,
            order_id: orderRecord.id,
            cancel_reason: cancellationReason,
            order_total: orderRecord.total,
        };
        if (user) {
            await NotificationService.sendToUser('order_cancelled', ['email', 'sms', 'whatsapp'], user, variables, orderRecord.id);
        } else if (guestAddress.email) {
            await NotificationService.send('order_cancelled', guestAddress.email, variables, null, orderRecord.id);
        }
        await NotificationService.sendToAdmins('admin_order_cancelled', ['email', 'sms', 'whatsapp'], variables, orderRecord.id);
    } catch (err) {
        logger.error('Failed to queue order cancellation notifications', { orderId: id, error: err.message });
    }

    return orderRecord;
};

const updateFulfillmentStatus = async (orderId, fulfillmentId, status, actingUserId, auditContext = null) => {
    if (status === 'cancelled') {
        throw new AppError('VALIDATION_ERROR', 400, 'Cancel the linked shipment so the carrier and inventory are updated together.');
    }
    await sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, {
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });

        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

        // Fetch associations separately to avoid JOIN + FOR UPDATE issues
        const items = await OrderItem.findAll({ where: { orderId: order.id }, transaction: t });
        const fulfillments = await Fulfillment.findAll({ where: { orderId: order.id }, transaction: t });
        
        order.items = items;
        order.fulfillments = fulfillments;

        const fulfillment = await Fulfillment.findOne({
            where: { id: fulfillmentId, orderId },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });

        if (!fulfillment) throw new AppError('NOT_FOUND', 404, 'Shipment not found');

        const nextShipmentStatus = status === 'pending' ? SHIPMENT_DEFAULT_STATUS : status;
        const oldStatus = fulfillment.status === 'pending' ? SHIPMENT_DEFAULT_STATUS : fulfillment.status;
        if (oldStatus === nextShipmentStatus) return;
        ensureValidShipmentTransition(oldStatus, nextShipmentStatus);
        await fulfillment.update({ status: nextShipmentStatus === SHIPMENT_DEFAULT_STATUS ? 'pending' : nextShipmentStatus }, { transaction: t });
        const linkedShipments = await Shipment.findAll({
            where: { fulfillmentId: fulfillment.id },
            transaction: t,
        });
        for (const shipment of linkedShipments) {
            const history = Array.isArray(shipment.statusHistory) ? shipment.statusHistory : [];
            await shipment.update({
                status: nextShipmentStatus,
                statusHistory: appendStatusHistoryEvent(history, nextShipmentStatus),
            }, { transaction: t });
            await logOrderHistory({
                orderId: order.id,
                entityType: 'Shipment',
                entityId: shipment.id,
                statusGroup: 'shipment',
                fromStatus: oldStatus,
                toStatus: nextShipmentStatus,
                changedBy: actingUserId,
                transaction: t,
            });
        }
        const derivedShippingStatus = await syncOrderShippingStatus(order, t, actingUserId);
        await syncCodPaymentIfDelivered(order, t, actingUserId);
        await syncOrderClosureIfComplete(order, t, actingUserId);

        await AuditService.log({
            userId: actingUserId,
            action: 'STATUS_CHANGE',
            entity: 'Fulfillment',
            entityId: fulfillment.id,
            changes: {
                before: oldStatus,
                after: nextShipmentStatus,
                orderShippingStatus: derivedShippingStatus,
                method: auditContext?.method,
                path: auditContext?.path
            },
            ipAddress: auditContext?.ip,
            userAgent: auditContext?.userAgent,
        }, t, { required: true });
    });

    return getOrderById(orderId, actingUserId, true);
};

const getFulfillmentTracking = async (orderId, userId, isAdmin) => {
    const order = await getOrderById(orderId, userId, isAdmin);
    const plainOrder = typeof order.toJSON === 'function' ? order.toJSON() : order;
    const downloadAvailable = (plainOrder.shippingAddressSnapshot?.downloadOnly || plainOrder.items?.some((item) => item.unlimitedStock))
        && (await require('../digitalDownload/downloadSettings').getPolicy()).buyerAccess
        && await DigitalDownloadService.hasEligibleOrderDownload(orderId);
    const progress = calculateFulfillmentProgress(plainOrder);
    const fulfillments = (plainOrder.fulfillments || []).map((fulfillment, index) => ({
        id: fulfillment.id,
        shipmentNumber: index + 1,
        status: fulfillment.status,
        courier: fulfillment.courier,
        trackingNumber: fulfillment.trackingNumber,
        trackingUrl: fulfillment.shipments && fulfillment.shipments.length > 0 ? fulfillment.shipments[0].trackingUrl : null,
        notes: fulfillment.notes,
        createdAt: fulfillment.createdAt,
        updatedAt: fulfillment.updatedAt,
        items: fulfillment.items || [],
        shipments: fulfillment.shipments || [],
    }));

    return {
        orderId: plainOrder.id,
        orderNumber: plainOrder.orderNumber,
        orderStatus: plainOrder.status,
        progress,
        fulfillments,
        timeline: buildOrderTimeline(plainOrder, progress, downloadAvailable),
    };
};

const createShipment = createFulfillment;


// Call only while holding the order and shipment locks, on the transition
// into confirmed pre-dispatch cancellation.
const restoreCancelledShipmentStock = async (shipment, orderId, t, actingUserId = null) => {
    const shipmentItems = await ShipmentItem.findAll({ where: { shipmentId: shipment.id }, transaction: t });
    for (const shipmentItem of shipmentItems) {
        const orderItem = await OrderItem.findOne({ where: { id: shipmentItem.orderItemId, orderId }, transaction: t });
        if (!orderItem) continue;
        if (orderItem.isCombo) {
            // Combo stock is deducted at order placement, not shipment creation.
            // Keep that allocation until the order is cancelled or returned.
            continue;
        }
        if (!orderItem.productId) continue;
        const product = await Product.findByPk(orderItem.productId, { attributes: ['id', 'requiresShipping'], transaction: t });
        if (!product || product.requiresShipping === false) continue;
        await restockOrderItemInventory({ item: orderItem, quantity: shipmentItem.quantity, orderId, reason: 'shipment_cancelled_before_dispatch', createdBy: actingUserId, transaction: t });
        await InventoryService.reserve({
            productId: orderItem.productId,
            variantId: orderItem.variantId || null,
            qty: Number(shipmentItem.quantity),
            orderId,
            orderItemId: orderItem.id,
            createdBy: actingUserId,
            metadata: { reason: 'replacement_after_shipment_cancellation' },
            transaction: t,
        });
    }
};

const updateShipmentStatus = async (orderId, shipmentId, payload, actingUserId, auditContext = null) => {
    const { status, trackingNumber, trackingUrl, courierName, expectedDeliveryDate } = payload;
    let queuedStatus = null;
    let queuedShipment = null;
    let cancellationConfirmed = false;
    if (status === 'cancelled') {
        const cancellation = await sequelize.transaction(async (t) => {
            const order = await Order.findByPk(orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
            if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
            const shipment = await Shipment.findOne({ where: { id: shipmentId, orderId }, transaction: t, lock: Transaction.LOCK.UPDATE });
            if (!shipment) throw new AppError('NOT_FOUND', 404, 'Shipment not found');
            if (shipment.providerState === 'cancelling') {
                throw new AppError('CONFLICT', 409, 'Carrier cancellation is already in progress.');
            }
            const before = shipment.status;
            if (!['created', 'packed'].includes(before)) {
                throw new AppError('VALIDATION_ERROR', 400, 'A shipment can only be cancelled before carrier dispatch. Contact the carrier for in-transit shipments.');
            }
            ensureValidShipmentTransition(before, 'cancelled');
            const operation = await ShippingOperation.findOne({ where: { shipmentId, operationType: 'create' }, transaction: t, lock: Transaction.LOCK.UPDATE });
            if (operation?.status === 'processing') {
                throw new AppError('CONFLICT', 409, 'Carrier booking is currently running. Wait for it to finish before cancelling.');
            }
            if (operation?.responsePayload?.reconcileOnly && !shipment.awb) {
                throw new AppError('CONFLICT', 409, 'Confirm the existing carrier booking before cancelling or replacing this shipment.');
            }
            const provider = shipment.providerId ? await ShippingProvider.findByPk(shipment.providerId, { transaction: t }) : null;
            if (!provider && shipment.awb) {
                throw new AppError('SHIPPING_CANCEL_FAILED', 409, 'The carrier configuration is missing. Restore it before cancelling this booked shipment.');
            }
            const callCarrier = Boolean(provider && provider.code !== 'manual' && shipment.awb);
            const previousProviderState = shipment.providerState;
            const previousOperationStatus = operation?.status;
            const operationId = operation && ['queued', 'failed'].includes(previousOperationStatus) ? operation.id : null;
            if (callCarrier) {
                // This short transaction reserves cancellation and blocks the
                // booking retry worker; carrier I/O happens after commit.
                await shipment.update({ providerState: 'cancelling' }, { transaction: t });
                if (operation && ['queued', 'failed'].includes(operation.status)) {
                    await operation.update({ status: 'cancelled', nextAttemptAt: null, lockedAt: null }, { transaction: t });
                }
            }
            return {
                callCarrier,
                provider,
                awbCode: shipment.awb,
                providerOrderId: shipment.providerOrderId,
                previousProviderState,
                operationId: callCarrier ? operationId : null,
                previousOperationStatus,
            };
        });
        if (cancellation.callCarrier) {
            try {
                const response = await resolveProvider(cancellation.provider).cancelShipment({
                    awbCode: cancellation.awbCode,
                    providerOrderId: cancellation.providerOrderId,
                });
                if (response?.success !== true) {
                    const error = new Error(response?.message || 'The carrier did not confirm shipment cancellation.');
                    error.cancellationUnknown = response?.outcome === 'unknown';
                    throw error;
                }
                cancellationConfirmed = true;
            } catch (error) {
                // A transport error or an unclear reply does not establish
                // whether the remote cancellation happened. Poll for proof.
                if (error.cancellationUnknown || (error.isAxiosError && !error.response) ||
                    [408, 409, 429].includes(error.response?.status) || Number(error.response?.status) >= 500) {
                    throw new AppError('SHIPPING_CANCEL_UNCONFIRMED', 502,
                        'Carrier cancellation is pending confirmation. Check tracking before retrying.');
                }
                await sequelize.transaction(async (t) => {
                    const shipment = await Shipment.findByPk(shipmentId, { transaction: t, lock: Transaction.LOCK.UPDATE });
                    if (shipment?.providerState === 'cancelling') {
                        await shipment.update({ providerState: cancellation.previousProviderState || 'completed', lastProviderError: error.message }, { transaction: t });
                    }
                    if (cancellation.operationId) {
                        await ShippingOperation.update({ status: cancellation.previousOperationStatus, lastError: error.message }, { where: { id: cancellation.operationId, status: 'cancelled' }, transaction: t });
                    }
                });
                throw new AppError('SHIPPING_CANCEL_FAILED', 502, error.message || 'The carrier did not confirm shipment cancellation.');
            }
        } else {
            cancellationConfirmed = true;
        }
    }
    await sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

        const shipment = await Shipment.findOne({
            where: { id: shipmentId, orderId },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        if (!shipment) throw new AppError('NOT_FOUND', 404, 'Shipment not found');

        const before = shipment.status;
        if (status === 'cancelled') {
            if (!['created', 'packed'].includes(before)) {
                throw new AppError('VALIDATION_ERROR', 400, 'A shipment can only be cancelled before carrier dispatch. Contact the carrier for in-transit shipments.');
            }
            const operation = await ShippingOperation.findOne({
                where: { shipmentId, operationType: 'create' },
                transaction: t,
                lock: Transaction.LOCK.UPDATE,
            });
            if (operation?.status === 'processing') {
                throw new AppError('CONFLICT', 409, 'Carrier booking is currently running. Wait for it to finish before cancelling.');
            }
            if (operation && ['queued', 'failed'].includes(operation.status)) {
                await operation.update({ status: 'cancelled', nextAttemptAt: null, lockedAt: null }, { transaction: t });
            }
        }
        if (status) ensureValidShipmentTransition(before, status);
        const history = Array.isArray(shipment.statusHistory) ? shipment.statusHistory : [];
        const expectedDeliveryChanged = expectedDeliveryDate !== undefined;
        const normalizedExpectedDeliveryDate = expectedDeliveryChanged
            ? normalizeDateOnly(expectedDeliveryDate)
            : null;
        const updates = {
            ...(trackingNumber !== undefined ? { trackingNumber, awb: trackingNumber } : {}),
            ...(trackingUrl !== undefined ? { trackingUrl } : {}),
            ...(courierName !== undefined ? { courierName } : {}),
        };
        if (expectedDeliveryChanged) {
            if (isShippingTerminal(before)) {
                throw new AppError(
                    'VALIDATION_ERROR',
                    400,
                    'Expected delivery date cannot be changed after the shipment is delivered or returned'
                );
            }
            if (!normalizedExpectedDeliveryDate) {
                throw new AppError('VALIDATION_ERROR', 400, 'Expected delivery date must be a valid date');
            }
            assertExpectedDeliveryDateNotBeforeOrderDate(normalizedExpectedDeliveryDate, order.createdAt);
            updates.expectedDeliveryDate = normalizedExpectedDeliveryDate;
            updates.expectedDeliveryHistory = appendExpectedDeliveryHistory(
                shipment.expectedDeliveryHistory,
                normalizedExpectedDeliveryDate,
                actingUserId
            );
        }
        const statusChanged = status && status !== before;
        if (statusChanged) {
            updates.status = status;
            updates.statusHistory = appendStatusHistoryEvent(history, status);
            queuedStatus = status;
        }
        await shipment.update(updates, { transaction: t });
        if (statusChanged && status === 'cancelled') {
            await shipment.update({ providerState: 'cancelled', lastProviderError: null }, { transaction: t });
        }
        if (statusChanged && status === 'cancelled' && cancellationConfirmed) {
            await restoreCancelledShipmentStock(shipment, orderId, t, actingUserId);
        }
        queuedShipment = shipment.get({ plain: true });

        if (shipment.fulfillmentId && statusChanged) {
            await Fulfillment.update(
                { status: status === SHIPMENT_DEFAULT_STATUS ? 'pending' : status },
                { where: { id: shipment.fulfillmentId }, transaction: t }
            );
        }

        if (statusChanged) {
            await logOrderHistory({
                orderId,
                entityType: 'Shipment',
                entityId: shipment.id,
                statusGroup: 'shipment',
                fromStatus: before,
                toStatus: status,
                changedBy: actingUserId,
                metadata: { trackingNumber, trackingUrl, courierName, expectedDeliveryDate: normalizedExpectedDeliveryDate },
                transaction: t,
            });
        }

        if (expectedDeliveryChanged) {
            await addOrderHistoryEvent({
                orderId,
                eventType: 'shipment_expected_delivery',
                description: `Expected delivery date set to ${normalizedExpectedDeliveryDate}.`,
                actorId: actingUserId,
                actorType: 'admin',
                metadata: { shipmentId: shipment.id, expectedDeliveryDate: normalizedExpectedDeliveryDate },
                transaction: t,
            });
        }

        await syncOrderShippingStatus(order, t, actingUserId);
        await syncCodPaymentIfDelivered(order, t, actingUserId);
        await syncOrderClosureIfComplete(order, t, actingUserId);

        await AuditService.log({
            userId: actingUserId,
            action: 'STATUS_CHANGE',
            entity: 'Shipment',
            entityId: shipment.id,
            changes: {
                before,
                after: status,
                method: auditContext?.method,
                path: auditContext?.path
            },
            ipAddress: auditContext?.ip,
            userAgent: auditContext?.userAgent,
        }, t, { required: true });
    });

    await queueShipmentNotification(orderId, queuedStatus, queuedShipment || {});

    return getOrderById(orderId, actingUserId, true);
};

const getDeliveredQuantityByOrderItem = async (orderId, transaction) => {
    const deliveredShipments = await Shipment.findAll({
        where: { orderId, status: 'delivered' },
        include: [{ model: ShipmentItem, as: 'items' }],
        transaction,
    });
    return deliveredShipments.flatMap((shipment) => shipment.items || []).reduce((map, item) => {
        map[item.orderItemId] = (map[item.orderItemId] || 0) + Number(item.quantity || 0);
        return map;
    }, {});
};

const getActivePutBackQuantityByOrderItem = async (orderId, type, transaction, excludeId = null) => {
    const where = { orderId };
    if (type) where.type = type;
    if (excludeId) where.id = { [Op.ne]: excludeId };
    const records = await OrderReturn.findAll({
        where,
        include: [{ model: OrderReturnItem, as: 'items' }],
        transaction,
    });
    return records
        .filter((record) => !['return_rejected', 'replacement_rejected'].includes(record.status))
        .flatMap((record) => record.items || [])
        .reduce((map, item) => {
            map[item.orderItemId] = (map[item.orderItemId] || 0) + Number(item.quantity || 0);
            return map;
        }, {});
};

const queuePutBackNotification = async (order, record, isNew, transaction) => {
    const customer = await User.findByPk(order.userId, { transaction });
    const variables = {
        customer_name: `${customer?.firstName || ''} ${customer?.lastName || ''}`.trim() || customer?.email || 'Customer',
        customer_email: customer?.email || '',
        order_id: order.id,
        order_number: order.orderNumber,
        request_type: record.type,
        return_id: record.id,
        notification_event_id: `${record.id}:${record.updatedAt?.toISOString?.() || record.status}`,
        reason: record.reason || 'Not specified',
        status_label: record.status.replace(/_/g, ' '),
        resolution_notes: record.resolutionNotes || '',
    };
    const routed = await NotificationService.sendEvent(isNew ? 'return_requested' : 'return_status_updated', { orderId: order.id, variables, transaction });
    if (routed !== null) return;
    if (customer?.email) {
        await NotificationService.send(isNew ? 'return_requested' : 'return_status_updated', customer.email, variables, customer.id, order.id, 'email', transaction);
    }
    if (isNew) await NotificationService.sendToAdmins('admin_return_requested', ['email'], variables, order.id, transaction);
};

const createPutBackRequest = async (orderId, payload, actingUserId, isAdmin, type, auditContext = null) => {
    const defaultStatus = type === 'replacement' ? REPLACEMENT_DEFAULT_STATUS : RETURN_DEFAULT_STATUS;
    return sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        if (!isAdmin && order.userId !== actingUserId) throw new AppError('FORBIDDEN', 403, 'You cannot access this order');
        if (!Array.isArray(payload.items) || payload.items.length === 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'At least one item is required');
        }

        const orderItems = await OrderItem.findAll({ where: { orderId }, transaction: t });
        const itemIds = new Set(orderItems.map((item) => item.id));
        const deliveredQty = await getDeliveredQuantityByOrderItem(orderId, t);
        const existingQty = await getActivePutBackQuantityByOrderItem(orderId, null, t);
        const requestedByItem = {};

        for (const item of payload.items) {
            const qty = Number(item.quantity);
            if (!itemIds.has(item.orderItemId)) {
                throw new AppError('VALIDATION_ERROR', 400, `Order item ${item.orderItemId} does not belong to this order`);
            }
            if (!Number.isInteger(qty) || qty <= 0) {
                throw new AppError('VALIDATION_ERROR', 400, 'Return/replacement quantity must be a positive integer');
            }
            requestedByItem[item.orderItemId] = (requestedByItem[item.orderItemId] || 0) + qty;
            const available = Number(deliveredQty[item.orderItemId] || 0) - Number(existingQty[item.orderItemId] || 0);
            if (requestedByItem[item.orderItemId] > available) {
                throw new AppError('VALIDATION_ERROR', 400, `Cannot ${type} more units than delivered for an item`);
            }
        }

        const record = await OrderReturn.create({
            orderId,
            requestedBy: actingUserId,
            type,
            status: defaultStatus,
            reason: payload.reason || null,
            metadata: payload.metadata || {},
        }, { transaction: t });

        for (const item of payload.items) {
            await OrderReturnItem.create({
                returnId: record.id,
                orderItemId: item.orderItemId,
                shipmentItemId: item.shipmentItemId || null,
                quantity: Number(item.quantity),
                reason: item.reason || payload.reason || null,
                metadata: item.metadata || {},
            }, { transaction: t });
        }

        await logOrderHistory({
            orderId,
            entityType: type === 'replacement' ? 'Replacement' : 'Return',
            entityId: record.id,
            statusGroup: type,
            toStatus: defaultStatus,
            changedBy: actingUserId,
            metadata: { reason: payload.reason },
            transaction: t,
        });
        await syncPutBackCache(order, t, actingUserId);

        await queuePutBackNotification(order, record, true, t);

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: 'CREATE',
                    entity: type === 'replacement' ? 'Replacement' : 'Return',
                    entityId: record.id,
                    changes: { 
                        orderId, 
                        type, 
                        reason: payload.reason,
                        method: auditContext?.method,
                        path: auditContext?.path
                    },
                    ipAddress: auditContext?.ip,
                    userAgent: auditContext?.userAgent,
                });
            }
        } catch (err) {}

        return OrderReturn.findByPk(record.id, {
            include: [{ model: OrderReturnItem, as: 'items' }],
            transaction: t,
        });
    });
};

const createReturnRequest = (orderId, payload, actingUserId, isAdmin = false, auditContext = null) => (
    createPutBackRequest(orderId, payload, actingUserId, isAdmin, 'return', auditContext)
);

const createReplacementRequest = (orderId, payload, actingUserId, isAdmin = false, auditContext = null) => (
    createPutBackRequest(orderId, payload, actingUserId, isAdmin, 'replacement', auditContext)
);

const updatePutBackStatus = async (orderId, returnId, status, actingUserId, isAdmin, auditContext = null) => {
    return sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        if (!isAdmin && order.userId !== actingUserId) throw new AppError('FORBIDDEN', 403, 'You cannot access this order');
        const record = await OrderReturn.findOne({
            where: { id: returnId, orderId },
            transaction: t,
            lock: Transaction.LOCK.UPDATE,
        });
        if (!record) throw new AppError('NOT_FOUND', 404, 'Return/replacement request not found');
        const before = normalizePutBackRecordStatus(record.status, record.type);
        const nextStatus = normalizePutBackRecordStatus(status, record.type);
        ensureValidStatusTransition('return', before, nextStatus);
        const updates = { status: nextStatus };
        if (nextStatus.endsWith('_approved')) updates.approvedAt = new Date();
        if (nextStatus.endsWith('_rejected')) updates.rejectedAt = new Date();
        if (nextStatus.endsWith('_completed')) updates.completedAt = new Date();
        if (record.type === 'return' && nextStatus === 'return_completed') {
            const returnItems = await OrderReturnItem.findAll({ where: { returnId: record.id }, transaction: t });
            for (const returnItem of returnItems) {
                const orderItem = await OrderItem.findOne({
                    where: { id: returnItem.orderItemId, orderId: order.id },
                    transaction: t,
                });
                if (!orderItem) continue;
                if (orderItem.isCombo) {
                    await restockOrderItemInventory({ item: orderItem, quantity: returnItem.quantity, orderId: order.id, reason: 'customer_return_received', createdBy: actingUserId, transaction: t });
                    continue;
                }
                if (!orderItem.productId) continue;
                const product = await Product.findByPk(orderItem.productId, { attributes: ['id', 'requiresShipping'], transaction: t });
                if (!product || product.requiresShipping === false) continue;
                await restockOrderItemInventory({ item: orderItem, quantity: returnItem.quantity, orderId: order.id, reason: 'customer_return_received', createdBy: actingUserId, transaction: t });
            }
        }
        await record.update(updates, { transaction: t });
        if (before !== nextStatus) await queuePutBackNotification(order, record, false, t);
        await logOrderHistory({
            orderId,
            entityType: record.type === 'replacement' ? 'Replacement' : 'Return',
            entityId: record.id,
            statusGroup: record.type,
            fromStatus: before,
            toStatus: nextStatus,
            changedBy: actingUserId,
            transaction: t,
        });
        await syncPutBackCache(order, t, actingUserId);
        await syncOrderClosureIfComplete(order, t, actingUserId);

        await AuditService.log({
            userId: actingUserId,
            action: 'STATUS_CHANGE',
            entity: record.type === 'replacement' ? 'Replacement' : 'Return',
            entityId: record.id,
            changes: {
                before,
                after: nextStatus,
                method: auditContext?.method,
                path: auditContext?.path
            },
            ipAddress: auditContext?.ip,
            userAgent: auditContext?.userAgent,
        }, t, { required: true });

        return OrderReturn.findByPk(record.id, {
            include: [{ model: OrderReturnItem, as: 'items' }],
            transaction: t,
        });
    });
};

const processRefund = async (orderId, payload, actingUserId, isAdmin, auditContext = null) => {
    if (!isAdmin) throw new AppError('FORBIDDEN', 403, 'You do not have permission to refund orders');
    const request = await sequelize.transaction(async (t) => {
        const order = await Order.findByPk(orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');
        const payment = await Payment.findOne({ where: { orderId }, transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!canRefundCapturedPayment(payment, order)) {
            throw new AppError('VALIDATION_ERROR', 400, 'Cannot refund before payment has been captured');
        }
        const isOfflineRefund = payment.provider === 'cod';
        if (isOfflineRefund && (payload.offlineRefundConfirmed !== true || !String(payload.offlineRefundReference || '').trim())) {
            throw new AppError('VALIDATION_ERROR', 400, 'For COD, first send the refund outside the payment gateway, then confirm it and enter the bank/UPI/cash reference.');
        }
        const openRefund = await OrderRefund.findOne({ where: { orderId, status: { [Op.in]: OPEN_REFUND_STATUSES } }, transaction: t, lock: Transaction.LOCK.UPDATE });
        if (openRefund) throw new AppError('CONFLICT', 409, 'A refund is already being processed for this order. Check its provider reference before retrying.');
        let returnRequest = null;
        let refundAmount = payload.amount;
        if (payload.returnId) {
            returnRequest = await OrderReturn.findOne({
                where: { id: payload.returnId, orderId },
                include: [{
                    model: OrderReturnItem,
                    as: 'items',
                    include: [{
                        model: OrderItem,
                        as: 'orderItem',
                        attributes: ['id', 'quantity', 'total', 'snapshotName', 'productId', 'variantId', 'taxBreakdown'],
                    }],
                }],
                transaction: t,
            });
            if (!returnRequest) throw new AppError('NOT_FOUND', 404, 'Return/replacement request not found');
            if (returnRequest.type !== 'return') {
                throw new AppError('VALIDATION_ERROR', 400, 'Refunds can be linked only to return requests');
            }
            const returnStatus = normalizePutBackRecordStatus(returnRequest.status, returnRequest.type);
            if (!['pickup_completed', 'return_completed'].includes(returnStatus)) {
                throw new AppError('VALIDATION_ERROR', 400, 'Cannot refund before pickup or return completion');
            }
            const returnItemAmount = getReturnRequestItemAmount(returnRequest, order);
            if (payment.metadata?.bankOffer?.discountPaise > 0 && refundAmount == null) {
                throw new AppError('VALIDATION_ERROR', 400, 'Enter the verified refund amount for this bank-offer return.');
            }
            const returnRefundExposure = await getRefundExposureForReturn(returnRequest.id, t);
            const remainingReturnRefundable = money(Math.max(returnItemAmount - returnRefundExposure, 0));
            if (remainingReturnRefundable <= 0) {
                throw new AppError('VALIDATION_ERROR', 400, 'This return request has no remaining refundable amount after pending and completed refunds');
            }
            refundAmount = money(refundAmount ?? remainingReturnRefundable);
            if (refundAmount > remainingReturnRefundable) {
                throw new AppError('VALIDATION_ERROR', 400, `Refund amount cannot exceed returned product amount ${remainingReturnRefundable.toFixed(2)}`);
            }
        }
        const capturedAmount = getCapturedPaymentAmount(payment, order);
        const exposures = await OrderRefund.findAll({
            where: { orderId, status: { [Op.in]: [...FINAL_REFUND_STATUSES, ...OPEN_REFUND_STATUSES] } },
            attributes: ['amount'], transaction: t,
        });
        const exposed = money(exposures.reduce((sum, row) => sum + Number(row.amount || 0), 0));
        const amount = money(refundAmount ?? Math.max(capturedAmount - exposed, 0));
        if (amount <= 0 || amount > money(capturedAmount - exposed)) {
            throw new AppError('VALIDATION_ERROR', 400, `Refund amount exceeds the remaining refundable amount ${money(capturedAmount - exposed).toFixed(2)}`);
        }
        const giftCardRefundPaise = order.giftCardAmountPaise
            ? await require('../giftCard/giftCard.service').refundAllocation(orderId, Math.round(amount * 100), t)
            : 0;
        const refund = await OrderRefund.create({
            orderId,
            returnId: returnRequest?.id || null,
            paymentId: payment.id,
            amount,
            currency: payment.currency || 'INR',
            status: 'refund_initiated',
            nextReconcileAt: new Date(Date.now() + REFUND_FIRST_CHECK_DELAY_MS),
            reason: payload.reason || (returnRequest ? 'Return refund' : 'Manual refund'),
            metadata: {
                returnItemAmount: returnRequest ? getReturnRequestItemAmount(returnRequest, order) : null,
                requestedBy: actingUserId,
                ...(giftCardRefundPaise ? { giftCardRefundPaise } : {}),
                ...(isOfflineRefund ? { refundMethod: 'offline', manualReference: String(payload.offlineRefundReference).trim() } : {}),
            },
        }, { transaction: t });
        await logOrderHistory({ orderId, entityType: 'OrderRefund', entityId: refund.id, statusGroup: 'refund', toStatus: 'refund_initiated', changedBy: actingUserId, metadata: { amount, reason: refund.reason }, transaction: t });
        return { order, payment, refund, returnRequest };
    });

    let providerResult;
    const externalAmount = money(Number(request.refund.amount) - (request.refund.metadata?.giftCardRefundPaise || 0) / 100);
    if (externalAmount === 0) {
        providerResult = { status: 'succeeded', providerRefundId: `gift-card:${request.refund.id}` };
    } else if (request.payment.provider === 'cod') {
        providerResult = { status: 'succeeded', providerRefundId: `offline:${String(payload.offlineRefundReference).trim()}` };
    }
    try {
        if (!providerResult) providerResult = await PaymentService.initiateProviderRefund({
            payment: request.payment,
            order: request.order,
            refundId: request.refund.id,
            amount: externalAmount,
            reason: request.refund.reason,
        });
    } catch (error) {
        // A generic HTTP client error is not proof of non-submission (for
        // example, a conflict can mean a refund with this key already exists).
        const definitelyNotSent = error.code === 'PAYMENT_UNAVAILABLE' || error.refundNotSent === true;
        const refund = await finalizeProviderRefund(request.refund.id, {
            status: definitelyNotSent ? 'failed' : 'pending',
            metadata: { providerError: error.message, outcomeUnknown: !definitelyNotSent },
        }, actingUserId, auditContext);
        if (FINAL_REFUND_STATUSES.includes(refund?.status)) return refund;
        if (definitelyNotSent) throw error;
        throw new AppError('PAYMENT_ERROR', 503, 'The provider refund outcome is not confirmed. Do not retry yet; verify the provider dashboard using refund reference ' + request.refund.id);
    }

    const refund = await finalizeProviderRefund(request.refund.id, providerResult, actingUserId, auditContext);
    if (refund.status === 'refund_failed') {
        throw new AppError('PAYMENT_ERROR', 422, 'The provider did not complete the refund. Check its status before retrying.');
    }
    return refund;
};

const reportRefundCompletion = async (refund, orderId, actingUserId, auditContext) => {
    try {
        await AuditService.log({ userId: actingUserId, action: 'CREATE', entity: 'OrderRefund', entityId: refund.id, changes: { orderId, amount: refund.amount, providerRefundId: refund.providerRefundId, method: auditContext?.method, path: auditContext?.path }, ipAddress: auditContext?.ip, userAgent: auditContext?.userAgent });
    } catch (error) {
        logger.error('Failed to audit completed refund', { refundId: refund.id, error: error.message });
    }
    try {
        const refundedOrder = await Order.findByPk(orderId);
        const customer = refundedOrder?.userId ? await User.findByPk(refundedOrder.userId) : null;
        const variables = {
            customer_name: `${customer?.firstName || ''} ${customer?.lastName || ''}`.trim() || customer?.email || 'Customer',
            order_number: refundedOrder?.orderNumber,
            order_id: orderId,
            refund_amount: refund.amount,
            refund_amount_display: new Intl.NumberFormat('en', { style: 'currency', currency: refund.currency || 'INR' }).format(Number(refund.amount)),
            refund_reference: refund.providerRefundId || refund.id,
            refund_is_partial: Number(refund.amount) < Number(refundedOrder?.total || refund.metadata?.capturedAmount || refund.amount),
            guest_order: Boolean(refundedOrder && !refundedOrder.userId),
            refund_id: refund.id,
        };
        const routed = await NotificationService.sendEvent('order_refunded', { orderId, variables });
        if (routed === null && customer?.email && NotificationService?.send) {
            await NotificationService.send('order_refunded', customer.email, variables, customer.id, refundedOrder.id);
        }
    } catch (error) {
        logger.error('Failed to queue customer refund notification', { orderId, error: error.message });
    }
};

const finalizeProviderRefund = async (refundId, providerResult, actorId = null, auditContext = null) => {
    let didComplete = false;
    const result = await sequelize.transaction(async (t) => {
        const candidate = await OrderRefund.findByPk(refundId, { transaction: t });
        if (!candidate || !OPEN_REFUND_STATUSES.includes(candidate.status)) return candidate;
        // Lock in the same order as processRefund to avoid deadlocks when a
        // staff submission overlaps a worker completing the prior refund.
        const order = await Order.findByPk(candidate.orderId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        const payment = await Payment.findByPk(candidate.paymentId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        const refund = await OrderRefund.findByPk(refundId, { transaction: t, lock: Transaction.LOCK.UPDATE });
        if (!refund || !OPEN_REFUND_STATUSES.includes(refund.status)) return refund;
        if (!order || !payment) throw new AppError('NOT_FOUND', 404, 'Order/payment for refund was not found');
        const providerRefundId = providerResult.providerRefundId || refund.providerRefundId;
        const metadata = { ...(refund.metadata || {}), ...providerResult.metadata };
        if (refund.status === 'refund_initiated') {
            await refund.update({ status: 'refund_processing' }, { transaction: t });
            await logOrderHistory({ orderId: order.id, entityType: 'OrderRefund', entityId: refund.id, statusGroup: 'refund', fromStatus: 'refund_initiated', toStatus: 'refund_processing', changedBy: actorId, transaction: t });
        }
        if (providerResult.status === 'failed') {
            await refund.update({ status: 'refund_failed', providerRefundId, nextReconcileAt: null, metadata: { ...metadata, providerStatus: 'failed', outcomeUnknown: false } }, { transaction: t });
            await logOrderHistory({ orderId: order.id, entityType: 'OrderRefund', entityId: refund.id, statusGroup: 'refund', fromStatus: 'refund_processing', toStatus: 'refund_failed', changedBy: actorId, metadata: { providerRefundId }, transaction: t });
            return refund;
        }
        if (providerResult.status !== 'succeeded') {
            await refund.update({ providerRefundId, metadata: { ...metadata, providerStatus: 'pending' } }, { transaction: t });
            return refund;
        }
        const returnRequest = refund.returnId ? await OrderReturn.findOne({
            where: { id: refund.returnId, orderId: order.id },
            include: [{ model: OrderReturnItem, as: 'items', include: [{ model: OrderItem, as: 'orderItem', attributes: ['id', 'quantity', 'total', 'snapshotName', 'productId', 'variantId', 'taxBreakdown'] }] }],
            transaction: t,
        }) : null;
        if (refund.metadata?.giftCardRefundPaise) {
            await require('../giftCard/giftCard.service').restore(order.id, refund, actorId, t);
        }
        const finalized = await createRefundRecord({
            order,
            payment,
            amount: refund.amount,
            reason: refund.reason,
            actingUserId: actorId,
            returnId: refund.returnId,
            refundScopeAmount: returnRequest ? getReturnRequestItemAmount(returnRequest, order) : null,
            metadata: { ...metadata, providerRefundId, providerStatus: 'succeeded', outcomeUnknown: false },
            transaction: t,
            existingRefund: refund,
        });
        await syncPutBackCache(order, t, actorId);
        await syncOrderClosureIfComplete(order, t, actorId);
        didComplete = true;
        return finalized;
    });
    if (didComplete) await reportRefundCompletion(result, result.orderId, actorId, auditContext);
    return result;
};

const claimDueRefund = (dueAt) => sequelize.transaction(async (transaction) => {
    const refund = await OrderRefund.findOne({
        where: {
            status: { [Op.in]: OPEN_REFUND_STATUSES },
            [Op.or]: [{ nextReconcileAt: null }, { nextReconcileAt: { [Op.lte]: dueAt } }],
        },
        order: [['nextReconcileAt', 'ASC NULLS FIRST'], ['createdAt', 'ASC'], ['id', 'ASC']],
        transaction,
        lock: Transaction.LOCK.UPDATE,
        skipLocked: true,
    });
    if (refund) {
        await refund.update({ nextReconcileAt: new Date(Date.now() + REFUND_RECHECK_DELAY_MS) }, { transaction, silent: true });
    }
    return refund;
});

const reconcileOpenRefunds = async ({ limit = 20 } = {}) => {
    const dueAt = new Date();
    const batchSize = Math.max(1, Math.min(Number(limit) || 20, 100));
    let reconciled = 0;
    for (let index = 0; index < batchSize; index += 1) {
        // Reserve just one row before each lookup; never hold database locks
        // across provider calls or leave the rest of the batch idle in a lease.
        const refund = await claimDueRefund(dueAt);
        if (!refund) break;
        try {
            const payment = await Payment.findByPk(refund.paymentId);
            if (!payment) {
                logger.warn('Open refund has no payment record', { refundId: refund.id });
                continue;
            }
            const giftCardOnly = Math.round(Number(refund.amount) * 100) === refund.metadata?.giftCardRefundPaise;
            let result;
            if (giftCardOnly) {
                result = { status: 'succeeded', providerRefundId: `gift-card:${refund.id}` };
            } else if (payment.provider === 'cod') {
                const reference = String(refund.metadata?.manualReference || '').trim();
                if (refund.metadata?.refundMethod !== 'offline' || !reference) {
                    logger.warn('Open COD refund requires manual reconciliation', { refundId: refund.id });
                    continue;
                }
                result = { status: 'succeeded', providerRefundId: `offline:${reference}` };
            } else {
                result = await PaymentService.fetchProviderRefundStatus({ payment, refund });
            }
            if (result.status === 'pending' && !result.providerRefundId) continue;
            await finalizeProviderRefund(refund.id, result);
            if (['succeeded', 'failed'].includes(result.status)) reconciled += 1;
        } catch (error) {
            logger.warn('Refund status reconciliation failed; refund remains open for retry', { refundId: refund.id, provider: refund.metadata?.provider || null, message: error.message });
        }
    }
    return reconciled;
};

const addNote = async (orderId, note, actorId, auditContext = null) => {
    const order = await Order.findByPk(orderId, { attributes: ['id'] });
    if (!order) throw new AppError('NOT_FOUND', 404, 'Order not found');

    const event = await addOrderHistoryEvent({
        orderId,
        eventType: 'admin_note',
        description: note,
        actorId,
        actorType: 'admin',
    });

    try {
        if (AuditService && AuditService.log) {
            await AuditService.log({
                userId: actorId,
                action: 'CREATE',
                entity: 'OrderNote',
                entityId: event.id,
                changes: { 
                    orderId, 
                    note,
                    method: auditContext?.method,
                    path: auditContext?.path
                },
                ipAddress: auditContext?.ip,
                userAgent: auditContext?.userAgent,
            });
        }
    } catch (err) {}

    return event;
};

module.exports = {
    placeOrder,
    requestGuestOrderClaim,
    claimGuestOrders,
    getOrders,
    getOrderById,
    updateContactEmail,
    updateOrderDetails,
    getFulfillmentTracking,
    buildOrderLookupWhere,
    calculateShipmentAmounts,
    getPriorCodAllocatedTotal,
    getDispatchedQuantityForOrderItem,
    updateStatus,
    cancelOrder,
    refundOrder,
    createFulfillment,
    updateFulfillmentStatus,
    createShipment,
    updateShipmentStatus,
    restoreCancelledShipmentStock,
    createReturnRequest,
    createReplacementRequest,
    updatePutBackStatus,
    processRefund,
    reconcileOpenRefunds,
    getAllowedNextStatuses: (status) => getAllowedNextStatuses('order', normalizeOrderStatus(status)),
    addOrderHistoryEvent,
    addNote,
    deriveQuantityAwareOrderShippingStatus,
    syncOrderShippingStatus,
    syncCodPaymentIfDelivered,
    syncOrderClosureIfComplete,
    hashOrderIntent,
    assertMatchingOrderIntent,
    getOrderIdempotencyWhere,
    getReturnRequestItemAmount,
    releaseOrderCoupons,
    createRefundRecord,
};
