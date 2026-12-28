'use strict';

const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, Shipment, ShipmentEvent, ShippingProvider, Order, Fulfillment } = require('../index');
const { resolveProvider } = require('./providers');
const NotificationService = require('../notification/notification.service');
const OrderService = require('../order/order.service');
const AppError = require('../../utils/AppError');

const STATUS_RANK = Object.freeze({
    unknown: -1,
    created: 0,
    packed: 1,
    shipped: 2,
    in_transit: 3,
    out_for_delivery: 4,
    delivery_failed: 5,
    delivered: 6,
    rto_initiated: 7,
    rto_in_transit: 8,
    rto: 9,
    cancelled: 10,
});

const TERMINAL_STATUSES = new Set(['delivered', 'rto', 'cancelled']);

const mapShipmentStatusToFulfillment = (status, currentStatus) => {
    if (['delivered', 'rto', 'cancelled'].includes(status)) {
        return status === 'rto' ? 'returned' : status;
    }
    if (['in_transit', 'out_for_delivery'].includes(status)) return 'shipped';
    if (['created', 'packed', 'shipped', 'delivery_failed', 'rto_initiated', 'rto_in_transit'].includes(status)) return status;
    return currentStatus;
};

const stableStringify = (value) => {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
};

const hashEventPayload = (payload) => crypto.createHash('sha256').update(stableStringify(payload)).digest('hex');

const parsePayload = (payload) => {
    try {
        const parsed = Buffer.isBuffer(payload) ? JSON.parse(payload.toString('utf8')) : payload;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Payload must be a JSON object');
        return parsed;
    } catch (_) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid JSON payload in shipping webhook');
    }
};

const ALLOWED_RETRY_TRANSITIONS = new Set([
    'delivery_failed->out_for_delivery',
]);

const isRegression = (current, incoming) => {
    if (!incoming || incoming === 'unknown' || current === incoming) return false;
    if (TERMINAL_STATUSES.has(current)) return true;
    if (incoming === 'cancelled' && !['created', 'packed'].includes(current)) return true;
    if (ALLOWED_RETRY_TRANSITIONS.has(`${current}->${incoming}`)) return false;
    const currentRank = STATUS_RANK[current] !== undefined ? STATUS_RANK[current] : 0;
    const incomingRank = STATUS_RANK[incoming] !== undefined ? STATUS_RANK[incoming] : -1;
    return incomingRank <= currentRank;
};

const { mapConcurrent } = require('./shipping.pool');
const logger = require('../../utils/logger');

// Serialize sibling shipment transitions before reading the aggregate. A failed
// sync must roll back the transition so the next carrier event can retry it.
const lockOrder = (orderId, t) => Order.findByPk(orderId, { transaction: t, lock: t.LOCK?.UPDATE });
const syncDelivery = async (order, t) => {
    const status = await OrderService.syncOrderShippingStatus(order, t);
    await OrderService.syncCodPaymentIfDelivered(order, t);
    if (['delivered', 'rto'].includes(status)) await OrderService.syncOrderClosureIfComplete(order, t);
};

