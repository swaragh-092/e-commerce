import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ThemeGalleryPage from '../../../pages/admin/ThemeGalleryPage';
import { SettingsContext } from '../../../context/ThemeContext';
import { reactThemes } from '../../../storefront/themes/registry';
import { PERMISSIONS } from '../../../utils/permissions';

const perms = vi.hoisted(() => ({ current: {} }));
const notify = vi.hoisted(() => vi.fn());

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    hasPermission: (permission) => Boolean(perms.current[permission]),
  }),
}));

vi.mock('../../../services/themeService', () => ({
  default: {
    getBuiltinThemes: vi.fn(),
    getLibraryThemes: vi.fn(),
    getActivations: vi.fn(),
    previewTheme: vi.fn(),
    exportDraftTheme: vi.fn(),
    exportTheme: vi.fn(),
    removeLibraryTheme: vi.fn(),
    validateReactSource: vi.fn(),
  },
}));

vi.mock('../../../services/adminService', () => ({ updateSettings: vi.fn() }));
vi.mock('../../../services/settingsService', () => ({ getDesignDraft: vi.fn(), getNamedDesignDrafts: vi.fn().mockResolvedValue([]) }));

vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify }) }));
vi.mock('../../../context/ThemeContext', async () => ({ SettingsContext: (await import('react')).createContext(null) }));

// Keep the gallery and its controls real while isolating unrelated dialogs.
vi.mock('../../../components/admin/themes/ThemePreviewModal', () => ({ default: () => null }));
vi.mock('../../../components/admin/themes/ThemeDetailModal', () => ({ default: () => null }));
vi.mock('../../../components/admin/themes/ThemeHistoryPanel', () => ({ default: () => null }));
vi.mock('../../../components/admin/themes/ThemeApplyDialog', () => ({
  default: ({ open, packageData }) => (open ? <div role="dialog" aria-label={`Use ${packageData.meta?.name || 'template'}`}>apply-dialog-open</div> : null),
}));
vi.mock('../../../components/admin/themes/ThemeImportDialog', () => ({
  default: ({ open }) => (open ? <div>import-dialog-open</div> : null),
}));
vi.mock('../../../components/admin/themes/SaveAsTemplateDialog', () => ({
  default: ({ open }) => (open ? <div>save-template-dialog-open</div> : null),
}));

const themeService = await import('../../../services/themeService').then((m) => m.default);
const { getDesignDraft } = await import('../../../services/settingsService');

const BUILTIN = { id: 't1', meta: { slug: 'aurora', name: 'Aurora' } };
const BUILTIN_TAB = { name: `Built-in Templates (${1 + reactThemes.length})` };
const SAVED_TEMPLATE = { id: 'saved-1', packageData: { meta: { slug: 'testing', name: 'testing' } } };
const ACTIVE_ACTIVATION = {
  id: 'a1',
  themeName: 'Aurora',
  rolledBackAt: null,
  createdAt: new Date().toISOString(),
  appliedScopes: ['theme'],
  afterSnapshot: {},
};

const grant = (manage = true) => ({
  [PERMISSIONS.SETTINGS_READ]: true,
  [PERMISSIONS.SETTINGS_MANAGE]: manage,
});

