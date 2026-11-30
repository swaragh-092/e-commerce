import { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Typography, Alert, Box, Chip, Stack, Divider, TextField } from '@mui/material';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import VisibilityIcon from '@mui/icons-material/Visibility';
import SaveIcon from '@mui/icons-material/Save';
import themeService from '../../../services/themeService';

const STEPS = { UPLOAD: 0, SUMMARY: 1 };

const readTemplateText = (file) => {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsText(file);
  });
};

const ThemeImportDialog = ({ open, onClose, onImport, onPreview, loading }) => {
  const [step, setStep] = useState(STEPS.UPLOAD);
  const [file, setFile] = useState(null);
  const [parsed, setParsed] = useState(null);
  const [error, setError] = useState('');
  const [validating, setValidating] = useState(false);
  const [references, setReferences] = useState([]);
  const [replacements, setReplacements] = useState({});

  const validatePackage = async (data) => {
    const result = await themeService.validateTheme(data, { checkReferences: true });
    setParsed(result?.package || data);
    setReferences(result?.references || []);
    setReplacements({});
    setStep(STEPS.SUMMARY);
  };

  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    e.target.value = '';
    setFile(f);
    setError('');
    setParsed(null);
    setStep(STEPS.UPLOAD);
    setValidating(true);
    try {
      let data;
      try {
        data = JSON.parse(await readTemplateText(f));
      } catch (error) {
        setError(error instanceof SyntaxError ? 'Choose a valid JSON template file.' : 'The file could not be read. Try choosing it again.');
        return;
      }
      if (!data?.schemaVersion || !data.meta?.slug) {
        setError('This file is missing the template version or identifier. Choose a .theme.json export.');
        return;
      }
      await validatePackage(data);
    } catch (error) {
      setError(error.response?.data?.error?.message || error.response?.data?.message || 'The template could not be validated. Please try again.');
    } finally {
      setValidating(false);
    }
  };

  const handleSaveToLibrary = () => {
    if (parsed) onImport(parsed);
  };

  const handlePreview = () => {
    if (parsed && onPreview) onPreview(parsed);
  };

  const applyReplacements = async () => {
    const data = structuredClone(parsed);
    for (const [index, replacement] of Object.entries(replacements)) {
      if (!replacement.trim()) continue;
      const { path } = references[index];
      const parent = path.slice(0, -1).reduce((current, key) => current[key], data);
      parent[path.at(-1)] = replacement.trim();
    }
    setError('');
    setValidating(true);
    try {
      await validatePackage(data);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'The replacement references could not be validated.');
    } finally {
      setValidating(false);
    }
  };

  const handleClose = () => {
    setFile(null);
    setParsed(null);
    setError('');
    setReferences([]);
    setReplacements({});
    setStep(STEPS.UPLOAD);
    onClose();
  };

  const meta = parsed?.meta || {};
  const sections = parsed?.layout?.homepageSections || [];
  const hasDemo = !!(parsed?.demoContent?.heroSlides?.length || parsed?.demoContent?.promoBanners?.length || parsed?.demoContent?.valueProps?.length);
  const pageTemplateCount = parsed?.pageTemplates ? Object.keys(parsed.pageTemplates).length : 0;
  const unresolvedCount = references.filter(({ resolved }) => !resolved).length;
  const pendingReplacements = Object.values(replacements).some((value) => value.trim());

  return (
    <Dialog open={open} onClose={loading ? undefined : handleClose} maxWidth="sm" fullWidth aria-labelledby="import-template-title">
      <DialogTitle id="import-template-title">Import a template</DialogTitle>
      <DialogContent>
        {step === STEPS.UPLOAD && (
          <>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Upload a <code>.theme.json</code> file. It will be validated before you can preview or save it.
            </Typography>
            <Button variant="outlined" component="label" startIcon={<UploadFileIcon />} disabled={validating}>
              {validating ? 'Validating...' : file ? 'Choose another file' : 'Choose File'}
              <input type="file" accept=".json" hidden disabled={validating} onChange={handleFileChange} />
            </Button>
            {file && <Typography variant="body2" sx={{ mt: 1 }}>{file.name}</Typography>}
            {error && <Alert severity="error" sx={{ mt: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{error}</Alert>}
          </>
        )}

        {step === STEPS.SUMMARY && parsed && (
          <>
            <Alert severity="success" sx={{ mb: 2 }}>Package is valid and ready to use.</Alert>
            <Box sx={{ p: 2, bgcolor: 'action.hover', borderRadius: 1 }}>
              <Typography variant="subtitle1" fontWeight={700}>{meta.name}</Typography>
              <Typography variant="body2" color="text.secondary">
                {meta.author || 'Unknown author'} • v{meta.version} • {meta.category || 'general'}
              </Typography>
              {meta.description && (
                <Typography variant="body2" sx={{ mt: 1 }}>{meta.description}</Typography>
              )}
              {meta.tags?.length > 0 && (
                <Stack direction="row" spacing={0.5} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
                  {meta.tags.map(tag => <Chip key={tag} label={tag} size="small" variant="outlined" />)}
                </Stack>
              )}
            </Box>

            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" gutterBottom>Included content</Typography>
            <Stack spacing={0.5}>
              {parsed.design && <Typography variant="body2">• Design settings</Typography>}
              {parsed.storefrontDesign && <Typography variant="body2">• Storefront layouts and custom pages</Typography>}
              {sections.length > 0 && (
                <Typography variant="body2">• {sections.length} homepage section{sections.length > 1 ? 's' : ''}</Typography>
              )}
              {hasDemo && <Typography variant="body2">• Demo content (hero slides, banners, value props)</Typography>}
              {parsed?.layout?.nav && <Typography variant="body2">• Navigation layout</Typography>}
              {parsed?.layout?.footerStyle && <Typography variant="body2">• Footer styling</Typography>}
              {parsed?.layout?.announcementStyle && <Typography variant="body2">• Announcement bar styling</Typography>}
              {pageTemplateCount > 0 && <Typography variant="body2">• {pageTemplateCount} page template layout{pageTemplateCount > 1 ? 's' : ''}</Typography>}
            </Stack>
            {references.length > 0 && <Stack spacing={1.5} sx={{ mt: 2 }}>
              <Typography variant="subtitle2">Store references</Typography>
              <Alert severity={unresolvedCount ? 'warning' : 'success'}>
                {references.length - unresolvedCount} of {references.length} references found in this store.
                {unresolvedCount > 0 && ' Replace missing values or keep them for another store.'}
              </Alert>
              {references.map(({ path, resource, value, resolved }, index) => !resolved && (
                <TextField key={JSON.stringify(path)} size="small" fullWidth
                  label={`Replace missing ${resource}: ${value}`} helperText={path.join('.')}
                  value={replacements[index] || ''} disabled={validating}
                  onChange={(event) => setReplacements((current) => ({ ...current, [index]: event.target.value }))} />
              ))}
              {pendingReplacements && <Button onClick={applyReplacements} disabled={validating}>Apply replacements and recheck</Button>}
              {error && <Alert severity="error">{error}</Alert>}
            </Stack>}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={loading}>Cancel</Button>
        {step === STEPS.SUMMARY && (
          <>
            {onPreview && (
              <Button startIcon={<VisibilityIcon />} onClick={handlePreview} disabled={validating || pendingReplacements}>Preview</Button>
            )}
            <Button variant="contained" startIcon={<SaveIcon />} onClick={handleSaveToLibrary} disabled={loading || validating || pendingReplacements}>
              {loading ? 'Saving...' : 'Save to Library'}
            </Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  );
};

export default ThemeImportDialog;
