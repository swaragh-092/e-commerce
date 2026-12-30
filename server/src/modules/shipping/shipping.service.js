'use strict';

const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { Op } = require('sequelize');
const {
    sequelize,
    Cart,
    CartItem,
    Product,
    ProductVariant,
    Address,
    Setting,
    ShippingProvider,
    ShippingQuote,
    ShippingRule,
    ShippingZone,
    ShippingRuleHistory,
    Category,
    Brand,
} = require('../index');
const AuditService = require('../audit/audit.service');
const AppError = require('../../utils/AppError');
const logger = require('../../utils/logger');
const { getVariantUnitPrice } = require('../product/product.pricing');
const { resolveProvider } = require('./providers');
const { validateDefaultPackage } = require('./shipping.package');
const { parseLanes } = require('./shipping.settings');
const { planParcels, fitsCourierDimensions, getItemDimensions } = require('./shipping.packages');

const QUOTE_TTL_MINUTES = Number(process.env.SHIPPING_QUOTE_TTL_MINUTES || 10);
const EMPTY_HASH = hashObject(null);
// Single planner revision for staged rollout (`shipping.packingVersion`).
// Historical quotes keep whatever version is stored in their snapshot.
const PACKING_VERSION = 'placement_v5';

function stableStringify(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

function hashObject(value) {
    return crypto.createHash('sha256').update(stableStringify(value)).digest('hex');
}

const normalizeCouponCodes = ({ couponCode, couponCodes = [] } = {}) => (
    [...new Set([
        ...(Array.isArray(couponCodes) ? couponCodes : []),
        couponCode,
    ].filter(Boolean).map((code) => String(code).trim().toUpperCase()))]
);

const normalizeMoney = (value) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return 0;
    return Number(parsed.toFixed(2));
};

const normalizeList = (value) => {
    if (Array.isArray(value)) return value.map((item) => String(item).trim()).filter(Boolean);
    if (typeof value === 'string') {
        return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return [];
};

const applyStorewidePincodeCoverage = (decision, pincode, { allowedPincodes = [], blockedPincodes = [] } = {}) => {
    const normalizedPincode = String(pincode || '').trim();
    const allowed = normalizeList(allowedPincodes);
    const blocked = normalizeList(blockedPincodes);
    let message = null;
    if (!/^\d{6}$/.test(normalizedPincode)) {
        message = 'Enter a valid 6-digit delivery pincode.';
    } else if (blocked.includes(normalizedPincode)) {
        message = 'Delivery is unavailable to this pincode.';
    } else if (allowed.length > 0 && !allowed.includes(normalizedPincode)) {
        message = 'Delivery is not enabled for this pincode.';
    }
    if (!message) return decision;
    return { ...decision, serviceable: false, shippingCost: 0, taxAmount: 0, taxBreakdown: null, codAvailable: false, message };
};

const resolveWorkflow = ({ parcelCount = 1, provider = null, manualSelected = false } = {}) => {
    if (parcelCount <= 1) {
        return { status: 'eligible', workflow: 'ordinary_shipment' };
    }
    if (manualSelected || provider?.code === 'manual') {
        return { status: 'eligible', workflow: 'manual_split' };
    }
    // Multi-parcel order with API courier: eligible via multi-package carrier delivery
    return {
        status: 'eligible',
        workflow: 'multi_parcel_carrier',
        message: `This order will be fulfilled in ${parcelCount} packages.`,
    };
};

const normalizeTaxRate = (value) => {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    if (Math.abs(number) <= 1) return number;
    return number / 100;
};

const calculateShippingTax = (shippingCost, { originState = '', destinationState = '', taxSettings = {} } = {}) => {
    const cost = normalizeMoney(shippingCost);
    if (cost <= 0) return { taxIncluded: false, taxAmount: 0, taxBreakdown: null };

    // Strict opt-in parity with tax.service.js:42-45
    const enableCGST = taxSettings['tax.enableCGST'] === true || taxSettings['tax.enableCGST'] === 'true';
    const enableSGST = taxSettings['tax.enableSGST'] === true || taxSettings['tax.enableSGST'] === 'true';
    const enableIGST = taxSettings['tax.enableIGST'] === true || taxSettings['tax.enableIGST'] === 'true';
    const useGST = enableCGST || enableSGST || enableIGST;

    if (!useGST) {
        const flatTaxRate = normalizeTaxRate(taxSettings['tax.rate'] || 0);
        const inclusive = taxSettings['tax.inclusive'] === true || taxSettings['tax.inclusive'] === 'true';
        if (flatTaxRate <= 0) {
            return { taxIncluded: false, taxAmount: 0, taxBreakdown: null };
        }
        const taxAmount = inclusive
            ? normalizeMoney(cost - (cost / (1 + flatTaxRate)))
            : normalizeMoney(cost * flatTaxRate);
        return {
            taxIncluded: inclusive,
            taxAmount,
            taxRate: Math.round(flatTaxRate * 10000) / 100,
            taxBreakdown: {
                taxableAmount: inclusive ? normalizeMoney(cost - taxAmount) : cost,
                rate: Math.round(flatTaxRate * 10000) / 100,
                taxAmount,
                cgst: 0,
                sgst: 0,
                igst: 0,
                inclusive,
            },
        };
    }

    const normOrigin = (originState || taxSettings['tax.originState'] || taxSettings['shipping.warehouseState'] || taxSettings['general.state'] || '').trim().toLowerCase();
    const normDest = (destinationState || '').trim().toLowerCase();
    const isIntraState = Boolean(normOrigin && normDest ? normOrigin === normDest : (!normOrigin && !normDest));

    // Per tax.service.js:48: inclusive only applies if not using GST components (Global logic)
    // For GST components, rates default to merchant configured rates or SAC 9965 (9/9/18) when enabled
    const cgstRate = enableCGST ? (taxSettings['tax.cgstRate'] !== undefined ? normalizeTaxRate(taxSettings['tax.cgstRate']) : 0.09) : 0;
    const sgstRate = enableSGST ? (taxSettings['tax.sgstRate'] !== undefined ? normalizeTaxRate(taxSettings['tax.sgstRate']) : 0.09) : 0;
    const igstRate = enableIGST ? (taxSettings['tax.igstRate'] !== undefined ? normalizeTaxRate(taxSettings['tax.igstRate']) : 0.18) : 0;

    let cgst = 0;
    let sgst = 0;
    let igst = 0;

    if (isIntraState) {
        cgst = normalizeMoney(cost * cgstRate);
        sgst = normalizeMoney(cost * sgstRate);
    } else {
        igst = normalizeMoney(cost * igstRate);
    }

    const roundedCgst = normalizeMoney(cgst);
    const roundedSgst = normalizeMoney(sgst);
    const roundedIgst = normalizeMoney(igst);
    const taxAmount = normalizeMoney(roundedCgst + roundedSgst + roundedIgst);
    const applicableRate = isIntraState ? (cgstRate + sgstRate) : igstRate;

    return {
        taxIncluded: false,
        taxAmount,
        taxRate: Math.round(applicableRate * 10000) / 100,
        taxBreakdown: {
            taxableAmount: cost,
            rate: Math.round(applicableRate * 10000) / 100,
            taxAmount,
            cgst: roundedCgst,
            sgst: roundedSgst,
            igst: roundedIgst,
            inclusive: false,
            hsnCode: '9965',
        },
    };
};

const lower = (value) => String(value || '').trim().toLowerCase();

const { validRate, rateSummary, checkServiceability } = require('./ratePolicy');
const { mapConcurrent, withDeadline } = require('./shipping.pool');

const { resolveUnitDimensions, resolveUnitWeight } = require('./readiness');

// ─── Volumetric weight helpers ────────────────────────────────────────────────

/**
 * Compute package dimensions using a vertical-stacking model:
 *   - Box footprint = max(L) × max(B)   (items share the same tray)
 *   - Box height    = sum(H × qty)      (items stacked on top of each other)
 * This is more realistic than L*B*H*qty per item.
 *
 * FIX 1: replaced naïve sum(L*B*H*qty) with max/max/sum stacking.
 */
const computePackageDimensions = (checkoutItems, packagingWeightGrams = 0, { strict = (process.env.NODE_ENV === 'production'), defaultPackage = null } = {}) => {
    const savedPackage = validateDefaultPackage(defaultPackage);
    if (savedPackage) {
        let contentsWeight = 0;
        let units = 0;
        for (const item of checkoutItems) {
            const product = item.product;
            const variant = item.variant;
            if (product?.requiresShipping === false) continue;
            const weight = resolveUnitWeight(variant, product, { productId: product?.id, variantId: variant?.id || null });
            const quantity = Number(item.quantity);
            if (!Number.isFinite(weight) || weight <= 0) {
                throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400, 'Shipping is temporarily unavailable for this item. Please contact support.', { productId: product?.id, reason: 'missing_weight' });
            }
            if (!Number.isSafeInteger(quantity) || quantity < 1) {
                throw new AppError('VALIDATION_ERROR', 400, 'Shipping quantity must be a positive whole number.');
            }
            const itemSides = (() => {
                const resolved = resolveUnitDimensions(variant, product, { productId: product?.id, variantId: variant?.id || null });
                return [resolved.lengthCm, resolved.breadthCm, resolved.heightCm];
            })().map(Number);
            if (itemSides.every((side) => Number.isFinite(side) && side > 0.5)) {
                const packageSides = [savedPackage.lengthCm, savedPackage.breadthCm, savedPackage.heightCm].map(Number).sort((a, b) => a - b);
                itemSides.sort((a, b) => a - b);
                if (itemSides.some((side, index) => side > packageSides[index])) {
                    throw new AppError('SHIPPING_PACKAGE_CAPACITY_EXCEEDED', 400, 'This item requires different packaging. Please contact support.');
                }
            }
            contentsWeight += weight * quantity;
            units += quantity;
        }
        if (!units) {
            const res = { maxL: 0, maxB: 0, totalH: 0, totalWeightGrams: 0, volumeCm3: 0 };
            Object.defineProperty(res, 'isAllDigital', { value: true, enumerable: false, writable: true });
            return res;
        }
        if (units > Number(savedPackage.maxItems) || contentsWeight > Number(savedPackage.maxContentsWeightGrams)) {
            throw new AppError('SHIPPING_PACKAGE_CAPACITY_EXCEEDED', 400, 'This order exceeds our available packaging capacity. Please reduce the quantity or contact support.');
        }
        const maxL = Number(savedPackage.lengthCm);
        const maxB = Number(savedPackage.breadthCm);
        const totalH = Number(savedPackage.heightCm);
        const res = { maxL, maxB, totalH, totalWeightGrams: contentsWeight + Number(savedPackage.emptyWeightGrams), volumeCm3: maxL * maxB * totalH };
        Object.defineProperty(res, 'isAllDigital', { value: false, enumerable: false, writable: true });
        return res;
    }
    let maxL = 0;
    let maxB = 0;
    let maxH = 0;
    let totalItemVolume = 0;
    let totalWeightGrams = 0;
    let shippableItemsCount = 0;
    let totalShippableUnits = 0;
    let hasMissingMeasurements = false;
    const missingProducts = [];

    for (const item of checkoutItems) {
        const p = item.product;
        // Skip digital or non-shippable items
        if (!p || p.requiresShipping === false) continue;
        shippableItemsCount++;
        
        const qty = Number(item.quantity || 1);
        totalShippableUnits += qty;
        const v = item.variant;
        const weight = resolveUnitWeight(v, p, { productId: p?.id, variantId: v?.id || null });
        const resolvedFallbackDims = resolveUnitDimensions(v, p, { productId: p?.id, variantId: v?.id || null });
        const rawL = Number(resolvedFallbackDims.lengthCm);
        const rawB = Number(resolvedFallbackDims.breadthCm);
        const rawH = Number(resolvedFallbackDims.heightCm);

        const isMissing = !Number.isFinite(weight) || weight <= 0 || !Number.isFinite(rawL) || rawL <= 0.5 || !Number.isFinite(rawB) || rawB <= 0.5 || !Number.isFinite(rawH) || rawH <= 0.5;
        if (isMissing) {
            hasMissingMeasurements = true;
            missingProducts.push(p.name || p.id || 'Product');
            if (strict) {
                throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400, 'Shipping is temporarily unavailable for this item. Please contact support.', { productId: p.id, reason: 'missing_weight_or_dimensions' });
            }
        }

        // Orient dimensions: length >= breadth >= height (BoxPacker bounding-box sort)
        const dims = [Number(rawL || 10), Number(rawB || 10), Number(rawH || 10)].sort((x, y) => y - x);
        const [l, b, h] = dims;

        maxL = Math.max(maxL, l);
        maxB = Math.max(maxB, b);
        maxH = Math.max(maxH, h);
        totalItemVolume += (l * b * h) * qty;
        totalWeightGrams += (weight || 500) * qty;
    }

    if (shippableItemsCount === 0) {
        const result = {
            maxL: 0,
            maxB: 0,
            totalH: 0,
            totalWeightGrams: 0,
            volumeCm3: 0,
        };
        Object.defineProperties(result, {
            hasMissingMeasurements: { value: false, enumerable: false, writable: true },
            missingProducts: { value: [], enumerable: false, writable: true },
            isAllDigital: { value: true, enumerable: false, writable: true },
        });
        return result;
    }

    // Only add packaging tare weight if physical items are present
    totalWeightGrams += Number(packagingWeightGrams || 0);

    // BoxPacker volume-based height packing:
    // If only 1 unit is being shipped, height is maxH.
    // Otherwise, height is bounded by the total volume over the maximum base footprint,
    // ensuring loose items do not naively form an unrealistic single-file vertical tower.
    const footprintArea = Math.max(1, maxL * maxB);
    const volumeBasedH = Math.ceil(totalItemVolume / footprintArea);
    const totalH = totalShippableUnits <= 1 ? maxH : Math.max(maxH, volumeBasedH);

    const result = {
        maxL,
        maxB,
        totalH,
        totalWeightGrams,
        volumeCm3: maxL * maxB * totalH,
    };
    Object.defineProperties(result, {
        hasMissingMeasurements: { value: hasMissingMeasurements, enumerable: false, writable: true },
        missingProducts: { value: missingProducts, enumerable: false, writable: true },
        isAllDigital: { value: false, enumerable: false, writable: true },
    });
    return result;
};

