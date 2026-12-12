'use strict';

const { sequelize, Setting } = require('../index');
const AuditService = require('../audit/audit.service');
const AppError = require('../../utils/AppError');
const { DEFAULT_POLICY: REVIEW_MEDIA_DEFAULTS, validatePolicySetting } = require('../review/reviewImage.policy');
const { validateDefaultPackage } = require('../shipping/shipping.package');
const { validateShippingSetting } = require('../shipping/shipping.settings');
const { validateUnitCatalogSetting, ensureUnitCatalogChangesAllowed, ensureUnitCategoriesAllowed } = require('./unitCatalog');
const { ACTIONS, ENTITIES } = require('../../config/constants');
const { buildFeatures, isTier1Feature, TIER1_KEYS } = require('../../config/modes');
const { getPermissionsForUser, PERMISSIONS } = require('../../config/permissions');
const { invalidateFeature } = require('../../middleware/featureGate.middleware');
const { DESIGN_SETTINGS_GROUPS, isDesignSettingTarget } = require('./designSettings');
const { isReactThemeTarget, assertReactThemeSetting } = require('./reactThemes');
const { registry: storefrontDesign, target: isStorefrontDesign, isTemplateSource, assertStorefrontDesign, assertTemplateSource } = require('./storefrontDesign');
const {
  PUBLIC_SETTING_GROUP_NAMES,
  pickPublicSettings,
  pickPublicGroup,
} = require('../../config/publicSettings');

const fs = require('fs');
const path = require('path');
const logger = require('../../utils/logger');
const { encrypt, decrypt } = require('../../utils/crypto');

const ANALYTICS_REPORT_DEFAULTS = { enabled: false, recipients: '', frequency: 'weekly' };

const isMaskedSecretPlaceholder = (value) =>
  typeof value === 'string' && value.trim() === '********';

const ensureNotificationRecipientsAllowed = (settingsArray, actingUser) => {
  if (settingsArray.some(({ key }) => ['mfaPolicy', 'auth.mfaPolicy'].includes(String(key)))) {
    throw new AppError('FORBIDDEN', 403, 'Use Security Settings and verify your identity to change MFA policy.');
  }
  if (settingsArray.some(({ key }) => String(key).startsWith('notificationRules_'))) {
    throw new AppError('FORBIDDEN', 403, 'Use the notification event editor to update notification rules');
  }
  if (settingsArray.some(({ key }) => key === 'eventRecipientUserIds')
      && !getPermissionsForUser(actingUser).includes(PERMISSIONS.NOTIFICATIONS_MANAGE)) {
    throw new AppError('FORBIDDEN', 403, 'Notification management permission is required to change email recipients');
  }
};

const isSensitiveSettingKey = (key) => {
  const normalizedKey = String(key || '').toLowerCase();
  const isSecret = /pass|token|secret|salt|api[_-]?key|privatekey/i.test(normalizedKey);
  const isPublicIdentifier = /id|public|publishable/i.test(normalizedKey);
  return isSecret && !isPublicIdentifier;
};

const isSensitiveFieldName = (field, path = []) => {
  const normalized = String(field || '').toLowerCase();
  if (normalized === 'key' && path.some((part) => String(part).toLowerCase() === 'payu')) {
    return true;
  }
  return isSensitiveSettingKey(field);
};

const maskSensitiveValue = (value, path = []) => {
  if (Array.isArray(value)) return value.map((item) => maskSensitiveValue(item, path));
  if (!value || typeof value !== 'object') return value;

  const masked = {};
  for (const [field, fieldValue] of Object.entries(value)) {
    if (isSensitiveFieldName(field, path) && fieldValue !== null && fieldValue !== undefined && fieldValue !== '') {
      masked[field] = '********';
    } else if (fieldValue && typeof fieldValue === 'object') {
      masked[field] = maskSensitiveValue(fieldValue, [...path, field]);
    } else {
      masked[field] = fieldValue;
    }
  }
  return masked;
};

const maskSettingValue = (group, key, value) => {
  if (!value) return value;
  if (isSensitiveSettingKey(key)) return '********';
  if (typeof value === 'object') return maskSensitiveValue(value, [group, key]);
  return value;
};

