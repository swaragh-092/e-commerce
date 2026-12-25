import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { verifyKeys } = require('../../src/modules/payment/razorpayCredentials');
const { saveGatewayCredentials } = require('../../src/modules/payment/payment.service');
afterEach(() => vi.unstubAllGlobals());

it.each(['test', 'live'])('checks %s credentials without creating an order', async mode => {
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 200, body: { cancel } }));
    const id = 'rzp_' + mode + '_abc123';
    await expect(verifyKeys(id, 'secret')).resolves.toEqual({ mode });
    expect(fetch).toHaveBeenCalledWith('https://api.razorpay.com/v1/orders?count=1', expect.objectContaining({
        redirect: 'error', headers: { Authorization: 'Basic ' + Buffer.from(id + ':secret').toString('base64') },
    }));
    expect(cancel).toHaveBeenCalledOnce();
});

it.each([[401, 'RAZORPAY_KEYS_REJECTED'], [403, 'RAZORPAY_ACCESS_DENIED'], [503, 'RAZORPAY_CHECK_UNAVAILABLE']])(
    'rejects a %s before overwriting stored credentials', async (status, code) => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status }));
        await expect(saveGatewayCredentials('razorpay', {
            'razorpay.keyId': 'rzp_test_abc123', 'razorpay.keySecret': 'invalid',
        })).rejects.toMatchObject({ code });
    },
);

it('refuses mismatched partial updates before contacting the provider', async () => {
    vi.stubGlobal('fetch', vi.fn());
    await expect(saveGatewayCredentials('razorpay', { 'razorpay.keyId': 'rzp_test_abc' }))
        .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(fetch).not.toHaveBeenCalled();
});
