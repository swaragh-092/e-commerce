'use strict';

const Joi = require('joi');
const AppError = require('../../utils/AppError');

const MAX_IMAGES = 5;
const MAX_IMAGE_MB = 10;
const MAX_VIDEOS = 3;
const MAX_VIDEO_MB = 25;
const VIDEO_TYPES = ['video/mp4', 'video/webm'];
const isVideo = (type) => VIDEO_TYPES.includes(type);
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MB = 1024 * 1024;
const DAY = 24 * 60 * 60 * 1000;
const DEFAULT_POLICY = {
  enabled: true,
  maxImages: MAX_IMAGES,
  maxImageMb: MAX_IMAGE_MB,
  formats: IMAGE_TYPES,
  videosEnabled: true,
  maxVideos: MAX_VIDEOS,
  maxVideoMb: MAX_VIDEO_MB,
  videoFormats: VIDEO_TYPES,
};

const fields = {
  videosEnabled: Joi.boolean().strict(),
  maxVideos: Joi.number().integer().min(1).max(MAX_VIDEOS).strict(),
  maxVideoMb: Joi.number().integer().min(1).max(MAX_VIDEO_MB).strict(),
  videoFormats: Joi.array().items(Joi.string().valid(...VIDEO_TYPES)).unique().min(1).max(VIDEO_TYPES.length),
  enabled: Joi.boolean().strict(),
  maxImages: Joi.number().integer().min(1).max(MAX_IMAGES).strict(),
  maxImageMb: Joi.number().integer().min(1).max(MAX_IMAGE_MB).strict(),
  formats: Joi.array().items(Joi.string().valid(...IMAGE_TYPES)).unique().min(1).max(IMAGE_TYPES.length),
};

const validatePolicySetting = (key, value) => {
  if (!Object.hasOwn(fields, key) || fields[key].required().validate(value).error) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid review media policy. Use the supported formats and limits.');
  }
};

module.exports = { DEFAULT_POLICY, MAX_IMAGES, MAX_IMAGE_MB, IMAGE_TYPES, MAX_VIDEOS, MAX_VIDEO_MB, VIDEO_TYPES, isVideo, MB, DAY, validatePolicySetting };
