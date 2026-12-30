import React, { useContext, useEffect, useState, useMemo } from 'react';
import {
    Box, Container, Typography, Button, Divider, IconButton,
    Paper, Chip, CircularProgress, Alert, Skeleton, Tooltip,
    Fade, Collapse,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import LockIcon from '@mui/icons-material/Lock';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import VerifiedIcon from '@mui/icons-material/Verified';
import HeadsetMicIcon from '@mui/icons-material/HeadsetMic';
import CachedIcon from '@mui/icons-material/Cached';
import { Link, useNavigate } from 'react-router-dom';

import { useOptimisticCart } from '../../storefront/features/cart/useOptimisticCart';
import { getAvailableStock, isDownloadItem, isUnavailableDownload } from '../../storefront/features/product/availableStock';
import cartService from '../../services/cartService';
import { useCart } from '../../hooks/useCart';
import { useSettings, useCurrency, useFeature, useFeatureVisible, useFeaturesResolved, useComponentStyles } from '../../hooks/useSettings';
import { useNotification } from '../../context/NotificationContext';
import { getProductImageProps, onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';


import PageSEO from '../../components/common/PageSEO';
import { AuthContext } from '../../context/AuthContext';
import { getEligibleCoupons } from '../../services/couponService';
import { getCartItemUnitPrice, getVariantRegularPrice, getVariantDiscountPercent } from '../../utils/variantPricing';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import EnquiryModal from '../../components/storefront/EnquiryModal';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import { calculateTaxSummary } from '../../utils/gst';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { formatDownloadFile } from '../../utils/formatFileSize';

const row = (align = 'center', justify = 'flex-start') => ({
    display: 'flex', alignItems: align, justifyContent: justify,
});

const sortCartItems = (items = []) => [...items].sort((a, b) => {
    const aTime = new Date(a.createdAt || 0).getTime();
    const bTime = new Date(b.createdAt || 0).getTime();
    if (aTime !== bTime) return aTime - bTime;
    return String(a.id || '').localeCompare(String(b.id || ''));
});

// ── Skeleton ──────────────────────────────────────────────────────────────────
const CartSkeleton = () => (
    <Container maxWidth="lg" sx={{ py: 5 }}>
        <Skeleton width={120} height={13} sx={{ mb: 0.5 }} /><Skeleton width={240} height={40} sx={{ mb: 4 }} />
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 400px' }, gap: 3 }}>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {[1, 2].map(i => (
                    <Paper key={i} elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden', display: 'flex' }}>
                        <Skeleton variant="rectangular" width={120} height={120} sx={{ flexShrink: 0 }} />
                        <Box sx={{ flexGrow: 1, p: 2, display: 'flex', justifyContent: 'space-between' }}>
                            <Box><Skeleton width={160} height={20} /><Skeleton width={80} height={14} sx={{ mt: 1 }} /></Box>
                            <Box sx={{ textAlign: 'right' }}><Skeleton width={60} height={22} /><Skeleton width={100} height={30} sx={{ mt: 2 }} /></Box>
                        </Box>
                    </Paper>
                ))}
            </Box>
            <Skeleton variant="rounded" height={480} sx={{ borderRadius: 2 }} />
        </Box>
    </Container>
);

// ── Empty Cart ─────────────────────────────────────────────────────────────────
const safeStorePath = (value, fallback) => typeof value === 'string' && /^\/(?!\/)[^\\\s]*$/.test(value) ? value : fallback;

