export const getAvailableStock = (entity, stockKey) => {
    if (entity?.unlimitedStock) return Number.POSITIVE_INFINITY;
    if (entity?.downloadEnabled) return 0;
    const total = Number(entity?.[stockKey] || 0);
    const reserved = Number(entity?.reservedQty || 0);
    return Math.max(0, total - reserved);
};

// Only the selected variant can grant a file on a variable product.
export const isDownloadItem = (item) => Boolean(item?.product?.downloadEnabled
    || (item?.variantId ? item.variant?.unlimitedStock : item?.product?.unlimitedStock));

export const isUnavailableDownload = (item) => isDownloadItem(item)
    && !(item.variantId ? item.variant?.unlimitedStock : item.product?.unlimitedStock);
