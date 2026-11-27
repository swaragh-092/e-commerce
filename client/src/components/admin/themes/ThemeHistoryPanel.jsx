import { useEffect, useState } from 'react';
import { Box, Typography, Button, Chip, Paper, Stack, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import RestoreIcon from '@mui/icons-material/Restore';
import { Link } from 'react-router-dom';

const ThemeHistoryPanel = ({ activations, onRollback, loading }) => {
  const [pendingRollback, setPendingRollback] = useState(null);

  // Close the pending confirmation the moment rollback permission is lost so a
  // revoked admin never keeps an enabled confirm action with no handler.
  useEffect(() => {
    if (!onRollback && pendingRollback) setPendingRollback(null);
  }, [onRollback, pendingRollback]);

  if (!activations?.length) {
    return <Paper variant="outlined" sx={{ p: 3 }}>
      <Typography variant="subtitle1" fontWeight={700}>No direct installs</Typography>
      <Typography color="text.secondary">Designs published from a draft appear in Store Designer’s version history.</Typography>
      {onRollback && <Button component={Link} to="/admin/store-designer" sx={{ mt: 1 }}>Open Store Designer</Button>}
    </Paper>;
  }

  return (
    <Stack spacing={1.5}>
      {activations.map((a) => (
        <Paper key={a.id} variant="outlined" sx={{ p: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Box>
              <Typography variant="subtitle2">{a.themeName} {a.themeVersion && `v${a.themeVersion}`}</Typography>
              <Typography variant="caption" color="text.secondary">
                {new Date(a.createdAt).toLocaleString()} • by {a.appliedByUser?.firstName || 'Admin'}
              </Typography>
              <Box sx={{ mt: 0.5 }}>
                {(Array.isArray(a.appliedScopes) ? a.appliedScopes : []).map(s => <Chip key={s} label={s} size="small" sx={{ mr: 0.5 }} />)}
              </Box>
            </Box>
            <Box>
              {a.rolledBackAt ? (
                <Chip label="Rolled back" size="small" color="warning" />
              ) : onRollback ? (
                <Button size="small" startIcon={<RestoreIcon />} onClick={() => setPendingRollback(a)} disabled={loading}>
                  Rollback
                </Button>
              ) : null}
            </Box>
          </Box>
        </Paper>
      ))}
      <Dialog open={!!pendingRollback} onClose={() => !loading && setPendingRollback(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Rollback this template installation?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            Settings and dynamic sources that still match this installation will be restored to their previous state. Newer edits made after the installation will be preserved and reported after rollback.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button color="error" onClick={() => setPendingRollback(null)} disabled={loading}>Cancel</Button>
          <Button
            variant="contained"
            color="warning"
            startIcon={<RestoreIcon />}
            onClick={() => {
              const activationId = pendingRollback?.id;
              setPendingRollback(null);
              if (activationId && onRollback) onRollback(activationId);
            }}
            disabled={loading}
          >
            Confirm rollback
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
};

export default ThemeHistoryPanel;
