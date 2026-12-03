import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import manifest from '../../../../shared/react-storefront-themes.json';
import { createThemeConfig, getReactTheme, reactThemes, themePreviewSettings } from '../../storefront/themes/registry';
import { applyReactThemeDraft, withReactThemeDraft } from '../../components/admin/themes/reactThemeDraft';
import { CartContext } from '../../context/CartContext';
import { SettingsContext } from '../../context/ThemeContext';
import { collectionCategory, productInfo } from '../../storefront/themes/the-spray-theory/components/catalogue';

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
    const saved = applyReactThemeDraft(live.storefrontDesign, { status: 'draft', payload });
    expect(saved.reactTheme).toBe(preview.storefrontDesign.reactTheme);
    expect(createThemeConfig(theme, saved['reactTheme:aster-vale'])).toEqual(config);
  });

  it('sends only customized fields so newly added defaults can render without a server schema change', () => {
    const theme = reactThemes.find(item => item.id === 'the-spray-theory');
    const config = createThemeConfig(theme);
    expect(config.settings.wordmarkTagline).toBe('Your scent. Your theory.');
    const saved = configuration => withReactThemeDraft(null, theme, configuration)[1].value;
    expect(saved(config).settings).toEqual({});
    config.settings.wordmarkTagline = '';
    config.regions.home[0].settings.firstLine = 'New heading';
    expect(saved(config).settings).toEqual({ wordmarkTagline: '' });
    expect(saved(config).regions.home[0].settings).toEqual({ firstLine: 'New heading' });
    expect(createThemeConfig(theme, saved(config))).toEqual(config);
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

  it('renders the app navigation slot in Aster Vale', () => {
    const theme = reactThemes.find(theme => theme.id === 'aster-vale');
    const { Header } = theme.components;
    const output = renderToStaticMarkup(<MemoryRouter><Header settings={createThemeConfig(theme).settings}
      categories={[]} slots={{ actions: <button>Shared search</button> }} /></MemoryRouter>);
    expect(output).toContain('Shared search');
  });

  it('renders The Spray Theory navigation with shared storefront state', () => {
    const { components: { Header } } = reactThemes.find(theme => theme.id === 'the-spray-theory');
    const output = renderToStaticMarkup(
      <MemoryRouter>
        <SettingsContext.Provider value={{ features: { cart: true, wishlist: true, customers: true },
          visibility: { storefront: { cart: true } } }}>
          <CartContext.Provider value={{ cartCount: 2 }}>
            <Header />
          </CartContext.Provider>
        </SettingsContext.Provider>
      </MemoryRouter>,
    );
    expect(output).toContain('aria-label="Search products"');
    expect(output).toContain('aria-label="User Account"');
    expect(output).toContain('aria-label="View Wishlist"');
    expect(output).toContain('aria-label="View Shopping Cart"');
    expect(output).toMatch(/id="headerCartCount"[^>]*>2</);
  });

  it('uses the configured fragrance categories and the catalogue’s variant labels and prices', () => {
    expect(collectionCategory('decants')).toBe('decants');
    expect(collectionCategory('bestsellers', { decantsCategory: '  summer-decants  ' })).toBe('summer-decants');
    expect(collectionCategory('bottles', { bottlesCategory: 'full-size' })).toBe('full-size');
    const fragrance = productInfo({
      id: 'fragrance', slug: 'fragrance', price: 35,
      variants: [
        { id: 'small', sku: 'LONG-NON-DISPLAY-SKU', regularPrice: 42, unitPrice: 40, options: [
          { value: { value: '5', displayLabel: '5' }, attribute: { unit: 'ml' } },
        ] },
        { id: 'retired', isActive: false },
      ],
    });
    expect(fragrance.options.map(({ label }) => label)).toEqual(['5ml']);
    expect(fragrance.price(fragrance.options[0])).toBe(40);
  });
});
