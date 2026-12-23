import StorefrontImage from './StorefrontImage';
import { Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { useSettings } from '../../hooks/useSettings';
import { findBlock, getPageTemplate, getStorefrontDesign, getStorefrontHref } from '../../utils/storefrontDesign';
import { getReactTheme } from '../../storefront/themes/registry';
import { getImageText } from '../../utils/media';

export function usePageContentDesign(route) {
  const { settings } = useSettings();
  const design = getStorefrontDesign(settings);
  const template = getPageTemplate(design, route);
  return findBlock(template?.blocks, 'page-content', design)?.props;
}

export function useContentPageCover(image, editorial) {
  const { settings } = useSettings();
  const theme = getReactTheme(settings);
  const usesOwnLayout = theme && !theme.components.preset;
  const href = getStorefrontHref(image);
  const isOrbiAsset = href && new URL(href, 'https://storefront.invalid').pathname.startsWith('/themes/orbi/');
  return {
    image: usesOwnLayout && isOrbiAsset ? undefined : image,
    editorial: editorial && !usesOwnLayout,
    ThemeBanner: theme?.components.ContentPageBanner,
  };
}

export default function EditorialPageBanner({ title, image, media, breadcrumbs = [{ label: title }], compact = false, designBlockId, action }) {
  const background = getStorefrontHref(image);
  return (
    <header className={['editorial-cover', 'editorial-cover--page', compact && 'editorial-cover--compact-page', background && 'editorial-cover--image'].filter(Boolean).join(' ')}
      data-store-template-block={designBlockId} data-store-template-region={designBlockId ? 'body' : undefined}>
      {background && <StorefrontImage src={background} {...getImageText(media)} fetchpriority="high" />}
      <div className="editorial-container editorial-cover-content">
        <Typography component="h1" variant="h3">{title}</Typography>
        <nav aria-label="Breadcrumb" className="editorial-crumbs">
          <Link to="/">Home</Link>
          {breadcrumbs.map(({ label, to }) => (
            <span key={to || label}>
              <span aria-hidden="true"> / </span>
              {to ? <Link to={to}>{label}</Link> : <span aria-current="page">{label}</span>}
            </span>
          ))}
        </nav>
        {action && <div className="editorial-cover-action">{action}</div>}
      </div>
    </header>
  );
}
