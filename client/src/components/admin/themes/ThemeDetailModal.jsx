import {
  Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Stack, Typography,
} from '@mui/material';
import { getSectionLabel } from '../../storefront/sections/sectionRegistry';
import { registry } from '../../../utils/storefrontDesign';
import { scoreTheme } from '../../../utils/themeScore';

export default function ThemeDetailModal({ open, onClose, packageData, onPreview, onApply }) {
  if (!open || !packageData) return null;

  const pkg = packageData.packageData || packageData;
  const meta = pkg.meta || {};
  const design = pkg.design?.theme || {};
  const layout = pkg.layout || {};
  const sections = (layout.homepageSections || []).filter(({ enabled }) => enabled !== false);
  const layouts = Object.keys(pkg.storefrontDesign?.routes || {});
  const customPages = Object.values(pkg.storefrontDesign?.pages || {});
  const colors = [design.primaryColor, design.secondaryColor, design.backgroundColor, design.surfaceColor, design.textColor].filter(Boolean);
  const scores = scoreTheme(pkg);
  const includes = [
    pkg.design?.theme && 'Colors and typography',
    Object.keys(pkg.componentStyles || {}).length > 0 && 'Card and form styles',
    (layout.nav || layout.footerStyle || layout.announcementStyle) && 'Header and footer styling',
    sections.length > 0 && 'Homepage sections',
    pkg.demoContent && 'Optional sample content',
    pkg.dataSources?.length > 0 && 'Optional API data sources',
  ].filter(Boolean);

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth aria-labelledby="template-details-title">
      <DialogTitle id="template-details-title">{meta.name || 'Template details'}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2} divider={<Divider flexItem />}>
          <Box>
            <Typography variant="body2" color="text.secondary">{meta.author || 'Platform Templates'}{meta.version && ` · v${meta.version}`}</Typography>
            {meta.description && <Typography sx={{ mt: 1 }}>{meta.description}</Typography>}
            {meta.changelog && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>{meta.changelog}</Typography>}
            {meta.platformCompatibility && <Typography variant="body2" color="text.secondary">Platform compatibility {meta.platformCompatibility}</Typography>}
          </Box>
          <Stack direction="row" useFlexGap gap={1} flexWrap="wrap" aria-label="Template design details">
            {includes.map((item) => <Chip key={item} label={item} size="small" variant="outlined" />)}
          </Stack>
          {(layouts.length > 0 || customPages.length > 0 || sections.length > 0) && <Box>
            <Typography variant="subtitle2" component="h2">Pages and content</Typography>
            {layouts.length > 0 && <Typography variant="body2" sx={{ mt: 1 }}>
              Layouts for {layouts.map((key) => registry.routes[key]?.label || key).join(', ')}
            </Typography>}
            {customPages.length > 0 && <Typography variant="body2" sx={{ mt: 0.75 }}>
              Custom pages include {customPages.map(({ title }) => title).join(', ')}
            </Typography>}
            {sections.length > 0 && <Typography variant="body2" sx={{ mt: 0.75 }}>
              Homepage includes {sections.map((section) => section.title || getSectionLabel(section)).join(', ')}
            </Typography>}
          </Box>}
          {colors.length > 0 && <Box>
            <Typography variant="subtitle2" component="h2">Design</Typography>
            <Stack direction="row" spacing={0.75} sx={{ my: 1 }} aria-label="Color palette">
              {colors.map((color, index) => <Box key={index} title={color}
                sx={{ width: 28, height: 28, borderRadius: '50%', bgcolor: color, border: 1, borderColor: 'divider' }} />)}
            </Stack>
            {design.fontFamily && <Typography variant="body2">{design.headingFont || design.fontFamily} headings · {design.fontFamily} body</Typography>}
          </Box>}
          <Typography variant="caption" color="text.secondary">
            Template checks · Performance estimate {scores.performance}/100
            {scores.accessibility !== null && ` · Color contrast estimate ${scores.accessibility}/100`}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 2.5 }}>
        <Button onClick={onClose}>Close</Button>
        <Button variant="outlined" onClick={() => onPreview(pkg)}>Preview</Button>
        {onApply && <Button variant="contained" onClick={() => onApply(pkg)}>Use template</Button>}
      </DialogActions>
    </Dialog>
  );
}
