'use strict';

const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const yauzl = require('yauzl');
const { parse } = require('@babel/parser');
const { zipSync } = require('fflate');
const { ThemePackage } = require('../index');
const { manifest } = require('../settings/reactThemes');
const { themeIdPattern, assetPattern, validateThemeDefinition } = require('../../../../shared/react-theme-definition.cjs');
const AppError = require('../../utils/AppError');

const SOURCE_KIND = 'react-source';
const MAX_WORKSHOP = 48 * 1024 * 1024;
const MAX_SOURCE = 12 * 1024 * 1024;
const maxMetadata = 128 * 1024;
const sourcePath = /^(?:[\w-]+\/)*[\w-]+(?:\.[\w-]+)*\.(?:js|jsx|ts|tsx|css|json)$/i;
const toolingPath = /(?:^|\/)(?:node_modules|dist|coverage|__tests__)\/|(?:^|\/)(?:package(?:-lock)?\.json|tsconfig(?:\.[\w-]+)?\.json|[\w-]+\.config\.\w+|[^/]+\.(?:test|spec)\.\w+)$/i;

const fail = message => { throw new AppError('VALIDATION_ERROR', 400, message); };
const openArchive = promisify(yauzl.fromBuffer);

async function listEntries(archive) {
  const files = new Map();
  let count = 0;
  await new Promise((resolve, reject) => {
    archive.on('entry', entry => {
      if (++count > 16000) return reject(new Error('Too many files. Exclude node_modules when zipping your project.'));
      if (!entry.fileName.endsWith('/')) {
        if (files.has(entry.fileName)) return reject(new Error('The ZIP contains duplicate file names.'));
        files.set(entry.fileName, entry);
      }
      archive.readEntry();
    });
    archive.on('end', resolve);
    archive.on('error', reject);
    archive.readEntry();
  });
  return files;
}

async function readEntry(archive, entry, limit) {
  if (!entry || entry.uncompressedSize > limit || entry.isEncrypted()) {
    throw new Error('A required file is missing, encrypted, or too large.');
  }
  const fileType = (entry.externalFileAttributes >>> 16) & 0o170000;
  if (fileType && fileType !== 0o100000) throw new Error('Theme files must be regular files.');
  const stream = await promisify(archive.openReadStream.bind(archive))(entry);
  const chunks = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > limit) throw new Error('A theme file exceeds its size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function literal(node, depth = 0) {
  if (!node || depth > 24) throw new Error('theme.js must contain a plain exported settings object.');
  const next = part => literal(part, depth + 1);
  if (['StringLiteral', 'NumericLiteral', 'BooleanLiteral'].includes(node.type)) return node.value;
  if (node.type === 'NullLiteral') return null;
  if (node.type === 'ArrayExpression') return node.elements.map(next);
  if (node.type === 'ObjectExpression') {
    const pairs = node.properties.map(property => {
      const key = property.key?.name ?? property.key?.value;
      if (property.type !== 'ObjectProperty' || property.computed || typeof key !== 'string'
          || ['__proto__', 'prototype', 'constructor'].includes(key)) {
        throw new Error('theme.js must use plain property names and values.');
      }
      return [key, next(property.value)];
    });
    return Object.fromEntries(pairs);
  }
  throw new Error('theme.js must use literal metadata and settings.');
}

function readDefinition(buffer) {
  const { program } = parse(buffer.toString('utf8'), { sourceType: 'module' });
  if (program.body.length !== 1 || program.body[0].type !== 'ExportDefaultDeclaration') {
    throw new Error('theme.js must default export its settings definition.');
  }
  return literal(program.body[0].declaration);
}

