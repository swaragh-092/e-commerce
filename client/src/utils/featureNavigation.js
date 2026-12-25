import { cleanCmsPageLink } from './storefrontDesign';

// Hide local links to disabled storefront features, including legacy HTML URLs.
export const getNavigationFeature = (url, origin = globalThis.location?.origin || 'http://localhost') => {
  if (!url || String(url).startsWith('#')) return null;
  try {
    const parsed = new URL(url, origin);
    if (parsed.origin !== origin) return null;
    const path = parsed.pathname.toLowerCase();
    if (/^\/cart(?:\/|$)/.test(path)) return 'cart';
    if (/^\/(?:checkout|gift-cards)(?:\/|$)/.test(path)) return 'checkout';
    if (/^\/sale(?:\/|$)/.test(path)) return 'pricing';
    if (/^\/(?:enquiry-list|thank-you)(?:\/|$)/.test(path)) return 'enquiry';
    if (/^\/(?:account\/)?orders(?:\/|$)/.test(path)) return 'orders';
    if (/^\/p(?:\/|$)/.test(path)) return 'pages';
    if (/^\/brands(?:\/|$)/.test(path)) return 'brands';
    if (/^\/(?:blogs|resources)(?:\/|$)/.test(path) || /\/blog(?:-details)?\.html$/.test(path)) return 'blogs';
    if (/^\/gallery(?:\/|$)/.test(path) || /\/gallery(?:-detail)?\.html$/.test(path)) return 'gallery';
  } catch { /* Keep unrelated custom links; URL validation is handled by the menu editor. */ }
  return null;
};

export const filterFeatureLinks = (items = [], features = {}, designPages) => items
  .filter((item) => {
    const slug = item.url?.match(/^\/([a-z0-9-]+)\/?(?:[?#].*)?$/)?.[1];
    const feature = item.targetType === 'page' || (slug && Object.hasOwn(designPages || {}, slug))
      ? 'pages' : getNavigationFeature(item.url);
    return !feature || features[feature] === true;
  })
  .map((item) => {
    const url = cleanCmsPageLink(item.url, designPages);
    return Array.isArray(item.children)
      ? { ...item, url, children: filterFeatureLinks(item.children, features, designPages) }
      : url === item.url ? item : { ...item, url };
  })
  .filter((item) => !(item.targetType === 'none' && item.children?.length === 0 && !item.childrenPagination?.hasMore));
