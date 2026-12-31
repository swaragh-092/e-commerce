'use strict';

const { Op } = require('sequelize');
const {
    sequelize,
    ShippingOperation,
    Shipment,
    ShippingProvider,
    Fulfillment,
} = require('../index');
const { resolveProvider } = require('./providers');
const { resolveDispatchOrigin } = require('./shipping.service');
const logger = require('../../utils/logger');

const { mapConcurrent } = require('./shipping.pool');

const MAX_LOCK_AGE_MS = 10 * 60 * 1000;

const nextAttemptAt = (attempt) => new Date(Date.now() + Math.min(60, 2 ** Math.max(0, attempt)) * 60 * 1000);

const enqueueCreateOperation = async ({ shipment, provider, requestPayload, transaction }) => {
    if (provider.code === 'ekart') resolveProvider(provider);
    const idempotencyKey = `${provider.code}:${shipment.id}:create`;
    const [operation] = await ShippingOperation.findOrCreate({
        where: { idempotencyKey },
        defaults: {
            shipmentId: shipment.id,
            providerId: provider.id,
            operationType: 'create',
            idempotencyKey,
            status: 'queued',
            nextAttemptAt: new Date(),
            requestPayload,
        },
        transaction,
    });
    return operation;
};

const claimOperation = async (operationId, transaction) => {
    const operation = await ShippingOperation.findByPk(operationId, {
        transaction,
        lock: transaction?.LOCK?.UPDATE,
    });
    if (!operation) return null;

    const recovering = operation.status === 'processing';
    const lockedTooLong = !operation.lockedAt || Date.now() - new Date(operation.lockedAt).getTime() > MAX_LOCK_AGE_MS;
    if (['completed', 'failed', 'cancelled'].includes(operation.status) || (operation.status === 'processing' && !lockedTooLong)) {
        return null;
    }
    if (!recovering && operation.nextAttemptAt && new Date(operation.nextAttemptAt) > new Date()) return null;
    if (!recovering && Number(operation.attempts || 0) >= Number(operation.maxAttempts || 8)) {
        await operation.update({ status: 'failed', lastError: operation.lastError || 'Maximum retry attempts reached' }, { transaction });
        return null;
    }

    await operation.update({
        status: 'processing',
        attempts: Number(operation.attempts || 0) + 1,
        lockedAt: new Date(),
        lastError: null,
    }, { transaction });
    return { operation: operation.get({ plain: true }), recovering };
};

// Attempts increase monotonically, including across manual retries. Lock in
// cancellation order so an obsolete worker cannot commit either outcome.
const lockAttempt = async (operation, t) => {
    const options = { transaction: t, lock: t.LOCK.UPDATE };
    const shipment = await Shipment.findByPk(operation.shipmentId, options);
    const current = await ShippingOperation.findByPk(operation.id, options);
    if (current?.status !== 'processing' || current.attempts !== operation.attempts) return null;
    if (!shipment || shipment.status === 'cancelled' || ['cancelled', 'cancelling'].includes(shipment.providerState)) return null;
    return shipment;
};

