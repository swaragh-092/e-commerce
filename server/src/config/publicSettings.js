'use strict';

const reactThemes = require('../../../shared/react-storefront-themes.json');
const publishedThemeKeys = reactThemes.themes.map(theme => reactThemes.configPrefix + theme.id);
const storefrontDesign = require('../../../shared/storefront-design.json');

// Storefront-safe settings. Privileged, credential, and internal-ops groups are
// deliberately excluded. Keep this list as the single source of truth for both
// the public settings endpoint and API Builder.
const PUBLIC_SETTING_GROUPS = Object.freeze([
  'general',
  'theme',
  'componentStyles',
  'sectionPresets',
  'features',
  'visibility',
  'payments',
  'sales',
  'seo',
  'orders',
  'shipping',
  'tax',
  'sku',
  'logo',
  'hero',
  'auth',
  'footer',
  'announcement',
  'nav',
  'catalog',
  'homepage',
  'productPage',
  'categoryPage',
  'blogPage',
  'brandsPage',
  'cartPage',
  'accountPage',
  'checkoutPage',
  'wishlistPage',
  'searchPage',
  'notFoundPage',
  'ordersPage',
  'invoice',
]);

const PUBLIC_SETTING_KEYS = Object.freeze({
  [storefrontDesign.group]: Object.freeze([storefrontDesign.key, reactThemes.selection, ...publishedThemeKeys]),
  reviewMedia: Object.freeze(['enabled', 'maxImages', 'maxImageMb', 'formats', 'videosEnabled', 'maxVideos', 'maxVideoMb', 'videoFormats']),
  advanced: Object.freeze(['customCSS', 'headScripts', 'bodyScripts']),
});

const PUBLIC_SETTING_GROUP_NAMES = Object.freeze([
  ...PUBLIC_SETTING_GROUPS,
  ...Object.keys(PUBLIC_SETTING_KEYS),
]);

const privateShippingKeys = new Set(['itemProfiles', 'missingRateFee']);
const isPublicSetting = (group, key) => !(group === 'shipping' && privateShippingKeys.has(key)) && (
  PUBLIC_SETTING_GROUPS.includes(group)
  || (PUBLIC_SETTING_KEYS[group] || []).includes(key)
);

const pickPublicSettings = (allSettings = {}) => {
  const result = {};
  for (const group of PUBLIC_SETTING_GROUP_NAMES) {
    const values = allSettings?.[group];
    if (!values || typeof values !== 'object' || Array.isArray(values)) continue;

    if (PUBLIC_SETTING_GROUPS.includes(group)) {
      result[group] = pickPublicGroup(group, values);
      continue;
    }

    const picked = pickPublicGroup(group, values);
    if (Object.keys(picked).length > 0) result[group] = picked;
  }
  return result;
};

const pickPublicGroup = (group, values = {}) => {
  if (!PUBLIC_SETTING_GROUP_NAMES.includes(group)) {
    return null;
  }
  if (PUBLIC_SETTING_GROUPS.includes(group)) {
    const safe = { ...(values || {}) };
    if (group === 'shipping') for (const key of privateShippingKeys) delete safe[key];
    return safe;
  }
  const picked = {};
  const activeConfig = reactThemes.configPrefix + values?.[reactThemes.selection];
  for (const key of PUBLIC_SETTING_KEYS[group] || []) {
    if (group === reactThemes.group && key.startsWith(reactThemes.configPrefix) && key !== activeConfig) continue;
    if (Object.prototype.hasOwnProperty.call(values || {}, key)) picked[key] = values[key];
  }
  return picked;
};

module.exports = {
  PUBLIC_SETTING_GROUPS,
  PUBLIC_SETTING_KEYS,
  PUBLIC_SETTING_GROUP_NAMES,
  isPublicSetting,
  pickPublicSettings,
  pickPublicGroup,
};