const PAYMENT_GATEWAY_ENABLED_KEYS = {
  razorpayEnabled: 'razorpay',
  cashfreeEnabled: 'cashfree',
  stripeEnabled: 'stripe',
  payuEnabled: 'payu',
  codEnabled: 'cod',
};

const isTruthySetting = (value) => value === true || value === 'true';

const hasAdvancedSettingsPermission = (user) =>
  getPermissionsForUser(user || {}).includes(PERMISSIONS.SETTINGS_ADVANCED);

const isSuperAdminUser = (user) => {
  const actingRoles = user?.roles || (user?.role ? [user.role] : []);
  return actingRoles.includes('super_admin');
};

const isProtectedFeatureOrModeSetting = (key, group) => {
  const resolvedGroup = resolveSettingGroup(key, group);
  return resolvedGroup === 'features' || resolvedGroup === 'visibility' || resolvedGroup === 'reviewMedia'
    || (key === 'mode' && (!group || resolvedGroup === 'general'));
};

const VISIBILITY_SURFACES = ['admin', 'storefront'];
const visibilitySettingKey = (surface, feature) =>
  `${surface}${feature.charAt(0).toUpperCase()}${feature.slice(1)}`;

const isTruthyVisibilityValue = (value) => value === true || value === 'true';

/**
 * Tier 1 visibility is presentation-only. It can hide UI for a capability that
 * the mode enables, but it can never turn a mode-disabled capability back on.
 */
const resolveTier1Visibility = (rows, features) => {
  const stored = {};
  rows.forEach((row) => {
    stored[row.key] = isTruthyVisibilityValue(row.value);
  });

  const resolved = {};
  for (const surface of VISIBILITY_SURFACES) {
    resolved[surface] = {};
    for (const feature of TIER1_KEYS) {
      const preference = stored[visibilitySettingKey(surface, feature)] !== false;
      resolved[surface][feature] = Boolean(features[feature]) && preference;
    }
  }
  return resolved;
};

const ensureSuperAdminIfProtectedSetting = (settingsArray, actingUser) => {
  const touchesProtected = settingsArray.some(({ key, group }) =>
    isProtectedFeatureOrModeSetting(key, group)
  );
  if (touchesProtected && !isSuperAdminUser(actingUser)) {
    throw new AppError(
      'SUPERADMIN_REQUIRED',
      403,
      'Only Super Admins can modify platform feature toggles, review image policy, or store mode.'
    );
  }
};

const isAdvancedSettingsGroup = (group) =>
  ['advanced', 'ai', 'ai_credentials'].includes(group);

const ensureAdvancedSettingsAllowed = (settingsArray, actingUser) => {
  const touchesAdvanced = settingsArray.some(({ key, group }) =>
    isAdvancedSettingsGroup(resolveSettingGroup(key, group))
  );
  if (touchesAdvanced && !hasAdvancedSettingsPermission(actingUser)) {
    throw new AppError(
      'SETTINGS_ADVANCED_REQUIRED',
      403,
      'Advanced settings require the settings.advanced permission.'
    );
  }
};

const validateReviewMediaSettings = (entries) => {
  for (const { key, value, group } of entries) {
    if (group === 'reviewMedia') validatePolicySetting(key, value);
  }
};

const resolveSettingGroup = (key, group) => {
  if (group) return group;
  for (const candidateGroup of Object.keys(defaultSettings || {})) {
    if (defaultSettings[candidateGroup]?.[key] !== undefined) return candidateGroup;
  }
  return 'general';
};

const validateOrderSettings = (settingsArray) => {
  for (const { key, value, group } of settingsArray) {
    if (resolveSettingGroup(key, group) !== 'orders' || key !== 'cancellationPolicy') continue;
    if (typeof value !== 'string' || value.length > 2000) {
      throw new AppError('VALIDATION_ERROR', 400, 'Cancellation policy must be text no longer than 2,000 characters.');
    }
  }
};

