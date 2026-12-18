'use strict';

const { Op, Transaction } = require('sequelize');
const {
    sequelize,
    Coupon,
    CouponUsage,
    Category,
    Product,
    Brand,
    Cart,
    CartItem,
    ProductVariant,
    Order,
    Payment,
    User,
} = require('../index');
const AppError = require('../../utils/AppError');
const AuditService = require('../audit/audit.service');
const { getPagination } = require('../../utils/pagination');
const { ACTIONS, ENTITIES, MAX_CHECKOUT_COUPONS } = require('../../config/constants');
const { getEffectivePrice, getVariantPricing, isSaleActive, resolveSaleLabel } = require('../product/product.pricing');
const { getSaleLabels } = require('../settings/saleLabel.service');
const { loadBuyNowItem } = require('../order/buyNowItem');
const { isGuestSessionId } = require('../../utils/guestSession');

const ensureArray = (value) => (Array.isArray(value) ? [...new Set(value.filter(Boolean))] : []);

const normalizeStackingRules = (value = {}) => ({
    allowOrderDiscounts: Boolean(value?.allowOrderDiscounts),
    allowShippingDiscounts: value?.allowShippingDiscounts !== false,
    allowMultipleCoupons: Boolean(value?.allowMultipleCoupons),
});

const toNumber = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

// Helper to check if coupons feature is enabled
const isCouponsEnabled = async () => {
    const SettingsService = require('../settings/settings.service');
    const { features } = await SettingsService.getFeatures();
    return features.coupons === true;
};

const isShowAvailableCouponsEnabled = async () => {
    const SettingsService = require('../settings/settings.service');
    const { features } = await SettingsService.getFeatures();
    return features.showAvailableCoupons === true;
};

const getEvaluationRewardTypes = (evaluation) => {
    const rewardTypes = [];
    if (toNumber(evaluation.orderDiscount) > 0) rewardTypes.push('order');
    if (toNumber(evaluation.shippingDiscount) > 0) rewardTypes.push('shipping');
    return rewardTypes;
};

const canStackPair = (left, right) => {
    if (!left || !right) return false;
    if (left.coupon.id === right.coupon.id) return false;
    if (left.coupon.isExclusive || right.coupon.isExclusive) return false;
    if (!left.coupon.stackingRules.allowMultipleCoupons || !right.coupon.stackingRules.allowMultipleCoupons) {
        return false;
    }

    const leftRewards = getEvaluationRewardTypes(left);
    const rightRewards = getEvaluationRewardTypes(right);

    const leftAllowsRight = rightRewards.every((rewardType) => (
        rewardType === 'shipping'
            ? left.coupon.stackingRules.allowShippingDiscounts
            : left.coupon.stackingRules.allowOrderDiscounts
    ));
    const rightAllowsLeft = leftRewards.every((rewardType) => (
        rewardType === 'shipping'
            ? right.coupon.stackingRules.allowShippingDiscounts
            : right.coupon.stackingRules.allowOrderDiscounts
    ));

    return leftAllowsRight && rightAllowsLeft;
};

