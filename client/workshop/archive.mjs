import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { strToU8, zipSync } from 'fflate';

const moduleId = 'virtual:storefront-workshop';
const devPath = '/__storefront-workshop.zip';
const themeDirectory = 'src/storefront/themes';
const previewEntry = 'workshop/preview.jsx';

function publicFiles(root) {
  return readdirSync(path.join(root, 'public'), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => '/' + path.relative(path.join(root, 'public'), path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

function lockedPackage(packages, importer, dependency) {
  for (let directory = importer; ; directory = path.posix.dirname(directory)) {
    if (path.posix.basename(directory) !== 'node_modules') {
      const candidate = path.posix.join(directory, 'node_modules', dependency);
      if (packages[candidate]) return candidate;
    }
    if (!directory || directory === '.') return null;
  }
}

function workshopPackage(root, requiredPackages) {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const lock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  const select = (names, declared) => Object.fromEntries(names.map(name => {
    if (!declared[name]) throw new Error(`Declare ${name} in the client package.json before exporting it.`);
    return [name, declared[name]];
  }));

  // MUI's default styling engine loads this optional peer at runtime.
  if (requiredPackages.has('@mui/material') || requiredPackages.has('@mui/system')) {
    requiredPackages.add('@emotion/styled');
  }
  pkg.dependencies = select([...requiredPackages].sort(), { ...pkg.devDependencies, ...pkg.dependencies });
  pkg.devDependencies = select(['@vitejs/plugin-react', 'vite'], pkg.devDependencies);
  pkg.scripts = { dev: 'vite', build: 'vite build', preview: 'vite preview', rename: 'node preview/rename.mjs' };

  const included = new Set();
  function include(importer, name) {
    const key = lockedPackage(lock.packages, importer, name);
    if (!key || included.has(key)) return;
    included.add(key);
    const { dependencies, optionalDependencies, peerDependencies } = lock.packages[key];
    for (const dependency of Object.keys({ ...dependencies, ...optionalDependencies })) include(key, dependency);
    const parent = key.slice(0, Math.max(0, key.lastIndexOf('/node_modules/')));
    for (const peer of Object.keys(peerDependencies || {})) include(parent, peer);
  }
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) include('', name);
  lock.packages = {
    '': { ...lock.packages[''], dependencies: pkg.dependencies, devDependencies: pkg.devDependencies },
    ...Object.fromEntries([...included].sort().map(key => [key, lock.packages[key]])),
  };
  return { pkg, lock };
}

async function makeArchive(root, themeId, availableMedia) {
  const entries = {};
  const add = (name, from) => { entries[name] = readFileSync(path.resolve(root, from)); };
  const selectedTheme = themeId && `${themeDirectory}/${themeId}/`;
  const { metafile } = await build({
    absWorkingDir: root,
    entryPoints: [previewEntry, ...(selectedTheme ? [selectedTheme + 'index.jsx'] : [])],
    outdir: 'workshop-graph',
    write: false,
    metafile: true,
    bundle: true,
    packages: 'external',
    format: 'esm',
    target: 'esnext',
    treeShaking: false,
    logLevel: 'silent',
    loader: { '.avif': 'dataurl', '.gif': 'dataurl', '.jpg': 'dataurl', '.jpeg': 'dataurl', '.png': 'dataurl', '.svg': 'dataurl', '.webp': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' },
    plugins: [{
      name: 'public-assets',
      setup(graph) {
        graph.onResolve({ filter: /^\// }, args => args.kind === 'url-token' ? { external: true } : undefined);
      },
    }],
  });

  const requiredPackages = new Set();
  const media = new Set(availableMedia);
  for (const [input, { imports }] of Object.entries(metafile.inputs)) {
    if (input.startsWith('../shared/')) add(input.slice(3), input);
    else if (input.startsWith('src/') || input === previewEntry) {
      if (/(?:^|\/)admin(?:\/|$)|(?:^|\/)(?:AdminRoutes|AdminLayout|adminService)\./i.test(input)) {
        throw new Error(`The storefront workshop imports admin code from ${input}.`);
      }
      const themeFolder = input.startsWith(themeDirectory + '/') && input.slice(themeDirectory.length + 1).includes('/');
      if (themeFolder && !input.startsWith(selectedTheme || '\0')) {
        throw new Error(`The storefront workshop imports another theme from ${input}.`);
      }
      if (!themeFolder) add(`client/${input}`, input);
    } else {
      throw new Error(`Unexpected source dependency in the storefront workshop: ${input}.`);
    }
    for (const { external, path: specifier } of imports) {
      if (!external) continue;
      if (media.has(specifier)) add('client/public' + specifier, 'public' + specifier);
      else if (!specifier.startsWith('/')) {
        requiredPackages.add(specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/'));
      }
    }
  }

  add('shared/platform-features.json', '../shared/platform-features.json');
  const manifest = JSON.parse(entries['shared/react-storefront-themes.json'].toString());
  // The workshop discovers its theme folder directly, including after a rename.
  entries['shared/react-storefront-themes.json'] = strToU8(JSON.stringify({
    group: manifest.group, selection: manifest.selection, configPrefix: manifest.configPrefix,
  }));
  const html = readFileSync(path.join(root, 'index.html'), 'utf8').replace('/src/main.jsx', '/workshop/preview.jsx');
  entries['client/index.html'] = strToU8(html);
  // Common media used by URL at runtime instead of as module imports.
  for (const name of ['/assets/fresh-arrivals-hero.webp', '/product-placeholder.svg', '/category-placeholder.svg']) {
    add('client/public' + name, 'public' + name);
  }

  add('vite.config.mjs', 'workshop/preview.config.mjs');
  for (const name of ['demo-api.mjs', 'demo-data.mjs', 'rename.mjs']) add(`preview/${name}`, `workshop/${name}`);
  if (selectedTheme?.endsWith('/the-spray-theory/')) add('preview/demo-fragrances.json', 'workshop/demo-fragrances.json');
  const { pkg, lock } = workshopPackage(root, requiredPackages);
  entries['package.json'] = strToU8(JSON.stringify(pkg, null, 2) + '\n');
  entries['package-lock.json'] = strToU8(JSON.stringify(lock, null, 2) + '\n');
  return zipSync(entries, { level: 3 });
}

function registeredThemes(root) {
  return readdirSync(path.join(root, themeDirectory), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && /^[a-z][a-z0-9-]{0,63}$/.test(entry.name))
    .map(entry => entry.name);
}

export function storefrontWorkshop() {
  let root;
  let command;
  return {
    name: 'storefront-workshop',
    configResolved(config) {
      root = config.root;
      command = config.command;
    },
    configureServer(server) {
      const archives = new Map();
      const clear = () => archives.clear();
      server.watcher.add(path.resolve(root, '../shared'));
      for (const change of ['change', 'add', 'unlink']) server.watcher.on(change, clear);
      server.middlewares.use(devPath, async (request, response, next) => {
        try {
          const themeId = new URL(request.originalUrl || request.url, 'http://localhost').searchParams.get('theme') || '';
          const themes = registeredThemes(root);
          if (themeId && !themes.includes(themeId)) {
            response.writeHead(404).end();
            return;
          }
          if (!archives.has(themeId)) archives.set(themeId, makeArchive(root, themeId, publicFiles(root)));
          const archive = await archives.get(themeId);
          response.setHeader('Content-Type', 'application/zip');
          response.setHeader('Cache-Control', 'no-store');
          response.end(Buffer.from(archive));
        } catch (error) {
          clear();
          next(error);
        }
      });
    },
    resolveId(id) {
      if (id === moduleId) return '\0' + id;
    },
    async load(id) {
      if (id !== '\0' + moduleId) return;
      const media = publicFiles(root);
      const publicMedia = `export const publicMedia = ${JSON.stringify(media)};`;
      if (command === 'serve') {
        return `${publicMedia}
          export default themeId => ${JSON.stringify(devPath)} + (themeId ? '?theme=' + encodeURIComponent(themeId) : '');`;
      }
      const entries = await Promise.all(['', ...registeredThemes(root)].map(async themeId => {
        const asset = this.emitFile({
          type: 'asset', name: 'storefront-workshop.zip', source: await makeArchive(root, themeId, media),
        });
        return `${JSON.stringify(themeId)}: import.meta.ROLLUP_FILE_URL_${asset}`;
      }));
      return `${publicMedia}
        const archives = { ${entries.join(', ')} };
        export default themeId => archives[themeId || ''];`;
    },
  };
}
