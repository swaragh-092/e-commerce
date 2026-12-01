import { useEffect, useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, FormControlLabel, IconButton, MenuItem, Paper, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { fieldDefaults, themePreviewSettings } from '../../../storefront/themes/registry';
import { resolveThemeFields } from '../../../storefront/themes/ReactThemeView';
import { getApiErrorMessage } from '../../../utils/apiErrors';
import { discardDesignDraft, getDesignVersions, publishDesignDraft, restoreDesignVersion, saveDesignDraft } from '../../../services/settingsService';
import { getProducts } from '../../../services/productService';
import MediaPicker from '../../common/MediaPicker';
import LiveStorefrontPreview from '../settings/LiveStorefrontPreview';
import DesignVersionHistoryDialog from './DesignVersionHistoryDialog';
import { withReactThemeDraft } from './reactThemeDraft';

const commonFieldGroup = 'Theme settings';

function ThemeImageField({ name, theme, field, value, onChange, readOnly }) {
  const [open, setOpen] = useState(false);
  const src = resolveThemeFields(theme, { [name]: field }, { [name]: value })[name];
  return (
    <Stack spacing={0.75}>
      <Typography variant="body2" fontWeight={600}>{field.label}</Typography>
      {src && <Box component="img" src={src} alt="" sx={{ width: '100%', height: 104, objectFit: 'cover', borderRadius: 1 }} />}
      {!readOnly && <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="outlined" size="small" onClick={() => setOpen(true)}>Choose {field.label.toLowerCase()}</Button>
        {value !== field.default && <Button size="small" onClick={() => onChange(field.default)}>Reset image</Button>}
        {value && <Button size="small" onClick={() => onChange('')}>Remove</Button>}
      </Stack>}
      {open && <MediaPicker open title={field.label} onClose={() => setOpen(false)} onSelect={([image]) => {
        if (image?.url) onChange(image.url);
        setOpen(false);
      }} />}
    </Stack>
  );
}

function ThemeFields({ theme, fields = {}, values, onChange, readOnly }) {
  return Object.entries(fields).map(([name, field]) => {
    const value = values[name] ?? field.default;
    const update = input => onChange(name, input);
    if (field.type === 'image') return <ThemeImageField key={name} name={name} theme={theme} field={field} value={value} onChange={update} readOnly={readOnly} />;
    if (field.type === 'color') return (
      <Stack key={name} direction="row" spacing={1}>
        <TextField label={field.label} size="small" value={value} fullWidth disabled={readOnly}
          onChange={event => update(event.target.value)} inputProps={{ maxLength: 7 }} />
        <Box component="input" type="color" aria-label={field.label + ' picker'} disabled={readOnly}
          value={/^#[\da-f]{6}$/i.test(value) ? value : field.default} onChange={event => update(event.target.value)}
          sx={{ height: 40, width: 46, p: 0.25, flexShrink: 0, border: '1px solid', borderColor: 'divider', borderRadius: 1, background: 'transparent' }} />
      </Stack>
    );
    return (
      <TextField key={name} label={field.label} size="small" fullWidth value={value} disabled={readOnly}
        select={field.type === 'select'} multiline={field.type === 'text' && field.max > 180}
        inputProps={{ maxLength: field.max }}
        onChange={event => update(event.target.value)}>
        {field.type === 'select' ? field.values.map(option => <MenuItem key={option} value={option}>{option}</MenuItem>) : null}
      </TextField>
    );
  });
}

export default function ReactThemeDesigner({
  theme, initialConfig, settings, draft, setDraft, draftKey, readOnly, canEdit,
  refreshWorkspace, onPublished,
}) {
  const navigate = useNavigate();
  const [config, setConfig] = useState(initialConfig);
  const [area, setArea] = useState(theme.groups?.[0] || commonFieldGroup);
  const [selectedId, setSelectedId] = useState('');
  const [previewMode, setPreviewMode] = useState('edit');
  const [previewPath, setPreviewPath] = useState('/');
  const [products, setProducts] = useState([]);
  const [sample, setSample] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [history, setHistory] = useState(null);
  const [conflictToken, setConflictToken] = useState();
  const editable = canEdit && !readOnly;
  const region = theme.regions?.[area];
  const isProductArea = theme.previewByArea?.[area] === 'product';
  const sections = config.regions[area] || [];
  const selected = sections.find(section => section.id === selectedId);
  const dirty = JSON.stringify(config) !== JSON.stringify(initialConfig);
  const fieldGroups = theme.groups?.length ? theme.groups : [commonFieldGroup];
  const groupFields = Object.fromEntries(Object.entries(theme.fields || {}).filter(([, field]) => (field.group || fieldGroups[0]) === area));

  useEffect(() => {
    let active = true;
    if (!theme.components.ProductPage) return undefined;
    getProducts({ status: 'published', limit: 12 }).then(result => {
      const list = result?.data?.products || result?.products || result?.data || [];
      if (active && Array.isArray(list)) {
        const available = list.filter(product => product.slug);
        setProducts(available);
        setSample(available[0]?.slug || '');
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [theme.components.ProductPage]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = event => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    if (isProductArea && sample) setPreviewPath(`/products/${encodeURIComponent(sample)}`);
  }, [isProductArea, sample]);

  const editArea = next => {
    setArea(next);
    setSelectedId('');
    const preview = theme.previewByArea?.[next];
    setPreviewPath(preview === 'product' ? (sample ? `/products/${encodeURIComponent(sample)}` : '/') : preview || '/');
  };
  const updateSections = items => setConfig(current => ({ ...current, regions: { ...current.regions, [area]: items } }));
  const addSection = type => {
    const id = crypto.randomUUID();
    updateSections([...sections, { id, type, enabled: true, settings: fieldDefaults(theme.sections[type].fields) }]);
    setSelectedId(id);
  };
  const moveSection = (index, direction) => {
    const next = [...sections];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    updateSections(next);
  };
  const duplicateSection = (section, index) => {
    const id = crypto.randomUUID();
    const next = [...sections];
    next.splice(index + 1, 0, { ...section, id });
    updateSections(next);
    setSelectedId(id);
  };

  const run = async (operation, fallback) => {
    setSaving(true);
    setError('');
    setNotice('');
    try { await operation(); }
    catch (failure) {
      const token = failure.response?.data?.error?.details?.conflictToken;
      if (token) setConflictToken(token);
      setError(getApiErrorMessage(failure, fallback));
    } finally {
      setSaving(false);
      setConfirmation(null);
    }
  };
  const save = () => run(async () => {
    const saved = await saveDesignDraft(withReactThemeDraft(draft, theme, config), draft?.revision, draftKey);
    setDraft(saved.draft || saved);
    setNotice('Draft saved.');
  }, 'Unable to save the draft.');
  const publish = () => run(async () => {
    await publishDesignDraft(draft?.revision, conflictToken, draftKey);
    setConflictToken(undefined);
    await onPublished();
    setNotice('Design published.');
  }, 'Unable to publish the design.');
  const restore = version => run(async () => {
    await restoreDesignVersion(version.id, draft?.revision);
    await refreshWorkspace();
  }, 'Unable to restore this version.');
  const discard = () => run(async () => {
    await discardDesignDraft(draft?.revision, draftKey);
    if (draftKey) navigate('/admin/store-designer', { replace: true });
    else await refreshWorkspace();
  }, 'Unable to discard the draft.');
  const openHistory = async () => {
    setHistory({ loading: true, versions: [] });
    try {
      const data = await getDesignVersions();
      setHistory({ versions: data?.versions || [] });
    } catch (failure) {
      setHistory(null);
      setError(getApiErrorMessage(failure, 'Unable to load version history.'));
    }
  };

  const openProduct = slug => {
    setSample(slug);
    setPreviewPath(`/products/${encodeURIComponent(slug)}`);
  };
  const actions = confirmation === 'publish' ? publish : confirmation === 'discard' ? discard : () => restore(confirmation);
  return (
    <Stack spacing={1.5} sx={{ bgcolor: 'background.default', p: { xs: 1, md: 2 }, minHeight: '100%' }}>
      <Stack direction={{ xs: 'column', lg: 'row' }} alignItems={{ lg: 'center' }} gap={1.5} justifyContent="space-between">
        <Box>
          <Typography variant="caption" color="text.secondary">Store Designer</Typography>
          <Stack direction="row" spacing={1} alignItems="center">
            <Typography variant="h6" component="h1">{theme.name}</Typography>
            <Chip size="small" color={dirty ? 'warning' : draft ? 'default' : 'success'}
              label={readOnly ? 'Preview' : dirty ? 'Unsaved changes' : draft ? 'Saved draft' : 'Published'} />
          </Stack>
        </Box>
        <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
          {!dirty && <Button component={RouterLink} to="/admin/themes">Store Templates</Button>}
          {!dirty && (
            <Button component={RouterLink} to={{
              pathname: '/admin/store-designer',
              search: new URLSearchParams({
                page: 'my-enquiries',
                ...(draftKey && { draftKey }),
                ...(readOnly && { previewDraft: '1' }),
              }).toString(),
            }}>My Enquiries template</Button>
          )}
          {!draftKey && !readOnly && <Button onClick={openHistory}>Version history</Button>}
          {editable && <>
            {draft && <Button onClick={() => setConfirmation('discard')} disabled={saving}>Discard draft</Button>}
            {dirty && <Button onClick={() => setConfig(initialConfig)} disabled={saving}>Reset unsaved changes</Button>}
            <Button variant="outlined" onClick={save} disabled={!dirty || saving}>Save draft</Button>
            <Button variant="contained" onClick={() => setConfirmation('publish')} disabled={!draft || dirty || saving}>Publish</Button>
          </>}
        </Stack>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {notice && <Alert severity="success">{notice}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(285px, 330px) minmax(0, 1fr)' }, gap: 1.5 }}>
        <Paper variant="outlined" sx={{ p: 1.5, maxHeight: { lg: 'calc(100vh - 188px)' }, overflowY: 'auto' }}>
          <Stack spacing={1.5}>
            <TextField select label="Edit area" size="small" value={area} onChange={event => editArea(event.target.value)}>
              {fieldGroups.map(group => <MenuItem key={group} value={group}>{group}</MenuItem>)}
              {Object.entries(theme.regions || {}).map(([name, definition]) => <MenuItem key={name} value={name}>{definition.label} sections</MenuItem>)}
            </TextField>
            {isProductArea && (products.length ? <TextField select label="Preview product" size="small" value={sample} onChange={event => openProduct(event.target.value)}>
              {products.map(product => <MenuItem key={product.slug} value={product.slug}>{product.name}</MenuItem>)}
            </TextField> : <Typography variant="body2" color="text.secondary">Publish a product to preview this layout.</Typography>)}
            <ThemeFields theme={theme} fields={groupFields} values={config.settings} readOnly={!editable}
              onChange={(name, value) => setConfig(current => ({ ...current, settings: { ...current.settings, [name]: value } }))} />
            {region && <>
              {editable && <TextField select size="small" label="Add section" value="" disabled={sections.length >= 40}
                onChange={event => addSection(event.target.value)}>
                {region.allowed.map(type => <MenuItem key={type} value={type}>{theme.sections[type].label}</MenuItem>)}
              </TextField>}
              {sections.map((section, index) => {
                const label = theme.sections[section.type].label;
                return (
                  <Paper key={section.id} variant="outlined" sx={{ p: 1 }}>
                    <Button fullWidth sx={{ justifyContent: 'flex-start' }} variant={section.id === selectedId ? 'outlined' : 'text'}
                      onClick={() => setSelectedId(section.id)} aria-pressed={section.id === selectedId}>
                      {section.settings.title || label}{!section.enabled && ' (hidden)'}
                    </Button>
                    {editable && <Stack direction="row" alignItems="center" justifyContent="space-between">
                      <FormControlLabel label="Visible" control={<Switch size="small" inputProps={{ role: 'switch' }} checked={section.enabled}
                        onChange={event => updateSections(sections.map(item => item.id === section.id ? { ...item, enabled: event.target.checked } : item))} />} />
                      <Tooltip title="Move up"><span><IconButton size="small" aria-label={'Move ' + label + ' up'} disabled={index === 0} onClick={() => moveSection(index, -1)}><ArrowUpwardIcon fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Move down"><span><IconButton size="small" aria-label={'Move ' + label + ' down'} disabled={index === sections.length - 1} onClick={() => moveSection(index, 1)}><ArrowDownwardIcon fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Duplicate"><span><IconButton size="small" aria-label={'Duplicate ' + label} disabled={sections.length >= 40} onClick={() => duplicateSection(section, index)}><ContentCopyOutlinedIcon fontSize="small" /></IconButton></span></Tooltip>
                      <Tooltip title="Remove"><IconButton size="small" aria-label={'Remove ' + label} onClick={() => {
                        updateSections(sections.filter(item => item.id !== section.id));
                        if (selectedId === section.id) setSelectedId('');
                      }}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                    </Stack>}
                  </Paper>
                );
              })}
              {selected && <>
                <Divider />
                <Typography variant="subtitle2">{theme.sections[selected.type].label}</Typography>
                <ThemeFields theme={theme} fields={theme.sections[selected.type].fields} values={selected.settings} readOnly={!editable}
                  onChange={(name, value) => updateSections(sections.map(section => section.id === selected.id
                    ? { ...section, settings: { ...section.settings, [name]: value } } : section))} />
              </>}
            </>}
          </Stack>
        </Paper>
        <Paper variant="outlined" sx={{ minWidth: 0, overflow: 'hidden' }}>
          {!readOnly && <Box sx={{ px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}>
            <ToggleButtonGroup exclusive size="small" value={previewMode} aria-label="Storefront preview mode"
              onChange={(_, mode) => mode && setPreviewMode(mode)}>
              <ToggleButton value="edit">Edit design</ToggleButton>
              <ToggleButton value="test">Test design</ToggleButton>
            </ToggleButtonGroup>
          </Box>}
          <LiveStorefrontPreview settings={themePreviewSettings(settings, theme, config)} path={previewPath} frameHeight="calc(100vh - 224px)"
            selectedTemplateBlock={selectedId || undefined} selectedTemplateRegion={region ? area : undefined}
            onSelectTemplateBlock={readOnly || previewMode === 'test' ? undefined : (name, ids) => {
              if (name === 'header') editArea(fieldGroups[0]);
              if (theme.regions?.[name]) {
                editArea(name);
                setSelectedId(ids.at(-1));
              }
            }} />
        </Paper>
      </Box>
      <DesignVersionHistoryDialog open={Boolean(history)} onClose={() => setHistory(null)} versions={history?.versions} loading={history?.loading}
        onRestore={version => { setHistory(null); setConfirmation(version); }} />
      <Dialog open={Boolean(confirmation)} onClose={saving ? undefined : () => setConfirmation(null)}>
        <DialogTitle>{confirmation === 'publish' ? 'Publish storefront design?' : confirmation === 'discard' ? 'Discard this draft?' : `Restore version ${confirmation?.revision}?`}</DialogTitle>
        <DialogContent>
          <Typography>{confirmation === 'publish'
            ? conflictToken ? 'Publishing will replace newer live values with the values in this draft.' : 'Visitors will see this design as soon as it is published.'
            : confirmation === 'discard' ? 'This removes the saved draft and returns the editor to the published design.'
              : 'The selected version will open as a draft. You can review it before publishing.'}</Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={saving} onClick={() => setConfirmation(null)}>Cancel</Button>
          <Button variant="contained" disabled={saving} onClick={actions}>
            {confirmation === 'publish' ? 'Publish design' : confirmation === 'discard' ? 'Discard' : 'Restore to draft'}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
