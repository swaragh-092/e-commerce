import React, { useState, useEffect, useRef } from 'react';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Button,
  Box,
  Typography,
  Alert,
  CircularProgress,
} from '@mui/material';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import { useAuth } from '../../hooks/useAuth';
import { useFeature } from '../../hooks/useSettings';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { getCampaignAttribution } from '../../utils/campaignAttribution';

const EnquiryModal = ({ open, onClose, product, cartItems, onSubmitted }) => {
  const location = useLocation();
  const { isAuthenticated, user } = useAuth();
  const loginRequired = useFeature('requireLoginForEnquiry');
  const showLoginPrompt = loginRequired && !isAuthenticated;
  const signedInUser = isAuthenticated ? user : null;
  const accountId = signedInUser?.id ?? null;
  const [draft, setDraft] = useState({ accountId, fields: {} });
  const [loading, setLoading] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const timerRef = useRef(null);
  const submittingRef = useRef(false);
  const variantLabel = getVariantOptionLabel(product?.selectedVariant);

  // Clear the previous shopper's draft before displaying the form for another account.
  if (draft.accountId !== accountId) setDraft({ accountId, fields: {} });

  const profileEmail = signedInUser?.email?.trim() || '';
  const profilePhone = signedInUser?.profile?.phone?.trim() || '';
  const formData = {
    name: [signedInUser?.firstName?.trim(), signedInUser?.lastName?.trim()].filter(Boolean).join(' '),
    email: profileEmail.endsWith('@phone.local') ? '' : profileEmail,
    phone: /^\d{10,12}$/.test(profilePhone) ? profilePhone : '',
    message: '',
    quantity: 1,
    ...draft.fields,
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setDraft((current) => ({
      accountId: current.accountId,
      fields: { ...current.fields, [name]: name === 'quantity' ? parseInt(value, 10) || 0 : value },
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (showLoginPrompt || submittingRef.current || successMsg) return;
    submittingRef.current = true;
    setLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    const payload = {
      ...formData,
      productId: product?.id || null,
      variantId: product?.selectedVariant?.id || null,
      cartItems: cartItems || null,
    };
    Object.assign(payload, getCampaignAttribution());

    try {
      await api.post('/enquiries', payload);
      if (onSubmitted) {
        onSubmitted();
        return;
      }
      setSuccessMsg('Your enquiry has been submitted successfully! We will contact you soon.');
      
      timerRef.current = setTimeout(() => {
        onClose();
        setSuccessMsg('');
        setDraft((current) => current.accountId === accountId ? { accountId, fields: {} } : current);
      }, 3000);
    } catch (err) {
      setErrorMsg(getApiErrorMessage(err, 'Failed to submit enquiry. Please try again.'));
    } finally {
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {onSubmitted ? 'Send enquiry' : cartItems ? 'Enquire About Cart' : product ? `Enquire About ${product.name}` : 'General Enquiry'}
      </DialogTitle>
      <DialogContent dividers>
        {variantLabel && <Typography sx={{ mb: 2 }}>Selected variant: {variantLabel}</Typography>}
        {successMsg && <Alert severity="success" sx={{ mb: 2 }}>{successMsg}</Alert>}
        {errorMsg && <Alert severity="error" sx={{ mb: 2 }}>{errorMsg}</Alert>}
        
        {showLoginPrompt ? (
          <Typography>Log in to submit an enquiry.</Typography>
        ) : (
          <Box component="form" id="enquiry-form" onSubmit={handleSubmit} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {product && (
              <TextField
                label="Quantity Required"
                name="quantity"
                type="number"
                value={formData.quantity}
                onChange={handleChange}
                fullWidth
                required
                inputProps={{ min: 1 }}
                disabled={loading || !!successMsg}
              />
            )}
            <TextField
              label="Name"
              name="name"
              value={formData.name}
              onChange={handleChange}
              fullWidth
              required
              disabled={loading || !!successMsg}
            />
            <TextField
              label="Email"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleChange}
              fullWidth
              required
              disabled={loading || !!successMsg}
            />
            <TextField
              label="Phone"
              name="phone"
              value={formData.phone}
              onChange={handleChange}
              fullWidth
              disabled={loading || !!successMsg}
            />
            <TextField
              label="Message"
              name="message"
              value={formData.message}
              onChange={handleChange}
              multiline
              rows={4}
              fullWidth
              required
              disabled={loading || !!successMsg}
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={loading} color="inherit">
          Cancel
        </Button>
        {showLoginPrompt ? (
          <Button component={RouterLink} to="/login" state={{ from: location }} variant="contained">
            Log in
          </Button>
        ) : (
          <Button type="submit" form="enquiry-form" variant="contained" disabled={loading || !!successMsg}>
            {loading ? <CircularProgress size={24} color="inherit" /> : 'Submit'}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default EnquiryModal;
