import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Autocomplete, Box, Button, Chip, Divider,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, List, ListItem, ListItemButton, ListItemText,
  ListSubheader, MenuItem, Stack, Switch, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import { HexColorField } from './DesignSchemaFields';
import MediaPicker from '../../../common/MediaPicker';
import { getProducts } from '../../../../services/productService';
import { getCategoryTree } from '../../../../services/categoryService';
import { PRODUCT_LAYOUT_OPTIONS } from '../../../../utils/designRegistry';
import { createDesignBlock, createEmptyDesign, findBlock, getLayoutBlockLabel, getStorefrontHref, isDesignPageSlug, PAGE_BANNER_SELECTION, registry } from '../../../../utils/storefrontDesign';

const humanize = (value) => value.replace(/-/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
const catalogueMenuFields = ['menuColumns', 'menuItemLimit'];
const contentFields = new Set(['title', 'text', 'label', 'linkPrefix', 'url', 'image', 'alt', 'imageTitle', 'caption', 'part', 'address', 'email', 'phone', 'contactLinks', 'socialIcon', 'statValue', 'menuSource', ...catalogueMenuFields, 'footerPageGroup']);
const builtInLayoutBlocks = new Set(['native-header', 'native-announcement', 'native-footer', 'page-content']);

function copyLayoutBlock(block, keepAnchors = false) {
  const props = { ...block.props };
  if (!keepAnchors) delete props.anchor;
  return { ...block, ...createDesignBlock(block.type, props, block.children?.map((child) => copyLayoutBlock(child, keepAnchors))) };
}

export function LayoutField({ definition, value, onChange, choices, imagePreview, onReset }) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [showAddress, setShowAddress] = useState(false);
  const session = useRef(null);
  const { label, type, values, max, required, defaultLabel = definition.default ? `Default (${definition.default})` : 'Default', placeholder, inherited } = definition;
  const options = choices || values?.map((key) => ({ key, label: humanize(key) }));
  const startEdit = () => { session.current = Symbol(label); };
  const endEdit = () => { session.current = null; };
  const changeText = (next) => onChange(next, session.current);

  if (options) {
    return (
      <TextField select size="small" label={label} value={value || ''} onChange={(event) => onChange(event.target.value)}
        InputLabelProps={{ shrink: true }} SelectProps={{ displayEmpty: true }}>
        {!required && <MenuItem value="">{defaultLabel}</MenuItem>}
        {value && !options.some(({ key }) => key === value) && <MenuItem value={value}>Current selection</MenuItem>}
        {options.map((option) => <MenuItem value={option.key} key={option.key}>{option.label}</MenuItem>)}
      </TextField>
    );
  }
  if (type === 'color') {
    const color = value || inherited;
    const swatch = /^#[a-f0-9]{6}$/i.test(color) ? color : /^#[a-f0-9]{3}$/i.test(color)
      ? '#' + color.slice(1).split('').map((character) => character.repeat(2)).join('') : '#ffffff';
    return (
      <Stack direction="row" spacing={1} alignItems="flex-start">
        <Box component="input" type="color" aria-label={`Pick ${label.toLowerCase()}`} value={swatch}
          onFocus={startEdit} onBlur={endEdit} onChange={(event) => changeText(event.target.value)}
          sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 1, width: 42, height: 40, p: 0.4, flexShrink: 0, cursor: 'pointer' }} />
        <HexColorField label={label} value={value || ''} placeholder={inherited || 'Default color'} allowEmpty={definition.allowEmpty !== false} allowAlpha={false}
          onFocus={startEdit} onBlur={endEdit} onChange={changeText} />
      </Stack>
    );
  }
  const input = (
    <TextField size="small" label={type === 'media' ? `${label} address` : label} value={value || ''} placeholder={placeholder}
      onFocus={startEdit} onBlur={endEdit} onChange={(event) => changeText(event.target.value)}
      multiline={type === 'textarea'} minRows={type === 'textarea' ? 3 : undefined} maxRows={type === 'textarea' ? 10 : undefined}
      helperText={label === 'Additional contact links' ? 'One link per line in label | URL format.' : undefined}
      inputProps={{ maxLength: max || (['url', 'media'].includes(type) ? 2048 : 100) }} />
  );
  if (type !== 'media') return input;
  const src = imagePreview || getStorefrontHref(value);
  return (
    <Stack gap={0.75}>
      <Typography variant="body2" fontWeight={600}>{label}</Typography>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ p: 0.75, border: 1, borderColor: 'divider', borderRadius: 1.5 }}>
        {src && !src.startsWith('#') && <Box component="img" src={src} alt="" loading="lazy"
          sx={{ width: 66, height: 46, borderRadius: 1, objectFit: 'cover', bgcolor: 'action.hover' }} />}
        <Button size="small" startIcon={<AddPhotoAlternateOutlinedIcon />} onClick={() => setLibraryOpen(true)}>
          {value ? 'Replace image' : 'Choose image'}
        </Button>
        {value && <Button size="small" color="inherit" onClick={() => onChange('')}>Clear</Button>}
        {onReset && <Button size="small" color="inherit" onClick={onReset}>Reset image</Button>}
      </Stack>
      <Button size="small" color="inherit" aria-expanded={showAddress} onClick={() => setShowAddress(!showAddress)} sx={{ alignSelf: 'flex-start' }}>
        {showAddress ? 'Hide image address' : 'Edit image address'}
      </Button>
      {showAddress && input}
      {libraryOpen && <MediaPicker open title="Choose storefront image" onClose={() => setLibraryOpen(false)}
        onSelect={([media]) => {
          if (media?.url) onChange(media.url, undefined, media);
          setLibraryOpen(false);
        }} />}
    </Stack>
  );
}

