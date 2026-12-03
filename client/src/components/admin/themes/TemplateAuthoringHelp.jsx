import { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Stack, Tooltip, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';

export default function TemplateAuthoringHelp() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <>
      <Tooltip title="How to create a built-in template">
        <IconButton aria-label="How to create a built-in template" aria-haspopup="dialog" onClick={() => setOpen(true)}
          sx={{ color: 'text.secondary', width: 44, height: 44 }}>
          <InfoOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>

      <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="template-authoring-title">
        <DialogTitle id="template-authoring-title">Create a built-in template</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5} sx={{ '& code': { overflowWrap: 'anywhere' } }}>
            <Typography variant="body2">
              Built-in templates ship with the app. You’ll need repository access and someone with deployment access to release your template.
            </Typography>

            <Box component="section" aria-labelledby="react-theme-authoring">
              <Typography id="react-theme-authoring" component="h3" variant="subtitle1" fontWeight={700}>React theme</Typography>
              <Typography variant="body2" color="text.secondary">Use this when you need custom React components or styling.</Typography>
              <Box component="ol" sx={{ my: 1, pl: 3, typography: 'body2', '& li + li': { mt: 1 } }}>
                <li>
                  On a template card, select <strong>Download React files</strong> and extract the ZIP.
                  With Node.js 22, run <code>npm ci</code>, then <code>npm run rename -- your-theme-id</code>.
                </li>
                <li>
                  Edit the JSX, CSS, and <code>theme.js</code> in <code>client/src/storefront/themes/your-theme-id/</code>.
                  Run <code>npm run dev</code> to preview your changes.
                </li>
                <li>
                  Zip the workshop with <code>workshop.json</code> at the root. Leave out <code>node_modules</code> and <code>client/dist</code>.
                  A template manager can upload it in Store Templates under <strong>Validate React project</strong>.
                </li>
                <li>
                  Copy the validated theme folder into the app repository under <code>client/src/storefront/themes/</code>.
                  From the repository root, run <code>node scripts/generate-react-themes.mjs</code>.
                  Commit the theme and <code>shared/react-storefront-themes.json</code>, then deploy through the usual release process.
                </li>
              </Box>
              <Typography variant="caption" color="text.secondary">Repository guide <code>docs/react-storefront-themes.md</code></Typography>
            </Box>

            <Box component="section" aria-labelledby="json-template-authoring">
              <Typography id="json-template-authoring" component="h3" variant="subtitle1" fontWeight={700}>JSON layout package</Typography>
              <Typography variant="body2" color="text.secondary">Use this to build a layout with existing storefront blocks, as Orbi Seeds does.</Typography>
              <Box component="ol" sx={{ my: 1, pl: 3, typography: 'body2', '& li + li': { mt: 1 } }}>
                <li>
                  Copy a <code>.theme.json</code> example from <code>server/src/modules/theme/builtin/</code>.
                  Give it a unique slug and a display name, then edit the layouts, sections, and styles.
                </li>
                <li>
                  Save it as <code>server/src/modules/theme/builtin/your-template.theme.json</code>.
                  Install the server dependencies with <code>npm ci</code> in <code>server/</code>, then run this from the repository root<br />
                  <code>node server/src/scripts/validateThemePackage.js server/src/modules/theme/builtin/your-template.theme.json</code>
                </li>
                <li>Commit the validated package and deploy through the usual release process.</li>
              </Box>
              <Typography variant="caption" color="text.secondary">Repository guide <code>docs/theme-packages/README.md</code></Typography>
            </Box>

            <Typography variant="body2">
              After deployment, find your template under <strong>Built-in Templates</strong>. Choose <strong>Preview</strong> to review it or <strong>Use template</strong> to open it in Store Designer.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions><Button onClick={close}>Close</Button></DialogActions>
      </Dialog>
    </>
  );
}
