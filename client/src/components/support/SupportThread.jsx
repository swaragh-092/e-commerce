import { useState, useRef } from 'react';
import { Alert, Box, Button, Chip, Paper, Stack, TextField, Typography } from '@mui/material';
import { statusLabels, supportError, supportWrite } from './supportApi';

export function SupportPager({ page, setPage, more }) {
  return <Stack direction="row" spacing={1}>
    {page > 0 && <Button onClick={() => setPage(page - 1)}>Previous</Button>}
    {more && <Button onClick={() => setPage(page + 1)}>Next</Button>}
  </Stack>;
}

export default function SupportThread({ thread, endpoint, refresh, canReply = true, page, setPage, customerView = false, showHeading = true }) {
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submission = useRef(null);

  async function reply(event) {
    event.preventDefault();
    if (busy || !body.trim()) return;
    setBusy(true);
    setError('');
    submission.current ??= crypto.randomUUID();
    try {
      await supportWrite('post', `${endpoint}/replies`, { id: submission.current, body });
      setBody('');
      submission.current = null;
      setPage(0);
      refresh();
    } catch (err) {
      setError(supportError(err));
    } finally {
      setBusy(false);
    }
  }

  return <Stack spacing={2}>
    {showHeading && (customerView ? <Box sx={{ borderBottom: 1, borderColor: 'divider', pb: 2.5 }}>
      <Typography variant="h4" component="h1" sx={{ fontWeight: 700, overflowWrap: 'anywhere', mb: 1.5 }}>{thread.topic}</Typography>
      <Chip label={statusLabels[thread.status]} size="small" variant="outlined" />
      <Typography variant="body2" color="text.secondary" sx={{ mt: 1, overflowWrap: 'anywhere' }}>Request reference {thread.id}</Typography>
    </Box> : <>
      <Typography variant="h5" component="h2">{thread.topic}</Typography>
      <Typography color="text.secondary">{statusLabels[thread.status]} · {thread.id}</Typography>
    </>)}
    {(page > 0 || thread.messages.length > 50) && <SupportPager page={page} setPage={setPage} more={thread.messages.length > 50} />}
    {thread.messages.slice(0, 50).reverse().map(message => {
      const isCustomer = message.actor === 'customer';
      return <Paper key={message.id} variant="outlined" sx={customerView ? {
        p: { xs: 1.5, sm: 2 }, maxWidth: { xs: '100%', sm: '88%' }, borderRadius: 3,
        alignSelf: isCustomer ? 'flex-end' : 'flex-start',
        bgcolor: isCustomer ? 'action.hover' : 'background.paper',
      } : { p: 2 }}>
        <Typography variant="subtitle2">{isCustomer ? (customerView ? 'You' : 'Customer') : 'Support team'}</Typography>
        <Typography sx={{ my: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.body}</Typography>
        <Typography component="time" dateTime={message.created_at} variant="caption" color="text.secondary">
          {new Date(message.created_at).toLocaleString()}
        </Typography>
      </Paper>;
    })}
    {canReply && <Stack component="form" onSubmit={reply} spacing={1.5} sx={customerView ? { pt: 2, borderTop: 1, borderColor: 'divider' } : undefined}>
      {error && <Alert severity="error">{error}</Alert>}
      <TextField label="Reply" required value={body} onChange={event => {
        submission.current = null;
        setBody(event.target.value);
      }} multiline minRows={3} inputProps={{ maxLength: 5000 }} disabled={busy} />
      <Button type="submit" variant="contained" disabled={busy}>Send reply</Button>
    </Stack>}
  </Stack>;
}
