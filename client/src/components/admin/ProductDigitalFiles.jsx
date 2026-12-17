import { useEffect, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, TextField, Typography } from '@mui/material';
import api from '../../services/api';
import { getVariantOptionLabel } from '../../utils/variantOptions';

export default function ProductDigitalFiles({ productId, variants }) {
  const [assets, setAssets] = useState(null);
  const [variantId, setVariantId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endpoint = `/digital-downloads/products/${productId}/assets`;

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal })
      .then(({ data }) => setAssets(data.data))
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(requestError.response?.status === 404 ? 'Digital file setup is disabled on this deployment.' : 'Could not load digital files.');
        }
      });
    return () => controller.abort();
  }, [endpoint]);

  const selected = variants?.find((variant) => variant.id === variantId) ?? variants?.[0];
  const targetId = selected?.id ?? null;
  const current = assets?.find((asset) => asset.variantId === targetId);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.size || file.size > 20 * 1024 * 1024) {
      setError('Choose a non-empty file up to 20 MB.');
      return;
    }
    const form = new FormData();
    form.append('file', file);
    if (targetId) form.append('variantId', targetId);
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(endpoint, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 180000,
      });
      setAssets((previous) => [...previous.filter((asset) => asset.variantId !== targetId), { ...data.data, variantId: targetId }]);
    } catch (requestError) {
      setError(requestError.response?.data?.error?.message || 'Could not upload the digital file.');
    } finally {
      setBusy(false);
    }
  };

  if (!assets && !error) return null;
  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>Digital file setup</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Attach a private file up to 20 MB. The file must pass scanning before it can be sold.
      </Typography>
      {variants?.length > 0 && (
        <TextField select size="small" fullWidth label="Variant" value={targetId}
          disabled={busy} onChange={(event) => setVariantId(event.target.value)}>
          {variants.map((variant, index) => (
            <MenuItem key={variant.id} value={variant.id}>
              {getVariantOptionLabel(variant) || variant.sku || `Variant ${index + 1}`}
              {variant.isActive === false ? ' · Inactive' : ''}
              {assets?.some((asset) => asset.variantId === variant.id) ? ' · File ready' : ' · File missing'}
            </MenuItem>
          ))}
        </TextField>
      )}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {assets && variants?.length === 0 && (
        <Typography variant="body2" sx={{ mt: 2 }}>Create a variant in Inventory &amp; Variants before uploading its file.</Typography>
      )}
      {assets && (!variants || selected) && (
        <Box sx={{ mt: 2 }}>
          {current && <Typography variant="body2" sx={{ mb: 1 }}>{current.filename}</Typography>}
          <Button component="label" variant="outlined" disabled={busy}>
            {busy ? 'Scanning file…' : current ? 'Replace file' : 'Upload file'}
            <input type="file" hidden onChange={upload} />
          </Button>
        </Box>
      )}
    </Paper>
  );
}
