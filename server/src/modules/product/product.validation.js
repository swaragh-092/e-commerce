'use strict';
const Joi = require('joi');
const { schemaOverrideField } = require('../seo/schemaOverride.validation');
const { productTagsSchema, tagFilterSchema } = require('./tag.validation');
const { MIN_SEARCH_QUERY_LENGTH, MAX_SEARCH_QUERY_LENGTH, normalizeSearchQuery } = require('../search/search.utils');


const productListQuerySchema = Joi.object({
  tags: tagFilterSchema,
  ids: Joi.array().single().max(12).items(Joi.string().uuid()),
  discoveryRow: Joi.boolean(),
  saleLabel: Joi.string().trim().max(100),
  sale: Joi.boolean(),
  onSale: Joi.boolean(),
  productType: Joi.string().valid('simple', 'variable', 'combo'),
  featured: Joi.boolean(),
  hasVariants: Joi.boolean(),
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(1000).default(20),
  search: Joi.string().allow('').custom((value, helpers) => {
    const normalized = normalizeSearchQuery(value);
    const normalizedLength = Array.from(normalized).length;
    if (normalizedLength < MIN_SEARCH_QUERY_LENGTH) return helpers.error('search.min');
    if (normalizedLength > MAX_SEARCH_QUERY_LENGTH) return helpers.error('search.max');
    return normalized;
  }).optional().messages({
    'search.min': 'Search query must be at least 2 characters',
    'search.max': 'Search query must be at most 100 characters',
  }),
}).unknown();

const productVariantCreateSchema = Joi.object({
  sku: Joi.string().trim().max(100).empty('').allow(null),
  price: Joi.number().precision(2).min(0).required(),
  stockQty: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true),
  sortOrder: Joi.number().integer().min(0).default(0),
  weightGrams: Joi.number().min(0).allow(null),
  lengthCm: Joi.number().min(0).allow(null),
  breadthCm: Joi.number().min(0).allow(null),
  heightCm: Joi.number().min(0).allow(null),
  images: Joi.array().items(Joi.object({
    url: Joi.string().allow('', null),
    alt: Joi.string().max(255).allow('', null),
    mediaId: Joi.string().uuid().allow(null),
    sortOrder: Joi.number().integer().default(0),
    isPrimary: Joi.boolean().default(false),
  })),
  options: Joi.array().items(Joi.object({
    attributeId: Joi.string().uuid().required(),
    valueId: Joi.string().uuid().required(),
  })).min(1).required(),
});

const createProductSchema = Joi.object({
  name: Joi.string().max(255).required(),
  slug: Joi.string().max(255).allow('', null),
  isEnabled: Joi.boolean().default(true),
  description: Joi.string().allow('', null),
  shortDescription: Joi.string().max(500).allow('', null),
  metaTitle: Joi.string().max(255).allow('', null),
  metaDescription: Joi.string().max(500).allow('', null),
  metaKeywords: Joi.string().max(500).allow('', null),
  schemaOverride: schemaOverrideField('product'),
  ogImage: Joi.string().max(2048).allow('', null),
  sku: Joi.string().trim().max(100).empty('').allow(null),
  unit: Joi.string().max(50).allow('', null),
  price: Joi.number().precision(2).positive().required(),
  costPrice: Joi.number().precision(2).min(0).max(99999999.99).allow(null),
  salePrice: Joi.number().precision(2).positive().allow(null).less(Joi.ref('price')),
  saleStartAt: Joi.date().iso().allow(null),
  saleEndAt: Joi.date().iso().allow(null).when('saleStartAt', {
    is: Joi.date().required(),
    then: Joi.date().iso().allow(null).greater(Joi.ref('saleStartAt')),
    otherwise: Joi.date().iso().allow(null),
  }),
  saleLabel: Joi.string().max(100).allow('', null),
  quantity: Joi.number().integer().min(0).when('type', {
    is: 'simple',
    then: Joi.required(),
    otherwise: Joi.forbidden()
  }),
  weight: Joi.number().precision(2).min(0).allow(null), // legacy field
  requiresShipping: Joi.boolean().default(true),
  downloadEnabled: Joi.boolean(),
  packingMode: Joi.string().valid('standard', 'separate').default('standard'),
  weightGrams: Joi.number().min(0).allow(null),
  lengthCm: Joi.number().min(0).allow(null),
  breadthCm: Joi.number().min(0).allow(null),
  heightCm: Joi.number().min(0).allow(null),
  taxConfig: Joi.object({
    isCustom: Joi.boolean().required(),
    inclusive: Joi.boolean(),
    sgst: Joi.number().min(0).max(1),
    cgst: Joi.number().min(0).max(1),
    igst: Joi.number().min(0).max(1),
  }).allow(null),
  type: Joi.string().valid('simple', 'variable', 'combo').required(),
  storefrontLayout: Joi.string().valid('media-left-details-right', 'gallery-top-details-below', 'sticky-purchase-panel', 'luxury-editorial', 'editorial').allow(null),
  status: Joi.string().valid('draft', 'published'),
  isFeatured: Joi.boolean(),
  categoryIds: Joi.array().items(Joi.string().uuid()),
  brandId: Joi.string().uuid().allow(null),
  tags: productTagsSchema,
  variants: Joi.array().items(productVariantCreateSchema).when('type', {
    is: 'variable',
    then: Joi.optional(),
    otherwise: Joi.forbidden()
  }),
  images: Joi.array().items(
    Joi.object({
      url: Joi.string().allow('', null),
      alt: Joi.string().max(255).allow('', null),
      mediaId: Joi.string().uuid().allow(null),
      sortOrder: Joi.number().integer().default(0),
      isPrimary: Joi.boolean().default(false),
    })
  ),
});

