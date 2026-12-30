'use strict';

const router = require('express').Router();
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const { auditLog } = require('../audit/audit.middleware');
const shippingController = require('./shipping.controller');
const {
    providerUpdateSchema,
    zoneSchema,
    zoneUpdateSchema,
    ruleSchema,
    ruleUpdateSchema,
    shippingTestSchema,
} = require('./shipping.validation');
const { idParamSchema } = require('../../utils/common.validation');


const manageShipping = [
    authenticate,
    authorizePermissions(PERMISSIONS.SETTINGS_MANAGE),
];

router.get('/shipping/providers', ...manageShipping, shippingController.listProviders);
router.patch('/shipping/providers/:id', ...manageShipping, validate(idParamSchema, 'params'), validate(providerUpdateSchema), auditLog('ShippingProvider', { changes: (req) => ({ fields: Object.keys(req.validated) }) }), shippingController.updateProvider);
router.post('/shipping/providers/:id/test-connection', ...manageShipping, validate(idParamSchema, 'params'), shippingController.testConnection);
router.post('/shipping/test', ...manageShipping, validate(shippingTestSchema), shippingController.testCalculation);

router.get('/shipping/operations', ...manageShipping, shippingController.listFailedOperations);
router.get('/shipping/operations/failed', ...manageShipping, shippingController.listFailedOperations); // Backward-compatible alias
router.post('/shipping/operations/:id/retry', ...manageShipping, validate(idParamSchema, 'params'), auditLog('ShippingOperation', { action: 'UPDATE', changes: () => ({ operation: 'retry' }) }), shippingController.retryOperation);

router.get('/shipping/zones', ...manageShipping, shippingController.listZones);
router.post('/shipping/zones', ...manageShipping, validate(zoneSchema), auditLog('ShippingZone'), shippingController.createZone);
router.patch('/shipping/zones/:id', ...manageShipping, validate(idParamSchema, 'params'), validate(zoneUpdateSchema), auditLog('ShippingZone', { changes: (req) => req.validated }), shippingController.updateZone);
router.delete('/shipping/zones/:id', ...manageShipping, validate(idParamSchema, 'params'), auditLog('ShippingZone'), shippingController.deleteZone);

router.get('/shipping/rules', ...manageShipping, shippingController.listRules);
router.post('/shipping/rules', ...manageShipping, validate(ruleSchema), shippingController.createRule);
router.patch('/shipping/rules/:id', ...manageShipping, validate(idParamSchema, 'params'), validate(ruleUpdateSchema), shippingController.updateRule);
router.delete('/shipping/rules/:id', ...manageShipping, validate(idParamSchema, 'params'), shippingController.deleteRule);

const health = require('./shippingHealth');
const Joi = require('joi');
router.get('/shipping/health', ...manageShipping, authorizePermissions(PERMISSIONS.PRODUCTS_READ),
    validate(Joi.object({ offset: Joi.number().integer().min(0).default(0) }), 'query'), health.health);
router.post('/shipping/health/apply', ...manageShipping, authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(health.applySchema), health.apply);
router.get('/shipping/health/history', ...manageShipping, authorizePermissions(PERMISSIONS.ORDERS_READ), health.history);

module.exports = router;
