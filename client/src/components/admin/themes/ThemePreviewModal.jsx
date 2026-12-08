import { useState, useContext, useEffect } from 'react';
import {
  Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, MenuItem, Stack, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography,
  useMediaQuery, useTheme,
} from '@mui/material';
import DesktopWindowsIcon from '@mui/icons-material/DesktopWindows';
import TabletMacIcon from '@mui/icons-material/TabletMac';
import PhoneIphoneIcon from '@mui/icons-material/PhoneIphone';
import { DESIGN_PAGE_REGISTRY } from '../../../utils/designRegistry';
import { SettingsContext } from '../../../context/ThemeContext';
import { registry } from '../../../utils/storefrontDesign';
import { useDesignerPreviewPath } from '../../../hooks/useDesignerPreviewPath';
import { getPresetPreview, mergePresetPreview } from './presetPreview';
import { loadReactThemeDraft } from './reactThemeDraft';
import { themePreviewSettings } from '../../../storefront/themes/registry';
import LiveStorefrontPreview from '../settings/LiveStorefrontPreview';

function ShopPreview({ template, device, path, settings, includeSample, canEdit }) {
  const [result, setResult] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!template) return undefined;
    let active = true;
    const reactTheme = template.reactTheme;
    const preset = reactTheme ? reactTheme.components.preset : template;
    Promise.all([
      preset ? getPresetPreview(preset, includeSample || Boolean(reactTheme)) : null,
      reactTheme ? loadReactThemeDraft(reactTheme, settings, canEdit) : null,
    ]).then(([preview, draft]) => {
      if (active) setResult({ template, includeSample, preview, config: draft?.config });
    }).catch((error) => {
      if (active) setResult({ template, includeSample, error: error?.response?.data?.error?.message || 'Unable to load this template.' });
    });
    return () => { active = false; };
  }, [template, includeSample, retry, settings, canEdit]);
  if (template && (result?.template !== template || result.includeSample !== includeSample)) {
    return <Box role="status" aria-label="Loading template preview" sx={{ p: 3 }}><CircularProgress size={24} /></Box>;
  }
  if (template && result?.error) {
    return <Alert severity="error" action={<Button color="inherit" onClick={() => { setResult(null); setRetry((value) => value + 1); }}>Retry</Button>}>{result.error}</Alert>;
  }
  const preview = template ? result?.preview : null;
  const presetSettings = mergePresetPreview(settings, preview);
  const merged = template?.reactTheme && result?.config
    ? themePreviewSettings(presetSettings, template.reactTheme, result.config)
    : presetSettings;
  return (
    <Stack spacing={1}>
      {preview?.warnings?.map((warning) => <Alert severity="warning" key={warning}>{warning}</Alert>)}
      <LiveStorefrontPreview settings={merged} device={device} path={path}
        showToolbar={false} showStatusText={false} frameHeight="min(66dvh, 800px)" />
    </Stack>
  );
}

