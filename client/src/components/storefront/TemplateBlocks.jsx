import StorefrontImage from './StorefrontImage';
import ReactThemeView, { getThemeConfig } from '../../storefront/themes/ReactThemeView';
import { getReactTheme } from '../../storefront/themes/registry';
import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Box, Button, Link, Stack, Typography } from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import ArrowOutwardIcon from '@mui/icons-material/ArrowOutward';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import FacebookIcon from '@mui/icons-material/Facebook';
import InstagramIcon from '@mui/icons-material/Instagram';
import LinkedInIcon from '@mui/icons-material/LinkedIn';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import YouTubeIcon from '@mui/icons-material/YouTube';
import { Link as RouterLink } from 'react-router-dom';
import { useCurrency, useFeatureVisible, useSettings } from '../../hooks/useSettings';
import { useSupportLink } from '../../hooks/useSupportLink';
import { getNavigationFeature } from '../../utils/featureNavigation';
import { cleanCmsPageLink, getDesignPage, getPageTemplate, getStorefrontDesign, getStorefrontHref, registry } from '../../utils/storefrontDesign';
import { onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';
import { isFreeShippingPromotion, resolveShippingAnnouncement } from '../../utils/shippingAnnouncement';
import { FooterPageLinks, TemplateContactForm, TemplateGallery, TemplatePanels, TemplateSitemap } from './TemplateContentBlocks';
import StorefrontButton from './StorefrontButton';
import './editorialStorefront.css';

const surfaces = {
  surface: { bgcolor: 'background.paper', color: 'text.primary' },
  accent: { bgcolor: 'primary.main', color: 'primary.contrastText' },
  dark: { bgcolor: 'var(--editorial-ink, #152521)', color: '#f7f5ec' },
};
const padding = { none: 0, compact: 2, comfortable: { xs: 3, md: 5 }, spacious: { xs: 5, md: 9 } };
const widths = { narrow: 760, wide: 1280 };
const imageWidths = { icon: 56, logo: 180, portrait: 400 };
const visibilityStyles = { mobile: { xs: 'block', md: 'none' }, desktop: { xs: 'none', md: 'block' } };
const CategoryLinks = lazy(() => import('./TemplateCategoryLinks'));

function targetProps(href) {
  return href.startsWith('/') ? { component: RouterLink, to: href } : { href };
}

function TemplateLink({ href, button = false, className, download, children, prefix }) {
  const { settings } = useSettings();
  const design = getStorefrontDesign(settings);
  const page = href?.startsWith('/') && getDesignPage(design, href.split(/[?#]/)[0]);
  const feature = page ? 'pages' : getNavigationFeature(href);
  const visible = useFeatureVisible(feature);
  if (!href || (feature && !visible)) return null;
  const target = cleanCmsPageLink(href, design?.pages);
  const destination = download ? { href: target, target: '_blank', rel: 'noopener noreferrer' } : targetProps(target);
  const link = className === 'editorial-button'
    ? <StorefrontButton className={className} {...destination}
      sx={{ borderRadius: 'var(--store-radius-button, 8px)' }}>{children}</StorefrontButton>
    : button
      ? <Button variant="contained" {...destination}>{children}</Button>
      : <Link className={className} {...destination} color={download ? undefined : 'inherit'}>{children}</Link>;
  return prefix ? <span>{prefix}{' '}{link}</span> : link;
}

function FooterSupportLink({ children, ...props }) {
  const link = useSupportLink('footer', { label: children });
  return link && <TemplateLink {...props} href={link.url}>{link.label}</TemplateLink>;
}

function ContentText({ text }) {
  return text ? <Typography variant="body1" sx={{ whiteSpace: 'pre-line' }}>{text}</Typography> : null;
}

function ContactOffice({ props }) {
  const { title, address, email, phone, contactLinks, url } = props;
  const emailHref = getStorefrontHref(email && `mailto:${email}`, true);
  const phoneHref = getStorefrontHref(phone && `tel:${phone.replace(/[^+\d]/g, '')}`, true);
  const map = getStorefrontHref(url);
  const links = (contactLinks || '').split('\n').map((line) => {
    const [label, href] = line.split('|');
    return { label: label?.trim(), href: getStorefrontHref(href?.trim(), true) };
  }).filter((entry) => entry.label && entry.href);
  if (!title && !address && !emailHref && !phoneHref && !links.length && !map) return null;
  if (props.officeStyle === 'icon-links') return (
    <Stack component="section" spacing={1} className="editorial-office">
      {title && <Typography component="h2" variant="h6">{title}</Typography>}
      {address && <div><PlaceOutlinedIcon fontSize="small" />{map ? <Link {...targetProps(map)} color="inherit">{address}</Link> : <span>{address}</span>}</div>}
      {emailHref && <div><MailOutlineIcon fontSize="small" /><Link href={emailHref} color="inherit">{email}</Link></div>}
      {phoneHref && <div><CallOutlinedIcon fontSize="small" /><Link href={phoneHref} color="inherit">{phone}</Link></div>}
      {links.map((link) => <div key={link.href}><CallOutlinedIcon fontSize="small" /><Link {...targetProps(link.href)} color="inherit">{link.label}</Link></div>)}
      {map && !address && <div><PlaceOutlinedIcon fontSize="small" /><Link {...targetProps(map)} color="inherit">View map</Link></div>}
    </Stack>
  );
  return (
    <Stack component="section" spacing={0.75}>
      {title && <Typography component="h2" variant="subtitle1" fontWeight={700}>{title}</Typography>}
      {address && <ContentText text={address} />}
      {emailHref && <Link href={emailHref} color="inherit">{email}</Link>}
      {phoneHref && <Link href={phoneHref} color="inherit">{phone}</Link>}
      {links.map(({ label, href }, index) => <Link key={index} {...targetProps(href)} color="inherit">{label}</Link>)}
      {map && <Link {...targetProps(map)} color="inherit">View map</Link>}
    </Stack>
  );
}

function Hero({ props, children }) {
  const { title, text, image, alt, imageTitle, label, url, variant, tone, alignment, anchor } = props;
  const src = getStorefrontHref(image);
  const href = getStorefrontHref(url);
  const split = variant === 'split' && src;
  const banner = (!variant || variant === 'banner') && src;
  if (props.coverStyle === 'editorial') return (
    <section className={['editorial-cover', banner && 'editorial-cover--image', props.bannerStyle && `editorial-cover--${props.bannerStyle}`].filter(Boolean).join(' ')} id={anchor || undefined}>
      {banner && <StorefrontImage src={src} alt={alt || ''} title={imageTitle || undefined} loading="lazy" onError={onImageError(PLACEHOLDER_PRODUCT)} />}
      <div className="editorial-container editorial-cover-content" style={{ textAlign: alignment }}>
        {title && <Typography component="h2" variant="h3">{title}</Typography>}
        <ContentText text={text} />
        <div className="editorial-button-row" style={{ justifyContent: alignment === 'center' ? 'center' : alignment === 'end' ? 'flex-end' : undefined }}>
          {label && href && <TemplateLink href={href} className="editorial-button">{label}</TemplateLink>}
          {children}
        </div>
      </div>
    </section>
  );
  return (
    <Box component="section" id={anchor || undefined} sx={{
      position: 'relative', isolation: 'isolate', overflow: 'hidden', display: 'grid', alignItems: 'center',
      gridTemplateColumns: { xs: '1fr', md: split ? 'minmax(0, 1fr) minmax(0, 1.2fr)' : '1fr' },
      minHeight: { xs: 300, md: 440 }, ...surfaces[tone],
      ...(banner && { bgcolor: '#152521', color: '#fff' }),
    }}>
      {banner && <Box component={StorefrontImage} src={src} alt={alt || ''} title={imageTitle || undefined} fetchPriority="high" onError={onImageError(PLACEHOLDER_PRODUCT)} sx={{
        position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: -2,
      }} />}
      {banner && <Box aria-hidden="true" sx={{ position: 'absolute', inset: 0, bgcolor: 'rgba(0,0,0,.57)', zIndex: -1, pointerEvents: 'none' }} />}
      <Stack spacing={2} sx={{ textAlign: alignment || 'start', width: '100%', maxWidth: split ? 650 : 900,
        mx: 'auto', px: { xs: 3, md: 7 }, py: { xs: 6, md: 10 },
        alignItems: alignment === 'center' ? 'center' : alignment === 'end' ? 'flex-end' : 'flex-start' }}>
        {title && <Typography variant="h2" component="h2" sx={{ fontSize: { xs: '2rem', md: '3.45rem' }, lineHeight: 1.12 }}>{title}</Typography>}
        <ContentText text={text} />
        {label && href && <TemplateLink href={href} button>{label}</TemplateLink>}
        {children}
      </Stack>
      {!banner && src && <Box component={StorefrontImage} src={src} alt={alt || ''} title={imageTitle || undefined} onError={onImageError(PLACEHOLDER_PRODUCT)}
        sx={{ width: '100%', height: '100%', maxHeight: 540, objectFit: 'cover' }} />}
    </Box>
  );
}

function Slideshow({ slides, props, renderSlide }) {
  const [selectedId, setSelectedId] = useState(null);
  const visibleSlides = slides.filter((slide) => slide.type === 'hero' && slide.enabled !== false);
  const index = Math.max(0, visibleSlides.findIndex(({ id }) => id === selectedId));
  const current = visibleSlides[index];
  if (!current) return null;
  const move = (step) => setSelectedId(visibleSlides[(index + step + visibleSlides.length) % visibleSlides.length].id);
  return (
    <Box component="section" aria-label={props.title || 'Store highlights'} aria-roledescription="carousel"
      onKeyDown={(event) => {
        if (visibleSlides.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }}>
      <Box aria-live="polite">{renderSlide(current)}</Box>
      {visibleSlides.length > 1 && (
        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" justifyContent="center" sx={{ px: 2, py: 1 }}>
          {visibleSlides.map((slide, slideIndex) => (
            <Button key={slide.id} size="small" aria-current={index === slideIndex ? 'true' : undefined}
              variant={index === slideIndex ? 'contained' : 'text'} onClick={() => setSelectedId(slide.id)}>
              {slide.props?.title || `Slide ${slideIndex + 1}`}
            </Button>
          ))}
        </Stack>
      )}
    </Box>
  );
}

function ImmersiveSlideshow({ blocks, props, region }) {
  const slides = blocks.filter((block) => block.type === 'hero' && block.enabled !== false);
  const metrics = blocks.filter((block) => block.type === 'metric' && block.enabled !== false && block.props?.label);
  const [selected, setSelected] = useState(null);
  const [editingBlock, setEditingBlock] = useState('');
  useEffect(() => {
    if (window.parent === window || new URLSearchParams(window.location.search).get('previewMode') !== '1') return undefined;
    const root = window.document.documentElement;
    const sync = () => setEditingBlock(root.dataset.designerTemplateBlock || '');
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributeFilter: ['data-designer-template-block'] });
    return () => observer.disconnect();
  }, []);
  const [interacting, setInteracting] = useState({ focus: false, hover: false });
  const [paused, setPaused] = useState(false);
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const start = useRef(null);
  const editedIndex = slides.findIndex(({ id }) => id === editingBlock);
  const index = editedIndex >= 0 ? editedIndex : Math.max(0, slides.findIndex(({ id }) => id === selected));
  const slide = slides[index];
  const nextId = slides.length ? slides[(index + 1) % slides.length].id : undefined;
  const running = slides.length > 1 && !editingBlock && !paused && !reduced && !interacting.focus && !interacting.hover;
  useEffect(() => {
    if (!running) return undefined;
    const timer = window.setTimeout(() => setSelected(nextId), 5000);
    return () => window.clearTimeout(timer);
  }, [running, nextId]);
  if (!slide) return null;
  const move = (step) => setSelected(slides[(index + step + slides.length) % slides.length].id);
  const changeInteraction = (key, value) => setInteracting((state) => ({ ...state, [key]: value }));
  return (
    <section className="editorial-slideshow" aria-label={props.title || 'Store highlights'} aria-roledescription="carousel"
      style={{ '--editorial-metric-color': props.color || undefined }}
      onMouseEnter={() => changeInteraction('hover', true)} onMouseLeave={() => changeInteraction('hover', false)}
      onFocusCapture={() => changeInteraction('focus', true)} onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) changeInteraction('focus', false);
      }} onKeyDown={(event) => {
        if (slides.length < 2 || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        move(event.key === 'ArrowRight' ? 1 : -1);
      }} onPointerDown={(event) => { start.current = { x: event.clientX, y: event.clientY }; }}
      onPointerCancel={() => { start.current = null; }} onPointerUp={(event) => {
        if (start.current) {
          const dx = event.clientX - start.current.x;
          if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(event.clientY - start.current.y)) move(dx < 0 ? 1 : -1);
        }
        start.current = null;
      }}>
      {slides.map(({ id, props: photo }, photoIndex) => {
        const image = getStorefrontHref(photo?.image);
        return image && (photoIndex === index || photoIndex === 0) && <StorefrontImage className="editorial-slide-photo" key={id}
          src={image} alt={photo.alt || ''} title={photo.imageTitle || undefined} aria-hidden={photoIndex !== index} fetchPriority={photoIndex === 0 ? 'high' : 'auto'}
          style={{ opacity: photoIndex === index ? 1 : 0 }} onError={onImageError(PLACEHOLDER_PRODUCT)} />;
      })}
      <div className="editorial-container editorial-slide-content">
        <Typography component="h1" className="editorial-slide-heading">{props.title || slide.props?.title}</Typography>
        {metrics.length > 0 && <dl className="editorial-metrics">
          {metrics.map(({ id, props: metric }) => <div key={id} data-store-template-block={id} data-store-template-region={region}><dt>{metric.label}</dt><dd>{metric.statValue}</dd></div>)}
        </dl>}
        <TemplateLink href={getStorefrontHref(props.url || slide.props?.url)} className="editorial-button">
          {props.label || slide.props?.label}
        </TemplateLink>
      </div>
      {slides.length > 1 && <div className="editorial-container editorial-slide-controls" aria-label="Choose a homepage highlight">
        {slides.map(({ id, props: caption }, slideIndex) => (
          <button type="button" key={id} className="editorial-slide-control" aria-pressed={slideIndex === index}
            data-store-template-block={id} data-store-template-region={region}
            onClick={() => slideIndex === index ? move(1) : setSelected(id)}>
            <span className="editorial-slide-arrow"><ArrowOutwardIcon fontSize="inherit" /></span>
            {caption?.caption || caption?.title || `Slide ${slideIndex + 1}`}
          </button>
        ))}
      </div>}
      {slides.length > 1 && !reduced && <button type="button" className="editorial-slideshow-pause"
        onClick={() => setPaused((value) => !value)}>{paused ? 'Play' : 'Pause'} slideshow</button>}
    </section>
  );
}

