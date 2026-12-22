import { useState, useEffect } from 'react';
import { Link as RouterLink, Navigate, useLocation, useParams } from 'react-router-dom';
import {
  Box,
  Container,
  Typography,
  CircularProgress,
  Breadcrumbs,
  Link,
  Paper,
} from '@mui/material';
import PageService from '../../services/pageService';
import { getImageText, getMediaUrl } from '../../utils/media';
import PageSEO from '../../components/common/PageSEO';
import EditorialPageBanner, { useContentPageCover } from '../../components/storefront/EditorialPageBanner';
import DOMPurify from 'dompurify';
import { useSettings } from '../../hooks/useSettings';
import { findBlock, getCmsPagePath, getShellPart, getStorefrontDesign } from '../../utils/storefrontDesign';

const StaticPageView = ({ slug: requestedSlug, canonicalize, notFound }) => {
  const { slug: routeSlug } = useParams();
  const slug = requestedSlug ?? routeSlug;
  const location = useLocation();
  const { settings } = useSettings();
  const design = getStorefrontDesign(settings);
  const header = getShellPart(design, 'header');
  const usesEditorial = findBlock(header?.blocks, 'native-header', design)?.props?.headerLayout === 'editorial';
  const [result, setResult] = useState(null);
  const { image: banner, editorial, ThemeBanner } = useContentPageCover(getMediaUrl(result?.page?.bannerUrl), usesEditorial);

  useEffect(() => {
    let current = true;
    PageService.getPageBySlug(slug)
      .then(({ data }) => { if (current) setResult({ slug, page: data }); })
      .catch((error) => {
        if (current) setResult({ slug, unavailable: error.response?.status !== 404 });
      });
    window.scrollTo(0, 0);
    return () => { current = false; };
  }, [slug]);

  if (result?.slug !== slug) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="50vh">
        <CircularProgress />
      </Box>
    );
  }

  const { page, unavailable } = result;
  if (!page) {
    if (notFound && !unavailable) return notFound;
    return (
      <Container sx={{ py: 10, textAlign: 'center' }}>
        <PageSEO title={unavailable ? 'Page unavailable' : 'Page not found'} type="noindex" />
        <Typography variant="h4" gutterBottom>
          {unavailable ? 'Page unavailable' : '404 - Page Not Found'}
        </Typography>
        <Typography color="text.secondary">
          {unavailable ? 'Please try again in a moment.' : 'The page you are looking for does not exist or has been moved.'}
        </Typography>
        <Link href="/" sx={{ mt: 2, display: 'inline-block' }}>
          Back to Home
        </Link>
      </Container>
    );
  }

  const path = getCmsPagePath(page.slug || slug, design?.pages);
  if (canonicalize && location.pathname !== path) {
    return <Navigate replace to={{ pathname: path, search: location.search, hash: location.hash }} />;
  }

  const pageDescription = DOMPurify.sanitize(page.content || '', { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).replace(/\s+/g, ' ').trim();
  const seoDescription = page.metaDescription || (pageDescription.length > 160 ? `${pageDescription.slice(0, 157)}...` : pageDescription) || page.title;
  const breadcrumbs = (
    <Breadcrumbs aria-label="Breadcrumb" sx={{ mb: 2, color: 'inherit', overflowWrap: 'anywhere' }}>
      <Link component={RouterLink} to="/" underline="hover" color="inherit">Home</Link>
      <Typography variant="body2" color="inherit" aria-current="page">{page.title}</Typography>
    </Breadcrumbs>
  );

  return (
    <Box component="article" className={editorial ? 'editorial-page editorial-page--cms' : undefined}>
      <PageSEO
        title={page.metaTitle || page.title}
        description={seoDescription}
        keywords={page.metaKeywords}
        image={banner || undefined}
        url={path}
        type="page"
      />

      {ThemeBanner ? (
        <ThemeBanner title={page.title} image={banner} media={page.bannerMedia} />
      ) : editorial ? (
        <EditorialPageBanner title={page.title} image={banner} media={page.bannerMedia} />
      ) : banner ? (
        <Box
          component="header"
          sx={{
            minHeight: { xs: 200, md: 350 },
            position: 'relative',
            isolation: 'isolate',
            display: 'flex',
            alignItems: 'center',
            mb: 4,
            '&::before': {
              content: '""',
              pointerEvents: 'none',
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: -1,
              bgcolor: 'rgba(0,0,0,0.4)',
            },
          }}
        >
          <Box component="img" src={banner} {...getImageText(page.bannerMedia)}
            sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: -2 }} />
          <Container sx={{ position: 'relative', zIndex: 1, color: 'white', py: 3 }}>
            {breadcrumbs}
            <Typography variant="h2" component="h1" fontWeight={700} sx={{ overflowWrap: 'anywhere' }}>
              {page.title}
            </Typography>
          </Container>
        </Box>
      ) : (
        <Container component="header" sx={{ mt: 4 }}>
          {breadcrumbs}
          <Typography variant="h3" component="h1" fontWeight={700} gutterBottom>
            {page.title}
          </Typography>
        </Container>
      )}

      {/* Content Section */}
      <Container sx={{ pb: 8 }}>
        <Paper elevation={0} sx={{ p: { xs: 0, md: 4 }, bgcolor: 'transparent' }}>
          <Box
            className="page-content"
            sx={{
              '& h2': { mt: 4, mb: 2, fontWeight: 700 },
              '& h3': { mt: 3, mb: 1.5, fontWeight: 600 },
              '& p': { mb: 2, lineHeight: 1.7 },
              '& ul, & ol': { mb: 2, pl: 4 },
              '& li': { mb: 1 },
              '& img': { maxWidth: '100%', height: 'auto', borderRadius: 2 },
            }}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(page.content || '') }}
          />
        </Paper>
      </Container>
    </Box>
  );
};

export default StaticPageView;
