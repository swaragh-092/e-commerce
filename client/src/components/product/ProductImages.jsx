import { useCallback, useEffect, useState } from 'react';
import { Box, CardMedia, Grid } from '@mui/material';
import OpenInFullRoundedIcon from '@mui/icons-material/OpenInFullRounded';
import { getImageText, getMediaUrl, onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';
import ProductImageViewer from './ProductImageViewer';

function followImagePointer(event) {
  if (event.pointerType !== 'mouse') return;
  const frame = event.currentTarget;
  const { left, top, width, height } = frame.getBoundingClientRect();
  frame.style.setProperty('--product-zoom-x', `${(event.clientX - left) / width * 100}%`);
  frame.style.setProperty('--product-zoom-y', `${(event.clientY - top) / height * 100}%`);
  frame.setAttribute('data-zooming', '');
}

function resetImageZoom(event) {
  event.currentTarget.removeAttribute('data-zooming');
}

const ProductImages = ({ images, variantImages = [], variantMedia, selectedVariantId, thumbnailAlignment = 'horizontal', productName, mediaFit = 'contain', wideGallery = false }) => {
  const imageKey = (img) => img.id || img.mediaId || img.media?.id || img.url;
  const isVertical = thumbnailAlignment === 'vertical';
  const cover = mediaFit === 'cover';
  const thumbnailSize = isVertical ? 64 : 74;

  // Global product images should always remain visible for every selected variant.
  const productImages = [...(images || [])];
  const globalImages = productImages
    .filter((img) => !img.variantId)
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    .map((img) => ({ ...img, scope: 'global', url: getMediaUrl(img.url || img.media?.url) || PLACEHOLDER_PRODUCT }));

  const productLevelVariantImages = selectedVariantId
    ? productImages.filter((img) => img.variantId === selectedVariantId)
    : [];
  const rawVariantImages = variantImages?.length ? variantImages : productLevelVariantImages.length
    ? productLevelVariantImages : variantMedia?.url ? [variantMedia] : [];
  const selectedVariantImages = [...rawVariantImages]
    .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
    .map((img) => ({ ...img, scope: 'variant', url: getMediaUrl(img.url || img.media?.url) || PLACEHOLDER_PRODUCT }));
  const sortedImages = [...globalImages, ...selectedVariantImages]
    .filter((img, index, allImages) => allImages.findIndex((candidate) => imageKey(candidate) === imageKey(img)) === index);
  const showThumbnails = sortedImages.length > (cover ? 1 : 0);
  
  const variantDisplayImage = selectedVariantImages.find((i) => i.isPrimary) || selectedVariantImages[0];
  const globalDisplayImage = globalImages.find((i) => i.isPrimary) || globalImages[0];
  const primaryImage = variantDisplayImage || globalDisplayImage || sortedImages[0];
  const defaultImage = primaryImage?.url || PLACEHOLDER_PRODUCT;

  const [selectedImage, setSelectedImage] = useState(defaultImage);
  const [failedImage, setFailedImage] = useState(null);
  const [viewerImage, setViewerImage] = useState(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const canPreview = selectedImage !== PLACEHOLDER_PRODUCT && selectedImage !== failedImage;
  const displayedImage = canPreview ? selectedImage : PLACEHOLDER_PRODUCT;
  const activeImage = canPreview ? sortedImages.find((image) => image.url === displayedImage) : null;
  const fallbackAlt = productName || 'Product image';
  const viewerImages = sortedImages.filter(({ url }, index) => url !== PLACEHOLDER_PRODUCT && url !== failedImage
    && index === sortedImages.findIndex((image) => image.url === url));

  useEffect(() => {
    setSelectedImage(defaultImage);
    setViewerOpen(false);
  }, [defaultImage, selectedVariantId]);

  const handleThumbnailKeyDown = useCallback((event, url) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      setSelectedImage(url);
    }
  }, []);

  return (
    <Box
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: { xs: 'column', md: isVertical ? 'row' : 'column' },
        gap: { xs: 1.25, md: isVertical ? 1.5 : 1.25 },
        alignItems: { xs: 'stretch', md: isVertical ? 'flex-start' : 'stretch' },
      }}
    >
      {showThumbnails && isVertical && (
        <Box
          sx={{
            order: { xs: 2, md: 1 },
            display: 'flex',
            flexDirection: { xs: 'row', md: 'column' },
            gap: 1,
            overflowX: { xs: 'auto', md: 'visible' },
            overflowY: { xs: 'visible', md: 'auto' },
            maxHeight: { md: 560 },
            pr: { md: 0.25 },
            pb: { xs: 0.5, md: 0 },
          }}
        >
          {sortedImages.map((img) => (
            <Box
              key={`${img.scope}-${img.id || img.url}`}
              onClick={() => setSelectedImage(img.url)}
              role="button"
              tabIndex={0}
              aria-label={`View ${productName || 'product'} image`}
              aria-pressed={selectedImage === img.url}
              onKeyDown={(e) => handleThumbnailKeyDown(e, img.url)}
              sx={{
                width: thumbnailSize,
                height: thumbnailSize,
                flex: '0 0 auto',
                position: 'relative',
                cursor: 'pointer',
                border: selectedImage === img.url ? '2px solid' : '1px solid',
                borderColor: selectedImage === img.url ? 'primary.main' : 'divider',
                borderRadius: 1,
                overflow: 'hidden',
                backgroundColor: 'action.hover',
                boxShadow: selectedImage === img.url ? '0 0 0 3px rgba(108, 99, 255, 0.16)' : 'none',
              }}
            >
              <CardMedia
                component="img"
                image={img.url}
                {...getImageText(img, fallbackAlt)}
                loading="lazy"
                decoding="async"
                onError={onImageError(PLACEHOLDER_PRODUCT)}
                sx={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                }}
              />
            </Box>
          ))}
        </Box>
      )}
      <Box
        component={canPreview ? 'button' : 'div'}
        {...(canPreview && {
          type: 'button',
          'aria-label': 'View full product image',
          'aria-haspopup': 'dialog',
          onPointerEnter: followImagePointer,
          onPointerMove: followImagePointer,
          onPointerLeave: resetImageZoom,
          onPointerCancel: resetImageZoom,
          onClick: (event) => {
            resetImageZoom(event);
            setViewerImage(selectedImage);
            setViewerOpen(true);
          },
        })}
        sx={{
          display: 'block',
          order: { xs: 1, md: isVertical ? 2 : 1 },
          flex: 1,
          width: '100%',
          p: 0,
          aspectRatio: wideGallery ? { xs: '1 / 1', md: '16 / 9' } : '1 / 1',
          minHeight: cover || wideGallery ? 0 : { xs: 320, sm: 460, md: 560 },
          position: 'relative',
          backgroundColor: 'background.paper',
          borderRadius: cover ? '16px' : 1.5,
          overflow: 'hidden',
          cursor: canPreview ? 'zoom-in' : undefined,
          touchAction: canPreview ? 'manipulation' : undefined,
          border: '1px solid',
          borderColor: 'divider',
          boxShadow: cover ? 'none' : '0 18px 48px rgba(15, 23, 42, 0.12)',
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 3 },
          '@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)': {
            '& img': {
              transition: 'transform 200ms ease-out',
              transformOrigin: 'var(--product-zoom-x, 50%) var(--product-zoom-y, 50%)',
            },
            '&[data-zooming]:hover img': { transform: 'scale(1.6)' },
          },
        }}
      >
        <CardMedia
          component="img"
          image={displayedImage}
          {...getImageText(activeImage, fallbackAlt)}
          loading="eager"
          fetchpriority="high"
          onError={canPreview ? () => setFailedImage(selectedImage) : undefined}
          sx={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: cover ? 'cover' : 'contain',
            p: cover ? 0 : { xs: 1, md: 2 },
          }}
        />
        {canPreview && <Box
          component="span"
          aria-hidden="true"
          sx={{
            display: 'grid',
            placeItems: 'center',
            position: 'absolute',
            insetBlockStart: { xs: 10, md: 14 },
            insetInlineEnd: { xs: 10, md: 14 },
            width: 36,
            height: 36,
            borderRadius: '50%',
            border: '1px solid rgb(255 255 255 / 24%)',
            bgcolor: 'rgb(12 22 27 / 74%)',
            color: '#fff',
            pointerEvents: 'none',
          }}
        >
          <OpenInFullRoundedIcon fontSize="small" />
        </Box>}
      </Box>
      {showThumbnails && !isVertical && (
        <Grid container spacing={1} sx={{ order: 2 }}>
          {sortedImages.map((img) => (
            <Grid item key={`${img.scope}-${img.id || img.url}`}>
              <Box
                onClick={() => setSelectedImage(img.url)}
                role="button"
                tabIndex={0}
                aria-label={`View ${productName || 'product'} image`}
                aria-pressed={selectedImage === img.url}
                onKeyDown={(e) => handleThumbnailKeyDown(e, img.url)}
                sx={{
                  width: { xs: 68, sm: thumbnailSize, md: thumbnailSize },
                  height: { xs: 68, sm: thumbnailSize, md: thumbnailSize },
                  position: 'relative',
                  cursor: 'pointer',
                  border: selectedImage === img.url ? '2px solid' : '1px solid',
                  borderColor: selectedImage === img.url ? 'primary.main' : 'divider',
                  borderRadius: 1,
                  overflow: 'hidden',
                  backgroundColor: 'action.hover',
                  boxShadow: selectedImage === img.url ? '0 0 0 3px rgba(108, 99, 255, 0.16)' : 'none',
                }}
              >
                <CardMedia
                  component="img"
                  image={img.url}
                  {...getImageText(img, fallbackAlt)}
                loading="lazy"
                decoding="async"
                  sx={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                  }}
                />
              </Box>
            </Grid>
          ))}
        </Grid>
      )}
      <ProductImageViewer
        open={viewerOpen}
        images={viewerImages}
        productName={productName}
        selectedUrl={viewerImage}
        onSelect={setViewerImage}
        onClose={() => setViewerOpen(false)}
      />
    </Box>
  );
};

export default ProductImages;
