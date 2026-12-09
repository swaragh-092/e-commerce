import { useLayoutEffect, useRef } from 'react';
import { Grid } from '@mui/material';
import { useSettings } from '../../hooks/useSettings';

export default function ProductFilterSidebar({ md, lg, children }) {
    const sidebarRef = useRef(null);
    const { settings } = useSettings();
    const stickyTop = settings?.nav?.sticky === false ? '16px' : 'calc(var(--editorial-header-height, 74px) + 16px)';

    useLayoutEffect(() => {
        const sidebar = sidebarRef.current;
        let previousTop;
        const updateTop = () => {
            // The catalogue banner can put the sidebar below its sticky position at first.
            const top = Math.max(0, Math.ceil(sidebar.getBoundingClientRect().top));
            if (top === previousTop) return;
            previousTop = top;
            sidebar.style.setProperty('--filter-viewport-top', `${top}px`);
        };

        const updateScrollBoundary = () => {
            sidebar.style.overscrollBehaviorY = sidebar.scrollHeight > sidebar.clientHeight ? 'contain' : 'auto';
        };
        const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
            updateTop();
            updateScrollBoundary();
        }) : null;
        observer?.observe(sidebar.parentElement);
        observer?.observe(sidebar);
        if (sidebar.firstElementChild) observer?.observe(sidebar.firstElementChild);
        window.addEventListener('scroll', updateTop, { passive: true });
        window.addEventListener('resize', updateTop);
        updateTop();
        updateScrollBoundary();

        return () => {
            observer?.disconnect();
            window.removeEventListener('scroll', updateTop);
            window.removeEventListener('resize', updateTop);
        };
    }, [stickyTop]);

    return (
        <Grid
            ref={sidebarRef}
            item
            md={md}
            lg={lg}
            component="aside"
            aria-label="Product filters"
            tabIndex={0}
            sx={{
                position: 'sticky',
                top: stickyTop,
                alignSelf: 'flex-start',
                maxHeight: `max(0px, calc(100dvh - var(--filter-viewport-top, ${stickyTop}) - 16px))`,
                overflowY: 'auto',
                scrollbarWidth: 'thin',
                pr: 1,
            }}
        >
            {children}
        </Grid>
    );
}
