'use strict';

const Joi = require('joi');
const registry = require('../../../../shared/storefront-design.json');
const AppError = require('../../utils/AppError');

const idPattern = /^[a-z0-9][a-z0-9-]{0,63}$/;
const id = Joi.string().pattern(idPattern);
const pageSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const reservedPageSlugs = new Set([...registry.reservedPageSlugs,
  ...Object.values(registry.routes).map(({ path }) => path.split('/')[1]),
]);
const isDesignPageSlug = (value) => typeof value === 'string' && value.length <= 64
  && pageSlugPattern.test(value) && !reservedPageSlugs.has(value);
const recordId = Joi.string().guid({ version: ['uuidv4', 'uuidv5'] });
const region = Joi.string().valid('header', 'body', 'footer');
const node = Joi.object({
  id: id.required(),
  type: Joi.string().valid(...Object.keys(registry.blocks)).required(),
  props: Joi.object().unknown(true),
  children: Joi.array().items(Joi.object().unknown(true)).max(24),
  enabled: Joi.boolean(),
  visibility: Joi.string().valid('all', 'mobile', 'desktop'),
}).unknown(false);
const blocks = Joi.array().items(node).max(24).required();
const part = Joi.object({ label: Joi.string().max(120).required(), region: region.required(), blocks });
const routeType = Joi.string().valid(...Object.keys(registry.routes));
const template = Joi.object({
  label: Joi.string().max(120).required(),
  route: routeType.required(),
  layout: Joi.string().max(60),
  blocks,
});
const page = Joi.object({
  title: Joi.string().trim().min(1).max(180).required(),
  description: Joi.string().trim().allow('').max(320),
  coverImage: Joi.string().allow('').max(2048),
  coverStyle: Joi.string().valid(...registry.fields.coverStyle.values),
  coverTitle: Joi.string().trim().min(1).max(180),
  blocks,
});
const productBlocks = Object.entries(registry.blocks).filter(([, spec]) => spec.route === 'product');
const routeLinks = Object.fromEntries(Object.keys(registry.routes).map((key) => [key, id]));
const target = (group, key) => group === registry.group && key === registry.key;
const isTemplateSource = (group, key) => group === registry.group && key === registry.templateSourceKey;

const templateSourceSchema = Joi.object({
  kind: Joi.string().valid('builtin', 'library', 'package').required(),
  name: Joi.string().min(1).max(255).required(),
  slug: Joi.string().pattern(/^[a-z0-9-]+$/).min(2).max(100).required(),
  packageId: Joi.when('kind', { is: 'library', then: Joi.string().guid().required(), otherwise: Joi.forbidden() }),
}).required();

function assertTemplateSource(value) {
  const { error } = templateSourceSchema.validate(value, { convert: false });
  if (error) throw new AppError('VALIDATION_ERROR', 400, error.message);
}

function safeUrl(value, contact = false) {
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return false;
  if (/^\/(?!\/)/.test(value) || /^#[a-z0-9][a-z0-9-]*$/i.test(value)) return true;
  if (contact && /^(mailto:[^@]+@[^@]+|tel:\+?[\d-]+)$/i.test(value)) return true;
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    const parsed = new URL(value);
    return Boolean(parsed.hostname && !parsed.username && !parsed.password);
  } catch {
    return false;
  }
}

function validField(value, field, key) {
  if (typeof value !== 'string') return false;
  if (value === '') return field.type !== 'part';
  if (value.length > (field.max || 2048)) return false;
  if (field.type === 'select') return field.values.includes(value);
  if (field.type === 'id' || field.type === 'part') return idPattern.test(value);
  if (field.type === 'media') return !value.startsWith('#') && safeUrl(value);
  if (field.type === 'url') return safeUrl(value);
  if (field.type === 'color') return /^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(value);
  if (field.type === 'email') return /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value);
  if (field.type === 'phone') return /^\+?[\d(). -]{3,32}$/.test(value);
  if (key === 'contactLinks') {
    return value.split('\n').filter(Boolean).every((line) => {
      const [label, url, extra] = line.split('|');
      return Boolean(label?.trim() && url && !extra && safeUrl(url.trim(), true));
    });
  }
  if (key === 'fontFamily' || key === 'headingFont') return /^[\w ,'-]+$/.test(value);
  return true;
}