const buildCombinationResult = (evaluations, context, { source = 'manual' } = {}) => {
    const safeEvaluations = (evaluations || []).filter(Boolean);
    const orderDiscount = Math.min(
        context.cartSubtotal,
        Number(safeEvaluations.reduce((sum, evaluation) => sum + toNumber(evaluation.orderDiscount), 0).toFixed(2))
    );
    const shippingDiscount = Math.min(
        context.shippingCost,
        Number(safeEvaluations.reduce((sum, evaluation) => sum + toNumber(evaluation.shippingDiscount), 0).toFixed(2))
    );
    const totalDiscount = Number((orderDiscount + shippingDiscount).toFixed(2));

    const rawLineDiscounts = {};
    safeEvaluations.forEach((evaluation) => {
        if (evaluation.lineDiscounts && typeof evaluation.lineDiscounts === 'object') {
            Object.entries(evaluation.lineDiscounts).forEach(([key, val]) => {
                rawLineDiscounts[key] = Number(((rawLineDiscounts[key] || 0) + Number(val || 0)).toFixed(2));
            });
        }
    });

    const itemCaps = {};
    if (Array.isArray(context.cartItems)) {
        context.cartItems.forEach((item) => {
            const key = item.variantId ? `${item.productId}:${item.variantId}` : item.productId;
            itemCaps[key] = (itemCaps[key] || 0) + (Number(item.lineSubtotal) || 0);
            if (item.variantId && item.productId) {
                itemCaps[item.productId] = (itemCaps[item.productId] || 0) + (Number(item.lineSubtotal) || 0);
            }
        });
    }

    const lineDiscounts = {};
    const rawSum = Number(Object.values(rawLineDiscounts).reduce((sum, v) => sum + v, 0).toFixed(2));

    if (orderDiscount <= 0 || rawSum <= 0) {
        // No discount to distribute
    } else if (rawSum <= orderDiscount && Object.keys(rawLineDiscounts).every((k) => itemCaps[k] === undefined || rawLineDiscounts[k] <= itemCaps[k])) {
        Object.assign(lineDiscounts, rawLineDiscounts);
    } else {
        // Cap per-line discounts by their item subtotal and ensure total sums exactly to orderDiscount
        const keys = Object.keys(rawLineDiscounts);
        const caps = {};
        keys.forEach((k) => {
            caps[k] = itemCaps[k] !== undefined ? itemCaps[k] : (rawLineDiscounts[k] || orderDiscount);
        });

        let remainingBudget = orderDiscount;
        let activeKeys = keys.filter((k) => caps[k] > 0 && rawLineDiscounts[k] > 0);
        keys.forEach((k) => { lineDiscounts[k] = 0; });

        while (remainingBudget > 0.005 && activeKeys.length > 0) {
            const currentWeightsSum = activeKeys.reduce((sum, k) => sum + (rawLineDiscounts[k] || 1), 0);
            if (currentWeightsSum <= 0) break;

            let allocatedInPass = 0;
            const nextActiveKeys = [];

            for (const k of activeKeys) {
                const share = (rawLineDiscounts[k] / currentWeightsSum) * remainingBudget;
                const availableCap = caps[k] - lineDiscounts[k];
                if (share >= availableCap) {
                    lineDiscounts[k] = Number((lineDiscounts[k] + availableCap).toFixed(2));
                    allocatedInPass += availableCap;
                } else {
                    lineDiscounts[k] = Number((lineDiscounts[k] + share).toFixed(2));
                    allocatedInPass += share;
                    nextActiveKeys.push(k);
                }
            }

            remainingBudget = Math.max(0, Number((remainingBudget - allocatedInPass).toFixed(2)));
            if (allocatedInPass <= 0.005 || nextActiveKeys.length === activeKeys.length) {
                if (remainingBudget > 0.005) {
                    for (const k of keys) {
                        const room = Number((caps[k] - lineDiscounts[k]).toFixed(2));
                        if (room > 0) {
                            const add = Math.min(room, remainingBudget);
                            lineDiscounts[k] = Number((lineDiscounts[k] + add).toFixed(2));
                            remainingBudget = Number((remainingBudget - add).toFixed(2));
                            if (remainingBudget <= 0.005) break;
                        }
                    }
                }
                break;
            }
            activeKeys = nextActiveKeys;
        }

        keys.forEach((k) => {
            lineDiscounts[k] = Number(Number(lineDiscounts[k]).toFixed(2));
        });
    }

    const hasFreeShippingBenefit = shippingDiscount > 0 || safeEvaluations.some((evaluation) => Boolean(evaluation.freeShipping || evaluation.coupon?.type === 'free_shipping'));

    let remainingShippingBudget = shippingDiscount;
    const appliedCoupons = safeEvaluations.map((evaluation) => {
        const evalShipping = Number(toNumber(evaluation.shippingDiscount).toFixed(2));
        const allocatedShipping = Math.min(remainingShippingBudget, evalShipping);
        remainingShippingBudget = Number((remainingShippingBudget - allocatedShipping).toFixed(2));

        const evalOrder = Number(toNumber(evaluation.orderDiscount).toFixed(2));
        const total = Number((evalOrder + allocatedShipping).toFixed(2));
        return {
            ...evaluation.coupon,
            orderDiscount: evalOrder,
            shippingDiscount: allocatedShipping,
            totalDiscount: total,
            lineDiscounts: evaluation.lineDiscounts || null,
        };
    });

    return {
        appliedCoupons,
        primaryCoupon: safeEvaluations[0]?.coupon || null,
        orderDiscount,
        shippingDiscount,
        totalDiscount,
        freeShipping: hasFreeShippingBenefit,
        lineDiscounts,
        source,
        message: safeEvaluations.length === 0
            ? 'No eligible coupon applied'
            : safeEvaluations.length === 1
                ? safeEvaluations[0].message
                : `${safeEvaluations.length} promotions applied`,
    };
};

const chooseStackedEvaluations = (evaluations, context, seedEvaluations = []) => {
    const selected = [...seedEvaluations];
    const chosenIds = new Set(selected.map((evaluation) => evaluation.coupon.id));
    const sortedCandidates = [...evaluations]
        .filter((evaluation) => !chosenIds.has(evaluation.coupon.id))
        .sort((left, right) => {
            if (right.totalDiscount !== left.totalDiscount) return right.totalDiscount - left.totalDiscount;
            if ((right.coupon.priority || 0) !== (left.coupon.priority || 0)) {
                return (right.coupon.priority || 0) - (left.coupon.priority || 0);
            }
            return String(left.coupon.code || '').localeCompare(String(right.coupon.code || ''));
        });

    for (const candidate of sortedCandidates) {
        if (selected.length >= MAX_CHECKOUT_COUPONS) break;
        const compatibleWithAll = selected.every((existing) => canStackPair(existing, candidate));
        if (compatibleWithAll) {
            selected.push(candidate);
        }
    }

    return buildCombinationResult(selected, context, {
        source: seedEvaluations.length > 0 ? 'manual+auto' : 'auto',
    });
};

const getCouponStatus = (coupon, referenceDate = new Date()) => {
    if (coupon.campaignStatus === 'draft') return 'draft';
    if (coupon.campaignStatus === 'archived') return 'archived';

    const now = referenceDate instanceof Date ? referenceDate : new Date(referenceDate);
    if (coupon.endDate && now > new Date(coupon.endDate)) return 'expired';
    if (coupon.campaignStatus === 'paused' || !coupon.isActive) return 'paused';
    if (coupon.startDate && now < new Date(coupon.startDate)) return 'scheduled';

    if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
        return 'usage_limit_reached';
    }
    return 'active';
};

const buildCouponSummary = (coupon) => {
    const label =
        coupon.type === 'percentage'
            ? `${toNumber(coupon.value)}% off`
            : coupon.type === 'fixed_amount'
                ? `${toNumber(coupon.value).toFixed(2)} off`
                : 'Free shipping';

    const parts = [label];
    if (toNumber(coupon.minOrderAmount) > 0) {
        parts.push(`min order ${toNumber(coupon.minOrderAmount).toFixed(2)}`);
    }
    if (coupon.applicableTo !== 'all' && ensureArray(coupon.applicableIds).length > 0) {
        parts.push(`applies to selected ${coupon.applicableTo}s`);
    }
    if (coupon.customerEligibility === 'first_order') {
        parts.push('first order only');
    }
    if (coupon.excludeSaleItems) {
        parts.push('excludes sale items');
    }
    if (coupon.applicationMode === 'auto') {
        parts.push('auto-applies when eligible');
    } else if (coupon.applicationMode === 'suggest') {
        parts.push('suggested when eligible');
    }

    return parts.join(' • ');
};

