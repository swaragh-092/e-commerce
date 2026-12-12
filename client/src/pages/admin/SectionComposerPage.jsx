import ReactThemeLayoutEditor, { hasReactLayout, themeSettingsBlock } from '../../components/admin/themes/designer/ReactThemeLayoutEditor';
import { applyReactThemeDraft, serializeReactThemeConfig } from '../../components/admin/themes/reactThemeDraft';
import { createThemeConfig, findReactTheme, themeConfigKey, themePreviewSettings, themeSelection } from '../../storefront/themes/registry';
import { getHeroTitle } from '../../utils/heroCopy';
import { getEditablePageSections, getPageSectionTypes, PAGE_TEMPLATE_ASSIGNMENT_KEYS } from '../../utils/designerSections';
import { isValidPromoLink } from '../../utils/urls';
import { useState, useEffect, useCallback, useContext, useMemo, useRef } from 'react';
import {
  Box, Button, Card, Container, Divider, IconButton, Stack, Switch,
  Typography, CircularProgress, ToggleButtonGroup, ToggleButton,
  TextField, FormControl, InputLabel, Select, MenuItem, Paper, Chip, Breadcrumbs,
  Popover, List, ListItemButton, ListItemText, Grid, Alert, Dialog, DialogTitle,
  DialogContent, DialogActions, useTheme, useMediaQuery, Menu, Tooltip,
} from '@mui/material';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import AddIcon from '@mui/icons-material/Add';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SaveIcon from '@mui/icons-material/Save';
import HistoryIcon from '@mui/icons-material/History';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import DesktopWindowsIcon from '@mui/icons-material/DesktopWindows';
import TabletMacIcon from '@mui/icons-material/TabletMac';
import PhoneIphoneIcon from '@mui/icons-material/PhoneIphone';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import CollectionsBookmarkOutlinedIcon from '@mui/icons-material/CollectionsBookmarkOutlined';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import CreditCardOutlinedIcon from '@mui/icons-material/CreditCardOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useDesignerPreviewPath } from '../../hooks/useDesignerPreviewPath';

import { discardDesignDraft, getDesignDraft, getDesignState, getDesignVersions, getSettingsGroup, publishDesignDraft, restoreDesignVersion, saveDesignDraft } from '../../services/settingsService';
import { useNotification } from '../../context/NotificationContext';
import { SettingsContext } from '../../context/ThemeContext';
import { getSectionLabel, SECTION_VARIANTS } from '../../components/storefront/sections/sectionRegistry';
import { createDefaultSection } from '../../utils/sectionPresets';
import AddSectionDialog from '../../components/admin/sections/AddSectionDialog';
import { customDetailKey, getProductDetailsOrder, PRODUCT_DETAILS_LABELS, THEMED_PRODUCT_DETAILS_FLOW } from '../../utils/productDetailsOrder';
import { duplicateDesignerBlock, findDesignerBlock, updateDesignerBlockList } from '../../utils/designerBlocks';
import SaveAsTemplateDialog from '../../components/admin/themes/SaveAsTemplateDialog';
import DraftReviewDialog from '../../components/admin/themes/DraftReviewDialog';
import DraftArchivesDialog from '../../components/admin/themes/DraftArchivesDialog';
import DesignVersionHistoryDialog from '../../components/admin/themes/DesignVersionHistoryDialog';
import PageTemplateControls from '../../components/admin/themes/designer/PageTemplateControls';
import DesignerTreePanel from '../../components/admin/themes/designer/DesignerTreePanel';
import DesignerSectionEditor from '../../components/admin/themes/designer/DesignerSectionEditor';
import DesignerThemePanel from '../../components/admin/themes/designer/DesignerThemePanel';
import LiveStorefrontPreview from '../../components/admin/settings/LiveStorefrontPreview';
import StorefrontLayoutEditor, { findLayoutBlockPath, getLayoutEditorTarget } from '../../components/admin/themes/designer/StorefrontLayoutEditor';
import { findBlock, getPageTemplate, getShellPart, getStorefrontDesign, PAGE_BANNER_SELECTION, registry as layoutRegistry } from '../../utils/storefrontDesign';
import CssVarsPanel from '../../components/admin/settings/CssVarsPanel';
import DesignTokensEditor from '../../components/admin/themes/DesignTokensEditor';
import CustomCssEditor from '../../components/admin/settings/CustomCssEditor';
import { ProductCardStyleEditor, CategoryCardStyleEditor, PromoCardStyleEditor, BrandCardStyleEditor, TrustCardStyleEditor, HeaderStyleEditor, FooterStyleEditor, CartItemStyleEditor, CheckoutBlockStyleEditor, FormControlStyleEditor, BadgeChipStyleEditor } from '../../components/admin/settings/CardStyleEditors';
import { ProductPageStyleEditor, CategoryPageStyleEditor, CatalogPageStyleEditor, BlogPageStyleEditor, BrandsPageStyleEditor, AccountPageStyleEditor } from '../../components/admin/settings/PageStyleEditors';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { DESIGN_COMPONENT_REGISTRY, DESIGN_PAGE_REGISTRY, getDesignResetTarget, getDesignSource } from '../../utils/designRegistry';

const PRODUCT_SOURCES = [
  { value: 'featured', label: 'Featured' },
  { value: 'sale', label: 'On Sale' },
  { value: 'bestSellers', label: 'Best Sellers' },
  { value: 'trending', label: 'Trending This Week' },
  { value: 'mostViewed', label: 'Most Viewed' },
  { value: 'newest', label: 'Newest' },
  { value: 'recommended', label: 'Recommended' },
];

const PREVIEW_WIDTHS = {
  desktop: '100%',
  tablet: '768px',
  mobile: '375px',
};

const PAGE_ICON_BY_KEY = {
  home: <HomeOutlinedIcon fontSize="small" />,
  product: <ShoppingBagOutlinedIcon fontSize="small" />,
  category: <CategoryOutlinedIcon fontSize="small" />,
  collection: <CollectionsBookmarkOutlinedIcon fontSize="small" />,
  search: <SearchOutlinedIcon fontSize="small" />,
  cart: <ShoppingCartOutlinedIcon fontSize="small" />,
  checkout: <CreditCardOutlinedIcon fontSize="small" />,
  account: <PersonOutlineOutlinedIcon fontSize="small" />,
  orders: <Inventory2OutlinedIcon fontSize="small" />,
  wishlist: <FavoriteBorderOutlinedIcon fontSize="small" />,
  brand: <LocalOfferOutlinedIcon fontSize="small" />,
  blog: <ArticleOutlinedIcon fontSize="small" />,
  'not-found': <ErrorOutlineIcon fontSize="small" />,
};

const COMPONENT_EDITOR_BY_KEY = {
  designTokens: DesignTokensEditor,
  productCard: ProductCardStyleEditor,
  categoryCard: CategoryCardStyleEditor,
  promoCard: PromoCardStyleEditor,
  brandCard: BrandCardStyleEditor,
  trustCard: TrustCardStyleEditor,
  headerLayout: HeaderStyleEditor,
  announcementBar: HeaderStyleEditor,
  headerLogo: HeaderStyleEditor,
  headerMenu: HeaderStyleEditor,
  headerActions: HeaderStyleEditor,
  footer: FooterStyleEditor,
  cartItem: CartItemStyleEditor,
  checkoutBlock: CheckoutBlockStyleEditor,
  formControl: FormControlStyleEditor,
  badgeChip: BadgeChipStyleEditor,
  customCss: CustomCssEditor,
};

// The registry owns labels, routes, statuses, and permissions. This page
// only attaches the existing preview icons and editor components.
const DESIGNER_PAGES = [
  ...DESIGN_PAGE_REGISTRY.map((page) => ({ ...page, value: page.key, icon: PAGE_ICON_BY_KEY[page.key] })),
  ...Object.entries(layoutRegistry.routes)
    .filter(([value]) => value !== 'brands' && !DESIGN_PAGE_REGISTRY.some(({ key }) => value === key))
    .map(([value, spec]) => ({ value, label: spec.label, previewPath: spec.path, status: 'active' })),
];

const DESIGNER_COMPONENTS = DESIGN_COMPONENT_REGISTRY.map((component) => ({
  ...component,
  value: component.key,
  Editor: COMPONENT_EDITOR_BY_KEY[component.key],
}));

const SECTION_COMPONENT_MAP = {
  'product-row': 'productCard',
  'featured-collection-grid': 'categoryCard',
  'category-shortcuts': 'categoryCard',
  'promo-banners': 'promoCard',
  'brand-showcase': 'brandCard',
  'value-props': 'trustCard',
  'trust-badges': 'trustCard',
};

const DESIGNER_PAGE_GROUP_MAP = {
  product: 'productPage',
  category: 'categoryPage',
  collection: 'catalog',
  blog: 'blogPage',
  brand: 'brandsPage',
  account: 'accountPage',
  cart: 'cartPage',
  checkout: 'checkoutPage',
  wishlist: 'wishlistPage',
  search: 'searchPage',
  'not-found': 'notFoundPage',
  orders: 'ordersPage',
};

