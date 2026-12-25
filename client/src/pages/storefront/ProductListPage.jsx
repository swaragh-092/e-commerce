import StorefrontImage from '../../components/storefront/StorefrontImage';
import { getReactTheme } from '../../storefront/themes/registry';
import { findBlock, getPageTemplate, getStorefrontDesign, getStorefrontHref } from '../../utils/storefrontDesign';
import React, { useState, useEffect } from 'react';
import { Chip, Box, Breadcrumbs, Container, Grid, Link as MuiLink, Typography, Pagination, Drawer, IconButton, useTheme, useMediaQuery, FormControl, Select, MenuItem, alpha } from '@mui/material';
import { Close as CloseIcon, FilterList as FilterIcon, Sort as SortIcon } from '@mui/icons-material';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { getImageText, getMediaUrl, onImageError } from '../../utils/media';
import ProductGrid from '../../components/product/ProductGrid';
import ProductFilters from '../../components/product/ProductFilters';
import ProductFilterSidebar from '../../components/product/ProductFilterSidebar';
import { getProducts } from '../../services/productService';
import { getCategoryTree } from '../../services/categoryService';
import { buildBreadcrumbJsonLd } from '../../utils/seo/buildStructuredData';
import PageSEO from '../../components/common/PageSEO';
import { useSettings, useFeature, useFeatureVisible } from '../../hooks/useSettings';
import { CatalogueCategoryStrip } from '../../components/storefront/TemplateCategoryLinks';
import SearchWidget from '../../components/search/SearchWidget';

function TagHeading({ tag }) {
    const hasImage = Boolean(tag.image?.url);
    return (
        <Box component="header" sx={{
            display: 'grid', gridTemplateColumns: hasImage ? 'auto minmax(0, 1fr)' : 'minmax(0, 1fr)',
            alignItems: 'center', columnGap: { xs: 1.5, sm: 2.5 }, rowGap: { xs: 1.5, sm: 0.75 },
            pb: { xs: 2, sm: 3 }, mb: 2.5, borderBottom: '1px solid', borderColor: 'divider', overflowWrap: 'anywhere',
        }}>
            {hasImage && <Box component="img" src={getMediaUrl(tag.image.url)} {...getImageText(tag.image, tag.name)}
                onError={onImageError()} sx={{
                    width: { xs: 56, sm: 88 }, aspectRatio: '1', objectFit: 'contain', borderRadius: '12px',
                    gridRow: { sm: tag.description ? 'span 2' : 'auto' }, alignSelf: 'start',
                }} />}
            <Typography component="h1" variant="h4" sx={{
                fontSize: { xs: 24, sm: 30 }, fontWeight: 800, lineHeight: 1.25, alignSelf: { sm: tag.description ? 'end' : 'center' },
            }}>
                {tag.name}
            </Typography>
            {tag.description && <Typography sx={{
                gridColumn: { xs: '1 / -1', sm: hasImage ? '2' : '1' }, maxWidth: '100ch', alignSelf: 'start',
                fontSize: { xs: 14, sm: 15 }, lineHeight: 1.65, whiteSpace: 'pre-line',
                color: theme => alpha(theme.palette.text.primary, 0.78),
            }}>{tag.description}</Typography>}
        </Box>
    );
}

