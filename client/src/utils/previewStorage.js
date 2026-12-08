const baseKey = 'storePreviewTheme';

export const getPreviewStorageKey = (session) => session ? `${baseKey}:${session}` : baseKey;

// Capture the initial designer session so it stays read-only when navigating
// to a storefront URL that omits the preview query.
const previewParams = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search);
export const isReadOnlyStorefrontPreview = previewParams?.get('previewMode') === '1'
  && (window.parent !== window || previewParams.has('previewSession'));

export const storefrontPreviewLink = (pathname) => {
  if (!isReadOnlyStorefrontPreview) return pathname;
  const search = new URLSearchParams({ previewMode: '1' });
  for (const key of ['designerPreview', 'previewSession']) {
    if (previewParams.has(key)) search.set(key, previewParams.get(key));
  }
  return `${pathname}?${search}`;
};