function BlockLevel({ blocks, onChange, document, area, activePart, onMakePattern, onEditPart, onEditNative, scope,
  templateBlocks, startingBlocks = [], insertRequest, allowCore = true, childTypes, limit = 24, depth = 0, path, onNavigate, parentBlock }) {
  const [id, ...nextPath] = path;
  const index = blocks.findIndex((block) => block.id === id);
  const block = blocks[index];
  const spec = registry.blocks[block?.type];
  const composed = scope === 'product' && !findBlock(templateBlocks, 'page-content', document);
  const allowed = (type) => {
    const definition = registry.blocks[type];
    if (definition.nestedOnly && !childTypes?.includes(type)) return false;
    if (definition.core && !allowCore) return false;
    if (definition.route && (!composed || definition.route !== scope)) return false;
    return type !== 'page-content' || (!composed && scope !== 'custom');
  };
  const fits = (child, level) => {
    const nested = child.type === 'part' ? document.parts?.[child.props?.part]?.blocks : child.children;
    if (child.type === 'part' && !nested) return false;
    return level <= 6 && (!nested || (level < 6 && nested.every((item) => fits(item, level + 1))));
  };
  const compatible = (items) => items.length > 0 && items.every((child) => allowed(child.type)
    && (!childTypes || (childTypes.includes(child.type) && (!child.visibility || child.visibility === 'all')))) && !hasCoreBlock(items, document);
  const canInsert = (items) => compatible(items) && blocks.length + items.length <= limit
    && !referencesPartCycle(items, activePart, document.parts) && items.every((child) => fits(child, depth));
  const parts = Object.entries(document.parts || {}).filter(([partId, part]) => part.region === area
    && !reachesPart(partId, activePart, document.parts) && compatible(part.blocks))
    .map(([key, part]) => ({ key, label: part.label }));
  const edit = (patch, session) => onChange(blocks.map((child) => child.id === id ? { ...child, ...patch } : child), session);
  const move = (from, step) => {
    const reordered = [...blocks];
    [reordered[from], reordered[from + step]] = [reordered[from + step], reordered[from]];
    onChange(reordered);
  };
  if (spec) {
    const props = block.props || {};
    const required = (spec.core && !spec.optional) || hasCoreBlock(block.children, document, true)
      || (block.type === 'part' && hasCoreBlock(document.parts?.[props.part]?.blocks, document, true));
    const hasCore = hasCoreBlock([block], document);
    const immersiveSlide = block.type === 'hero' && parentBlock?.type === 'slideshow' && parentBlock.props?.slideshowLayout === 'immersive';
    const fields = spec.fields.filter(key => key !== 'menuSlug')
      .filter((key) => !catalogueMenuFields.includes(key)
        || (props.menuSource === 'catalogue-categories' && parentBlock?.props?.headerLayout === 'editorial'))
      .filter((key) => !immersiveSlide || ['image', 'caption'].includes(key)
        || (key === 'title' && !parentBlock.props.title) || (key === 'label' && !parentBlock.props.label)
        || (key === 'url' && !parentBlock.props.url))
      .filter((key) => block.type !== 'page-content' || (scope === 'collection' && ['title', 'image'].includes(key))
        || (['blog', 'gallery'].includes(scope) && ['title', 'image', 'coverStyle'].includes(key))
        || (scope === 'search' && key !== 'image'))
      .filter((key) => key !== 'bannerStyle' || props.coverStyle === 'editorial')
      .filter((key) => key !== 'storyMotion' || props.storyStyle === 'orbit')
      .filter((key) => block.type !== 'group' || key !== 'color' || ['mission', 'framed-split'].includes(props.panelStyle))
      .filter((key) => block.type !== 'category-links' || key !== 'color' || props.categoryStyle === 'crop-groups');
    const children = spec.children && !immersiveSlide && (
      <BlockLevel blocks={block.children || []} document={document} area={area} activePart={activePart}
        childTypes={spec.childTypes} limit={spec.maxChildren} scope={scope} templateBlocks={templateBlocks}
        startingBlocks={startingBlocks.find((item) => item.id === block.id)?.children} insertRequest={insertRequest}
        allowCore={allowCore && block.type === 'group'} depth={depth + 1} parentBlock={block} onMakePattern={onMakePattern}
        onEditPart={onEditPart} onEditNative={onEditNative} path={nextPath}
        onNavigate={(next) => onNavigate([id, ...next])} onChange={(items, session) => edit({ children: items }, session)} />
    );
    if (nextPath.length && children) return children;
    const native = ['page-content', 'native-header', 'native-footer', 'native-announcement', 'store-announcement'].includes(block.type);
    return (
      <BlockInspector key={id} block={block} region={area} document={document} fields={fields} choices={parts}
        childrenEditor={children} insertRequest={insertRequest}
        onFieldChange={(key, value, session, media) => {
          const next = { ...props };
          if (key === 'image' && media) {
            for (const [field, text] of [['alt', media.alt], ['imageTitle', media.title]]) {
              if (!spec.fields.includes(field)) continue;
              if (text?.trim()) next[field] = text.trim().slice(0, registry.fields[field].max);
              else delete next[field];
            }
          }
          if (value) next[key] = value;
          else delete next[key];
          edit({ props: next }, session);
        }}
        onEditPart={block.type === 'part' && props.part ? () => onEditPart(props.part) : undefined}
        onEditNative={native && onEditNative ? () => onEditNative(block.type) : undefined}
        onVisibility={required ? undefined : (changes) => edit(changes)} nested={Boolean(childTypes)}
        onMoveUp={index > 0 ? () => move(index, -1) : undefined}
        onMoveDown={index < blocks.length - 1 ? () => move(index, 1) : undefined}
        onDuplicate={!hasCore && blocks.length < limit ? () => {
          const copy = copyLayoutBlock(block);
          onChange([...blocks.slice(0, index + 1), copy, ...blocks.slice(index + 1)]);
          onNavigate([copy.id]);
        } : undefined}
        onMakePattern={!spec.nestedOnly && !hasCore && Object.keys(document.patterns || {}).length < 28 ? () => onMakePattern(getLayoutBlockLabel(block, document), area, [block]) : undefined}
        onRemove={!required || ['native-announcement', 'native-footer'].includes(block.type) ? () => {
          onChange(blocks.filter((child) => child.id !== id));
          onNavigate([]);
        } : undefined} />
    );
  }

  const eligible = Object.entries(registry.blocks)
    .filter(([type, definition]) => allowed(type) && definition.regions.includes(area) && (!childTypes || childTypes.includes(type))
      && (depth < 6 || !definition.children) && type !== 'part' && !builtInLayoutBlocks.has(type)
      && (!definition.core || !findBlock(templateBlocks || blocks, type, document, [], true)));
  const templateOptions = new Map();
  const sources = [...blocks, ...startingBlocks];
  for (const source of sources) {
    if (source.type === 'part' || !canInsert([source])) continue;
    const label = getLayoutBlockLabel(source, document);
    const key = `${source.type}:${label}`;
    if (!templateOptions.has(key)) templateOptions.set(key, { label, blocks: [source] });
  }
  const patterns = Object.entries(document.patterns || {}).filter(([, pattern]) => pattern.region === area && canInsert(pattern.blocks)
    && (pattern.blocks.length !== 1 || !templateOptions.has(`${pattern.blocks[0].type}:${pattern.label}`)))
    .map(([key, pattern]) => [`pattern:${key}`, pattern]);
  const reusable = parts.map(({ key, label }) => [key, label, { type: 'part', props: { part: key } }])
    .filter(([, , part]) => canInsert([part]))
    .map(([key, label, part]) => [`part:${key}`, { label, blocks: [part] }]);
  const templates = new Map([...patterns, ...templateOptions, ...reusable]);
  const appearance = (type) => Object.fromEntries(Object.entries(sources.find((source) => source.type === type)?.props || {})
    .filter(([field]) => !contentFields.has(field) && field !== 'anchor'));
  const insert = (key) => {
    const template = templates.get(key);
    const next = template
      ? template.blocks.map((source) => {
        const block = copyLayoutBlock(source);
        return { ...block, props: key.startsWith('pattern:') ? { ...appearance(source.type), ...block.props } : block.props, enabled: true };
      })
      : [createDesignBlock(key, appearance(key))];
    onChange([...blocks, ...next]);
    onNavigate([next[0].id]);
  };

  return <LayoutBlockList blocks={blocks} getLabel={(child) => getLayoutBlockLabel(child, document)}
    onNavigate={(id) => onNavigate([id])} onMove={move} insertRequest={insertRequest}
    addOptions={blocks.length < limit && templates.size + eligible.length > 0 ? [
      templates.size > 0 && <ListSubheader key="templates">From this template</ListSubheader>,
      ...[...templates].map(([key, option]) => <MenuItem key={key} value={key}>{option.label}</MenuItem>),
      eligible.length > 0 && <ListSubheader key="new">New blocks</ListSubheader>,
      ...eligible.map(([type, definition]) => <MenuItem key={type} value={type}>{definition.label}</MenuItem>),
    ] : undefined} addLabel={depth ? 'Add child block' : 'Add section'} onAdd={insert} />;
}