const processOperation = async (operationId) => {
    const claimed = await sequelize.transaction(async (t) => claimOperation(operationId, t));
    if (!claimed) return { success: false, skipped: true };

    const { operation, recovering } = claimed;
    let providerResult;
    let rateCheck;
    let creationStarted = false;
    const reconcileOnly = recovering || operation.responsePayload?.reconcileOnly === true;

    try {
        const provider = await ShippingProvider.findByPk(operation.providerId);
        if (!provider || !provider.enabled) throw new Error('Shipping provider is missing or disabled');

        const adapter = resolveProvider(provider);
        const dispatchOrigin = await resolveDispatchOrigin(provider);
        if (operation.requestPayload?.shipment) {
            operation.requestPayload.shipment.pickupLocationName = dispatchOrigin.pickupLocationName;
            operation.requestPayload.shipment.pickupPincode = dispatchOrigin.pincode;
        }

        // Reconcile before retrying (Edge Case 9): If prior attempt timed out, check if shipment was already created in carrier
        if (typeof adapter.checkShipmentExists === 'function') {
            const existing = await adapter.checkShipmentExists({
                providerRequestId: operation.requestPayload.shipment?.providerRequestId,
                orderNumber: operation.requestPayload.order?.orderNumber,
                courierCompanyId: operation.responsePayload?.courierCompanyId ?? operation.requestPayload.shipment?.courierCompanyId,
                pincode: operation.requestPayload.address?.postalCode,
                pickupPincode: dispatchOrigin.pincode || null,
                weightGrams: operation.requestPayload.shipment?.actualWeightGrams || 500,
                declaredValue: operation.requestPayload.order?.subtotal || 0,
                paymentMode: operation.requestPayload.order?.paymentMethod === 'cod' ? 'cod' : 'prepaid',
                lengthCm: operation.requestPayload.shipment?.lengthCm,
                breadthCm: operation.requestPayload.shipment?.breadthCm,
                heightCm: operation.requestPayload.shipment?.heightCm,
            });
            if (existing && existing.awbCode) {
                providerResult = existing;
            }
        }

        if (reconcileOnly && !providerResult) {
            throw new Error('Interrupted booking could not be verified. Check the carrier before retrying.');
        }
        if (!providerResult) {
            if (typeof adapter.getServiceability === 'function') {
                const scaleWeight = Number(operation.requestPayload.shipment?.actualWeightGrams);
                if (!Number.isFinite(scaleWeight) || scaleWeight <= 0) {
                    throw new Error('A verified packed weight is required before booking.');
                }
                const inputs = {
                    pincode: operation.requestPayload.address?.postalCode,
                    pickupPincode: dispatchOrigin.pincode || null,
                    weightGrams: scaleWeight,
                    declaredValue: operation.requestPayload.order?.subtotal || 0,
                    paymentMode: operation.requestPayload.order?.paymentMethod === 'cod' ? 'cod' : 'prepaid',
                    lengthCm: operation.requestPayload.shipment?.lengthCm,
                    breadthCm: operation.requestPayload.shipment?.breadthCm,
                    heightCm: operation.requestPayload.shipment?.heightCm,
                };
                const parcel = operation.requestPayload.shipment;
                const cod = inputs.paymentMode === 'cod';
                const eligible = result => result?.serviceable === true && (!cod || result.codAvailable === true);
                let serviceability = await adapter.getServiceability({ ...inputs, courierCompanyId: parcel?.courierCompanyId });
                // Measured repacks can invalidate a saved courier selection.
                // Only try another courier before the remote booking exists.
                if (!eligible(serviceability) && parcel?.courierCompanyId) {
                    serviceability = await adapter.getServiceability(inputs);
                }
                if (parcel && eligible(serviceability)) {
                    parcel.courierCompanyId = serviceability.courierCompanyId || null;
                    const { validRate } = require('./ratePolicy');
                    if (validRate(serviceability.rate)) {
                        const quoted = validRate(parcel.quotedRate) ? Number(parcel.quotedRate) : null;
                        const measured = Number(serviceability.rate);
                        rateCheck = { quoted, measured, difference: quoted === null ? null : Number((measured - quoted).toFixed(2)) };
                    }
                }
                if (!eligible(serviceability)) {
                    throw new Error(`Shipping provider cannot fulfill this shipment: ${serviceability?.reason || 'unconfirmed serviceability'}`);
                }
            }
            creationStarted = true;
            providerResult = await adapter.createShipment(operation.requestPayload);
        }

        if (!providerResult?.awbCode) throw new Error('Carrier did not confirm an AWB.');

        const committed = await sequelize.transaction(async (t) => {
            const shipment = await lockAttempt(operation, t);
            if (!shipment) return false;

            await shipment.update({
                providerOrderId: providerResult.providerOrderId || shipment.providerOrderId,
                providerShipmentId: providerResult.providerShipmentId || shipment.providerShipmentId,
                awb: providerResult.awbCode || shipment.awb,
                trackingNumber: providerResult.awbCode || shipment.trackingNumber,
                trackingUrl: providerResult.trackingUrl || shipment.trackingUrl,
                courierName: providerResult.courierName || shipment.courierName || provider.name,
                labelUrl: providerResult.label || shipment.labelUrl,
                manifestUrl: providerResult.manifest || shipment.manifestUrl,
                invoiceUrl: providerResult.invoice || shipment.invoiceUrl,
                providerState: 'completed',
                lastProviderError: null,
                rawResponse: providerResult.rawResponse || shipment.rawResponse,
            }, { transaction: t });

            if (shipment.fulfillmentId) {
                await Fulfillment.update({
                    trackingNumber: providerResult.awbCode || shipment.trackingNumber,
                    courier: providerResult.courierName || provider.name,
                }, { where: { id: shipment.fulfillmentId }, transaction: t });
            }

            await ShippingOperation.update({
                status: 'completed',
                completedAt: new Date(),
                lockedAt: null,
                responsePayload: providerResult.rawResponse || providerResult,
                lastError: null,
            }, { where: { id: operation.id }, transaction: t });
            return true;
        });
        if (committed && rateCheck) {
            await require('../audit/audit.service').log({
                entity: 'ShippingRateCheck', entityId: operation.shipmentId, action: 'CREATE',
                changes: { ...rateCheck, shipmentId: operation.shipmentId },
            });
        }
        if (!committed) {
            logger.warn('[shippingOperation] Late booking result requires reconciliation', { operationId: operation.id });
            return { success: false, skipped: true };
        }

        return { success: true, operationId: operation.id, result: providerResult };
    } catch (error) {
        const attempts = Number(operation.attempts || 1);
        const message = error.response?.data?.message || error.message;
        const requiresCorrection = error.code === 'SHIPROCKET_ADDRESS_INVALID' || /\bkyc\b|Shiprocket shipment requires address line/i.test(String(message));
        const uncertain = reconcileOnly || (creationStarted && !requiresCorrection);
        const terminal = reconcileOnly || error.code === 'SHIPPING_SIMULATOR_DISABLED' || requiresCorrection || attempts >= Number(operation.maxAttempts || 8);

        const recorded = await sequelize.transaction(async (t) => {
            if (!await lockAttempt(operation, t)) return false;
            await Shipment.update({
                providerState: terminal ? 'failed' : 'retrying',
                lastProviderError: message,
            }, { where: { id: operation.shipmentId }, transaction: t });
            await ShippingOperation.update({
                status: terminal ? 'failed' : 'queued',
                nextAttemptAt: terminal ? null : nextAttemptAt(attempts),
                lockedAt: null,
                lastError: message,
                ...(uncertain && { responsePayload: {
                    reconcileOnly: true,
                    ...(operation.requestPayload.shipment?.courierCompanyId && {
                        courierCompanyId: operation.requestPayload.shipment.courierCompanyId,
                    }),
                } }),
            }, { where: { id: operation.id }, transaction: t });
            return true;
        });
        if (!recorded) return { success: false, skipped: true };

        logger.error('[shippingOperation] Provider operation failed', {
            operationId: operation.id,
            shipmentId: operation.shipmentId,
            attempt: attempts,
            terminal,
            error: message,
        });
        return { success: false, operationId: operation.id, error: message, terminal };
    }
};

