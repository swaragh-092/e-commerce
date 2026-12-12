const toFiniteNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const isSaleActive = (product, referenceDate) => {
  if (!product) return false;

  // Use pre-calculated server flag if available and no specific reference date is provided
  if (product.isSaleActive !== undefined && !referenceDate) {
    return product.isSaleActive;
  }

  if (product.salePrice === null || product.salePrice === undefined || product.salePrice === '') {
    return false;
  }

  const now = referenceDate ? (referenceDate instanceof Date ? referenceDate : new Date(referenceDate)) : new Date();
  if (Number.isNaN(now.getTime())) return false;

  const saleStartAt = product.saleStartAt ? new Date(product.saleStartAt) : null;
  const saleEndAt = product.saleEndAt ? new Date(product.saleEndAt) : null;

  if (saleStartAt && !Number.isNaN(saleStartAt.getTime()) && saleStartAt > now) return false;
  if (saleEndAt && !Number.isNaN(saleEndAt.getTime()) && saleEndAt < now) return false;

  const regularPrice = toFiniteNumber(product.price);
  const salePrice = toFiniteNumber(product.salePrice);

  return regularPrice !== null && salePrice !== null && salePrice < regularPrice;
};

export const getProductBasePrice = (product, referenceDate) => {
  if (!product) return 0;

  // If no override date is provided, trust the server's calculated effectivePrice
  if (!referenceDate && product.effectivePrice !== undefined && product.effectivePrice !== null) {
    return Number(product.effectivePrice);
  }

  const dateToCheck = referenceDate ? (referenceDate instanceof Date ? referenceDate : new Date(referenceDate)) : new Date();
  const regularPrice = toFiniteNumber(product.price) ?? 0;

  return isSaleActive(product, dateToCheck)
    ? toFiniteNumber(product.salePrice) ?? regularPrice
    : regularPrice;
};

export const getVariantPriceAdjustment = (product, variant, referenceDate) => {
  const rawVariantPrice = toFiniteNumber(variant?.price);
  if (rawVariantPrice !== null) {
    return Number((getVariantRegularPrice(product, variant, referenceDate) - (toFiniteNumber(product?.price) ?? 0)).toFixed(2));
  }

  const modifier = toFiniteNumber(variant?.priceModifier);
  if (modifier === null) return 0;

  const basePrice = getProductBasePrice(product, referenceDate);
  const looksLikeLegacyAbsolutePrice = modifier >= 0 && basePrice > 0 && modifier >= basePrice;
  return Number((looksLikeLegacyAbsolutePrice ? modifier - basePrice : modifier).toFixed(2));
};

const getParentDiscountAmount = (product, referenceDate) => {
  if (!isSaleActive(product, referenceDate)) return 0;

  const regularPrice = toFiniteNumber(product?.price);
  const salePrice = toFiniteNumber(product?.salePrice);
  if (regularPrice === null || salePrice === null || salePrice >= regularPrice) return 0;
  return regularPrice - salePrice;
};

const getCanonicalVariantPricing = (product, variant, referenceDate) => {
  if (!variant) {
    const regularPrice = toFiniteNumber(product?.price) ?? 0;
    const unitPrice = getProductBasePrice(product, referenceDate);
    return { regularPrice, unitPrice };
  }

  const serverUnitPrice = toFiniteNumber(variant?.unitPrice);
  const serverRegularPrice = toFiniteNumber(variant?.regularPrice);
  if (!referenceDate && serverUnitPrice !== null && serverRegularPrice !== null) {
    return { regularPrice: serverRegularPrice, unitPrice: serverUnitPrice };
  }

  const rawVariantPrice = toFiniteNumber(variant?.price);
  if (rawVariantPrice === null) {
    const fallback = toFiniteNumber(variant?.unitPrice ?? variant?.effectivePrice)
      ?? getProductBasePrice(product, referenceDate);
    return { regularPrice: fallback, unitPrice: fallback };
  }

  const variantDiscount = Number(variant.variantDiscountPercent);
  if (rawVariantPrice > 0 && variantDiscount > 0 && variantDiscount < 100) {
    const unitPrice = Math.max(0.01, Math.round(Math.round(rawVariantPrice * 100) * (100 - variantDiscount) / 100) / 100);
    return { regularPrice: rawVariantPrice, unitPrice };
  }

  const discountAmount = getParentDiscountAmount(product, referenceDate);
  if (discountAmount <= 0) {
    return { regularPrice: rawVariantPrice, unitPrice: rawVariantPrice };
  }

  if (rawVariantPrice < (toFiniteNumber(product?.price) ?? 0)) {
    return {
      regularPrice: rawVariantPrice + discountAmount,
      unitPrice: rawVariantPrice,
    };
  }

  return {
    regularPrice: rawVariantPrice,
    unitPrice: Math.max(0, rawVariantPrice - discountAmount),
  };
};

