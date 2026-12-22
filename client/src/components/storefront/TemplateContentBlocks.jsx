import { useEffect, useId, useRef, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Dialog, DialogActions,
  DialogContent, DialogTitle, Link, Stack, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Link as RouterLink } from 'react-router-dom';
import { useCategories } from '../../context/CategoryContext';
import { useFeatureVisible, useSettings } from '../../hooks/useSettings';
import api from '../../services/api';
import PageService from '../../services/pageService';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';
import { useImageTextIndex } from './StorefrontImage';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';
import { getCmsPagePath, getStorefrontDesign, getStorefrontHref } from '../../utils/storefrontDesign';

const panelLabel = (block, index) => block.props?.title || `Section ${index + 1}`;
const panelContent = (block) => ({ ...block, props: { ...block.props, title: undefined } });

export function TemplatePanels({ variant, title, blocks, renderPanel }) {
  const id = useId();
  const [selection, setSelection] = useState(null);
  const visible = blocks.filter((block) => block.enabled !== false);
  const selected = visible.find((block) => block.id === selection) || visible[0];
  if (!selected) return null;
  return (
    <Stack component="section" spacing={1.5} aria-label={title || (variant === 'tabs' ? 'Tabbed content' : 'Expandable content')}>
      {title && <Typography component="h2" variant="h4">{title}</Typography>}
      {variant === 'tabs' ? (
        <>
          <Tabs value={selected.id} onChange={(_, next) => setSelection(next)} variant="scrollable" scrollButtons="auto"
            aria-label={title || 'Content tabs'}>
            {visible.map((block, index) => (
              <Tab key={block.id} value={block.id} label={panelLabel(block, index)}
                id={`${id}-tab-${block.id}`} aria-controls={`${id}-panel-${block.id}`} />
            ))}
          </Tabs>
          <Box role="tabpanel" id={`${id}-panel-${selected.id}`} aria-labelledby={`${id}-tab-${selected.id}`} tabIndex={0}>
            {renderPanel(panelContent(selected))}
          </Box>
        </>
      ) : (
        <Box>
          {visible.map((block, index) => (
            <Accordion key={block.id} disableGutters>
              <AccordionSummary id={`${id}-title-${block.id}`} aria-controls={`${id}-panel-${block.id}`} expandIcon={<ExpandMoreIcon />}>
                <Typography fontWeight={600}>{panelLabel(block, index)}</Typography>
              </AccordionSummary>
              <AccordionDetails>{renderPanel(panelContent(block))}</AccordionDetails>
            </Accordion>
          ))}
        </Box>
      )}
    </Stack>
  );
}

