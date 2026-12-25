import { useLayoutEffect, useRef } from 'react';
import { Grid } from '@mui/material';
import { useSettings } from '../../hooks/useSettings';

export default function ProductFilterSidebar({ md, lg, sticky = true, children }) {
    const sidebarRef = useRef(null);
    const { settings } = useSettings();
    const stickyTop = settings?.nav?.sticky === false ? '16px' : 'calc(var(--editorial-header-height, 74px) + 16px)';

    useLayoutEffect(() => {
        if (!sticky) return undefined;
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
            sidebar.style.removeProperty('--filter-viewport-top');
            sidebar.style.removeProperty('overscroll-behavior-y');
            window.removeEventListener('scroll', updateTop);
            window.removeEventListener('resize', updateTop);
        };
    }, [sticky, stickyTop]);

    return (
        <Grid
            ref={sidebarRef}
            item
            md={md}
            lg={lg}
            component="aside"
            aria-label="Product filters"
            tabIndex={sticky ? 0 : undefined}
            sx={{
                alignSelf: 'flex-start',
                ...(sticky && {
                    position: 'sticky',
                    top: stickyTop,
                    maxHeight: `max(0px, calc(100dvh - var(--filter-viewport-top, ${stickyTop}) - 16px))`,
                    overflowY: 'auto',
                    scrollbarWidth: 'thin',
                }),
                pr: 1,
            }}
        >
            {children}
        </Grid>
    );
}
