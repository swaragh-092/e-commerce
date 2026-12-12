import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { cancelOrderSchema, updateOrderStatusSchema } = require('../../src/modules/order/order.validation');

describe('Admin order cancellation validation', () => {
    it('requires a trimmed reason for cancellation and caps it at 500 characters', () => {
        for (const cancellationReason of [undefined, '   ', 'x'.repeat(501)]) {
            expect(updateOrderStatusSchema.validate({ status: 'cancelled', cancellationReason }).error).toBeDefined();
        }
        expect(updateOrderStatusSchema.validate({ status: 'cancelled', cancellationReason: '  Item unavailable.  ' }).value)
            .toEqual({ status: 'cancelled', cancellationReason: 'Item unavailable.' });
        expect(updateOrderStatusSchema.validate({ status: 'processing' }).error).toBeUndefined();
    });
});

describe('Customer order cancellation validation', () => {
    it('requires a supported cancellation reason', () => {
        expect(cancelOrderSchema.validate({}).error).toBeDefined();
        expect(cancelOrderSchema.validate({ reason: 'not_a_reason' }).error).toBeDefined();
        expect(cancelOrderSchema.validate({ reason: 'changed_mind' }).error).toBeUndefined();
    });

    it('requires a short explanation for Other and limits optional details', () => {
        expect(cancelOrderSchema.validate({ reason: 'other' }).error).toBeDefined();
        expect(cancelOrderSchema.validate({ reason: 'other', reasonDetails: '  no  ' }).error).toBeDefined();
        expect(cancelOrderSchema.validate({ reason: 'other', reasonDetails: '  My reason  ' }).value.reasonDetails).toBe('My reason');
        expect(cancelOrderSchema.validate({ reason: 'changed_mind', reasonDetails: 'x'.repeat(501) }).error).toBeDefined();
    });
});
