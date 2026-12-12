'use strict';

const Joi = require('joi');

const sharedProductAttributeFields = {
    isVariantAttr: Joi.boolean().default(false),
    sortOrder: Joi.number().integer().min(0),
};

const addProductAttributeSchema = Joi.alternatives().try(
    Joi.object({
        attributeId: Joi.string().uuid().required()
            .messages({ 'any.required': 'attributeId is required for global attributes' }),
        valueId: Joi.string().uuid().required()
            .messages({ 'any.required': 'valueId is required for global attributes' }),
        customName: Joi.forbidden(),
        customValue: Joi.forbidden(),
        ...sharedProductAttributeFields,
    }),
    Joi.object({
        attributeId: Joi.forbidden(),
        valueId: Joi.forbidden(),
        customName: Joi.string().max(100).required()
            .messages({ 'any.required': 'customName is required for custom attributes' }),
        customValue: Joi.string().max(255).required()
            .messages({ 'any.required': 'customValue is required for custom attributes' }),
        ...sharedProductAttributeFields,
    })
).messages({
    'alternatives.match': 'Provide either attributeId + valueId or customName + customValue',
});

const updateProductAttributeSchema = Joi.object({
    valueId: Joi.string().uuid(),
    customValue: Joi.string().max(255),
    isVariantAttr: Joi.boolean(),
    sortOrder: Joi.number().integer().min(0),
}).min(1).oxor('valueId', 'customValue').messages({
    'object.min': 'At least one field is required to update',
    'object.oxor': 'Cannot provide both valueId and customValue in the same update',
});

const assignProductAttributeSchema = Joi.object({
    attributeId: Joi.string().uuid(),
    attribute: Joi.object({
        name: Joi.string().trim().max(100).required(),
        unitCategory: Joi.string().trim().max(50).allow('', null),
        valueType: Joi.string().valid('auto', 'color', 'text', 'number').default('auto'),
    }),
    values: Joi.array().min(1).max(100).items(Joi.alternatives().try(
        Joi.object({ valueId: Joi.string().uuid().required() }),
        Joi.object({
            value: Joi.string().trim().max(100).required(),
            unitLabel: Joi.string().trim().max(20).allow('', null),
            displayLabel: Joi.string().trim().max(100).allow('', null),
            swatchColor: Joi.string().trim().max(32).allow('', null),
        })
    )).required(),
    isVariantAttr: Joi.boolean().default(false),
}).xor('attributeId', 'attribute');

const generateVariantsSchema = Joi.object({
    planToken: Joi.string().hex().length(64),
    confirmRemovals: Joi.boolean().default(false),
    defaultPrice: Joi.number().precision(2).min(0).max(99999999.99),
    defaultStockQty: Joi.number().integer().min(0).max(2147483647).default(0),
    newVariants: Joi.array().max(500).items(Joi.object({
        valueIds: Joi.array().items(Joi.string().uuid().required()).min(1).unique().required(),
        price: Joi.number().precision(2).min(0).max(99999999.99).strict().required(),
        stockQty: Joi.number().integer().min(0).max(2147483647).strict().required(),
    })),
}).with('newVariants', 'planToken');

const variantImageSchema = Joi.object({
    url: Joi.string().allow('', null),
    alt: Joi.string().max(255).allow('', null),
    mediaId: Joi.string().uuid().allow(null),
    sortOrder: Joi.number().integer().min(0).default(0),
    isPrimary: Joi.boolean().default(false),
});

const addVariantSchema = Joi.object({
    sku: Joi.string().max(100).allow('', null).optional(),
    price: Joi.number().precision(2).min(0).required()
        .messages({ 'any.required': 'price is required' }),
    stockQty: Joi.number().integer().min(0).default(0),
    isActive: Joi.boolean().default(true),
    sortOrder: Joi.number().integer().min(0).default(0),
    mediaId: Joi.string().uuid().allow(null).optional(),
    images: Joi.array().items(variantImageSchema).default([]),
    weightGrams: Joi.number().min(0).allow(null).optional(),
    lengthCm: Joi.number().min(0).allow(null).optional(),
    breadthCm: Joi.number().min(0).allow(null).optional(),
    heightCm: Joi.number().min(0).allow(null).optional(),
    options: Joi.array().items(
        Joi.object({
            attributeId: Joi.string().uuid().required(),
            valueId: Joi.string().uuid().required(),
        })
    ).min(1).required()
        .messages({ 'any.required': 'options are required - each variant needs at least one attribute+value' }),
});

const catalogAddVariantSchema = addVariantSchema.keys({
    price: Joi.number().precision(2).min(0).default(0),
});

const updateVariantSchema = Joi.object({
    variantDiscountPercent: Joi.number().integer().min(1).max(99).allow(null),
    costPrice: Joi.number().precision(2).min(0).max(99999999.99).allow(null),
    sku: Joi.string().max(100).allow('', null),
    price: Joi.number().precision(2).min(0),
    stockQty: Joi.number().integer().min(0),
    isActive: Joi.boolean(),
    sortOrder: Joi.number().integer().min(0),
    mediaId: Joi.string().uuid().allow(null),
    weightGrams: Joi.number().min(0).allow(null),
    lengthCm: Joi.number().min(0).allow(null),
    breadthCm: Joi.number().min(0).allow(null),
    heightCm: Joi.number().min(0).allow(null),
    images: Joi.array().items(variantImageSchema),
}).min(1).messages({ 'object.min': 'At least one field is required to update' });

module.exports = {
    updateProductAttributeGroupSchema: Joi.object({ isVariantAttr: Joi.boolean().required() }),
    reorderProductAttributesSchema: Joi.object({ rowIds: Joi.array().items(Joi.string().uuid()).unique().max(5000).required() }),
    assignProductAttributeSchema,
    addProductAttributeSchema,
    updateProductAttributeSchema,
    generateVariantsSchema,
    addVariantSchema,
    catalogAddVariantSchema,
    updateVariantSchema,
};
