/**
 * Resolves a media path to a full URL.
 * Since both Vite (dev) and Nginx (prod) are configured to proxy '/uploads',
 * we use relative paths. This ensures images load correctly regardless of 
 * whether the app is accessed via localhost, an IP, or a domain.
 */
const resolveMediaPath = (path) => {
  if (!path) return '';
  if (/^https:\/\/plus\.unsplash\.com\/premium_photo-1683121817275-85d1dcf9e4c4(?:[?#]|$)/.test(path)) {
    return '/assets/fresh-arrivals-hero.webp';
  }
  
  // If the path is already an absolute URL (e.g. from a CDN), return it as-is
  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('blob:')
  ) {
    return path;
  }

  if (path.startsWith('uploads/')) {
    return `/${path}`;
  }

  if (path.startsWith('/')) {
    return path;
  }

  const looksLikeUploadPath = !path.includes('/') || /^(thumbnails|medium|large)\//.test(path);
  if (looksLikeUploadPath) {
    return `/uploads/${path}`;
  }
  
  // Ensure path starts with / for relative resolution
  const normalizedPath = `/${path}`;
  
  // In development (Vite), if we are not using the proxy for some reason, 
  // you could prepend a base URL here, but given vite.config.js has a proxy,
  // relative paths are best.
  return normalizedPath;
};

// Move existing immutable upload URLs onto revalidating URLs once. The server
// now returns no-cache so later edits refresh without changing saved references.
export const getMediaUrl = (path, revision) => {
  let resolved = resolveMediaPath(path);
  if (resolved.startsWith('/uploads/') && !/[?&]mediaVersion=/.test(resolved)) {
    resolved += `${resolved.includes('?') ? '&' : '?'}mediaVersion=editable1`;
  }
  if (revision && resolved && !/^(data:|blob:)/.test(resolved)) {
    resolved += `${resolved.includes('?') ? '&' : '?'}v=${encodeURIComponent(revision)}`;
  }
  return resolved;
};

const mediaText = (value) => typeof value === 'string' ? value.trim() : '';
const meaningfulAlt = (value) => {
  const alt = mediaText(value);
  return /\.(?:avif|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(alt) ||
    /^product image$/i.test(alt) ? '' : alt;
};

export const getImageText = (image, fallback = '') => ({
  alt: meaningfulAlt(image?.media?.alt) || meaningfulAlt(image?.alt) || fallback,
  title: mediaText(image?.media?.title) || mediaText(image?.title) || undefined,
});


const canUseQueryOptimization = (url) => (
  url &&
  !url.startsWith('data:') &&
  !url.startsWith('blob:') &&
  !url.includes('/svg') &&
  !url.split('?')[0].toLowerCase().endsWith('.svg')
);

/**
 * Returns an image URL with lightweight transformation hints.
 * CDNs may honor width/quality/format params; local upload handlers can ignore them safely.
 */
export const getOptimizedMediaUrl = (path, options = {}) => {
  const resolved = getMediaUrl(path);
  if (!canUseQueryOptimization(resolved)) return resolved;

  const { width, quality = 82, format = 'auto' } = options;
  const separator = resolved.includes('?') ? '&' : '?';
  const params = [];

  if (width) params.push('w=' + encodeURIComponent(width));
  if (quality) params.push('q=' + encodeURIComponent(quality));
  if (format) params.push('fm=' + encodeURIComponent(format));

  return params.length ? resolved + separator + params.join('&') : resolved;
};

export const imageLoadingProps = ({ priority = false } = {}) => ({
  loading: priority ? 'eager' : 'lazy',
  decoding: priority ? 'sync' : 'async',
  fetchPriority: priority ? 'high' : 'auto',
});

// ─── Default / Placeholder Images ────────────────────────────────────────────
// Single source of truth for all fallback images across the app.
// All paths are relative to /public so they work in every environment.
export const PLACEHOLDER_PRODUCT  = '/product-placeholder.svg';
export const PLACEHOLDER_CATEGORY = '/category-placeholder.svg';
export const PLACEHOLDER_BRAND    = '/product-placeholder.svg';
export const PLACEHOLDER_DEFAULT  = '/product-placeholder.svg';

const imageSource = (image) => typeof image === 'string' ? image : image?.url || image?.media?.url || image?.imageUrl;

// Select the source and its text together so variant photos never inherit the base photo's title.
export const getProductImageProps = (product, variant, fallbackAlt = product?.name) => {
  const available = (product?.images || []).filter(imageSource);
  const images = available.filter((image) => !image.variantId);
  const variantImages = (variant?.images || []).filter(imageSource);
  if (variant?.id && !variantImages.length) {
    variantImages.push(...available.filter((image) => image.variantId === variant.id));
  }
  const image = variantImages.find((entry) => entry.isPrimary)
    || (variant?.media?.url && variant.media)
    || variantImages[0]
    || images.find((entry) => entry.isPrimary)
    || images[0]
    || (!variant && available[0])
    || product?.image;
  return {
    src: getMediaUrl(imageSource(image)) || PLACEHOLDER_PRODUCT,
    ...getImageText(image, fallbackAlt),
  };
};

/**
 * Returns a React onError handler that replaces a broken <img> src with the
 * given placeholder URL. Prevents infinite loops by marking the element.
 *
 * Usage:
 *   <img src={url} onError={onImageError(PLACEHOLDER_PRODUCT)} />
 */
export const onImageError = (placeholder = PLACEHOLDER_DEFAULT) => (e) => {
  const img = e?.currentTarget;
  if (!img) return;

  // Prevent infinite loop if the placeholder itself fails or if this exact src already failed
  if (img.dataset.lastFailedSrc === img.src || (img.src && img.src.endsWith(placeholder))) {
    return;
  }

  img.dataset.lastFailedSrc = img.src;
  img.dataset.fallbackApplied = '1';
  img.removeAttribute?.('title');
  img.src = placeholder;
};