const serializeCoupon = (coupon, { forPublic = false } = {}) => {
    const plain = typeof coupon.toJSON === 'function' ? coupon.toJSON() : { ...coupon };
    const serialized = {
        ...plain,
        value: toNumber(plain.value),
        minOrderAmount: toNumber(plain.minOrderAmount),
        maxDiscount: plain.maxDiscount === null || plain.maxDiscount === undefined ? null : toNumber(plain.maxDiscount),
        usedCount: Number(plain.usedCount || 0),
        usageLimit: plain.usageLimit === null || plain.usageLimit === undefined ? null : Number(plain.usageLimit),
        perUserLimit: Number(plain.perUserLimit || 1),
        applicableIds: ensureArray(plain.applicableIds),
        excludedProductIds: ensureArray(plain.excludedProductIds),
        excludedCategoryIds: ensureArray(plain.excludedCategoryIds),
        excludedBrandIds: ensureArray(plain.excludedBrandIds),
        campaignStatus: plain.campaignStatus || 'active',
        applicationMode: plain.applicationMode || 'manual',
        stackingRules: normalizeStackingRules(plain.stackingRules),
    };

    serialized.status = getCouponStatus(serialized);
    serialized.summary = buildCouponSummary(serialized);

    if (forPublic) {
        return {
            code: serialized.code,
            name: serialized.name,
            description: serialized.description,
            type: serialized.type,
            value: serialized.value,
            minOrderAmount: serialized.minOrderAmount,
            maxDiscount: serialized.maxDiscount,
            applicableTo: serialized.applicableTo,
            excludeSaleItems: serialized.excludeSaleItems,
            customerEligibility: serialized.customerEligibility,
            applicationMode: serialized.applicationMode,
            endDate: serialized.endDate,
            summary: serialized.summary,
        };
    }

    return serialized;
};

const normalizeCouponPayload = (payload, existing = {}) => {
    const merged = { ...existing, ...payload };
    const normalized = { ...payload };

    if ('campaignStatus' in payload || 'isActive' in payload) {
        const savedLifecycle = existing.campaignStatus;
        const enabledLifecycle = ['draft', 'archived'].includes(savedLifecycle)
            ? savedLifecycle
            : (payload.isActive ? 'active' : 'paused');
        const lifecycle = payload.campaignStatus ?? enabledLifecycle;
        normalized.campaignStatus = lifecycle === 'active' && payload.isActive === false ? 'paused' : lifecycle;
        normalized.isActive = normalized.campaignStatus === 'active';
    }

    if ('applicationMode' in payload || 'applicationMode' in existing) {
        normalized.applicationMode = payload.applicationMode ?? existing.applicationMode ?? 'manual';
    }

    if ('stackingRules' in payload || 'stackingRules' in existing) {
        normalized.stackingRules = normalizeStackingRules(payload.stackingRules ?? existing.stackingRules);
    }

    if ('name' in payload || !existing.name) {
        normalized.name = String(payload.name ?? existing.name ?? merged.code ?? '').trim();
    }

    if ('description' in payload || ('description' in existing && existing.description !== undefined)) {
        const nextDescription = payload.description ?? existing.description ?? null;
        normalized.description = nextDescription ? String(nextDescription).trim() : null;
    }

    ['applicableIds', 'excludedProductIds', 'excludedCategoryIds', 'excludedBrandIds'].forEach((field) => {
        if (field in payload || field in existing) {
            normalized[field] = ensureArray(payload[field] ?? existing[field]);
        }
    });

    if ((payload.applicableTo ?? existing.applicableTo) === 'all') {
        normalized.applicableIds = [];
    }

    if ('code' in payload) {
        normalized.code = String(payload.code || '').trim().toUpperCase();
    }

    const nextType = payload.type ?? existing.type;
    if (nextType === 'free_shipping') {
        normalized.value = 0;
        normalized.maxDiscount = null;
    } else if ('value' in payload) {
        normalized.value = Number(toNumber(payload.value).toFixed(2));
    }

    if ('maxDiscount' in payload) {
        normalized.maxDiscount = payload.maxDiscount === null || payload.maxDiscount === '' ? null : Number(toNumber(payload.maxDiscount).toFixed(2));
    }
    if ('minOrderAmount' in payload) {
        normalized.minOrderAmount = Number(toNumber(payload.minOrderAmount).toFixed(2));
    }
    if ('priority' in payload) {
        normalized.priority = Number(payload.priority || 0);
    }

    return normalized;
};

const assertCouponRules = (coupon) => {
    if (!coupon.name) {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon name is required');
    }
    if (coupon.type === 'percentage' && toNumber(coupon.value) > 100) {
        throw new AppError('VALIDATION_ERROR', 400, 'Percentage cannot exceed 100');
    }
    if (coupon.type !== 'free_shipping' && toNumber(coupon.value) <= 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon value must be greater than 0');
    }
    if (toNumber(coupon.value) > 99999999.99 || toNumber(coupon.minOrderAmount) > 99999999.99 || toNumber(coupon.maxDiscount) > 99999999.99) {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon amounts cannot exceed 99,999,999.99');
    }
    if (coupon.type === 'free_shipping' && toNumber(coupon.value) !== 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'Free shipping coupons must have a value of 0');
    }
    if (coupon.startDate && coupon.endDate && new Date(coupon.endDate) <= new Date(coupon.startDate)) {
        throw new AppError('VALIDATION_ERROR', 400, 'End date must be after start date');
    }
    if (!['manual', 'suggest', 'auto'].includes(coupon.applicationMode || 'manual')) {
        throw new AppError('VALIDATION_ERROR', 400, 'Invalid coupon application mode');
    }

    // Guard: an item cannot be both included (via applicableIds) and excluded at the same time.
    // Such a coupon would silently match nothing, so we reject it at creation/update time.
    if (coupon.applicableTo === 'product') {
        const conflict = ensureArray(coupon.applicableIds)
            .filter((id) => ensureArray(coupon.excludedProductIds).includes(id));
        if (conflict.length > 0) {
            throw new AppError('VALIDATION_ERROR', 400,
                'One or more included products are also in the exclusion list — remove the conflict before saving');
        }
    }
    if (coupon.applicableTo === 'category') {
        const conflict = ensureArray(coupon.applicableIds)
            .filter((id) => ensureArray(coupon.excludedCategoryIds).includes(id));
        if (conflict.length > 0) {
            throw new AppError('VALIDATION_ERROR', 400,
                'One or more included categories are also in the exclusion list — remove the conflict before saving');
        }
    }
    if (coupon.applicableTo === 'brand') {
        const conflict = ensureArray(coupon.applicableIds)
            .filter((id) => ensureArray(coupon.excludedBrandIds).includes(id));
        if (conflict.length > 0) {
            throw new AppError('VALIDATION_ERROR', 400,
                'One or more included brands are also in the exclusion list — remove the conflict before saving');
        }
    }
};

