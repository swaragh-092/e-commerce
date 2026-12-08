import React, { useState, useEffect, useContext, useMemo, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
    Box, Container, Typography, Button, Divider, Paper, TextField,
    CircularProgress, Alert, Radio, RadioGroup,
    FormControlLabel, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
    Grid, IconButton, Checkbox, Collapse, Autocomplete, Stack,
} from '@mui/material';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LocationOnIcon from '@mui/icons-material/LocationOn';
import LockIcon from '@mui/icons-material/Lock';
import PhoneIcon from '@mui/icons-material/Phone';
import PaymentsIcon from '@mui/icons-material/Payments';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import { useLocation, useNavigate } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';
import { useSettings, useCurrency, useFeature, useFeatureVisible, useFeaturesResolved, useComponentStyles } from '../../hooks/useSettings';
import { useCart } from '../../hooks/useCart';
import { getSessionId } from '../../services/cartService';
import api from '../../services/api';
import loadScript from '../../utils/loadPaymentScript';
import { userService } from '../../services/userService';
import { orderService } from '../../services/orderService';
import paymentService from '../../services/paymentService';
import { validateCoupon, getEligibleCoupons } from '../../services/adminService';
import { calculateShipping } from '../../services/shippingService';
import { getProductById } from '../../services/productService';
import PageSEO from '../../components/common/PageSEO';
import { getCartItemUnitPrice } from '../../utils/variantPricing';
import CenteredLoader from '../../components/common/CenteredLoader';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import { getStoreName } from '../../utils/store';
import { getCampaignAttribution } from '../../utils/campaignAttribution';
import { INDIAN_STATES } from '../../utils/indianStates';

import { getBadgeChipProps, getFormControlSize, getFormControlSx } from '../../utils/componentStyles';

import { calculateTaxSummary } from '../../utils/gst';


const EMPTY_ADDR = {
    label: '', fullName: '', phone: '',
    addressLine1: '', addressLine2: '',
    city: '', state: '', postalCode: '', country: '',
    isDefault: false,
    gstin: '',
};

const PAYMENT_METHOD_OPTIONS = [
    { id: 'razorpay', title: 'Pay Online (Razorpay)', description: 'Credit / Debit card, UPI, Netbanking' },
    { id: 'stripe', title: 'Pay Online (Stripe)', description: 'Cards and supported Stripe payment methods' },
    { id: 'payu', title: 'Pay Online (PayU)', description: 'Cards, UPI, Netbanking and wallets' },
    { id: 'cashfree', title: 'Pay Online (Cashfree)', description: 'UPI, cards, netbanking and wallets' },
    { id: 'cod', title: 'Cash on Delivery (COD)', description: 'Pay when your order arrives' },
];

const DEFAULT_ENABLED_PAYMENT_METHODS = {
    razorpay: true,
    stripe: false,
    payu: false,
    cashfree: false,
    cod: true,
};

const normalizeBuyNowQuantity = (value) => {
    const parsedQuantity = Number(value);
    if (!Number.isFinite(parsedQuantity)) return 1;
    return Math.max(1, Math.floor(parsedQuantity));
};

const normalizeBuyNowItem = (item) => {
    if (!item?.productId) return null;
    const product = item.product && typeof item.product === 'object' ? item.product : null;
    const variant = item.variant && typeof item.variant === 'object' ? item.variant : null;
    const hasProductIdentity = Boolean(product?.id || product?.name);
    const hasPriceData = Boolean(
        product && (
            product.effectivePrice != null || product.price != null || product.salePrice != null ||
            variant?.unitPrice != null || variant?.priceModifier != null
        )
    );
    if (!hasProductIdentity || !hasPriceData) return null;
    const requiresShipping = item.requiresShipping !== undefined
        ? item.requiresShipping
        : (product?.requiresShipping !== undefined ? product.requiresShipping : undefined);
    return {
        id: item.id || `${item.productId}-${item.variantId || variant?.id || 'base'}`,
        productId: item.productId,
        variantId: item.variantId ?? variant?.id ?? null,
        quantity: normalizeBuyNowQuantity(item.quantity),
        requiresShipping,
        product: {
            ...product,
            id: product.id || item.productId,
            name: product.name || 'Product',
            requiresShipping,
        },
        variant: variant ? { ...variant, id: variant.id || item.variantId || null } : null,
    };
};

const createCheckoutSessionId = () => {
    try {
        let id = sessionStorage.getItem('checkoutSessionId');
        if (!id) {
            id = uuidv4();
            sessionStorage.setItem('checkoutSessionId', id);
        }
        return id;
    } catch (_) {
        return uuidv4();
    }
};

const getOrderSubmissionKey = async (checkoutSessionId, orderPayload) => {
    const payloadForFingerprint = { ...orderPayload };
    delete payloadForFingerprint.checkoutSessionId;
    delete payloadForFingerprint.utmSource;
    delete payloadForFingerprint.utmMedium;
    delete payloadForFingerprint.utmCampaign;
    delete payloadForFingerprint.idempotencyKey;
    const bytes = new TextEncoder().encode(JSON.stringify(payloadForFingerprint));
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const storageKey = `pendingOrderSubmission:${checkoutSessionId}`;
    try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
        if (saved?.fingerprint === fingerprint && saved?.idempotencyKey) return saved.idempotencyKey;
        const idempotencyKey = uuidv4();
        sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, idempotencyKey }));
        return idempotencyKey;
    } catch (_) {
        return uuidv4();
    }
};

// Section wrapper — shows locked/completed state when not active
const Section = ({ step, activeSection, completedSections, title, icon, summary, onEdit, children, radius }) => {
    const isActive = activeSection === step;
    const isCompleted = completedSections.includes(step);
    const isLocked = !isActive && !isCompleted;

    return (
        <Paper
            elevation={0}
            sx={{
                border: '1px solid',
                borderColor: isActive ? 'primary.main' : 'divider',
                borderRadius: radius,
                overflow: 'hidden',
                transition: 'border-color 0.2s',
                mb: 1.5,
                opacity: isLocked ? 0.55 : 1,
            }}
        >
            {/* Header */}
            <Box sx={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                px: { xs: 2.5, md: 3 }, py: 2,
                bgcolor: 'background.paper',
            }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    {isCompleted && !isActive ? (
                        <CheckCircleIcon sx={{ color: 'success.main', fontSize: 22 }} />
                    ) : (
                        <Box sx={{
                            width: 22, height: 22, borderRadius: '50%',
                            bgcolor: isActive ? 'primary.main' : 'text.disabled',
                            color: 'background.paper', display: 'flex', alignItems: 'center',
                            justifyContent: 'center', fontSize: 12, fontWeight: 700,
                        }}>
                            {step}
                        </Box>
                    )}
                    <Typography variant="subtitle1" fontWeight={isActive ? 700 : 600} color={isLocked ? 'text.disabled' : 'text.primary'}>
                        {title}
                    </Typography>
                </Box>
                {isCompleted && !isActive && onEdit && (
                    <Button size="small" variant="text" onClick={onEdit} sx={{ fontSize: 13, fontWeight: 600 }}>
                        Change
                    </Button>
                )}
            </Box>

            {/* Completed summary (collapsed) */}
            {isCompleted && !isActive && summary && (
                <Box sx={{ px: 3, pb: 2, pt: 0 }}>
                    {summary}
                </Box>
            )}

            {/* Active content */}
            <Collapse in={isActive} unmountOnExit={false}>
                <Box sx={{ px: { xs: 2.5, md: 3 }, pb: 3, pt: 1 }}>
                    {children}
                </Box>
            </Collapse>
        </Paper>
    );
};

