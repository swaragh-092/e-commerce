import { matchPath } from 'react-router-dom';
import registry from '../../../shared/storefront-design.json';
import { upgradeOrbiStorefrontDefaults } from './orbiStorefrontDefaults';

export { registry };

// The page banner is stored on the page itself. Use an inspector ID outside the valid block ID format.
export const PAGE_BANNER_SELECTION = ':page-banner';

const reservedPageSlugs = new Set([...registry.reservedPageSlugs,
  ...Object.values(registry.routes).map(({ path }) => path.split('/')[1]),
]);
const reservedCmsPageSlugs = new Set([...reservedPageSlugs, ...registry.reservedCmsPageSlugs]);
const pageSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isDesignPageSlug(slug) {
  return typeof slug === 'string' && slug.length <= 64 && pageSlugPattern.test(slug)
    && !reservedPageSlugs.has(slug);
}

export function getCmsPageSlug(pathname) {
  if (!pathname.startsWith('/')) return null;
  const slug = pathname.slice(1).replace(/\/$/, '');
  return slug.length <= 255 && pageSlugPattern.test(slug) && !reservedCmsPageSlugs.has(slug) ? slug : null;
}

export function getCmsPagePath(slug, designPages) {
  const path = `/${encodeURIComponent(slug)}`;
  return getCmsPageSlug(path) && !Object.hasOwn(designPages || {}, slug) ? path : `/p${path}`;
}