/**
 * Compute chargeable weight.
 *
 * FIX 2: rounds UP to the next 500-gram carrier slab — never undercharge.
 * FIX 4: divisor comes from rateConfig.volumetricDivisor, not a hardcoded 5000.
 */
const computeChargeableWeight = (dims, divisor = 5000) => {
    if (!dims || (dims.totalWeightGrams <= 0 && dims.volumeCm3 <= 0)) {
        return 0;
    }
    const SLAB_GRAMS = 500;
    const volumetricGrams = (dims.volumeCm3 / divisor) * 1000;
    const raw = Math.max(dims.totalWeightGrams, volumetricGrams);
    // Round up to next 500-g slab (carrier billing unit)
    return Math.ceil(raw / SLAB_GRAMS) * SLAB_GRAMS;
};

/**
 * Detect a shipping zone tier from pincode proximity.
 *
 * FIX 5: kept as prefix matching for MVP — accurate for most metro codes.
 * Production upgrade: replace with India Post pincode ↔ state mapping table.
 *
 * @param {string} warehousePincode - configured in settings.warehousePincode
 * @param {string} deliveryPincode
 * @param {string} lanes - merchant-defined exact lane overrides
 * @returns {'same_city'|'same_state'|'remote'|'national'}
 */
const detectDeliveryZone = (warehousePincode, deliveryPincode, lanes) => {
    const w = String(warehousePincode || '').trim();
    const d = String(deliveryPincode  || '').trim();
    if (!w || !d) return 'national';

    const override = parseLanes(lanes).get(w + d);
    if (override) return override;
    if (w === d) return 'same_city';

    // Remote zones: NE India (78-79, 83) + J&K (19)
    const defaultRemote = ['78', '79', '83', '19'];
    const remoteSet = defaultRemote;
    if (remoteSet.some((prefix) => d.startsWith(prefix))) return 'remote';

    // Same city: first 4 digits match (sub-district level)
    if (w.length >= 4 && d.length >= 4 && w.substring(0, 4) === d.substring(0, 4)) return 'same_city';
    // Same state: first 2 digits match
    if (w.length >= 2 && d.length >= 2 && w.substring(0, 2) === d.substring(0, 2)) return 'same_state';
    return 'national';
};

/**
 * Split a single heavy package into multiple carrier-sized packages.
 *
 * FIX 9: multi-package splitting stub.
 * When a shipment exceeds maxWeightKg, it becomes multiple packages.
 * Carriers bill per package, so we multiply the charge.
 *
 * @returns {{ packageCount: number, chargeableWeightPerPackage: number }}
 */
const splitIntoPackages = (totalWeightGrams, maxWeightGrams) => {
    if (!maxWeightGrams || maxWeightGrams <= 0) {
        return { packageCount: 1, chargeableWeightPerPackage: totalWeightGrams };
    }
    const packageCount = Math.ceil(totalWeightGrams / maxWeightGrams);
    const chargeableWeightPerPackage = Math.ceil(totalWeightGrams / packageCount);
    return { packageCount, chargeableWeightPerPackage };
};

const pincodeMatches = (patterns, pincode) => {
    const normalized = String(pincode || '').trim();
    const items = normalizeList(patterns);
    if (items.length === 0) return true;
    return items.some((item) => {
        if (item.includes('-')) {
            const [start, end] = item.split('-').map((part) => part.trim());
            // Numeric comparison if all parts are numeric
            if (/^\d+$/.test(normalized) && /^\d+$/.test(start) && /^\d+$/.test(end)) {
                const n = parseInt(normalized, 10);
                const s = parseInt(start, 10);
                const e = parseInt(end, 10);
                return n >= s && n <= e;
            }
            return normalized >= start && normalized <= end;
        }
        return item === normalized;
    });
};

const getSettingMap = async (groups = ['shipping', 'general']) => {
    const rows = await Setting.findAll({ where: { group: { [Op.in]: groups } } });
    return rows.reduce((acc, setting) => {
        acc[`${setting.group}.${setting.key}`] = setting.value;
        return acc;
    }, {});
};

/**
 * Resolve single dispatch warehouse origin across pricing, serviceability, and fulfillment.
 * Ensures checkout and fulfillment never check or dispatch from different warehouses (Edge Case 2).
 */
const resolveDispatchOrigin = async (provider, settingsMap = null) => {
    const settings = settingsMap || await getSettingMap(['shipping']);
    // If the provider has a configured pickup pincode (matching its carrier pickup location),
    // it takes precedence for that carrier; otherwise fallback to general shipping.warehousePincode.
    const originPincode = String(provider?.settings?.pickupPincode || settings['shipping.warehousePincode'] || '').trim();
    const pickupLocationName = String(provider?.settings?.pickupLocationName || 'Primary').trim();
    return {
        pincode: originPincode,
        pickupLocationName,
    };
};

const getManualProvider = async ({ transaction } = {}) => {
    const [provider] = await ShippingProvider.findOrCreate({
        where: { code: 'manual' },
        defaults: {
            name: 'Manual Shipping',
            type: 'manual',
            enabled: true,
            isDefault: false,
            mode: 'manual',
        },
        transaction,
    });
    return provider;
};

const getDefaultProvider = async ({ transaction } = {}) => {
    let provider = await ShippingProvider.findOne({
        where: { isDefault: true, enabled: true },
        transaction,
    });
    if (!provider) {
        provider = await ShippingProvider.findOne({
            where: { enabled: true },
            order: [['isDefault', 'DESC'], ['createdAt', 'ASC']],
            transaction,
        });
    }
    if (!provider) {
        provider = await getManualProvider({ transaction });
    }
    return provider;
};

const buildAddressSnapshot = (address) => ({
    id: address.id,
    fullName: address.fullName,
    phone: address.phone || '',
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2 || '',
    city: address.city,
    state: address.state || '',
    postalCode: String(address.postalCode || '').trim(),
    country: address.country,
});

const buildCartSnapshot = (items) => items.map((item) => ({
    productId: item.productId,
    variantId: item.variantId || null,
    quantity: Number(item.quantity),
    unitPrice: normalizeMoney(item.currentPrice),
    weightGrams: Number(item.weightGrams ?? item.product?.weightGrams ?? 0),
    lengthCm: Number(item.lengthCm ?? item.product?.lengthCm ?? 0),
    breadthCm: Number(item.breadthCm ?? item.product?.breadthCm ?? 0),
    heightCm: Number(item.heightCm ?? item.product?.heightCm ?? 0),
    packingMode: item.packingMode ?? item.product?.packingMode ?? 'standard',
    requiresShipping: item.requiresShipping ?? item.product?.requiresShipping ?? true,
})).sort((a, b) => `${a.productId}:${a.variantId || ''}`.localeCompare(`${b.productId}:${b.variantId || ''}`));

