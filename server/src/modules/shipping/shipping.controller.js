'use strict';

const ShippingService = require('./shipping.service');
const ShippingOperationService = require('./shippingOperation.service');
const { success, paginated } = require('../../utils/response');
const AppError = require('../../utils/AppError');
const checkoutPackagingError = require('./checkoutPackagingError');

const calculate = async (req, res, next) => {
    try {
        const userId = req.user?.id || null;
        const sessionId = req.validated?.sessionId || req.headers['x-session-id'] || req.cookies?.sessionId || null;
        const quote = await ShippingService.createQuote(userId, { ...req.validated, sessionId });
        return success(res, quote, 'Shipping calculated successfully');
    } catch (err) {
        const customerError = checkoutPackagingError(err, req.id);
        if (customerError !== err || err.code === 'SHIPPING_UNAVAILABLE') {
            const lines = err.details?.invalidLines || [];
            void require('../audit/audit.service').log({
                action: 'CREATE', entity: 'ShippingBlock', entityId: req.id || 'checkout',
                changes: { code: err.code, products: lines.map(line => line.productId).filter(Boolean) },
            });
        }
        next(customerError);
    }
};

const listProviders = async (req, res, next) => {
    try {
        return success(res, await ShippingService.listProviders());
    } catch (err) {
        next(err);
    }
};

const updateProvider = async (req, res, next) => {
    try {
        return success(res, await ShippingService.updateProvider(req.params.id, req.validated), 'Shipping provider updated successfully');
    } catch (err) {
        next(err);
    }
};

const testConnection = async (req, res, next) => {
    try {
        const result = await ShippingService.testProviderConnection(req.params.id);
        return success(res, result, 'Shipping provider connection tested');
    } catch (err) {
        next(err);
    }
};

const listZones = async (req, res, next) => {
    try {
        return success(res, await ShippingService.listZones());
    } catch (err) {
        next(err);
    }
};

const createZone = async (req, res, next) => {
    try {
        return success(res, await ShippingService.createZone(req.validated), 'Shipping zone created successfully', 201);
    } catch (err) {
        next(err);
    }
};

const updateZone = async (req, res, next) => {
    try {
        return success(res, await ShippingService.updateZone(req.params.id, req.validated), 'Shipping zone updated successfully');
    } catch (err) {
        next(err);
    }
};

const deleteZone = async (req, res, next) => {
    try {
        return success(res, await ShippingService.deleteZone(req.params.id), 'Shipping zone deleted successfully');
    } catch (err) {
        next(err);
    }
};

const listRules = async (req, res, next) => {
    try {
        return success(res, await ShippingService.listRules());
    } catch (err) {
        next(err);
    }
};

const ruleAuditContext = (req) => ({ ipAddress: req.ip, userAgent: req.get('user-agent') });

const createRule = async (req, res, next) => {
    try {
        return success(res, await ShippingService.createRule(req.validated, req.user.id, ruleAuditContext(req)), 'Shipping rule created successfully', 201);
    } catch (err) {
        next(err);
    }
};

const updateRule = async (req, res, next) => {
    try {
        return success(res, await ShippingService.updateRule(req.params.id, req.validated, req.user.id, ruleAuditContext(req)), 'Shipping rule updated successfully');
    } catch (err) {
        next(err);
    }
};

const deleteRule = async (req, res, next) => {
    try {
        return success(res, await ShippingService.deleteRule(req.params.id, req.user.id, ruleAuditContext(req)), 'Shipping rule deleted successfully');
    } catch (err) {
        next(err);
    }
};

const testCalculation = async (req, res, next) => {
    try {
        const result = await ShippingService.testCalculation(req.validated);
        return success(res, result, 'Shipping calculation test completed');
    } catch (err) {
        next(err);
    }
};

const listFailedOperations = async (req, res, next) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        const status = req.query.status || 'failed';
        if (!['all', 'failed', 'active'].includes(status)) {
            throw new AppError('VALIDATION_ERROR', 400, 'Status must be all, failed, or active');
        }
        const result = await ShippingOperationService.listFailedOperations({ page, limit, status });
        return paginated(res, result.operations, result.total, result.page, limit, 'Shipping operations retrieved');
    } catch (err) {
        next(err);
    }
};

const retryOperation = async (req, res, next) => {
    try {
        const result = await ShippingOperationService.retryOperation(req.params.id);
        return success(res, result, 'Shipping operation retried');
    } catch (err) {
        next(err);
    }
};

module.exports = {
    calculate,
    listProviders,
    updateProvider,
    testConnection,
    listZones,
    createZone,
    updateZone,
    deleteZone,
    listRules,
    createRule,
    updateRule,
    deleteRule,
    testCalculation,
    listFailedOperations,
    retryOperation,
};
