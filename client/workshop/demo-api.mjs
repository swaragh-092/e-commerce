import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { address, customer, demoCatalogue, demoEnquiries } from './demo-data.mjs';

export function createDemoApi(directory) {
  const read = filename => JSON.parse(readFileSync(path.join(directory, filename), 'utf8'));
  const platform = read('shared/platform-features.json');
  const sessions = new Map();
  const features = {
    ...platform.reservedDefaults,
    ...Object.fromEntries(platform.optional.map(({ key, defaults }) => [key, defaults.ecommerce])),
    pricing: true, cart: true, checkout: true, payments: true, orders: true, shipping: true,
    guestCheckout: true, wishlist: true, pages: true, brands: true, gallery: true, enquiry: true, showPrice: true, coupons: false,
  };
  const visibility = Object.fromEntries(['admin', 'storefront'].map(surface => [
    surface, { pricing: true, cart: true, checkout: true, payments: true, orders: true, shipping: true },
  ]));
  const cartTotal = items => items.reduce((total, item) => total + item.quantity * item.price, 0);

  return async (request, response, next) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname.startsWith('/uploads/')) {
      response.writeHead(302, { Location: '/product-placeholder.svg' });
      response.end();
      return;
    }
    if (!url.pathname.startsWith('/api/')) return next();

    const send = (data, meta, status = 200) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify({ success: status < 400, data, ...(meta && { meta }) }));
    };
    const sendError = (status, message) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ success: false, error: { message } }));
    };

    try {
      const config = read('workshop.json');
      const reference = config.catalogue === 'fragrances' ? read('preview/demo-fragrances.json') : undefined;
      const { products, categories, brands, pages } = demoCatalogue(config.catalogue, reference);
      const groups = config.settings || {};
      const settings = {
        ...groups, features,
        general: { storeName: config.name, currency: 'USD', currencyCode: 'USD' },
        payments: { codEnabled: true, razorpayEnabled: false, cashfreeEnabled: false, payuEnabled: false, defaultMethod: 'cod' },
        storefrontDesign: { ...groups.storefrontDesign, reactTheme: config.themeId },
      };
      const endpoint = url.pathname.slice(4);
      const query = url.searchParams;
      const method = request.method;
      const sessionKey = String(request.headers['x-session-id'] || 'demo');
      if (!sessions.has(sessionKey)) {
        sessions.set(sessionKey, { cart: [], wishlist: [], orders: [], enquiries: demoEnquiries(products[0]), signedIn: true });
      }
      const session = sessions.get(sessionKey);
      let data = {};
      if (['POST', 'PUT', 'PATCH'].includes(method)) {
        let input = '';
        for await (const chunk of request) {
          input += chunk;
          if (input.length > 1024 * 1024) return sendError(413, 'The demo request is too large.');
        }
        if (input && request.headers['content-type']?.includes('application/json')) data = JSON.parse(input);
      }

      const filters = () => {
        const search = (query.get('q') || query.get('search') || '').toLowerCase();
        const category = query.get('category');
        const matches = products.filter(product =>
          (!search || [product.name, product.sku, product.brand?.name, ...product.categories.map(category => category.name)]
            .some(value => value?.toLowerCase().includes(search))) &&
          (!category || product.categories.some(item => item.id === category || item.slug === category)) &&
          (!query.get('brand') || [product.brandId, product.brand.slug].includes(query.get('brand'))) &&
          (!query.get('minPrice') || product.effectivePrice >= Number(query.get('minPrice'))) &&
          (!query.get('maxPrice') || product.effectivePrice <= Number(query.get('maxPrice'))) &&
          (query.get('onSale') !== 'true' || product.salePrice != null));
        if (query.get('sort') === 'price_asc') matches.sort((a, b) => a.effectivePrice - b.effectivePrice);
        if (query.get('sort') === 'price_desc') matches.sort((a, b) => b.effectivePrice - a.effectivePrice);
        if (query.get('sort') === 'name_asc') matches.sort((a, b) => a.name.localeCompare(b.name));
        return matches;
      };
      const cart = () => ({
        id: 'demo-cart', items: session.cart, subtotal: cartTotal(session.cart),
        total: cartTotal(session.cart), itemCount: session.cart.reduce((total, item) => total + item.quantity, 0),
      });
      const makeItem = ({ productId, variantId, quantity }) => {
        const product = products.find(row => row.id === productId);
        if (!product) return null;
        const variant = product.variants.find(row => row.id === variantId) || null;
        const available = variant?.availableStock ?? product.availableStock;
        return { id: randomUUID(), productId, variantId: variant?.id, quantity: Number(quantity) || 1,
          product, variant, price: variant?.price ?? product.effectivePrice, requiresShipping: product.requiresShipping,
          availability: { inStock: available > 0, availableQuantity: available } };
      };
      const addCart = item => {
        const existing = session.cart.find(row => row.productId === item.productId && row.variantId === item.variantId);
        if (existing) existing.quantity += item.quantity;
        else session.cart.push(item);
      };
      const collect = items => ({ total: items.length, page: 1, limit: 24, totalPages: 1, priceRange: { min: 0, max: 1000 } });

      if (endpoint === '/csrf-token') {
        response.setHeader('Content-Type', 'application/json');
        return response.end(JSON.stringify({ token: 'local-demo' }));
      }
      if (endpoint === '/settings/features') return send({ mode: 'ecommerce', features, visibility, lockedKeys: [] });
      if (endpoint === '/settings/public' || endpoint === '/settings') return send(settings);
      if (endpoint.startsWith('/settings/')) return send(settings[endpoint.split('/').at(-1)] || {});
      if (endpoint === '/users/me') return session.signedIn ? send(customer) : sendError(401, 'Sign in to the demo.');
      if (endpoint === '/auth/logout') { session.signedIn = false; return send({}); }
      if (endpoint === '/auth/refresh') return session.signedIn ? send({ user: customer }) : sendError(401, 'Sign in to the demo.');
      if (endpoint === '/auth/login' || endpoint === '/auth/register') { session.signedIn = true; return send({ user: customer }); }
      if (endpoint === '/enquiries/mine' && method === 'GET') {
        if (!session.signedIn) return sendError(401, 'Sign in to the demo.');
        const page = Number(query.get('page') || 1);
        const limit = Number(query.get('limit') || 10);
        if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > 25) {
          return sendError(400, 'Choose a valid page and page size.');
        }
        const total = session.enquiries.length;
        const offset = (page - 1) * limit;
        return send(session.enquiries.slice(offset, offset + limit), { total, page, limit, totalPages: Math.ceil(total / limit) });
      }
      if (endpoint === '/enquiries' && method === 'POST') {
        const message = typeof data.message === 'string' ? data.message.trim() : '';
        if (!message) return sendError(400, 'Enter a message for the enquiry.');
        const product = products.find(({ id }) => id === data.productId);
        const enquiry = {
          id: randomUUID(), subject: product?.name || (data.cartItems?.length ? 'Cart enquiry' : 'Enquiry'),
          status: 'pending', message, createdAt: new Date().toISOString(), replies: [],
        };
        if (session.signedIn) session.enquiries.unshift(enquiry);
        return send({ enquiry }, null, 201);
      }
      if (endpoint === '/users/me/addresses' || endpoint === '/users/me/addresses/default') return send(method === 'POST' || endpoint.endsWith('/default') ? { ...address, ...data } : [address]);
      if (endpoint === '/categories') return send(categories);
      if (endpoint.startsWith('/categories/')) {
        const category = categories.find(item => item.slug === decodeURIComponent(endpoint.split('/')[2]));
        if (!category && !endpoint.endsWith('/all')) return sendError(404, 'Demo category not found.');
        const matches = category ? filters().filter(product => product.categories.some(item => item.id === category.id)) : filters();
        return send({ category: category || { name: 'All categories', slug: 'all' }, products: matches, subcategories: [], pagination: collect(matches) });
      }
      if (endpoint === '/brands') return send(brands, collect(brands));
      if (endpoint.startsWith('/brands/')) return send({ brand: brands[0], products, pagination: collect(products) });
      if (endpoint === '/tags') return send([{ slug: 'featured', name: 'Featured' }]);
      if (endpoint.startsWith('/tags/')) return send({ slug: 'featured', name: 'Featured' });
      if (endpoint === '/products') {
        const matches = filters();
        return send(matches, collect(matches));
      }
      if (endpoint === '/search') {
        const value = (query.get('q') || '').toLowerCase();
        const matches = filters();
        const matchingNames = rows => rows.filter(row => row.name.toLowerCase().includes(value));
        return send({
          products: { data: matches, currentPage: 1, totalPages: 1, totalItems: matches.length },
          categories: matchingNames(categories), brands: matchingNames(brands),
        });
      }
      if (endpoint.startsWith('/products/')) {
        if (endpoint.endsWith('/related') || endpoint.endsWith('/related-products')) return send(products.slice(1));
        if (endpoint.endsWith('/reviews')) return send([{ id: 'demo-review', rating: 5, title: 'Great product', comment: 'Looks great in the gallery.', user: { firstName: 'Demo' } }], collect([1]));
        if (endpoint.includes('/reviews/')) return send(null);
        if (method !== 'GET') return send({});
        const id = decodeURIComponent(endpoint.split('/').at(-1));
        const product = products.find(row => row.slug === id || row.id === id);
        return product ? send(product) : sendError(404, 'Demo product not found.');
      }
      if (endpoint === '/cart' || endpoint === '/cart/merge') {
        if (method === 'DELETE') session.cart.length = 0;
        return send(cart());
      }
      if (endpoint === '/cart/items' && method === 'POST') {
        const item = makeItem(data);
        if (!item) return sendError(404, 'Demo product not found.');
        if (!item.availability.inStock || (item.product.type === 'variable' && !item.variant)) {
          return sendError(400, 'Choose an in-stock product option.');
        }
        addCart(item);
        return send(cart());
      }
      if (endpoint.startsWith('/cart/items/')) {
        const id = endpoint.split('/').at(-1);
        const index = session.cart.findIndex(item => item.id === id);
        if (index >= 0 && method === 'DELETE') session.cart.splice(index, 1);
        else if (index >= 0) session.cart[index].quantity = Number(data.quantity) || 1;
        return send(cart());
      }
      if (endpoint === '/wishlist' || endpoint === '/wishlist/merge') return send(session.wishlist, collect(session.wishlist));
      if (endpoint === '/wishlist/items') {
        if (method === 'DELETE') session.wishlist.length = 0;
        else {
          const item = makeItem(data);
          if (item && !session.wishlist.some(row => row.productId === item.productId && row.variantId === item.variantId)) {
            session.wishlist.push({ ...item, Product: item.product });
          }
        }
        return send(session.wishlist);
      }
      if (endpoint.startsWith('/wishlist/items/')) {
        if (endpoint.endsWith('/move-all-to-cart')) {
          session.wishlist.forEach(addCart);
          session.wishlist.length = 0;
        } else {
          const productId = endpoint.split('/')[3];
          const variantId = query.get('variantId');
          const index = session.wishlist.findIndex(row => row.productId === productId && String(row.variantId || '') === String(variantId || ''));
          if (index >= 0) {
            if (endpoint.endsWith('/to-cart')) addCart(session.wishlist[index]);
            session.wishlist.splice(index, 1);
          }
        }
        return send(session.wishlist);
      }
      if (endpoint.startsWith('/shipping/')) return send({ serviceable: true, quoteId: 'demo-shipping', rate: 0, shippingCost: 0, amount: 0, deliveryDays: 4 });
      if (endpoint.startsWith('/coupons/')) return send({ valid: true, discount: 0, discountAmount: 0 });
      if (endpoint === '/orders') {
        if (method !== 'POST') return send(session.orders, collect(session.orders));
        const items = data.buyNowItem ? [makeItem(data.buyNowItem)].filter(Boolean) : [...session.cart];
        if (!items.length) return sendError(400, 'Add a sample product before placing the order.');
        const order = { id: randomUUID(), orderNumber: `DEMO-${session.orders.length + 1}`, items, status: 'confirmed',
          paymentMethod: 'cod', paymentStatus: 'pending_cod', total: cartTotal(items), subtotal: cartTotal(items),
          shippingCost: 0, shippingAddress: address, createdAt: new Date().toISOString() };
        session.orders.push(order);
        if (!data.buyNowItem) session.cart.length = 0;
        return send({ order }, null, 201);
      }
      if (endpoint.startsWith('/orders/')) return send(session.orders.find(row => row.id === endpoint.split('/')[2]) || null);
      if (endpoint === '/pages/public') return send(pages.filter(item => !query.has('linkPosition') || query.get('linkPosition') === item.linkPosition));
      if (endpoint.startsWith('/pages/public/')) return send(pages.find(item => item.slug === endpoint.split('/').at(-1)) || null);
      if (endpoint.startsWith('/blogs/')) {
        const category = { id: 'sample-guides', name: 'Guides', slug: 'guides' };
        const post = {
          id: 'sample-story', slug: 'sample-story', title: 'Choosing your next favourite',
          summary: 'A sample journal post for checking the storefront during theme development.',
          content: '<p>Published journal posts appear in this layout.</p>',
          publishedAt: '2025-01-01T00:00:00Z', categories: [category],
          featuredImage: products[0]?.images?.[0],
        };
        if (endpoint === '/blogs/categories') return send([category]);
        if (endpoint === '/blogs/posts') {
          const matches = !query.has('categorySlug') || query.get('categorySlug') === category.slug ? [post] : [];
          return send(matches, collect(matches));
        }
        if (endpoint === '/blogs/posts/' + post.slug) return send(post);
        return sendError(404, 'Sample journal content not found.');
      }
      if (endpoint.startsWith('/menus/')) return send({ items: [] });
      if (endpoint.startsWith('/galleries/public')) {
        const gallery = { id: 'demo-gallery', title: 'Sample collection', slug: 'sample-collection', coverImage: products[0].images[0] };
        const items = products.map(product => ({ id: product.id, media: product.images[0] }));
        if (endpoint === '/galleries/public') return send([gallery], collect([gallery]));
        if (endpoint === '/galleries/public/sample-collection') return send({ gallery, items }, collect(items));
        return sendError(404, 'Demo gallery not found.');
      }
      if (endpoint.includes('/seo/')) return send({});
      if (method === 'GET') return send([], collect([]));
      return send({});
    } catch {
      return sendError(400, 'This demo request could not be completed.');
    }
  };
}
