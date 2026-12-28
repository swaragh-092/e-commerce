'use strict';

const AppError = require('../../utils/AppError');
const { validatePackageProfiles } = require('./shipping.packages');
const { validateDefaultPackage } = require('./shipping.package');

const parseLanes = (value = '') => {
    const lanes = new Map();
    for (const line of String(value).split(/\r?\n/)) {
        if (!line.trim()) continue;
        const match = /^(\d{6})\s+(\d{6})\s+(same_city|same_state|remote|national)$/.exec(line.trim());
        if (!match || lanes.has(match[1] + match[2])) {
            throw new AppError('INVALID_SHIPPING_CONFIGURATION', 400, 'Enter each pickup and delivery pincode pair once, followed by same_city, same_state, remote or national.');
        }
        lanes.set(match[1] + match[2], match[3]);
    }
    return lanes;
};

const validateShippingSetting = (key, value) => {
    const invalid = (message) => { throw new AppError('INVALID_SHIPPING_CONFIGURATION', 400, message); };
    if (key === 'laneOverrides') parseLanes(value);
    if (key === 'pricingMode' && !['standard', 'rules', 'carrier'].includes(value)) invalid('Choose standard pricing, advanced shipping rules, or carrier-calculated delivery.');
    if (key === 'method' && !['flat_rate', 'free', 'free_above_threshold'].includes(value)) invalid('Choose a valid standard delivery pricing method.');
    if (['flatRate', 'freeThreshold'].includes(key) && (
        !['number', 'string'].includes(typeof value) || String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0
    )) invalid('Delivery fees and thresholds must be non-negative numbers.');
    if (['serviceablePincodes', 'blockedPincodes'].includes(key)) {
        if (!Array.isArray(value) && typeof value !== 'string') invalid('Delivery coverage must be a list of pincodes.');
        const entries = Array.isArray(value) ? value : value.trim() === '' ? [] : value.split(',');
        if (entries.some((entry) => !/^\d{6}$/.test(String(entry).trim()))) invalid('Enter 6-digit Indian delivery pincodes separated by commas.');
    }
    if (key === 'defaultPackage') validateDefaultPackage(value);
    if (key === 'defaultPackageId') {
        if (value !== null && typeof value !== 'string') invalid('Default package ID must be a string or null.');
    }
    if (key === 'packageProfiles') validatePackageProfiles(value);
    if (key === 'defaultPackageId' && value != null && value !== '' && (typeof value !== 'string' || value.trim() === '' || value.length > 100)) invalid('Default package must reference a saved package id.');
};

module.exports = { validateShippingSetting, parseLanes };