const validateEnquiryEmailSettings = (settingsArray) => {
  for (const { key, value, group } of settingsArray) {
    if (resolveSettingGroup(key, group) !== 'messaging' || key !== 'enquiryCustomerAcknowledgementEnabled') continue;
    if (typeof value !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 400, 'Customer enquiry acknowledgement must be enabled or disabled.');
    }
  }
};

const ensurePaymentGatewaySettingsAreValid = async (settingsArray) => {
  const touchesPayments = settingsArray.some(({ key, group }) => {
    const resolvedGroup = resolveSettingGroup(key, group);
    return resolvedGroup === 'payments' && (
      PAYMENT_GATEWAY_ENABLED_KEYS[key] || key === 'defaultMethod'
    );
  });

  if (!touchesPayments) return;

  const currentPayments = await getByGroup('payments', { maskSensitive: false });
  const nextPayments = { ...currentPayments };

  for (const { key, value, group } of settingsArray) {
    const resolvedGroup = resolveSettingGroup(key, group);
    if (resolvedGroup === 'payments' && value !== null && value !== undefined) {
      nextPayments[key] = value;
    }
  }

  const PaymentService = require('../payment/payment.service');
  const statuses = await PaymentService.getGatewayStatuses();
  const statusById = new Map(statuses.map((gateway) => [gateway.id, gateway]));

  for (const { key, value, group } of settingsArray) {
    const resolvedGroup = resolveSettingGroup(key, group);
    const gatewayId = PAYMENT_GATEWAY_ENABLED_KEYS[key];
    const wasEnabled = isTruthySetting(currentPayments[key]);
    const willBeEnabled = isTruthySetting(value);
    if (resolvedGroup !== 'payments' || !gatewayId || !willBeEnabled || wasEnabled) continue;

    const gateway = statusById.get(gatewayId);
    if (!gateway?.connected) {
      throw new AppError(
        'PAYMENT_GATEWAY_SETUP_REQUIRED',
        400,
        `${gateway?.name || gatewayId} must be configured before it can be enabled.`
      );
    }
  }

  const defaultMethodUpdate = settingsArray.find(({ key, group }) =>
    resolveSettingGroup(key, group) === 'payments' && key === 'defaultMethod'
  );
  const defaultMethod = nextPayments.defaultMethod;
  const defaultMethodChanged = defaultMethodUpdate && defaultMethod !== currentPayments.defaultMethod;
  if (defaultMethodChanged && defaultMethod) {
    const defaultEnabledKey = `${defaultMethod}Enabled`;
    const defaultGateway = statusById.get(defaultMethod);

    if (!PAYMENT_GATEWAY_ENABLED_KEYS[defaultEnabledKey] || !defaultGateway) {
      throw new AppError('VALIDATION_ERROR', 400, 'Invalid default payment method.');
    }

    if (!isTruthySetting(nextPayments[defaultEnabledKey])) {
      throw new AppError(
        'VALIDATION_ERROR',
        400,
        'Default payment method must be enabled first.'
      );
    }

    if (!defaultGateway.connected) {
      throw new AppError(
        'PAYMENT_GATEWAY_SETUP_REQUIRED',
        400,
        `${defaultGateway.name} must be configured before it can be the default payment method.`
      );
    }
  }
};

// Read local config/default.json for fallback defaults
// Path: server/src/modules/settings/ → ../../../config/default.json = server/config/default.json
let defaultSettings = {};
const configPath = path.resolve(__dirname, '../../../../config/default.json');

if (fs.existsSync(configPath)) {
    try {
        defaultSettings = require(configPath);
    } catch (e) {
        logger.error('Failed to parse default.json', e);
    }
} else {
    logger.warn(`WARNING: Default settings file not found at ${configPath}. Using empty defaults.`);
}