async function extractThemeSource(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_WORKSHOP) fail('Choose a React project ZIP under 48 MB.');
  let archive;
  try {
    archive = await openArchive(buffer, { lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true });
    const entries = await listEntries(archive);
    const candidates = [...entries.keys()].filter(name => /^(?:[^/]+\/)?workshop\.json$/.test(name));
    if (candidates.length !== 1) throw new Error('The ZIP must contain one workshop.json at the project root.');
    const config = JSON.parse((await readEntry(archive, entries.get(candidates[0]), 1024 * 1024)).toString('utf8'));
    if (config?.version !== 1 || typeof config.themeId !== 'string' || !themeIdPattern.test(config.themeId)) {
      throw new Error('The workshop theme ID or version is invalid.');
    }
    const prefix = candidates[0].slice(0, -'workshop.json'.length) + `client/src/storefront/themes/${config.themeId}/`;
    const selected = [...entries].filter(([name]) => name.startsWith(prefix)).map(([name, entry]) => [name.slice(prefix.length), entry])
      .filter(([name]) => !toolingPath.test(name) && (sourcePath.test(name) || assetPattern.test(name)));
    if (selected.length > 160 || selected.reduce((sum, [, entry]) => sum + entry.uncompressedSize, 0) > MAX_SOURCE) {
      throw new Error('The reusable theme files must total at most 12 MB and 160 files.');
    }
    const files = {};
    for (const [name, entry] of selected) {
      files[name] = await readEntry(archive, entry, name === 'theme.js' ? maxMetadata : MAX_SOURCE);
      if (/\.(?:jsx?|tsx?)$/i.test(name) && name !== 'theme.js') {
        try {
          const { program } = parse(files[name].toString('utf8'), { sourceType: 'module', plugins: ['jsx', 'typescript'] });
          if (name === 'index.jsx' && !program.body.some(node => node.type === 'ExportDefaultDeclaration'
            || node.specifiers?.some(specifier => specifier.exported?.name === 'default'))) {
            throw new Error('index.jsx must export the storefront views as its default export.');
          }
        }
        catch (error) { throw new Error(`${name} contains invalid React source: ${error.message}`); }
      }
      if (name.endsWith('.json')) JSON.parse(files[name].toString('utf8'));
    }
    if (!files['theme.js'] || !files['index.jsx']) throw new Error('The selected theme must contain theme.js and index.jsx.');
    const definition = readDefinition(files['theme.js']);
    validateThemeDefinition(definition, config.themeId, new Set(Object.keys(files).filter(name => assetPattern.test(name))));
    const ordered = Object.fromEntries(Object.keys(files).sort().map(name => [`${definition.id}/${name}`, files[name]]));
    return { definition, archive: Buffer.from(zipSync(ordered, { level: 3 })), fileCount: selected.length };
  } catch (error) {
    fail(error.message || 'The theme ZIP is invalid.');
  } finally {
    archive?.close();
  }
}

async function importThemeSource(buffer, userId) {
  const { definition, archive, fileCount } = await extractThemeSource(buffer);
  if (manifest.themes.some(theme => theme.id === definition.id)) {
    throw new AppError('CONFLICT', 409, 'This ID is already built in. Rename the downloaded theme before uploading.');
  }
  const { id, name, description, version, category } = definition;
  const meta = { slug: id, name, description, version, category };
  const sourceInfo = { fileCount, size: archive.length, sha256: createHash('sha256').update(archive).digest('hex') };
  const [entry, created] = await ThemePackage.findOrCreate({
    where: { slug: `react-source:${id}` },
    defaults: {
      name, description, version, category, source: SOURCE_KIND, createdBy: userId,
      packageData: { meta, sourceInfo, archive: archive.toString('base64') },
    },
  });
  if (!created) throw new AppError('CONFLICT', 409, 'A source upload with this theme ID already exists. Give the new theme a different ID.');
  return { id: entry.id, meta, sourceInfo };
}

async function downloadThemeSource(id) {
  const entry = await ThemePackage.findOne({ where: { id, source: SOURCE_KIND } });
  if (!entry) throw new AppError('NOT_FOUND', 404, 'React theme source was not found.');
  return {
    filename: `${entry.packageData.meta.slug}-release-source.zip`,
    content: Buffer.from(entry.packageData.archive, 'base64'),
  };
}

module.exports = { SOURCE_KIND, MAX_WORKSHOP, extractThemeSource, importThemeSource, downloadThemeSource };
