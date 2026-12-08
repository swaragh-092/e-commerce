'use strict';
const { auditLog } = require('../audit/audit.middleware');

const express = require('express');
const router = express.Router({ mergeParams: true }); // inherit :id from parent
const productTabController = require('./productTab.controller');
const { authenticate, optionalAuth } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const { idParamSchema } = require('../../utils/common.validation');
const {
    createTabSchema,
    updateTabSchema,
    reorderTabsSchema,
    syncTabsSchema,
} = require('./productTab.validation');

// Param schema for :tabId
const Joi = require('joi');
const tabIdParamSchema = Joi.object({ id: Joi.string().uuid().required(), tabId: Joi.string().uuid().required() });

// GET  /api/products/:id/tabs  — public-safe
router.get(
    '/:id/tabs',
    optionalAuth,
    validate(idParamSchema, 'params'),
    productTabController.list
);

// POST /api/products/:id/tabs  — admin: create one tab
router.post(
    '/:id/tabs',
    authenticate,
    authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(idParamSchema, 'params'),
    validate(createTabSchema),
    auditLog('ProductTab', { entityId: (_, tab) => tab?.id, changes: (req) => ({ productId: req.params.id }) }),
    productTabController.create
);

// PUT  /api/products/:id/tabs  — admin: full sync
router.put(
    '/:id/tabs',
    authenticate,
    authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(idParamSchema, 'params'),
    validate(syncTabsSchema),
    auditLog('ProductTab', { action: 'UPDATE', changes: (req) => ({ productId: req.params.id, operation: 'sync' }) }),
    productTabController.sync
);

// PUT  /api/products/:id/tabs/reorder
router.put(
    '/:id/tabs/reorder',
    authenticate,
    authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(idParamSchema, 'params'),
    validate(reorderTabsSchema),
    auditLog('ProductTab', { changes: (req) => ({ productId: req.params.id, operation: 'reorder' }) }),
    productTabController.reorder
);

// PUT  /api/products/:id/tabs/:tabId
router.put(
    '/:id/tabs/:tabId',
    authenticate,
    authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(tabIdParamSchema, 'params'),
    validate(updateTabSchema),
    auditLog('ProductTab', { entityId: (req) => req.params.tabId, changes: (req) => ({ productId: req.params.id, fields: Object.keys(req.validated) }) }),
    productTabController.update
);

// DELETE /api/products/:id/tabs/:tabId
router.delete(
    '/:id/tabs/:tabId',
    authenticate,
    authorizePermissions(PERMISSIONS.PRODUCTS_UPDATE),
    validate(tabIdParamSchema, 'params'),
    auditLog('ProductTab', { entityId: (req) => req.params.tabId, changes: (req) => ({ productId: req.params.id }) }),
    productTabController.remove
);

module.exports = router;
