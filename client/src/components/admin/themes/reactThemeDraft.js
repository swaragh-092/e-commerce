import { getDesignDraft, getSettingsGroup } from '../../../services/settingsService';
import { createThemeConfig, themeConfigKey, themeGroup, themeSelection } from '../../../storefront/themes/registry';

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
  return [
    ...(draft?.status === 'draft' ? draft.payload || [] : []).filter(({ group, key }) =>
      group !== themeGroup || (key !== themeSelection && key !== configKey)),
    { group: themeGroup, key: themeSelection, value: theme.id },
    { group: themeGroup, key: configKey, value: configuration },
  ];
}


export async function loadReactThemeDraft(theme, settings, canEdit) {
  const [draft, live] = canEdit
    ? await Promise.all([getDesignDraft().then(result => result?.draft), getSettingsGroup(themeGroup)])
    : [null, settings?.[themeGroup]];
  const effective = applyReactThemeDraft(live, draft);
  return { draft, config: createThemeConfig(theme, effective[themeConfigKey(theme.id)]) };
}
