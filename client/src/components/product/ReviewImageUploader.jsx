import { Alert, Box, Button, Chip, Stack, Typography } from '@mui/material';
import { reviewImageUrl } from '../../services/reviewService';

const FORMAT_NAMES = { 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WebP', 'video/mp4': 'MP4', 'video/webm': 'WebM' };

export default function ReviewImageUploader({ slug, policy, uploads, busy, disabled, onAdd, onRetry, onRemove }) {
    const videos = uploads.filter((upload) => upload.kind === 'video').length;
    const photoRoom = uploads.length - videos < policy.maxImages;
    const videoRoom = policy.videosEnabled && videos < policy.maxVideos;
    const formats = [
        ...(photoRoom ? policy.formats : []),
        ...(videoRoom ? policy.videoFormats : []),
    ];
    const unavailable = disabled || busy || !formats.length;
    return (
        <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2">{policy.videosEnabled ? 'Review photos and videos' : 'Review photos'}</Typography>
            <Typography variant="body2" color="text.secondary">
                Up to {policy.maxImages} photos, {policy.maxImageMb} MB each ({policy.formats.map((format) => FORMAT_NAMES[format]).join(', ')}).
                {policy.videosEnabled && ` Up to ${policy.maxVideos} videos, ${policy.maxVideoMb} MB each (${policy.videoFormats.map((format) => FORMAT_NAMES[format]).join(', ')}).`}
                {' Attachments appear after approval.'}
            </Typography>
            <Button component="label" variant="outlined" size="small" sx={{ mt: 1 }} disabled={unavailable}>
                {policy.videosEnabled ? 'Add photos and videos' : 'Add photos'}
                <input hidden type="file" aria-label={policy.videosEnabled ? 'Add review photos and videos' : 'Add review photos'} multiple accept={formats.join(',')}
                    disabled={unavailable}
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
                            {upload.status === 'staged' && upload.kind !== 'video' && <Box component="img" alt={`Selected review image ${index + 1}`}
                                crossOrigin="use-credentials"
                                src={reviewImageUrl({ slug, id: upload.id, audience: 'owner', thumbnail: true })}
                                sx={{ width: 48, height: 48, objectFit: 'cover', borderRadius: 1 }}
                            />}
                            <Typography variant="body2">{upload.file?.name || `${upload.kind === 'video' ? 'Video' : 'Photo'} ${index + 1}`}</Typography>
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
