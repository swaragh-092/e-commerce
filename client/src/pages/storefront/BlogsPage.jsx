import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  Grid,
  Link as MuiLink,
  Pagination,
  Skeleton,
  Stack,
  TextField,
  MenuItem,
  Typography,
} from '@mui/material';
import { Link as RouterLink, useMatch, useSearchParams } from 'react-router-dom';
import PageSEO from '../../components/common/PageSEO';
import EditorialPageBanner, { usePageContentDesign } from '../../components/storefront/EditorialPageBanner';
import BlogService from '../../services/blogService';
import { getImageText, getMediaUrl } from '../../utils/media';
import { useSettings } from '../../hooks/useSettings';

const formatDate = (value) => {
  if (!value) return '';
  return new Date(value).toLocaleDateString();
};

const formatAuthorName = (author) => [author?.firstName, author?.lastName].filter(Boolean).join(' ');

const BlogCardSkeleton = () => (
  <Card sx={{ height: '100%', borderRadius: 4 }}>
    <Skeleton variant="rectangular" height={220} />
    <CardContent sx={{ p: 3 }}>
      <Skeleton variant="text" height={36} width="80%" />
      <Skeleton variant="text" height={24} width="40%" />
      <Skeleton variant="text" height={20} />
      <Skeleton variant="text" height={20} width="92%" />
      <Skeleton variant="rounded" height={38} width={120} sx={{ mt: 2 }} />
    </CardContent>
  </Card>
);

