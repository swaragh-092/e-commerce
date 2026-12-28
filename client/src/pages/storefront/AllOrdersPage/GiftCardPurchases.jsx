import { useEffect, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import api from '../../../services/api';
import { formatGiftMoney } from '../../../utils/giftCards';

export default function GiftCardPurchases() {
    const [page, setPage] = useState(0);
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        setResult(null);
        setError(null);
        api.get('/gift-cards/my-purchases', { params: { offset: page * 25 }, signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setResult(data.data); })
            .catch(err => {
                if (!controller.signal.aborted) setError(err.response?.status === 403
                    ? 'Verify your account email to see your gift card purchases.'
                    : 'Could not load gift card purchases.');
            });
        return () => controller.abort();
    }, [page]);
    if (error) return <Alert severity="info">{error}</Alert>;
    if (!result) return <Typography role="status">Loading gift card purchases…</Typography>;
    const labels = { sent: 'Email sent', pending: 'Sending gift card', failed: 'Delivery failed', bounced: 'Email bounced' };
    return (
        <Stack spacing={2}>
            {!result.purchases.length && <Typography>No gift card purchases yet.</Typography>}
            {result.purchases.map(row => (
                <Paper key={row.id} variant="outlined" sx={{ p: 2, overflowWrap: 'anywhere' }}>
                    <Typography fontWeight={700}>{formatGiftMoney(row.amount)} gift card</Typography>
                    <Typography variant="body2">Paid {formatGiftMoney(row.paid_amount)} · {row.recipient}</Typography>
                    <Typography variant="body2">{row.refund_status ? 'Refund ' + row.refund_status
                        : row.delivery_status === 'pending' && Date.parse(row.due_at) > Date.now()
                            ? 'Scheduled for ' + new Date(row.due_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })
                            : labels[row.delivery_status] || 'Payment confirmed'}</Typography>
                    <details>
                        <summary>View details</summary>
                        <Typography variant="body2">Purchase reference {row.id}</Typography>
                        <Typography variant="body2">Purchased {new Date(row.captured_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</Typography>
                    </details>
                </Paper>
            ))}
            {(page > 0 || result.hasNext) && <Stack direction="row" spacing={1}>
                <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
                <Button disabled={!result.hasNext} onClick={() => setPage(page + 1)}>Next</Button>
            </Stack>}
        </Stack>
    );
}
