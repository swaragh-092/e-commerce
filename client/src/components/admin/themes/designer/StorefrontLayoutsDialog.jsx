import { useEffect, useRef, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Autocomplete, Box, Button, Checkbox, Chip, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, ListSubheader,
  MenuItem, Paper, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LiveStorefrontPreview from '../../settings/LiveStorefrontPreview';
import MediaPicker from '../../../common/MediaPicker';
import { useDesignerPreviewPath } from '../../../../hooks/useDesignerPreviewPath';
import { getProducts } from '../../../../services/productService';
import { getCategoryTree } from '../../../../services/categoryService';
import { PRODUCT_LAYOUT_OPTIONS } from '../../../../utils/designRegistry';
import { createDesignBlock, createEmptyDesign, findBlock, getLayoutBlockLabel, isDesignPageSlug, registry } from '../../../../utils/storefrontDesign';

const humanize = (value) => value.replace(/-/g, ' ').replace(/^./, (letter) => letter.toUpperCase());
const contentFields = new Set(['title', 'text', 'label', 'url', 'image', 'alt', 'caption', 'part', 'menuSlug', 'address', 'email', 'phone', 'contactLinks', 'socialIcon', 'statValue', 'menuSource']);

function Field({ definition, value, onChange, choices, sx }) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const { label, type, values, max, required, defaultLabel = 'Default' } = definition;
  const options = choices || values?.map((key) => ({ key, label: humanize(key) }));
  if (options) {
    return (
      <TextField select size="small" label={label} value={value || ''} onChange={(event) => onChange(event.target.value)} sx={sx}
        InputLabelProps={defaultLabel !== 'Default' ? { shrink: true } : undefined}
        SelectProps={defaultLabel !== 'Default' ? { displayEmpty: true } : undefined}>
        {!required && <MenuItem value="">{defaultLabel}</MenuItem>}
        {value && !options.some(({ key }) => key === value) && <MenuItem value={value}>Current selection</MenuItem>}
        {options.map((option) => <MenuItem value={option.key} key={option.key}>{option.label}</MenuItem>)}
      </TextField>
    );
  }
  const input = (
    <TextField size="small" label={label} value={value || ''} onChange={(event) => onChange(event.target.value)}
      multiline={type === 'textarea'} minRows={type === 'textarea' ? 2 : undefined}
      helperText={label === 'Additional contact links' ? 'One link per line in label | URL format.' : undefined}
      inputProps={{ maxLength: max || (['url', 'media'].includes(type) ? 2048 : 100) }} sx={sx} />
  );
  return type === 'media' ? (
    <Stack gap={0.75}>
      {input}
      <Button size="small" onClick={() => setLibraryOpen(true)}>Choose media</Button>
      {libraryOpen && <MediaPicker open title="Choose storefront image" onClose={() => setLibraryOpen(false)}
        onSelect={(media) => {
          if (media?.url) onChange(media.url);
          setLibraryOpen(false);
        }} />}
    </Stack>
  ) : input;
}