export const getListingVariantPricing = (product) => {
  const active = (product.variants ?? []).filter((variant) => variant && variant.isActive !== false);
  const inStock = active.filter((variant) => variant.unlimitedStock || Number(variant.stockQty ?? 0) > Number(variant.reservedQty ?? 0));
  const variants = inStock.length > 0 ? inStock : active;
  if (variants.length === 0) return null;

  const prices = variants.map((variant) => getVariantUnitPrice(product, variant));
  const price = Math.min(...prices);
  const varies = prices.some((amount) => amount !== price);
  const regularPrices = variants.map((variant) => getVariantRegularPrice(product, variant));
  const regularPrice = regularPrices[0];
  const compareAt = !varies && regularPrice > price && regularPrices.every((amount) => amount === regularPrice)
    ? regularPrice
    : null;
  return { price, varies, compareAt };
};

export const getVariantRegularPrice = (product, variant, referenceDate) => {
  const { regularPrice } = getCanonicalVariantPricing(product, variant, referenceDate);
  return Number(regularPrice.toFixed(2));
};

export const getVariantSalePrice = (product, variant, referenceDate) => {
  const canonical = getCanonicalVariantPricing(product, variant, referenceDate);
  if (canonical.unitPrice < canonical.regularPrice) {
    return Number(canonical.unitPrice.toFixed(2));
  }

  const salePrice = toFiniteNumber(product?.salePrice);
  if (salePrice === null) return null;

  return Number((salePrice + getVariantPriceAdjustment(product, variant, referenceDate)).toFixed(2));
};

export const getVariantUnitPrice = (product, variant, referenceDate) => {
  const { unitPrice } = getCanonicalVariantPricing(product, variant, referenceDate);
  return Number(unitPrice.toFixed(2));
};

export const getCartItemUnitPrice = (item, referenceDate) =>
  getVariantUnitPrice(item?.product, item?.variant, referenceDate);

export const getVariantSavingsAmount = (product, variant, referenceDate) => {
  const regularPrice = getVariantRegularPrice(product, variant, referenceDate);
  const currentPrice = getVariantUnitPrice(product, variant, referenceDate);

  if (!Number.isFinite(regularPrice) || !Number.isFinite(currentPrice) || currentPrice >= regularPrice) {
    return 0;
  }

  return Number((regularPrice - currentPrice).toFixed(2));
};

export const getVariantDiscountPercent = (product, variant, referenceDate) => {
  const regularPrice = getVariantRegularPrice(product, variant, referenceDate);
  const currentPrice = getVariantUnitPrice(product, variant, referenceDate);

  if (!Number.isFinite(regularPrice) || regularPrice <= 0 || !Number.isFinite(currentPrice) || currentPrice >= regularPrice) {
    return 0;
  }

  return Math.round(((regularPrice - currentPrice) / regularPrice) * 100);
};

export const getVariantPriceModifierFromInput = (basePrice, inputValue) => {
  const enteredPrice = toFiniteNumber(inputValue);
  if (enteredPrice === null) {
    return 0;
  }

  return Number((enteredPrice - (toFiniteNumber(basePrice) ?? 0)).toFixed(2));
};
