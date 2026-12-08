import { useEffect, useState } from 'react';
import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import api from '../../services/api';
import { saveDownload } from '../../utils/saveDownload';
import { orderService } from '../../services/orderService';

const endpoint = '/digital-downloads/me';
const pageSize = 50;

export default function AccountDownloads() {
  const [downloads, setDownloads] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [available, setAvailable] = useState(false);
  const [claimMessage, setClaimMessage] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.get(endpoint, { signal: controller.signal }).then(({ data }) => {
      setDownloads(data.data);
      setAvailable(true);
      setHasMore(data.data.length === pageSize);
    }).catch((requestError) => {
      if (!controller.signal.aborted && requestError.response?.status !== 404) {
        setError('Could not load your downloads.');
      }
    });
    return () => controller.abort();
  }, []);

  const showMore = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.get(endpoint, { params: { offset: downloads.length } });
      setDownloads([...downloads, ...data.data]);
      setHasMore(data.data.length === pageSize);
    } catch {
      setError('Could not load more downloads.');
    } finally {
      setBusy(false);
    }
  };

  const download = async ({ orderItemId, filename }) => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(`${endpoint}/${orderItemId}/ticket`);
      const response = await api.post(`${endpoint}/${orderItemId}/download`, data.data, { responseType: 'blob' });
      saveDownload(response.data, filename);
    } catch {
      setError('This download is unavailable. Try again or contact support.');
    } finally {
      setBusy(false);
    }
  };

  const requestClaim = async () => {
    setBusy(true);
    setError('');
    setClaimMessage('');
    try {
      await orderService.requestGuestOrderClaim();
      setClaimMessage('Check your verified account email for the order-linking link.');
    } catch {
      setError('Verify your account email and try linking your guest order again.');
    } finally {
      setBusy(false);
    }
  };

  if (!available && !error) return null;
  return (
    <Paper sx={{ mt: 3, p: 3 }}>
      <Typography variant="h6" component="h2" gutterBottom>Downloads</Typography>
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
      {claimMessage && <Alert severity="success" sx={{ mb: 2 }}>{claimMessage}</Alert>}
      <Stack spacing={2}>
        {downloads.map((item) => (
          <Stack key={item.orderItemId} direction={{ xs: 'column', sm: 'row' }} gap={1}
            justifyContent="space-between" alignItems={{ xs: 'flex-start', sm: 'center' }}>
            <Box sx={{ overflowWrap: 'anywhere' }}>
              <Typography>{item.productName}</Typography>
              <Typography variant="body2" color="text.secondary">{item.filename}</Typography>
            </Box>
            <Button disabled={busy} onClick={() => download(item)}>Download</Button>
          </Stack>
        ))}
      </Stack>
      {hasMore && <Button disabled={busy} onClick={showMore}>Show more</Button>}
      {available && (
        <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ mt: 2 }}>
          <Button component={Link} to="/downloads">Retrieve a guest download</Button>
          <Button disabled={busy} onClick={requestClaim}>Link guest orders</Button>
        </Stack>
      )}
    </Paper>
  );
}
