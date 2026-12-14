import { useEffect, useId, useState } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  List, ListItem, ListItemText, Pagination, Typography,
} from '@mui/material';
import { mediaService } from '../../services/mediaService';
import { getApiErrorMessage } from '../../utils/apiErrors';

export default function MediaUsageDialog({ file, onClose }) {
  const titleId = useId();
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const fileId = file.id;

  useEffect(() => {
    const controller = new AbortController();
    mediaService.getUsage(fileId, page, controller.signal).then((response) => {
      if (!controller.signal.aborted) setResult(response);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Could not load image usage.'));
    });
    return () => controller.abort();
  }, [fileId, page, retry]);

  const changePage = (nextPage) => {
    if (nextPage === page) return;
    setResult(null);
    setPage(nextPage);
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby={titleId}>
      <DialogTitle id={titleId}>Where this image is used</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere', mb: 1 }}>
          {file.originalName || file.filename}
        </Typography>
        {error ? (
          <Alert severity="error" action={<Button color="inherit" onClick={() => {
            setError('');
            setRetry((attempt) => attempt + 1);
          }}>Retry</Button>}>
            {error}
          </Alert>
        ) : !result ? (
          <Box role="status" aria-label="Loading image usage" sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
            <CircularProgress size={28} />
          </Box>
        ) : result.data.length === 0 ? (
          page === 1
            ? <Typography>No current uses found.</Typography>
            : <Button onClick={() => changePage(1)}>Back to first page</Button>
        ) : (
          <>
            <List disablePadding aria-label="Image usage">
              {result.data.map(({ type, id, name, placements, count }) => (
                <ListItem key={`${type}:${id ?? ''}`} disableGutters divider sx={{ overflowWrap: 'anywhere' }}>
                  <ListItemText
                    primary={name || type}
                    secondary={[
                      name ? type : null,
                      ...(placements || []),
                      count > 1 ? `${count} uses` : null,
                    ].filter(Boolean).join(' · ')}
                  />
                </ListItem>
              ))}
            </List>
            {result.meta.totalPages > 1 && (
              <Pagination
                aria-label="Image usage pages" count={result.meta.totalPages} page={page}
                onChange={(_, nextPage) => changePage(nextPage)} sx={{ mt: 2 }}
              />
            )}
          </>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}
