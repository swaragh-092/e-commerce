import { useEffect, useState } from 'react';
import { useCategories } from '../../../../context/CategoryContext';
import { getEligibleBrands } from '../../../../services/brandService';
import { getProducts } from '../../../../services/productService';
import { formatAttributeValue } from '../../../../utils/attributePresentation';
import { getImageText, getMediaUrl, PLACEHOLDER_PRODUCT } from '../../../../utils/media';
import { getVariantOptionLabel } from '../../../../utils/variantOptions';
import { getVariantUnitPrice } from '../../../../utils/variantPricing';

export function categoryDirectoryHref(parentSlug) {
  return '/products?view=families' + (parentSlug ? '&parent=' + encodeURIComponent(parentSlug) : '');
}

export function collectionCategory(collection, settings = {}) {
  if (collection === 'decants' || collection === 'bestsellers') return settings.decantsCategory?.trim() || 'decants';
  if (collection === 'bottles') return settings.bottlesCategory?.trim() || 'bottles';
  return collection;
}

export function useCatalogueCategories() {
  const { categories, loading, error } = useCategories();
  const flatten = items => items.flatMap(item => [item, ...flatten(item.children || [])]);
  return { categories, allCategories: flatten(categories), loading, error };
}

export function useCatalogue({
  search = '', page = 1, sort, category, brand, minPrice, maxPrice, limit = 24, enabled = true,
} = {}) {
  const key = JSON.stringify([search, page, sort, category, brand, minPrice, maxPrice, limit]);
  const [state, setState] = useState(null);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    const timeout = setTimeout(async () => {
      try {
        const response = await getProducts({
          limit, status: 'published', page, include: 'variants',
          category, brand, minPrice, maxPrice,
          search: search.trim() || undefined,
          sort,
        });
        if (current) setState({
          key, products: response.data || [], loading: false, error: '',
          total: response.meta?.total ?? response.data?.length ?? 0,
          totalPages: response.meta?.totalPages || 1,
        });
      } catch {
        if (current) setState({
          key, products: [], loading: false, error: 'The catalogue could not be loaded.', total: 0, totalPages: 1,
        });
      }
    }, search ? 180 : 0);
    return () => { current = false; clearTimeout(timeout); };
  }, [search, page, sort, category, brand, minPrice, maxPrice, limit, enabled, key]);
  return enabled && state?.key === key ? state : { products: [], loading: enabled, error: '', total: 0, totalPages: 1 };
}

export function useFragranceBrands(enabled) {
  const [state, setState] = useState({ brands: [], loading: true, error: '' });
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    getEligibleBrands().then(brands => {
      if (current) setState({ brands, loading: false, error: '' });
    }).catch(() => {
      if (current) setState({ brands: [], loading: false, error: 'Fragrance brands could not be loaded.' });
    });
    return () => { current = false; };
  }, [enabled]);
  return state;
}

export function productInfo(product) {
  const primary = product.images?.find(image => image.isPrimary) || product.images?.[0];
  const image = primary && getMediaUrl(primary.url || primary.media?.url || primary.imageUrl || (typeof primary === 'string' ? primary : ''));
  return {
    brand: product.brand?.name || product.Brand?.name || '',
    description: product.shortDescription || '',
    image: image || PLACEHOLDER_PRODUCT,
    imageText: getImageText(primary, product.name),
    href: '/products/' + encodeURIComponent(product.slug || product.id),
    options: (product.variants || []).filter(variant => variant.isActive !== false).map(variant => {
      const option = variant.options?.length === 1 ? variant.options[0] : null;
      const label = option && formatAttributeValue(option.value, option.attribute || {});
      return { ...variant, label: label || getVariantOptionLabel(variant) || variant.name || variant.sku };
    }),
    price: variant => getVariantUnitPrice(product, variant),
  };
}
