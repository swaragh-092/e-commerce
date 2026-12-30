'use strict';

const { parcelOptions, fitsCourierDimensions } = require('./shipping.packages');
const { validRate } = require('./ratePolicy');
const { mapConcurrent, withDeadline } = require('./shipping.pool');

// Transport limits are independent of the number of parcels in an order.
const concurrency = 3;
const carrierDeadlineMs = 15000;
const { setImmediate: nextTurn } = require('node:timers/promises');

function eligible({ input, response }) {
    return response?.serviceable === true && validRate(response.rate) &&
        (input.paymentMode !== 'cod' || response.codAvailable === true);
}

async function quotePackingPlans({ baseline, profiles, provider, volumetricDivisor, carrierInput, lookup }) {
    const requests = new Map();
    const units = [];
    const edges = new Map();
    // Reuse placements for repeated units without retaining a quadratic graph.
    const repeated = [];
    const add = (start, end, parcel) => {
        const input = carrierInput(parcel);
        const key = JSON.stringify(input);
        if (!requests.has(key)) requests.set(key, { input });
        const edge = { start, end, parcel, request: requests.get(key) };
        if (!edges.has(start)) edges.set(start, []);
        edges.get(start).push(edge);
        return edge;
    };
    // Seed the graph with the original placements, including rotated layouts.
    const original = baseline.map(parcel => {
        const start = units.length;
        for (const item of parcel.items) {
            for (let n = 0; n < item.quantity; n++) units.push(item);
        }
        return add(start, units.length, parcel);
    });
    const sameItem = units.length && units.every(item => item.productId === units[0].productId
        && item.variantId === units[0].variantId && item.currentPrice === units[0].currentPrice
        && item.weightGrams === units[0].weightGrams && item.lengthCm === units[0].lengthCm
        && item.breadthCm === units[0].breadthCm && item.heightCm === units[0].heightCm
        && item.packingMode === units[0].packingMode && item.mixGroup === units[0].mixGroup);
    const required = [...requests.values()];
    const alternatives = new AbortController();
    const fetchRate = async (request, signal) => {
        signal.throwIfAborted();
        request.response = await lookup(request.input, signal);
    };

    // Generate only measured, physically feasible edges in the original packing order.
    // Identical parcels share a rate lookup, including across alternative plans.
    const optional = async () => {
        const boxes = (profiles || []).filter(p => p.enabled !== false && fitsCourierDimensions(p, provider));
        if (!boxes.length) return;
        const schedulerSliceMs = 8; // Cooperative CPU scheduling only, independent of parcel count.
        let yieldAt = performance.now() + schedulerSliceMs;
        for (let start = 0; start < units.length; start++) {
            if (sameItem && start > 0) break;
            // Let other checkouts and carrier responses progress during large mixed carts.
            if (start > 0 && performance.now() >= yieldAt) {
                await nextTurn();
                yieldAt = performance.now() + schedulerSliceMs;
            }
            if (alternatives.signal.aborted) return;
            for (const box of boxes) {
                for (const { end, parcel } of parcelOptions(units, start, box, volumetricDivisor, provider)) {
                    const edge = add(start, end, parcel);
                    if (sameItem) repeated.push(edge);
                }
            }
        }
        const extra = [...requests.values()].slice(required.length);
        await mapConcurrent(extra, concurrency, async request => {
            if (alternatives.signal.aborted) return;
            try {
                await fetchRate(request, alternatives.signal);
            } catch {
                // A failed alternative cannot invalidate a complete original quote.
            }
        });
    };
    let baselineReady = false;
    try {
        await withDeadline(carrierDeadlineMs, async signal => {
            const primary = mapConcurrent(required, concurrency, request => fetchRate(request, signal));
            const otherRates = optional();
            await primary;
            baselineReady = true;
            if (required.every(eligible)) {
                // Never hold up a valid checkout waiting for a slower optional quote.
                await Promise.race([otherRates, nextTurn()]);
            } else {
                await otherRates;
            }
        });
    } catch (error) {
        if (!baselineReady || error.code !== 'CARRIER_TIMEOUT') throw error;
    } finally {
        alternatives.abort();
    }

    // Shortest path through packed quantities. Round each parcel separately
    // in paise, prefer fewer parcels on ties and keep original equal choices.
    const best = new Map([[0, { cost: 0, count: 0 }]]);
    for (let start = 0; start < units.length; start++) {
        const prefix = best.get(start);
        if (!prefix) continue;
        const originalChoices = edges.get(start) || [];
        const choices = sameItem && start > 0 ? originalChoices.concat(repeated) : originalChoices;
        for (const edge of choices) {
            const end = start + edge.end - edge.start;
            if (end > units.length) continue;
            if (!eligible(edge.request)) continue;
            const cost = prefix.cost + Math.round(Number(edge.request.response.rate) * 100);
            const count = prefix.count + 1;
            const current = best.get(end);
            if (!current || cost < current.cost || (cost === current.cost && count < current.count)) {
                best.set(end, { edge, start, cost, count });
            }
        }
    }
    const chosen = [];
    for (let cursor = units.length; cursor > 0 && best.has(cursor);) {
        const { edge, start } = best.get(cursor);
        chosen.push(edge);
        cursor = start;
    }
    return (chosen.length ? chosen.reverse() : original).map(({ parcel, request }, index) => ({
        parcel: { ...parcel, parcelId: `parcel-${index + 1}` },
        response: request.response,
    }));
}

module.exports = { quotePackingPlans };