const processQueued = async ({ limit = 20 } = {}) => {
    const operations = await ShippingOperation.findAll({
        where: {
            [Op.or]: [
                { status: 'queued', [Op.or]: [{ nextAttemptAt: null }, { nextAttemptAt: { [Op.lte]: new Date() } }] },
                { status: 'processing', [Op.or]: [
                    { lockedAt: null },
                    { lockedAt: { [Op.lt]: new Date(Date.now() - MAX_LOCK_AGE_MS) } },
                ] },
            ],
        },
        order: [['createdAt', 'ASC']],
        limit,
        attributes: ['id', 'nextAttemptAt', 'createdAt'],
    });

    const oldestOverdueMs = Math.max(0, ...operations.map(row =>
        Date.now() - new Date(row.nextAttemptAt || row.createdAt).getTime()));
    if (oldestOverdueMs > 5 * 60000) {
        logger.warn('[shipping] Booking backlog', { oldestOverdueMs, batchSize: operations.length });
    }
    const results = await mapConcurrent(operations, 3, (operation) => processOperation(operation.id));
    return results.filter(result => !result.skipped).length;
};

const listFailedOperations = async ({ page = 1, limit = 20, status = 'failed' } = {}) => {
    const offset = (page - 1) * limit;
    const statusFilter = status === 'failed' ? ['failed']
        : status === 'active' ? ['queued', 'processing']
            : ['queued', 'processing', 'failed'];
    const { count, rows } = await ShippingOperation.findAndCountAll({
        where: {
            status: { [Op.in]: statusFilter },
        },
        include: [
            {
                model: Shipment,
                as: 'shipment',
                include: [
                    {
                        model: require('../index').Order,
                        as: 'order',
                        attributes: ['id', 'orderNumber', 'total', 'status'],
                    },
                ],
            },
            {
                model: ShippingProvider,
                as: 'provider',
                attributes: ['id', 'name', 'code'],
            },
        ],
        order: [['updatedAt', 'DESC']],
        limit,
        offset,
    });

    return {
        total: count,
        page,
        totalPages: Math.ceil(count / limit),
        operations: rows,
    };
};

