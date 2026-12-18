import React, { useEffect } from 'react';
import { keyframes } from '@emotion/react';
import { Alert, Box, CircularProgress, Container, Typography, Button, Paper, Stack, Chip, Divider } from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import { Link, useLocation } from 'react-router-dom';
import { useCart } from '../../hooks/useCart';
import { orderService } from '../../services/orderService';
import { saveDownload } from '../../utils/saveDownload';

const floatUp = keyframes`
    from {
        opacity: 0;
        transform: translate3d(0, 18px, 0) scale(0.96);
    }
    to {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
    }
`;

const checkPop = keyframes`
    0% {
        opacity: 0;
        transform: scale(0.45) rotate(-12deg);
    }
    60% {
        opacity: 1;
        transform: scale(1.12) rotate(3deg);
    }
    100% {
        opacity: 1;
        transform: scale(1) rotate(0deg);
    }
`;

const ringPulse = keyframes`
    0% {
        opacity: 0.45;
        transform: scale(0.72);
    }
    100% {
        opacity: 0;
        transform: scale(1.55);
    }
`;

const confettiDrop = keyframes`
    0% {
        opacity: 0;
        transform: translateY(-24px) rotate(0deg);
    }
    18% {
        opacity: 1;
    }
    100% {
        opacity: 0;
        transform: translateY(96px) rotate(190deg);
    }
`;

const confettiPieces = [
    { left: '15%', top: 8, color: '#67e8f9', delay: '0.05s', rotate: '12deg' },
    { left: '26%', top: 0, color: '#f9a8d4', delay: '0.2s', rotate: '-18deg' },
    { left: '38%', top: 14, color: '#fde68a', delay: '0.12s', rotate: '30deg' },
    { left: '58%', top: 4, color: '#86efac', delay: '0.28s', rotate: '-28deg' },
    { left: '72%', top: 16, color: '#c4b5fd', delay: '0.16s', rotate: '18deg' },
    { left: '84%', top: 2, color: '#fb7185', delay: '0.34s', rotate: '-10deg' },
];

const PAYMENT_SETTLED_STATUSES = new Set(['paid_online', 'paid_cod', 'completed', 'cod_collected']);
const ORDER_READY_STATUSES = new Set(['confirmed', 'processing', 'ready_for_shipment', 'closed', 'on_hold']);

const getPaymentRecord = (order) => {
    if (Array.isArray(order?.Payment)) return order.Payment[0] || null;
    return order?.Payment || order?.payment || null;
};

const getVerificationState = (verifiedOrder) => {
    if (!verifiedOrder) {
        return 'error';
    }

    const orderStatus = String(verifiedOrder.status || '').toLowerCase();
    const payment = getPaymentRecord(verifiedOrder);
    const paymentStatus = String(payment?.status || verifiedOrder.paymentStatus || '').toLowerCase();

    if (orderStatus === 'cancelled' && PAYMENT_SETTLED_STATUSES.has(paymentStatus)) {
        return 'late_settlement';
    }
    if (orderStatus === 'cancelled') return 'error';

    if (verifiedOrder.paymentMethod === 'cod' && ORDER_READY_STATUSES.has(orderStatus)) {
        return 'success';
    }
    if (PAYMENT_SETTLED_STATUSES.has(paymentStatus) && ORDER_READY_STATUSES.has(orderStatus)) {
        return 'success';
    }
    if (['pending_payment', 'payment_pending', 'pending', 'created', 'initiated'].includes(orderStatus)
        || ['pending', 'payment_pending', 'pending_cod', 'created', 'initiated'].includes(paymentStatus)) {
        return 'pending';
    }
    return 'error';
};

