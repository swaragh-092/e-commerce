# E-Commerce Platform — Client Catalog Management Guide
## Comprehensive Manual: Categories, Attributes, and Products Data Management

Welcome to the **Catalog Management Guide**. This guide is prepared specifically for store owners, catalog managers, and operations teams. It provides end-to-end instructions on how to set up, organize, and manage your store's catalog across the three foundational pillars:

1. **Categories Management** — Organizing your storefront taxonomy, navigation menus, and category hierarchies.
2. **Attributes & Variants** — Defining options (Size, Color, Material), visual presentation styles (swatches, buttons, chips), and unit measurements.
3. **Products & Data Management** — Creating products, managing variant matrices, handling stock and pricing, and using **CSV Export & Bulk Product Actions**.

---

## Table of Contents
- [1. Categories Management](#1-categories-management)
  - [1.1 Understanding Category Taxonomy](#11-understanding-category-taxonomy)
  - [1.2 Category Hierarchy: Parent and Subcategories](#12-category-hierarchy-parent-and-subcategories)
  - [1.3 Tree View vs. Flat View](#13-tree-view-vs-flat-view)
  - [1.4 Category Data Fields Reference](#14-category-data-fields-reference)
  - [1.5 Setting Category Icons and Banners](#15-setting-category-icons-and-banners)
  - [1.6 Category Ordering & Navigation](#16-category-ordering--navigation)
  - [1.7 Associating Attributes with Categories](#17-associating-attributes-with-categories)
  - [1.8 Step-by-Step: Creating and Managing Categories](#18-step-by-step-creating-and-managing-categories)
- [2. Attributes & Variants Configuration](#2-attributes--variants-configuration)
  - [2.1 The Role of Attributes in E-Commerce](#21-the-role-of-attributes-in-e-commerce)
  - [2.2 Value Types & Customer Experience](#22-value-types--customer-experience)
  - [2.3 Display Styles & Visual Selectors](#23-display-styles--visual-selectors)
  - [2.4 Managing Units of Measurement](#24-managing-units-of-measurement)
  - [2.5 Managing Values: Colors, Sizes, and Swatches](#25-managing-values-colors-sizes-and-swatches)
  - [2.6 Step-by-Step: Setting Up an Attribute with Swatches](#26-step-by-step-setting-up-an-attribute-with-swatches)
- [3. Products & Product Data Management](#3-products--product-data-management)
  - [3.1 Product Types: Simple, Variable, and Combo](#31-product-types-simple-variable-and-combo)
  - [3.2 Product Data Fields Breakdown](#32-product-data-fields-breakdown)
  - [3.3 Managing Pricing, Taxes & Scheduled Sales](#33-managing-pricing-taxes--scheduled-sales)
  - [3.4 Inventory, SKUs & Reserved Stock](#34-inventory-skus--reserved-stock)
  - [3.5 Media Management: Images & Variant Mapping](#35-media-management-images--variant-mapping)
  - [3.6 Creating Variable Products: Step-by-Step](#36-creating-variable-products-step-by-step)
  - [3.7 Shipping Dimensions & Package Setup](#37-shipping-dimensions--package-setup)
  - [3.8 Custom Product Tabs & SEO Metadata](#38-custom-product-tabs--seo-metadata)
- [4. CSV Export & Bulk Product Actions](#4-csv-export--bulk-product-actions)
  - [4.1 Exporting Catalog Data to CSV](#41-exporting-catalog-data-to-csv)
  - [4.2 Bulk Actions for Existing Products](#42-bulk-actions-for-existing-products)
- [5. Best Practices & Troubleshooting](#5-best-practices--troubleshooting)

---

# 1. Categories Management

Categories form the spine of your e-commerce store. They define how customers browse your website, appear in search engine breadcrumbs, and allow customers to filter products intuitively.

## 1.1 Understanding Category Taxonomy
- **Categories** are hierarchical grouping containers (e.g., *Men > Apparel > T-Shirts*).
- A product can belong to **multiple categories** simultaneously (e.g., *Summer Collection* and *T-Shirts*).
- Categories also serve as template presets: attributes assigned to a category automatically become available to all products assigned to that category.

## 1.2 Category Hierarchy: Parent and Subcategories
Your store supports infinite nesting of categories:
- **Root / Parent Category**: Top-level departments visible on the main menu bar (e.g., `Electronics`, `Clothing`, `Home & Living`).
- **Child / Subcategory**: Nested sections under a parent (e.g., `Men's Wear` under `Clothing`).
- **Grandchild Category**: Deeply nested product groupings (e.g., `Graphic Tees` under `Men's Wear`).

## 1.3 Tree View vs. Flat View
Navigate to **Admin > Catalog > Categories**. You will find two view modes in the top toolbar:
1. **Tree View (Default)**:
   - Displays your categories in an expandable folder-tree hierarchy on the left.
   - Clicking any category expands its child nodes and displays its subcategories, direct products, and metadata on the right panel.
   - Ideal for browsing deep catalogs and organizing department levels.
2. **Flat View**:
   - Displays all categories in a tabular list with full breadcrumb hierarchy paths (e.g., `Clothing > Men > T-Shirts`).
   - Includes quick action buttons: **Add Subcategory**, **Edit**, and **Delete**.
   - Ideal for searching categories quickly or doing bulk audits.

## 1.4 Category Data Fields Reference

| Field Name | Required | Description | Example |
| :--- | :---: | :--- | :--- |
| **Category Name** | **Yes** | The public display name shown in menus, breadcrumbs, and headers. | `Running Shoes` |
| **Parent Category** | No | The parent under which this category is nested. Leave empty for Root categories. | `Men > Footwear` |
| **Description** | No | Rich marketing copy displayed at the top of the category storefront page. | `High-performance running shoes for trail and track.` |
| **Custom Heading (H1)** | No | Custom SEO H1 tag if you want it to differ from the category name. | `Premium Men's Trail & Road Running Shoes` |
| **Category Image** | No | Thumbnail/Hero image displayed on category cards and collection pages. | `media/categories/running-hero.jpg` |
| **Category Icon** | No | Visual icon displayed in navigation menus and category pills. | `DirectionsRun` (or SVG icon) |
| **Banner Image** | No | Wide header banner displayed across the top of the category collection page. | `media/banners/footwear-banner.jpg` |
| **Meta Title** | No | Browser title tag for Google and search engines (recommended 50–60 chars). | `Buy Men's Running Shoes Online \| Best Prices` |
| **Meta Description** | No | Snippet shown beneath Google search results (recommended 140–160 chars). | `Explore our durable, lightweight running shoes designed for ultimate comfort and grip.` |
| **Meta Keywords** | No | Comma-separated search keywords. | `running shoes, sneakers, trail runners, athletic footwear` |
| **OpenGraph Image** | No | Preview image shown when the category link is shared on WhatsApp, Facebook, Twitter. | `media/og/running-shoes-share.jpg` |

## 1.5 Setting Category Icons and Banners
- **Visual Category Icons**: Use the built-in **Category Icon Picker** to choose from hundreds of intuitive vector icons (e.g., clothing hangers, phones, watches, home items). This renders cleanly on mobile menus without requiring heavy graphics.
- **Media Upload**: Click **Choose Image** or **Choose Banner** to open the media gallery. You can upload new files directly or select from existing high-resolution imagery.

## 1.6 Category Ordering & Navigation
- In the Tree View, use the **Up / Down arrow controls** on any category row to reorder its position among siblings.
- The order configured here directly governs the display sequence in the storefront navigation bar, dropdown menus, and sidebar filters.

## 1.7 Associating Attributes with Categories
- In the Category details panel, click **Manage Attributes** (or the Settings icon).
- This opens the **Category Attributes Dialog**. Here you can link predefined attributes (e.g., *Shoe Size*, *Shoe Width*, *Color*) directly to the category.
- When creating a product under this category, those attributes will automatically be suggested, saving your team hours of repetitive configuration.

## 1.8 Step-by-Step: Creating and Managing Categories
1. Navigate to **Catalog > Categories** in your Admin Portal.
2. Click **+ Add Category** in the top-right corner.
3. Enter the **Name** (e.g., `Sneakers`). The URL slug is generated automatically.
4. Select a **Parent Category** if this is a subcategory (e.g., `Footwear`), or leave blank to make it a primary root category.
5. Upload a **Category Image** and select a **Category Icon**.
6. Expand the **SEO Settings** section to review the **Meta Title** and **Description**.
7. Click **Create Category**.
8. To add a child directly, click the **+ (Add Child)** icon next to any category row.

---

# 2. Attributes & Variants Configuration

Attributes define the selectable parameters and specifications of your products. Without attributes, customers cannot choose their size, pick a colorway, or filter by material.

## 2.1 The Role of Attributes in E-Commerce
An **Attribute** represents a characteristic, while **Attribute Values** are the distinct choices available:
- **Attribute**: `Color` &rarr; **Values**: `Black`, `Navy Blue`, `Crimson`, `Heather Gray`.
- **Attribute**: `T-Shirt Size` &rarr; **Values**: `XS`, `S`, `M`, `L`, `XL`, `XXL`.
- **Attribute**: `Storage Capacity` &rarr; **Values**: `128 GB`, `256 GB`, `512 GB`, `1 TB`.

Attributes are managed globally under **Catalog > Attributes** so they can be reused across hundreds of products consistently.

## 2.2 Value Types & Customer Experience
When creating an attribute, the **Value Type** specifies the nature of the data. This informs the storefront how to validate, sort, and display the options:

| Value Type | What It Represents | Automatic Display Behaviour |
| :--- | :--- | :--- |
| **Color** | Color selections with hex color codes or color names. | Displays as circular color swatches. |
| **Pattern** | Pattern styles (e.g. Striped, Polka Dot, Camo). | Displays as image or pattern swatches. |
| **Size** | Apparel, footwear, or physical sizing codes. | Displays as rectangular buttons in natural size order. |
| **Weight** | Product weights (e.g., 250 g, 500 g, 1 kg). | Displays as buttons with unit labels. |
| **Length / Dimension** | Physical dimensions (e.g., 10 cm, 15 cm, 20 cm). | Displays as buttons or pill chips. |
| **Storage** | Digital memory (e.g., 64 GB, 128 GB, 256 GB). | Displays as buttons. |
| **Volume** | Liquid or capacity volume (e.g., 100 ml, 250 ml, 1 L). | Displays as buttons. |
| **Material** | Construction material (e.g., 100% Cotton, Genuine Leather). | Displays as compact chips or dropdown. |
| **Number** | Pure numerical values (e.g., Pack of 3, 6, 12). | Displays as buttons. |
| **Text** | General textual attributes (e.g., Finish: Matte, Glossy). | Displays as text buttons or dropdowns. |

## 2.3 Display Styles & Visual Selectors
You can override the automatic presentation by picking an explicit **Display Style** on the attribute:
1. **Color Swatches**: Renders colored circular swatches. If a value has a hex code (e.g., `#000000`), the customer sees the exact color circle.
2. **Image Swatches**: Renders miniature thumbnail images (ideal for wood finishes, fabric patterns, or multi-tone designs).
3. **Buttons**: Crisp rectangular button selectors. This is the industry standard for clothing sizes (`S`, `M`, `L`).
4. **Chips**: Compact, modern rounded pill tags. Excellent for short specifications.
5. **Radio Buttons**: Classic radio list with explicit labels.
6. **Dropdown**: Clean `<select>` menu. Best for long lists (e.g. 15+ ring sizes) to prevent page clutter.
7. **Text Labels**: Clean text list with underline hover states.

## 2.4 Managing Units of Measurement
For attributes with physical measurements (Weight, Length, Storage, Volume), your store features an integrated **Unit Catalog**:
- Choose the **Unit Category** (e.g., `Weight`).
- The system enables standardized unit attachments (e.g., `g`, `kg`, `oz`, `lb`).
- This guarantees uniform formatting on the customer-facing storefront and prevents data inconsistencies.

## 2.5 Managing Values: Colors, Sizes, and Swatches
In the **Catalog > Attributes** table, click the **Values icon (List icon)** on any row:
- **Adding a Value**:
  - Enter the **Value Name** (e.g., `Forest Green`).
  - For Color attributes: Enter the **Hex Code** (e.g., `#228B22`) or pick from the color palette.
  - For Sizing: Set the **Sort Order** so that `XS` appears before `S`, and `M` appears before `L` (alphabetical sorting would put `L` before `M`, which frustrates customers).
  - For Pattern/Image: Upload a small thumbnail swatch image.
- **Storefront Live Preview**: The Admin screen features a real-time **Storefront Presentation Preview** box, showing you exactly how the selector will appear to customers on desktop and mobile before you save!

## 2.6 Step-by-Step: Setting Up an Attribute with Swatches
1. Go to **Catalog > Attributes** and click **+ Add Attribute**.
2. Name the attribute `Color`.
3. Set **Value Type** to `Color`.
4. Set **Display Style** to `Color swatches`.
5. Click **Save Attribute**.
6. In the list, click the **Manage Values** icon on the new `Color` row.
7. Add your values:
   - Name: `Midnight Black`, Color Code: `#0F172A`.
   - Name: `Arctic White`, Color Code: `#F8FAFC`.
   - Name: `Royal Blue`, Color Code: `#1D4ED8`.
8. Check the **Live Preview** card. The interactive color swatches will render immediately.
9. Click **Close**. Your attribute is now ready to be attached to products.

---

# 3. Products & Product Data Management

The Products section is where your store's inventory, pricing, marketing copy, and media assets come together.

## 3.1 Product Types: Simple, Variable, and Combo
Your catalog supports three specialized product architectures:

1. **Simple Product**:
   - A single standalone item with no customer choices.
   - Has its own direct Price, Sale Price, SKU, and Stock Quantity.
   - Example: *Stainless Steel Water Bottle (750ml)*, *Hardcover Book*.
2. **Variable Product**:
   - A product with selectable choices (variants) generated from attributes.
   - Has a base display price, but **each variant combination** has its own unique SKU, independent stock, individual price, and image.
   - Example: *Cotton Crewneck T-Shirt* with sizes `S, M, L` and colors `Black, White`.
3. **Combo Product (Bundle)**:
   - A curated package combining multiple existing products or variants into a single discounted package.
   - Stock is automatically governed by the underlying component products.
   - Example: *Men's Grooming Kit (Shampoo + Conditioner + Beard Oil)*.

## 3.2 Product Data Fields Breakdown

### General Information
- **Product Name**: Clear, descriptive commercial title (e.g., *Men's Lightweight Breathable Running Jacket*).
- **URL Slug**: URL-friendly identifier (e.g., `mens-lightweight-running-jacket`). Automatically refreshed when editing the name.
- **Product Type**: `Simple`, `Variable`, or `Combo`.
- **Categories**: Multi-select picker to assign the product to one or more store categories.
- **Brand**: Optional brand association (e.g., *Nike*, *Apple*, *Puma*).
- **Status**:
  - `Draft`: Saved internally, hidden from customers.
  - `Published`: Live on the storefront, indexed, and purchasable.
  - `Archived`: Retired from storefront but preserved for order history.
- **Storefront State**:
  - `Active`: Visible, priced, and in stock.
  - `Out of Stock`: Visible, but Add-to-Cart disabled or backorder messaging shown.
  - `Unpriced / Catalog Mode`: Visible for viewing only; price and cart disabled.

## 3.3 Managing Pricing, Taxes & Scheduled Sales
- **MRP (Maximum Retail Price / Regular Price)**: The standard base catalog price.
- **Sale Price**: The discounted price offered to customers. Must be strictly lower than the MRP.
- **Scheduled Sales**:
  - **Sale Start Date & Time**: When the discounted pricing goes live automatically.
  - **Sale End Date & Time**: When the sale expires and reverts to regular MRP.
- **Sale Labels / Badges**: Promotional badges displayed over product cards (e.g., `SALE`, `FLAT 20% OFF`, `BESTSELLER`).
- **Tax Configuration**:
  - Specify whether prices are **Tax Inclusive** or **Tax Exclusive**.
  - Enter applicable GST / VAT split rates (e.g. CGST 9% + SGST 9% or IGST 18%).

## 3.4 Inventory, SKUs & Reserved Stock
- **SKU (Stock Keeping Unit)**: Unique alphanumeric warehouse barcode identifier (e.g., `NIK-RN-BLK-042`).
  - Use the built-in **SKU Generator** (`⚡` bolt icon) to generate standardized, clean SKUs automatically based on product and variant names.
- **Stock Quantity**: The total physical units in your warehouse.
- **Reserved Stock**: Units held in active customer shopping carts or pending checkout payment.
- **Available Stock**: Calculated automatically as `Stock Quantity - Reserved Stock`.
- **Low Stock Threshold**: Triggers automated warnings in the Admin Dashboard when inventory dips below this number (default: 10 units).
- **Stock History Ledger**: Click the **History** icon on any product to see the full audit trail of inventory adjustments, order deductions, returns, and manual edits.

## 3.5 Media Management: Images & Variant Mapping
High-converting product pages require high-quality visual galleries:
1. **Adding Images**: Click **Add Media** to open the Media Picker. Select single or multiple images.
2. **Primary Thumbnail**: Click the **Star icon** on any image to mark it as the **Primary Thumbnail**. This image appears on search results, category grids, and cart summaries.
3. **Reordering**: Images display in the exact sequence shown in your gallery editor.
4. **Variant-Specific Images**: When editing a variant (e.g., Red T-Shirt), you can assign a dedicated variant image. When a customer clicks the Red swatch on the storefront, the main gallery will automatically swap to display the Red image!

## 3.6 Creating Variable Products: Step-by-Step
Creating a variable product with multiple sizes and colors is effortless:

1. **Create Base Product**:
   - Go to **Catalog > Products** and click **+ Add Product**.
   - Enter Product Name: `Classic Oxford Shirt`.
   - Select **Product Type**: `Variable Product`.
   - Select your Categories (e.g., `Men > Shirts`).
   - Enter base descriptions and SEO tags.
   - Click **Save Product**.
2. **Assign Attributes**:
   - Once saved, scroll down to the **Attributes & Variants** panel.
   - Add your attributes: select `Color` and `Size`.
   - Select the values you stock:
     - Color: `Sky Blue`, `White`.
     - Size: `S`, `M`, `L`, `XL`.
   - Ensure the checkbox **Use for variants** is checked for both attributes.
3. **Generate Variant Matrix**:
   - Click **Generate Variants** (or **Review Combinations**).
   - The system computes the Cartesian product (2 colors &times; 4 sizes = 8 combinations).
4. **Configure Each Variant**:
   - The matrix renders 8 rows (`Sky Blue / S`, `Sky Blue / M`, etc.).
   - Use the **SKU Generator** to give each row a distinct SKU (e.g., `OXF-BLU-S`).
   - Set the **Price** and initial **Stock Quantity** for each variant.
   - Upload or select colorway photos for the variants.
5. **Save Changes**: Click **Save Variants**. The product is now live with full swatch and button selectors!

## 3.7 Shipping Dimensions & Package Setup
Accurate dimensions prevent shipping charge surprises:
- **Requires Shipping** controls whether checkout asks for shipping. Use **Sell as a download** to attach a file buyers can retrieve after payment.
- **Packing Mode**: `Standard` or `Fragile / Bulky`.
- **Weight**: Enter weight in **grams** (e.g., `450` for 0.45 kg).
- **Dimensions**: Enter **Length &times; Breadth &times; Height in centimeters (cm)**. These numbers are used by integrated shipping couriers (e.g. Shiprocket, FedEx) to calculate volumetric rates.

### Selling digital downloads

1. In **Settings → Catalog → Digital Downloads**, enable file uploads, buyer access, and new digital sales in Ecommerce mode.
2. In **Catalog → Products**, select **Digital Download** in **Product Type** and save as a draft. To sell a different file for each variant, select **Variable Product** and turn on **Sell as a download**.
3. Open **Digital file setup** from **On this page** on desktop or **Jump to section** on mobile. Upload one file up to 20 MB. For a variable product, create the variants in **Inventory & Variants** and upload one file per active variant. Publish after the files pass scanning.
4. Buyers see the file format and size on the product page and in the cart. For a variable product, the product page updates the details with the chosen variant.
5. After payment, buyers can download their files from the confirmation page. Signed-in buyers can also find the files under **My Account → Downloads**. Guests can request an email link from confirmation or recover access from **Guest downloads** using their order number and checkout email. The email link is valid for five minutes after sending.

To run a Razorpay sandbox order, use **Settings → Catalog → Digital Downloads**. With sandbox testing and buyer access enabled and new sales paused, choose a draft and, where applicable, a variant with a scanned file.

Guest links and staff-queued emails require working SMTP. The automatic email setting controls the initial notification that downloads are ready.

## 3.8 Custom Product Tabs & SEO Metadata
- **Product Tabs**: Add custom tabs beneath the product description (e.g., *Fabric & Care*, *Size Guide*, *Shipping & Returns*). You can format content with rich text and bullet lists.
- **Search Engine Optimization (SEO)**:
  - Custom **Meta Title** and **Meta Description** with live preview of how the snippet looks on Google.
  - **OpenGraph Social Image**: The high-impact card graphic shown on social platforms when customers share your product link.

---

# 4. CSV Export & Bulk Product Actions

The product list supports a CSV export of the currently loaded page and bulk actions for selected products. It does not provide an Excel workbook import. Create products and variants in the admin editor.

## 4.1 Exporting Catalog Data to CSV

The CSV includes only the currently loaded page, up to the selected page size. It does not include matching products on other pages. Export each page separately if you need the full filtered result:

1. Navigate to **Admin > Catalog > Products**.
2. Apply any search or filters, then select the page you want to export.
3. Click **Export CSV** in the top action bar.
4. The browser downloads `products-YYYY-MM-DD.csv` with name, SKU, MRP, sale price, available stock, and storefront state.

## 4.2 Bulk Actions for Existing Products

Select product rows in **Admin > Catalog > Products** to reveal the available bulk actions. Depending on your permissions and the store's pricing mode, you can set storefront state, delete selected products, or apply and remove a sale. Bulk sale actions are available only when pricing and bulk sales are enabled.

These actions update existing products; they do not create products from a spreadsheet. Use **Add Product** and the product editor to enter new products and configure variants.

---

# 5. Best Practices & Troubleshooting

### Why is my product showing "Out of Stock" even though quantity is positive?
Check the **Reserved Stock** count. If customers have active checkout sessions or pending payment carts, those units are temporarily reserved to prevent double-selling. Once the reservation expires or the order cancels, the units return to available inventory.

### Why is my category not appearing in the top navigation bar?
1. Verify that the category has the **Parent Category** set appropriately.
2. In **Catalog > Categories**, check the ordering position.
3. If using the Storefront Menu Builder (**Appearance > Navigation**), ensure the category is added to the active Primary Menu.

### How do I run a limited-time flash sale?
1. Open the product editor (or select multiple products in **Manage Products**).
2. Click **Apply Sale** in the bulk actions bar.
3. Choose a percentage discount or a fixed sale price.
4. Set the **Start Date & Time** and **End Date & Time**.
5. Select a promotional badge like `FLASH SALE`.
6. Save. The system will automatically apply discounted pricing when the clock strikes the start time, and revert to normal price as soon as the sale ends.

### Support & Assistance
For further architectural assistance, technical questions, or database customizations, consult the internal engineering documentation or reach out to your technical platform support team.
