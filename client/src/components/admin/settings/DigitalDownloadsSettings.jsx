import { useEffect, useState } from 'react';
import { Alert, Autocomplete, Button, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import api from '../../../services/api';
import { getApiErrorMessage } from '../../../utils/apiErrors';
import { useDebounce } from '../../../hooks/useDebounce';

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
  const [productSearch, setProductSearch] = useState('');
  const [products, setProducts] = useState([]);
  const [product, setProduct] = useState(null);
  const [variantId, setVariantId] = useState('');
  const [billingState, setBillingState] = useState('');
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productsError, setProductsError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const search = useDebounce(product ? '' : productSearch.trim());
  const canUseSandbox = sandboxEnabled && saved?.buyerAccess && !saved.checkout;
  const variant = product?.variants.find(({ id }) => id === variantId);
  const productOptions = product && !products.some(({ id }) => id === product.id) ? [product, ...products] : products;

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

  useEffect(() => {
    if (!canUseSandbox) return undefined;
    const controller = new AbortController();
    setLoadingProducts(true);
    setProductsError('');
    setProducts([]);
    api.get(`${endpoint}/sandbox/products`, { params: { search }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setProducts(data.data);
      }).catch((err) => {
        if (!controller.signal.aborted) setProductsError(getApiErrorMessage(err, 'Could not load draft downloads.'));
      }).finally(() => {
        if (!controller.signal.aborted) setLoadingProducts(false);
      });
    return () => controller.abort();
  }, [canUseSandbox, search]);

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
            Signed-in buyers use My Account → Downloads. Guests can request their link after payment or from Guest downloads.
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
          {productsError && canUseSandbox && <Alert severity="error">{productsError}</Alert>}
          <Autocomplete
            options={productOptions}
            value={product}
            inputValue={productSearch}
            disabled={!canUseSandbox || busy}
            loading={loadingProducts}
            filterOptions={(options) => options}
            getOptionLabel={(option) => option.name}
            getOptionKey={(option) => option.id}
            isOptionEqualToValue={(option, value) => option.id === value.id}
            noOptionsText="No priced drafts with scanned files"
            onInputChange={(_, value, reason) => {
              if (reason === 'input') {
                setProductSearch(value);
                setProduct(null);
                setVariantId('');
              }
            }}
            onChange={(_, selected) => {
              setProduct(selected);
              setProductSearch(selected?.name || '');
              setVariantId('');
            }}
            renderInput={(params) => (
              <TextField {...params} label="Draft product" size="small"
                helperText={product?.filename || 'Search by product name or SKU.'} />
            )}
          />
          {product?.type === 'variable' && (
            <TextField select label="Variant" size="small" value={variantId} disabled={!canUseSandbox || busy}
              helperText={variant?.filename} onChange={(event) => setVariantId(event.target.value)}>
              {product.variants.map((option) => <MenuItem key={option.id} value={option.id}>{option.label}</MenuItem>)}
            </TextField>
          )}
          <TextField label="Billing state or province" size="small" value={billingState} disabled={!canUseSandbox || busy}
            onChange={(event) => setBillingState(event.target.value)} />
          <Button variant="outlined" sx={{ alignSelf: 'start' }}
            disabled={!canUseSandbox || busy || dirty || !product || (product.type === 'variable' && !variant) || !billingState.trim()}
            onClick={() => run(async () => {
              const { data } = await api.post(`${endpoint}/sandbox/orders`, {
                productId: product.id,
                ...(variant ? { variantId: variant.id } : {}),
                billingState: billingState.trim(),
              });
              navigate(`/payment/${data.data.orderId}`);
            })}>Create sandbox order</Button>
        </>
      )}
    </Stack>
  );
}
