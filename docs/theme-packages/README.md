# Author a Swaragh theme package

Use the [v3 examples](examples) to start a package for Home, Product, Category, or Wishlist. Each example is a complete importable package. The Home example uses a `fruit` category slug. Replace it with the slug for your catalog before previewing that row.

## Enable autocomplete in VS Code

Add this association to your workspace settings and open a `.theme.json` file.

```json
{
  "json.schemas": [
    {
      "fileMatch": ["**/*.theme.json"],
      "url": "./docs/theme-packages/theme-package.schema.json"
    }
  ]
}
```

Keep the association in editor settings so the uploaded package contains only fields accepted by the importer.

## Validate before upload

From the repository root, run the server validator after installing server dependencies.

```sh
node server/src/scripts/validateThemePackage.js docs/theme-packages/examples/wishlist.theme.json
```

The [JSON Schema](theme-package.schema.json) provides autocomplete and checks shape, known fields, common value limits, and supported section conditions. The server validator also checks custom rules, normalized input, references, and API Builder policy. A server validation error identifies the field path and describes the rejected value or rule.

## Update the schema as the package evolves

Run `node server/src/scripts/generateThemeJsonSchema.js` from the repository root after changing the backend package schema. The theme package tests check that the generated file is current and that every example passes the real import validator.

## Composable storefront designs

In **Store Templates**, choose **Orbi Seeds** or **Market Counter**, select **Storefront layouts**, and click **Try in Designer**. In **Store Designer → Storefront layouts**, select the area to edit. Use **Save draft** to persist it and **Publish** to update the public store. The layout editor previews the actual storefront in desktop, tablet, and mobile frames. **Version history** can restore an earlier layout into a draft for review and publication.

Installing a template selects its storefront layout by default. A version 4 template supplies its own layout document. A version 1–3 template clears the active layout document so its header, homepage and page settings take effect. Clear the layout checkbox to apply only selected settings, such as colors, to the current design.

Orbi Seeds and Market Counter are version 4 package examples in `server/src/modules/theme/builtin/`. Both use the existing app. Orbi selects a social header strip, mobile drawer, editorial seed catalogue, and multi-office footer. Market Counter uses a catalogue-first homepage, compact list, and a sticky product purchase panel. Both use the category-link and office-contact renderers. Orbi's company copy and reference photography live in its package and theme asset directory.

Choose **Custom pages** in **Storefront layouts** to add or edit a page. Set its title, URL slug, cover image and search description. Build the page from blocks such as text, images, tabs, an accordion, galleries, reusable parts and the contact form. Add its URL to a navigation menu or a link block. Pages in a draft preview at their chosen URLs and become public when the draft is published.

Choose **Product** to build a product layout or assign a layout to specific products. Use **Split into product blocks** on an existing whole-page template to position the gallery, summary, variant selector and purchase area, details, reviews and recommendations. The storefront reads all product data and available customer actions from the existing catalog, stock and store-mode settings.

### Contract and compatibility

- A version 4 package has a `storefrontDesign` version 1 document. The published document lives at `storefrontDesign.document` in Settings. Versions 1–3 of the theme package continue to use their existing settings. Routes and regions without document assignments use their legacy layouts and settings.
- Choose shell parts with `shell.header` and `shell.footer`. For a page, the renderer selects an assigned product/category template by record ID, then that route's default template, then the existing page. Within product content, an explicit design layout takes precedence. Otherwise the existing alternate product settings and per-product layout preference keep their previous precedence. The editor can preview a selected alternate without attaching it to a real record.
- `templates`, `parts`, and `patterns` hold named block trees. Inserting a pattern copies its blocks. A reusable-part reference follows its published part. A product or category assignment persists the database ID; a package exports its slug and resolves it in the destination store. An unavailable record falls back to the route default.
- The registry in `shared/storefront-design.json` governs regions, fields, variants, and allowed children. Add a React renderer in the storefront and register its metadata. The editor and backend validation are driven by that registry. The package includes JSON and approved resource references.
- Built-in routes use the movable `page-content` slot. Home may use a fully composed tree, and product templates may use separate product blocks with exactly one gallery, summary and purchase block available on all devices. The header requires its native navigation/action slot.
- `pages` maps available root URL slugs to block trees. Existing CMS pages continue to use `/p/:slug`. Published custom pages receive SEO metadata and appear in the XML sitemap when the Pages feature is enabled.
- Publishing writes the complete design document within the existing settings transaction. History retains that document, and restoring a revision can bring back removed blocks or remove the document to recover the legacy layout. Draft previews stay separate from published settings. Staging a package that creates API Builder endpoints remains unsupported.

### Coverage

| Region or route | Editable through the document | Existing feature controls |
| --- | --- | --- |
| Header and footer | Part selection, block order, announcement placement, logo/menu reference, mobile menu style, contact offices, links, media, desktop/mobile visibility | Header action settings, menus, account and carts |
| Home | Full block tree, including slideshow, editorial blocks and published category links | Legacy home sections can still be rendered through page content |
| Collection and category | Body block tree, core positioning, category assignments and collection layout variants | Native filters, catalog and pagination |
| Product | Body block tree, individual product sections, per-product assignments and layout presets | Catalog data, variant selection, pricing, stock and customer actions |
| Custom pages | URL, title, cover, search description and full body block tree | Published SEO metadata, sitemap and contact endpoint |
| Search, brands, tags, sale, CMS, resources and gallery | Body design around or alongside core content | Native presentation and public content/API behavior |
| Wishlist, enquiry, cart, checkout, payment, auth, account, orders and 404 | Body design around or alongside core content | Core forms, flow-specific layouts and authorization |

Each storefront deployment installs a theme through its own admin and database. Orbi Seeds 1.2.0 uses the editorial navigation, immersive slideshow, live crop groups, company-page covers and product panels. Edit the hero photos, slide captions and statistics in **Home**, the menu and social links in **Header**, and the company pages in **Custom pages**. Stage the updated package to bring those defaults into an older installation.
