'use strict';

const AppError = require('../../utils/AppError');

const validatePackageProfiles = (profiles) => {
    if (!Array.isArray(profiles)) throw new AppError('INVALID_SHIPPING_PACKAGES', 400, 'Shipping packages must be a list.');
    if (profiles.length > 50) throw new AppError('INVALID_SHIPPING_PACKAGES', 400, 'A maximum of 50 package types can be configured.');
    const ids = new Set();
    for (const profile of profiles) {
        if (!profile || typeof profile !== 'object' || typeof profile.id !== 'string' || !profile.id.trim() || profile.id.length > 100 || !String(profile.name || '').trim() || String(profile.name).trim().length > 100) {
            throw new AppError('INVALID_SHIPPING_PACKAGES', 400, 'Each package needs an id and name.');
        }
        if (ids.has(profile.id)) throw new AppError('INVALID_SHIPPING_PACKAGES', 400, 'Package ids must be unique.');
        ids.add(profile.id);
        for (const key of ['lengthCm', 'breadthCm', 'heightCm', 'emptyWeightGrams', 'maxItems', 'maxContentsWeightGrams']) {
            if (profile[key] == null || String(profile[key]).trim() === '' || !Number.isFinite(Number(profile[key]))) throw new AppError('INVALID_SHIPPING_PACKAGES', 400, `Package "${profile.name}" needs a valid ${key}.`);
        }
        if (['lengthCm', 'breadthCm', 'heightCm'].some((key) => Number(profile[key]) <= 0.5) ||
            Number(profile.emptyWeightGrams) < 0 || !Number.isSafeInteger(Number(profile.maxItems)) || Number(profile.maxItems) < 1 ||
            Number(profile.maxContentsWeightGrams) <= 0) {
            throw new AppError('INVALID_SHIPPING_PACKAGES', 400, `Package "${profile.name}" has invalid dimensions or capacity.`);
        }
        const hasInner = profile.innerLengthCm != null || profile.innerBreadthCm != null || profile.innerHeightCm != null;
        if (hasInner) {
            for (const key of ['innerLengthCm', 'innerBreadthCm', 'innerHeightCm']) {
                if (!Number.isFinite(Number(profile[key])) || Number(profile[key]) <= 0.5) {
                    throw new AppError('INVALID_SHIPPING_PACKAGES', 400, `Package "${profile.name}" inner dimensions must all be numbers greater than 0.5 cm.`);
                }
            }
            if (Number(profile.innerLengthCm) > Number(profile.lengthCm) ||
                Number(profile.innerBreadthCm) > Number(profile.breadthCm) ||
                Number(profile.innerHeightCm) > Number(profile.heightCm)) {
                throw new AppError('INVALID_SHIPPING_PACKAGES', 400, `Package "${profile.name}" inner dimensions cannot exceed exterior dimensions.`);
            }
        }
        // Legacy per-product fit rules are no longer supported. Planning is
        // proven purely by measured dimensions, weight, volume and item count;
        // any stored fit matrix is dropped so it can never invent a fit,
        // bypass a missing measurement, or override grouping again.
        if (profile.fits != null) delete profile.fits;
    }
    return profiles;
};

const getUsableDimensions = (profile) => {
    const hasInner = profile.innerLengthCm != null && profile.innerBreadthCm != null && profile.innerHeightCm != null &&
        Number(profile.innerLengthCm) > 0.5 && Number(profile.innerBreadthCm) > 0.5 && Number(profile.innerHeightCm) > 0.5;
    const l = hasInner ? Number(profile.innerLengthCm) : Number(profile.lengthCm);
    const b = hasInner ? Number(profile.innerBreadthCm) : Number(profile.breadthCm);
    const h = hasInner ? Number(profile.innerHeightCm) : Number(profile.heightCm);
    return {
        lengthCm: l,
        breadthCm: b,
        heightCm: h,
        volumeCm3: l * b * h,
        sortedSides: [l, b, h].sort((x, y) => x - y),
    };
};

