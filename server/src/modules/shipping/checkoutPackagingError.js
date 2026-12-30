'use strict';

const { codes, message } = require('../../../../shared/checkout-packaging-error.json');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');

module.exports = (error, requestId) => {
    if (!codes.includes(error.code)) return error;

    logger.warn('Checkout package configuration blocked shipping', {
        requestId,
        code: error.code,
        reason: error.message,
        details: error.details,
    });
    // Return only line IDs already present in this checkout's cart.
    const cartItemIds = error.code === 'MISSING_PRODUCT_MEASUREMENTS'
        ? error.details?.invalidLines?.map(line => line.cartItemId).filter(Boolean)
        : null;
    return new AppError(error.code, error.statusCode, message, cartItemIds?.length ? { cartItemIds } : null);
};
