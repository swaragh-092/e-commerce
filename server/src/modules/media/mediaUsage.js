'use strict';

const { PERMISSIONS } = require('../../config/permissions');

// Build the pattern from a stored URL and escape SQL LIKE wildcard characters.
const htmlPath = `replace(replace(replace(ltrim("Media"."url", '/'),
  chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_')`;

const htmlReferences = (source, html, condition) => `FROM ${source}
  CROSS JOIN LATERAL regexp_matches(${html},
    '<(?:img\\y[^>]*?\\ssrc|a\\y[^>]*?\\shref)="(https?://[^/"?#]+)?([^"?#]+)', 'gi') AS reference(parts)
  WHERE (${condition}) AND ${html} LIKE '%' || ${htmlPath} || '%'
    AND (
      "Media"."url" = COALESCE(reference.parts[1], '') || reference.parts[2]
      OR ((reference.parts[1] IS NULL OR lower(reference.parts[1]) = ANY(__MEDIA_ORIGINS__))
        AND "Media"."url" IN (reference.parts[2], '/' || reference.parts[2]))
    )`;

const jsonReferences = (source, value, condition = 'TRUE') => `FROM ${source}
  CROSS JOIN LATERAL jsonb_path_query(${value}, 'strict $.** ? (@.type() == "string" && @ == $url)',
    jsonb_build_object('url', "Media"."url")) AS reference
  WHERE ${condition}`;

const permissionByType = {
  Product: [PERMISSIONS.PRODUCTS_READ, PERMISSIONS.PRODUCTS_UPDATE],
  Category: [PERMISSIONS.CATEGORIES_READ],
  Brand: [PERMISSIONS.BRANDS_READ, PERMISSIONS.BRANDS_MANAGE, PERMISSIONS.PRODUCTS_READ],
  Tag: [PERMISSIONS.PRODUCTS_READ, PERMISSIONS.PRODUCTS_CREATE, PERMISSIONS.PRODUCTS_UPDATE],
  Gallery: [PERMISSIONS.GALLERY_READ],
  Blog: [PERMISSIONS.BLOGS_READ, PERMISSIONS.BLOGS_MANAGE],
  Page: [PERMISSIONS.PAGES_READ, PERMISSIONS.PAGES_MANAGE],
  'SEO override': [PERMISSIONS.SETTINGS_READ],
  Menu: [PERMISSIONS.MENUS_READ],
  'Attribute value': [PERMISSIONS.ATTRIBUTES_READ],
  Theme: [PERMISSIONS.SETTINGS_READ],
  'Store setting': [PERMISSIONS.SETTINGS_READ],
  'Design draft': [PERMISSIONS.SETTINGS_MANAGE],
};

const galleryReferences = [
  ['FROM galleries AS gallery', '', 'gallery.cover_media_id = "Media"."id"', "'Cover'"],
  ['FROM gallery_items AS item', 'JOIN galleries AS gallery ON gallery.id = item.gallery_id',
    'item.media_id = "Media"."id"', "'Gallery item'"],
].map(([from, galleryJoin, where, placement]) => [
  'Gallery', 'gallery.id', 'gallery.title', placement,
  `${from} WHERE ${where}`,
  `${from} ${galleryJoin}
    LEFT JOIN LATERAL (
      SELECT post.id, post.title FROM blog_posts AS post
      WHERE NOT gallery.is_showcase AND post.deleted_at IS NULL
        AND (post.gallery_id = gallery.id OR (post.gallery_id IS NULL AND post.slug || '-gallery' = gallery.slug))
      ORDER BY (post.gallery_id IS NOT NULL) DESC, post.id LIMIT 1
    ) AS blog ON TRUE WHERE ${where}`,
]);