const getItemDimensions = (item) => {
    const rawSides = [item.lengthCm, item.breadthCm, item.heightCm].map(Number);
    const hasValidDims = rawSides.every((s) => Number.isFinite(s) && s > 0.5);
    if (!hasValidDims) {
        return { hasValidDims: false, sortedSides: [], volumeCm3: 0 };
    }
    return {
        hasValidDims: true,
        sortedSides: [...rawSides].sort((x, y) => x - y),
        volumeCm3: rawSides[0] * rawSides[1] * rawSides[2],
    };
};

// Cut each occupied corner out of one free cuboid. The three remainder
// slabs never overlap. This is conservative, not an optimal bin solver.
// Allow only the floating-point error from arithmetic on measured sides.
const fitsSide = (space, side) => side - space <= Number.EPSILON * 16 * Math.max(space, side);

const placeUnits = (spaces, sides, limit, layout = 0) => {
    const [a, b, c] = sides;
    const rotations = [[c,b,a], [c,a,b], [b,c,a], [b,a,c], [a,b,c], [a,c,b]];
    let placed = 0;
    while (placed < limit) {
        const index = spaces.findIndex(([x,y,z]) => fitsSide(x, a) && fitsSide(y, b) && fitsSide(z, c));
        if (index < 0) break;
        const [x,y,z] = spaces.splice(index, 1)[0];
        const candidates = rotations.filter(([u,v,t]) => fitsSide(x,u) && fitsSide(y,v) && fitsSide(z,t))
            .sort(([i,j,k], [u,v,t]) => Math.min(x-i,y-j,z-k) - Math.min(x-u,y-v,z-t));
        const [l,w,h] = candidates[layout % candidates.length];
        for (const slab of [[x,y,z-h], [x,y-w,h], [x-l,w,h]]) {
            if (Math.min(...slab) > 0.5) spaces.push(slab.sort((u,v) => u-v));
        }
        placed++;
    }
    return placed;
};

// Sort tiebreak only: prefer the merchant default box when two candidates
// are otherwise identical. Unknown ids never match, so this is always safe.
const preferDefaultBox = (defaultPackageId) => (idA, idB) => {
    if (!defaultPackageId) return 0;
    if (idA === defaultPackageId && idB !== defaultPackageId) return -1;
    if (idB === defaultPackageId && idA !== defaultPackageId) return 1;
    return 0;
};

const getProfileItemCapacity = (profile, item, weight) => {
    const usable = getUsableDimensions(profile);
    const itemDims = getItemDimensions(item);

    // No guessing: a unit without valid measured dimensions fits no preset box.
    if (!itemDims.hasValidDims) {
        return { fits: false, capacity: 0, fit: null, mixGroup: null };
    }

    const physicallyFits = itemDims.sortedSides.every((side, index) => side <= usable.sortedSides[index]);
    if (!physicallyFits) return { fits: false, capacity: 0, fit: null, mixGroup: null };

    const maxByWeight = Math.floor(Number(profile.maxContentsWeightGrams) / weight);
    const maxByItems = Number(profile.maxItems);

    const capacity = Math.min(maxByWeight, maxByItems);
    if (capacity <= 0) return { fits: false, capacity: 0, fit: null, mixGroup: null };

    return {
        fits: true,
        capacity,
        fit: null,
        mixGroup: item.mixGroup || null,
        usableVolumeCm3: usable.volumeCm3,
        externalVolumeCm3: Number(profile.lengthCm) * Number(profile.breadthCm) * Number(profile.heightCm),
    };
};