export function LayoutBlockList({ blocks, getLabel, onNavigate, onMove, addOptions, addLabel = 'Add section', onAdd, insertRequest }) {
  const [query, setQuery] = useState('');
  const [reordering, setReordering] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(Boolean(insertRequest));
  useEffect(() => { if (insertRequest) setPickerOpen(true); }, [insertRequest]);
  const search = !reordering && blocks.length > 7 ? query.trim().toLowerCase() : '';
  const visibleBlocks = blocks.filter((child) => !search || getLabel(child).toLowerCase().includes(search));
  return (
    <Stack spacing={1}>
      <Stack direction="row" gap={0.75} alignItems="center">
        {blocks.length > 7 && !reordering && <TextField size="small" label="Find a block" value={query}
          onChange={(event) => setQuery(event.target.value)} sx={{ flex: 1, minWidth: 0 }} />}
        {onMove && blocks.length > 1 && <Button size="small" color="inherit" startIcon={<SwapVertIcon />} aria-pressed={reordering}
          onClick={() => setReordering(!reordering)} sx={{ ml: 'auto', flexShrink: 0 }}>{reordering ? 'Done reordering' : 'Reorder'}</Button>}
      </Stack>
      {visibleBlocks.length ? <List disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden' }}>
        {visibleBlocks.map((child, childIndex) => {
          const label = getLabel(child);
          const description = <ListItemText primary={label} primaryTypographyProps={{ variant: 'body2', fontWeight: 600 }}
            secondary={child.children?.length ? `${child.children.length} blocks` : undefined} />;
          return (
            <ListItem disablePadding key={child.id} divider={childIndex < visibleBlocks.length - 1}>
              {reordering ? (
                <Stack direction="row" alignItems="center" gap={0.5} sx={{ minHeight: 46, px: 1.5, width: '100%' }}>
                  {description}
                  <IconButton size="small" disabled={childIndex === 0} aria-label={`Move ${label} up`}
                    onClick={() => onMove(childIndex, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
                  <IconButton size="small" disabled={childIndex === visibleBlocks.length - 1} aria-label={`Move ${label} down`}
                    onClick={() => onMove(childIndex, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
                </Stack>
              ) : (
                <ListItemButton onClick={() => onNavigate(child.id)} sx={{ minHeight: 46, gap: 0.75, py: 0.75 }}>
                  {description}
                  {child.enabled === false && <Chip label="Hidden" size="small" />}
                  <ChevronRightIcon fontSize="small" color="action" />
                </ListItemButton>
              )}
            </ListItem>
          );
        })}
      </List> : <Typography variant="body2" color="text.secondary">
        {blocks.length ? 'No matching blocks.' : 'Add a block to get started.'}
      </Typography>}
      {!reordering && addOptions && (
        <TextField select size="small" label={addLabel} value=""
          SelectProps={{ open: pickerOpen, onOpen: () => setPickerOpen(true), onClose: () => setPickerOpen(false) }}
          onChange={(event) => { if (event.target.value) onAdd(event.target.value); }}>
          {addOptions}
        </TextField>
      )}
    </Stack>
  );
}

export function LayoutPanelHeading({ area, title, isDefault, view, onSelectView, settingsLabel = 'Layout settings', children }) {
  return <Stack spacing={1} sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider' }}>
    {children}
    {area && area !== title && <Typography variant="caption" color="text.secondary">{area}</Typography>}
    <Stack direction="row" alignItems="center" justifyContent="space-between" gap={0.75}>
      <Typography component="h2" variant="subtitle2" noWrap title={title}>{title}</Typography>
      {isDefault && <Chip label="Default" size="small" variant="outlined" />}
    </Stack>
    {onSelectView && <Tabs value={view} onChange={(_, next) => onSelectView(next)} variant="fullWidth" aria-label="Layout settings"
      sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.75, px: 0.75, textTransform: 'none' } }}>
      <Tab label="Blocks" value="blocks" />
      <Tab label={settingsLabel} value="settings" />
    </Tabs>}
  </Stack>;
}

export function BlockInspector({ block, region, document, fields = [], choices, onFieldChange, childrenEditor, insertRequest, onEditPart, onEditNative,
  onVisibility, nested, onMoveUp, onMoveDown, onDuplicate, onMakePattern, onRemove, content, blockLabel }) {
  const hasContent = content || fields.some((key) => contentFields.has(key)) || onEditNative || onEditPart;
  const hasOptions = !blockLabel || onVisibility || onMoveUp || onMoveDown || onDuplicate || onRemove;
  const startWithBlocks = insertRequest || (block.children?.length > 0 && !['feature-story', 'menu-link', 'hero', 'category-links'].includes(block.type));
  const initialTab = childrenEditor && startWithBlocks ? 'blocks' : hasContent ? 'content'
    : fields.length ? 'appearance' : childrenEditor ? 'blocks' : 'options';
  const [tab, setTab] = useState(initialTab);
  const hasChildrenEditor = Boolean(childrenEditor);
  useEffect(() => { if (insertRequest && hasChildrenEditor) setTab('blocks'); }, [insertRequest, hasChildrenEditor]);
  const definitionLabel = blockLabel || registry.blocks[block.type].label;
  const title = blockLabel || getLayoutBlockLabel(block, document);
  const childrenLabel = { slideshow: 'Slides & stats', 'native-header': 'Menu links', 'social-bar': 'Social links',
    gallery: 'Photos', 'feature-story': 'Images', 'category-links': 'Artwork' }[block.type] || 'Child blocks';
  const appearanceFields = fields.filter((key) => !contentFields.has(key));
  const editableFields = fields.filter((key) => contentFields.has(key) === (tab === 'content'));
  const renderField = (key) => <LayoutField key={key}
    definition={{ ...registry.fields[key],
      ...(key === 'image' && { label: 'Image' }),
      ...(block.type === 'category-image' && key === 'label' && { label: 'Category slug (or default)' }),
      ...(key === 'columns' && block.type === 'group' && region === 'footer' && { label: 'Maximum columns' }),
      required: key === 'part',
    }}
    value={block.props?.[key]} choices={key === 'part' ? choices : undefined}
    onChange={(value, session, media) => onFieldChange(key, value, session, media)} />;

  return (
    <Stack spacing={1.5}>
      <Box>
        {definitionLabel !== title && (
          <Typography variant="caption" color="text.secondary">{definitionLabel}</Typography>
        )}
        <Typography component="h3" variant="subtitle1" fontWeight={750} data-block-focus="" tabIndex={-1} sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
      </Box>
      <Tabs variant="fullWidth" value={tab} onChange={(_, next) => setTab(next)} aria-label="Block settings"
        sx={{ minHeight: 42, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minWidth: 0, minHeight: 42, px: 0.25, py: 0.75, fontSize: '0.78rem', textTransform: 'none' } }}>
        {childrenEditor && <Tab label={childrenLabel} value="blocks" />}
        {hasContent && <Tab label="Content" value="content" />}
        {appearanceFields.length > 0 && <Tab label="Style" value="appearance" />}
        {hasOptions && <Tab label="Options" value="options" />}
      </Tabs>
      {tab === 'blocks' && childrenEditor}
      {['content', 'appearance'].includes(tab) && (
        <Stack spacing={1.5}>
          {editableFields.filter((key) => !catalogueMenuFields.includes(key)).map(renderField)}
          {editableFields.includes('menuColumns') && <>
            <Divider />
            <Typography variant="subtitle2">Desktop dropdown</Typography>
            {catalogueMenuFields.map(renderField)}
            <Typography variant="body2" color="text.secondary">
              Categories are balanced across rows. Longer lists include a “View all” link. The mobile menu keeps its own layout.
            </Typography>
          </>}
          {tab === 'content' && content}
          {tab === 'content' && block.type === 'footer-pages' && <Typography variant="body2" color="text.secondary">
            In Content → Pages, set the page position to Footer and use the same footer group.
          </Typography>}
          {tab === 'content' && onEditPart && <Button variant="outlined" onClick={onEditPart}>Edit reusable part</Button>}
          {tab === 'content' && onEditNative && <Button variant="outlined" onClick={onEditNative}>Open display settings</Button>}
        </Stack>
      )}
      {tab === 'options' && (
        <Stack spacing={1.25}>
          {onVisibility && <FormControlLabel control={<Switch size="small" checked={block.enabled !== false}
            onChange={(event) => onVisibility({ enabled: event.target.checked })} />} label="Show this block" />}
          {onVisibility && !nested && <LayoutField definition={{ label: 'Visible on', values: ['all', 'mobile', 'desktop'], required: true }}
            value={block.visibility || 'all'} onChange={(visibility) => onVisibility({ visibility })} />}
          <Stack direction="row" alignItems="center" spacing={0.5}>
            <Typography variant="body2" sx={{ mr: 'auto' }}>Block order</Typography>
            <IconButton size="small" aria-label={`Move ${title} up`} disabled={!onMoveUp} onClick={onMoveUp}><ArrowUpwardIcon fontSize="small" /></IconButton>
            <IconButton size="small" aria-label={`Move ${title} down`} disabled={!onMoveDown} onClick={onMoveDown}><ArrowDownwardIcon fontSize="small" /></IconButton>
          </Stack>
          <Stack direction="row" gap={0.5} flexWrap="wrap">
            {onDuplicate && <Button size="small" onClick={onDuplicate}>Duplicate</Button>}
            {onMakePattern && <Button size="small" onClick={onMakePattern}>Save as pattern</Button>}
            {onRemove && <Button size="small" color="error" onClick={onRemove}>Remove block</Button>}
          </Stack>
        </Stack>
      )}
    </Stack>
  );
}

