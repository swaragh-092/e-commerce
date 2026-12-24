import AdminAlertBell from '../components/admin/AdminAlertBell';
import React, { useState } from 'react';
import {
  Box,
  AppBar,
  Toolbar,
  Typography,
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Divider,
  Avatar,
  Tooltip,
  IconButton,
  useTheme,
  useMediaQuery,
  Collapse,
  TextField,
  InputAdornment,
  Badge,
  Menu,
  MenuItem,
  Popper,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import SearchIcon from '@mui/icons-material/Search';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { Outlet, Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import AdminSessionGuard from '../components/admin/AdminSessionGuard';
import DashboardIcon from '@mui/icons-material/Dashboard';
import InventoryIcon from '@mui/icons-material/Inventory';
import CategoryIcon from '@mui/icons-material/Category';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import PeopleIcon from '@mui/icons-material/People';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import StarIcon from '@mui/icons-material/Star';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import SettingsIcon from '@mui/icons-material/Settings';
import HistoryIcon from '@mui/icons-material/History';
import TuneIcon from '@mui/icons-material/Tune';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import StoreIcon from '@mui/icons-material/Storefront';
import ExitIcon from '@mui/icons-material/ExitToApp';
import DescriptionIcon from '@mui/icons-material/Description';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import PersonIcon from '@mui/icons-material/Person';
import PaymentIcon from '@mui/icons-material/Payment';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import PublicIcon from '@mui/icons-material/Public';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import ApiIcon from '@mui/icons-material/Api';
import MenuIcon from '@mui/icons-material/Menu';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import AnalyticsIcon from '@mui/icons-material/Analytics';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { useAuth } from '../hooks/useAuth';
import { useSettings, useMode } from '../hooks/useSettings';
import { isAdminMenuItemVisible } from '../utils/adminMenuVisibility';
import { PERMISSIONS } from '../utils/permissions';
import { UnitCatalogProvider } from '../context/UnitCatalogContext';

const drawerWidth = 240;
const slimDrawerWidth = 72;

// Items with a `feature` key are hidden when that feature is disabled in Settings.
// Items with a `mode: 'ecommerce'` key are hidden entirely in catalog mode.
const MENU_STRUCTURE = [
  { text: 'Dashboard', path: '/admin', icon: <DashboardIcon />, permission: PERMISSIONS.DASHBOARD_VIEW },
  { text: 'Analytics', path: '/admin/analytics', icon: <AnalyticsIcon />, permission: PERMISSIONS.DASHBOARD_VIEW, feature: 'analytics' },
  {
    title: 'Catalog',
    icon: <InventoryIcon />,
    items: [
      { text: 'Products', path: '/admin/products', icon: <InventoryIcon />, permission: PERMISSIONS.PRODUCTS_READ },
      { text: 'Trust cards', path: '/admin/trust-cards', icon: <CategoryIcon />, permission: PERMISSIONS.PRODUCTS_UPDATE },
      { text: 'Tags', path: '/admin/tags', icon: <LocalOfferIcon />, permissions: [PERMISSIONS.PRODUCTS_READ, PERMISSIONS.PRODUCTS_CREATE, PERMISSIONS.PRODUCTS_UPDATE] },
      { text: 'Categories', path: '/admin/categories', icon: <CategoryIcon />, permission: PERMISSIONS.CATEGORIES_READ },
      { text: 'Brands', path: '/admin/brands', icon: <LocalOfferIcon />, permissions: [PERMISSIONS.BRANDS_READ, PERMISSIONS.BRANDS_MANAGE, PERMISSIONS.PRODUCTS_READ] },
      { text: 'Attributes', path: '/admin/attributes', icon: <TuneIcon />, permission: PERMISSIONS.ATTRIBUTES_READ },
    ]
  },
  {
    title: 'Sales',
    icon: <ShoppingCartIcon />,
    items: [
      { text: 'Orders', path: '/admin/orders', icon: <ShoppingCartIcon />, feature: 'orders', permission: PERMISSIONS.ORDERS_READ },
      { text: 'Support', path: '/admin/support', icon: <HelpOutlineIcon />, permission: PERMISSIONS.SUPPORT_READ },
      { text: 'Enquiries', path: '/admin/enquiries', icon: <HelpOutlineIcon />, permission: PERMISSIONS.ENQUIRIES_READ },
      { text: 'Customers', path: '/admin/customers', icon: <PeopleIcon />, feature: 'customers', permission: PERMISSIONS.CUSTOMERS_READ },
      { text: 'Coupons', path: '/admin/coupons', icon: <LocalOfferIcon />, permission: PERMISSIONS.COUPONS_READ, mode: 'ecommerce' },
      { text: 'Sale Labels', path: '/admin/sale-labels', icon: <LocalOfferIcon />, permission: PERMISSIONS.SETTINGS_READ, mode: 'ecommerce' },
      { text: 'Reviews', path: '/admin/reviews', icon: <StarIcon />, permission: PERMISSIONS.REVIEWS_READ },
    ]
  },
  {
    title: 'Content',
    icon: <DescriptionIcon />,
    items: [
      { text: 'Media', path: '/admin/media', icon: <PhotoLibraryIcon />, permission: PERMISSIONS.MEDIA_READ },
      { text: 'Gallery', path: '/admin/gallery', feature: 'gallery', icon: <PhotoLibraryIcon />, permission: PERMISSIONS.GALLERY_READ },
      { text: 'Newsletter', path: '/admin/newsletter', feature: 'newsletter', icon: <MailOutlineIcon />, permissions: [PERMISSIONS.NEWSLETTER_READ, PERMISSIONS.NEWSLETTER_SUBSCRIBERS_READ] },
      { text: 'Pages', path: '/admin/pages', icon: <DescriptionIcon />, feature: 'pages', permission: PERMISSIONS.PAGES_READ },
      { text: 'Menu Builder', path: '/admin/menus', icon: <AccountTreeIcon />, permission: PERMISSIONS.MENUS_READ },
      { text: 'API Builder', path: '/admin/api-builder', icon: <ApiIcon />, feature: 'apiBuilder', permission: PERMISSIONS.API_BUILDER_READ },
      { text: 'SEO Overrides', path: '/admin/seo-overrides', icon: <PublicIcon />, feature: 'seo', permission: PERMISSIONS.SETTINGS_READ },
    ]
  },
  {
    title: 'Blogs',
    icon: <DescriptionIcon />,
    items: [
      { text: 'Posts', path: '/admin/blogs', feature: 'blogs', icon: <DescriptionIcon />, permission: PERMISSIONS.BLOGS_READ },
      { text: 'Categories', path: '/admin/blogs/categories', feature: 'blogs', icon: <CategoryIcon />, permission: PERMISSIONS.BLOGS_READ },
    ]
  },
  {
    title: 'Settings',
    icon: <SettingsIcon />,
    items: [
      { text: 'Platform Features', path: '/admin/features', icon: <AdminPanelSettingsIcon />, role: 'super_admin' },
      { text: 'Support Settings', path: '/admin/support-settings', icon: <SettingsIcon />, permission: PERMISSIONS.SETTINGS_MANAGE },
      { text: 'General', path: '/admin/settings', icon: <SettingsIcon />, permission: PERMISSIONS.SETTINGS_READ },
      { text: 'Store Templates', path: '/admin/themes', icon: <PhotoLibraryIcon />, feature: 'themes', permission: PERMISSIONS.SETTINGS_READ },
      { text: 'Store Designer', path: '/admin/store-designer', icon: <PhotoLibraryIcon />, feature: 'themes', permission: PERMISSIONS.SETTINGS_MANAGE, newTab: true },
      { text: 'Notifications', path: '/admin/email-templates', icon: <MailOutlineIcon />, permissions: [PERMISSIONS.SETTINGS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE] },
      { text: 'Digital Gift Cards', path: '/admin/gift-cards', icon: <PaymentIcon />, permission: PERMISSIONS.GIFT_CARDS_READ, mode: 'ecommerce' },
      { text: 'Payment Gateways', path: '/admin/payment-gateways', icon: <PaymentIcon />, feature: 'payments', permission: PERMISSIONS.SETTINGS_READ, mode: 'ecommerce' },
      { text: 'Shipping', path: '/admin/shipping', icon: <LocalShippingIcon />, feature: 'shipping', permission: PERMISSIONS.SETTINGS_MANAGE, mode: 'ecommerce' },
    ]
  },
  {
    title: 'Security',
    icon: <AdminPanelSettingsIcon />,
    items: [
      {
        text: 'Access Control',
        path: '/admin/access-control',
        icon: <AdminPanelSettingsIcon />,
        permissions: [
          PERMISSIONS.ROLES_READ,
          PERMISSIONS.ROLES_MANAGE,
          PERMISSIONS.SYSTEM_ROLES_MANAGE,
          PERMISSIONS.USERS_ASSIGN_ROLES,
        ],
      },
      { text: 'Audit Log', path: '/admin/audit-log', icon: <HistoryIcon />, permission: PERMISSIONS.AUDIT_READ },
    ]
  },
];

const MENU_PATHS = MENU_STRUCTURE.flatMap(item => item.items ? item.items.map(child => child.path) : [item.path]).filter(Boolean);
const matchesMenuPath = (path, pathname) =>
  path === '/admin' ? pathname === path : pathname === path || pathname.startsWith(`${path}/`);

const AdminLayout = () => {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [anchorEl, setAnchorEl] = useState(null);
  const [failedLogoSrc, setFailedLogoSrc] = useState(null);
  const [hoveredGroup, setHoveredGroup] = useState(null);
  const [openGroups, setOpenGroups] = useState({});
  const [searchQuery, setSearchQuery] = useState('');
  const [favorites, setFavorites] = useState(() => {
    const saved = localStorage.getItem('admin_sidebar_favorites');
    return saved ? JSON.parse(saved) : [];
  });
  const [groupOrder, setGroupOrder] = useState(() => {
    const saved = localStorage.getItem('admin_sidebar_group_order');
    return saved ? JSON.parse(saved) : MENU_STRUCTURE.filter(i => i.title).map(i => i.title);
  });

  const searchInputRef = React.useRef(null);
  const hoverCloseTimerRef = React.useRef(null);
  const dismissedGroupRef = React.useRef(null);

  const { logout, user, hasAnyPermission, hasPermission, hasRole } = useAuth();
  const location = useLocation();
  React.useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [location.pathname]);

  const navigate = useNavigate();
  const { settings, features, visibility } = useSettings();
  const logoSrc = settings?.logo?.main;
  const showLogo = Boolean(logoSrc && failedLogoSrc !== logoSrc);
  const appMode = useMode(); // 'ecommerce' | 'catalog'
  const isDesignerCanvasRoute = location.pathname.startsWith('/admin/store-designer');
  const navCollapsed = sidebarCollapsed;
  const desktopDrawerWidth = isDesignerCanvasRoute ? 0 : (navCollapsed ? slimDrawerWidth : drawerWidth);

  const handleDrawerToggle = () => {
    setMobileOpen(!mobileOpen);
  };

  const handleToggleCollapse = () => {
    setSidebarCollapsed(!sidebarCollapsed);
  };

  const handleGroupToggle = (title) => {
    setOpenGroups((prev) => {
      const isOpen = prev[title];
      return isOpen ? {} : { [title]: true };
    });
  };

  const openCollapsedGroup = (title, anchor) => {
    if (!navCollapsed || isMobile || dismissedGroupRef.current?.title === title) return;
    window.clearTimeout(hoverCloseTimerRef.current);
    setHoveredGroup({ title, anchor });
  };

  const scheduleCollapsedGroupClose = () => {
    window.clearTimeout(hoverCloseTimerRef.current);
    hoverCloseTimerRef.current = window.setTimeout(() => setHoveredGroup(null), 180);
  };

  const keepCollapsedGroupOpen = () => {
    window.clearTimeout(hoverCloseTimerRef.current);
  };

  const closeCollapsedGroup = (suppressHoverReopen = false) => {
    window.clearTimeout(hoverCloseTimerRef.current);
    if (suppressHoverReopen && hoveredGroup) {
      dismissedGroupRef.current = hoveredGroup;
    }
    setHoveredGroup(null);
  };

  React.useEffect(() => () => window.clearTimeout(hoverCloseTimerRef.current), []);

  React.useEffect(() => {
    const clearDismissedGroupAfterPointerLeaves = (event) => {
      const dismissedGroup = dismissedGroupRef.current;
      if (dismissedGroup && !dismissedGroup.anchor?.contains(event.target)) {
        dismissedGroupRef.current = null;
      }
    };

    document.addEventListener('pointermove', clearDismissedGroupAfterPointerLeaves);
    return () => document.removeEventListener('pointermove', clearDismissedGroupAfterPointerLeaves);
  }, []);

  React.useEffect(() => {
    window.clearTimeout(hoverCloseTimerRef.current);
    setHoveredGroup(null);
  }, [location.pathname, location.search]);

  const toggleFavorite = (e, path) => {
    e.preventDefault();
    e.stopPropagation();
    setFavorites(prev => {
      const next = prev.includes(path) ? prev.filter(p => p !== path) : [...prev, path];
      localStorage.setItem('admin_sidebar_favorites', JSON.stringify(next));
      return next;
    });
  };

  const onDragEnd = (result) => {
    if (!result.destination) return;
    const newOrder = Array.from(groupOrder);
    const [reorderedItem] = newOrder.splice(result.source.index, 1);
    newOrder.splice(result.destination.index, 0, reorderedItem);
    setGroupOrder(newOrder);
    localStorage.setItem('admin_sidebar_group_order', JSON.stringify(newOrder));
  };

  const isActive = (path) => {
    if (!matchesMenuPath(path, location.pathname)) return false;
    // Routes such as /admin/blogs/categories also start with /admin/blogs.
    // Select only the most specific menu item that matches the current path.
    return !MENU_PATHS.some(menuPath =>
      menuPath.length > path.length
      && menuPath.startsWith(`${path}/`)
      && matchesMenuPath(menuPath, location.pathname)
    );
  };

  // Keyboard shortcut for search (Ctrl + /)
  const [searchFocusTrigger, setSearchFocusTrigger] = React.useState(0);

  React.useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '/') {
        e.preventDefault();
        e.stopPropagation();
        setSidebarCollapsed(false);
        setSearchFocusTrigger((t) => t + 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  React.useEffect(() => {
    if (searchFocusTrigger > 0) {
      searchInputRef.current?.focus();
    }
  }, [searchFocusTrigger]);

  // Filter and check if group should be visible
  const isItemVisible = (item) => {
    if (!isAdminMenuItemVisible(item, {
      mode: appMode,
      features,
      visibility,
      hasPermission,
      hasAnyPermission,
      hasRole,
    })) return false;

    // Search query filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      const matchesText = item.text?.toLowerCase().includes(query);
      const matchesTitle = item.title?.toLowerCase().includes(query);
      const hasMatchingChild = item.items?.some(child => 
        child.text.toLowerCase().includes(query) && isItemVisible(child)
      );
      return matchesText || matchesTitle || hasMatchingChild;
    }

    return true;
  };

  // Automatically expand group containing the active item OR matching search
  React.useEffect(() => {
    let newOpenGroups = {};
    
    MENU_STRUCTURE.forEach(item => {
      if (item.items) {
        const hasActiveChild = item.items.some(child => isActive(child.path));
        const hasMatchingChild = searchQuery && item.items.some(child => 
          child.text.toLowerCase().includes(searchQuery.toLowerCase())
        );
        
        if (hasActiveChild || hasMatchingChild) {
          newOpenGroups[item.title] = true;
        }
      }
    });

    // If we found a group to open, set it. 
    // For search, we might want multiple open, so we only clear others if not searching.
    if (Object.keys(newOpenGroups).length > 0) {
      setOpenGroups(prev => {
        if (searchQuery) return { ...prev, ...newOpenGroups };
        return newOpenGroups; // Accordion behavior for navigation
      });
    }
  }, [location.pathname, searchQuery]);

  const renderMenuItem = (item, isNested = false, showLabelWhenCollapsed = false) => {
    if (!isItemVisible(item)) return null;

    const itemCollapsed = navCollapsed && !showLabelWhenCollapsed;
    const active = isActive(item.path);
    const isFavorited = favorites.includes(item.path);
    const isNewTab = Boolean(item.newTab || item.path === '/admin/store-designer');

    return (
      <ListItem 
        key={item.text} 
        disablePadding 
        sx={{ 
          position: 'relative', 
          px: 1,
          '&:hover .pin-action': { opacity: 1 }
        }}
      >
        {/* Professional Active Indicator Bar */}
        {active && !itemCollapsed && (
          <Box
            sx={{
              position: 'absolute',
              left: 4,
              top: '20%',
              bottom: '20%',
              width: 4,
              bgcolor: 'primary.main',
              borderRadius: 4,
              zIndex: 2,
              boxShadow: (theme) => `0 0 10px ${theme.palette.primary.main}40`,
            }}
          />
        )}
        <Tooltip title={itemCollapsed ? (isNewTab ? `${item.text} (opens in new tab)` : item.text) : ""} placement="right">
          <ListItemButton
            component={RouterLink}
            to={item.path}
            target={isNewTab ? '_blank' : undefined}
            rel={isNewTab ? 'noopener noreferrer' : undefined}
            selected={active}
            onClick={() => {
              if (isMobile) setMobileOpen(false);
              else if (navCollapsed) closeCollapsedGroup(true);
            }}
            sx={{
              borderRadius: isNested ? '9px' : '12px',
              mb: 0.5,
              py: isNested ? 0.75 : 1,
              pl: itemCollapsed ? (isNested ? 1.5 : 2.5) : 1.5,
              pr: itemCollapsed ? 0 : 4,
              justifyContent: itemCollapsed ? 'center' : 'initial',
              bgcolor: isNested ? 'background.paper' : 'transparent',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              '&:hover': {
                bgcolor: 'action.hover',
                '& .MuiListItemIcon-root': {
                  transform: 'translateX(3px)',
                  color: 'adminSelection.main',
                },
              },
              ...(isNested ? {
                '& .MuiListItemIcon-root': {
                  minWidth: 30,
                  color: active ? 'primary.main' : 'text.disabled',
                },
              } : {}),
              '&.Mui-selected': {
                bgcolor: 'action.selected',
                color: 'adminSelection.main',
                '& .MuiListItemIcon-root': { color: 'adminSelection.main', transform: 'scale(1.1)' },
                '& .MuiListItemText-primary': { color: 'adminSelection.main', fontWeight: 700 },
              },
            }}
          >
            <ListItemIcon sx={{ 
              minWidth: itemCollapsed ? 0 : 38,
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              color: active ? 'primary.main' : 'text.secondary',
              display: 'flex',
              justifyContent: 'center',
            }}>
              {item.icon}
            </ListItemIcon>
            {!itemCollapsed && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flex: 1, minWidth: 0 }}>
                <ListItemText 
                  primary={item.text} 
                  primaryTypographyProps={{ 
                    fontSize: 13, 
                    fontWeight: active ? 700 : 500,
                  }} 
                />
                {isNewTab && (
                  <OpenInNewIcon sx={{ fontSize: 13, color: 'text.disabled', opacity: 0.7, flexShrink: 0 }} />
                )}
              </Box>
            )}
            
            {/* Pin Toggle */}
            {!itemCollapsed && (
              <IconButton
                className="pin-action"
                size="small"
                onClick={(e) => toggleFavorite(e, item.path)}
                sx={{
                  position: 'absolute',
                  right: 8,
                  opacity: isFavorited ? 0.8 : 0,
                  transition: 'opacity 0.2s',
                  color: isFavorited ? 'primary.main' : 'text.disabled',
                  '&:hover': { color: 'primary.main' }
                }}
              >
                {isFavorited ? <PushPinIcon sx={{ fontSize: 14 }} /> : <PushPinOutlinedIcon sx={{ fontSize: 14 }} />}
              </IconButton>
            )}
          </ListItemButton>
        </Tooltip>
      </ListItem>
    );
  };

  const renderMenuSection = (section, draggableProps = {}, dragHandleProps = {}) => {
    if (section.items) {
      const visibleItems = section.items.filter(isItemVisible);
      if (visibleItems.length === 0) return null;

      const isOpen = openGroups[section.title];

      return (
        <React.Fragment key={section.title}>
          <ListItem disablePadding {...draggableProps} sx={{ mb: 0.5 }}>
            <Tooltip title={navCollapsed && !hoveredGroup ? section.title : ""} placement="right">
              <ListItemButton
                onClick={(event) => {
                  if (navCollapsed && !isMobile) {
                    openCollapsedGroup(section.title, event.currentTarget);
                    return;
                  }
                  handleGroupToggle(section.title);
                }}
                onMouseEnter={(event) => openCollapsedGroup(section.title, event.currentTarget)}
                onMouseLeave={scheduleCollapsedGroupClose}
                onFocus={(event) => {
                  dismissedGroupRef.current = null;
                  openCollapsedGroup(section.title, event.currentTarget);
                }}
                sx={{
                  mx: 1,
                  pl: navCollapsed ? undefined : 1,
                  borderRadius: 2,
                  justifyContent: navCollapsed ? 'center' : 'initial',
                  '&:hover .drag-handle': { opacity: 0.5 }
                }}
              >
                {!navCollapsed && (
                  <Box 
                    className="drag-handle" 
                    {...dragHandleProps} 
                    sx={{ 
                      mr: 1, 
                      opacity: 0, 
                      transition: 'opacity 0.2s',
                      display: 'flex',
                      cursor: 'grab',
                      '&:active': { cursor: 'grabbing' }
                    }}
                  >
                    <DragIndicatorIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
                  </Box>
                )}
                <ListItemIcon sx={{ 
                  minWidth: navCollapsed ? 0 : 30, 
                  transition: 'all 0.3s ease',
                  transform: isOpen ? 'scale(1.1)' : 'none',
                  color: isOpen ? 'primary.main' : 'inherit',
                }}>
                  {section.icon}
                </ListItemIcon>
                {!navCollapsed && (
                  <>
                    <ListItemText 
                      primary={section.title} 
                      primaryTypographyProps={{ 
                        fontSize: 11, 
                        fontWeight: 700, 
                        letterSpacing: 1,
                        textTransform: 'uppercase',
                        color: isOpen ? 'primary.main' : 'text.secondary',
                        opacity: 0.8,
                      }} 
                    />
                    <Box sx={{ 
                      display: 'flex', 
                      alignItems: 'center',
                      transition: 'transform 0.3s ease',
                      transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)',
                    }}>
                      <ExpandMore fontSize="small" sx={{ opacity: 0.5 }} />
                    </Box>
                  </>
                )}
              </ListItemButton>
            </Tooltip>
          </ListItem>
          <Collapse in={(isOpen || !!searchQuery) && !navCollapsed} timeout="auto" unmountOnExit>
            <List
              component="div"
              disablePadding
              sx={{
                ml: 3.5,
                mr: 1.5,
                mb: 1,
                pl: 0.75,
                borderLeft: '2px solid',
                borderColor: 'divider',
                bgcolor: (theme) => alpha(theme.palette.text.primary, 0.025),
                borderRadius: '0 10px 10px 0',
              }}
            >
              {section.items.map(item => renderMenuItem(item, true))}
            </List>
          </Collapse>
          {navCollapsed && !isMobile && hoveredGroup?.title === section.title && (
            <Popper
              open={Boolean(hoveredGroup.anchor)}
              anchorEl={hoveredGroup.anchor}
              placement="right-start"
              modifiers={[{ name: 'offset', options: { offset: [0, 8] } }]}
              sx={{ zIndex: (theme) => theme.zIndex.drawer + 2 }}
              onMouseEnter={keepCollapsedGroupOpen}
              onMouseLeave={scheduleCollapsedGroupClose}
            >
              <Box
                sx={{
                  width: 224,
                  p: 1,
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 2,
                  bgcolor: 'background.paper',
                  boxShadow: 8,
                }}
              >
                <Typography
                  variant="overline"
                  component="div"
                  sx={{ px: 1.5, pt: 0.5, pb: 1, color: 'text.secondary', fontWeight: 700, letterSpacing: 1 }}
                >
                  {section.title}
                </Typography>
                <List dense disablePadding>
                  {visibleItems.map((item) => renderMenuItem(item, true, true))}
                </List>
              </Box>
            </Popper>
          )}
        </React.Fragment>
      );
    }
    return renderMenuItem(section);
  };

  const drawerContent = (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ p: 2, pb: 1 }}>
        {/* Collapsed: compact search icon button */}
        <Box sx={{ display: navCollapsed ? 'flex' : 'none', justifyContent: 'center' }}>
          <Tooltip title="Quick find... (Ctrl+/)" placement="right">
            <IconButton onClick={() => { setSidebarCollapsed(false); setTimeout(() => searchInputRef.current?.focus(), 300); }} size="small">
              <SearchIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
        {/* Expanded: full search field */}
        <Box sx={{ display: navCollapsed ? 'none' : 'block' }}>
          <TextField
            fullWidth
            size="small"
            placeholder="Quick find... (Ctrl+/)"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            inputRef={searchInputRef}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                </InputAdornment>
              ),
              sx: { 
                borderRadius: 2, 
                bgcolor: 'action.hover',
                '& fieldset': { border: 'none' },
                '& input': { fontSize: 13 },
              }
            }}
          />
        </Box>
      </Box>

      <Box sx={{ flexGrow: 1, overflowY: 'auto', overflowX: 'hidden', py: 1, '&::-webkit-scrollbar': { display: 'none' }, msOverflowStyle: 'none', scrollbarWidth: 'none' }}>
        {/* Favorites Section */}
        {favorites.length > 0 && (
          <>
            <Box sx={{ px: 2, py: 1, display: navCollapsed ? 'none' : 'block' }}>
              <Typography variant="caption" sx={{ fontWeight: 800, color: 'primary.main', letterSpacing: 1.5, textTransform: 'uppercase', fontSize: 10 }}>
                Favorites
              </Typography>
            </Box>
            <List dense disablePadding>
              {MENU_STRUCTURE.flatMap(s => s.items || [s])
                .filter(i => favorites.includes(i.path))
                .map(item => renderMenuItem(item, false))}
            </List>
            <Divider sx={{ my: 1.5, mx: 2, opacity: 0.5 }} />
          </>
        )}

        <DragDropContext onDragEnd={onDragEnd}>
          <Droppable droppableId="sidebar-groups">
            {(provided) => (
              <List dense {...provided.droppableProps} ref={provided.innerRef}>
                {/* Top level items (like Dashboard) */}
                {MENU_STRUCTURE.filter(i => !i.title).map(item => renderMenuItem(item))}

                {/* Reorderable Groups */}
                {groupOrder.map((groupTitle, index) => {
                  const section = MENU_STRUCTURE.find(s => s.title === groupTitle);
                  if (!section) return null;
                  
                  return (
                    <Draggable key={groupTitle} draggableId={groupTitle} index={index}>
                      {(provided) => (
                        <Box
                          ref={provided.innerRef}
                          {...provided.draggableProps}
                        >
                          {renderMenuSection(section, {}, provided.dragHandleProps)}
                        </Box>
                      )}
                    </Draggable>
                  );
                })}
                {provided.placeholder}
              </List>
            )}
          </Droppable>
        </DragDropContext>


      </Box>

      <Box sx={{ mt: 'auto', borderTop: '1px solid', borderColor: 'divider', p: 1, bgcolor: 'background.paper' }}>
        <IconButton 
          onClick={handleToggleCollapse} 
          sx={{ 
            width: '100%', 
            borderRadius: 1,
            transition: 'all 0.2s',
            '&:hover': { bgcolor: 'primary.lighter', color: 'primary.main' }
          }}
        >
          {navCollapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
        </IconButton>
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex' }}>
      <AppBar position="fixed" sx={{ zIndex: (t) => t.zIndex.drawer + 1, borderRadius: 0 }}>
        <Toolbar>
          <IconButton
            color="inherit"
            aria-label="open drawer"
            edge="start"
            onClick={handleDrawerToggle}
            sx={{ mr: 2, display: { md: 'none' } }}
          >
            <MenuIcon />
          </IconButton>
          <Box sx={{ flexGrow: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
            {showLogo ? (
              <img
                src={logoSrc}
                alt={settings?.general?.storeName || 'Admin'}
                style={{ maxHeight: 32, maxWidth: 120, objectFit: 'contain' }}
                onError={() => setFailedLogoSrc(logoSrc)}
              />
            ) : null}
            <Typography component={RouterLink} to="/admin" variant="h6" noWrap sx={{ color: 'inherit', textDecoration: 'none', fontWeight: 700, display: { xs: showLogo ? 'none' : 'block', md: 'block' } }}>
              Admin Dashboard
            </Typography>
          </Box>
          <AdminAlertBell />
          <Tooltip title="View Store">
            <IconButton color="inherit" component={RouterLink} to="/" sx={{ mr: 1 }}>
              <StoreIcon />
            </IconButton>
          </Tooltip>
          <IconButton onClick={(e) => setAnchorEl(e.currentTarget)} sx={{ p: 0 }}>
            <Avatar sx={{ width: 34, height: 34, bgcolor: 'secondary.main', fontSize: 14 }}>
              {user?.firstName?.[0]?.toUpperCase() || 'A'}
            </Avatar>
          </IconButton>
          <Menu
            anchorEl={anchorEl}
            open={Boolean(anchorEl)}
            onClose={() => setAnchorEl(null)}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          >
            <Box sx={{ px: 2, py: 1 }}>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {user?.firstName} {user?.lastName}
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {user?.email}
              </Typography>
            </Box>
            <Divider />
            <MenuItem onClick={() => { setAnchorEl(null); navigate('/admin/profile'); }}>
              <ListItemIcon><PersonIcon fontSize="small" /></ListItemIcon>
              My Profile
            </MenuItem>
            <MenuItem onClick={() => { setAnchorEl(null); logout(); }} sx={{ color: 'error.main' }}>
              <ListItemIcon sx={{ color: 'error.main' }}><ExitIcon fontSize="small" /></ListItemIcon>
              Logout
            </MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>

      {/* Mobile Drawer */}
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={handleDrawerToggle}
        ModalProps={{
          keepMounted: true,
        }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': {
            boxSizing: 'border-box',
            width: drawerWidth,
            borderRight: 'none',
            overflowY: 'auto',
            '&::-webkit-scrollbar': { display: 'none' },
            msOverflowStyle: 'none',
            scrollbarWidth: 'none',
          },
        }}
      >
        <Toolbar />
        {drawerContent}
      </Drawer>

      {/* Desktop Drawer */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: isDesignerCanvasRoute ? 'none' : 'block' },
          width: desktopDrawerWidth,
          transition: theme.transitions.create('width', {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.enteringScreen,
          }),
          flexShrink: 0,
          [`& .MuiDrawer-paper`]: {
            width: desktopDrawerWidth,
            transition: theme.transitions.create('width', {
              easing: theme.transitions.easing.sharp,
              duration: theme.transitions.duration.enteringScreen,
            }),
            boxSizing: 'border-box',
            borderRight: '1px solid',
            borderColor: 'divider',
            overflowX: 'hidden',
            overflowY: 'auto',
            '&::-webkit-scrollbar': { display: 'none' },
            msOverflowStyle: 'none',
            scrollbarWidth: 'none',
            bgcolor: (theme) => theme.palette.mode === 'light' ? 'rgba(255, 255, 255, 0.8)' : 'rgba(20, 20, 20, 0.8)',
            backdropFilter: 'blur(10px)',
          },
        }}
      >
        <Toolbar />
        {drawerContent}
      </Drawer>

      <Box
        component="main"
        sx={{
          flexGrow: 1,
          p: isDesignerCanvasRoute ? 0 : { xs: 2, sm: 3 },
          bgcolor: 'background.default',
          minHeight: isDesignerCanvasRoute ? 0 : '100vh',
          height: isDesignerCanvasRoute ? '100dvh' : undefined,
          display: isDesignerCanvasRoute ? 'flex' : undefined,
          flexDirection: isDesignerCanvasRoute ? 'column' : undefined,
          overflow: isDesignerCanvasRoute ? 'hidden' : undefined,
          width: { xs: '100%', md: `calc(100% - ${desktopDrawerWidth}px)` },
          maxWidth: { xs: '100%', md: 'none' },
          transition: theme.transitions.create(['width', 'margin'], {
            easing: theme.transitions.easing.sharp,
            duration: theme.transitions.duration.enteringScreen,
          }),
        }}
      >
        <Toolbar sx={{ flexShrink: 0 }} />
        <UnitCatalogProvider><Outlet /></UnitCatalogProvider>
      </Box>
      <AdminSessionGuard />
    </Box>
  );
};

export default AdminLayout;