const processWebhook = async (providerCode, payload, headers = {}) => {
    const result = await sequelize.transaction(async (t) => {
        const provider = await ShippingProvider.findOne({ where: { code: providerCode }, transaction: t });
        if (!provider || !provider.enabled) {
            throw new AppError('SHIPPING_PROVIDER_UNAVAILABLE', 503, `Shipping provider ${providerCode} is not enabled`);
        }

        const adapter = resolveProvider(provider);
        if (typeof adapter.verifyWebhookSignature !== 'function') {
            throw new AppError('WEBHOOK_AUTH_UNAVAILABLE', 503, `Webhook authentication is not configured for ${providerCode}`);
        }
        if (!(await adapter.verifyWebhookSignature(payload, headers))) {
            throw new AppError('FORBIDDEN', 403, 'Invalid shipping webhook authentication');
        }

        const parsedPayload = parsePayload(payload);
        const normalizedEvent = await adapter.handleWebhook(parsedPayload);
        if (!normalizedEvent.awbCode && !normalizedEvent.providerOrderId) {
            return { accepted: true, ignored: true, reason: 'missing_shipment_identifier' };
        }

        const identifiers = {
            providerId: provider.id,
            [Op.or]: [
                normalizedEvent.awbCode ? { awb: normalizedEvent.awbCode } : null,
                normalizedEvent.providerOrderId ? { providerOrderId: normalizedEvent.providerOrderId } : null,
                normalizedEvent.providerOrderId ? { providerShipmentId: normalizedEvent.providerOrderId } : null,
                normalizedEvent.providerOrderId ? { providerRequestId: normalizedEvent.providerOrderId } : null,
            ].filter(Boolean),
        };
        // Match the cancellation lock order. Recheck identity and state under
        // lock since a replacement or another delivery can win the race.
        const candidate = await Shipment.findOne({
            where: identifiers, attributes: ['id', 'orderId', 'status'], transaction: t,
        });
        if (!candidate) return { accepted: true, ignored: true, reason: 'unknown_shipment' };
        if (isRegression(candidate.status || 'created', normalizedEvent.status)) {
            return { accepted: true, ignored: true, reason: 'stale_status', shipmentId: candidate.id };
        }
        const order = candidate.orderId ? await lockOrder(candidate.orderId, t) : null;
        const shipment = await Shipment.findOne({
            where: { ...identifiers, id: candidate.id, orderId: candidate.orderId },
            transaction: t,
            lock: t.LOCK?.UPDATE ? { level: t.LOCK.UPDATE, of: Shipment } : undefined,
        });

        if (!shipment) return { accepted: true, ignored: true, reason: 'unknown_shipment' };

        // Perform regression check before inserting events or updating state
        if (isRegression(shipment.status || 'created', normalizedEvent.status)) {
            return { accepted: true, ignored: true, reason: 'stale_status', shipmentId: shipment.id };
        }

        // Stable timestamp: use parsed timestamp from carrier, or a fixed epoch sentinel
        // so retries without timestamps produce the exact same fallback dedupe key.
        const stableTimestamp = normalizedEvent.timestamp && !Number.isNaN(new Date(normalizedEvent.timestamp).getTime())
            ? new Date(normalizedEvent.timestamp)
            : new Date(0);

        // Authentication uses the original bytes above. Event identity uses
        // normalized JSON so retries with reordered fields remain duplicates.
        const payloadHash = hashEventPayload(parsedPayload);
        const eventWhere = normalizedEvent.providerEventId
            ? { providerId: provider.id, providerEventId: normalizedEvent.providerEventId }
            : {
                providerId: provider.id,
                awb: normalizedEvent.awbCode || shipment.awb,
                eventStatus: normalizedEvent.status,
                eventTimestamp: stableTimestamp,
                payloadHash,
            };
        if (await ShipmentEvent.findOne({ where: eventWhere, transaction: t })) {
            return { accepted: true, duplicate: true, shipmentId: shipment.id };
        }

        try {
            await ShipmentEvent.create({
                shipmentId: shipment.id,
                providerId: provider.id,
                providerEventId: normalizedEvent.providerEventId || null,
                awb: normalizedEvent.awbCode || shipment.awb,
                eventType: 'status_update',
                eventStatus: normalizedEvent.status,
                eventTimestamp: stableTimestamp,
                payloadHash,
                rawPayload: parsedPayload,
                processedAt: new Date(),
            }, { transaction: t });
        } catch (error) {
            if (error.name === 'SequelizeUniqueConstraintError') {
                return { accepted: true, duplicate: true, shipmentId: shipment.id };
            }
            throw error;
        }

        // Record unknown statuses in statusHistory (Edge Case 10)
        if (normalizedEvent.status === 'unknown') {
            const rawStatus = parsedPayload?.current_status || parsedPayload?.status || 'unknown';
            await shipment.update({
                lastProviderError: `Unrecognized carrier status: ${rawStatus}`,
                statusHistory: [
                    ...(Array.isArray(shipment.statusHistory) ? shipment.statusHistory : []),
                    {
                        status: 'unknown',
                        rawStatus,
                        at: new Date(normalizedEvent.timestamp || Date.now()).toISOString(),
                        source: 'webhook',
                        location: normalizedEvent.location || null,
                    },
                ],
            }, { transaction: t });
            return { accepted: true, ignored: true, reason: 'unknown_status', shipmentId: shipment.id };
        }

        const statusChanged = shipment.status !== normalizedEvent.status;
        if (statusChanged) {
            await shipment.update({
                status: normalizedEvent.status,
                ...(normalizedEvent.status === 'cancelled' && { providerState: 'cancelled', lastProviderError: null }),
                statusHistory: [
                    ...(Array.isArray(shipment.statusHistory) ? shipment.statusHistory : []),
                    {
                        status: normalizedEvent.status,
                        at: new Date(normalizedEvent.timestamp || Date.now()).toISOString(),
                        source: 'webhook',
                        location: normalizedEvent.location || null,
                    },
                ],
            }, { transaction: t });
        }

        if (statusChanged && normalizedEvent.status === 'cancelled' && order) {
            await OrderService.restoreCancelledShipmentStock(shipment, order.id, t);
        }

        const fulfillment = shipment.fulfillment || (shipment.fulfillmentId ? await Fulfillment.findByPk(shipment.fulfillmentId, { transaction: t }) : null);
        if (fulfillment) {
            const nextFulfillmentStatus = mapShipmentStatusToFulfillment(normalizedEvent.status, fulfillment.status);
            if (nextFulfillmentStatus !== fulfillment.status) {
                await fulfillment.update({ status: nextFulfillmentStatus }, { transaction: t });
            }
        }

        let notification = null;
        if (order) {
            await syncDelivery(order, t);
            if (statusChanged && ['out_for_delivery', 'delivered', 'delivery_failed', 'rto_initiated', 'rto_in_transit', 'rto'].includes(normalizedEvent.status)) {
                notification = { userId: order.userId, orderId: order.id, status: normalizedEvent.status,
                    eventId: `${shipment.id}:${shipment.statusHistory?.slice(-1)[0]?.at || ''}` };
            }
        }

        return { accepted: true, shipmentId: shipment.id, notification };
    });

    // Notifications are external side effects. Send only after the transaction
    // commits so a retry cannot notify for a rolled-back status update.
    if (result.notification) {
        try {
            await NotificationService.sendDeliveryUpdate(
                result.notification.userId,
                result.notification.orderId,
                result.notification.status,
                result.notification.eventId,
            );
        } catch (error) {
            console.error('[Webhook] Delivery notification failed:', error.message);
        }
    }
    return result;
};

