import { useParams, useSearchParams } from 'react-router-dom';
import { Box } from '@mui/material';
import { useFeatureVisible, useSettings } from '../../../hooks/useSettings';
import { getPageProductRows, getPageSectionTypes, findAssignedPageTemplate, PAGE_SETTINGS_GROUPS } from '../../../utils/designerSections';
import { fetchStaffPicks, getProductRowQuery } from '../../../utils/productRowSources';
import React, { useContext, useEffect, useState } from 'react';
import { getProducts } from '../../../services/productService';
import SectionRenderer from './SectionRenderer';
import { SettingsContext } from '../../../context/ThemeContext';
import productRow from '../../../../../shared/product-row.json';

const DiscoveryRow = ({ row, category, designerPreview, excludeProductSlug }) => {
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const count = row.source === 'staffPicks' ? row.productIds?.length || 0 : Math.min(
    productRow.limits.editorMaxCount,
    Math.max(productRow.limits.minCount, Number.parseInt(row.count, 10) || productRow.defaults.count),
  );
  const source = row.source || productRow.defaults.source;
  useEffect(() => {
    let active = true;
    setLoading(true);
    setFailed(false);
    const size = count + (excludeProductSlug ? 1 : 0);
    const limit = source === 'bestSellers' ? Math.max(4, size) : source === 'mostViewed' ? Math.max(5, size) : size;
    const request = source === 'staffPicks' ? fetchStaffPicks(row, getProducts) : getProducts(
      getProductRowQuery(row, { source: Object.hasOwn(productRow.sources, source) ? source : productRow.defaults.source, limit, category }),
    );
    request
      .then(result => { if (active) setProducts((result?.data || []).filter(product => !excludeProductSlug || product.slug !== excludeProductSlug).slice(0, count)); })
      .catch(() => { if (active) { setProducts([]); setFailed(true); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [count, source, category, row, excludeProductSlug]);

  if (!loading && !products.length) {
    return designerPreview ? <SectionRenderer section={row} mode="preview" data={{ showProductEmptyState: true, productLoadFailed: failed }} /> : null;
  }
  const defaultLink = productRow.sources[source]?.link;
  const scopedLink = defaultLink && category
    ? `${defaultLink}&category=${encodeURIComponent(category)}`
    : defaultLink;
  const viewAllLink = row.viewAllLink || scopedLink;
  const section = { ...row, title: row.title || 'Recommended products', viewAllLink,
    variant: row.variant || row.layout || productRow.defaults.layout };
  return <SectionRenderer section={section} data={{ products, loading, count }} />;
};

export default function PageProductRows({ rows = [], category, designerPreview = false, excludeProductSlug }) {
  if (!Array.isArray(rows) || !rows.length) return null;
  return <>{rows.filter(row => row?.type === 'product-row' && row.enabled !== false).map(row => <DiscoveryRow key={row.id} row={row}
    category={row.productScope === 'store' ? undefined : category} designerPreview={designerPreview} excludeProductSlug={excludeProductSlug} />)}</>;
}

export function RoutedProductRows({ page, children }) {
  const settingsContext = useContext(SettingsContext);
  const { settings } = useSettings();
  const pricingEnabled = useFeatureVisible('pricing', 'storefront');
  const { categorySlug, slug } = useParams();
  const [searchParams] = useSearchParams();
  const designerPreview = searchParams.get('previewMode') === '1';
  const alternate = findAssignedPageTemplate(settings, page, page === 'category' ? categorySlug : slug);
  const pageSettings = alternate ? { ...settings, [PAGE_SETTINGS_GROUPS[page]]: alternate.settings } : settings;
  const allowedTypes = getPageSectionTypes(page);
  const configuredRows = getPageProductRows(pageSettings, page);
  const showInsertion = designerPreview && page !== 'checkout' && configuredRows.length < 6;
  const rows = configuredRows.filter((row) => allowedTypes.includes(row?.type) && row.enabled !== false && (row.source !== 'sale' || pricingEnabled || designerPreview));
  const category = page === 'category' ? categorySlug : undefined;
  const above = rows.filter(({ pagePosition }) => pagePosition === 'above');
  const below = rows.filter(({ pagePosition }) => pagePosition !== 'above');
  const insertion = (position, anchor) => showInsertion && (
    <button type="button" hidden data-store-add-section={position} data-store-anchor={anchor}>Add section here</button>
  );
  const renderSections = (sections, position) => sections.map((section) => (
    <React.Fragment key={section.id}>
      {insertion(position, section.id)}
      {section.type === 'product-row' ? (
        <Box data-store-section={section.id} sx={{ display: {
          xs: section.hideOnMobile ? 'none' : 'block',
          md: section.hideOnDesktop ? 'none' : 'block',
        } }}>
          {section.source === 'sale' && !pricingEnabled
            ? <SectionRenderer section={section} mode="preview" data={{ showProductEmptyState: true, pricingEnabled: false }} />
            : <PageProductRows rows={[section]} category={category} designerPreview={designerPreview} excludeProductSlug={page === 'product' ? slug : undefined} />}
        </Box>
      ) : <Box data-store-section={section.id}><SectionRenderer section={section} mode={designerPreview && ['gallery', 'testimonials'].includes(section.type) ? 'preview' : 'live'} /></Box>}
    </React.Fragment>
  ));

  const layout = <>
    {renderSections(above, 'above')}{insertion('above')}
    {designerPreview && (page === 'cart' || page === 'checkout')
      ? <Box data-store-component={page === 'cart' ? 'cartItem' : 'checkoutBlock'}>{children}</Box>
      : children}
    {renderSections(below, 'below')}{insertion('below')}
  </>;
  return alternate
    ? <SettingsContext.Provider value={{ ...settingsContext, settings: pageSettings }}>
        {layout}
      </SettingsContext.Provider>
    : layout;
}