const CheckoutPage = () => {
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useContext(AuthContext);
    const { settings } = useSettings();
    const checkoutStyle = settings?.checkoutPage || {};
    const storeName = getStoreName(settings);
    const { formatPrice } = useCurrency();
    const { notify } = useNotification();
    const checkoutBlockStyle = useComponentStyles('checkoutBlock');
    const formControlStyle = useComponentStyles('formControl');
    const badgeChipStyle = useComponentStyles('badgeChip');
    const formFieldProps = useMemo(() => ({
        size: getFormControlSize(formControlStyle),
        variant: formControlStyle.variant === 'filled' ? 'filled' : 'outlined',
        sx: getFormControlSx(formControlStyle),
    }), [formControlStyle]);
    const badgeChipProps = useMemo(() => getBadgeChipProps(badgeChipStyle), [badgeChipStyle]);
    const themedChipProps = (overrides = {}) => ({
        ...badgeChipProps,
        ...overrides,
        sx: { ...badgeChipProps.sx, ...(overrides.sx || {}) },
    });
    const { cart, clearCart } = useCart();

    const buyNowItem = useMemo(() => {
        return location.state?.fromBuyNow ? normalizeBuyNowItem(location.state?.buyNowItem) : null;
    }, [location.state?.fromBuyNow, location.state?.buyNowItem]);
    const couponBuyNowItem = useMemo(() => buyNowItem ? {
        productId: buyNowItem.productId,
        variantId: buyNowItem.variantId || null,
        quantity: buyNowItem.quantity,
    } : undefined, [buyNowItem]);
    const hasInvalidBuyNowState = Boolean(location.state?.fromBuyNow) && !buyNowItem;

    const checkoutEnabled = useFeatureVisible('checkout', 'storefront');
    const cartEnabled = useFeatureVisible('cart', 'storefront');
    const paymentsVisible = useFeatureVisible('payments', 'storefront');
    const shippingVisible = useFeatureVisible('shipping', 'storefront');
    const pricingVisible = useFeatureVisible('pricing', 'storefront');
    const showPrice = useFeature('showPrice');
    const showPrices = pricingVisible && showPrice !== false;
    const guestCheckoutEnabled = useFeature('guestCheckout');
    const featuresResolved = useFeaturesResolved();

    useEffect(() => {
        if (featuresResolved && (!checkoutEnabled || !cartEnabled)) {
            navigate('/');
        }
    }, [featuresResolved, checkoutEnabled, cartEnabled, navigate]);

    const isBuyNowFlow = useMemo(() => Boolean(buyNowItem), [buyNowItem]);
    const [buyNowProductRequiresShipping, setBuyNowProductRequiresShipping] = useState(undefined);

    useEffect(() => {
        if (isBuyNowFlow && buyNowItem?.productId && buyNowItem?.requiresShipping === undefined && buyNowItem?.product?.requiresShipping === undefined) {
            let active = true;
            getProductById(buyNowItem.productId)
                .then((data) => {
                    const prod = data?.product || data;
                    if (active && prod && typeof prod.requiresShipping === 'boolean') {
                        setBuyNowProductRequiresShipping(prod.requiresShipping);
                    }
                })
                .catch(() => {});
            return () => { active = false; };
        }
    }, [isBuyNowFlow, buyNowItem?.productId, buyNowItem?.requiresShipping, buyNowItem?.product?.requiresShipping]);

    const items = useMemo(() => (isBuyNowFlow ? [buyNowItem] : (cart?.items || [])), [isBuyNowFlow, buyNowItem, cart?.items]);
    const hasPhysicalItems = useMemo(() => {
        if (!items.length) return true;
        return items.some((item) => {
            const prod = item?.product || item;
            let req = prod?.requiresShipping;
            if (req === undefined) req = item?.requiresShipping;
            if (req === undefined && isBuyNowFlow) req = buyNowProductRequiresShipping;
            return req !== false;
        });
    }, [items, isBuyNowFlow, buyNowProductRequiresShipping]);
    const couponsEnabled = useFeature('coupons');
    const paymentSettings = settings?.payments || {};
    const enabledPaymentMethods = PAYMENT_METHOD_OPTIONS.filter((method) => {
        if (!hasPhysicalItems && method.id === 'cod') return false;
        const settingValue = paymentSettings[`${method.id}Enabled`];
        return settingValue === undefined
            ? DEFAULT_ENABLED_PAYMENT_METHODS[method.id]
            : settingValue !== false && settingValue !== 'false';
    });
    const defaultPaymentMethod = enabledPaymentMethods.some((method) => method.id === paymentSettings.defaultMethod)
        ? paymentSettings.defaultMethod
        : enabledPaymentMethods[0]?.id || '';
    const showAvailableCoupons = useFeature('showAvailableCoupons');

    // Sections: 1=address, 2=coupon (optional), 3=payment
    const SECTIONS = couponsEnabled ? [1, 2, 3] : [1, 3];
    const [activeSection, setActiveSection] = useState(1);
    const [completedSections, setCompletedSections] = useState([]);
    const [checkoutSessionId] = useState(createCheckoutSessionId);

    useEffect(() => {
        api.post('/analytics/events/checkout-started', { checkoutSessionId }).catch(() => {});
    }, [checkoutSessionId]);

    useEffect(() => {
        if (!hasPhysicalItems && activeSection === 1) {
            setCompletedSections((prev) => [...new Set([...prev, 1])]);
            setActiveSection(couponsEnabled ? 2 : 3);
        }
    }, [hasPhysicalItems, activeSection, couponsEnabled]);

    const completeSection = (section, nextSection) => {
        setCompletedSections((prev) => [...new Set([...prev, section])]);
        setActiveSection(nextSection);
    };

    const editSection = (section) => {
        setCompletedSections((prev) => prev.filter((s) => s !== section));
        setActiveSection(section);
    };

    // Addresses
    const [addresses, setAddresses] = useState([]);
    const [selectedAddressId, setSelectedAddressId] = useState('');
    const [loadingAddresses, setLoadingAddresses] = useState(true);

    // Coupon
    const [couponCode, setCouponCode] = useState('');
    const [couponResult, setCouponResult] = useState(null);
    const [couponLoading, setCouponLoading] = useState(false);
    const [publicCoupons, setPublicCoupons] = useState([]);
    const [publicCouponsLoading, setPublicCouponsLoading] = useState(false);
    const [eligibleCouponSummary, setEligibleCouponSummary] = useState(null);
    // Once the shopper explicitly removes a coupon, never auto-reapply one —
    // otherwise a shipping-cost recalc triggered by the removal itself can
    // feed back into the auto-apply effect and silently reinstate it.
    const userRemovedCouponRef = useRef(false);

    // Notes & Payment
    const [notes, setNotes] = useState('');
    const [shippingQuote, setShippingQuote] = useState(null);
    const [shippingLoading, setShippingLoading] = useState(false);
    const [shippingError, setShippingError] = useState('');
    const [shippingErrorStatus, setShippingErrorStatus] = useState(null);
    const [shippingErrorCode, setShippingErrorCode] = useState(null);
    const [shippingRetryTrigger, setShippingRetryTrigger] = useState(0);

    // Address dialog
    const blockRadius = checkoutBlockStyle.radius === 'none' ? 0 : checkoutBlockStyle.radius === 'small' ? 1 : checkoutBlockStyle.radius === 'large' ? 3 : 2;
    const blockShadow = checkoutBlockStyle.shadow === 'soft' ? '0 4px 20px rgba(0,0,0,0.08)' : checkoutBlockStyle.shadow === 'medium' ? '0 10px 28px rgba(0,0,0,0.10)' : checkoutBlockStyle.shadow === 'strong' ? '0 18px 44px rgba(0,0,0,0.14)' : 'none';
    const blockPadding = checkoutBlockStyle.density === 'compact' ? 2 : checkoutBlockStyle.density === 'spacious' ? 3 : 2.5;
    const [addrDialog, setAddrDialog] = useState({ open: false, mode: 'add', addrId: null, form: EMPTY_ADDR, saving: false, errors: {} });
    const openAddAddrDialog = () =>
        setAddrDialog({ open: true, mode: 'add', addrId: null, form: { ...EMPTY_ADDR }, saving: false, errors: {} });
    const openEditAddrDialog = (addr) =>
        setAddrDialog({
            open: true, mode: 'edit', addrId: addr.id, saving: false,
            form: {
                label: addr.label || '', fullName: addr.fullName || '', phone: addr.phone || '',
                addressLine1: addr.addressLine1 || '', addressLine2: addr.addressLine2 || '',
                city: addr.city || '', state: addr.state || '',
                postalCode: addr.postalCode || '', country: addr.country || '',
                isDefault: !!addr.isDefault,
                gstin: addr.gstin || '',
            },
            errors: {},
        });
    const setAddrField = (field, val) =>
        setAddrDialog((s) => ({ ...s, form: { ...s.form, [field]: val } }));

    const handleAddrSave = async () => {
        const { mode, addrId, form } = addrDialog;
        setAddrDialog((s) => ({ ...s, saving: true, errors: {} }));
        try {
            let saved;
            if (mode === 'add' || !user) {
                saved = await userService.createAddress({
                    ...form,
                    ...(!user ? { sessionId: getSessionId() } : {}),
                });
            } else {
                saved = await userService.updateAddress(addrId, form);
            }
            if (user) {
                const list = await userService.getAddresses();
                const addrList = Array.isArray(list) ? list : list?.rows || [];
                setAddresses(addrList);
            } else {
                setAddresses([saved]);
                try {
                    localStorage.setItem('guestCheckoutAddress', JSON.stringify(saved));
                } catch (_) {}
            }
            if (saved?.id) {
                setSelectedAddressId(saved.id);
                setCompletedSections([1]);
                setActiveSection(couponsEnabled ? 2 : 3);
            }
            setAddrDialog((s) => ({ ...s, open: false }));
        } catch (err) {
            const errData = err?.response?.data?.error;
            if (errData?.code === 'VALIDATION_ERROR' && errData?.details) {
                const validationErrors = {};
                errData.details.forEach((d) => { validationErrors[d.field] = d.message; });
                setAddrDialog((s) => ({ ...s, saving: false, errors: validationErrors }));
            } else {
                setAddrDialog((s) => ({ ...s, saving: false }));
                setError(getApiErrorMessage(err, 'Failed to save address.'));
            }
        }
    };

    const [placing, setPlacing] = useState(false);
    const [error, setError] = useState(null);
    const [guestEmail, setGuestEmail] = useState('');
    const [guestEmailError, setGuestEmailError] = useState(false);

    const [giftCardInput, setGiftCardInput] = useState('');
    const [giftCard, setGiftCard] = useState(null);
    const [giftCardError, setGiftCardError] = useState('');
    const [giftCardBusy, setGiftCardBusy] = useState(false);
    const [giftCardsAvailable, setGiftCardsAvailable] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        api.get('/gift-cards/policy', { signal: controller.signal })
            .then(({ data }) => setGiftCardsAvailable(data.data.redeemable))
            .catch(() => {});
        return () => controller.abort();
    }, []);
    const applyGiftCard = async () => {
        setGiftCardBusy(true);
        setGiftCardError('');
        try {
            const code = giftCardInput.trim().toUpperCase();
            const { data } = await api.post('/gift-cards/balance', { code });
            setGiftCard({ code, ...data.data });
        } catch (error) {
            setGiftCardError(getApiErrorMessage(error, 'This gift card could not be applied.'));
        } finally {
            setGiftCardBusy(false);
        }
    };
    const [preferredPaymentMethod, setPaymentMethod] = useState(defaultPaymentMethod || 'razorpay');
    const paymentMethod = giftCard ? 'razorpay' : preferredPaymentMethod;

    useEffect(() => {
        if (!enabledPaymentMethods.some((method) => method.id === preferredPaymentMethod)) {
            setPaymentMethod(defaultPaymentMethod);
        }
    }, [defaultPaymentMethod, enabledPaymentMethods, preferredPaymentMethod]);


    const subtotal = items.reduce((sum, item) => {
        const quantity = normalizeBuyNowQuantity(item?.quantity);
        const itemPrice = item?.product ? getCartItemUnitPrice(item) : 0;
        return sum + itemPrice * quantity;
    }, 0);

    const selectedAddress = useMemo(
        () => addresses.find((address) => address.id === selectedAddressId),
        [addresses, selectedAddressId]
    );
    const orderDiscount = couponResult?.orderDiscount || 0;
    const appliedCoupons = couponResult?.appliedCoupons || [];

    const shippingMethod = settings?.shipping?.method || 'flat_rate';
    const freeThreshold = parseFloat(settings?.shipping?.freeThreshold ?? 0);
    const shippingCost = hasPhysicalItems ? Number(shippingQuote?.shippingCost ?? 0) : 0;

    const shippingDiscount = couponResult?.freeShipping ? shippingCost : Number(couponResult?.shippingDiscount || 0);
    const effectiveShippingCost = Math.max(0, shippingCost - shippingDiscount);
    const taxSummary = useMemo(() => calculateTaxSummary({
        items,
        settings,
        destinationState: selectedAddress?.state || '',
        quantityResolver: (item) => normalizeBuyNowQuantity(item?.quantity),
        priceResolver: (item) => {
            if (!item?.product) return 0;
            const unitPrice = getCartItemUnitPrice(item);
            const quantity = normalizeBuyNowQuantity(item?.quantity);
            const itemSubtotal = unitPrice * quantity;
            if (itemSubtotal <= 0 || quantity <= 0) return 0;

            const itemKey = item.variantId ? `${item.productId}:${item.variantId}` : item.productId;
            let itemDiscount = 0;
            if (couponResult?.lineDiscounts) {
                if (typeof couponResult.lineDiscounts[itemKey] === 'number') {
                    itemDiscount = couponResult.lineDiscounts[itemKey];
                } else if (typeof couponResult.lineDiscounts[item.productId] === 'number') {
                    itemDiscount = couponResult.lineDiscounts[item.productId];
                } else {
                    itemDiscount = 0;
                }
            } else if (orderDiscount > 0 && subtotal > 0) {
                itemDiscount = (itemSubtotal / subtotal) * orderDiscount;
            }
            const taxableSubtotal = Math.max(0, itemSubtotal - itemDiscount);
            return taxableSubtotal / quantity;
        },
    }), [items, settings, selectedAddress?.state, couponResult, orderDiscount, subtotal]);
    const taxAmount = taxSummary.totalTax;
    const shippingTaxAmount = Number(shippingQuote?.taxAmount || 0);
    const shippingTaxIncluded = Boolean(shippingQuote?.taxIncluded);
    const effectiveDeliveryTax = (!shippingTaxIncluded && effectiveShippingCost > 0) ? shippingTaxAmount : 0;
    const total = Math.max(0, subtotal + effectiveShippingCost + taxAmount + effectiveDeliveryTax - orderDiscount);
    const totalPaise = Math.round(total * 100);
    const giftAppliedPaise = Math.min(totalPaise, giftCard?.available || 0);
    const onlineDuePaise = totalPaise - giftAppliedPaise;
    const itemSignature = useMemo(() => (
        items.map((item) => `${item?.productId || item?.product?.id}:${item?.variantId || item?.variant?.id || 'base'}:${normalizeBuyNowQuantity(item?.quantity)}`).join('|')
    ), [items]);
    const appliedCouponCodes = useMemo(() => appliedCoupons.map((coupon) => coupon.code).sort().join('|'), [appliedCoupons]);

    const isShippingSetupError = ['MISSING_PRODUCT_MEASUREMENTS', 'INVALID_SHIPPING_PACKAGE', 'SHIPPING_PACKAGE_CAPACITY_EXCEEDED'].includes(shippingErrorCode);
    const hasShippingIssue = hasPhysicalItems && Boolean(shippingError || shippingQuote?.serviceable === false);
    const isTemporaryShippingError = !isShippingSetupError && (shippingErrorStatus === 503 ||
        (typeof shippingError === 'string' && shippingError.toLowerCase().includes('temporarily')));

    useEffect(() => {
        if (!hasPhysicalItems || !selectedAddressId || items.length === 0) {
            setShippingQuote(null);
            setShippingError('');
            setShippingErrorStatus(null);
            setShippingErrorCode(null);
            return undefined;
        }

        let cancelled = false;
        const timer = setTimeout(async () => {
            setShippingLoading(true);
            setShippingError('');
            setShippingErrorStatus(null);
            setShippingErrorCode(null);
            try {
                const response = await calculateShipping({
                    shippingAddressId: selectedAddressId,
                    checkoutSessionId,
                    sessionId: getSessionId(),
                    paymentMethod,
                    ...(couponCode && couponResult && !couponResult.error && { couponCode }),
                    ...(appliedCouponCodes && { couponCodes: appliedCouponCodes.split('|') }),
                    ...(isBuyNowFlow && {
                        buyNowItem: {
                            productId: buyNowItem.productId,
                            variantId: buyNowItem.variantId || null,
                            quantity: buyNowItem.quantity,
                        },
                    }),
                });
                if (cancelled) return;
                const quote = response.data?.data || null;
                setShippingQuote(quote);
                setShippingErrorStatus(null);
                setShippingErrorCode(null);
                if (!quote?.serviceable) {
                    setShippingError(quote?.message || 'Delivery is not available for this address.');
                    // Reopen address section so user can select or add another address
                    setActiveSection(1);
                    setCompletedSections((prev) => prev.filter((s) => s !== 1));
                }
            } catch (err) {
                if (!cancelled) {
                    setShippingQuote(null);
                    const status = err.response?.status;
                    const code = err.response?.data?.error?.code;
                    setShippingErrorCode(code || null);
                    setShippingErrorStatus(status || 500);
                    setShippingError(['MISSING_PRODUCT_MEASUREMENTS', 'INVALID_SHIPPING_PACKAGE'].includes(code)
                        ? 'Shipping is temporarily unavailable for this item. Please contact support.'
                        : getApiErrorMessage(err, 'Could not calculate delivery for this address.'));
                    if (!['MISSING_PRODUCT_MEASUREMENTS', 'INVALID_SHIPPING_PACKAGE', 'SHIPPING_PACKAGE_CAPACITY_EXCEEDED'].includes(code)) {
                        setActiveSection(1);
                        setCompletedSections((prev) => prev.filter((s) => s !== 1));
                    }
                }
            } finally {
                if (!cancelled) setShippingLoading(false);
            }
        }, 350);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [selectedAddressId, checkoutSessionId, paymentMethod, couponCode, couponResult, appliedCouponCodes, itemSignature, isBuyNowFlow, buyNowItem, shippingRetryTrigger]);

    useEffect(() => {
        if (!shippingQuote?.expiresAt || !shippingQuote?.quoteId) return undefined;
        const expiresMs = new Date(shippingQuote.expiresAt).getTime() - Date.now();
        // If already expired (e.g. slept tab or clock skew), refresh on next tick; otherwise schedule 1s after expiry
        const delay = expiresMs <= 0 ? 0 : Math.min(expiresMs + 1000, 2147483647);
        const timer = setTimeout(() => {
            setShippingRetryTrigger((v) => v + 1);
        }, delay);
        return () => clearTimeout(timer);
    }, [shippingQuote?.expiresAt, shippingQuote?.quoteId]);

    useEffect(() => {
        if (paymentMethod === 'cod' && shippingQuote && shippingQuote.codAvailable === false) {
            const fallback = enabledPaymentMethods.find((method) => method.id !== 'cod');
            if (fallback) {
                setPaymentMethod(fallback.id);
                notify('Cash on delivery is not available for this address. Switched to online payment.', 'info');
            }
        }
    }, [paymentMethod, shippingQuote, enabledPaymentMethods, notify]);

    useEffect(() => {
        if (!user) {
            setLoadingAddresses(false);
            const savedGuest = localStorage.getItem('guestCheckoutAddress');
            if (savedGuest) {
                try {
                    const parsed = JSON.parse(savedGuest);
                    if (parsed && parsed.id) {
                        setAddresses([parsed]);
                        setSelectedAddressId(parsed.id);
                        setCompletedSections([1]);
                        setActiveSection(couponsEnabled ? 2 : 3);
                    }
                } catch (_) {}
            }
            return;
        }
        userService.getAddresses()
            .then((data) => {
                const list = Array.isArray(data) ? data : data?.rows || [];
                setAddresses(list);
                const def = list.find((a) => a.isDefault);
                // Auto-select default or first address and mark section complete
                const autoSelected = def || list[0];
                if (autoSelected) {
                    setSelectedAddressId(autoSelected.id);
                    setCompletedSections([1]);
                    setActiveSection(couponsEnabled ? 2 : 3);
                }
            })
            .catch(() => {})
            .finally(() => setLoadingAddresses(false));
    }, [user, couponsEnabled]);

    useEffect(() => {
        if (activeSection === 2 && couponsEnabled && showAvailableCoupons) {
            setPublicCouponsLoading(true);
            const checkoutEmail = user?.email || (guestEmail ? guestEmail.trim() : undefined);
            getEligibleCoupons({ subtotal, shippingCost, email: checkoutEmail, buyNowItem: couponBuyNowItem })
                .then((res) => {
                    const data = res.data?.data || {};
                    setPublicCoupons(data.eligibleCoupons || []);
                    setEligibleCouponSummary(data);
                    if (!couponCode && !userRemovedCouponRef.current) {
                        const autoCoupon = data.bestCombination?.appliedCoupons?.find((c) => c.applicationMode === 'auto');
                        if (autoCoupon) {
                            setCouponResult(data.bestCombination);
                        } else if (couponResult) {
                            setCouponResult(null);
                        }
                    }
                })
                .catch(() => {})
                .finally(() => setPublicCouponsLoading(false));
        }
    }, [activeSection, couponsEnabled, showAvailableCoupons, subtotal, shippingCost, couponCode, user?.email, guestEmail, couponBuyNowItem]);

    useEffect(() => {
        if (couponResult && !couponResult.error && !couponLoading) {
            const checkoutEmail = user?.email || (guestEmail ? guestEmail.trim() : undefined);
            if (couponCode) {
                validateCoupon({ code: couponCode, subtotal, shippingCost, email: checkoutEmail, buyNowItem: couponBuyNowItem })
                    .then((res) => {
                        setCouponResult(res.data?.data || null);
                    })
                    .catch((err) => {
                        setCouponResult({
                            orderDiscount: 0,
                            totalDiscount: 0,
                            message: getApiErrorMessage(err, 'Coupon is no longer valid for this order.'),
                            error: true,
                        });
                    });
            } else if (couponsEnabled && couponResult?.appliedCoupons?.some((c) => c.applicationMode === 'auto')) {
                getEligibleCoupons({ subtotal, shippingCost, email: checkoutEmail, buyNowItem: couponBuyNowItem })
                    .then((res) => {
                        const data = res.data?.data || {};
                        const autoCoupon = data.bestCombination?.appliedCoupons?.find((c) => c.applicationMode === 'auto');
                        if (autoCoupon) {
                            setCouponResult(data.bestCombination);
                        } else {
                            setCouponResult(null);
                        }
                    })
                    .catch(() => {});
            }
        }
    }, [subtotal, shippingCost, itemSignature, user?.email, guestEmail, couponCode, couponsEnabled, couponBuyNowItem]);

    const handleApplyCoupon = async (codeOverride) => {
        const code = codeOverride || couponCode;
        if (!code || couponLoading) return;
        if (codeOverride) setCouponCode(codeOverride);
        setCouponLoading(true);
        setCouponResult(null);
        try {
            const checkoutEmail = user?.email || (guestEmail ? guestEmail.trim() : undefined);
            const res = await validateCoupon({ code, subtotal, shippingCost, email: checkoutEmail, buyNowItem: couponBuyNowItem });
            setCouponResult(res.data?.data || null);
        } catch (err) {
            setCouponResult({ orderDiscount: 0, totalDiscount: 0, message: getApiErrorMessage(err, 'Invalid coupon code.'), error: true });
        } finally {
            setCouponLoading(false);
        }
    };

    const openRazorpayPayment = async (orderId, paymentOrder, orderNumber) => {
        await loadScript('https://checkout.razorpay.com/v1/checkout.js', 'Razorpay');

        if (!window.Razorpay) {
            throw new Error('Razorpay checkout is not available. Please try again.');
        }

        const razorpayKey = paymentOrder?.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID;
        if (!razorpayKey) {
            throw new Error('Razorpay public key is missing. Please contact support.');
        }

        const options = {
            key: razorpayKey,
            amount: paymentOrder.amount,
            currency: paymentOrder.currency,
            name: storeName,
            description: `Order #${orderId}`,
            order_id: paymentOrder.id,
            handler: async (response) => {
                try {
                    const verify = !user && giftCard
                        ? paymentService.verifyGuestGiftPayment
                        : paymentService.verifyPayment;
                    const verified = await verify(orderId, {
                        razorpay_order_id: response.razorpay_order_id,
                        razorpay_payment_id: response.razorpay_payment_id,
                        razorpay_signature: response.razorpay_signature,
                    });
                    if (verified.data?.data?.orderCancelled) {
                        navigate('/payment/failure', { state: { orderId, orderNumber, status: 'late_settlement' } });
                        return;
                    }
                    if (!isBuyNowFlow) await clearCart();
                    navigate('/payment/success', { state: { orderId, orderNumber } });
                } catch (err) {
                    setError(getApiErrorMessage(err, 'Payment verification failed.'));
                    setPlacing(false);
                }
            },
            prefill: {
                name: selectedAddress?.fullName || '',
                email: user?.email || guestEmail.trim(),
                contact: selectedAddress?.phone || '',
            },
            theme: {
                color: '#6C63FF',
            },
            modal: {
                ondismiss: async () => {
                    if (user || !giftCard) {
                        try { await paymentService.markFailed(orderId, { reason: 'checkout modal dismissed' }); } catch { /* keep order retryable */ }
                    }
                    setPlacing(false);
                },
            },
        };

        const rzp = new window.Razorpay(options);
        rzp.open();
    };

    const startOnlinePayment = async (orderId, orderNumber) => {
        const paymentResponse = !user && giftCard
            ? await paymentService.createGuestGiftPayment(orderId)
            : await paymentService.createOrder(orderId);
        const paymentOrder = paymentResponse.data?.data || paymentResponse.data;
        if (paymentOrder?.freeOrder) {
            if (!isBuyNowFlow) await clearCart();
            navigate('/payment/success', { state: { orderId, orderNumber } });
            return;
        }
        const provider = paymentOrder?.provider || paymentMethod;

        if (provider === 'stripe') {
            if (!paymentOrder?.url) throw new Error('Stripe payment session is not ready. Please try again.');
            window.location.href = paymentOrder.url;
            return;
        }

        if (provider === 'cashfree') {
            if (!paymentOrder?.paymentSessionId) throw new Error('Cashfree payment session is not ready. Please try again.');
            await loadScript('https://sdk.cashfree.com/js/v3/cashfree.js', 'Cashfree');
            const cashfree = window.Cashfree({
                mode: paymentOrder.mode || 'sandbox',
            });

            await cashfree.checkout({
                paymentSessionId: paymentOrder.paymentSessionId,
                redirectTarget: '_modal',
            });

            const verificationResponse = await paymentService.verifyPayment(orderId, { provider: 'cashfree' });
            const result = verificationResponse.data?.data || verificationResponse.data;
            if (result?.success) {
                if (!isBuyNowFlow) await clearCart();
                navigate('/payment/success', { state: { orderId, orderNumber } });
            } else {
                navigate('/payment/failure', { state: { orderId, orderNumber, status: result?.status } });
            }
            return;
        }

        if (provider === 'payu') {
            if (!paymentOrder?.action || !paymentOrder?.fields) {
                throw new Error('PayU payment session is not ready. Please try again.');
            }

            const form = document.createElement('form');
            form.method = 'POST';
            form.action = paymentOrder.action;

            Object.keys(paymentOrder.fields).forEach((key) => {
                const input = document.createElement('input');
                input.type = 'hidden';
                input.name = key;
                input.value = paymentOrder.fields[key];
                form.appendChild(input);
            });

            document.body.appendChild(form);
            form.submit();
            return;
        }

        await openRazorpayPayment(orderId, paymentOrder, orderNumber);
    };

    const handlePlaceOrder = async () => {
        if (!user && guestCheckoutEnabled === false) {
            navigate('/login', { state: { from: '/checkout' } });
            return;
        }
        if (hasPhysicalItems && !selectedAddressId) { setError('Please select a shipping address.'); return; }
        if (!user && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim())) {
            setGuestEmailError(true);
            setError('Enter a valid email address.');
            return;
        }
        if (!paymentMethod) { setError('No payment method is currently available.'); return; }
        if (!hasPhysicalItems && paymentMethod === 'cod') { setError('Cash on delivery is not available for digital products.'); return; }
        if (hasPhysicalItems && shippingLoading) { setError('Please wait while we confirm delivery availability.'); return; }
        if (hasPhysicalItems && (!shippingQuote?.quoteId || shippingQuote.serviceable === false)) {
            setError(shippingError || 'Delivery is not available for the selected address.');
            return;
        }
        setPlacing(true);
        setError(null);
        let orderPlaced = false;
        try {
            const orderPayload = {
                ...(hasPhysicalItems && selectedAddressId ? { shippingAddressId: selectedAddressId } : {}),
                ...(hasPhysicalItems && shippingQuote?.quoteId ? { shippingQuoteId: shippingQuote.quoteId } : {}),
                checkoutSessionId,
                ...getCampaignAttribution(),
                sessionId: getSessionId(),
                ...(!user && guestEmail ? { guestEmail: guestEmail.trim() } : {}),
                paymentMethod,
                ...(giftCard ? { giftCardCode: giftCard.code } : {}),
                ...(couponCode && couponResult && !couponResult.error && { couponCode }),
                ...(appliedCoupons.length > 0 && { couponCodes: appliedCoupons.map((c) => c.code) }),
                ...(notes && { notes }),
                ...(isBuyNowFlow && {
                    buyNowItem: {
                        productId: buyNowItem.productId,
                        variantId: buyNowItem.variantId || null,
                        quantity: buyNowItem.quantity,
                    },
                }),
            };
            const idempotencyKey = await getOrderSubmissionKey(checkoutSessionId, orderPayload);
            const res = await orderService.placeOrder({ ...orderPayload, idempotencyKey });

            const orderId = res?.order?.id;
            const orderNumber = res?.order?.orderNumber;
            const orderTotal = Number(res?.order?.total);
            orderPlaced = true;
            if (!orderId) {
                throw new Error('Order was created, but the order id is missing. Please check your orders and retry payment.');
            }
            if (paymentMethod === 'cod') {
                try { sessionStorage.removeItem('checkoutSessionId'); } catch (_) {}
                try { sessionStorage.removeItem(`pendingOrderSubmission:${checkoutSessionId}`); } catch (_) {}
                if (!isBuyNowFlow) await clearCart();
                navigate('/payment/success', { state: { orderId, orderNumber, isCod: true } });
            } else if (Number.isFinite(orderTotal) && Math.round(orderTotal * 100) <= (res?.order?.giftCardAmountPaise || 0)) {
                // Free order already settled server-side; no provider session.
                if (!isBuyNowFlow) await clearCart();
                navigate('/payment/success', { state: { orderId, orderNumber } });
            } else {
                await startOnlinePayment(orderId, orderNumber);
            }

        } catch (err) {
            const errCode = err?.response?.data?.error?.code;
            if (errCode === 'SHIPPING_QUOTE_STALE' || errCode === 'SHIPPING_QUOTE_EXPIRED') {
                notify('Delivery details updated. Refreshing shipping rates...', 'info');
                setShippingRetryTrigger((prev) => prev + 1);
                setError(null);
                setPlacing(false);
                return;
            }
            setError(getApiErrorMessage(
                err,
                orderPlaced
                    ? 'Order placed, but payment could not be started. Please try again from your order details.'
                    : 'Failed to place order. Please try again.'
            ));
            setPlacing(false);
        }
    };

    if (items.length === 0) {
        return (
            <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
                <Typography variant="h5">
                    {hasInvalidBuyNowState ? 'Unable to start Buy Now checkout' : 'Your cart is empty'}
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
                    {hasInvalidBuyNowState
                        ? 'This product session is missing or expired. Please return to the product page and try Buy Now again.'
                        : 'Add items to your cart to continue to checkout.'}
                </Typography>
                <Button
                    variant="contained"
                    href={hasInvalidBuyNowState ? '/products' : '/products'}
                    sx={{ mt: 2 }}
                >
                    {hasInvalidBuyNowState ? 'Back to Products' : 'Browse Products'}
                </Button>
            </Container>
        );
    }

    const totalSavings = orderDiscount + shippingDiscount;

    return (
        <Container maxWidth="lg" sx={{ py: 4 }}>
            <PageSEO title="Checkout" type="noindex" />
            <Typography variant="h4" component="h1" fontWeight={700} mb={3}>Checkout</Typography>

            {error && <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>{error}</Alert>}

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 340px' }, gap: 3, alignItems: 'start' }}>

                {/* ── Left: sections ── */}
                <Box>
                    {/* Always-visible Shipping Alert & Recovery Action Banner (Edge Case 3 & 4) */}
                    {hasShippingIssue && (
                        <Alert
                            id="checkout-shipping-error"
                            aria-live="polite"
                            aria-atomic="true"
                            severity={isTemporaryShippingError ? 'info' : 'warning'}
                            sx={{ mb: 2.5, borderRadius: blockRadius }}
                            action={
                                <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                                    {isTemporaryShippingError && (
                                        <Button
                                            color="inherit"
                                            size="small"
                                            variant="outlined"
                                            onClick={() => setShippingRetryTrigger((v) => v + 1)}
                                            sx={{ fontWeight: 600, textTransform: 'none' }}
                                        >
                                            Retry
                                        </Button>
                                    )}
                                    {!isShippingSetupError && (<Button
                                        color="inherit"
                                        size="small"
                                        variant="outlined"
                                        onClick={() => {
                                            editSection(1);
                                            if (addresses.length <= 1) {
                                                openAddAddrDialog();
                                            }
                                        }}
                                        sx={{ fontWeight: 600, textTransform: 'none' }}
                                    >
                                        Change Address
                                    </Button>)}
                                </Box>
                            }
                        >
                            <Typography variant="subtitle2" fontWeight={700}>
                                {isShippingSetupError ? 'Shipping unavailable' : isTemporaryShippingError ? 'Delivery Checking Temporarily Unavailable' : 'Delivery Not Available'}
                            </Typography>
                            <Typography variant="body2">
                                {shippingError || (shippingQuote && !shippingQuote.serviceable ? shippingQuote.message : 'Delivery is not available for this pincode. Please retry or change your address.')}
                            </Typography>
                        </Alert>
                    )}

                    {!user && guestCheckoutEnabled !== false && (
                        <Paper variant="outlined" sx={{ mb: 1.5, p: 2.5, borderRadius: blockRadius }}>
                            <TextField
                                {...formFieldProps}
                                fullWidth
                                required
                                type="email"
                                autoComplete="email"
                                label="Email address"
                                value={guestEmail}
                                onChange={(event) => {
                                    setGuestEmail(event.target.value);
                                    setGuestEmailError(false);
                                }}
                                error={guestEmailError}
                                helperText={guestEmailError ? 'Enter a valid email address.' : 'Used for delivery updates.'}
                                inputProps={{ maxLength: 255 }}
                            />
                        </Paper>
                    )}

                    {/* ── Section 1: Delivery Address ── */}
                    {!hasPhysicalItems ? (
                        <Paper variant="outlined" sx={{ mb: 3, p: 2.5, borderRadius: blockRadius, bgcolor: 'background.paper' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                <CheckCircleIcon color="success" sx={{ fontSize: 24 }} />
                                <Box>
                                    <Typography variant="subtitle2" fontWeight={600}>
                                        No shipping required
                                    </Typography>
                                    <Typography variant="body2" color="text.secondary">
                                        The items in your order do not require a shipping address.
                                    </Typography>
                                </Box>
                            </Box>
                        </Paper>
                    ) : (
                    <Section
                        step={1}
                        radius={blockRadius}
                        activeSection={activeSection}
                        completedSections={completedSections}
                        title="Delivery Address"
                        onEdit={() => editSection(1)}
                        summary={
                            selectedAddress && (
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                                        <LocationOnIcon sx={{ fontSize: 16, color: 'primary.main', mt: 0.2, flexShrink: 0 }} />
                                        <Box>
                                            <Typography variant="body2" fontWeight={600}>
                                                {selectedAddress.fullName}
                                                {selectedAddress.label ? ` · ${selectedAddress.label}` : ''}
                                            </Typography>
                                            <Typography variant="body2" color="text.secondary">
                                                {selectedAddress.addressLine1}{selectedAddress.addressLine2 ? `, ${selectedAddress.addressLine2}` : ''},{' '}
                                                {selectedAddress.city}{selectedAddress.state ? `, ${selectedAddress.state}` : ''} {selectedAddress.postalCode}, {selectedAddress.country}
                                            </Typography>
                                            {selectedAddress.phone && (
                                                <Typography variant="body2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
                                                    <PhoneIcon sx={{ fontSize: 16 }} /> {selectedAddress.phone}
                                                </Typography>
                                            )}
                                            {selectedAddress.gstin && (
                                                <Typography variant="body2" color="text.secondary">GSTIN: {selectedAddress.gstin}</Typography>
                                            )}
                                        </Box>
                                    </Box>

                                </Box>
                            )
                        }
                    >
                        {loadingAddresses ? (
                            <CenteredLoader message="Loading addresses..." minHeight="120px" />
                        ) : (
                            <>
                                {!user && (guestCheckoutEnabled === false ? (
                                    <Alert
                                        severity="warning"
                                        sx={{ mb: 2 }}
                                        action={
                                            <Button
                                                color="inherit"
                                                size="small"
                                                onClick={() => navigate('/login', { state: { from: '/checkout' } })}
                                                sx={{ fontWeight: 600, textTransform: 'none' }}
                                            >
                                                Log In
                                            </Button>
                                        }
                                    >
                                        Guest checkout is disabled for this store. Please log in or create an account to complete your purchase.
                                    </Alert>
                                ) : (
                                    <Alert
                                        severity="info"
                                        sx={{ mb: 2 }}
                                        action={
                                            <Button
                                                color="inherit"
                                                size="small"
                                                onClick={() => navigate('/login', { state: { from: '/checkout' } })}
                                                sx={{ fontWeight: 600, textTransform: 'none' }}
                                            >
                                                Log In
                                            </Button>
                                        }
                                    >
                                        Checking out as guest. Address is stored for this browser session only.
                                    </Alert>
                                ))}
                                {addresses.length === 0 ? (
                                    <Box sx={{ textAlign: 'center', py: 3 }}>
                                        <Typography color="text.secondary" mb={2}>No saved addresses yet.</Typography>
                                        <Button variant="outlined" startIcon={<AddIcon />} onClick={openAddAddrDialog}>
                                            Add Your First Address
                                        </Button>
                                    </Box>
                                ) : (
                                    <RadioGroup aria-label="Delivery address" value={selectedAddressId} onChange={(e) => setSelectedAddressId(e.target.value)}>
                                        {addresses.map((addr) => (
                                            <Paper
                                                key={addr.id}
                                                variant="outlined"
                                                sx={{
                                                    p: 2, mb: 1.5, cursor: 'pointer',
                                                    borderColor: selectedAddressId === addr.id ? 'primary.main' : 'divider',
                                                    bgcolor: selectedAddressId === addr.id ? 'action.selected' : 'background.paper',
                                                    transition: 'all 0.15s',
                                                    '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
                                                    '&:focus-within': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                                                }}
                                                onClick={() => setSelectedAddressId(addr.id)}
                                            >
                                                <Box sx={{ display: 'flex', alignItems: 'flex-start' }}>
                                                    <Radio
                                                        inputProps={{ 'aria-label': `${addr.fullName}, ${addr.addressLine1}, ${addr.city}, ${addr.postalCode}` }}
                                                        value={addr.id}
                                                        checked={selectedAddressId === addr.id}
                                                        size="small"
                                                        sx={{ mt: -0.5, mr: 0.5 }}
                                                    />
                                                    <Box sx={{ flexGrow: 1 }}>
                                                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 0.5 }}>
                                                            <Typography variant="body2" fontWeight={700}>{addr.fullName}</Typography>
                                                            {addr.label && (
                                                                <Chip {...themedChipProps({ label: addr.label, sx: { height: 20, fontSize: 11 } })} />
                                                            )}
                                                            {addr.isDefault && (
                                                                <Chip {...themedChipProps({ label: "Default", color: "primary", sx: { height: 20, fontSize: 11 } })} />
                                                            )}
                                                        </Box>
                                                        <Typography variant="body2" color="text.secondary">
                                                            {addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ''},{' '}
                                                            {addr.city}{addr.state ? `, ${addr.state}` : ''} {addr.postalCode}
                                                        </Typography>
                                                        <Typography variant="body2" color="text.secondary">{addr.country}</Typography>
                                                        {addr.phone && (
                                                            <Typography variant="body2" color="text.secondary" mt={0.5}>
                                                                Mobile: <strong>{addr.phone}</strong>
                                                            </Typography>
                                                        )}
                                                        {addr.gstin && (
                                                            <Typography variant="body2" color="text.secondary" mt={0.5}>
                                                                GSTIN: <strong>{addr.gstin}</strong>
                                                            </Typography>
                                                        )}
                                                    </Box>
                                                    <IconButton aria-label={`Edit address for ${addr.fullName}`} size="small" onClick={(e) => { e.stopPropagation(); openEditAddrDialog(addr); }}>
                                                        <EditIcon fontSize="small" />
                                                    </IconButton>
                                                </Box>
                                            </Paper>
                                        ))}
                                    </RadioGroup>
                                )}

                                <Button
                                    startIcon={<AddIcon />}
                                    variant="text"
                                    size="small"
                                    onClick={openAddAddrDialog}
                                    sx={{ mb: 2, fontWeight: 600 }}
                                >
                                    Add a new address
                                </Button>

                                {selectedAddressId && shippingVisible && (
                                    <Box sx={{ mb: 2 }}>
                                        {shippingLoading ? (
                                            <Alert severity="info" icon={<CircularProgress size={16} />}>
                                                Checking delivery availability...
                                            </Alert>
                                        ) : shippingQuote?.serviceable ? (
                                            <Alert severity="success">
                                                Delivery available{shippingQuote.estimatedDeliveryDays ? ` in ${shippingQuote.estimatedDeliveryDays} days` : ''}.
                                                {effectiveShippingCost === 0 ? ' Free shipping applied.' : showPrices ? ` Delivery fee: ${formatPrice(effectiveShippingCost)}.` : ''}
                                            </Alert>
                                        ) : null}
                                    </Box>
                                )}

                                <Box>
                                    <Button
                                        variant="contained"
                                        disabled={!selectedAddressId || shippingLoading || !shippingQuote?.quoteId || shippingQuote?.serviceable === false}
                                        aria-describedby={hasShippingIssue ? 'checkout-shipping-error' : undefined}
                                        onClick={() => completeSection(1, couponsEnabled ? 2 : 3)}
                                        sx={{ px: 4 }}
                                    >
                                        Deliver to this address
                                    </Button>
                                </Box>
                            </>
                        )}
                    </Section>
                    )}

                    {/* ── Section 2: Coupons (optional) ── */}
                    {couponsEnabled && (
                        <Section
                            step={2}
                            radius={blockRadius}
                            activeSection={activeSection}
                            completedSections={completedSections}
                            title="Coupons & Offers"
                            onEdit={() => editSection(2)}
                            summary={
                                couponResult && !couponResult.error ? (
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <LocalOfferIcon sx={{ fontSize: 16, color: 'success.main' }} />
                                        <Typography variant="body2" color="success.main" fontWeight={600}>
                                            {showPrices
                                                ? `Saving ${formatPrice(couponResult.totalDiscount || couponResult.orderDiscount || 0)} with ${appliedCoupons.length > 1 ? `${appliedCoupons.length} offers` : (couponCode || 'coupon')}`
                                                : `Offer applied: ${appliedCoupons.length > 1 ? `${appliedCoupons.length} offers` : (couponCode || 'coupon')}`}
                                        </Typography>
                                    </Box>
                                ) : (
                                    <Typography variant="body2" color="text.secondary">No coupon applied</Typography>
                                )
                            }
                        >
                            {/* Available coupons chips */}
                            {showAvailableCoupons && (
                                <Box sx={{ mb: 2 }}>
                                    <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                                        AVAILABLE OFFERS
                                    </Typography>
                                    {publicCouponsLoading ? (
                                        <CircularProgress size={18} />
                                    ) : publicCoupons.length > 0 ? (
                                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                                            {publicCoupons.map((offer) => {
                                                const c = offer.coupon || offer;
                                                const label = c.type === 'percentage'
                                                    ? `${Number(c.value)}% off`
                                                    : c.type === 'free_shipping' ? 'Free shipping'
                                                        : showPrices ? `${formatPrice(Number(c.value))} off` : 'Discount coupon';
                                                const applied = couponCode === c.code && couponResult && !couponResult.error;
                                                return (
                                                    <Chip
                                                        key={c.code}
                                                        {...themedChipProps({
                                                            icon: <LocalOfferIcon />,
                                                            label: `${c.code} — ${c.name || label}`,
                                                            onClick: () => handleApplyCoupon(c.code),
                                                            color: applied ? 'success' : 'default',
                                                            variant: applied ? 'filled' : badgeChipProps.variant,
                                                            clickable: true,
                                                            disabled: couponLoading,
                                                        })}
                                                    />
                                                );
                                            })}
                                        </Box>
                                    ) : (
                                        <Typography variant="caption" color="text.secondary">No offers available right now.</Typography>
                                    )}
                                    {showPrices && eligibleCouponSummary?.bestCoupon && !couponResult?.error && (
                                        <Alert severity="info" sx={{ mt: 1.5, py: 0.5 }}>
                                            Best offer saves {formatPrice(eligibleCouponSummary.bestCoupon.totalDiscount || 0)}
                                        </Alert>
                                    )}
                                </Box>
                            )}

                            {/* Manual entry */}
                            <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                                <TextField
                                    {...formFieldProps}
                                    placeholder="Enter coupon code"
                                    value={couponCode}
                                    onChange={(e) => { setCouponCode(e.target.value.toUpperCase()); setCouponResult(null); }}
                                    sx={{ ...formFieldProps.sx, flexGrow: 1 }}
                                    InputProps={{ sx: { fontFamily: 'monospace', fontWeight: 600, letterSpacing: 1 } }}
                                />
                                <Button
                                    variant="outlined"
                                    onClick={() => handleApplyCoupon()}
                                    disabled={!couponCode || couponLoading}
                                    sx={{ minWidth: 88 }}
                                >
                                    {couponLoading ? <CircularProgress size={18} /> : 'Apply'}
                                </Button>
                            </Box>

                            {couponResult && (
                                <Alert
                                    severity={couponResult.error ? 'error' : 'success'}
                                    sx={{ mb: 1.5 }}
                                    onClose={couponResult.error ? () => setCouponResult(null) : undefined}
                                >
                                    {couponResult.message}
                                    {!couponResult.error && showPrices && ` — You save ${formatPrice(couponResult.totalDiscount || couponResult.orderDiscount || 0)}`}
                                </Alert>
                            )}

                            {!couponResult?.error && appliedCoupons.length > 1 && (
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
                                    {appliedCoupons.map((coupon) => (
                                        <Chip
                                            key={coupon.code}
                                            {...themedChipProps({
                                                color: coupon.applicationMode === 'auto' ? 'info' : 'success',
                                                variant: 'outlined',
                                                label: showPrices ? `${coupon.code} · ${formatPrice(coupon.totalDiscount || 0)}` : coupon.code,
                                            })}
                                        />
                                    ))}
                                </Box>
                            )}

                            <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
                                <Button variant="contained" onClick={() => completeSection(2, 3)} sx={{ px: 4 }}>
                                    Continue
                                </Button>
                                {(couponResult && !couponResult.error) && (
                                    <Button
                                        variant="text"
                                        color="error"
                                        onClick={() => { userRemovedCouponRef.current = true; setCouponCode(''); setCouponResult(null); }}
                                    >
                                        Remove coupon
                                    </Button>
                                )}
                            </Box>
                        </Section>
                    )}

                    {/* ── Section 3: Payment ── */}
                    <Section
                        step={3}
                        radius={blockRadius}
                        activeSection={activeSection}
                        completedSections={completedSections}
                        title={checkoutStyle.paymentHeading || 'Payment Method'}
                        onEdit={() => editSection(3)}
                        summary={
                            <Typography variant="body2" color="text.secondary" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                {!paymentsVisible ? (
                                    <>
                                        <PaymentsIcon sx={{ fontSize: 16 }} /> Secure payment
                                    </>
                                ) : paymentMethod === 'cod' ? (
                                    <>
                                        <PaymentsIcon sx={{ fontSize: 16 }} /> Cash on Delivery
                                    </>
                                ) : (
                                    <>
                                        <CreditCardIcon sx={{ fontSize: 16 }} /> Pay Online
                                    </>
                                )}
                            </Typography>
                        }
                    >
                        {!paymentsVisible && (
                            <Alert severity="info" sx={{ mb: 2 }}>
                                Payment options are hidden on the storefront. Your order will use the store's configured payment method.
                            </Alert>
                        )}
                        {giftCardsAvailable && (
                            <Stack spacing={1} sx={{ mb: 2 }}>
                                {giftCard ? (
                                    <>
                                        <Typography>Gift card ending in {giftCard.suffix}</Typography>
                                        <Typography variant="body2">
                                            Applied {formatPrice(giftAppliedPaise / 100)}
                                            {' · '}Card balance after purchase {formatPrice((giftCard.available - giftAppliedPaise) / 100)}
                                            {' · '}Online due {formatPrice(onlineDuePaise / 100)}
                                        </Typography>
                                        {onlineDuePaise > 0 && <Typography variant="body2">The remaining amount is paid through Razorpay.</Typography>}
                                        <Button onClick={() => { setGiftCard(null); setGiftCardInput(''); }}>Remove gift card</Button>
                                    </>
                                ) : (
                                    <Stack direction="row" spacing={1}>
                                        <TextField label="Gift card code" size="small" value={giftCardInput}
                                            onChange={(event) => setGiftCardInput(event.target.value)} fullWidth />
                                        <Button onClick={applyGiftCard} disabled={giftCardBusy || !giftCardInput.trim()}>Apply</Button>
                                    </Stack>
                                )}
                                {giftCardError && <Alert severity="error">{giftCardError}</Alert>}
                            </Stack>
                        )}
                        {paymentsVisible && !giftCard && (
                        <RadioGroup
                            aria-label="Payment method"
                            value={paymentMethod}
                            onChange={(e) => {
                                if (e.target.value === 'cod' && shippingQuote?.codAvailable === false) return;
                                setPaymentMethod(e.target.value);
                            }}
                        >
                            {enabledPaymentMethods.map((method) => (
                                <Paper
                                    key={method.id}
                                    variant="outlined"
                                    onClick={() => {
                                        if (!(method.id === 'cod' && shippingQuote?.codAvailable === false)) {
                                            setPaymentMethod(method.id);
                                        }
                                    }}
                                    sx={{
                                        p: 2, mb: 1.5, cursor: 'pointer',
                                        borderColor: paymentMethod === method.id ? 'primary.main' : 'divider',
                                        bgcolor: paymentMethod === method.id ? 'action.selected' : 'background.paper',
                                        transition: 'all 0.15s',
                                    }}
                                >
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                        <Radio
                                            inputProps={{ 'aria-label': method.title }}
                                            value={method.id}
                                            checked={paymentMethod === method.id}
                                            disabled={method.id === 'cod' && shippingQuote?.codAvailable === false}
                                            size="small"
                                        />
                                        <Box sx={{ flexGrow: 1 }}>
                                            <Typography variant="body2" fontWeight={700}>{method.title}</Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {method.id === 'cod' && shippingQuote?.codAvailable === false
                                                    ? 'COD is not available for this delivery address'
                                                    : method.description}
                                            </Typography>
                                        </Box>
                                        {method.id !== 'cod' && (
                                            <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                                                {['VISA', 'UPI', 'MC'].map((brand) => (
                                                    <Chip key={brand} {...themedChipProps({ label: brand, variant: "outlined", sx: { fontSize: 10, height: 20 } })} />
                                                ))}
                                            </Box>
                                        )}
                                    </Box>
                                </Paper>
                            ))}
                        </RadioGroup>
                        )}

                        {/* Order notes */}
                        <TextField
                            fullWidth
                            {...formFieldProps}
                            label="Order notes (optional)"
                            placeholder="Special instructions for delivery..."
                            multiline
                            rows={2}
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            sx={{ mt: 2 }}
                        />
                    </Section>

                    {/* ── Items summary (always visible at bottom of left col) ── */}
                    <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: blockRadius, boxShadow: blockShadow, p: blockPadding, mt: 1.5 }}>
                        <Typography variant="subtitle2" fontWeight={600} mb={1.5} color="text.secondary">
                            ORDER ITEMS ({items.length})
                        </Typography>
                        {items.map((item) => {
                            const itemPrice = item?.product ? getCartItemUnitPrice(item) : 0;
                            const quantity = normalizeBuyNowQuantity(item?.quantity);
                            return (
                                <Box key={item.id || `${item.productId}-${item.variantId || 'base'}`}
                                    sx={{ display: 'flex', justifyContent: 'space-between', mb: 1, alignItems: 'flex-start' }}>
                                    <Box sx={{ flex: 1, pr: 2 }}>
                                        <Typography variant="body2" fontWeight={500}>
                                            {item?.product?.name || 'Product'}
                                        </Typography>
                                        {item.variant && (
                                            <Typography variant="caption" color="text.secondary">
                                                {getVariantOptionLabel(item.variant)}
                                            </Typography>
                                        )}
                                        <Typography variant="caption" color="text.secondary" display="block">
                                            Qty: {quantity}{item?.product?.unit ? ` ${String(item.product.unit).trim()}` : ''}
                                        </Typography>

                                    </Box>
                                    {showPrices && (
                                        <Typography variant="body2" fontWeight={600}>{formatPrice(itemPrice * quantity)}</Typography>
                                    )}
                                </Box>
                            );
                        })}
                    </Paper>



                </Box>

                {/* ── Right: Price breakdown + CTA ── */}
                <Box sx={{ position: { xs: 'static', md: 'sticky' }, top: { md: 80 } }}>
                    <Paper elevation={0} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: blockRadius, boxShadow: blockShadow, overflow: 'hidden' }}>
                        <Box sx={{ px: 2.5, py: 2, borderBottom: '1px solid', borderColor: 'divider' }}>
                            <Typography variant="subtitle2" fontWeight={700} color="text.secondary" letterSpacing={0.5}>
                                PRICE DETAILS
                            </Typography>
                        </Box>
                        <Box sx={{ px: 2.5, py: 2 }}>
                            {showPrices ? (
                                <>
                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                                        <Typography variant="body2" color="text.secondary">
                                            Price ({items.reduce((s, i) => s + normalizeBuyNowQuantity(i?.quantity), 0)} items)
                                        </Typography>
                                        <Typography variant="body2">{formatPrice(subtotal)}</Typography>
                                    </Box>

                                    {/* Shipping */}
                                    {shippingVisible && (
                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                                        <Typography variant="body2" color="text.secondary">Delivery Charges</Typography>
                                        {!hasPhysicalItems ? (
                                            <Typography variant="body2" color="text.secondary">Not applicable</Typography>
                                        ) : shippingLoading ? (
                                            <CircularProgress size={16} />
                                        ) : shippingError || shippingQuote?.serviceable === false ? (
                                            <Typography variant="body2" color="warning.main" fontWeight={600}>Unavailable</Typography>
                                        ) : !shippingQuote?.quoteId ? (
                                            <Typography variant="body2" color="text.secondary">Select a delivery address</Typography>
                                        ) : shippingCost === 0 ? (
                                            <Typography variant="body2" color="success.main" fontWeight={600}>FREE</Typography>
                                        ) : shippingDiscount > 0 ? (
                                            <Box sx={{ textAlign: 'right' }}>
                                                <Typography variant="body2" sx={{ textDecoration: 'line-through', color: 'text.secondary' }}>
                                                    {formatPrice(shippingCost)}
                                                </Typography>
                                                <Typography variant="body2" color="success.main" fontWeight={600}>FREE</Typography>
                                            </Box>
                                        ) : (
                                            <Typography variant="body2">{formatPrice(shippingCost)}</Typography>
                                        )}
                                    </Box>
                                    )}
                                    {shippingVisible && hasPhysicalItems && shippingQuote?.pricingSource === 'standard' && shippingMethod === 'free_above_threshold' && shippingCost > 0 && (
                                        <Typography variant="caption" color="success.main" display="block" mb={1}>
                                            Add {formatPrice(freeThreshold - subtotal)} more for free delivery
                                        </Typography>
                                    )}


                                    {/* GST breakdown */}
                                    {taxSummary.taxRows.map((row) => (
                                        <Box key={row.key} sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                                            <Typography variant="body2" color="text.secondary">{row.label}</Typography>
                                            <Typography variant="body2">{formatPrice(row.amount)}</Typography>
                                        </Box>
                                    ))}
                                    {shippingVisible && hasPhysicalItems && effectiveDeliveryTax > 0 && (
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                                            <Typography variant="body2" color="text.secondary">
                                                Tax on delivery
                                            </Typography>
                                            <Typography variant="body2">{formatPrice(effectiveDeliveryTax)}</Typography>
                                        </Box>
                                    )}
                                    {hasPhysicalItems && shippingTaxIncluded && effectiveShippingCost > 0 && (
                                        <Typography variant="caption" color="text.secondary" display="block" mb={0.5} textAlign="right">
                                            Delivery charges include tax
                                        </Typography>
                                    )}
                                    {taxSummary.isInclusive && (
                                        <Typography variant="caption" color="text.secondary" display="block" mb={1} textAlign="right">
                                            Product prices inclusive of all taxes
                                        </Typography>
                                    )}

                                    {/* Discount */}
                                    {orderDiscount > 0 && (
                                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                                            <Typography variant="body2" color="text.secondary">Coupon Discount</Typography>
                                            <Typography variant="body2" color="success.main" fontWeight={600}>−{formatPrice(orderDiscount)}</Typography>
                                        </Box>
                                    )}
                                    {appliedCoupons.length > 0 && appliedCoupons.map((coupon) => (
                                        <Box key={coupon.code} sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                                            <Typography variant="caption" color="text.secondary">
                                                {coupon.code}{coupon.applicationMode === 'auto' ? ' (auto)' : ''}
                                            </Typography>
                                            <Typography variant="caption" color="success.main">
                                                −{formatPrice(coupon.totalDiscount || 0)}
                                            </Typography>
                                        </Box>
                                    ))}

                                    <Divider sx={{ my: 1.5 }} />

                                    {/* Total */}
                                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                                        <Typography variant="subtitle1" fontWeight={700}>Total Amount</Typography>
                                        {!hasPhysicalItems ? (
                                            <Typography variant="subtitle1" fontWeight={700}>{formatPrice(total)}</Typography>
                                        ) : shippingLoading ? (
                                            <Typography variant="body2" color="text.secondary">Calculating...</Typography>
                                        ) : !selectedAddressId ? (
                                            <Typography variant="body2" color="text.secondary">Select address</Typography>
                                        ) : !shippingQuote?.quoteId || shippingQuote?.serviceable === false ? (
                                            <Typography variant="body2" color="warning.main" fontWeight={600}>Calculated after delivery check</Typography>
                                        ) : (
                                            <Typography variant="subtitle1" fontWeight={700}>{formatPrice(total)}</Typography>
                                        )}
                                    </Box>

                                    {totalSavings > 0 && (
                                        <Typography variant="body2" color="success.main" fontWeight={600} sx={{ textAlign: 'right', mt: 0.5 }}>
                                            You save {formatPrice(totalSavings)} on this order
                                        </Typography>
                                    )}
                                </>
                            ) : (
                                <Box sx={{ py: 1 }}>
                                    <Typography variant="body2" color="text.secondary">
                                        Pricing details are not displayed for this storefront.
                                    </Typography>
                                </Box>
                            )}

                            <Divider sx={{ my: 1.5 }} />

                            {/* CTA */}
                            <Button
                                fullWidth
                                variant={checkoutBlockStyle.ctaStyle === 'outline' ? 'outlined' : 'contained'}
                                color={checkoutBlockStyle.ctaStyle === 'soft' ? 'secondary' : 'primary'}
                                size="large"
                                aria-describedby={hasShippingIssue ? 'checkout-shipping-error' : undefined}
                                onClick={handlePlaceOrder}
                                disabled={placing || (!user && guestCheckoutEnabled === false) || (hasPhysicalItems && (shippingLoading || !shippingQuote?.quoteId || shippingQuote?.serviceable === false || !selectedAddressId)) || activeSection !== 3}
                                sx={{
                                    py: 1.5,
                                    fontSize: 16,
                                    fontWeight: 700,
                                    borderRadius: blockRadius,
                                }}
                            >
                                {placing ? (
                                    <CircularProgress size={22} color="inherit" />
                                ) : !user && guestCheckoutEnabled === false ? (
                                    'Log In to Complete Order'
                                ) : (hasPhysicalItems && shippingLoading) ? (
                                    <Box sx={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                                        <CircularProgress size={18} color="inherit" />
                                        <span>Updating Delivery Rates...</span>
                                    </Box>
                                ) : paymentMethod === 'cod' ? (
                                    (checkoutStyle.placeOrderLabel || 'Place Order')
                                ) : (
                                    giftCard && onlineDuePaise === 0 ? 'Pay with gift card' : 'Proceed to Pay'
                                )}
                            </Button>

                            {activeSection !== 3 && (
                                <Typography variant="caption" color="text.secondary" display="block" textAlign="center" mt={1}>
                                    {hasPhysicalItems && !selectedAddressId
                                        ? 'Please select a delivery address to proceed'
                                        : 'Complete the steps above to place your order'}
                                </Typography>
                            )}

                            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.5, mt: 1.5 }}>
                                <LockIcon sx={{ fontSize: 13, color: 'text.disabled' }} />
                                <Typography variant="caption" color="text.disabled">Safe and secure payments</Typography>
                            </Box>
                        </Box>
                    </Paper>
                </Box>
            </Box>

            {/* ── Add / Edit Address Dialog ── */}
            <Dialog
                open={addrDialog.open}
                onClose={() => !addrDialog.saving && setAddrDialog((s) => ({ ...s, open: false }))}
                maxWidth="sm"
                fullWidth
            >
                <DialogTitle fontWeight={700}>
                    {addrDialog.mode === 'add' ? 'Add New Address' : 'Edit Address'}
                </DialogTitle>
                <DialogContent>
                    <Grid container spacing={2} sx={{ mt: 0.5 }}>
                        <Grid item xs={12} sm={6}>
                            <TextField label="Label (e.g. Home, Work)" {...formFieldProps} fullWidth
                                value={addrDialog.form.label} onChange={(e) => setAddrField('label', e.target.value)}
                                error={!!addrDialog.errors?.label} helperText={addrDialog.errors?.label} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="Full Name *" {...formFieldProps} fullWidth required autoComplete="name"
                                value={addrDialog.form.fullName} onChange={(e) => setAddrField('fullName', e.target.value)}
                                error={!!addrDialog.errors?.fullName} helperText={addrDialog.errors?.fullName} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="Phone" {...formFieldProps} fullWidth required type="tel" autoComplete="tel"
                                value={addrDialog.form.phone} onChange={(e) => setAddrField('phone', e.target.value)}
                                error={!!addrDialog.errors?.phone} helperText={addrDialog.errors?.phone} />
                        </Grid>
                        <Grid item xs={12}>
                            <TextField label="Address Line 1 *" {...formFieldProps} fullWidth required autoComplete="address-line1"
                                value={addrDialog.form.addressLine1} onChange={(e) => setAddrField('addressLine1', e.target.value)}
                                error={!!addrDialog.errors?.addressLine1} helperText={addrDialog.errors?.addressLine1} />
                        </Grid>
                        <Grid item xs={12}>
                            <TextField label="Address Line 2" {...formFieldProps} fullWidth autoComplete="address-line2"
                                value={addrDialog.form.addressLine2} onChange={(e) => setAddrField('addressLine2', e.target.value)}
                                error={!!addrDialog.errors?.addressLine2} helperText={addrDialog.errors?.addressLine2} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="City *" {...formFieldProps} fullWidth required autoComplete="address-level2"
                                value={addrDialog.form.city} onChange={(e) => setAddrField('city', e.target.value)}
                                error={!!addrDialog.errors?.city} helperText={addrDialog.errors?.city} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <Autocomplete
                                options={INDIAN_STATES}
                                value={addrDialog.form.state || null}
                                onChange={(_, v) => setAddrField('state', v || '')}
                                freeSolo
                                size="small"
                                renderInput={(params) => (
                                    <TextField {...params} {...formFieldProps} label="State / Province" fullWidth autoComplete="address-level1"
                                        error={!!addrDialog.errors?.state} helperText={addrDialog.errors?.state} />
                                )}
                            />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="Postal Code *" {...formFieldProps} fullWidth required autoComplete="postal-code"
                                value={addrDialog.form.postalCode} onChange={(e) => setAddrField('postalCode', e.target.value)}
                                error={!!addrDialog.errors?.postalCode} helperText={addrDialog.errors?.postalCode} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="Country *" {...formFieldProps} fullWidth required autoComplete="country-name"
                                value={addrDialog.form.country} onChange={(e) => setAddrField('country', e.target.value)}
                                error={!!addrDialog.errors?.country} helperText={addrDialog.errors?.country} />
                        </Grid>
                        <Grid item xs={12} sm={6}>
                            <TextField label="GSTIN (for B2B)" {...formFieldProps} fullWidth
                                placeholder="e.g. 22AAAAA0000A1Z5"
                                value={addrDialog.form.gstin} onChange={(e) => setAddrField('gstin', e.target.value.toUpperCase())}
                                error={!!addrDialog.errors?.gstin} helperText={addrDialog.errors?.gstin}
                                sx={formFieldProps.sx}
                                InputProps={{ sx: { fontFamily: 'monospace', letterSpacing: 1 } }} />
                        </Grid>
                        <Grid item xs={12}>
                            <FormControlLabel
                                control={
                                    <Checkbox checked={!!addrDialog.form.isDefault}
                                        onChange={(e) => setAddrField('isDefault', e.target.checked)} />
                                }
                                label="Set as default address"
                            />
                        </Grid>
                    </Grid>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setAddrDialog((s) => ({ ...s, open: false }))} disabled={addrDialog.saving}>
                        Cancel
                    </Button>
                    <Button
                        variant="contained"
                        onClick={handleAddrSave}
                        disabled={
                            addrDialog.saving ||
                            !addrDialog.form.fullName ||
                            !addrDialog.form.addressLine1 ||
                            !addrDialog.form.city ||
                            !addrDialog.form.postalCode ||
                            !addrDialog.form.country
                        }
                    >
                        {addrDialog.saving
                            ? <CircularProgress size={20} color="inherit" />
                            : addrDialog.mode === 'add' ? 'Add Address' : 'Save Changes'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Container>
    );
};


export default CheckoutPage;
