import { useContext, useEffect, useState } from 'react';
import { getProducts } from '../services/productService';
import { getCategoryTree } from '../services/categoryService';
import PageService from '../services/pageService';
import { getPublicTags } from '../services/tagService';
import { SettingsContext } from '../context/ThemeContext';
import { getCmsPagePath, getStorefrontDesign } from '../utils/storefrontDesign';

const findCategorySlug = (categories) => {
  for (const category of categories) {
    if (category.slug) return category.slug;
    const childSlug = findCategorySlug(category.children || []);
    if (childSlug) return childSlug;
  }
  return null;
};

export const useDesignerPreviewPath = (activePage, fallbackPath, retryKey = 0) => {
  const [result, setResult] = useState({ page: null, path: null, loading: true, error: null });
  const needsRecord = ['product', 'category', 'content', 'tags'].includes(activePage);
  const settings = useContext(SettingsContext)?.settings;
  const designPages = activePage === 'content' ? getStorefrontDesign(settings)?.pages : undefined;

  useEffect(() => {
    if (!needsRecord) return undefined;
    let cancelled = false;
    setResult({ page: activePage, path: null, loading: true, error: null });
    const loadRecord = {
      product: () => getProducts({ limit: 30, status: 'published' }),
      category: () => getCategoryTree(),
      content: () => PageService.getPublicPages(),
      tags: async () => ({ data: await getPublicTags() }),
    };
    const base = { product: 'products', category: 'category', tags: 'tags' };
    const label = { product: 'published product', category: 'category', content: 'published content page', tags: 'published tag' };
    const request = loadRecord[activePage]();
    request.then((response) => {
      if (cancelled) return;
      const rows = response?.data?.categories ?? response?.data;
      const records = Array.isArray(rows) ? rows : [];
      const products = activePage === 'product' ? records.filter(product => product.slug && product.isEnabled !== false) : undefined;
      const slug = activePage === 'category' ? findCategorySlug(records) : (products || records)[0]?.slug;
      const error = slug ? null : activePage === 'product'
        ? 'Add a published product to preview a product page.'
        : activePage === 'category' ? 'Add a category to preview a category page.' : `Add a ${label[activePage]} to preview this template.`;
      setResult({
        page: activePage,
        path: !slug ? null : activePage === 'content'
          ? getCmsPagePath(slug, designPages) : `/${base[activePage]}/${encodeURIComponent(slug)}`,
        records: products,
        loading: false,
        error,
      });
    }).catch(() => {
      if (!cancelled) setResult({
        page: activePage, path: null, loading: false,
        error: `Could not load a ${activePage} for preview. Switch pages and try again.`,
      });
    });
    return () => { cancelled = true; };
  }, [activePage, needsRecord, retryKey, designPages]);

  if (!needsRecord) return { path: fallbackPath, loading: false, error: null };
  if (result.page !== activePage) return { path: null, loading: true, error: null };
  return { path: result.path, loading: result.loading, error: result.error, ...(result.records && { records: result.records }) };
};

export default useDesignerPreviewPath;