/**
 * Reconcile tracking status for active shipments directly from carrier API.
 * Used when webhooks are delayed, dropped, or out of sync (Edge Case 10).
 */
const reconcileTracking = async ({ limit = 20 } = {}) => {
    const activeShipments = await sequelize.transaction(async t => {
        const rows = await Shipment.findAll({
            where: {
                providerState: { [Op.in]: ['completed', 'cancelling'] },
                nextPollAt: { [Op.lte]: new Date() },
                status: {
                    [Op.in]: ['created', 'packed', 'shipped', 'in_transit', 'out_for_delivery', 'delivery_failed', 'rto_initiated', 'rto_in_transit'],
                },
                awb: { [Op.ne]: null },
            },
            include: [{ model: ShippingProvider, as: 'provider', required: true, where: { enabled: true, code: 'shiprocket' } }],
            order: [['nextPollAt', 'ASC'], ['id', 'ASC']],
            transaction: t,
            lock: { level: t.LOCK?.UPDATE || 'UPDATE', of: Shipment },
            skipLocked: true,
            limit,
        });
        const overdueMs = Date.now() - new Date(rows[0]?.nextPollAt).getTime();
        if (overdueMs > 5 * 60000) {
            logger.warn('[shipping] Tracking backlog', { oldestOverdueMs: overdueMs, batchSize: rows.length });
        }
        // Commit reservations before starting any carrier calls.
        for (const row of rows) {
            const minutes = row.status === 'out_for_delivery' ? 10 : 30;
            await row.update({ nextPollAt: new Date(Date.now() + minutes * 60000) }, { transaction: t, silent: true });
        }
        return rows;
    });

    let reconciledCount = 0;
    await mapConcurrent(activeShipments, 3, async shipment => {
        if (!shipment.provider || !shipment.awb) return;
        try {
            const adapter = resolveProvider(shipment.provider);
            if (typeof adapter.getTracking !== 'function') return;

            const tracking = await adapter.getTracking({ awbCode: shipment.awb });
            let statusUpdated = false;
            let notification = null;
            if (tracking && tracking.status && tracking.status !== 'unknown') {
                await sequelize.transaction(async (t) => {
                    const targetOrder = shipment.orderId ? await lockOrder(shipment.orderId, t) : null;
                    const freshShipment = await Shipment.findByPk(shipment.id, {
                        transaction: t,
                        lock: t.LOCK?.UPDATE ? { level: t.LOCK.UPDATE, of: Shipment } : undefined,
                    });
                    if (!freshShipment || (freshShipment.awb && freshShipment.awb !== shipment.awb) ||
                        (shipment.orderId && freshShipment.orderId !== shipment.orderId) ||
                        (freshShipment.providerState && freshShipment.providerState !== 'completed' &&
                            !(freshShipment.providerState === 'cancelling' && tracking.status === 'cancelled'))) return;

                    const currentStatus = freshShipment.status || 'created';

                    // Check for status regression against the fresh, locked database status
                    if (tracking.status === currentStatus || isRegression(currentStatus, tracking.status)) {
                        // Keep the latest webhook state and record the carrier observation.
                        await freshShipment.update({
                            updatedAt: new Date(),
                            rawResponse: {
                                ...(freshShipment.rawResponse || {}),
                                lastPolledAt: new Date().toISOString(),
                                lastPolledStatus: tracking.status,
                            },
                        }, { transaction: t });
                        return;
                    }

                    await freshShipment.update({
                        status: tracking.status,
                        ...(tracking.status === 'cancelled' && { providerState: 'cancelled', lastProviderError: null }),
                        statusHistory: [
                            ...(Array.isArray(freshShipment.statusHistory) ? freshShipment.statusHistory : []),
                            {
                                status: tracking.status,
                                at: new Date().toISOString(),
                                source: 'reconciliation_poll',
                                location: tracking.location || null,
                            },
                        ],
                        rawResponse: {
                            ...(freshShipment.rawResponse || {}),
                            lastPolledAt: new Date().toISOString(),
                            lastPolledStatus: tracking.status,
                        },
                    }, { transaction: t });

                    if (tracking.status === 'cancelled' && targetOrder) {
                        await OrderService.restoreCancelledShipmentStock(freshShipment, targetOrder.id, t);
                    }
                    const fulfillment = freshShipment.fulfillmentId
                        ? await Fulfillment.findByPk(freshShipment.fulfillmentId, { transaction: t })
                        : null;
                    if (fulfillment) {
                        const nextFulfillmentStatus = mapShipmentStatusToFulfillment(tracking.status, fulfillment.status);
                        if (nextFulfillmentStatus !== fulfillment.status) {
                            await fulfillment.update({ status: nextFulfillmentStatus }, { transaction: t });
                        }
                    }

                    if (targetOrder && targetOrder.id === freshShipment.orderId) {
                        await syncDelivery(targetOrder, t);
                        if (['out_for_delivery', 'delivered', 'delivery_failed', 'rto_initiated', 'rto_in_transit', 'rto'].includes(tracking.status)) {
                            notification = { userId: targetOrder.userId, orderId: targetOrder.id, status: tracking.status,
                                eventId: `${freshShipment.id}:${freshShipment.statusHistory?.slice(-1)[0]?.at || ''}` };
                        }
                    }

                    reconciledCount++;
                    statusUpdated = true;
                });
            }

            if (statusUpdated && notification) {
                try {
                    await NotificationService.sendDeliveryUpdate(notification.userId, notification.orderId, notification.status, notification.eventId);
                } catch (error) {
                    console.error('[reconcileTracking] Delivery notification failed:', error.message);
                }
            }
        } catch (err) {
            console.error(`[reconcileTracking] Failed for shipment ${shipment.id} (AWB: ${shipment.awb}):`, err.message);
            // Defer repeated failures without blocking other shipments.
            if (typeof shipment.update === 'function') {
                await shipment.update({
                    updatedAt: new Date(),
                    nextPollAt: new Date(Date.now() + 60 * 60000),
                    lastProviderError: `Tracking poll failed: ${err.message}`,
                }).catch(() => null);
            }
        }
    });
    return reconciledCount;
};

module.exports = { processWebhook, reconcileTracking, mapShipmentStatusToFulfillment, hashEventPayload };
