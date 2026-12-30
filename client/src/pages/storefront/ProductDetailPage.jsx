import ProductTrustCards from '../../components/storefront/ProductTrustCards';
import ReactThemeView, { getThemeConfig } from '../../storefront/themes/ReactThemeView';
import { getReactTheme } from '../../storefront/themes/registry';
import { StorefrontTemplate } from '../../components/storefront/TemplateBlocks';
import ComposedProductTemplate from '../../components/product/ComposedProductTemplate';
import { findBlock, getPageTemplate, getStorefrontDesign, getStorefrontHref } from '../../utils/storefrontDesign';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';
import { getProductBlockPlacement } from '../../utils/productBlockPlacement';
import { DEFAULT_DETAILS_FLOW, getProductDetailsOrder, customDetailKey, THEMED_PRODUCT_DETAILS_FLOW } from '../../utils/productDetailsOrder';
import ComposedHero from '../../components/storefront/sections/ComposedHero';
import { Fragment, useState, useEffect, useMemo } from 'react';
import { useParams, useLocation, Link as RouterLink } from 'react-router-dom';
import {
    Alert, Box, Breadcrumbs, Button, Chip, Container, Divider, Grid, IconButton, Link, Skeleton, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import RemoveIcon from '@mui/icons-material/Remove';
import CartIcon from '@mui/icons-material/ShoppingCart';
import FlashOnIcon from '@mui/icons-material/FlashOn';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { getProduct, trackProductView } from '../../services/productService';
import PageSEO from '../../components/common/PageSEO';
import ProductImages from '../../components/product/ProductImages';
import DigitalProductBadge from '../../components/product/DigitalProductBadge';
import DigitalDeliveryDetails from '../../components/product/DigitalDeliveryDetails';
import VariantSelector from '../../components/product/VariantSelector';
import WishlistButton from '../../components/common/WishlistButton';
import ShareButton from '../../components/common/ShareButton';
import ReviewSection from '../../components/product/ReviewSection';
import DOMPurify from 'dompurify';
import { productColumns, productPriceSx, productTitleSx } from '../../storefront/features/product/productLayout';
import { useProductPurchase } from '../../storefront/features/product/useProductPurchase';
import { useCurrency, useSettings, useFeature, useFeatureVisible, useComponentStyles } from '../../hooks/useSettings';
import { getCountdownText, getDiscountPercent, getSaleTimingMessage, getSavingsAmount, isEndingSoon } from '../../utils/pricing';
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
import { useStorefrontSeo } from '../../components/common/SeoContext';
import { resolveCanonicalUrl } from '../../utils/seo/formatSeoTitle';
import { getProductShareImage } from '../../utils/seo/productShareImage';
import { getBadgeChipProps, variantLabelChipSx } from '../../utils/componentStyles';
import StorefrontButton from '../../components/storefront/StorefrontButton';

function ProductBrowseLink({ to, label, children }) {
    return (
        <Link component={RouterLink} to={to} aria-label={label} color="inherit" underline="always"
            sx={{
                display: 'inline-flex', alignItems: 'center', gap: 0.5, maxWidth: '100%',
                minHeight: { xs: 32, sm: 24 }, my: { xs: -0.5, sm: 0 }, fontWeight: 600, overflowWrap: 'anywhere',
                textUnderlineOffset: '0.2em', textDecorationColor: 'currentColor',
                '&:hover': { textDecorationThickness: '2px' },
                '&:focus-visible': { outline: '2px solid currentColor', outlineOffset: 2, borderRadius: '2px' },
            }}>
            {children}
            <ArrowForwardRoundedIcon fontSize="inherit" />
        </Link>
    );
}

const ProductDetailPage = () => {
    const { slug } = useParams();
    const seoMetadata = useStorefrontSeo()?.metadata;
    const location = useLocation();
    const [product, setProduct] = useState(null);
    const [loading, setLoading] = useState(true);
    const [loadAttempt, setLoadAttempt] = useState(0);
    const [error, setError] = useState(null);
    const [enquiryOpen, setEnquiryOpen] = useState(false);
    const [visibleReviews, setVisibleReviews] = useState([]);
    const { formatPrice, currency } = useCurrency();
    const { settings } = useSettings();
    const storeName = getStoreName(settings);
    const checkoutEnabled = useFeatureVisible('checkout', 'storefront');
    const shippingEnabled = useFeatureVisible('shipping', 'storefront');
    const cartEnabled = useFeatureVisible('cart', 'storefront');
    const pricingEnabled = useFeatureVisible('pricing', 'storefront');
    const showPricePreference = useFeature('showPrice');
    const showPrice = pricingEnabled && showPricePreference;
    const wishlistEnabled = useFeature('wishlist');
    const brandsEnabled = useFeature('brands');
    const enquiryEnabled = useFeature('enquiry');
    const pp = settings?.productPage || {};
    const theme = useTheme();
    const isDesktop = useMediaQuery(theme.breakpoints.up('md'));
    const reviewsEnabled = useFeature('reviews');
    const productSections = getPageSections(settings, 'product');
    const reviewSection = productSections.find((section) => section.type === 'product-reviews');
    const reviewPlacement = reviewSection?.reviewPlacement || 'details';
    const showReviews = reviewsEnabled && reviewSection?.enabled !== false
        && !(isDesktop ? reviewSection?.hideOnDesktop : reviewSection?.hideOnMobile);
    const {
        activeVariants, selectedVariant, stockAvailable, maxStock, qty, setQty,
        pendingAction, cartMsg, setCartMsg, handleVariantSelect, handleAddToCart,
        handleBuyNow, handleAddToEnquiry,
    } = useProductPurchase(product);

    const deliveryBlocked = (selectedVariant || product)?.deliveryBlocked;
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
    const showBuyNowButton = checkoutEnabled && stockAvailable && pp.showBuyNowButton !== false;
    const imageAlignment = pp.imageAlignment === 'vertical' ? 'vertical' : 'horizontal';
    const design = getStorefrontDesign(settings);
    const reactTheme = getReactTheme(settings);
    const ReactProductPage = reactTheme?.components.ProductPage;
    const designedTemplate = ReactProductPage ? null : getPageTemplate(design, 'product', product?.id);
    const productDetailsBlock = findBlock(designedTemplate?.blocks, 'product-details', design);
    const editorialDetails = productDetailsBlock?.props?.detailStyle === 'profile';
    const purchaseBlock = findBlock(designedTemplate?.blocks, 'product-purchase', design);
    const isComposedProduct = Boolean(ReactProductPage || (purchaseBlock
        && !findBlock(designedTemplate?.blocks, 'page-content', design)));
    const editorialPurchase = !ReactProductPage && isComposedProduct && purchaseBlock?.props?.purchaseStyle === 'editorial';
    const chosenLayout = ReactProductPage ? undefined : (!designerPreview && product?.storefrontLayout) || designedTemplate?.layout;
    const productTemplateLayout = chosenLayout || pp.templateLayout || 'media-left-details-right';
    const isGalleryTopLayout = !ReactProductPage && productTemplateLayout === 'gallery-top-details-below';
    const isLuxuryLayout = productTemplateLayout === 'luxury-editorial';
    const isEditorialLayout = productTemplateLayout === 'editorial';
    const isEditorialProductLayout = isGalleryTopLayout || isLuxuryLayout || isEditorialLayout;
    const productInfo = productSections.find((section) => section.type === 'product-info');
    const orderedDetails = productInfo?.enabled !== false && Array.isArray(productInfo?.detailsBlockOrder);
    const layoutGrid = productColumns(productTemplateLayout, isDesktop && !isComposedProduct
        && !orderedDetails && pp.showStickyAddToCart !== false && (cartEnabled || enquiryEnabled));
    const showStickyPurchasePanel = Boolean(layoutGrid.panel);
    const trustSection = productSections.find((section) => section.type === 'value-props');
    const showProductTrustBadges = pp.showTrustBadges !== false && trustSection?.enabled !== false
        && !(isDesktop ? trustSection?.hideOnDesktop : trustSection?.hideOnMobile);
    const trustFirst = !isComposedProduct && productTemplateLayout === 'trust-heavy';
    const relatedSection = productSections.find((section) => section.type === 'product-row' && !section.pageProductRow);
    const showProductRelated = pp.showRelatedProducts !== false && relatedSection?.enabled !== false
        && !(isDesktop ? relatedSection?.hideOnDesktop : relatedSection?.hideOnMobile);
    const [, setCountdownNow] = useState(Date.now());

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
            sx={{ maxWidth: 1248, mx: 'auto', px: { xs: 2, sm: 3 }, py: 2 }}>
            <Grid
                container
                spacing={{ xs: 2, md: 3 }}
                alignItems="flex-start"
                sx={isEditorialProductLayout ? {
                    p: { xs: 1.5, md: 2 },
                    borderRadius: 4,
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'background.paper',
                    boxShadow: '0 24px 70px rgba(15, 23, 42, 0.08)',
                } : undefined}
            >
                <Grid item xs={12} md={layoutGrid.media}>
                    <Skeleton variant="rounded" sx={{ width: '100%', maxWidth: { xs: 300, sm: 380, md: isGalleryTopLayout ? 680 : 480 }, mx: 'auto', aspectRatio: isGalleryTopLayout ? '16/9' : '1', borderRadius: 2 }} />
                    <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
                        {[...Array(4)].map((_, i) => <Skeleton key={i} variant="rounded" width={54} height={54} />)}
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
                {showStickyPurchasePanel && <Grid item xs={12} md={layoutGrid.panel}>
                    <Skeleton variant="rounded" sx={{ width: '100%', height: 320, borderRadius: 2 }} />
                </Grid>}
            </Grid>
        </Container>
    );
    if (error || !product) {
        return (
            <Container maxWidth="sm" sx={{ py: { xs: 6, md: 10 } }}>
                <PageSEO title="Product unavailable" type="noindex" />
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
    const isScheduledSale = product.saleStatus === 'scheduled';
    const discountPercent = selectedVariant
        ? getVariantDiscountPercent(product, selectedVariant)
        : (product.discountPercent || getDiscountPercent(product));
    const savingsAmount = selectedVariant
        ? getVariantSavingsAmount(product, selectedVariant)
        : (product.savingsAmount || getSavingsAmount(product));
    const saleTiming = sales.showSaleTiming !== false ? getSaleTimingMessage(product) : null;
    const hasSale = currentPrice < regularPrice;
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
    const selectedVariantLabel = selectedVariant ? getVariantOptionLabel(selectedVariant) : '';
    const displaySku = selectedVariant?.sku || product.sku;
    const displayUnit = !product.downloadEnabled && product.unit ? String(product.unit).trim() : '';
    const canonicalBaseUrl = settings?.seo?.canonicalBaseUrl;
    const canonicalPath = `/products/${encodeURIComponent(product.slug || slug)}`;
    const resolvedPageUrl = seoMetadata?.canonicalUrl || resolveCanonicalUrl({ pathname: canonicalPath, settings });

    const productJsonLd = showPrice && buildProductJsonLd({
        product,
        selectedVariant,
        currentPrice,
        currency,
        stockAvailable,
        displaySku,
        pageUrl: resolvedPageUrl,
        canonicalBaseUrl,
        visibleReviews: showReviews && !designerPreview ? visibleReviews : [],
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
    const customSchema = showPrice ? parseSchemaOverride(product.schemaOverride, 'product') : null;
    const productStructuredData = [customSchema || productJsonLd, showBreadcrumbs ? breadcrumbStructuredData : null].filter(Boolean);

    const hasVariants = product.type === 'variable';
    const isDigitalDownload = product.downloadEnabled === true;
    const downloadFile = hasVariants ? selectedVariant?.downloadFile : product.downloadFile;
    const enquiryButton = enquiryEnabled && (
        <Button
            variant={cartEnabled ? 'text' : 'outlined'}
            color="secondary"
            startIcon={<HelpOutlineIcon />}
            onClick={() => setEnquiryOpen(true)}
            sx={{ fontWeight: 700, flexBasis: { xs: '100%', sm: 'auto' } }}
        >
            Enquire Now
        </Button>
    );
    const enquiryListActions = enquiryEnabled && (
        <Box sx={{
            display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, mt: 1,
            justifyContent: { xs: 'center', sm: 'flex-start' },
            '& .MuiButton-root': { fontSize: '0.8125rem', px: 1, minHeight: 36 },
        }}>
            {enquiryButton}
            <Button disabled={isReadOnlyStorefrontPreview || (hasVariants && !selectedVariant)} onClick={handleAddToEnquiry}>Add to enquiry list</Button>
            <Button component={RouterLink} to="/enquiry-list">View enquiry list</Button>
        </Box>
    );

    const purchaseTrustBadges = showProductTrustBadges && !designerPreview && (
        <ProductTrustCards key={product.id} productId={product.id} variantId={selectedVariant?.id} quantity={qty}
            showCod={cartEnabled && shippingEnabled && !isDigitalDownload && product.requiresShipping !== false
                && ![false, 'false'].includes(settings?.payments?.codEnabled)} />
    );

    const renderProductBlocks = (placement) => productSections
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

    const purchaseButtonSx = {
        minHeight: 44, px: { xs: 0.75, sm: 1.5 }, py: 1, borderRadius: '6px',
        fontSize: { xs: '0.875rem', sm: '0.9375rem' }, lineHeight: 1.35, fontWeight: 700, overflowWrap: 'anywhere',
    };

    const specifications = [...displayAttributes];
    const { brand } = product;
    if (brandsEnabled && brand?.name?.trim() && brand.slug?.trim() && brand.isActive !== false) {
        specifications.unshift({
            id: 'product-brand',
            displayLabel: 'Brand',
            displayValue: <ProductBrowseLink to={`/brands/${encodeURIComponent(brand.slug)}`} label={`Browse products by ${brand.name}`}>
                {brand.name}
            </ProductBrowseLink>,
        });
    }
    const tags = Array.isArray(product.tags) ? product.tags.filter(tag => tag?.name?.trim() && tag.slug?.trim()) : [];
    if (tags.length) {
        specifications.push({
            id: 'product-tags',
            displayLabel: 'Product tags',
            fullWidth: tags.length > 1,
            displayValue: <Box component="span" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: { xs: 1.5, sm: 0.5 } }}>
                {tags.map(tag => (
                    <ProductBrowseLink key={tag.slug} to={`/tags/${encodeURIComponent(tag.slug)}`} label={`Browse products tagged ${tag.name}`}>
                        {tag.name}
                    </ProductBrowseLink>
                ))}
            </Box>,
        });
    }

    const content = {
        title: <Box sx={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.5,
        }}>
             <Typography variant="h2" component="h1" fontWeight={600} sx={productTitleSx}>
                 {product.name}
             </Typography>
             <Box sx={{ display: 'flex', flexShrink: 0 }}>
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

        metadata: <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: isDigitalDownload ? 1.25 : 0.5, '&:empty': { display: 'none' } }}>
             {isDigitalDownload && <DigitalProductBadge />}
             {editorialPurchase && product.categories?.at(-1)?.name && (
                 <Typography variant="overline" color="secondary.main" fontWeight={800} sx={{ letterSpacing: '.1em', lineHeight: 1.5 }}>
                     {product.categories.at(-1).name}
                 </Typography>
             )}
             {!isDigitalDownload && pp.showStockBadge !== false && (
                 <Chip
                     {...themedChipProps({
                         label: deliveryBlocked ? 'Temporarily unavailable' : stockAvailable ? 'In Stock' : 'Out of Stock',
                         color: stockAvailable ? 'success' : 'default',
                         sx: { fontWeight: 800 },
                     })}
                 />
             )}
             {pp.showSKU !== false && displaySku && (
                 <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>SKU: {displaySku}</Typography>
             )}
             {displayUnit && (
                 <Chip {...themedChipProps({ label: `Unit: ${displayUnit}`, variant: "outlined" })} />
             )}
          </Box>,

        price: showPrice && (
            <Box sx={{ mb: 1.25, overflowWrap: 'anywhere' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 1.25, rowGap: 0.5 }}>
                    <Typography variant="h3" component="div" color={hasSale ? 'primary' : undefined} fontWeight={700}
                        sx={productPriceSx}>
                        {formatPrice(currentPrice)}
                    </Typography>
                    {hasSale && (
                        <Typography color="text.secondary" sx={{ textDecoration: 'line-through' }}>
                            {formatPrice(regularPrice)}
                        </Typography>
                    )}
                    {hasSale && showDiscountPercent && discountPercent > 0 && (
                        <Chip {...themedChipProps({ label: `${discountPercent}% OFF`, color: 'error' })} />
                    )}
                    {saleLabelText && <Chip {...themedChipProps({
                        label: saleLabelText,
                        ...(saleLabelColor.startsWith('#')
                            ? { sx: { bgcolor: saleLabelColor, color: '#fff' } }
                            : { color: saleLabelColor }),
                    })} />}
                    {isScheduledSale && !saleLabelText && showLabelSetting && <Chip {...themedChipProps({ label: 'Sale Starts Soon', color: 'warning' })} />}
                    {endingSoon && <Chip {...themedChipProps({ label: 'Ending Soon', color: 'warning', variant: 'outlined' })} />}
                </Box>
                {displayUnit && <Typography variant="body2" color="text.secondary">Price per {displayUnit}</Typography>}
                {hasSale && showSavingsAmount && (
                    <Typography variant="body2" color="text.secondary">You save <strong>{formatPrice(savingsAmount)}</strong> on this product.</Typography>
                )}
                {isScheduledSale && upcomingSalePrice !== null && (
                    <Typography variant="body2" color="text.secondary">Upcoming sale price: <strong>{formatPrice(upcomingSalePrice)}</strong></Typography>
                )}
                {(hasSale || isScheduledSale) && saleTiming && (
                    <Typography variant="caption" display="block" color="text.secondary">{saleTiming}</Typography>
                )}
                {countdownText && <Typography variant="body2" color={hasSale ? 'error.main' : 'warning.dark'} fontWeight={700}>
                    {countdownText}
                </Typography>}
            </Box>
        ),

        summary: product.shortDescription && (
            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5, mb: 1, overflowWrap: 'anywhere' }}>
                {product.shortDescription}
            </Typography>
        ),

        'before-options': (!orderedDetails || (isComposedProduct && !ReactProductPage)) && renderProductBlocks('before-options'),

        variants: hasVariants && (
            <Box component="section" aria-label="Select your options" sx={{
                mb: 1.5, py: 1.5, borderBlock: '1px solid', borderColor: 'divider',
            }}>
                {activeVariants.length ? (
                    <VariantSelector compact variants={activeVariants} selectedVariantId={selectedVariant?.id} onSelect={handleVariantSelect} />
                ) : (
                    <Typography variant="body2" color="text.secondary">No product options are currently available. Contact the store for availability.</Typography>
                )}
                {selectedVariantLabel && <Chip
                    label={`Selected: ${selectedVariantLabel}`}
                    role="status"
                    sx={[variantLabelChipSx, {
                        mt: 1, bgcolor: 'transparent', color: 'text.secondary',
                        fontWeight: 500, '& .MuiChip-label': { px: 0 },
                    }]}
                />}
            </Box>
        ),

        purchase: <Box sx={{ mb: 1, '&:empty': { display: 'none' } }}>
             {trustFirst && purchaseTrustBadges}
             {isDigitalDownload && <DigitalDeliveryDetails file={downloadFile} available={stockAvailable} />}
             {cartMsg && (
                 <Alert severity={cartMsg.type} sx={{ mb: 1 }}>
                     {cartMsg.text}
                 </Alert>
             )}
             {cartEnabled && (
                 <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                     {stockAvailable && !isDigitalDownload && (
                         <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                             <Typography variant="body2" color="text.secondary">Qty:</Typography>
                             <Box
                                 sx={{
                                     display: 'inline-flex',
                                     alignItems: 'center',
                                     border: '1px solid',
                                     borderColor: 'divider',
                                     borderRadius: '6px',
                                     overflow: 'hidden',
                                     '& .MuiIconButton-root': { width: 36, height: 40, p: 0 },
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
                                     sx={{ px: 0.5, minWidth: 32, textAlign: 'center', userSelect: 'none' }}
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

                     <Box sx={{
                         display: 'grid', gap: 1, minWidth: 0,
                         flex: showBuyNowButton ? '1 1 280px' : '1 1 140px',
                         gridTemplateColumns: showBuyNowButton && !showStickyPurchasePanel
                             ? 'repeat(auto-fit, minmax(min(100%, 124px), 1fr))' : '1fr',
                     }}>
                         <Button
                             variant="contained"
                             size="large"
                             fullWidth
                             startIcon={<CartIcon />}
                             disabled={!stockAvailable || pendingAction !== null}
                             onClick={handleAddToCart}
                             sx={purchaseButtonSx}
                         >
                             {pendingAction === 'cart' ? 'Adding...' : deliveryBlocked ? 'Temporarily unavailable' : stockAvailable ? addToCartLabel : isDigitalDownload ? 'Download unavailable' : 'Out of Stock'}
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
                                 sx={purchaseButtonSx}
                             >
                                 {pendingAction === 'buyNow' ? 'Redirecting...' : buyNowLabel}
                             </StorefrontButton>
                         )}
                     </Box>
                 </Box>
             )}
             {enquiryListActions}
             {!trustFirst && purchaseTrustBadges}
          </Box>,

        'before-specifications': (!orderedDetails || (isComposedProduct && !ReactProductPage)) && renderProductBlocks('before-specifications'),

        specifications: specifications.length > 0 && (
             <>
                 <Typography variant="h6" component="h2" fontWeight={900} gutterBottom>
                     {displayAttributes.length ? (editorialDetails ? 'Characteristics' : 'Specifications') : 'Product information'}
                 </Typography>
                 {editorialDetails && isComposedProduct ? (
                     <dl className="editorial-product-characteristics">
                         {specifications.map(({ id, displayLabel, displayValue, fullWidth }) => (
                             <div key={id} className={fullWidth ? 'editorial-product-tags' : undefined}>
                                 <dt>{displayLabel}</dt>
                                 <dd>{displayValue}</dd>
                             </div>
                         ))}
                     </dl>
                 ) : (
                     <Box component="dl" sx={{ display: 'grid', m: 0, mb: 1.5 }}>
                         {specifications.map(({ id, displayLabel, displayValue }) => (
                             <Box
                                 key={id}
                                 sx={{
                                     display: 'grid',
                                     gridTemplateColumns: 'min(38%, 160px) minmax(0, 1fr)', overflowWrap: 'anywhere',
                                     gap: 1, alignItems: 'baseline',
                                     py: 1,
                                     borderBottom: '1px solid',
                                     borderColor: 'divider',
                                 }}
                             >
                                 <Typography component="dt" variant="body2" color="text.secondary">{displayLabel}</Typography>
                                 <Typography component="dd" variant="body2" fontWeight={500} sx={{ m: 0 }}>{displayValue}</Typography>
                             </Box>
                         ))}
                     </Box>
                 )}
             </>
          ),


        description: product.description && (
             <>
                 <Typography variant="h6" component="h2" fontWeight={900} sx={{ mt: editorialDetails ? 0 : 2 }} gutterBottom>
                     {(isComposedProduct && productDetailsBlock?.props?.title) || (editorialDetails ? 'Description' : 'Product Details')}
                 </Typography>
                 <Box dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(product.description || '') }} sx={{ typography: 'body2', color: 'text.secondary', overflowX: 'auto', overflowWrap: 'anywhere', '& img, & video': { maxWidth: '100%', height: 'auto' }, '& p': { mt: 0, mb: 2 } }} />
             </>
          ),

        'after-details': (!orderedDetails || (isComposedProduct && !ReactProductPage)) && renderProductBlocks('after-details'),
    };
    const custom = new Map((productInfo?.heroBlocks || []).map((block) => [customDetailKey(block.id), block]));
    const renderDetails = (order, { insertFirst = false, allowInsertion = false } = {}) => {
        const canInsert = allowInsertion && orderedDetails && designerPreview && (custom.size < 12);
        const insertAfter = (key) => canInsert && <button type="button" hidden data-store-add-block="details-order"
            data-store-owner={productInfo.id} data-store-anchor={key}>Add block here</button>;
        return <>{insertFirst && insertAfter()}{order.map((key) => {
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
            keywords={product.metaKeywords}
            image={getProductShareImage(product)}
            type="product"
            url={resolvedPageUrl}
            structuredData={productStructuredData}
            enhancedProductSchema={productJsonLd}
        />
    );

    const categories = product.categories || [];
    const parents = new Set(categories.map(({ parentId }) => parentId).filter(Boolean));
    const categoryPath = [];
    let category = categories.find(({ id }) => !parents.has(id)) || categories.at(-1);
    while (category && !categoryPath.includes(category)) {
        categoryPath.unshift(category);
        category = category.parentId && categories.find(({ id }) => id === category.parentId);
    }
    const breadcrumbs = showBreadcrumbs && (
        <Breadcrumbs aria-label="Product breadcrumbs" sx={{
            flex: 1, minWidth: 0, overflowWrap: 'anywhere', fontSize: '0.8125rem',
            '& .MuiTypography-root': { fontSize: 'inherit' },
            mb: isComposedProduct ? 0 : 1.5,
        }}>
            <Link component={RouterLink} to="/" color="inherit" underline="hover">Home</Link>
            <Link component={RouterLink} to="/products" color="inherit" underline="hover">Products</Link>
            {categoryPath.filter(({ slug }) => slug).map(({ slug, name }) => (
                <Link key={slug} component={RouterLink} to={`/products?category=${encodeURIComponent(slug)}`} color="inherit" underline="hover">
                    {name}
                </Link>
            ))}
            <Typography color="text.primary" aria-current="page">{product.name}</Typography>
        </Breadcrumbs>
    );

    const productMedia = (
        <ProductImages
            images={product.images}
            variantImages={selectedVariant?.images?.length
                ? selectedVariant.images
                : selectedVariant?.media?.url ? [selectedVariant.media] : []}
            variantMedia={selectedVariant?.media}
            selectedVariantId={selectedVariant?.id}
            thumbnailAlignment={imageAlignment}
            productName={product.name}
            thumbnailFit={isDigitalDownload ? 'contain' : 'cover'}
            mediaFit={isDigitalDownload ? 'contain' : findBlock(designedTemplate?.blocks, 'product-media', design)?.props?.mediaFit}
            wideGallery={isGalleryTopLayout}
        />
    );

    const productTabs = Array.isArray(product.tabs) && product.tabs.length > 0 && (
        <ProductTabsAccordion productId={product.id} tabs={product.tabs} />
    );

    const renderReviews = (placement) => showReviews && reviewPlacement === placement && (
        <Box id={reviewSection?.anchorId || undefined} data-store-section={designerPreview ? reviewSection?.id : undefined}
            className={editorialPurchase && placement === 'details' ? 'editorial-product-reviews' : undefined}>
            <ReviewSection key={product.id} slug={product.slug} section={reviewSection} preview={designerPreview}
                onVisibleReviewsChange={setVisibleReviews}
                onRatingChange={(rating) => setProduct((current) => current?.id === product.id
                    ? { ...current, ...rating } : current)} />
        </Box>
    );
    const productRelated = (
        <>
            {showProductRelated && <RelatedProducts productId={product.id} editorial={editorialPurchase} />}
            {pp.showRecentlyViewed !== false && !productSections.some(({ type }) => type === 'recently-viewed') && (
                <RecentlyViewedSection excludeProductId={product.id} showEmpty={designerPreview} />
            )}
            {productSections
                .filter((section) => section.enabled !== false && (
                    section.type === 'composed-hero' ||
                    (section.type === 'recently-viewed' && pp.showRecentlyViewed !== false)
                ))
                .map((section) => (
                    <Box key={`${product.id}-${section.id}`} data-store-section={designerPreview ? section.id : undefined}
                        sx={{ display: { xs: section.hideOnMobile ? 'none' : 'block', md: section.hideOnDesktop ? 'none' : 'block' } }}>
                        <SectionRenderer section={section} mode={designerPreview ? 'preview' : 'live'} data={{ useRealCatalogue: true, excludeProductId: product.id, product: { ...product, selectedVariant, storefrontAvailability: stockAvailable, storefrontShipsFrom: storeName, storefrontShipping: settings?.shipping } }} />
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
        const order = ReactProductPage && orderedDetails ? getProductDetailsOrder(productInfo, THEMED_PRODUCT_DETAILS_FLOW) : null;
        const detailStart = order?.findIndex(key => key === 'description' || key === 'specifications');
        const firstDetail = detailStart >= 0 ? detailStart : order?.length;
        const slots = {
            'product-media': productMedia,
            'product-summary': editorialPurchase
                ? <>{content.metadata}{content.title}{content.summary}</>
                : <>{content.title}{content.metadata}{content.summary}</>,
            'product-purchase': <>{content.price}{content['before-options']}{content.variants}{content.purchase}</>,
            'product-details': <>
                {content['before-specifications']}
                {editorialDetails ? <div className="editorial-product-information">
                    {content.specifications && <section>{content.specifications}</section>}
                    {content.description && <section>{content.description}</section>}
                </div> : <>{content.specifications}{content.description}</>}
                {content['after-details']}{productTabs}
            </>,
            'product-reviews': renderReviews('details'),
            'product-related': productRelated,
        };
        return (
            <Box className={editorialPurchase ? 'editorial-product-page' : undefined}
                sx={pp.showStickyAddToCart === false ? { '--product-panel-position': 'static' } : undefined}>
                {pageSeo}
                {(breadcrumbs || editorialPurchase) && <Container maxWidth={false} sx={{
                    maxWidth: editorialPurchase ? 1248 : 1288, pt: editorialPurchase ? 1 : 1.5,
                    display: 'flex', gap: 1, justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap',
                }}>
                    {breadcrumbs}
                    {editorialPurchase && (
                        <Button component={RouterLink} to={backTo} aria-label={backLabel} size="small"
                            sx={{ minWidth: 36, gap: 0.5, order: { xs: -1, sm: 0 } }}>
                            <Box component="span" aria-hidden="true" sx={{ fontSize: '1.125rem', lineHeight: 1.3 }}>←</Box>
                            <Box component="span" sx={{ display: { xs: showBreadcrumbs ? 'none' : 'inline', sm: 'inline' } }}>{backLabel}</Box>
                        </Button>
                    )}
                </Container>}
                {renderReviews('above')}
                {ReactProductPage ? (
                    <ReactThemeView theme={reactTheme} View={ReactProductPage} configuration={getThemeConfig(reactTheme, settings)}
                        product={{ id: product.id, slug: product.slug, title: product.name }}
                        slots={{
                            gallery: slots['product-media'],
                            summary: order
                                ? renderDetails(order.slice(0, firstDetail), { allowInsertion: true, insertFirst: true })
                                : renderDetails(['title', 'metadata', 'summary']),
                            purchase: order ? null : renderDetails(['price', 'before-options', 'variants', 'purchase']),
                            details: <>{order
                                ? renderDetails(order.slice(firstDetail), { allowInsertion: true })
                                : renderDetails(['before-specifications', 'specifications', 'description', 'after-details'])}{productTabs}</>,
                            reviews: slots['product-reviews'], recommendations: slots['product-related'],
                        }}
                        fallback={<Container>{Object.entries(slots).map(([name, node]) => <Box key={name}>{node}</Box>)}</Container>}
                    />
                ) : <ComposedProductTemplate template={designedTemplate} document={design} layout={chosenLayout} sticky={pp.showStickyAddToCart !== false} slots={slots} />}
                {renderReviews('below')}
                {enquiryModal}
            </Box>
        );
    }

    const detailOrder = orderedDetails ? getProductDetailsOrder(productInfo)
        : productTemplateLayout === 'specs-first'
            ? ['title', 'metadata', 'price', 'before-specifications', 'specifications', 'summary', 'before-options', 'variants', 'purchase', 'description', 'after-details']
            : DEFAULT_DETAILS_FLOW;
    const inlineDetails = showStickyPurchasePanel
        ? detailOrder.filter((key) => key !== 'price' && key !== 'purchase')
        : detailOrder;

    return (
        <StorefrontTemplate page="product" recordId={product.id}>
        <Container
            data-product-layout={productTemplateLayout}
            maxWidth={false}
            sx={{
                maxWidth: 1248,
                mx: 'auto',
                px: { xs: 2, sm: 3 },
                py: 2,
            }}
        >
            {pageSeo}
            {breadcrumbs}
            {renderReviews('above')}
            <Grid
                container
                spacing={{ xs: 2, md: 3 }}
                alignItems="flex-start"
                sx={isEditorialProductLayout ? {
                    p: { xs: 1.5, md: 2 },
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
                    <Box data-store-section={designerPreview ? productInfo?.id : undefined} sx={{ overflowWrap: 'anywhere' }}>
                        {renderDetails(inlineDetails, { allowInsertion: true, insertFirst: true })}
                        {productTabs}
                        {renderReviews('details')}
                    </Box>
                </Grid>

                {showStickyPurchasePanel && (
                    <Grid item xs={12} md={layoutGrid.panel} sx={{ alignSelf: 'stretch' }}>
                        <Box component="aside" aria-label="Purchase options" sx={{
                            position: 'sticky', top: 96, maxHeight: 'calc(100dvh - 112px)', overflowY: 'auto',
                            overflowWrap: 'anywhere', border: '1px solid', borderColor: 'divider',
                            borderRadius: 2, bgcolor: 'background.paper', p: 1.5,
                        }}>
                            {content.price}
                            {!isDigitalDownload && product.requiresShipping !== false && (
                                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                                    Ships from <strong>{storeName}</strong>
                                </Typography>
                            )}
                            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                                Sold by <strong>{storeName}</strong>
                            </Typography>
                            {content.purchase}
                        </Box>
                    </Grid>
                )}
            </Grid>

            {renderReviews('below')}
            {productRelated}

            {enquiryModal}
        </Container>
        </StorefrontTemplate>
    );
};

export default ProductDetailPage;
