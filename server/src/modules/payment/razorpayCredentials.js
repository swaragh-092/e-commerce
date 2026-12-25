'use strict';

const AppError = require('../../utils/AppError');

const keyMode = id => /^rzp_(test|live)_[a-zA-Z0-9]+$/.exec(id || '')?.[1];

// Check Orders access without creating a payment or exposing order data to the admin UI.
async function verifyKeys(id, secret) {
    const mode = keyMode(id);
    if (!mode || !secret || typeof secret !== 'string') {
        throw new AppError('RAZORPAY_KEYS_MISSING', 422, 'Enter a Razorpay Key ID and its matching Key Secret.');
    }
    let response;
    try {
        response = await fetch('https://api.razorpay.com/v1/orders?count=1', {
            headers: { Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64') },
            redirect: 'error', signal: AbortSignal.timeout(8000),
        });
        await response.body?.cancel();
    } catch {
        throw new AppError('RAZORPAY_CHECK_UNAVAILABLE', 503, 'Could not reach Razorpay.');
    }
    if (response.status === 401) {
        throw new AppError('RAZORPAY_KEYS_REJECTED', 422,
            'Razorpay rejected the credentials. Enter the Key ID and Key Secret from the same key pair and mode.');
    }
    if (response.status === 403) {
        throw new AppError('RAZORPAY_ACCESS_DENIED', 422,
            'Razorpay denied Orders access. Check account restrictions and the server IP allowlist.');
    }
    if (response.status !== 200) throw new AppError('RAZORPAY_CHECK_UNAVAILABLE', 503, 'Razorpay verification unavailable.');
    return { mode };
}

module.exports = { keyMode, verifyKeys };