const list = async ({ page, limit }) => {
    const { limit: lmt, offset } = getPagination(page, limit);
    const result = await Coupon.findAndCountAll({
        limit: lmt,
        offset,
        order: [
            ['priority', 'DESC'],
            ['createdAt', 'DESC'],
        ],
    });

    return {
        count: result.count,
        rows: result.rows.map((row) => serializeCoupon(row)),
    };
};

const findById = async (id) => {
    const item = await Coupon.findByPk(id);
    if (!item) throw new AppError('NOT_FOUND', 404, 'Coupon not found');
    return serializeCoupon(item);
};

const create = async (payload, actingUserId) => {
    return sequelize.transaction(async (t) => {
        const normalizedPayload = normalizeCouponPayload(payload);
        assertCouponRules(normalizedPayload);

        const item = await Coupon.create(normalizedPayload, { transaction: t });

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: ACTIONS.CREATE,
                    entity: ENTITIES.COUPON,
                    entityId: item.id,
                }, t);
            }
        } catch (err) {}

        return serializeCoupon(item);
    });
};

const update = async (id, payload, actingUserId) => {
    return sequelize.transaction(async (t) => {
        const item = await Coupon.findByPk(id, { transaction: t });
        if (!item) throw new AppError('NOT_FOUND', 404, 'Coupon not found');

        const before = serializeCoupon(item);
        const normalizedPayload = normalizeCouponPayload(payload, before);
        const mergedCoupon = { ...before, ...normalizedPayload };
        assertCouponRules(mergedCoupon);

        await item.update(normalizedPayload, { transaction: t });

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: ACTIONS.UPDATE,
                    entity: ENTITIES.COUPON,
                    entityId: id,
                    changes: { before, after: serializeCoupon(item) },
                }, t);
            }
        } catch (err) {}

        return serializeCoupon(item);
    });
};

const remove = async (id, actingUserId) => {
    return sequelize.transaction(async (t) => {
        const item = await Coupon.findByPk(id, { transaction: t, lock: t.LOCK.UPDATE });
        if (!item) throw new AppError('NOT_FOUND', 404, 'Coupon not found');
        // Orders keep their financial totals and appliedDiscounts snapshot.
        // Unlink the nullable FK before deleting a coupon referenced by orders.
        await Order.update({ couponId: null }, {
            where: { couponId: id },
            transaction: t,
            silent: true,
        });
        await item.destroy({ transaction: t });

        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: ACTIONS.DELETE,
                    entity: ENTITIES.COUPON,
                    entityId: id,
                }, t);
            }
        } catch (err) {}
    });
};

const mapCartLine = (item, labelPresets = []) => {
    const product = item.currentProduct || item.product;
    if (!product) {
        if (Number.isFinite(Number(item.lineSubtotal)) || Number.isFinite(Number(item.subtotal))) {
            const lineSubtotal = Number(item.lineSubtotal ?? item.subtotal ?? 0);
            return {
                productId: item.productId || 'unknown',
                variantId: item.variantId || null,
                productName: item.name || 'Item',
                brandId: item.brandId || null,
                categoryIds: Array.isArray(item.categoryIds) ? item.categoryIds : [],
                quantity: Number(item.quantity || 1),
                unitPrice: Number(item.unitPrice || lineSubtotal),
                lineSubtotal: Number.isFinite(lineSubtotal) ? lineSubtotal : 0,
                isSaleItem: Boolean(item.isSaleItem),
            };
        }
        return null;
    }

    const plainProduct = typeof product.toJSON === 'function' ? product.toJSON() : { ...product };
    if (!plainProduct.saleLabelResolved && plainProduct.saleLabel) {
        plainProduct.saleLabelResolved = resolveSaleLabel(plainProduct.saleLabel, labelPresets);
    }

    const pricing = getVariantPricing(plainProduct, item.variant);
    const quotedUnitPrice = item.currentPrice ?? item.unitPrice;
    const rawUnitPrice = quotedUnitPrice !== undefined && Number.isFinite(Number(quotedUnitPrice))
        ? Number(quotedUnitPrice)
        : pricing.unitPrice;
    const unitPrice = Number.isFinite(Number(rawUnitPrice)) ? Number(rawUnitPrice) : 0;
    const quantity = Number(item.quantity || 0);
    const rawLineSubtotal = item.lineSubtotal !== undefined && Number.isFinite(Number(item.lineSubtotal))
        ? Number(item.lineSubtotal)
        : Number((unitPrice * quantity).toFixed(2));
    const lineSubtotal = Number.isFinite(Number(rawLineSubtotal)) ? Number(rawLineSubtotal) : 0;

    return {
        productId: plainProduct.id,
        variantId: item.variantId || item.variant?.id || null,
        productName: plainProduct.name,
        brandId: plainProduct.brandId || plainProduct.brand?.id || null,
        categoryIds: Array.isArray(plainProduct.categories) ? plainProduct.categories.map((category) => category.id) : [],
        quantity,
        unitPrice,
        lineSubtotal,
        isSaleItem: item.isSaleItem ?? (Boolean(plainProduct.isSaleActive ?? isSaleActive(plainProduct))
            || (Boolean(item.variant) && pricing.savingsAmount > 0)),
    };
};

