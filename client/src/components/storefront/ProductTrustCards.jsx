import { useEffect, useState } from 'react';
import { Alert, Box, Button, ButtonBase, Dialog, DialogContent, DialogTitle, IconButton, TextField, Typography } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ReplayIcon from '@mui/icons-material/Replay';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import api from '../../services/api';
import { getStorefrontHref } from '../../utils/storefrontDesign';

const icons = { return: ReplayIcon, shield: VerifiedUserOutlinedIcon, delivery: LocalShippingOutlinedIcon, support: SupportAgentIcon, payment: PaymentsOutlinedIcon };
const labels = {
    available: 'Cash on Delivery',
    unavailable: 'Delivery unavailable',
    prepaid: 'Prepaid only',
    unknown: 'Confirm COD at checkout',
};

export default function ProductTrustCards({ productId, variantId, quantity, showCod, cardStyle = {}, previewSectionId }) {
    const [storefront, setStorefront] = useState(null);
    const [attempt, setAttempt] = useState(0);
    const [open, setOpen] = useState(null);
    const [pin, setPin] = useState('');
    const [request, setRequest] = useState(null);
    const [result, setResult] = useState(null);
    const key = JSON.stringify([productId, variantId, quantity, pin]);

    useEffect(() => {
        if (!productId) return;
        const controller = new AbortController();
        api.get(`/trust-cards/product/${productId}`, { signal: controller.signal, timeout: 12000 })
            .then(({ data }) => {
                if (controller.signal.aborted) return;
                if (!Array.isArray(data.data)) throw new Error('Invalid product policies');
                setStorefront({ productId, cards: data.data, enabled: data.meta?.enabled !== false });
            })
            .catch(() => {
                if (!controller.signal.aborted) setStorefront({ productId, error: true });
            });
        return () => controller.abort();
    }, [productId, attempt]);

    useEffect(() => {
        if (!request) return;
        if (request.key !== key || !showCod) {
            setRequest(null);
            return;
        }
        const controller = new AbortController();
        const body = { pincode: pin, productId, quantity, ...(variantId ? { variantId } : {}) };
        api.post('/shipping/cod-preview', body, { signal: controller.signal, timeout: 12000 })
            .then(({ data }) => {
                if (!controller.signal.aborted) setResult({ request, status: data.data.status || 'unknown' });
            })
            .catch(() => {
                if (!controller.signal.aborted) setResult({ request, status: 'unknown' });
            });
        return () => controller.abort();
    }, [key, request, showCod, pin, productId, quantity, variantId]);

    if (!productId || storefront?.productId !== productId) return null;
    if (storefront.error) return (
        <Alert severity="warning" sx={{ my: 1 }} action={<Button color="inherit" onClick={() => {
            setStorefront(null);
            setAttempt(current => current + 1);
        }}>Retry</Button>}>
            Couldn’t load product policies.
        </Alert>
    );
    if (!storefront.enabled) return null;
    const cards = storefront.cards.filter(card => card?.title && card.details && card.active !== false);
    const status = result?.request === request && request?.key === key ? result.status : null;
    const loading = request?.key === key && !status;
    const cod = { id: 'cod', title: labels[status] || 'Check COD availability', icon: 'payment' };
    const visibleCards = showCod && status !== 'disabled' ? [...cards, cod] : cards;
    const selected = open === 'cod' && showCod ? cod : cards.find(card => card.id === open);
    if (!visibleCards.length && !selected) return null;

    const grid = cardStyle.variant === 'card-grid';
    const policyLink = /^https?:\/\//i.test(selected?.link) && getStorefrontHref(selected.link);
    const close = () => setOpen(null);
    return <>
        {visibleCards.length > 0 && <Box component="section" aria-label="Product policies" data-store-section={previewSectionId}
            sx={{ display: 'grid', gridTemplateColumns: grid ? 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))' : 'minmax(0, 1fr)', gap: 1, my: 1.5 }}>
            {visibleCards.map(({ id, title, icon }) => {
                const Icon = icons[icon] || VerifiedUserOutlinedIcon;
                return <ButtonBase key={id} aria-haspopup="dialog" onClick={() => setOpen(id)}
                    data-component="trust-card" data-variant={cardStyle.variant || 'icon-row'}
                    sx={{
                        display: 'flex', flexDirection: grid ? 'column' : 'row', gap: 1.25, px: 1.5, py: 1.25,
                        minHeight: 48, textAlign: grid ? 'center' : 'left', color: 'text.primary', bgcolor: 'background.paper',
                        border: '1px solid', borderColor: 'divider', borderRadius: 'var(--component-trust-card-radius, 8px)',
                        boxShadow: 'var(--component-trust-card-shadow, none)',
                        '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' },
                        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                    }}>
                    <Icon color="primary" fontSize="small" />
                    <Typography component="span" variant={cardStyle.titleSize === 'large' ? 'subtitle1' : cardStyle.titleSize === 'small' ? 'caption' : 'body2'}
                        sx={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}>{title}</Typography>
                    {!grid && <ChevronRightIcon color="action" fontSize="small" />}
                </ButtonBase>;
            })}
        </Box>}
        <Dialog open={Boolean(selected)} onClose={close} aria-labelledby="trust-card-title" fullWidth
            sx={{
                '& .MuiDialog-container': { alignItems: { xs: 'flex-end', sm: 'center' } },
                '& .MuiDialog-paper': {
                    m: { xs: 0, sm: 4 },
                    width: { xs: '100%', sm: 'calc(100% - 64px)' },
                    maxWidth: { xs: 'none', sm: 600 },
                    borderRadius: { xs: '16px 16px 0 0', sm: 1 },
                },
            }}>
            <Box sx={{ display: 'flex', alignItems: 'center', pr: 1.5 }}>
                <DialogTitle id="trust-card-title" sx={{ flex: 1, overflowWrap: 'anywhere' }}>{selected?.title}</DialogTitle>
                <IconButton aria-label="Close" onClick={close}><CloseIcon /></IconButton>
            </Box>
            <DialogContent>
                {open === 'cod' ? (
                    <Box component="form" onSubmit={(event) => { event.preventDefault(); setRequest({ key }); }} sx={{ display: 'grid', gap: 2, pt: 1 }}>
                        <TextField id="trust-card-delivery-pin" label="Delivery PIN code" value={pin}
                            inputProps={{ inputMode: 'numeric', maxLength: 6, pattern: '[1-9][0-9]{5}' }}
                            onChange={(event) => { setPin(event.target.value); setRequest(null); }} required />
                        <Button type="submit" variant="contained" disabled={loading}>{loading ? 'Checking…' : 'Check availability'}</Button>
                        {status && <Alert severity={status === 'available' ? 'success' : 'info'}>{labels[status] || 'Cash on Delivery is disabled'}</Alert>}
                    </Box>
                ) : (
                    <>
                        <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{selected?.details}</Typography>
                        {policyLink && <Button href={policyLink} target="_blank" rel="noopener noreferrer"
                            endIcon={<OpenInNewIcon />} sx={{ mt: 2, px: 0 }}>View full policy</Button>}
                    </>
                )}
            </DialogContent>
        </Dialog>
    </>;
}