const flattenCategories = (rows) => rows.flatMap((row) => [row, ...flattenCategories(row.children || [])]);

function TemplateAssignments({ template, route, document, onChange }) {
  const [records, setRecords] = useState([]);
  const [names, setNames] = useState({});
  const [query, setQuery] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      const request = route === 'product'
        ? getProducts({ status: 'published', limit: 30, ...(query && { search: query }) })
        : getCategoryTree();
      request.then(({ data }) => {
        if (!current) return;
        const results = route === 'product' ? data || [] : flattenCategories(data?.categories || data || []);
        setRecords(results);
        setNames((previous) => ({ ...previous, ...Object.fromEntries(results.map(({ id, name }) => [id, name])) }));
        setFailed(false);
      }).catch(() => { if (current) { setRecords([]); setFailed(true); } });
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [route, query]);
  const current = (document.assignments || []).filter((entry) => entry.route === route && entry.template === template);
  return (
    <Stack spacing={1}>
      <Autocomplete
        options={records.filter((record) => !current.some(({ recordId }) => recordId === record.id))}
        value={null} getOptionLabel={(record) => record?.name || record?.slug || ''}
        onInputChange={(_, value) => setQuery(value)}
        onChange={(_, record) => {
          if (!record?.id) return;
          onChange([
            ...(document.assignments || []).filter((entry) => entry.route !== route || entry.recordId !== record.id),
            { route, recordId: record.id, template },
          ]);
        }}
        noOptionsText={failed ? 'Could not load records. Try another search.' : 'No matching records'}
        renderInput={(params) => <TextField {...params} label={route === 'category' ? 'Assign to a category' : 'Assign to a product'} size="small" />}
      />
      {current.map(({ recordId }) => (
        <Stack key={recordId} direction="row" justifyContent="space-between" alignItems="center" gap={1}>
          <Typography variant="body2" title={recordId} sx={{ overflowWrap: 'anywhere' }}>{names[recordId] || `Assigned ${route}`}</Typography>
          <Button size="small" onClick={() => onChange(document.assignments.filter((entry) => entry.route !== route || entry.recordId !== recordId))}>Remove assignment</Button>
        </Stack>
      ))}
    </Stack>
  );
}

