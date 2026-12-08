import React, { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { useSettings } from '../../hooks/useSettings';
import { useLocation } from 'react-router-dom';
import { formatSeoTitle, getSeoSiteName, resolveCanonicalUrl } from '../../utils/seo/formatSeoTitle';
import { getMediaUrl } from '../../utils/media';
import { useStorefrontSeo } from './SeoContext';

const PageSEO = ({ title, description, keywords, image, url, type = 'website', structuredData, articlePublishedTime, enhancedProductSchema }) => {
  const { settings } = useSettings();
  const location = useLocation();
  const { metadata, seoEnabled, preview, utility, setEnhanced } = useStorefrontSeo() || {};
  const siteName = getSeoSiteName(settings);
  const fullTitle = formatSeoTitle(title || siteName, settings);
  const enrichment = metadata?.productData?.price != null && !metadata.noIndex && !metadata.schemaOverride && enhancedProductSchema
    ? JSON.stringify(enhancedProductSchema) : '';
  useEffect(() => {
    if (!enrichment) return undefined;
    const entry = { metadata, schema: JSON.parse(enrichment) };
    setEnhanced(entry);
    return () => setEnhanced((current) => current === entry ? null : current);
  }, [enrichment, metadata, setEnhanced]);

  if (metadata) return null;
  if (seoEnabled === false || preview || utility) {
    return <Helmet>
      <title>{fullTitle}</title>
      {type === 'noindex' && <meta name="robots" content="noindex, nofollow" />}
    </Helmet>;
  }
  const canonicalUrl = type === 'noindex' ? null : resolveCanonicalUrl({ url, pathname: location.pathname, settings });
  const imageUrl = (() => {
    if (!image) return '';
    const base = resolveCanonicalUrl({ pathname: '/', settings });
    try {
      const url = new URL(getMediaUrl(image), base);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
    } catch (_) { return ''; }
  })();
  const schemas = type === 'noindex' ? [] : [...(Array.isArray(structuredData) ? structuredData : [structuredData])].filter(Boolean);
  if (type === 'article' && title && canonicalUrl) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: title,
      ...(description ? { description } : {}),
      ...(imageUrl ? { image: [imageUrl] } : {}),
      ...(articlePublishedTime ? { datePublished: articlePublishedTime } : {}),
      mainEntityOfPage: canonicalUrl,
    });
  } else if (type === 'collection' && title && canonicalUrl && !schemas.some((schema) => schema['@type'] === 'CollectionPage')) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      ...(description ? { description } : {}),
      url: canonicalUrl,
    });
  } else if (type === 'page' && title && canonicalUrl) {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: title,
      ...(description ? { description } : {}),
      url: canonicalUrl,
    });
  } else if (type === 'gallery' && title && canonicalUrl) {
    schemas.push({
      '@context': 'https://schema.org', '@type': 'ImageGallery',
      name: title, url: canonicalUrl, ...(description && { description }), ...(imageUrl && { image: imageUrl }),
    });
  }
  const openGraphType = ['article', 'product'].includes(type) ? type : 'website';

  return (
    <Helmet>
      <title>{fullTitle}</title>
      {description && <meta name="description" content={description} />}
      
      {/* Open Graph */}
      <meta property="og:title" content={fullTitle} />
      <meta property="og:type" content={openGraphType} />
      <meta property="og:site_name" content={siteName} />
      {description && <meta property="og:description" content={description} />}
      {imageUrl && <meta property="og:image" content={imageUrl} />}
      {canonicalUrl && <meta property="og:url" content={canonicalUrl} />}
      {type === 'article' && articlePublishedTime && <meta property="article:published_time" content={articlePublishedTime} />}
      
      {/* Twitter */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={fullTitle} />
      {description && <meta name="twitter:description" content={description} />}
      {imageUrl && <meta name="twitter:image" content={imageUrl} />}
      
      {keywords && <meta name="keywords" content={keywords} />}
      {/* Canonical URL */}
      {canonicalUrl ? <link rel="canonical" href={canonicalUrl} /> : null}

      {schemas.map((schema, index) => (
        <script key={schema['@id'] || `${schema['@type'] || 'schema'}-${index}`} type="application/ld+json">
          {JSON.stringify(schema).replace(/</g, '\\u003c')}
        </script>
      ))}
      
      {type === 'noindex' && <meta name="robots" content="noindex,nofollow" />}
    </Helmet>
  );
};

export default PageSEO;
