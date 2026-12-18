import { useLayoutEffect, useRef } from 'react';
import { Box } from '@mui/material';

export default function VariantScrollRegion({ label, maxHeight, children }) {
  const regionRef = useRef(null);

  useLayoutEffect(() => {
    const region = regionRef.current;
    // Containing overscroll on a list that fits would block normal page scrolling.
    const updateBoundary = () => {
      region.style.overscrollBehaviorY = region.scrollHeight > region.clientHeight ? 'contain' : 'auto';
    };
    updateBoundary();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateBoundary);
    observer.observe(region);
    observer.observe(region.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <Box ref={regionRef} role="region" aria-label={label} tabIndex={0} sx={{ maxHeight, overflow: 'auto' }}>
      {children}
    </Box>
  );
}