const catalogCreateProductSchema = createProductSchema.fork(
  ['price'], () => Joi.number().precision(2).min(0).optional().allow(null).default(null)
).keys({
  variants: Joi.array().items(productVariantCreateSchema.keys({ price: Joi.number().precision(2).min(0).default(0) })).when('type', {
    is: 'variable', then: Joi.optional(), otherwise: Joi.forbidden(),
  }),
});

const updateProductSchema = Joi.object({
  name: Joi.string().max(255),
  slug: Joi.string().max(255).allow('', null),
  isEnabled: Joi.boolean(),
  description: Joi.string().allow('', null),
  shortDescription: Joi.string().max(500).allow('', null),
  metaTitle: Joi.string().max(255).allow('', null),
  metaDescription: Joi.string().max(500).allow('', null),
  metaKeywords: Joi.string().max(500).allow('', null),
  schemaOverride: schemaOverrideField('product'),
  ogImage: Joi.string().max(2048).allow('', null),
  sku: Joi.string().trim().max(100).empty('').allow(null),
  unit: Joi.string().max(50).allow('', null),
  price: Joi.number().precision(2).positive(),
  costPrice: Joi.number().precision(2).min(0).max(99999999.99).allow(null),
  salePrice: Joi.number().precision(2).positive().allow(null).when('price', {
    is: Joi.exist(),
    then: Joi.number().precision(2).positive().allow(null).less(Joi.ref('price')),
    otherwise: Joi.number().precision(2).positive().allow(null),
  }),
  saleStartAt: Joi.date().iso().allow(null),
  saleEndAt: Joi.date().iso().allow(null).when('saleStartAt', {
    is: Joi.date().required(),
    then: Joi.date().iso().allow(null).greater(Joi.ref('saleStartAt')),
    otherwise: Joi.date().iso().allow(null),
  }),
  saleLabel: Joi.string().max(100).allow('', null),
  quantity: Joi.number().integer().min(0),
  weight: Joi.number().precision(2).min(0).allow(null),
  requiresShipping: Joi.boolean(),
  downloadEnabled: Joi.boolean(),
  packingMode: Joi.string().valid('standard', 'separate'),
  weightGrams: Joi.number().min(0).allow(null),
  lengthCm: Joi.number().min(0).allow(null),
  breadthCm: Joi.number().min(0).allow(null),
  heightCm: Joi.number().min(0).allow(null),
  taxConfig: Joi.object({
    isCustom: Joi.boolean().required(),
    inclusive: Joi.boolean(),
    sgst: Joi.number().min(0).max(1),
    cgst: Joi.number().min(0).max(1),
    igst: Joi.number().min(0).max(1),
  }).allow(null),
  type: Joi.string().valid('simple', 'variable', 'combo'),
  confirmInventoryReset: Joi.boolean(),
  storefrontLayout: Joi.string().valid('media-left-details-right', 'gallery-top-details-below', 'sticky-purchase-panel', 'luxury-editorial', 'editorial').allow(null),
  status: Joi.string().valid('draft', 'published', 'archived'),
  isFeatured: Joi.boolean(),
  categoryIds: Joi.array().items(Joi.string().uuid()),
  brandId: Joi.string().uuid().allow(null),
  tags: productTagsSchema,
  variants: Joi.array().items(
    Joi.object({
      sku: Joi.string().trim().max(100).empty('').allow(null),
      price: Joi.number().precision(2).min(0).required(),
      stockQty: Joi.number().integer().min(0).default(0),
      isActive: Joi.boolean().default(true),
      sortOrder: Joi.number().integer().min(0).default(0),
      weightGrams: Joi.number().min(0).allow(null),
      lengthCm: Joi.number().min(0).allow(null),
      breadthCm: Joi.number().min(0).allow(null),
      heightCm: Joi.number().min(0).allow(null),
      images: Joi.array().items(
        Joi.object({
          url: Joi.string().allow('', null),
          alt: Joi.string().max(255).allow('', null),
          mediaId: Joi.string().uuid().allow(null),
          sortOrder: Joi.number().integer().default(0),
          isPrimary: Joi.boolean().default(false),
        })
      ),
      options: Joi.array().items(
        Joi.object({
          attributeId: Joi.string().uuid().required(),
          valueId: Joi.string().uuid().required(),
        })
      ).min(1).required(),
    })
  ),
  images: Joi.array().items(
    Joi.object({
      url: Joi.string().allow('', null),
      alt: Joi.string().max(255).allow('', null),
      mediaId: Joi.string().uuid().allow(null),
      sortOrder: Joi.number().integer().default(0),
      isPrimary: Joi.boolean().default(false),
    })
  ),
}).min(1);

