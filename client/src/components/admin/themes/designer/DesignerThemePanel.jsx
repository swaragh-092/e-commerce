import { useState } from 'react';
import {
  Box, Stack, Typography, IconButton, Button, Alert, Chip,
  Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Switch, FormControlLabel, TextField,
} from '@mui/material';
import { isValidPromoLink } from '../../../../utils/urls';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PaletteIcon from '@mui/icons-material/Palette';
import GridViewIcon from '@mui/icons-material/GridView';
import NavigationIcon from '@mui/icons-material/Navigation';
import StorefrontIcon from '@mui/icons-material/Storefront';
import CodeIcon from '@mui/icons-material/Code';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import PaymentIcon from '@mui/icons-material/Payment';
import BadgeIcon from '@mui/icons-material/Badge';
import InputIcon from '@mui/icons-material/Input';
import LoyaltyIcon from '@mui/icons-material/Loyalty';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import {
  ProductCardStyleEditor,
  CategoryCardStyleEditor,
  PromoCardStyleEditor,
  BrandCardStyleEditor,
  TrustCardStyleEditor,
  FooterStyleEditor,
  CartItemStyleEditor,
  CheckoutBlockStyleEditor,
  FormControlStyleEditor,
  BadgeChipStyleEditor,
} from '../../settings/CardStyleEditors';
import { DesignTokensEditor } from '../DesignTokensEditor';
import CustomCssEditor from '../../settings/CustomCssEditor';
import { DESIGN_COMPONENT_GROUPS, getDesignComponentControlSchema, getDesignComponentsForGroup } from '../../../../utils/designRegistry';
import { DesignSchemaFields } from './DesignSchemaFields';


const HeaderLayoutEditor = ({ value = {}, onChange, themeColors }) => {
  const schema = getDesignComponentControlSchema('headerLayout');
  const groups = themeColors ? schema.groups.map(group => ({
    ...group,
    fields: group.fields.map(field => field.type === 'color'
      ? { ...field, defaultValue: '', allowEmpty: true, placeholder: themeColors[field.key] }
      : field),
  })) : schema.groups;
  return <DesignSchemaFields schema={{ ...schema, groups }} value={value} onChange={onChange} />;
};

const HeaderLogoEditor = ({ value = {}, onChange }) => (
  <DesignSchemaFields
    schema={getDesignComponentControlSchema('headerLogo')}
    value={value}
    onChange={onChange}
  />
);

const HeaderMenuEditor = ({ value = {}, onChange, templateCategories = false }) => {
  const custom = Array.isArray(value.headerLinks);
  const changeLinks = (headerLinks) => onChange({ ...value, headerLinks });
  const updateLink = (index, key, text) => changeLinks(value.headerLinks.map((link, i) => i === index ? { ...link, [key]: text } : link));
  return (
    <Stack spacing={2}>
      <Alert severity="info">
        {templateCategories
          ? 'The Category menu uses your live product categories. Customize the other header links here.'
          : 'Set the header links for this design here.'}
      </Alert>
      <FormControlLabel label={templateCategories ? 'Customize links beside Category' : 'Use custom header links'}
        control={<Switch checked={custom} onChange={(event) => changeLinks(event.target.checked ? [] : false)} />} />
      {custom && <>
        {value.headerLinks.map((link, index) => <Stack key={index} spacing={1}>
          <TextField label={`Link ${index + 1} label`} size="small" value={link.label}
            onChange={(event) => updateLink(index, 'label', event.target.value)} inputProps={{ maxLength: 100 }} />
          <TextField label={`Link ${index + 1} URL`} size="small" value={link.url} error={!link.url || !isValidPromoLink(link.url)}
            onChange={(event) => updateLink(index, 'url', event.target.value)} inputProps={{ maxLength: 500 }} />
          <Button size="small" onClick={() => changeLinks(value.headerLinks.filter((_, i) => i !== index))}>Remove link {index + 1}</Button>
        </Stack>)}
        <Button size="small" disabled={value.headerLinks.length >= 20}
          onClick={() => changeLinks([...value.headerLinks, { label: 'New link', url: '/' }])}>Add header link</Button>
      </>}
      <DesignSchemaFields
        schema={getDesignComponentControlSchema('headerMenu')}
        value={value}
        onChange={onChange}
      />
    </Stack>
  );
};

const DEFAULT_ACTIONS_ORDER = ['search', 'cart', 'wishlist', 'account'];

const ACTION_META = {
  search:   { field: 'showSearch',   label: 'Show search',   isChecked: (v) => v.showSearch !== false },
  cart:     { field: 'showCart',     label: 'Show cart',     isChecked: (v) => v.showCart !== false },
  wishlist: { field: 'showWishlist', label: 'Show wishlist', isChecked: (v) => v.showWishlist === true },
  account:  { field: 'showAccount',  label: 'Show account',  isChecked: (v) => v.showAccount !== false },
};

