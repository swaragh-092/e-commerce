'use strict';

const themeIdPattern = /^[a-z][a-z0-9-]{0,63}$/;
const imageAssetPattern = /^assets\/[\w.-]+\.(?:avif|png|webp|jpe?g|gif|svg)$/i;
const assetPattern = /^assets\/[\w.-]+\.(?:avif|png|webp|jpe?g|gif|svg|woff2?|ttf)$/i;
const types = ['text', 'image', 'link', 'color', 'select'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function validateThemeDefinition(definition, id, assets) {
  const assert = (condition, message) => {
    if (!condition) throw new Error(`React theme ${id}: ${message}`);
  };
  assert(record(definition), 'theme.js must export a definition.');
  assert(typeof id === 'string' && themeIdPattern.test(id) && definition.id === id, 'the folder and definition must have the same valid ID.');
  for (const [key, length] of Object.entries({ name: 255, description: 5000, category: 50, version: 20 })) {
    assert(typeof definition[key] === 'string' && definition[key].trim() && definition[key].length <= length, `invalid ${key}.`);
  }
  assert(/^\d+\.\d+\.\d+$/.test(definition.version), 'version must use major.minor.patch.');
  const checkAsset = asset => assert(typeof asset === 'string' && imageAssetPattern.test(asset) && assets.has(asset), `missing asset ${asset}.`);
  checkAsset(definition.thumbnail);
  const validateFields = (fields = {}) => {
    assert(record(fields), 'fields must be an object.');
    for (const [key, field] of Object.entries(fields)) {
      assert(record(field) && types.includes(field.type) && typeof field.label === 'string' && typeof field.default === 'string', `invalid field ${key}.`);
      if (field.max !== undefined) assert(Number.isInteger(field.max) && field.max > 0 && field.default.length <= field.max, `invalid length for ${key}.`);
      if (field.type === 'select') assert(Array.isArray(field.values) && field.values.every(value => typeof value === 'string') && field.values.includes(field.default), `invalid default for ${key}.`);
      if (field.type === 'color') assert(/^#[\da-f]{6}$/i.test(field.default), `invalid color for ${key}.`);
      if (field.type === 'image' && field.default.startsWith('asset:')) checkAsset(field.default.slice(6));
    }
  };
  validateFields(definition.fields);
  const { groups = [], regions = {}, sections = {}, previewByArea = {} } = definition;
  assert(Array.isArray(groups) && groups.every(group => typeof group === 'string'), 'groups must be a list of names.');
  assert(record(regions) && record(sections) && record(previewByArea), 'sections, regions, and preview routes must be objects.');
  for (const field of Object.values(definition.fields || {})) {
    if (field.group) assert(groups.includes(field.group), `unknown group for ${field.label}.`);
  }
  for (const [area, page] of Object.entries(previewByArea)) {
    assert((groups.includes(area) || Object.hasOwn(regions, area))
      && typeof page === 'string' && (page === 'product' || /^\/(?!\/)/.test(page)), `invalid preview route for ${area}.`);
  }
  for (const section of Object.values(sections)) {
    assert(record(section) && typeof section.label === 'string', 'every section must have a label.');
    validateFields(section.fields);
  }
  for (const region of Object.values(regions)) {
    assert(record(region) && typeof region.label === 'string' && Array.isArray(region.allowed) && Array.isArray(region.defaults)
      && region.defaults.length <= 40 && region.allowed.every(key => Object.hasOwn(sections, key))
      && region.defaults.every(key => region.allowed.includes(key)), 'a region has an unknown section.');
  }
}

module.exports = { themeIdPattern, assetPattern, validateThemeDefinition };
