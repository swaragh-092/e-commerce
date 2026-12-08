import { useLayoutEffect, useRef } from 'react';
import { Box, Button, MenuItem, Stack, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { fieldDefaults, themeAppearance } from '../../../../storefront/themes/registry';
import { resolveThemeFields } from '../../../../storefront/themes/ReactThemeView';
import { ShellSettingsEditor } from './DesignerThemePanel';
import { BlockInspector, LayoutBlockList, LayoutField, LayoutPanelHeading } from './StorefrontLayoutEditor';

const sharedBlocks = {
  header: [
    { id: 'headerLayout', label: 'Header layout', group: 'nav' },
    { id: 'headerLogo', label: 'Header logo', group: 'nav' },
    { id: 'headerMenu', label: 'Header menu', group: 'nav' },
    { id: 'headerActions', label: 'Header actions', group: 'nav' },
    { id: 'announcementBar', label: 'Announcement bar', group: 'announcement' },
  ],
  footer: [{ id: 'footer', label: 'Footer', group: 'footer' }],
};

const defaultGroup = 'Theme settings';
const fieldBlockId = group => 'settings:' + group;

function themeFieldBlocks(theme, area) {
  const groups = new Map();
  for (const [name, field] of Object.entries(theme.fields || {})) {
    const group = field.group || theme.groups?.[0] || defaultGroup;
    if ((theme.components.editorAreas?.[group] || 'styles') !== area) continue;
    if (!groups.has(group)) groups.set(group, {});
    groups.get(group)[name] = field;
  }
  return Array.from(groups, ([label, fields]) => ({ id: fieldBlockId(label), label, fields }));
}

export function themeSettingsBlock(theme, fieldName) {
  const field = theme.fields?.[fieldName];
  if (!field) return undefined;
  const group = field.group || theme.groups?.[0] || defaultGroup;
  return { area: theme.components.editorAreas?.[group] || 'styles', blockIds: [fieldBlockId(group)] };
}

export function hasReactLayout(theme, area) {
  if (!theme) return false;
  const { components, regions = {} } = theme;
  return Boolean(regions[area] || components.pages?.[area] ||
    (area === 'product' && themeFieldBlocks(theme, area).length > 0) ||
    (area === 'header' && components.Header) || (area === 'footer' && components.Footer) ||
    (area === 'styles' && Object.keys(theme.fields || {}).length));
}

function ThemeFields({ theme, fields, values, onChange }) {
  return Object.entries(fields).map(([name, field]) => {
    const image = field.type === 'image';
    const value = values[name];
    const type = image ? 'media' : field.type === 'link' ? 'url' : field.type === 'text' && field.max > 180 ? 'textarea' : field.type;
    const imagePreview = image ? resolveThemeFields(theme, { [name]: field }, { [name]: value })[name] : undefined;
    return <LayoutField key={name} definition={{ ...field, type, required: field.type === 'select', allowEmpty: false }}
      choices={field.values?.map(key => ({ key, label: key }))}
      value={value} imagePreview={imagePreview}
      onReset={image && value !== field.default ? () => onChange(name, field.default) : undefined}
      onChange={(input, session) => onChange(name, input, session)} />;
  });
}

export default function ReactThemeLayoutEditor({ theme, config, selection, title, onSelect, onChange, shell, onShellChange, onEditNativeStyles, onEditPageContent, pageSettings }) {
  const { area, view = 'blocks', blockIds = [], insertRequest } = selection;
  const region = theme.regions?.[area];
  const sections = config.regions[area] || [];
  const fieldBlocks = themeFieldBlocks(theme, area);
  const controls = [...(theme.components.shellSettings ? sharedBlocks[area] || [] : []), ...fieldBlocks, ...(pageSettings ? [pageSettings] : [])];
  const selectedId = blockIds[0];
  const index = sections.findIndex(section => section.id === selectedId);
  const section = sections[index];
  const selected = section || controls.find(block => block.id === selectedId);
  const getLabel = block => block.label || block.settings?.title || theme.sections[block.type].label;
  const layoutSettings = Boolean(region && controls.length);
  const content = useRef(null);
  useLayoutEffect(() => {
    if (!content.current) return;
    content.current.scrollTop = 0;
    if (selectedId) content.current.querySelector('[data-block-focus]')?.focus({ preventScroll: true });
  }, [area, selectedId, view]);

  const selectBlock = id => onSelect({ area, blockIds: id ? [id] : [] });
  const writeSections = (next, session) => onChange({ ...config, regions: { ...config.regions, [area]: next } }, session);
  const editSection = (patch, session) => writeSections(sections.map(item => item.id === section.id ? { ...item, ...patch } : item), session);
  const move = (from, direction) => {
    const next = [...sections];
    [next[from], next[from + direction]] = [next[from + direction], next[from]];
    writeSections(next);
  };
  const add = (block, at) => {
    const next = [...sections];
    const item = { ...block, id: crypto.randomUUID() };
    next.splice(at, 0, item);
    writeSections(next);
    selectBlock(item.id);
  };
  const appearance = themeAppearance(theme, config.settings, 'visualSettings');
  const themeColors = appearance && { bgColor: appearance.backgroundColor, fgColor: appearance.textColor };
  const fields = (block) => block.content || (block.group
    ? <ShellSettingsEditor component={block.id} value={shell[block.group]} themeColors={themeColors}
      templateCategories={theme.components.categoryMenu} defaultActionsOrder={theme.components.headerActionsOrder}
      onChange={value => onShellChange(block.group, value)} />
    : <ThemeFields theme={theme} fields={block.fields} values={config.settings}
      onChange={(name, value, session) => onChange({ ...config, settings: { ...config.settings, [name]: value } }, session)} />);

  return <Box component="section" aria-label="Layout editor" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1,
    '& .MuiButton-root': { textTransform: 'none' } }}>
    <LayoutPanelHeading area={title} title={area === 'styles' ? title : theme.name} isDefault={area !== 'styles'} view={view}
      onSelectView={!selected && layoutSettings ? next => onSelect({ area, view: next }) : undefined} />
    <Stack ref={content} spacing={1.5} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1.5, scrollbarGutter: 'stable' }}>
      {selected ? <>
        <Button size="small" color="inherit" startIcon={<ArrowBackIcon />} onClick={() => selectBlock()}
          sx={{ alignSelf: 'flex-start' }}>All blocks</Button>
        <BlockInspector key={selected.id} block={selected} blockLabel={getLabel(selected)} nested
          content={section ? <ThemeFields theme={theme} fields={theme.sections[section.type].fields} values={section.settings}
            onChange={(name, value, session) => editSection({ settings: { ...section.settings, [name]: value } }, session)} /> : fields(selected)}
          onVisibility={section && editSection}
          onMoveUp={index > 0 ? () => move(index, -1) : undefined}
          onMoveDown={section && index < sections.length - 1 ? () => move(index, 1) : undefined}
          onDuplicate={section && sections.length < 40 ? () => add(section, index + 1) : undefined}
          onRemove={section ? () => { writeSections(sections.filter(item => item.id !== section.id)); selectBlock(); } : undefined} />
      </> : view === 'settings' && layoutSettings ? (
        controls.map(block => <Stack key={block.id} spacing={1.5}>
          <Typography variant="subtitle2">{block.label}</Typography>
          {fields(block)}
        </Stack>)
      ) : (region || controls.length > 0) ? <>
        <Typography variant="body2" color="text.secondary">Choose a block here or select it in the preview.</Typography>
        {region && <LayoutBlockList blocks={sections} getLabel={getLabel} onMove={move} onNavigate={selectBlock} insertRequest={insertRequest}
          addOptions={sections.length < 40 && region.allowed.map(type => <MenuItem key={type} value={type}>{theme.sections[type].label}</MenuItem>)}
          onAdd={type => add({ type, enabled: true, settings: fieldDefaults(theme.sections[type].fields) }, sections.length)} />}
        {!region && <LayoutBlockList blocks={controls} getLabel={getLabel} onNavigate={selectBlock} />}
        {onEditPageContent && <Button color="inherit" onClick={onEditPageContent}>Product information and sections</Button>}
        {area === 'styles' && <Button color="inherit" onClick={onEditNativeStyles}>More style settings</Button>}
      </> : <Typography variant="body2" color="text.secondary">This page uses the template’s built-in layout.</Typography>}
    </Stack>
  </Box>;
}
