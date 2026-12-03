import React, { useRef } from 'react';
import {
  Box, Typography, Button, Grid, Skeleton, IconButton, alpha,
} from '@mui/material';
import { Link } from 'react-router-dom';
import ProductCard from './ProductCard';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useScrollState } from '../../hooks/useScrollState';

export const mobileProductCarousel = (compact, horizontalGap) => (theme) => ({
  [theme.breakpoints.down('sm')]: {
    flexWrap: 'nowrap',
    width: '100%',
    margin: 0,
    overflowX: 'auto',
    scrollSnapType: 'x proximity',
    columnGap: horizontalGap == null ? theme.spacing(compact ? 1 : 1.5) : `${horizontalGap}px`,
    paddingBottom: theme.spacing(1),
    '& > .MuiGrid-item': {
      flex: `0 0 min(100%, ${compact ? 170 : 210}px)`,
      maxWidth: '100%',
      padding: 0,
      scrollSnapAlign: 'start',
    },
  },
});

/**
 * ProductRow — reusable section component used on the homepage.
 */
const ProductRow = ({
  title,
  subtitle,
  viewAllLink,
  viewAllLabel = 'View All',
  products = [],
  loading = false,
  count = 4,
  layout = 'grid',
  compact = false,
  columnsDesktop,
  columnsMobile,
  columnsTablet,
  horizontalGap,
  verticalGap,
  mobileCarousel,
  align = 'left',
}) => {
  const scrollRef = useRef(null);
  const { canScrollLeft, canScrollRight } = useScrollState(scrollRef, [products, loading, layout], { delay: 100 });

  const scroll = (direction) => {
    if (scrollRef.current) {
      const { clientWidth } = scrollRef.current;
      const scrollAmount = direction === 'left' ? -clientWidth * 0.8 : clientWidth * 0.8;
      scrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  if (!loading && products.length === 0) return null;

  const carouselCardWidth = compact
    ? { xs: '170px', sm: '190px', md: '210px', lg: '220px' }
    : { xs: '210px', sm: '230px', md: '248px', lg: '260px' };
  const gridColumns = {
    xs: 12 / (columnsMobile || 2),
    sm: 12 / (columnsTablet || (compact ? 4 : 3)),
    md: columnsDesktop ? 12 / columnsDesktop : compact ? 2 : 3,
    lg: columnsDesktop ? 12 / columnsDesktop : compact ? 2 : 2.4,
  };
  const defaultGridGap = compact ? { xs: 1, md: 1.25 } : { xs: 1.5, md: 2 };

  const carouselStyles = {
    display: 'flex',
    gap: compact ? { xs: 1, md: 1.25 } : { xs: 1.5, md: 2 },
    overflowX: 'auto',
    pb: 2,
    alignItems: 'stretch',
    scrollBehavior: 'smooth',
    scrollbarWidth: 'none',
    msOverflowStyle: 'none',
    '&::-webkit-scrollbar': { display: 'none' },
  };

  const arrowButtonStyles = {
    position: 'absolute',
    top: '50%',
    transform: 'translateY(-50%)',
    zIndex: 2,
    bgcolor: 'background.paper',
    boxShadow: 3,
    '&:hover': { bgcolor: 'background.paper', boxShadow: 6 },
    width: 44,
    height: 44,
  };

  const getOverlayStyles = (theme) => ({
    '&::after': canScrollRight ? {
      content: '""',
      display: { xs: 'block', md: 'none' },
      position: 'absolute',
      top: 0,
      bottom: 0,
      right: 0,
      width: theme.spacing(4),
      background: `linear-gradient(to left, ${alpha(theme.palette.background.default, 0.95)}, transparent)`,
      pointerEvents: 'none',
      zIndex: 1,
    } : {},
  });

  return (
    <Box sx={{ mb: compact ? { xs: 3, md: 4 } : { xs: 4, md: 5 } }}>
      {/* Section header */}
      <Box sx={{
        display: 'flex',
        flexDirection: align === 'left' ? { xs: 'column', sm: 'row' } : 'column',
        justifyContent: 'space-between',
        alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : { xs: 'flex-start', sm: 'center' },
        gap: 2,
        mb: compact ? 1.5 : 2.25,
        textAlign: align,
        width: '100%',
      }}>
        <Box sx={{ width: align === 'left' ? 'auto' : '100%' }}>
          <Typography variant={compact ? 'h6' : 'h5'} fontWeight={800}>{title}</Typography>
          {subtitle && <Typography variant="body2" color="text.secondary">{subtitle}</Typography>}
        </Box>
        {viewAllLink && (
          <Button
            component={Link}
            to={viewAllLink}
            variant="outlined"
            size="small"
            endIcon={<ArrowForwardIcon />}
            sx={{
              bgcolor: 'background.paper',
              '&:hover': {
                bgcolor: 'primary.light',
                color: 'primary.dark',
              },
            }}
          >
            {viewAllLabel}
          </Button>
        )}
      </Box>

      {/* Product content */}
      {layout === 'carousel' ? (
        <Box sx={(theme) => ({ 
          position: 'relative', 
          mx: { xs: 0, md: -1 },
          ...getOverlayStyles(theme)
        })}>
          {/* Previous Button (Fades in when moved) */}
          {canScrollLeft && (
            <IconButton
              onClick={() => scroll('left')}
              aria-label="Scroll left"
              sx={{ ...arrowButtonStyles, left: -22, display: { xs: 'none', md: 'flex' } }}
            >
              <ChevronLeftIcon />
            </IconButton>
          )}

          {/* Next Button (Fades in when there is content to the right) */}
          {canScrollRight && (
            <IconButton
              onClick={() => scroll('right')}
              aria-label="Scroll right"
              sx={{ ...arrowButtonStyles, right: -22, display: { xs: 'none', md: 'flex' } }}
            >
              <ChevronRightIcon />
            </IconButton>
          )}

          <Box ref={scrollRef} sx={carouselStyles}>
            {loading
              ? Array.from({ length: count }).map((_, i) => (
                <Box key={i} sx={{ width: carouselCardWidth, flexShrink: 0, display: 'flex' }}>
                  <Box sx={{ width: '100%', display: 'flex', flexDirection: 'column' }}>
                    <Box sx={{ position: 'relative', aspectRatio: compact ? '1 / 1' : '4 / 3.2', mb: 1, bgcolor: 'action.hover', borderRadius: 2 }}>
                      <Skeleton variant="rectangular" sx={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', borderRadius: 2 }} />
                    </Box>
                    <Skeleton width="80%" />
                    <Skeleton width="60%" />
                  </Box>
                </Box>
              ))
              : products.map((product) => (
                <Box key={product.id} sx={{ width: carouselCardWidth, flexShrink: 0, display: 'flex' }}>
                  <ProductCard product={product} compact={compact} />
                </Box>
              ))
            }
          </Box>
        </Box>
      ) : (
        <Grid container
          sx={mobileCarousel ? mobileProductCarousel(compact, horizontalGap) : undefined}
          columnSpacing={horizontalGap == null ? defaultGridGap : horizontalGap && `${horizontalGap}px`}
          rowSpacing={verticalGap == null ? defaultGridGap : verticalGap && `${verticalGap}px`}>
          {loading
            ? Array.from({ length: count }).map((_, i) => (
              <Grid item {...gridColumns} key={i}>
                <Box sx={{ aspectRatio: compact ? '1 / 1' : '4 / 3.2', mb: compact ? 1 : 1.5, bgcolor: 'action.hover', borderRadius: 2 }}>
                  <Skeleton variant="rectangular" sx={{ width: '100%', height: '100%', borderRadius: 2 }} />
                </Box>
                <Skeleton width="80%" />
                <Skeleton width="60%" />
              </Grid>
            ))
            : products.map((product) => (
              <Grid item {...gridColumns} key={product.id} sx={{ display: 'flex' }}>
                <ProductCard product={product} compact={compact} />
              </Grid>
            ))
          }
        </Grid>
      )}
    </Box>
  );
};

export default ProductRow;
