import { useState } from 'react';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import themeService from '../../../services/themeService';
import { getApiErrorMessage } from '../../../utils/apiErrors';

export default function ReactSourceValidationDialog({ onClose }) {
  const [file, setFile] = useState(null);
  const [validating, setValidating] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const validate = async event => {
    event.preventDefault();
    if (!file || validating) return;
    setValidating(true);
    setError('');
    setResult(null);
    try {
      setResult(await themeService.validateReactSource(file));
    } catch (error) {
      setError(getApiErrorMessage(error, 'Could not validate this React project.'));
    } finally {
      setValidating(false);
    }
  };

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={validating ? undefined : onClose} aria-labelledby="react-source-validation-title">
      <form onSubmit={validate}>
        <DialogTitle id="react-source-validation-title">Validate React project</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <Typography variant="body2">
              Choose a storefront workshop ZIP. Exclude node_modules and build output.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              The validator checks the theme files, settings, and imports. The ZIP is discarded after the check.
            </Typography>
            <input aria-label="React project ZIP" type="file" accept=".zip,application/zip" disabled={validating}
              onChange={event => {
                const selected = event.target.files?.[0];
                setFile(selected?.size < 48 * 1024 * 1024 ? selected : null);
                setError(selected?.size >= 48 * 1024 * 1024 ? 'Choose a ZIP under 48 MB.' : '');
                setResult(null);
              }} />
            {error && <Alert severity="error" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{error}</Alert>}
            {result && <Alert severity="success" role="status" sx={{ overflowWrap: 'anywhere' }}>
              <Typography variant="body2" fontWeight={600}>{result.name} passed validation.</Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                Copy <code>client/src/storefront/themes/{result.themeId}/</code> to the app repository. From the repo root,
                run <code>node scripts/generate-react-themes.mjs</code>, then commit and push the theme and generated manifest.
              </Typography>
            </Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={validating}>Close</Button>
          <Button type="submit" variant="contained" disabled={!file || validating}>{validating ? 'Validating…' : 'Validate ZIP'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
