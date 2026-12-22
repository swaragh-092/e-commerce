import StorefrontImage from '../../components/storefront/StorefrontImage';
import ReactThemeView, { getThemeConfig } from '../../storefront/themes/ReactThemeView';
import { getReactTheme } from '../../storefront/themes/registry';
import { StorefrontTemplate } from '../../components/storefront/TemplateBlocks';
import React, { useState, useEffect } from 'react';
import {
    Box, Breadcrumbs, Container, Grid, Link as MuiLink,
    Typography, Pagination, Drawer, IconButton, useTheme,
    useMediaQuery, FormControl, Select, MenuItem, Skeleton,
    alpha, Chip
} from '@mui/material';
import { FilterList as FilterIcon, Sort as SortIcon, NavigateNext as NavigateNextIcon } from '@mui/icons-material';
import { Link as RouterLink, useParams, useSearchParams, useNavigate } from 'react-router-dom';

import ProductGrid from '../../components/product/ProductGrid';
import ProductFilters from '../../components/product/ProductFilters';
import ProductFilterSidebar from '../../components/product/ProductFilterSidebar';
import CategorySection from '../../components/storefront/sections/CategorySection';
import PageSEO from '../../components/common/PageSEO';
import { useSettings, useFeature, useFeatureVisible } from '../../hooks/useSettings';
import { getCategoryWithProducts } from '../../services/categoryService';
import { getImageText, getMediaUrl, onImageError, PLACEHOLDER_CATEGORY } from '../../utils/media';
import { buildBreadcrumbJsonLd } from '../../utils/seo/buildStructuredData';
import { parseSchemaOverride } from '../../utils/seo/schemaOverride';

// ─── Subcategory chip rail (maps service response to CategorySection format) ─

const normalizeSubs = (subcategories) =>
    subcategories.map((s) => ({
        id: s.id,
        title: s.name,
        image: s.image,
        imageMedia: s.imageMedia,
        link: `/category/${s.slug}`,
    }));

// ─── Banner skeleton while loading ───────────────────────────────────────────

const BannerSkeleton = () => (
    <Skeleton variant="rounded" width="100%" sx={{ height: { xs: 180, md: 280 }, mb: 4, borderRadius: 3 }} />
);

// ─── Category page header variants ────────────────────────────────────────────

