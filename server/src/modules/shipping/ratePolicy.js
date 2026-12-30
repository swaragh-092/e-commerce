'use strict';

const validRate = value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== ''))
    && Number.isFinite(Number(value)) && Number(value) >= 0;

const rateSummary = (quotes, fallback) => {
    const missing = quotes.filter(q => !validRate(q.rate));
    const canReplace = missing.length > 0 && typeof fallback === 'number' && validRate(fallback)
        && quotes.every(q => q.serviceable === true)
        && missing.every(q => q.rate == null || q.rate === '');
    const cents = quotes.reduce((total, q) => total + Math.round(
        (validRate(q.rate) ? Number(q.rate) : canReplace ? fallback : 0) * 100), 0);
    return {
        carrierCost: missing.length ? null : cents / 100,
        fee: !missing.length || canReplace ? cents / 100 : null,
        usedFallback: canReplace,
    };
};

// Only retry a read. Never retry booking or cancellation here.
const checkServiceability = async (adapter, input, signal) => {
    try {
        return await adapter.getServiceability(input);
    } catch (error) {
        if (!['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED'].includes(error.code)) throw error;
        signal.throwIfAborted();
        return adapter.getServiceability(input);
    }
};

module.exports = { validRate, rateSummary, checkServiceability };
