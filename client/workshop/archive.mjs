import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';

const moduleId = 'virtual:storefront-workshop';
const devPath = '/__storefront-workshop.zip';

function makeArchive(root) {
  const entries = {};
  const add = (name, from = name) => { entries[name] = readFileSync(path.resolve(root, from)); };
  const addTree = (directory, include = () => true) => {
    for (const entry of readdirSync(path.resolve(root, directory), { withFileTypes: true })) {
      const name = `${directory}/${entry.name}`;
      if (!include(name)) continue;
      if (entry.isDirectory()) addTree(name, include);
      else if (entry.isFile()) add(name);
    }
  };

  addTree('src', name => {
    if (name === 'src/test') return false;
    const entry = /^src\/storefront\/themes\/([^/]+)/.exec(name)?.[1];
    return !entry || ['registry.js', 'ReactThemeView.jsx'].includes(entry);
  });
  addTree('public');
  for (const key of Object.keys(entries)) {
    entries[`client/${key}`] = entries[key];
    delete entries[key];
  }
  const shared = path.resolve(root, '../shared');
  for (const entry of readdirSync(shared, { withFileTypes: true })) {
    if (entry.isFile()) add(`shared/${entry.name}`, `../shared/${entry.name}`);
  }
  for (const name of ['horizon', 'detail', 'nocturne', 'solstice']) {
    add(`client/public/demo-media/${name}.webp`, `src/storefront/themes/aster-vale/assets/${name}.webp`);
  }
  add('client/index.html', 'index.html');
  add('package-lock.json');
  add('vite.config.mjs', 'workshop/preview.config.mjs');
  for (const name of ['demo-api.mjs', 'demo-data.mjs', 'rename.mjs']) add(`preview/${name}`, `workshop/${name}`);
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  pkg.scripts = { dev: 'vite', build: 'vite build', preview: 'vite preview', rename: 'node preview/rename.mjs' };
  entries['package.json'] = strToU8(JSON.stringify(pkg, null, 2) + '\n');

  return zipSync(entries, { level: 3 });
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
      let archive;
      server.watcher.on('change', () => { archive = undefined; });
      server.watcher.on('add', () => { archive = undefined; });
      server.watcher.on('unlink', () => { archive = undefined; });
      server.middlewares.use(devPath, (_request, response, next) => {
        try {
          archive ||= makeArchive(root);
          response.setHeader('Content-Type', 'application/zip');
          response.setHeader('Cache-Control', 'no-store');
          response.end(Buffer.from(archive));
        } catch (error) {
          next(error);
        }
      });
    },
    resolveId(id) {
      if (id === moduleId) return '\0' + id;
    },
    load(id) {
      if (id !== '\0' + moduleId) return;
      if (command === 'serve') return `export default ${JSON.stringify(devPath)};`;
      const asset = this.emitFile({ type: 'asset', name: 'storefront-workshop.zip', source: makeArchive(root) });
      return `export default import.meta.ROLLUP_FILE_URL_${asset};`;
    },
  };
}
