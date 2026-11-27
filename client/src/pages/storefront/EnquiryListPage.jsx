import { useEffect, useState } from 'react';
import { Alert, Box, Button, Container, Paper, Stack, TextField, Typography } from '@mui/material';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import PageSEO from '../../components/common/PageSEO';
import EmptyProductList from '../../components/storefront/EmptyProductList';
import EnquiryModal from '../../components/storefront/EnquiryModal';
import { getProduct } from '../../services/productService';
import { enquiryLineKey, getEnquiryList, saveEnquiryList } from '../../services/enquiryList';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';

export function EnquiryReceiptPage() {
  const { state } = useLocation();
  return (
    <Container maxWidth="sm" sx={{ py: 6 }}>
      <PageSEO title="Enquiry receipt" />
      <Typography component="h1" variant="h3" gutterBottom>{state?.enquirySubmitted ? 'Thank you for your enquiry' : 'Enquiry receipt'}</Typography>
      <Typography>{state?.enquirySubmitted
        ? 'Your enquiry was received. The store will contact you using the details you supplied.'
        : 'No submitted enquiry is available in this view.'}</Typography>
      <Button component={Link} to="/products" sx={{ mt: 2 }}>Browse products</Button>
    </Container>
  );
}

export default function EnquiryListPage() {
  const [items, setItems] = useState(getEnquiryList);
  const [resolved, setResolved] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const productRequests = [...new Set(items.map(({ slug }) => slug))].join('|');
  useEffect(() => {
    let active = true;
    const slugs = productRequests ? productRequests.split('|') : [];
    Promise.all(slugs.map(async (slug) => {
      try {
        const { data } = await getProduct(slug);
        return [slug, data?.product || data];
      } catch {
        return [slug, null];
      }
    })).then((responses) => {
      if (active) setResolved({ request: productRequests, records: Object.fromEntries(responses) });
    });
    return () => { active = false; };
  }, [productRequests]);

  const records = resolved?.request === productRequests ? resolved.records : null;
  const rows = items.map((item) => {
    const product = records?.[item.slug];
    const variant = item.variantId && product?.variants?.find((record) => record.id === item.variantId && record.isActive !== false);
    const variable = product?.type === 'variable' || product?.variants?.some((record) => record.isActive !== false);
    return { item, product, variant, ready: product?.id === item.productId && (item.variantId ? Boolean(variant) : !variable) };
  });
  const persist = (next) => {
    try {
      saveEnquiryList(next);
      setItems(next);
      setError('');
    } catch {
      setError('The enquiry list could not be updated in this browser.');
    }
  };

  if (!items.length) {
    return (
      <>
        <PageSEO title="Enquiry list" />
        <EmptyProductList
          icon={ListAltOutlinedIcon}
          title="Your enquiry list is empty"
          description="Add products from the catalogue to ask the store about them in one enquiry."
        />
      </>
    );
  }

  return (
    <Container maxWidth="md" sx={{ py: 5 }}>
      <PageSEO title="Enquiry list" />
      <Typography component="h1" variant="h3" gutterBottom>Enquiry list</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      <Stack spacing={1.5} sx={{ my: 2 }}>
        {rows.map(({ item, product, variant, ready }) => (
          <Paper variant="outlined" key={enquiryLineKey(item)} sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center', p: 2 }}>
            <Box sx={{ flex: '1 1 200px' }}>
              <Typography component="h2" variant="subtitle1" fontWeight={700}>
                {product?.name || (records ? 'Unavailable product' : 'Loading product…')}
              </Typography>
              {variant && <Typography variant="body2">{getVariantOptionLabel(variant)}</Typography>}
              {records && !ready && <Typography variant="body2" color="error">Remove this item or reselect it from the product page.</Typography>}
            </Box>
            <TextField label="Quantity" type="number" size="small" value={item.quantity} inputProps={{ min: 1, max: 999999 }}
              sx={{ width: 110 }} disabled={open || isReadOnlyStorefrontPreview}
              onChange={(event) => {
                const quantity = Number(event.target.value);
                if (Number.isInteger(quantity) && quantity > 0 && quantity <= 999999) {
                  persist(items.map((entry) => entry === item ? { ...item, quantity } : entry));
                }
              }} />
            <Button color="error" disabled={open || isReadOnlyStorefrontPreview} onClick={() => persist(items.filter((entry) => entry !== item))}>Remove</Button>
          </Paper>
        ))}
      </Stack>
      <Stack direction="row" spacing={2}>
        <Button component={Link} to="/products">Browse products</Button>
        <Button variant="contained" disabled={isReadOnlyStorefrontPreview || rows.some(({ ready }) => !ready)}
          onClick={() => setOpen(true)}>Send enquiry</Button>
      </Stack>
      <EnquiryModal open={open} onClose={() => setOpen(false)}
        cartItems={items.map(({ productId, variantId, quantity }) => ({ productId, variantId, quantity }))}
        onSubmitted={() => {
          try { saveEnquiryList([]); } catch { /* The server already accepted the enquiry. */ }
          navigate('/thank-you', { replace: true, state: { enquirySubmitted: true } });
        }} />
    </Container>
  );
}
