import StorefrontImage from './StorefrontImage';
import { useId, useState } from 'react';
import { Box, CardActionArea, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { useCategories } from '../../context/CategoryContext';
import { getMediaUrl, onImageError, PLACEHOLDER_CATEGORY } from '../../utils/media';
import { getStorefrontHref } from '../../utils/storefrontDesign';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CategoryIcon, { getBuiltInCategoryIcon } from '../common/CategoryIcon';

const categoryHref = (slug) => `/products?category=${encodeURIComponent(slug)}`;
const visibleCategory = ({ slug, name }) => slug && name;

function CropArtwork({ sources }) {
  const [index, setIndex] = useState(0);
  const source = sources[index];
  return (
    <span className="editorial-crop-art" aria-hidden="true">
      {source && !getBuiltInCategoryIcon(source)
        ? <StorefrontImage key={source} src={source} alt="" loading="lazy" onError={() => setIndex(index + 1)} />
        : <CategoryIcon value={source || 'mui:category'} size="var(--crop-art-size)" color="var(--crop-badge, #29542a)" />}
    </span>
  );
}

function cropArtworkSources(category, artworkBySlug) {
  const configured = artworkBySlug.get(category.slug);
  const artwork = getStorefrontHref(configured?.image);
  const icon = getBuiltInCategoryIcon(category.icon) ? category.icon : getMediaUrl(category.icon);
  const catalogue = [icon, getMediaUrl(category.image)];
  const candidates = configured?.categoryArtworkUse === 'override' ? [artwork, ...catalogue] : [...catalogue, artwork];
  return [...new Set([...candidates, getStorefrontHref(artworkBySlug.get('default')?.image)].filter(Boolean))];
}

function CropGroups({ title, columns, image, label, url, color, fallbacks, categories, loading, error }) {
  const headingId = useId();
  const artworkBySlug = new Map((fallbacks || []).filter(({ enabled }) => enabled !== false)
    .map(({ props }) => [props?.label, props]));
  const background = getStorefrontHref(image);
  const callToAction = getStorefrontHref(url);
  const visibleColumns = Math.min(4, Math.max(1, Number.parseInt(columns, 10) || 4));
  const roots = categories.filter(visibleCategory);
  const groups = roots.filter(({ children }) => children?.some(visibleCategory)).map((root) => ({
    ...root, cards: root.children.filter(visibleCategory),
  }));
  if (!groups.length && roots.length) groups.push({ name: 'Seeds', cards: roots });
  return (
    <section className="editorial-crops" aria-labelledby={title ? headingId : undefined}
      style={{ '--crop-columns': visibleColumns, ...(color && { '--crop-badge': color }) }}>
      {background && <StorefrontImage className="editorial-crops-background" src={background} alt="" loading="lazy" />}
      <div className={`editorial-crops-frame${title ? ' editorial-crops-frame--titled' : ''}`}>
        {title && <Typography id={headingId} component="h2" variant="h3" className="editorial-crops-heading">{title}</Typography>}
        <div aria-busy={loading}>
          {groups.map(({ id, name, slug, cards }) => (
            <div className="editorial-crops-group" key={id || name}>
              <Link className="editorial-crop-group-label" to={slug ? categoryHref(slug) : '/products'}>{name}</Link>
              <div className="editorial-crop-grid">
                {cards.slice(0, visibleColumns).map((category) => {
                  const sources = cropArtworkSources(category, artworkBySlug);
                  return <Link key={category.id || category.slug} to={categoryHref(category.slug)} className="editorial-crop-card">
                    <CropArtwork key={sources.join('\n')} sources={sources} />
                    <span className="editorial-crop-name">{category.name}<ArrowForwardIcon fontSize="small" /></span>
                  </Link>;
                })}
              </div>
            </div>
          ))}
          {(error || !groups.length) && <p className="editorial-crop-status" role="status">{loading ? 'Loading seed varieties…' : error ? 'Categories are temporarily unavailable.' : 'Seed varieties will appear here once published.'}</p>}
        </div>
        {label && callToAction && <Link className="editorial-crops-cta" to={callToAction}>{label}</Link>}
      </div>
    </section>
  );
}

export function CatalogueCategoryStrip({ activeCategory, title = 'Browse seed categories', limit }) {
  const { categories } = useCategories();
  const current = (items) => {
    for (const category of items) {
      if (category.slug === activeCategory) return category;
      const child = current(category.children || []);
      if (child) return child;
    }
    return null;
  };
  const rows = (activeCategory ? current(categories)?.children || [] : categories).filter(visibleCategory).slice(0, limit);
  if (!rows.length) return null;
  return (
    <section className="editorial-catalogue-categories">
      <Typography component="h2" variant="h6">{title}</Typography>
      <div>{rows.map(({ id, slug, name, image, children }) => (
        <Link key={id || slug} to={categoryHref(slug)}>
          <StorefrontImage src={getMediaUrl(image) || PLACEHOLDER_CATEGORY} alt="" loading="lazy" onError={onImageError(PLACEHOLDER_CATEGORY)} />
          <span>{name}{children?.length > 0 && <small>{children.length} {children.length === 1 ? 'subcategory' : 'subcategories'}</small>}</span>
        </Link>
      ))}</div>
    </section>
  );
}

export default function TemplateCategoryLinks({ title, columns, categoryStyle, image, label, url, color, fallbacks }) {
  const { categories, loading, error } = useCategories();
  if (categoryStyle === 'crop-groups') return <CropGroups {...{ title, columns, image, label, url, color, fallbacks, categories, loading, error }} />;
  if (categoryStyle === 'compact') return <CatalogueCategoryStrip title={title} limit={8} />;
  const visible = categories.filter(({ slug }) => Boolean(slug)).slice(0, 12);
  return (
    <Box component="section" sx={{ maxWidth: 1280, mx: 'auto', px: { xs: 2, md: 4 }, py: 4 }}>
      {title && <Typography component="h2" variant="h4" sx={{ mb: 2 }}>{title}</Typography>}
      {error || (!loading && !visible.length) ? (
        <Typography variant="body2" color="text.secondary" role="status">
          {error ? 'Categories are temporarily unavailable.' : 'No published categories yet.'}
        </Typography>
      ) : (
        <Box aria-busy={loading} sx={{ display: 'grid',
          gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', md: `repeat(${Number(columns) || 4}, minmax(0, 1fr))` },
          minHeight: loading ? 120 : 0, gap: 2 }}>
          {visible.map((category) => (
            <CardActionArea key={category.id || category.slug} component={Link} to={`/category/${encodeURIComponent(category.slug)}`}
              sx={{ borderRadius: 2, overflow: 'hidden', border: 1, borderColor: 'divider' }}>
              <Box component={StorefrontImage} src={getMediaUrl(category.image) || PLACEHOLDER_CATEGORY} alt="" loading="lazy"
                onError={onImageError(PLACEHOLDER_CATEGORY)} sx={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }} />
              <Typography variant="subtitle1" sx={{ p: 1.5 }}>{category.name}</Typography>
            </CardActionArea>
          ))}
        </Box>
      )}
    </Box>
  );
}
