import manifest from '../../../../shared/react-storefront-themes.json';

const definitions = import.meta.glob('./*/theme.js', { eager: true, import: 'default' });
const modules = import.meta.glob('./*/index.jsx', { eager: true, import: 'default' });
const assets = import.meta.glob('./*/assets/*', { eager: true, query: '?url', import: 'default' });

export const { group: themeGroup, selection: themeSelection } = manifest;
export const themeConfigKey = id => manifest.configPrefix + id;

export const reactThemes = Object.entries(definitions).flatMap(([path, definition]) => {
  const directory = path.slice(0, -'theme.js'.length);
  const components = modules[directory + 'index.jsx'];
  if (!components) return [];
  return [{ ...definition, components, asset: name => assets[directory + name] }];
});

export const findReactTheme = id => reactThemes.find(theme => theme.id === id);
export const getReactTheme = settings => findReactTheme(settings?.[themeGroup]?.[themeSelection]);

export const fieldDefaults = (fields = {}) => Object.fromEntries(
  Object.entries(fields).map(([name, field]) => [name, field.default]),
);

function configuredFields(fields, settings) {
  return Object.fromEntries(Object.entries(fields || {}).map(([name, field]) => {
    const value = settings?.[name];
    return [name, typeof value === 'string' ? value : field.default];
  }));
}

export function createThemeConfig(theme, saved) {
  return {
    settings: configuredFields(theme.fields, saved?.settings),
    regions: Object.fromEntries(Object.entries(theme.regions || {}).map(([name, region]) => {
      const sections = Array.isArray(saved?.regions?.[name]) ? saved.regions[name] : region.defaults.map((type, index) => ({
        id: `${name}-${index + 1}`, type, enabled: true,
      }));
      return [name, sections.filter(section => section && region.allowed.includes(section.type)).map(section => ({
        id: section.id,
        type: section.type,
        enabled: section.enabled !== false,
        settings: configuredFields(theme.sections[section.type].fields, section.settings),
      }))];
    })),
  };
}

export const themePreviewSettings = (settings, theme, configuration) => ({
  ...settings,
  [themeGroup]: { ...settings?.[themeGroup], [themeSelection]: theme.id, [themeConfigKey(theme.id)]: configuration },
});

export function themeAppearance(theme, values, source) {
  return theme.components[source]?.(Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const field = theme.fields[name];
    return [name, field.type === 'color' && !/^#[\da-f]{6}$/i.test(value) ? field.default : value];
  })));
}