const BlogsPage = () => {
  const resources = Boolean(useMatch('/resources'));
  const basePath = resources ? '/resources' : '/blogs';
  const design = usePageContentDesign('blog');
  const editorial = design?.coverStyle === 'editorial';
  const title = design?.title || (resources ? 'Resources' : 'Blogs');
  const [searchParams, setSearchParams] = useSearchParams();
  const [posts, setPosts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [meta, setMeta] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const { settings } = useSettings();
  const blogPage = settings?.blogPage || {};
  const listLayout = blogPage.listLayout || 'grid';
  const showAuthor = blogPage.showAuthor !== false;
  const showDate = blogPage.showDate !== false;
  const isListLayout = listLayout === 'list';
  const isMasonryLayout = listLayout === 'masonry';

  const page = parseInt(searchParams.get('page') || '1', 10);
  const categorySlug = searchParams.get('category') || '';

  useEffect(() => {
    let active = true;
    const fetchData = async () => {
      setLoading(true);
      setLoadError(false);
      try {
        const [postsRes, categoriesRes] = await Promise.all([
          BlogService.getPublicPosts({ page, limit: 9, categorySlug }),
          BlogService.getPublicCategories(),
        ]);
        if (!active) return;
        setPosts(postsRes.data || []);
        setMeta(postsRes.meta || { page: 1, totalPages: 1, total: 0 });
        setCategories(categoriesRes.data || []);
      } catch (error) {
        if (!active) return;
        setLoadError(true);
        setPosts([]);
        setCategories([]);
        setMeta({ page: 1, totalPages: 1, total: 0 });
      } finally {
        if (active) setLoading(false);
      }
    };

    fetchData();
    return () => { active = false; };
  }, [page, categorySlug, retry]);

  const updateParams = (nextPage, nextCategory) => {
    const params = new URLSearchParams();
    if (nextPage > 1) params.set('page', String(nextPage));
    if (nextCategory) params.set('category', nextCategory);
    setSearchParams(params);
  };

  const gridSize = useMemo(() => {
    if (isListLayout) return { xs: 12 };
    if (isMasonryLayout) return { xs: 12, md: 6 };
    return { xs: 12, md: 6, lg: 4 };
  }, [isListLayout, isMasonryLayout]);

  return (
    <>
    {editorial && <EditorialPageBanner title={title} image={design.image} compact />}
    <Container maxWidth={editorial ? 'lg' : 'xl'} sx={{ py: { xs: 4, md: 6 } }}>
      <PageSEO title={title} description="Read the latest stories, updates, and guides from our store." />

      {!editorial && <><Breadcrumbs aria-label="breadcrumb" sx={{ mb: 2 }}>
        <MuiLink component={RouterLink} underline="hover" color="inherit" to="/">
          Home
        </MuiLink>
        <Typography color="text.primary">{title}</Typography>
      </Breadcrumbs>

      <Box sx={{ mb: 4 }}>
        <Typography variant="h4" component="h1" fontWeight="bold" gutterBottom>
          {title}
        </Typography>
        {!loading && (
          <Typography variant="body2" color="text.secondary">
            {meta.total} post{meta.total === 1 ? '' : 's'}{categorySlug ? ' in this category' : ''}
          </Typography>
        )}
      </Box></>}

      {editorial ? (categories.length > 0 && <TextField select size="small" label="Category"
        value={categories.some(({ slug }) => slug === categorySlug) ? categorySlug : ''}
        onChange={(event) => updateParams(1, event.target.value)} sx={{ mb: 4, minWidth: 220 }}>
        <MenuItem value="">All {resources ? 'resources' : 'posts'}</MenuItem>
        {categories.map(({ id, slug, name }) => <MenuItem key={id || slug} value={slug}>{name}</MenuItem>)}
      </TextField>) : <Stack direction="row" spacing={1} sx={{ mb: 4, flexWrap: 'wrap', gap: 1 }}>
        <Chip
          label="All"
          clickable
          color={!categorySlug ? 'primary' : 'default'}
          onClick={() => updateParams(1, '')}
          sx={{ fontWeight: 600 }}
        />
        {categories.map((category) => (
          <Chip
            key={category.id}
            label={category.name}
            clickable
            color={categorySlug === category.slug ? 'primary' : 'default'}
            onClick={() => updateParams(1, category.slug)}
            sx={{ fontWeight: 600 }}
          />
        ))}
      </Stack>}

      <Grid container spacing={3}>
        {loading
          ? Array.from({ length: 6 }).map((_, index) => (
              <Grid item {...gridSize} key={index}>
                <BlogCardSkeleton />
              </Grid>
            ))
          : posts.map((post) => (
              <Grid item {...gridSize} key={post.id}>
                <Card
                  className={editorial ? 'editorial-resource-card' : undefined}
                  sx={{
                    height: '100%',
                    borderRadius: 4,
                    overflow: 'hidden',
                    border: '1px solid',
                    borderColor: 'divider',
                    display: isListLayout ? { xs: 'block', md: 'grid' } : 'block',
                    gridTemplateColumns: isListLayout ? '320px minmax(0, 1fr)' : undefined,
                    transition: 'transform 0.25s ease, box-shadow 0.25s ease',
                    '&:hover': {
                      transform: 'translateY(-4px)',
                      boxShadow: '0 18px 48px rgba(0,0,0,0.10)',
                    },
                  }}
                >
                  <Box
                    {...(post.featuredImage?.url && {
                      component: 'img', src: getMediaUrl(post.featuredImage.url), loading: 'lazy',
                      ...getImageText(post.featuredImage, post.title),
                    })}
                    sx={{
                      height: isListLayout ? { xs: 220, md: '100%' } : isMasonryLayout ? 280 : 220,
                      minHeight: isListLayout ? { md: 260 } : undefined,
                      display: 'block', width: '100%', objectFit: 'cover',
                      background: 'linear-gradient(135deg, #d8ecef 0%, #f1dfc3 100%)',
                    }}
                  />
                  <CardContent sx={{ p: 3, display: 'flex', flexDirection: 'column', height: isListLayout ? '100%' : isMasonryLayout ? 'auto' : 'calc(100% - 220px)' }}>
                    <Stack direction="row" spacing={1} sx={{ mb: 1.5, flexWrap: 'wrap', gap: 1 }}>
                      {(post.categories || []).slice(0, 2).map((category) => (
                        <Chip key={category.id} label={category.name} size="small" variant="outlined" />
                      ))}
                    </Stack>
                    <Typography variant="h5" component="h2" fontWeight={800} sx={{ mb: 1.2, lineHeight: 1.25 }}>
                      {post.title}
                    </Typography>
                    {(showDate || (showAuthor && formatAuthorName(post.author))) && (
                      <Stack direction="row" spacing={1.5} sx={{ mb: 1.5, color: 'text.secondary', flexWrap: 'wrap' }}>
                        {showDate && (
                          <Typography variant="caption" sx={{ letterSpacing: '0.04em' }}>
                            {formatDate(post.displayDate || post.publishedAt)}
                          </Typography>
                        )}
                        {showAuthor && formatAuthorName(post.author) ? (
                          <Typography variant="caption" sx={{ letterSpacing: '0.04em' }}>
                            By {formatAuthorName(post.author)}
                          </Typography>
                        ) : null}
                      </Stack>
                    )}
                    <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.75, flexGrow: 1 }}>
                      {post.summary || 'Read the full article for more details.'}
                    </Typography>
                    <Button
                      component={RouterLink}
                      to={`${basePath}/${encodeURIComponent(post.slug)}`}
                      variant="contained"
                      sx={{ mt: 2.5, alignSelf: 'flex-start', borderRadius: 2.5, textTransform: 'none', fontWeight: 700 }}
                    >
                      Read Article
                    </Button>
                  </CardContent>
                </Card>
              </Grid>
            ))}
      </Grid>

      {loadError && <Alert severity="error" action={<Button color="inherit" onClick={() => setRetry((value) => value + 1)}>Retry</Button>}>
        {resources ? 'Resources could not be loaded.' : 'Blog posts could not be loaded.'}
      </Alert>}
      {!loading && !loadError && posts.length === 0 && (
        <Box sx={{ py: 10, textAlign: 'center' }}>
          <Typography variant="h5" component="h2" fontWeight={800} gutterBottom>
            {resources ? 'No resources found' : 'No blog posts found'}
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mb: 2 }}>
            There are no published posts in this section yet.
          </Typography>
          {categorySlug ? (
            <Button variant="outlined" onClick={() => updateParams(1, '')}>
              View all posts
            </Button>
          ) : null}
        </Box>
      )}

      {meta.totalPages > 1 && (
        <Box sx={{ display: 'flex', justifyContent: 'center', mt: 6 }}>
          <Pagination
            count={meta.totalPages}
            page={meta.page}
            onChange={(_, nextPage) => updateParams(nextPage, categorySlug)}
            color="primary"
            size="large"
          />
        </Box>
      )}
    </Container>
    </>
  );
};

export default BlogsPage;
