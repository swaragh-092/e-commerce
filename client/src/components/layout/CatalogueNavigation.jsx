import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Link as RouterLink, useLocation } from 'react-router-dom';
import { isExternalUrl } from '../../utils/urls';

function CatalogueLink({ item, className, onNavigate }) {
  const location = useLocation();
  if (!item.url) return <span className={className}>{item.label}</span>;
  const external = isExternalUrl(item.url);
  const [pathname, search] = item.url.split('?');
  const category = new URLSearchParams(search).get('category');
  const active = !external && pathname === location.pathname &&
    category === new URLSearchParams(location.search).get('category');
  const Component = external ? 'a' : RouterLink;
  return (
    <Component {...(external ? { href: item.url } : { to: item.url })} className={className}
      aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      {item.label}
    </Component>
  );
}

function CategoryEntries({ items, onNavigate }) {
  return items.map((item) => (
    <li key={item.id}>
      <CatalogueLink item={item} onNavigate={onNavigate} />
      {!!item.children?.length && (
        <ul className="catalogue-mega-nested"><CategoryEntries items={item.children} onNavigate={onNavigate} /></ul>
      )}
    </li>
  ));
}

function CategoryColumn({ group, limit, onNavigate }) {
  const children = group.children || [];
  const more = group.targetType === 'category' && limit != null && children.length > limit;
  const visible = more ? children.slice(0, limit) : children;
  return (
    <div className="catalogue-mega-column">
      <CatalogueLink item={group} className="catalogue-mega-heading" onNavigate={onNavigate} />
      {!!visible.length && <ul className="catalogue-mega-entries">
        <CategoryEntries items={visible} onNavigate={onNavigate} />
        {more && <li><RouterLink to={group.url} className="catalogue-mega-more"
          aria-label={`View all ${group.label}`} onClick={onNavigate}>View all →</RouterLink></li>}
      </ul>}
    </div>
  );
}

export function DesktopCatalogueMenu({ item, linkStyles }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  const panelId = useId();
  const root = useRef(null);
  const panel = useRef(null);
  const toggle = useRef(null);
  const focusOnOpen = useRef(false);
  // Keep the last row close in size to the first, without reordering categories.
  const rows = Math.ceil(item.children.length / item.menuColumns);
  const columns = Math.ceil(item.children.length / rows);
  const triggerStyles = { ...linkStyles, '&:hover': { color: '#fff', bgcolor: 'rgba(255,255,255,0.12)' } };

  useEffect(() => { setOpen(false); }, [location.key]);
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event) => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    if (panel.current) panel.current.scrollTop = 0;
    if (focusOnOpen.current) {
      panel.current?.querySelector('a[href]')?.focus();
      focusOnOpen.current = false;
    }
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);

  return (
    <div ref={root} className={`catalogue-mega-trigger${columns === 1 ? ' catalogue-mega-trigger--single' : ''}`}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') setOpen(true); }}
      onPointerLeave={(event) => {
        if (event.pointerType === 'mouse' && !event.currentTarget.contains(document.activeElement)) setOpen(false);
      }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation();
          setOpen(false);
          toggle.current?.focus();
        } else if (event.key === 'ArrowDown' && !panel.current?.contains(event.target)) {
          event.preventDefault();
          if (open) panel.current?.querySelector('a[href]')?.focus();
          else {
            focusOnOpen.current = true;
            setOpen(true);
          }
        }
      }}>
      {item.url && (
        <Button component={RouterLink} to={item.url} sx={triggerStyles} onClick={() => setOpen(false)}
          aria-current={location.pathname === item.url && !location.search ? 'page' : undefined}>
          {item.label}
        </Button>
      )}
      <Button ref={toggle} type="button" aria-label={`Open ${item.label} menu`} aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((value) => !value)} sx={{ ...triggerStyles, ...(item.url && { p: 0, minWidth: 16 }) }}>
        {item.url ? <ExpandMoreIcon sx={{ fontSize: 14 }} /> : item.label}
      </Button>
      <div ref={panel} id={panelId} hidden={!open} className="catalogue-mega-panel" style={{ '--catalogue-menu-columns': columns }}>
        {item.children.map((group) => <CategoryColumn key={group.id} group={group} limit={item.menuItemLimit}
          onNavigate={() => setOpen(false)} />)}
      </div>
    </div>
  );
}