const EmptyCart = ({ title, message, buttonLabel, buttonLink, showTitle, showProducts }) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', py: 14, px: 2 }}>
        <PageSEO title="Cart" type="noindex" />
        <Box sx={{ width: 72, height: 72, borderRadius: '50%', border: '1.5px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'center', mb: 2.5 }}>
            <ShoppingBagOutlinedIcon sx={{ fontSize: 30, color: 'text.disabled' }} />
        </Box>
        {showTitle && <Typography variant="h6" fontWeight={700} letterSpacing={-0.4} gutterBottom>{title || 'Your cart is empty'}</Typography>}
        {showProducts && <>
        <Typography color="text.secondary" sx={{ fontSize: '0.85rem', mb: 4, textAlign: 'center', maxWidth: 260, lineHeight: 1.6 }}>
            {message || "Haven't added anything yet. Let's fix that."}
        </Typography>
        <Button variant="contained" component={Link} to={safeStorePath(buttonLink, '/products')} size="large"
            endIcon={<ArrowForwardIcon sx={{ fontSize: 16 }} />}
            sx={{ borderRadius: 1.5, px: 3.5, py: 1.3, fontWeight: 700, boxShadow: 'none', '&:hover': { boxShadow: 'none' } }}>
            {buttonLabel || 'Browse Products'}
        </Button>
        </>}
    </Box>
);

// ── Qty Stepper ───────────────────────────────────────────────────────────────
const QttyStepper = ({ qty, isUpdating, onDecrement, onIncrement, atMax }) => (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', height: 30, border: '1px solid', borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
        <IconButton aria-label="Decrease quantity" size="small" disableRipple disabled={qty <= 1 || isUpdating} onClick={onDecrement}
            sx={{ width: 28, height: 30, borderRadius: 0, color: 'text.secondary', '&:not(.Mui-disabled):hover': { bgcolor: 'action.selected' }, '&.Mui-disabled': { opacity: 0.3 } }}>
            <RemoveIcon sx={{ fontSize: 12 }} />
        </IconButton>
        <Box sx={{ minWidth: 30, height: 30, borderLeft: '1px solid', borderRight: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'background.paper' }}>
            {isUpdating ? <CircularProgress size={10} /> : <Typography sx={{ fontSize: '0.78rem', fontWeight: 700 }}>{qty}</Typography>}
        </Box>
        <IconButton aria-label="Increase quantity" size="small" disableRipple disabled={isUpdating || atMax} onClick={onIncrement}
            sx={{ width: 28, height: 30, borderRadius: 0, color: 'text.secondary', '&:not(.Mui-disabled):hover': { bgcolor: 'action.selected' }, '&.Mui-disabled': { opacity: 0.3 } }}>
            <AddIcon sx={{ fontSize: 12 }} />
        </IconButton>
    </Box>
);

// ── Cart Item Card ────────────────────────────────────────────────────────────
const CartItem = React.memo(({ item, getQty, handleUpdate, handleRemove, removingIds, updatingIds, formatPrice, cartItemStyle = {}, showPrices = true }) => {
    const product = item.product;
    const variant = item.variant;
    const digital = isDownloadItem(item);
    const downloadFile = item.variantId ? variant?.downloadFile : product?.downloadFile;
    const itemPrice = getCartItemUnitPrice(item);
    const regularPrice = getVariantRegularPrice(product, variant);
    const discountPct = getVariantDiscountPercent(product, variant);
    const isOnSale = discountPct > 0;
    const displayUnit = !digital && product?.unit ? String(product.unit).trim() : '';
    const qty = getQty(item);
    const maxQty = variant ? getAvailableStock(variant, 'stockQty') : getAvailableStock(product, 'quantity');
    const isRemoving = removingIds.has(item.id);
    const isUpdating = updatingIds.has(item.id);
    const densityPadding = cartItemStyle.density === 'compact' ? { xs: 1.25, sm: 1.5 } : cartItemStyle.density === 'spacious' ? { xs: 2.25, sm: 3 } : { xs: 1.75, sm: 2.25 };
    const cardRadius = cartItemStyle.radius === 'none' ? 0 : cartItemStyle.radius === 'small' ? 1 : cartItemStyle.radius === 'large' ? 3 : 2;
    const cardShadow = cartItemStyle.shadow === 'soft' ? '0 4px 20px rgba(0,0,0,0.08)' : cartItemStyle.shadow === 'medium' ? '0 10px 28px rgba(0,0,0,0.10)' : cartItemStyle.shadow === 'strong' ? '0 18px 44px rgba(0,0,0,0.14)' : 'none';
    const hoverSx = cartItemStyle.hoverEffect === 'lift' ? { transform: 'translateY(-2px)', borderColor: 'text.secondary', boxShadow: cardShadow === 'none' ? '0 4px 20px rgba(0,0,0,0.08)' : cardShadow } : cartItemStyle.hoverEffect === 'fade' ? { opacity: 0.92 } : { borderColor: 'text.secondary' };
    return (
        <Collapse in={!isRemoving} timeout={280} unmountOnExit>
            <Paper elevation={0} sx={{
                display: 'flex', overflow: 'hidden',
                border: '1px solid', borderColor: 'divider', borderRadius: cardRadius, boxShadow: cardShadow,
                transition: 'border-color 0.18s, box-shadow 0.18s, transform 0.18s, opacity 0.18s',
                '&:hover': hoverSx,
                opacity: isRemoving ? 0.4 : 1,
            }}>
                {/* Image */}
                <Box component={Link} to={`/products/${product?.slug}`}
                    sx={{ display: 'block', flexShrink: 0, width: { xs: 100, sm: 120 }, bgcolor: 'action.hover', borderRight: '1px solid', borderColor: 'divider', overflow: 'hidden' }}>
                    <Box component="img" {...getProductImageProps(product, variant)}
                        onError={onImageError(PLACEHOLDER_PRODUCT)}
                        sx={{ width: '100%', height: '100%', minHeight: 120, objectFit: digital ? 'contain' : 'cover', display: 'block', transition: 'transform 0.4s ease', '&:hover': { transform: 'scale(1.06)' } }} />
                </Box>
                {/* Body */}
                <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', p: densityPadding }}>
                    {/* Top */}
                    <Box sx={{ ...row('flex-start', 'space-between'), gap: 1, mb: 1.5 }}>
                        <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                            <Typography component={Link} to={`/products/${product?.slug}`}
                                sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', textDecoration: 'none', fontSize: '0.9rem', fontWeight: 700, letterSpacing: -0.2, lineHeight: 1.4, color: 'text.primary', '&:hover': { color: 'primary.main' }, transition: 'color 0.15s' }}>
                                {product?.name}
                            </Typography>
                            {variant && cartItemStyle.showVariantPill !== false && (
                                <Box sx={{ display: 'inline-block', mt: 0.6, px: 1, py: 0.2, border: '1px solid', borderColor: 'divider', borderRadius: 0.75, fontSize: '0.68rem', fontWeight: 600, color: 'text.secondary' }}>
                                    {getVariantOptionLabel(variant)}
                                </Box>
                            )}
                            {digital && (
                                <Typography variant="body2" color={isUnavailableDownload(item) ? 'error' : 'text.primary'} sx={{ mt: 0.5 }}>
                                    {isUnavailableDownload(item) ? 'Download unavailable. Remove this item to continue.' : 'Digital download after payment'}
                                </Typography>
                            )}
                            {downloadFile && (
                                <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.6 }}>
                                    {formatDownloadFile(downloadFile)}
                                </Typography>
                            )}
                            {!variant && (product?.hasVariants || (Array.isArray(product?.variants) && product.variants.length > 0)) && (
                                <Box component={Link} to={`/products/${product?.slug}`} sx={{ display: 'inline-block', mt: 0.6, px: 1, py: 0.2, bgcolor: 'warning.light', color: 'warning.dark', borderRadius: 0.75, fontSize: '0.68rem', fontWeight: 700, textDecoration: 'none' }}>
                                    Option selection required — click to choose
                                </Box>
                            )}
                        </Box>
                        {/* Line total */}
                        {showPrices && (
                            <Typography sx={{ fontSize: '1rem', fontWeight: 800, letterSpacing: -0.5, flexShrink: 0 }}>
                                {formatPrice(itemPrice * qty)}
                            </Typography>
                        )}
                    </Box>
                    {/* Bottom controls */}
                    <Box sx={{ ...row('center', 'space-between') }}>
                        <Box>
                            {showPrices && (!digital || isOnSale) && (
                                <Typography sx={{ fontSize: '0.75rem', color: 'text.disabled', fontWeight: 500 }}>
                                    {isOnSale ? (
                                        <>
                                            <Typography component="span" sx={{ textDecoration: 'line-through', fontSize: '0.75rem', color: 'text.disabled', mr: 0.5 }}>{formatPrice(regularPrice)}</Typography>
                                            <Typography component="span" sx={{ fontSize: '0.75rem', color: 'success.main', fontWeight: 700, mr: 0.5 }}>{formatPrice(itemPrice)}</Typography>
                                            {displayUnit && <Typography component="span" sx={{ fontSize: '0.75rem', color: 'text.secondary', mr: 0.5 }}>/ {displayUnit}</Typography>}
                                            <Typography component="span" sx={{ fontSize: '0.68rem', color: 'success.main', fontWeight: 700 }}>({discountPct}% off)</Typography>
                                        </>
                                    ) : (
                                        <>{formatPrice(itemPrice)}{displayUnit ? ` / ${displayUnit}` : ''}</>
                                    )}
                                </Typography>
                            )}

                            {!digital && maxQty > 0 && maxQty <= qty && (
                                <Typography sx={{ fontSize: '0.68rem', color: 'warning.main', fontWeight: 600, mt: 0.25 }}>
                                    Only {maxQty} left in stock
                                </Typography>
                            )}
                        </Box>
                        <Box sx={{ ...row('center'), gap: 0.75 }}>
                            {!digital && <QttyStepper qty={qty} isUpdating={isUpdating} atMax={qty >= maxQty}
                                onDecrement={() => handleUpdate(item.id, qty - 1)}
                                onIncrement={() => handleUpdate(item.id, qty + 1)} />}
                            <Tooltip title="Remove" placement="top" arrow>
                                <IconButton size="small" onClick={() => handleRemove(item.id)} disabled={isRemoving}
                                    sx={{ width: 30, height: 30, border: '1px solid', borderColor: 'divider', borderRadius: 1, color: 'text.disabled', '&:hover': { color: 'error.main', borderColor: 'error.light', bgcolor: 'error.lighter' }, transition: 'all 0.15s' }}>
                                    <DeleteOutlineIcon sx={{ fontSize: 14 }} />
                                </IconButton>
                            </Tooltip>
                        </Box>
                    </Box>
                </Box>
            </Paper>
        </Collapse>
    );
});