const buildCheckoutContext = async (userId, payload, previewPin, settings) => {
    let checkoutItems = [];

    if (payload.buyNowItem?.productId) {
        const product = await Product.findByPk(payload.buyNowItem.productId, {
            include: [
                { model: Category, as: 'categories' },
                { model: Brand, as: 'brand' },
            ],
        });
        if (!product || (previewPin && product.status !== 'published')) throw new AppError('NOT_FOUND', 404, 'Buy Now product not found');

        if (previewPin && product.type === 'variable' && !payload.buyNowItem.variantId) {
            throw new AppError('VALIDATION_ERROR', 400, 'Select a product variant to check delivery.');
        }
        let variant = null;
        if (payload.buyNowItem.variantId) {
            variant = await ProductVariant.findOne({
                where: { id: payload.buyNowItem.variantId, productId: payload.buyNowItem.productId },
            });
            if (!variant) throw new AppError('NOT_FOUND', 404, 'Selected product variant not found');
        }

        checkoutItems = [{
            productId: product.id,
            variantId: variant?.id || null,
            quantity: Number(payload.buyNowItem.quantity ?? 1),
            product,
            variant,
        }];
    } else {
        const cartWhere = { status: 'active' };
        if (userId) {
            cartWhere.userId = userId;
        } else {
            const guestSessionId = payload.sessionId || payload.checkoutSessionId;
            if (!guestSessionId) {
                throw new AppError('VALIDATION_ERROR', 400, 'Session ID is required for guest checkout');
            }
            cartWhere.sessionId = guestSessionId;
            cartWhere.userId = null;
        }

        const cart = await Cart.findOne({
            where: cartWhere,
            include: [{
                model: CartItem,
                as: 'items',
                include: [
                    {
                        model: Product,
                        as: 'product',
                        include: [
                            { model: Category, as: 'categories' },
                            { model: Brand, as: 'brand' },
                        ],
                    },
                    { model: ProductVariant, as: 'variant' },
                ],
            }],
        });

        if (!cart || !cart.items || cart.items.length === 0) {
            throw new AppError('VALIDATION_ERROR', 400, 'Cart is empty');
        }
        checkoutItems = cart.items;
    }

    const hasPhysicalItems = checkoutItems.some(item => item.product?.requiresShipping !== false);

    let subtotal = 0;
    const invalidLines = [];
    const items = checkoutItems.map((item) => {
        if (!item.product) {
            throw new AppError('VALIDATION_ERROR', 400, 'One or more products are no longer available.');
        }
        const unitPrice = getVariantUnitPrice(item.product, item.variant || null);
        const quantity = Number(item.quantity);
        subtotal += unitPrice * quantity;
        const ids = { productId: item.productId, variantId: item.variantId || item.variant?.id || null };
        let unitDims = {};
        let weightGrams = 0;
        if (item.product.requiresShipping !== false) {
            const fields = [];
            try {
                unitDims = resolveUnitDimensions(item.variant, item.product, ids);
                weightGrams = resolveUnitWeight(item.variant, item.product, ids);
                if (!weightGrams) fields.push('weightGrams');
                if (!getItemDimensions(unitDims).hasValidDims) fields.push('dimensions');
            } catch (error) {
                if (error.code !== 'MISSING_PRODUCT_MEASUREMENTS') throw error;
                fields.push(error.message);
            }
            if (!Number.isSafeInteger(quantity) || quantity < 1) fields.push('quantity');
            if (fields.length) invalidLines.push({ ...ids, cartItemId: item.id, fields });
        }
        return {
            productId: item.productId,
            variantId: item.variantId || item.variant?.id || null,
            name: item.product.name,
            quantity,
            currentPrice: unitPrice,
            weightGrams: Number(weightGrams || 0),
            lengthCm: Number(unitDims.lengthCm ?? 0),
            breadthCm: Number(unitDims.breadthCm ?? 0),
            heightCm: Number(unitDims.heightCm ?? 0),
            packingMode: item.product.packingMode || 'standard',
            mixGroup: item.variant?.mixGroup || item.product?.mixGroup || null,
            requiresShipping: item.product.requiresShipping !== false,
        };
    });

    let address = null;
    let addressSnapshot = { id: null, fullName: '', postalCode: '', country: 'India', state: '' };
    if (previewPin) {
        addressSnapshot = { postalCode: previewPin, country: 'India' };
    } else if (payload.shippingAddressId) {
        const addressWhere = { id: payload.shippingAddressId };
        if (userId) {
            addressWhere.userId = userId;
        } else {
            addressWhere.userId = null;
            const guestSessionId = payload.sessionId || payload.checkoutSessionId;
            if (guestSessionId) {
                addressWhere.sessionId = guestSessionId;
            }
        }
        address = await Address.findOne({ where: addressWhere });
        if (!address && hasPhysicalItems) throw new AppError('NOT_FOUND', 404, 'Shipping address not found');
        if (address) addressSnapshot = buildAddressSnapshot(address);
    } else if (hasPhysicalItems) {
        throw new AppError('NOT_FOUND', 404, 'Shipping address not found');
    }

    if (invalidLines.length) {
        throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400,
            'Invalid physical checkout lines', { invalidLines });
    }

    const cartSnapshot = buildCartSnapshot(items);
    const couponCodes = normalizeCouponCodes(payload);

    // Compute package dimensions from products, including packaging tare weight (Edge Case 5)
    const shippingSettings = settings || await getSettingMap(['shipping']);
    const packagingTare = Number(shippingSettings['shipping.packagingWeightGrams'] ?? 50);
    const packageProfiles = Array.isArray(shippingSettings['shipping.packageProfiles'])
        ? shippingSettings['shipping.packageProfiles']
        : [];
    const defaultPackageId = shippingSettings['shipping.defaultPackageId'] || null;

    // One box catalog only: physical orders must be planned from measured
    // presets. Falling back to the dimension estimator when no presets exist
    // would let customers check out with freight no warehouse box can honor.
    if (hasPhysicalItems && packageProfiles.length === 0) {
        throw new AppError('SHIPPING_PACKAGE_CATALOG_MISSING', 400, 'Delivery is temporarily unavailable: no measured package types are configured. Add a preset in Shipping → Packaging.');
    }

    const parcelPlan = packageProfiles.length
        ? planParcels(items, packageProfiles, {
            volumetricDivisor: Number(shippingSettings['shipping.volumetricDivisor'] || 5000),
            defaultPackageId,
        })
        : null;
    const dims = parcelPlan?.length
        ? {
            maxL: Math.max(...parcelPlan.map((parcel) => parcel.lengthCm)),
            maxB: Math.max(...parcelPlan.map((parcel) => parcel.breadthCm)),
            totalH: Math.max(...parcelPlan.map((parcel) => parcel.heightCm)),
            totalWeightGrams: parcelPlan.reduce((sum, parcel) => sum + parcel.actualWeightGrams, 0),
            volumeCm3: parcelPlan.reduce((sum, parcel) => sum + parcel.lengthCm * parcel.breadthCm * parcel.heightCm, 0)
        }
        : computePackageDimensions(checkoutItems, packagingTare);

    return {
        items,
        subtotal: normalizeMoney(subtotal),
        address,
        addressSnapshot,
        cartSnapshot,
        couponCodes,
        isAllDigital: !hasPhysicalItems,
        // Volumetric shipping context
        packageDims: dims,
        defaultPackageId,
        parcelPlan,
        sessionId: payload.sessionId || payload.checkoutSessionId || null,
        cartHash: hashObject(cartSnapshot),
        addressHash: hashObject(addressSnapshot),
        couponHash: couponCodes.length ? hashObject(couponCodes) : EMPTY_HASH,
    };
};

const calculateManualDecision = async ({ subtotal, chargeableWeightGrams = 0, parcelWeightsGrams = [], addressSnapshot, paymentMethod, fallbackProvider }, snapshot) => {
    const settings = snapshot || await getSettingMap(['shipping', 'general']);
    const shippingMethod = settings['shipping.method'] || 'flat_rate';
    const flatRate = Number(settings['shipping.flatRate'] ?? 0);
    const freeThreshold = Number(settings['shipping.freeThreshold'] ?? 0);
    const currency = String(settings['general.currency'] || 'INR').toUpperCase();

    let shippingCost = 0;
    if (shippingMethod === 'flat_rate') {
        shippingCost = flatRate;
    } else if (shippingMethod === 'free_above_threshold') {
        shippingCost = subtotal >= freeThreshold ? 0 : flatRate;
    }

    const postalCode = String(addressSnapshot.postalCode || '').trim();
    const country = lower(addressSnapshot.country || 'india');
    const isIndia = country === 'india' || country === 'in';
    const isStandardPincode = /^\d{6}$/.test(postalCode);

    const defaultProvider = fallbackProvider || await getDefaultProvider();
    const maxWeightKg = Number(defaultProvider?.maxWeightKg) || 20;
    const maxWeightGrams = maxWeightKg * 1000;
    const weightsToCheck = parcelWeightsGrams.length ? parcelWeightsGrams : [chargeableWeightGrams];
    const isOverweight = weightsToCheck.some((weight) => Number(weight) > maxWeightGrams);

    // Intended delivery area guard (Edge Case 7): standard rule intended for domestic delivery
    const serviceable = Boolean(postalCode)
        && isIndia
        && isStandardPincode
        && !isOverweight;

    let unavailableMessage = 'Delivery is not available for this pincode';
    if (!postalCode) {
        unavailableMessage = 'Delivery pincode is required';
    } else if (!isIndia) {
        unavailableMessage = 'Delivery is currently only available within India';
    } else if (!isStandardPincode) {
        unavailableMessage = 'Invalid 6-digit delivery pincode';
    } else if (isOverweight) {
        const heaviestParcelGrams = Math.max(...weightsToCheck.map(Number));
        unavailableMessage = `A package weighs ${(heaviestParcelGrams / 1000).toFixed(1)}kg and exceeds this courier's ${maxWeightKg}kg per-package limit. Review the package fit or choose another delivery option.`;
    }

    return {
        serviceable,
        shippingCost: normalizeMoney(shippingCost),
        pricingSource: 'standard',
        pricingReason: shippingMethod === 'free' ? 'Free delivery' : shippingMethod === 'free_above_threshold' && subtotal >= freeThreshold ? 'Free delivery threshold reached' : 'Fixed delivery fee',
        currency,
        taxIncluded: false,
        taxAmount: 0,
        taxBreakdown: null,
        codAvailable: serviceable && (defaultProvider.supportsCod !== false),
        estimatedMinDays: null,
        estimatedMaxDays: null,
        message: serviceable ? 'Delivery available' : unavailableMessage,
        providerId: defaultProvider.id,
        providerCode: defaultProvider.code,
        providerName: defaultProvider.name,
        paymentMethod,
    };
};

const zoneMatches = (zone, addressSnapshot) => {
    if (!zone || zone.enabled === false) return false;
    const pincode = String(addressSnapshot.postalCode || '').trim();
    if (normalizeList(zone.blockedPincodes).includes(pincode)) return false;
    if (zone.country && lower(zone.country) !== lower(addressSnapshot.country)) return false;
    if (zone.state && lower(zone.state) !== lower(addressSnapshot.state)) return false;
    if (zone.city && lower(zone.city) !== lower(addressSnapshot.city)) return false;
    return pincodeMatches(zone.pincodes, pincode);
};