const getAvailableInParcel = (parcel, item, weight, itemDims) => {
    const profile = parcel._profile;

    // Same guard as candidate selection: no valid dimensions means no
    // automatic preset-box sharing.
    if (!itemDims.hasValidDims) return 0;

    const usable = getUsableDimensions(profile);
    const physicallyFits = itemDims.sortedSides.every((side, index) => side <= usable.sortedSides[index]);
    if (!physicallyFits) return 0;

    const currentTotalQty = parcel.items.reduce((sum, entry) => sum + Number(entry.quantity), 0);
    const itemsRemaining = parcel._maxItems - currentTotalQty;

    const weightRemaining = Math.floor((parcel._maxContentsWeightGrams - parcel._contentsWeightGrams) / weight);

    return Math.max(0, Math.min(itemsRemaining, weightRemaining));
};

const makeParcel = (profile, mixGroup = null, volumetricDivisor = 5000) => {
    const usable = getUsableDimensions(profile);
    return {
        packageId: profile.id,
        parcelId: '',
        packageName: profile.name,
        lengthCm: Number(profile.lengthCm),
        breadthCm: Number(profile.breadthCm),
        heightCm: Number(profile.heightCm),
        actualWeightGrams: Math.ceil(Number(profile.emptyWeightGrams)),
        volumetricWeightGrams: (Number(profile.lengthCm) * Number(profile.breadthCm) * Number(profile.heightCm) / volumetricDivisor) * 1000,
        chargeableWeightGrams: 0,
        items: [],
        _spaces: [usable.sortedSides],
        _contentsWeightGrams: 0,
        _contentsVolumeCm3: 0,
        _usableVolumeCm3: usable.volumeCm3,
        _mixGroup: mixGroup,
        _maxItems: Number(profile.maxItems),
        _maxContentsWeightGrams: Number(profile.maxContentsWeightGrams),
        _profile: profile,
    };
};

const addToParcel = (parcel, item, quantity, weight, volumeCm3) => {
    const existing = parcel.items.find((entry) => entry.productId === item.productId && (entry.variantId || null) === (item.variantId || null));
    if (existing) existing.quantity += quantity;
    else parcel.items.push({ ...item, quantity });
    parcel._contentsWeightGrams += weight * quantity;
    parcel._contentsVolumeCm3 += (volumeCm3 || 0) * quantity;
    parcel.actualWeightGrams = Math.ceil(Number(parcel._profile.emptyWeightGrams) + parcel._contentsWeightGrams);
    parcel.chargeableWeightGrams = Math.ceil(Math.max(parcel.actualWeightGrams, parcel.volumetricWeightGrams) / 500) * 500;
};

const canProfileHoldParcelItems = (profile, parcel) => {
    const usable = getUsableDimensions(profile);
    const spaces = [usable.sortedSides];
    let totalQty = 0;
    let totalWeight = 0;

    for (const item of parcel.items) {
        const itemDims = getItemDimensions(item);
        // Without valid dimensions a box switch cannot be proven safe.
        if (!itemDims.hasValidDims) return false;
        const physicallyFits = itemDims.sortedSides.every((side, index) => side <= usable.sortedSides[index]);
        if (!physicallyFits) return false;
        if (placeUnits(spaces, itemDims.sortedSides, item.quantity) !== item.quantity) return false;

        totalQty += item.quantity;
        totalWeight += Number(item.weightGrams) * item.quantity;
    }

    if (totalQty > Number(profile.maxItems)) return false;
    if (totalWeight > Number(profile.maxContentsWeightGrams)) return false;

    return true;
};

const fitsCourierDimensions = (parcel, provider) => {
    const sides = [parcel.lengthCm, parcel.breadthCm, parcel.heightCm].map(Number).sort((a,b) => a-b);
    const longest = Number(provider?.maxLengthCm) || 150;
    const limits = [longest, Number(provider?.maxBreadthCm) || longest,
        Number(provider?.maxHeightCm) || longest].sort((a,b) => a-b);
    return sides.every((side, index) => side <= limits[index]);
};

