# Add a React storefront theme

A React theme ships with the app and appears under **Store Templates → Built-in Templates**. Each client selects and configures it in their own deployment and database.

## Download a starting point

Choose **Download React files** on a template card, extract the ZIP, and open the extracted folder with Node.js 22. Run `npm ci` and `npm run dev`. The standalone project renders the selected storefront with sample categories, a catalogue, product variants, cart, wishlist, checkout, and content pages. Its local demo API needs no separate backend or database. To check the production bundle, run `npm run build` and `npm run preview`.

A registered React template includes its source components, CSS, settings definition, and bundled assets. A preset includes editable React views and the selected preset’s layout and styling as its starting point. Run `npm run rename -- your-theme-id` before creating a new template. Edit the JSX, CSS, and `theme.js` inside `client/src/storefront/themes/your-theme-id/` to see changes through Vite hot reload.

## Submit a finished project

1. Zip the project folder with `workshop.json` at its root and exclude `node_modules` and `client/dist`.
2. In **Store Templates**, click **Upload React project**. The upload validates the selected folder and saves its React source, settings, CSS, and referenced bundled assets in **My Templates**.
3. Click **Download release files** on the saved card. Extract the resulting theme folder to `client/src/storefront/themes/` in the application repo, run the metadata generator, and release the frontend and backend together. The released theme appears under **Built-in Templates**.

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

Open **Store Templates → Built-in Templates**, preview the theme, then select **Use template**. In Store Designer, use the **Edit area** selector to change fields and arrange sections. Save the draft, check the preview on each device, then publish. You can restore a previous publication through **Version history**. Each theme keeps its saved configuration when you switch designs.

Open **My Enquiries template** in the React theme designer, or select **My Enquiries** in the page picker. Use the standard page blocks to arrange content around the enquiry history, then save and publish the draft. **Store Templates → Preview** and the **My Enquiries** link in the Account preview show sample records. Downloaded workshops also include sample enquiry history and let the demo shopper submit another enquiry.

Aster Vale Watches is the first example. Its campaign, collection tiles, materials story, and purchase layout live in `client/src/storefront/themes/aster-vale/`. It uses its own identity and artwork, with inspiration from the collection and materials presentation on the Rado India storefront. [Rado India](https://www.rado.com/en_in/)

For an isolated loopback development store, run `node server/src/scripts/seedAsterValeDemoCatalog.js` with that store's database, uploads, client, and server environment. The seed retains existing fixture products and creates only missing records. It includes a two-variant watch, a sale item, an out-of-stock item, and gallery images.
