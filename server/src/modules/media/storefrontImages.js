'use strict';

const { Op } = require('sequelize');
const { Media } = require('../index');
const { sanitizePageContent } = require('../../middleware/sanitize.middleware');

const storefrontOrigins = () => {
  const configured = [
    process.env.CLIENT_URL || 'http://localhost:5173', process.env.APP_URL,
    process.env.ORBI_STOREFRONT_URL, process.env.ORBI_API_ORIGIN,
  ].filter(Boolean).flatMap((value) => value.split(','));
  return new Set(configured.filter((value) => URL.canParse(value))
    .map((value) => new URL(value)).filter(({ protocol }) => ['http:', 'https:'].includes(protocol))
    .map(({ origin }) => origin));
};

// Only match another host's URL if that exact URL is stored in the library.
function mediaPath(src, origins) {
  if (typeof src !== 'string' || !src.trim()) return '';
  const path = src.trim().split(/[?#]/, 1)[0];
  if (/^https?:\/\//i.test(path) && URL.canParse(path)) {
    const url = new URL(path);
    return origins.has(url.origin) ? url.pathname : path;
  }
  if (path.startsWith('uploads/')) return '/' + path;
  return path.startsWith('/uploads/') ? path : '';
}

// Resolve only the URLs referenced by this response, never the entire library.
async function imageTextByUrl(sources, transaction) {
  const origins = storefrontOrigins();
  const paths = new Map();
  const urls = new Set();
  for (const src of sources) {
    const path = mediaPath(src, origins);
    if (!path) continue;
    paths.set(src, path);
    urls.add(path);
    if (path.startsWith('/uploads/')) urls.add(path.slice(1));
  }
  const result = new Map();
  if (!urls.size) return result;
  const rows = await Media.findAll({
    attributes: ['url', 'alt', 'title'],
    where: { url: { [Op.in]: [...urls] }, mimeType: { [Op.like]: 'image/%' } },
    raw: true, transaction,
  });
  const byPath = new Map();
  for (const { url, alt, title } of rows) {
    const text = {};
    const label = alt?.trim();
    if (label && !/\.(?:avif|gif|heic|heif|ico|jpe?g|png|svg|tiff?|webp)$/i.test(label) && !/^product image$/i.test(label)) text.alt = label;
    if (title?.trim()) text.title = title.trim();
    if (text.alt || text.title) byPath.set(mediaPath(url, origins), text);
  }
  for (const [src, path] of paths) {
    if (byPath.has(path)) result.set(src, byPath.get(path));
  }
  return result;
}

// Some records (categories, brands, order snapshots and older product photos)
// only store the URL. Add text to the response without changing the saved row.
async function attachImageText(records, fields = { image: 'imageMedia' }, transaction) {
  const references = [];
  for (const record of records) {
    for (const [source, target] of Object.entries(fields)) {
      if (record?.[source] && !record[target]) references.push({ record, src: record[source], target });
    }
  }
  if (!references.length) return;
  const text = await imageTextByUrl(references.map(({ src }) => src), transaction);
  for (const { record, src, target } of references) {
    if (!text.has(src)) continue;
    if (record.setDataValue) record.setDataValue(target, text.get(src));
    else record[target] = text.get(src);
  }
}

function attachProductImageText(products, transaction) {
  const records = products.flatMap((product) => [product, ...(product.variants || [])]);
  const images = records.flatMap((record) => record.images || []);
  const swatches = records.flatMap((record) => (record.options || []).map((option) => option.value));
  return attachImageText([...images, ...swatches], { url: 'media', imageUrl: 'imageMedia' }, transaction);
}

async function settingsImageText(settings) {
  const urls = new Set();
  function collect(value) {
    if (typeof value === 'string' && /^(?:https?:\/\/[^/]+)?\/?uploads\//i.test(value)) urls.add(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(settings);
  return Object.fromEntries(await imageTextByUrl(urls));
}

// Render rich text from the saved source on every read. The sanitizer parses and
// escapes attribute values, including quotes in merchant-provided image titles.
async function applyContentImages(fields, bannerUrl) {
  const urls = new Set(bannerUrl ? [bannerUrl] : []);
  const images = fields.filter(({ record, key }) => /<img\b/i.test(record[key]));
  if (!images.length && !bannerUrl) return;
  for (const { record, key } of images) {
    sanitizePageContent(record[key], { transformTags: {
      img(tagName, attribs) {
        urls.add(attribs.src);
        return { tagName, attribs };
      },
    } });
  }
  const text = await imageTextByUrl(urls);
  if (!text.size) return;
  const transformTags = {
    img(tagName, attribs) {
      return { tagName, attribs: { ...attribs, ...text.get(attribs.src) } };
    },
  };
  for (const { record, key, sanitize = sanitizePageContent } of images) {
    record[key] = sanitize(record[key], { transformTags });
  }
  return text.get(bannerUrl);
}

module.exports = { storefrontOrigins, imageTextByUrl, attachImageText, attachProductImageText, settingsImageText, applyContentImages };