const bulkSaleSchema = Joi.object({
  action: Joi.string().valid('apply', 'clear').required(),
  productIds: Joi.array().items(Joi.string().uuid()).min(1).required(),
  saleType: Joi.when('action', {
    is: 'apply',
    then: Joi.string().valid('fixed', 'percentage').required(),
    otherwise: Joi.forbidden(),
  }),
  value: Joi.when('action', {
    is: 'apply',
    then: Joi.number().positive().required(),
    otherwise: Joi.forbidden(),
  }),
  saleStartAt: Joi.when('action', {
    is: 'apply',
    then: Joi.date().iso().allow(null),
    otherwise: Joi.forbidden(),
  }),
  saleEndAt: Joi.when('action', {
    is: 'apply',
    then: Joi.date().iso().allow(null).when('saleStartAt', {
      is: Joi.date().required(),
      then: Joi.date().iso().allow(null).greater(Joi.ref('saleStartAt')),
      otherwise: Joi.date().iso().allow(null),
    }),
    otherwise: Joi.forbidden(),
  }),
  saleLabel: Joi.when('action', {
    is: 'apply',
    then: Joi.string().max(100).allow('', null),
    otherwise: Joi.forbidden(),
  }),
});

const bulkDeleteSchema = Joi.object({
  productIds: Joi.array().items(Joi.string().uuid()).min(1).required(),
});

const bulkUpdateSchema = Joi.object({
  productIds: Joi.array().items(Joi.string().uuid()).min(1).required(),
  data: Joi.object({
    status: Joi.string().valid('draft', 'published', 'archived'),
    isEnabled: Joi.boolean(),
    saleLabel: Joi.string().max(100).allow('', null),
  }).min(1).required(),
});

// Only the server-resolved feature map may relax MRP requirements.
const getProductWriteSchema = (schema, features = {}) => {
  // Price presentation can be hidden while ecommerce still requires a valid
  // selling price. Only the resolved pricing capability relaxes this field.
  if (features.pricing !== false) return schema;
  return schema.fork('price', () => (
    schema === createProductSchema
      ? Joi.number().precision(2).min(0).optional().allow(null).default(null)
      : Joi.number().precision(2).min(0).allow(null)
  ));
};

module.exports = {
  getProductWriteSchema,
  productListQuerySchema,
  createProductSchema,
  catalogCreateProductSchema,
  updateProductSchema,
  bulkSaleSchema,
  bulkDeleteSchema,
  bulkUpdateSchema,
};

