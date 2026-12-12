'use strict';

const Joi = require('joi');
const AppError = require('../../utils/AppError');

const MAX_IMAGES = 5;
const MAX_IMAGE_MB = 10;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_POLICY = {
  enabled: true,
  maxImages: MAX_IMAGES,
  maxImageMb: MAX_IMAGE_MB,
  formats: IMAGE_TYPES,
};

const fields = {
  enabled: Joi.boolean().strict(),
  maxImages: Joi.number().integer().min(1).max(MAX_IMAGES).strict(),
  maxImageMb: Joi.number().integer().min(1).max(MAX_IMAGE_MB).strict(),
  formats: Joi.array().items(Joi.string().valid(...IMAGE_TYPES)).unique().min(1).max(IMAGE_TYPES.length),
};

const validatePolicySetting = (key, value) => {
  if (!Object.hasOwn(fields, key) || fields[key].required().validate(value).error) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid review image policy. Use the supported image types and limits.');
  }
};

module.exports = { DEFAULT_POLICY, MAX_IMAGES, MAX_IMAGE_MB, IMAGE_TYPES, MB, DAY, validatePolicySetting };