describe('ThemeGalleryPage permission gating', () => {
  afterEach(() => vi.unstubAllGlobals());

  beforeEach(() => {
    vi.clearAllMocks();
    perms.current = grant(true);
    themeService.getBuiltinThemes.mockResolvedValue([BUILTIN]);
    themeService.getLibraryThemes.mockResolvedValue([]);
    themeService.getActivations.mockResolvedValue([ACTIVE_ACTIVATION]);
    themeService.removeLibraryTheme.mockResolvedValue({ success: true });
    getDesignDraft.mockResolvedValue({ draft: null });
  });

  it('hides filters for an empty saved library and keeps built-in filters available', async () => {
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    const saved = await screen.findByRole('tab', { name: 'My Templates (0)' });
    fireEvent.click(saved);
    expect(screen.queryByLabelText('Search templates')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Sort by')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Favorites' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', BUILTIN_TAB));
    expect(screen.getByLabelText('Search templates')).toBeInTheDocument();
    expect(screen.getByLabelText('Sort by')).toBeInTheDocument();
  });

  it('opens the built-in template authoring guide for read-only viewers', async () => {
    perms.current = grant(false);
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'How to create a built-in template' }));

    const guide = within(screen.getByRole('dialog', { name: 'Create a built-in template' }));
    expect(guide.getByRole('heading', { name: 'React theme' })).toBeVisible();
    expect(guide.getByRole('heading', { name: 'JSON layout package' })).toBeVisible();
    fireEvent.click(guide.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lists the React template with other built-ins and offers developer source downloads', async () => {
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await screen.findByRole('tab', BUILTIN_TAB);
    expect(screen.queryByRole('tab', { name: 'React Themes' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Aster Vale Watches' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Download React files for Aster Vale Watches' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download React files for The Spray Theory' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Download React files for Aurora' })).toBeEnabled();

    fireEvent.change(screen.getByRole('textbox', { name: 'Search templates' }), { target: { value: 'aster vale' } });
    expect(screen.getByRole('heading', { name: 'Aster Vale Watches' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Aurora' })).not.toBeInTheDocument();

    const card = screen.getByRole('heading', { name: 'Aster Vale Watches' }).closest('.MuiCard-root');
    fireEvent.click(within(card).getByRole('button', { name: 'Use template' }));
    expect(screen.getByRole('dialog', { name: 'Use Aster Vale Watches' })).toBeVisible();
  });

  it.each([
    [200, 'text/html; charset=utf-8', '<!doctype html>'],
    [404, 'text/plain', 'Not found'],
  ])('offers recovery when an old workshop URL returns HTTP %i with %s', async (status, contentType, body) => {
    themeService.getBuiltinThemes.mockResolvedValue([{ meta: { slug: 'orbi-seeds', name: 'Orbi Seeds' } }]);
    themeService.previewTheme.mockResolvedValue({ draftSettings: [] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, {
      status, headers: { 'Content-Type': contentType },
    })));

    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    const button = await screen.findByRole('button', { name: 'Download React files for Orbi Seeds' });
    fireEvent.click(button);

    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/refresh the page/i), 'error'));
    expect(button).toBeEnabled();
  });

  it('marks an existing built-in layout from the live route and shell even with customized content', async () => {
    const storefrontDesign = { schemaVersion: 1, routes: { home: 'seed-home' }, shell: { header: 'seed-header', footer: 'seed-footer' } };
    themeService.getBuiltinThemes.mockResolvedValue([
      { meta: { slug: 'orbi-seeds', name: 'Orbi Seeds' }, storefrontDesign },
      { meta: { slug: 'other', name: 'Other layout' }, storefrontDesign: { ...storefrontDesign, shell: { header: 'other-header' } } },
    ]);
    const settings = { storefrontDesign: { document: { ...storefrontDesign, styles: { primaryColor: '#112233' } } } };
    render(<MemoryRouter><SettingsContext.Provider value={{ settings }}><ThemeGalleryPage /></SettingsContext.Provider></MemoryRouter>);

    const card = (await screen.findByRole('heading', { name: 'Orbi Seeds' })).closest('.MuiCard-root');
    expect(within(card).getByText('Published')).toBeVisible();
    expect(screen.getAllByText('Published', { exact: true })).toHaveLength(1);
  });

  it('keeps the published React theme when a prior layout package is present and marks library packages by ID', async () => {
    themeService.getLibraryThemes.mockResolvedValue([SAVED_TEMPLATE]);
    const templateSource = { kind: 'library', slug: 'testing', packageId: SAVED_TEMPLATE.id };
    const refreshSettings = vi.fn().mockResolvedValue(undefined);
    const gallery = (storefrontDesign) => <MemoryRouter><SettingsContext.Provider value={{ settings: { storefrontDesign }, refreshSettings }}>
      <ThemeGalleryPage />
    </SettingsContext.Provider></MemoryRouter>;
    const { rerender } = render(gallery({ templateSource, reactTheme: 'the-spray-theory' }));
    const reactCard = (await screen.findByRole('heading', { name: 'The Spray Theory' })).closest('.MuiCard-root');
    expect(within(reactCard).getByText('Published')).toBeVisible();
    fireEvent(window, new Event('focus'));
    expect(refreshSettings).toHaveBeenCalledOnce();

    rerender(gallery({ templateSource }));
    expect(within(reactCard).queryByText('Published')).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('tab', { name: 'My Templates (1)' }));
    const libraryCard = (await screen.findByRole('heading', { name: 'testing' })).closest('.MuiCard-root');
    expect(within(libraryCard).getByText('Published')).toBeVisible();
  });

  it('reports failed validation and accepts a corrected ZIP without adding a template', async () => {
    themeService.validateReactSource
      .mockRejectedValueOnce({ response: { data: { message: 'index.jsx:2:4 — Cannot find "./Header".' } } })
      .mockResolvedValueOnce({ valid: true, name: 'Test Theme', themeId: 'test-theme' });
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    const libraryTab = await screen.findByRole('tab', { name: 'My Templates (0)' });
    fireEvent.click(screen.getByRole('button', { name: 'Validate React project' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Validate React project' }));
    const zip = dialog.getByLabelText('React project ZIP');
    const validate = dialog.getByRole('button', { name: 'Validate ZIP' });
    expect(validate).toBeDisabled();
    fireEvent.change(zip, { target: { files: [new File(['bad'], 'bad.zip')] } });
    fireEvent.click(validate);
    expect(await dialog.findByRole('alert')).toHaveTextContent(/Cannot find ".\/Header"/);

    const corrected = new File(['fixed'], 'fixed.zip');
    fireEvent.change(zip, { target: { files: [corrected] } });
    expect(dialog.queryByRole('alert')).toBeNull();
    fireEvent.click(validate);
    expect(await dialog.findByRole('status')).toHaveTextContent('Test Theme passed validation.');
    expect(themeService.validateReactSource).toHaveBeenLastCalledWith(corrected);
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));
    expect(libraryTab).toHaveTextContent('My Templates (0)');
    expect(themeService.getLibraryThemes).toHaveBeenCalledOnce();
  });

  it('hides the React validator from a read-only viewer', async () => {
    perms.current = grant(false);
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await screen.findByRole('tab', BUILTIN_TAB);
    expect(screen.queryByRole('button', { name: 'Validate React project' })).not.toBeInTheDocument();
  });

  it('defaults Export Current to the saved draft revision for a settings manager', async () => {
    getDesignDraft.mockResolvedValue({ draft: { revision: 12 } });
    themeService.exportDraftTheme.mockRejectedValue(new Error('Download unavailable in this test'));
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Export Current' }));
    expect(await screen.findByText('Saved design draft')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Export Template' }));
    await waitFor(() => expect(themeService.exportDraftTheme).toHaveBeenCalledWith(12, expect.any(Object)));
    expect(themeService.exportTheme).not.toHaveBeenCalled();
  });

  it('shows the draft-tab write controls to a settings manager', async () => {
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Drafts & live changes/ })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Drafts & live changes/ }));
    expect(await screen.findByText('Save as Custom Theme')).toBeInTheDocument();
    expect(screen.getByText('Restore published settings')).toBeInTheDocument();
    expect(screen.getByText('Export Custom Package')).toBeInTheDocument();
  });

  it('hides the draft-tab write controls from a read-only viewer', async () => {
    perms.current = grant(false);
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('tab', { name: /Drafts & live changes/ })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Drafts & live changes/ }));
    expect(await screen.findByText('Export Custom Package')).toBeInTheDocument();
    expect(screen.queryByText('Save as Custom Theme')).not.toBeInTheDocument();
    expect(screen.queryByText('Restore published settings')).not.toBeInTheDocument();
  });

  it('closes the import dialog when settings.manage is revoked', async () => {
    const { rerender } = render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('button', { name: /Import Template/ })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Import Template/ }));
    expect(await screen.findByText('import-dialog-open')).toBeInTheDocument();

    perms.current = grant(false);
    rerender(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('import-dialog-open')).not.toBeInTheDocument());
  });

  it('closes the apply dialog when settings.manage is revoked', async () => {
    const { rerender } = render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    const card = (await screen.findByRole('heading', { name: 'Aurora' })).closest('.MuiCard-root');
    fireEvent.click(within(card).getByRole('button', { name: 'Use template' }));
    expect(await screen.findByText('apply-dialog-open')).toBeInTheDocument();

    perms.current = grant(false);
    rerender(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('apply-dialog-open')).not.toBeInTheDocument());
  });

  it('closes the save-template dialog when settings.manage is revoked', async () => {
    const { rerender } = render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole('button', { name: /Save as Template/ })).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Save as Template/ }));
    expect(await screen.findByText('save-template-dialog-open')).toBeInTheDocument();

    perms.current = grant(false);
    rerender(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    await waitFor(() => expect(screen.queryByText('save-template-dialog-open')).not.toBeInTheDocument());
  });

  it('confirms deletion by name and updates the saved library count', async () => {
    themeService.getLibraryThemes.mockResolvedValue({ themes: [SAVED_TEMPLATE] });
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    const savedTab = await screen.findByRole('tab', { name: 'My Templates (1)' });
    expect(screen.queryByRole('button', { name: 'Delete Aurora' })).not.toBeInTheDocument();
    fireEvent.click(savedTab);
    fireEvent.click(screen.getByRole('button', { name: 'Delete testing' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete saved template?' }));
    expect(dialog.getByText('testing', { exact: true })).toBeVisible();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(themeService.removeLibraryTheme).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Delete saved template?' })).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Delete testing' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete template', exact: true }));
    expect(themeService.removeLibraryTheme).toHaveBeenCalledOnce();
    expect(themeService.removeLibraryTheme).toHaveBeenCalledWith(SAVED_TEMPLATE.id);
    expect(await screen.findByRole('tab', { name: 'My Templates (0)' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'testing' })).not.toBeInTheDocument();
  });

  it('shows a failed delete in the dialog and lets the manager retry', async () => {
    themeService.getLibraryThemes.mockResolvedValue({ themes: [SAVED_TEMPLATE] });
    themeService.removeLibraryTheme.mockRejectedValueOnce(new Error('Offline'));
    render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('tab', { name: 'My Templates (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete testing' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete saved template?' }));
    const confirm = dialog.getByRole('button', { name: 'Delete template' });
    fireEvent.click(confirm);
    expect(await dialog.findByRole('alert')).toBeVisible();
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(await screen.findByRole('heading', { name: 'No saved templates yet' })).toBeVisible();
  });

  it('hides saved-template deletion after manage access is revoked', async () => {
    themeService.getLibraryThemes.mockResolvedValue({ themes: [SAVED_TEMPLATE] });
    const { rerender } = render(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('tab', { name: 'My Templates (1)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete testing' }));
    perms.current = grant(false);
    rerender(<MemoryRouter><ThemeGalleryPage /></MemoryRouter>);
    expect(screen.queryByRole('button', { name: 'Delete testing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Delete saved template?' })).not.toBeInTheDocument();
    expect(themeService.removeLibraryTheme).not.toHaveBeenCalled();
  });
});
