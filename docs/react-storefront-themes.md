# Add a React storefront theme

A React theme ships with the app and appears under **Store Templates → Built-in Templates**. Each client selects and configures it in their own deployment and database.

## Download a starting point

Choose **Download React files** on a template card, extract the ZIP, and open the extracted folder with Node.js 22. Run `npm ci` and `npm run dev`. The standalone project renders the selected storefront with sample categories, a catalogue, product variants, cart, wishlist, checkout, and content pages. Its local demo API needs no separate backend or database. To check the production bundle, run `npm run build` and `npm run preview`.

A workshop includes the selected theme and the code and assets its storefront preview needs. The shared storefront supplies customer actions, including cart updates, checkout validation, and API calls. The preview uses these same actions against the local demo API.

A registered React template includes its source components, CSS, settings definition, and bundled assets. A preset includes editable React views and the selected preset’s layout and styling as its starting point. Run `npm run rename -- your-theme-id` before creating a new template. Edit the JSX, CSS, and `theme.js` inside `client/src/storefront/themes/your-theme-id/` to see changes through Vite hot reload.

## Validate a finished project

1. Zip the project folder with `workshop.json` at its root and exclude `node_modules` and `client/dist`.
2. In **Store Templates**, click **Validate React project**, select the ZIP, and click **Validate ZIP**. A user with `settings.manage` can validate. The server reads the theme ID from `workshop.json`, checks the selected theme's settings and assets, and compiles its source in memory to check syntax and imports. It discards the ZIP and build output.
3. If validation fails, correct the reported errors and select the new ZIP in the same dialog. Use the local workshop preview to test the design and shopper interactions.
4. Once validated, copy the theme folder into the app repository at `client/src/storefront/themes/<theme-id>/`. Run `node scripts/generate-react-themes.mjs` from the repository root, then commit the theme and generated manifest and push through the normal CI/CD workflow. The template appears under **Built-in Templates** after deployment.

The validator checks imports against React, React DOM, React Router, and the storefront helpers listed in `shared/react-theme-imports.json`. Keep additional theme-specific code and assets inside the theme folder. CI/CD runs the app's production build with the actual dependencies.

Previously saved source archives appear as **Legacy upload** under **My Templates**. Use **Download release files** to recover the theme folder before deleting a legacy upload.

## Build the theme

1. Create `client/src/storefront/themes/<theme-id>/`. Use the folder name as the stable ID in `theme.js`, then set the display name, version, description, category, and thumbnail.
2. Author React components and CSS in that folder. Export the views from `index.jsx` as a default object. `Header`, `Footer`, and `ProductPage` customize those surfaces. `CategoryHeader` receives the current category's name, description, and image. `pages` can provide views for routes such as `home` and `collection`. The shared storefront renders its existing view for any omitted surface. Scope CSS under `[data-react-store-theme="<theme-id>"]`. Start Vite normally to edit with hot reload.
3. Declare only client-editable values in `theme.js`. The supported fields are `text`, `image`, `color`, `link`, and `select`. Use `asset:assets/<filename>` for bundled image defaults. Define optional field groups and preview routes with `groups` and `previewByArea`. For each editable region, list the allowed section types and their default order. Export each section component from `index.jsx` in `sections` under the matching type.
4. From the repository root, generate the metadata with `node scripts/generate-react-themes.mjs`. Include the generated `shared/react-storefront-themes.json` in the same release as the React components and assets. The frontend build checks that the generated file is current. The backend uses it to validate draft and published values.

## Use the storefront controls

- `Header` receives `slots.actions`, which includes enabled search, cart, wishlist, enquiries, and account controls. Keep it reachable on mobile.
- `ProductPage` receives read-only product identifiers and display data alongside `slots.gallery`, `slots.summary`, `slots.purchase`, `slots.details`, `slots.reviews`, and `slots.recommendations`. The purchase slot includes price, variant options, quantity, and the shared purchase actions. Keep it visible and usable in every layout.
- Collection views can place the existing catalogue using `children`. The app supplies category data to menus and collection sections.
- `regions` contains the rendered sections selected in Store Designer. A footer section can render `slots.policies(title)` to show published links from **Content → Pages**. Keep catalog data and page content in their respective admin screens.
- Keep calls to commerce services, totals, inventory checks, purchase actions, and checkout navigation in the shared storefront. Theme code places and styles the supplied controls.

## Preview and publish

Open **Store Templates → Built-in Templates**, preview the theme, then select **Use template**. In Store Designer, use **Page blocks**, **Header**, **Footer**, and **Store styles**. Select a block in the sidebar or preview to edit it. Save the draft, check the preview on each device, then publish. You can restore a previous publication through **Version history**. Each theme keeps its saved configuration when you switch designs.

Open **My Enquiries template** in the React theme designer, or select **My Enquiries** in the page picker. Use the standard page blocks to arrange content around the enquiry history, then save and publish the draft. **Store Templates → Preview** and the **My Enquiries** link in the Account preview show sample records. Downloaded workshops also include sample enquiry history and let the demo shopper submit another enquiry.

Aster Vale Watches is the first example. Its campaign, collection tiles, materials story, and purchase layout live in `client/src/storefront/themes/aster-vale/`. It uses its own identity and artwork, with inspiration from the collection and materials presentation on the Rado India storefront. [Rado India](https://www.rado.com/en_in/)

The Spray Theory reads product categories and their images, products and variants, brands, journal posts, and content pages from the storefront APIs. The Category menu and mobile drawer use the published catalogue tree. Customize the other header links in **Store Designer → Header → Header menu**, and edit footer links in **Store Designer → Footer**. An About page assigned to top navigation appears in the default header. Menu Builder publishes menus for external sites.

Set the product category slugs in **Store Designer → Catalogue** for the two home product rows. The defaults are `decants` and `bottles`. Leave the row heading blank to display the backend category name. In the **Product categories** section, leave the parent blank to show root categories or enter a category slug to show its children. The workshop supplies sample catalogue and journal data for local development.

For an isolated loopback development store, run `node server/src/scripts/seedAsterValeDemoCatalog.js` with that store's database, uploads, client, and server environment. The seed retains existing fixture products and creates only missing records. It includes a two-variant watch, a sale item, an out-of-stock item, and gallery images.
