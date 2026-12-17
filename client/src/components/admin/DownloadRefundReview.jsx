import { useEffect, useState } from 'react';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import api from '../../services/api';

export default function DownloadRefundReview({ orderId, refundVersion, formatPrice }) {
  const endpoint = `/digital-downloads/orders/${orderId}/refund-reviews`;
  const [data, setData] = useState(null);
  const [refundId, setRefundId] = useState('');
  const [quantities, setQuantities] = useState({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data: response }) => setData(response.data))
      .catch((requestError) => {
        if (!controller.signal.aborted && requestError.response?.status !== 404) {
          setError('Could not load download refund reviews.');
        }
      });
    return () => controller.abort();
  }, [endpoint, refundVersion]);

  const selectedRefund = data?.refunds.find((refund) => refund.id === refundId) ?? data?.refunds[0];
  const invalid = data?.items.some(({ id, quantity }) => {
    const selected = Number(quantities[id] ?? 0);
    return !Number.isInteger(selected) || selected < 0 || selected > quantity;
  });
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const items = data.items.filter(({ id }) => Number(quantities[id]) > 0)
        .map(({ id }) => ({ orderItemId: id, quantity: Number(quantities[id]) }));
      await api.post(`${endpoint}/${selectedRefund.id}`, { reason: reason.trim(), items });
      setData((previous) => ({ ...previous, refunds: previous.refunds.filter(({ id }) => id !== selectedRefund.id) }));
      setRefundId('');
      setQuantities({});
      setReason('');
    } catch (requestError) {
      setError(requestError.response?.data?.error?.message || 'Could not save the refund review.');
    } finally {
      setBusy(false);
    }
  };

  if (!selectedRefund && !error) return null;
  return (
    <Paper sx={{ mb: 3, p: 2.5 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">Download refund review</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {selectedRefund && (
          <>
            <Alert severity="info">Enter the refunded quantity for each file. Leave quantities at zero if the refund covers no downloads. Access ends for files whose full quantity is refunded.</Alert>
            <TextField select label="Refund" value={selectedRefund.id} disabled={busy}
              onChange={(event) => { setRefundId(event.target.value); setQuantities({}); setReason(''); }}>
              {data.refunds.map((refund) => (
                <MenuItem key={refund.id} value={refund.id}>{formatPrice(refund.amount)} · {refund.id.slice(0, 8)}</MenuItem>
              ))}
            </TextField>
            {data.items.map(({ id, name, quantity }, index) => (
              <TextField key={id} type="number" label={`Refunded quantity for ${name} (line ${index + 1})`}
                value={quantities[id] ?? 0} disabled={busy} inputProps={{ min: 0, max: quantity, step: 1 }}
                helperText={`Purchased quantity: ${quantity}`}
                onChange={(event) => setQuantities({ ...quantities, [id]: event.target.value })} />
            ))}
            <TextField label="Review reason" value={reason} disabled={busy}
              inputProps={{ maxLength: 500 }} onChange={(event) => setReason(event.target.value)} />
            <Button variant="contained" disabled={busy || invalid || reason.trim().length < 3}
              onClick={save} sx={{ alignSelf: 'flex-start' }}>Save refund review</Button>
          </>
        )}
      </Stack>
    </Paper>
  );
}