// ── Price Row ─────────────────────────────────────────────────────────────────
const PriceRow = ({ label, value, green, bold, icon }) => (
    <Box sx={{ ...row('center', 'space-between'), py: 0.7 }}>
        <Box sx={{ ...row('center'), gap: 0.75 }}>
            {icon && React.cloneElement(icon, { sx: { fontSize: 13, color: 'text.disabled' } })}
            <Typography sx={{ fontSize: '0.82rem', fontWeight: bold ? 700 : 400, color: bold ? 'text.primary' : 'text.secondary' }}>{label}</Typography>
        </Box>
        <Typography sx={{ fontSize: '0.82rem', fontWeight: bold ? 800 : 600, color: green ? 'success.main' : 'text.primary' }}>{value}</Typography>
    </Box>
);

// ── Trust badge ───────────────────────────────────────────────────────────────
const TrustBadge = ({ icon, title, sub }) => (
    <Paper elevation={0} sx={{
        border: '1px solid', borderColor: 'divider', borderRadius: 1.75, p: 1.5,
        display: 'flex', alignItems: 'flex-start', gap: 1.25,
        transition: 'border-color 0.15s', '&:hover': { borderColor: 'text.secondary' },
    }}>
        <Box sx={{ width: 30, height: 30, borderRadius: 1, bgcolor: 'action.selected', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            {React.cloneElement(icon, { sx: { fontSize: 15, color: 'text.secondary' } })}
        </Box>
        <Box>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, lineHeight: 1.3 }}>{title}</Typography>
            <Typography sx={{ fontSize: '0.67rem', color: 'text.disabled' }}>{sub}</Typography>
        </Box>
    </Paper>
);