const conditionsMatch = (conditions = {}, { subtotal, chargeableWeightGrams = 0, addressSnapshot, paymentMethod }, conditionType = 'all') => {
    const pincode = String(addressSnapshot.postalCode || '').trim();
    if (conditions.blockedPincodes && normalizeList(conditions.blockedPincodes).includes(pincode)) {
        return false;
    }

    const checks = [];
    if (conditions.country) {
        checks.push(lower(conditions.country) === lower(addressSnapshot.country));
    }
    if (conditions.state) {
        checks.push(lower(conditions.state) === lower(addressSnapshot.state));
    }
    if (conditions.city) {
        checks.push(lower(conditions.city) === lower(addressSnapshot.city));
    }
    if (conditions.pincodes && conditions.pincodes.length > 0) {
        checks.push(pincodeMatches(conditions.pincodes, pincode));
    }
    if (conditions.subtotalGte != null) {
        checks.push(subtotal >= Number(conditions.subtotalGte));
    }
    if (conditions.subtotalLte != null) {
        checks.push(subtotal <= Number(conditions.subtotalLte));
    }
    if (conditions.paymentMethods && conditions.paymentMethods.length > 0) {
        checks.push(normalizeList(conditions.paymentMethods).includes(paymentMethod));
    }
    if (conditions.weightGte != null) {
        checks.push(chargeableWeightGrams >= Number(conditions.weightGte));
    }
    if (conditions.weightLte != null) {
        checks.push(chargeableWeightGrams <= Number(conditions.weightLte));
    }

    if (checks.length === 0) return true;
    if (conditionType === 'any') {
        return checks.some(Boolean);
    }
    return checks.every(Boolean);
};

/**
 * Calculate the shipping rate from a matched rule.
 *
 * FIX 2: uses pre-rounded chargeableWeightGrams (caller handles rounding)
 * FIX 3: COD fee from rateConfig (percent or flat), with configurable minimum
 * FIX 4: volumetricDivisor from config
 * FIX 6: fuel surcharge on freight only — NOT applied on COD fee
 * FIX 7: minimum charge enforcement
 *
 * @returns {{ freight: number, codFee: number, total: number }}
 */
const calculateRuleRate = (rule, { subtotal, chargeableWeightGrams = 0, paymentMethod = 'razorpay', zone = 'national' }) => {
    const config = rule.rateConfig || {};
    const calculateCodFee = () => {
        if (paymentMethod !== 'cod' || rule.rateType === 'free') return 0;
        if (config.codFeeType === 'percent' && config.codFeeValue) {
            const pctFee = subtotal * (Number(config.codFeeValue) / 100);
            return normalizeMoney(Math.max(Number(config.codFeeMin || 0), pctFee));
        }
        if (config.codFeeValue) return normalizeMoney(Number(config.codFeeValue));
        return rule.codFee ? normalizeMoney(Number(rule.codFee)) : 0;
    };
    const result = (freight) => {
        const normalizedFreight = normalizeMoney(freight);
        const codFee = calculateCodFee();
        return { freight: normalizedFreight, codFee, total: normalizeMoney(normalizedFreight + codFee) };
    };

    // ── Free shortcuts ────────────────────────────────────────────────────
    if (rule.rateType === 'free') return result(0);

    if (config.freeAboveSubtotal != null && subtotal >= Number(config.freeAboveSubtotal)) {
        return result(0);
    }

    if (rule.rateType === 'free_above_threshold') {
        const thresholdFree = subtotal >= Number(config.threshold || 0);
        const freight = thresholdFree ? 0 : Number(config.amount || config.flatRate || 0);
        return result(freight);
    }

    // ── Percent of order ──────────────────────────────────────────────────
    if (rule.rateType === 'percent_of_order') {
        const freight = normalizeMoney(subtotal * (Number(config.percent || 0) / 100));
        return result(freight);
    }

    // ── Flat rate ─────────────────────────────────────────────────────────
    let freight = Number(config.baseCharge || config.flatRate || config.amount || 0);

    // ── Per-kg slab (most common for Indian carriers) ─────────────────────
    if (rule.rateType === 'per_kg_slab' || rule.rateType === 'volumetric') {
        const firstSlabGrams      = Number(config.firstSlabGrams      || 500);
        const additionalSlabGrams = Number(config.additionalSlabGrams || 500);
        const additionalSlabRate  = Number(config.additionalSlabRate  || 0);

        if (chargeableWeightGrams > firstSlabGrams) {
            const extraGrams = chargeableWeightGrams - firstSlabGrams;
            const extraSlabs = Math.ceil(extraGrams / additionalSlabGrams);
            freight += extraSlabs * additionalSlabRate;
        }

        // Zone multiplier on base freight
        const multipliers = config.zoneMultipliers || {};
        const multiplier = Number(multipliers[zone] || multipliers['national'] || 1);
        freight = freight * multiplier;
    }

    // FIX 6: Fuel surcharge on FREIGHT only (not COD fee)
    if (config.fuelSurchargePercent) {
        freight = freight + (freight * Number(config.fuelSurchargePercent) / 100);
    }

    // FIX 7: Minimum charge enforcement
    if (config.minCharge != null) {
        freight = Math.max(freight, Number(config.minCharge));
    }

    freight = normalizeMoney(freight);

    return result(freight);
};

const providerSupportsDecision = (provider, { paymentMethod }) => {
    if (!provider || provider.enabled === false) return false;
    if (paymentMethod === 'cod' && provider.supportsCod === false) return false;
    return true;
};

const calculateRuleDecision = async ({ subtotal, chargeableWeightGrams = 0, packageCount = 1, parcelWeightsGrams = [], zone = 'national', addressSnapshot, paymentMethod, fallbackProvider, parcels, replan }, snapshot) => {
    const country = lower(addressSnapshot?.country || 'india');
    const isIndia = country === 'india' || country === 'in';
    // Intended delivery area guard (Edge Case 7): store rules are intended for domestic delivery; avoid accidentally allowing delivery outside India
    if (!isIndia) {
        return null;
    }

    const settings = snapshot || await getSettingMap(['general']);
    const currency = String(settings['general.currency'] || 'INR').toUpperCase();
    const rules = await ShippingRule.findAll({
        where: { enabled: true },
        include: [
            { model: ShippingZone, as: 'zone', required: false },
            { model: ShippingProvider, as: 'provider', required: false },
        ],
        order: [
            ['strictOverride', 'DESC'],
            ['priority', 'DESC'],
            ['createdAt', 'DESC'],
        ],
    });

    const defaultProvider = fallbackProvider || await getDefaultProvider();

    let selected;
    const plans = new Map();
    for (const rule of rules) {
        const provider = rule.provider || defaultProvider;
        if (!providerSupportsDecision(provider, { paymentMethod }) ||
            (paymentMethod === 'cod' && rule.codAllowed === false) ||
            (rule.zone && !zoneMatches(rule.zone, addressSnapshot))) continue;

        const limit = (Number(provider.maxWeightKg) || 20) * 1000;
        let plan = parcels;
        let weights = parcelWeightsGrams.length ? parcelWeightsGrams : [chargeableWeightGrams];
        if (plan?.some(parcel => parcel.chargeableWeightGrams > limit ||
            !fitsCourierDimensions(parcel, provider)) && replan) {
            if (!plans.has(provider)) plans.set(provider, replan(provider));
            plan = plans.get(provider);
            if (!plan) continue;
            weights = plan.map(parcel => parcel.chargeableWeightGrams);
        }
        if (weights.some(weight => weight > limit) ||
            plan?.some(parcel => !fitsCourierDimensions(parcel, provider))) continue;

        const weight = weights.reduce((sum, value) => sum + Number(value || 0), 0);
        if (!conditionsMatch(rule.conditions || {}, { subtotal, chargeableWeightGrams: weight, addressSnapshot, paymentMethod },
            rule.conditionType || 'all')) continue;
        selected = { rule, provider, plan, weight, weights };
        break;
    }
    if (!selected) return null;

    const { rule: matchedRule, provider, plan, weight: orderChargeableWeightGrams, weights: parcelWeights } = selected;
    if (snapshot && provider.settings?.pickupPincode) {
        zone = detectDeliveryZone(provider.settings.pickupPincode, addressSnapshot.postalCode, settings['shipping.laneOverrides']);
    }

    let totalFreight;
    let rateBreakdown;
    let codFee;

    if (!['per_kg_slab', 'volumetric'].includes(matchedRule.rateType)) {
        const singleBreakdown = calculateRuleRate(matchedRule, {
            subtotal,
            chargeableWeightGrams: orderChargeableWeightGrams,
            paymentMethod,
            zone,
        });
        totalFreight = normalizeMoney(singleBreakdown.freight);
        codFee = Number(singleBreakdown.codFee || 0);
        rateBreakdown = {
            ...singleBreakdown,
            freight: totalFreight,
            codFee,
            total: normalizeMoney(totalFreight + codFee),
        };
    } else {
        const parcelRateBreakdowns = parcelWeights.map((parcelWeight) => calculateRuleRate(matchedRule, {
            subtotal,
            chargeableWeightGrams: parcelWeight,
            paymentMethod,
            zone,
        }));
        totalFreight = normalizeMoney(parcelRateBreakdowns.reduce((sum, breakdown) => sum + Number(breakdown.freight || 0), 0));
        codFee = Number(parcelRateBreakdowns[0]?.codFee || 0); // COD is an order-level fee, charged once.
        rateBreakdown = {
            ...parcelRateBreakdowns[0],
            freight: totalFreight,
            codFee,
            total: normalizeMoney(totalFreight + codFee),
        };
    }

    const codAvailable = matchedRule.codAllowed !== false && provider.supportsCod !== false;
    const shippingCost = normalizeMoney(totalFreight + codFee);

    return {
        serviceable: true,
        shippingCost,
        currency,
        taxIncluded: false,
        taxAmount: 0,
        taxBreakdown: null,
        codAvailable,
        estimatedMinDays: matchedRule.estimatedMinDays,
        estimatedMaxDays: matchedRule.estimatedMaxDays,
        message: 'Delivery available',
        providerCode: provider.code,
        providerName: provider.name,
        providerId: provider.id,
        ruleId: matchedRule.id,
        ruleName: matchedRule.name,
        pricingSource: 'rules',
        pricingReason: `Shipping rule: ${matchedRule.name}`,
        // Expose breakdown for quote snapshot
        rateBreakdown: { ...rateBreakdown, packageCount: plan?.length ?? packageCount, chargeableWeightGrams: orderChargeableWeightGrams, zone },
        ...(plan !== parcels && { selectedParcelPlan: plan }),
        paymentMethod,
    };
};