const SectionComposerWorkspace = ({ searchParams, draftKey }) => {
  const navigate = useNavigate();
  const readOnlyDraftPreview = Boolean(draftKey && searchParams.get('previewDraft') === '1');
  const [sections, setSections] = useState([]);
  const sectionsRef = useRef(sections);
  sectionsRef.current = sections;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState(null);
  const [draftConflicts, setDraftConflicts] = useState([]);
  const [useLiveOpen, setUseLiveOpen] = useState(false);
  const [reviewDraftOpen, setReviewDraftOpen] = useState(false);
  const [archivesOpen, setArchivesOpen] = useState(false);
  const [usingLive, setUsingLive] = useState(false);
  const [draftDeletes, setDraftDeletesState] = useState([]);
  const draftDeletesRef = useRef(draftDeletes);
  const setDraftDeletes = useCallback((next) => {
    draftDeletesRef.current = typeof next === 'function' ? next(draftDeletesRef.current) : next;
    setDraftDeletesState(draftDeletesRef.current);
  }, []);
  const [publishConflict, setPublishConflict] = useState(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [designVersions, setDesignVersions] = useState([]);
  const [pendingVersion, setPendingVersion] = useState(null);
  const [restoringVersionId, setRestoringVersionId] = useState(null);
  const draftHydratedRef = useRef(false);
  
  // Unified FSM State for the designer panel view
  const [panelView, setPanelView] = useState({ mode: 'tree', sectionId: null, componentKey: null, blockKey: null, blockIndex: null });
  
  const [addOpen, setAddOpen] = useState(false);
  const [addTarget, setAddTarget] = useState({ index: null, area: 'template' });
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [themeSettings, setThemeSettings] = useState({});
  const [componentStyles, setComponentStyles] = useState({});
  const [navSettings, setNavSettings] = useState({});
  const [footerSettings, setFooterSettings] = useState({});
  const [announcementSettings, setAnnouncementSettings] = useState({});
  const [advancedSettings, setAdvancedSettings] = useState({ customCSS: '' });
  const [storefrontDesign, setStorefrontDesign] = useState(null);
  const [liveLayouts, setLiveLayouts] = useState({});
  const [reactConfigEdit, setReactConfigEdit] = useState(null);
  const themeSettingsGroup = useMemo(() => applyReactThemeDraft(liveLayouts, draft), [liveLayouts, draft]);
  const reactTheme = findReactTheme(themeSettingsGroup[themeSelection]);
  const reactConfig = useMemo(() => reactTheme && (reactConfigEdit
    || createThemeConfig(reactTheme, themeSettingsGroup[themeConfigKey(reactTheme.id)])), [reactTheme, reactConfigEdit, themeSettingsGroup]);
  const [layoutEditor, setLayoutEditor] = useState(null);
  const [useBuiltInEditor, setUseBuiltInEditor] = useState(false);
  const [previewLayoutId, setPreviewLayoutId] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const layoutEditedRef = useRef(false);
  const [designSources, setDesignSources] = useState({});
  const [designDefaults, setDesignDefaults] = useState({});
  const [resettingDesign, setResettingDesign] = useState(false);
  
  // Unified page style settings state
  const [pageSettings, setPageSettingsState] = useState({});
  const pageSettingsRef = useRef(pageSettings);
  const setPageSettings = useCallback((next) => {
    pageSettingsRef.current = next;
    setPageSettingsState(next);
  }, []);
  const [selectedTemplateIds, setSelectedTemplateIds] = useState({});

  // History state for Undo/Redo
  const [designHistory, setDesignHistoryState] = useState({ entries: [], index: -1 });
  const { entries: history, index: historyIndex } = designHistory;
  const historyRef = useRef(designHistory);
  const setDesignHistory = useCallback((entries, index) => {
    historyRef.current = { entries, index };
    setDesignHistoryState(historyRef.current);
  }, []);
  const designEditRevision = useRef(0);

  // Viewport mode state for live preview
  // The editor canvas is the primary selection surface. The live route remains
  // available as a read-only verification view.
  const [previewRenderMode, setPreviewRenderMode] = useState('mock');
  const [activePage, setActivePage] = useState('home');
  const [pagePickerAnchor, setPagePickerAnchor] = useState(null);
  const [pageSearch, setPageSearch] = useState('');
  const [actionsAnchor, setActionsAnchor] = useState(null);
  const [sidebarDragging, setSidebarDragging] = useState(false);

  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const [viewportMode, setViewportMode] = useState(() => isMobile ? 'mobile' : 'desktop');
  const [mobileTab, setMobileTab] = useState('editor');
  const [editDevicePreview, setEditDevicePreview] = useState(false);
  // A real iframe gives device previews their own responsive CSS viewport.
  const devicePreview = viewportMode !== 'desktop' || isMobile;
  const livePreview = devicePreview ? !editDevicePreview : previewRenderMode === 'live';
  const designerSurface = theme.palette.mode === 'dark' ? theme.palette.background.paper : '#fffdfa';
  const designerCanvas = theme.palette.mode === 'dark' ? theme.palette.background.default : '#f3efeb';
  const designerAccent = theme.palette.mode === 'dark' ? '#e8b9d0' : '#713654';

  const layoutArea = activePage === 'brand' ? 'brands' : activePage;
  const activePageConfig = DESIGNER_PAGES.find((page) => page.value === activePage)
    || { label: layoutRegistry.routes[layoutArea]?.label || 'Custom pages', previewPath: layoutRegistry.routes[layoutArea]?.path };
  const [retryPreview, setRetryPreview] = useState(0);
  const customPage = activePage === 'custom-pages';
  const enquiriesLayout = activePage === 'my-enquiries';
  const customTarget = customPage ? getLayoutEditorTarget(storefrontDesign, 'custom-pages', customSlug) : null;
  const reactProductPage = activePage === 'product' && Boolean(reactTheme?.components.ProductPage);
  const productDetailFlow = reactProductPage ? THEMED_PRODUCT_DETAILS_FLOW : undefined;
  const activeLayout = reactProductPage ? null : getPageTemplate(storefrontDesign, layoutArea);
  const reactPage = hasReactLayout(reactTheme, layoutArea);
  const layoutSelection = !useBuiltInEditor && (layoutEditor
    || (customPage && { area: 'custom-pages', id: customTarget.activeId })
    || ((reactPage || activeLayout || enquiriesLayout) && { area: layoutArea, id: previewLayoutId }));
  const reactArea = hasReactLayout(reactTheme, layoutSelection?.area) ? layoutSelection.area : null;
  const usingNativePreview = !layoutSelection || Boolean(reactArea);
  const selectedPageLayout = getLayoutEditorTarget(storefrontDesign, layoutArea, previewLayoutId);
  const renderedLayout = reactPage ? null : usingNativePreview ? activeLayout : selectedPageLayout.item;
  const canUseNativeContent = !customPage && !enquiriesLayout
    && (!renderedLayout || Boolean(findBlock(renderedLayout.blocks, 'page-content', storefrontDesign)));
  const previewTarget = useDesignerPreviewPath(activePage, customTarget?.activeId ? `/${customTarget.activeId}` : activePageConfig.previewPath || '/', retryPreview);

  const selectLayout = (selection) => {
    if (loadError) return;
    const { area, id } = selection;
    setUseBuiltInEditor(false);
    if (area !== layoutSelection?.area) {
      setPreviewRenderMode('mock');
      if (hasReactLayout(reactTheme, area)) setEditDevicePreview(true);
    }
    setLayoutEditor(selection);
    setPagePickerAnchor(null);
    setMobileTab('editor');
    if (area === 'custom-pages') {
      setActivePage(area);
      setCustomSlug(id || '');
    } else if (layoutRegistry.routes[area]) {
      setActivePage(area === 'brands' ? 'brand' : area);
      setPreviewLayoutId(id || '');
    }
  };

  const openLayouts = (area = layoutArea, id, blockIds) => selectLayout({ area, id: id ?? (area === layoutArea
    ? customPage ? customTarget.activeId : previewLayoutId : undefined), blockIds });
  const editLayoutBlock = (region, blockIds, partId) => {
    if (reactTheme && !partId) {
      const field = themeSettingsBlock(reactTheme, blockIds[0]);
      if (field) { selectLayout({ ...field, previewBlock: blockIds[0], previewRegion: region }); return; }
      if (hasReactLayout(reactTheme, region)) { openLayouts(region, undefined, blockIds); return; }
    }
    if (region === 'body' && partId && storefrontDesign?.parts?.[partId]?.region === 'body') {
      selectLayout({ area: 'parts', id: partId, blockIds });
      return;
    }
    const area = region && region !== 'body' ? region : layoutArea;
    if (area === 'custom-pages' && blockIds[0] === PAGE_BANNER_SELECTION) {
      selectLayout({ area, id: customTarget.activeId, view: 'banner' });
      return;
    }
    const id = layoutEditor?.area === area ? layoutEditor.id : undefined;
    openLayouts(area, id, blockIds);
  };
  const layoutTarget = layoutSelection && !reactArea && getLayoutEditorTarget(storefrontDesign, layoutSelection.area, layoutSelection.id);
  const selectedLayoutBlockPath = layoutTarget && findLayoutBlockPath(layoutTarget.item?.blocks, layoutSelection.blockIds);
  const selectedLayoutBlock = layoutSelection?.view === 'banner'
    ? PAGE_BANNER_SELECTION : (selectedLayoutBlockPath || undefined)?.split('/').at(-1);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const { notify } = useNotification();
  const { hasPermission } = useAuth();
  const canManageAdvancedSettings = hasPermission(PERMISSIONS.SETTINGS_ADVANCED);
  const { settings, refreshSettings, mode: storeMode, features } = useContext(SettingsContext) || {};
  const liveSettingsRef = useRef(settings);
  liveSettingsRef.current = settings;

  const getInheritedBlocksForSection = useCallback((sec) => {
    if (!sec) return [];
    if (sec.type === 'hero-carousel') {
      const slides = settings?.homepage?.heroSlides?.length ? settings.homepage.heroSlides : null;
      return Array.isArray(slides) && slides.length ? slides.map((slide) => ({ ...slide, title: getHeroTitle(slide.title, storeMode) })) : [
        {
          eyebrow: 'Fresh drops, sharper prices',
          title: 'Shop the Latest',
          subtitle: 'Discover thousands of products at great prices.',
          buttonText: 'Shop Now',
          buttonLink: '/products',
          image: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?auto=format&fit=crop&w=1800&q=80',
          color: '#ffffff',
        },
      ];
    }
    if (sec.type === 'value-props' || sec.type === 'trust-badges') {
      const items = settings?.homepage?.valueProps?.length ? settings.homepage.valueProps : null;
      return Array.isArray(items) && items.length ? items : [
        { icon: 'shipping', title: 'Fast Delivery', text: 'Reliable shipping on every order' },
        { icon: 'offers', title: 'Daily Offers', text: 'Fresh deals across top categories' },
        { icon: 'secure', title: 'Secure Payments', text: 'Protected checkout experience' },
        { icon: 'support', title: 'Easy Support', text: 'Help when shoppers need it' },
      ];
    }
    if (sec.type === 'promo-banners') {
      const items = settings?.homepage?.promoBanners?.length ? settings.homepage.promoBanners : null;
      return Array.isArray(items) && items.length ? items : [
        { title: 'Limited Offer', subtitle: 'Fresh deals and curated picks.', ctaText: 'Shop Now', link: '/products', color: '#fff7ed', accentColor: '#f97316' },
        { title: 'New Arrivals', subtitle: 'Browse what just landed.', ctaText: 'Explore', link: '/products?sort=newest', color: '#ecfeff', accentColor: '#0891b2' },
        { title: 'Featured Edit', subtitle: 'Handpicked products for your shoppers.', ctaText: 'View Edit', link: '/products?featured=true', color: '#f0fdf4', accentColor: '#16a34a' },
      ];
    }
    if (sec.type === 'category-shortcuts') {
      return settings?.homepage?.categoryTiles?.length ? settings.homepage.categoryTiles : [];
    }
    return [];
  }, [settings, storeMode]);

  // FSM helper transitions
  const selectSection = (section) => {
    setUseBuiltInEditor(true);
    setPanelView({ mode: 'section-editor', sectionId: section?.id || null, componentKey: null, blockKey: null, blockIndex: null });
    if (!devicePreview) setPreviewRenderMode('mock');
    setMobileTab('editor');
  };

  const openProductBlockPicker = (section, insertion) => {
    setUseBuiltInEditor(true);
    setPanelView({ mode: 'section-editor', sectionId: section.id, componentKey: null,
      blockInsertion: { ...insertion, anchorEl: isMobile ? null : insertion.anchorEl } });
  };

  const focusBlock = (blockKey, blockIndex) => {
    setPanelView((prev) => ({ ...prev, blockKey, blockIndex }));
  };

  const clearBlockFocus = () => {
    setPanelView((prev) => ({ ...prev, blockKey: null, blockIndex: null }));
  };

  const handleInlineBlockFocus = (sectionId, blockKey, blockIndex) => {
    setUseBuiltInEditor(true);
    setPanelView({ mode: 'section-editor', sectionId, componentKey: null, blockKey, blockIndex });
    if (!devicePreview) setPreviewRenderMode('mock');
  };

  const selectPreviewBlock = (sectionId, id) => {
    const field = /^field:(items|slides):(\d+)$/.exec(id);
    if (id.startsWith('builtin:')) handleInlineBlockFocus(sectionId, 'detailsBlockOrder', id.slice(8));
    else if (field) handleInlineBlockFocus(sectionId, field[1], Number(field[2]));
    else handleInlineBlockFocus(sectionId, 'heroBlocks', id);
    setMobileTab('editor');
  };

  const openComponentEditor = (componentKey) => {
    setUseBuiltInEditor(true);
    setPanelView({ mode: 'theme-settings', sectionId: null, componentKey, blockKey: null, blockIndex: null });
    if (!devicePreview) setPreviewRenderMode('mock');
    setMobileTab('editor');
  };

  const editBuiltInLayout = (type) => {
    const component = {
      'native-header': 'headerLayout', 'native-footer': 'footer',
      'native-announcement': 'announcementBar', 'store-announcement': 'announcementBar',
    }[type] || (type ? null : { header: 'headerLayout', footer: 'footer' }[layoutSelection?.area]);
    if (component || layoutSelection?.area === 'styles') {
      openComponentEditor(component);
      return;
    }
    setUseBuiltInEditor(true);
    backToTree();
  };

  const selectPreviewComponent = (component) => {
    const region = component?.startsWith('header') || component === 'announcementBar' ? 'header' : component === 'footer' ? 'footer' : '';
    if (hasReactLayout(reactTheme, region)) {
      selectLayout({ area: region, blockIds: reactTheme.components.shellSettings ? [component] : [] });
      return;
    }
    const type = component === 'announcementBar' ? 'native-announcement' : region === 'header' ? 'native-header' : 'native-footer';
    const previewingPart = layoutTarget?.shellRegion && layoutSelection.area === region;
    const part = previewingPart ? layoutTarget.item : getShellPart(storefrontDesign, region);
    const block = part && findBlock(part.blocks, type, storefrontDesign);
    if (part) openLayouts(region, previewingPart ? layoutTarget.activeId : undefined, block ? [block.id] : undefined);
    else openComponentEditor(component);
  };

  const backToTree = () => {
    setPanelView({ mode: 'tree', sectionId: null, componentKey: null, blockKey: null, blockIndex: null });
  };

  // Derived properties from active FSM state
  const assignmentKey = PAGE_TEMPLATE_ASSIGNMENT_KEYS[activePage];
  const pageGroup = DESIGNER_PAGE_GROUP_MAP[activePage];
  const currentPageSettings = pageSettings[activePage];
  const { templates: alternateTemplates, defaults: defaultTemplate } = useMemo(() => {
    const { alternateTemplates: templates, ...defaults } = currentPageSettings || {};
    return { templates: Array.isArray(templates) ? templates : [], defaults };
  }, [currentPageSettings]);
  const selectedTemplate = alternateTemplates.find(({ id }) => id === selectedTemplateIds[activePage]);
  const [previewProductSlug, setPreviewProductSlug] = useState('');
  const assignedSlugs = (assignmentKey && selectedTemplate?.[assignmentKey]) || [];
  const productPreviewOptions = activePage === 'product' ? (assignedSlugs.length
    ? assignedSlugs.map(slug => ({ slug, name: previewTarget.records?.find(record => record.slug === slug)?.name || slug }))
    : previewTarget.records || []) : [];
  const selectedProductPreview = productPreviewOptions.find(({ slug }) => slug === previewProductSlug) || productPreviewOptions[0];
  const assignedPreviewSlug = selectedProductPreview?.slug || assignedSlugs[0];
  const editablePageSettings = assignmentKey
    ? selectedTemplate?.settings || defaultTemplate
    : currentPageSettings;
  const productSections = getEditablePageSections({ productPage: editablePageSettings }, 'product');
  const pageSections = editablePageSettings?.productRows || [];
  const editableSections = activePage === 'home' ? sections
    : [...(activePage === 'product' ? productSections : []), ...pageSections, ...sections.filter(({ placement }) => placement === 'header' || placement === 'footer')];
  const isSharedSection = (section) => section?.placement === 'header' || section?.placement === 'footer';
  const editSection = panelView.mode === 'section-editor'
    ? editableSections.find((s) => s.id === panelView.sectionId) || null
    : null;

  const activeComponent = panelView.mode === 'theme-settings' ? panelView.componentKey : null;
  useEffect(() => {
    if (panelView.mode !== 'section-editor') return;
    if (!editSection) {
      setPanelView({ mode: 'tree', sectionId: null, componentKey: null });
    } else if (panelView.blockKey === 'heroBlocks' && !findDesignerBlock(editSection.heroBlocks || [], panelView.blockIndex)) {
      setPanelView((previous) => ({ ...previous, blockKey: null, blockIndex: null }));
    }
  }, [editSection, panelView.mode, panelView.blockKey, panelView.blockIndex]);

  const getBlockLabel = (section, blockKey, blockIndex) => {
    if (!section || blockKey == null || blockIndex == null) return null;
    if (blockKey === 'detailsBlockOrder') return PRODUCT_DETAILS_LABELS[blockIndex];
    if (blockKey === 'heroBlocks') {
      const result = findDesignerBlock(section.heroBlocks || [], blockIndex);
      return result?.block.text || result?.block.title || result?.block.type;
    }
    const blocks = section[blockKey];
    if (!Array.isArray(blocks) || !blocks[blockIndex]) return null;
    const block = blocks[blockIndex];
    return block.title || block.heading || block.name || block.author || block.kicker || `${blockKey} ${blockIndex + 1}`;
  };

  useEffect(() => {
    if (!settings) return;
    if (draftHydratedRef.current) return;
    if (settings.theme)          setThemeSettings(settings.theme);
    if (settings.componentStyles) setComponentStyles(settings.componentStyles);
    if (settings.nav)            setNavSettings(settings.nav);
    if (settings.footer)         setFooterSettings(settings.footer);
    if (settings.announcement)   setAnnouncementSettings(settings.announcement);
    if (settings.advanced)       setAdvancedSettings({ customCSS: settings.advanced.customCSS || '' });
    // Load all per-page settings into the unified map
    const pgs = {};
    const pageKeys    = ['productPage', 'categoryPage', 'catalog', 'blogPage', 'brandsPage', 'accountPage', 'cartPage', 'checkoutPage', 'wishlistPage', 'searchPage', 'notFoundPage', 'ordersPage'];
    const pageMapKeys = ['product',    'category',     'collection', 'blog',   'brand',      'account',     'cart',     'checkout',     'wishlist',     'search',     'not-found',    'orders'];
    pageKeys.forEach((k, i) => { if (settings[k]) pgs[pageMapKeys[i]] = settings[k]; });
    setPageSettings(pgs);
  }, [settings]);

  // Compatibility links from System Settings can open the relevant page or
  // inspector without creating a second editor surface.
  useEffect(() => {
    const requestedPage = searchParams.get('page');
    const requestedComponent = searchParams.get('component');
    if (requestedPage && DESIGNER_PAGES.some((page) => page.value === requestedPage && page.status === 'active')) {
      setActivePage(requestedPage);
    }
    if (requestedComponent && DESIGNER_COMPONENTS.some((component) => (
      component.value === requestedComponent
      && (!component.requiresAdvanced || canManageAdvancedSettings)
    ))) {
      setUseBuiltInEditor(true);
      setPanelView({ mode: 'theme-settings', sectionId: null, componentKey: requestedComponent, blockKey: null, blockIndex: null });
    }
  }, [searchParams, canManageAdvancedSettings]);

  const applyDraftPayload = useCallback((payload = [], baseGroups = {}, defaults = {}) => {
    const grouped = payload.reduce((result, entry) => {
      if (!entry?.group || !entry?.key) return result;
      if (entry.operation === 'delete') return result;
      if (!result[entry.group]) result[entry.group] = {};
      result[entry.group][entry.key] = entry.value;
      return result;
    }, {});

    const resetTargets = payload
      .filter((entry) => entry?.operation === 'delete')
      .map(({ group, key }) => ({ group, key }));
    const mergeGroup = (group) => {
      const next = { ...(baseGroups[group] || {}) };
      const defaultGroup = defaults[group] || {};
      resetTargets
        .filter((target) => target.group === group)
        .forEach(({ key }) => {
          if (key === null) {
            Object.keys(next).forEach((existingKey) => delete next[existingKey]);
            Object.assign(next, defaultGroup);
          } else if (Object.prototype.hasOwnProperty.call(defaultGroup, key)) next[key] = defaultGroup[key];
          else delete next[key];
        });
      Object.assign(next, grouped[group] || {});
      return next;
    };

    const merged = {};
    [...new Set([
      ...Object.keys(baseGroups || {}),
      ...Object.keys(grouped),
      ...resetTargets.map((target) => target.group),
    ])].forEach((group) => {
      merged[group] = mergeGroup(group);
    });

    if (merged.theme) setThemeSettings(merged.theme);
    if (merged.componentStyles) setComponentStyles(merged.componentStyles);
    if (merged.nav) setNavSettings(merged.nav);
    if (merged.footer) setFooterSettings(merged.footer);
    if (merged.announcement) setAnnouncementSettings(merged.announcement);
    if (merged.advanced) setAdvancedSettings({ customCSS: merged.advanced.customCSS || '' });
    setStorefrontDesign(getStorefrontDesign(merged));
    layoutEditedRef.current = false;

    const nextPages = Object.entries(DESIGNER_PAGE_GROUP_MAP).reduce((result, [page, group]) => {
      if (merged[group]) result[page] = merged[group];
      return result;
    }, {});
    if (Object.keys(nextPages).length) setPageSettings(nextPages);
    if (merged.homepage?.sections) {
      sectionsRef.current = merged.homepage.sections;
      setSections(merged.homepage.sections);
    }
    return { groups: merged, resetTargets };
  }, [setPageSettings]);

  const fetchSections = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [homepage, draftState, designState, liveLayouts] = await Promise.all([
        getSettingsGroup('homepage'),
        getDesignDraft(...(draftKey ? [draftKey] : [])),
        getDesignState().catch(() => ({ groups: {}, sources: {}, defaults: {} })),
        getSettingsGroup(layoutRegistry.group),
      ]);
      setLiveLayouts(liveLayouts);
      setReactConfigEdit(null);
      setDesignSources(designState?.sources || {});
      setDesignDefaults(designState?.defaults || {});
      const existingDraft = draftState?.draft || null;
      setDraftConflicts(draftState?.conflicts || []);
      if (draftKey && !existingDraft) throw new Error('This named draft is no longer available.');
      const baseGroups = { ...liveSettingsRef.current, ...designState?.groups, homepage, [layoutRegistry.group]: liveLayouts };
      const draftResult = applyDraftPayload(existingDraft?.payload || [], baseGroups, designState?.defaults || {});
      const initialSections = draftResult?.groups?.homepage?.sections || homepage?.sections || [];
      if (existingDraft) {
        draftHydratedRef.current = true;
        setDraft(existingDraft);
        setDraftDeletes(draftResult?.resetTargets || []);
      } else {
        setDraft(null);
        setDraftDeletes([]);
      }
      setSections(initialSections);
      sectionsRef.current = initialSections;
      setDesignHistory([{ sections: initialSections }], 0);
      setLoadError(null);
    } catch (error) {
      const message = error?.response?.data?.error?.message || error?.message || 'Failed to load homepage sections';
      setLoadError(message);
      notify(message, 'error');
    } finally {
      setLoading(false);
    }
  }, [applyDraftPayload, draftKey, notify, setDesignHistory, setDraftDeletes]);

  useEffect(() => {
    fetchSections();
  }, [fetchSections]);

  const handleUseLive = async () => {
    setUsingLive(true);
    try {
      await discardDesignDraft(draft.revision, ...(draftKey ? [draftKey] : []));
      draftHydratedRef.current = false;
      setDirty(false);
      setUseLiveOpen(false);
      setPanelView({ mode: 'tree', sectionId: null, componentKey: null, blockKey: null, blockIndex: null });
      if (draftKey) navigate('/admin/store-designer', { replace: true });
      else await fetchSections();
    } catch (error) {
      notify(error.response?.data?.error?.message || 'Could not load the live design. Please retry.', 'error');
    } finally {
      setUsingLive(false);
    }
  };

  const clearDraftDelete = (group, key = null) => {
    setDraftDeletes((current) => current.filter((target) => (
      target.group !== group || (key !== null && target.key !== null && target.key !== key)
    )));
  };

  const stagedHomepage = useMemo(() => Object.fromEntries((draft?.payload || [])
    .filter(({ group, key, operation }) => group === 'homepage' && key !== 'sections' && operation !== 'delete')
    .map(({ key, value }) => [key, value])), [draft]);
  const sectionPresets = useMemo(() => ({
    ...settings?.sectionPresets,
    ...Object.fromEntries((draft?.payload || [])
      .filter(({ group, operation }) => group === 'sectionPresets' && operation !== 'delete')
      .map(({ key, value }) => [key, value])),
  }), [draft, settings?.sectionPresets]);

  const buildDraftPayload = (basePayload) => {
    const groupResets = new Set(draftDeletes.filter((target) => target.key === null).map((target) => target.group));
    const keyResets = new Set(draftDeletes.filter((target) => target.key !== null).map((target) => `${target.group}.${target.key}`));
    const deleteKeys = new Set();
    const latest = new Map(basePayload.map((entry) => [`${entry.group}.${entry.key}`, entry]));
    const writes = [...latest.values()].filter((entry) => {
      const targetKey = `${entry.group}.${entry.key}`;
      const shouldDelete = groupResets.has(entry.group) || keyResets.has(targetKey);
      if (shouldDelete) deleteKeys.add(targetKey);
      return !shouldDelete;
    });

    draftDeletes.forEach(({ group, key }) => {
      if (key !== null) deleteKeys.add(`${group}.${key}`);
    });
    Object.entries(designSources || {}).forEach(([group, sources]) => {
      if (!groupResets.has(group)) return;
      Object.entries(sources || {})
        .filter(([, source]) => source === 'custom')
        .forEach(([key]) => deleteKeys.add(`${group}.${key}`));
    });

    const deletes = [...deleteKeys].map((target) => {
      const separator = target.indexOf('.');
      return {
        group: target.slice(0, separator),
        key: target.slice(separator + 1),
        operation: 'delete',
      };
    });
    return [...writes, ...deletes];
  };

  const handleSave = async () => {
    if (loadError) {
      notify('Cannot save: store sections failed to load. Please retry loading first.', 'error');
      return;
    }
    const sectionsToSave = sectionsRef.current;
    const invalidPromo = !reactTheme && sectionsToSave.find((section) => {
      if (section.type !== 'promo-banners') return false;
      const items = Array.isArray(section.items) ? section.items : section.banners;
      return !isValidPromoLink(section.ctaLink) ||
        (Array.isArray(items) && items.some((item) => !isValidPromoLink(item?.link)));
    });
    if (invalidPromo) {
      selectSection(invalidPromo);
      notify('Use a store path starting with / or an HTTP or HTTPS URL for promo links.', 'error');
      return;
    }
    setSaving(true);
    const savedEditRevision = designEditRevision.current;
    try {
      // Map unified pageSettings back to their API groups
      const pageEntries = Object.entries(pageSettings || {}).flatMap(([pg, vals]) =>
        Object.entries(vals || {}).map(([key, value]) => ({ key, value, group: DESIGNER_PAGE_GROUP_MAP[pg] || pg }))
      );
      const payload = buildDraftPayload([
        ...(draft?.payload || []).filter(({ group, operation }) => operation !== 'delete' && (group !== 'advanced' || canManageAdvancedSettings)),
        { key: 'sections', value: sectionsToSave, group: 'homepage' },
        ...Object.entries(themeSettings || {}).map(([key, value]) => ({ key, value, group: 'theme' })),
        ...Object.entries(componentStyles || {}).map(([key, value]) => ({ key, value, group: 'componentStyles' })),
        ...Object.entries(navSettings || {}).map(([key, value]) => ({ key, value, group: 'nav' })),
        ...Object.entries(footerSettings || {}).map(([key, value]) => ({ key, value, group: 'footer' })),
        ...Object.entries(announcementSettings || {}).map(([key, value]) => ({ key, value, group: 'announcement' })),
        ...(canManageAdvancedSettings ? Object.entries(advancedSettings || {}).map(([key, value]) => ({ key, value, group: 'advanced' })) : []),
        ...pageEntries,
        ...(reactTheme && reactConfigEdit ? [{ group: layoutRegistry.group, key: themeConfigKey(reactTheme.id),
          value: serializeReactThemeConfig(reactTheme, reactConfigEdit) }] : []),
        ...(layoutEditedRef.current && storefrontDesign
          ? [{ group: layoutRegistry.group, key: layoutRegistry.key, value: storefrontDesign }]
          : []),
      ]);
      const savedDraft = await saveDesignDraft(payload, draft?.revision, ...(draftKey ? [draftKey] : []));
      setDraft(savedDraft);
      if (designEditRevision.current === savedEditRevision && sectionsRef.current === sectionsToSave) {
        layoutEditedRef.current = false;
        setDraftDeletes((savedDraft?.payload || []).filter((entry) => entry.operation === 'delete').map(({ group, key }) => ({ group, key })));
      }
      try {
        const latestDraftState = await getDesignDraft(...(draftKey ? [draftKey] : []));
        setDraftConflicts(latestDraftState?.conflicts || []);
      } catch (error) {
        setLoadError('Draft saved, but conflict status could not be refreshed. Retry loading before publishing.');
      }
      notify('Design draft saved. Publish it when the storefront is ready.', 'success');
      if (sectionsRef.current === sectionsToSave && designEditRevision.current === savedEditRevision) {
        setDirty(false);
        setDesignHistory([{ sections: sectionsRef.current }], 0);
      } else {
        setDirty(true);
      }
    } catch (error) {
      notify(error.response?.data?.error?.message || 'Failed to save design draft', 'error');
    } finally {
      setSaving(false);
    }
  };

  const openVersionHistory = async () => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    try {
      const result = await getDesignVersions(30);
      setDesignVersions(result?.versions || []);
    } catch (error) {
      notify(error.response?.data?.error?.message || 'Failed to load published design history', 'error');
    } finally {
      setHistoryLoading(false);
    }
  };

  const requestVersionRestore = (version) => {
    setHistoryOpen(false);
    setPendingVersion(version);
  };

  const handleRestoreVersion = async () => {
    if (!pendingVersion) return;
    setRestoringVersionId(pendingVersion.id);
    try {
      const restored = await restoreDesignVersion(pendingVersion.id, draft?.revision);
      const designState = await getDesignState().catch(() => ({
        groups: settings || {},
        sources: designSources,
        defaults: designDefaults,
      }));
      const draftResult = applyDraftPayload(
        restored?.draft?.payload || [],
        { ...settings, ...designState?.groups },
        designState?.defaults || {},
      );
      setDesignSources(designState?.sources || {});
      setDesignDefaults(designState?.defaults || {});
      setDraft(restored?.draft || null);
      setReactConfigEdit(null);
      setDraftDeletes(draftResult.resetTargets || []);
      draftHydratedRef.current = true;
      const nextSections = draftResult.groups?.homepage?.sections || [];
      setDesignHistory([{ sections: nextSections }], 0);
      setDirty(false);
      setPendingVersion(null);
      notify(`Version ${pendingVersion.revision} restored into the design draft. Review it, then publish when ready.`, 'success');
    } catch (error) {
      notify(error.response?.data?.error?.message || 'Failed to restore published design version', 'error');
    } finally {
      setRestoringVersionId(null);
    }
  };

  const handleDiscard = async () => {
    setDiscarding(true);
    try {
      await discardDesignDraft(draft.revision, ...(draftKey ? [draftKey] : []));
      draftHydratedRef.current = false;
      setDraft(null);
      setDirty(false);
      setDiscardOpen(false);
      notify('Design draft discarded.', 'success');
      if (draftKey) navigate('/admin/store-designer', { replace: true });
      else await fetchSections();
    } catch (error) {
      notify(error.response?.data?.error?.message || 'Failed to discard the design draft.', 'error');
    } finally {
      setDiscarding(false);
    }
  };

  const handlePublish = async () => {
    if (loadError) {
      notify('Cannot publish: store sections failed to load. Please retry loading first.', 'error');
      return;
    }
    if (!draft || dirty) return;
    setPublishing(true);
    try {
      await publishDesignDraft(draft.revision, publishConflict?.conflictToken, ...(draftKey ? [draftKey] : []));
      setLiveLayouts(live => applyReactThemeDraft(live, draft));
      setReactConfigEdit(null);
      draftHydratedRef.current = false;
      setDraft(null);
      setDraftConflicts([]);
      setDraftDeletes([]);
      setPublishOpen(false);
      notify('Design draft published to the storefront.', 'success');
      if (draftKey) navigate('/admin/store-designer', { replace: true });
      const [state, refreshed] = await Promise.allSettled([getDesignState(), refreshSettings?.()]);
      if (state.status === 'fulfilled') {
        setDesignSources(state.value?.sources || {});
        setDesignDefaults(state.value?.defaults || {});
      }
      if (state.status === 'rejected' || refreshed.status === 'rejected') {
        notify('Published successfully. Reload Store Designer to refresh its view.', 'warning');
      }
    } catch (error) {
      const apiError = error.response?.data?.error;
      if (apiError?.code === 'DRAFT_CONFLICT' && apiError.details?.conflictToken) {
        setPublishConflict(apiError.details);
        return;
      }
      if (apiError?.details?.conflicts?.length) {
        setDraftConflicts(apiError.details.conflicts);
        setPublishOpen(false);
        return;
      }
      notify(error.response?.data?.error?.message || error?.message || 'Publish failed. Review the latest design changes and try again.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const recordHistory = (entry) => {
    const { entries, index } = historyRef.current;
    const nextHistory = entries.slice(0, index + 1);
    const previous = nextHistory[index];
    if (index === entries.length - 1 && entry.mergeKey && previous?.mergeKey === entry.mergeKey) {
      const { before, beforeDeletes } = previous.change;
      nextHistory[index] = { ...entry, change: { ...entry.change, before, beforeDeletes } };
      setDesignHistory(nextHistory, index);
    } else setDesignHistory([...nextHistory, entry], nextHistory.length);
  };

  const update = (next, skipHistory = false) => {
    sectionsRef.current = next;
    setSections(next);
    clearDraftDelete('homepage');
    setDirty(true);
    if (!skipHistory) recordHistory({ sections: next });
  };

  const restoreHistorySections = (index) => {
    const { sections: next } = history[index];
    setDesignHistory(history, index);
    sectionsRef.current = next;
    setSections(next);
    setDirty(true);
    if (panelView.sectionId && activePage === 'home' && !next.some((section) => section.id === panelView.sectionId)) backToTree();
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      const change = history[historyIndex].change;
      if (change) {
        designEditRevision.current += 1;
        change.setValue(change.before);
        setDraftDeletes(change.beforeDeletes);
      }
      restoreHistorySections(historyIndex - 1);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      const change = history[historyIndex + 1].change;
      if (change) {
        designEditRevision.current += 1;
        change.setValue(change.after);
        setDraftDeletes(change.afterDeletes);
      }
      restoreHistorySections(historyIndex + 1);
    }
  };

  const move = (index, dir, area = null) => {
    const next = [...sections];
    const current = next[index];
    if (!current) return;

    const belongsToArea = (section) => {
      if (!area) return true;
      return (section?.placement || 'template') === area;
    };

    let target = index + dir;
    while (target >= 0 && target < next.length && !belongsToArea(next[target])) {
      target += dir;
    }
    if (target < 0 || target >= next.length || !belongsToArea(current)) return;

    [next[index], next[target]] = [next[target], next[index]];
    update(next);
  };

  const reorderSection = (fromIndex, insertIndex, area = null) => {
    const moving = sections[fromIndex];
    if (!moving) return;

    const belongsToArea = (section) => {
      if (!area) return true;
      return (section?.placement || 'template') === area;
    };
    if (!belongsToArea(moving)) return;

    const areaIndexes = sections
      .map((section, index) => ({ section, index }))
      .filter(({ section }) => belongsToArea(section))
      .map(({ index }) => index);
    const minIndex = areaIndexes[0] ?? 0;
    const maxInsertIndex = (areaIndexes[areaIndexes.length - 1] ?? sections.length - 1) + 1;
    const boundedInsertIndex = Math.max(minIndex, Math.min(insertIndex, maxInsertIndex));
    const adjustedInsertIndex = fromIndex < boundedInsertIndex ? boundedInsertIndex - 1 : boundedInsertIndex;
    if (fromIndex === adjustedInsertIndex) return;

    const next = [...sections];
    const [removed] = next.splice(fromIndex, 1);
    next.splice(adjustedInsertIndex, 0, removed);
    update(next);
    selectSection(removed);
  };

  const toggle = (index) => {
    const next = [...sections];
    const isCurrentlyEnabled = next[index].enabled !== false;
    next[index] = { ...next[index], enabled: !isCurrentlyEnabled };
    update(next);
  };

  const remove = (index) => {
    const removedId = sections[index]?.id;
    const next = sections.filter((_, i) => i !== index);
    update(next);
    if (removedId && panelView.sectionId === removedId) backToTree();
  };

  const duplicate = (section) => {
    const idx = sections.findIndex((s) => s.id === section.id);
    const copy = { ...section, id: `${section.type}-${Date.now()}` };
    const next = [...sections];
    next.splice(idx + 1, 0, copy);
    update(next);
  };

  const removeSectionById = (section) => {
    const index = sections.findIndex((item) => item.id === section?.id);
    if (index >= 0) remove(index);
  };

  const duplicateSection = (section) => {
    if (!section) return;
    const index = sections.findIndex((item) => item.id === section.id);
    const copy = {
      ...section,
      id: `${section.id || section.type}-copy-${Date.now()}`,
      title: section.title ? `${section.title} Copy` : section.title,
    };
    const next = [...sections];
    next.splice(index >= 0 ? index + 1 : next.length, 0, copy);
    update(next);
    selectSection(copy);
  };

  const handlePageSettingChange = (page, value) => {
    const pageSnapshot = pageSettingsRef.current;
    const previous = pageSnapshot[page] || {};
    const apply = (settings) => typeof value === 'function' ? value(settings) : value;
    let next;
    if (PAGE_TEMPLATE_ASSIGNMENT_KEYS[page]) {
      const { alternateTemplates: templates, ...defaults } = previous;
      const selectedId = selectedTemplateIds[page];
      next = Array.isArray(templates) && templates.some(({ id }) => id === selectedId)
        ? { ...previous, alternateTemplates: templates.map((template) => template.id === selectedId
          ? { ...template, settings: apply(template.settings) } : template) }
        : { ...apply(defaults), ...(Array.isArray(templates) && { alternateTemplates: templates }) };
    } else next = apply(previous);
    changeDesignSetting(DESIGNER_PAGE_GROUP_MAP[page] || page, null, setPageSettings, pageSnapshot, {
      ...pageSnapshot, [page]: next,
    });
  };

  const changePageSections = (productRows) => {
    handlePageSettingChange(activePage, (current) => ({ ...current, productRows }));
  };

  const updatePageTemplates = (templates) => {
    const pageSnapshot = pageSettingsRef.current;
    changeDesignSetting(pageGroup, null, setPageSettings, pageSnapshot, {
      ...pageSnapshot,
      [activePage]: { ...pageSnapshot[activePage], alternateTemplates: templates },
    });
  };

  const removePageSection = () => {
    changePageSections(pageSections.filter((section) => section.id !== editSection.id));
    backToTree();
  };

  const duplicatePageSection = () => {
    const index = pageSections.findIndex((section) => section.id === editSection.id);
    const copy = { ...editSection, id: `page-section-${crypto.randomUUID()}` };
    const next = [...pageSections];
    next.splice(index + 1, 0, copy);
    changePageSections(next);
    selectSection(copy);
  };

  // Debounce live-preview updates from inline field edits. Color pickers
  // fire onChange on every mouse pixel inside the picker; without a debounce
  // the entire preview tree re-renders at 60+ fps while dragging, janking
  // the UI. The setDirty + sections update stay immediate so the editor
  // input remains responsive, but the downstream preview re-render is
  // coalesced to ~200ms.
  const livePreviewRef = useRef({ value: null, timer: null });
  const changeProductInfo = (id, apply) => handlePageSettingChange('product', (current) => ({
    ...current, sections: getEditablePageSections({ productPage: current }, 'product').map((section) =>
      section.id === id && section.type === 'product-info' ? apply(section) : section),
  }));

  const handleInlineFieldChange = (key, value, detailInsertion) => {
    if (!panelView.sectionId) return;
    if (pageSections.some((section) => section.id === panelView.sectionId)) {
      handlePageSettingChange(activePage, (current) => ({
        ...current,
        productRows: current.productRows.map((section) =>
          section.id === panelView.sectionId ? updateSectionField(section, key, value) : section),
      }));
      return;
    }
    if (activePage === 'product' && !isSharedSection(editSection)) {
      if (editSection?.type === 'product-info' && key === 'heroBlocks') {
        commitHeroBlocks(editSection, value, detailInsertion);
        return;
      }
      handlePageSettingChange('product', (current) => ({ ...current, sections: getEditablePageSections({ productPage: current }, 'product').map((section) =>
        section.id === panelView.sectionId ? updateSectionField(section, key, value) : section) }));
      return;
    }
    const next = sectionsRef.current.map((section) =>
      section.id === panelView.sectionId ? updateSectionField(section, key, value) : section
    );
    update(next, true);
  };

  const handleInlineFieldBlur = () => {
    if (activePage !== 'home' && !isSharedSection(editSection)) return;
    // Commit the current state to the undo/redo history on input blur
    const currentSections = sectionsRef.current;
    const currentHead = history[historyIndex];
    const currentHeadSections = currentHead?.sections;
    if (currentHead && JSON.stringify(currentHeadSections) === JSON.stringify(currentSections)) {
      return;
    }
    recordHistory({ sections: currentSections });
  };

  const commitHeroBlocks = (section, heroBlocks, detailInsertion) => {
    const apply = (current) => {
      const next = { ...current, heroBlocks };
      if (detailInsertion) {
        const order = getProductDetailsOrder(current, productDetailFlow);
        const insertAt = detailInsertion.after === null ? 0 : order.indexOf(detailInsertion.after) + 1;
        order.splice(insertAt, 0, customDetailKey(detailInsertion.id));
        next.detailsBlockOrder = getProductDetailsOrder({ ...next, detailsBlockOrder: order }, productDetailFlow);
      } else if (current.detailsBlockOrder) next.detailsBlockOrder = getProductDetailsOrder(next, productDetailFlow);
      return next;
    };
    if (activePage === 'home' || isSharedSection(section)) {
      update(sectionsRef.current.map((item) => item.id === section.id ? apply(item) : item));
    } else if (section.type === 'product-info') {
      changeProductInfo(section.id, apply);
    } else {
      changePageSections(pageSections.map((item) => item.id === section.id ? apply(item) : item));
    }
  };

  const reorderHeroBlocks = (sectionId, parentId, from, to) => {
    const section = editableSections.find(({ id }) => id === sectionId);
    if (!section || (parentId === null && section.detailsBlockOrder)) return;
    const blocks = section.heroBlocks || [];
    const siblings = parentId === null ? blocks : findDesignerBlock(blocks, parentId)?.block.children;
    if (!siblings?.[from] || !siblings[to] || from === to) return;
    const next = updateDesignerBlockList(blocks, parentId, (list) => {
      const moved = [...list];
      moved.splice(to, 0, moved.splice(from, 1)[0]);
      return moved;
    });
    commitHeroBlocks(section, next);
    handleInlineBlockFocus(sectionId, 'heroBlocks', siblings[from].id);
  };

  const reorderSectionItems = (sectionId, key, from, to) => {
    const section = editableSections.find(({ id }) => id === sectionId);
    const items = section?.[key];
    if (!items?.[from] || !items[to] || from === to) return;
    const next = [...items];
    next.splice(to, 0, next.splice(from, 1)[0]);
    const replace = (item) => item.id === sectionId ? { ...item, [key]: next } : item;
    if (activePage === 'home' || isSharedSection(section)) update(sectionsRef.current.map(replace));
    else changePageSections(pageSections.map(replace));
    handleInlineBlockFocus(sectionId, key, to);
  };

  const updateSectionField = (section, key, value) => {
    if (!String(key).includes('.')) {
      const next = { ...section };
      if (value === undefined) {
        delete next[key];
      } else {
        next[key] = value;
      }
      return next;
    }

    const parts = String(key).split('.').filter(Boolean);
    const next = { ...section };
    let cursor = next;

    parts.forEach((part, index) => {
      const isLast = index === parts.length - 1;
      const nextPart = parts[index + 1];
      const shouldBeArray = nextPart !== undefined && /^\d+$/.test(nextPart);

      if (isLast) {
        if (value === undefined) {
          delete cursor[part];
        } else {
          cursor[part] = value;
        }
        return;
      }

      const existing = cursor[part];
      cursor[part] = Array.isArray(existing)
        ? [...existing]
        : existing && typeof existing === 'object'
          ? { ...existing }
          : shouldBeArray
            ? []
            : {};
      cursor = cursor[part];
    });

    return next;
  };

  const openAddSection = (index = sections.length, area = 'template', anchorEl = null) => {
    const shellArea = ['header', 'footer'].includes(area);
    const editingShell = shellArea && layoutTarget?.shellRegion && layoutSelection.area === area;
    const template = shellArea
      ? editingShell ? layoutTarget.item : getShellPart(storefrontDesign, area)
      : customPage ? customTarget.item : renderedLayout;
    if (enquiriesLayout && !shellArea && !template) {
      openLayouts();
      return;
    }
    if (template) {
      const id = shellArea
        ? editingShell ? layoutTarget.activeId : storefrontDesign.shell[area]
        : customPage ? customTarget.activeId : usingNativePreview ? storefrontDesign.routes[layoutArea] : selectedPageLayout.activeId;
      const footerColumns = area === 'footer' && (
        template.blocks.find((block) => block.enabled !== false && block.props?.panelStyle === 'footer-columns')
        || template.blocks.find((block) => block.enabled !== false && block.type === 'group' && Number(block.props?.columns) > 1)
      );
      selectLayout({
        area: shellArea ? area : layoutArea, id, insertRequest: {},
        blockIds: footerColumns ? [footerColumns.id] : undefined,
      });
      return;
    }
    setAddTarget({ index, area, anchorEl: isMobile ? null : anchorEl });
    setAddOpen(true);
  };

  const handleAdd = (newSection) => {
    if (activePage !== 'home' && !['header', 'footer'].includes(addTarget.area)) {
      if (activePage === 'checkout' || pageSections.length >= 6) return;
      const section = { ...newSection, pagePosition: addTarget.area === 'above' ? 'above' : 'below' };
      const next = [...pageSections];
      next.splice(addTarget.index ?? next.length, 0, section);
      changePageSections(next);
      selectSection(section);
      setAddOpen(false);
      setAddTarget({ index: null, area: 'template' });
      return;
    }
    const insertIndex = Number.isInteger(addTarget.index) ? addTarget.index : sections.length;
    const nextSection = { ...newSection, placement: addTarget.area === 'template' ? undefined : addTarget.area };
    const next = [...sections];
    next.splice(Math.max(0, Math.min(insertIndex, next.length)), 0, nextSection);
    update(next);
    selectSection(nextSection);
    setAddOpen(false);
    setAddTarget({ index: null, area: 'template' });
  };

  const applySmartPreset = () => {
    if (!editSection) return;
    const nextSection = {
      ...createDefaultSection(editSection.type, {
        id: editSection.id,
        variant: editSection.variant,
        title: editSection.title,
        sectionPresets,
      }),
      enabled: editSection.enabled !== false,
    };
    update(sections.map((s) => (s.id === editSection.id ? nextSection : s)));
  };

  const changeDesignSetting = (group, key, setValue, before, after, reset = false, mergeKey) => {
    designEditRevision.current += 1;
    const beforeDeletes = draftDeletesRef.current;
    const afterDeletes = beforeDeletes.filter((entry) => entry.group !== group || (key && entry.key && entry.key !== key));
    if (reset) afterDeletes.push({ group, key: key || null });
    setValue(after);
    setDraftDeletes(afterDeletes);
    recordHistory({ sections: sectionsRef.current, mergeKey, change: { setValue, before, after, beforeDeletes, afterDeletes } });
    setDirty(true);
  };

  const changeStorefrontLayout = (next, mergeKey) => {
    if (next === storefrontDesign) return;
    const apply = (value) => {
      setStorefrontDesign(value);
      layoutEditedRef.current = true;
    };
    changeDesignSetting(layoutRegistry.group, layoutRegistry.key, apply, storefrontDesign, next, !next, mergeKey);
  };

  const changeReactConfig = (next, mergeKey) => {
    changeDesignSetting(layoutRegistry.group, themeConfigKey(reactTheme.id), setReactConfigEdit, reactConfig, next, false, mergeKey);
  };
  const reactShell = { nav: navSettings, footer: footerSettings, announcement: announcementSettings };
  const changeReactShell = (group, value) => {
    const setter = { nav: setNavSettings, footer: setFooterSettings, announcement: setAnnouncementSettings }[group];
    changeDesignSetting(group, null, setter, reactShell[group], value);
  };

  const handleComponentStyleChange = (componentName, nextValue) => {
    changeDesignSetting('componentStyles', componentName, setComponentStyles, componentStyles, {
      ...componentStyles, [componentName]: nextValue,
    });
  };

  const handleResetDesign = (componentKey) => {
    const target = getDesignResetTarget(componentKey);
    if (!target) return;
    const defaults = designDefaults[target.group] || {};
    const { group, key } = target;
    if (group === 'theme') changeDesignSetting(group, key, setThemeSettings, themeSettings, defaults, true);
    else if (group === 'nav') changeDesignSetting(group, key, setNavSettings, navSettings, defaults, true);
    else if (group === 'footer') changeDesignSetting(group, key, setFooterSettings, footerSettings, defaults, true);
    else if (group === 'announcement') changeDesignSetting(group, key, setAnnouncementSettings, announcementSettings, defaults, true);
    else if (group === 'advanced') changeDesignSetting(group, key, setAdvancedSettings, advancedSettings, { customCSS: defaults.customCSS || '' }, true);
    else if (target.key) {
      const next = { ...componentStyles };
      if (Object.prototype.hasOwnProperty.call(defaults, key)) next[key] = defaults[key];
      else delete next[key];
      changeDesignSetting(group, key, setComponentStyles, componentStyles, next, true);
    }
    notify('Reset staged in the design draft. Publish to make it live.', 'success');
  };

  const livePreviewSettings = useMemo(() => {
    if (!settings) return null;
    const preview = {
      ...settings,
      [layoutRegistry.group]: {
        ...themeSettingsGroup,
        [layoutRegistry.key]: storefrontDesign || undefined,
      },
      theme: themeSettings || settings.theme || {},
      homepage: { ...(settings.homepage || {}), ...stagedHomepage, sections },
      componentStyles: componentStyles || settings.componentStyles || {},
      nav: navSettings || {},
      footer: footerSettings || {},
      announcement: announcementSettings || {},
      productPage: pageSettings.product || {},
      categoryPage: pageSettings.category || {},
      catalog: pageSettings.collection || {},
      blogPage: pageSettings.blog || {},
      brandsPage: pageSettings.brand || {},
      accountPage: pageSettings.account || {},
      cartPage: pageSettings.cart || {},
      checkoutPage: pageSettings.checkout || {},
      wishlistPage: pageSettings.wishlist || {},
      searchPage: pageSettings.search || {},
      notFoundPage: pageSettings['not-found'] || {},
      ordersPage: pageSettings.orders || {},
      advanced: canManageAdvancedSettings ? { ...(settings.advanced || {}), ...(advancedSettings || {}) } : settings.advanced || {},
    };
    return reactTheme ? themePreviewSettings(preview, reactTheme, reactConfig) : preview;
  }, [settings, sections, themeSettings, componentStyles, navSettings, footerSettings, announcementSettings,
    pageSettings, advancedSettings, canManageAdvancedSettings, stagedHomepage, storefrontDesign, reactTheme, reactConfig, themeSettingsGroup]);

  const shellPreviewId = layoutTarget?.shellRegion ? layoutTarget.activeId : undefined;
  const shellPreviewRegion = shellPreviewId ? layoutSelection.area : undefined;
  const routePreviewId = !usingNativePreview && !customPage ? selectedPageLayout.activeId : undefined;
  const templatePreviewSettings = useMemo(() => {
    if (!livePreviewSettings) return null;
    const document = getStorefrontDesign(livePreviewSettings);
    const previewDesign = document && (routePreviewId || shellPreviewId) ? {
      ...document,
      ...(routePreviewId && {
        routes: { ...document.routes, [layoutArea]: routePreviewId },
        assignments: (document.assignments || []).filter((entry) => entry.route !== layoutArea),
      }),
      ...(shellPreviewId && { shell: { ...document.shell, [shellPreviewRegion]: shellPreviewId } }),
    } : document;
    return {
      ...livePreviewSettings,
      ...(previewDesign && { [layoutRegistry.group]: { ...livePreviewSettings[layoutRegistry.group], [layoutRegistry.key]: previewDesign } }),
      ...(assignmentKey && usingNativePreview && { [pageGroup]: editablePageSettings }),
    };
  }, [livePreviewSettings, routePreviewId, shellPreviewId, shellPreviewRegion, layoutArea, assignmentKey, usingNativePreview, pageGroup, editablePageSettings]);

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 5, textAlign: 'center' }}>
        <CircularProgress />
      </Container>
    );
  }
  if (readOnlyDraftPreview) {
    return <Stack spacing={1.5} sx={{ p: 2, height: '100%' }}>
      <Typography variant="h6">{draft?.name || 'Named draft preview'}</Typography>
      {loadError ? <Alert severity="error">{loadError}</Alert>
        : <LiveStorefrontPreview settings={livePreviewSettings} path={enquiriesLayout ? activePageConfig.previewPath : '/'} frameHeight="75vh" />}
    </Stack>;
  }

  // Determine section types for conditional form controls
  const isProductRow = editSection?.type === 'product-row';
  const isCountdown = editSection?.type === 'countdown-sale';
  const isNewsletter = editSection?.type === 'newsletter-signup';
  const isHero = editSection?.type === 'hero-carousel';
  const hasCategories = editSection?.type === 'category-shortcuts' || editSection?.type === 'featured-collection-grid';
  const hasCtaLink = isCountdown || editSection?.type === 'editorial-image-text' || editSection?.type === 'promo-banners';
  const variants = editSection ? (SECTION_VARIANTS[editSection.type] || []) : [];
  const activeComponentConfig = DESIGNER_COMPONENTS.find((item) => item.value === activeComponent) || DESIGNER_COMPONENTS[0];
  const ActiveComponentEditor = activeComponentConfig.Editor;
  const activeResetTarget = getDesignResetTarget(activeComponent);
  const activeDraftDelete = activeResetTarget && draftDeletes.some((entry) => (
    entry.group === activeResetTarget.group && (entry.key === null || entry.key === activeResetTarget.key)
  ));
  const activeDraftTouch = activeResetTarget && draft?.payload?.some((entry) => (
    entry.group === activeResetTarget.group && (!activeResetTarget.key || entry.key === activeResetTarget.key)
  ));
  const activeComponentSource = activeDraftDelete
    ? 'default'
    : activeDraftTouch
      ? 'draft'
      : getDesignSource(activeComponent, designSources);

  const editMappedComponent = editSection ? SECTION_COMPONENT_MAP[editSection.type] : null;
  const editMappedComponentLabel = editMappedComponent ? DESIGNER_COMPONENTS.find((item) => item.value === editMappedComponent)?.label : null;
  const activePageLabel = customTarget?.item?.title || activePageConfig.label;
  const pagePickerOpen = Boolean(pagePickerAnchor);
  const pageSearchQuery = pageSearch.trim().toLowerCase();
  const filteredDesignerPages = pageSearchQuery
    ? DESIGNER_PAGES.filter((page) => {
      const haystack = [page.label, page.value, page.previewPath || ''].join(' ').toLowerCase();
      return haystack.includes(pageSearchQuery);
    })
    : DESIGNER_PAGES;
  const handleSelectDesignerPage = (page) => {
    if (page.status !== 'active') return;
    setActivePage(page.value);
    setUseBuiltInEditor(false);
    setLayoutEditor(null);
    setPreviewLayoutId('');
    if (hasReactLayout(reactTheme, page.value)) {
      setPreviewRenderMode('mock');
      setEditDevicePreview(true);
    } else if (page.value !== 'home') {
      setPreviewRenderMode(getPageTemplate(storefrontDesign, page.value === 'brand' ? 'brands' : page.value) ? 'mock' : 'live');
    }
    backToTree();
    setPagePickerAnchor(null);
    setPageSearch('');
  };
  const blockLabel = editSection ? getBlockLabel(editSection, panelView.blockKey, panelView.blockIndex) : null;
  const selectedPreviewBlock = panelView.blockKey === 'detailsBlockOrder' ? `builtin:${panelView.blockIndex}`
    : panelView.blockKey === 'heroBlocks' ? panelView.blockIndex
      : ['items', 'slides'].includes(panelView.blockKey) ? `field:${panelView.blockKey}:${panelView.blockIndex}` : undefined;
  const getInspectorActions = () => {
    if (!editSection) return [];
    const productDetailActions = (key) => {
      const order = getProductDetailsOrder(editSection, productDetailFlow);
      const index = order.indexOf(key);
      if (index < 0) return [];
      return [-1, 1].map((direction) => {
        const target = index + direction;
        return { label: direction < 0 ? 'Move up' : 'Move down', disabled: target < 0 || target >= order.length, onClick: () => {
          const next = [...order];
          [next[index], next[target]] = [next[target], next[index]];
          changeProductInfo(editSection.id, (section) => ({ ...section, detailsBlockOrder: next }));
        } };
      });
    };
    if (panelView.blockKey === 'detailsBlockOrder' && editSection.type === 'product-info') {
      return productDetailActions(panelView.blockIndex);
    }
    if (panelView.blockKey === 'heroBlocks') {
      const blocks = editSection.heroBlocks || [];
      const result = findDesignerBlock(blocks, panelView.blockIndex);
      if (!result) return [];
      const { block, index, siblings, parentId } = result;
      const replace = (edit, detailInsertion) => commitHeroBlocks(editSection, updateDesignerBlockList(blocks, parentId, edit), detailInsertion);
      const actions = [];
      if (parentId === null && editSection.type === 'product-info') {
        actions.push(...productDetailActions(customDetailKey(block.id)));
      } else {
        actions.push(
          { label: 'Move up', disabled: index === 0, onClick: () => reorderHeroBlocks(editSection.id, parentId, index, index - 1) },
          { label: 'Move down', disabled: index === siblings.length - 1, onClick: () => reorderHeroBlocks(editSection.id, parentId, index, index + 1) },
        );
      }
      return [...actions,
        { label: 'Hide block', onClick: () => replace((list) => list.map((item) => item.id === block.id ? { ...item, enabled: false } : item)) },
        { label: 'Duplicate block', disabled: siblings.length >= 12, onClick: () => {
          const copy = duplicateDesignerBlock(block);
          const insertion = parentId === null && editSection.type === 'product-info' && editSection.detailsBlockOrder
            ? { after: customDetailKey(block.id), id: copy.id } : undefined;
          replace((list) => [...list.slice(0, index + 1), copy, ...list.slice(index + 1)], insertion);
          handleInlineBlockFocus(editSection.id, 'heroBlocks', copy.id);
        } },
        { label: 'Delete block', onClick: () => {
          replace((list) => list.filter(({ id }) => id !== block.id));
          clearBlockFocus();
        } },
      ];
    }
    if (['items', 'slides'].includes(panelView.blockKey)) {
      const { blockKey, blockIndex: index } = panelView;
      const list = editSection[blockKey];
      if (!list?.[index]) return [];
      const commit = (next) => {
        handleInlineFieldChange(blockKey, next);
        handleInlineFieldBlur();
      };
      return [
        ...[-1, 1].map((direction) => ({
          label: direction < 0 ? 'Move up' : 'Move down',
          disabled: index + direction < 0 || index + direction >= list.length,
          onClick: () => {
            const next = [...list];
            [next[index], next[index + direction]] = [next[index + direction], next[index]];
            commit(next);
            focusBlock(blockKey, index + direction);
          },
        })),
        { label: 'Duplicate block', disabled: list.length >= 12, onClick: () => {
          commit([...list.slice(0, index + 1), { ...list[index] }, ...list.slice(index + 1)]);
          focusBlock(blockKey, index + 1);
        } },
        { label: 'Delete block', onClick: () => {
          commit(list.filter((_, i) => i !== index));
          clearBlockFocus();
        } },
      ];
    }
    if (panelView.blockKey) return [];
    const isGlobal = activePage === 'home' || isSharedSection(editSection);
    const list = isGlobal ? sections : pageSections;
    const index = list.findIndex(({ id }) => id === editSection.id);
    if (index === -1) return [];
    const placement = isGlobal ? editSection.placement || 'template' : editSection.pagePosition || 'below';
    const sameGroup = (section) => (isGlobal ? section.placement || 'template' : section.pagePosition || 'below') === placement;
    const moveAction = (direction) => {
      const target = direction < 0 ? list.findLastIndex((item, i) => i < index && sameGroup(item))
        : list.findIndex((item, i) => i > index && sameGroup(item));
      return { label: direction < 0 ? 'Move up' : 'Move down', disabled: target === -1, onClick: () => {
        if (isGlobal) move(index, direction, placement);
        else {
          const next = [...list];
          [next[index], next[target]] = [next[target], next[index]];
          changePageSections(next);
        }
      } };
    };
    return [
      moveAction(-1), moveAction(1),
      { label: 'Hide section', onClick: () => {
        if (isGlobal) toggle(index);
        else changePageSections(list.map((item) => item.id === editSection.id ? { ...item, enabled: false } : item));
      } },
      { label: 'Duplicate section', disabled: list.length >= (isGlobal ? 20 : 6), onClick: () => isGlobal ? duplicateSection(editSection) : duplicatePageSection() },
      { label: 'Delete section', onClick: () => isGlobal ? removeSectionById(editSection) : removePageSection() },
    ];
  };
  const inspectorActions = !livePreview ? getInspectorActions() : undefined;
  const designerBreadcrumbs = assignmentKey
    ? [activePageLabel, selectedTemplate?.name || 'Default template']
    : activePage !== 'home'
      ? [activePageLabel, 'Page Layout']
      : editSection
      ? blockLabel
        ? [activePageLabel, 'Sections', getSectionLabel(editSection), blockLabel]
        : [activePageLabel, 'Sections', getSectionLabel(editSection)]
      : panelView.mode === 'theme-settings'
        ? panelView.componentKey ? [activePageLabel, 'Store styles', activeComponentConfig.label] : [activePageLabel, 'Store styles']
        : [activePageLabel, 'Sections'];
  const publishDisabledReason = loadError
    ? 'Publishing unavailable: reload the design.'
    : draftConflicts.length > 0
      ? 'Publishing unavailable: resolve design conflicts.'
      : dirty
        ? 'Save your changes before publishing.'
        : !draft
          ? 'No draft to publish.'
          : null;


  const treePanel = (
    <DesignerTreePanel
      sections={editableSections}
      sharedSections={sections}
      onEditPageLayout={activeLayout?.layout && ['product', 'collection'].includes(activePage) ? () => openLayouts() : undefined}
      hideProductLayout={reactProductPage}
      productDetailFlow={productDetailFlow}
      hideHeaderSections={Boolean(reactTheme?.components.Header)}
      hideFooterSections={Boolean(reactTheme?.components.Footer)}
      onPageContentClick={activePage === 'cart' ? openComponentEditor : activePage === 'checkout' ? () => openComponentEditor('checkoutBlock') : undefined}
      loadError={loadError}
      onRetryLoad={fetchSections}
      activePage={activePage}
      pageSettings={assignmentKey ? { ...pageSettings, [activePage]: editablePageSettings } : pageSettings}
      pageTemplateControls={assignmentKey && <PageTemplateControls
        key={activePage}
        page={activePage}
        templates={alternateTemplates}
        defaultSettings={defaultTemplate}
        selectedTemplate={selectedTemplate}
        onSelect={(id) => {
          setSelectedTemplateIds((current) => ({ ...current, [activePage]: id }));
          backToTree();
        }}
        onChange={updatePageTemplates}
      />}
      selectedSectionId={panelView.sectionId}
      componentSelection={panelView}
      onDragActiveChange={setSidebarDragging}
      onSectionClick={selectSection}
      onThemeSettingsClick={() => setPanelView({ mode: 'theme-settings', sectionId: null, componentKey: null })}
      onAddSection={openAddSection}
      onAddProductBlock={openProductBlockPicker}
      onProductDetailsOrderChange={(section, detailsBlockOrder) => changeProductInfo(section.id, (current) => {
        const next = { ...current };
        if (detailsBlockOrder) next.detailsBlockOrder = detailsBlockOrder;
        else delete next.detailsBlockOrder;
        return next;
      })}
      onSelectProductBlock={(section, id, key = 'heroBlocks') => handleInlineBlockFocus(section.id, key, id)}
      onReorderHeroBlocks={reorderHeroBlocks}
      onReorderSectionItems={reorderSectionItems}
      inheritedBlocksForSection={getInheritedBlocksForSection}
      onAddSectionItem={(section, schema, items, index) => {
        const next = [...items];
        next.splice(index, 0, schema.create());
        const replace = (item) => item.id === section.id ? { ...item, [schema.key]: next } : item;
        if (activePage === 'home' || isSharedSection(section)) update(sections.map(replace));
        else changePageSections(pageSections.map(replace));
        handleInlineBlockFocus(section.id, schema.key, index);
      }}
      onMoveSection={move}
      onReorderSection={reorderSection}
      onToggleSection={toggle}
      onDeleteSection={remove}
      onChangePageSections={changePageSections}
      onPageSettingChange={handlePageSettingChange}
      onHeaderClick={() => hasReactLayout(reactTheme, 'header') || getShellPart(storefrontDesign, 'header') ? openLayouts('header') : openComponentEditor('headerLayout')}
      onHeaderPartClick={selectPreviewComponent}
      onFooterClick={() => hasReactLayout(reactTheme, 'footer') || getShellPart(storefrontDesign, 'footer') ? openLayouts('footer') : openComponentEditor('footer')}
    />
  );

  return (
    <Box sx={{ '--designer-accent': designerAccent, '--designer-selection': theme.palette.mode === 'dark' ? '#493343' : '#f2e4ec',
      '--designer-surface': designerSurface, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: 1, overflow: 'hidden', bgcolor: designerCanvas }}>
      
      {/* Top Action Bar */}
      <Paper elevation={0} variant="outlined" sx={{ px: { xs: 1.5, md: 2 }, py: 1, borderTop: 'none', borderLeft: 'none', borderRight: 'none', borderRadius: 0, bgcolor: designerSurface, zIndex: 10 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, '& .MuiButton-root': { minHeight: { xs: 40, md: 36 }, borderRadius: '6px', textTransform: 'none', fontWeight: 600, whiteSpace: 'nowrap', boxShadow: 'none' }, '& .MuiIconButton-root': { width: 40, height: 40, borderRadius: '6px' } }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ minWidth: 0, flex: { xs: '1 0 100%', md: '1 1 180px' } }}>
            <Typography component="h1" variant="subtitle2" fontWeight={800} noWrap sx={{ pr: 1, borderRight: 1, borderColor: 'divider' }}>Store Designer</Typography>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" fontWeight={800} noWrap title={reactTheme?.name || draft?.templateSource?.name}>
                {draft?.name || reactTheme?.name || draft?.templateSource?.name || settings?.general?.storeName || 'Store design'}
              </Typography>
              {(draft?.templateSource || (draft && reactTheme)) && (
                <Typography variant="caption" color="text.secondary" noWrap display="block">
                  {reactTheme || draft.templateSource.kind === 'builtin' ? 'Based on a built-in template' :
                    draft.templateSource.kind === 'library' ? 'Based on a library template' : 'Based on a theme package'}
                </Typography>
              )}
              {dirty && !draft && <Typography variant="caption" color="text.secondary" display="block">Draft</Typography>}
            </Box>
            <Chip
              label={dirty ? 'Unsaved changes' : draft ? 'Draft saved' : 'Published design'}
              size="small"
              color={dirty ? 'warning' : draft ? 'info' : 'success'}
              variant={dirty ? 'outlined' : 'filled'}
              sx={{ height: 22, fontWeight: 700, bgcolor: !dirty && draft ? 'var(--designer-selection)' : undefined, color: !dirty && draft ? designerAccent : undefined }}
            />
          </Stack>

          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'center', minWidth: 0, flex: { xs: '1 1 100px', md: '0 1 190px' } }}>
            <Button
              size="small"
              variant="outlined"
              onClick={(event) => setPagePickerAnchor(event.currentTarget)}
              sx={{ minWidth: 0, width: '100%', justifyContent: 'space-between', color: 'text.primary', borderColor: 'divider' }}
            >
              {activePageLabel}
              <ExpandMoreIcon fontSize="small" sx={{ ml: 1 }} />
            </Button>
            <Popover
              open={pagePickerOpen}
              anchorEl={pagePickerAnchor}
              onClose={() => setPagePickerAnchor(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
              transformOrigin={{ vertical: 'top', horizontal: 'center' }}
              PaperProps={{ sx: { width: 340, maxWidth: 'calc(100vw - 24px)', mt: 1, borderRadius: 1.5, overflow: 'hidden' } }}
            >
              <Box sx={{ p: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
                <TextField
                  autoFocus
                  size="small"
                  fullWidth
                  label="Search store pages"
                  value={pageSearch}
                  onChange={(event) => setPageSearch(event.target.value)}
                />
              </Box>
              <List dense disablePadding sx={{ maxHeight: 390, overflowY: 'auto', py: 0.5 }}>
                {filteredDesignerPages.map((page) => (
                  <ListItemButton
                    key={page.value}
                    selected={page.value === activePage}
                    disabled={page.status !== 'active'}
                    onClick={() => handleSelectDesignerPage(page)}
                    sx={{ px: 2, py: 1, gap: 1.5 }}
                  >
                    {page.icon && (
                      <Box aria-hidden="true" sx={{ fontSize: 18, lineHeight: 1, flexShrink: 0 }}>{page.icon}</Box>
                    )}
                    <ListItemText
                      primary={page.label}
                      primaryTypographyProps={{ fontWeight: page.value === activePage ? 800 : 600, fontSize: '0.9rem' }}
                    />
                    {page.status !== 'active' && <Chip label="Soon" size="small" variant="outlined" />}
                  </ListItemButton>
                ))}
                {Object.entries(storefrontDesign?.pages || {}).filter(([slug, page]) =>
                  `${page.title} ${slug}`.toLowerCase().includes(pageSearchQuery)).map(([slug, page]) => (
                  <ListItemButton key={slug} selected={customTarget?.activeId === slug} onClick={() => openLayouts('custom-pages', slug)} sx={{ px: 2, py: 1, gap: 1.5 }}>
                    <ArticleOutlinedIcon fontSize="small" /><ListItemText primary={page.title} secondary="Custom page" />
                  </ListItemButton>
                ))}
                {filteredDesignerPages.length === 0 && !Object.entries(storefrontDesign?.pages || {}).some(([slug, page]) =>
                  `${page.title} ${slug}`.toLowerCase().includes(pageSearchQuery)) && (
                  <Box sx={{ px: 2, py: 3, textAlign: 'center' }}>
                    <Typography variant="body2" color="text.secondary">No matching pages.</Typography>
                  </Box>
                )}
                {!pageSearchQuery && (
                  <ListItemButton onClick={() => selectLayout({ area: 'custom-pages', view: 'settings' })}>
                    <AddIcon fontSize="small" sx={{ mr: 1 }} /><ListItemText primary="Manage custom pages" />
                  </ListItemButton>
                )}
              </List>
            </Popover>
          </Box>

          <Stack direction="row" spacing={0.75} alignItems="center" sx={{ ml: 'auto', flexShrink: 0 }}>
            <IconButton size="small" onClick={handleUndo} disabled={historyIndex <= 0} title="Undo" aria-label="Undo section change" sx={{ display: { xs: 'none', md: 'inline-flex' } }}>
              <UndoIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" onClick={handleRedo} disabled={historyIndex >= history.length - 1} title="Redo" aria-label="Redo section change" sx={{ display: { xs: 'none', md: 'inline-flex' } }}>
              <RedoIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" aria-label="More designer actions" aria-haspopup="menu"
              aria-expanded={Boolean(actionsAnchor)} aria-controls={actionsAnchor ? 'designer-actions-menu' : undefined}
              onClick={(event) => setActionsAnchor(event.currentTarget)}><MoreHorizIcon /></IconButton>
            <Menu id="designer-actions-menu" anchorEl={actionsAnchor} open={Boolean(actionsAnchor)} onClose={() => setActionsAnchor(null)}>
              <MenuItem disabled={Boolean(loadError) || (reactArea && !reactTheme.regions?.[reactArea]) || (!reactArea && !renderedLayout && !customPage &&
                (activePage === 'checkout' || (activePage !== 'home' && pageSections.length >= 6)))} onClick={() => {
                setActionsAnchor(null);
                if (reactArea) selectLayout({ area: reactArea, insertRequest: {} });
                else openAddSection(activePage === 'home' ? sections.length : pageSections.length, 'template');
              }}><AddIcon fontSize="small" sx={{ mr: 1.5 }} />Add section</MenuItem>
              {!reactProductPage && !layoutSelection && !customPage && layoutRegistry.routes[layoutArea] && (
                <MenuItem onClick={() => { setActionsAnchor(null); openLayouts(); }} disabled={Boolean(loadError)}>Manage page layout</MenuItem>
              )}
              {['header', 'footer'].filter((region) => !hasReactLayout(reactTheme, region) && !getShellPart(storefrontDesign, region)).map((region) => (
                <MenuItem key={region} onClick={() => { setActionsAnchor(null); openLayouts(region); }}
                  disabled={Boolean(loadError)}>Manage {region} layout</MenuItem>
              ))}
              <MenuItem onClick={() => { setActionsAnchor(null); openLayouts('parts'); }} disabled={Boolean(loadError)}>Reusable parts</MenuItem>
              <MenuItem disabled={Boolean(loadError) || saving || publishing} onClick={() => {
                setActionsAnchor(null);
                if (dirty) {
                  notify('Save your design draft before saving it as a template.', 'info');
                  return;
                }
                setSaveTemplateOpen(true);
              }}><SaveIcon fontSize="small" sx={{ mr: 1.5 }} />Save as template</MenuItem>
              {!draftKey && <MenuItem onClick={() => { setActionsAnchor(null); openVersionHistory(); }} disabled={saving || publishing}><HistoryIcon fontSize="small" sx={{ mr: 1.5 }} />Version history</MenuItem>}
              <MenuItem component={RouterLink} to="/admin/themes" target="_blank" rel="noopener" onClick={() => setActionsAnchor(null)}>Open Store Templates</MenuItem>
              {draft && <MenuItem onClick={() => { setActionsAnchor(null); setDiscardOpen(true); }} disabled={saving || publishing || discarding}>Discard draft</MenuItem>}
              {isMobile && <MenuItem onClick={() => { setActionsAnchor(null); handleUndo(); }} disabled={historyIndex <= 0}><UndoIcon fontSize="small" sx={{ mr: 1.5 }} />Undo section change</MenuItem>}
              {isMobile && <MenuItem onClick={() => { setActionsAnchor(null); handleRedo(); }} disabled={historyIndex >= history.length - 1}><RedoIcon fontSize="small" sx={{ mr: 1.5 }} />Redo section change</MenuItem>}
            </Menu>
            <Button size="small" variant="outlined" color="inherit" startIcon={isMobile ? undefined : <SaveIcon />} onClick={handleSave} disabled={Boolean(loadError) || !dirty || saving || publishing}>
              {saving ? 'Saving...' : 'Save draft'}
            </Button>
            <Tooltip title={dirty ? 'Save your draft before publishing' : !draft ? 'Save a draft to publish changes' : 'Publish your saved draft to the store'}>
              <span><Button size="small" variant="contained" sx={{ '&:not(.Mui-disabled)': { bgcolor: '#713654', color: '#fff', '&:hover': { bgcolor: '#572840' } } }}
                onClick={() => { setPublishConflict(null); setPublishOpen(true); }} disabled={Boolean(publishDisabledReason) || saving || publishing}>Publish</Button></span>
            </Tooltip>
          </Stack>
          {publishDisabledReason && <Typography variant="caption" color="text.secondary" role="status" sx={{ flexBasis: { xs: '100%', lg: 'auto' } }}>{publishDisabledReason}</Typography>}
        </Box>
      </Paper>

      {isMobile && (
        <Box sx={{ px: 2, py: 0.75, bgcolor: 'background.paper', borderBottom: '1px solid', borderColor: 'divider', display: 'flex', justifyContent: 'center' }}>
          <ToggleButtonGroup
            size="small"
            value={mobileTab}
            exclusive
            onChange={(_, v) => v && setMobileTab(v)}
            fullWidth aria-label="Designer workspace" sx={{ minHeight: 44, '& .MuiToggleButton-root': { flex: 1, minHeight: 44 } }}
          >
            <ToggleButton value="editor" sx={{ px: 2, textTransform: 'none', fontWeight: 700, fontSize: '0.75rem' }}>
              Edit
            </ToggleButton>
            <ToggleButton value="preview" sx={{ px: 2, textTransform: 'none', fontWeight: 700, fontSize: '0.75rem' }}>
              Preview
            </ToggleButton>
          </ToggleButtonGroup>
        </Box>
      )}

      {!layoutSelection && <Box sx={{ px: 2, py: 0.75, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Breadcrumbs aria-label="Store Designer location" separator="›" sx={{ fontSize: '0.78rem' }}>
          {designerBreadcrumbs.map((item, index) => {
            const isLast = index === designerBreadcrumbs.length - 1;
            const handleClick = () => {
              if (isLast) return;
              if (index === 0) {
                backToTree();
              } else if (designerBreadcrumbs.length === 4 && index === 2) {
                clearBlockFocus();
              } else {
                backToTree();
              }
            };
            return (
              <Typography
                key={`${item}-${index}`}
                variant="caption"
                component={isLast ? 'span' : 'button'}
                type={isLast ? undefined : 'button'}
                aria-label={isLast ? undefined : `Go to ${item} settings`}
                color={isLast ? 'text.primary' : 'text.secondary'}
                fontWeight={isLast ? 800 : 600}
                onClick={handleClick}
                sx={isLast ? {} : { cursor: 'pointer', border: 0, bgcolor: 'transparent', p: 0, font: 'inherit', '&:hover': { textDecoration: 'underline', color: 'primary.main' } }}
              >
                {item}
              </Typography>
            );
          })}
        </Breadcrumbs>
      </Box>}

      <Stack component="nav" aria-label="Design areas" direction="row" gap={0.75} flexWrap="wrap" alignItems="center"
        sx={{ px: { xs: 1, md: 2 }, py: 0.65, borderBottom: 1, borderColor: 'divider', bgcolor: designerSurface,
          '& .MuiButton-root': { textTransform: 'none', minHeight: { xs: 36, md: 32 } } }}>
        <Button size="small" variant={layoutSelection?.area === layoutArea || (reactProductPage && !layoutSelection) ? 'contained' : 'text'} startIcon={<EditIcon />}
          onClick={() => {
            if (reactProductPage && !reactPage) { setLayoutEditor(null); editBuiltInLayout('page-content'); }
            else if (reactPage || selectedPageLayout.item || customPage || enquiriesLayout || layoutSelection?.area === layoutArea) openLayouts();
            else editBuiltInLayout('page-content');
          }} disabled={Boolean(loadError)}>
          {reactPage || reactProductPage || selectedPageLayout.item || customPage || enquiriesLayout ? 'Page blocks' : 'Page settings'}
        </Button>
        <Button size="small" variant={layoutSelection?.area === 'header' ? 'contained' : 'text'}
          onClick={() => hasReactLayout(reactTheme, 'header') || getShellPart(storefrontDesign, 'header') ? openLayouts('header') : openComponentEditor('headerLayout')} disabled={Boolean(loadError)}>Header</Button>
        <Button size="small" variant={layoutSelection?.area === 'footer' ? 'contained' : 'text'}
          onClick={() => hasReactLayout(reactTheme, 'footer') || getShellPart(storefrontDesign, 'footer') ? openLayouts('footer') : openComponentEditor('footer')} disabled={Boolean(loadError)}>Footer</Button>
        <Button size="small" variant={layoutSelection?.area === 'styles' ? 'contained' : 'text'}
          onClick={() => hasReactLayout(reactTheme, 'styles') || storefrontDesign ? openLayouts('styles') : openComponentEditor()} disabled={Boolean(loadError)}>Store styles</Button>
        {canUseNativeContent && !reactArea && layoutSelection?.area === layoutArea && (
          <Button size="small" color="inherit" onClick={() => editBuiltInLayout('page-content')}>Built-in content</Button>
        )}
      </Stack>
      {loadError && <Alert severity="error" sx={{ borderRadius: 0 }}
        action={<Button size="small" color="inherit" aria-label="Retry Loading Sections" onClick={fetchSections}>Retry</Button>}>
        {loadError}
      </Alert>}
      {draftConflicts.length > 0 && (
        <Alert severity="warning" sx={{ borderRadius: 0, flexWrap: 'wrap' }} action={
          <Stack direction="row" gap={0.5} flexWrap="wrap">
            <Button color="inherit" onClick={() => setReviewDraftOpen(true)}>Review differences</Button>
            <Button color="inherit" onClick={() => setUseLiveOpen(true)} disabled={dirty || saving || publishing || usingLive}>Use live storefront</Button>
          </Stack>
        }>
          The published storefront changed after this draft was started. Review the differences before publishing.
        </Alert>
      )}
      {/* Main Designer Grid */}
      {!loadError && <Box sx={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden', bgcolor: designerCanvas, gap: { xs: 0, md: 1 }, p: { xs: 0, md: 1 } }}>
        
        <Box component="aside" aria-label="Design controls" sx={{
          display: !isMobile || mobileTab === 'editor' ? 'flex' : 'none',
          width: isMobile ? '100%' : { md: 320, lg: 365 }, flexShrink: 0, flexDirection: 'column',
          minHeight: 0, gap: { xs: 0, md: 0.75 },
          '& .MuiSwitch-switchBase.Mui-checked': { color: designerAccent },
          '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': { bgcolor: designerAccent },
        }}>
          {layoutSelection ? (
            <Box sx={{ display: 'flex', flex: 1, flexDirection: 'column', minHeight: 0, overflow: 'hidden',
              bgcolor: designerSurface, borderStyle: 'solid', borderWidth: { xs: 0, md: 1 }, borderColor: 'divider', borderRadius: { xs: 0, md: 2 } }}>
              {reactArea ? <ReactThemeLayoutEditor key={reactTheme.id} selection={layoutSelection} theme={reactTheme} config={reactConfig}
                title={{ header: 'Header', footer: 'Footer', styles: 'Store styles' }[reactArea] || activePageLabel}
                onSelect={selectLayout} onChange={changeReactConfig} shell={reactShell} onShellChange={changeReactShell}
                onEditPageContent={reactArea === 'product' ? () => editBuiltInLayout('page-content') : undefined}
                pageSettings={reactTheme.components.journalSettings && reactArea === 'blog' ? {
                  id: 'blogPage', label: 'Journal settings',
                  content: <BlogPageStyleEditor value={editablePageSettings} onChange={value => handlePageSettingChange('blog', value)} />,
                } : undefined}
                onEditNativeStyles={() => openComponentEditor()} />
              : <StorefrontLayoutEditor selection={layoutSelection} value={storefrontDesign} onSelect={selectLayout}
                startingDesign={draft?.templateSource ? undefined : getStorefrontDesign(settings)}
                onChange={changeStorefrontLayout} onEditNative={layoutSelection.area === 'my-enquiries' ? undefined : editBuiltInLayout}
                inheritedStyles={themeSettings} notify={notify} />}
            </Box>
          ) : <>
          <Box sx={{
            display: isMobile && (editSection || panelView.mode === 'theme-settings') ? 'none' : 'flex',
            flexDirection: 'column', minHeight: 0, overflow: 'hidden',
            flex: editSection || panelView.mode === 'theme-settings' ? '0 0 32%' : 1,
            bgcolor: designerSurface, borderStyle: 'solid', borderWidth: { xs: 0, md: 1 }, borderColor: 'divider', borderRadius: { xs: 0, md: 2 },
          }}>
            {treePanel}
          </Box>

          <Box sx={{
            minWidth: 0, minHeight: 0, flex: 1, flexDirection: 'column', overflow: 'hidden',
            display: editSection || panelView.mode === 'theme-settings' ? 'flex' : 'none',
            bgcolor: designerSurface, borderStyle: 'solid', borderWidth: { xs: 0, md: 1 }, borderColor: 'divider', borderRadius: { xs: 0, md: 2 },
          }}>

          {editSection ? (
            <DesignerSectionEditor
              key={editSection.id}
              allowSharedPlacement={activePage === 'home'}
              usesCatalogueContent={reactProductPage && editSection.type === 'product-info'}
              section={editSection}
              inheritedBlocks={getInheritedBlocksForSection(editSection)}
              onBack={backToTree}
              onBackToSection={clearBlockFocus}
              activeBlockLabel={blockLabel}
              onChange={handleInlineFieldChange}
              onBlur={handleInlineFieldBlur}
              onApplyPreset={activePage === 'home' ? applySmartPreset : undefined}
              onDuplicate={activePage === 'home' || isSharedSection(editSection) ? duplicateSection
                : pageSections.includes(editSection) && pageSections.length < 6 ? duplicatePageSection : undefined}
              onDelete={activePage === 'home' || isSharedSection(editSection) ? removeSectionById
                : pageSections.includes(editSection) ? removePageSection : undefined}
              pageSection={pageSections.includes(editSection)}
              brandsEnabled={features?.brands === true}
              categoryPage={activePage === 'category'}
              onComponentEdit={openComponentEditor}
              activeBlockKey={panelView.blockKey}
              activeBlockIndex={panelView.blockIndex}
              blockInsertion={panelView.blockInsertion}
              onBlockFocus={focusBlock}
              mappedComponent={editMappedComponent}
              mappedComponentLabel={editMappedComponentLabel}
            />
          ) : panelView.mode === 'theme-settings' ? (
            <DesignerThemePanel
              activeComponent={activeComponent}
              onComponentSelect={(key) => setPanelView({ mode: 'theme-settings', sectionId: null, componentKey: key })}
              onBack={backToTree}
              themeSettings={themeSettings}
              layoutStyles={storefrontDesign?.styles}
              onOpenLayoutStyles={() => openLayouts('styles')}
              componentStyles={componentStyles}
              navSettings={navSettings}
              announcementSettings={announcementSettings}
              footerSettings={footerSettings}
              advancedSettings={advancedSettings}
              designSource={activeComponentSource}
              onReset={handleResetDesign}
              resetting={resettingDesign}
              onThemeSettingsChange={(value) => changeDesignSetting('theme', null, setThemeSettings, themeSettings, value)}
              onComponentStyleChange={handleComponentStyleChange}
              onNavChange={(value) => changeDesignSetting('nav', null, setNavSettings, navSettings, value)}
              onAnnouncementChange={(value) => changeDesignSetting('announcement', null, setAnnouncementSettings, announcementSettings, value)}
              onFooterChange={(value) => changeDesignSetting('footer', null, setFooterSettings, footerSettings, value)}
              onAdvancedChange={(value) => changeDesignSetting('advanced', 'customCSS', setAdvancedSettings, advancedSettings, value)}
              canManageAdvancedSettings={canManageAdvancedSettings}
            />
          ) : null}

          </Box>
          </>}
        </Box>

        {/* Mount device previews only when visible, rather than loading hidden iframes. */}
        {(!isMobile || mobileTab === 'preview') && <Box sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          display: isMobile && mobileTab !== 'preview' ? 'none' : 'flex',
          '& iframe': { pointerEvents: sidebarDragging ? 'none' : undefined },
          flexDirection: 'column',
          height: '100%',
          overflow: 'hidden',
          bgcolor: designerSurface, borderStyle: 'solid', borderWidth: { xs: 0, md: 1 }, borderColor: 'divider', borderRadius: { xs: 0, md: 2 },
        }}>
          
          {/* Preview Toolbar */}
          <Box sx={{ p: 1.5, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 1, flexShrink: 0, '& .MuiToggleButton-root': { minHeight: 40, px: 1.25, textTransform: 'none', fontWeight: 600 }, borderBottom: '1px solid', borderColor: 'divider', bgcolor: 'background.paper' }}>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0, flexWrap: 'wrap', rowGap: 1 }}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: { xs: 'none', lg: 'block' } }}>
                Storefront Preview
              </Typography>
              <ToggleButtonGroup
                value={livePreview ? 'live' : 'mock'}
                exclusive
                onChange={(_, value) => {
                  if (!value) return;
                  if (devicePreview) setEditDevicePreview(value === 'mock');
                  else setPreviewRenderMode(value);
                }}
                size="small"
              >
                <ToggleButton value="mock" aria-label="Interactive editor preview">Edit design</ToggleButton>
                <ToggleButton value="live" aria-label="Interactive preview of the current design">Test design</ToggleButton>
              </ToggleButtonGroup>
            </Stack>
            <ToggleButtonGroup
              value={viewportMode}
              exclusive
              onChange={(_, value) => {
                if (!value) return;
                setEditDevicePreview(false);
                setViewportMode(value);
              }}
              size="small"
            >
              <ToggleButton value="desktop" aria-label="Desktop" title="Desktop View"><DesktopWindowsIcon fontSize="small" /></ToggleButton>
              <ToggleButton value="tablet" aria-label="Tablet" title="Tablet View"><TabletMacIcon fontSize="small" /></ToggleButton>
              <ToggleButton value="mobile" aria-label="Mobile" title="Mobile View"><PhoneIphoneIcon fontSize="small" /></ToggleButton>
            </ToggleButtonGroup>
            {usingNativePreview && productPreviewOptions.length > 1 && (
              <TextField select size="small" label="Preview product" value={selectedProductPreview.slug}
                onChange={(event) => setPreviewProductSlug(event.target.value)}>
                {productPreviewOptions.map(({ slug, name }) => <MenuItem key={slug} value={slug}>{name}</MenuItem>)}
              </TextField>
            )}
          </Box>

          {!livePreview && (
            <Typography variant="caption" color="text.secondary" sx={{ px: 1.5, py: 0.65, borderBottom: 1, borderColor: 'divider' }}>
              Select something in the preview to edit it.
            </Typography>
          )}

          {/* Preview Canvas Area */}
          <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, p: viewportMode === 'desktop' ? 0 : { xs: 0, sm: 1.5 }, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', overflow: 'hidden', bgcolor: designerCanvas }}>
            <Box
              sx={{
                width: PREVIEW_WIDTHS[viewportMode] || '100%',
                maxWidth: '100%',
                height: '100%',
                minHeight: 0,
                bgcolor: 'background.paper',
                borderRadius: viewportMode === 'desktop' ? 0 : 3,
                boxShadow: viewportMode === 'desktop' ? 'none' : '0 18px 44px rgba(0, 0, 0, 0.12)',
                border: viewportMode === 'desktop' ? 'none' : '1px solid',
                borderColor: 'divider',
                overflow: 'hidden',
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <Box sx={{ width: '100%', flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden' }}>
                {activePage !== 'home' && !customPage && previewTarget.error && !(usingNativePreview && assignedPreviewSlug) ? (
                  <Box sx={{ p: 4, textAlign: 'center' }}>
                    <Alert severity="info" variant="outlined" action={<Button size="small" onClick={() => setRetryPreview((value) => value + 1)}>Retry</Button>} sx={{ maxWidth: 480, mx: 'auto' }}>
                      {previewTarget.error}
                    </Alert>
                  </Box>
                ) : activePage !== 'home' && !customPage && previewTarget.loading && !(usingNativePreview && assignedPreviewSlug) ? (
                  <Box sx={{ p: 4, textAlign: 'center' }}><CircularProgress size={28} aria-label="Loading storefront preview" /></Box>
                ) : customPage && !customTarget?.item ? (
                  <Box sx={{ p: 4, textAlign: 'center' }}><Typography color="text.secondary">Add a custom page to preview it here.</Typography></Box>
                ) : (
                  <LiveStorefrontPreview
                    settings={templatePreviewSettings}
                    path={usingNativePreview && assignedPreviewSlug
                      ? `/${activePage === 'category' ? 'category' : 'products'}/${encodeURIComponent(assignedPreviewSlug)}`
                      : activePage === 'home' ? '/' : previewTarget.path || '/'}
                    selectedSectionId={layoutSelection ? undefined : panelView.sectionId}
                    selectedBlockId={layoutSelection ? undefined : selectedPreviewBlock}
                    selectedComponent={reactArea ? layoutSelection.blockIds?.[0] : layoutSelection ? undefined : panelView.componentKey}
                    selectedTemplateBlock={reactArea ? layoutSelection.previewBlock || layoutSelection.blockIds?.[0] : selectedLayoutBlock}
                    selectedTemplateRegion={reactArea ? layoutSelection.previewRegion || reactArea : layoutTarget?.region}
                    inspectorActions={layoutSelection ? undefined : inspectorActions}
                    onSelectBlock={!livePreview ? selectPreviewBlock : undefined}
                    onSelectSection={!livePreview ? (id) => {
                      const section = editableSections.find((item) => item.id === id);
                      if (section) selectSection(section);
                    } : undefined}
                    onSelectComponent={!livePreview ? selectPreviewComponent : undefined}
                    onSelectTemplateBlock={!livePreview && (reactTheme || storefrontDesign) ? editLayoutBlock : undefined}
                    onInsertSection={!livePreview
                      ? (position, anchor) => {
                        const area = position === 'template' ? layoutArea : position;
                        if (hasReactLayout(reactTheme, area)) {
                          if (reactTheme.regions?.[area]) selectLayout({ area, insertRequest: {} });
                          return;
                        }
                        if (activePage === 'home' || ['header', 'footer'].includes(position)) {
                          const index = sections.findIndex(({ id }) => id === anchor);
                          openAddSection(index < 0 ? sections.length : index, position);
                          return;
                        }
                        if (!renderedLayout && !customPage && (activePage === 'checkout' || pageSections.length >= 6)) return;
                        const index = pageSections.findIndex(({ id }) => id === anchor);
                        openAddSection(index < 0 ? pageSections.length : index, position);
                      } : undefined}
                    onInsertBlock={!livePreview ? (id, placement, afterId) => {
                      const section = editableSections.find((item) => item.id === id);
                      if (section && (section.heroBlocks?.length || 0) < 12) openProductBlockPicker(section, placement === 'details-order'
                        ? { detailAfter: afterId || null } : { placement, atStart: !afterId, afterId });
                    } : undefined}
                    device={viewportMode}
                    minDesktopWidth={1280}
                    showToolbar={false}
                    frameHeight="100%"
                  />
                )}
              </Box>
            </Box>
          </Box>

        </Box>}

      </Box>}

      {/* Modals & Dialogs */}
      <AddSectionDialog
        open={addOpen}
        anchorEl={addTarget.anchorEl}
        onClose={() => {
          setAddOpen(false);
          setAddTarget({ index: null, area: 'template' });
        }}
        onAdd={handleAdd}
        existingIds={[...sections, ...editableSections].map((s) => s.id)}
        allowedTypes={['header', 'footer'].includes(addTarget.area) ? ['composed-hero']
          : activePage !== 'home' ? getPageSectionTypes(activePage) : undefined}
        insertLabel={addTarget.area === 'header' ? 'Header' : addTarget.area === 'footer' ? 'Footer'
          : activePage === 'home' ? 'this template'
            : addTarget.area === 'above' ? 'above page content' : 'below page content'}
        sectionPresets={sectionPresets}
      />

      {saveTemplateOpen && (
        <SaveAsTemplateDialog
          open
          draftRevision={draft?.revision}
          draftKey={draftKey}
          publishedOnly={!draft}
          onClose={() => setSaveTemplateOpen(false)}
          onSaved={() => notify('Template saved to library', 'success')}
        />
      )}

      <DesignVersionHistoryDialog
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        versions={designVersions}
        loading={historyLoading}
        restoringId={restoringVersionId}
        onRestore={requestVersionRestore}
      />

      <Dialog
        open={Boolean(pendingVersion)}
        onClose={() => !restoringVersionId && setPendingVersion(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Restore version {pendingVersion?.revision}?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This archives the current saved draft before replacing it with the published version. It does not change the live storefront. Any unsaved editor changes will be discarded.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingVersion(null)} disabled={Boolean(restoringVersionId)}>Cancel</Button>
          <Button variant="contained" onClick={handleRestoreVersion} disabled={Boolean(restoringVersionId)}>
            {restoringVersionId ? 'Restoring...' : 'Restore to draft'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={discardOpen} onClose={() => !discarding && setDiscardOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Discard design draft?</DialogTitle>
        <DialogContent>Discard the saved draft and any unsaved editor changes. Your published store stays as it is.</DialogContent>
        <DialogActions>
          <Button onClick={() => setDiscardOpen(false)} disabled={discarding}>Cancel</Button>
          <Button color="error" onClick={handleDiscard} disabled={discarding}>{discarding ? 'Discarding…' : 'Discard draft'}</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={useLiveOpen} onClose={() => !usingLive && setUseLiveOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Replace draft with live storefront?</DialogTitle>
        <DialogContent>Archive the saved draft and load the currently published design.</DialogContent>
        <DialogActions>
          <Button onClick={() => setUseLiveOpen(false)} disabled={usingLive}>Cancel</Button>
          <Button onClick={handleUseLive} disabled={dirty || usingLive}>Archive draft and load live</Button>
        </DialogActions>
      </Dialog>
      <Dialog open={reviewDraftOpen} onClose={() => setReviewDraftOpen(false)}>
        <DialogTitle>Review design conflicts</DialogTitle>
        <DialogContent>
          <ul>{draftConflicts.map(({ group, key }) => <li key={group + '.' + key}>{group} / {key}</li>)}</ul>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReviewDraftOpen(false)}>Close</Button>
          <Button disabled={Boolean(loadError) || !draft || dirty || saving || publishing} onClick={() => {
            setReviewDraftOpen(false);
            setPublishConflict(null);
            setPublishOpen(true);
          }}>Review publication</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={publishOpen} onClose={() => !publishing && setPublishOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>{draft?.name ? `Publish ${draft.name}?` : 'Publish design draft?'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {publishConflict
              ? 'These live settings changed since this draft was started. Keeping the draft changes replaces the live values listed below.'
              : 'This will make the saved draft live across the storefront.'}
          </Typography>
          {publishConflict && (
            <Box component="ul" sx={{ pl: 3, maxHeight: 220, overflow: 'auto' }}>
              {publishConflict.conflicts.map(({ group, key }) => (
                <li key={`${group}.${key}`}>{group} / {key}</li>
              ))}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPublishOpen(false)} disabled={publishing}>Cancel</Button>
          <Button variant="contained" onClick={handlePublish} disabled={publishing}>
            {publishing ? 'Publishing...' : publishConflict ? 'Keep draft changes and publish' : 'Publish design'}
          </Button>
        </DialogActions>
      </Dialog>

    </Box>
  );
};

export default function SectionComposerPage() {
  const [searchParams] = useSearchParams();
  const draftKey = searchParams.get('draftKey') || undefined;
  return <SectionComposerWorkspace key={draftKey || 'store'} draftKey={draftKey} searchParams={searchParams} />;
}