const planParcels = (items, profiles, { volumetricDivisor = 5000, defaultPackageId = null, provider = null } = {}) => {
    validatePackageProfiles(profiles);

    const physicalItems = (items || []).filter((entry) => entry.requiresShipping !== false);
    if (!physicalItems.length) return [];

    const shippingLines = [];
    for (const entry of physicalItems) {
        const weight = Number(entry.weightGrams);
        const quantity = Number(entry.quantity);
        if (!Number.isFinite(weight) || weight <= 0 || !Number.isSafeInteger(quantity) || quantity < 1) {
            throw new AppError('MISSING_PRODUCT_MEASUREMENTS', 400, 'A product is missing a valid weight or quantity. Check its shipping details.');
        }

        const isSeparate = entry.packingMode === 'separate' || entry.product?.packingMode === 'separate';
        const itemDims = getItemDimensions(entry);

        shippingLines.push({
            separate: isSeparate,
            item: entry,
            weight,
            quantity,
            itemDims,
            mixGroup: entry.mixGroup || null,
        });
    }

    // Sort lines by unit volume descending, then weight descending, then productId
    shippingLines.sort((a, b) =>
        b.itemDims.volumeCm3 - a.itemDims.volumeCm3 ||
        b.weight - a.weight ||
        b.quantity - a.quantity ||
        String(a.item.productId).localeCompare(String(b.item.productId))
    );

    const maxBillable = provider ? Math.floor((Number(provider.maxWeightKg) || 20) * 2) * 500 : Infinity;
    const activeProfiles = profiles.filter(profile => profile.enabled !== false &&
        (!provider || fitsCourierDimensions(profile, provider)) &&
        Math.ceil(Number(profile.lengthCm) * Number(profile.breadthCm) * Number(profile.heightCm) /
            volumetricDivisor * 2) * 500 <= maxBillable)
        .map(profile => ({ ...profile, maxContentsWeightGrams: Math.min(
            Number(profile.maxContentsWeightGrams), maxBillable - Number(profile.emptyWeightGrams)) }));
    const allSeparate = shippingLines.every(line => line.separate);
    if (!activeProfiles.length) {
        throw new AppError('SHIPPING_PACKAGE_CATALOG_MISSING', 400, 'No active package types are configured. Enable a measured preset in Shipping → Packaging.');
    }
    const preferDefault = preferDefaultBox(defaultPackageId);

    const runTrial = (targetProfileId = null, fallbackSmallest = true, layout = 0) => {
        const trialParcels = [];
        const groups = new Map();
        for (const line of layout ? [...shippingLines].reverse() : shippingLines) {
            let remaining = line.quantity;
            const group = line.mixGroup?.trim().toLowerCase() || '';
            const open = groups.get(group) || [];
            if (!line.separate) {
                groups.set(group, open);
                for (const parcel of open) {
                    if (!remaining) break;
                    const limit = Math.min(remaining, getAvailableInParcel(parcel, line.item, line.weight, line.itemDims));
                    const count = placeUnits(parcel._spaces, line.itemDims.sortedSides, limit, layout);
                    if (count) addToParcel(parcel, line.item, count, line.weight, line.itemDims.volumeCm3);
                    remaining -= count;
                }
            }
            if (!remaining) continue;
            // 2. Open a new parcel from the measured preset catalog.
            // There is no legacy single-box fallback: every candidate is
            // a merchant-measured preset, so the plan never invents a fit.
            const candidateProfiles = activeProfiles.flatMap((p) => {
                const res = getProfileItemCapacity(p, line.item, line.weight);
                return res.fits ? [{ profile: p, ...res }] : [];
            });

            if (!candidateProfiles.length) {
                return null; // Cannot pack this line in this trial
            }

            let selectedCandidate = null;
            if (targetProfileId) {
                selectedCandidate = candidateProfiles.find((c) => c.profile.id === targetProfileId);
            }

            if (allSeparate) {
                const billable = ({ profile, externalVolumeCm3 }) => Math.ceil(Math.max(
                    line.weight + Number(profile.emptyWeightGrams), externalVolumeCm3 / volumetricDivisor * 1000) / 500) * 500;
                candidateProfiles.sort((a,b) => billable(a) - billable(b) ||
                    a.externalVolumeCm3 - b.externalVolumeCm3 || preferDefault(a.profile.id,b.profile.id));
                selectedCandidate = candidateProfiles[0];
            }
            if (!selectedCandidate) {
                if (fallbackSmallest) {
                    // Smallest volume first; the merchant default box wins
                    // exact ties so the warehouse sees a familiar box.
                    candidateProfiles.sort((a, b) =>
                        a.usableVolumeCm3 - b.usableVolumeCm3 ||
                        Number(a.profile.emptyWeightGrams) - Number(b.profile.emptyWeightGrams) ||
                        preferDefault(a.profile.id, b.profile.id) ||
                        String(a.profile.id).localeCompare(String(b.profile.id))
                    );
                } else {
                    // Largest volume first
                    candidateProfiles.sort((a, b) =>
                        b.usableVolumeCm3 - a.usableVolumeCm3 ||
                        b.capacity - a.capacity ||
                        preferDefault(a.profile.id, b.profile.id) ||
                        String(a.profile.id).localeCompare(String(b.profile.id))
                    );
                }
                selectedCandidate = candidateProfiles[0];
            }

            while (remaining > 0) {
                const limit = line.separate ? 1 : Math.min(remaining, selectedCandidate.capacity);
                const parcelMixGroup = line.mixGroup?.trim() || null;
                const parcel = makeParcel(selectedCandidate.profile, parcelMixGroup, volumetricDivisor);
                const packedQuantity = placeUnits(parcel._spaces, line.itemDims.sortedSides, limit, layout);
                if (!packedQuantity) return null;
                if (!line.separate && packedQuantity < parcel._maxItems) open.push(parcel);
                addToParcel(parcel, line.item, packedQuantity, line.weight, line.itemDims.volumeCm3);
                trialParcels.push(parcel);
                remaining -= packedQuantity;
            }
        }

        // 3. Shrink finished parcels to the smallest eligible preset without increasing parcel count
        for (const parcel of allSeparate ? [] : trialParcels) {
            const smallerCandidates = activeProfiles.filter((p) => {
                const curVol = getUsableDimensions(parcel._profile).volumeCm3;
                const candVol = getUsableDimensions(p).volumeCm3;
                const gross = Number(p.emptyWeightGrams) + parcel._contentsWeightGrams;
                const volumetric = Number(p.lengthCm) * Number(p.breadthCm) * Number(p.heightCm) / volumetricDivisor * 1000;
                const weight = Math.ceil(Math.max(gross, volumetric) / 500) * 500;
                return candVol < curVol && weight <= parcel.chargeableWeightGrams &&
                    canProfileHoldParcelItems(p, parcel);
            }).sort((a, b) =>
                getUsableDimensions(a).volumeCm3 - getUsableDimensions(b).volumeCm3 ||
                Number(a.emptyWeightGrams) - Number(b.emptyWeightGrams) ||
                String(a.id).localeCompare(String(b.id))
            );

            if (smallerCandidates.length) {
                const smaller = smallerCandidates[0];
                const usable = getUsableDimensions(smaller);
                parcel.packageId = smaller.id;
                parcel.packageName = smaller.name;
                parcel.lengthCm = Number(smaller.lengthCm);
                parcel.breadthCm = Number(smaller.breadthCm);
                parcel.heightCm = Number(smaller.heightCm);
                parcel._usableVolumeCm3 = usable.volumeCm3;
                parcel._maxItems = Number(smaller.maxItems);
                parcel._maxContentsWeightGrams = Number(smaller.maxContentsWeightGrams);
                parcel._profile = smaller;
                parcel.actualWeightGrams = Math.ceil(Number(smaller.emptyWeightGrams) + parcel._contentsWeightGrams);
                parcel.volumetricWeightGrams = (Number(smaller.lengthCm) * Number(smaller.breadthCm) * Number(smaller.heightCm) / volumetricDivisor) * 1000;
                parcel.chargeableWeightGrams = Math.ceil(Math.max(parcel.actualWeightGrams, parcel.volumetricWeightGrams) / 500) * 500;
            }
        }

        return trialParcels;
    };

    // Keep only the best feasible trial, comparing priorities lexicographically.
    let bestParcels;
    let bestWeight;
    let bestVolume;
    let bestTare;
    const consider = (parcels) => {
        if (!parcels || (bestParcels && parcels.length > bestParcels.length)) return;
        const weight = parcels.reduce((sum, parcel) => sum + parcel.chargeableWeightGrams, 0);
        const volume = parcels.reduce((sum, p) => sum + p.lengthCm * p.breadthCm * p.heightCm, 0);
        const tare = parcels.reduce((sum, p) => sum + Number(p._profile.emptyWeightGrams), 0);
        if (bestParcels && parcels.length === bestParcels.length &&
            (weight > bestWeight || (weight === bestWeight &&
                (volume > bestVolume || (volume === bestVolume && tare >= bestTare))))) return;
        bestParcels = parcels;
        bestWeight = weight;
        bestVolume = volume;
        bestTare = tare;
    };
    consider(runTrial());
    if (!allSeparate && activeProfiles.length > 1) {
        consider(runTrial(null, false));
        for (const profile of activeProfiles) consider(runTrial(profile.id));
    }

    // Try a bounded set of placements for small mixed orders where a split
    // was proposed. Larger orders stay on the inexpensive path.
    if (bestParcels?.length > 1 && shippingLines.length > 1 &&
        shippingLines.reduce((sum, line) => sum + line.quantity, 0) <= 12 &&
        shippingLines.every(line => !line.separate)) {
        for (let layout = 1; layout <= 6 && bestParcels.length > 1; layout++) {
            consider(runTrial(null, false, layout));
        }
    }

    if (!bestParcels) {
        const firstItem = shippingLines[0]?.item;
        throw new AppError('SHIPPING_PACKAGE_CAPACITY_EXCEEDED', 400, `No configured package is confirmed to fit ${firstItem?.name || 'one of the products'} at the ordered quantity. Check its recorded measurements and the enabled package dimensions and capacity.`, { productId: firstItem?.productId, variantId: firstItem?.variantId || null });
    }

    bestParcels.forEach((parcel, index) => {
        parcel.parcelId = `parcel-${index + 1}`;
        delete parcel._spaces;
        delete parcel._contentsWeightGrams;
        delete parcel._contentsVolumeCm3;
        delete parcel._usableVolumeCm3;
        delete parcel._mixGroup;
        delete parcel._maxItems;
        delete parcel._maxContentsWeightGrams;
        delete parcel._profile;
    });

    return bestParcels;
};

