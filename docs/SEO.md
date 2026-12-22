# E-Commerce SEO Control System — A to Z Documentation (v2.1)

This document outlines the architecture, implementation, and management of the comprehensive SEO control system, with advanced controls for white-label environments.

The shared storefront layout resolves metadata independently of the active React
theme, Designer template, or per-record layout. The metadata API and crawler
response use the same route and canonical rules. The Orbi HTML storefront uses
the same entity metadata through its own Express entry point.

Apply `20261204100000-add-page-meta-keywords.js` before deploying the updated
server. The migration adds an optional Keywords field to CMS Pages. Product,
category, and brand keywords also participate in the existing storefront search.
Blog keywords participate in article search.

The Media Library stores image titles separately from alt text and captions.
Apply `20261204110000-add-media-title.js` before deploying this change.
Storefront images use the Media Library's alt text and title for the displayed
file, including variant photos in the cart and wishlist. For saved URLs in CMS
content, product descriptions, tabs and Designer blocks, the server looks up
the current library text on read. Existing markup and block fields remain
available as fallbacks when a library field is blank.

---

## 1. Overview
The SEO Control System provides granular control over meta tags, Open Graph (OG) data, and search engine directives across the entire storefront. It follows a hierarchical resolution strategy:
1.  **URL Overrides**: Specific metadata for arbitrary paths (e.g., `/`, `/about`).
2.  **Entity Metadata**: SEO fields defined specifically for Products and Categories.
3.  **Global Defaults**: Site-wide settings (Site Name, Default Title Suffix, etc.).

> [!IMPORTANT]
> **Master Control**: All SEO features can be completely toggled on/off via the **Settings > SEO > Enable Storefront SEO Features** toggle. This is ideal for white-label instances where SEO may be managed externally or not required.

---

## 2. Rendering Strategy (CRITICAL)

Because normal client-side React apps send an empty `<div id="root"></div>` to the browser, social media bots (WhatsApp, Facebook, Twitter/X, LinkedIn, Telegram) and search engine crawlers cannot see product titles, images, or prices without running JavaScript.

To solve this completely, the platform implements a **Dual Pre-rendering Architecture**:

### A. Dynamic Real-Time Crawler Pre-rendering (Zero Build Delay)
*   **Mechanism**: A dedicated crawler interception middleware (`crawlerPrerender.middleware.js`) and Nginx detection rule intercept requests coming from known social bots and search engines (`facebookexternalhit`, `whatsapp`, `twitterbot`, `linkedinbot`, `telegrambot`, `googlebot`, `bingbot`, etc.).
*   **Live Database Query**: Instead of serving empty static HTML, `SeoService.renderHtmlForPath(path)` resolves the live product, category, or override metadata in < 20ms:
    *   **Automatic Image Fallback**: If `og_image` is blank, it automatically selects the product's primary gallery image (`ProductImage.isPrimary`).
    *   **Automatic Description Fallback**: If `meta_description` is blank, it falls back to a sanitized, plain-text excerpt of `shortDescription` or `description`.
    *   **Rich Meta Tags**: Injects full Open Graph (`og:title`, `og:image`, `og:description`, `og:url`), Twitter cards (`summary_large_image`), e-commerce tags (`product:price:amount`, `product:price:currency`, `product:availability`), and Schema.org JSON-LD (`Product` or `WebSite`).
    *   **Crawler Semantic Preview**: Injects a `<noscript>` preview inside `#root` with `<h1>`, `<p>`, and `<img>` so non-JS bots read full text, while real browsers mount React cleanly without hydration errors.
*   **Direct API Endpoint**: Available at `GET /api/seo/prerender?path=/products/:slug` for testing or reverse-proxy routing.

### B. Build-Time Static Snapshot Generation
*   **Script**: `scripts/prerender.js`
*   **Usage**: Run `node scripts/prerender.js` after `npm run build` in CI/CD or deployment pipelines.
*   **Process**: Queries all published products and categories from PostgreSQL, generates static `index.html` snapshots inside `client/dist/products/:slug/` and `client/dist/category/:slug/`.