const loadActiveCartLines = async (userId, guestSessionId = null) => {
    if (!userId && !isGuestSessionId(guestSessionId)) return [];

    const labelPresets = await getSaleLabels().catch(() => []);
    const cart = await Cart.findOne({
        where: userId ? { userId, status: 'active' } : { userId: null, sessionId: guestSessionId, status: 'active' },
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
                { model: ProductVariant, as: 'variant', required: false },
            ],
        }],
    });

    if (!cart?.items?.length) return [];
    return cart.items.map((item) => mapCartLine(item, labelPresets)).filter(Boolean);
};

const expandCategoryIdsWithDescendants = async (categoryIds = []) => {
    const inputIds = ensureArray(categoryIds);
    if (inputIds.length === 0) return [];
    try {
        const all = await Category.findAll({ attributes: ['id', 'parentId'] });
        const result = new Set(inputIds);
        const queue = [...inputIds];
        while (queue.length) {
            const current = queue.shift();
            all.filter((c) => c.parentId === current).forEach((c) => {
                if (!result.has(c.id)) {
                    result.add(c.id);
                    queue.push(c.id);
                }
            });
        }
        return Array.from(result);
    } catch (err) {
        return inputIds;
    }
};

const buildValidationContext = async (userId, rawContext = {}) => {
    const legacyContext = typeof rawContext === 'number' ? { cartSubtotal: rawContext } : (rawContext || {});
    const labelPresets = await getSaleLabels().catch(() => []);
    let cartItems = Array.isArray(legacyContext.cartItems)
        ? legacyContext.cartItems.map((item) => mapCartLine(item, labelPresets)).filter(Boolean)
        : [];

    if (legacyContext.buyNowItem) {
        const item = await loadBuyNowItem(legacyContext.buyNowItem);
        if (item.product.status !== 'published' || item.product.isEnabled === false) {
            throw new AppError('VALIDATION_ERROR', 400, 'Buy Now product is not available for purchase');
        }
        cartItems = [mapCartLine(item, labelPresets)];
    } else if (!cartItems.length) {
        cartItems = await loadActiveCartLines(userId, legacyContext.guestSessionId);
    }

    const computedSubtotal = cartItems.length > 0
        ? cartItems.reduce((sum, item) => sum + (Number.isFinite(Number(item.lineSubtotal)) ? Number(item.lineSubtotal) : 0), 0)
        : NaN;

    const cartSubtotal = Number.isFinite(computedSubtotal)
        ? Number(computedSubtotal.toFixed(2))
        : (Number.isFinite(Number(legacyContext.cartSubtotal)) ? Number(legacyContext.cartSubtotal) : 0);

    return {
        cartItems,
        cartSubtotal: Number(cartSubtotal.toFixed(2)),
        shippingCost: Number(toNumber(legacyContext.shippingCost).toFixed(2)),
        transaction: rawContext.transaction,
        guestSessionId: isGuestSessionId(legacyContext.guestSessionId) ? legacyContext.guestSessionId : null,
        guestEmail: legacyContext.guestEmail || legacyContext.email || null,
        strictShippingCheck: Boolean(legacyContext.strictShippingCheck),
    };
};

const matchesCouponTarget = (coupon, line) => {
    const applicableIds = ensureArray(coupon.applicableIds);
    const excludedProductIds = ensureArray(coupon.excludedProductIds);
    const excludedCategoryIds = ensureArray(coupon.excludedCategoryIds);
    const excludedBrandIds = ensureArray(coupon.excludedBrandIds);

    let included = true;
    if (coupon.applicableTo === 'product') {
        included = applicableIds.length === 0 || applicableIds.includes(line.productId);
    } else if (coupon.applicableTo === 'category') {
        included = applicableIds.length === 0 || line.categoryIds.some((categoryId) => applicableIds.includes(categoryId));
    } else if (coupon.applicableTo === 'brand') {
        included = applicableIds.length === 0 || (Boolean(line.brandId) && applicableIds.includes(line.brandId));
    }

    if (!included) return false;
    if (excludedProductIds.includes(line.productId)) return false;
    if (line.categoryIds.some((categoryId) => excludedCategoryIds.includes(categoryId))) return false;
    if (line.brandId && excludedBrandIds.includes(line.brandId)) return false;
    if (coupon.excludeSaleItems && line.isSaleItem) return false;

    return true;
};

