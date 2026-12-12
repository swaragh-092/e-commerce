import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import { reviewImageUrl } from '../../services/reviewService';

const FORMAT_NAMES = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP' };

export default function ReviewImageUploader({ slug, policy, uploads, busy, disabled, onAdd, onRetry, onRemove }) {
    return (
        <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2">Review photos</Typography>
            <Typography variant="body2" color="text.secondary">
                Up to {policy.maxImages} images, {policy.maxImageMb} MB each. {policy.formats.map((format) => FORMAT_NAMES[format]).join(', ')}. Photos appear after approval.
            </Typography>
            <Button component="label" variant="outlined" size="small" sx={{ mt: 1 }} disabled={disabled || busy || uploads.length >= policy.maxImages}>
                Add photos
                <input hidden type="file" aria-label="Add review photos" multiple accept={policy.formats.join(',')}
                    disabled={disabled || busy || uploads.length >= policy.maxImages}
                    onChange={(event) => {
                        onAdd(Array.from(event.target.files || []));
                        event.target.value = '';
                    }}
                />
            </Button>
            <Stack spacing={1} sx={{ mt: 1 }}>
                {uploads.map((upload, index) => (
                    <Box key={upload.id}>
                        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                            {upload.status === 'staged' && <Box component="img" alt={`Selected review image ${index + 1}`}
                                crossOrigin="use-credentials"
                                src={reviewImageUrl({ slug, id: upload.id, audience: 'owner', thumbnail: true })}
                                sx={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 1 }}
                            />}
                            <Typography variant="body2">{upload.file?.name || `Image ${index + 1}`}</Typography>
                            {upload.status === 'uploading' && <Chip size="small" label="Uploading…" />}
                            {upload.status === 'failed' && <Button size="small" disabled={disabled || busy} onClick={() => onRetry(upload)}>Retry</Button>}
                            <Button size="small" disabled={disabled || busy} onClick={() => onRemove(upload)}>Remove</Button>
                        </Stack>
                        {upload.error && <Alert severity="error" sx={{ mt: 0.5 }}>{upload.error}</Alert>}
                    </Box>
                ))}
            </Stack>
        </Box>
    );
}
