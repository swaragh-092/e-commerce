import { useEffect, useState } from 'react';
import { Alert, Button, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import { getApiErrorMessage } from '../../../utils/apiErrors';

const endpoint = '/digital-downloads';
const controls = {
  assetSetup: 'Allow file uploads',
  buyerAccess: 'Allow buyer access',
  autoEmail: 'Automatically email buyers when downloads are ready',
  checkout: 'Allow new digital sales',
};

export default function DigitalDownloadsSettings() {
  const navigate = useNavigate();
  const [policy, setPolicy] = useState(null);
  const [sandboxEnabled, setSandboxEnabled] = useState(false);
  const [saved, setSaved] = useState(null);
  const [test, setTest] = useState({ productId: '', variantId: '', billingState: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.get(`${endpoint}/settings`, { signal: controller.signal }).then(({ data }) => {
      const { sandboxEnabled: enabled, ...settings } = data.data;
      setSandboxEnabled(enabled);
      setPolicy(settings);
      setSaved(settings);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Could not load digital download settings.'));
    });
    return () => controller.abort();
  }, []);

  const run = async (action) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not complete the digital download action.'));
    } finally {
      setBusy(false);
    }
  };

  const dirty = policy && Object.keys(controls).some((key) => policy[key] !== saved?.[key]);
  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {policy && (
        <>
          <Typography variant="body2" color="text.secondary">
            Upload files from Digital file setup in the product editor after saving a draft with Sell as a download enabled.
            Signed-in buyers use My Account → Downloads. Guests request a link from Guest downloads using their order number and checkout email.
          </Typography>
          {Object.entries(controls).map(([key, label]) => (
            <FormControlLabel key={key} label={label} control={
              <Switch checked={policy[key]} disabled={busy}
                onChange={(_, checked) => setPolicy({ ...policy, [key]: checked })} />
            } />
          ))}
          <Button variant="contained" disabled={busy || !dirty} sx={{ alignSelf: 'start' }}
            onClick={() => run(async () => {
              const { data } = await api.put(`${endpoint}/settings`, policy);
              setPolicy(data.data);
              setSaved(data.data);
            })}>Save download settings</Button>
          <Typography variant="subtitle1" fontWeight={700}>Sandbox test</Typography>
          <Typography variant="body2" color="text.secondary">
            Use a draft download with a scanned file. The test order belongs to your signed-in account.
            Keep new digital sales off. The server must allow sandbox testing and use Razorpay test credentials.
          </Typography>
          {!sandboxEnabled && <Alert severity="info">This deployment has sandbox order creation turned off.</Alert>}
          {Object.entries({ productId: 'Draft product ID', variantId: 'Variant ID (if applicable)', billingState: 'Billing state or province' }).map(([key, label]) => (
            <TextField key={key} label={label} size="small" value={test[key]} disabled={busy}
              onChange={(event) => setTest({ ...test, [key]: event.target.value })} />
          ))}
          <Button variant="outlined" sx={{ alignSelf: 'start' }}
            disabled={!sandboxEnabled || busy || dirty || saved.checkout || !saved.buyerAccess || !test.productId.trim() || !test.billingState.trim()}
            onClick={() => run(async () => {
              const { data } = await api.post(`${endpoint}/sandbox/orders`, {
                productId: test.productId.trim(),
                ...(test.variantId.trim() ? { variantId: test.variantId.trim() } : {}),
                billingState: test.billingState.trim(),
              });
              navigate(`/payment/${data.data.orderId}`);
            })}>Create sandbox order</Button>
        </>
      )}
    </Stack>
  );
}
