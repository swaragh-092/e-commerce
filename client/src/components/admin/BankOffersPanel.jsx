import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, MenuItem, Paper, Stack, Switch, TextField, Typography,
} from '@mui/material';
import { getBankOffers, saveBankOffer } from '../../services/paymentService';
import { useNotification } from '../../context/NotificationContext';
import { getApiErrorMessage } from '../../utils/apiErrors';

const TYPES = {
  instant_discount: 'Instant discount',
  cashback: 'Cashback',
  no_cost_emi: 'No-cost EMI',
};

const empty = {
  offerId: '', mode: 'test', type: 'instant_discount', enabled: false,
  allowWithSaleItems: false, allowWithStoreCoupons: false,
};

const BankOffersPanel = ({ gateway, canManage }) => {
  const { notify } = useNotification();
  const [offers, setOffers] = useState([]);
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const { id } = gateway;

  useEffect(() => {
    let active = true;
    getBankOffers(id).then(({ data }) => {
      if (active) setOffers(data?.data || []);
    }).catch((error) => {
      if (active) setLoadError(getApiErrorMessage(error, 'Bank offers could not be loaded.'));
    });
    return () => { active = false; };
  }, [id]);

  const set = (key, value) => setEditor((previous) => ({ ...previous, [key]: value }));
  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    const { verified, editing, provider, ...values } = editor;
    try {
      const { data } = await saveBankOffer(id, values);
      const saved = data.data;
      setOffers((previous) => [
        ...previous.filter((item) => item.offerId !== saved.offerId || item.mode !== saved.mode),
        saved,
      ]);
      setEditor(null);
      notify('Bank offer saved.', 'success');
    } catch (error) {
      notify(getApiErrorMessage(error, 'Bank offer could not be saved.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
        <Typography variant="subtitle2">{gateway.name} bank offers</Typography>
        {canManage && (
          <Button size="small" disabled={Boolean(loadError)} onClick={() => setEditor({ ...empty })}>Add offer</Button>
        )}
      </Stack>
      {id === 'cashfree' && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          Activation requires verified per-order offer controls in Cashfree hosted checkout.
        </Typography>
      )}
      {loadError && <Alert severity="error" sx={{ mt: 1 }}>{loadError}</Alert>}
      {offers.map((offer) => (
        <Stack key={`${offer.mode}:${offer.offerId}`} direction="row" alignItems="center" spacing={1} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
          <Typography variant="body2">{offer.offerId} · {TYPES[offer.type]} · {offer.mode}</Typography>
          <Chip size="small" label={offer.enabled && offer.verified ? 'Enabled' : 'Disabled'} />
          {canManage && <Button size="small" onClick={() => setEditor({ ...offer, editing: true })}>Edit</Button>}
        </Stack>
      ))}
      {editor && (
        <Dialog open onClose={() => { if (!saving) setEditor(null); }} maxWidth="xs" fullWidth>
          <Box component="form" onSubmit={save}>
            <DialogTitle>{editor.editing ? 'Edit bank offer' : 'Add bank offer'}</DialogTitle>
            <DialogContent>
              <Stack spacing={2} sx={{ pt: 1 }}>
                <TextField required label="Gateway offer ID" value={editor.offerId} onChange={(event) => set('offerId', event.target.value)} disabled={editor.editing || saving} />
                <TextField select label="Environment" value={editor.mode} onChange={(event) => set('mode', event.target.value)} disabled={editor.editing || saving}>
                  <MenuItem value="test">Test / Sandbox</MenuItem>
                  <MenuItem value="live">Live</MenuItem>
                </TextField>
                <TextField select label="Offer type" value={editor.type} onChange={(event) => set('type', event.target.value)} disabled={editor.editing || saving}>
                  {Object.entries(TYPES).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
                </TextField>
                <FormControlLabel label="Allow with sale items" control={<Switch checked={editor.allowWithSaleItems} onChange={(event) => set('allowWithSaleItems', event.target.checked)} />} />
                <FormControlLabel label="Allow with store coupons" control={<Switch checked={editor.allowWithStoreCoupons} onChange={(event) => set('allowWithStoreCoupons', event.target.checked)} />} />
                <FormControlLabel label="Enabled" control={<Switch checked={editor.enabled} disabled={saving || (!editor.verified && !editor.enabled)} onChange={(event) => set('enabled', event.target.checked)} />} />
                {!editor.verified && (
                  <Typography variant="body2" color="text.secondary">
                    Save this offer as disabled. Activation becomes available after its gateway behavior is verified.
                  </Typography>
                )}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setEditor(null)} disabled={saving}>Cancel</Button>
              <Button type="submit" variant="contained" disabled={saving}>Save</Button>
            </DialogActions>
          </Box>
        </Dialog>
      )}
    </Paper>
  );
};

export default BankOffersPanel;
