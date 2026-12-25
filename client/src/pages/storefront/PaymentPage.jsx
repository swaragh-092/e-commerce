import React, { useState, useEffect, useRef } from 'react';
import { Container, Typography, CircularProgress, Alert, Button } from '@mui/material';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { checkoutPayments } from '../../services/paymentService';
import { orderService } from '../../services/orderService';
import PageSEO from '../../components/common/PageSEO';
import GiftCardBreakdown from '../../components/gift-cards/GiftCardBreakdown';
import CenteredLoader from '../../components/common/CenteredLoader';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { useCart } from '../../hooks/useCart';
import { PAYMENT_SETTLED_STATUSES } from '../../utils/constants';
import { useSettings } from '../../hooks/useSettings';
import { getStoreName } from '../../utils/store';

import loadScript from '../../utils/loadPaymentScript';

const paymentsForOrder = (order) => checkoutPayments({
    guest: !order.userId,
    giftCard: order.giftCardAmountPaise,
    hasDownloads: order.shippingAddressSnapshot?.downloadOnly || order.items?.some((item) => item.unlimitedStock),
});

const PaymentPage = () => {
    const { orderId } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [orderData, setOrderData] = useState(null);
    const [order, setOrder] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [processing, setProcessing] = useState(false);
    const [retry, setRetry] = useState(0);
    const paymentStartedRef = useRef(false);
    const { fetchCart } = useCart();
    const { settings } = useSettings();
    const storeName = getStoreName(settings);

    useEffect(() => {
        if (!orderId) { navigate('/cart'); return; }
        const query = new URLSearchParams(location.search);
        const returnedProvider = query.get('provider');
        let active = true;
        setLoading(true);
        setError(null);
        setOrderData(null);
        paymentStartedRef.current = false;

        // First fetch the order to detect COD orders before touching Razorpay
        orderService.getMyOrderById(orderId)
            .then((order) => {
                if (!active) return;
                setOrder(order);

                // Guard: COD orders should never reach this page — redirect to success
                if (order?.paymentMethod === 'cod') {
                    navigate('/payment/success', { replace: true, state: { orderId, orderNumber: order?.orderNumber, isCod: true } });
                    return;
                }
                if (PAYMENT_SETTLED_STATUSES.includes(order?.Payment?.status) && !order?.Payment?.metadata?.lateSettlement) {
                    navigate('/payment/success', { replace: true, state: { orderId, orderNumber: order?.orderNumber } });
                    return;
                }
                if (order?.status === 'cancelled') {
                    setError('This payment reservation has expired or was cancelled. Please return to checkout to start again.');
                    return;
                }

                const payments = paymentsForOrder(order);
                if (!order.giftCardAmountPaise && (returnedProvider === 'stripe' || returnedProvider === 'cashfree')) {
                    const data = { provider: returnedProvider };
                    if (returnedProvider === 'stripe') data.session_id = query.get('session_id');
                    return payments.verifyPayment(orderId, data).then((res) => {
                        const result = res.data?.data || res.data;
                        if (result?.success && !result.orderCancelled) {
                            fetchCart();
                            navigate('/payment/success', { replace: true, state: { orderId } });
                        } else {
                            navigate('/payment/failure', { replace: true, state: { orderId, status: result?.status } });
                        }
                    });
                }
                return payments.createOrder(orderId)
                    .then((r) => {
                        if (!active) return;
                        const data = r.data?.data || r.data;
                        if (data?.freeOrder) {
                            fetchCart();
                            navigate('/payment/success', { replace: true, state: { orderId, orderNumber: order?.orderNumber } });
                            return null;
                        }
                        setOrderData(data);
                    });
            })
            .catch((err) => {
                if (active) setError(getApiErrorMessage(err, 'Failed to initialize payment. Please contact support.'));
            })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, [orderId, location.search, navigate, fetchCart, retry]);

    const handleRazorpayPayment = async () => {
        setProcessing(true);

        try {
            await loadScript('https://checkout.razorpay.com/v1/checkout.js', 'Razorpay');
            if (!orderData || !window.Razorpay) {
                setError('Payment system is not ready. Please try again.');
                setProcessing(false);
                return;
            }

            const options = {
                key: orderData.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID,
                amount: orderData.amount,
                currency: orderData.currency,
                name: storeName,
                description: `Order #${orderId}`,
                order_id: orderData.id,
                handler: async (response) => {
                    try {
                        const result = await paymentsForOrder(order).verifyPayment(orderId, {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });
                        if (result.data?.data?.orderCancelled) {
                            navigate('/payment/failure', { state: { orderId, status: 'late_settlement' } });
                            return;
                        }
                        fetchCart();
                        navigate('/payment/success', { state: { orderId, orderNumber: order?.orderNumber } });
                    } catch (err) {
                        if (err?.response?.data?.error?.code === 'PAYMENT_REVIEW' && order?.userId) {
                            navigate(`/account/orders/${orderId}`, { replace: true });
                            return;
                        }
                        setError(getApiErrorMessage(err, 'Payment verification failed.'));
                        setProcessing(false);
                    }
                },
                prefill: {
                    name: order.shippingAddressSnapshot?.fullName || '',
                    email: order.guestEmail || order.shippingAddressSnapshot?.email || '',
                    contact: order.shippingAddressSnapshot?.phone || '',
                },
                theme: {
                    color: "#6C63FF"
                },
                modal: {
                    ondismiss: async () => {
                        if (!order.giftCardAmountPaise) {
                            try { await paymentsForOrder(order).markFailed?.(orderId, { reason: 'payment modal dismissed' }); } catch { /* retry stays available */ }
                        }
                        setProcessing(false);
                    }
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.open();
        } catch (err) {
            setError(getApiErrorMessage(err, 'Payment system could not be loaded. Please try again.'));
            setProcessing(false);
        }
    };

    
    const handleStripePayment = () => {
        if (!orderData?.url) {
            setError('Stripe payment session is not ready. Please try again.');
            return;
        }
        setProcessing(true);
        window.location.href = orderData.url;
    };

    const handleCashfreePayment = async () => {
        if (!orderData?.paymentSessionId) {
            setError('Cashfree payment session is not ready. Please try again.');
            return;
        }

        setProcessing(true);
        try {
            await loadScript('https://sdk.cashfree.com/js/v3/cashfree.js', 'Cashfree');
            const cashfree = window.Cashfree({
                mode: orderData.mode || 'sandbox',
            });

            await cashfree.checkout({
                paymentSessionId: orderData.paymentSessionId,
                redirectTarget: '_modal',
            });

            const res = await paymentsForOrder(order).verifyPayment(orderId, { provider: 'cashfree' });
            const result = res.data?.data || res.data;
            if (result?.success) {
                fetchCart();
                navigate('/payment/success', { state: { orderId } });
            } else {
                setError(`Payment is not completed yet. Current status: ${result?.status || 'pending'}.`);
                setProcessing(false);
            }
        } catch (err) {
            setError(getApiErrorMessage(err, 'Cashfree payment failed. Please try again.'));
            setProcessing(false);
        }
    };

    
    const handlePayUPayment = () => {
        if (!orderData?.action || !orderData?.fields) {
            setError('PayU payment session is not ready. Please try again.');
            return;
        }
        setProcessing(true);
        
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = orderData.action;

        Object.keys(orderData.fields).forEach(key => {
            const input = document.createElement('input');
            input.type = 'hidden';
            input.name = key;
            input.value = orderData.fields[key];
            form.appendChild(input);
        });

        document.body.appendChild(form);
        form.submit();
    };

    const handlePayment = () => {
        if (orderData?.provider === 'cashfree' || order?.paymentMethod === 'cashfree') {
            handleCashfreePayment();
            return;
        }
        if (orderData?.provider === 'stripe' || order?.paymentMethod === 'stripe') {
            handleStripePayment();
            return;
        }
        if (orderData?.provider === 'payu' || order?.paymentMethod === 'payu') {
            handlePayUPayment();
            return;
        }

        handleRazorpayPayment();
    };

    useEffect(() => {
        if (loading || error || !orderData || paymentStartedRef.current) return;
        paymentStartedRef.current = true;
        handlePayment();
    }, [loading, error, orderData]);

    if (loading) {
        return <CenteredLoader message="Loading payment details..." minHeight="50vh" />;
    }

    if (error || !orderData) {
        return (
            <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
                <Alert severity="error" sx={{ mb: 3 }}>{error || 'Could not load payment details.'}</Alert>
                {order?.giftCardAmountPaise > 0 && order.status === 'pending_payment' && (
                    <Button variant="contained" onClick={() => setRetry(value => value + 1)}>Check order and retry</Button>
                )}
                <Button variant="outlined" onClick={() => navigate('/checkout')}>Return to checkout</Button>
            </Container>
        );
    }

    return (
        <Container maxWidth="sm" sx={{ py: 8, textAlign: 'center' }}>
            <PageSEO title="Payment" type="noindex" />
            {processing && <CircularProgress sx={{ mb: 3 }} />}
            <Typography variant="h5" fontWeight={700} mb={1}>{processing ? 'Opening secure payment...' : 'Payment pending'}</Typography>
            <GiftCardBreakdown order={order} />
            <Typography variant="body2" color="text.secondary" mb={3}>
                Please complete the payment in the secure checkout window.
            </Typography>
            {!processing && (
                <Button variant="contained" onClick={order.giftCardAmountPaise ? () => setRetry(value => value + 1) : handlePayment}>
                    Try payment again
                </Button>
            )}
        </Container>
    );
};

export default PaymentPage;