### C. Nginx Reverse Proxy Configuration
In `client/nginx.conf` and `scripts/aws-deploy.sh`, Nginx checks the `User-Agent`:
```nginx
set $is_crawler 0;
if ($http_user_agent ~* "facebookexternalhit|facebookcatalog|meta-externalagent|meta-externalfetcher|facebot|whatsapp|twitterbot|linkedinbot|telegrambot|slackbot|discordbot|pinterest|googlebot|bingbot|applebot|yandex|duckduckbot") {
    set $is_crawler 1;
}
if ($args ~ "_escaped_fragment_") {
    set $is_crawler 1;
}
if ($uri ~* "\.(js|css|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot|webp|json|map|xml|txt)$") {
    set $is_crawler 0;
}

if ($request_uri ~ "^/admin(?:[/?]|$)") {
    set $is_crawler 0;
}

location / {
    error_page 418 = @storefront_seo;
    if ($is_crawler = 1) {
        return 418;
    }
    try_files $uri $uri/ /index.html;
}

location @storefront_seo {
    rewrite ^ /api/seo/prerender? break;
    proxy_pass http://server:5000;
    proxy_set_header Host $host;
    proxy_set_header X-Storefront-Request-URI $request_uri;
}
```
Set `proxy_set_header X-Storefront-Request-URI "";` in the public `/api/` location so only the crawler proxy supplies the original URI. Update the active server configuration when deploying to a host that manages Nginx separately from the application release.

*   **Human visitors**: Served static assets and SPA `index.html` from disk at maximum speed.
*   **Social & Search bots**: Seamlessly served live, pre-rendered HTML with full meta tags and images.

On existing EC2 installs, apply the routing to the active storefront HTTPS server block and use the local API upstream. The frontend artifact deployment does not replace the host's Nginx config. After testing and reloading Nginx, confirm that a request with a WhatsApp or Facebook crawler user agent returns an absolute `og:image` on a normal product URL.

---

## 3. Database Schema

### Entity Updates
The `products` and `categories` tables have been extended with the following fields:
*   `meta_title` (VARCHAR 255): The `<title>` tag for the page.
*   `meta_description` (TEXT): The `<meta name="description">` tag.
*   `meta_keywords` (VARCHAR 500): Used for **internal search tagging** only (Google ignores this for ranking).
*   `og_image` (VARCHAR 500): The image used when sharing on social media.

### SEO Overrides Table
A new table `seo_overrides` handles SEO for non-entity routes:
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | UUID | Primary Key |
| `path` | VARCHAR | The URL path (e.g., `/`, `/search`) |
| `meta_title` | VARCHAR | Override Title |
| `meta_description` | TEXT | Override Description |
| `og_image` | VARCHAR | Override OG Image |
| `canonical_url` | VARCHAR | **Manual Override** only (pagination/filters) |
| `no_index` | BOOLEAN | Directive for `robots` meta tag |

### Global Settings
Managed in the `settings` table under the `seo` group:
*   `seo.titleSuffix`: Appended to all titles (e.g., ` | My Store`).
*   `seo.defaultTitle`: Fallback home title.
*   `seo.defaultDescription`: Fallback meta description.
*   `seo.defaultOgImage`: Fallback social sharing image.
*   `seo.canonicalBaseUrl`: The base URL (e.g. `https://mystore.com`) used to generate automatic canonical tags.
*   `seo.googleAnalyticsId`: G-ID for analytics injection.

---

## 4. Backend Logic (Metadata Engine)

The `SeoService.getMetadataByPath(urlPath)` method implements the resolution logic:

1.  **Check Overrides**: Query `SeoOverride` where `path = urlPath`.
2.  **Check Entity**:
    *   If path matches `/product/:slug`, fetch SEO fields from `Product`.
    *   `/category/:slug` and `/products?category=:slug` use the same category metadata. The default canonical is `/category/:slug`. The canonical path's SEO override takes precedence over an override saved on the filtered catalogue URL.
3.  **Merge Defaults**: Any missing fields are filled using global defaults from `Settings`.
4.  **Automatic Canonical**: The system automatically generates a canonical URL as `BASE_URL + urlPath` unless a manual override is provided.
5.  **Dynamic OG Tags**: For products, the engine automatically includes:
    *   `og:type`: "product"
    *   `product:price:amount`: The current price.
    *   `product:availability`: "in stock" or "out of stock".

---

## 5. API Endpoints

