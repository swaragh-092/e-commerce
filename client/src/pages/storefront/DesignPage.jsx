import { Box, Container, Typography } from '@mui/material';
import { TemplateBlocks } from '../../components/storefront/TemplateBlocks';
import EditorialPageBanner from '../../components/storefront/EditorialPageBanner';
import PageSEO from '../../components/common/PageSEO';
import { getStorefrontHref, PAGE_BANNER_SELECTION } from '../../utils/storefrontDesign';

export default function DesignPage({ page, document }) {
  const cover = getStorefrontHref(page.coverImage);
  const editorial = page.coverStyle === 'editorial';
  return (
    <Box component="article" className={editorial ? 'editorial-page' : undefined}>
      <PageSEO title={page.title} description={page.description} image={cover} type="page" />
      {editorial ? <EditorialPageBanner title={page.coverTitle || page.title} image={cover} breadcrumbs={[{ label: page.title }]}
        designBlockId={PAGE_BANNER_SELECTION} /> : <Box component="header" data-store-template-block={PAGE_BANNER_SELECTION}
        data-store-template-region="body" sx={{
        bgcolor: cover ? '#152521' : 'background.paper', color: cover ? '#fff' : 'text.primary',
        position: 'relative', isolation: 'isolate', display: 'flex', alignItems: 'end',
        borderBottom: 1, borderColor: 'divider', py: { xs: 4, md: 6 },
        ...(cover && { minHeight: { xs: 200, md: 320 } }),
      }}>
        {cover && <>
          <Box component="img" src={cover} alt="" fetchPriority="high"
            sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', zIndex: -2 }} />
          <Box aria-hidden sx={{ position: 'absolute', inset: 0, zIndex: -1, background: 'linear-gradient(transparent, rgba(0,0,0,.7))' }} />
        </>}
        <Container maxWidth="lg">
          <Typography component="h1" variant="h3" sx={{ fontSize: { xs: '2rem', md: '3rem' } }}>{page.coverTitle || page.title}</Typography>
        </Container>
      </Box>}
      <TemplateBlocks blocks={page.blocks} document={document} region="body" />
    </Box>
  );
}