// Extend a parcel one physical unit at a time. Each yielded prefix is a
// complete, independently bookable option for the rate optimizer.
function* parcelOptions(units, start, profile, divisor, provider) {
    const parcel = makeParcel(profile, null, divisor);
    const group = item => item.mixGroup?.trim().toLowerCase() || '';
    const separate = item => item.packingMode === 'separate';
    for (let end = start; end < units.length; end++) {
        const item = units[end];
        if (end > start && (separate(item) || separate(units[start]) || group(item) !== group(units[start]))) break;
        const dims = getItemDimensions(item);
        const weight = Number(item.weightGrams);
        if (!getAvailableInParcel(parcel, item, weight, dims) || !placeUnits(parcel._spaces, dims.sortedSides, 1)) break;
        addToParcel(parcel, item, 1, weight, dims.volumeCm3);
        if (parcel.chargeableWeightGrams > (Number(provider.maxWeightKg) || 20) * 1000) break;
        const option = Object.fromEntries(Object.entries(parcel).filter(([key]) => !key.startsWith('_')));
        option.items = parcel.items.map(line => ({ ...line }));
        yield { end: end + 1, parcel: option };
    }
}

module.exports = { parcelOptions, getProfileItemCapacity, getItemDimensions, planParcels, validatePackageProfiles, fitsCourierDimensions };