const socialIcons = { linkedin: LinkedInIcon, facebook: FacebookIcon, youtube: YouTubeIcon, instagram: InstagramIcon };

function SocialBar({ props, blocks, region }) {
  const links = blocks.filter(({ enabled, props: link }) => enabled !== false && link?.label && getStorefrontHref(link.url));
  if (!links.length) return null;
  const isHeader = region === 'header';
  return (
    <aside className={isHeader ? 'editorial-social' : 'editorial-social editorial-social--inline'} aria-label={props.title || 'Social media'}>
      <div className="editorial-container">
        {links.map(({ id, props: link }) => {
          const Icon = socialIcons[link.socialIcon];
          return <a key={id} href={getStorefrontHref(link.url)} aria-label={link.label}
            target={isHeader ? '_blank' : undefined} rel={isHeader ? 'noopener noreferrer' : undefined}>
            {Icon ? <Icon fontSize="small" /> : link.label}
          </a>;
        })}
      </div>
    </aside>
  );
}

function StoreAnnouncement() {
  const [dismissedText, setDismissedText] = useState(null);
  const { settings } = useSettings();
  const { formatPrice } = useCurrency();
  const shippingVisible = useFeatureVisible('shipping', 'storefront');
  const announcement = settings?.announcement || {};
  const text = resolveShippingAnnouncement({ announcement, shipping: settings?.shipping, formatPrice });
  if (!announcement.enabled || !text || (!shippingVisible && isFreeShippingPromotion(text)) || text === dismissedText) return null;
  const href = getStorefrontHref(announcement.link);
  return (
    <aside className="editorial-container editorial-update" aria-label="Announcement"
      style={{ backgroundColor: announcement.bgColor || undefined, color: announcement.fgColor || undefined }}>
      {href ? <TemplateLink href={href}>{text} <span aria-hidden="true">→</span></TemplateLink> : <span>{text}</span>}
      {announcement.dismissible !== false && <button type="button" aria-label="Dismiss announcement" onClick={() => setDismissedText(text)}>×</button>}
    </aside>
  );
}