const HeaderActionsEditor = ({ value = {}, onChange, defaultShowWishlist = false, defaultActionsOrder = DEFAULT_ACTIONS_ORDER }) => {
  const patch = (key, next) => onChange({ ...(value || {}), [key]: next });

  const order = Array.isArray(value.actionsOrder) && value.actionsOrder.length
    ? [...new Set([...value.actionsOrder, ...defaultActionsOrder])].filter((key) => ACTION_META[key])
    : defaultActionsOrder;

  const handleDragEnd = (result) => {
    if (!result.destination) return;
    const next = Array.from(order);
    const [moved] = next.splice(result.source.index, 1);
    next.splice(result.destination.index, 0, moved);
    patch('actionsOrder', next);
  };

  return (
    <Stack spacing={1.5}>
      <Typography variant="subtitle2" fontWeight={900}>Right Actions</Typography>
      <Typography variant="caption" color="text.secondary">Drag to reorder how these appear in the header.</Typography>
      <DragDropContext onDragEnd={handleDragEnd}>
        <Droppable droppableId="header-actions-order">
          {(droppableProvided) => (
            <Stack spacing={0.75} ref={droppableProvided.innerRef} {...droppableProvided.droppableProps}>
              {order.map((actionKey, index) => {
                const meta = ACTION_META[actionKey];
                return (
                  <Draggable key={actionKey} draggableId={actionKey} index={index}>
                    {(dragProvided, dragSnapshot) => (
                      <Box
                        ref={dragProvided.innerRef}
                        {...dragProvided.draggableProps}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.5,
                          pr: 1,
                          border: '1px solid',
                          borderColor: 'divider',
                          borderRadius: 1,
                          bgcolor: dragSnapshot.isDragging ? 'action.hover' : 'transparent',
                        }}
                      >
                        <Box {...dragProvided.dragHandleProps} sx={{ display: 'flex', alignItems: 'center', color: 'text.disabled', cursor: 'grab', px: 0.75 }}>
                          <DragIndicatorIcon fontSize="small" />
                        </Box>
                        <FormControlLabel
                          sx={{ flex: 1, m: 0, py: 0.5 }}
                          control={<Switch size="small"
                            checked={value[meta.field] == null && actionKey === 'wishlist' ? defaultShowWishlist : meta.isChecked(value)}
                            onChange={(e) => patch(meta.field, e.target.checked)} />}
                          label={meta.label}
                        />
                      </Box>
                    )}
                  </Draggable>
                );
              })}
              {droppableProvided.placeholder}
            </Stack>
          )}
        </Droppable>
      </DragDropContext>
      {value.showSearch !== false && <FormControlLabel
        label="Show category selector in search"
        control={<Switch size="small" checked={value.showCategoryDropdown === true}
          onChange={(event) => patch('showCategoryDropdown', event.target.checked)} />}
      />}
    </Stack>
  );
};

const AnnouncementBarEditor = ({ value = {}, onChange }) => (
  <DesignSchemaFields
    schema={getDesignComponentControlSchema('announcementBar')}
    value={value}
    onChange={onChange}
  />
);

const COMPONENT_ICON_BY_KEY = {
  designTokens: <PaletteIcon sx={{ fontSize: 16 }} />,
  productCard: <LoyaltyIcon sx={{ fontSize: 16 }} />,
  categoryCard: <GridViewIcon sx={{ fontSize: 16 }} />,
  promoCard: <StorefrontIcon sx={{ fontSize: 16 }} />,
  brandCard: <BadgeIcon sx={{ fontSize: 16 }} />,
  trustCard: <BadgeIcon sx={{ fontSize: 16 }} />,
  headerLayout: <NavigationIcon sx={{ fontSize: 16 }} />,
  announcementBar: <BadgeIcon sx={{ fontSize: 16 }} />,
  headerLogo: <StorefrontIcon sx={{ fontSize: 16 }} />,
  headerMenu: <GridViewIcon sx={{ fontSize: 16 }} />,
  headerActions: <ShoppingCartIcon sx={{ fontSize: 16 }} />,
  footer: <StorefrontIcon sx={{ fontSize: 16 }} />,
  cartItem: <ShoppingCartIcon sx={{ fontSize: 16 }} />,
  checkoutBlock: <PaymentIcon sx={{ fontSize: 16 }} />,
  formControl: <InputIcon sx={{ fontSize: 16 }} />,
  badgeChip: <BadgeIcon sx={{ fontSize: 16 }} />,
  customCss: <CodeIcon sx={{ fontSize: 16 }} />,
};

