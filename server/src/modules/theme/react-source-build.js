'use strict';

const path = require('node:path').posix;
const { parse } = require('@babel/parser');
const { build } = require('esbuild');
const storefrontImports = require('../../../../shared/react-theme-imports.json');
const { assetPattern } = require('../../../../shared/react-theme-definition.cjs');

const loaders = { '.js': 'jsx', '.jsx': 'jsx', '.ts': 'ts', '.tsx': 'tsx', '.json': 'json', '.css': 'css' };
const extensions = Object.keys(loaders);
const namespace = 'theme-source';

function replaceAssetGlobs(contents, name, files) {
  if (!contents.includes('import.meta.glob')) return contents;

  const ast = parse(contents, { sourceType: 'module', plugins: ['jsx', 'typescript'] });
  const edits = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const callee = node.callee;
    if (node.type === 'CallExpression' && callee?.type === 'MemberExpression' && callee.property?.name === 'glob'
      && callee.object?.type === 'MetaProperty' && callee.object.meta.name === 'import' && callee.object.property.name === 'meta') {
      const [pattern, options] = node.arguments;
      const values = Object.fromEntries((options?.properties || []).map(property => [
        property.key?.name || property.key?.value, property.value?.value,
      ]));
      const glob = pattern?.type === 'StringLiteral' && pattern.value.startsWith('.')
        ? path.normalize(path.join(path.dirname(name), pattern.value))
        : '';
      if (glob !== 'assets/*' || values.eager !== true || values.query !== '?url' || values.import !== 'default') {
        throw new Error(`${name} uses an unsupported import.meta.glob. Use an eager assets/* glob with query '?url' and import 'default', or import the assets directly.`);
      }
      const prefix = pattern.value.slice(0, -1);
      const assets = Object.keys(files).filter(file => assetPattern.test(file)).map(file => [
        prefix + path.basename(file), `./${file}`,
      ]);
      edits.push({ start: node.start, end: node.end, text: JSON.stringify(Object.fromEntries(assets)) });
      return;
    }
    Object.values(node).forEach(walk);
  }
  walk(ast.program);
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    contents = contents.slice(0, edit.start) + edit.text + contents.slice(edit.end);
  }
  return contents;
}

async function buildReactTheme(files, themeId) {
  const themeRoot = `/src/storefront/themes/${themeId}`;
  await build({
    entryPoints: ['theme-entry'],
    outdir: '/theme-output',
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    bundle: true,
    write: false,
    jsx: 'automatic',
    legalComments: 'none',
    logLevel: 'silent',
    tsconfigRaw: {},
    define: { 'import.meta.env.DEV': 'false', 'import.meta.env.PROD': 'true', 'import.meta.env.MODE': '"production"' },
    plugins: [{
      name: 'uploaded-theme',
      setup(builder) {
        builder.onResolve({ filter: /.*/ }, args => {
          if (args.kind === 'entry-point') return { path: args.path, namespace };
          if (args.kind === 'url-token' && /^(?:https?:\/\/|\/[^/]|#)/.test(args.path)) {
            return { path: args.path, external: true };
          }
          const relative = args.path.startsWith('.');
          const resolved = relative && path.resolve(themeRoot, path.dirname(args.importer), args.path);
          const dependency = relative && resolved.startsWith('/src/')
            ? resolved.slice('/src/'.length).replace(/\.(?:jsx?|tsx?)$/, '')
            : args.path;
          if ((relative || !args.path.includes('/') || args.path === 'react/jsx-runtime'
              || args.path === 'react-router-dom') && Object.hasOwn(storefrontImports, dependency)) {
            return { path: dependency, namespace: 'storefront-import' };
          }
          if (relative && resolved.startsWith(themeRoot + '/')) {
            const local = resolved.slice(themeRoot.length + 1);
            const candidates = [local, ...extensions.map(ext => local + ext), ...extensions.map(ext => `${local}/index${ext}`)];
            const match = candidates.find(name => Object.hasOwn(files, name));
            if (match) return { path: match, namespace };
            return { errors: [{ text: `Cannot find "${args.path}". Include the file inside the theme folder.` }] };
          }
          return { errors: [{ text: `"${args.path}" is unavailable in the storefront workshop. Use a supported storefront import or bundle a theme-local file.` }] };
        });
        builder.onLoad({ filter: /.*/, namespace: 'storefront-import' }, ({ path: dependency }) => {
          // Check import names against the storefront contract without loading project code.
          const bindings = storefrontImports[dependency].map(name => name === 'default'
            ? 'export default undefined;' : `export const ${name} = undefined;`);
          return { loader: 'js', contents: bindings.join('\n') };
        });
        builder.onLoad({ filter: /.*/, namespace }, ({ path: name }) => {
          if (name === 'theme-entry') {
            return { loader: 'js', contents: 'import theme from "./index.jsx"; export default theme;' };
          }
          if (assetPattern.test(name)) return { loader: 'file', contents: files[name] };
          const loader = /\.module\.css$/i.test(name) ? 'local-css' : loaders[path.extname(name).toLowerCase()];
          const source = files[name].toString('utf8');
          return { loader, contents: ['jsx', 'tsx', 'ts'].includes(loader) ? replaceAssetGlobs(source, name, files) : source };
        });
      },
    }],
  });
}

function summarizeBuildError(error) {
  if (!Array.isArray(error.errors) || !error.errors.length) return 'The theme compiler could not finish. Try building the template again.';
  return error.errors.slice(0, 3).map(({ text, location }) => {
    const file = location?.file?.replace(/^theme-source:/, '');
    const display = file && !file.startsWith('/') ? `${file}:${location.line}:${location.column + 1} — ` : '';
    // Output is rendered as text, with a limit for unusually large diagnostics.
    return (display + text).slice(0, 500);
  }).join('\n');
}

module.exports = { buildReactTheme, summarizeBuildError };