// One policy selection shared by checkout and the admin quote preview.
// Unconfigured stores retain their previous rules-first behavior until reviewed.
const calculateDeliveryDecision = async (params, settings) => {
    const mode = settings['shipping.pricingMode'] || 'legacy';
    if (!['standard', 'rules', 'carrier', 'legacy'].includes(mode)) {
        throw new AppError('INVALID_SHIPPING_CONFIGURATION', 503, 'Delivery configuration needs attention. Please contact support.');
    }
    if (params.isAllDigital || (params.chargeableWeightGrams === 0 && params.packageDims?.isAllDigital)) {
        return {
            serviceable: true,
            shippingCost: 0,
            currency: String(settings['general.currency'] || 'INR').toUpperCase(),
            taxIncluded: false,
            taxAmount: 0,
            taxBreakdown: null,
            codAvailable: false,
            estimatedMinDays: 0,
            estimatedMaxDays: 0,
            message: 'Digital delivery',
            pricingSource: 'digital',
            pricingReason: 'Digital products do not require shipping',
            pricingMode: mode,
        };
    }
    if (mode === 'carrier') {
        const provider = params.fallbackProvider || await getDefaultProvider();
        let decision = {
            serviceable: provider?.code === 'shiprocket' && provider.enabled,
            shippingCost: 0,
            currency: 'INR',
            taxIncluded: false,
            taxAmount: 0,
            taxBreakdown: null,
            codAvailable: Boolean(provider?.supportsCod),
            message: provider?.code === 'shiprocket' && provider.enabled ? 'Checking carrier rates' : 'Enable Shiprocket as the default delivery provider to use carrier-calculated fees.',
            providerId: provider?.id,
            providerCode: provider?.code,
            providerName: provider?.name,
            pricingSource: 'carrier',
            pricingReason: 'Carrier-calculated parcel total',
        };
        decision = applyStorewidePincodeCoverage(decision, params.addressSnapshot.postalCode, {
            allowedPincodes: settings['shipping.serviceablePincodes'],
            blockedPincodes: settings['shipping.blockedPincodes'],
        });
        if (!['india', 'in'].includes(lower(params.addressSnapshot.country))) {
            decision = { ...decision, serviceable: false, shippingCost: 0, codAvailable: false, message: 'Delivery is currently only available within India.' };
        }
        return { ...decision, pricingMode: mode };
    }
    let decision = mode === 'standard' ? null : await calculateRuleDecision(params, settings);
    if (!decision) {
        decision = await calculateManualDecision(params, settings);
        if (mode === 'rules') {
            decision = { ...decision, serviceable: false, shippingCost: 0, codAvailable: false, pricingSource: 'rules', pricingReason: 'No matching shipping rule', message: 'Delivery is not available for this order.' };
        }
    }
    decision = applyStorewidePincodeCoverage(decision, params.addressSnapshot.postalCode, {
        allowedPincodes: settings['shipping.serviceablePincodes'],
        blockedPincodes: settings['shipping.blockedPincodes'],
    });
    if (!['india', 'in'].includes(lower(params.addressSnapshot.country))) {
        decision = { ...decision, serviceable: false, shippingCost: 0, codAvailable: false, message: 'Delivery is currently only available within India.' };
    }
    return { ...decision, pricingMode: mode };
};

const serializeQuote = (quote) => {
    const decision = quote.decisionSnapshot || {};
    return {
        serviceable: quote.serviceable,
        shippingCost: normalizeMoney(quote.shippingCost),
        currency: quote.currency,
        taxIncluded: quote.taxIncluded,
        taxAmount: normalizeMoney(quote.taxAmount),
        taxRate: quote.taxBreakdown?.rate ?? decision.taxRate ?? null,
        taxBreakdown: quote.taxBreakdown,
        codAvailable: quote.codAvailable,
        estimatedMinDays: quote.estimatedMinDays,
        estimatedMaxDays: quote.estimatedMaxDays,
        estimatedDeliveryDays: quote.estimatedMinDays && quote.estimatedMaxDays
            ? `${quote.estimatedMinDays}-${quote.estimatedMaxDays}`
            : null,
        providerCode: decision.providerCode || 'manual',
        providerName: decision.providerName || 'Manual Shipping',
        message: quote.serviceable ? 'Delivery available' : decision.customerIssue === 'package'
            ? 'We can’t ship these items together. Review your cart or contact support.'
            : decision.customerIssue === 'temporary' ? 'Delivery checking is temporarily unavailable. Please retry shortly.'
                : 'Delivery is unavailable for this address. Please try a different address.',
        customerIssue: decision.customerIssue || null,
        quoteId: quote.id,
        checkoutSessionId: quote.checkoutSessionId,
        expiresAt: quote.expiresAt,
        defaultPackage: quote.inputSnapshot?.defaultPackage || null,
        parcelPlan: quote.inputSnapshot?.parcelPlan || [],
        pricingSource: decision.pricingSource || null,
        pricingReason: decision.pricingReason || null,
        pricingBasis: decision.pricingBasis || null,
        pricingMode: decision.pricingMode || 'legacy',
        ruleName: decision.ruleName || null,
    };
};

const quotePolicyHash = settings => hashObject({
    packingVersion: PACKING_VERSION,
    production: process.env.NODE_ENV === 'production',
    values: Object.fromEntries(Object.entries(settings).filter(([key]) =>
        (key.startsWith('shipping.') && key !== 'shipping.itemProfiles') || ['general.currency', 'general.state', 'tax.rate', 'tax.inclusive',
            'tax.originState', 'tax.enableCGST', 'tax.enableSGST', 'tax.enableIGST', 'tax.cgstRate',
            'tax.sgstRate', 'tax.igstRate'].includes(key))),
});

const replanForProvider = (items, settings, provider) => {
    try {
        return planParcels(items, settings['shipping.packageProfiles'], {
            provider,
            volumetricDivisor: Number(settings['shipping.volumetricDivisor'] || 5000),
            defaultPackageId: settings['shipping.defaultPackageId'],
        });
    } catch (error) {
        if (!['SHIPPING_PACKAGE_CATALOG_MISSING', 'SHIPPING_PACKAGE_CAPACITY_EXCEEDED'].includes(error.code)) throw error;
        return null;
    }
};

const planForDefaultProvider = (parcels, items, settings, provider) => {
    if (!['standard', 'carrier'].includes(settings['shipping.pricingMode'])) return parcels;
    const weightLimit = (Number(provider.maxWeightKg) || 20) * 1000;
    if (parcels?.some(parcel => parcel.chargeableWeightGrams > weightLimit ||
        !fitsCourierDimensions(parcel, provider))) {
        return replanForProvider(items, settings, provider) || parcels;
    }
    return parcels;
};

