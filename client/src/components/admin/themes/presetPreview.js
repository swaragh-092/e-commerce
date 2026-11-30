import themeService from '../../../services/themeService';
import { registry } from '../../../utils/storefrontDesign';

const scopes = ['design', 'layoutStyle', 'homepageSections', 'pageTemplates', 'componentStyles', 'sectionPresets', 'storefrontDesign'];

export function getPresetPreview(template, includeSample) {
  return themeService.previewTheme(template, includeSample ? [...scopes, 'demoContent'] : scopes);
}

export function mergePresetPreview(settings, preview) {
  const merged = { ...settings };
  for (const [group, values] of Object.entries(preview?.mergedSettings || {})) {
    merged[group] = group === registry.group ? values : { ...merged[group], ...values };
  }
  return merged;
}
