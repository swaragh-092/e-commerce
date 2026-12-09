import { getAvailableStock } from './availableStock';

export const getActiveVariants = (product) => (
    product?.type !== 'simple' && Array.isArray(product?.variants)
        ? product.variants.filter((variant) => variant?.id && variant.isActive !== false)
        : []
);

export const getDefaultVariant = (product, variants = getActiveVariants(product)) => (
    variants.find(({ id }) => id === product?.defaultVariantId)
    || variants.find((variant) => getAvailableStock(variant, 'stockQty') > 0)
    || variants[0]
    || null
);
