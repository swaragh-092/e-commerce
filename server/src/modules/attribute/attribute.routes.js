'use strict';
const { auditLog } = require('../audit/audit.middleware');

const express = require('express');
const router = express.Router();
const controller = require('./attribute.controller');
const { validate } = require('../../middleware/validate.middleware');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const {
    createAttributeSchema,
    updateAttributeSchema,
    addValueSchema,
    updateValueSchema,
    getAttributesQuerySchema,
} = require('./attribute.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { idParamSchema, attrIdValueIdParamSchema } = require('../../utils/common.validation');



const attributeRead = [authenticate, authorizePermissions(PERMISSIONS.ATTRIBUTES_READ)];
const attributeManage = [authenticate, authorizePermissions(PERMISSIONS.ATTRIBUTES_MANAGE)];

// --- Attribute Template CRUD ---
router.get('/', attributeRead, validate(getAttributesQuerySchema, 'query'), controller.getAllAttributes);

router.get('/:id', attributeRead, validate(idParamSchema, 'params'), controller.getAttributeById);

router.post('/', ...attributeManage, validate(createAttributeSchema), auditLog('Attribute'), controller.createAttribute);
router.put('/:id', ...attributeManage, validate(idParamSchema, 'params'), validate(updateAttributeSchema), auditLog('Attribute'), controller.updateAttribute);
router.delete('/:id', ...attributeManage, validate(idParamSchema, 'params'), auditLog('Attribute'), controller.deleteAttribute);


// --- Attribute Values ---
router.post('/:id/values', ...attributeManage, validate(idParamSchema, 'params'), validate(addValueSchema), auditLog('Attribute', { action: 'UPDATE', changes: () => ({ operation: 'add_value' }) }), controller.addValue);
router.put('/:id/values/reorder', ...attributeManage, validate(idParamSchema, 'params'), auditLog('Attribute', { changes: () => ({ operation: 'reorder_values' }) }), controller.reorderValues);
router.put('/:attrId/values/:valueId', ...attributeManage, validate(attrIdValueIdParamSchema, 'params'), validate(updateValueSchema), auditLog('Attribute', { entityId: (req) => req.params.attrId, changes: (req) => ({ valueId: req.params.valueId }) }), controller.updateValue);
router.delete('/:attrId/values/:valueId', ...attributeManage, validate(attrIdValueIdParamSchema, 'params'), auditLog('Attribute', { action: 'UPDATE', entityId: (req) => req.params.attrId, changes: (req) => ({ removedValueId: req.params.valueId }) }), controller.removeValue);


module.exports = router;
