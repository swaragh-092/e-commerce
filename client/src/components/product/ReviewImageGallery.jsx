import { useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import PlayCircleOutlineIcon from '@mui/icons-material/PlayCircleOutline';
import { reviewImageUrl } from '../../services/reviewService';

export default function ReviewImageGallery({ images, slug, reviewId, audience = 'public', layout }) {
    const [selected, setSelected] = useState(null);
    if (!images?.length) return null;

    const crossOrigin = audience === 'public' ? 'anonymous' : 'use-credentials';
    const url = (id, thumbnail) => reviewImageUrl({ id, slug, reviewId, audience, thumbnail });

    const tileSize = layout === 'large' ? { xs: 120, sm: 160 } : 72;
    const previewStyle = { display: 'block', maxWidth: '100%', maxHeight: '70vh', mx: 'auto' };

    return (
        <>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                {images.map(({ id, status, kind }, index) => (
                    <Box key={id}>
                        {audience === 'owner' && status === 'rejected' ? (
                            <Chip size="small" label={`${kind === 'video' ? 'Video' : 'Image'} ${index + 1} rejected`} />
                        ) : (
                            <Button
                                onClick={() => setSelected({ id, index, kind })}
                                aria-label={`Open review ${kind === 'video' ? 'video' : 'image'} ${index + 1}`}
                                sx={{ p: 0, minWidth: 0, overflow: 'hidden' }}
                            >
                                {kind === 'video' ? (
                                    <Box sx={{ width: tileSize, aspectRatio: '1', display: 'grid', placeItems: 'center', bgcolor: 'action.hover' }}>
                                        <PlayCircleOutlineIcon fontSize="large" />
                                    </Box>
                                ) : <Box
                                    component="img"
                                    crossOrigin={crossOrigin}
                                    src={url(id, true)}
                                    alt={`Review image ${index + 1}`}
                                    loading="lazy"
                                    sx={{
                                        display: 'block',
                                        width: tileSize,
                                        aspectRatio: '1',
                                        objectFit: 'cover',
                                        bgcolor: 'action.hover',
                                    }}
                                />}
                            </Button>
                        )}
                        {audience === 'owner' && status === 'pending' && (
                            <Box><Chip size="small" label="Pending" /></Box>
                        )}
                    </Box>
                ))}
            </Box>
            <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} maxWidth="md" fullWidth>
                <DialogTitle>{selected ? `Review ${selected.kind === 'video' ? 'video' : 'image'} ${selected.index + 1}` : 'Review attachment'}</DialogTitle>
                <DialogContent>
                    {selected?.kind === 'video' && (
                        <Box component="video" controls playsInline preload="metadata" crossOrigin={crossOrigin}
                            src={url(selected.id)} aria-label={`Review video ${selected.index + 1}`} sx={previewStyle} />
                    )}
                    {selected && selected.kind !== 'video' && (
                        <Box component="img" crossOrigin={crossOrigin} src={url(selected.id)}
                            alt={`Review image ${selected.index + 1}`} sx={previewStyle} />
                    )}
                </DialogContent>
                <DialogActions><Button onClick={() => setSelected(null)}>Close</Button></DialogActions>
            </Dialog>
        </>
    );
}