// Counts, filters, deletion protection and details use the same saved placements.
const references = [
  ['Tag', 'id', 'name', "'Image'", 'FROM tags WHERE image_id = "Media"."id"'],
  ['Category', 'category.id', 'category.name', 'reference.placement', `FROM categories AS category
    CROSS JOIN LATERAL (VALUES (category.image, 'Photo'), (category.icon, 'Icon'),
      (category.banner_image, 'Banner'), (category.og_image, 'Social image')) AS reference(url, placement)
    WHERE reference.url = "Media"."url"`],
  ['Brand', 'id', 'name', "'Logo'", 'FROM brands WHERE image = "Media"."url"'],
  ['Product', 'product.id', 'product.name', "CASE WHEN variant.id IS NULL THEN 'Product photo' ELSE 'Variant photo' END",
    `FROM product_images AS image
    JOIN products AS product ON product.id = image.product_id AND product.deleted_at IS NULL
    LEFT JOIN product_variants AS variant ON variant.id = image.variant_id AND variant.deleted_at IS NULL
    WHERE (image.media_id = "Media"."id" OR (image.media_id IS NULL AND image.url = "Media"."url"))
      AND (image.variant_id IS NULL OR variant.id IS NOT NULL)`],
  ['Product', 'product.id', 'product.name', "'Variant photo'", `FROM product_variants AS variant
    JOIN products AS product ON product.id = variant.product_id AND product.deleted_at IS NULL
    WHERE variant.media_id = "Media"."id" AND variant.deleted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM product_images AS image
        WHERE image.variant_id = variant.id AND image.product_id = variant.product_id
          AND (image.media_id = variant.media_id OR (image.media_id IS NULL AND image.url = "Media"."url"))
      )`],
  ['Product', 'id', 'name', "'Social image'", 'FROM products WHERE og_image = "Media"."url" AND deleted_at IS NULL'],
  ...galleryReferences,
  ['Blog', 'id', 'title', "'Featured image'", 'FROM blog_posts WHERE featured_image_id = "Media"."id" AND deleted_at IS NULL'],
  ['Page', 'id', 'title', "'Banner'", 'FROM pages WHERE banner_url = "Media"."url" AND deleted_at IS NULL'],
  ['SEO override', 'id', 'path', "'Social image'", 'FROM seo_overrides WHERE og_image = "Media"."url"'],
  ['Menu', 'menu.id', 'menu.name', "'Link'", `FROM menu_items AS item JOIN menus AS menu ON menu.id = item.menu_id
    WHERE item.url = "Media"."url" AND item.target_type = 'custom_url'
      AND item.deleted_at IS NULL AND menu.deleted_at IS NULL`],
  ['Account avatar', null, null, null, `FROM user_profiles AS profile JOIN users AS account ON account.id = profile.user_id
    WHERE profile.avatar = "Media"."url" AND account.deleted_at IS NULL`],
  ['Attribute value', 'id', 'COALESCE(display_label, value)', "'Swatch'", 'FROM attribute_values WHERE image_url = "Media"."url"'],
  ['Attribute value', 'id', 'COALESCE(display_label, value)', "'Gallery image'", `FROM attribute_values
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(metadata->'images') = 'array' THEN metadata->'images' ELSE '[]'::jsonb END
    ) AS attribute_image(image)
    WHERE COALESCE(image->>'mediaId', image->>'media_id') = "Media"."id"::text
      OR (COALESCE(image->>'mediaId', image->>'media_id') IS NULL AND image->>'url' = "Media"."url")`],
  ['Order history', null, null, null, 'FROM order_items WHERE snapshot_image = "Media"."url"'],
  ['Theme', 'id', 'name', "'Preview image'", `FROM theme_packages WHERE preview_image = "Media"."url"
    AND (package_data #>> '{meta,previewImage}') IS DISTINCT FROM preview_image`],
  ['Store setting', 'id', `"group" || ' / ' || key`, "'Setting value'", jsonReferences('settings', 'value')],
  ['Design draft', 'id', 'draft_key', "'Draft asset'", jsonReferences('design_drafts', 'payload', "status = 'draft'")],
  ['Theme', 'id', 'name', "'Theme asset'", jsonReferences('theme_packages', 'package_data')],
  ['Page', 'id', 'title', "'Page content'", htmlReferences('pages', 'content', 'deleted_at IS NULL')],
  ['Blog', 'id', 'title', "'Blog content'", htmlReferences('blog_posts', 'content', 'deleted_at IS NULL')],
  ['Product', 'id', 'name', "'Description'", htmlReferences('products', 'description', 'deleted_at IS NULL')],
  ['Product', 'product.id', 'product.name', "'Product tab'", htmlReferences(
    'product_tabs AS tab JOIN products AS product ON product.id = tab.product_id', 'tab.content', 'product.deleted_at IS NULL',
  )],
];

exports.mediaUsageCountSql = (origins) => `(${references
  .map(([, , , , from]) => `(SELECT COUNT(*) ${from.replaceAll('__MEDIA_ORIGINS__', origins)})`).join(' +\n')})`;

exports.mediaInUseSql = (origins) => `(${references
  .map(([, , , , from]) => `EXISTS (SELECT 1 ${from.replaceAll('__MEDIA_ORIGINS__', origins)})`).join(' OR\n')})`;

exports.mediaUsageDetailsSql = (permissions, origins) => {
  const canRead = (type) => permissionByType[type]?.some((permission) => permissions.includes(permission));
  const placements = references.map(([type, id, name, placement, from, galleryFrom]) => {
    if (galleryFrom) {
      const showGallery = `gallery.is_showcase AND ${canRead('Gallery')}`;
      const showBlog = `NOT gallery.is_showcase AND ${canRead('Blog')}`;
      return `SELECT CASE WHEN gallery.is_showcase THEN 'Gallery' ELSE 'Blog' END AS type,
        CASE WHEN ${showGallery} THEN gallery.id WHEN ${showBlog} THEN COALESCE(blog.id, gallery.id) END AS id,
        CASE WHEN ${showGallery} THEN gallery.title WHEN ${showBlog} THEN COALESCE(blog.title, gallery.title) END AS name,
        CASE WHEN ${showGallery} OR ${showBlog} THEN ${placement} END AS placement ${galleryFrom}`;
    }
    const showName = canRead(type);
    return `SELECT '${type}' AS type, ${showName ? id : 'NULL'}::uuid AS id,
      (${showName ? name : 'NULL'})::text AS name, (${showName ? placement : 'NULL'})::text AS placement ${from}`;
  }).join('\nUNION ALL\n').replaceAll('__MEDIA_ORIGINS__', origins);

  return `SELECT details.* FROM media AS "Media"
    CROSS JOIN LATERAL (
      WITH owners AS MATERIALIZED (
        SELECT type, id, name, ARRAY_AGG(DISTINCT placement ORDER BY placement)
          FILTER (WHERE placement IS NOT NULL) AS placements, COUNT(*)::int AS count
        FROM (${placements}) AS reference
        GROUP BY type, id, name
      )
      SELECT page.*, summary.total FROM (SELECT COUNT(*)::int AS total FROM owners) AS summary
      LEFT JOIN LATERAL (
        SELECT * FROM owners ORDER BY type, name, id LIMIT :limit OFFSET :offset
      ) AS page ON TRUE
    ) AS details
    WHERE "Media"."id" = :id
    ORDER BY details.type, details.name, details.id`;
};