const COMPONENT_EDITOR_BY_KEY = {
  designTokens: DesignTokensEditor,
  productCard: ProductCardStyleEditor,
  categoryCard: CategoryCardStyleEditor,
  promoCard: PromoCardStyleEditor,
  brandCard: BrandCardStyleEditor,
  trustCard: TrustCardStyleEditor,
  headerLayout: HeaderLayoutEditor,
  announcementBar: AnnouncementBarEditor,
  headerLogo: HeaderLogoEditor,
  headerMenu: HeaderMenuEditor,
  headerActions: HeaderActionsEditor,
  footer: FooterStyleEditor,
  cartItem: CartItemStyleEditor,
  checkoutBlock: CheckoutBlockStyleEditor,
  formControl: FormControlStyleEditor,
  badgeChip: BadgeChipStyleEditor,
  customCss: CustomCssEditor,
};

export function ShellSettingsEditor({ component, value, onChange, themeColors, templateCategories, defaultActionsOrder }) {
  const Editor = COMPONENT_EDITOR_BY_KEY[component];
  return <Editor value={value} onChange={onChange} themeColors={themeColors} templateCategories={templateCategories}
    defaultActionsOrder={defaultActionsOrder} defaultShowWishlist />;
}

// The registry owns labels, descriptions, grouping, and permissions. This
// file only binds those definitions to the actual editor and icon components.
const COMPONENT_GROUPS = DESIGN_COMPONENT_GROUPS.map((group) => ({
  ...group,
  items: getDesignComponentsForGroup(group.key).map((item) => ({
    ...item,
    value: item.key,
    icon: COMPONENT_ICON_BY_KEY[item.key],
    Editor: COMPONENT_EDITOR_BY_KEY[item.key],
  })),
}));

// Flatten for lookup
const ALL_COMPONENTS = COMPONENT_GROUPS.flatMap((g) => g.items);

const ComponentRow = ({ item, isSelected, onClick }) => (
  <Box
    onClick={() => onClick(item)}
    onKeyDown={(event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onClick(item);
      }
    }}
    title={item.description}
    aria-label={`${item.label}: ${item.description}`}
    role="button"
    tabIndex={0}
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: 1.5,
      px: 1.5,
      py: 0.875,
      borderRadius: 1.5,
      cursor: 'pointer',
      bgcolor: isSelected ? 'primary.50' : 'transparent',
      border: '1px solid',
      borderColor: isSelected ? 'primary.main' : 'transparent',
      transition: 'all 0.15s',
      '&:hover': {
        bgcolor: isSelected ? 'primary.50' : 'action.hover',
        borderColor: isSelected ? 'primary.main' : 'divider',
      },
    }}
  >
    <Box sx={{ color: isSelected ? 'primary.main' : 'text.secondary' }}>{item.icon}</Box>
    <Typography variant="body2" fontWeight={isSelected ? 800 : 600} sx={{ fontSize: '0.83rem', flex: 1 }}>
      {item.label}
    </Typography>
    {item.requiresAdvanced && (
      <Typography variant="caption" color="warning.main" sx={{ fontSize: '0.68rem', fontWeight: 700 }}>ADV</Typography>
    )}
  </Box>
);

