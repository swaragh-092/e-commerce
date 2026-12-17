import { useEffect, useState } from 'react';
import { Alert, Button, Paper, Stack, Typography } from '@mui/material';
import api from '../../services/api';

const labels = { not_queued: 'Not queued', pending: 'Queued', sent: 'Sent', failed: 'Failed', skipped: 'Skipped' };

export default function DownloadDelivery({ orderId }) {
  const endpoint = `/digital-downloads/orders/${orderId}/delivery`;
  const [delivery, setDelivery] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => setDelivery(data.data))
      .catch((requestError) => {
        if (!controller.signal.aborted && requestError.response?.status !== 404) {
          setError('Could not load download email status.');
        }
      });
    return () => controller.abort();
  }, [endpoint, refresh]);

  const queue = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.post(endpoint);
      setDelivery((previous) => ({ ...previous, ...data.data }));
    } catch (requestError) {
      setError(requestError.response?.data?.error?.message || 'Could not queue the download email.');
    } finally {
      setSaving(false);
    }
  };

  if (!delivery && !error) return null;
  return (
    <Paper sx={{ mb: 3, p: 2.5 }}>
      <Stack spacing={1.5}>
        <Typography variant="h6" component="h2">Download email</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {delivery && (
          <>
            <Typography variant="body2">Status · {labels[delivery.status]}</Typography>
            {delivery.guestLinkStatus && (
              <Typography variant="body2">Guest link email · {labels[delivery.guestLinkStatus]}</Typography>
            )}
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" disabled={saving || !delivery.canSend} onClick={queue}>
                {delivery.status === 'sent' ? 'Resend email' : delivery.status === 'failed' ? 'Retry email' : 'Queue email'}
              </Button>
              <Button disabled={saving} onClick={() => { setError(''); setRefresh((value) => value + 1); }}>
                Refresh status
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Paper>
  );
}