const assertCouponIsUsable = async (couponInput, userId, cartSubtotal, transaction, guestSessionId = null, guestEmail = null) => {
    let coupon = couponInput;
    if (transaction) {
        const lockedRecord = await Coupon.findByPk(couponInput.id, { transaction, lock: Transaction.LOCK.UPDATE });
        if (!lockedRecord) {
            throw new AppError('NOT_FOUND', 404, 'Coupon not found');
        }
        coupon = serializeCoupon(lockedRecord);
    }
    const status = getCouponStatus(coupon);
    if (status === 'draft') throw new AppError('VALIDATION_ERROR', 400, 'Coupon is still in draft');
    if (status === 'paused') throw new AppError('VALIDATION_ERROR', 400, 'Coupon is paused');
    if (status === 'archived') throw new AppError('VALIDATION_ERROR', 400, 'Coupon is archived');
    if (status === 'scheduled' || status === 'expired') {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon is expired or not yet valid');
    }
    if (status === 'usage_limit_reached') {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon usage limit reached');
    }

    if (coupon.customerEligibility === 'authenticated' && !userId) {
        throw new AppError('VALIDATION_ERROR', 400, 'You must be signed in to use this coupon');
    }

    if (coupon.customerEligibility === 'first_order') {
        if (!userId) {
            throw new AppError('VALIDATION_ERROR', 400, 'This coupon is only available for first-time customers');
        }

        // Serialize first-order coupon checks per customer. Without this lock,
        // concurrent checkouts using different first-order coupons could both pass.
        let userEmail = null;
        if (transaction) {
            const user = await User.findByPk(userId, { transaction, lock: Transaction.LOCK.UPDATE });
            if (!user) throw new AppError('NOT_FOUND', 404, 'Customer account not found');
            userEmail = user.email ? user.email.trim().toLowerCase() : null;
        } else {
            const user = await User.findByPk(userId, { attributes: ['id', 'email'] });
            userEmail = user?.email ? user.email.trim().toLowerCase() : null;
        }

        // An active order reserves first-order eligibility while payment is in
        // progress. Reservation timeout/cancellation of unpaid orders restores eligibility.
        // Completed, closed, or paid (and later refunded/cancelled) orders consume it.
        const identityConditions = [
            { userId },
            ...(userEmail ? [{ guestEmail: userEmail, userId: null }] : []),
        ];

        const priorOrders = await Order.findAll({
            where: {
                [Op.or]: identityConditions,
            },
            attributes: ['id', 'status'],
            include: [{
                model: Payment,
                attributes: ['id', 'status'],
                required: false,
            }],
            transaction,
        });

        const settledPaymentStatuses = ['paid_online', 'paid_cod', 'completed', 'refunded', 'partially_refunded'];

        const hasPriorOrder = priorOrders.some((ord) => {
            if (ord.status !== 'cancelled') {
                return true;
            }
            const paymentStatus = ord.Payment?.status;
            if (paymentStatus && settledPaymentStatuses.includes(paymentStatus)) {
                return true;
            }
            return false;
        });

        if (hasPriorOrder) {
            throw new AppError('VALIDATION_ERROR', 400, 'This coupon is only available on your first order');
        }
    }

    let userCount = 0;
    if (userId) {
        userCount = await CouponUsage.count({
            where: { couponId: coupon.id, userId },
            transaction,
        });
    } else {
        const sessionCount = guestSessionId
            ? await CouponUsage.count({
                where: { couponId: coupon.id, userId: null, guestSessionId },
                transaction,
            })
            : 0;

        let emailCount = 0;
        if (guestEmail) {
            const normalizedEmail = guestEmail.trim().toLowerCase();
            const guestOrders = await Order.findAll({
                where: { guestEmail: normalizedEmail, status: { [Op.ne]: 'cancelled' } },
                attributes: ['id'],
                transaction,
            });
            const guestOrderIds = guestOrders.map((o) => o.id);
            if (guestOrderIds.length > 0) {
                emailCount = await CouponUsage.count({
                    where: { couponId: coupon.id, orderId: { [Op.in]: guestOrderIds } },
                    transaction,
                });
            }
        }
        userCount = Math.max(sessionCount, emailCount);
    }
    if (userCount >= coupon.perUserLimit) {
        throw new AppError('VALIDATION_ERROR', 400, 'You have exceeded the usage limit for this coupon');
    }

    if (cartSubtotal < coupon.minOrderAmount) {
        throw new AppError('VALIDATION_ERROR', 400, `Minimum order amount of ${coupon.minOrderAmount} required`);
    }
};

const evaluateCouponAgainstContext = async (coupon, userId, context) => {
    await assertCouponIsUsable(coupon, userId, context.cartSubtotal, context.transaction, context.guestSessionId, context.guestEmail);

    let expandedApplicableIds = ensureArray(coupon.applicableIds);
    let expandedExcludedCategoryIds = ensureArray(coupon.excludedCategoryIds);

    if (coupon.applicableTo === 'category' && expandedApplicableIds.length > 0) {
        expandedApplicableIds = await expandCategoryIdsWithDescendants(expandedApplicableIds);
    }
    if (expandedExcludedCategoryIds.length > 0) {
        expandedExcludedCategoryIds = await expandCategoryIdsWithDescendants(expandedExcludedCategoryIds);
    }

    const targetCoupon = {
        ...coupon,
        applicableIds: expandedApplicableIds,
        excludedCategoryIds: expandedExcludedCategoryIds,
    };

    const eligibleItems = context.cartItems.filter((line) => matchesCouponTarget(targetCoupon, line));
    const eligibleSubtotal = context.cartItems.length
        ? Number(eligibleItems.reduce((sum, item) => sum + item.lineSubtotal, 0).toFixed(2))
        : context.cartSubtotal;

    const needsItemMatching = coupon.applicableTo !== 'all'
        || coupon.excludeSaleItems
        || coupon.excludedProductIds.length > 0
        || coupon.excludedCategoryIds.length > 0
        || coupon.excludedBrandIds.length > 0;

    if (needsItemMatching && context.cartItems.length === 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon eligibility could not be verified for your cart');
    }
    if (needsItemMatching && eligibleSubtotal <= 0) {
        throw new AppError('VALIDATION_ERROR', 400, 'Coupon does not apply to items in your cart');
    }

    let orderDiscount = 0;
    const baseAmount = eligibleSubtotal || context.cartSubtotal;
    if (coupon.type === 'fixed_amount') {
        orderDiscount = Math.min(coupon.value, baseAmount);
    } else if (coupon.type === 'percentage') {
        orderDiscount = (coupon.value / 100) * baseAmount;
        if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined && orderDiscount > coupon.maxDiscount) {
            orderDiscount = coupon.maxDiscount;
        }
    }

    const freeShipping = coupon.type === 'free_shipping';
    if (freeShipping && Number(context.shippingCost || 0) <= 0 && context.strictShippingCheck) {
        throw new AppError('VALIDATION_ERROR', 400, 'Your order already qualifies for free delivery');
    }
    const shippingDiscount = freeShipping ? context.shippingCost : 0;
    const totalDiscount = Number((orderDiscount + shippingDiscount).toFixed(2));

    const lineDiscounts = {};
    if (orderDiscount > 0 && eligibleSubtotal > 0 && eligibleItems.length > 0) {
        let remaining = orderDiscount;
        eligibleItems.forEach((item, idx) => {
            const key = item.variantId ? `${item.productId}:${item.variantId}` : item.productId;
            let allocated;
            if (idx === eligibleItems.length - 1) {
                allocated = Math.min(item.lineSubtotal, Number(remaining.toFixed(2)));
            } else {
                const share = Number(((item.lineSubtotal / eligibleSubtotal) * orderDiscount).toFixed(2));
                allocated = Math.min(item.lineSubtotal, share);
                remaining = Math.max(0, remaining - allocated);
            }
            lineDiscounts[key] = Number(((lineDiscounts[key] || 0) + allocated).toFixed(2));
        });
    }

    return {
        coupon: {
            id: coupon.id,
            code: coupon.code,
            name: coupon.name,
            description: coupon.description,
            type: coupon.type,
            value: coupon.value,
            applicableTo: coupon.applicableTo,
            visibility: coupon.visibility,
            customerEligibility: coupon.customerEligibility,
            isExclusive: coupon.isExclusive,
            priority: coupon.priority,
            applicationMode: coupon.applicationMode,
            stackingRules: coupon.stackingRules,
            campaignStatus: coupon.campaignStatus,
            summary: coupon.summary,
        },
        eligibleSubtotal,
        orderDiscount: Number(orderDiscount.toFixed(2)),
        shippingDiscount: Number(shippingDiscount.toFixed(2)),
        totalDiscount,
        freeShipping,
        lineDiscounts,
        message: freeShipping
            ? 'Coupon applied: Free shipping'
            : `Coupon applied: ${coupon.type === 'percentage' ? `${coupon.value}% off` : 'Fixed amount off'}`,
    };
};