### Get Metadata for Path
*   **URL**: `GET /api/seo/metadata?path={urlPath}`
*   **Response Data**:
    ```json
    {
      "success": true,
      "data": {
        "title": "Product Name | My Store",
        "description": "Best product in the market...",
        "keywords": "electronics, gadget, premium",
        "ogImage": "https://cdn.example.com/product.jpg",
        "canonicalUrl": "https://mystore.com/product/slug",
        "noIndex": false,
        "type": "product",
        "productData": {
          "price": "99.00",
          "currency": "USD",
          "availability": "in stock"
        }
      }
    }
    ```

---

## 6. Storefront Integration

The frontend uses `react-helmet-async` for dynamic head injection and respects the master feature toggle.

**Implementation Pattern (`SEO.jsx`):**
```jsx
const SEO = () => {
    const { settings } = useContext(SettingsContext);
    const location = useLocation();
    const [metadata, setMetadata] = useState(null);

    useEffect(() => {
        // RESPECT MASTER TOGGLE
        if (settings?.features?.seo === false) return;
        
        const fetchMetadata = async () => {
            const data = await seoService.getMetadata(location.pathname);
            if (data) setMetadata(data);
        };

        fetchMetadata();
    }, [location.pathname, settings?.features?.seo]);

    if (!metadata) return null;

    return (
        <Helmet>
            <title>{metadata.title}</title>
            <meta name="description" content={metadata.description} />
            {metadata.keywords && <meta name="keywords" content={metadata.keywords} />}
            {metadata.canonicalUrl && <link rel="canonical" href={metadata.canonicalUrl} />}

            {/* Open Graph Tags */}
            <meta property="og:title" content={metadata.title} />
            <meta property="og:description" content={metadata.description} />
            <meta property="og:type" content={metadata.type || 'website'} />
            {metadata.ogImage && <meta property="og:image" content={metadata.ogImage} />}

            {/* Rich Product Data */}
            {metadata.type === 'product' && metadata.productData && (
                <>
                    <meta property="product:price:amount" content={metadata.productData.price} />
                    <meta property="product:price:currency" content={metadata.productData.currency} />
                    <meta property="product:availability" content={metadata.productData.availability} />
                </>
            )}

            {/* Robots */}
            {metadata.noIndex && <meta name="robots" content="noindex" />}
        </Helmet>
    );
};
```

---

## 7. White-Label & Admin Controls
*   **Global Settings**: Promote SEO to a first-class tab in the Admin Settings for easy access.
*   **Conditional UI**: SEO configuration sections in Product and Category editors are automatically hidden if `features.seo` is disabled.
*   **Live Previews**: Admins can see a real-time Google search preview as they type, ensuring titles and descriptions are optimized before saving.

---

## 8. SEO Best Practices in the Codebase
*   **Slug Integrity**: All products and categories use unique, URL-safe slugs.
*   **Internal Keywords**: Use the `meta_keywords` field for site-search optimization only.
*   **Canonical Safety**: Always point to the clean URL, avoiding tracking parameters or filter strings in the canonical tag. Point the `seo.canonicalBaseUrl` to the primary domain.


## Tag landing pages

Tags have a dedicated storefront route, `/tags/:slug`, linked from product tag
chips. The tag name supplies the heading/title, and the optional plain-text
introduction supplies the visible description and a shortened metadata summary.
Sorting, paging and additional catalog filters retain the route's tag. Existing
`/products?tags=` links continue to function.

- Canonicals use the clean tag path and the configured canonical origin (with a
  browser/client origin fallback).
- The client and crawler metadata identify the page as a `CollectionPage`;
  client output also includes breadcrumb structured data.
- SEO path overrides are supported after public tag visibility has been checked.
- Only tags attached to published, enabled, non-deleted products enter the sitemap
  or resolve through the public tag metadata endpoint.
- Missing/hidden tag pages show a not-found state with noindex metadata; crawler
  requests receive HTTP 404 and `X-Robots-Tag: noindex`.
- Structured-data serialization escapes `<` so descriptions cannot terminate the
  JSON-LD script element.

Apply `20261028100000-add-tag-description.js` before deploying the updated backend.
The migration defaults existing tag descriptions to an empty string and preserves
all tag names, slugs and product associations.
