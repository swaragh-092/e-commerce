'use strict';

const router = require('express').Router();
const { authenticate } = require('../../middleware/auth.middleware');
const { authorizePermissions } = require('../../middleware/role.middleware');
const { validate } = require('../../middleware/validate.middleware');
const { featureGate } = require('../../middleware/featureGate.middleware');
const { reviewLimiter, mediaUploadLimiter } = require('../../middleware/rateLimiter.middleware');

const reviewController = require('./review.controller');
const images = require('./reviewImage.controller');
const Joi = require('joi');
const { createReviewSchema } = require('./review.validation');
const { PERMISSIONS } = require('../../config/permissions');
const { paginationQuerySchema, slugParamSchema } = require('../../utils/common.validation');

// This router is mounted at /api: gate matched review routes only, so
// disabling reviews does not block unrelated APIs registered after it.
const reviewsFeature = featureGate('reviews');
const canCreate = [authenticate, authorizePermissions(PERMISSIONS.REVIEWS_CREATE)];
const imageParams = slugParamSchema.keys({ imageId: Joi.string().uuid().required() });
const base = '/products/:slug/reviews';

router.get(`${base}/eligibility`, reviewsFeature, ...canCreate, validate(slugParamSchema, 'params'), images.eligibility);
router.get(`${base}/uploads`, reviewsFeature, ...canCreate, validate(slugParamSchema, 'params'), images.list);
router.put(`${base}/uploads/:imageId`, reviewsFeature, ...canCreate, mediaUploadLimiter,
  validate(imageParams, 'params'), images.preflight, images.parseUpload, images.upload);
router.delete(`${base}/uploads/:imageId`, reviewsFeature, ...canCreate, validate(imageParams, 'params'), images.discard);
router.get(`${base}/mine/images/:imageId`, reviewsFeature, ...canCreate, validate(imageParams, 'params'), images.read('owner'));
router.get(`${base}/images/:imageId`, reviewsFeature, validate(imageParams, 'params'), images.read('public'));


// Get current user's review for a product (must be before /:slug/reviews to avoid param conflict)
// validate slugParamSchema here for consistency — malformed slugs are rejected before hitting the controller
router.get('/products/:slug/reviews/mine', reviewsFeature, authenticate, validate(slugParamSchema, 'params'), reviewController.getMyReview);
router.delete(`${base}/mine/:id`, reviewsFeature, authenticate,
  validate(slugParamSchema.keys({ id: Joi.string().uuid().required() }), 'params'), reviewController.removeMyReview);

// Public read access for approved reviews
router.get('/products/:slug/reviews', reviewsFeature, validate(paginationQuerySchema, 'query'), validate(slugParamSchema, 'params'), reviewController.list);

// Customer post reviews
router.post('/products/:slug/reviews', reviewsFeature, authenticate, authorizePermissions(PERMISSIONS.REVIEWS_CREATE), reviewLimiter, validate(createReviewSchema), reviewController.create);

module.exports = router;
