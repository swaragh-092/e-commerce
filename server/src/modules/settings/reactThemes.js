'use strict';

const manifest = require('../../../../shared/react-storefront-themes.json');
const AppError = require('../../utils/AppError');

const themes = new Map(manifest.themes.map(theme => [theme.id, theme]));
const isReactThemeTarget = (group, key) => group === manifest.group
  && (key === manifest.selection || key.startsWith(manifest.configPrefix));
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validLink = (value, allowHash) => {
  if (!value) return true;
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return false;
  if (/^\/(?!\/)/.test(value) || (allowHash && /^#[a-z0-9][a-z0-9-]*$/i.test(value))) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.username && !url.password);
  } catch {
    return false;
  }
};

function assertReactThemeSetting(key, value) {
  const fail = message => { throw new AppError('VALIDATION_ERROR', 400, message); };
  const themeId = key === manifest.selection ? value : key.slice(manifest.configPrefix.length);
  const theme = themes.get(themeId);
  if (!theme) fail('This React theme is unavailable. Select a theme included in the current release.');
  if (key === manifest.selection) return;

  const assertFields = (fields, definitions, label) => {
    if (!object(fields)) fail(`Invalid settings for ${label}.`);
    for (const [name, input] of Object.entries(fields)) {
      const field = definitions && Object.hasOwn(definitions, name) && definitions[name];
      if (!field) fail(`Unknown setting '${name}' in ${label}.`);
      if (typeof input !== 'string' || input.length > (field.max ?? 2048)) fail(`Invalid value for ${field.label}.`);
      if (field.type === 'color' && !/^#[\da-f]{6}$/i.test(input)) fail(`${field.label} must be a six-digit hex color.`);
      if (field.type === 'select' && !field.values.includes(input)) fail(`Choose a listed option for ${field.label}.`);
      if (field.type === 'link' && !validLink(input, true)) fail(`Enter a valid link for ${field.label}.`);
      if (field.type === 'image') {
        if (input.startsWith('asset:')) {
          if (!theme.assets.includes(input.slice(6))) fail(`Theme image for ${field.label} is missing.`);
        } else if (!validLink(input, false)) fail(`Choose a valid image for ${field.label}.`);
      }
    }
  };
  if (!object(value) || Object.keys(value).some(name => !['settings', 'regions'].includes(name))
      || !object(value.regions)) fail('Invalid React theme configuration.');
  assertFields(value.settings, theme.fields, theme.name);
  const ids = new Set();
  for (const [name, sections] of Object.entries(value.regions)) {
    const region = Object.hasOwn(theme.regions, name) && theme.regions[name];
    if (!region || !Array.isArray(sections) || sections.length > 40) fail(`Invalid theme region '${name}'.`);
    for (const section of sections) {
      if (!object(section) || Object.keys(section).some(key => !['id', 'type', 'enabled', 'settings'].includes(key))
          || typeof section.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(section.id) || ids.has(section.id)
          || !region.allowed.includes(section.type) || typeof section.enabled !== 'boolean') {
        fail(`Invalid or duplicate section in ${region.label}.`);
      }
      ids.add(section.id);
      const definition = theme.sections[section.type];
      assertFields(section.settings, definition.fields, definition.label);
    }
  }
}
module.exports = { manifest, isReactThemeTarget, assertReactThemeSetting };