function checkTree(tree, area, parts, path, state, ancestors = [], depth = 0, usable = true, childTypes) {
  if (depth > 6) throw new Error(`${path} exceeds the maximum block nesting depth.`);
  const ids = new Set();
  tree.forEach((block, index) => {
    const at = `${path}[${index}]`;
    const error = node.validate(block, { convert: false }).error;
    if (error) throw new Error(`${at}: ${error.message}`);
    if (++state.total > 1500) throw new Error('The expanded design has too many blocks.');
    if (ids.has(block.id)) throw new Error(`${at} duplicates a sibling block ID.`);
    ids.add(block.id);
    const spec = registry.blocks[block.type];
    if (!spec.regions.includes(area)) throw new Error(`${at} cannot be placed in the ${area}.`);
    if ((spec.nestedOnly && !childTypes?.includes(block.type))
        || (spec.route && spec.route !== state.route)
        || (spec.core && !state.allowCore)
        || (block.type === 'page-content' && state.route === 'custom')) {
      throw new Error(`${at} cannot use the ${spec.label} block here.`);
    }
    const props = block.props || {};
    for (const [key, value] of Object.entries(props)) {
      if (!spec.fields.includes(key) || !validField(value, registry.fields[key], key)) {
        throw new Error(`${at}.props.${key} is invalid.`);
      }
    }
    const visible = usable && block.enabled !== false && (!block.visibility || block.visibility === 'all');
    if (spec.core) {
      if (!visible && !spec.optional) throw new Error(`${at} must be available on mobile and desktop.`);
      state.core[block.type] = (state.core[block.type] || 0) + 1;
      if (state.core[block.type] > 1) throw new Error(`${at} duplicates the ${spec.label} block.`);
    }
    if (block.type === 'part') {
      const referenced = Object.hasOwn(parts, props.part) && parts[props.part];
      if (!referenced || referenced.region !== area || ancestors.includes(props.part)) {
        throw new Error(`${at} refers to a missing, incompatible, or circular part.`);
      }
      checkTree(referenced.blocks, area, parts, at, state, [...ancestors, props.part], depth + 1, visible);
    }
    if (block.children) {
      if (!spec.children) throw new Error(`${at} does not support child blocks.`);
      if (spec.maxChildren && block.children.length > spec.maxChildren) throw new Error(`${at} has too many child blocks.`);
      if (spec.childTypes && block.children.some((child) => !spec.childTypes.includes(child?.type)
          || (child.visibility && child.visibility !== 'all'))) {
        throw new Error(`${at} requires ${spec.childTypes.join(', ')} blocks available on all devices.`);
      }
      const allowCore = state.allowCore;
      state.allowCore = allowCore && block.type === 'group';
      checkTree(block.children, area, parts, `${at}.children`, state, ancestors, depth + 1, visible, spec.childTypes);
      state.allowCore = allowCore;
    }
  });
}

