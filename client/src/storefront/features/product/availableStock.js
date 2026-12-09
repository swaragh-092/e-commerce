export const getAvailableStock = (entity, stockKey) => {
    if (entity?.unlimitedStock) return Number.POSITIVE_INFINITY;
    const total = Number(entity?.[stockKey] || 0);
    const reserved = Number(entity?.reservedQty || 0);
    return Math.max(0, total - reserved);
};