// ── Order Summary ─────────────────────────────────────────────────────────────
const OrderSummary = ({ visibleCount, subtotal, shippingCost, shippingPending, shippingMethod, freeThreshold, taxRows, taxInclusive, estimatedTotal, offerSummary, formatPrice, onCheckout, setEnquiryOpen, checkoutEnabled, enquiryEnabled, showEnquiryButton = true, checkoutButtonLabel = 'Proceed to Checkout', enquiryButtonLabel = 'Enquire About Cart', continueShoppingLabel = 'Continue Shopping', showContinueShopping = true, summaryTitle = 'Order Summary', secureCheckoutLabel = '256-BIT SSL ENCRYPTED CHECKOUT', showSecureCheckout = true, showTrustBadges = true, checkoutBlockStyle = {}, showShipping = true, showPayments = true, showPrices = true }) => {
    const shippingFree = shippingMethod === 'free' || shippingCost === 0;
    const progressPct = freeThreshold > 0 ? Math.min((subtotal / freeThreshold) * 100, 100) : 0;
    const blockRadius = checkoutBlockStyle.radius === 'none' ? 0 : checkoutBlockStyle.radius === 'small' ? 1 : checkoutBlockStyle.radius === 'large' ? 3 : 2;
    const blockShadow = checkoutBlockStyle.shadow === 'soft' ? '0 4px 20px rgba(0,0,0,0.08)' : checkoutBlockStyle.shadow === 'medium' ? '0 10px 28px rgba(0,0,0,0.10)' : checkoutBlockStyle.shadow === 'strong' ? '0 18px 44px rgba(0,0,0,0.14)' : 'none';
    const blockPadding = checkoutBlockStyle.density === 'compact' ? { px: 2, py: 1.5 } : checkoutBlockStyle.density === 'spacious' ? { px: 3, py: 2.5 } : { px: 2.5, py: 2 };
    const headerBg = checkoutBlockStyle.headerStyle === 'accent' ? 'primary.main' : checkoutBlockStyle.headerStyle === 'plain' ? 'background.paper' : 'action.selected';
    const headerColor = checkoutBlockStyle.headerStyle === 'accent' ? 'primary.contrastText' : 'text.secondary';
    return (
        <Box data-store-component="checkoutBlock" sx={{ position: { md: 'sticky' }, top: { md: 80 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>

            {/* Main card */}
            <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: blockRadius, boxShadow: blockShadow, overflow: 'hidden' }}>

                {/* Header stripe */}
                <Box sx={{ px: 2.5, py: 1.4, bgcolor: headerBg, borderBottom: '1px solid', borderColor: 'divider', color: headerColor, ...row('center', 'space-between') }}>
                    <Typography sx={{ fontSize: '0.63rem', fontWeight: 800, letterSpacing: 2.5, textTransform: 'uppercase', color: 'text.secondary' }}>
                        {summaryTitle}
                    </Typography>
                    <Typography sx={{ fontSize: '0.7rem', color: 'text.disabled', fontWeight: 500 }}>
                        {visibleCount} {visibleCount === 1 ? 'item' : 'items'}
                    </Typography>
                </Box>

                <Box sx={blockPadding}>
                    {showPrices ? (
                        <>
                            <PriceRow label="Subtotal" value={formatPrice(subtotal)} />
                            {showShipping && (
                                <PriceRow label="Shipping" icon={<LocalShippingOutlinedIcon />}
                                    value={shippingPending ? 'Calculated at checkout' : shippingFree ? 'Free' : formatPrice(shippingCost)} green={!shippingPending && shippingFree} />
                            )}
                            {taxRows.map(r => <PriceRow key={r.label} label={r.label} value={r.value} />)}
                            {taxInclusive && <Typography sx={{ fontSize: '0.7rem', color: 'text.disabled', mt: 0.25, mb: 0.5 }}>Taxes included in price</Typography>}

                            {/* Free shipping bar */}
                            {showShipping && !shippingPending && shippingMethod === 'free_above_threshold' && shippingCost > 0 && freeThreshold > 0 && (
                                <Fade in>
                                    <Box sx={{ mt: 1.5, p: 1.5, borderRadius: 1.5, border: '1px solid', borderColor: 'divider', bgcolor: 'action.hover' }}>
                                        <Box sx={{ ...row('center', 'space-between'), mb: 0.9 }}>
                                            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'text.secondary' }}>
                                                Free shipping at {formatPrice(freeThreshold)}
                                            </Typography>
                                            <Typography sx={{ fontSize: '0.68rem', color: 'text.disabled' }}>{progressPct.toFixed(0)}%</Typography>
                                        </Box>
                                        <Box sx={{ height: 4, bgcolor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
                                            <Box sx={{ height: '100%', bgcolor: 'primary.main', borderRadius: 2, width: `${progressPct}%`, transition: 'width 0.5s ease' }} />
                                        </Box>
                                        <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', mt: 0.75 }}>
                                            Add <Box component="strong" sx={{ color: 'text.primary' }}>{formatPrice(freeThreshold - subtotal)}</Box> more to qualify
                                        </Typography>
                                    </Box>
                                </Fade>
                            )}

                            {offerSummary?.bestCoupon && (
                                <Alert icon={<LocalOfferOutlinedIcon sx={{ fontSize: 14 }} />}
                                    severity={offerSummary.autoAppliedCoupon ? 'success' : 'info'}
                                    sx={{ mt: 1.75, borderRadius: 1.5, fontSize: '0.75rem', py: 0.25, px: 1.25 }}>
                                    <strong>{offerSummary.autoAppliedCoupon
                                        ? `${offerSummary.autoAppliedCoupon.coupon.name || offerSummary.autoAppliedCoupon.coupon.code} auto-applies.`
                                        : `${offerSummary.bestCoupon.coupon.name || offerSummary.bestCoupon.coupon.code} available.`}
                                    </strong>
                                    {` Save ${formatPrice(offerSummary.bestCoupon.totalDiscount || 0)}.`}
                                </Alert>
                            )}

                            <Box sx={{ my: 2, borderTop: '1px solid', borderColor: 'divider' }} />

                            {/* Total */}
                            <Box sx={{ ...row('flex-end', 'space-between'), mb: 0.25 }}>
                                <Box>
                                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>Estimated Total</Typography>
                                    <Typography sx={{ fontSize: '0.68rem', color: 'text.disabled' }}>{shippingPending ? 'Delivery charges and any delivery tax are added at checkout' : showShipping ? 'Final delivery fee and tax confirmed at checkout' : 'Final tax confirmed at checkout'}</Typography>
                                </Box>
                                <Typography sx={{ fontSize: '1.55rem', fontWeight: 900, letterSpacing: -1, color: 'primary.main', lineHeight: 1.1 }}>
                                    {formatPrice(estimatedTotal)}
                                </Typography>
                            </Box>
                        </>
                    ) : (
                        <Box sx={{ py: 1 }}>
                            <Typography variant="body2" color="text.secondary">
                                Pricing is not displayed on the storefront.
                            </Typography>
                        </Box>
                    )}

                    {checkoutEnabled && (
                        <Button variant="contained" fullWidth size="large" onClick={onCheckout}
                            endIcon={<ArrowForwardIcon sx={{ fontSize: 16 }} />}
                            sx={{ mt: 2, py: 1.55, borderRadius: 1.5, fontWeight: 800, fontSize: '0.88rem', letterSpacing: 0.6, boxShadow: 'none', '&:hover': { boxShadow: 'none', filter: 'brightness(1.08)' } }}>
                            {checkoutButtonLabel}
                        </Button>
                    )}
                    {enquiryEnabled && showEnquiryButton && (
                        <Button variant="outlined" color="secondary" fullWidth size="large" onClick={() => setEnquiryOpen(true)}
                            startIcon={<HelpOutlineIcon sx={{ fontSize: 16 }} />}
                            sx={{ mt: checkoutEnabled ? 1 : 2, py: 1.55, borderRadius: 1.5, fontWeight: 700, fontSize: '0.88rem' }}>
                            {enquiryButtonLabel}
                        </Button>
                    )}
                    {showContinueShopping && <Button fullWidth component={Link} to="/products"
                        sx={{ mt: 0.75, fontSize: '0.78rem', fontWeight: 500, color: 'text.secondary', py: 0.75 }}>
                        ← {continueShoppingLabel}
                    </Button>}
                </Box>

                {/* Secure strip */}
                {showSecureCheckout && <Box sx={{ px: 2.5, py: 1.1, borderTop: '1px solid', borderColor: 'divider', bgcolor: 'action.hover', ...row('center', 'center'), gap: 0.75 }}>
                    <LockIcon sx={{ fontSize: 11, color: 'text.disabled' }} />
                    <Typography sx={{ fontSize: '0.67rem', color: 'text.disabled', fontWeight: 600, letterSpacing: 0.4 }}>
                        {secureCheckoutLabel}
                    </Typography>
                </Box>}
            </Paper>

            {/* Trust badges 2×2 */}
            {showTrustBadges && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
                    <TrustBadge icon={<CachedIcon />} title="Easy Returns" sub="30-day hassle-free" />
                    <TrustBadge icon={<VerifiedIcon />} title="100% Authentic" sub="Guaranteed genuine" />
                    <TrustBadge icon={<LocalShippingOutlinedIcon />} title="Fast Delivery" sub="Tracked & insured" />
                    <TrustBadge icon={<HeadsetMicIcon />} title="24/7 Support" sub="Always here for you" />
                </Box>
            )}

            {/* Payment methods */}
            {showPayments && (
            <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.75, px: 2, py: 1.25, ...row('center', 'space-between') }}>
                <Typography sx={{ fontSize: '0.63rem', color: 'text.disabled', fontWeight: 800, letterSpacing: 2 }}>WE ACCEPT</Typography>
                <Box sx={{ display: 'flex', gap: 0.75 }}>
                    {['VISA', 'MC', 'UPI', 'COD'].map(m => (
                        <Box key={m} sx={{ px: 0.75, py: 0.3, border: '1px solid', borderColor: 'divider', borderRadius: 0.75, bgcolor: 'action.hover', fontSize: '0.6rem', fontWeight: 800, color: 'text.secondary', letterSpacing: 0.5 }}>
                            {m}
                        </Box>
                    ))}
                </Box>
            </Paper>
            )}
        </Box>
    );
};