const getAll = async () => {
  const settings = await Setting.findAll();
  
  // Group settings by group type
  const grouped = {
    theme: { ...defaultSettings.theme },
    componentStyles: { ...defaultSettings.componentStyles },
    sectionPresets: { ...defaultSettings.sectionPresets },
    [storefrontDesign.group]: {},
    features: { ...defaultSettings.features },
    visibility: { ...defaultSettings.visibility },
    payments: { ...defaultSettings.payments },
    sales: { ...defaultSettings.sales },
    seo: { ...defaultSettings.seo },
    general: { ...defaultSettings.general },
    orders: { ...defaultSettings.orders },
    shipping: { ...defaultSettings.shipping },
    tax: { ...defaultSettings.tax },
    sku: { ...defaultSettings.sku },
    logo: { ...defaultSettings.logo },
    hero: { ...defaultSettings.hero },
    auth: { ...defaultSettings.auth },
    footer: { ...defaultSettings.footer },
    announcement: { ...defaultSettings.announcement },
    nav: { ...defaultSettings.nav },
    catalog: { ...defaultSettings.catalog },
    homepage: { ...defaultSettings.homepage },
    productPage: { ...defaultSettings.productPage },
    reviewMedia: { ...REVIEW_MEDIA_DEFAULTS },
    categoryPage: { ...defaultSettings.categoryPage },
    blogPage: { ...defaultSettings.blogPage },
    brandsPage: { ...defaultSettings.brandsPage },
    cartPage: { ...defaultSettings.cartPage },
    accountPage: { ...defaultSettings.accountPage },
    checkoutPage: { ...defaultSettings.checkoutPage },
    wishlistPage: { ...defaultSettings.wishlistPage },
    searchPage: { ...defaultSettings.searchPage },
    notFoundPage: { ...defaultSettings.notFoundPage },
    ordersPage: { ...defaultSettings.ordersPage },
    admin: { ...defaultSettings.admin },
    invoice: { ...defaultSettings.invoice },
    messaging: { ...defaultSettings.messaging },
    gateway_credentials: { ...defaultSettings.gateway_credentials },
    messaging_credentials: { ...defaultSettings.messaging_credentials },
    ai: { ...defaultSettings.ai },
    ai_credentials: { ...defaultSettings.ai_credentials },
    advanced: { ...defaultSettings.advanced },
    analytics_reports: { ...ANALYTICS_REPORT_DEFAULTS },
  };

  settings.forEach(s => {
    if (s.group === 'messaging' && (s.key === 'eventRecipientUserIds' || s.key.startsWith('notificationRules_'))) return;
    if (grouped[s.group]) {
      let parsedValue = s.value;

      // Auto-decrypt if it's an encrypted object (credentials)
      if (typeof parsedValue === 'object' && parsedValue !== null && parsedValue.ciphertext) {
        try {
          parsedValue = decrypt(parsedValue);
        } catch (err) {
          logger.error(`Failed to decrypt setting ${s.key}:`, err);
          parsedValue = null;
        }
      }

      // Mask sensitive values before sending to client
      parsedValue = maskSettingValue(s.group, s.key, parsedValue);

      if (parsedValue === 'true') parsedValue = true;
      else if (parsedValue === 'false') parsedValue = false;
      grouped[s.group][s.key] = parsedValue;
    }
  });

  return grouped;
};

const getPublicAll = async () => {
  const all = await getAll();
  const advanced = await getByGroup('advanced');
  return pickPublicSettings({ ...all, advanced });
};

const getPublicGroup = async (groupName) => {
  if (!PUBLIC_SETTING_GROUP_NAMES.includes(groupName)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid public setting group');
  }
  const values = await getByGroup(groupName);
  return pickPublicGroup(groupName, values);
};

