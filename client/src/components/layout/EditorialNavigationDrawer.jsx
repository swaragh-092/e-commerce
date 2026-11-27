import { useEffect, useRef, useState } from 'react';
import { Box, Drawer, useMediaQuery, useTheme } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import { useLocation } from 'react-router-dom';
import { catalogueMenuPageSize } from '../../utils/menuPagination';
import CategoryIcon from '../common/CategoryIcon';
import MenuChildrenMore from './MenuChildrenMore';
import StoreHeaderLogo from './StoreHeaderLogo';

const homeLink = { id: 'drawer-home', label: 'Home', url: '/' };
const hasChildren = (item) => Boolean(item.children?.length || item.childrenPagination?.hasMore);

function isActiveLink(item, location) {
  if (item.targetType === 'none' || !item.url?.startsWith('/') || item.url.startsWith('//')) return false;
  const target = new URL(item.url, 'http://localhost');
  const path = target.pathname.replace(/\/$/, '') || '/';
  if (path !== location.pathname && (path === '/' || !location.pathname.startsWith(`${path}/`))) return false;
  const search = new URLSearchParams(location.search);
  return [...target.searchParams].every(([key, value]) => search.get(key) === value);
}

export default function EditorialNavigationDrawer({ id, items, logo, storeName, primaryColor, surfaceColor, textColor, onClose,
  getLinkProps, isNavigableItem, onChildrenLoaded }) {
  const location = useLocation();
  const { breakpoints } = useTheme();
  const desktop = useMediaQuery(breakpoints.up('lg'));
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [path, setPath] = useState([]);
  const [catalogueLimits, setCatalogueLimits] = useState({});
  const scroller = useRef(null);
  const backButton = useRef(null);
  const returnFocusId = useRef(null);
  const firstRevealedId = useRef(null);
  let level = items;
  let parent;
  let depth = 0;
  let catalogueBranch = false;
  for (const branchId of path) {
    const branch = level.find((item) => item.id === branchId && hasChildren(item));
    if (!branch) break;
    parent = branch;
    level = branch.children || [];
    catalogueBranch ||= branch.catalogue === true;
    depth += 1;
  }
  const showHome = !parent && level.length > 0 && !level.some((item) => item.url === '/' && isNavigableItem(item));
  const rows = showHome ? [homeLink, ...level] : level;
  const visibleLimit = catalogueBranch ? catalogueLimits[parent.id] || catalogueMenuPageSize : rows.length;

  useEffect(() => {
    if (desktop) onClose();
  }, [desktop, onClose]);

  useEffect(() => {
    if (!scroller.current) return;
    scroller.current.scrollTop = 0;
    if (returnFocusId.current) {
      [...scroller.current.querySelectorAll('[data-drawer-branch]')]
        .find((element) => element.dataset.drawerBranch === returnFocusId.current)?.focus();
      returnFocusId.current = null;
    } else if (depth > 0) {
      backButton.current?.focus();
    }
  }, [path, depth]);

  useEffect(() => {
    if (!firstRevealedId.current || !scroller.current) return;
    const row = [...scroller.current.querySelectorAll('[data-drawer-item]')]
      .find((element) => element.dataset.drawerItem === firstRevealedId.current);
    row?.querySelector('a[href], button')?.focus();
    firstRevealedId.current = null;
  }, [catalogueLimits]);

  return (
    <Drawer anchor="left" open onClose={onClose} transitionDuration={reducedMotion ? 0 : undefined}
      PaperProps={{ id, className: 'editorial-mobile-drawer', role: 'dialog', 'aria-modal': true,
        'aria-label': parent?.label || 'Navigation menu', style: {
          '--drawer-accent': primaryColor,
          '--drawer-surface': surfaceColor,
          '--drawer-text': textColor,
        } }}>
      <div className="editorial-drawer-header">
        <StoreHeaderLogo src={logo} name={storeName} showName={false} />
        <button type="button" aria-label="Close navigation menu" autoFocus className="editorial-drawer-close" onClick={onClose}>
          <CloseIcon fontSize="small" />
        </button>
      </div>
      <nav ref={scroller} className="editorial-drawer-body" aria-label="Mobile navigation">
        {parent && <button type="button" ref={backButton} className="editorial-drawer-back" aria-label="Back to previous menu"
          onClick={() => {
            returnFocusId.current = parent.id;
            setPath(path.slice(0, depth - 1));
          }}>
          <ArrowBackIcon fontSize="small" />{parent.label}
        </button>}
        <ul className="editorial-drawer-list">
          {rows.slice(0, visibleLimit).map((item) => {
            const navigable = isNavigableItem(item);
            return (
              <li key={item.id} data-drawer-item={item.id}>
                <Box className="editorial-drawer-link" {...(navigable ? getLinkProps(item) : { component: 'span' })}
                  aria-current={isActiveLink(item, location) ? 'page' : undefined} onClick={navigable ? onClose : undefined}>
                  {item.icon && <CategoryIcon value={item.icon} size={20} />}{item.label}
                </Box>
                {hasChildren(item) && <button type="button" data-drawer-branch={item.id} className="editorial-drawer-next"
                  aria-label={`Open ${item.label} submenu`} onClick={() => setPath([...path.slice(0, depth), item.id])}>
                  <ArrowForwardIcon fontSize="small" />
                </button>}
              </li>
            );
          })}
          {rows.length > visibleLimit && <li>
            <button type="button" className="editorial-drawer-more" onClick={() => {
              firstRevealedId.current = rows[visibleLimit].id;
              setCatalogueLimits((previous) => ({ ...previous, [parent.id]: visibleLimit + catalogueMenuPageSize }));
            }}>Show more <ArrowForwardIcon fontSize="small" /></button>
          </li>}
          {parent?.childrenPagination?.hasMore && <li>
            <MenuChildrenMore key={parent.id} item={parent} onLoaded={onChildrenLoaded} sx={{ color: 'inherit', width: '100%', minHeight: 52 }} />
          </li>}
        </ul>
      </nav>
    </Drawer>
  );
}
