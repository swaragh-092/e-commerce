'use strict';

const router = require('express').Router();
const Joi = require('joi');
const { publicApiLimiter } = require('../../middleware/rateLimiter.middleware');
const { success } = require('../../utils/response');
const { previewCod } = require('./shipping.service');
const { optionalAuth } = require('../../middleware/auth.middleware');
const { validate } = require('../../middleware/validate.middleware');
const shippingController = require('./shipping.controller');
const { calculateShippingSchema } = require('./shipping.validation');

const { featureGate } = require('../../middleware/featureGate.middleware');

router.use(featureGate('shipping'));

router.post('/calculate', optionalAuth, validate(calculateShippingSchema), shippingController.calculate);
router.post('/check-serviceability', optionalAuth, validate(calculateShippingSchema), shippingController.calculate);

router.post('/cod-preview', publicApiLimiter, validate(Joi.object({
    pincode: Joi.string().pattern(/^[1-9][0-9]{5}$/).required(),
    productId: Joi.string().uuid().required(),
    variantId: Joi.string().uuid().optional(),
    quantity: Joi.number().integer().min(1).max(100).required(),
})), async (req, res, next) => {
    try {
        return success(res, await previewCod(req.body));
    } catch (error) {
        return next(error);
    }
});

module.exports = router;
