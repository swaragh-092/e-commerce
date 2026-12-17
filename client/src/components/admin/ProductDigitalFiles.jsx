import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, MenuItem, Paper, TextField, Typography } from '@mui/material';
import api from '../../services/api';
import { formatFileSize } from '../../utils/formatFileSize';
import { getVariantOptionLabel } from '../../utils/variantOptions';

const variantLabel = (variant, index) => getVariantOptionLabel(variant) || variant.sku || `Variant ${index + 1}`;

export default function ProductDigitalFiles({ productId, variants, onOpenInventory }) {
  const [assets, setAssets] = useState(null);
  const [variantId, setVariantId] = useState('');
  const [pending, setPending] = useState(null);
  const [uploadSent, setUploadSent] = useState(false);
  const busy = Boolean(pending);
  const [error, setError] = useState('');
  const [scanIssues, setScanIssues] = useState({});
  const uploadInput = useRef(null);
  const uploadButton = useRef(null);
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
  const targets = variants
    ? variants.flatMap((variant, index) => variant.isActive === false ? [] : [{ id: variant.id, label: variantLabel(variant, index) }])
    : [{ id: null, label: 'Buyer file' }];
  const readyAssets = new Map(assets?.map((asset) => [asset.variantId, asset]));
  const readyCount = targets.filter(({ id }) => readyAssets.has(id)).length;

  const editFile = (id) => {
    setVariantId(id ?? '');
    setError('');
    uploadButton.current?.focus();
  };

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size === 0) {
      setError(`“${file.name}” is empty. Choose a file that contains data.`);
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError(`“${file.name}” is ${formatFileSize(file.size)}. The limit is 20 MB.`);
      return;
    }
    const form = new FormData();
    form.append('file', file);
    if (targetId) form.append('variantId', targetId);
    setPending(file);
    setUploadSent(false);
    setError('');
    try {
      const { data } = await api.postForm(endpoint, form, {
        onUploadProgress: ({ progress }) => {
          if (progress === 1) setUploadSent(true);
        },
        timeout: 180000,
      });
      setScanIssues((previous) => ({ ...previous, [targetId]: null }));
      setAssets((previous) => [...previous.filter((asset) => asset.variantId !== targetId), { ...data.data, variantId: targetId }]);
    } catch (requestError) {
      const { response, code } = requestError;
      const scanCode = response?.data?.error?.code;
      if (scanCode === 'DIGITAL_FILE_REJECTED' || scanCode === 'DIGITAL_SCAN_UNAVAILABLE') {
        setScanIssues((previous) => ({
          ...previous,
          [targetId]: scanCode === 'DIGITAL_FILE_REJECTED' ? 'Scan failed' : 'Scan unavailable',
        }));
      }
      if (response?.status === 413) {
        setError('The server rejected this file because of its size. Choose a smaller file.');
      } else if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') {
        setError('The upload timed out before the server could confirm it. Try again.');
      } else {
        setError(response?.data?.error?.message ||
          (response ? 'Could not upload the buyer file. Try again.' : 'Could not confirm the upload. Check your connection and try again.'));
      }
    } finally {
      setPending(null);
    }
  };

  if (!assets && !error) return null;
  return (
    <Paper sx={{ p: 3, mb: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>Digital file setup</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Upload the private file buyers receive after payment (up to 20 MB). The file must pass scanning before it can be sold.
      </Typography>
      <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>
        Publish checklist
      </Typography>
      {!assets ? (
        <Typography variant="body2">Could not verify which files are ready to publish.</Typography>
      ) : targets.length === 0 ? (
        <Box sx={{ mb: 2 }}>
          <Typography variant="body2">Create or activate a variant before publishing.</Typography>
          {onOpenInventory && <Button type="button" size="small" onClick={onOpenInventory}>Open Inventory &amp; Variants</Button>}
        </Box>
      ) : (
        <>
          <Typography variant="body2" role="status">
            {readyCount === targets.length ? 'All required buyer files are ready.' : `${readyCount} of ${targets.length} required buyer files ready. Add a scanned file for each item before publishing.`}
          </Typography>
          <Box component="ul" sx={{ mt: 0.5, mb: 2, pl: 3 }}>
            {targets.map(({ id, label }) => {
              const asset = readyAssets.get(id);
              const issue = scanIssues[id];
              const status = asset
                ? issue ? `Ready: ${asset.filename}. Replacement ${issue.toLowerCase()}.` : `Ready: ${asset.filename}`
                : issue || 'File missing';
              return (
                <Box component="li" key={id ?? 'product'}>
                  <Typography component="span" variant="body2">{label} — {status}</Typography>
                  {(!asset || issue) && (
                    <Button type="button" size="small" disabled={busy} onClick={() => editFile(id)}>
                      {issue ? 'Retry upload' : 'Select for upload'}
                      {id && `: ${label}`}
                    </Button>
                  )}
                </Box>
              );
            })}
          </Box>
        </>
      )}
      {variants?.length > 0 && (
        <TextField select size="small" fullWidth label="Variant" value={targetId}
          disabled={busy} onChange={(event) => { setVariantId(event.target.value); setError(''); }}>
          {variants.map((variant, index) => (
            <MenuItem key={variant.id} value={variant.id}>
              {variantLabel(variant, index)}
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
          <Typography role="status" variant="body2" sx={{ mb: 1 }}>
            {pending
              ? `${uploadSent ? 'Scanning' : 'Uploading'}: ${pending.name} · ${formatFileSize(pending.size)}`
              : current
                ? `Ready: ${current.filename}${current.sizeBytes ? ` · ${formatFileSize(current.sizeBytes)}` : ''}`
                : 'No file attached'}
          </Typography>
          <Button ref={uploadButton} type="button" variant="outlined" disabled={busy} onClick={() => uploadInput.current?.click()}>
            {current ? 'Replace file buyers receive' : 'Upload file buyers receive'}
          </Button>
          <input ref={uploadInput} type="file" hidden onChange={upload} />
        </Box>
      )}
    </Paper>
  );
}