// ── Page ──────────────────────────────────────────────────────────────────────
const CartPage = () => {
    const { cart, loading, error, fetchCart, updateItem, removeItem, clearCart, moveItems } = useCart();
    const { notify } = useNotification();
    const { formatPrice } = useCurrency();
    const { settings } = useSettings();
    const { user } = useContext(AuthContext);
    const navigate = useNavigate();
    const [offerSummary, setOfferSummary] = useState(null);
    const [clearing, setClearing] = useState(false);
    const [enquiryOpen, setEnquiryOpen] = useState(false);
    const cartEnabled = useFeatureVisible('cart', 'storefront');
    const featuresResolved = useFeaturesResolved();
    const checkoutEnabled = useFeatureVisible('checkout', 'storefront');
    const enquiryEnabled = useFeature('enquiry');
    const showShipping = useFeatureVisible('shipping', 'storefront');
    const showPayments = useFeatureVisible('payments', 'storefront');
    const pricingVisible = useFeatureVisible('pricing', 'storefront');
    const showPrice = useFeature('showPrice');
    const showPrices = pricingVisible && showPrice !== false;
    const cartPage = settings?.cartPage || {};
    const showCartTitle = cartPage.showCartTitle !== false;
    const showCartProducts = cartPage.showCartProducts !== false;
    const showCartSummary = cartPage.showCartSummary !== false;
    const cartItemStyle = useComponentStyles('cartItem');
    const checkoutBlockStyle = useComponentStyles('checkoutBlock');
    const cartLayout = cartPage.layout || 'standard';
    const isCompactCart = cartLayout === 'compact';
    const showCartTrustBadges = cartPage.showTrustBadges !== false;
    const showPaymentMethods = showPayments && cartPage.showPaymentMethods !== false;
    const showSecureCheckout = cartPage.showSecureCheckout !== false;
    const showClearCart = cartPage.showClearCart !== false;
    const showContinueShopping = cartPage.showContinueShopping !== false;
    const showEnquiryButton = cartPage.showEnquiryButton !== false;
    const emptyStateText = cartPage.emptyStateText || "Haven't added anything yet. Let's fix that.";

    useEffect(() => {
        if (featuresResolved && !cartEnabled) {
            navigate('/');
        }
    }, [featuresResolved, cartEnabled, navigate]);

    const items = useMemo(() => sortCartItems(cart?.items || []), [cart?.items]);
    const { getQty, handleUpdate, handleRemove, removingIds, updatingIds } = useOptimisticCart(updateItem, removeItem);

    const subtotal = items.reduce((sum, item) => sum + getCartItemUnitPrice(item) * getQty(item), 0);
    const shippingMethod = settings?.shipping?.method || 'flat_rate';
    const flatRate = parseFloat(settings?.shipping?.flatRate || 0);
    const freeThreshold = parseFloat(settings?.shipping?.freeThreshold || 0);
    const hasDownloads = items.some(isDownloadItem);
    const hasPhysicalItems = items.some((item) => !isDownloadItem(item) && item.product?.requiresShipping !== false);
    const shippingPending = hasPhysicalItems && settings?.shipping?.pricingMode !== 'standard';
    let shippingCost = 0;
    if (hasPhysicalItems && !shippingPending) {
        if (shippingMethod === 'flat_rate') shippingCost = flatRate;
        else if (shippingMethod === 'free_above_threshold') shippingCost = subtotal >= freeThreshold ? 0 : flatRate;
    }

    const taxSummary = useMemo(() => calculateTaxSummary({
        items,
        settings,
        quantityResolver: (item) => getQty(item),
        priceResolver: (item) => getCartItemUnitPrice(item),
    }), [items, settings, getQty]);
    const taxAmount = taxSummary.totalTax;
    const estimatedTotal = subtotal + shippingCost + taxAmount;
    const taxRows = taxSummary.taxRows.map((row) => ({ label: row.label, value: formatPrice(row.amount) }));
    const taxInclusive = taxSummary.isInclusive;

    const couponsEnabled = useFeature('coupons');
    const showAvailableCoupons = useFeature('showAvailableCoupons');

    useEffect(() => {
        if (!user || items.length === 0 || !couponsEnabled || !showAvailableCoupons) { setOfferSummary(null); return; }
        getEligibleCoupons({ subtotal, shippingCost })
            .then(res => setOfferSummary(res.data?.data || null))
            .catch(() => setOfferSummary(null));
    }, [user, items.length, subtotal, shippingCost, couponsEnabled, showAvailableCoupons]);

    const handleClearCart = async () => {
        setClearing(true);
        try { await clearCart(); }
        catch (err) { notify(getApiErrorMessage(err, 'Could not clear your cart. Please try again.'), 'error'); }
        finally { setClearing(false); }
    };

    const blocked = items.filter(item => item.deliveryBlocked);
    const available = items.filter(item => !item.deliveryBlocked);
    const [saved, setSaved] = useState([]);
    const [moving, setMoving] = useState(false);
    const [savedError, setSavedError] = useState(false);
    useEffect(() => {
        let active = true;
        setSaved([]);
        if (cartEnabled) cartService.getSaved().then(res => {
            if (active) { setSaved(res.data.data); setSavedError(false); }
        }).catch(() => { if (active) setSavedError(true); });
        return () => { active = false; };
    }, [cart, user?.id, cartEnabled]);

    const move = async (action, ids, proceed = false) => {
        setMoving(true);
        try {
            const next = await moveItems(action, ids);
            if (proceed && next.items.length && !next.items.some(i => i.deliveryBlocked || isUnavailableDownload(i))) {
                navigate('/checkout');
            }
        } catch (err) {
            notify(getApiErrorMessage(err, 'Could not update your cart. Please try again.'), 'error');
            await fetchCart();
        } finally { setMoving(false); }
    };
    const savedPanel = savedError ? <Alert severity="warning">Could not load saved items. Refresh to try again.</Alert> :
        saved.length > 0 && <Paper variant="outlined" sx={{ p: 2, my: 2 }}>
            <Typography variant="h6">Saved for later</Typography>
            {saved.map(item => <Box key={item.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ flex: 1 }}>{item.product.name} {item.variant && getVariantOptionLabel(item.variant)} × {item.quantity}</Typography>
                <Button disabled={moving || item.deliveryBlocked} onClick={() => move('restore', [item.id])}>
                    {item.deliveryBlocked ? 'Temporarily unavailable' : 'Move to cart'}
                </Button>
                <Button disabled={moving} onClick={() => move('discard', [item.id])}>Remove</Button>
            </Box>)}
        </Paper>;

    const handleCheckout = () => {
        if (blocked.length || moving) return;
        const itemNeedingOption = items.find(
            (item) => !item.variantId && (item.product?.hasVariants || (Array.isArray(item.product?.variants) && item.product.variants.length > 0))
        );
        if (itemNeedingOption) {
            notify(`Please select options for "${itemNeedingOption.product?.name || 'an item'}" before proceeding to checkout.`, 'error');
            return;
        }
        navigate('/checkout');
    };

    if (loading) return <CartSkeleton />;
    if (error) return (
        <Container maxWidth="lg" sx={{ py: 5 }}>
            <Alert severity="error" action={<Button color="inherit" onClick={fetchCart}>Try again</Button>}>
                {error}
            </Alert>
        </Container>
    );
    if (items.length === 0) return <>
        <Container>{savedPanel}</Container>
        <EmptyCart
            showTitle={showCartTitle}
            showProducts={showCartProducts}
            title={cartPage.emptyStateTitle}
            message={emptyStateText}
            buttonLabel={cartPage.emptyStateButtonLabel}
            buttonLink={cartPage.emptyStateButtonLink}
        />
    </>;

    const visibleItems = items.filter(i => !removingIds.has(i.id));
    const visibleCount = visibleItems.reduce((s, i) => s + getQty(i), 0);

    return (
        <Container maxWidth={isCompactCart ? 'md' : 'lg'} sx={{ py: { xs: 3, md: 5 } }}>
            <PageSEO title="Cart" type="noindex" />

            {blocked.length > 0 && <Alert severity="info" sx={{ mb: 2 }}>
                <Typography>Temporarily unavailable</Typography>
                {blocked.map(item => <div key={item.id}>{item.product.name} {item.variant && getVariantOptionLabel(item.variant)} × {item.quantity}</div>)}
                <Button disabled={moving || updatingIds.size > 0 || removingIds.size > 0}
                    onClick={() => move('save', blocked.map(item => item.id))}>Save for later</Button>
                {checkoutEnabled && available.length > 0 && !available.some(isUnavailableDownload) &&
                    <Button disabled={moving || updatingIds.size > 0 || removingIds.size > 0}
                        onClick={() => move('save', blocked.map(item => item.id), true)}>
                        Save for later and check out {available.reduce((n, item) => n + item.quantity, 0)} available units
                    </Button>}
            </Alert>}
            {savedPanel}
            {/* Header */}
            <Box sx={{ mb: { xs: 3, md: 4 }, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                {showCartTitle && <Box>
                    <Typography sx={{ fontSize: '0.63rem', fontWeight: 800, letterSpacing: 2.5, textTransform: 'uppercase', color: 'text.disabled', mb: 0.25, display: 'block' }}>
                        {cartPage.cartSubtitle || 'Review your order'}
                    </Typography>
                    <Typography variant="h4" component="h1" fontWeight={800} letterSpacing={-0.8} lineHeight={1.1}>
                        {cartPage.cartTitle || 'Shopping Cart'}{' '}
                        <Box component="span" sx={{ fontSize: '0.95rem', fontWeight: 400, color: 'text.disabled', letterSpacing: 0 }}>
                            ({visibleCount})
                        </Box>
                    </Typography>
                </Box>}
                {showContinueShopping && <Button component={Link} to="/products" size="small"
                    sx={{ color: 'text.secondary', fontSize: '0.78rem', fontWeight: 500 }}>
                    ← {cartPage.continueShoppingLabel || 'Continue shopping'}
                </Button>}
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: isCompactCart || !showCartProducts || !showCartSummary ? '1fr' : 'minmax(0, 1fr) 400px' }, gap: { xs: 3, md: 3.5 }, alignItems: 'start' }}>

                {/* Items */}
                {showCartProducts && <Box data-store-component="cartItem">
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        {items.map(item => (
                            <CartItem key={item.id} item={item} getQty={getQty}
                                handleUpdate={handleUpdate} handleRemove={handleRemove}
                                removingIds={removingIds} updatingIds={updatingIds} formatPrice={formatPrice} cartItemStyle={cartItemStyle} showPrices={showPrices} />
                        ))}
                    </Box>

                    {/* Clear all */}
                    {showClearCart && <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 1 }}>
                        <Button size="small" disabled={clearing} onClick={handleClearCart}
                            startIcon={clearing ? <CircularProgress size={10} /> : <DeleteOutlineIcon sx={{ fontSize: 13 }} />}
                            sx={{ color: 'text.disabled', fontSize: '0.72rem', fontWeight: 500, '&:hover': { color: 'error.main', bgcolor: 'transparent' }, transition: 'color 0.15s' }}>
                            {clearing ? 'Clearing…' : (cartPage.clearCartLabel || 'Clear all items')}
                        </Button>
                    </Box>}

                    {/* Cart breakdown summary bar */}
                    {visibleItems.length >= 2 && (
                        <Fade in>
                            <Paper elevation={0} sx={{ mt: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
                                <Box sx={{ px: 2, py: 1, bgcolor: 'action.hover', borderBottom: '1px solid', borderColor: 'divider' }}>
                                    <Typography sx={{ fontSize: '0.63rem', fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase', color: 'text.secondary' }}>
                                        Cart Breakdown
                                    </Typography>
                                </Box>
                                <Box sx={{ display: 'grid', gridTemplateColumns: showPrices ? 'repeat(3, 1fr)' : 'repeat(2, 1fr)', px: 2, py: 1.75 }}>
                                    {[
                                        { label: 'Items', val: visibleItems.length },
                                        { label: 'Total units', val: visibleCount },
                                        ...(showPrices ? [{ label: 'Subtotal', val: formatPrice(subtotal) }] : []),
                                    ].map(({ label, val }, i, arr) => (
                                        <Box key={label} sx={{ textAlign: i === arr.length - 1 ? 'right' : i === 1 && arr.length > 2 ? 'center' : 'left', borderRight: i < arr.length - 1 ? '1px solid' : 'none', borderColor: 'divider', pr: i < arr.length - 1 ? 2 : 0, pl: i > 0 ? 2 : 0 }}>
                                            <Typography sx={{ fontSize: '0.68rem', color: 'text.disabled', mb: 0.25 }}>{label}</Typography>
                                            <Typography sx={{ fontSize: '0.9rem', fontWeight: 800, letterSpacing: -0.3 }}>{val}</Typography>
                                        </Box>
                                    ))}
                                </Box>
                            </Paper>
                        </Fade>
                    )}
                </Box>}

                {/* Summary */}
                {showCartSummary && <OrderSummary
                    visibleCount={visibleCount} subtotal={subtotal}
                    shippingCost={shippingCost} shippingPending={shippingPending} shippingMethod={shippingMethod} freeThreshold={freeThreshold}
                    taxRows={taxRows} taxInclusive={taxInclusive}
                    estimatedTotal={estimatedTotal} offerSummary={offerSummary}
                    formatPrice={formatPrice} onCheckout={handleCheckout}
                    setEnquiryOpen={setEnquiryOpen}
                    checkoutEnabled={checkoutEnabled && !moving && !blocked.length && !items.some(isUnavailableDownload)}
                    enquiryEnabled={enquiryEnabled}
                    showEnquiryButton={showEnquiryButton}
                    checkoutButtonLabel={cartPage.checkoutButtonLabel || 'Proceed to Checkout'}
                    enquiryButtonLabel={cartPage.enquiryButtonLabel || 'Enquire About Cart'}
                    continueShoppingLabel={cartPage.continueShoppingLabel || 'Continue Shopping'}
                    showContinueShopping={showContinueShopping}
                    summaryTitle={cartPage.summaryTitle || 'Order Summary'}
                    secureCheckoutLabel={cartPage.secureCheckoutLabel || '256-BIT SSL ENCRYPTED CHECKOUT'}
                    showSecureCheckout={showSecureCheckout}
                    showTrustBadges={showCartTrustBadges && !hasDownloads}
                    checkoutBlockStyle={checkoutBlockStyle}
                    showShipping={showShipping && hasPhysicalItems}
                    showPayments={showPaymentMethods && !hasDownloads}
                    showPrices={showPrices}
                />}
            </Box>


            {clearing && (
                <Box sx={{ position: 'fixed', inset: 0, bgcolor: 'rgba(255,255,255,0.7)', zIndex: 9999, ...row('center', 'center'), backdropFilter: 'blur(2px)' }}>
                    <CircularProgress color="inherit" />
                </Box>
            )}
            <EnquiryModal
                open={enquiryOpen}
                onClose={() => setEnquiryOpen(false)}
                cartItems={items}
            />
        </Container>
    );
};

export default CartPage;
