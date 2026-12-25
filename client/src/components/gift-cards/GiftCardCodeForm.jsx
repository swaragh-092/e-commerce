import { useState } from 'react';
import { Alert, Button, Stack, TextField } from '@mui/material';
import { formatGiftMoney } from '../../utils/giftCards';
import api from '../../services/api';
import { getApiErrorMessage } from '../../utils/apiErrors';

export default function GiftCardCodeForm({ onApply, disabled, onBusyChange }) {
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [balance, setBalance] = useState(null);

  const submit = async event => {
    event.preventDefault();
    if (busy || disabled) return;
    const code = input.trim().toUpperCase();
    if (!/^[0-9A-F]{36}$/.test(code)) {
      setError('Enter the 36-character code from your gift card email.');
      return;
    }
    setBusy(true);
    onBusyChange?.(true);
    setError('');
    try {
      const { data: { data } } = await api.post('/gift-cards/balance', { code });
      setInput('');
      if (onApply) onApply({ code, available: data.available, suffix: data.suffix });
      else setBalance(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not check this gift card.'));
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  };

  return (
    <Stack component="form" spacing={1.5} onSubmit={submit}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField label="Gift card code" type="password" autoComplete="off" size="small" fullWidth
          disabled={busy || disabled} value={input} error={!!error} helperText={error}
          onChange={event => { setInput(event.target.value); setBalance(null); setError(''); }} />
        <Button type="submit" variant="outlined" disabled={busy || disabled || !input.trim()}
          sx={{ flexShrink: 0, alignSelf: { sm: 'flex-start' }, minHeight: 40 }}>
          {busy ? 'Checking…' : onApply ? 'Apply gift card' : 'Check balance'}
        </Button>
      </Stack>
      {balance && <Alert severity="success">
        Gift card ending in {balance.suffix} has {formatGiftMoney(balance.available)} available.
      </Alert>}
    </Stack>
  );
}
