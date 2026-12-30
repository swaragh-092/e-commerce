'use strict';

// Wait for all workers, including on failure, before releasing the cron guard.
const mapConcurrent = async (items, concurrency, fn) => {
    const results = new Array(items.length);
    let index = 0;
    let failure;
    const worker = async () => {
        while (!failure && index < items.length) {
            const current = index++;
            try {
                results[current] = await fn(items[current], current);
            } catch (error) {
                failure = error;
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(items.length, concurrency) }, worker));
    if (failure) throw failure;
    return results;
};

// A shared carrier request may have other waiters. Stop scheduling additional
// parcels at the deadline and leave already-started requests to their own timeout.
const withDeadline = async (ms, fn) => {
    const controller = new AbortController();
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => {
            const error = Object.assign(new Error('Carrier deadline exceeded'), { code: 'CARRIER_TIMEOUT' });
            controller.abort(error);
            reject(error);
        }, ms);
    });
    try {
        return await Promise.race([fn(controller.signal), timeout]);
    } finally {
        clearTimeout(timer);
    }
};

module.exports = { mapConcurrent, withDeadline };
