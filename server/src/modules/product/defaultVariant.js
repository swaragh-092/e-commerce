'use strict';

const { orderedRows } = require('../attribute/productAttributeOrder');

const getDefaultVariant = (variants) => {
    const active = orderedRows(variants.filter((variant) => variant.isActive !== false));
    return active.find((variant) => Number(variant.stockQty || 0) > Number(variant.reservedQty || 0)) || active[0] || null;
};

module.exports = { getDefaultVariant };