const storefrontDesignSchema = Joi.object({
  schemaVersion: Joi.number().valid(registry.version).required(),
  styles: Joi.object(Object.fromEntries(Object.keys(registry.styleFields).map((key) => [key, Joi.string().max(100).allow('')]))),
  shell: Joi.object({ header: id, footer: id }),
  parts: Joi.object().pattern(id, part).max(28),
  patterns: Joi.object().pattern(id, part).max(28),
  templates: Joi.object().pattern(id, template).max(42),
  pages: Joi.object().pattern(Joi.string().pattern(pageSlugPattern).max(64), page).max(40),
  routes: Joi.object(routeLinks),
  assignments: Joi.array().items(Joi.object({ route: routeType.required(), recordId: recordId.required(), template: id.required() })).max(200),
}).unknown(false).custom((doc, helpers) => {
  const parts = doc.parts || {};
  const templates = doc.templates || {};
  const testTree = (tree, area, path, required, route) => {
    const state = { core: {}, total: 0, route, allowCore: true };
    checkTree(tree, area, parts, path, state);
    if (required && !state.core[required]) throw new Error(`${path} requires a ${registry.blocks[required].label} block.`);
    return state.core;
  };
  try {
    if (Buffer.byteLength(JSON.stringify(doc)) > 180 * 1024) throw new Error('The storefront design exceeds 180 KB.');
    for (const [key, value] of Object.entries(doc.styles || {})) {
      if (!validField(value, registry.styleFields[key], key)) throw new Error(`styles.${key} is invalid.`);
    }
    for (const [key, value] of Object.entries(parts)) testTree(value.blocks, value.region, `parts.${key}`);
    for (const [key, value] of Object.entries(doc.patterns || {})) testTree(value.blocks, value.region, `patterns.${key}`);
    for (const [key, value] of Object.entries(templates)) {
      if (value.layout && !registry.routes[value.route].layouts?.includes(value.layout)) throw new Error(`templates.${key}.layout is invalid.`);
      const path = `templates.${key}`;
      const core = testTree(value.blocks, 'body', path, ['home', 'product'].includes(value.route) ? null : 'page-content', value.route);
      if (value.route === 'product') {
        if (core['page-content'] && productBlocks.some(([type]) => core[type])) {
          throw new Error(`${path} mixes main page content with individual product blocks.`);
        }
        if (!core['page-content']) {
          for (const [type, spec] of productBlocks) {
            if (!spec.optional && !core[type]) throw new Error(`${path} requires the ${spec.label} block.`);
          }
        }
      }
    }
    for (const [slug, value] of Object.entries(doc.pages || {})) {
      if (!isDesignPageSlug(slug)) throw new Error(`pages.${slug} uses a reserved storefront URL.`);
      if (value.coverImage && !validField(value.coverImage, registry.fields.image, 'image')) {
        throw new Error(`pages.${slug}.coverImage is invalid.`);
      }
      testTree(value.blocks, 'body', `pages.${slug}`, null, 'custom');
    }
    for (const [area, key] of Object.entries(doc.shell || {})) {
      if (parts[key]?.region !== area) throw new Error(`shell.${area} must reference a ${area} part.`);
      if (area === 'header') testTree(parts[key].blocks, area, `shell.${area}`, 'native-header');
    }
    for (const [key, value] of Object.entries(doc.routes || {})) {
      if (templates[value]?.route !== key) throw new Error(`routes.${key} must reference a ${key} template.`);
    }
    const assigned = new Set();
    for (const entry of doc.assignments || []) {
      const key = `${entry.route}:${entry.recordId.toLowerCase()}`;
      if (!registry.routes[entry.route].assignable || templates[entry.template]?.route !== entry.route || assigned.has(key)) {
        throw new Error(`Invalid or duplicate template assignment for ${key}.`);
      }
      assigned.add(key);
    }
  } catch (error) {
    return helpers.message({ custom: error.message });
  }
  return doc;
}, 'storefront layouts and references');

function assertStorefrontDesign(value) {
  const { error } = storefrontDesignSchema.validate(value, { convert: false });
  if (error) throw new AppError('VALIDATION_ERROR', 400, error.message);
}

// A first publish has no settings row to lock yet. Use the same transaction
// lock for every writer of the document, including direct theme activation.
function lockStorefrontDesign(sequelize, transaction) {
  return sequelize.query("SELECT pg_advisory_xact_lock(hashtext('storefront-design-document'))", { transaction });
}

module.exports = { registry, target, isTemplateSource, storefrontDesignSchema, assertStorefrontDesign, assertTemplateSource, lockStorefrontDesign, isDesignPageSlug };