const getByGroup = async (groupName, options = {}) => {
  const { maskSensitive = true } = options;
  const validGroups = ['theme', 'componentStyles', 'sectionPresets', 'features', 'visibility', 'payments', 'sales', 'seo', 'general', 'orders', 'shipping', 'tax', 'sku', 'logo', 'hero', 'auth', 'footer', 'announcement', 'nav', 'catalog', 'homepage', 'productPage', 'reviewMedia', 'categoryPage', 'blogPage', 'brandsPage', 'cartPage', 'accountPage', 'checkoutPage', 'wishlistPage', 'searchPage', 'notFoundPage', 'ordersPage', 'admin', 'invoice', 'gateway_credentials', 'messaging_credentials', 'messaging', 'ai', 'ai_credentials', 'advanced', 'analytics_reports'];
  if (groupName !== storefrontDesign.group && !validGroups.includes(groupName)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Invalid setting group');
  }

  const settings = await Setting.findAll({ where: { group: groupName } });
  
  const defaults = groupName === 'reviewMedia' ? REVIEW_MEDIA_DEFAULTS
    : groupName === 'analytics_reports' ? ANALYTICS_REPORT_DEFAULTS : defaultSettings[groupName];
  const result = { ...defaults };
  settings.forEach(s => {
    if (maskSensitive && groupName === 'messaging' && (s.key === 'eventRecipientUserIds' || s.key.startsWith('notificationRules_'))) return;
    let parsedValue = s.value;

    // Auto-decrypt if it's an encrypted object
    if (typeof parsedValue === 'object' && parsedValue !== null && parsedValue.ciphertext) {
        try {
            parsedValue = decrypt(parsedValue);
        } catch (err) {
            logger.error(`Failed to decrypt setting ${s.key}:`, err);
            parsedValue = null;
        }
    }

    if (parsedValue === 'true') parsedValue = true;
    else if (parsedValue === 'false') parsedValue = false;
    
    // Mask sensitive values for client-facing reads. Internal services can opt
    // out so encrypted credentials remain usable by SMTP/Twilio senders.
    if (maskSensitive) {
      parsedValue = maskSettingValue(s.group, s.key, parsedValue);
    }

    result[s.key] = parsedValue;
  });

  return result;
};

/**
 * Return resolved visual settings together with whether each value comes from
 * the server default or a persisted store override. The normal settings
 * endpoints intentionally keep returning the existing resolved shape; this
 * metadata is opt-in for Store Designer only.
 */
const getDesignState = async () => {
  const groups = {};
  const sources = {};
  const defaultsByGroup = {};

  const groupEntries = await Promise.all(DESIGN_SETTINGS_GROUPS.map(async (groupName) => {
    const defaults = { ...(defaultSettings[groupName] || {}) };
    const rows = await Setting.findAll({ where: { group: groupName } });
    const values = { ...defaults };
    const groupSources = Object.fromEntries(Object.keys(defaults).map((key) => [key, 'default']));

    rows.forEach((row) => {
      let parsedValue = row.value;
      if (parsedValue === 'true') parsedValue = true;
      else if (parsedValue === 'false') parsedValue = false;
      values[row.key] = parsedValue;
      groupSources[row.key] = 'custom';
    });

    return [groupName, { values, sources: groupSources }];
  }));

  groupEntries.forEach(([groupName, state]) => {
    groups[groupName] = state.values;
    sources[groupName] = state.sources;
    defaultsByGroup[groupName] = { ...(defaultSettings[groupName] || {}) };
  });

  const customCss = await Setting.findOne({ where: { group: 'advanced', key: 'customCSS' } });
  groups.advanced = { customCSS: customCss?.value || '' };
  sources.advanced = { customCSS: customCss ? 'custom' : 'default' };
  defaultsByGroup.advanced = { customCSS: defaultSettings.advanced?.customCSS || '' };

  return { groups, sources, defaults: defaultsByGroup };
};

/**
 * Remove only a visual override so the existing server default becomes
 * effective again. The group/key guard is deliberately stricter than the
 * generic settings update API.
 */
const resetDesignSetting = async ({ group, key }, actingUserId, actingUser = null) => {
  if (group === 'advanced' && !hasAdvancedSettingsPermission(actingUser)) {
    throw new AppError(
      'SETTINGS_ADVANCED_REQUIRED',
      403,
      'Advanced settings require the settings.advanced permission.'
    );
  }
  if (!isDesignSettingTarget(group, key)) {
    throw new AppError('VALIDATION_ERROR', 400, 'Only visual design settings can be reset.');
  }
  if (group === 'advanced' && key !== 'customCSS') {
    throw new AppError('VALIDATION_ERROR', 400, 'Only custom CSS can be reset from Store Designer.');
  }

  const where = { group };
  if (key) where.key = key;

  const deletedCount = await sequelize.transaction(async (t) => {
    const deleted = await Setting.destroy({ where, transaction: t });
    try {
      if (AuditService && AuditService.log) {
        await AuditService.log({
          userId: actingUserId,
          action: ACTIONS.UPDATE,
          entity: ENTITIES.SETTING,
          entityId: key ? `${group}.${key}` : group,
          changes: { reset: true, group, key: key || null },
        }, t);
      }
    } catch (err) {
      // Audit failures must not prevent a safe reset from completing.
    }
    return deleted;
  });

  return { group, key: key || null, deletedCount };
};