export function TemplateGallery({ props, blocks }) {
  const [selected, setSelected] = useState(null);
  const imageText = useImageTextIndex();
  const images = blocks.filter((block) => block.enabled !== false).map(({ id, props: image }) => ({
    id, src: getStorefrontHref(image?.image), alt: image?.alt, title: image?.imageTitle || image?.title,
    ...imageText(image?.image),
  })).filter(({ src }) => src);
  const index = images.findIndex(({ id }) => id === selected);
  const current = images[index];
  const mosaic = props.galleryStyle === 'mosaic' && images.length === 3;
  const change = (step) => setSelected(images[(index + step + images.length) % images.length].id);
  if (!images.length) return null;
  return (
    <Box component="section">
      {props.title && <Typography component="h2" variant="h5" gutterBottom>{props.title}</Typography>}
      <Box className={mosaic ? 'editorial-gallery-mosaic' : undefined} sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: {
        xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${Number(props.columns) || 3}, minmax(0, 1fr))`,
      } }}>
        {images.map(({ id, src, alt, title }, imageIndex) => (
          <Button key={id} aria-label={`View ${alt || `photo ${imageIndex + 1}`}`} onClick={() => setSelected(id)} sx={{ p: 0 }}>
            <Box component="img" src={src} alt={alt || ''} title={title || undefined} loading="lazy" onError={onImageError(PLACEHOLDER_PRODUCT)}
              sx={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: 1 }} />
          </Button>
        ))}
      </Box>
      {current && <Dialog open onClose={() => setSelected(null)} maxWidth="lg" fullWidth
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') change(-1);
          if (event.key === 'ArrowRight') change(1);
        }}>
        <DialogTitle>{current.title || current.alt || `Photo ${index + 1}`}</DialogTitle>
        <DialogContent>
          <Box component="img" src={current.src} alt={current.alt || ''} title={current.title || undefined} onError={onImageError(PLACEHOLDER_PRODUCT)}
            sx={{ display: 'block', width: '100%', mx: 'auto', maxHeight: '70vh', objectFit: 'contain' }} />
        </DialogContent>
        <DialogActions>
          {images.length > 1 && <>
            <Button onClick={() => change(-1)}>Previous</Button>
            <Button onClick={() => change(1)}>Next</Button>
          </>}
          <Button onClick={() => setSelected(null)}>Close</Button>
        </DialogActions>
      </Dialog>}
    </Box>
  );
}

export function TemplateContactForm({ title, label, formStyle }) {
  const pending = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const submit = async (event) => {
    event.preventDefault();
    if (pending.current || isReadOnlyStorefrontPreview) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    pending.current = true;
    setSubmitting(true);
    setResult(null);
    try {
      await api.post('/contact', fields);
      form.reset();
      setResult({ severity: 'success', message: 'Your message has been sent.' });
    } catch (error) {
      setResult({ severity: 'error', message: getApiErrorMessage(error, 'Your message could not be sent. Please try again.') });
    } finally {
      pending.current = false;
      setSubmitting(false);
    }
  };
  const underlined = formStyle === 'underlined';
  const filled = formStyle === 'filled';
  const variant = underlined ? 'standard' : filled ? 'filled' : 'outlined';
  return (
    <Stack component="form" className={underlined ? 'editorial-underlined-form' : filled ? 'editorial-filled-form' : undefined}
      aria-label={title || 'Contact form'} spacing={2} onSubmit={submit}>
      {title && <Typography component="h2" variant="h5">{title}</Typography>}
      <TextField variant={variant} name="name" label="Name" required autoComplete="name" inputProps={{ minLength: 2, maxLength: 120 }} />
      <TextField variant={variant} name="email" label="Email" required type="email" autoComplete="email" inputProps={{ maxLength: 254 }} />
      <TextField variant={variant} name="phone" label="Phone" required type="tel" autoComplete="tel" inputProps={{ maxLength: 32 }} />
      <TextField variant={variant} name="message" label="Message" required multiline minRows={underlined ? 2 : 4} inputProps={{ maxLength: 5000 }} />
      {result && <Alert severity={result.severity}>{result.message}</Alert>}
      {isReadOnlyStorefrontPreview && <Alert severity="info">Sending is disabled in design preview.</Alert>}
      <Button type="submit" variant="contained" disabled={submitting || isReadOnlyStorefrontPreview} sx={{ alignSelf: 'flex-start' }}>
        {submitting ? 'Sending…' : label || 'Send message'}
      </Button>
    </Stack>
  );
}

export function FooterPageLinks({ title, footerPageGroup }) {
  const { settings } = useSettings();
  const designPages = getStorefrontDesign(settings)?.pages;
  const pagesVisible = useFeatureVisible('pages');
  const [pages, setPages] = useState([]);
  useEffect(() => {
    if (!pagesVisible) return undefined;
    const controller = new AbortController();
    PageService.getPublicPages('bottom', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setPages(Array.isArray(data) ? data : []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pagesVisible]);

  const group = footerPageGroup?.trim().toLowerCase();
  const links = pages.filter(({ slug, title: name, linkPlacement }) =>
    slug && name && (!group || group === linkPlacement?.trim().toLowerCase()));
  if (!pagesVisible || !links.length) return null;
  return (
    <Box component="nav" aria-label={title || footerPageGroup || 'Footer pages'} className="editorial-footer-pages">
      {title && <Typography component="h2" variant="h6" gutterBottom>{title}</Typography>}
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {links.map(({ slug, title: name }) => (
          <li key={slug}><Link to={getCmsPagePath(slug, designPages)} component={RouterLink} color="inherit">{name}</Link></li>
        ))}
      </Box>
    </Box>
  );
}

export function TemplateSitemap({ title, document, directoryStyle }) {
  const { categories } = useCategories();
  const pagesVisible = useFeatureVisible('pages');
  const blogsVisible = useFeatureVisible('blogs');
  const galleryVisible = useFeatureVisible('gallery');
  const brandsVisible = useFeatureVisible('brands');
  const [published, setPublished] = useState([]);
  const [filter, setFilter] = useState('');
  const searchable = directoryStyle === 'searchable';
  useEffect(() => {
    if (!pagesVisible) return undefined;
    let current = true;
    PageService.getPublicPages().then(({ data }) => { if (current) setPublished(data || []); }).catch(() => {});
    return () => { current = false; };
  }, [pagesVisible]);
  const links = [
    ['/', 'Home'],
    ['/products', 'Products'],
    ...(blogsVisible ? [['/resources', 'Resources']] : []),
    ...(galleryVisible ? [['/gallery', 'Gallery']] : []),
    ...(brandsVisible ? [['/brands', 'Brands']] : []),
    ...categories.filter(({ slug }) => slug).map(({ slug, name }) => [`/category/${encodeURIComponent(slug)}`, name]),
    ...(pagesVisible ? [
      ...Object.entries(document?.pages || {}).map(([slug, page]) => [`/${slug}`, page.title]),
      ...published.map(({ slug, title: name }) => [getCmsPagePath(slug, document?.pages), name]),
    ] : []),
  ];
  const query = filter.trim().toLocaleLowerCase();
  const visibleLinks = links.filter(([url, label]) => !searchable || `${label} ${url}`.toLocaleLowerCase().includes(query));
  return (
    <Box component="nav" aria-label={title || 'Store sitemap'} className={searchable ? 'editorial-sitemap' : undefined}>
      {title && <Typography component="h2" variant="h5">{title}</Typography>}
      {searchable && <TextField label="Search pages" value={filter} onChange={(event) => setFilter(event.target.value)} size="small" sx={{ mb: 2 }} />}
      {!visibleLinks.length && <Typography role="status">No pages match your search.</Typography>}
      <Box component="ul" sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { sm: 'repeat(2, 1fr)', md: 'repeat(3, 1fr)' } }}>
        {visibleLinks.map(([url, label]) => <Box component="li" key={url}><Link component={RouterLink} to={url}>{label}</Link></Box>)}
      </Box>
    </Box>
  );
}