const createQuote = async (userId, payload, previewPin) => {
    const quoteStarted = Date.now();
    const checkoutSessionId = payload.checkoutSessionId || uuidv4();
    const paymentMethod = payload.paymentMethod || 'razorpay';

    // ── Single warehouse origin for pricing and serviceability (Edge Case 2) ──
    const settings = await getSettingMap(['shipping', 'general', 'tax', ...(previewPin ? ['payments'] : [])]);
    const context = await buildCheckoutContext(userId, payload, previewPin, settings);
    const contextMs = Date.now() - quoteStarted;
    const policyHash = quotePolicyHash(settings);
    if (previewPin) {
        const enabled = settings['payments.codEnabled'];
        if (context.isAllDigital || enabled === false || enabled === 'false') return { status: 'disabled' };
        if (paymentMethod !== 'cod') {
            const configured = settings[`payments.${paymentMethod}Enabled`];
            if (configured === false || configured === 'false' || (configured === undefined && paymentMethod !== 'razorpay')) {
                return { status: 'disabled' };
            }
        }
        const [rules, zones] = await Promise.all([ShippingRule.findAll(), ShippingZone.findAll()]);
        if (zones.some(zone => zone.state) || rules.some(rule => rule.conditions?.state || rule.conditions?.city)) {
            return { status: 'unknown' };
        }
    }
    const fallbackProvider = await getDefaultProvider();
    const initialOrigin = await resolveDispatchOrigin(fallbackProvider, settings);
    const deliveryPincode  = String(context.addressSnapshot.postalCode || '').trim();

    const volumetricDivisor = Number(settings['shipping.volumetricDivisor'] || 5000);
    context.parcelPlan = planForDefaultProvider(context.parcelPlan, context.items, settings, fallbackProvider);
    const parcelWeightsGrams = context.parcelPlan?.length
        ? context.parcelPlan.map((parcel) => parcel.chargeableWeightGrams)
        : [];
    const chargeableWeightGrams = parcelWeightsGrams.length
        ? parcelWeightsGrams.reduce((sum, weight) => sum + Number(weight || 0), 0)
        : computeChargeableWeight(context.packageDims, volumetricDivisor);
    let quoteParcels = context.isAllDigital ? [] : context.parcelPlan?.length ? context.parcelPlan : [{
        packageId: 'single-order-package',
        packageName: 'Order package',
        lengthCm: context.packageDims.maxL,
        breadthCm: context.packageDims.maxB,
        heightCm: context.packageDims.totalH,
        actualWeightGrams: context.packageDims.totalWeightGrams,
        chargeableWeightGrams: computeChargeableWeight(context.packageDims, volumetricDivisor),
        items: context.cartSnapshot.filter((item) => item.requiresShipping),
    }];
    const zone = detectDeliveryZone(initialOrigin.pincode, deliveryPincode, settings['shipping.laneOverrides']);

    const guestSessionId = payload.sessionId || payload.checkoutSessionId || context.sessionId;
    const idempotencyKey = hashObject({
        owner: userId ? { userId } : { guestSessionId },
        checkoutSessionId,
        cartHash: context.cartHash,
        addressHash: context.addressHash,
        paymentMethod,
        couponHash: context.couponHash,
        pricingHash: policyHash,
        coverageHash: hashObject({
            allowedPincodes: normalizeList(settings['shipping.serviceablePincodes']),
            blockedPincodes: normalizeList(settings['shipping.blockedPincodes']),
        }),
        packageHash: hashObject({ dimensions: context.packageDims, defaultPackageId: context.defaultPackageId || null }),
        parcelPlanHash: hashObject(quoteParcels),
        packingVersion: PACKING_VERSION,
    });

    const quoteWhere = { idempotencyKey };
    if (userId) {
        quoteWhere.userId = userId;
    } else {
        quoteWhere.userId = null;
        if (guestSessionId) {
            quoteWhere.sessionId = guestSessionId;
        }
    }

    const existing = previewPin ? null : await ShippingQuote.findOne({
        where: quoteWhere,
        order: [['createdAt', 'DESC']],
    });
    if (existing && new Date(existing.expiresAt) > new Date()) return serializeQuote(existing);

    let decision = await calculateDeliveryDecision({
        fallbackProvider,
        subtotal: context.subtotal,
        chargeableWeightGrams,
        packageCount: quoteParcels.length,
        parcelWeightsGrams: quoteParcels.map((parcel) => parcel.chargeableWeightGrams),
        parcels: quoteParcels,
        replan: provider => replanForProvider(context.items, settings, provider),
        zone,
        addressSnapshot: context.addressSnapshot,
        paymentMethod,
        isAllDigital: context.isAllDigital,
        packageDims: context.packageDims,
    }, settings);

    if (decision.selectedParcelPlan) {
        quoteParcels = decision.selectedParcelPlan;
        delete decision.selectedParcelPlan;
    }

    const selectedProvider = decision.providerId === fallbackProvider.id
        ? fallbackProvider
        : await ShippingProvider.findByPk(decision.providerId || fallbackProvider.id);
    if (lower(selectedProvider?.code) === 'ekart') resolveProvider(selectedProvider);
    const selectedOrigin = await resolveDispatchOrigin(selectedProvider, settings);

    const workflow = resolveWorkflow({
        parcelCount: quoteParcels.length,
        provider: selectedProvider,
        manualSelected: false,
    });
    if (workflow.status === 'blocked' && decision.serviceable) {
        decision = {
            ...decision,
            serviceable: false,
            shippingCost: 0,
            codAvailable: false,
            message: workflow.message,
        };
    }

    // Validate every planned parcel independently against courier limits.
    const maxWeightKg = Number(selectedProvider?.maxWeightKg) || 20;
    const maxWeightGrams = maxWeightKg * 1000;

    const overweightParcel = quoteParcels.find((parcel) => parcel.chargeableWeightGrams > maxWeightGrams);
    if (overweightParcel) {
        decision = {
            ...decision,
            serviceable: false,
            codAvailable: false,
            message: `Package "${overweightParcel.packageName}" weighs ${(overweightParcel.chargeableWeightGrams / 1000).toFixed(1)} kg and exceeds the courier's ${maxWeightKg} kg limit. Review the package fit or choose a different package.`,
        };
    } else if (quoteParcels.some((parcel) => !fitsCourierDimensions(parcel, selectedProvider))) {
        decision = {
            ...decision,
            serviceable: false,
            codAvailable: false,
            message: `Package dimensions exceed the courier limits. Please contact support.`,
        };
    }

    if (!decision.serviceable && (overweightParcel || quoteParcels.some(parcel => !fitsCourierDimensions(parcel, selectedProvider)))) {
        decision.customerIssue = 'package';
    } else if (!decision.serviceable && settings['shipping.pricingMode'] === 'carrier' &&
        (!selectedProvider?.enabled || selectedProvider.code !== 'shiprocket')) {
        decision.customerIssue = 'temporary';
    }

    let liveProviderResponse = null;
    if (decision.serviceable && !context.isAllDigital && selectedProvider?.code === 'shiprocket' && selectedProvider.enabled) {
        try {
            const carrierStarted = Date.now();
            const providerAdapter = resolveProvider(selectedProvider);

            const plans = [quoteParcels];
            // Reuse the placement and courier constraints for each single-preset alternative.
            // Keep each alternative within one carrier request window and share the checkout deadline.
            const concurrency = 3;
            if (settings['shipping.pricingMode'] === 'carrier' && !previewPin) {
                for (const profile of settings['shipping.packageProfiles'] || []) {
                    if (profile.enabled === false || quoteParcels.every(p => p.packageId === profile.id)) continue;
                    const alternative = replanForProvider(context.items, {
                        ...settings, 'shipping.packageProfiles': [profile],
                    }, selectedProvider);
                    if (!alternative?.length || alternative.length > concurrency) continue;
                    plans.push(alternative);
                }
            }
            const quoteParcel = async (parcel, index, signal) => {
                signal.throwIfAborted();
                const parcelDeclaredValue = Array.isArray(parcel.items) && parcel.items.length
                    ? parcel.items.reduce((sum, it) => sum + (Number(it.unitPrice || it.currentPrice || 0) * Number(it.quantity || 1)), 0)
                    : Math.round(context.subtotal / quoteParcels.length);
                const res = await checkServiceability(providerAdapter, {
                    pincode: deliveryPincode,
                    pickupPincode: selectedOrigin.pincode,
                    weightGrams: parcel.chargeableWeightGrams,
                    paymentMode: paymentMethod === 'cod' ? 'cod' : 'prepaid',
                    declaredValue: parcelDeclaredValue,
                    lengthCm: parcel.lengthCm,
                    breadthCm: parcel.breadthCm,
                    heightCm: parcel.heightCm,
                }, signal);
                return {
                    parcelId: parcel.parcelId || `parcel-${index + 1}`,
                    packageId: parcel.packageId,
                    packageName: parcel.packageName,
                    lengthCm: parcel.lengthCm,
                    breadthCm: parcel.breadthCm,
                    heightCm: parcel.heightCm,
                    actualWeightGrams: parcel.actualWeightGrams,
                    chargeableWeightGrams: parcel.chargeableWeightGrams,
                    serviceable: res.serviceable === true,
                    codAvailable: res.codAvailable === true,
                    rate: res.rate,
                    codFee: validRate(res.codFee) ? Number(res.codFee) : null,
                    carrierCost: validRate(res.rate) ? normalizeMoney(res.rate) : null,
                    courierName: res.courierName || null,
                    courierCompanyId: res.courierCompanyId || null,
                    estimatedDeliveryDays: res.estimatedDeliveryDays || null,
                    reason: res.reason || null,
                };
            };
            let parcelQuotes = await withDeadline(15000, signal =>
                mapConcurrent(quoteParcels, concurrency, (parcel, index) => quoteParcel(parcel, index, signal)));
            const cost = quotes => quotes.every(q => q?.serviceable && validRate(q.rate)
                && (paymentMethod !== 'cod' || q.codAvailable)) ? rateSummary(quotes).fee : Infinity;
            if (plans.length > 1) {
                const remainingMs = 15000 - (Date.now() - carrierStarted);
                const alternatives = plans.slice(1);
                const tasks = alternatives.flatMap(plan => plan.map((parcel, index) => ({ parcel, index })));
                const results = Array(tasks.length).fill(null);
                if (remainingMs > 0) {
                    await withDeadline(remainingMs, signal => mapConcurrent(tasks, concurrency, async ({ parcel, index }, position) => {
                        signal.throwIfAborted();
                        try {
                            results[position] = await quoteParcel(parcel, index, signal);
                        } catch (error) {
                            logger.warn('[shipping] Alternative package quote failed', { reason: error.code || error.name });
                        }
                    })).catch(error => {
                        if (error.code !== 'CARRIER_TIMEOUT') throw error;
                    });
                    for (const plan of alternatives) {
                        const quotes = results.splice(0, plan.length);
                        if (quotes.length === plan.length && cost(quotes) < cost(parcelQuotes)) {
                            quoteParcels = plan;
                            parcelQuotes = quotes;
                        }
                    }
                }
            }

            if (Date.now() - quoteStarted > 3000) {
                logger.warn('[shipping] Slow delivery quote', {
                    contextMs, carrierMs: Date.now() - carrierStarted,
                    totalMs: Date.now() - quoteStarted, parcelCount: quoteParcels.length,
                });
            }
            const allParcelsServiceable = parcelQuotes.every((pq) => pq.serviceable);
            const allParcelsCod = parcelQuotes.every((pq) => pq.codAvailable);
            const pricingMode = settings['shipping.pricingMode'] || 'legacy';
            const { carrierCost: totalCarrierCost, fee, usedFallback } = rateSummary(parcelQuotes,
                pricingMode === 'carrier' ? settings['shipping.missingRateFee'] : null);
            const estDeliveryDays = Math.max(0, ...parcelQuotes.map(pq => Number(pq.estimatedDeliveryDays) || 0)) || null;
            const courierNames = [...new Set(parcelQuotes.map((pq) => pq.courierName).filter(Boolean))];
            const primaryCourier = courierNames.length === 1 ? courierNames[0] : (courierNames.join(', ') || null);
            const primaryCourierId = parcelQuotes[0]?.courierCompanyId || null;

            liveProviderResponse = {
                serviceable: allParcelsServiceable,
                codAvailable: allParcelsCod,
                estimatedDeliveryDays: estDeliveryDays,
                courierName: primaryCourier,
                courierCompanyId: primaryCourierId,
                carrierCost: totalCarrierCost,
                parcels: parcelQuotes,
            };

            if (pricingMode === 'carrier' && allParcelsServiceable && fee === null) {
                decision = { ...decision, customerIssue: 'temporary', serviceable: false, codAvailable: false, shippingCost: 0, message: 'We couldn’t confirm the delivery fee. Please try again shortly.' };
            } else if (!allParcelsServiceable) {
                decision = {
                    ...decision,
                    serviceable: false,
                    codAvailable: false,
                    shippingCost: 0,
                    message: 'Delivery is unavailable for this address. Please try a different address.',
                    liveServiceability: liveProviderResponse,
                };
            } else {
                const perParcelPlan = quoteParcels.map((parcel, index) => ({
                    ...parcel,
                    parcelId: parcel.parcelId || `parcel-${index + 1}`,
                    carrierRate: parcelQuotes[index].carrierCost,
                    codFee: parcelQuotes[index].codFee,
                    courierName: parcelQuotes[index].courierName || null,
                    courierCompanyId: parcelQuotes[index].courierCompanyId || null,
                }));
                decision = {
                    ...decision,
                    serviceable: Boolean(decision.serviceable && liveProviderResponse.serviceable),
                    codAvailable: Boolean(decision.codAvailable && liveProviderResponse.codAvailable),
                    ...(pricingMode === 'carrier' ? {
                        shippingCost: fee,
                        pricingSource: usedFallback ? 'merchant_fallback' : 'carrier',
                        pricingReason: usedFallback ? 'Saved fee applied to packages with missing rates' : `Carrier quote for ${perParcelPlan.length} package${perParcelPlan.length === 1 ? '' : 's'}`,
                    } : {}),
                    estimatedMinDays: liveProviderResponse.estimatedDeliveryDays ?? decision.estimatedMinDays,
                    estimatedMaxDays: liveProviderResponse.estimatedDeliveryDays ?? decision.estimatedMaxDays,
                    message: decision.serviceable && liveProviderResponse.serviceable
                        ? decision.message
                        : 'Shiprocket cannot deliver every package to this address.',
                    liveServiceability: {
                        serviceable: liveProviderResponse.serviceable,
                        codAvailable: liveProviderResponse.codAvailable,
                        carrierRate: totalCarrierCost,
                        carrierCost: totalCarrierCost,
                        currency: 'INR',
                        estimatedDays: liveProviderResponse.estimatedDeliveryDays ?? null,
                        courierName: primaryCourier,
                        courierCompanyId: primaryCourierId,
                        parcels: perParcelPlan,
                    },
                };
            }
        } catch (error) {
            logger.warn('[shipping] Carrier check failed', {
                reason: error.code || error.name, parcelCount: quoteParcels.length,
            });
            // Edge Case 1 & 3: Tell customers delivery checking is temporarily unavailable, do not leak internal errors
            throw new AppError('SHIPPING_UNAVAILABLE', 503, 'Delivery checking is temporarily unavailable. Please retry shortly.');
        }
    }

    if (previewPin) {
        if (!decision.serviceable) return { status: 'unavailable' };
        if (paymentMethod !== 'cod') return { status: 'prepaid' };
        return { status: decision.codAvailable ? 'available' : 'unknown' };
    }

    if (decision.serviceable && decision.shippingCost > 0) {
        const shippingTax = calculateShippingTax(decision.shippingCost, {
            originState: selectedOrigin?.state || settings['tax.originState'] || settings['shipping.warehouseState'] || settings['general.state'] || '',
            destinationState: context.addressSnapshot?.state || '',
            taxSettings: settings,
        });
        decision.taxIncluded = shippingTax.taxIncluded;
        decision.taxAmount = shippingTax.taxAmount;
        decision.taxBreakdown = shippingTax.taxBreakdown;
    }

    // Never cache a transient failure under the active checkout key.
    const expiresAt = new Date(Date.now() + (decision.customerIssue === 'temporary' ? 0 : QUOTE_TTL_MINUTES * 60 * 1000));

    // Truthful quote basis (never present a merchant estimate as a proven
    // multi-parcel carrier rate). `verified_mps` is reserved for a future
    // documented group adapter and is never set here.
    const effectivePricingMode = settings['shipping.pricingMode'] || 'legacy';
    const pricingBasis = decision.pricingSource === 'merchant_fallback' ? 'merchant_rule' : quoteParcels.length <= 1
        ? 'ordinary_single'
        : effectivePricingMode === 'carrier'
            ? 'separate_shipments'
            : 'merchant_rule';
    const planHash = hashObject(quoteParcels);
    const quoteWarnings = [];
    const hasUnmeasuredItems = quoteParcels.some((parcel) =>
        (parcel.items || []).some((it) => {
            const sides = [it.lengthCm, it.breadthCm, it.heightCm].map(Number);
            return !sides.every((s) => Number.isFinite(s) && s > 0.5);
        })
    );
    if (hasUnmeasuredItems) {
        quoteWarnings.push('Some items lack measured shipping dimensions; the recommendation relies on merchant-confirmed legacy fit rules and is low-confidence.');
    } else {
        quoteWarnings.push('Package placement is an estimate; warehouse staff must confirm actual packed measurements before booking.');
    }
    if (quoteParcels.length > 1 && pricingBasis === 'merchant_rule') {
        quoteWarnings.push('Multiple packages share one merchant-priced delivery fee; actual carrier costs may exceed the customer fee.');
    }
    decision.pricingBasis = pricingBasis;

    // Keep expired quote rows for orders that reference them and release the active key.
    if (existing) {
        await ShippingQuote.update({ idempotencyKey: hashObject({ expiredQuoteId: existing.id }) }, {
            where: { ...quoteWhere, id: existing.id, expiresAt: { [Op.lte]: new Date() } },
        });
    }

    try {
        const quote = await ShippingQuote.create({
            userId: userId || null,
            sessionId: payload.sessionId || payload.checkoutSessionId || context.sessionId || null,
            addressId: context.address?.id || null,
            providerId: decision.providerId || fallbackProvider.id,
            ruleId: decision.ruleId || null,
            serviceable: decision.serviceable,
            shippingCost: decision.shippingCost,
            currency: decision.currency,
            taxIncluded: decision.taxIncluded,
            taxAmount: decision.taxAmount,
            taxBreakdown: decision.taxBreakdown,
            codAvailable: decision.codAvailable,
            estimatedMinDays: decision.estimatedMinDays,
            estimatedMaxDays: decision.estimatedMaxDays,
            checkoutSessionId,
            cartHash: context.cartHash,
            addressHash: context.addressHash,
            paymentMethod,
            couponHash: context.couponHash,
            idempotencyKey,
            inputSnapshot: {
                subtotal: context.subtotal,
                items: context.cartSnapshot,
                address: context.addressSnapshot,
                couponCodes: context.couponCodes,
                defaultPackageId: context.defaultPackageId || null,
                parcelPlan: decision.liveServiceability?.parcels || quoteParcels.map((parcel, index) => ({ ...parcel, parcelId: `parcel-${index + 1}` })),
                packingVersion: PACKING_VERSION,
                planHash,
                // Volume recommendations are estimates even when all
                // dimensions are known; only explicit warehouse measurement
                // confirms a parcel.
                confidence: 'estimated',
                warnings: quoteWarnings,
                pricingBasis,
                shippingSettingsHash: policyHash,
                coverageHash: hashObject({
                    allowedPincodes: normalizeList(settings['shipping.serviceablePincodes']),
                    blockedPincodes: normalizeList(settings['shipping.blockedPincodes']),
                }),
            },
            decisionSnapshot: decision,
            rawResponse: liveProviderResponse,
            expiresAt,
        });

        return serializeQuote(quote);
    } catch (err) {
        if (err.name === 'SequelizeUniqueConstraintError') {
            const retry = await ShippingQuote.findOne({
                where: { ...quoteWhere, expiresAt: { [Op.gt]: new Date() } },
                order: [['createdAt', 'DESC']],
            });
            if (retry) return serializeQuote(retry);
        }
        throw err;
    }
};

