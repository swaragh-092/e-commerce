import { strToU8, unzipSync, zip } from 'fflate';
import getWorkshopUrl, { publicMedia } from 'virtual:storefront-workshop';
import { getPresetPreview } from './presetPreview';
import { demoCatalogue } from '../../../../workshop/demo-data.mjs';
import demoFragrances from '../../../../workshop/demo-fragrances.json';

const sources = import.meta.glob('../../../storefront/themes/*/**/*.{js,jsx,ts,tsx,css,json,md}', {
  query: '?raw', import: 'default',
});
const artwork = import.meta.glob('../../../storefront/themes/*/assets/*', { eager: true, query: '?url', import: 'default' });
const watchArtwork = Object.fromEntries(['horizon', 'detail', 'nocturne', 'solstice'].map(name => [
  `/demo-media/${name}.webp`, artwork[`../../../storefront/themes/aster-vale/assets/${name}.webp`],
]));
const publicMediaPaths = new Set(publicMedia);
const unavailableFiles = 'Some template files could not be loaded. Refresh the page and try the download again.';

async function fetchWorkshopFile(url) {
  const response = await fetch(url);
  // A missing asset can return the SPA's index.html with a successful status after a deploy.
  if (!response.ok || /^text\/html\b/i.test(response.headers.get('content-type'))) {
    throw new Error(unavailableFiles);
  }
  return new Uint8Array(await response.arrayBuffer());
}