function PreviewWorkspace({ packageData, comparisonPackage, onClose, onApply }) {
  const [mode, setMode] = useState('desktop');
  const [compareWithLive, setCompareWithLive] = useState(false);
  const [includeSample, setIncludeSample] = useState(false);
  const [page, setPage] = useState('home');
  const [retryPath, setRetryPath] = useState(0);
  const theme = useTheme();
  const small = useMediaQuery(theme.breakpoints.down('sm'));
  const { settings } = useContext(SettingsContext) || {};
  const designs = [packageData, comparisonPackage].filter(Boolean);
  const comparing = Boolean(comparisonPackage || compareWithLive);
  const pages = Object.entries(registry.routes).filter(([key]) => ['home', 'account', 'my-enquiries'].includes(key)
    || designs.some((template) => template.storefrontDesign?.routes?.[key]
      || template.pageTemplates?.[key]
      || template.reactTheme?.components.pages?.[key]
      || (key === 'product' && template.reactTheme?.components.ProductPage)
      || (key === 'category' && template.reactTheme?.components.CategoryHeader)
      || (key === 'brands' && template.pageTemplates?.brand)));
  if (!comparing) Object.entries(packageData.storefrontDesign?.pages || {}).forEach(([slug, custom]) => {
    pages.push([`custom:${slug}`, { path: `/${slug}`, label: custom.title }]);
  });
  const selectedPage = pages.some(([key]) => key === page) ? page : 'home';
  const pageSpec = pages.find(([key]) => key === selectedPage)?.[1];
  const path = useDesignerPreviewPath(selectedPage, pageSpec?.path || DESIGN_PAGE_REGISTRY.find(({ key }) => key === selectedPage)?.previewPath || '/', retryPath);
  const columns = comparisonPackage ? designs : compareWithLive ? [packageData, null] : designs;
  const columnMinWidth = mode === 'tablet' ? 768 : mode === 'mobile' ? 375 : 420;

  return (
    <Dialog open onClose={onClose} maxWidth="xl" fullWidth fullScreen={small} aria-labelledby="template-preview-title"
      PaperProps={{ sx: { height: { sm: '90dvh' }, m: { xs: 0, sm: 2 } } }}>
      <DialogTitle id="template-preview-title" sx={{ pb: 1 }}>{comparisonPackage ? 'Compare templates' : packageData.meta?.name || 'Preview template'}</DialogTitle>
      <Stack direction="row" flexWrap="wrap" useFlexGap gap={1.25} alignItems="center" sx={{ px: { xs: 2, md: 3 }, pb: 1.5 }}>
        {pages.length > 1 && <TextField select size="small" label="Preview page" value={selectedPage}
          onChange={(event) => setPage(event.target.value)} sx={{ minWidth: 145, maxWidth: '100%' }}>
          {pages.map(([key, { label }]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
        </TextField>}
        <ToggleButtonGroup aria-label="Preview device" value={mode} exclusive onChange={(_, value) => value && setMode(value)} size="small">
          <ToggleButton value="desktop" aria-label="Desktop"><DesktopWindowsIcon fontSize="small" /></ToggleButton>
          <ToggleButton value="tablet" aria-label="Tablet"><TabletMacIcon fontSize="small" /></ToggleButton>
          <ToggleButton value="mobile" aria-label="Mobile"><PhoneIphoneIcon fontSize="small" /></ToggleButton>
        </ToggleButtonGroup>
        {designs.some((template) => template.demoContent) && <FormControlLabel sx={{ m: 0 }}
          control={<Switch size="small" checked={includeSample} onChange={(event) => setIncludeSample(event.target.checked)} />} label="Sample content" />}
        {!comparisonPackage && <FormControlLabel sx={{ m: 0 }}
          control={<Switch size="small" checked={compareWithLive} onChange={(event) => setCompareWithLive(event.target.checked)} />} label="Compare with published design" />}
      </Stack>
      <DialogContent dividers sx={{ p: { xs: 1, md: 2 }, bgcolor: 'background.default' }}>
        {path.loading ? <Box role="status" aria-label="Loading preview page" sx={{ p: 2 }}><CircularProgress size={24} /></Box>
          : path.error ? <Alert severity="info" action={<Button color="inherit" onClick={() => setRetryPath((value) => value + 1)}>Retry</Button>}>{path.error}</Alert>
          : <Box sx={{
            display: 'grid', gap: 2, alignItems: 'start',
            gridTemplateColumns: comparing ? { xs: 'minmax(0, 1fr)', md: `repeat(2, minmax(${columnMinWidth}px, 1fr))` } : 'minmax(0, 1fr)',
          }}>
            {columns.map((template, index) => (
              <Stack key={index} minWidth={0} spacing={1}>
                {comparing && <Typography variant="subtitle2">{template?.meta?.name || 'Published design'}</Typography>}
                <ShopPreview template={template} settings={settings} device={mode} path={path.path || '/'} includeSample={Boolean(template && includeSample)} canEdit={Boolean(onApply)} />
              </Stack>
            ))}
          </Box>}
      </DialogContent>
      <DialogActions sx={{ px: 2.5 }}>
        <Button onClick={onClose}>Close</Button>
        {onApply && <Button variant="contained" onClick={() => onApply(packageData)}>Use template</Button>}
      </DialogActions>
    </Dialog>
  );
}

export default function ThemePreviewModal({ open, packageData, ...props }) {
  return open && packageData ? <PreviewWorkspace key={packageData.meta?.slug || packageData.meta?.name} packageData={packageData} {...props} /> : null;
}
