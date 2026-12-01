'use strict';
const { auditLog } = require('../audit/audit.middleware');

const express = require('express');
const router = express.Router();
const controller = require('./attribute.controller');
const { validate } = require('../../middleware/validate.middleware');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { linkAttributeSchema } = require('./attribute.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { idParamSchema, idAndAttrIdParamSchema, uuidCsvParamSchema } = require('../../utils/common.validation');


const categoryAttributeRead = [authenticate, authorizePermissions(PERMISSIONS.CATEGORIES_READ, PERMISSIONS.ATTRIBUTES_READ)];
const categoryAttributeManage = [authenticate, authorizePermissions(PERMISSIONS.CATEGORIES_MANAGE, PERMISSIONS.ATTRIBUTES_MANAGE)];

// --- Category-Attribute linking ---
router.get('/:id/attributes', ...categoryAttributeRead, validate(uuidCsvParamSchema, 'params'), controller.getCategoryAttributes);

router.post('/:id/attributes', ...categoryAttributeManage, validate(idParamSchema, 'params'), validate(linkAttributeSchema), auditLog('Category', { action: 'UPDATE', changes: () => ({ operation: 'link_attribute' }) }), controller.linkAttributeToCategory);
router.delete('/:id/attributes/:attrId', ...categoryAttributeManage, validate(idAndAttrIdParamSchema, 'params'), auditLog('Category', { action: 'UPDATE', changes: (req) => ({ unlinkedAttributeId: req.params.attrId }) }), controller.unlinkAttributeFromCategory);


module.exports = router;