const listProviders = async () => {
    const providers = await ShippingProvider.findAll({ order: [['isDefault', 'DESC'], ['name', 'ASC']] });
    return providers.map((provider) => {
        const data = typeof provider.toJSON === 'function' ? provider.toJSON() : { ...provider };
        delete data.credentialsEncrypted;
        delete data.webhookSecret;
        if (data.settings) delete data.settings.webhookHeaderValue;
        return {
            ...data,
            simulatorBlocked: lower(provider.code) === 'ekart' && process.env.NODE_ENV === 'production',
            webhookConfigured: Boolean(provider.webhookSecret),
        };
    });
};

const cryptoUtils = require('../../utils/crypto');

const updateProvider = async (id, payload) => {
    return sequelize.transaction(async (t) => {
        const provider = await ShippingProvider.findByPk(id, { transaction: t });
        if (!provider) throw new AppError('NOT_FOUND', 404, 'Shipping provider not found');
        
        if (lower(provider.code) === 'ekart' && (payload.enabled || payload.isDefault)) resolveProvider(provider);

        // Disallow un-defaulting directly without choosing another default
        if (payload.isDefault === false && provider.isDefault) {
            throw new AppError('BAD_REQUEST', 400, 'Cannot unset default status. Please set another provider as default instead.');
        }

        // Disallow disabling the active default provider directly
        if (payload.enabled === false && provider.isDefault && payload.isDefault !== true) {
            throw new AppError('BAD_REQUEST', 400, 'Cannot disable the default shipping provider. Please set another provider as default first.');
        }

        // Allowlist safe fields including admin limits and capabilities
        const permitted = [
            'name',
            'enabled',
            'isDefault',
            'mode',
            'supportsCod',
            'supportsReturns',
            'supportsReversePickup',
            'supportsHeavyItems',
            'supportsFragileItems',
            'maxWeightKg',
            'maxLengthCm',
            'maxBreadthCm',
            'maxHeightCm',
            'supportedRegions',
            'blockedRegions',
            'settings',
            'webhookSecret',
        ];
        const filtered = Object.keys(payload)
            .filter(key => permitted.includes(key))
            .reduce((obj, key) => {
                obj[key] = payload[key];
                return obj;
            }, {});

        if (payload.isDefault === true) {
            filtered.enabled = true; // Default provider must always be enabled
            await ShippingProvider.update(
                { isDefault: false },
                { where: { id: { [Op.ne]: id } }, transaction: t }
            );
        }

        if (payload.credentials) {
            filtered.credentialsEncrypted = JSON.stringify(cryptoUtils.encrypt(JSON.stringify(payload.credentials)));
        }
        if (Object.prototype.hasOwnProperty.call(payload, 'webhookSecret')) {
            filtered.webhookSecret = payload.webhookSecret
                ? JSON.stringify(cryptoUtils.encrypt(String(payload.webhookSecret)))
                : null;
        }

        const ShiprocketProvider = require('./providers/shiprocket.provider');
        if (typeof ShiprocketProvider.clearAuthCooldown === 'function') {
            ShiprocketProvider.clearAuthCooldown();
        }

        return provider.update(filtered, { transaction: t });
    });
};

const testProviderConnection = async (id) => {
    const provider = await ShippingProvider.findByPk(id);
    if (!provider) {
        throw new AppError('NOT_FOUND', 404, 'Shipping provider not found');
    }
    const adapter = resolveProvider(provider);
    if (typeof adapter.testConnection !== 'function') {
        return {
            success: true,
            message: `Provider "${provider.name}" does not require remote API credentials check.`,
        };
    }
    return adapter.testConnection();
};

