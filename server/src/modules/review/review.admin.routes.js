'use strict';

const router = require('express').Router();
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const reviewController = require('./review.controller');
const images = require('./reviewImage.controller');
const Joi = require('joi');
const { moderateReviewSchema } = require('./review.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { idParamSchema, paginationQuerySchema } = require('../../utils/common.validation');

// Admin read access for all reviews (global list) - allows staff to manage existing reviews even when feature is disabled

// Admin read access for all reviews (global list)
router.get('/', authenticate, authorizePermissions(PERMISSIONS.REVIEWS_READ), validate(paginationQuerySchema.keys({ pendingImages: Joi.boolean() }), 'query'), reviewController.list);

const imageParams = idParamSchema.keys({ imageId: Joi.string().uuid().required() });
const imageStatus = Joi.object({ status: Joi.string().valid('pending', 'approved', 'rejected').required() });

router.get('/:id/images/:imageId', authenticate, authorizePermissions(PERMISSIONS.REVIEWS_READ),
  validate(imageParams, 'params'), images.read('staff'));
router.put('/:id/images/:imageId/moderate', authenticate, authorizePermissions(PERMISSIONS.REVIEWS_MODERATE),
  validate(imageParams, 'params'), validate(imageStatus), images.moderate);

// Admin moderate reviews
router.put('/:id/moderate', authenticate, authorizePermissions(PERMISSIONS.REVIEWS_MODERATE), validate(idParamSchema, 'params'), validate(moderateReviewSchema), reviewController.moderate);

// Admin delete reviews
router.delete('/:id', authenticate, authorizePermissions(PERMISSIONS.REVIEWS_DELETE), validate(idParamSchema, 'params'), reviewController.remove);

module.exports = router;