export function cleanCmsPageLink(url, designPages) {
  const match = /^\/p\/([a-z0-9-]+)\/?([?#].*)?$/.exec(url || '');
  return match ? getCmsPagePath(match[1], designPages) + (match[2] || '') : url;
}

export function getDesignPage(document, pathname) {
  const slug = pathname.replace(/^\//, '').replace(/\/$/, '');
  return isDesignPageSlug(slug) && Object.hasOwn(document?.pages || {}, slug) ? document.pages[slug] : null;
}

function menuLimit(key, value) {
  const field = registry.fields[key];
  const setting = field.values.includes(value) ? value : field.default;
  return setting === 'all' ? null : Number(setting);
}

export function getDesignedMenu(blocks, categories) {
  const categoryItems = (items, prefix) => (items || []).filter(({ slug, name }) => slug && name).map(({ id, slug, name, children }) => ({
    id: `${prefix}-${id || slug}`, label: name, url: `/products?category=${encodeURIComponent(slug)}`, targetType: 'category',
    children: categoryItems(children, prefix),
  }));
  return (blocks || []).filter(({ enabled, props }) => enabled !== false && props?.label).map(({ id, props, children }) => ({
    id, label: props.label, url: getStorefrontHref(props.url), targetType: props.url ? 'custom' : 'none',
    catalogue: props.menuSource === 'catalogue-categories',
    ...(props.menuSource === 'catalogue-categories' && {
      menuColumns: menuLimit('menuColumns', props.menuColumns),
      menuItemLimit: menuLimit('menuItemLimit', props.menuItemLimit),
    }),
    children: [
      ...getDesignedMenu(children, categories),
      ...(props.menuSource === 'catalogue-categories' ? categoryItems(categories, id) : []),
    ],
  }));
}

export function getStorefrontHref(value, contact = false) {
  if (typeof value !== 'string' || /[\\\s\u0000-\u001f\u007f]/.test(value)) return undefined;
  if (/^\/(?!\/)/.test(value) || /^#[a-z0-9][a-z0-9-]*$/i.test(value)) return value;
  if (contact && /^(mailto:[^@]+@[^@]+|tel:\+?[\d-]+)$/i.test(value)) return value;
  if (!/^https?:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? value : undefined;
  } catch {
    return undefined;
  }
}

const upgradedDesigns = new WeakMap();

export function getStorefrontDesign(settings) {
  const document = settings?.[registry.group]?.[registry.key];
  if (document?.schemaVersion !== registry.version) return null;
  if (!upgradedDesigns.has(document)) upgradedDesigns.set(document, upgradeOrbiStorefrontDefaults(document));
  return upgradedDesigns.get(document);
}

export function getLayoutBlockLabel(block, document) {
  const { type, props = {}, children } = block;
  if (props.title || props.label) return props.title || props.label;
  if (type === 'part') return document?.parts?.[props.part]?.label || registry.blocks.part.label;
  if (type === 'group') {
    if (props.panelStyle === 'footer-columns') return 'Footer columns';
    if (props.panelStyle === 'footer-links') return 'Footer credits';
    if (findBlock(children, 'product-purchase', document)) return 'Product overview';
    if (findBlock(children, 'product-details', document)) return 'Product information';
    const namedChild = children?.find((child) => child.props?.title || child.props?.label);
    if (namedChild) return namedChild.props.title || namedChild.props.label;
  }
  return registry.blocks[type]?.label || 'Block';
}

export function getShellPart(document, region) {
  const id = document?.shell?.[region];
  const part = id && document.parts?.[id];
  return part?.region === region ? part : null;
}

export function getPageTemplate(document, route, recordId) {
  const assignment = recordId && document?.assignments?.find((entry) => (
    entry.route === route && entry.recordId.toLowerCase() === String(recordId).toLowerCase()
  ));
  const selected = assignment && document.templates?.[assignment.template];
  if (selected?.route === route) return selected;
  const fallback = document?.templates?.[document.routes?.[route]];
  return fallback?.route === route ? fallback : null;
}

const routeMatchers = [
  ['home', ['/']],
  ['product', ['/products/:slug', '/product/:slug']],
  ['collection', ['/products']],
  ['category', ['/category/:slug']],
  ['search', ['/search']],
  ['brands', ['/brands', '/brands/:slug']],
  ['tags', ['/tags/:slug']],
  ['sale', ['/sale']],
  ['blog', ['/blogs', '/blogs/:slug', '/resources', '/resources/:slug']],
  ['content', ['/p/:slug']],
  ['gallery', ['/gallery', '/gallery/:slug']],
  ['wishlist', ['/wishlist']],
  ['enquiry', ['/enquiry-list', '/thank-you']],
  ['cart', ['/cart']],
  ['checkout', ['/checkout', '/gift-cards']],
  ['payment', ['/payment/:orderId']],
  ['auth', ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/verify-email-change', '/oauth/callback']],
  ['orders', ['/orders', '/account/orders/:id', '/account/orders/:id/invoice', '/account/orders/link-guest']],
  ['my-enquiries', [registry.routes['my-enquiries'].path]],
  ['account', ['/account', '/profile']],
];

export function getStorefrontRoute(pathname) {
  const matched = routeMatchers.find(([, patterns]) => patterns.some((pattern) => matchPath(pattern, pathname)));
  // Account utilities and other dedicated routes keep their route-owned
  // layout. The router's catch-all explicitly renders the 404 template.
  return matched?.[0] || null;
}

export function findBlock(blocks, type, document, visited = [], includeDisabled = false) {
  for (const block of blocks || []) {
    if (!includeDisabled && block.enabled === false) continue;
    if (block.type === type) return block;
    const part = block.type === 'part' && block.props?.part;
    const found = part && !visited.includes(part)
      ? findBlock(document?.parts?.[part]?.blocks, type, document, [...visited, part], includeDisabled)
      : findBlock(block.children, type, document, visited, includeDisabled);
    if (found) return found;
  }
  return undefined;
}

export function createDesignBlock(type, props = {}, children) {
  return { id: `block-${globalThis.crypto.randomUUID()}`, type, props, ...(children && { children }) };
}

export function createEmptyDesign() {
  return { schemaVersion: registry.version, styles: {}, shell: {}, parts: {}, patterns: {}, templates: {}, routes: {}, assignments: [], pages: {} };
}
