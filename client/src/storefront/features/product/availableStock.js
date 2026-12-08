export const getAvailableStock = (entity, stockKey) => {
    const total = Number(entity?.[stockKey] || 0);
    const reserved = Number(entity?.reservedQty || 0);
    return Math.max(0, total - reserved);
};
