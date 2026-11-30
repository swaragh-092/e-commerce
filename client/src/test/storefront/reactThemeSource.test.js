import { describe, expect, it } from 'vitest';
import { createPresetStarter } from '../../components/admin/themes/reactThemeSource';

const presets = import.meta.glob('../../../../server/src/modules/theme/builtin/*.theme.json', { eager: true, import: 'default' });
const exportedData = source => JSON.parse(source.trim().slice('export default '.length, -1));

describe('React source exports', () => {
  it.each(Object.values(presets))('generates a complete starter for $meta.slug', preset => {
    const { id, files } = createPresetStarter(preset);
    const definition = exportedData(files['theme.js']);
    const inherited = exportedData(files['preset.js']);
    expect(id).toBe(`${preset.meta.slug}-react`);
    expect(definition.id).toBe(id);
    expect(files[definition.thumbnail]).toBeTruthy();
    expect(files['index.jsx']).toContain("import preset from './preset'");
    expect(files['components/Header.jsx']).toContain('slots.template');
    expect(files['pages/HomePage.jsx']).toContain('regions.home');
    expect(files['pages/ProductPage.jsx']).toContain('slots.purchase');
    expect(files['theme.css']).toContain(`[data-react-store-theme="${id}"]`);
    expect(inherited.design).toEqual(preset.design);
    expect(inherited.layout).toEqual(preset.layout);
    expect(inherited.storefrontDesign).toEqual(preset.storefrontDesign);
    expect(inherited).not.toHaveProperty('dataSources');
  });
});