const keyFor = (prefix) => `${prefix}-${globalThis.crypto.randomUUID()}`;
const referencesPart = (blocks, id) => blocks.some((block) =>
  (block.type === 'part' && block.props?.part === id) || referencesPart(block.children || [], id));
function reachesPart(id, target, parts, seen = []) {
  if (!target || !id || seen.includes(id)) return false;
  return id === target || referencesPartCycle(parts?.[id]?.blocks, target, parts, [...seen, id]);
}

function referencesPartCycle(blocks = [], target, parts, seen) {
  return blocks.some((block) => (block.type === 'part' && reachesPart(block.props?.part, target, parts, seen))
    || referencesPartCycle(block.children, target, parts, seen));
}

function hasCoreBlock(blocks = [], document, onlyRequired = false, seen = []) {
  return blocks.some((block) => {
    const spec = registry.blocks[block.type];
    const part = block.type === 'part' && block.props?.part;
    return (spec?.core && (!onlyRequired || !spec.optional))
      || hasCoreBlock(block.children, document, onlyRequired, seen)
      || (part && !seen.includes(part) && hasCoreBlock(document.parts?.[part]?.blocks, document, onlyRequired, [...seen, part]));
  });
}

export function findLayoutBlockPath(blocks = [], candidates = []) {
  const locate = (items, id) => {
    for (const item of items) {
      if (item.id === id) return [id];
      const nested = locate(item.children || [], id);
      if (nested) return [item.id, ...nested];
    }
    return null;
  };
  for (const id of candidates) {
    const result = locate(blocks, id);
    if (result) return result.join('/');
  }
  return '';
}

function createProductBlocks() {
  const row = createDesignBlock('group', { columns: '2', spacing: 'comfortable', width: 'wide' }, [
    createDesignBlock('product-media'),
    createDesignBlock('group', { spacing: 'none' }, [createDesignBlock('product-summary'), createDesignBlock('product-purchase')]),
  ]);
  return [row, createDesignBlock('group', { spacing: 'comfortable', width: 'wide' }, [
    createDesignBlock('product-details'), createDesignBlock('product-reviews'), createDesignBlock('product-related'),
  ])];
}

function splitProductBlocks(blocks) {
  return blocks.flatMap((block) => {
    if (block.type === 'page-content') return createProductBlocks();
    return [block.children ? { ...block, children: splitProductBlocks(block.children) } : block];
  });
}

