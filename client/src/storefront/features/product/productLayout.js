// The storefront and the designer sample must reserve the same space for the purchase panel.
export function productColumns(layout, allowPanel) {
    switch (layout) {
        case 'gallery-top-details-below': return { media: 12, details: 12 };
        case 'luxury-editorial': return { media: 7, details: 5 };
        case 'editorial': return { media: 6, details: 6 };
        default: return allowPanel ? { media: 5, details: 4, panel: 3 } : { media: 5, details: 7 };
    }
}

export const productTitleSx = {
    fontSize: { xs: '1.25rem', md: '1.5rem' },
    lineHeight: 1.3,
    overflowWrap: 'anywhere',
};
export const productPriceSx = { fontSize: { xs: '1.375rem', md: '1.625rem' }, lineHeight: 1.3 };
