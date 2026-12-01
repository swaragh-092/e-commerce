'use strict';
const { auditLog } = require('../audit/audit.middleware');

const express = require('express');
const router = express.Router();
const controller = require('./attribute.controller');
const { validate } = require('../../middleware/validate.middleware');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions, authorizeAnyPermission } = require('../../middleware/role.middleware');
const { bulkOperationLimiter } = require('../../middleware/rateLimiter.middleware');

const { cloneVariantsSchema } = require('./attribute.validation');
const {
    generateVariantsSchema,
    addVariantSchema,
    catalogAddVariantSchema,
    updateVariantSchema,
} = require('./productAttribute.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { idParamSchema, idAndVariantIdParamSchema } = require('../../utils/common.validation');
const SettingsService = require('../settings/settings.service');


const variantRead = [authenticate, authorizeAnyPermission(PERMISSIONS.ATTRIBUTES_READ, PERMISSIONS.PRODUCTS_READ)];
const variantManage = [authenticate, authorizeAnyPermission(PERMISSIONS.ATTRIBUTES_MANAGE, PERMISSIONS.PRODUCTS_UPDATE)];

// --- Reviewed variant creation ---
router.get('/:id/variants/preview', ...variantManage, validate(idParamSchema, 'params'), controller.previewVariantGeneration);
router.post('/:id/variants/generate', ...variantManage, bulkOperationLimiter, validate(idParamSchema, 'params'), validate(generateVariantsSchema), auditLog('Product', { action: 'UPDATE', changes: () => ({ operation: 'generate_variants' }) }), controller.bulkGenerateVariants);
router.post('/:id/variants/bulk-generate', ...variantManage, bulkOperationLimiter, validate(idParamSchema, 'params'), validate(generateVariantsSchema), auditLog('Product', { action: 'UPDATE', changes: () => ({ operation: 'generate_variants' }) }), controller.bulkGenerateVariants);


// --- Clone Variants ---
router.post('/:id/variants/clone', ...variantManage, validate(idParamSchema, 'params'), validate(cloneVariantsSchema), auditLog('Product', { action: 'UPDATE', changes: () => ({ operation: 'clone_variants' }) }), controller.cloneVariants);

// --- Per-product variant CRUD ---
router.get('/:id/variants', ...variantRead, validate(idParamSchema, 'params'), controller.getProductVariants);
router.post('/:id/variants', ...variantManage, validate(idParamSchema, 'params'), auditLog('ProductVariant', { entityId: (_, result) => result?.id, changes: (req) => ({ productId: req.params.id }) }), async (req, res, next) => {
    try {
        const { features } = await SettingsService.getFeatures();
        return validate(features.pricing ? addVariantSchema : catalogAddVariantSchema)(req, res, next);
    } catch (error) { next(error); }
}, controller.addProductVariant);
router.put('/:id/variants/:variantId', ...variantManage, validate(idAndVariantIdParamSchema, 'params'), validate(updateVariantSchema), auditLog('ProductVariant', { entityId: (req) => req.params.variantId, changes: (req) => ({ productId: req.params.id, fields: Object.keys(req.validated) }) }), controller.updateProductVariant);
router.delete('/:id/variants/:variantId', ...variantManage, validate(idAndVariantIdParamSchema, 'params'), auditLog('ProductVariant', { entityId: (req) => req.params.variantId, changes: (req) => ({ productId: req.params.id }) }), controller.deleteProductVariant);


module.exports = router;
