import { useEffect, useState } from 'react';
import { Alert, Box, Button, CardActionArea, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, Pagination, Typography } from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import PageSEO from '../../components/common/PageSEO';
import EditorialPageBanner, { usePageContentDesign } from '../../components/storefront/EditorialPageBanner';
import { galleryService } from '../../services/galleryService';
import { getImageText, getMediaUrl, onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';

export default function GalleryPage() {
  const { slug } = useParams();
  const design = usePageContentDesign('gallery');
  const editorial = design?.coverStyle === 'editorial';
  const galleryTitle = design?.title || 'Gallery';
  const [search, setSearch] = useSearchParams();
  const page = Math.max(1, Number.parseInt(search.get('page'), 10) || 1);
  const [response, setResponse] = useState(null);
  const [selected, setSelected] = useState(null);
  const [retry, setRetry] = useState(0);
  const requestKey = `${slug || ''}:${page}:${retry}`;
  const result = response?.key === requestKey ? response : null;

  useEffect(() => {
    const controller = new AbortController();
    const config = { signal: controller.signal };
    const request = slug ? galleryService.getPublic(slug, { page, limit: 24 }, config) : galleryService.listPublic({}, config);
    request.then(({ data, meta }) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, data, pages: meta?.totalPages });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setResponse({ key: requestKey, status: error.response?.status || 500 });
      });
    return () => controller.abort();
  }, [slug, page, requestKey]);

  const gallery = result?.data?.gallery;
  const title = gallery?.title || (slug ? 'Album' : galleryTitle);
  const photos = gallery ? (result.data.items || []).map(({ id, media }) => ({ id, ...media })).filter(({ url }) => url) : [];
  const albums = !slug && Array.isArray(result?.data) ? result.data : [];
  const cards = slug ? photos : albums;
  const selectedIndex = selected?.requestKey === requestKey ? photos.findIndex(({ id }) => id === selected.id) : -1;
  const activePhoto = photos[selectedIndex];
  const changePhoto = (step) => {
    const next = photos[(selectedIndex + step + photos.length) % photos.length];
    if (next) setSelected({ id: next.id, requestKey });
  };
  const image = (media, fallback) => (
    <Box component="img" src={getMediaUrl(media?.url) || PLACEHOLDER_PRODUCT} {...getImageText(media, fallback)} loading="lazy" decoding="async"
      onError={onImageError(PLACEHOLDER_PRODUCT)} sx={{ display: 'block', width: '100%', height: 'auto' }} />
  );
  const backLink = slug && (
    <Button component={Link} to="/gallery" variant={editorial ? 'contained' : 'outlined'}
      startIcon={<ArrowBackRoundedIcon />} sx={{
        minHeight: 42, px: 2, textTransform: 'none', fontWeight: 600,
        ...(editorial ? { bgcolor: 'white', color: 'var(--editorial-ink, #032630)', '&:hover': { bgcolor: '#e7f8fc' } } : { mb: 2 }),
      }}>
      Back to galleries
    </Button>
  );

  return (
    <>
    {editorial && <EditorialPageBanner title={galleryTitle} image={design.image} action={backLink}
      breadcrumbs={slug ? [{ label: galleryTitle, to: '/gallery' }, { label: title }] : undefined} compact />}
    <Container maxWidth="lg" sx={{ pt: { xs: 3, md: 5 }, pb: { xs: 4, md: 7 } }}>
      <PageSEO title={gallery?.metaTitle || title} description={gallery?.metaDescription || gallery?.description}
        keywords={gallery?.metaKeywords} image={gallery?.ogImage || gallery?.coverImage?.url}
        type={result?.status ? 'noindex' : gallery ? 'gallery' : 'collection'} />
      {!editorial && backLink}
      <Typography component={editorial ? 'h2' : 'h1'} variant="h4" align="center" sx={{
        fontSize: { xs: '1.5rem', md: '2rem' }, fontWeight: 700, overflowWrap: 'anywhere', mb: { xs: 2.5, md: 3 },
        '&::after': { content: '""', display: 'block', width: 48, height: 3, bgcolor: 'primary.main', mx: 'auto', mt: 1.5 },
      }}>{title}</Typography>
      {gallery?.description && <Typography sx={{ mb: 3, whiteSpace: 'pre-line', lineHeight: 1.75, overflowWrap: 'anywhere' }}>
        {gallery.description}
      </Typography>}
      {!result && <CircularProgress aria-label="Loading gallery" size={24} />}
      {result?.status === 404 && slug && <Alert severity="info">This album is unavailable.</Alert>}
      {result?.status && (!slug || result.status !== 404) && <Alert severity="error" action={<Button onClick={() => setRetry((n) => n + 1)}>Retry</Button>}>Could not load the gallery.</Alert>}
      {result?.data && !cards.length && <Typography role="status">{slug ? 'No photos in this album yet.' : 'No galleries published yet.'}</Typography>}
      <Box sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: slug ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))',
          sm: 'repeat(2, minmax(0, 1fr))',
          md: slug ? 'repeat(3, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
        },
        gap: { xs: 1.5, sm: 2, md: 2.5 },
        '& .MuiCardActionArea-root': {
          borderRadius: 2, overflow: 'hidden', boxShadow: 2,
          '&:hover': { boxShadow: 4 },
          '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 3 },
        },
      }}>
        {albums.map((album) => (
          <CardActionArea key={album.id} component={Link} to={`/gallery/${encodeURIComponent(album.slug)}`} aria-label={album.title}
            sx={{
              display: 'flex', flexDirection: 'column',
              bgcolor: editorial ? 'var(--editorial-ink, #032630)' : 'background.paper',
              color: editorial ? 'white' : 'text.primary',
            }}>
            <Box sx={{
              display: 'flex', alignItems: 'center', width: '100%', aspectRatio: '4 / 3',
              overflow: 'hidden', bgcolor: 'background.paper', flexShrink: 0,
            }}>
              {image(album.coverImage, album.title)}
            </Box>
            <Box sx={{ display: 'flex', width: '100%', flex: 1, alignItems: 'center', justifyContent: 'space-between', gap: 1, p: { xs: 1.25, sm: 2 } }}>
              <Typography component={editorial ? 'h3' : 'h2'} variant="subtitle1" sx={{
                fontSize: { xs: '0.875rem', sm: '1.0625rem' }, fontWeight: 700, lineHeight: 1.35, overflowWrap: 'anywhere',
              }}>{album.title}</Typography>
              <ArrowForwardRoundedIcon sx={{
                flexShrink: 0, fontSize: { xs: 18, sm: 30 }, p: { sm: 0.5 }, borderRadius: '50%',
                border: { sm: '1px solid' }, color: editorial ? 'var(--editorial-primary, #2ac2e8)' : 'text.secondary',
              }} />
            </Box>
          </CardActionArea>
        ))}
        {photos.map((photo, index) => (
          <CardActionArea key={photo.id} aria-label={getImageText(photo).alt || `View photo ${index + 1}`} onClick={() => setSelected({ id: photo.id, requestKey })}
            sx={{
              border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', cursor: 'zoom-in',
              '& img': { aspectRatio: '4 / 3', objectFit: 'contain', p: 1 },
            }}>
            {image(photo, photo.caption || `${title}, photo ${index + 1}`)}
          </CardActionArea>
        ))}
      </Box>
      {result?.pages > 1 && <Pagination aria-label="Gallery pages" count={result.pages} page={Math.min(page, result.pages)}
        sx={{ mt: 3 }} onChange={(_, next) => setSearch({ page: String(next) })} />}
      <Dialog open={Boolean(activePhoto)} onClose={() => setSelected(null)} maxWidth="lg"
        aria-labelledby="storefront-photo-title" onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') changePhoto(-1);
          if (event.key === 'ArrowRight') changePhoto(1);
        }}>
        <DialogTitle id="storefront-photo-title">{activePhoto?.title || getImageText(activePhoto).alt || 'Gallery photo'}</DialogTitle>
        <DialogContent>
          {activePhoto?.url && <Box component="img" src={getMediaUrl(activePhoto.url)} {...getImageText(activePhoto, activePhoto.caption || title)} sx={{ maxWidth: '100%', maxHeight: '70vh' }} />}
          {activePhoto?.caption && <Typography>{activePhoto.caption}</Typography>}
        </DialogContent>
        <DialogActions>
          {photos.length > 1 && <>
            <Button onClick={() => changePhoto(-1)}>Previous</Button>
            <Button onClick={() => changePhoto(1)}>Next</Button>
          </>}
          <Button onClick={() => setSelected(null)}>Close photo</Button>
        </DialogActions>
      </Dialog>
    </Container>
    </>
  );
}