const updateKey = async (key, value, group, actingUserId, actingUser = null) => {
  const resolvedGroup = resolveSettingGroup(key, group);
  if (resolvedGroup === storefrontDesign.group) {
    throw new AppError('VALIDATION_ERROR', 400, 'Publish storefront layouts through Store Designer.');
  }
  validateUnitCatalogSetting(key, value, resolvedGroup);
  ensureNotificationRecipientsAllowed([{ key, group: resolvedGroup, value }], actingUser);
  validateOrderSettings([{ key, value, group: resolvedGroup }]);
  validateEnquiryEmailSettings([{ key, value, group: resolvedGroup }]);
  const credentialGroups = ['gateway_credentials', 'messaging_credentials', 'ai_credentials'];

  // Tier 1 feature keys are mode-locked — reject any attempt to modify them via settings.
  // This is the server-side enforcement regardless of who calls the API.
  if (resolvedGroup === 'features' && isTier1Feature(key)) {
    throw new AppError(
      'FEATURE_LOCKED',
      403,
      `Feature '${key}' is controlled by store mode and cannot be modified via settings.`
    );
  }

  ensureSuperAdminIfProtectedSetting([{ key, group, value }], actingUser);
  validateReviewMediaSettings([{ key, group: resolvedGroup, value }]);
  ensureAdvancedSettingsAllowed([{ key, value, group: resolvedGroup }], actingUser);
  await ensurePaymentGatewaySettingsAreValid([{ key, value, group: resolvedGroup }]);
  if (resolvedGroup === 'shipping') validateShippingSetting(key, value);
  if (resolvedGroup === 'shipping' && key === 'defaultPackage') validateDefaultPackage(value);

  // Capture the transaction result so we can invalidate the feature cache
  // AFTER it commits — ensuring we never bust the cache on a rollback.
  const result = await sequelize.transaction(async (t) => {
    await ensureUnitCategoriesAllowed([{ key, value, group }], t);
    // Look up by (key, group) to avoid cross-group collisions for shared key names.
    let setting = await Setting.findOne({ where: { key, group }, transaction: t, ...(key === 'unitCatalog' ? { lock: true } : {}) });
    await ensureUnitCatalogChangesAllowed(key, value, setting?.value, t);

    if (isMaskedSecretPlaceholder(value)) return null;

    // Auto-encrypt if it's a credential group and value is not empty
    let finalValue = value;
    if (credentialGroups.includes(group) && value !== null && value !== undefined && String(value).trim() !== '') {
        finalValue = encrypt(String(value).trim());
    }

    if (setting) {
      await setting.update({ value: finalValue, updatedBy: actingUserId }, { transaction: t });
    } else {
      if (!group) throw new AppError('VALIDATION_ERROR', 400, 'Group is required for new settings');
      setting = await Setting.create({ key, value: finalValue, group, updatedBy: actingUserId }, { transaction: t });
    }

    // Attempt to log but wrap in try/catch in case Audit Logs aren't fully migrated yet 
    // or AuditService is not fully implemented in Phase 1
    try {
        if (AuditService && AuditService.log) {
            await AuditService.log({
                userId: actingUserId,
                action: ACTIONS.UPDATE,
                entity: ENTITIES.SETTING,
                entityId: key,
                changes: { group: resolvedGroup, key, valueChanged: true }
            }, t);
        }
    } catch(err) {
        // ignore if audit fails
    }

    return setting;
  });

  // Bust the feature cache after the transaction commits so the next gated
  // request immediately picks up the new value without waiting for TTL expiry.
  if (resolvedGroup === 'features' || key === 'mode') {
    invalidateFeature(key);
    try {
      require('../search/search.service').invalidateSearchCache();
    } catch (_) {}
  }

  return result;
};

