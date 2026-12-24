import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import ReplayIcon from '@mui/icons-material/Replay';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import SupportAgentIcon from '@mui/icons-material/SupportAgent';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import api from '../../services/api';

const icons = { return: ReplayIcon, shield: VerifiedUserOutlinedIcon, delivery: LocalShippingOutlinedIcon, support: SupportAgentIcon, payment: PaymentsOutlinedIcon };
const labels = {
    available: 'Cash on Delivery',
    unavailable: 'Delivery unavailable',
    prepaid: 'Prepaid only',
    unknown: 'Confirm COD at checkout',
};

export default function ProductTrustCards({ productId, variantId, quantity, showCod }) {
    const [storefront, setStorefront] = useState(null);
    const cards = storefront?.cards || [];
    const [open, setOpen] = useState(null);
    const [pin, setPin] = useState('');
    const [request, setRequest] = useState(null);
    const [result, setResult] = useState(null);
    const key = JSON.stringify([productId, variantId, quantity, pin]);

    useEffect(() => {
        const controller = new AbortController();
        api.get(`/trust-cards/product/${productId}`, { signal: controller.signal })
            .then(({ data }) => setStorefront({ cards: data.data ?? [], enabled: data.meta?.enabled !== false }))
            .catch(() => {});
        return () => controller.abort();
    }, [productId]);

    useEffect(() => {
        if (!request || request.key !== key || !showCod) return undefined;
        const controller = new AbortController();
        const body = { pincode: pin, productId, quantity, ...(variantId ? { variantId } : {}) };
        api.post('/shipping/cod-preview', body, { signal: controller.signal, timeout: 12000 })
            .then(({ data }) => {
                if (!controller.signal.aborted) setResult({ request, status: data.data.status });
            })
            .catch(() => {
                if (!controller.signal.aborted) setResult({ request, status: 'unknown' });
            });
        return () => controller.abort();
    }, [key, request, showCod, pin, productId, quantity, variantId]);

    const status = result?.request === request && request?.key === key ? result.status : null;
    const loading = request?.key === key && !status;
    const cod = { id: 'cod', title: labels[status] || 'Check COD availability', icon: 'payment' };
    const visibleCards = storefront?.enabled && showCod && status !== 'disabled' ? [...cards, cod] : cards;
    const selected = open === 'cod' ? cod : cards.find(card => card.id === open);
    if (!visibleCards.length && !selected) return null;

    return <>
        <Box aria-label="Product policies" sx={{ display: 'flex', overflowX: 'auto', gap: 1, py: 1, mt: 1 }}>
            {visibleCards.map(({ id, title, icon }) => {
                const Icon = icons[icon] || VerifiedUserOutlinedIcon;
                return <Button key={id} variant="outlined" startIcon={<Icon />} onClick={() => setOpen(id)}
                    sx={{ flexShrink: 0, whiteSpace: 'nowrap', textTransform: 'none' }}>{title}</Button>;
            })}
        </Box>
        <Dialog open={Boolean(selected)} onClose={() => setOpen(null)} aria-labelledby="trust-card-title" fullWidth
            sx={{
                '& .MuiDialog-container': { alignItems: { xs: 'flex-end', sm: 'center' } },
                '& .MuiDialog-paper': {
                    m: { xs: 0, sm: 4 },
                    width: { xs: '100%', sm: 'calc(100% - 64px)' },
                    maxWidth: { xs: 'none', sm: 600 },
                    borderRadius: { xs: '16px 16px 0 0', sm: 1 },
                },
            }}>
            <DialogTitle id="trust-card-title">{selected?.title}</DialogTitle>
            <DialogContent>
                {open === 'cod' ? (
                    <Box component="form" onSubmit={(event) => { event.preventDefault(); setRequest({ key }); }} sx={{ display: 'grid', gap: 2, pt: 1 }}>
                        <TextField id="trust-card-delivery-pin" label="Delivery PIN code" value={pin}
                            slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6, pattern: '[1-9][0-9]{5}' } }}
                            onChange={(event) => { setPin(event.target.value); setRequest(null); }} required />
                        <Button type="submit" variant="contained" disabled={loading}>{loading ? 'Checking…' : 'Check availability'}</Button>
                        {status && <Alert severity={status === 'available' ? 'success' : 'info'}>{labels[status] || 'Cash on Delivery is disabled'}</Alert>}
                    </Box>
                ) : (
                    <>
                        <Typography sx={{ whiteSpace: 'pre-wrap' }}>{selected?.details}</Typography>
                        {selected?.link && <Button href={selected.link}>View full policy</Button>}
                    </>
                )}
                <Button onClick={() => setOpen(null)} sx={{ mt: 2 }}>Close</Button>
            </DialogContent>
        </Dialog>
    </>;
}
