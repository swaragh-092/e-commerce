import { FooterPageLinks } from '../components/storefront/TemplateContentBlocks';
import ReactThemeView, { getThemeConfig } from '../storefront/themes/ReactThemeView';
import { getReactTheme, themeAppearance } from '../storefront/themes/registry';
import { StorefrontTemplate, TemplateBlocks } from '../components/storefront/TemplateBlocks';
import { findBlock, getDesignPage, getDesignedMenu, getPageTemplate, getShellPart, getStorefrontDesign, getStorefrontHref, getStorefrontRoute } from '../utils/storefrontDesign';
import SectionRenderer from '../components/storefront/sections/SectionRenderer';
import { useState, useEffect, useId } from 'react';
import { Box, AppBar, Toolbar, Typography, Button, IconButton, Badge, Drawer, Menu, MenuItem, MenuList, Divider, Avatar, Alert, alpha } from '@mui/material';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import CloseIcon from '@mui/icons-material/Close';
import AccountCircleIcon from '@mui/icons-material/AccountCircle';
import PersonIcon from '@mui/icons-material/Person';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import LogoutIcon from '@mui/icons-material/Logout';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MenuIcon from '@mui/icons-material/Menu';
import ListAltOutlinedIcon from '@mui/icons-material/ListAltOutlined';
import ForumOutlinedIcon from '@mui/icons-material/ForumOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import { enquiryListChange, getEnquiryList } from '../services/enquiryList';
import { Outlet, Link as RouterLink, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useSettings, useFeature, useFeatureVisible, useCurrency } from '../hooks/useSettings';
import { useCart } from '../hooks/useCart';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import CategoryNav from '../components/layout/CategoryNav';
import StorefrontFooter from '../components/layout/StorefrontFooter';
import StoreHeaderLogo from '../components/layout/StoreHeaderLogo';
import { useWishlist } from '../context/WishlistContext';
import { useCategories } from '../context/CategoryContext';
import SearchWidget from '../components/search/SearchWidget';
import StorefrontSearchDialog from '../components/search/StorefrontSearchDialog';
import PageService from '../services/pageService';
import MenuService from '../services/menuService';
import MenuChildrenMore from '../components/layout/MenuChildrenMore';
import { DesktopCatalogueMenu } from '../components/layout/CatalogueNavigation';
import EditorialNavigationDrawer from '../components/layout/EditorialNavigationDrawer';
import { appendMenuChildren } from '../utils/menuPagination';
import { ADMIN_ACCESS_PERMISSIONS, PERMISSIONS } from '../utils/permissions';
import { storefrontPreviewLink } from '../utils/previewStorage';
import { filterFeatureLinks } from '../utils/featureNavigation';
import SEO from '../components/common/SEO';
import StorefrontAnalytics from '../components/common/StorefrontAnalytics';
import CategoryIcon from '../components/common/CategoryIcon';
import { isExternalUrl } from '../utils/urls';
import { getStoreName } from '../utils/store';
import { isFreeShippingPromotion, resolveShippingAnnouncement } from '../utils/shippingAnnouncement';

const DEFAULT_ACTIONS_ORDER = ['search', 'cart', 'wishlist', 'account'];

