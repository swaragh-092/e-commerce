import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useLocation } from 'react-router-dom';
import { seoService } from '../../services/seoService';
import { useFeature, useSettings } from '../../hooks/useSettings';
import { buildOrganizationJsonLd } from '../../utils/seo/buildOrganizationJsonLd';
import { formatSeoTitle } from '../../utils/seo/formatSeoTitle';
import { isReadOnlyStorefrontPreview } from '../../utils/previewStorage';
import utilityPageTitles from '../../../../shared/storefront-noindex.json';
import { SeoContext } from './SeoContext';

function ResolvedHead({ metadata, settings, pageSchema }) {
  const title = metadata.formattedTitle || formatSeoTitle(metadata.title, settings);
  const canonical = metadata.noIndex ? '' : metadata.canonicalUrl;
  const { description, keywords, ogImage: image, siteName, twitterHandle, productData } = metadata;
  const imageAlt = metadata.ogImageAlt || metadata.title;
  const published = metadata.type === 'article' && metadata.publishedAt ? new Date(metadata.publishedAt) : null;
  const articleDate = published && Number.isFinite(published.getTime()) ? published.toISOString() : '';
  const hasPrice = !metadata.noIndex && productData?.price != null;
  const graph = metadata.noIndex ? null : metadata.schemaGraph;
  const organization = graph && buildOrganizationJsonLd({ settings, canonicalBaseUrl: graph['@graph'][0]?.url });
  const schema = graph && {
    ...graph,
    '@graph': graph['@graph'].map((node) => {
      if (node['@type'] === 'OnlineStore') return { ...organization, ...node };
      if (pageSchema && !metadata.schemaOverride && ['Product', 'ProductGroup'].includes(node['@type'])) return pageSchema;
      return node;
    }),
  };

  return (
    <Helmet>
      <title>{title}</title>
      {description && <meta name="description" content={description} />}
      {keywords && <meta name="keywords" content={keywords} />}
      {canonical && <link rel="canonical" href={canonical} />}
      <meta name="robots" content={metadata.noIndex ? 'noindex, nofollow' : 'index, follow'} />
      <meta property="og:title" content={title} />
      <meta property="og:type" content={metadata.type || 'website'} />
      {siteName && <meta property="og:site_name" content={siteName} />}
      {description && <meta property="og:description" content={description} />}
      {canonical && <meta property="og:url" content={canonical} />}
      {image && <meta property="og:image" content={image} />}
      {image && imageAlt && <meta property="og:image:alt" content={imageAlt} />}
      {articleDate && <meta property="article:published_time" content={articleDate} />}
      <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'} />
      <meta name="twitter:title" content={title} />
      {description && <meta name="twitter:description" content={description} />}
      {image && <meta name="twitter:image" content={image} />}
      {image && imageAlt && <meta name="twitter:image:alt" content={imageAlt} />}
      {twitterHandle && <meta name="twitter:site" content={twitterHandle} />}
      {hasPrice && <meta property="product:price:amount" content={productData.price} />}
      {hasPrice && productData.currency && <meta property="product:price:currency" content={productData.currency} />}
      {hasPrice && productData.availability && <meta property="product:availability" content={productData.availability} />}
      {schema && <script type="application/ld+json">{JSON.stringify(schema).replace(/</g, '\\u003c')}</script>}
    </Helmet>
  );
}

export default function SEO({ children }) {
  const { settings } = useSettings();
  const seoEnabled = useFeature('seo');
  const { pathname, search } = useLocation();
  const params = new URLSearchParams(search);
  const preview = isReadOnlyStorefrontPreview || params.get('previewMode') === '1';
  const category = /^\/products\/?$/.test(pathname) && params.get('category');
  const seoPath = category ? `/products?category=${encodeURIComponent(category)}` : pathname;
  const section = pathname.toLowerCase().split('/')[1];
  const utilityTitle = Object.hasOwn(utilityPageTitles, section) ? utilityPageTitles[section] : '';
  const utility = Boolean(utilityTitle);
  const [resolved, setResolved] = useState(null);
  const [enhanced, setEnhanced] = useState(null);

  useEffect(() => {
    if (!seoEnabled || preview || utility) return undefined;
    const controller = new AbortController();
    seoService.getMetadata(seoPath, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setResolved({ seoPath, settings, data });
    });
    return () => controller.abort();
  }, [seoPath, settings, seoEnabled, preview, utility]);

  const metadata = seoEnabled && !preview && !utility && resolved?.seoPath === seoPath && resolved.settings === settings
    ? resolved.data : null;
  const pageSchema = enhanced?.metadata === metadata ? enhanced?.schema : null;
  return (
    <SeoContext.Provider value={{ metadata, seoEnabled, preview, utility, setEnhanced }}>
      {utility && <Helmet><title>{formatSeoTitle(utilityTitle, settings)}</title></Helmet>}
      {children}
      {(preview || utility) && <Helmet><meta name="robots" content="noindex, nofollow" /></Helmet>}
      {metadata && <ResolvedHead metadata={metadata} settings={settings} pageSchema={pageSchema} />}
    </SeoContext.Provider>
  );
}