function PageUrlField({ slug, pages, onRename }) {
  const [next, setNext] = useState(slug);
  const invalid = next !== slug && (!isDesignPageSlug(next) || Object.hasOwn(pages, next));
  return (
    <Stack direction="row" gap={1} alignItems="flex-start">
      <TextField size="small" label="Page URL slug" value={next} fullWidth error={invalid}
        helperText={invalid ? 'Use an available URL with lowercase letters, numbers and hyphens.' : `/${slug}`}
        inputProps={{ maxLength: 64 }} onChange={(event) => setNext(event.target.value.trim())} />
      <Button size="small" disabled={invalid || next === slug} onClick={() => onRename(next)}>Update URL</Button>
    </Stack>
  );
}

export function getLayoutEditorTarget(document, area, selectedId) {
  const pagesArea = area === 'custom-pages';
  const shellRegion = ['header', 'footer'].includes(area);
  const partsArea = shellRegion || area === 'parts';
  const region = shellRegion ? area : 'body';
  const collection = pagesArea ? 'pages' : partsArea ? 'parts' : 'templates';
  const entries = Object.entries(document?.[collection] || {}).filter(([, entry]) =>
    pagesArea || (partsArea ? entry.region === region : entry.route === area));
  const defaultId = partsArea ? document?.shell?.[area] : document?.routes?.[area];
  const activeId = entries.find(([id]) => id === selectedId)?.[0]
    || entries.find(([id]) => id === defaultId)?.[0] || entries[0]?.[0];
  return { entries, activeId, item: document?.[collection]?.[activeId], collection, region, pagesArea, partsArea, shellRegion, defaultId };
}