const bulkUpdate = async (settingsInput, actingUserId, actingUser = null, options = {}) => {
  const { transaction: outerTransaction = null, allowStorefrontDesign = false } = options;
  const validGroups = ['theme', 'componentStyles', 'sectionPresets', 'features', 'visibility', 'payments', 'sales', 'seo', 'general', 'orders', 'shipping', 'tax', 'sku', 'logo', 'hero', 'auth', 'footer', 'announcement', 'nav', 'catalog', 'homepage', 'productPage', 'reviewMedia', 'categoryPage', 'blogPage', 'brandsPage', 'cartPage', 'accountPage', 'checkoutPage', 'wishlistPage', 'searchPage', 'notFoundPage', 'ordersPage', 'admin', 'invoice', 'gateway_credentials', 'messaging_credentials', 'messaging', 'ai', 'ai_credentials', 'advanced', 'analytics_reports'];
  const credentialGroups = ['gateway_credentials', 'messaging_credentials', 'ai_credentials'];

    // Normalize input to an array of { key, value, group }
    const settingsArray = Array.isArray(settingsInput) 
        ? settingsInput 
        : Object.entries(settingsInput).map(([key, value]) => ({ key, value }));

    if (settingsArray.some(setting => setting.group === 'support')) {
        throw new AppError('VALIDATION_ERROR', 400, 'Use Support Settings to update the support configuration.');
    }
    ensureAdvancedSettingsAllowed(settingsArray, actingUser);
    ensureNotificationRecipientsAllowed(settingsArray, actingUser);
    validateOrderSettings(settingsArray);
    validateEnquiryEmailSettings(settingsArray);
    for (const setting of settingsArray) {
        if (setting.group === storefrontDesign.group) {
            const reactThemeSetting = isReactThemeTarget(setting.group, setting.key);
            const templateSourceSetting = isTemplateSource(setting.group, setting.key);
            if (!allowStorefrontDesign || !outerTransaction || (!isStorefrontDesign(setting.group, setting.key) && !reactThemeSetting && !templateSourceSetting)) {
                throw new AppError('VALIDATION_ERROR', 400, 'Publish storefront layouts through Store Designer.');
            }
            if (reactThemeSetting) assertReactThemeSetting(setting.key, setting.value);
            else if (templateSourceSetting) assertTemplateSource(setting.value);
            else assertStorefrontDesign(setting.value);
        }
        validateUnitCatalogSetting(setting.key, setting.value, setting.group);
        if (setting.group === 'shipping') validateShippingSetting(setting.key, setting.value);
        if (setting.group === 'shipping' && setting.key === 'defaultPackage') validateDefaultPackage(setting.value);
    }
    await ensurePaymentGatewaySettingsAreValid(settingsArray);

    // ── Superadmin guard ─────────────────────────────────────────────────────
    // Feature toggles and store mode may only be written by a super_admin.
    ensureSuperAdminIfProtectedSetting(settingsArray, actingUser);
    validateReviewMediaSettings(settingsArray);

    const writeSettings = async (t) => {
        await ensureUnitCategoriesAllowed(settingsArray, t);
        let updatedCount = 0;
        for (let { key, value, group } of settingsArray) {
            // Resolve the group for this key upfront so lookups are always scoped
            // to (key + group) — prevents different groups sharing the same key name
            // from accidentally overwriting each other's DB row.
            let resolvedGroup = group || 'general';

            // Tier 1 feature keys are mode-locked — silently skip them in bulk updates.
            // We don't throw here because bulk saves include everything; the frontend
            // should never send Tier 1 keys but we defend against it server-side.
            if (resolvedGroup === 'features' && isTier1Feature(key)) continue;
            if (!group) {
                for (const g of validGroups) {
                    if (defaultSettings[g] && defaultSettings[g][key] !== undefined) {
                        resolvedGroup = g;
                        break;
                    }
                }
            }

            // Skip entries with null/undefined values — DB column is NOT NULL
            if (value === null || value === undefined) continue;

            // Skip updating if the value is the sensitive placeholder (means it wasn't changed)
            if (isMaskedSecretPlaceholder(value)) continue;

            // Auto-encrypt if it's a credential group and value is not empty
            let finalValue = value;
            if (credentialGroups.includes(resolvedGroup) && value !== null && value !== undefined && String(value).trim() !== '') {
                finalValue = encrypt(String(value).trim());
            }

            // Look up by (key, group) — not key alone — to avoid cross-group collisions
            let setting = await Setting.findOne({ where: { key, group: resolvedGroup }, transaction: t, ...(key === 'unitCatalog' ? { lock: true } : {}) });
            await ensureUnitCatalogChangesAllowed(key, finalValue, setting?.value, t);
            
            if (setting) {
                await setting.update({ value: finalValue, updatedBy: actingUserId }, { transaction: t });
                updatedCount++;
            } else {
                await Setting.create({ key, value: finalValue, group: resolvedGroup, updatedBy: actingUserId }, { transaction: t });
                updatedCount++;
            }
        }
        
        try {
            if (AuditService && AuditService.log) {
                await AuditService.log({
                    userId: actingUserId,
                    action: 'UPDATE',
                    entity: 'Setting',
                    entityId: 'bulk',
                    changes: { updatedCount }
                }, t);
            }
        } catch(err) {}
    };

    if (outerTransaction) {
      await writeSettings(outerTransaction);
    } else {
      await sequelize.transaction(writeSettings);
    }

    // Bust feature cache for any feature-group key that was updated
    let featureOrModeUpdated = false;
    for (const { key, group } of settingsArray) {
        const resolvedGroup = resolveSettingGroup(key, group);
        if (resolvedGroup === 'features' || key === 'mode') {
            invalidateFeature(key);
            featureOrModeUpdated = true;
        }
    }
    if (featureOrModeUpdated) {
        try {
            require('../search/search.service').invalidateSearchCache();
        } catch (_) {}
    }

    return true;
};

