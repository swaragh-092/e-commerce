import React, { useEffect } from 'react';
import { Alert, Button, Stack, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { orderService } from '../../services/orderService';
import { saveDownload } from '../../utils/saveDownload';

function GuestDownloadRequest({ orderId }) {
    const [sending, setSending] = React.useState(false);
    const [message, setMessage] = React.useState('');
    const [failed, setFailed] = React.useState(false);

    const requestLink = async () => {
        setSending(true);
        setFailed(false);
        try {
            const result = await orderService.requestGuestDownloadLink(orderId);
            setMessage(result.message);
        } catch {
            setFailed(true);
        } finally {
            setSending(false);
        }
    };

    return (
        <Stack spacing={1}>
            <Button variant="outlined" size="large" disabled={sending || Boolean(message)} onClick={requestLink}>
                {sending ? 'Requesting link…' : message ? 'Link requested' : 'Request a download link'}
            </Button>
            {message && <Alert severity="success">{message}</Alert>}
            {failed && (
                <Alert severity="error">
                    Could not request the link here. <Link to="/downloads">Open Guest downloads</Link> to request it.
                </Alert>
            )}
        </Stack>
    );
}

export default function OrderDownloads({ orderId, isGuest = false }) {
    const [files, setFiles] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState('');

    useEffect(() => {
        const controller = new AbortController();
        orderService.getConfirmationDownloads(orderId, isGuest, controller.signal)
            .then((items) => { if (!controller.signal.aborted) setFiles(items); })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setFiles([]);
                    setError('Downloads are unavailable here. Use the recovery option below.');
                }
            });
        return () => controller.abort();
    }, [orderId, isGuest]);

    const download = async ({ orderItemId, filename }) => {
        setBusy(true);
        setError('');
        try {
            const blob = await orderService.downloadConfirmationFile(orderId, orderItemId, isGuest);
            saveDownload(blob, filename);
        } catch {
            setError('Could not download this file. Try again or use the recovery option below.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Stack component="section" aria-label="Your downloads" spacing={1.5} sx={{ mb: 3, mx: 'auto', maxWidth: 480 }}>
            <Typography variant="h6" component="h2">Your downloads</Typography>
            {files === null && <Typography role="status">Checking your downloads…</Typography>}
            {error && <Alert severity="error">{error}</Alert>}
            {!error && files?.length === 0 && <Typography>No files are currently available for this order.</Typography>}
            {files?.map((file) => (
                <Button key={file.orderItemId} variant="contained" disabled={busy} sx={{ overflowWrap: 'anywhere' }} onClick={() => download(file)}>
                    Download {file.filename}
                </Button>
            ))}
            {isGuest
                ? <GuestDownloadRequest orderId={orderId} />
                : <Button component={Link} to="/account">Open My Account Downloads</Button>}
        </Stack>
    );
}