const StoreLayout = () => {
  const { isAuthenticated, logout, hasAnyPermission, user } = useAuth();
  const { settings, features } = useSettings();
  const { formatPrice } = useCurrency();
  const location = useLocation();
  const isDesignerPreview = new URLSearchParams(location.search).get('previewMode') === '1';
  const reactTheme = getReactTheme(settings);
  const themeConfig = reactTheme ? getThemeConfig(reactTheme, settings) : null;
  const design = getStorefrontDesign(settings);
  const headerPart = getShellPart(design, 'header');
  const footerPart = getShellPart(design, 'footer');
  const route = getStorefrontRoute(location.pathname);
  const headerBlock = findBlock(headerPart?.blocks, 'native-header', design);
  const headerProps = headerBlock?.props;
  const isEditorialHeader = headerProps?.headerLayout === 'editorial';
  const usesMobileDrawer = headerProps?.mobileMenu === 'drawer';
  const useEditorialShell = isEditorialHeader && (!reactTheme || Boolean(reactTheme.components.preset));
  const compactActions = isEditorialHeader || Boolean(reactTheme?.components.Header && !reactTheme.components.preset);
  const mobileDrawerId = useId();
  const pageTemplate = getPageTemplate(design, route);
  const pageCover = getDesignPage(design, location.pathname);
  const leadBlock = pageTemplate?.blocks?.find((block) => block.enabled !== false);
  const overlaysPage = isEditorialHeader && (leadBlock?.props?.slideshowLayout === 'immersive'
    || pageCover?.coverStyle === 'editorial' || pageTemplate?.layout === 'editorial-cover-catalogue');
  const designerSection = (region, label) => isDesignerPreview && (
    <button type="button" hidden data-store-add-section={region}>{label}</button>
  );
  const customMenuSlug = headerProps?.menuSlug;
  const storeName = getStoreName(settings);
  const { cartCount } = useCart();
  const { wishlistCount } = useWishlist();
  const { error: categoryError, categories } = useCategories();
  const cartEnabled     = useFeatureVisible('cart', 'storefront');
  const wishlistEnabled = useFeature('wishlist');
  const ordersEnabled   = useFeatureVisible('orders', 'storefront');
  const checkoutVisible = useFeatureVisible('checkout', 'storefront');
  const shippingVisible = useFeatureVisible('shipping', 'storefront');
  const pagesEnabled = features?.pages === true;
  const enquiryEnabled = features?.enquiry === true;
  const [enquiryCount, setEnquiryCount] = useState(() => getEnquiryList().length);
  const [announcementDismissed, setAnnouncementDismissed] = useState(false);
  const [topLinks, setTopLinks] = useState([]);
  const [headerMenu, setHeaderMenu] = useState(null);
  const [mobileMenu, setMobileMenu] = useState(null);
  const [menuAnchors, setMenuAnchors] = useState({});
  const [mobileMenuAnchor, setMobileMenuAnchor] = useState(null);
  const [isMobileSearchExpanded, setIsMobileSearchExpanded] = useState(false);
  const [accountMenuAnchor, setAccountMenuAnchor] = useState(null);
  const canAccessAdmin = hasAnyPermission(ADMIN_ACCESS_PERMISSIONS);
  const isAuthPage = ['/login', '/register'].includes(location.pathname);

  useEffect(() => { setMobileMenuAnchor(null); }, [location.key]);

  const handleAccountMenuOpen = (event) => {
    setAccountMenuAnchor(event.currentTarget);
  };

  const handleAccountMenuClose = () => {
    setAccountMenuAnchor(null);
  };

  const handleLogout = () => {
    handleAccountMenuClose();
    logout();
  };

  useEffect(() => {
    if (!isEditorialHeader || !enquiryEnabled) return undefined;
    const update = () => setEnquiryCount(getEnquiryList().length);
    update();
    window.addEventListener(enquiryListChange, update);
    return () => window.removeEventListener(enquiryListChange, update);
  }, [isEditorialHeader, enquiryEnabled]);

  useEffect(() => {
    let active = true;
    const fetchTopLinks = async () => {
      const [headerMenuResult, mobileMenuResult, pageResult] = await Promise.allSettled([
        customMenuSlug
          ? MenuService.getPublicMenuBySlug(customMenuSlug, { hideEmpty: true })
            .catch(() => MenuService.getPublicMenu('header', { hideEmpty: true }))
          : MenuService.getPublicMenu('header', { hideEmpty: true }),
        MenuService.getPublicMenu('mobile', { hideEmpty: true }),
        pagesEnabled ? PageService.getPublicPages('top') : Promise.resolve({ data: [] }),
      ]);
      if (!active) return;

      if (headerMenuResult.status === 'fulfilled') {
        setHeaderMenu(headerMenuResult.value.data || null);
      } else {
        console.error('Error fetching header menu:', headerMenuResult.reason);
      }

      if (mobileMenuResult.status === 'fulfilled') {
        setMobileMenu(mobileMenuResult.value.data || null);
      } else {
        console.error('Error fetching mobile menu:', mobileMenuResult.reason);
      }

      if (pageResult.status === 'fulfilled') {
        setTopLinks(pageResult.value.data || []);
      } else {
        console.error('Error fetching top links:', pageResult.reason);
      }
    };
    fetchTopLinks();
    return () => { active = false; };
  }, [pagesEnabled, customMenuSlug]);

  const nav          = settings?.nav          || {};
  const headerStoreName = headerProps?.title || nav.logoText || storeName;
  const headerLogoUrl = getStorefrontHref(headerProps?.image) || nav.logoUrl || settings?.logo?.main || '';
  const showStoreName = nav.showStoreName !== false;
  const showHeaderMenu = nav.showMenu !== false;
  const showSearch   = nav.showSearch !== false;
  const showAccount  = nav.showAccount !== false;
  const showCart     = nav.showCart !== false && cartEnabled;
  const showWishlist = (compactActions ? nav.showWishlist !== false : nav.showWishlist === true) && wishlistEnabled;
  const actionsOrder = Array.isArray(nav.actionsOrder) && nav.actionsOrder.length
    ? [...new Set([...nav.actionsOrder, ...DEFAULT_ACTIONS_ORDER])].filter((key) => DEFAULT_ACTIONS_ORDER.includes(key))
    : DEFAULT_ACTIONS_ORDER;

  const themeSettings = settings?.theme || {};
  const announcement = settings?.announcement || {};
  const resolvedAnnouncementText = resolveShippingAnnouncement({
    announcement,
    shipping: settings?.shipping,
    formatPrice,
  });
  const announcementText = shippingVisible || !isFreeShippingPromotion(resolvedAnnouncementText) ? resolvedAnnouncementText : '';
  const showAnnouncement = announcement.enabled && Boolean(announcementText) && !announcementDismissed;
  const navPosition  = nav.sticky !== false ? 'sticky' : 'static';
  const headerStyle = themeSettings.headerStyle || 'gradient';
  const hasDynamicHeaderItems = Array.isArray(headerMenu?.items) && headerMenu.items.length > 0;
  const hasThemeLinks = Array.isArray(nav.headerLinks) && !(customMenuSlug && hasDynamicHeaderItems);
  const navigationFeatures = { ...features, cart: cartEnabled, checkout: checkoutVisible, orders: ordersEnabled };
  const designedMenu = getDesignedMenu(headerBlock?.children, categories);
  const headerItems = filterFeatureLinks(designedMenu.length
    ? designedMenu
    : hasThemeLinks
    ? nav.headerLinks.map(({ label, url }, index) => ({ id: `theme-link-${index}`, label, url, children: [] }))
    : hasDynamicHeaderItems
    ? headerMenu.items
    : topLinks.map((link, index) => ({
        id: link.id,
        label: link.title,
        url: `/p/${link.slug}`,
        targetType: 'page',
        placement: 'center',
        sortOrder: index,
        children: [],
      })), navigationFeatures, design?.pages);

  const groupedHeaderItems = {
    left: headerItems.filter((item) => item.placement === 'left'),
    center: headerItems.filter((item) => !item.placement || item.placement === 'center'),
    right: headerItems.filter((item) => item.placement === 'right'),
  };
  const desktopHeaderItems = [
    ...groupedHeaderItems.left,
    ...groupedHeaderItems.center,
    ...groupedHeaderItems.right,
  ];
  const hasCatalogueMenu = isEditorialHeader && desktopHeaderItems.some((item) => item.catalogue && item.children?.length);

  const headerAlignment = headerMenu?.alignment || 'left';

  const hasDedicatedMobileItems = !designedMenu.length && !hasThemeLinks && Array.isArray(mobileMenu?.items) && mobileMenu.items.length > 0;
  const mobileHeaderItems = filterFeatureLinks(hasDedicatedMobileItems ? mobileMenu.items : desktopHeaderItems, navigationFeatures, design?.pages);

  const getLinkProps = (item) => {
    const url = item.url || '/';
    if (item.targetType === 'none' || url === '#') {
      return { component: 'button', type: 'button' };
    }
    if (isExternalUrl(url)) {
      return {
        component: 'a',
        href: url,
        target: item.openInNewTab ? '_blank' : undefined,
        rel: item.openInNewTab ? 'noopener noreferrer' : undefined,
      };
    }
    return { component: RouterLink, to: url };
  };
  const isNavigableItem = (item) => item.targetType !== 'none' && item.url && item.url !== '#';

  const openDynamicMenu = (event, itemId) => {
    setMenuAnchors((prev) => ({ ...prev, [itemId]: event.currentTarget }));
  };

  const closeDynamicMenu = (itemId) => {
    setMenuAnchors((prev) => ({ ...prev, [itemId]: null }));
  };

  const openMobileMenu = (event) => {
    setMobileMenuAnchor(event.currentTarget);
  };

  const closeMobileMenu = () => {
    setMobileMenuAnchor(null);
  };

  const appendChildren = (menuId, parentId, page) => {
    setHeaderMenu(menu => appendMenuChildren(menu, menuId, parentId, page));
    setMobileMenu(menu => appendMenuChildren(menu, menuId, parentId, page));
  };

  const renderDynamicMenuItems = (items = [], parentId, depth = 0) => items.map((item) => {
    const hasChildren = item.children?.length > 0 || item.childrenPagination?.hasMore;
    const navigable = isNavigableItem(item);
    return (
      <Box key={item.id}>
        <MenuItem
          {...(navigable ? getLinkProps(item) : { component: 'div' })}
          onClick={navigable ? () => closeDynamicMenu(parentId) : undefined}
          sx={{ pl: 2 + depth * 2 }}
        >
          {item.icon && <CategoryIcon value={item.icon} size={20} />}
          {item.label}
        </MenuItem>
        {hasChildren && renderDynamicMenuItems(item.children, parentId, depth + 1)}
        <MenuChildrenMore item={item} onLoaded={appendChildren} menuItem sx={{ pl: 4 + depth * 2 }} />
      </Box>
    );
  });

  const renderHeaderLinks = (items = []) => items.map((item) => {
    const hasChildren = item.children?.length > 0 || item.childrenPagination?.hasMore;
    const active = item.url === location.pathname || (item.url === '/products' && location.pathname.startsWith('/products/'));
    const editorialLink = isEditorialHeader ? {
      fontFamily: 'var(--editorial-font)', fontSize: 14, fontWeight: active ? 700 : 600,
      color: active ? 'var(--editorial-primary)' : '#fff', px: 0.9,
    } : {};
    if (isEditorialHeader && item.catalogue && item.children?.length) {
      return <DesktopCatalogueMenu key={item.id} item={item} linkStyles={editorialLink} />;
    }
    if (hasChildren) {
      return (
        <Box key={item.id}>
          {isEditorialHeader && isNavigableItem(item) && <Button {...getLinkProps(item)}
            aria-current={active ? 'page' : undefined} sx={editorialLink}>{item.label}</Button>}
          <Button
            color="inherit"
            endIcon={!isEditorialHeader && <ExpandMoreIcon />}
            aria-label={isEditorialHeader ? `Browse ${item.label}` : undefined}
            aria-expanded={Boolean(menuAnchors[item.id])}
            onClick={(event) => openDynamicMenu(event, item.id)}
            sx={{
              fontWeight: 700,
              color: 'inherit',
              whiteSpace: 'nowrap',
              minWidth: 'auto',
              opacity: 0.9,
              px: 1.25,
              ...editorialLink,
              ...(isEditorialHeader && { px: 0, mr: 0.5 }),
              '&:hover': { bgcolor: 'rgba(255,255,255,0.12)', opacity: 1 },
            }}
          >
            {isEditorialHeader ? <ExpandMoreIcon sx={{ fontSize: 14 }} /> : item.label}
          </Button>
          <Menu
            anchorEl={menuAnchors[item.id]}
            open={Boolean(menuAnchors[item.id])}
            onClose={() => closeDynamicMenu(item.id)}
          >
            {isNavigableItem(item) && (
              <MenuItem {...getLinkProps(item)} onClick={() => closeDynamicMenu(item.id)} sx={{ fontWeight: 700 }}>
                {item.icon && <CategoryIcon value={item.icon} size={20} />}
                All {item.label}
              </MenuItem>
            )}
            {isNavigableItem(item) && <Divider />}
            {renderDynamicMenuItems(item.children, item.id)}
            <MenuChildrenMore item={item} onLoaded={appendChildren} menuItem />
          </Menu>
        </Box>
      );
    }

    return (
      <Button
        key={item.id}
        color="inherit"
        {...getLinkProps(item)}
        aria-current={active ? 'page' : undefined}
        sx={{
          flexShrink: 0,
          fontWeight: 700,
          color: 'inherit',
          textDecoration: 'none',
          whiteSpace: 'nowrap',
          minWidth: 'auto',
          opacity: 0.9,
          px: 1.25,
          ...editorialLink,
          '&:hover': { bgcolor: 'rgba(255,255,255,0.12)', opacity: 1 },
        }}
      >
        {item.icon && <CategoryIcon value={item.icon} size={20} />}
        {item.label}
      </Button>
    );
  });

  const renderMobileMenuItems = (items = [], depth = 0) => items.map((item) => {
    const hasChildren = item.children?.length > 0 || item.childrenPagination?.hasMore;
    const navigable = isNavigableItem(item);
    return (
      <Box key={item.id}>
        <MenuItem
          {...(navigable ? getLinkProps(item) : { component: 'div' })}
          onClick={navigable ? closeMobileMenu : undefined}
          sx={{ pl: 2 + depth * 2, fontWeight: depth === 0 ? 700 : 400 }}
        >
          {item.icon && <CategoryIcon value={item.icon} size={20} />}
          {item.label}
        </MenuItem>
        {hasChildren && renderMobileMenuItems(item.children, depth + 1)}
        <MenuChildrenMore item={item} onLoaded={appendChildren} menuItem sx={{ pl: 4 + depth * 2 }} />
      </Box>
    );
  });

  const nativeAnnouncement = (<>{showAnnouncement && (
        <Box data-store-component="announcementBar" sx={{
          bgcolor: announcement.bgColor || 'primary.dark',
          color: announcement.fgColor || '#fff',
          py: 0.75, px: 2,
          textAlign: 'center',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          gap: 1, position: 'relative',
        }}>
          {announcement.link ? (
            <Typography variant="body2" component={RouterLink} to={announcement.link}
              sx={{ color: 'inherit', textDecoration: 'underline', '&:hover': { opacity: 0.85 } }}>
              {announcementText}
            </Typography>
          ) : (
            <Typography variant="body2">{announcementText}</Typography>
          )}
          {announcement.dismissible !== false && (
            <IconButton size="small" onClick={() => setAnnouncementDismissed(true)}
              aria-label="Dismiss announcement"
              sx={{ color: 'inherit', position: 'absolute', right: 8, p: 0.5 }}>
              <CloseIcon fontSize="small" />
            </IconButton>
          )}
        </Box>
      )}</>);
  const headerActions = (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 0.125, sm: 0.5 }, flexShrink: 0 }}>
      {actionsOrder.map((actionKey) => {
        if (actionKey === 'search') {
          if (compactActions) return showSearch
            ? <StorefrontSearchDialog key="search" showCategoryDropdown={nav.showCategoryDropdown === true} /> : null;
          return showSearch ? (
            <Box key="search" sx={{ display: { xs: 'flex', md: 'none' }, alignItems: 'center' }}>
              <SearchWidget
                variant="header"
                headerStyle={headerStyle}
                showCategoryDropdown={nav.showCategoryDropdown === true}
                placeholder="Search..."
                collapseToIcon
                fullWidth={false}
                onExpandedChange={setIsMobileSearchExpanded}
                sx={{ width: { xs: 'min(168px, calc(100vw - 172px))', sm: 180 } }}
              />
            </Box>
          ) : null;
        }
        if (actionKey === 'cart') {
          return showCart && !isMobileSearchExpanded ? (
            <IconButton
              key="cart"
              color="inherit"
              component={RouterLink}
              to="/cart"
              aria-label="Cart"
              sx={{ p: { xs: 0.75, sm: 1 }, '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}
            >
              <Badge badgeContent={cartCount || 0} color="error">
                {compactActions ? <ShoppingCartOutlinedIcon /> : <ShoppingCartIcon />}
              </Badge>
            </IconButton>
          ) : null;
        }
        if (actionKey === 'wishlist') {
          return (isAuthenticated || compactActions) && showWishlist && !isMobileSearchExpanded ? (
            <IconButton
              key="wishlist"
              color="inherit"
              component={RouterLink}
              to="/wishlist"
              aria-label="Wishlist"
              sx={{ p: { xs: 0.75, sm: 1 }, '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}
            >
              <Badge badgeContent={wishlistCount || 0} color="error">
                <FavoriteBorderIcon />
              </Badge>
            </IconButton>
          ) : null;
        }
        if (actionKey === 'account') {
          if (compactActions) return (
            <Box key="account" sx={{ display: 'flex', alignItems: 'center' }}>
              {enquiryEnabled && !isMobileSearchExpanded && <IconButton color="inherit" component={RouterLink}
                to="/enquiry-list" aria-label="Enquiry list" sx={{ p: { xs: 0.65, sm: 1 } }}>
                <Badge badgeContent={enquiryCount} color="info"><ListAltOutlinedIcon /></Badge>
              </IconButton>}
              {showAccount && !isMobileSearchExpanded && (isAuthenticated
                ? <IconButton color="inherit" onClick={handleAccountMenuOpen} aria-label="Account"><PersonOutlineIcon /></IconButton>
                : <IconButton color="inherit" component={RouterLink} to="/login" aria-label="Sign in"><PersonOutlineIcon /></IconButton>)}
            </Box>
          );
          if (isAuthenticated) {
            return showAccount && !isMobileSearchExpanded ? (
              <IconButton key="account" color="inherit" onClick={handleAccountMenuOpen} aria-label="Account" sx={{ p: { xs: 0.75, sm: 1 } }}>
                <AccountCircleIcon />
              </IconButton>
            ) : null;
          }
          return showAccount && !isMobileSearchExpanded ? (
            <Box key="account" sx={{ display: 'flex', alignItems: 'center' }}>
              <Button color="inherit" component={RouterLink} to="/login" sx={{ fontWeight: 700 }}>Login</Button>
              <Button
                color="inherit"
                component={RouterLink}
                to="/register"
                variant="outlined"
                sx={{
                  fontWeight: 700,
                  borderColor: 'rgba(255,255,255,0.55)',
                  '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.12)' },
                }}
              >
                Register
              </Button>
            </Box>
          ) : null;
        }
        return null;
      })}
      <Menu
        anchorEl={accountMenuAnchor}
        open={Boolean(accountMenuAnchor)}
        onClose={handleAccountMenuClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        PaperProps={{
          sx: {
            mt: 1.5,
            boxShadow: 'var(--store-shadow-dropdown)',
            borderRadius: 'var(--store-radius)',
            minWidth: '220px',
            overflow: 'hidden',
          },
        }}
      >
        <Box sx={{ px: 2, py: 1.5, bgcolor: 'background.paper' }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 600, fontSize: '0.95rem' }}>
            {user?.firstName || 'My Account'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {user?.email || ''}
          </Typography>
        </Box>
        <Divider />
        <MenuItem
          component={RouterLink}
          to="/profile"
          onClick={handleAccountMenuClose}
          sx={{
            py: 1.2,
            px: 2,
            '&:hover': { bgcolor: 'action.hover' },
          }}
        >
          <PersonIcon sx={{ mr: 1.5, fontSize: '1.2rem', color: 'primary.main' }} />
          <Typography sx={{ fontSize: '0.95rem' }}>Profile</Typography>
        </MenuItem>
        {ordersEnabled && (
          <MenuItem
            component={RouterLink}
            to="/orders"
            onClick={handleAccountMenuClose}
            sx={{
              py: 1.2,
              px: 2,
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <ShoppingBagIcon sx={{ mr: 1.5, fontSize: '1.2rem', color: 'primary.main' }} />
            <Typography sx={{ fontSize: '0.95rem' }}>Orders</Typography>
          </MenuItem>
        )}
        {isAuthenticated && hasAnyPermission([PERMISSIONS.ACCOUNT_SELF]) && (
          <MenuItem component={RouterLink} to={storefrontPreviewLink('/account/enquiries')} onClick={handleAccountMenuClose} sx={{ py: 1.2, px: 2 }}>
            <ForumOutlinedIcon sx={{ mr: 1.5, fontSize: '1.2rem', color: 'primary.main' }} />
            <Typography sx={{ fontSize: '0.95rem' }}>My Enquiries</Typography>
          </MenuItem>
        )}
        <Divider sx={{ my: 0.5 }} />
        <MenuItem
          onClick={handleLogout}
          sx={{
            py: 1.2,
            px: 2,
            '&:hover': { bgcolor: 'error.light', color: 'white', opacity: 0.8 },
          }}
        >
          <LogoutIcon sx={{ mr: 1.5, fontSize: '1.2rem' }} />
          <Typography sx={{ fontSize: '0.95rem', }}>Logout</Typography>
        </MenuItem>
      </Menu>
    </Box>
  );
  const nativeHeader = (<>
      <AppBar
        data-store-component="headerLayout"
        position={navPosition}
        elevation={0}
        sx={{
          borderRadius: 0,
          background: (theme) => {
            if (isEditorialHeader) return alpha(headerProps.color || '#032630', overlaysPage ? 0.81 : 1);
            if (nav.bgColor) return nav.bgColor;
            if (headerStyle === 'solid') return theme.palette.primary.main;
            if (headerStyle === 'glass') return `${theme.palette.background.paper}e8`;
            return `linear-gradient(135deg, ${theme.palette.primary.dark} 0%, ${theme.palette.primary.main} 58%, ${theme.palette.secondary.dark} 100%)`;
          },
          color: isEditorialHeader ? '#fff' : nav.fgColor || (headerStyle === 'glass' ? 'text.primary' : '#fff'),
          backdropFilter: headerStyle === 'glass' ? 'blur(14px)' : 'none',
          borderBottom: headerStyle === 'glass' ? '1px solid' : '1px solid rgba(255,255,255,0.16)',
          borderColor: headerStyle === 'glass' ? 'divider' : 'rgba(255,255,255,0.16)',
          boxShadow: headerStyle === 'glass' ? '0 12px 28px rgba(15, 23, 42, 0.08)' : '0 14px 32px rgba(15, 23, 42, 0.18)',
          ...(isEditorialHeader && { borderBottom: 0, backdropFilter: overlaysPage ? 'blur(8px)' : 'none' }),
        }}
      >
        <Toolbar
          sx={{
            minHeight: { xs: 64, md: 72 },
            gap: { xs: 0.5, sm: 1, md: 2 },
            px: { xs: 1, sm: 2 },
            position: 'relative',
            ...(isEditorialHeader && {
              width: 'min(100%, 1240px)', mx: 'auto', minHeight: 'var(--editorial-header-height)',
              px: { xs: 1, lg: 3.5 }, gap: { xs: 0, md: 1, lg: 2 },
              '@media (min-width: 600px)': { minHeight: 'var(--editorial-header-height)' },
            }),
          }}
        >
          <Box
            component={RouterLink}
            to="/"
            sx={(theme) => ({
              display: 'flex',
              alignItems: 'center',
              textDecoration: 'none',
              color: 'inherit',
              flexShrink: 1,
              [theme.breakpoints.up('md')]: { flexShrink: 0 },
              minWidth: 0,
              maxWidth: { xs: showStoreName && headerLogoUrl ? '50vw' : '42vw', sm: 'none' },
            })}
          >
            <StoreHeaderLogo src={headerLogoUrl} name={headerStoreName} maxWidth={nav.logoMaxWidth} showName={showStoreName} editorial={isEditorialHeader} />
          </Box>

          {headerAlignment === 'center' && <Box sx={{ flexGrow: 1, minWidth: 8 }} />}
          {headerAlignment === 'right' && <Box sx={{ flexGrow: 1, minWidth: 8 }} />}

          {showHeaderMenu && <Box
            component="nav"
            aria-label="Main navigation"
            sx={{
              display: isEditorialHeader ? { xs: 'none', lg: 'flex' } : { xs: 'none', md: 'flex' },
              alignItems: 'center',
              gap: 0.75,
              overflowX: 'auto',
              whiteSpace: 'nowrap',
              scrollbarWidth: 'thin',
              '&::-webkit-scrollbar': { height: 4 },
              '&::-webkit-scrollbar-thumb': { bgcolor: 'rgba(255,255,255,0.25)', borderRadius: 1 },
              ...(isEditorialHeader ? { flex: 1, minWidth: 0, justifyContent: 'safe center', gap: 0.25,
                ...(hasCatalogueMenu && { alignSelf: 'stretch', overflow: 'visible' }),
              } : headerAlignment === 'center'
                ? { 
                    position: 'absolute', 
                    left: '50%', 
                    transform: 'translateX(-50%)',
                    maxWidth: {
                      md: 'calc(100% - 560px)',
                      lg: 'calc(100% - 680px)',
                      xl: 'calc(100% - 720px)',
                    },
                  } 
                : { minWidth: { md: 120, lg: 200 }, flexShrink: 1 }),
            }}

          >
            {renderHeaderLinks(desktopHeaderItems)}
          </Box>}

          {(isEditorialHeader || headerAlignment === 'left' || headerAlignment === 'center') && <Box sx={{ flexGrow: isEditorialHeader ? { xs: 1, lg: 0 } : 1, minWidth: isEditorialHeader ? 0 : 8 }} />}

          {/* Global Search Bar */}
          {showSearch && !isEditorialHeader && (
            <Box sx={{ display: { xs: 'none', md: 'flex' }, width: { md: 200, lg: 320 }, flexShrink: 0, mx: 1 }}>
              <SearchWidget variant="header" headerStyle={headerStyle} showCategoryDropdown={nav.showCategoryDropdown === true} />
            </Box>
          )}

          {showHeaderMenu && mobileHeaderItems.length > 0 && (
            <>
              <IconButton
                color="inherit"
                onClick={openMobileMenu}
                sx={{
                  display: isEditorialHeader ? { xs: 'inline-flex', lg: 'none' } : { xs: 'inline-flex', md: 'none' },
                  order: isEditorialHeader ? 2 : undefined,
                  p: { xs: 0.75, sm: 1 },
                  '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' },
                }}
                aria-label="Open navigation menu"
                aria-expanded={Boolean(mobileMenuAnchor)}
                aria-haspopup={usesMobileDrawer ? 'dialog' : 'menu'}
                aria-controls={isEditorialHeader && usesMobileDrawer && mobileMenuAnchor ? mobileDrawerId : undefined}
              >
                <MenuIcon />
              </IconButton>
              {usesMobileDrawer ? Boolean(mobileMenuAnchor) && (isEditorialHeader ? (
                <EditorialNavigationDrawer id={mobileDrawerId} items={mobileHeaderItems} logo={headerLogoUrl} storeName={headerStoreName}
                  primaryColor={design?.styles?.primaryColor} surfaceColor={design?.styles?.surfaceColor} textColor={design?.styles?.textColor}
                  onClose={closeMobileMenu} getLinkProps={getLinkProps} isNavigableItem={isNavigableItem} onChildrenLoaded={appendChildren} />
              ) : (
                <Drawer anchor="right" open onClose={closeMobileMenu}
                  PaperProps={{ component: 'nav', 'aria-label': 'Mobile navigation', sx: { width: 'min(340px, 90vw)' } }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1 }}>
                    <Typography variant="subtitle1">Menu</Typography>
                    <IconButton aria-label="Close navigation menu" onClick={closeMobileMenu}><CloseIcon /></IconButton>
                  </Box>
                  <MenuList>{renderMobileMenuItems(mobileHeaderItems)}</MenuList>
                </Drawer>
              )) : (
                <Menu anchorEl={mobileMenuAnchor} open={Boolean(mobileMenuAnchor)} onClose={closeMobileMenu}
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                  PaperProps={{ sx: { mt: 1, minWidth: 220 } }}>
                  {renderMobileMenuItems(mobileHeaderItems)}
                </Menu>
              )}
            </>
          )}

          {headerActions}
        </Toolbar>
      </AppBar>
      {nav.showCategoryBar && <CategoryNav />}

      {categoryError && nav.showCategoryBar && (
        <Alert 
          severity="warning" 
          variant="filled" 
          sx={{ 
            borderRadius: 0, 
            py: 0.5, 
            fontSize: '0.8rem', 
            justifyContent: 'center',
            '& .MuiAlert-icon': { fontSize: '1rem' }
          }}
        >
          {categoryError}
        </Alert>
      )}

      {!isAuthPage && (settings?.homepage?.sections || []).filter((section) =>
        section.type === 'composed-hero' && section.placement === 'header'
      ).map((section) => <Box key={section.id}>
        {isDesignerPreview && !headerPart && <button type="button" hidden data-store-add-section="header" data-store-anchor={section.id}>Add section here</button>}
        <Box data-store-section={section.id}><SectionRenderer section={section} lazy={false} /></Box>
      </Box>)}
      {!isAuthPage && !headerPart && designerSection('header', 'Add section to header')}
  </>);
  const nativeFooter = (<>
      {!isAuthPage && (settings?.homepage?.sections || []).filter((section) =>
        section.type === 'composed-hero' && section.placement === 'footer'
      ).map((section) => <Box key={section.id}>
        {isDesignerPreview && !footerPart && <button type="button" hidden data-store-add-section="footer" data-store-anchor={section.id}>Add section here</button>}
        <Box data-store-section={section.id}><SectionRenderer section={section} lazy={false} /></Box>
      </Box>)}
      {!isAuthPage && !footerPart && designerSection('footer', 'Add section to footer')}
      {!isAuthPage && <Box data-store-component="footer"><StorefrontFooter /></Box>}
  </>);

  const legacyHeader = headerPart
    ? <>
        <TemplateBlocks blocks={headerPart.blocks} document={design} region="header"
          slots={{ 'native-announcement': nativeAnnouncement, 'native-header': nativeHeader }} />
        {!isAuthPage && designerSection('header', 'Add section to header')}
      </>
    : <>{nativeAnnouncement}{nativeHeader}</>;
  const legacyFooter = footerPart
    ? <Box component={findBlock(footerPart.blocks, 'native-footer', design) ? 'div' : 'footer'}>
        <TemplateBlocks blocks={footerPart.blocks} document={design} region="footer" slots={{ 'native-footer': nativeFooter }} />
        {designerSection('footer', 'Add section to footer')}
      </Box>
    : nativeFooter;

  return (
    <Box data-react-store-theme={reactTheme?.id} className={useEditorialShell ? 'editorial-storefront' : undefined}
      style={{
        ...(useEditorialShell && { '--editorial-primary': design.styles?.primaryColor, '--editorial-ink': design.styles?.textColor,
          '--store-color-paper': design.styles?.surfaceColor, '--store-color-secondary': design.styles?.secondaryColor,
          '--editorial-overlap': overlaysPage ? 'var(--editorial-header-height)' : undefined }),
        ...(reactTheme && themeAppearance(reactTheme, themeConfig.settings, 'styles')),
      }}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        ...(useEditorialShell && {
          '&:has(> main .editorial-page--cms > .editorial-cover--page)': {
            '--editorial-overlap': 'var(--editorial-header-height)',
            '& [data-store-component="headerLayout"]': {
              background: alpha(headerProps.color || '#032630', 0.81),
              backdropFilter: 'blur(8px)',
            },
          },
        }),
      }}>
      <StorefrontAnalytics />
      <Box
        component="a"
        href="#main"
        sx={{
          position: 'absolute',
          left: -9999,
          top: 0,
          zIndex: 1300,
          bgcolor: 'primary.main',
          color: '#fff',
          px: 2,
          py: 1,
          borderRadius: 1,
          '&:focus': { left: 8, top: 8 },
        }}
      >
        Skip to content
      </Box>
      {reactTheme ? <ReactThemeView theme={reactTheme} View={reactTheme.components.Header}
        configuration={themeConfig} fallback={legacyHeader} slots={{ actions: headerActions, template: legacyHeader }} /> : legacyHeader}
      <Box component="main" id="main" tabIndex={-1} sx={{ flexGrow: 1 }}>
        {route === 'product' || route === 'category'
          ? <Outlet />
          : <StorefrontTemplate page={route}><Outlet /></StorefrontTemplate>}
        {(pageCover || (route === 'home' && pageTemplate && !findBlock(pageTemplate.blocks, 'page-content', design)))
          && designerSection('template', 'Add section to page')}
      </Box>
      {!isAuthPage && (reactTheme ? <ReactThemeView theme={reactTheme} View={reactTheme.components.Footer}
        configuration={themeConfig} fallback={legacyFooter} slots={{
          template: legacyFooter,
          policies: title => <FooterPageLinks title={title} footerPageGroup={themeConfig.settings.policyGroup} />,
        }} /> : legacyFooter)}
      {/* Resolved entity metadata and URL overrides take precedence over page fallbacks. */}
      <SEO />
    </Box>
  );
};

export default StoreLayout;
