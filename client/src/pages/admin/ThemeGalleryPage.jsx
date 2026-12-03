import { useState, useEffect, useContext, useCallback } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Typography, Button, Tab, Tabs, Grid, TextField, InputAdornment, CircularProgress, Stack, Chip, Paper, Dialog, DialogTitle, DialogContent, DialogActions, FormControlLabel, Checkbox, MenuItem } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import FileUploadIcon from '@mui/icons-material/FileUpload';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import themeService from '../../services/themeService';
import { useNotification } from '../../context/NotificationContext';
import { SettingsContext } from '../../context/ThemeContext';
import { reactThemes, themeGroup, themeSelection } from '../../storefront/themes/registry';
import { loadReactThemeDraft, withReactThemeDraft } from '../../components/admin/themes/reactThemeDraft';
import { getPresetPreview } from '../../components/admin/themes/presetPreview';
import ThemeCard from '../../components/admin/themes/ThemeCard';
import ThemePreviewModal from '../../components/admin/themes/ThemePreviewModal';
import ThemeApplyDialog from '../../components/admin/themes/ThemeApplyDialog';
import ThemeImportDialog from '../../components/admin/themes/ThemeImportDialog';
import ReactSourceValidationDialog from '../../components/admin/themes/ReactSourceValidationDialog';
import ThemeHistoryPanel from '../../components/admin/themes/ThemeHistoryPanel';
import ThemeDetailModal from '../../components/admin/themes/ThemeDetailModal';
import SaveAsTemplateDialog from '../../components/admin/themes/SaveAsTemplateDialog';
import NamedDraftsPanel from '../../components/admin/themes/NamedDraftsPanel';
import TemplateAuthoringHelp from '../../components/admin/themes/TemplateAuthoringHelp';
import { updateSettings } from '../../services/adminService';
import { getDesignDraft, saveDesignDraft } from '../../services/settingsService';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { getStorefrontDesign, registry } from '../../utils/storefrontDesign';

// ─── localStorage helpers for favorites & recently viewed ────────────────────

const FAVORITES_KEY = 'themeGalleryFavorites';
const RECENT_KEY = 'themeGalleryRecent';

const readPreferences = (key) => {
  try {
    const entries = JSON.parse(window.localStorage.getItem(key));
    return Array.isArray(entries) ? entries.filter((entry) => typeof entry === 'string') : [];
  } catch { return []; }
};
const writePreferences = (key, entries) => {
  try { window.localStorage.setItem(key, JSON.stringify(entries)); } catch { /* Keep the preference for this visit. */ }
};

const CATEGORIES = [
  { value: 'all', label: 'All' },
  { value: 'general', label: 'General' },
  { value: 'fashion', label: 'Fashion' },
  { value: 'electronics', label: 'Electronics' },
  { value: 'grocery', label: 'Grocery' },
  { value: 'food', label: 'Food' },
  { value: 'beauty', label: 'Beauty' },
  { value: 'luxury', label: 'Luxury' },
  { value: 'kids', label: 'Kids' },
  { value: 'books', label: 'Books' },
  { value: 'sports', label: 'Sports' },
  { value: 'handmade', label: 'Handmade' },
  { value: 'b2b', label: 'B2B' },
];

const getMeta = (template) => template.packageData?.meta || template.meta || template;
const templateKey = (template) => {
  if (template.reactTheme) return `react:${template.reactTheme.id}`;
  return template.packageData ? `library:${template.id}` : getMeta(template).slug;
};
const registeredTemplates = reactThemes.map(theme => ({
  reactTheme: theme,
  meta: {
    slug: theme.id, name: theme.name, category: theme.category, description: theme.description,
    version: theme.version, previewImage: theme.asset(theme.thumbnail),
  },
}));

function getPublishedTemplateKey(settings, builtinPackages) {
  const reactThemeId = settings?.[themeGroup]?.[themeSelection];
  if (reactThemeId) return `react:${reactThemeId}`;

  const source = settings?.[registry.group]?.[registry.templateSourceKey];
  if (source?.kind === 'builtin') return source.slug;
  if (source?.kind === 'library') return `library:${source.packageId}`;
  if (source) return null;

  // Older installs only recorded the layout. Compare active layout IDs so edits to blocks don't hide the badge.
  const live = getStorefrontDesign(settings);
  if (!live) return null;
  const matches = builtinPackages.filter(({ storefrontDesign }) => {
    const shell = Object.entries(storefrontDesign?.shell || {});
    const routes = Object.entries(storefrontDesign?.routes || {});
    const home = routes.filter(([route]) => route === 'home');
    const defaults = home.length ? home : routes;
    return (shell.length || defaults.length) && shell.every(([region, id]) => live.shell?.[region] === id)
      && defaults.every(([route, id]) => live.routes?.[route] === id);
  });
  return matches.length === 1 ? templateKey(matches[0]) : null;
}

