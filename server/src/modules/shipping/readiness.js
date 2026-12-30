'use strict';

const AppError = require('../../utils/AppError');
const { getProfileItemCapacity, validatePackageProfiles } = require('./shipping.packages');

// Variant dimensions inherit from the product only when the whole tuple is
// absent. A partial tuple or a zero/negative/NaN override fails fast instead
// of silently mixing variant and product sides.
const resolveUnitDimensions = (variant, product, { productId, variantId } = {}) => {
    const isAbsent = (v) => v == null || v === '';
    const vRaw = [variant?.lengthCm, variant?.breadthCm, variant?.heightCm];
    const presentCount = vRaw.filter((v) => !isAbsent(v)).length;
    if (presentCount === 0) {
        return {
            lengthCm: product?.lengthCm,
            breadthCm: product?.breadthCm,
            heightCm: product?.heightCm,
        };
    }
    const nums = vRaw.map(Number);
    if (presentCount !== 3 || nums.some((n) => !Number.isFinite(n) || n <= 0)) {
        throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400, 'A product variant has incomplete or invalid shipping dimensions. Complete all three dimensions or clear the override.', { productId, variantId: variantId || null });
    }
    return { lengthCm: vRaw[0], breadthCm: vRaw[1], heightCm: vRaw[2] };
};

const resolveUnitWeight = (variant, product, { productId, variantId } = {}) => {
    const isAbsent = (v) => v == null || v === '';
    if (isAbsent(variant?.weightGrams)) {
        const pWeight = Number(product?.weightGrams);
        if (!Number.isFinite(pWeight) || pWeight <= 0) {
            return 0;
        }
        return pWeight;
    }
    const vWeight = Number(variant.weightGrams);
    if (!Number.isFinite(vWeight) || vWeight <= 0) {
        throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400, 'A product variant has incomplete or invalid shipping weight. Enter a positive weight or clear the override.', { productId, variantId: variantId || null });
    }
    return vWeight;
};

// A line must fit at least one measured box. The full quote still checks the
// combined layout, destination, carrier limits and payment mode.
const inspect = (product, variant, boxes) => {
    if (product.requiresShipping === false || product.downloadEnabled) return [];
    const issues = [];
    let weight, dims;
    try {
        weight = resolveUnitWeight(variant, product);
    } catch (err) {
        if (err.code !== 'MISSING_PRODUCT_MEASUREMENTS') throw err;
    }
    if (!weight) issues.push('weightGrams');
    try {
        dims = resolveUnitDimensions(variant, product);
    } catch (err) {
        if (err.code !== 'MISSING_PRODUCT_MEASUREMENTS') throw err;
    }
    for (const key of ['lengthCm', 'breadthCm', 'heightCm']) {
        const side = Number(dims?.[key]);
        if (!Number.isFinite(side) || side <= 0.5) issues.push(key);
    }
    if (!issues.length && boxes && !boxes.some(box => box.enabled !== false &&
        getProfileItemCapacity(box, dims, weight).fits)) issues.push('noMatchingBox');
    return issues;
};

const getBoxes = async transaction => {
    const setting = await require('../index').Setting.findOne({
        where: { group: 'shipping', key: 'packageProfiles' }, transaction,
    });
    const boxes = setting?.value ?? [];
    try {
        validatePackageProfiles(boxes);
        return boxes;
    } catch (err) {
        if (err.code !== 'INVALID_SHIPPING_PACKAGES') throw err;
        return [];
    }
};

const cartBoxes = async (products, transaction) => {
    if (!products.some(p => p?.requiresShipping === true && !p.downloadEnabled)) return null;
    const { features } = await require('../settings/settings.service').getFeatures();
    return features.shipping ? getBoxes(transaction) : null;
};

const assertAvailable = async (product, variant, transaction) => {
    const boxes = await cartBoxes([product], transaction);
    if (boxes && inspect(product, variant, boxes).length) {
        throw new AppError('ITEM_UNAVAILABLE', 409, 'This item is temporarily unavailable. Please choose another item.');
    }
};

module.exports = { inspect, getBoxes, cartBoxes, assertAvailable, resolveUnitDimensions, resolveUnitWeight };
