import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import themeService from '../../../services/themeService';
import { getApiErrorMessage } from '../../../utils/apiErrors';

export default function ReactSourceUploadDialog({ onClose, onUploaded }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const upload = async event => {
    event.preventDefault();
    if (!file || uploading) return;
    setUploading(true);
    setError('');
    try {
      onUploaded(await themeService.importReactSource(file));
    } catch (error) {
      setError(getApiErrorMessage(error, 'Could not upload this React project.'));
      setUploading(false);
    }
  };

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={uploading ? undefined : onClose}>
      <form onSubmit={upload}>
        <DialogTitle>Upload React project</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2">
              Upload the ZIP of a downloaded React project. Rename the theme first and exclude node_modules and build output when zipping.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              My Templates saves your React components, styles, settings, and assets for the next app release.
            </Typography>
            <input aria-label="React project ZIP" type="file" accept=".zip,application/zip" disabled={uploading}
              onChange={event => {
                const selected = event.target.files?.[0];
                setFile(selected?.size < 48 * 1024 * 1024 ? selected : null);
                setError(selected?.size >= 48 * 1024 * 1024 ? 'Choose a ZIP under 48 MB.' : '');
              }} />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={uploading}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={!file || uploading}>{uploading ? 'Uploading…' : 'Upload project'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