const retryOperation = async (operationId) => {
    await sequelize.transaction(async (t) => {
        let operation = await ShippingOperation.findByPk(operationId, { transaction: t });
        if (!operation) throw new Error('Shipping operation not found');

        if (operation.status === 'completed') {
            throw new Error('Completed shipping operations cannot be retried.');
        }

        const isLocked = operation.lockedAt && (Date.now() - new Date(operation.lockedAt).getTime() <= MAX_LOCK_AGE_MS);
        if (operation.status === 'processing' && isLocked) {
            throw new Error('Shipping operation is currently processing and cannot be retried.');
        }

        if (operation.status !== 'failed' && operation.status !== 'queued' && !(operation.status === 'processing' && !isLocked)) {
            throw new Error(`Cannot retry shipping operation with status: ${operation.status}`);
        }

        const shipment = await Shipment.findByPk(operation.shipmentId, { transaction: t, lock: t?.LOCK?.UPDATE });
        // Cancellation locks the shipment before its operation. Use that order
        // here too, then recheck the operation after waiting for either lock.
        operation = await ShippingOperation.findByPk(operationId, { transaction: t, lock: t?.LOCK?.UPDATE });
        const refreshedLockActive = operation?.lockedAt && Date.now() - new Date(operation.lockedAt).getTime() <= MAX_LOCK_AGE_MS;
        if (!operation || (!['failed', 'queued'].includes(operation.status) && !(operation.status === 'processing' && !refreshedLockActive))) {
            throw new Error('Shipping operation changed while waiting for retry. Refresh and try again.');
        }
        if (!shipment || shipment.status === 'cancelled' || ['cancelled', 'cancelling'].includes(shipment.providerState)) {
            throw new Error('Cancelled or missing shipments cannot be booked again. Create a replacement shipment.');
        }
        const requestPayload = {
            ...operation.requestPayload,
            shipment: {
                ...operation.requestPayload?.shipment,
                actualWeightGrams: shipment.actualWeightGrams,
                volumetricWeightGrams: shipment.volumetricWeightGrams,
                lengthCm: shipment.lengthCm,
                breadthCm: shipment.breadthCm,
                heightCm: shipment.heightCm,
            },
        };

        await operation.update({
            // Stale claims must reconcile first, even when retried by an admin.
            status: operation.status === 'processing' ? 'processing' : 'queued',
            maxAttempts: Math.max(Number(operation.maxAttempts || 8), Number(operation.attempts || 0) + 8),
            requestPayload,
            nextAttemptAt: new Date(),
            lockedAt: null,
            lastError: null,
        }, { transaction: t });
    });

    return module.exports.processOperation(operationId);
};

module.exports = {
    enqueueCreateOperation,
    processOperation,
    processQueued,
    listFailedOperations,
    retryOperation,
};
