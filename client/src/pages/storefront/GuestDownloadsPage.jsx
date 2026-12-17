import { useEffect, useState } from 'react';
import { Alert, Button, Container, Paper, Stack, TextField, Typography } from '@mui/material';
import PageSEO from '../../components/common/PageSEO';
import api from '../../services/api';
import { saveDownload } from '../../utils/saveDownload';

const endpoint = '/digital-downloads/guest';

function readTicket() {
  const [orderId, expiresAt, ticket] = window.location.hash.slice(1).split('/');
  if (!orderId || !expiresAt || !ticket) return null;
  return { orderId, expiresAt: Number(expiresAt), ticket };
}

export default function GuestDownloadsPage() {
  const [ticket, setTicket] = useState(readTicket);
  const [items, setItems] = useState([]);
  const [orderNumber, setOrderNumber] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(Boolean(ticket));
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const readNewLink = () => {
      const nextTicket = readTicket();
      if (nextTicket) setTicket(nextTicket);
    };
    window.addEventListener('hashchange', readNewLink);
    return () => window.removeEventListener('hashchange', readNewLink);
  }, []);

  useEffect(() => {
    if (!ticket) return undefined;
    const controller = new AbortController();
    setBusy(true);
    setItems([]);
    setMessage('');
    setError('');
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
    api.post(`${endpoint}/files`, ticket, { signal: controller.signal })
      .then(({ data }) => {
        setItems(data.data);
        if (!data.data.length) setError('There are no available downloads for this order.');
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('This link is unavailable. Request a new link below.');
      })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [ticket]);

  const requestLink = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const { data } = await api.post(`${endpoint}/request`, { orderNumber, email });
      setMessage(data.data.message);
    } catch {
      setError('Could not request a link. Try again later.');
    } finally {
      setBusy(false);
    }
  };

  const download = async ({ orderItemId, filename }) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`${endpoint}/files/${orderItemId}`, ticket, { responseType: 'blob' });
      saveDownload(data, filename);
    } catch {
      setError('This download is unavailable. Request a new link or contact support.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <PageSEO title="Guest downloads" type="noindex" />
      <Typography variant="h4" component="h1" gutterBottom>Guest downloads</Typography>
      <Stack spacing={2}>
        {message && <Alert severity="success">{message}</Alert>}
        {error && <Alert severity="error">{error}</Alert>}
        {items.map((item) => (
          <Paper key={item.orderItemId} sx={{ p: 2 }}>
            <Typography>{item.productName}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{item.filename}</Typography>
            <Button disabled={busy} onClick={() => download(item)}>Download</Button>
          </Paper>
        ))}
        <Stack component="form" onSubmit={requestLink} spacing={2}>
          <Typography>Enter your order number and the email you used at checkout.</Typography>
          <TextField required label="Order number" value={orderNumber} inputProps={{ maxLength: 64 }}
            onChange={(event) => setOrderNumber(event.target.value)} />
          <TextField required type="email" autoComplete="email" label="Order email" value={email}
            inputProps={{ maxLength: 255 }} onChange={(event) => setEmail(event.target.value)} />
          <Button type="submit" variant="contained" disabled={busy}>Email me a download link</Button>
        </Stack>
      </Stack>
    </Container>
  );
}