const ProductListPage = ({ tag = null }) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);
    const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
    const [meta, setMeta] = useState({ page: 1, totalPages: 1 });
    const [priceRange, setPriceRange] = useState(null);
    const [categoryName, setCategoryName] = useState('');

    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));
    const { settings } = useSettings();
    const catalog      = settings?.catalog || {};
    const defaultSort  = catalog.defaultSort  || 'newest';
    const defaultLimit = Math.min(100, Math.max(1, Number.parseInt(catalog.defaultPageSize, 10) || 20));
    const gridCols     = Math.min(6, Math.max(2, Number.parseInt(catalog.gridColumns, 10) || 4));
    const showFilters  = catalog.showFilters !== false;
    const design = getStorefrontDesign(settings);
    const template = getPageTemplate(design, 'collection');
    const layoutOverride = template?.layout;
    const collectionLayout = layoutOverride || catalog.templateLayout || 'sidebar-filters-grid';
    const reactTheme = getReactTheme(settings);
    const reactCover = !tag && Boolean(reactTheme?.components.pages?.collection && !reactTheme.components.preset);
    const coveredCatalogue = !tag && !reactCover && collectionLayout === 'editorial-cover-catalogue';
    const cover = coveredCatalogue && findBlock(template?.blocks, 'page-content', design)?.props;
    const coverImage = getStorefrontHref(cover?.image);
    const filterLayout = layoutOverride
        ? (collectionLayout.includes('top') ? 'topbar' : 'sidebar')
        : catalog.filterLayout || (collectionLayout.includes('top') ? 'topbar' : 'sidebar');
    const isCompactCatalog = collectionLayout.includes('compact') || collectionLayout.includes('table') || collectionLayout.includes('b2b');
    const isEditorialCatalog = collectionLayout.includes('editorial') || collectionLayout.includes('image-led');
    const useFilterDrawer = isMobile || filterLayout === 'drawer';
    const showSidebarFilters = showFilters && !useFilterDrawer && filterLayout !== 'topbar';
    const showTopbarFilters = showFilters && !isMobile && filterLayout === 'topbar';
    const showCatalogBreadcrumbs = catalog.showBreadcrumbs !== false;
    const pricingEnabled = useFeatureVisible('pricing', 'storefront');
    const ordersEnabled = useFeature('orders');
    const showPrice = useFeature('showPrice');
    const brandsEnabled = useFeature('brands');



    const filters = {
        search: searchParams.get('search') || searchParams.get('q') || '',
        category: searchParams.get('category') || '',
        tags: tag?.slug || searchParams.get('tags') || '',
        brand: brandsEnabled ? (searchParams.get('brand') || '') : '',
        page: parseInt(searchParams.get('page')) || 1,
        sort: searchParams.get('sort') || defaultSort,
        minPrice: searchParams.get('minPrice') || '',
        maxPrice: searchParams.get('maxPrice') || '',
        ...(searchParams.get('onSale') === 'true' && { onSale: true }),
        ...(searchParams.get('featured') === 'true' && { featured: true }),
        ...(searchParams.get('saleLabel') && { saleLabel: searchParams.get('saleLabel') }),
        status: 'published',
        limit: defaultLimit,
    };

    useEffect(() => {
        let cancelled = false;
        const fetchProducts = async () => {
            setLoading(true);
            try {
                const res = await getProducts(filters);
                if (cancelled) return;
                setProducts(res.data || []);
                setMeta(res.meta || { page: 1, totalPages: 1 });
                setPriceRange(res.meta?.priceRange || null);
            } catch (err) {
                if (!cancelled) console.error(err);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };
        fetchProducts();
        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams.toString(), brandsEnabled, tag?.slug, defaultLimit, defaultSort]);

    // Resolve the category slug → full breadcrumb path for the contextual breadcrumb on PDP
    // e.g. "vegetable" slug → "Vegetable > Roots > Beetroot" when filtering by beetroot
    useEffect(() => {
        const categorySlug = searchParams.get('category');
        if (!categorySlug) { setCategoryName(''); return; }

        // Recursively search the tree, building the path as we go.
        // Returns the full path string if found, or null.
        const findPathInTree = (nodes, slug, ancestors = []) => {
            for (const node of nodes) {
                const currentPath = [...ancestors, node.name];
                if (node.slug === slug) return currentPath.join(' > ');
                if (node.children?.length) {
                    const found = findPathInTree(node.children, slug, currentPath);
                    if (found) return found;
                }
            }
            return null;
        };

        let active = true;
        getCategoryTree({ hideEmpty: true }).then((res) => {
            if (!active) return;
            const rows = res?.data?.categories ?? res?.data;
            const path = findPathInTree(Array.isArray(rows) ? rows : [], categorySlug);
            setCategoryName(path || '');
        }).catch(() => { if (active) setCategoryName(''); });
        return () => { active = false; };
    }, [searchParams.get('category')]);

    const handleFilterChange = (newFilters) => {
        const params = new URLSearchParams();
        Object.entries(newFilters).forEach(([k, v]) => {
            if (v && !(tag && k === 'tags')) params.set(k, v);
        });
        setSearchParams(params);
    };

    const categoryBreadcrumbs = categoryName ? categoryName.split(' > ') : [];
    const hasActiveFilters = Boolean(
        (!tag && filters.tags)
        || filters.search
        || filters.category
        || filters.brand
        || filters.minPrice
        || filters.maxPrice
        || filters.featured
        || filters.onSale
    );

    const tagPath = tag ? `/tags/${encodeURIComponent(tag.slug)}` : '';
    let tagUrl = tag ? `${window.location.origin}${tagPath}` : undefined;
    if (tag) {
        try {
            const url = new URL(tagPath, settings?.seo?.canonicalBaseUrl || window.location.origin);
            if (['http:', 'https:'].includes(url.protocol)) tagUrl = url.toString();
        } catch (_) { /* Keep the browser origin if the configured base is invalid. */ }
    }
    const tagDescription = tag ? (tag.description?.trim() || `Browse products tagged ${tag.name}.`) : '';
    const tagSummary = tagDescription.replace(/\s+/g, ' ');
    const tagMetadataDescription = tagSummary.length > 160 ? `${tagSummary.slice(0, 157)}...` : tagSummary;
    const tagSchemas = tag ? [
        { '@context': 'https://schema.org', '@type': 'CollectionPage', name: tag.name, description: tagMetadataDescription, url: tagUrl },
        buildBreadcrumbJsonLd({ items: [{ name: 'Home', url: '/' }, { name: 'Products', url: '/products' }, { name: tag.name, url: tagPath }], canonicalBaseUrl: settings?.seo?.canonicalBaseUrl, pageUrl: tagUrl }),
    ] : undefined;

    const title = tag?.name || cover?.title || 'Our Products';
    const total = meta.total ?? (meta.totalPages > 1 ? null : products.length);
    const singleResult = tag && total === 1 && products.length === 1;
    const useCatalogueWidth = coveredCatalogue || Boolean(tag);
    const sidebarColumns = useCatalogueWidth ? 3 : 2.5;
    const stickyFilters = !tag || products.length > (isCompactCatalog ? 1 : gridCols);
    const sortAndFilter = (
        <Box sx={{ display: 'flex', gap: tag ? 1 : 2, alignItems: 'center', minWidth: 0 }}>
            {showFilters && useFilterDrawer && (
                <IconButton onClick={() => setMobileFilterOpen(true)} color={tag ? 'inherit' : 'primary'} aria-label="Open filter menu"
                    sx={tag ? { border: '1px solid', borderColor: 'divider', borderRadius: 1.5 } : undefined}><FilterIcon /></IconButton>
            )}
            {tag && <Typography variant="body2" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' }, whiteSpace: 'nowrap' }}>Sort by</Typography>}
            <FormControl size="small" sx={{ minWidth: tag ? { xs: 0, sm: 160 } : 160 }}>
                <Select value={filters.sort || 'newest'} onChange={(event) => handleFilterChange({ ...filters, sort: event.target.value, page: 1 })}
                    displayEmpty inputProps={{ 'aria-label': 'Sort products' }}
                    startAdornment={!tag && <SortIcon fontSize="small" sx={{ mr: 0.5, color: 'text.secondary' }} />}
                    sx={{ borderRadius: 1.5, bgcolor: 'background.paper', ...(tag && { height: 42, fontSize: 14 }) }}>
                    <MenuItem value="newest">Newest Added</MenuItem>
                    <MenuItem value="arrivals">New Arrivals</MenuItem>
                    {ordersEnabled && <MenuItem value="best-selling">Best Sellers</MenuItem>}
                    <MenuItem value="trending">Trending This Week</MenuItem>
                    <MenuItem value="most-viewed">Most Viewed</MenuItem>
                    {pricingEnabled && showPrice && <MenuItem value="price_asc">Price: Low to High</MenuItem>}
                    {pricingEnabled && showPrice && <MenuItem value="price_desc">Price: High to Low</MenuItem>}
                    <MenuItem value="name_asc">Name: A to Z</MenuItem>
                </Select>
            </FormControl>
        </Box>
    );
    return (
        <>
        <PageSEO title={tag?.name || cover?.title || 'Products'} description={tag ? tagMetadataDescription : 'Browse our products'} url={tagUrl} structuredData={tagSchemas} />
        {coveredCatalogue && <header className={`editorial-cover editorial-cover--page editorial-cover--catalogue${coverImage ? ' editorial-cover--image' : ''}`}>
            {coverImage && <StorefrontImage src={coverImage} alt="" fetchPriority="high" />}
            <div className="editorial-container editorial-cover-content">
                <Typography component="h1" variant="h3">{title}</Typography>
                {showCatalogBreadcrumbs && <nav className="editorial-crumbs" aria-label="Breadcrumb">
                    <RouterLink to="/">Home</RouterLink><span aria-hidden="true">/</span><span>{title}</span>
                </nav>}
            </div>
        </header>}
        <Container maxWidth={useCatalogueWidth ? false : isCompactCatalog ? 'lg' : 'xl'}
            sx={{ maxWidth: useCatalogueWidth ? 1288 : undefined, py: isEditorialCatalog ? { xs: 3, md: 5 } : 4,
                ...(tag && { pt: { xs: 2, md: 2.5 } }) }}>
            {!tag && filters.tags && <Chip sx={{ mb: 2 }} label={`Tagged: ${filters.tags}`} onDelete={() => handleFilterChange({ ...filters, tags: '', page: 1 })} /> }
            {showCatalogBreadcrumbs && !coveredCatalogue && (
            <Breadcrumbs aria-label="breadcrumb" sx={{ mb: 2, ...(tag && {
                fontSize: 14, '& .MuiBreadcrumbs-li': { minWidth: 0, overflowWrap: 'anywhere' },
            }) }}>
                <MuiLink component={RouterLink} underline="hover" color="inherit" to="/">
                    Home
                </MuiLink>
                {tag || categoryBreadcrumbs.length > 0 ? (
                    <MuiLink component={RouterLink} underline="hover" color="inherit" to="/products">
                        Products
                    </MuiLink>
                ) : (
                    <Typography color="text.primary">Products</Typography>
                )}
                {tag && <Typography fontSize="inherit" color="text.primary" aria-current="page">{tag.name}</Typography>}
                {!tag && categoryBreadcrumbs.map((name, index) => (
                    <Typography key={`${name}-${index}`} color={index === categoryBreadcrumbs.length - 1 ? 'text.primary' : 'text.secondary'}>
                        {name}
                    </Typography>
                ))}
            </Breadcrumbs>
            )}
            {tag && <TagHeading tag={tag} />}
            {!tag && !coveredCatalogue && <Box sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 2,
                flexWrap: 'wrap',
                mb: 3,
                p: isEditorialCatalog ? { xs: 2.5, md: 4 } : 0,
                borderRadius: isEditorialCatalog ? 4 : 0,
                border: isEditorialCatalog ? '1px solid' : 'none',
                borderColor: 'divider',
                background: isEditorialCatalog ? (theme) => `linear-gradient(135deg, ${alpha(theme.palette.primary.main, 0.10)}, ${alpha(theme.palette.secondary.main, 0.06)})` : 'transparent',
            }}>
                <Typography variant="h4" component={reactCover ? 'h2' : 'h1'} fontWeight="bold">{title}</Typography>
                {sortAndFilter}
            </Box>}

            {showTopbarFilters && (
                <Box sx={{ mb: 3, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper' }}>
                    <ProductFilters filters={filters} onFilterChange={handleFilterChange} priceRange={priceRange} />
                </Box>
            )}

            <Grid container spacing={tag ? 0 : isCompactCatalog ? 2.5 : 4} columnSpacing={tag ? 3 : undefined}>
                {showSidebarFilters && (
                    <ProductFilterSidebar md={3} lg={sidebarColumns} sticky={stickyFilters}>
                        <ProductFilters filters={filters} onFilterChange={handleFilterChange} priceRange={priceRange} />
                    </ProductFilterSidebar>
                )}

                <Grid item xs={12} md={showSidebarFilters ? 9 : 12} lg={showSidebarFilters ? 12 - sidebarColumns : 12}>
                    {tag && (
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 2 }}>
                            <Typography component="h2" aria-live="polite" sx={{ fontSize: { xs: 15, sm: 18 }, fontWeight: 700, flexShrink: 0 }}>
                                {loading || total == null ? 'Products' : `${total.toLocaleString()} ${total === 1 ? 'product' : 'products'}`}
                            </Typography>
                            {sortAndFilter}
                        </Box>
                    )}
                    {coveredCatalogue && <>
                        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'center' }, gap: 2,
                            p: 2, mb: 2, borderRadius: '12px', border: '1px solid', borderColor: 'divider',
                            bgcolor: 'var(--editorial-accent-background, #f1f8f7)' }}>
                            <Box sx={{ flex: 1 }}>
                                <Typography fontWeight={700}>Search all seed products</Typography>
                                <Typography variant="caption" color="text.secondary">Find categories, products and varieties in one place.</Typography>
                            </Box>
                            <Box className="editorial-catalogue-search">
                                <SearchWidget key={filters.search} variant="inline" placeholder="Search crops, products or varieties"
                                    initialValue={filters.search} categoryScope={filters.category} showSubmit
                                    onSearch={(search) => handleFilterChange({ ...filters, search, page: 1 })} />
                            </Box>
                        </Box>
                        <CatalogueCategoryStrip activeCategory={filters.category} />
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1,
                            p: 2, mb: 2, border: '1px solid', borderColor: 'divider', borderRadius: '12px',
                            bgcolor: 'var(--editorial-accent-background, #f1f8f7)' }}>
                            <Typography variant="h6" component="h2" fontWeight={700}>{filters.search ? `Results for “${filters.search}”` : categoryBreadcrumbs.at(-1) || 'All seed products'}</Typography>
                            {sortAndFilter}
                        </Box>
                    </>}
                    <ProductGrid
                        products={products}
                        loading={loading}
                        gridCols={gridCols}
                        fromCategory={categoryName}
                        fromCatalog={coveredCatalogue ? `/products${searchParams.size ? `?${searchParams}` : ''}` : undefined}
                        hasActiveFilters={hasActiveFilters}
                        onClearFilters={() => setSearchParams(new URLSearchParams())}
                        variant={isCompactCatalog ? 'compact-list' : singleResult ? 'single' : 'grid'}
                    />

                    {meta.totalPages > 1 && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 6 }}>
                            <Pagination
                                count={meta.totalPages}
                                page={meta.page}
                                onChange={(e, p) => handleFilterChange({ ...filters, page: p })}
                                color="primary"
                                size="large"
                            />
                        </Box>
                    )}
                </Grid>
            </Grid>

            <Drawer anchor="left" open={showFilters && useFilterDrawer && mobileFilterOpen} onClose={() => setMobileFilterOpen(false)}>
                <Box sx={{ width: { xs: '85vw', sm: 320 }, maxWidth: 380, p: 3 }}>
                    {tag && <IconButton aria-label="Close filter menu" onClick={() => setMobileFilterOpen(false)}
                        sx={{ float: 'right' }}><CloseIcon /></IconButton>}
                    <ProductFilters filters={filters} onFilterChange={(f) => { handleFilterChange(f); setMobileFilterOpen(false); }} priceRange={priceRange} />
                </Box>
            </Drawer>
        </Container>
        </>
    );
};

export default ProductListPage;
