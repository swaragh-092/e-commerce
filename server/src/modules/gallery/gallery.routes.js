'use strict';
const { auditLog } = require('../audit/audit.middleware');
const express = require('express');
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { idParamSchema } = require('../../utils/common.validation');
const { featureGate } = require('../../middleware/featureGate.middleware');
const { PERMISSIONS } = require('../../config/permissions');
const c = require('./gallery.controller');
const v = require('./gallery.validation');

const router = express.Router();

router.get('/public', featureGate('gallery'), c.publicIndex);
router.get('/public/:slug', featureGate('gallery'), validate(v.publicGalleryQuerySchema, 'query'), c.publicView);
router.get('/', authenticate, authorizePermissions(PERMISSIONS.GALLERY_READ), validate(v.listQuerySchema, 'query'), c.listAdmin);
router.post('/', authenticate, authorizePermissions(PERMISSIONS.GALLERY_MANAGE), featureGate('gallery'), validate(v.createGallerySchema), auditLog('Gallery'), c.create);
router.patch('/:id', authenticate, authorizePermissions(PERMISSIONS.GALLERY_MANAGE), featureGate('gallery'), validate(idParamSchema, 'params'), validate(v.updateGallerySchema), auditLog('Gallery'), c.update);
router.delete('/:id', authenticate, authorizePermissions(PERMISSIONS.GALLERY_DELETE), featureGate('gallery'), validate(idParamSchema, 'params'), auditLog('Gallery'), c.remove);
router.post('/:id/items', authenticate, authorizePermissions(PERMISSIONS.GALLERY_MANAGE, PERMISSIONS.MEDIA_READ), featureGate('gallery'), validate(idParamSchema, 'params'), validate(v.addItemsSchema), auditLog('Gallery', { action: 'UPDATE', changes: (req) => ({ addedMediaIds: req.validated.mediaIds }) }), c.addItems);
router.delete('/:id/items/:itemId', authenticate, authorizePermissions(PERMISSIONS.GALLERY_DELETE), featureGate('gallery'), validate(v.idAndItemIdParamSchema, 'params'), auditLog('Gallery', { action: 'UPDATE', changes: (req) => ({ removedItemId: req.params.itemId }) }), c.removeItem);
router.patch('/:id/reorder', authenticate, authorizePermissions(PERMISSIONS.GALLERY_MANAGE), featureGate('gallery'), validate(idParamSchema, 'params'), validate(v.reorderItemsSchema), auditLog('Gallery', { changes: (req) => ({ itemIds: req.validated.itemIds }) }), c.reorderItems);

module.exports = router;