const CategoryHeader = ({ category, layout = 'standard', fallbackTitle = 'Shop Category' }) => {
    const title = category?.customHeading || category?.name || fallbackTitle;
    const description = category?.description;
    const image = category?.bannerImage ? getMediaUrl(category.bannerImage) : (category?.image ? getMediaUrl(category.image) : '');
    const imageText = getImageText(category?.bannerImage ? category.bannerMedia : category?.imageMedia, title);

    if (layout === 'cover') {
        return (
            <Box
                sx={{
                    width: '100%',
                    height: { xs: 190, md: 300 },
                    borderRadius: 3,
                    overflow: 'hidden',
                    mb: 4,
                    position: 'relative',
                    bgcolor: 'primary.main',
                }}
            >
                <Box
                    component={StorefrontImage}
                    src={image || PLACEHOLDER_CATEGORY}
                    {...imageText}
                    onError={onImageError(PLACEHOLDER_CATEGORY)}
                    sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <Box
                    sx={{
                        position: 'absolute',
                        inset: 0,
                        pointerEvents: 'none',
                        '& > *': { pointerEvents: 'auto' },
                        background: (t) => `linear-gradient(to right, ${alpha(t.palette.common.black, 0.66)} 0%, ${alpha(t.palette.common.black, 0.12)} 70%, transparent 100%)`,
                        display: 'flex',
                        alignItems: 'flex-end',
                        p: { xs: 2.5, md: 4 },
                    }}
                >
                    <Box>
                        <Typography id="category-heading" variant="h3" fontWeight={900} color="white" component="h1" sx={{ lineHeight: 1.12, textShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>
                            {title}
                        </Typography>
                        {description && (
                            <Typography variant="body1" color="rgba(255,255,255,0.84)" sx={{ mt: 0.75, maxWidth: 560 }}>
                                {description}
                            </Typography>
                        )}
                    </Box>
                </Box>
            </Box>
        );
    }

    if (layout === 'split') {
        return (
            <Box
                sx={{
                    display: 'grid',
                    gridTemplateColumns: { xs: '1fr', md: image ? 'minmax(0, 1fr) 360px' : '1fr' },
                    gap: { xs: 2, md: 3 },
                    alignItems: 'stretch',
                    mb: 4,
                    p: { xs: 2.5, md: 3.5 },
                    borderRadius: 3,
                    bgcolor: 'background.paper',
                    border: '1px solid',
                    borderColor: 'divider',
                    boxShadow: '0 14px 34px rgba(15, 23, 42, 0.06)',
                }}
            >
                <Box sx={{ alignSelf: 'center' }}>
                    <Typography id="category-heading" variant="h3" fontWeight={950} component="h1" sx={{ lineHeight: 1.1 }}>
                        {title}
                    </Typography>
                    {description && (
                        <Typography variant="body1" color="text.secondary" sx={{ mt: 1, maxWidth: 620 }}>
                            {description}
                        </Typography>
                    )}
                </Box>
                <Box
                    component={StorefrontImage}
                    src={image || PLACEHOLDER_CATEGORY}
                    {...imageText}
                    onError={onImageError(PLACEHOLDER_CATEGORY)}
                    sx={{ width: '100%', height: { xs: 190, md: 240 }, objectFit: 'cover', borderRadius: 2.5 }}
                />
            </Box>
        );
    }

    return (
        <Box sx={{ mb: 3 }}>
            <Typography id="category-heading" variant="h4" fontWeight={900} component="h1">
                {title}
            </Typography>
            {description && (
                <Typography variant="body1" color="text.secondary" sx={{ mt: 1, maxWidth: 640 }}>
                    {description}
                </Typography>
            )}
        </Box>
    );
};

// ─── Main page ────────────────────────────────────────────────────────────────

const CategoryPage = () => {
    const { categorySlug } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();
    const navigate = useNavigate();

    // Data state
    const [pageData, setPageData]       = useState(null);   // { category, subcategories, products, pagination }
    const [loading, setLoading]         = useState(true);
    const [notFound, setNotFound]       = useState(false);
    const [priceRange, setPriceRange]   = useState(null);
    const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

    const theme    = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('md'));

    // ── Settings ──────────────────────────────────────────────────────────────
    const { settings }      = useSettings();
    const catalog           = settings?.catalog || {};
    const categoryPage      = settings?.categoryPage || {};
    const defaultSort       = categoryPage.defaultSort || catalog.defaultSort || 'newest';
    const defaultLimit      = Math.min(100, Math.max(1, Number.parseInt(categoryPage.defaultPageSize ?? catalog.defaultPageSize, 10) || 20));
    const gridCols          = Math.min(6, Math.max(2, Number.parseInt(categoryPage.gridColumns ?? catalog.gridColumns, 10) || 4));
    const showFilters       = (categoryPage.showFilters ?? catalog.showFilters) !== false;
    const categoryDepth     = Math.min(5, Math.max(1, Number.parseInt(categoryPage.categoryDepth ?? catalog.categoryDepth, 10) || 3));
    const categoryExpandMode = categoryPage.categoryExpandMode || catalog.categoryExpandMode || 'selected-path';
    const collectionLayout  = catalog.templateLayout || 'sidebar-filters-grid';
    const filterLayout      = catalog.filterLayout  || (collectionLayout.includes('top') ? 'topbar' : 'sidebar');
    const isCompact         = collectionLayout.includes('compact') || collectionLayout.includes('b2b');
    const showBreadcrumbs   = catalog.showBreadcrumbs !== false;
    const subcategoryVariant = catalog.subcategoryVariant || 'compact-chips';
    const categoryHeaderLayout = categoryPage.headerLayout || 'standard';
    const categoryFallbackTitle = categoryPage.heroTitle || 'Shop Category';
    const showSubcategories = categoryPage.showSubcategories !== false;
    const showSidebarFilters = showFilters && !isMobile && filterLayout !== 'topbar';
    const showTopbarFilters  = showFilters && !isMobile && filterLayout === 'topbar';
    const pricingEnabled     = useFeatureVisible('pricing', 'storefront');
    const showPrice          = useFeature('showPrice');

    // ── URL-driven filter state ───────────────────────────────────────────────
    const filters = {
        category: categorySlug || '',
        brand:    searchParams.get('brand') || '',
        page:     parseInt(searchParams.get('page'))     || 1,
        sort:     searchParams.get('sort')               || defaultSort,
        minPrice: searchParams.get('minPrice')           || '',
        maxPrice: searchParams.get('maxPrice')           || '',
        limit:    defaultLimit,
    };

    // ── Data fetching ─────────────────────────────────────────────────────────
    useEffect(() => {
        if (!categorySlug) return undefined;
        let cancelled = false;
        setLoading(true);
        setNotFound(false);

        getCategoryWithProducts(categorySlug, {
            hideEmpty: true,
            page: filters.page,
            limit: filters.limit,
            sort: filters.sort,
            brand: filters.brand,
            minPrice: filters.minPrice,
            maxPrice: filters.maxPrice,
        })
            .then((res) => {
                if (cancelled) return;
                const data = res?.data;
                if (!data?.category) { setNotFound(true); return; }
                setPageData(data);
                setPriceRange(data.priceRange || null);
            })
            .catch((err) => {
                if (cancelled) return;
                if (err?.response?.status === 404) { setNotFound(true); }
                else { setPageData(null); }
            })
            .finally(() => { if (!cancelled) setLoading(false); });

        return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [categorySlug, searchParams.toString(), defaultLimit, defaultSort]);

    // ── Handlers ──────────────────────────────────────────────────────────────
    const handleFilterChange = (newFilters) => {
        const { category: nextCategory = '', ...queryFilters } = newFilters;
        const params = new URLSearchParams();
        Object.entries(queryFilters).forEach(([k, v]) => { if (v) params.set(k, String(v)); });
        const query = params.toString();

        if (nextCategory && nextCategory !== categorySlug) {
            navigate(`/category/${encodeURIComponent(nextCategory)}${query ? `?${query}` : ''}`);
            return;
        }

        if (!nextCategory && categorySlug) {
            navigate(`/products${query ? `?${query}` : ''}`);
            return;
        }

        setSearchParams(params);
    };

    // ── 404 guard ─────────────────────────────────────────────────────────────
    if (!loading && notFound) {
        return (
            <Container maxWidth="md" sx={{ py: 10, textAlign: 'center' }}>
                <PageSEO title="Category not found" type="noindex" />
                <Typography variant="h4" fontWeight={700} gutterBottom>Category Not Found</Typography>
                <Typography variant="body1" color="text.secondary" sx={{ mb: 4 }}>
                    The category you're looking for doesn't exist or has been removed.
                </Typography>
                <Chip label="Back to Products" onClick={() => navigate('/products')} color="primary" sx={{ px: 2, py: 1, fontSize: '0.95rem', cursor: 'pointer' }} />
            </Container>
        );
    }

    const { category, subcategories = [], products = [], pagination } = pageData || {};
    const pageTitle = category?.customHeading || category?.name || categoryFallbackTitle;

    // Breadcrumb path: Home → (ancestors →) category
    const ancestorCrumbs = Array.isArray(category?.breadcrumbs) && category.breadcrumbs.length > 0
        ? category.breadcrumbs.slice(0, -1).map((b) => ({ label: b.name, to: `/category/${b.slug}` }))
        : (category?.parent ? [{ label: category.parent.name, to: `/category/${category.parent.slug}` }] : []);

    const breadcrumbSegments = [
        { label: 'Home', to: '/' },
        ...ancestorCrumbs,
        { label: category?.name || '…', to: null }, // current page
    ];

    const categoryPath = `/category/${category?.slug || categorySlug}`;
    const categoryBaseUrl = settings?.seo?.canonicalBaseUrl || window.location.origin;
    let categoryUrl = `${window.location.origin}${categoryPath}`;
    try {
        categoryUrl = new URL(categoryPath, categoryBaseUrl).toString();
    } catch (_) {
        // Keep the browser-origin fallback when the configured canonical URL is invalid.
    }
    const breadcrumbStructuredData = buildBreadcrumbJsonLd({
        items: breadcrumbSegments.map((segment) => ({ name: segment.label, url: segment.to })),
        canonicalBaseUrl: settings?.seo?.canonicalBaseUrl,
        pageUrl: categoryUrl,
    });

    // Map subcategories → tiles expected by CategorySection
    const subcategoryTiles = normalizeSubs(subcategories);

    const hasActiveFilters = Boolean(filters.brand || filters.minPrice || filters.maxPrice);
    const customSchema = parseSchemaOverride(category?.schemaOverride, 'category');
    const reactTheme = getReactTheme(settings);
    const ThemeCategoryHeader = reactTheme?.components.CategoryHeader;
    const nativeCategoryHeader = <CategoryHeader category={category} layout={categoryHeaderLayout} fallbackTitle={categoryFallbackTitle} />;

    return (
        <StorefrontTemplate page="category" recordId={category?.id}>
        <Container maxWidth={isCompact ? 'lg' : 'xl'} sx={{ py: 4 }}>
            <PageSEO
                title={category?.metaTitle || pageTitle}
                description={category?.metaDescription || category?.description}
                keywords={category?.metaKeywords}
                image={category?.ogImage || category?.bannerImage || category?.image}
                url={categoryUrl}
                type="collection"
                structuredData={[customSchema, breadcrumbStructuredData]}
            />

            {/* ── Category header ─────────────────────────────────── */}
            {loading ? <BannerSkeleton /> : ThemeCategoryHeader ? (
                <ReactThemeView theme={reactTheme} View={ThemeCategoryHeader}
                    configuration={getThemeConfig(reactTheme, settings)} fallback={nativeCategoryHeader}
                    collection={{ name: pageTitle, description: category?.description, image: getMediaUrl(category?.bannerImage || category?.image) }} />
            ) : nativeCategoryHeader}

            {/* ── Breadcrumbs ─────────────────────────────────────── */}
            {showBreadcrumbs && (
                <Breadcrumbs
                    separator={<NavigateNextIcon fontSize="small" />}
                    aria-label="breadcrumb"
                    sx={{ mb: 2 }}
                >
                    {breadcrumbSegments.map((seg, i) =>
                        seg.to ? (
                            <MuiLink
                                key={i}
                                component={RouterLink}
                                underline="hover"
                                color="inherit"
                                to={seg.to}
                                sx={{ fontSize: '0.875rem' }}
                            >
                                {seg.label}
                            </MuiLink>
                        ) : (
                            <Typography key={i} color="text.primary" sx={{ fontSize: '0.875rem', fontWeight: 600 }}>
                                {loading ? <Skeleton width={100} /> : seg.label}
                            </Typography>
                        )
                    )}
                </Breadcrumbs>
            )}

            {/* ── Subcategory rail ─────────────────────────────────── */}
            {!loading && showSubcategories && subcategoryTiles.length > 0 && (
                <Box sx={{ mb: 4 }}>
                    <CategorySection
                        section={{
                            type: 'category-shortcuts',
                            variant: subcategoryVariant,
                            count: subcategoryTiles.length,
                        }}
                        categories={subcategories}
                        configuredTiles={subcategoryTiles}
                        mode="live"
                    />
                </Box>
            )}

            {/* ── Toolbar: count + sort + mobile filter ────────────── */}
            <Box
                sx={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    mb: 3,
                    p: 0,
                }}
            >
                <Typography variant="body2" color="text.secondary">
                    {loading
                        ? <Skeleton width={100} />
                        : `${pagination?.totalItems ?? products.length} product${(pagination?.totalItems ?? products.length) !== 1 ? 's' : ''}`
                    }
                </Typography>

                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                    {showFilters && isMobile && (
                        <IconButton
                            onClick={() => setMobileFilterOpen(true)}
                            color="primary"
                            aria-label="Open filter menu"
                            size="small"
                            sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1.5 }}
                        >
                            <FilterIcon fontSize="small" />
                        </IconButton>
                    )}
                    <FormControl size="small" sx={{ minWidth: 180 }}>
                        <Select
                            value={filters.sort}
                            onChange={(e) => handleFilterChange({ ...filters, sort: e.target.value, page: 1 })}
                            displayEmpty
                            inputProps={{ 'aria-label': 'Sort products' }}
                            startAdornment={<SortIcon fontSize="small" sx={{ mr: 0.5, color: 'text.secondary' }} />}
                            sx={{ borderRadius: 1.5, bgcolor: 'background.paper' }}
                        >
                            <MenuItem value="newest">Newest Arrivals</MenuItem>
                            {pricingEnabled && showPrice && <MenuItem value="price_asc">Price: Low → High</MenuItem>}
                            {pricingEnabled && showPrice && <MenuItem value="price_desc">Price: High → Low</MenuItem>}
                            <MenuItem value="name_asc">Name: A → Z</MenuItem>
                        </Select>
                    </FormControl>
                </Box>
            </Box>

            {/* ── Topbar filters ────────────────────────────────────── */}
            {showTopbarFilters && (
                <Box sx={{ mb: 3, p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 3, bgcolor: 'background.paper' }}>
                    <ProductFilters
                        filters={filters}
                        onFilterChange={handleFilterChange}
                        priceRange={priceRange}
                        categoryDepth={categoryDepth}
                        categoryExpandMode={categoryExpandMode}
                    />
                </Box>
            )}

            {/* ── Main grid ─────────────────────────────────────────── */}
            <Grid container spacing={isCompact ? 2.5 : 4}>
                {showSidebarFilters && (
                    <ProductFilterSidebar md={3} lg={2.5}>
                        <ProductFilters
                            filters={filters}
                            onFilterChange={handleFilterChange}
                            priceRange={priceRange}
                            categoryDepth={categoryDepth}
                            categoryExpandMode={categoryExpandMode}
                        />
                    </ProductFilterSidebar>
                )}

                <Grid
                    item
                    xs={12}
                    md={showSidebarFilters ? 9  : 12}
                    lg={showSidebarFilters ? 9.5 : 12}
                >
                    <ProductGrid
                        products={products}
                        loading={loading}
                        gridCols={gridCols}
                        fromCategory={category?.name || ''}
                        hasActiveFilters={hasActiveFilters}
                        onClearFilters={() => setSearchParams(new URLSearchParams())}
                        variant={isCompact ? 'compact-list' : 'grid'}
                    />

                    {(pagination?.totalPages ?? 0) > 1 && (
                        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 6 }}>
                            <Pagination
                                count={pagination.totalPages}
                                page={filters.page}
                                onChange={(_, p) => handleFilterChange({ ...filters, page: p })}
                                color="primary"
                                size="large"
                            />
                        </Box>
                    )}
                </Grid>
            </Grid>

            {/* ── Mobile filter drawer ──────────────────────────────── */}
            <Drawer anchor="left" open={mobileFilterOpen} onClose={() => setMobileFilterOpen(false)}>
                <Box sx={{ width: { xs: '85vw', sm: 320 }, maxWidth: 380, p: 3 }}>
                    <ProductFilters
                        filters={filters}
                        onFilterChange={(f) => { handleFilterChange(f); setMobileFilterOpen(false); }}
                        priceRange={priceRange}
                        categoryDepth={categoryDepth}
                        categoryExpandMode={categoryExpandMode}
                    />
                </Box>
            </Drawer>
        </Container>
        </StorefrontTemplate>
    );
};

export default CategoryPage;
