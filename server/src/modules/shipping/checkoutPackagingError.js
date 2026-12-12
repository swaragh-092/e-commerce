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
    return new AppError(error.code, error.statusCode, message);
};
