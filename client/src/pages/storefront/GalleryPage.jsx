import { useEffect, useState } from 'react';
import { Alert, Box, Button, CardActionArea, CircularProgress, Container, Dialog, DialogActions, DialogContent, DialogTitle, Pagination, Typography } from '@mui/material';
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
      onError={onImageError(PLACEHOLDER_PRODUCT)} sx={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }} />
  );

  return (
    <>
    {editorial && <EditorialPageBanner title={title} image={design.image}
      breadcrumbs={slug ? [{ label: galleryTitle, to: '/gallery' }, { label: title }] : undefined} compact />}
    <Container maxWidth="lg" sx={{ py: { xs: 3, md: 4 } }}>
      <PageSEO title={gallery?.metaTitle || title} description={gallery?.metaDescription || gallery?.description}
        keywords={gallery?.metaKeywords} image={gallery?.ogImage || gallery?.coverImage?.url}
        type={result?.status ? 'noindex' : gallery ? 'gallery' : 'collection'} />
      {slug && !editorial && <Button component={Link} to="/gallery">All galleries</Button>}
      {!editorial && <Typography component="h1" variant="h4" sx={{ mb: 2, overflowWrap: 'anywhere' }}>{title}</Typography>}
      {gallery?.description && <Typography sx={{ mb: 3, maxWidth: '75ch', overflowWrap: 'anywhere' }}>{gallery.description}</Typography>}
      {!result && <CircularProgress aria-label="Loading gallery" size={24} />}
      {result?.status === 404 && slug && <Alert severity="info">This album is unavailable.</Alert>}
      {result?.status && (!slug || result.status !== 404) && <Alert severity="error" action={<Button onClick={() => setRetry((n) => n + 1)}>Retry</Button>}>Could not load the gallery.</Alert>}
      {result?.data && !cards.length && <Typography role="status">{slug ? 'No photos in this album yet.' : 'No galleries published yet.'}</Typography>}
      <Box sx={{
        display: 'grid',
        gridTemplateColumns: {
          xs: 'repeat(2, minmax(0, 1fr))',
          sm: 'repeat(3, minmax(0, 1fr))',
          md: slug ? 'repeat(3, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
        },
        alignItems: 'start',
        gap: { xs: 1.5, md: 2 },
      }}>
        {albums.map((album) => (
          <CardActionArea key={album.id} component={Link} to={`/gallery/${encodeURIComponent(album.slug)}`} aria-label={album.title}
            sx={{
              border: '1px solid', borderColor: 'divider', borderRadius: 2, overflow: 'hidden',
              bgcolor: 'background.paper', color: 'text.primary',
              '&:hover': { borderColor: 'primary.main' },
              '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
            }}>
            {image(album.coverImage, album.title)}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.75, p: { xs: 1.25, md: 1.5 } }}>
              <Typography component="h2" variant="subtitle1" sx={{
                fontSize: { xs: '0.875rem', md: '1rem' }, fontWeight: 700, lineHeight: 1.35, overflowWrap: 'anywhere',
              }}>{album.title}</Typography>
              <ArrowForwardRoundedIcon sx={{ fontSize: 18, flexShrink: 0, color: 'text.secondary' }} />
            </Box>
          </CardActionArea>
        ))}
        {photos.map((photo, index) => (
          <CardActionArea key={photo.id} aria-label={getImageText(photo).alt || `View photo ${index + 1}`} onClick={() => setSelected({ id: photo.id, requestKey })}
            sx={{ borderRadius: 2, overflow: 'hidden' }}>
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