const testCalculation = async ({ pincode, subtotal = 0, paymentMethod = 'razorpay', weightGrams = 500, parcelWeightsGrams = [], items, country = 'India', state, city }) => {
    const addressSnapshot = {
        postalCode: String(pincode || '').trim(),
        country: country || 'India',
        state,
        city,
    };
    const rawMethod = String(paymentMethod || 'razorpay').toLowerCase();
    const normalizedPaymentMethod = rawMethod === 'prepaid' ? 'razorpay' : rawMethod;
    const settings = await getSettingMap(['shipping', 'general']);
    const defaultProvider = await getDefaultProvider();
    const origin = await resolveDispatchOrigin(defaultProvider, settings);
    const warehousePincode = origin.pincode;
    const measuredItems = items?.map((item, index) => ({ ...item, productId: String(index) }));
    let parcels = measuredItems?.length ? planParcels(measuredItems, settings['shipping.packageProfiles'] || [], {
        volumetricDivisor: Number(settings['shipping.volumetricDivisor'] || 5000),
        defaultPackageId: settings['shipping.defaultPackageId'],
    }) : null;
    parcels = planForDefaultProvider(parcels, measuredItems, settings, defaultProvider);
    let weights = parcels ? parcels.map(p => p.chargeableWeightGrams)
        : parcelWeightsGrams.length ? parcelWeightsGrams : [Number(weightGrams || 500)];
    const zone = detectDeliveryZone(warehousePincode, addressSnapshot.postalCode, settings['shipping.laneOverrides']);
    let decision = await calculateDeliveryDecision({
        fallbackProvider: defaultProvider,
        subtotal: Number(subtotal || 0),
        chargeableWeightGrams: weights.reduce((sum, weight) => sum + weight, 0),
        packageCount: weights.length,
        parcelWeightsGrams: weights,
        parcels,
        replan: provider => replanForProvider(measuredItems, settings, provider),
        zone,
        addressSnapshot,
        paymentMethod: normalizedPaymentMethod,
    }, settings);

    if (decision.selectedParcelPlan) {
        parcels = decision.selectedParcelPlan;
        weights = parcels.map(parcel => parcel.chargeableWeightGrams);
        delete decision.selectedParcelPlan;
    }
    const packageCount = weights.length;
    const chargeableWeightGrams = weights.reduce((sum, weight) => sum + weight, 0);

    decision = applyStorewidePincodeCoverage(decision, addressSnapshot.postalCode, {
        allowedPincodes: settings['shipping.serviceablePincodes'],
        blockedPincodes: settings['shipping.blockedPincodes'],
    });
    if (!['india', 'in'].includes(lower(addressSnapshot.country))) {
        decision = { ...decision, serviceable: false, shippingCost: 0, codAvailable: false, message: 'Delivery is currently only available within India.' };
    }

    const selectedProvider = decision.providerId === defaultProvider.id
        ? defaultProvider
        : await ShippingProvider.findByPk(decision.providerId || defaultProvider.id);
    const maxWeightKg = Number(selectedProvider?.maxWeightKg) || 20;
    const maxWeightGrams = maxWeightKg * 1000;
    if (lower(selectedProvider?.code) === 'ekart') resolveProvider(selectedProvider);
    const workflow = resolveWorkflow({ parcelCount: packageCount, provider: selectedProvider });
    if (workflow.status === 'blocked' && decision.serviceable) {
        decision = { ...decision, serviceable: false, codAvailable: false, shippingCost: 0, message: workflow.message };
    }
    const overweight = weights.find(weight => weight > maxWeightGrams);
    if (overweight || parcels?.some(p => !fitsCourierDimensions(p, selectedProvider))) {
        decision.serviceable = false;
        decision.codAvailable = false;
        decision.message = overweight
            ? `A parcel weighs ${overweight} g and exceeds courier maximum limit of ${maxWeightKg} kg per parcel.`
            : `A parcel exceeds the courier dimension limits.`;
    }

    return {
        zone: decision.rateBreakdown?.zone || zone,
        warehousePincode: selectedProvider?.settings?.pickupPincode || warehousePincode,
        parcelWeightsGrams: weights,
        maxWeightKg,
        parcels,
        deliveryPincode: addressSnapshot.postalCode,
        packageCount,
        chargeableWeightGrams,
        defaultProvider: {
            id: defaultProvider.id,
            code: defaultProvider.code,
            name: defaultProvider.name,
        },
        decision,
    };
};

const listZones = () => ShippingZone.findAll({ order: [['createdAt', 'DESC']] });

const createZone = (payload) => ShippingZone.create(payload);

const updateZone = async (id, payload) => {
    const zone = await ShippingZone.findByPk(id);
    if (!zone) throw new AppError('NOT_FOUND', 404, 'Shipping zone not found');
    return zone.update(payload);
};

const deleteZone = async (id) => {
    const zone = await ShippingZone.findByPk(id);
    if (!zone) throw new AppError('NOT_FOUND', 404, 'Shipping zone not found');
    
    // Check for associated rules
    const rulesCount = await ShippingRule.count({ where: { zoneId: id } });
    if (rulesCount > 0) {
        throw new AppError('CONFLICT', 409, 'Cannot delete shipping zone with associated rules');
    }

    await zone.destroy();
    return { id };
};

const listRules = () => ShippingRule.findAll({
    include: [
        { model: ShippingZone, as: 'zone', required: false },
        { model: ShippingProvider, as: 'provider', required: false },
    ],
    order: [['priority', 'DESC'], ['createdAt', 'DESC']],
});

const recordRuleChange = async (ruleId, userId, action, before, after, auditContext, transaction) => {
    await ShippingRuleHistory.create({
        ruleId,
        changedBy: userId,
        changeType: action.toLowerCase(),
        oldValue: before,
        newValue: after,
    }, { transaction });
    await AuditService.log({
        userId, action, entity: 'ShippingRule', entityId: ruleId,
        changes: { before, after },
        ipAddress: auditContext.ipAddress, userAgent: auditContext.userAgent,
    }, transaction, { required: true });
};

const createRule = (payload, userId, auditContext = {}) => sequelize.transaction(async (transaction) => {
    const rule = await ShippingRule.create(payload, { transaction });
    await recordRuleChange(rule.id, userId, 'CREATE', null, rule.toJSON(), auditContext, transaction);
    return rule;
});

const updateRule = (id, payload, userId, auditContext = {}) => sequelize.transaction(async (transaction) => {
    const rule = await ShippingRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!rule) throw new AppError('NOT_FOUND', 404, 'Shipping rule not found');
    const before = rule.toJSON();
    await rule.update(payload, { transaction });
    await recordRuleChange(id, userId, 'UPDATE', before, rule.toJSON(), auditContext, transaction);
    return rule;
});

const deleteRule = (id, userId, auditContext = {}) => sequelize.transaction(async (transaction) => {
    const rule = await ShippingRule.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!rule) throw new AppError('NOT_FOUND', 404, 'Shipping rule not found');
    await recordRuleChange(id, userId, 'DELETE', rule.toJSON(), null, auditContext, transaction);
    await rule.destroy({ transaction });
    return { id };
});

const validateQuoteForOrder = async (userId, payload) => {
    let quote;
    if (!payload.shippingQuoteId) {
        quote = await createQuote(userId, payload);
    } else {
        const quoteWhere = { id: payload.shippingQuoteId };
        if (userId) {
            quoteWhere.userId = userId;
        } else {
            quoteWhere.userId = null;
            const guestSessionId = payload.sessionId || payload.checkoutSessionId;
            if (guestSessionId) {
                quoteWhere.sessionId = guestSessionId;
            }
        }
        const found = await ShippingQuote.findOne({ where: quoteWhere });
        if (!found) throw new AppError('SHIPPING_QUOTE_NOT_FOUND', 404, 'Shipping quote not found');
        // Allow a 60-second grace window for quote expiry to absorb checkout payment/network latency
        const GRACE_PERIOD_MS = 60 * 1000;
        if (new Date(found.expiresAt).getTime() + GRACE_PERIOD_MS <= Date.now()) {
            throw new AppError('SHIPPING_QUOTE_EXPIRED', 400, 'Shipping quote expired. Please refresh shipping.');
        }
        if (!found.serviceable) {
            throw new AppError('SHIPPING_UNAVAILABLE', 400, 'Delivery is not available for this address');
        }
        if (payload.paymentMethod === 'cod' && found.codAvailable === false) {
            throw new AppError('COD_UNAVAILABLE', 400, 'Cash on delivery is not available for this delivery address or order.');
        }
        if (payload.checkoutSessionId && found.checkoutSessionId && found.checkoutSessionId !== payload.checkoutSessionId) {
            throw new AppError('SHIPPING_QUOTE_STALE', 400, 'Shipping quote no longer matches this checkout session');
        }

        const currentSettings = await getSettingMap(['shipping', 'general', 'tax']);
        if (found.inputSnapshot) {
            const savedSettingsHash = found.inputSnapshot?.shippingSettingsHash;
            if (!savedSettingsHash || savedSettingsHash !== quotePolicyHash(currentSettings)) {
                throw new AppError('SHIPPING_QUOTE_STALE', 400, 'Delivery settings changed. Please refresh shipping.');
            }
            const currentCoverageHash = hashObject({
                allowedPincodes: normalizeList(currentSettings['shipping.serviceablePincodes']),
                blockedPincodes: normalizeList(currentSettings['shipping.blockedPincodes']),
            });
            const savedCoverageHash = found.inputSnapshot?.coverageHash;
            if (savedCoverageHash && savedCoverageHash !== currentCoverageHash) {
                throw new AppError('SHIPPING_QUOTE_STALE', 400, 'Delivery coverage changed. Please refresh shipping.');
            }
        }

        const context = await buildCheckoutContext(userId, payload, undefined, currentSettings);
        const destinationPincode = context.addressSnapshot?.postalCode;
        const coverageDecision = applyStorewidePincodeCoverage(
            { serviceable: true, codAvailable: found.codAvailable },
            destinationPincode,
            {
                allowedPincodes: currentSettings['shipping.serviceablePincodes'],
                blockedPincodes: currentSettings['shipping.blockedPincodes'],
            }
        );
        if (!coverageDecision.serviceable) {
            throw new AppError('SHIPPING_UNAVAILABLE', 400, coverageDecision.message || 'Delivery is not available for this address');
        }
        if (payload.paymentMethod === 'cod' && coverageDecision.codAvailable === false) {
            throw new AppError('COD_UNAVAILABLE', 400, 'Cash on delivery is not available for this delivery address or order.');
        }
        const couponHash = context.couponHash;
        if (
            found.cartHash !== context.cartHash ||
            found.addressHash !== context.addressHash ||
            found.paymentMethod !== (payload.paymentMethod || 'razorpay') ||
            found.couponHash !== couponHash
        ) {
            throw new AppError('SHIPPING_QUOTE_STALE', 400, 'Shipping quote no longer matches your cart or address');
        }
        if (!found.inputSnapshot) {
            throw new AppError('SHIPPING_QUOTE_STALE', 400, 'Please refresh your shipping quote.');
        }


        quote = serializeQuote(found);
    }

    if (!quote.serviceable) {
        throw new AppError('SHIPPING_UNAVAILABLE', 400, quote.message || 'Delivery is not available for this address');
    }

    if (payload.paymentMethod === 'cod' && quote.codAvailable === false) {
        throw new AppError('COD_UNAVAILABLE', 400, 'Cash on delivery is not available for this delivery address or order.');
    }

    return quote;
};

module.exports = {
    async previewCod({ pincode, ...buyNowItem }) {
        const check = (paymentMethod) => createQuote(null, { buyNowItem, paymentMethod }, pincode);
        const cod = await check('cod');
        if (cod.status === 'available' || cod.status === 'disabled') return cod;
        for (const method of ['razorpay', 'stripe', 'payu', 'cashfree']) {
            const prepaid = await check(method);
            if (prepaid.status === 'prepaid' || prepaid.status === 'unknown') return prepaid;
        }
        return cod;
    },
    applyStorewidePincodeCoverage,
    computePackageDimensions,
    computeChargeableWeight,
    resolveDispatchOrigin,
    createQuote,
    validateQuoteForOrder,
    buildCheckoutContext,
    listProviders,
    updateProvider,
    testProviderConnection,
    getDefaultProvider,
    getManualProvider,
    testCalculation,
    listZones,
    createZone,
    updateZone,
    deleteZone,
    listRules,
    createRule,
    updateRule,
    deleteRule,
    buildCartSnapshot,
    calculateDeliveryDecision,
    calculateRuleDecision,
    resolveWorkflow,
    resolveUnitDimensions,
    resolveUnitWeight,
    calculateShippingTax,
    conditionsMatch,
};