const validateCoupon = async (code, userId, rawContext = {}) => {
    if (!(await isCouponsEnabled())) {
        throw new AppError('FORBIDDEN', 403, 'Coupons feature is currently disabled');
    }
    const normalizedCode = String(code || '').trim().toUpperCase();
    const couponRecord = await Coupon.findOne({
        where: { code: normalizedCode },
        transaction: rawContext.transaction,
        lock: rawContext.transaction ? Transaction.LOCK.UPDATE : undefined
    });
    if (!couponRecord) throw new AppError('NOT_FOUND', 404, 'Coupon not found');

    const coupon = serializeCoupon(couponRecord);

    // Private coupons with auto-apply mode cannot be manually entered by customers
    if (coupon.visibility === 'private' && coupon.applicationMode === 'auto') {
        throw new AppError('NOT_FOUND', 404, 'Coupon not found');
    }

    const context = await buildValidationContext(userId, { ...rawContext, strictShippingCheck: true });
    const primaryEvaluation = await evaluateCouponAgainstContext(coupon, userId, context);

    const autoCouponRecords = await Coupon.findAll({
        where: {
            visibility: 'public',
            applicationMode: 'auto',
        },
        order: [
            ['priority', 'DESC'],
            ['createdAt', 'DESC'],
        ],
        transaction: context.transaction,
        limit: 50
    });

    const autoEvaluations = [];
    const candidateContext = { ...context, transaction: undefined };
    for (const couponRecordItem of autoCouponRecords) {
        const autoCoupon = serializeCoupon(couponRecordItem);
        if (autoCoupon.id === coupon.id) continue;

        try {
            const evaluation = await evaluateCouponAgainstContext(autoCoupon, userId, candidateContext);
            autoEvaluations.push(evaluation);
        } catch (error) {
            // Ignore ineligible auto coupons during manual validation.
        }
    }

    const combination = chooseStackedEvaluations(autoEvaluations, context, [primaryEvaluation]);

    return {
        ...combination,
        coupon: combination.primaryCoupon,
        eligibleSubtotal: primaryEvaluation.eligibleSubtotal,
        autoAppliedCoupon: combination.appliedCoupons.find((item) => item.applicationMode === 'auto') || null,
    };
};

