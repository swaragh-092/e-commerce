import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import manifest from '../../../../shared/react-storefront-themes.json';
import { createThemeConfig, getReactTheme, reactThemes, themePreviewSettings } from '../../storefront/themes/registry';
import { applyReactThemeDraft, withReactThemeDraft } from '../../components/admin/themes/reactThemeDraft';

describe('React storefront theme contract', () => {
  it('includes the same registered definitions and assets on the client and backend', () => {
    expect(reactThemes.map(theme => theme.id)).toEqual(manifest.themes.map(theme => theme.id));
    for (const theme of reactThemes) {
      expect(theme.asset(theme.thumbnail)).toBeTruthy();
      const { components, asset, ...definition } = theme;
      const { assets, ...generated } = manifest.themes.find(item => item.id === theme.id);
      expect(definition).toEqual(generated);
      for (const name of assets) expect(asset(name)).toBeTruthy();
      for (const type of Object.keys(theme.sections || {})) expect(typeof components.sections?.[type]).toBe('function');
    }
  });

  it('leaves uninstalled themes to the existing storefront', () => {
    expect(getReactTheme({ storefrontDesign: { reactTheme: 'unavailable-theme' } })).toBeUndefined();
  });

  it('assembles a draft without removing unrelated values and previews it independently of live state', () => {
    const theme = reactThemes.find(item => item.id === 'aster-vale');
    const config = createThemeConfig(theme, { regions: { home: [], footer: [] } });
    expect(config.regions.footer).toEqual([]);
    const live = { storefrontDesign: { document: { schemaVersion: 1 } } };
    const nav = { group: 'nav', key: 'showCart', operation: 'upsert', value: false };
    const payload = withReactThemeDraft({ status: 'draft', payload: [nav] }, theme, config);
    expect(payload).toContain(nav);
    const preview = themePreviewSettings(live, theme, config);
    expect(getReactTheme(preview)).toBe(theme);
    expect(getReactTheme(live)).toBeUndefined();
    expect(applyReactThemeDraft(live.storefrontDesign, { status: 'draft', payload })).toEqual(preview.storefrontDesign);
  });

  it.each(reactThemes.flatMap(theme => {
    if (!theme.components.ProductPage) return [];
    const settings = createThemeConfig(theme).settings;
    const options = Object.entries(theme.fields || {}).filter(([, field]) => field.type === 'select');
    return [{ theme, settings }, ...options.flatMap(([key, field]) => field.values.map(option => ({ theme, settings: { ...settings, [key]: option } })))];
  }))('includes the app purchase and gallery controls in $theme.id', ({ theme, settings }) => {
    const ProductPage = theme.components.ProductPage;
    const output = renderToStaticMarkup(<ProductPage settings={settings} product={{ id: 'test' }} slots={{
      purchase: <button>Shared Buy Now</button>, gallery: <button>Shared gallery</button>,
    }} />);
    expect(output).toContain('Shared Buy Now');
    expect(output).toContain('Shared gallery');
  });

  it.each(reactThemes.filter(theme => theme.components.Header))('includes app navigation controls in $id', theme => {
    const Header = theme.components.Header;
    const output = renderToStaticMarkup(<MemoryRouter><Header settings={createThemeConfig(theme).settings}
      categories={[]} slots={{ actions: <button>Shared search</button> }} /></MemoryRouter>);
    expect(output).toContain('Shared search');
  });
});