const DesignerThemePanel = ({
  activeComponent,
  onComponentSelect,
  onBack,
  // Value getters
  themeSettings,
  layoutStyles,
  onOpenLayoutStyles,
  componentStyles,
  navSettings,
  announcementSettings,
  footerSettings,
  advancedSettings,
  designSource,
  onReset,
  resetting,
  // Change handlers
  onThemeSettingsChange,
  onComponentStyleChange,
  onNavChange,
  onAnnouncementChange,
  onFooterChange,
  onAdvancedChange,
  canManageAdvancedSettings,
}) => {
  const [resetOpen, setResetOpen] = useState(false);
  const activeItem = ALL_COMPONENTS.find((c) => c.value === activeComponent) || ALL_COMPONENTS[0];
  const ActiveEditor = activeItem?.Editor;
  const isCustomized = designSource === 'custom';
  const isDraft = designSource === 'draft';

  // Compute the "value" for the active editor
  const activeValue = (() => {
    if (activeComponent === 'designTokens') return themeSettings;
    if (['headerLayout', 'headerLogo', 'headerMenu', 'headerActions'].includes(activeComponent)) return navSettings;
    if (activeComponent === 'announcementBar') return announcementSettings;
    if (activeComponent === 'footer') return footerSettings;
    if (activeComponent === 'customCss') return advancedSettings;
    return componentStyles?.[activeComponent];
  })();

  const handleValueChange = (nextValue) => {
    if (activeComponent === 'designTokens') onThemeSettingsChange(nextValue);
    else if (['headerLayout', 'headerLogo', 'headerMenu', 'headerActions'].includes(activeComponent)) onNavChange(nextValue);
    else if (activeComponent === 'announcementBar') onAnnouncementChange(nextValue);
    else if (activeComponent === 'footer') onFooterChange(nextValue);
    else if (activeComponent === 'customCss') {
      if (!canManageAdvancedSettings) return;
      onAdvancedChange(nextValue);
    } else {
      onComponentStyleChange(activeComponent, nextValue);
    }
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>

      {/* The inspector carries its own title; avoid repeating panel chrome. */}
      {!activeComponent && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 1, borderBottom: '1px solid', borderColor: 'divider' }}>
        <IconButton size="small" onClick={onBack} aria-label="Back to sections" sx={{ width: 40, height: 40 }}>
          <ArrowBackIcon fontSize="small" />
        </IconButton>
        <Box>
          <Typography variant="subtitle2" fontWeight={800} sx={{ fontSize: '0.88rem' }}>Store styles</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem' }}>
            Colors, buttons and reusable components.
          </Typography>
        </Box>
      </Box>}

      {activeComponent ? (
        // Inspector sub-view — showing a specific component editor
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
          <Box sx={{ px: 2, py: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <Box sx={{ color: 'text.secondary', display: 'flex', flexShrink: 0 }}>{activeItem.icon}</Box>
              <Typography variant="subtitle2" fontWeight={700} sx={{ flex: 1, minWidth: 0 }}>
                {activeComponent === 'designTokens' ? 'Storefront style' : activeItem.label}
              </Typography>
              <Chip label={isDraft ? 'Draft' : isCustomized ? 'Custom' : 'Default'} size="small" variant="outlined"
                sx={{ height: 22, fontSize: 11, flexShrink: 0 }} />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              {activeItem.description}
            </Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Button size="small" color="inherit" startIcon={<ArrowBackIcon />} onClick={() => onComponentSelect(null)}
                sx={{ minHeight: 36, textTransform: 'none', borderRadius: 1 }}>All styles</Button>
              <Button size="small" color="inherit" onClick={() => setResetOpen(true)}
                disabled={(!isCustomized && !isDraft) || resetting}
                sx={{ minHeight: 36, textTransform: 'none', borderRadius: 1 }}>
                {resetting ? 'Resetting…' : 'Reset defaults'}
              </Button>
            </Box>
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, overflowY: 'auto', overflowX: 'hidden', p: 2 }}>
            {activeItem.requiresAdvanced && !canManageAdvancedSettings && (
              <Alert severity="warning" sx={{ mb: 2 }}>
                Advanced settings permission required.
              </Alert>
            )}
            {ActiveEditor && (
              <ActiveEditor
                value={activeValue}
                onChange={handleValueChange}
                disabled={activeItem.requiresAdvanced && !canManageAdvancedSettings}
                isSidebar={true}
                {...(activeComponent === 'designTokens' && { layoutStyles, onOpenLayoutStyles })}
              />
            )}
          </Box>
        </Box>
      ) : (
        // Component list view
        <Box sx={{ flex: 1, overflowY: 'auto', py: 1 }}>
          <Alert severity="info" variant="outlined" sx={{ mx: 1.5, mb: 1.25, py: 0, '& .MuiAlert-message': { py: 0.6, fontSize: '0.74rem' } }}>
            Start with the preview: click a header, card, or footer item to open only the controls for that item. This library is for global recipes and advanced styles.
          </Alert>
          {COMPONENT_GROUPS.map((group) => (
            <Box key={group.label} sx={{ mb: 0.5 }}>
              <Typography
                variant="caption"
                color="text.disabled"
                sx={{ px: 2, py: 0.5, display: 'block', textTransform: 'uppercase', letterSpacing: 0.8, fontSize: '0.65rem', fontWeight: 800 }}
              >
                {group.label}
              </Typography>
              <Stack spacing={0.25} sx={{ px: 1 }}>
                {group.items.map((item) => (
                  <ComponentRow
                    key={item.value}
                    item={item}
                    isSelected={activeComponent === item.value}
                    onClick={(i) => onComponentSelect(i.value)}
                  />
                ))}
              </Stack>
            </Box>
          ))}
        </Box>
      )}
      <Dialog open={resetOpen} onClose={() => setResetOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Reset {activeItem.label}?</DialogTitle>
        <DialogContent>
          <DialogContentText>
            This stages removal of the saved override for this design scope and restores the store default in the preview. The live storefront changes only after you publish the draft.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResetOpen(false)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              setResetOpen(false);
              onReset(activeComponent);
            }}
          >
            Reset to default
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default DesignerThemePanel;
