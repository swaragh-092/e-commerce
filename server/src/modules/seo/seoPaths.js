'use strict';

const isGalleryPath = (pathname) => /^\/(?:demo-orbis-seeds-v1-html\/)?gallery(?:-detail)?\.html$/.test(pathname);
const categoryCataloguePath = (slug) => `/products?category=${encodeURIComponent(slug)}`;
const normalizeSeoPath = (value) => {
  const url = new URL(String(value || '/'), 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const category = pathname === '/products' && url.searchParams.get('category');
  if (category) return categoryCataloguePath(category);
  const album = isGalleryPath(pathname) && url.searchParams.get('album');
  return album ? `${pathname.replace(/gallery\.html$/, 'gallery-detail.html')}?album=${encodeURIComponent(album)}` : pathname;
};
module.exports = { isGalleryPath, categoryCataloguePath, normalizeSeoPath };