function BlockList({ blocks, onChange, document, area, activePart, onMakePattern, scope, templateBlocks, allowCore = true, childTypes, limit = 24, depth = 0, focusPath }) {
  const [focusId, ...focusChildren] = (focusPath || '').split('/');
  const [expanded, setExpanded] = useState(focusId || null);
  const focusedRow = useRef(null);
  useEffect(() => {
    if (focusId) setExpanded(focusId);
  }, [focusPath, focusId]);
  useEffect(() => {
    if (focusPath && !focusPath.includes('/') && expanded === focusId) focusedRow.current?.scrollIntoView?.({ block: 'nearest' });
  }, [expanded, focusId, focusPath]);
  const composed = scope === 'product' && !findBlock(templateBlocks, 'page-content', document);
  const allowed = (type) => {
    const spec = registry.blocks[type];
    if (spec.nestedOnly && !childTypes?.includes(type)) return false;
    if (spec.core && !allowCore) return false;
    if (spec.route && (!composed || spec.route !== scope)) return false;
    if (type === 'page-content' && (composed || scope === 'custom')) return false;
    return true;
  };
  const eligible = Object.entries(registry.blocks)
    .filter(([type, spec]) => allowed(type) && spec.regions.includes(area) && (!childTypes || childTypes.includes(type)) && (depth < 5 || !spec.children)
      && (!spec.core || !findBlock(templateBlocks || blocks, type, document, [], true)));
  const compatible = (blocks) => blocks.every((block) => allowed(block.type)) && !hasCoreBlock(blocks, document);
  const parts = Object.entries(document.parts || {}).filter(([id, part]) => part.region === area
    && !reachesPart(id, activePart, document.parts) && compatible(part.blocks))
    .map(([key, part]) => ({ key, label: part.label }));
  const replace = (id, next) => onChange(blocks.map((block) => block.id === id ? next : block));
  const move = (index, step) => {
    const changed = [...blocks];
    [changed[index], changed[index + step]] = [changed[index + step], changed[index]];
    onChange(changed);
  };
  const append = (type) => {
    if (!type || (type === 'part' && !parts.length)) return;
    const next = createDesignBlock(type, type === 'part' && parts.length ? { part: parts[0].key } : {});
    onChange([...blocks, next]);
    setExpanded(next.id);
  };
  const insertPattern = (id) => {
    if (!id) return;
    const pattern = document.patterns[id];
    const copies = pattern.blocks.map((block) => ({ ...block, id: createDesignBlock(block.type).id }));
    if (blocks.length + copies.length <= limit) onChange([...blocks, ...copies]);
  };
  const patterns = Object.entries(document.patterns || {}).filter(([, pattern]) => pattern.region === area && compatible(pattern.blocks)
    && !referencesPartCycle(pattern.blocks, activePart, document.parts)
    && (!childTypes || pattern.blocks.every((block) => childTypes.includes(block.type))));

  return (
    <Stack spacing={1}>
      {blocks.map((block, index) => {
        const spec = registry.blocks[block.type];
        if (!spec) return null;
        const props = block.props || {};
        const label = getLayoutBlockLabel(block, document);
        const edit = (value) => replace(block.id, { ...block, ...value });
        const required = (spec.core && !spec.optional) || hasCoreBlock(block.children, document, true)
          || (block.type === 'part' && hasCoreBlock(document.parts?.[props.part]?.blocks, document, true));
        const removable = !required || block.type === 'native-announcement' || block.type === 'native-footer';
        const fields = spec.fields
          .filter((key) => block.type !== 'page-content' || (scope === 'collection' && ['title', 'image'].includes(key))
            || (['blog', 'gallery'].includes(scope) && ['title', 'image', 'coverStyle'].includes(key))
            || (scope === 'search' && key !== 'image'))
          .filter((key) => key !== 'bannerStyle' || props.coverStyle === 'editorial')
          .filter((key) => key !== 'storyMotion' || props.storyStyle === 'orbit')
          .filter((key) => block.type !== 'group' || key !== 'color' || ['mission', 'framed-split'].includes(props.panelStyle))
          .filter((key) => block.type !== 'category-links' || key !== 'color' || props.categoryStyle === 'crop-groups');
        const renderField = (key) => <Field key={key} definition={{ ...registry.fields[key],
          ...(block.type === 'category-image' && key === 'label' && { label: 'Category slug (or default)' }), required: key === 'part',
        }} value={props[key]} choices={key === 'part' ? parts : undefined}
          onChange={(value) => {
            if (key === 'part' && !value) return;
            const next = { ...props };
            if (value) next[key] = value;
            else delete next[key];
            edit({ props: next });
          }} />;
        const appearance = fields.filter((key) => !contentFields.has(key));
        return (
          <Paper key={block.id} ref={focusId === block.id ? focusedRow : null} variant="outlined" sx={{ minWidth: 0, borderColor: expanded === block.id ? 'primary.main' : 'divider' }}>
            <Stack direction="row" gap={0.25} alignItems="center" sx={{ px: 0.5 }}>
              <Button size="small" aria-expanded={expanded === block.id} startIcon={<ExpandMoreIcon sx={{ transform: expanded === block.id ? 'none' : 'rotate(-90deg)' }} />}
                sx={{ flex: 1, minWidth: 0, minHeight: 40, justifyContent: 'flex-start', textAlign: 'left', textTransform: 'none', color: 'text.primary', overflowWrap: 'anywhere' }}
                onClick={() => setExpanded(expanded === block.id ? null : block.id)}>{label}</Button>
              {block.enabled === false && <Chip label="Hidden" size="small" sx={{ display: { xs: 'none', sm: 'inline-flex' } }} />}
              <IconButton size="small" aria-label={`Move ${label} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton>
              <IconButton size="small" aria-label={`Move ${label} down`} disabled={index === blocks.length - 1} onClick={() => move(index, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton>
            </Stack>
            {expanded === block.id && (
              <Stack spacing={1.25} sx={{ p: 1.25, borderTop: 1, borderColor: 'divider' }}>
                {fields.filter((key) => contentFields.has(key)).map(renderField)}
                {spec.children && <BlockList blocks={block.children || []} document={document} area={area} activePart={activePart}
                  childTypes={spec.childTypes} limit={spec.maxChildren}
                  scope={scope} templateBlocks={templateBlocks} allowCore={allowCore && block.type === 'group'}
                  focusPath={focusId === block.id ? focusChildren.join('/') : undefined}
                  depth={depth + 1} onMakePattern={onMakePattern} onChange={(children) => edit({ children })} />}
                {appearance.length > 0 && <Accordion disableGutters elevation={0} sx={{ bgcolor: 'action.hover', '&:before': { display: 'none' } }}>
                  <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography variant="body2">Appearance</Typography></AccordionSummary>
                  <AccordionDetails><Stack spacing={1.25}>{appearance.map(renderField)}</Stack></AccordionDetails>
                </Accordion>}
                {!required && (
                  <>
                    <FormControlLabel control={<Checkbox size="small" checked={block.enabled !== false} onChange={(event) => edit({ enabled: event.target.checked })} />} label="Show this block" />
                    {!childTypes && <Field definition={{ label: 'Visible on', values: ['all', 'mobile', 'desktop'] }} value={block.visibility || 'all'}
                      onChange={(visibility) => edit({ visibility: visibility || 'all' })} />}
                  </>
                )}
                <Stack direction="row" gap={1} flexWrap="wrap">
                  {!hasCoreBlock([block], document) && <Button size="small" disabled={blocks.length >= limit} onClick={() => onChange([
                    ...blocks.slice(0, index + 1), { ...block, id: createDesignBlock(block.type).id }, ...blocks.slice(index + 1),
                  ])}>Duplicate</Button>}
                  {!spec.nestedOnly && !hasCoreBlock([block], document) && <Button size="small" onClick={() => onMakePattern(label, area, [block])}>Save as pattern</Button>}
                  {removable && (
                    <Button size="small" color="error" onClick={() => onChange(blocks.filter((item) => item.id !== block.id))}>Remove</Button>
                  )}
                </Stack>
              </Stack>
            )}
          </Paper>
        );
      })}
      {blocks.length < limit && eligible.some(([type]) => type !== 'part' || parts.length) && (
        <TextField select size="small" label={depth ? 'Add child block' : 'Add block'} value="" onChange={(event) => append(event.target.value)}>
          <MenuItem value="">Choose a block</MenuItem>
          {eligible.filter(([type]) => type !== 'part' || parts.length).map(([type, spec]) => <MenuItem key={type} value={type}>{spec.label}</MenuItem>)}
        </TextField>
      )}
      {!!patterns.length && (
        <TextField select label="Insert pattern" size="small" value="" onChange={(event) => insertPattern(event.target.value)}>
          <MenuItem value="">Choose a pattern</MenuItem>
          {patterns.map(([id, pattern]) => <MenuItem key={id} value={id}>{pattern.label}</MenuItem>)}
        </TextField>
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

export default function StorefrontLayoutsDialog({ open, onClose, value, onChange, settings, initialArea = 'home', initialId = '', initialBlockIds }) {
  const [area, setArea] = useState(initialArea);
  const [selectedId, setSelectedId] = useState(initialId);
  const [focusIds, setFocusIds] = useState(initialBlockIds || []);
  const [device, setDevice] = useState('desktop');
  const [mobileView, setMobileView] = useState('edit');
  const [browsePreview, setBrowsePreview] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [retryPreview, setRetryPreview] = useState(0);
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down('md'));
  const document = value || createEmptyDesign();
  const pagesArea = area === 'custom-pages';
  const shellRegion = ['header', 'footer'].includes(area);
  const partsArea = shellRegion || area === 'parts';
  const route = registry.routes[area];
  const previewPage = route ? area : 'home';
  const preview = useDesignerPreviewPath(open && !pagesArea ? previewPage : null, route?.path || '/', retryPreview);
  const region = shellRegion ? area : 'body';
  const collection = pagesArea ? 'pages' : partsArea ? 'parts' : 'templates';
  const entries = Object.entries(document[collection] || {}).filter(([, entry]) => pagesArea || (partsArea ? entry.region === region : entry.route === area));
  const activeId = (entries.some(([id]) => selectedId === id) && selectedId)
    || (partsArea ? document.shell?.[area] : document.routes?.[area]) || entries[0]?.[0];
  const item = document[collection]?.[activeId];
  const selectArea = (nextArea) => {
    setArea(nextArea);
    setSelectedId('');
    setFocusIds([]);
    setMobileView('edit');
  };
  const updateItem = (next) => onChange({ ...document, [collection]: { ...document[collection], [activeId]: next } });
  const add = () => {
    if (pagesArea) {
      let id = 'new-page';
      for (let suffix = 2; Object.hasOwn(document.pages || {}, id); suffix += 1) id = `new-page-${suffix}`;
      onChange({ ...document, pages: { ...document.pages, [id]: { title: 'New page', blocks: [] } } });
      setSelectedId(id);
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
      [id]: { label, ...(partsArea ? { region } : { route: area }), blocks: defaults[region] },
    } };
    if (!item && shellRegion) next.shell = { ...document.shell, [area]: id };
    else if (!item && !partsArea) next.routes = { ...document.routes, [area]: id };
    onChange(next);
    setSelectedId(id);
  };
  const makePattern = (label, patternRegion, blocks) => onChange({
    ...document, patterns: { ...document.patterns, [keyFor('pattern')]: { label, region: patternRegion, blocks } },
  });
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
    setSelectedId('');
  };
  const renamePage = (slug) => {
    const { [activeId]: page, ...pages } = document.pages;
    onChange({ ...document, pages: { ...pages, [slug]: page } });
    setSelectedId(slug);
  };
  const productContent = area === 'product' && findBlock(item?.blocks, 'page-content', document);
  const usesProductBlocks = area === 'product' && !productContent;
  const productLayouts = area === 'product' ? [
    ...PRODUCT_LAYOUT_OPTIONS.map(({ value, label }) => ({ key: value, label })),
    ...(!usesProductBlocks || item?.layout === 'specs-first' ? [{ key: 'specs-first', label: 'Specifications first' }] : []),
  ] : undefined;
  const itemType = pagesArea ? 'page' : partsArea ? 'part' : 'template';
  const itemLimit = pagesArea ? 40 : partsArea ? 28 : 42;
  const isDefault = (partsArea ? document.shell?.[area] : document.routes?.[area]) === activeId;
  const focusPath = findLayoutBlockPath(item?.blocks, focusIds);
  const previewDocument = item && route ? {
    ...document, routes: { ...document.routes, [area]: activeId },
    assignments: (document.assignments || []).filter((entry) => entry.route !== area),
  } : item && shellRegion ? { ...document, shell: { ...document.shell, [area]: activeId } } : document;
  const previewSettings = { ...settings, [registry.group]: { [registry.key]: previewDocument } };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xl" fullScreen={isMobile} aria-labelledby="storefront-layouts-title"
      PaperProps={{ sx: { height: { md: '90dvh' } } }}>
      <DialogTitle id="storefront-layouts-title" sx={{ pb: 1 }}>Storefront layouts</DialogTitle>
      {isMobile && <ToggleButtonGroup size="small" exclusive fullWidth value={mobileView} aria-label="Layout workspace"
        onChange={(_, next) => next && setMobileView(next)} sx={{ px: 2, pb: 1 }}>
        <ToggleButton value="edit">Edit layout</ToggleButton><ToggleButton value="preview">Preview layout</ToggleButton>
      </ToggleButtonGroup>}
      <DialogContent dividers sx={{ p: 0, overflow: { xs: 'auto', md: 'hidden' } }}>
        <Box sx={{ display: { xs: 'block', md: 'grid' }, height: { md: '100%' }, gridTemplateColumns: 'minmax(300px, 360px) minmax(0, 1fr)' }}>
          <Stack spacing={1.5} sx={{ p: 2, display: { xs: mobileView === 'edit' ? 'flex' : 'none', md: 'flex' }, minWidth: 0,
            overflowY: { md: 'auto' }, borderRight: { md: 1 }, borderColor: 'divider' }}>
            <TextField select label="Design area" size="small" value={area} onChange={(event) => selectArea(event.target.value)}>
              <ListSubheader>Across the store</ListSubheader>
              <MenuItem value="header">Header</MenuItem>
              <MenuItem value="footer">Footer</MenuItem>
              <MenuItem value="styles">Layout styles</MenuItem>
              <MenuItem value="parts">Reusable content parts</MenuItem>
              <ListSubheader>Pages</ListSubheader>
              <MenuItem value="custom-pages">Custom pages</MenuItem>
              {Object.entries(registry.routes).map(([key, spec]) => <MenuItem key={key} value={key}>{key === 'product' ? 'Product detail' : spec.label}</MenuItem>)}
            </TextField>
            {area === 'styles' ? Object.entries(registry.styleFields).map(([key, definition]) => (
              <Field key={key} definition={definition} value={document.styles?.[key]}
                onChange={(style) => onChange({ ...document, styles: { ...document.styles, [key]: style } })} />
            )) : (
              <>
                {!!entries.length && (
                  <TextField select label={pagesArea ? 'Page' : partsArea ? 'Part' : 'Template'} size="small" value={activeId || ''}
                    onChange={(event) => { setSelectedId(event.target.value); setFocusIds([]); }}>
                    {entries.map(([id, entry]) => <MenuItem key={id} value={id}>{entry.title || entry.label || 'Untitled'}</MenuItem>)}
                  </TextField>
                )}
                <Button variant={item ? 'text' : 'outlined'} onClick={add} disabled={Object.keys(document[collection] || {}).length >= itemLimit} sx={{ alignSelf: 'flex-start' }}>Add {itemType}</Button>
                {item ? (
                  <>
                    {pagesArea ? <>
                      <Field definition={{ label: 'Page title', max: 180 }} value={item.title} onChange={(title) => updateItem({ ...item, title })} />
                      <PageUrlField key={activeId} slug={activeId} pages={document.pages} onRename={renamePage} />
                      <Field definition={{ label: 'Search description', type: 'textarea', max: 320 }} value={item.description}
                        onChange={(description) => updateItem({ ...item, description })} />
                      <Field definition={{ ...registry.fields.image, label: 'Cover image' }} value={item.coverImage}
                        onChange={(coverImage) => updateItem({ ...item, coverImage })} />
                      <Field definition={registry.fields.coverStyle} value={item.coverStyle} onChange={(coverStyle) => {
                        const next = { ...item };
                        if (coverStyle) next.coverStyle = coverStyle;
                        else delete next.coverStyle;
                        updateItem(next);
                      }} />
                      <Field definition={{ label: 'Cover heading', max: 180 }} value={item.coverTitle} onChange={(coverTitle) => {
                        const next = { ...item };
                        if (coverTitle) next.coverTitle = coverTitle;
                        else delete next.coverTitle;
                        updateItem(next);
                      }} />
                    </> : <Field definition={{ label: 'Name', max: 120 }} value={item.label} onChange={(label) => updateItem({ ...item, label })} />}
                    {(route || shellRegion) && (isDefault ? <Chip label="Default layout" size="small" sx={{ alignSelf: 'flex-start' }} /> : (
                      <Button size="small" sx={{ alignSelf: 'flex-start' }}
                        onClick={() => onChange(partsArea
                          ? { ...document, shell: { ...document.shell, [area]: activeId } }
                          : { ...document, routes: { ...document.routes, [area]: activeId } })}>Set as default</Button>
                    ))}
                    {route?.layouts && <Field definition={{
                      label: area === 'product' ? 'Product detail layout' : 'Core page layout',
                      values: route.layouts,
                      defaultLabel: usesProductBlocks ? 'Use block arrangement' : undefined,
                    }} choices={productLayouts} value={item.layout}
                      onChange={(layout) => {
                        const next = { ...item };
                        if (layout) next.layout = layout;
                        else delete next.layout;
                        updateItem(next);
                      }} />}
                    {productContent && findBlock(item.blocks, 'page-content') && (
                      <Button variant="outlined" onClick={() => updateItem({ ...item, blocks: splitProductBlocks(item.blocks) })}>Split into product blocks</Button>
                    )}
                    {area === 'product' && !productContent && <Typography variant="caption">Keep one gallery, product summary and purchase block for mobile and desktop.</Typography>}
                    <Typography variant="subtitle2" component="h2">Blocks</Typography>
                    <BlockList key={activeId} blocks={item.blocks} document={document} area={region}
                      scope={pagesArea ? 'custom' : route && area} templateBlocks={item.blocks}
                      focusPath={focusPath}
                      activePart={partsArea ? activeId : undefined} onMakePattern={makePattern}
                      onChange={(blocks) => updateItem({ ...item, blocks })} />
                    {route?.assignable && <Accordion disableGutters variant="outlined" sx={{ '&:before': { display: 'none' } }}>
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}><Typography variant="body2">Use for specific {area === 'category' ? 'categories' : 'products'}</Typography></AccordionSummary>
                      <AccordionDetails><TemplateAssignments key={activeId} template={activeId} route={area} document={document}
                        onChange={(assignments) => onChange({ ...document, assignments })} /></AccordionDetails>
                    </Accordion>}
                    <Button size="small" color="error" disabled={partInUse} onClick={() => setConfirm('remove')} sx={{ alignSelf: 'flex-start' }}>
                      Remove {itemType}
                    </Button>
                    {partInUse && <Typography variant="caption">Remove its references before deleting this part.</Typography>}
                  </>
                ) : <Alert severity="info">{pagesArea ? 'Add a page to set its URL and build it from blocks.' : 'This area uses its existing storefront layout.'}</Alert>}
              </>
            )}
          </Stack>
          <Stack spacing={1.25} minWidth={0} sx={{ p: { xs: 1, md: 2 }, bgcolor: 'background.default', overflowY: { md: 'auto' },
            display: { xs: mobileView === 'preview' ? 'flex' : 'none', md: 'flex' } }}>
            <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
              <TextField select label="Preview device" size="small" value={device} onChange={(event) => setDevice(event.target.value)} sx={{ minWidth: 148 }}>
                <MenuItem value="desktop">Desktop</MenuItem><MenuItem value="tablet">Tablet</MenuItem><MenuItem value="mobile">Mobile</MenuItem>
              </TextField>
              <Button size="small" variant="outlined" aria-pressed={browsePreview} onClick={() => setBrowsePreview((current) => !current)}>
                {browsePreview ? 'Select blocks' : 'Browse preview'}
              </Button>
            </Stack>
            {!browsePreview && item && <Typography variant="caption" color="text.secondary">Select a block in the preview to open its settings.</Typography>}
            {preview.error ? <Alert severity="info" action={<Button color="inherit" onClick={() => setRetryPreview((value) => value + 1)}>Retry</Button>}>{preview.error}</Alert>
              : preview.loading ? <CircularProgress size={24} aria-label="Loading layout preview" /> : (
              <LiveStorefrontPreview settings={previewSettings} path={pagesArea && activeId ? `/${activeId}` : preview.path || '/'} device={device}
                onSelectTemplateBlock={!browsePreview ? (selectedRegion, ids) => {
                  if (selectedRegion && selectedRegion !== 'body' && selectedRegion !== area) selectArea(selectedRegion);
                  setFocusIds(ids);
                  setMobileView('edit');
                } : undefined}
                showToolbar={false} showStatusText={false} frameHeight="64vh" />
            )}
          </Stack>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 2, flexWrap: 'wrap', gap: 0.5 }}>
        {value && <Button color="inherit" size="small" onClick={() => setConfirm('reset')} sx={{ mr: 'auto' }}>Reset to default layouts</Button>}
        <Typography variant="caption" color="text.secondary" sx={{ display: { xs: 'none', sm: 'block' } }}>Save and publish from Store Designer.</Typography>
        <Button variant="contained" onClick={onClose}>Done</Button>
      </DialogActions>
      <Dialog open={Boolean(confirm)} onClose={() => setConfirm('')} maxWidth="xs" fullWidth aria-labelledby="layout-confirm-title">
        <DialogTitle id="layout-confirm-title">{confirm === 'reset' ? 'Reset all storefront layouts?' : `Remove this ${itemType}?`}</DialogTitle>
        <DialogContent><Typography variant="body2">{confirm === 'reset'
          ? 'This removes the custom templates, reusable parts and pages from the design draft. The change takes effect after publishing.'
          : 'This removes the selected item from the draft. If it is the default layout, the storefront will use its built-in layout after publishing.'}</Typography></DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm('')}>Cancel</Button>
          <Button color="error" variant="contained" onClick={() => {
            if (confirm === 'reset') { onChange(null); selectArea('home'); }
            else removeItem();
            setConfirm('');
          }}>{confirm === 'reset' ? 'Reset layouts' : 'Remove'}</Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}