function renameDesignPage(document, currentSlug, nextSlug) {
  const { [currentSlug]: page, ...pages } = document.pages;
  const next = { ...document, pages: { ...pages, [nextSlug]: page } };
  const oldPath = `/${currentSlug}`;
  const updateLinks = (blocks) => blocks.map((block) => {
    const { url } = block.props || {};
    const suffix = url?.startsWith(oldPath) ? url.slice(oldPath.length) : undefined;
    const matches = suffix !== undefined && /^(\/?)(?:[?#]|$)/.test(suffix);
    return {
      ...block,
      ...(matches && { props: { ...block.props, url: `/${nextSlug}${suffix}` } }),
      ...(block.children && { children: updateLinks(block.children) }),
    };
  });
  for (const collection of ['pages', 'parts', 'templates', 'patterns']) {
    next[collection] = Object.fromEntries(Object.entries(next[collection] || {}).map(([id, entry]) =>
      [id, { ...entry, blocks: updateLinks(entry.blocks) }]));
  }
  return next;
}

export default function StorefrontLayoutEditor({ value, startingDesign, onChange, selection, onSelect, onEditNative, inheritedStyles, notify }) {
  const { area, id: selectedId, blockIds = [], view = 'blocks', insertRequest } = selection;
  const [confirm, setConfirm] = useState('');
  const scrollContent = useRef(null);
  const scrollPositions = useRef(new Map());
  const lastFocus = useRef('');
  const initialDesign = useRef(value);
  const document = value || createEmptyDesign();
  const { entries, activeId, item, collection, region, pagesArea, partsArea, shellRegion, defaultId } = getLayoutEditorTarget(document, area, selectedId);
  const route = registry.routes[area];
  const selectItem = (id, nextView = 'blocks') => onSelect({ area, id, view: nextView });
  const updateItem = (next, session) => onChange({ ...document, [collection]: { ...document[collection], [activeId]: next } }, session);
  const add = () => {
    if (pagesArea) {
      let id = 'new-page';
      for (let suffix = 2; Object.hasOwn(document.pages || {}, id); suffix += 1) id = `new-page-${suffix}`;
      onChange({ ...document, pages: { ...document.pages, [id]: { title: 'New page', blocks: [] } } });
      selectItem(id, 'settings');
      return;
    }
    const id = keyFor(partsArea ? 'part' : 'template');
    const label = `${route?.label || (region === 'body' ? 'Content part' : region)} ${entries.length + 1}`;
    const defaults = {
      header: [createDesignBlock('native-announcement'), createDesignBlock('native-header')],
      footer: [createDesignBlock('native-footer')],
      body: partsArea ? [] : area === 'product' ? createProductBlocks() : [createDesignBlock('page-content')],
    };
    const next = { ...document, [collection]: {
      ...document[collection],
      [id]: { ...item, label, ...(partsArea ? { region } : { route: area }),
        blocks: item ? item.blocks.map((block) => copyLayoutBlock(block, true)) : defaults[region] },
    } };
    if (!item && shellRegion) next.shell = { ...document.shell, [area]: id };
    else if (!item && !partsArea) next.routes = { ...document.routes, [area]: id };
    onChange(next);
    selectItem(id);
  };
  const makePattern = (label, patternRegion, blocks) => {
    onChange({ ...document, patterns: { ...document.patterns, [keyFor('pattern')]: { label, region: patternRegion, blocks } } });
    notify('Pattern saved in this design.', 'success');
  };
  const partInUse = partsArea && [document.parts, document.patterns, document.templates, document.pages].some((map) =>
    Object.values(map || {}).some((entry) => referencesPart(entry.blocks, activeId)));
  const removeItem = () => {
    const { [activeId]: removed, ...remaining } = document[collection];
    if (!removed) return;
    const next = { ...document, [collection]: remaining };
    if (shellRegion && document.shell?.[area] === activeId) {
      next.shell = { ...document.shell };
      delete next.shell[area];
    }
    if (!partsArea && !pagesArea) {
      next.routes = { ...document.routes };
      if (next.routes[area] === activeId) delete next.routes[area];
      next.assignments = (document.assignments || []).filter((entry) => entry.template !== activeId);
    }
    onChange(next);
    selectItem('');
  };
  const renamePage = (slug) => {
    onChange(renameDesignPage(document, activeId, slug));
    selectItem(slug, 'settings');
  };
  const productContent = area === 'product' && findBlock(item?.blocks, 'page-content', document);
  const usesProductBlocks = area === 'product' && !productContent;
  const productLayouts = area === 'product' ? [
    ...PRODUCT_LAYOUT_OPTIONS.map(({ value, label }) => ({ key: value, label })),
    ...(!usesProductBlocks || item?.layout === 'specs-first' ? [{ key: 'specs-first', label: 'Specifications first' }] : []),
  ] : undefined;
  const itemType = pagesArea ? 'page' : partsArea ? 'part' : 'template';
  const itemLimit = pagesArea ? 40 : partsArea ? 28 : 42;
  const isDefault = defaultId === activeId;
  const focusPath = findLayoutBlockPath(item?.blocks, blockIds);
  const path = focusPath ? focusPath.split('/') : [];
  const editingBanner = pagesArea && view === 'banner';
  const currentTitle = area === 'styles' ? 'Store styles' : pagesArea ? 'Custom pages'
    : area === 'parts' ? 'Reusable parts' : shellRegion ? humanize(area) : route?.label || 'Page layout';
  const title = item?.title || item?.label || currentTitle;
  const baseLabel = shellRegion ? 'Layout settings' : pagesArea ? 'Page settings' : partsArea ? 'Part settings' : 'Layout settings';
  const updatePath = (next) => onSelect({ ...selection, id: activeId, view: 'blocks', insertRequest: undefined, blockIds: [...next].reverse() });
  const previousPath = path.slice(0, -1);
  let parentLabel = 'All blocks';
  if (previousPath.length) {
    const parent = previousPath.reduce((node, id) => node?.children?.find((block) => block.id === id), { children: item?.blocks });
    if (parent) parentLabel = getLayoutBlockLabel(parent, document);
  }

  const focusTarget = editingBanner ? PAGE_BANNER_SELECTION : focusPath;
  const positionKey = JSON.stringify([area, activeId, view, focusPath]);
  useLayoutEffect(() => {
    const panel = scrollContent.current;
    panel.scrollTop = scrollPositions.current.get(positionKey) || 0;
    if (lastFocus.current !== focusTarget) {
      panel.querySelector('[data-block-focus]')?.focus({ preventScroll: true });
      lastFocus.current = focusTarget;
    }
  }, [positionKey, focusTarget]);

  return (
    <Box component="section" aria-label="Layout editor" sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1,
      '& .MuiButton-root': { textTransform: 'none' } }}>
      <LayoutPanelHeading area={item ? currentTitle : undefined} title={area === 'styles' || !item ? currentTitle : title}
        isDefault={Boolean(item && area !== 'styles' && isDefault)} view={view} settingsLabel={baseLabel}
        onSelectView={item && !path.length && !editingBanner ? (next) => selectItem(activeId, next) : undefined}>
        {(entries.length > 1 || pagesArea) && !!entries.length && (
          <TextField select label={pagesArea ? 'Page' : partsArea ? 'Part' : 'Version'} size="small" value={activeId || ''}
            onChange={(event) => selectItem(event.target.value, view)}>
            {entries.map(([id, entry]) => <MenuItem key={id} value={id}>{entry.title || entry.label || 'Untitled'}</MenuItem>)}
          </TextField>
        )}
      </LayoutPanelHeading>

      <Stack ref={scrollContent} onScroll={(event) => scrollPositions.current.set(positionKey, event.currentTarget.scrollTop)} spacing={1.5} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', p: 1.5, scrollbarGutter: 'stable' }}>
        {area === 'styles' ? (
          <>
            <Typography variant="body2" color="text.secondary">These colors and fonts apply across your storefront.</Typography>
            {Object.entries(registry.styleFields).map(([key, definition]) => (
              <LayoutField key={key} definition={{ ...definition, inherited: inheritedStyles?.[key], placeholder: inheritedStyles?.[key] }}
                value={document.styles?.[key]} onChange={(style, session) => {
                  const styles = { ...document.styles };
                  if (style) styles[key] = style;
                  else delete styles[key];
                  onChange({ ...document, styles }, session);
                }} />
            ))}
            <Divider />
            <Button color="inherit" onClick={() => onEditNative()}>More style settings</Button>
            {value && <Button color="error" size="small" onClick={() => setConfirm('reset')}>Reset all layouts</Button>}
          </>
        ) : !item ? (
          <>
            <Typography variant="body2" color="text.secondary">{pagesArea ? 'Build a new page from blocks.' : partsArea && !shellRegion
              ? 'Create a part you can place in multiple layouts.' : 'This area uses the built-in layout. Add a layout to arrange its blocks.'}</Typography>
            <Button variant="outlined" onClick={add}>Add {itemType}</Button>
            {onEditNative && area !== 'parts' && !pagesArea && <Button color="inherit" onClick={() => onEditNative()}>Edit built-in settings</Button>}
          </>
        ) : editingBanner ? (
          <>
            <Button size="small" color="inherit" startIcon={<ArrowBackIcon />} onClick={() => selectItem(activeId)}
              sx={{ alignSelf: 'flex-start' }}>All blocks</Button>
            <Typography component="h3" variant="subtitle1" fontWeight={750} data-block-focus="" tabIndex={-1}>Page banner</Typography>
            <LayoutField definition={{ label: 'Banner heading', max: 180, placeholder: item.title }} value={item.coverTitle}
              onChange={(coverTitle, session) => {
                const next = { ...item };
                if (coverTitle) next.coverTitle = coverTitle;
                else delete next.coverTitle;
                updateItem(next, session);
              }} />
            <LayoutField definition={{ ...registry.fields.image, label: 'Background image' }} value={item.coverImage}
              onChange={(coverImage, session) => updateItem({ ...item, coverImage }, session)} />
            <LayoutField definition={{ ...registry.fields.coverStyle, label: 'Banner style', required: true }}
              value={item.coverStyle || 'standard'} onChange={(coverStyle) => updateItem({ ...item, coverStyle })} />
          </>
        ) : view === 'blocks' ? (
          <>
            {path.length > 0 && (
              <Stack direction="row" gap={0.5} flexWrap="wrap">
                <Button size="small" color="inherit" startIcon={<ArrowBackIcon />} onClick={() => updatePath(previousPath)}
                  sx={{ textAlign: 'left', overflowWrap: 'anywhere' }}>{parentLabel}</Button>
                {previousPath.length > 0 && <Button size="small" onClick={() => updatePath([])}>All blocks</Button>}
              </Stack>
            )}
            {!path.length && (
              <Typography variant="body2" color="text.secondary" data-block-focus="" tabIndex={-1}>Choose a block here or select it in the preview.</Typography>
            )}
            {pagesArea && !path.length && (
              <List disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 1.5, overflow: 'hidden' }}>
                <ListItem disablePadding>
                  <ListItemButton onClick={() => selectItem(activeId, 'banner')} sx={{ minHeight: 46, gap: 0.75, py: 0.75 }}>
                    <ListItemText primary="Page banner" primaryTypographyProps={{ variant: 'body2', fontWeight: 600 }} />
                    <ChevronRightIcon fontSize="small" color="action" />
                  </ListItemButton>
                </ListItem>
              </List>
            )}
            <BlockLevel key={activeId} blocks={item.blocks} document={document} area={region}
              scope={pagesArea ? 'custom' : route && area} templateBlocks={item.blocks} path={path}
              startingBlocks={(startingDesign?.[collection]?.[activeId] || initialDesign.current?.[collection]?.[activeId])?.blocks}
              insertRequest={insertRequest}
              activePart={partsArea ? activeId : undefined} onMakePattern={makePattern}
              onEditPart={(id) => onSelect({ area: region === 'body' ? 'parts' : region, id })}
              onEditNative={pagesArea || area === 'parts' ? undefined : onEditNative} onNavigate={updatePath}
              onChange={(blocks, session) => updateItem({ ...item, blocks }, session)} />
          </>
        ) : (
          <>
            {pagesArea ? (
              <>
                <LayoutField definition={{ label: 'Page title', max: 180 }} value={item.title} onChange={(title, session) => updateItem({ ...item, title }, session)} />
                <PageUrlField key={activeId} slug={activeId} pages={document.pages} onRename={renamePage} />
                <LayoutField definition={{ label: 'Search description', type: 'textarea', max: 320 }} value={item.description}
                  onChange={(description, session) => updateItem({ ...item, description }, session)} />
                <Button variant="outlined" onClick={() => selectItem(activeId, 'banner')}>Edit page banner</Button>
              </>
            ) : <LayoutField definition={{ label: 'Name', max: 120 }} value={item.label} onChange={(label, session) => updateItem({ ...item, label }, session)} />}
            {(route || shellRegion) && !isDefault && (
              <Button size="small" variant="outlined" onClick={() => onChange(partsArea
                ? { ...document, shell: { ...document.shell, [area]: activeId } }
                : { ...document, routes: { ...document.routes, [area]: activeId } })}>Set as default</Button>
            )}
            {route?.layouts && <LayoutField definition={{
              label: area === 'product' ? 'Product detail layout' : 'Core page layout',
              values: route.layouts,
              defaultLabel: usesProductBlocks ? 'Use block arrangement' : undefined,
            }} choices={productLayouts} value={item.layout} onChange={(layout) => {
              const next = { ...item };
              if (layout) next.layout = layout;
              else delete next.layout;
              updateItem(next);
            }} />}
            {productContent && findBlock(item.blocks, 'page-content') && (
              <Button variant="outlined" onClick={() => setConfirm('split')}>Split into product blocks</Button>
            )}
            {area === 'product' && !productContent && <Typography variant="caption">The product gallery, summary and purchase blocks are required.</Typography>}
            {route?.assignable && (
              <>
                <Divider />
                <Typography variant="subtitle2">Layout assignments</Typography>
                <TemplateAssignments key={activeId} template={activeId} route={area} document={document}
                  onChange={(assignments) => onChange({ ...document, assignments })} />
              </>
            )}
            <Divider />
            <Stack direction="row" flexWrap="wrap" gap={0.5}>
              <Button variant="outlined" onClick={add} disabled={Object.keys(document[collection] || {}).length >= itemLimit}>Add {itemType}</Button>
              <Button color="error" disabled={partInUse} onClick={() => setConfirm('remove')}>Remove {itemType}</Button>
            </Stack>
            {partInUse && <Typography variant="caption" color="text.secondary">This part is in use. Remove its references before deleting it.</Typography>}
          </>
        )}
      </Stack>
      <Dialog open={Boolean(confirm)} onClose={() => setConfirm('')} maxWidth="xs" fullWidth aria-labelledby="layout-confirm-title">
        <DialogTitle id="layout-confirm-title">{confirm === 'reset' ? 'Reset all storefront layouts?' : confirm === 'split'
          ? 'Split the product page into blocks?' : `Remove this ${itemType}?`}</DialogTitle>
        <DialogContent><Typography variant="body2">{confirm === 'reset'
          ? 'This removes custom templates, parts and pages from the draft. Your storefront updates when you publish.'
          : confirm === 'split' ? 'This makes the gallery, purchase area, description and recommendations editable as separate blocks.'
            : 'This removes the selected item from the draft. The storefront updates when you publish.'}</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm('')}>Cancel</Button>
          <Button color={confirm === 'split' ? 'primary' : 'error'} variant="contained" onClick={() => {
            if (confirm === 'reset') { onChange(null); onSelect({ area: 'home' }); }
            else if (confirm === 'split') {
              updateItem({ ...item, blocks: splitProductBlocks(item.blocks) });
              selectItem(activeId);
            } else removeItem();
            setConfirm('');
          }}>{confirm === 'reset' ? 'Reset layouts' : confirm === 'split' ? 'Split into blocks' : 'Remove'}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
