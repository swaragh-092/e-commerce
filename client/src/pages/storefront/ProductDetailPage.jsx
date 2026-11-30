import ReactThemeView, { getThemeConfig } from '../../storefront/themes/ReactThemeView';
import { getReactTheme } from '../../storefront/themes/registry';
import { StorefrontTemplate } from '../../components/storefront/TemplateBlocks';
import ComposedProductTemplate from '../../components/product/ComposedProductTemplate';
import { findBlock, getPageTemplate, getStorefrontDesign, getStorefrontHref } from '../../utils/storefrontDesign';
import { addEnquiryLine } from '../../services/enquiryList';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';
import { getProductBlockPlacement } from '../../utils/productBlockPlacement';
import { DEFAULT_DETAILS_FLOW, getProductDetailsOrder, customDetailKey } from '../../utils/productDetailsOrder';
import ComposedHero from '../../components/storefront/sections/ComposedHero';
import { Fragment, useState, useEffect, useMemo } from 'react';
import { useParams, useLocation, useNavigate, Link as RouterLink } from 'react-router-dom';
import {
    Alert, Box, Breadcrumbs, Button, Chip, Container, Divider, Grid, IconButton, Link, Skeleton, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import CartIcon from '@mui/icons-material/ShoppingCart';
import FlashOnIcon from '@mui/icons-material/FlashOn';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { getProduct, trackProductView } from '../../services/productService';
import PageSEO from '../../components/common/PageSEO';
import ProductImages from '../../components/product/ProductImages';
import VariantSelector from '../../components/product/VariantSelector';
import WishlistButton from '../../components/common/WishlistButton';
import ShareButton from '../../components/common/ShareButton';
import ReviewSection from '../../components/product/ReviewSection';
import DOMPurify from 'dompurify';
import { useCart } from '../../hooks/useCart';
import { useCurrency, useSettings, useFeature, useFeatureVisible, useComponentStyles } from '../../hooks/useSettings';
import { formatSaleDateTime, getCountdownText, getDiscountPercent, getSaleTimingMessage, getSavingsAmount, isEndingSoon } from '../../utils/pricing';
import {
    getVariantDiscountPercent,
    getVariantRegularPrice,
    getVariantSalePrice,
    getVariantSavingsAmount,
    getVariantUnitPrice,
} from '../../utils/variantPricing';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import { formatAttributeValue } from '../../utils/attributePresentation';
import EnquiryModal from '../../components/storefront/EnquiryModal';
import RelatedProducts from '../../components/product/RelatedProducts';
import ProductTabsAccordion from '../../components/storefront/ProductTabsAccordion';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { getStoreName } from '../../utils/store';
import RecentlyViewedSection, { trackRecentlyViewed } from '../../components/storefront/sections/RecentlyViewedSection';
import SectionRenderer from '../../components/storefront/sections/SectionRenderer';
import { getPageSections } from '../../utils/designerSections';
import { buildBreadcrumbJsonLd, buildProductJsonLd } from '../../utils/seo/buildStructuredData';
import { parseSchemaOverride } from '../../utils/seo/schemaOverride';
import { getProductShareImage } from '../../utils/seo/productShareImage';
import { getBadgeChipProps } from '../../utils/componentStyles';
import StorefrontButton from '../../components/storefront/StorefrontButton';

const getAvailableStock = (entity, stockKey) => {
    const total = Number(entity?.[stockKey] || 0);
    const reserved = Number(entity?.reservedQty || 0);
    return Math.max(0, total - reserved);
};

const ProductDetailPage = () => {
    const { slug } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [error, setError] = useState(null);
    const [pendingAction, setPendingAction] = useState(null);
    const [cartMsg, setCartMsg] = useState(null);
    const [qty, setQty] = useState(1);
    const [enquiryOpen, setEnquiryOpen] = useState(false);
    const [visibleReviews, setVisibleReviews] = useState([]);
    const { addItem } = useCart();
    const { formatPrice, currency } = useCurrency();
    const { settings } = useSettings();
    const storeName = getStoreName(settings);
    const cartEnabled    = useFeatureVisible('cart', 'storefront');
    const pricingEnabled = useFeatureVisible('pricing', 'storefront');
    const showPricePreference = useFeature('showPrice');
    const showPrice = pricingEnabled && showPricePreference;
    const wishlistEnabled = useFeature('wishlist');
    const enquiryEnabled = useFeature('enquiry');
    const pp = settings?.productPage || {};
    const designerPreview = isReadOnlyStorefrontPreview || new URLSearchParams(location.search).get('previewMode') === '1';
    const badgeChipStyle = useComponentStyles('badgeChip');
    const badgeChipProps = useMemo(() => getBadgeChipProps(badgeChipStyle), [badgeChipStyle]);
    const themedChipProps = (overrides = {}) => ({
        ...badgeChipProps,
        ...overrides,
        sx: { ...badgeChipProps.sx, ...(overrides.sx || {}) },
    });
    const sales = settings?.sales || {};
    const addToCartLabel = pp.addToCartLabel || 'Add to Cart';
    const buyNowLabel = pp.buyNowLabel || 'Buy Now';
    const showBuyNowButton = pp.showBuyNowButton !== false;
    const imageAlignment = pp.imageAlignment === 'vertical' ? 'vertical' : 'horizontal';
    const design = getStorefrontDesign(settings);
    const designedTemplate = getPageTemplate(design, 'product', product?.id);
    const productDetailsBlock = findBlock(designedTemplate?.blocks, 'product-details', design);
    const editorialDetails = productDetailsBlock?.props?.detailStyle === 'profile';
    const purchaseBlock = findBlock(designedTemplate?.blocks, 'product-purchase', design);
    const reactTheme = getReactTheme(settings);
    const ReactProductPage = reactTheme?.components.ProductPage;
    const isComposedProduct = Boolean(ReactProductPage || (purchaseBlock
        && !findBlock(designedTemplate?.blocks, 'page-content', design)));
    const editorialPurchase = !ReactProductPage && isComposedProduct && purchaseBlock?.props?.purchaseStyle === 'editorial';
    const chosenLayout = (!designerPreview && product?.storefrontLayout) || designedTemplate?.layout;
    const productTemplateLayout = chosenLayout || pp.templateLayout || 'media-left-details-right';
    const isGalleryTopLayout = productTemplateLayout === 'gallery-top-details-below';
    const isStickyPanelLayout = productTemplateLayout === 'sticky-purchase-panel';
    const isLuxuryLayout = productTemplateLayout === 'luxury-editorial';
    const isEditorialLayout = productTemplateLayout === 'editorial';
    const isEditorialProductLayout = isGalleryTopLayout || isLuxuryLayout || isEditorialLayout;
    const productInfo = getPageSections(settings, 'product').find((section) => section.type === 'product-info');
    const orderedDetails = productInfo?.enabled !== false && Array.isArray(productInfo?.detailsBlockOrder);
    const showStickyPurchasePanel = !isComposedProduct && (isStickyPanelLayout
        || (pp.showStickyAddToCart !== false && !isEditorialProductLayout && !orderedDetails));

    // Grid column config per layout variant
    const layoutGrid = isGalleryTopLayout
      ? { media: 12, details: 12, panel: 0, spacing: 4 }
      : isStickyPanelLayout
        ? { media: 5, details: 3, panel: 4, spacing: 4 }
        : isLuxuryLayout
            ? { media: 7, details: 5, panel: 0, spacing: 6 }
            : isEditorialLayout
                ? { media: 6, details: 6, panel: 0, spacing: 5 }
                : { media: 5, details: showStickyPurchasePanel ? 4 : 7, panel: 3, spacing: 4 };
    const showProductTrustBadges = pp.showTrustBadges !== false;
    const showProductRelated = pp.showRelatedProducts !== false;
    const [countdownNow, setCountdownNow] = useState(Date.now());

    useEffect(() => {
        if (sales.showCountdown === false) return undefined;
        const timer = window.setInterval(() => setCountdownNow(Date.now()), 60000);
        return () => window.clearInterval(timer);
    }, [sales.showCountdown]);

    useEffect(() => {
        let current = true;
        setLoading(true);
        setError(null);
        getProduct(slug).then((response) => {
            if (!current) return;
            const nextProduct = response?.data?.product || response?.data || null;
            setProduct(nextProduct);
            setVisibleReviews([]);
            setCartMsg(null);
            if (!nextProduct) {
                setError('Product not found.');
            } else if (!designerPreview && nextProduct.status === 'published' && nextProduct.isEnabled !== false) {
                trackRecentlyViewed(nextProduct);
                void trackProductView(nextProduct.id);
            }
        }).catch((error) => {
            if (!current) return;
            setProduct(null);
            setError(getApiErrorMessage(error, 'Unable to load this product.'));
        }).finally(() => {
            if (current) setLoading(false);
        });
        return () => { current = false; };
    }, [slug, designerPreview, loadAttempt]);

    const activeVariants = useMemo(
        () => (product?.type === 'variable' && Array.isArray(product?.variants) ? product.variants.filter((variant) => variant?.isActive !== false) : []),
        [product]
    );
    const requestedVariant = new URLSearchParams(location.search).get('variant');
    const selectedVariant = activeVariants.find(({ id, sku }) => requestedVariant === String(id) || requestedVariant === String(sku || ''))
        || activeVariants.find((variant) => getAvailableStock(variant, 'stockQty') > 0)
        || activeVariants[0] || null;

    useEffect(() => {
        setQty(1);
    }, [product?.id, selectedVariant?.id]);

    const displayAttributes = useMemo(() => {
        if (!Array.isArray(product?.attributes)) return [];

        const groups = {};
        product.attributes.forEach((attr) => {
            const label = attr.attribute?.name || attr.customName;
            const value = attr.value
                ? formatAttributeValue(attr.value, attr.attribute)
                : attr.customValue;
            if (!label || !value) return;

            if (!groups[label]) {
                groups[label] = {
                    id: attr.id,
                    displayLabel: label,
                    values: new Set(),
                };
            }
            groups[label].values.add(value);
        });

        const selectedOptionsByLabel = {};
        if (selectedVariant?.options) {
            selectedVariant.options.forEach((opt) => {
                const optLabel = opt?.attribute?.name;
                const optValue = opt?.value ? formatAttributeValue(opt.value, opt.attribute) : '';
                if (optLabel && optValue) {
                    selectedOptionsByLabel[optLabel] = optValue;
                }
            });
        }

        return Object.values(groups).map((group) => {
            if (selectedOptionsByLabel[group.displayLabel]) {
                return {
                    id: group.id,
                    displayLabel: group.displayLabel,
                    displayValue: selectedOptionsByLabel[group.displayLabel],
                };
            }

            return {
                id: group.id,
                displayLabel: group.displayLabel,
                displayValue: Array.from(group.values).join(', '),
            };
        });
    }, [product, selectedVariant]);

    if (loading) return (
        <Container maxWidth={false} aria-busy="true" aria-label="Loading product"
            sx={{ maxWidth: { xs: '100%', lg: 1520 }, mx: 'auto', px: { xs: 2, sm: 3, lg: 5 }, py: { xs: 3, md: 5 } }}>
            <Grid
                container
                spacing={{ xs: 3, md: layoutGrid.spacing, lg: layoutGrid.spacing + 1 }}
                alignItems="flex-start"
                direction={isGalleryTopLayout ? 'column' : 'row'}
                sx={isEditorialProductLayout ? {
                    p: { xs: 0, md: 3 },
                    borderRadius: 4,
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'background.paper',
                    boxShadow: '0 24px 70px rgba(15, 23, 42, 0.08)',
                } : undefined}
            >
                <Grid item xs={12} md={layoutGrid.media}>
                    <Skeleton variant="rounded" sx={{ width: '100%', aspectRatio: isGalleryTopLayout ? '16/7' : '1', borderRadius: 2 }} />
                    <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
                        {[...Array(4)].map((_, i) => <Skeleton key={i} variant="rounded" width={64} height={64} />)}
                    </Box>
                </Grid>
                <Grid item xs={12} md={layoutGrid.details || 12} sx={isGalleryTopLayout ? { maxWidth: 720, mx: 'auto' } : undefined}>
                    <Skeleton width="40%" height={20} sx={{ mb: 1.5 }} />
                    <Skeleton width="85%" height={40} sx={{ mb: 1 }} />
                    <Skeleton width="60%" height={40} sx={{ mb: 2.5 }} />
                    <Box sx={{ display: 'flex', gap: 1, mb: 2.5 }}>
                        <Skeleton variant="rounded" width={80} height={28} />
                        <Skeleton variant="rounded" width={100} height={28} />
                    </Box>
                    <Skeleton width="50%" height={48} sx={{ mb: 3 }} />
                    <Skeleton width="100%" height={20} sx={{ mb: 1 }} />
                    <Skeleton width="90%" height={20} sx={{ mb: 1 }} />
                    <Skeleton width="70%" height={20} />
                </Grid>
                <Grid item xs={12} md={layoutGrid.panel || 3} sx={{ display: showStickyPurchasePanel && layoutGrid.panel ? { xs: 'none', md: 'block' } : 'none' }}>
                    <Skeleton variant="rounded" sx={{ width: '100%', height: 320, borderRadius: 2 }} />
                </Grid>
            </Grid>
        </Container>
    );
    if (error || !product) {
        return (
            <Container maxWidth="sm" sx={{ py: { xs: 6, md: 10 } }}>
                <Alert severity="error" sx={{ mb: 3 }}>
                    {error || 'Product not found.'}
                </Alert>
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                    <Button variant="contained" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>
                        Try Again
                    </Button>
                    <Button component={RouterLink} to="/products" variant="outlined">
                        Back to Products
                    </Button>
                </Box>
            </Container>
        );
    }

    const currentPrice = getVariantUnitPrice(product, selectedVariant);
    const regularPrice = getVariantRegularPrice(product, selectedVariant);
    const upcomingSalePrice = getVariantSalePrice(product, selectedVariant);
    const productHasSale = product.isSaleActive ?? (product.salePrice && parseFloat(product.salePrice) < parseFloat(product.price));
    const isScheduledSale = product.saleStatus === 'scheduled';
    const discountPercent = selectedVariant
        ? getVariantDiscountPercent(product, selectedVariant)
        : (product.discountPercent || getDiscountPercent(product));
    const savingsAmount = selectedVariant
        ? getVariantSavingsAmount(product, selectedVariant)
        : (product.savingsAmount || getSavingsAmount(product));
    const saleTiming = sales.showSaleTiming !== false ? getSaleTimingMessage(product) : null;
    const hasSale = productHasSale && currentPrice < regularPrice;
    const resolvedLabel = product.saleLabelResolved;
    const showLabelSetting = sales.showSaleLabel !== false;
    let saleLabelText = null;
    let saleLabelColor = hasSale ? 'error' : 'warning';

    if ((hasSale || isScheduledSale) && showLabelSetting) {
        if (resolvedLabel && resolvedLabel.name) {
            saleLabelText = resolvedLabel.name;
            if (resolvedLabel.color) {
                saleLabelColor = resolvedLabel.color;
            }
        } else if (product.saleLabel) {
            saleLabelText = product.saleLabel;
        } else if (sales.defaultSaleLabel) {
            saleLabelText = sales.defaultSaleLabel;
        }
    }

    const countdownText = sales.showCountdown === false ? null : (isScheduledSale
        ? getCountdownText(product.saleStartAt, 'Starts in ')
        : hasSale
            ? getCountdownText(product.saleEndAt, 'Ends in ')
            : null);

    const showDiscountPercent = sales.showDiscountPercent !== false;
    const showSavingsAmount = sales.showSavingsAmount !== false;
    const endingSoon = hasSale && sales.showCountdown !== false && isEndingSoon(product.saleEndAt, sales.endingSoonHours);
    const maxStock = selectedVariant
        ? getAvailableStock(selectedVariant, 'stockQty')
        : product.type === 'variable'
            ? activeVariants.reduce((total, variant) => total + getAvailableStock(variant, 'stockQty'), 0)
            : getAvailableStock(product, 'quantity');
    const stockAvailable = maxStock > 0;
    const selectedVariantLabel = selectedVariant ? getVariantOptionLabel(selectedVariant) : '';
    const displaySku = selectedVariant?.sku || product.sku;
    const displayUnit = product.unit ? String(product.unit).trim() : '';
    const canonicalBaseUrl = settings?.seo?.canonicalBaseUrl;
    const canonicalPath = `/products/${product.slug || slug}`;
    const base = String(canonicalBaseUrl || '').trim() || window.location.origin;
    let resolvedPageUrl = new URL(canonicalPath, window.location.origin).toString();
    try {
        resolvedPageUrl = new URL(canonicalPath, base).toString();
    } catch (_) {
        // Keep the browser-origin fallback when the configured canonical URL is invalid.
    }

    const productJsonLd = buildProductJsonLd({
        product,
        selectedVariant,
        currentPrice,
        currency,
        stockAvailable,
        displaySku,
        pageUrl: resolvedPageUrl,
        canonicalBaseUrl,
        visibleReviews,
    });

    const breadcrumbStructuredData = buildBreadcrumbJsonLd({
        items: [
            { name: 'Home', url: '/' },
            { name: 'Products', url: '/products' },
            { name: product.name },
        ],
        canonicalBaseUrl,
        pageUrl: resolvedPageUrl,
    });

    const showBreadcrumbs = pp.showBreadcrumbs !== false;
    const customSchema = parseSchemaOverride(product.schemaOverride, 'product');
    const productStructuredData = [customSchema || productJsonLd, showBreadcrumbs ? breadcrumbStructuredData : null].filter(Boolean);

    const hasVariants = product.type === 'variable';
    const enquiryListActions = enquiryEnabled && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
            <Button disabled={isReadOnlyStorefrontPreview || (hasVariants && !selectedVariant)} onClick={() => {
                try {
                    addEnquiryLine(product, selectedVariant, qty);
                    setCartMsg({ type: 'success', text: 'Added to your enquiry list.' });
                } catch (error) {
                    setCartMsg({ type: 'error', text: error?.name === 'Error' ? error.message : 'This browser could not save the enquiry list.' });
                }
            }}>Add to enquiry list</Button>
            <Button component={RouterLink} to="/enquiry-list">View enquiry list</Button>
        </Box>
    );

    const handleVariantSelect = (variant) => {
        const variantKey = variant?.sku || variant?.id;
        if (!variantKey) return;
        const params = new URLSearchParams(location.search);
        params.set('variant', String(variantKey));
        navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true, state: location.state });
    };

    const addSelectedItemToCart = async (action) => {
        if (hasVariants && !selectedVariant) {
            setCartMsg({ type: 'error', text: 'Please select an option before adding to cart.' });
            return false;
        }
        setPendingAction(action);
        setCartMsg(null);
        try {
            await addItem(product.id, Math.min(qty, maxStock), selectedVariant?.id || null);
            return true;
        } catch (err) {
            setCartMsg({ type: 'error', text: err?.response?.data?.error?.message || err?.response?.data?.message || 'Failed to add to cart' });
            return false;
        } finally {
            setPendingAction(null);
        }
    };

    const handleAddToCart = async () => {
        const added = await addSelectedItemToCart('cart');
        if (added) {
            setCartMsg({ type: 'success', text: 'Added to cart!' });
        }
    };

    const handleBuyNow = async () => {
        if (!stockAvailable) {
            return;
        }
        if (hasVariants && !selectedVariant) {
            setCartMsg({ type: 'error', text: 'Please select an option before checkout.' });
            return;
        }

        navigate('/checkout', {
            state: {
                fromBuyNow: true,
                buyNowItem: {
                    productId: product.id,
                    variantId: selectedVariant?.id || null,
                    quantity: Math.min(qty, maxStock),
                    requiresShipping: product.requiresShipping,
                    product: {
                        id: product.id,
                        name: product.name,
                        slug: product.slug,
                        price: product.price,
                        salePrice: product.salePrice,
                        effectivePrice: product.effectivePrice,
                        saleStartAt: product.saleStartAt,
                        saleEndAt: product.saleEndAt,
                        images: product.images,
                        requiresShipping: product.requiresShipping,
                    },
                    variant: selectedVariant
                        ? {
                            ...selectedVariant,
                            unitPrice: currentPrice,
                            optionLabel: selectedVariantLabel,
                            stockQty: Number(selectedVariant.stockQty || 0),
                        }
                        : null,
                },
            },
        });
    };

    const purchaseTrustBadges = showProductTrustBadges && <>
        <Divider sx={{ my: 2 }} />
        <Box sx={{ display: 'grid', gap: 1 }}>
            {[
                ['Delivery', 'Fast dispatch after confirmation'],
                ['Payment', 'Secure transaction'],
                ['Support', 'Order updates available'],
            ].map(([label, value]) => (
                <Box key={label} sx={{ display: 'grid', gridTemplateColumns: '82px 1fr', gap: 1 }}>
                    <Typography variant="caption" color="text.secondary">{label}</Typography>
                    <Typography variant="caption" fontWeight={700}>{value}</Typography>
                </Box>
            ))}
        </Box>
    </>;

    const renderProductBlocks = (placement) => getPageSections(settings, 'product')
        .filter((section) => section.type === 'product-info' && section.enabled !== false)
        .map((section) => {
            const heroBlocks = (section.heroBlocks || []).filter((block) => getProductBlockPlacement(block) === placement);
            if (!heroBlocks.length && !designerPreview) return null;
            return (
                <Box key={section.id} sx={{ display: {
                    xs: section.hideOnMobile ? 'none' : 'block',
                    md: section.hideOnDesktop ? 'none' : 'block',
                } }}>
                    {designerPreview && (section.heroBlocks?.length || 0) < 12 && <button type="button" hidden data-store-add-block={placement}
                        data-store-owner={section.id}>Add block here</button>}
                    {heroBlocks.length > 0 && <ComposedHero embedded section={{ ...section, heroBlocks }}
                        insertionPlacement={designerPreview && section.heroBlocks.length < 12 ? placement : undefined}
                        product={{ ...product, selectedVariant, storefrontAvailability: stockAvailable,
                            storefrontShipsFrom: storeName, storefrontShipping: settings?.shipping }} />}
                </Box>
            );
        });

    const content = {
        title: <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, mb: 1.5 }}>
             <Typography variant="h2" component="h1" fontWeight={editorialPurchase ? 600 : 900} sx={{ fontSize: { xs: '2.1rem', md: '2.6rem', lg: '3rem' }, lineHeight: 1.1 }}>
                 {product.name}
             </Typography>
             <Box sx={{ display: 'flex', gap: 1 }}>
                 {wishlistEnabled && (
                     <WishlistButton productId={product.id} variantId={selectedVariant?.id || null} />
                 )}
                 <ShareButton
                     title={product.name}
                     text={product.shortDescription}
                     url={window.location.href}
                      image={getProductShareImage(product)}
                  />
              </Box>
          </Box>,

        metadata: <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 2.5 }}>
             {pp.showStockBadge !== false && (
                 <Chip
                     {...themedChipProps({
                         label: stockAvailable ? 'In Stock' : 'Out of Stock',
                         color: stockAvailable ? 'success' : 'default',
                         sx: { fontWeight: 800 },
                     })}
                 />
             )}
             {pp.showSKU !== false && displaySku && (
                 <Chip {...themedChipProps({ label: `SKU: ${displaySku}`, variant: "outlined" })} />
             )}
             {displayUnit && (
                 <Chip {...themedChipProps({ label: `Unit: ${displayUnit}`, variant: "outlined" })} />
             )}
             {selectedVariantLabel && (
                 <Chip {...themedChipProps({ label: `Selected: ${selectedVariantLabel}`, variant: "outlined" })} />
             )}
          </Box>,

        price: <>{showPrice && (
             <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 2, mb: 2.5, flexWrap: 'wrap' }}>
                 {hasSale ? (
                     <>
                         <Typography variant="h3" component="div" color="primary" fontWeight={900} sx={{ fontSize: { xs: '2rem', lg: '2.4rem' } }}>{formatPrice(currentPrice)}</Typography>
                         <Typography variant="h6" color="text.secondary" sx={{ textDecoration: 'line-through' }}>
                             {formatPrice(regularPrice)}
                         </Typography>
                     </>
                 ) : (
                     <Typography variant="h3" component="div" fontWeight={900} sx={{ fontSize: { xs: '2rem', lg: '2.4rem' } }}>{formatPrice(currentPrice)}</Typography>
                 )}
                 {pricingEnabled && hasSale && showDiscountPercent && discountPercent > 0 && <Chip {...themedChipProps({ label: `${discountPercent}% OFF`, color: "error" })} />}
                 {pricingEnabled && isScheduledSale && <Chip {...themedChipProps({ label: "Sale Starts Soon", color: "warning" })} />}
                 {pricingEnabled && endingSoon && <Chip {...themedChipProps({ label: "Ending Soon", color: "warning", variant: "outlined" })} />}
             </Box>
         )}
         {showPrice && displayUnit && (
             <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                 Price per {displayUnit}
             </Typography>
         )}

         {pricingEnabled && (hasSale || isScheduledSale) && (
             <Box
                 sx={{
                     mb: 3,
                     p: 2,
                     borderRadius: 2.5,
                     border: '1px solid',
                     borderColor: hasSale ? 'error.light' : 'warning.light',
                     bgcolor: hasSale ? 'error.50' : 'warning.50',
                     boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.06)',
                 }}
             >
                 <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
                     {saleLabelText && (
                         <Chip
                             {...themedChipProps({
                                 label: saleLabelText,
                                 sx: {
                                     bgcolor: saleLabelColor.startsWith('#') ? saleLabelColor : undefined,
                                     color: saleLabelColor.startsWith('#') ? '#fff' : undefined,
                                     fontWeight: 700,
                                 },
                                 color: !saleLabelColor.startsWith('#') ? saleLabelColor : undefined,
                             })}
                         />
                     )}
                     {showDiscountPercent && (hasSale ? discountPercent > 0 : isScheduledSale) && (
                         <Chip
                             {...themedChipProps({
                                 label: hasSale ? `${discountPercent}% OFF` : 'Starts Soon',
                                 color: hasSale ? 'error' : 'warning',
                                 variant: "outlined",
                             })}
                         />
                     )}
                     {saleTiming && <Chip {...themedChipProps({ label: saleTiming, variant: "outlined" })} />}
                     {countdownText && <Chip key={countdownNow} {...themedChipProps({ label: countdownText, color: hasSale ? 'error' : 'warning', variant: "filled" })} />}
                 </Box>

                 {hasSale && showSavingsAmount && (
                     <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                         You save <strong>{formatPrice(savingsAmount)}</strong> on this product.
                     </Typography>
                 )}

                 {isScheduledSale && upcomingSalePrice !== null && (
                     <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                         Upcoming sale price: <strong>{formatPrice(upcomingSalePrice)}</strong>
                     </Typography>
                 )}

                 {countdownText && (
                     <Typography variant="body2" color={hasSale ? 'error.main' : 'warning.dark'} sx={{ mb: 0.5, fontWeight: 700 }}>
                         {countdownText}
                     </Typography>
                 )}

                 {sales.showSaleTiming !== false && product.saleStartAt && (
                     <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                         Starts: {formatSaleDateTime(product.saleStartAt)}
                     </Typography>
                 )}
                 {sales.showSaleTiming !== false && product.saleEndAt && (
                     <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                         Ends: {formatSaleDateTime(product.saleEndAt)}
                     </Typography>
                 )}
             </Box>
          )}</>,

        summary: <Typography variant="body1" color="text.secondary" paragraph sx={{ lineHeight: 1.75, mb: 3 }}>
             {product.shortDescription}
          </Typography>,

        'before-options': (!orderedDetails || isComposedProduct) && renderProductBlocks('before-options'),

        variants: activeVariants.length > 0 && (
             <VariantSelector
                 variants={activeVariants}
                 selectedVariantId={selectedVariant?.id}
                 onSelect={handleVariantSelect}
             />
          ),

        purchase: <Box sx={{ display: { xs: 'block', md: showStickyPurchasePanel ? 'none' : 'block' }, mb: 4, mt: 3 }}>
             {cartMsg && (
                 <Alert severity={cartMsg.type} sx={{ mb: 1 }}>
                     {cartMsg.text}
                 </Alert>
             )}
             {cartEnabled && (
                 <Box
                     sx={{
                         display: 'flex',
                         flexDirection: 'column',
                         gap: 1.5,
                         p: 2,
                         borderRadius: 2.5,
                         border: '1px solid',
                         borderColor: 'divider',
                         bgcolor: 'action.hover',
                     }}
                 >
                     {/* Quantity stepper — only show when in stock */}
                     {stockAvailable && (
                         <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                             <Typography variant="body2" color="text.secondary" sx={{ minWidth: 60 }}>Qty:</Typography>
                             <Box
                                 sx={{
                                     display: 'inline-flex',
                                     alignItems: 'center',
                                     border: '1px solid',
                                     borderColor: 'divider',
                                     borderRadius: 2,
                                     overflow: 'hidden',
                                 }}
                             >
                                 <IconButton
                                     size="small"
                                     onClick={() => setQty((q) => Math.max(1, q - 1))}
                                     disabled={qty <= 1 || pendingAction !== null}
                                     sx={{ borderRadius: 0, px: 1.5, py: 0.75 }}
                                     aria-label="Decrease quantity"
                                 >
                                     <RemoveIcon fontSize="small" />
                                 </IconButton>
                                 <Typography
                                     variant="body1"
                                     fontWeight={600}
                                     sx={{ px: 2.5, minWidth: 40, textAlign: 'center', userSelect: 'none' }}
                                 >
                                     {qty}
                                 </Typography>
                                 <IconButton
                                     size="small"
                                     onClick={() => setQty((q) => Math.min(q + 1, maxStock))}
                                     disabled={pendingAction !== null || qty >= maxStock}
                                     sx={{ borderRadius: 0, px: 1.5, py: 0.75 }}
                                     aria-label="Increase quantity"
                                 >
                                     <AddIcon fontSize="small" />
                                 </IconButton>
                             </Box>
                         </Box>
                     )}

                     <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: showBuyNowButton ? { xs: '1fr', sm: '1fr 1fr' } : '1fr' }}>
                         <Button
                             variant="contained"
                             size="large"
                             fullWidth
                             startIcon={<CartIcon />}
                             disabled={!stockAvailable || pendingAction !== null}
                             onClick={handleAddToCart}
                             sx={{ py: 1.55, fontSize: '1.05rem', borderRadius: 2, fontWeight: 900 }}
                         >
                             {pendingAction === 'cart' ? 'Adding...' : stockAvailable ? addToCartLabel : 'Out of Stock'}
                         </Button>
                         {showBuyNowButton && (
                             <StorefrontButton
                                 role="primary"
                                 appearance="outlined"
                                 size="large"
                                 fullWidth
                                 startIcon={<FlashOnIcon />}
                                 disabled={!stockAvailable || pendingAction !== null}
                                 onClick={handleBuyNow}
                                 sx={{ py: 1.55, fontSize: '1.05rem', borderRadius: 2, fontWeight: 900 }}
                             >
                                 {pendingAction === 'buyNow' ? 'Redirecting...' : stockAvailable ? buyNowLabel : 'Out of Stock'}
                             </StorefrontButton>
                         )}
                     </Box>
                 </Box>
             )}
             {enquiryEnabled && (
                 <Button
                     variant="outlined"
                     color="secondary"
                     fullWidth
                     startIcon={<HelpOutlineIcon />}
                     onClick={() => setEnquiryOpen(true)}
                     sx={{ py: 1.5, fontSize: '1.1rem', mt: cartEnabled ? 1.5 : 0 }}
                 >
                     Enquire Now
                 </Button>
             )}
             {!showStickyPurchasePanel && purchaseTrustBadges}
             {enquiryListActions}
          </Box>,

        'before-specifications': (!orderedDetails || isComposedProduct) && renderProductBlocks('before-specifications'),

        specifications: displayAttributes.length > 0 && (
             <>
                 <Typography variant="h6" component="h2" fontWeight={900} gutterBottom>{editorialDetails ? 'Characteristics' : 'Specifications'}</Typography>
                 <Box sx={{ display: 'grid', gap: 1.25 }}>
                     {displayAttributes.map((attributeRow) => {
                         const label = attributeRow.displayLabel;
                         const value = attributeRow.displayValue;
                         if (!label || !value) {
                             return null;
                         }

                         return (
                             <Box
                                 key={attributeRow.id}
                                 sx={{
                                     display: 'grid',
                                     gridTemplateColumns: { xs: '1fr', sm: '180px 1fr' },
                                     gap: 1,
                                     py: 1,
                                     borderBottom: '1px solid',
                                     borderColor: 'divider',
                                 }}
                             >
                                 <Typography variant="body2" color="text.secondary">{label}</Typography>
                                 <Typography variant="body2" fontWeight={500}>{value}</Typography>
                             </Box>
                         );
                     })}
                 </Box>
             </>
          ),


        description: product.description && (
             <>
                 <Typography variant="h6" component="h2" fontWeight={900} sx={{ mt: editorialDetails ? 0 : 4 }} gutterBottom>
                     {(isComposedProduct && productDetailsBlock?.props?.title) || (editorialDetails ? 'Description' : 'Product Details')}
                 </Typography>
                 <Box dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(product.description || '') }} sx={{ typography: 'body2', color: 'text.secondary', '& p': { mt: 0, mb: 2 } }} />
             </>
          ),

        'after-details': (!orderedDetails || isComposedProduct) && renderProductBlocks('after-details'),
    };
    const renderLegacyDetails = () => {
        const order = orderedDetails ? getProductDetailsOrder(productInfo) : DEFAULT_DETAILS_FLOW;
        const custom = new Map((productInfo?.heroBlocks || []).map((block) => [customDetailKey(block.id), block]));
        const canInsert = orderedDetails && designerPreview && (custom.size < 12);
        const insertAfter = (key) => canInsert && <button type="button" hidden data-store-add-block="details-order"
            data-store-owner={productInfo.id} data-store-anchor={key}>Add block here</button>;
        return <>{insertAfter()}{order.map((key) => {
            const block = custom.get(key);
            if (orderedDetails && block) return <Box key={key} sx={{ display: {
                xs: productInfo.hideOnMobile ? 'none' : 'block', md: productInfo.hideOnDesktop ? 'none' : 'block',
            } }}><ComposedHero embedded section={{ ...productInfo, heroBlocks: [block] }}
                product={{ ...product, selectedVariant, storefrontAvailability: stockAvailable,
                    storefrontShipsFrom: storeName, storefrontShipping: settings?.shipping }} />{insertAfter(key)}</Box>;
            const node = content[key];
            if (designerPreview && node && productInfo && productInfo.enabled !== false && !key.includes('-')) {
                return <Fragment key={key}><Box data-store-owner={productInfo.id} data-store-block={`builtin:${key}`} sx={{ display: 'flow-root' }}>{node}</Box>{insertAfter(key)}</Fragment>;
            }
            return <Fragment key={key}>{node}</Fragment>;
        })}</>;
    };
    const pageSeo = (
        <PageSEO
            title={product.metaTitle || product.name}
            description={product.metaDescription || product.shortDescription}
            image={getProductShareImage(product)}
            type="product"
            url={resolvedPageUrl}
            structuredData={productStructuredData}
        />
    );

    const breadcrumbs = showBreadcrumbs && (
        <Breadcrumbs aria-label="Product breadcrumbs" sx={{ mb: editorialPurchase ? 0 : 2 }}>
            <Link component={RouterLink} to="/" color="inherit" underline="hover">Home</Link>
            <Link component={RouterLink} to="/products" color="inherit" underline="hover">Products</Link>
            {editorialPurchase && product.categories?.at(-1)?.slug && <Link component={RouterLink}
                to={`/products?category=${encodeURIComponent(product.categories.at(-1).slug)}`} color="inherit" underline="hover">
                {product.categories.at(-1).name}
            </Link>}
            <Typography color="text.primary" aria-current="page">{product.name}</Typography>
        </Breadcrumbs>
    );

    const productMedia = (
        <ProductImages
            images={product.images}
            variantImages={selectedVariant?.images || []}
            selectedVariantId={selectedVariant?.id}
            thumbnailAlignment={isGalleryTopLayout ? 'horizontal' : imageAlignment}
            productName={product.name}
            mediaFit={findBlock(designedTemplate?.blocks, 'product-media', design)?.props?.mediaFit}
            wideGallery={isGalleryTopLayout}
        />
    );

    const productExtras = (
        <>
            {Array.isArray(product.tabs) && product.tabs.length > 0 && (
                <ProductTabsAccordion
                    productId={product.id}
                    tabs={product.tabs}
                />
            )}

            {product.tags?.length > 0 && (
                <Box sx={{ mt: 3, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    {product.tags.map(t => <Chip key={t.id} label={t.name} size="small" variant="outlined" component={RouterLink} to={`/tags/${encodeURIComponent(t.slug)}`} clickable />)}
                </Box>
            )}
        </>
    );

    const productReviews = (
        <ReviewSection
            slug={product.slug}
            productId={product.id}
            onVisibleReviewsChange={setVisibleReviews}
        />
    );

    const productSections = getPageSections(settings, 'product');
    const productRelated = (
        <>
            {showProductRelated && <RelatedProducts productId={product.id} editorial={editorialPurchase} />}
            {editorialPurchase && pp.showRecentlyViewed !== false && !productSections.some(({ type }) => type === 'recently-viewed') && (
                <RecentlyViewedSection excludeProductId={product.id} mode={designerPreview ? 'preview' : 'live'} />
            )}
            {productSections
                .filter((section) => section.enabled !== false && (
                    section.type === 'composed-hero' ||
                    (section.type === 'recently-viewed' && pp.showRecentlyViewed !== false)
                ))
                .map((section) => (
                    <Box key={`${product.id}-${section.id}`} sx={{ display: { xs: section.hideOnMobile ? 'none' : 'block', md: section.hideOnDesktop ? 'none' : 'block' } }}>
                        <SectionRenderer section={section} mode={designerPreview ? 'preview' : 'live'} data={{ excludeProductId: product.id, product: { ...product, selectedVariant, storefrontAvailability: stockAvailable, storefrontShipsFrom: storeName, storefrontShipping: settings?.shipping } }} />
                    </Box>
                ))}
        </>
    );

    const enquiryModal = (
        <EnquiryModal
            open={enquiryOpen}
            onClose={() => setEnquiryOpen(false)}
            product={{ ...product, selectedVariant }}
        />
    );

    if (isComposedProduct) {
        const returnPath = getStorefrontHref(location.state?.fromCatalog);
        const backTo = returnPath && /^\/(products|search|category\/[^/?#]+)(?:[?#]|$)/.test(returnPath) ? returnPath : '/products';
        const backLabel = backTo.startsWith('/search') ? 'Back to search results' : 'Back to products';
        const highlightAttributes = editorialDetails ? displayAttributes.filter(({ displayLabel, displayValue }) => displayLabel && displayValue).slice(0, 6) : [];
        const slots = {
            'product-media': productMedia,
            'product-summary': <>
                {editorialPurchase && product.categories?.at(-1)?.name && (
                    <Typography variant="overline" color="secondary.main" fontWeight={800} sx={{ letterSpacing: '.12em' }}>
                        {product.categories.at(-1).name}
                    </Typography>
                )}
                {content.title}{content.metadata}{content.summary}
            </>,
            'product-purchase': editorialPurchase
                ? <Box sx={{ borderTop: '1px solid', borderColor: 'divider', mt: 2, pt: 2 }}>
                    {content['before-options']}
                    {product.type === 'variable' && <Box sx={{ mb: 2, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: '12px',
                        bgcolor: 'var(--editorial-accent-background, #f1f8f7)' }}>
                        <Typography component="h2" variant="subtitle1" fontWeight={700} sx={{ mb: 1 }}>Select your options</Typography>
                        {content.variants || <Typography variant="body2" color="text.secondary">No product options are currently available. Contact the store for availability.</Typography>}
                    </Box>}
                    {content.price}
                    {content.purchase}
                </Box>
                : <>{content['before-options']}{content.variants}{content.price}{content.purchase}</>,
            'product-details': <>
                {content['before-specifications']}
                {highlightAttributes.length > 0 && <section className="editorial-product-highlights" aria-label="At a glance">
                    <Typography component="h2" variant="subtitle1">At a glance</Typography>
                    <dl>{highlightAttributes.map(({ id, displayLabel, displayValue }) => (
                        <div key={id}><dt>{displayLabel}</dt><dd>{displayValue}</dd></div>
                    ))}</dl>
                </section>}
                {editorialDetails ? <div className="editorial-product-information">
                    {content.specifications && <section>{content.specifications}</section>}
                    {content.description && <section>{content.description}</section>}
                </div> : <>{content.specifications}{content.description}</>}
                {content['after-details']}{productExtras}
            </>,
            'product-reviews': productReviews,
            'product-related': productRelated,
        };
        return (
            <Box className={editorialPurchase ? 'editorial-product-page' : undefined}>
                {pageSeo}
                {(breadcrumbs || editorialPurchase) && <Container maxWidth={false} sx={{
                    maxWidth: 1288, pt: 1.5, display: 'flex', gap: 1, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap',
                }}>
                    {breadcrumbs}
                    {editorialPurchase && <Button component={RouterLink} to={backTo} variant="outlined">← {backLabel}</Button>}
                </Container>}
                {ReactProductPage ? (
                    <ReactThemeView theme={reactTheme} View={ReactProductPage} configuration={getThemeConfig(reactTheme, settings)}
                        product={{ id: product.id, slug: product.slug, title: product.name }}
                        slots={{
                            gallery: slots['product-media'], summary: slots['product-summary'], purchase: slots['product-purchase'],
                            details: slots['product-details'], reviews: slots['product-reviews'], recommendations: slots['product-related'],
                        }}
                        fallback={<Container>{Object.entries(slots).map(([name, node]) => <Box key={name}>{node}</Box>)}</Container>}
                    />
                ) : <ComposedProductTemplate template={designedTemplate} document={design} layout={chosenLayout} slots={slots} />}
                {enquiryModal}
            </Box>
        );
    }

    return (
        <StorefrontTemplate page="product" recordId={product.id}>
        <Container
            data-product-layout={productTemplateLayout}
            maxWidth={false}
            sx={{
                maxWidth: { xs: '100%', lg: 1520 },
                mx: 'auto',
                px: { xs: 2, sm: 3, lg: 5 },
                py: { xs: 3, md: 5 },
            }}
        >
            {pageSeo}
            {breadcrumbs}
            <Grid
                container
                spacing={{ xs: 3, md: layoutGrid.spacing, lg: layoutGrid.spacing + 1 }}
                alignItems="flex-start"
                direction={isGalleryTopLayout ? 'column' : 'row'}
                sx={isEditorialProductLayout ? {
                    p: { xs: 0, md: 3 },
                    borderRadius: 4,
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: isLuxuryLayout ? 'color-mix(in srgb, var(--store-color-paper, #fff) 92%, #b88a50)' : 'background.paper',
                    boxShadow: '0 24px 70px rgba(15, 23, 42, 0.08)',
                } : undefined}
            >
                <Grid item xs={12} md={layoutGrid.media} sx={{
                    ...(isGalleryTopLayout && { maxWidth: { md: 900 }, mx: 'auto', width: '100%' }),
                    ...(isEditorialLayout && { order: { md: 1 } }),
                }}>
                    <Box sx={{ position: isGalleryTopLayout ? 'static' : { md: 'sticky' }, top: { md: 96 } }}>
                        {productMedia}
                    </Box>
                </Grid>

                <Grid item xs={12} md={layoutGrid.details} sx={isGalleryTopLayout ? { maxWidth: { md: 780 }, mx: 'auto', width: '100%' } : undefined}>
                    <Box
                        data-store-section={designerPreview ? productInfo?.id : undefined}
                        sx={{
                            p: { xs: 2, sm: 0 },
                        }}
                    >
                    {showBreadcrumbs && (
                        <Typography
                            variant="caption"
                            color="text.secondary"
                            sx={{
                                display: 'flex',
                                alignItems: 'center',
                                flexWrap: 'wrap',
                                gap: 0.8,
                                mb: 1.2,
                                fontWeight: 700,
                                textTransform: 'uppercase',
                                letterSpacing: 0.5
                            }}
                        >
                            <Box
                                component={RouterLink}
                                to="/"
                                sx={{ color: 'inherit', textDecoration: 'none', '&:hover': { color: 'primary.main' } }}
                            >
                                Home
                            </Box>

                            {(() => {
                                const cats = product.categories;
                                if (!cats?.length) return null;

                                const catMap = Object.fromEntries(cats.map(c => [c.id, c]));
                                const parentIds = new Set(cats.map(c => c.parentId).filter(Boolean));
                                const leaf = cats.find(c => !parentIds.has(c.id)) || cats[0];
                                const path = [];
                                let cur = leaf;
                                while (cur) {
                                    path.unshift({ name: cur.name, slug: cur.slug });
                                    cur = cur.parentId ? catMap[cur.parentId] : null;
                                }

                                return path.map((cat, index) => (
                                    <Box key={cat.slug} sx={{ display: 'flex', alignItems: 'center', gap: 0.8 }}>
                                        <Box component="span" sx={{ opacity: 0.4, fontWeight: 400 }}>/</Box>
                                        <Box
                                            component={RouterLink}
                                            to={`/category/${cat.slug}`}
                                            sx={{
                                                color: 'inherit',
                                                textDecoration: 'none',
                                                '&:hover': { color: 'primary.main' },
                                                // The last one is the current leaf category, maybe make it slightly bolder or different?
                                                // But for breadcrumbs, usually the current page is not a link.
                                                // However, here they are all categories.
                                            }}
                                        >
                                            {cat.name}
                                        </Box>
                                    </Box>
                                ));
                            })()}
                        </Typography>
                    )}

                    {renderLegacyDetails()}

                    {productExtras}
                    {productReviews}
                    </Box>
                </Grid>

                <Grid item xs={12} md={layoutGrid.panel || 3} sx={{ alignSelf: 'stretch', display: showStickyPurchasePanel && layoutGrid.panel ? { xs: 'none', md: 'block' } : 'none' }}>
                    <Box
                        sx={{
                            position: 'sticky',
                            top: 96,
                            maxHeight: 'calc(100dvh - 112px)',
                            overflowY: 'auto',
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: 2,
                            bgcolor: 'background.paper',
                            boxShadow: '0 14px 40px rgba(15, 23, 42, 0.10)',
                            p: 2.25,
                        }}
                    >
                        {showPrice && (
                            <Box sx={{ mb: 2 }}>
                                {hasSale ? (
                                    <>
                                        <Typography variant="body2" color="error.main" fontWeight={800}>
                                            -{discountPercent}% deal
                                        </Typography>
                                        <Typography variant="h4" component="div" fontWeight={900} sx={{ lineHeight: 1.15 }}>
                                            {formatPrice(currentPrice)}
                                        </Typography>
                                        <Typography variant="caption" color="text.secondary" sx={{ textDecoration: 'line-through' }}>
                                            M.R.P. {formatPrice(regularPrice)}
                                        </Typography>
                                    </>
                                ) : (
                                    <Typography variant="h4" component="div" fontWeight={900}>{formatPrice(currentPrice)}</Typography>
                                )}
                                {displayUnit && (
                                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                                        per {displayUnit}
                                    </Typography>
                                )}
                            </Box>
                        )}

                        <Divider sx={{ my: 1.5 }} />

                        {pp.showStockBadge !== false && (
                            <Typography variant="body2" color="success.main" fontWeight={900} sx={{ mb: 0.75 }}>
                                {stockAvailable ? 'In stock' : 'Currently unavailable'}
                            </Typography>
                        )}
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                            Ships from <strong>{storeName}</strong>
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                            Sold by <strong>{storeName}</strong>
                        </Typography>

                        {cartMsg && (
                            <Alert severity={cartMsg.type} sx={{ mb: 1.5 }}>
                                {cartMsg.text}
                            </Alert>
                        )}

                        {cartEnabled && stockAvailable && (
                            <Box sx={{ mb: 1.5 }}>
                                <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
                                    Quantity
                                </Typography>
                                <Box
                                    sx={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        width: '100%',
                                        justifyContent: 'space-between',
                                        border: '1px solid',
                                        borderColor: 'divider',
                                        borderRadius: 999,
                                        overflow: 'hidden',
                                        bgcolor: 'action.hover',
                                    }}
                                >
                                    <IconButton
                                        size="small"
                                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                                        disabled={qty <= 1 || pendingAction !== null}
                                        aria-label="Decrease quantity"
                                    >
                                        <RemoveIcon fontSize="small" />
                                    </IconButton>
                                    <Typography variant="body1" fontWeight={800}>{qty}</Typography>
                                    <IconButton
                                        size="small"
                                        onClick={() => setQty((q) => Math.min(q + 1, maxStock))}
                                        disabled={pendingAction !== null || qty >= maxStock}
                                        aria-label="Increase quantity"
                                    >
                                        <AddIcon fontSize="small" />
                                    </IconButton>
                                </Box>
                            </Box>
                        )}

                        {cartEnabled && (
                            <Box sx={{ display: 'grid', gap: 1.25 }}>
                                <Button
                                    variant="contained"
                                    fullWidth
                                    startIcon={<CartIcon />}
                                    disabled={!stockAvailable || pendingAction !== null}
                                    onClick={handleAddToCart}
                                    sx={{ py: 1.25, borderRadius: 999, fontWeight: 900 }}
                                >
                                    {pendingAction === 'cart' ? 'Adding...' : stockAvailable ? addToCartLabel : 'Out of Stock'}
                                </Button>
                                {showBuyNowButton && (
                                    <StorefrontButton
                                        role="primary"
                                        appearance="outlined"
                                        fullWidth
                                        startIcon={<FlashOnIcon />}
                                        disabled={!stockAvailable || pendingAction !== null}
                                        onClick={handleBuyNow}
                                        sx={{ py: 1.25, borderRadius: 999, fontWeight: 900 }}
                                    >
                                        {pendingAction === 'buyNow' ? 'Redirecting...' : stockAvailable ? buyNowLabel : 'Out of Stock'}
                                    </StorefrontButton>
                                )}
                            </Box>
                        )}

                        {enquiryEnabled && (
                            <Button
                                variant="outlined"
                                color="secondary"
                                fullWidth
                                startIcon={<HelpOutlineIcon />}
                                onClick={() => setEnquiryOpen(true)}
                                sx={{ py: 1.15, borderRadius: 999, fontWeight: 800, mt: cartEnabled ? 1.25 : 0 }}
                            >
                                Enquire Now
                            </Button>
                        )}

                        {enquiryListActions}
                        {purchaseTrustBadges}
                    </Box>
                </Grid>
            </Grid>

            {productRelated}

            {enquiryModal}
        </Container>
        </StorefrontTemplate>
    );
};

export default ProductDetailPage;