const resolveCoupons = async (codes = [], userId, rawContext = {}) => {
    if (!(await isCouponsEnabled())) {
        // If disabled, return an empty result instead of throwing, 
        // to allow checkout to proceed without discounts.
        return buildCombinationResult([], await buildValidationContext(userId, rawContext), { source: 'auto' });
    }
    const normalizedCodes = [...new Set((codes || [])
        .map((code) => String(code || '').trim().toUpperCase())
        .filter(Boolean))].sort().slice(0, MAX_CHECKOUT_COUPONS);
    const context = await buildValidationContext(userId, rawContext);

    const manualEvaluations = [];
    for (const code of normalizedCodes) {
        const couponRecord = await Coupon.findOne({
            where: { code },
            transaction: context.transaction,
            lock: context.transaction ? Transaction.LOCK.UPDATE : undefined
        });
        if (!couponRecord) {
            throw new AppError('NOT_FOUND', 404, `Coupon ${code} not found`);
        }

        const coupon = serializeCoupon(couponRecord);
        if (coupon.visibility === 'private' && coupon.applicationMode === 'auto') {
            throw new AppError('NOT_FOUND', 404, `Coupon ${code} not found`);
        }

        const evaluation = await evaluateCouponAgainstContext(coupon, userId, context);

        const incompatibleCoupon = manualEvaluations.find((existing) => !canStackPair(existing, evaluation));
        if (incompatibleCoupon) {
            throw new AppError(
                'VALIDATION_ERROR',
                400,
                `Coupons ${incompatibleCoupon.coupon.code} and ${evaluation.coupon.code} cannot be combined`
            );
        }

        manualEvaluations.push(evaluation);
    }

    const autoCouponRecords = await Coupon.findAll({
        where: {
            visibility: 'public',
            applicationMode: 'auto',
        },
        order: [
            ['priority', 'DESC'],
            ['createdAt', 'DESC'],
        ],
        transaction: context.transaction,
        limit: 50
    });

    const autoEvaluations = [];
    const selectedIds = new Set(manualEvaluations.map((evaluation) => evaluation.coupon.id));
    const candidateContext = { ...context, transaction: undefined };
    for (const couponRecord of autoCouponRecords) {
        const autoCoupon = serializeCoupon(couponRecord);
        if (selectedIds.has(autoCoupon.id)) continue;

        try {
            const evaluation = await evaluateCouponAgainstContext(autoCoupon, userId, candidateContext);
            autoEvaluations.push(evaluation);
        } catch (error) {
            // Ignore ineligible auto coupons.
        }
    }

    const combination = chooseStackedEvaluations(autoEvaluations, context, manualEvaluations);

    // If any auto coupon was selected in combination, lock and verify it specifically
    if (context.transaction) {
        const winningAutoCoupons = combination.appliedCoupons
            .filter((c) => c.applicationMode === 'auto')
            .sort((a, b) => String(a.id).localeCompare(String(b.id)));
        for (const winningCoupon of winningAutoCoupons) {
            await assertCouponIsUsable(winningCoupon, userId, context.cartSubtotal, context.transaction, context.guestSessionId, context.guestEmail);
        }
    }

    return {
        ...combination,
        coupon: combination.primaryCoupon,
        couponCodes: combination.appliedCoupons.map((coupon) => coupon.code),
        autoAppliedCoupon: combination.appliedCoupons.find((item) => item.applicationMode === 'auto') || null,
    };
};

const getEligibleCoupons = async (userId, rawContext = {}) => {
    if (!(await isCouponsEnabled()) || !(await isShowAvailableCouponsEnabled())) {
        return {
            eligibleCoupons: [],
            suggestedCoupons: [],
            bestCoupon: null,
            autoAppliedCoupon: null,
            bestCombination: buildCombinationResult([], await buildValidationContext(userId, rawContext), { source: 'auto' }),
            autoAppliedCoupons: [],
        };
    }
    const context = await buildValidationContext(userId, rawContext);
    const candidateCoupons = await Coupon.findAll({
        where: {
            visibility: 'public',
        },
        order: [
            ['priority', 'DESC'],
            ['createdAt', 'DESC'],
        ],
        limit: 100
    });

    const evaluations = await Promise.all(candidateCoupons.map(async (couponRecord) => {
        const coupon = serializeCoupon(couponRecord);
        try {
            return await evaluateCouponAgainstContext(coupon, userId, context);
        } catch (error) {
            return null;
        }
    }));

    const eligibleCoupons = evaluations
        .filter(Boolean)
        .sort((left, right) => {
            if (right.totalDiscount !== left.totalDiscount) return right.totalDiscount - left.totalDiscount;
            if ((right.coupon?.priority || 0) !== (left.coupon?.priority || 0)) {
                return (right.coupon?.priority || 0) - (left.coupon?.priority || 0);
            }
            return String(left.coupon?.code || '').localeCompare(String(right.coupon?.code || ''));
        });

    const suggestedCoupons = eligibleCoupons.filter((item) => ['suggest', 'auto'].includes(item.coupon.applicationMode));
    const autoCoupons = eligibleCoupons.filter((item) => item.coupon.applicationMode === 'auto');
    const autoSeed = autoCoupons[0] || null;
    const autoAppliedCoupon = autoSeed || null;
    const bestCombination = chooseStackedEvaluations(
        autoCoupons,
        context,
        autoSeed ? [autoSeed] : []
    );

    return {
        eligibleCoupons,
        suggestedCoupons,
        bestCoupon: eligibleCoupons[0] || null,
        autoAppliedCoupon,
        bestCombination,
        autoAppliedCoupons: bestCombination.appliedCoupons,
    };
};

const listPublic = async ({ page = 1, limit = 20 } = {}) => {
    const { limit: lmt, offset } = getPagination(page, limit);
    const now = new Date();
    const where = {
        visibility: 'public',
        isActive: true,
        campaignStatus: { [Op.notIn]: ['draft', 'paused', 'archived'] },
        [Op.and]: [
            {
                [Op.or]: [
                    { startDate: null },
                    { startDate: { [Op.lte]: now } },
                ],
            },
            {
                [Op.or]: [
                    { endDate: null },
                    { endDate: { [Op.gte]: now } },
                ],
            },
            {
                [Op.or]: [
                    { usageLimit: null },
                    { usedCount: { [Op.lt]: sequelize.col('usage_limit') } },
                ],
            },
        ],
    };

    const result = await Coupon.findAndCountAll({
        where,
        order: [
            ['priority', 'DESC'],
            ['value', 'DESC'],
            ['createdAt', 'DESC'],
        ],
        limit: lmt,
        offset,
    });

    const rows = result.rows
        .map((coupon) => serializeCoupon(coupon))
        .map((plain) => ({
            code: plain.code,
            name: plain.name,
            description: plain.description,
            type: plain.type,
            value: plain.value,
            minOrderAmount: plain.minOrderAmount,
            maxDiscount: plain.maxDiscount,
            applicableTo: plain.applicableTo,
            excludeSaleItems: plain.excludeSaleItems,
            customerEligibility: plain.customerEligibility,
            applicationMode: plain.applicationMode,
            endDate: plain.endDate,
            summary: plain.summary,
        }));

    return {
        count: result.count,
        rows
    };
};

module.exports = {
    list,
    findById,
    create,
    update,
    remove,
    validateCoupon,
    resolveCoupons,
    listPublic,
    getEligibleCoupons,
    matchesCouponTarget,
    buildCombinationResult,
    expandCategoryIdsWithDescendants,
    getCouponStatus,
};