async function loadTemplateLibrary() {
  const first = await themeService.getLibraryThemes({ pageSize: 50 });
  const templates = first?.themes || first || [];
  if (!(first?.totalPages > 1)) return templates;
  const remaining = await Promise.all(Array.from({ length: first.totalPages - 1 }, (_, index) =>
    themeService.getLibraryThemes({ pageSize: 50, page: index + 2 })));
  return [...templates, ...remaining.flatMap(({ themes }) => themes || [])];
}

const formatSettingLabel = (group, key) => {
  const g = group.charAt(0).toUpperCase() + group.slice(1);
  const k = key
    .replace(/([A-Z])/g, ' $1')
    .replace(/[._]/g, ' ')
    .split(' ')
    .map(w => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  return `${g} › ${k}`;
};

const renderValue = (val) => {
  if (val === null || val === undefined) return <Chip label="empty" size="small" variant="outlined" />;
  if (typeof val === 'boolean') {
    return <Chip label={val ? 'True' : 'False'} color={val ? 'primary' : 'default'} size="small" variant="outlined" />;
  }
  if (typeof val === 'string' && val.startsWith('#') && (val.length === 4 || val.length === 7)) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Box sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: val, border: '1px solid #ccc' }} />
        <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{val}</Typography>
      </Box>
    );
  }
  if (Array.isArray(val)) {
    return <Chip label={`Array (${val.length} items)`} size="small" variant="outlined" />;
  }
  if (typeof val === 'object') {
    return <Chip label="Object" size="small" variant="outlined" />;
  }
  return <Typography variant="body2">{String(val)}</Typography>;
};

const SectionChanges = ({ original = [], current = [] }) => {
  const indexSections = (sections) => new Map((sections || []).map((section, index) => [
    section.id || `${section.type}:${index}`, { section, index },
  ]));
  const before = indexSections(original);
  const after = indexSections(current);
  return (
    <Box component="details" sx={{ gridColumn: '1 / -1', minWidth: 0 }}>
      <Box component="summary" sx={{ cursor: 'pointer' }}>View section changes</Box>
      {[...new Set([...before.keys(), ...after.keys()])].map((id) => {
        const previous = before.get(id);
        const next = after.get(id);
        const oldSection = previous?.section || {};
        const newSection = next?.section || {};
        const fields = next && previous ? [...new Set([...Object.keys(oldSection), ...Object.keys(newSection)])]
          .filter((key) => JSON.stringify(oldSection[key]) !== JSON.stringify(newSection[key])) : [];
        if (previous?.index === next?.index && !fields.length) return null;
        const status = !previous ? 'Added' : !next ? 'Removed' : previous.index !== next.index
          ? `Moved from ${previous.index + 1} to ${next.index + 1}` : 'Edited';
        return (
          <Box key={id} sx={{ mt: 1.5 }}>
            <Typography variant="subtitle2">{newSection.title || oldSection.title || newSection.type || oldSection.type} · {status}</Typography>
            {fields.map((key) => (
              <Typography key={key} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                <strong>{key}</strong> {JSON.stringify(oldSection[key]) ?? '—'} → {JSON.stringify(newSection[key]) ?? '—'}
              </Typography>
            ))}
          </Box>
        );
      })}
    </Box>
  );
};

