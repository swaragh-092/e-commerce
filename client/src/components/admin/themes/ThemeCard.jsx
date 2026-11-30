import { Box, Card, CardContent, Typography, Button, Chip, Stack, IconButton } from '@mui/material';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import { getStorefrontHref } from '../../../utils/storefrontDesign';

export default function ThemeCard({ theme, onPreview, onApply, onDetail, onDelete, isFavorite, onToggleFavorite, compareControl, onDownload, downloadBusy, downloading, published }) {
  const pkg = theme.packageData || theme;
  const meta = pkg.meta || theme;
  const design = pkg.design?.theme || {};
  const name = meta.name || 'Untitled template';
  const sourceOnly = theme.source === 'react-source';
  const downloadLabel = sourceOnly ? 'Download release files' : 'Download React files';
  const preview = meta.previewImage?.startsWith('data:image/') ? meta.previewImage : getStorefrontHref(meta.previewImage);
  const colors = [design.primaryColor, design.secondaryColor, design.backgroundColor].filter(Boolean);

  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', height: '100%', borderRadius: 3, overflow: 'hidden', '&:hover': { borderColor: 'primary.main' } }}>
      <Box sx={{ position: 'relative', overflow: 'hidden', aspectRatio: '16 / 9', bgcolor: design.backgroundColor || 'action.hover', borderBottom: 1, borderColor: 'divider' }}>
        <Stack aria-hidden="true" direction="row" spacing={1} sx={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          {colors.map((color, index) => <Box key={index} sx={{ width: 40, height: 40, borderRadius: '50%', bgcolor: color, border: 1, borderColor: 'divider' }} />)}
        </Stack>
        {preview && <Box key={preview} component="img" src={preview} alt="" loading="lazy" decoding="async"
          onError={(event) => { event.currentTarget.hidden = true; }}
          sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />}
        {onToggleFavorite && (
          <IconButton size="small" aria-pressed={isFavorite}
            aria-label={isFavorite ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
            onClick={onToggleFavorite}
            sx={{ position: 'absolute', top: 10, right: 10, width: 44, height: 44, bgcolor: 'background.paper', color: isFavorite ? 'error.main' : 'text.secondary', '&:hover': { bgcolor: 'background.paper', color: 'error.main' } }}>
            {isFavorite ? <FavoriteIcon fontSize="small" /> : <FavoriteBorderIcon fontSize="small" />}
          </IconButton>
        )}
      </Box>
      <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.5, p: 2, '&:last-child': { pb: 2 } }}>
        <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center" justifyContent="space-between">
          <Typography variant="h6" component="h2" fontSize="1rem" fontWeight={800}>{name}</Typography>
          <Chip size="small" variant="outlined" label={meta.category === 'b2b' ? 'B2B' : (meta.category || 'General')} sx={{ textTransform: 'capitalize' }} />
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ flex: 1, overflowWrap: 'anywhere' }}>{meta.bestFor || meta.description}</Typography>
        {published && <Chip size="small" color="success" label="Published" sx={{ alignSelf: 'flex-start' }} />}
        {sourceOnly && <Chip size="small" variant="outlined" label="Ready for app release" sx={{ alignSelf: 'flex-start' }} />}
        {compareControl}
        <Stack direction="row" gap={0.5} flexWrap="wrap" alignItems="center">
          {onPreview && <Button size="small" variant="outlined" onClick={() => onPreview(pkg)}>Preview</Button>}
          {onApply && <Button size="small" variant="contained" onClick={() => onApply(pkg)}>Use template</Button>}
          {onDetail && <Button size="small" onClick={() => onDetail(pkg)}>Details</Button>}
          {onDelete && <Button size="small" color="error" aria-label={`Delete ${name}`} onClick={onDelete}>Delete</Button>}
        </Stack>
        {onDownload && <Button size="small" startIcon={<FileDownloadIcon />} sx={{ alignSelf: 'flex-start' }}
          aria-label={`${downloadLabel} for ${name}`} disabled={downloadBusy} onClick={onDownload}>
          {downloading ? 'Preparing download…' : downloadLabel}
        </Button>}
      </CardContent>
    </Card>
  );
}
