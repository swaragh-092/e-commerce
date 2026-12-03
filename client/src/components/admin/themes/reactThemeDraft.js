import { getDesignDraft, getSettingsGroup } from '../../../services/settingsService';
import { createThemeConfig, themeConfigKey, themeGroup, themeSelection } from '../../../storefront/themes/registry';
import { registry } from '../../../utils/storefrontDesign';

export function applyReactThemeDraft(live, draft) {
  const result = { ...live };
  if (draft?.status === 'draft') {
    for (const { group, key, value, operation } of draft.payload || []) {
      if (group !== themeGroup) continue;
      if (operation === 'delete') delete result[key];
      else result[key] = value;
    }
  }
  return result;
}

export function withReactThemeDraft(draft, theme, configuration) {
  const configKey = themeConfigKey(theme.id);
  const writes = [
    { group: themeGroup, key: themeSelection, value: theme.id },
    { group: themeGroup, key: configKey, value: serializeReactThemeConfig(theme, configuration) },
    { group: registry.group, key: registry.templateSourceKey, operation: 'delete' },
  ];
  const replaced = new Set(writes.map(({ group, key }) => `${group}.${key}`));
  return [
    ...(draft?.status === 'draft' ? draft.payload || [] : []).filter(({ group, key }) =>
      !replaced.has(`${group}.${key}`)),
    ...writes,
  ];
}

export function serializeReactThemeConfig(theme, config) {
  const overrides = (fields, values) => Object.fromEntries(Object.entries(values)
    .filter(([name, value]) => value !== fields[name].default));
  return {
    settings: overrides(theme.fields || {}, config.settings),
    regions: Object.fromEntries(Object.entries(config.regions).map(([region, sections]) => [region, sections.map(section => ({
      ...section,
      settings: overrides(theme.sections[section.type].fields || {}, section.settings),
    }))])),
  };
}

export async function loadReactThemeDraft(theme, settings, canEdit) {
  const [draft, live] = canEdit
    ? await Promise.all([getDesignDraft().then(result => result?.draft), getSettingsGroup(themeGroup)])
    : [null, settings?.[themeGroup]];
  const effective = applyReactThemeDraft(live, draft);
  return { draft, config: createThemeConfig(theme, effective[themeConfigKey(theme.id)]) };
}
