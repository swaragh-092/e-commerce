import { useEffect, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Checkbox, CircularProgress,
  Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import themeService from '../../../services/themeService';
import { registry } from '../../../utils/storefrontDesign';

function TemplateSelection({ packageData, onClose, onConfirm, loading }) {
  const reactTemplate = Boolean(packageData.reactTheme);
  const hasStorefrontDesign = Boolean(packageData.storefrontDesign);
  const options = [
    { key: 'design', label: 'Colors and typography', available: Boolean(packageData.design) },
    { key: 'layoutStyle', label: 'Header, footer and announcement styling', available: Boolean(packageData.layout?.nav || packageData.layout?.footerStyle || packageData.layout?.announcementStyle) },
    {
      key: 'storefrontDesign',
      label: hasStorefrontDesign ? 'Storefront layouts and custom pages' : 'Switch to this template’s storefront layout',
      available: true,
    },
    { key: 'homepageSections', label: 'Homepage sections', available: Boolean(packageData.layout?.homepageSections?.length) },
    { key: 'componentStyles', label: 'Cards and form styles', available: Boolean(Object.keys(packageData.componentStyles || {}).length) },
    { key: 'sectionPresets', label: 'Reusable section presets', available: Boolean(Object.keys(packageData.sectionPresets || {}).length) },
    { key: 'pageTemplates', label: 'Page settings and layouts', available: Boolean(Object.keys(packageData.pageTemplates || {}).length) },
  ];
  const hasDemoContent = Boolean(packageData.demoContent && Object.keys(packageData.demoContent).length);
  const dataSourceCount = packageData.dataSources?.length || 0;
  const [scopes, setScopes] = useState(() => options.filter(({ available }) => available).map(({ key }) => key));
  const [impact, setImpact] = useState(null);
  const [retry, setRetry] = useState(0);
  const selection = scopes.join('|');
  const applyLive = scopes.includes('dataSources');
  const review = impact?.selection === selection ? impact : null;
  const calculating = Boolean(!reactTemplate && scopes.length && !review);

  useEffect(() => {
    if (reactTemplate || !selection) return undefined;
    let active = true;
    const timer = setTimeout(() => {
      themeService.previewTheme(packageData, selection.split('|')).then((value) => {
        if (active) setImpact({ selection, value });
      }).catch(() => {
        if (active) setImpact({ selection, failed: true });
      });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [reactTemplate, packageData, retry, selection]);

  const toggleScope = (scope) => setScopes((current) => {
    if (current.includes(scope)) {
      return current.filter((key) => key !== scope && (scope !== 'homepageSections' || key !== 'dataSources'));
    }
    return [...current, ...(scope === 'dataSources' && !current.includes('homepageSections') ? ['homepageSections'] : []), scope];
  });
  const control = (key, label) => (
    <FormControlLabel key={key} label={label} control={<Checkbox size="small" checked={scopes.includes(key)}
      disabled={loading} onChange={() => toggleScope(key)} />} />
  );

  return (
    <Dialog open onClose={loading ? undefined : onClose} maxWidth="sm" fullWidth aria-labelledby="use-store-template">
      <DialogTitle id="use-store-template">Use {packageData.meta?.name || 'template'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2">
            {applyLive ? 'Review the selected changes before applying them to the published store.'
              : 'Open the template in Store Designer to review and customize it before publishing.'}
            {!reactTemplate && !applyLive && ' Selected options replace the matching settings in your saved draft.'}
          </Typography>
          {hasDemoContent && control('demoContent', 'Include sample homepage content')}
          {!reactTemplate && <Accordion disableGutters elevation={0} sx={{ border: 1, borderColor: 'divider', '&:before': { display: 'none' } }}>
            <AccordionSummary expandIcon={<ExpandMoreIcon />} aria-controls="template-options">
              <Typography variant="subtitle2">Customize what to include</Typography>
            </AccordionSummary>
            <AccordionDetails id="template-options" sx={{ pt: 0 }}>
              <Stack sx={{ px: 0.5 }}>
                {options.filter(({ available }) => available).map(({ key, label }) => control(key, label))}
                {dataSourceCount > 0 && control('dataSources', 'Create API data sources and apply to the live store')}
              </Stack>
            </AccordionDetails>
          </Accordion>}
          {applyLive && <Alert severity="warning">Creating API data sources applies the selected settings immediately. It can also create conflicts with a saved draft.</Alert>}
          {scopes.includes('demoContent') && <Typography variant="body2" color="text.secondary">Sample content replaces matching homepage content and announcement text.</Typography>}
          {calculating && <Stack direction="row" spacing={1} alignItems="center" role="status"><CircularProgress size={16} /><Typography variant="body2">Reviewing changes…</Typography></Stack>}
          {review?.failed && <Alert severity="warning" action={<Button color="inherit" onClick={() => { setImpact(null); setRetry((value) => value + 1); }}>Retry</Button>}>
            Could not review the selected changes.
          </Alert>}
          {review?.value?.warnings?.map((warning) => <Alert key={warning} severity="warning">{warning}</Alert>)}
          {review?.value?.changes?.length > 0 && (
            <Typography variant="body2" color="text.secondary">{review.value.changes.length} settings differ from your published design.</Typography>
          )}
          {scopes.includes('storefrontDesign') && !hasStorefrontDesign && review?.value?.changes?.some(({ group, key, before }) =>
            group === registry.group && key === registry.key && Object.keys(before?.pages || {}).length > 0) && (
            <Alert severity="warning">Publishing this layout removes the current template’s custom pages from the storefront.</Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2.5 }}>
        <Button onClick={onClose} disabled={loading}>Cancel</Button>
        <Button variant="contained" color={applyLive ? 'warning' : 'primary'}
          onClick={() => onConfirm(packageData, scopes, scopes.includes('demoContent'))}
          disabled={loading || !scopes.length || calculating || Boolean(review?.failed)}>
          {loading ? 'Preparing…' : applyLive ? 'Apply to live store' : 'Open in Store Designer'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function ThemeApplyDialog({ open, packageData, ...props }) {
  return open && packageData ? <TemplateSelection key={packageData.meta?.slug || packageData.meta?.name} packageData={packageData} {...props} /> : null;
}
