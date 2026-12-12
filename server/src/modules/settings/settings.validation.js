'use strict';

const Joi = require('joi');
const { DESIGN_SETTINGS_GROUPS } = require('./designSettings');

const updateSettingsGroupSchema = Joi.object({
  group: Joi.string().valid('theme', 'componentStyles', 'sectionPresets', 'features', 'payments', 'sales', 'seo', 'general', 'orders', 'shipping', 'tax', 'sku', 'logo', 'hero', 'auth', 'footer', 'announcement', 'nav', 'catalog', 'homepage', 'productPage', 'reviewMedia', 'categoryPage', 'brandsPage', 'cartPage', 'accountPage', 'blogPage', 'checkoutPage', 'wishlistPage', 'searchPage', 'notFoundPage', 'ordersPage', 'admin', 'invoice', 'gateway_credentials', 'messaging', 'messaging_credentials', 'ai', 'ai_credentials', 'advanced', 'analytics_reports').required(),
  settings: Joi.object().pattern(Joi.string(), Joi.any()).required()
});

const updateSingleSettingSchema = Joi.object({
  value: Joi.any().required()
});

const bulkUpdateSchema = Joi.alternatives().try(
  Joi.object().pattern(Joi.string(), Joi.any()),
  Joi.array().items(Joi.object({
    key: Joi.string().required(),
    value: Joi.any().required(),
    group: Joi.string().optional()
  }))
);

const resetDesignSettingSchema = Joi.object({
  group: Joi.string().valid(...DESIGN_SETTINGS_GROUPS, 'advanced').required(),
  key: Joi.string().max(255).allow('', null).optional(),
});

const designDraftSettingSchema = Joi.object({
  group: Joi.string().max(50).required(),
  key: Joi.string().max(255).required(),
  operation: Joi.string().valid('upsert', 'delete').optional(),
  value: Joi.any().optional(),
}).unknown(false);

const namedDraftKey = Joi.string().pattern(/^named-[a-f0-9-]{36}$/);
const designDraftQuerySchema = Joi.object({ draftKey: namedDraftKey }).unknown(false);
const createNamedDraftSchema = Joi.object({
  name: Joi.string().trim().min(1).max(100).required(),
  sourceDraftKey: Joi.alternatives().try(Joi.valid('store'), namedDraftKey),
}).unknown(false);
const renameNamedDraftSchema = Joi.object({
  draftKey: namedDraftKey.required(),
  name: Joi.string().trim().min(1).max(100).required(),
  expectedRevision: Joi.number().integer().min(1).required(),
}).unknown(false);

const saveDesignDraftSchema = Joi.object({
  draftKey: namedDraftKey,
  expectedRevision: Joi.number().integer().min(1).optional(),
  settings: Joi.array().items(designDraftSettingSchema).max(1000).required(),
}).unknown(false);

const publishDesignDraftSchema = Joi.object({
  draftKey: namedDraftKey,
  conflictToken: Joi.string().hex().length(64).optional(),
  expectedRevision: Joi.number().integer().min(1).optional(),
}).unknown(false);

const restoreDesignVersionSchema = Joi.object({
  expectedRevision: Joi.number().integer().min(1).optional(),
}).unknown(false);

const restoreDesignArchiveSchema = Joi.object({ expectedRevision: Joi.number().integer().min(1).optional() }).unknown(false);

module.exports = {
  updateSettingsGroupSchema,
  updateSingleSettingSchema,
  bulkUpdateSchema,
  resetDesignSettingSchema,
  saveDesignDraftSchema,
  designDraftQuerySchema,
  createNamedDraftSchema,
  renameNamedDraftSchema,
  publishDesignDraftSchema,
  restoreDesignVersionSchema,
  restoreDesignArchiveSchema,
};