function collectMedia(value, paths) {
  if (typeof value === 'string') {
    for (const [, path] of value.matchAll(/(?:^|[\s"'(=])(\/(?:assets|themes|demo-media)\/[\w/.%-]+)/g)) {
      if (publicMediaPaths.has(path) || Object.hasOwn(watchArtwork, path)) paths.add(path);
    }
  } else if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
    for (const child of Object.values(value)) collectMedia(child, paths);
  }
}

async function workshopMedia(catalogue, preset, settings, files) {
  const paths = new Set();
  for (const value of [demoCatalogue(catalogue), preset, settings, files]) collectMedia(value, paths);
  return Promise.all([...paths].map(async path => [
    `client/public${path}`, await fetchWorkshopFile(watchArtwork[path] || path),
  ]));
}

const presetInstructions = `
The exported preset supplies the starting layout, styles, and sample content in \`preset.js\`. The React views compose the shared rendering and provide editable markup you can extend or replace. To use the included product layout, import and register \`ProductPage\` in \`index.jsx\`. The original preset layout is used until then.

Preset media references point to files in the platform or the store where the template was created. Copy any store uploads you need into your own media library and update their references.
`;

async function registeredSource(theme) {
  const prefix = `../../../storefront/themes/${theme.id}/`;
  const files = Object.fromEntries(await Promise.all(Object.entries(sources)
    .filter(([path]) => path.startsWith(prefix))
    .map(async ([path, load]) => [path.slice(prefix.length), await load()]))
    .catch(cause => { throw new Error(unavailableFiles, { cause }); }));
  if (!files['index.jsx'] || !files['theme.js']) throw new Error('The React source files are unavailable.');

  await Promise.all(Object.entries(artwork).filter(([path]) => path.startsWith(prefix)).map(async ([path, url]) => {
    files[path.slice(prefix.length)] = await fetchWorkshopFile(url);
  }));

  return { id: theme.id, files };
}

function presetThumbnail(preset) {
  const theme = preset.design?.theme || {};
  const color = (value, fallback) => /^#[\da-f]{6}$/i.test(value) ? value : fallback;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
  <rect width="640" height="360" fill="${color(theme.backgroundColor, '#f3f4f6')}"/>
  <rect width="640" height="60" fill="${color(theme.primaryColor, '#26334e')}"/>
  <rect x="36" y="99" width="255" height="22" rx="5" fill="${color(theme.textColor, '#26334e')}"/>
  <rect x="36" y="146" width="128" height="38" rx="5" fill="${color(theme.secondaryColor, '#3e7f85')}"/>
  <path d="M36 226h176v96H36zm196 0h176v96H232zm196 0h176v96H428z" fill="${color(theme.surfaceColor, '#ffffff')}"/>
</svg>
`;
}

export function createPresetStarter(template) {
  const packageData = template.packageData || template;
  const meta = packageData.meta || {};
  const slug = (meta.slug || 'storefront').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  const id = `${/^[a-z]/.test(slug) ? slug.slice(0, 55) : `theme-${slug}`.slice(0, 55)}-react`;
  const {
    schemaVersion = 3, design, layout, demoContent, storefrontDesign, storefrontAssignments, pageTemplates, componentStyles, sectionPresets,
  } = packageData;
  const preset = { schemaVersion, meta, design, layout, demoContent, storefrontDesign, storefrontAssignments, pageTemplates, componentStyles, sectionPresets };
  const definition = {
    id,
    name: `${meta.name || 'Storefront'} React Starter`,
    description: meta.description || meta.bestFor || 'React views based on the selected storefront template.',
    version: '1.0.0',
    category: meta.category || 'general',
    thumbnail: 'assets/preview.svg',
    groups: ['Navigation', 'Footer', 'Catalogue'],
    previewByArea: { Footer: '/#footer', Catalogue: '/products' },
    fields: {
      headerNote: { group: 'Navigation', type: 'text', label: 'Header message', default: '', max: 160 },
      footerNote: { group: 'Footer', type: 'text', label: 'Footer message', default: '', max: 200 },
      catalogueIntro: { group: 'Catalogue', type: 'text', label: 'Catalogue introduction', default: '', max: 200 },
    },
    sections: {
      introduction: {
        label: 'Introduction',
        fields: {
          title: { type: 'text', label: 'Heading', default: 'Welcome to the store', max: 100 },
          text: { type: 'text', label: 'Description', default: '', max: 300 },
        },
      },
    },
    regions: { home: { label: 'Home', allowed: ['introduction'], defaults: [] } },
  };

  return {
    id,
    files: {
      'theme.js': `export default ${JSON.stringify(definition, null, 2)};\n`,
      'preset.js': `export default ${JSON.stringify(preset, null, 2)};\n`,
      'index.jsx': `import preset from './preset';
import Header from './components/Header';
import Footer from './components/Footer';
import Introduction from './components/Introduction';
import HomePage from './pages/HomePage';
import CollectionPage from './pages/CollectionPage';
import './theme.css';

export default {
  preset,
  Header,
  Footer,
  pages: { home: HomePage, collection: CollectionPage },
  sections: { introduction: Introduction },
};
`,
      'components/Header.jsx': `export default function Header({ settings, slots }) {
  return <>
    {settings.headerNote && <p className="starter-note">{settings.headerNote}</p>}
    {slots.template}
  </>;
}
`,
      'components/Footer.jsx': `export default function Footer({ settings, slots }) {
  return <>
    {slots.template}
    {settings.footerNote && <p className="starter-note">{settings.footerNote}</p>}
  </>;
}
`,
      'components/Introduction.jsx': `export default function Introduction({ settings }) {
  return <section className="starter-intro">
    <h2>{settings.title}</h2>
    {settings.text && <p>{settings.text}</p>}
  </section>;
}
`,
      'pages/HomePage.jsx': `export default function HomePage({ children, regions }) {
  return <>{regions.home}{children}</>;
}
`,
      'pages/CollectionPage.jsx': `export default function CollectionPage({ children, settings }) {
  return <>
    {settings.catalogueIntro && <p className="starter-intro">{settings.catalogueIntro}</p>}
    {children}
  </>;
}
`,
      'pages/ProductPage.jsx': `export default function ProductPage({ slots }) {
  return <div className="starter-intro">
    <div className="starter-product">
      <div>{slots.gallery}</div>
      <section aria-label="Product details and purchase">
        {slots.summary}
        {slots.purchase}
      </section>
    </div>
    {slots.details}
    {slots.reviews}
    {slots.recommendations}
  </div>;
}
`,
      'theme.css': `[data-react-store-theme="${id}"] .starter-note {
  margin: 0;
  padding: .75rem 1.25rem;
  background: var(--store-color-paper, #f3f4f6);
  text-align: center;
}

[data-react-store-theme="${id}"] .starter-intro {
  max-width: 76rem;
  margin-inline: auto;
  padding: clamp(1.25rem, 5vw, 4rem);
}

[data-react-store-theme="${id}"] .starter-product {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
  gap: clamp(1rem, 4vw, 3rem);
}
`,
      'assets/preview.svg': presetThumbnail(preset),
    },
  };
}

export async function downloadReactTheme(template) {
  const theme = template.reactTheme;
  const workshopUrl = getWorkshopUrl(theme?.id);
  if (!workshopUrl) throw new Error('Download the project from your store’s Store Templates page.');
  const preset = theme ? theme.components.preset : (template.packageData || template);
  const [workshop, { id, files }, preview] = await Promise.all([
    fetchWorkshopFile(workshopUrl),
    theme ? registeredSource(theme) : createPresetStarter(template),
    preset ? getPresetPreview(preset, true) : null,
  ]);
  if (preset && !Array.isArray(preview?.draftSettings)) throw new Error('The storefront preview settings are unavailable.');
  const settings = {};
  for (const row of preview?.draftSettings || []) {
    if (row.operation === 'delete' || (row.group === 'storefrontDesign' && row.key.startsWith('reactTheme'))) continue;
    (settings[row.group] ||= {})[row.key] = row.value;
  }
  const name = (template.packageData || template).meta?.name || theme?.name || 'Storefront';
  const root = `${id}-workshop`;
  const catalogue = theme?.id === 'the-spray-theory' ? 'fragrances' : id.includes('orbi') ? 'seeds' : 'watches';
  const entries = {};
  const put = (path, contents) => {
    entries[`${root}/${path}`] = [typeof contents === 'string' ? strToU8(contents) : contents, { level: path.startsWith('client/public/') ? 0 : 3 }];
  };
  const base = unzipSync(workshop);
  for (const [path, contents] of Object.entries(base)) put(path, contents);
  for (const [path, contents] of await workshopMedia(catalogue, preset, settings, files)) put(path, contents);
  if (catalogue === 'fragrances') {
    for (const { image } of demoFragrances) {
      if (files['assets/' + image]) put('client/public/demo-media/spray-theory/' + image, files['assets/' + image]);
    }
  }
  for (const [path, contents] of Object.entries(files)) put(`client/src/storefront/themes/${id}/${path}`, contents);
  put('workshop.json', JSON.stringify({ version: 1, themeId: id, name, catalogue, settings }, null, 2));
  put('README.md', `# ${name} storefront workshop

Use Node.js 22 and run these commands from this directory.

\`\`\`sh
npm ci
npm run dev
\`\`\`

Open the URL Vite prints. The project runs the storefront with local sample
products, categories, customer pages, a shopper, and demo cart and checkout.
Open **My Account → My Enquiries** to preview sample enquiry history and replies.
For a production-style preview, run \`npm run build\` and \`npm run preview\`.

1. For a new theme, run \`npm run rename -- your-unique-theme-id\`.
2. Edit the React views, CSS and assets inside \`client/src/storefront/themes/your-unique-theme-id/\`.
   Set the new template name and editable fields in \`theme.js\`. The storefront
   supplies products, links, and purchase actions through the existing props and slots.
   Add reusable design code and images to your theme folder so they are included in the release.
3. Zip this project folder. Exclude \`node_modules\`, \`client/dist\`, and \`.vite\`.
   In **Store Templates**, choose **Validate React project** to check the theme.
   The ZIP is discarded after the check. If validation fails, fix the reported
   errors and validate the corrected ZIP.
4. Copy your theme folder into the app repository. From the repo root, run
   \`node scripts/generate-react-themes.mjs\`, then commit the theme and generated
   manifest and push through the normal CI/CD workflow. After deployment, open
   **Built-in Templates** to preview the theme or start a draft.

${theme ? '' : presetInstructions}`);
  const archive = await new Promise((resolve, reject) => zip(entries, (error, data) => error ? reject(error) : resolve(data)));
  saveSourceArchive(new Blob([archive], { type: 'application/zip' }), `${root}.zip`);
}

export function saveSourceArchive(archive, filename) {
  const url = URL.createObjectURL(archive);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