const ThemeGalleryPage = () => {
  const [tab, setTab] = useState(0);
  const [builtinThemes, setBuiltinThemes] = useState([]);
  const [libraryThemes, setLibraryThemes] = useState([]);
  const [activations, setActivations] = useState([]);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [pendingReset, setPendingReset] = useState(null);
  const [pendingDeletion, setPendingDeletion] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState(null);
  const navigate = useNavigate();
  const [previewPkg, setPreviewPkg] = useState(null);
  const [applyPkg, setApplyPkg] = useState(null);
  const [importOpen, setImportOpen] = useState(false);
  const [sourceValidationOpen, setSourceValidationOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState(null);
  const [exportSource, setExportSource] = useState('published');
  const [draftStatus, setDraftStatus] = useState(null);
  const [exportOpts, setExportOpts] = useState({ includeHomepageSections: true, includeDemoContent: true, includeComponentStyles: true, includeSectionPresets: true });
  const [detailPkg, setDetailPkg] = useState(null);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [sortBy, setSortBy] = useState('featured');
  const { notify } = useNotification();
  const { settings, refreshSettings } = useContext(SettingsContext) || {};
  const { hasPermission } = useAuth();
  // Write actions (import/apply/rollback/save-template) require settings.manage
  // on the server; hide them from read-only viewers instead of 403-ing.
  const canManageTemplates = hasPermission(PERMISSIONS.SETTINGS_MANAGE);
  const needsDraftStatus = canManageTemplates && (exportOpen || saveTemplateOpen);
  const draftRevision = canManageTemplates ? draftStatus?.revision : undefined;
  useEffect(() => {
    if (!needsDraftStatus) {
      setDraftStatus(null);
      setExportSource('published');
      return;
    }
    let active = true;
    getDesignDraft().then(({ draft }) => {
      if (!active) return;
      setDraftStatus({ revision: draft?.revision });
      setExportSource(draft?.revision ? 'draft' : 'published');
    }).catch(() => {
      if (!active) return;
      setDraftStatus({ unavailable: true });
    });
    return () => { active = false; };
  }, [needsDraftStatus]);
  const onApplyTemplate = canManageTemplates ? (pkg) => {
    setPreviewPkg(null);
    setDetailPkg(null);
    setApplyPkg(pkg);
  } : undefined;

  // Close write dialogs the moment settings.manage is lost so a revoked admin
  // never keeps an open write surface. Export/preview/detail are read-only and
  // stay available.
  useEffect(() => {
    if (canManageTemplates) return;
    if (importOpen) setImportOpen(false);
    if (sourceValidationOpen) setSourceValidationOpen(false);
    if (applyPkg) setApplyPkg(null);
    if (saveTemplateOpen) setSaveTemplateOpen(false);
    setPendingReset(null);
    setPendingDeletion(null);
  }, [canManageTemplates, importOpen, sourceValidationOpen, applyPkg, saveTemplateOpen]);
  const [differences, setDifferences] = useState([]);
  const [favorites, setFavorites] = useState(() => readPreferences(FAVORITES_KEY));
  const [recentSlugs, setRecentSlugs] = useState(() => readPreferences(RECENT_KEY));
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [compareMode, setCompareMode] = useState(false);
  const [compareTemplates, setCompareTemplates] = useState([]);
  const [comparisonOpen, setComparisonOpen] = useState(false);

  // Toggle a theme as favorite
  const toggleFavorite = useCallback((slug) => {
    setFavorites((prev) => {
      const next = prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug];
      writePreferences(FAVORITES_KEY, next);
      return next;
    });
  }, []);

  // Track recently viewed when previewing
  const handlePreview = (pkg, key = pkg?.meta?.slug) => {
    if (key) setRecentSlugs((current) => {
      const next = [key, ...current.filter((entry) => entry !== key)].slice(0, 8);
      writePreferences(RECENT_KEY, next);
      return next;
    });
    setDetailPkg(null);
    setPreviewPkg(pkg);
  };

  const renderCompareSelection = (template) => {
    if (!compareMode) return null;
    const packageData = template.packageData || template;
    const id = templateKey(template);
    const selected = compareTemplates.some((entry) => entry.id === id);
    return (
      <FormControlLabel
        label={`Compare ${getMeta(template).name}`}
        control={
          <Checkbox
            checked={selected}
            disabled={!selected && compareTemplates.length === 2}
            onChange={(_, checked) => setCompareTemplates((current) => checked
              ? [...current, { id, packageData }]
              : current.filter((entry) => entry.id !== id))}
          />
        }
      />
    );
  };

  const fetchData = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const [builtin, library, history] = await Promise.all([
        themeService.getBuiltinThemes(),
        loadTemplateLibrary(),
        themeService.getActivations(),
      ]);
      setBuiltinThemes(builtin || []);
      setLibraryThemes(library);
      setActivations(history || []);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { fetchData(); }, []);

  useEffect(() => {
    if (!refreshSettings) return undefined;
    const refreshOnFocus = () => { void refreshSettings(); };
    window.addEventListener('focus', refreshOnFocus);
    return () => window.removeEventListener('focus', refreshOnFocus);
  }, [refreshSettings]);

  useEffect(() => {
    if (!settings || !activations.length) {
      setDifferences([]);
      return;
    }
    const activeActivation = activations.find(a => !a.rolledBackAt);
    if (!activeActivation || !activeActivation.afterSnapshot) {
      setDifferences([]);
      return;
    }

    const diffs = [];
    const after = activeActivation.afterSnapshot;
    for (const [group, keys] of Object.entries(after)) {
      if (typeof keys !== 'object' || keys === null) continue;
      for (const [key, originalValue] of Object.entries(keys)) {
        const currentValue = settings[group]?.[key];
        if (JSON.stringify(originalValue) !== JSON.stringify(currentValue)) {
          diffs.push({
            group,
            key,
            originalValue,
            currentValue,
          });
        }
      }
    }
    setDifferences(diffs);
  }, [settings, activations]);

  const handleApply = async (packageData, scopes, replaceDemoContent) => {
    setActionLoading(true);
    try {
      if (scopes.includes('dataSources')) {
        await themeService.applyTheme(packageData, scopes, replaceDemoContent);
        notify('Template and API data sources applied to the live store.', 'success');
        if (refreshSettings) await refreshSettings();
        fetchData();
      } else {
        await themeService.stageTheme(packageData, scopes, replaceDemoContent);
        notify('Template staged. Preview it in Store Designer before publishing.', 'success');
        navigate('/admin/store-designer');
      }
      setApplyPkg(null);
      setPreviewPkg(null);
    } catch (e) {
      notify(e.response?.data?.error?.message || e.response?.data?.message || 'Failed to prepare store template', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleImport = async (packageData) => {
    setActionLoading(true);
    try {
      await themeService.importTheme(packageData);
      notify('Template imported to your library.', 'success');
      setImportOpen(false);
      setTab(1);
      clearFilters();
      fetchData();
    } catch (e) {
      notify(e.response?.data?.message || 'Import failed', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const pkg = await (canManageTemplates && exportSource === 'draft'
        ? themeService.exportDraftTheme(draftRevision, exportOpts)
        : themeService.exportTheme(exportOpts));
      const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = (pkg.meta?.slug || 'store-template') + '-v' + (pkg.meta?.version || '1.0.0') + '.theme.json';
      a.click();
      URL.revokeObjectURL(url);
      setExportOpen(false);
      notify('Template exported', 'success');
    } catch (e) {
      notify(getApiErrorMessage(e, 'Export failed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleRollback = async (activationId) => {
    setActionLoading(true);
    try {
      const result = await themeService.rollbackTheme(activationId);
      const conflictCount = Array.isArray(result?.rollbackConflicts) ? result.rollbackConflicts.length : 0;
      const dataSourceConflicts = Array.isArray(result?.dataSourceRollbackConflicts)
        ? result.dataSourceRollbackConflicts
        : [];
      const totalConflictCount = conflictCount + dataSourceConflicts.length;
      if (totalConflictCount) {
        const sourceNames = dataSourceConflicts
          .map((conflict) => conflict.slug || conflict.key)
          .filter(Boolean)
          .slice(0, 2)
          .join(', ');
        const detail = [
          conflictCount ? `${conflictCount} newer setting${conflictCount === 1 ? '' : 's'}` : null,
          dataSourceConflicts.length
            ? `${dataSourceConflicts.length} dynamic source${dataSourceConflicts.length === 1 ? '' : 's'}${sourceNames ? ` (${sourceNames})` : ''}`
            : null,
        ].filter(Boolean).join(' and ');
        notify(`Rollback completed; preserved ${detail}.`, 'warning');
      } else {
        notify('Template install rolled back successfully.', 'success');
      }
      if (refreshSettings) await refreshSettings();
      await fetchData();
    } catch (e) {
      notify(e.response?.data?.message || 'Rollback failed', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const resetPublishedSettings = async () => {
    if (!canManageTemplates || !pendingReset?.length) return;
    setActionLoading(true);
    try {
      await updateSettings(pendingReset.map(({ group, key, originalValue }) => ({ group, key, value: originalValue })));
      setPendingReset(null);
      notify('Published settings restored to the installed template values.', 'success');
      await refreshSettings?.();
      await fetchData();
    } catch (error) {
      notify(getApiErrorMessage(error, 'Could not restore published settings.'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const requestDeleteTemplate = (template) => {
    setPendingDeletion({ id: template.id, key: templateKey(template), name: getMeta(template).name || 'Untitled template' });
    setDeleteError(null);
  };

  const deleteTemplate = async () => {
    if (!canManageTemplates || !pendingDeletion || deleting) return;
    const { id, key, name } = pendingDeletion;
    setDeleting(true);
    setDeleteError(null);
    try {
      await themeService.removeLibraryTheme(id);
      setLibraryThemes((current) => current.filter((template) => template.id !== id));
      setCompareTemplates((current) => current.filter((entry) => entry.id !== key));
      setFavorites((current) => {
        const next = current.filter((entry) => entry !== key);
        writePreferences(FAVORITES_KEY, next);
        return next;
      });
      setRecentSlugs((current) => {
        const next = current.filter((entry) => entry !== key);
        writePreferences(RECENT_KEY, next);
        return next;
      });
      setPendingDeletion(null);
      notify(`Deleted “${name}” from My Templates.`, 'success');
    } catch (error) {
      setDeleteError(getApiErrorMessage(error, 'Could not delete the saved template. Try again.'));
    } finally {
      setDeleting(false);
    }
  };

  const filterTemplates = (templates) => {
    const q = search.trim().toLowerCase();
    return templates.filter((template) => {
      const meta = getMeta(template);
      const templateCategory = meta.category || 'general';
      const matchesCategory = category === 'all' || templateCategory === category ||
        (meta.tags || []).some((tag) => tag.toLowerCase() === category);
      const matchesSearch = !q ||
        (meta.name || '').toLowerCase().includes(q) ||
        (meta.author || '').toLowerCase().includes(q) ||
        (meta.description || '').toLowerCase().includes(q) ||
        (meta.tags || []).some((tag) => tag.toLowerCase().includes(q));
      return matchesCategory && matchesSearch;
    });
  };

  const handleReactApply = async (theme) => {
    setActionLoading(true);
    try {
      const { draft, config } = await loadReactThemeDraft(theme, settings, true);
      let staged = draft;
      if (theme.components.preset) {
        const { draftSettings } = await getPresetPreview(theme.components.preset, true);
        if (!Array.isArray(draftSettings)) throw new Error('Restart the backend to use this template.');
        staged = { status: 'draft', payload: [...(draft?.payload || []), ...draftSettings] };
      }
      await saveDesignDraft(withReactThemeDraft(staged, theme, config), draft?.revision);
      setApplyPkg(null);
      setPreviewPkg(null);
      notify('Template staged. Preview it in Store Designer before publishing.', 'success');
      navigate('/admin/store-designer');
    } catch (error) {
      notify(getApiErrorMessage(error, 'Unable to use this template.'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const downloadSource = async (template) => {
    setDownloadingKey(templateKey(template));
    try {
      const { downloadReactTheme, saveSourceArchive } = await import('../../components/admin/themes/reactThemeSource');
      if (template.source === 'react-source') {
        saveSourceArchive(await themeService.downloadReactSource(template.id), `${getMeta(template).slug}-release-source.zip`);
      } else {
        await downloadReactTheme(template);
      }
    } catch (error) {
      notify(getApiErrorMessage(error, 'Unable to download React files.'), 'error');
    } finally {
      setDownloadingKey(null);
    }
  };

  const libraryTab = tab === 1;
  const builtins = [...registeredTemplates, ...builtinThemes];
  const publishedTemplateKey = getPublishedTemplateKey(settings, builtinThemes);
  const source = libraryTab ? libraryThemes : builtins;
  const showCatalogue = tab === 0 || libraryTab;
  const filtered = filterTemplates(source).filter((template) => !showFavoritesOnly || favorites.includes(templateKey(template)));
  const visibleTemplates = [...filtered].sort((a, b) => {
    if (sortBy === 'name') return (getMeta(a).name || '').localeCompare(getMeta(b).name || '');
    if (sortBy === 'recent') {
      const rank = (item) => {
        const index = recentSlugs.indexOf(templateKey(item));
        return index < 0 ? recentSlugs.length : index;
      };
      return rank(a) - rank(b);
    }
    if (sortBy === 'sections') return ((b.packageData || b).layout?.homepageSections?.length || 0)
      - ((a.packageData || a).layout?.homepageSections?.length || 0);
    return 0;
  });
  const clearFilters = () => {
    setSearch('');
    setCategory('all');
    setShowFavoritesOnly(false);
  };
  const activeActivation = activations.find(a => !a.rolledBackAt);
  const groupedDiffs = differences.reduce((acc, diff) => {
    if (!acc[diff.group]) acc[diff.group] = [];
    acc[diff.group].push(diff);
    return acc;
  }, {});

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}><CircularProgress /></Box>;
  }

  return (
    <Box sx={{ px: { xs: 1, md: 3 }, py: { xs: 2, md: 3 }, maxWidth: 1540, mx: 'auto', minWidth: 0 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} gap={2} alignItems={{ xs: 'flex-start', md: 'center' }} justifyContent="space-between" sx={{ mb: 2.5 }}>
        <Box>
          <Stack direction="row" spacing={0.25} alignItems="center">
            <Typography variant="h4" component="h1" fontWeight={800} sx={{ fontSize: { xs: '1.6rem', md: '2rem' } }}>Store Templates</Typography>
            <TemplateAuthoringHelp />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
            Choose a starting design for your storefront. Preview it, customize a draft, then publish when it’s ready.
          </Typography>
        </Box>
        {canManageTemplates && <Button component={RouterLink} to="/admin/store-designer" variant="contained" sx={{ flexShrink: 0 }}>Open Store Designer</Button>}
      </Stack>

      <Tabs value={tab} variant="scrollable" allowScrollButtonsMobile aria-label="Store template library"
        onChange={(_, value) => { setTab(value); clearFilters(); }} sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tab label={'Built-in Templates (' + builtins.length + ')'} />
        <Tab label={'My Templates (' + libraryThemes.length + ')'} />
        <Tab label="Install history" />
        <Tab label="Drafts & live changes" />
      </Tabs>

      {loadError && <Alert severity="error" sx={{ mb: 2 }} action={<Button onClick={fetchData} color="inherit">Retry</Button>}>
        Store templates could not be loaded.
      </Alert>}

      {showCatalogue && (
        <>
          <Stack direction="row" useFlexGap flexWrap="wrap" gap={1} sx={{ mb: 2 }}>
            {canManageTemplates && <Button startIcon={<FileUploadIcon />} onClick={() => setImportOpen(true)}>Import Template</Button>}
            {canManageTemplates && <Button startIcon={<FileUploadIcon />} onClick={() => setSourceValidationOpen(true)}>Validate React project</Button>}
            <Button startIcon={<FileDownloadIcon />} onClick={() => setExportOpen(true)}>Export Current</Button>
            {canManageTemplates && <Button onClick={() => setSaveTemplateOpen(true)}>Save as Template</Button>}
          </Stack>
          {!loadError && source.length > 0 && (
            <Paper variant="outlined" sx={{ p: 1.5, mb: 2.5, borderRadius: 2 }}>
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(140px, 2fr) repeat(2, minmax(115px, 1fr))' }, gap: 1.25 }}>
                <TextField size="small" label="Search templates" placeholder="Name or industry" value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }} />
                <TextField select size="small" label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
                  {CATEGORIES.map((item) => <MenuItem key={item.value} value={item.value}>{item.value === 'all' ? 'All categories' : item.label}</MenuItem>)}
                </TextField>
                <TextField select size="small" label="Sort by" value={sortBy} onChange={(event) => setSortBy(event.target.value)}>
                  <MenuItem value="featured">Default order</MenuItem><MenuItem value="name">Name</MenuItem>
                  <MenuItem value="recent">Recently previewed</MenuItem><MenuItem value="sections">Most sections</MenuItem>
                </TextField>
              </Box>
              <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center" sx={{ mt: 1.25 }}>
                <Button size="small" aria-pressed={showFavoritesOnly}
                  startIcon={showFavoritesOnly ? <FavoriteIcon /> : <FavoriteBorderIcon />}
                  variant={showFavoritesOnly ? 'outlined' : 'text'} onClick={() => setShowFavoritesOnly((value) => !value)}>Favorites</Button>
                <Button size="small" aria-pressed={compareMode} startIcon={<CompareArrowsIcon />} variant={compareMode ? 'outlined' : 'text'}
                  onClick={() => { setCompareMode(!compareMode); if (compareMode) setCompareTemplates([]); }}>Compare templates</Button>
                <Typography variant="body2" color="text.secondary" aria-live="polite" sx={{ ml: { sm: 'auto' } }}>
                  {visibleTemplates.length} {visibleTemplates.length === 1 ? 'template' : 'templates'}
                </Typography>
              </Stack>
            </Paper>
          )}
          {compareMode && (source.length > 0 || compareTemplates.length > 0) && (
            <Alert severity="info" sx={{ mb: 2, flexWrap: 'wrap' }} action={<Stack direction="row" gap={0.75} flexWrap="wrap">
              <Button size="small" disabled={!compareTemplates.length} onClick={() => setCompareTemplates([])}>Clear selection</Button>
              <Button variant="outlined" size="small" disabled={compareTemplates.length !== 2}
                onClick={() => setComparisonOpen(true)}>Compare selected</Button>
            </Stack>}>
              Select two templates to see them side by side. {compareTemplates.length} of 2 selected.
            </Alert>
          )}
          {visibleTemplates.length > 0 ? (
            <Grid container spacing={2.5} alignItems="stretch">
              {visibleTemplates.map((template) => {
                const key = templateKey(template);
                const sourceOnly = template.source === 'react-source';
                return <Grid item xs={12} sm={6} lg={4} key={key}>
                  <ThemeCard theme={template} onPreview={sourceOnly ? undefined : (pkg) => handlePreview(pkg, key)} onApply={sourceOnly ? undefined : onApplyTemplate}
                    onDetail={sourceOnly ? undefined : setDetailPkg} isFavorite={favorites.includes(key)} onToggleFavorite={() => toggleFavorite(key)}
                    onDelete={libraryTab && canManageTemplates && template.id && template.source !== 'builtin'
                      ? () => requestDeleteTemplate(template) : undefined}
                    onDownload={() => downloadSource(template)} downloadBusy={downloadingKey !== null}
                    downloading={downloadingKey === key}
                    published={key === publishedTemplateKey}
                    compareControl={sourceOnly ? undefined : renderCompareSelection(template)} />
                </Grid>;
              })}
            </Grid>
          ) : !loadError && (
            <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 }, textAlign: 'center' }}>
              <Typography variant="h6" component="h2">{source.length ? 'No matching templates' : libraryTab ? 'No saved templates yet' : 'No built-in templates available'}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ my: 1 }}>
                {source.length ? 'Try another search or clear your filters.' : libraryTab ? 'Save your design as a template or import a template file.' : 'Try reloading the template library.'}
              </Typography>
              {source.length > 0 && <Button onClick={clearFilters}>Clear filters</Button>}
              {!source.length && libraryTab && canManageTemplates && <Button onClick={() => setSaveTemplateOpen(true)}>Save as Template</Button>}
              {!source.length && !libraryTab && <Button onClick={fetchData}>Reload templates</Button>}
            </Paper>
          )}
        </>
      )}

      {tab === 2 && (
        <ThemeHistoryPanel activations={activations} onRollback={canManageTemplates ? handleRollback : undefined} loading={actionLoading} />
      )}

      {tab === 3 && (
        <Box>
          {canManageTemplates && <NamedDraftsPanel />}
          {!activeActivation ? (
            <Paper variant="outlined" sx={{ p: 4, borderRadius: 3, textAlign: 'center', color: 'text.secondary' }}>
              <Typography variant="h6" fontWeight={600} gutterBottom>
                No live install to compare
              </Typography>
              <Typography variant="body2">
                This comparison is available for templates applied directly to the live store.
              </Typography>
            </Paper>
          ) : (
            <Box>
              <Paper variant="outlined" sx={{ p: 3, borderRadius: 3, mb: 3 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
                  <Box>
                    <Typography variant="h6" fontWeight={850}>
                      Live install: {activeActivation.themeName}
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                      Applied: {new Date(activeActivation.createdAt).toLocaleString()} • Scope: {activeActivation.appliedScopes?.join(', ')}
                    </Typography>
                  </Box>
                  <Stack direction="row" spacing={1.5}>
                    <Button
                      variant="outlined"
                      onClick={() => setExportOpen(true)}
                    >
                      Export Custom Package
                    </Button>
                    {canManageTemplates && (
                      <Button
                        variant="outlined"
                        onClick={() => setSaveTemplateOpen(true)}
                        disabled={differences.length === 0}
                      >
                        Save as Custom Theme
                      </Button>
                    )}
                    {canManageTemplates && (
                      <Button
                        variant="contained"
                        color="warning"
                        onClick={() => setPendingReset(differences)}
                        disabled={differences.length === 0 || actionLoading}
                      >
                        Restore published settings
                      </Button>
                    )}
                  </Stack>
                </Box>
              </Paper>

              {differences.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 4, borderRadius: 3, textAlign: 'center', color: 'success.main', bgcolor: 'success.lightest' }}>
                  <Typography variant="h6" fontWeight={600} gutterBottom>
                    Published settings match the install
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    There are no changes to the settings included in this install.
                  </Typography>
                </Paper>
              ) : (
                <Grid container spacing={3}>
                  <Grid item xs={12}>
                    <Typography variant="subtitle1" fontWeight={800} sx={{ mb: 2 }}>
                      Modified Settings ({differences.length})
                    </Typography>
                    <Stack spacing={3.5}>
                      {Object.entries(groupedDiffs).map(([group, diffList]) => (
                        <Box key={group}>
                          <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
                            <Box sx={{ bgcolor: 'action.hover', px: 2.5, py: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid', borderColor: 'divider' }}>
                              <Typography variant="subtitle2" fontWeight={800} color="text.primary">
                                {group.toUpperCase()} SETTINGS ({diffList.length})
                              </Typography>
                              {canManageTemplates && (
                                <Button
                                  size="small"
                                  color="warning"
                                  onClick={() => setPendingReset(diffList)}
                                  disabled={actionLoading}
                                >
                                  Restore group
                                </Button>
                              )}
                            </Box>
                            <Box>
                              {diffList.map((diff, index) => (
                                <Box
                                  key={`${diff.group}-${diff.key}`}
                                  sx={{
                                    p: 2.5,
                                    borderBottom: index < diffList.length - 1 ? '1px solid' : 'none',
                                    borderColor: 'divider',
                                    display: 'grid',
                                    gridTemplateColumns: { xs: '1fr', md: '2.5fr 2fr 2fr 1fr' },
                                    gap: 2,
                                    alignItems: 'center',
                                  }}
                                >
                                  <Box>
                                    <Typography variant="subtitle2" fontWeight={600}>
                                      {formatSettingLabel(diff.group, diff.key)}
                                    </Typography>
                                    <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>
                                      {diff.group}.{diff.key}
                                    </Typography>
                                  </Box>
                                  <Box>
                                    <Typography variant="caption" color="text.secondary" display="block">Original Theme:</Typography>
                                    {renderValue(diff.originalValue)}
                                  </Box>
                                  <Box>
                                    <Typography variant="caption" color="text.secondary" display="block">Current Edited:</Typography>
                                    {renderValue(diff.currentValue)}
                                  </Box>
                                  <Box sx={{ textAlign: 'right' }}>
                                    {canManageTemplates && (
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        color="warning"
                                        onClick={() => setPendingReset([diff])}
                                        disabled={actionLoading}
                                      >
                                        Reset
                                      </Button>
                                    )}
                                  </Box>
                                  {diff.group === 'homepage' && diff.key === 'sections'
                                    && <SectionChanges original={diff.originalValue} current={diff.currentValue} />}
                                </Box>
                              ))}
                            </Box>
                          </Paper>
                        </Box>
                      ))}
                    </Stack>
                  </Grid>
                </Grid>
              )}
            </Box>
          )}
        </Box>
      )}

      {canManageTemplates && <Dialog open={Boolean(pendingDeletion)} maxWidth="xs" fullWidth
        onClose={() => !deleting && setPendingDeletion(null)} aria-labelledby="delete-saved-template" aria-describedby="delete-saved-template-description">
        <DialogTitle id="delete-saved-template">Delete saved template?</DialogTitle>
        <DialogContent>
          <Typography id="delete-saved-template-description" sx={{ overflowWrap: 'anywhere' }}>
            Permanently remove <strong>{pendingDeletion?.name}</strong> from My Templates.
          </Typography>
          {deleteError && <Alert severity="error" sx={{ mt: 2 }}>{deleteError}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingDeletion(null)} disabled={deleting} autoFocus>Cancel</Button>
          <Button variant="contained" color="error" onClick={deleteTemplate} disabled={deleting || !pendingDeletion}>
            {deleting ? 'Deleting…' : 'Delete template'}
          </Button>
        </DialogActions>
      </Dialog>}
      <Dialog open={canManageTemplates && Boolean(pendingReset)} maxWidth="xs" fullWidth
        onClose={() => !actionLoading && setPendingReset(null)} aria-labelledby="restore-template-settings">
        <DialogTitle id="restore-template-settings">Restore published settings?</DialogTitle>
        <DialogContent>
          <Typography>This replaces {pendingReset?.length || 0} live settings with the installed template values immediately.</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingReset(null)} disabled={actionLoading}>Cancel</Button>
          <Button color="warning" variant="contained" onClick={resetPublishedSettings} disabled={actionLoading}>Restore live settings</Button>
        </DialogActions>
      </Dialog>
      {comparisonOpen && compareTemplates.length === 2 && (
        <ThemePreviewModal
          open
          onClose={() => setComparisonOpen(false)}
          packageData={compareTemplates[0].packageData}
          comparisonPackage={compareTemplates[1].packageData}
        />
      )}
      <ThemePreviewModal open={!!previewPkg} onClose={() => setPreviewPkg(null)} packageData={previewPkg} onApply={importOpen ? undefined : onApplyTemplate} />
      <ThemeApplyDialog open={!!applyPkg} onClose={() => setApplyPkg(null)} packageData={applyPkg}
        onConfirm={(pkg, ...args) => pkg.reactTheme ? handleReactApply(pkg.reactTheme) : handleApply(pkg, ...args)} loading={actionLoading} />
      {importOpen && <ThemeImportDialog open={!previewPkg} onClose={() => setImportOpen(false)} onImport={handleImport} onPreview={handlePreview} loading={actionLoading} />}
      {canManageTemplates && sourceValidationOpen && <ReactSourceValidationDialog onClose={() => setSourceValidationOpen(false)} />}
      <ThemeDetailModal open={!!detailPkg} onClose={() => setDetailPkg(null)} packageData={detailPkg} onPreview={handlePreview} onApply={onApplyTemplate} />
      {canManageTemplates && saveTemplateOpen && draftStatus && <SaveAsTemplateDialog open draftRevision={draftRevision} allowSourceChoice publishedOnly={!draftRevision}
        onClose={() => setSaveTemplateOpen(false)} onSaved={() => { notify('Template saved to library', 'success'); setTab(1); clearFilters(); fetchData(); }} />}
      <Dialog open={canManageTemplates && saveTemplateOpen && !draftStatus} onClose={() => setSaveTemplateOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Save as template</DialogTitle>
        <DialogContent><Stack direction="row" alignItems="center" spacing={1.25} role="status"><CircularProgress size={20} /><Typography>Checking for a saved draft…</Typography></Stack></DialogContent>
        <DialogActions><Button onClick={() => setSaveTemplateOpen(false)}>Cancel</Button></DialogActions>
      </Dialog>

      <Dialog open={exportOpen} onClose={exporting ? undefined : () => setExportOpen(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Export Current Store Template</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Choose how much of the current store configuration should be included in the exported .theme.json file. Advanced custom code, payments, shipping, credentials, and private settings are never exported.
          </Typography>
          <Stack spacing={1}>
            {needsDraftStatus && !draftStatus && <Typography role="status">Checking for a saved design draft…</Typography>}
            {draftStatus?.unavailable && <Typography color="warning.main">Draft lookup failed. Only the published design is available to export.</Typography>}
            {draftRevision && <TextField select size="small" label="Export source" value={exportSource}
              disabled={exporting} onChange={(event) => setExportSource(event.target.value)}>
              <MenuItem value="draft">Saved design draft</MenuItem>
              <MenuItem value="published">Published design</MenuItem>
            </TextField>}
            <FormControlLabel
              control={
                <Checkbox
                  checked={exportOpts.includeHomepageSections}
                  onChange={(e) => setExportOpts((current) => ({ ...current, includeHomepageSections: e.target.checked }))}
                />
              }
              label="Include homepage section structure"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={exportOpts.includeDemoContent}
                  onChange={(e) => setExportOpts((current) => ({ ...current, includeDemoContent: e.target.checked }))}
                />
              }
              label="Include demo content: hero slides, banners, value props, announcement text"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={exportOpts.includeComponentStyles}
                  onChange={(e) => setExportOpts((current) => ({ ...current, includeComponentStyles: e.target.checked }))}
                />
              }
              label="Include card/component styles: product, category, promo, brand, trust cards"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={exportOpts.includeSectionPresets}
                  onChange={(e) => setExportOpts((current) => ({ ...current, includeSectionPresets: e.target.checked }))}
                />
              }
              label="Include reusable section presets for the composer"
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button disabled={exporting} onClick={() => setExportOpen(false)}>Cancel</Button>
          <Button variant="contained" startIcon={<FileDownloadIcon />} onClick={handleExport}
            disabled={exporting || (needsDraftStatus && !draftStatus)}>Export Template</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default ThemeGalleryPage;
