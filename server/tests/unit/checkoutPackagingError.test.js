import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const mapError = require('../../src/modules/shipping/checkoutPackagingError');
const AppError = require('../../src/utils/AppError');
const logger = require('../../src/utils/logger');
const { codes, message } = require('../../../shared/checkout-packaging-error.json');

afterEach(() => vi.restoreAllMocks());

it.each(codes)('keeps %s diagnostics in server logs and returns customer wording', (code) => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const error = new AppError(code, 400, 'Internal package diagnostic', { productId: 'test-id' });

    expect(mapError(error, 'req-1')).toMatchObject({ code, statusCode: 400, message, details: null });
    expect(warn).toHaveBeenCalledWith(expect.any(String), {
        requestId: 'req-1', code, reason: error.message, details: error.details,
    });
});

it('preserves unrelated errors', () => {
    const error = new AppError('NOT_FOUND', 404, 'Shipping address not found');
    expect(mapError(error)).toBe(error);
});
