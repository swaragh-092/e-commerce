import { useState, useRef } from 'react';
import { Alert, Button, Paper, Stack, TextField, Typography } from '@mui/material';
import { statusLabels, supportError, supportWrite } from './supportApi';

export function SupportPager({ page, setPage, more }) {
  return <Stack direction="row" spacing={1}>
    {page > 0 && <Button onClick={() => setPage(page - 1)}>Previous</Button>}
    {more && <Button onClick={() => setPage(page + 1)}>Next</Button>}
  </Stack>;
}

export default function SupportThread({ thread, endpoint, refresh, canReply = true, page, setPage }) {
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
    <Typography variant="h5" component="h2">{thread.topic}</Typography>
    <Typography color="text.secondary">{statusLabels[thread.status]} · {thread.id}</Typography>
    <SupportPager page={page} setPage={setPage} more={thread.messages.length > 50} />
    {thread.messages.slice(0, 50).reverse().map(message => <Paper key={message.id} variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle2">{message.actor === 'staff' ? 'Support team' : 'Customer'} · {new Date(message.created_at).toLocaleString()}</Typography>
      <Typography sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.body}</Typography>
    </Paper>)}
    {canReply && <Stack component="form" onSubmit={reply} spacing={1}>
      {error && <Alert severity="error">{error}</Alert>}
      <TextField label="Reply" required value={body} onChange={event => {
        submission.current = null;
        setBody(event.target.value);
      }} multiline minRows={3} inputProps={{ maxLength: 5000 }} disabled={busy} />
      <Button type="submit" variant="contained" disabled={busy}>Send reply</Button>
    </Stack>}
  </Stack>;
}
