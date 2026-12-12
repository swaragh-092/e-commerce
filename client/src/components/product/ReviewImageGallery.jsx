import { useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { reviewImageUrl } from '../../services/reviewService';

export default function ReviewImageGallery({ images, slug, reviewId, audience = 'public', layout }) {
    const [selected, setSelected] = useState(null);
    if (!images?.length) return null;

    const crossOrigin = audience === 'public' ? 'anonymous' : 'use-credentials';
    const url = (id, thumbnail) => reviewImageUrl({ id, slug, reviewId, audience, thumbnail });

    return (
        <>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
                {images.map(({ id, status }, index) => (
                    <Box key={id}>
                        {audience === 'owner' && status === 'rejected' ? (
                            <Chip size="small" label={`Image ${index + 1} rejected`} />
                        ) : (
                            <Button
                                onClick={() => setSelected({ id, index })}
                                aria-label={`Open review image ${index + 1}`}
                                sx={{ p: 0, minWidth: 0, overflow: 'hidden' }}
                            >
                                <Box
                                    component="img"
                                    crossOrigin={crossOrigin}
                                    src={url(id, true)}
                                    alt={`Review image ${index + 1}`}
                                    loading="lazy"
                                    sx={{
                                        display: 'block',
                                        width: layout === 'large' ? { xs: 120, sm: 160 } : 72,
                                        aspectRatio: '1',
                                        objectFit: 'cover',
                                        bgcolor: 'action.hover',
                                    }}
                                />
                            </Button>
                        )}
                        {audience === 'owner' && status === 'pending' && (
                            <Box><Chip size="small" label="Pending" /></Box>
                        )}
                    </Box>
                ))}
            </Box>
            <Dialog open={Boolean(selected)} onClose={() => setSelected(null)} maxWidth="md" fullWidth>
                <DialogTitle>{selected ? `Review image ${selected.index + 1}` : 'Review image'}</DialogTitle>
                <DialogContent>
                    {selected && <Box component="img" crossOrigin={crossOrigin} src={url(selected.id)} alt={`Review image ${selected.index + 1}`} sx={{ display: 'block', maxWidth: '100%', maxHeight: '70vh', mx: 'auto' }} />}
                </DialogContent>
                <DialogActions><Button onClick={() => setSelected(null)}>Close</Button></DialogActions>
            </Dialog>
        </>
    );
}
