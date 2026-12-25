import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import { useCart } from '../../../hooks/useCart';
import { useNotification } from '../../../context/NotificationContext';
import { getSessionId } from '../../../services/cartService';
import { orderService } from '../../../services/orderService';
import { checkoutPayments } from '../../../services/paymentService';
import { getApiErrorMessage } from '../../../utils/apiErrors';
import { getCampaignAttribution } from '../../../utils/campaignAttribution';
import loadScript from '../../../utils/loadPaymentScript';

export const createCheckoutSessionId = () => {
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

export function useCheckoutOrder({
    hasDownloads = false, billingState = '',
    shopper: { user, guestEmail, guestCheckoutEnabled },
    shipping: { hasPhysicalItems, selectedAddress, selectedAddressId, shippingLoading, shippingQuote, shippingError },
    payment: { paymentMethod, giftCard, storeName, onInvalidGiftCard },
    coupon: { couponCode, couponResult, appliedCoupons },
    checkoutSessionId, buyNowItem, notes, setError, showGuestEmailError, refreshShippingQuote,
}) {
    const navigate = useNavigate();
    const { clearCart } = useCart();
    const { notify } = useNotification();
    const [placing, setPlacing] = useState(false);
    const isBuyNowFlow = Boolean(buyNowItem);
    const paymentService = checkoutPayments({ guest: !user, giftCard, hasDownloads });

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
                    const verified = await paymentService.verifyPayment(orderId, {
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
                    if (err?.response?.data?.error?.code === 'PAYMENT_REVIEW' && user) {
                        navigate(`/account/orders/${orderId}`, { replace: true });
                        return;
                    }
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
                    if (paymentService.markFailed) {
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
        const paymentResponse = await paymentService.createOrder(orderId);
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
            showGuestEmailError();
            setError('Enter a valid email address.');
            return;
        }
        if (hasDownloads && !billingState.trim()) { setError('Enter your billing state or province.'); return; }
        if (!paymentMethod) { setError('No payment method is currently available.'); return; }
        if ((!hasPhysicalItems || hasDownloads) && paymentMethod === 'cod') { setError('Cash on delivery is not available for digital products.'); return; }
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
                ...(hasDownloads ? { billingState: billingState.trim() } : {}),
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
                // The server settled and converted the cart. Confirmation refreshes it.
                if (!isBuyNowFlow && !res.order.giftCardAmountPaise) await clearCart();
                navigate('/payment/success', { state: { orderId, orderNumber } });
            } else if (res.order.giftCardAmountPaise > 0) {
                // Keep the reservation and order ID across dismissal, retries and page reloads.
                navigate(`/payment/${orderId}`, { replace: true });
            } else {
                await startOnlinePayment(orderId, orderNumber);
            }

        } catch (err) {
            const errCode = err?.response?.data?.error?.code;
            if (errCode === 'GIFT_CARD_INVALID') onInvalidGiftCard?.();
            if (errCode === 'SHIPPING_QUOTE_STALE' || errCode === 'SHIPPING_QUOTE_EXPIRED') {
                notify('Delivery details updated. Refreshing shipping rates...', 'info');
                refreshShippingQuote();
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

    return { placing, handlePlaceOrder };
}
