'use strict';
const { Setting, OrderItem } = require('../index');
const AppError = require('../../utils/AppError');

const GROUP = 'bank_offers';
const offerKey = (provider, mode, offerId) => [provider, mode, offerId].join(':');

// Operations records only offers verified against this account, including their exact
// effect on capture. Razorpay's expanded payment response documents IDs, not discount values.
const verifiedProfiles = () => {
    try {
        return JSON.parse(process.env.VERIFIED_RAZORPAY_BANK_OFFERS || '{}') || {};
    } catch {
        return {};
    }
};

const profileFor = (profiles, offer) => {
    if (offer.provider !== 'razorpay') return null;
    const profile = profiles[offerKey(offer.provider, offer.mode, offer.offerId)];
    const reduction = profile?.captureReductionPaise;
    if (profile?.type !== offer.type || !Number.isSafeInteger(reduction) || reduction < 0) return null;
    if (offer.type === 'cashback' && reduction !== 0) return null;
    return profile;
};

const tracksRazorpay = (mode, profiles = verifiedProfiles()) => Boolean(
    mode && Object.keys(profiles).some((key) => key.startsWith(`razorpay:${mode}:`))
);

const list = async (provider) => {
    const records = await Setting.findAll({ where: { group: GROUP }, order: [['key', 'ASC']] });
    const profiles = verifiedProfiles();
    return records.map((record) => record.value)
        .filter((offer) => offer?.provider === provider)
        .map((offer) => ({ ...offer, verified: Boolean(profileFor(profiles, offer)) }));
};

const save = async (provider, values, userId) => {
    const offer = { ...values, provider };
    const verified = Boolean(profileFor(verifiedProfiles(), offer));
    if (offer.enabled && !verified) {
        throw new AppError('BANK_OFFER_UNVERIFIED', 409, 'Verify this offer and its capture and refund behavior before enabling it.');
    }
    await Setting.upsert({
        group: GROUP, key: offerKey(provider, offer.mode, offer.offerId), value: offer, updatedBy: userId,
    }, { conflictFields: ['group', 'key'] });
    return { ...offer, verified };
};

const snapshotForRazorpay = async ({ order, mode, expectedPaise, currency, transaction }) => {
    const profiles = verifiedProfiles();
    if (!tracksRazorpay(mode, profiles)) return null;
    const snapshot = { expectedPaise, currency, mode, offers: [] };
    if (currency !== 'INR' || order.giftCardAmountPaise || order.shippingAddressSnapshot?.downloadSandbox) return snapshot;
    const records = await Setting.findAll({ where: { group: GROUP }, transaction });
    const hasCoupon = Boolean(order.couponId || order.appliedDiscounts?.length);
    const candidates = records.map((record) => record.value).filter((offer) => (
        offer?.provider === 'razorpay' && offer.mode === mode && offer.enabled === true
        && (!hasCoupon || offer.allowWithStoreCoupons === true)
    ));
    if (!candidates.length) return snapshot;
    const items = await OrderItem.findAll({ where: { orderId: order.id }, attributes: ['variantInfo'], transaction });
    // Orders placed before sale snapshots existed retain their original payment flow.
    if (!items.length || items.some((item) => typeof item.variantInfo?.isSaleItem !== 'boolean')) return snapshot;
    const hasSale = items.some((item) => item.variantInfo.isSaleItem);
    for (const offer of candidates) {
        if (hasSale && offer.allowWithSaleItems !== true) continue;
        const profile = profileFor(profiles, offer);
        if (profile && profile.captureReductionPaise < expectedPaise) {
            snapshot.offers.push({ id: offer.offerId, type: offer.type, captureReductionPaise: profile.captureReductionPaise });
        }
    }
    return snapshot;
};

const reconcileRazorpay = (snapshot, providerPayment, capturedPaise) => {
    const applied = providerPayment.offers?.items ?? [];
    if (!Array.isArray(applied) || applied.length > 1
        || (providerPayment.offers?.count != null && providerPayment.offers.count !== applied.length)) {
        return { review: 'Unexpected bank offer combination' };
    }
    const offer = snapshot.offers.find(({ id }) => id === applied[0]?.id);
    if (applied.length && !offer) return { review: 'Bank offer was not approved for this order' };
    const reduction = offer?.captureReductionPaise ?? 0;
    if (capturedPaise !== snapshot.expectedPaise - reduction) return { review: 'Captured amount does not match the verified offer' };
    return {
        ...(offer ? { bankOffer: { id: offer.id, type: offer.type, discountPaise: reduction, capturedPaise } } : {}),
    };
};

module.exports = { list, save, tracksRazorpay, snapshotForRazorpay, reconcileRazorpay };
