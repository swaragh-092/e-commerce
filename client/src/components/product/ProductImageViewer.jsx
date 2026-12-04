import { useRef } from 'react';
import { Box, Dialog, IconButton, Typography, useMediaQuery } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { getImageText, onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';

const controlStyle = {
  color: '#fff',
  bgcolor: 'rgb(0 0 0 / 55%)',
  width: 44,
  height: 44,
  borderRadius: 1,
  touchAction: 'manipulation',
  '&:hover': { bgcolor: 'rgb(0 0 0 / 80%)' },
  '&.Mui-focusVisible': { outline: '2px solid #fff', outlineOffset: 2 },
};

const arrowStyle = {
  ...controlStyle,
  position: 'absolute',
  top: '50%',
  transform: 'translateY(-50%)',
};

export default function ProductImageViewer({ open, images, selectedUrl, onSelect, onClose, productName }) {
  const touchStart = useRef(null);
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const index = Math.max(0, images.findIndex(({ url }) => url === selectedUrl));
  const image = images[index];
  const canNavigate = images.length > 1;
  const changeImage = (step) => onSelect(images[(index + step + images.length) % images.length].url);

  const handleKeyDown = (event) => {
    if (!canNavigate || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
    event.preventDefault();
    changeImage(event.key === 'ArrowLeft' ? -1 : 1);
  };

  const handleTouchStart = (event) => {
    const touch = event.touches[0];
    touchStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const handleTouchEnd = (event) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!canNavigate || !start || event.touches.length || !event.changedTouches.length) return;
    const { clientX, clientY } = event.changedTouches[0];
    const distance = clientX - start.x;
    if (Math.abs(distance) >= 45 && Math.abs(distance) > Math.abs(clientY - start.y) * 1.4) {
      changeImage(distance < 0 ? 1 : -1);
    }
  };

  return (
    <Dialog
      open={open && Boolean(image)}
      onClose={onClose}
      onKeyDown={handleKeyDown}
      fullScreen
      transitionDuration={reduceMotion ? 0 : undefined}
      BackdropProps={{ sx: { bgcolor: 'rgb(0 0 0 / 81%)' } }}
      PaperProps={{
        'aria-label': `${productName || 'Product'} image gallery`,
        'aria-labelledby': undefined,
        sx: {
          bgcolor: 'transparent',
          backgroundImage: 'none',
          boxShadow: 'none',
          overflow: 'hidden',
          display: 'grid',
          gridTemplateRows: 'auto minmax(0, 1fr)',
        },
      }}
    >
      <Box sx={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        pt: 'env(safe-area-inset-top, 0px)',
        pl: 'max(12px, env(safe-area-inset-left, 0px))',
        pr: 'max(6px, env(safe-area-inset-right, 0px))',
        color: '#fff', bgcolor: 'rgb(0 0 0 / 20%)',
      }}>
        <Typography component="div" variant="body2" role="status" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {image && `${index + 1} / ${images.length}`}
        </Typography>
        <IconButton autoFocus aria-label="Close full image" onClick={onClose} sx={controlStyle}>
          <CloseRoundedIcon fontSize="small" />
        </IconButton>
      </Box>
      <Box sx={{ position: 'relative', minHeight: 0, minWidth: 0 }}>
        <Box
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => { touchStart.current = null; }}
          sx={{
            height: '100%',
            boxSizing: 'border-box',
            px: { xs: 0, sm: canNavigate ? 8 : 2 },
            pb: 'max(10px, env(safe-area-inset-bottom, 0px))',
            touchAction: 'pan-y pinch-zoom',
          }}
        >
          {image && <Box
            key={image.url}
            component="img"
            src={image.url}
            {...getImageText(image, productName || 'Product image')}
            draggable={false}
            onError={onImageError(PLACEHOLDER_PRODUCT)}
            sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'contain' }}
          />}
        </Box>
        {canNavigate && <>
          <IconButton aria-label="Previous image" onClick={() => changeImage(-1)} sx={{ ...arrowStyle, left: 'max(6px, env(safe-area-inset-left, 0px))' }}>
            <ArrowBackIcon fontSize="small" />
          </IconButton>
          <IconButton aria-label="Next image" onClick={() => changeImage(1)} sx={{ ...arrowStyle, right: 'max(6px, env(safe-area-inset-right, 0px))' }}>
            <ArrowForwardIcon fontSize="small" />
          </IconButton>
        </>}
      </Box>
    </Dialog>
  );
}