/**
 * Returns the fully resolved feature map for the current APP_MODE.
 * Combines DB feature settings (optional features) with the mode's
 * non-overridable core features. Mode always wins.
 *
 * This is the authoritative source for GET /api/features.
 *
 * @returns {Promise<Record<string, boolean>>}
 */
/**
 * Returns the fully resolved feature map for the current APP_MODE plus metadata
 * the frontend needs to render locked vs. toggleable feature controls:
 *   - features:   fully resolved map (Tier2Defaults + DB + Tier1)
 *   - lockedKeys: array of Tier 1 key names (shown greyed-out in Settings UI)
 *
 * @returns {Promise<{ features: Record<string, boolean>, lockedKeys: string[] }>}
 */
const getFeatures = async () => {
    const rows = await Setting.findAll({ where: { group: 'features' } });
    const modeRow = await Setting.findOne({ where: { group: 'general', key: 'mode' } });
    const appMode = modeRow ? modeRow.value : 'ecommerce';

    const dbFeatures = {};
    for (const row of rows) {
        dbFeatures[row.key] = row.value === true || row.value === 'true';
    }

    const features = buildFeatures(dbFeatures, appMode);
    const visibilityRows = await Setting.findAll({ where: { group: 'visibility' } });

    return {
        features,
        lockedKeys: [...TIER1_KEYS],   // frontend uses this to grey out Tier 1 toggles
        mode:       appMode,           // Make sure the mode is exposed to the frontend
        // Presentation-only Tier 1 switches, already AND-ed with mode capability.
        visibility: resolveTier1Visibility(visibilityRows, features),
    };
};

module.exports = {
  getAll,
  getPublicAll,
  getPublicGroup,
  getByGroup,
  getDesignState,
  getGroupDefaults: (group) => ({ ...defaultSettings[group] }),
  resetDesignSetting,
  updateKey,
  bulkUpdate,
  getFeatures,
};