function GuestDownloadRequest({ orderId }) {
    const [sending, setSending] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const [failed, setFailed] = React.useState(false);

    const requestLink = async () => {
        setSending(true);
        setFailed(false);
        try {
            const result = await orderService.requestGuestDownloadLink(orderId);
            setMessage(result.message);
        } catch {
            setFailed(true);
        } finally {
            setSending(false);
        }
    };

    return (
        <Stack spacing={1}>
            <Button variant="outlined" size="large" disabled={sending || Boolean(message)} onClick={requestLink}>
                {sending ? 'Requesting link…' : message ? 'Link requested' : 'Request a download link'}
            </Button>
            {message && <Alert severity="success">{message}</Alert>}
            {failed && (
                <Alert severity="error">
                    Could not request the link here. <Link to="/downloads">Open Guest downloads</Link> to request it.
                </Alert>
            )}
        </Stack>
    );
}

function ConfirmationDownloads({ orderId, isGuest }) {
    const [files, setFiles] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');

    useEffect(() => {
        const controller = new AbortController();
        orderService.getConfirmationDownloads(orderId, isGuest, controller.signal)
            .then((items) => { if (!controller.signal.aborted) setFiles(items); })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setFiles([]);
                    setError('Downloads are unavailable here. Use the recovery option below.');
                }
            });
        return () => controller.abort();
    }, [orderId, isGuest]);

    const download = async ({ orderItemId, filename }) => {
        setBusy(true);
        setError('');
        try {
            const blob = await orderService.downloadConfirmationFile(orderId, orderItemId, isGuest);
            saveDownload(blob, filename);
        } catch {
            setError('Could not download this file. Try again or use the recovery option below.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack component="section" aria-label="Your downloads" spacing={1.5} sx={{ mb: 3, mx: 'auto', maxWidth: 480 }}>
            <Typography variant="h6" component="h2">Your downloads</Typography>
            {files === null && <Typography role="status">Checking your downloads…</Typography>}
            {error && <Alert severity="error">{error}</Alert>}
            {files?.map((file) => (
                <Button key={file.orderItemId} variant="contained" disabled={busy} onClick={() => download(file)}>
                    Download {file.filename}
                </Button>
            ))}
            {isGuest
                ? <GuestDownloadRequest orderId={orderId} />
                : <Button component={Link} to="/account">Open My Account Downloads</Button>}
        </Stack>
    );
}

const PaymentSuccessPage = () => {
    const location = useLocation();
    const { fetchCart } = useCart();
    const query = new URLSearchParams(location.search);
    const orderId = location.state?.orderId || query.get('orderId');
    
    const [order, setOrder] = React.useState(null);
    const [verificationState, setVerificationState] = React.useState(orderId ? 'loading' : 'missing');
    const [verificationError, setVerificationError] = React.useState('');

    const orderNumber = order?.orderNumber;
    const isCod = order?.paymentMethod === 'cod';
    const orderDetailPath = orderId ? `/account/orders/${orderId}` : '/orders';
    const downloadOnly = order?.shippingAddressSnapshot?.downloadOnly === true;
    const hasDownloads = downloadOnly || order?.items?.some((item) => item.unlimitedStock);
    const isGuestOrder = Boolean(order?.guestEmail && !order.userId);

    useEffect(() => {
        fetchCart();

        let active = true;
        if (!orderId) {
            setVerificationState('missing');
            setOrder(null);
            return () => { active = false; };
        }

        setVerificationState('loading');
        setVerificationError('');
        orderService.getMyOrderById(orderId)
            .then((verifiedOrder) => {
                if (!active) return;
                setOrder(verifiedOrder || null);
                const state = getVerificationState(verifiedOrder);
                setVerificationState(state);
                if (state === 'success') {
                    try { sessionStorage.removeItem('checkoutSessionId'); } catch (_) {}
                }
            })
            .catch(() => {
                if (!active) return;
                setOrder(null);
                setVerificationError('Could not verify this order from the server. Please check your orders before trying again.');
                setVerificationState('error');
            });

        return () => { active = false; };
    }, [fetchCart, orderId]);

    if (verificationState !== 'success') {
        const isPending = verificationState === 'pending';
        const isLoading = verificationState === 'loading';
        const isLateSettlement = verificationState === 'late_settlement';
        const title = isLateSettlement
            ? 'Payment received for a cancelled order'
            : isLoading
            ? 'Verifying your order'
            : isPending
                ? 'Payment is still being confirmed'
                : 'We could not confirm this order';
        const message = isLoading
            ? 'We are checking the order and payment status with the server.'
            : isPending
                ? 'Your payment provider or webhook has not confirmed this order yet. We will update the order once confirmation arrives.'
                : verificationState === 'missing'
                    ? 'The order reference is missing. Open this page from a checkout result or your orders list.'
                    : isLateSettlement
                        ? 'Your payment was recorded, but this order remains cancelled and will not be shipped. Contact support to arrange a refund.'
                        : verificationError || 'The server did not confirm a completed order. No success has been recorded.';

        return (
            <Container maxWidth="sm" sx={{ py: { xs: 5, md: 8 } }}>
                <Paper elevation={0} sx={{ p: { xs: 3, sm: 5 }, borderRadius: 3, border: '1px solid', borderColor: 'divider', textAlign: 'center' }}>
                    {isLoading && <CircularProgress color="primary" sx={{ mb: 2 }} />}
                    <Typography variant="h4" component="h1" fontWeight={800} sx={{ mb: 1 }}>{title}</Typography>
                    <Alert severity={isPending || isLoading ? 'info' : isLateSettlement ? 'error' : 'warning'} sx={{ mb: 3, textAlign: 'left' }}>
                        {message}
                    </Alert>
                    <Button variant="contained" component={Link} to="/orders">
                        View Orders
                    </Button>
                </Paper>
            </Container>
        );
    }

    return (
        <Container maxWidth="md" sx={{ py: { xs: 5, md: 8 } }}>
            <Paper
                elevation={0}
                sx={{
                    position: 'relative',
                    overflow: 'hidden',
                    px: { xs: 2.5, sm: 5 },
                    py: { xs: 4, sm: 5 },
                    borderRadius: 3,
                    border: '1px solid',
                    borderColor: 'divider',
                    textAlign: 'center',
                    background:
                        'linear-gradient(180deg, rgba(34,197,94,0.10) 0%, rgba(255,255,255,0.025) 42%, rgba(255,255,255,0.015) 100%)',
                    animation: `${floatUp} 520ms ease-out both`,
                    '@media (prefers-reduced-motion: reduce)': {
                        animation: 'none',
                    },
                }}
            >
                {confettiPieces.map((piece, index) => (
                    <Box
                        key={index}
                        aria-hidden="true"
                        sx={{
                            position: 'absolute',
                            left: piece.left,
                            top: piece.top,
                            width: 9,
                            height: 15,
                            borderRadius: '2px',
                            bgcolor: piece.color,
                            opacity: 0,
                            transform: `rotate(${piece.rotate})`,
                            animation: `${confettiDrop} 1.8s ease-in-out ${piece.delay} both`,
                            '@media (prefers-reduced-motion: reduce)': {
                                display: 'none',
                            },
                        }}
                    />
                ))}

                <Box
                    sx={{
                        position: 'relative',
                        mx: 'auto',
                        mb: 2.5,
                        width: 108,
                        height: 108,
                        display: 'grid',
                        placeItems: 'center',
                    }}
                >
                    <Box
                        sx={{
                            position: 'absolute',
                            inset: 6,
                            borderRadius: '50%',
                            border: '2px solid',
                            borderColor: 'success.main',
                            animation: `${ringPulse} 1.5s ease-out 220ms both`,
                            '@media (prefers-reduced-motion: reduce)': {
                                animation: 'none',
                                opacity: 0,
                            },
                        }}
                    />
                    <Box
                        sx={{
                            width: 88,
                            height: 88,
                            borderRadius: '50%',
                            display: 'grid',
                            placeItems: 'center',
                            bgcolor: 'rgba(34, 197, 94, 0.12)',
                            border: '1px solid',
                            borderColor: 'success.main',
                            boxShadow: '0 18px 44px rgba(34, 197, 94, 0.18)',
                            animation: `${checkPop} 620ms cubic-bezier(.2,.9,.2,1.2) both`,
                            '@media (prefers-reduced-motion: reduce)': {
                                animation: 'none',
                            },
                        }}
                    >
                        <CheckCircleOutlineIcon sx={{ fontSize: 58, color: 'success.main' }} />
                    </Box>
                </Box>

                <Chip
                    label={isCod ? 'Cash on delivery order confirmed' : 'Payment successful'}
                    color="success"
                    variant="outlined"
                    sx={{ mb: 2, fontWeight: 700 }}
                />

                <Typography variant="h3" component="h1" fontWeight={800} sx={{ fontSize: { xs: 30, sm: 42 }, mb: 1 }}>
                    Order Placed!
                </Typography>
                <Typography color="text.secondary" sx={{ maxWidth: 560, mx: 'auto', mb: 3, lineHeight: 1.7 }}>
                    {downloadOnly
                        ? 'Thank you for your order. Use the download link below to get your files.'
                        : 'Thank you for your order. We are getting it ready now and will keep you updated as it moves forward.'}
                    {orderNumber ? ` Order reference: #${orderNumber}` : orderId ? ` Order reference: #${orderId}` : ''}
                </Typography>

                {hasDownloads && <ConfirmationDownloads key={orderId} orderId={orderId} isGuest={isGuestOrder} />}

                <Stack
                    direction={{ xs: 'column', sm: 'row' }}
                    spacing={1.5}
                    justifyContent="center"
                    sx={{ mb: 4 }}
                >
                    <Button variant={hasDownloads ? 'outlined' : 'contained'} size="large" component={Link} to="/orders" startIcon={<ReceiptLongIcon />}>
                        View Orders
                    </Button>
                    <Button variant="outlined" size="large" component={Link} to="/products" startIcon={<ShoppingBagOutlinedIcon />}>
                        Continue Shopping
                    </Button>
                </Stack>

                {!downloadOnly && <Divider sx={{ mb: 3 }} />}

                {!downloadOnly && <Box
                    sx={{
                        display: 'grid',
                        gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
                        gap: 1.5,
                        textAlign: 'left',
                    }}
                >
                    {[
                        { title: 'Order received', text: 'Your order is safely in our system.', icon: <CheckCircleOutlineIcon /> },
                        { title: 'Preparing items', text: 'We will pack and process your products.', icon: <ShoppingBagOutlinedIcon /> },
                        { title: 'Delivery updates', text: 'Tracking details will appear in your orders.', icon: <LocalShippingOutlinedIcon /> },
                    ].map((item) => (
                        <Box
                            key={item.title}
                            component={Link}
                            to={orderDetailPath}
                            sx={{
                                display: 'flex',
                                gap: 1.25,
                                p: 1.5,
                                borderRadius: 2,
                                bgcolor: 'action.hover',
                                border: '1px solid',
                                borderColor: 'divider',
                                color: 'inherit',
                                textDecoration: 'none',
                                transition: 'transform 160ms ease, border-color 160ms ease, background-color 160ms ease',
                                '@media (prefers-reduced-motion: reduce)': {
                                    transition: 'none',
                                },
                                '&:hover, &:focus-visible': {
                                    transform: 'translateY(-2px)',
                                    borderColor: 'success.main',
                                    bgcolor: 'rgba(34, 197, 94, 0.08)',
                                    outline: 'none',
                                },
                            }}
                        >
                            <Box sx={{ color: 'success.main', display: 'flex', mt: 0.25 }}>
                                {item.icon}
                            </Box>
                            <Box>
                                <Typography variant="body2" fontWeight={800}>{item.title}</Typography>
                                <Typography variant="caption" color="text.secondary">{item.text}</Typography>
                            </Box>
                        </Box>
                    ))}
                </Box>}
            </Paper>
        </Container>
    );
};

export default PaymentSuccessPage;
