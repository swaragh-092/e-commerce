import { useEffect, useState } from 'react';
import { Alert, Button, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import api from '../../services/api';

const outcomes = { open: 'Open', won: 'Merchant won', lost: 'Merchant lost' };

export default function DownloadDisputes({ orderId }) {
  const endpoint = `/digital-downloads/orders/${orderId}/disputes`;
  const [disputes, setDisputes] = useState(null);
  const [reference, setReference] = useState('');
  const [status, setStatus] = useState('open');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => setDisputes(data.data))
      .catch((requestError) => {
        if (!controller.signal.aborted && requestError.response?.status !== 404) {
          setError('Could not load download disputes.');
        }
      });
    return () => controller.abort();
  }, [endpoint]);

  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const { data } = await api.post(endpoint, { reference: reference.trim(), status, reason: reason.trim() });
      const record = data.data;
      setDisputes((previous) => [...previous.filter((item) => item.reference !== record.reference), record]);
      setReference('');
      setStatus('open');
      setReason('');
    } catch (requestError) {
      setError(requestError.response?.data?.error?.message || 'Could not record the dispute.');
    } finally {
      setSaving(false);
    }
  };

  if (!disputes && !error) return null;
  return (
    <Paper sx={{ mb: 3, p: 2.5 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">Download disputes</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        {disputes && (
          <>
            {disputes.map((dispute) => (
              <Typography key={dispute.reference} variant="body2">
                {dispute.reference} · {outcomes[dispute.status]}
              </Typography>
            ))}
            <Typography variant="body2" color="text.secondary">
              Record the status verified with the payment provider. Use the same provider reference when recording the outcome.
            </Typography>
            <TextField label="Provider dispute reference" value={reference} disabled={saving}
              inputProps={{ maxLength: 150 }} onChange={(event) => setReference(event.target.value)} />
            <TextField select label="Dispute status" value={status} disabled={saving}
              onChange={(event) => setStatus(event.target.value)}>
              {Object.entries(outcomes).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
            </TextField>
            <TextField label="Dispute verification notes" value={reason} disabled={saving}
              inputProps={{ maxLength: 500 }} onChange={(event) => setReason(event.target.value)} />
            <Button onClick={save} disabled={saving || !reference.trim() || reason.trim().length < 3}
              variant="outlined" sx={{ alignSelf: 'flex-start' }}>Save dispute status</Button>
          </>
        )}
      </Stack>
    </Paper>
  );
}
