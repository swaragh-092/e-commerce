import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, FormControlLabel, Paper, Stack, TextField, Typography } from '@mui/material';
import api from '../../services/api';

const initial = { code: '', percentOff: '', active: true };

export default function GiftCardPromos({ canManage }) {
    const [promos, setPromos] = useState([]);
    const [draft, setDraft] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        api.get('/gift-cards/admin/promos', { signal: controller.signal })
            .then(({ data }) => { if (!controller.signal.aborted) setPromos(data.data || []); })
            .catch(() => { if (!controller.signal.aborted) setNotice({ severity: 'error', text: 'Could not load promo codes.' }); });
        return () => controller.abort();
    }, []);
    const save = async event => {
        event.preventDefault();
        setBusy(true);
        setNotice(null);
        try {
            const { data } = await api.put('/gift-cards/admin/promos', { ...draft, percentOff: Number(draft.percentOff) });
            const saved = data.data;
            setPromos(current => [...current.filter(row => row.code !== saved.code), saved]
                .sort((a, b) => a.code.localeCompare(b.code)));
            setDraft(initial);
            setNotice({ severity: 'success', text: 'Gift card promo saved.' });
        } catch {
            setNotice({ severity: 'error', text: 'Could not save this promo code.' });
        } finally {
            setBusy(false);
        }
    };
    return (
        <Paper variant="outlined" sx={{ p: 2 }}>
            <Stack spacing={2}>
                <Typography variant="h6">Gift card promo codes</Typography>
                <Typography variant="body2">The discount reduces the price the buyer pays. The gift card keeps its full value.</Typography>
                {notice && <Alert severity={notice.severity}>{notice.text}</Alert>}
                {canManage && <Stack component="form" onSubmit={save} alignItems={{ sm: 'center' }}
                    direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                    <TextField label="Promo code" value={draft.code} required size="small" disabled={busy}
                        inputProps={{ minLength: 3, maxLength: 32, pattern: '[A-Z0-9\\-]{3,32}' }}
                        onChange={event => setDraft({ ...draft, code: event.target.value.toUpperCase() })} />
                    <TextField label="Percent off" type="number" value={draft.percentOff} required size="small" disabled={busy}
                        inputProps={{ min: 1, max: 90, step: 1 }}
                        onChange={event => setDraft({ ...draft, percentOff: event.target.value })} />
                    <FormControlLabel label="Active" control={<Checkbox checked={draft.active} disabled={busy}
                        onChange={event => setDraft({ ...draft, active: event.target.checked })} />} />
                    <Button type="submit" variant="contained" disabled={busy}>Save promo</Button>
                </Stack>}
                {promos.map(row => <Stack key={row.code} direction="row" spacing={1} alignItems="center">
                    <Typography>{row.code} · {row.percent_off}% off · {row.active ? 'Active' : 'Inactive'}</Typography>
                    {canManage && <Button size="small" disabled={busy} onClick={() =>
                        setDraft({ code: row.code, percentOff: row.percent_off, active: row.active })}>Edit {row.code}</Button>}
                </Stack>)}
            </Stack>
        </Paper>
    );
}