function BackToTop({ props }) {
  const [visible, setVisible] = useState(false);
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const image = getStorefrontHref(props.image);
  useEffect(() => {
    const update = () => setVisible(window.scrollY > window.innerHeight);
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);
  const label = props.label || 'Back to top';
  return visible && <button type="button" className="editorial-back-to-top" aria-label={label}
    onClick={() => window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' })}>
    {image ? <StorefrontImage src={image} alt="" onError={onImageError(PLACEHOLDER_PRODUCT)} /> : '↑'}
  </button>;
}

function StoryPhoto({ photo }) {
  return <StorefrontImage src={photo.image} alt={photo.alt || ''} title={photo.imageTitle || undefined}
    data-image-size={photo.imageSize} style={{ maxWidth: imageWidths[photo.imageSize] }}
    loading="lazy" onError={onImageError(PLACEHOLDER_PRODUCT)} />;
}

function StoryOrbit({ photos, motion }) {
  const [mainPhoto, ...satellites] = photos;
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const animated = motion !== 'still' && !reducedMotion && satellites.length > 0;

  return (
    <div className="editorial-story-artwork">
      <div className="editorial-story-orbit" data-animated={animated}>
        <span className="editorial-story-rings" aria-hidden="true" />
        <div className="editorial-story-main"><StoryPhoto photo={mainPhoto} /></div>
        {satellites.map((photo, index) => (
          <div key={photo.id} className="editorial-story-satellite"
            style={{ '--story-angle': `${-135 + index * 360 / satellites.length}deg` }}>
            <StoryPhoto photo={photo} />
          </div>
        ))}
      </div>
    </div>
  );
}

function FeatureStory({ props, blocks }) {
  const photos = [{ props }, ...blocks.filter(({ enabled }) => enabled !== false)]
    .map(({ id, props: item }) => ({
      id, image: getStorefrontHref(item?.image), alt: item?.alt, imageTitle: item?.imageTitle, imageSize: item?.imageSize,
    }))
    .filter(({ image }) => image);
  const orbit = props.storyStyle === 'orbit';
  const staggered = props.storyStyle === 'staggered';
  return (
    <Box component="section" data-tone={props.tone}
      className={['editorial-story', orbit && 'editorial-story--orbit', staggered && 'editorial-story--staggered'].filter(Boolean).join(' ')}
      sx={surfaces[props.tone]}>
      {staggered && props.title && <Typography component="h2" variant="h3" className="editorial-container editorial-story-heading">{props.title}</Typography>}
      <div className="editorial-container editorial-story-inner">
        {photos.length > 0 && (orbit ? <StoryOrbit photos={photos} motion={props.storyMotion} /> : (
          <div className="editorial-story-photos">
            {photos.map((photo) => <StoryPhoto key={photo.id ? `child-${photo.id}` : 'main'} photo={photo} />)}
          </div>
        ))}
        <div className="editorial-story-copy">
          {!staggered && props.title && <Typography component="h2" variant="h3">{props.title}</Typography>}
          <ContentText text={props.text} />
          {props.label && <TemplateLink href={getStorefrontHref(props.url)} className="editorial-button">{props.label}</TemplateLink>}
        </div>
      </div>
    </Box>
  );
}

const columnsFor = (props) => props.columns === '2' && props.columnRatio && props.columnRatio !== 'equal'
  ? props.columnRatio === 'narrow-first' ? 'minmax(0, 4fr) minmax(0, 5fr)' : 'minmax(0, 5fr) minmax(0, 4fr)'
  : `repeat(${Number(props.columns) || 1}, minmax(0, 1fr))`;

function AccentHeading({ title }) {
  return title.split(/(\s+|(?<=[\p{Ll}])(?=[\p{Lu}]))/u).filter(Boolean).map((part, index) => (
    part.trim() ? <span className="editorial-heading-initial" key={index}>{part}</span> : part
  ));
}

function Portrait({ props }) {
  const image = getStorefrontHref(props.image);
  const caption = props.title || props.text;
  if (!image) return null;
  return (
    <figure className="editorial-portrait" tabIndex={caption ? 0 : undefined}>
      <StorefrontImage src={image} alt={props.alt || ''} title={props.imageTitle || undefined} loading="lazy" onError={onImageError(PLACEHOLDER_PRODUCT)} />
      {caption && <figcaption>
        {props.title && <Typography component="h3" variant="h6">{props.title}</Typography>}
        <ContentText text={props.text} />
      </figcaption>}
    </figure>
  );
}

function LayoutGroup({ props, children, blocks, region }) {
  const layout = props.panelStyle || 'plain';
  const footerColumns = layout === 'footer-columns';
  const footerLinks = layout === 'footer-links';
  const maxColumns = Number(props.columns) || (footerColumns ? 4 : footerLinks ? 2 : 1);
  const middleLink = footerLinks && maxColumns === 3 && blocks.length === 3 && blocks[1].type === 'link';
  const flexibleFooter = region === 'footer' && (footerColumns || footerLinks || maxColumns > 1);
  const image = getStorefrontHref(props.image);
  if (region === 'footer' && !props.title && !props.text && !image && !blocks.some((block) => block.enabled !== false)) return null;
  return (
    <Box id={props.anchor || undefined} className={`editorial-layout editorial-layout--${layout}`}
      component={layout === 'link-list' && props.title ? 'nav' : 'div'}
      aria-label={layout === 'link-list' ? props.title : undefined}
      style={props.color ? { '--editorial-layout-accent': props.color } : undefined}
      sx={{ ...surfaces[props.tone], px: { xs: 2, sm: 3 }, py: padding[props.spacing] ?? 0 }}>
      {layout === 'timeline' && image && <StorefrontImage className="editorial-timeline-background" src={image} alt="" loading="lazy" />}
      <Box className={{ card: 'editorial-panel', illustrated: 'editorial-illustrated-panel' }[layout] || 'editorial-layout-panel'}
        sx={{ maxWidth: widths[props.width], mx: 'auto', textAlign: props.alignment || 'start' }}>
        {layout === 'illustrated' && image && <StorefrontImage src={image} alt="" loading="lazy" />}
        {layout === 'testimonials' && image && <StorefrontImage className="editorial-quote-background" src={image} alt="" loading="lazy" />}
        {props.title && <Typography className="editorial-layout-heading" component="h2" variant="h4" sx={{ mb: 2 }}>
          {['mission', 'timeline'].includes(layout) ? <AccentHeading title={props.title} /> : props.title}
        </Typography>}
        {props.text && <Typography className="editorial-layout-intro" sx={{ whiteSpace: 'pre-line' }}>{props.text}</Typography>}
        <Box className={`editorial-layout-grid${layout === 'tiles' ? ' editorial-tiles' : ''}`}
          sx={{
            display: flexibleFooter ? 'flex' : 'grid',
            gridTemplateColumns: flexibleFooter ? undefined : {
              xs: ['tiles', 'divided'].includes(layout) ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
              md: columnsFor(props),
            },
            ...(flexibleFooter ? {
              '--footer-gap': props.spacing === 'none' ? '0px' : { xs: '16px', md: '24px' },
              gap: 'var(--footer-gap)',
              flexWrap: 'wrap',
              '& > *': {
                flex: `1 0 max(min(100%, ${footerLinks ? 280 : 216}px), calc((100% + var(--footer-gap)) / ${maxColumns} - var(--footer-gap)))`,
                minWidth: 0,
              },
              ...(middleLink && {
                '& > :nth-of-type(2):nth-last-of-type(2)': {
                  flex: '0 1 auto', overflowWrap: 'anywhere',
                  '@media (max-width: 899px)': { flex: '1 0 100%' },
                },
              }),
              '& > :empty': { display: 'none' },
            } : { gap: props.spacing === 'none' ? 0 : { xs: 2, md: 3 } }),
          }}>
          {children}
        </Box>
      </Box>
    </Box>
  );
}

const renderers = {
  group: LayoutGroup,
  'footer-pages': ({ props }) => <FooterPageLinks {...props} />,
  hero: Hero,
  'social-bar': SocialBar,
  'store-announcement': StoreAnnouncement,
  'back-to-top': BackToTop,
  'feature-story': FeatureStory,
  portrait: Portrait,
  text: ({ props, region }) => (props.title || props.text) ? (
    <Box className={{ feature: 'editorial-feature-copy', 'accent-heading': 'editorial-accent-copy' }[props.textStyle]} sx={{ textAlign: props.alignment || (region === 'footer' ? 'inherit' : 'start') }}>
      {props.title && <Typography component="h2" variant={props.textStyle === 'standard' || !props.textStyle ? 'h5' : 'h3'} gutterBottom>
        {props.textStyle === 'accent-heading' ? <AccentHeading title={props.title} /> : props.title}
      </Typography>}
      <ContentText text={props.text?.replaceAll('{year}', String(new Date().getFullYear()))} />
    </Box>
  ) : null,
  image: ({ props }) => {
    const src = getStorefrontHref(props.image);
    const href = getStorefrontHref(props.url);
    if (!src) return null;
    const image = <Box component={StorefrontImage} src={src} alt={props.alt || ''} title={props.imageTitle || undefined} loading="lazy" onError={onImageError(PLACEHOLDER_PRODUCT)}
      sx={{ display: 'block', width: '100%', height: 'auto', maxWidth: imageWidths[props.imageSize], mx: props.imageSize && 'auto' }} />;
    return href ? <TemplateLink href={href}>{image}</TemplateLink> : image;
  },
  link: ({ props, region }) => {
    const href = getStorefrontHref(props.url);
    const LinkBlock = region === 'footer' && href === '/help' ? FooterSupportLink : TemplateLink;
    return href && props.label ? <LinkBlock href={href} download={props.linkStyle === 'download'}
      prefix={props.linkPrefix} className={['button', 'download'].includes(props.linkStyle) ? 'editorial-button' : undefined}>{props.label}</LinkBlock> : null;
  },
  'contact-office': ({ props }) => <ContactOffice props={props} />,
  'contact-form': ({ props }) => <TemplateContactForm {...props} />,
  gallery: ({ props, blocks }) => <TemplateGallery props={props} blocks={blocks} />,
  tabs: ({ props, blocks, renderBlock }) => <TemplatePanels variant="tabs" title={props.title} blocks={blocks} renderPanel={renderBlock} />,
  accordion: ({ props, blocks, renderBlock }) => <TemplatePanels variant="accordion" title={props.title} blocks={blocks} renderPanel={renderBlock} />,
  'sitemap-links': ({ props, document }) => <TemplateSitemap {...props} document={document} />,
  'category-links': ({ props, blocks }) => (
    <Suspense fallback={<Box aria-busy="true" sx={{ minHeight: 120 }} />}><CategoryLinks {...props} fallbacks={blocks} /></Suspense>
  ),
};

export function TemplateBlocks({ blocks, document, slots = {}, region, ancestors = [] }) {
  if (!Array.isArray(blocks) || ancestors.length > 6) return null;
  return blocks.map((block) => {
    const spec = registry.blocks[block?.type];
    if (!spec?.regions?.includes(region) || block.enabled === false) return null;
    const props = block.props || {};
    if (spec.core && !spec.optional) {
      const content = slots[block.type];
      return spec.route === 'product'
        ? <Box key={block.id} data-store-template-slot="" data-store-template-block={block.id} data-store-template-region={region}
          sx={{ display: 'contents' }}>{content}</Box>
        : <Fragment key={block.id}>{content}</Fragment>;
    }
    const part = block.type === 'part' && document?.parts?.[props.part];
    const Renderer = renderers[block.type];
    const descend = (children) => <TemplateBlocks blocks={children} document={document} slots={slots}
      region={region} ancestors={[...ancestors, block.id]} />;
    const children = spec.core ? slots[block.type]
      : part && part.region === region && !ancestors.includes(props.part)
      ? <TemplateBlocks blocks={part.blocks} document={document} slots={slots} region={region} ancestors={[...ancestors, props.part]} />
      : block.type === 'slideshow'
        ? props.slideshowLayout === 'immersive'
          ? <ImmersiveSlideshow props={props} blocks={block.children || []} region={region} />
          : <Slideshow props={props} slides={block.children || []} renderSlide={(slide) => descend([slide])} />
        : Renderer && <Renderer props={props} document={document} region={region} blocks={block.children || []} renderBlock={(child) => descend([child])}>
          {spec.children && descend(block.children)}
        </Renderer>;
    return (
      <Box key={block.id} data-store-template-block={block.id} data-store-template-region={region}
        data-store-template-part={part?.region === region ? props.part : undefined}
        sx={{ minWidth: 0, display: visibilityStyles[block.visibility], ...(region === 'footer' && { '&:empty': { display: 'none' } }) }}>
        {children}
      </Box>
    );
  });
}

export function StorefrontTemplate({ page, recordId, children }) {
  const { settings } = useSettings();
  const document = getStorefrontDesign(settings);
  const template = getPageTemplate(document, page, recordId);
  const content = template
    ? <TemplateBlocks blocks={template.blocks} document={document} region="body" slots={{ 'page-content': children }} />
    : children;
  const theme = getReactTheme(settings);
  const View = theme?.components.pages?.[page];
  if (View) return (
    <ReactThemeView theme={theme} View={View} configuration={getThemeConfig(theme, settings)} fallback={content}>
      {theme.components.preset ? content : children}
    </ReactThemeView>
  );
  return content;
}
