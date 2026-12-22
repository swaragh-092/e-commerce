import { describe, it, expect } from 'vitest';
import {
  getImageText,
  getProductImageProps,
  getMediaUrl,
  PLACEHOLDER_PRODUCT,
  PLACEHOLDER_CATEGORY,
  PLACEHOLDER_BRAND,
  PLACEHOLDER_DEFAULT,
  onImageError,
} from '../../utils/media';

describe('media utils and placeholder defaults', () => {
  it('keeps each variant photo and its text together, even in a flat image list', () => {
    const red = { url: '/uploads/red.jpg', alt: 'Red petals', title: 'Red bloom' };
    const product = { name: 'Rose', images: [
      { variantId: 'red', isPrimary: true, media: red },
      { url: '/uploads/rose.jpg', media: { title: 'All colours' } },
    ] };
    expect(getProductImageProps(product, { id: 'red' })).toEqual({
      src: getMediaUrl(red.url), alt: red.alt, title: red.title,
    });
    expect(getProductImageProps(product, { id: 'yellow', media: { url: '/uploads/yellow.jpg' } }))
      .toEqual({ src: getMediaUrl('/uploads/yellow.jpg'), alt: 'Rose', title: undefined });
    expect(getProductImageProps(product).title).toBe('All colours');
  });

  it('can show a variant-only product without borrowing the photo for another variant', () => {
    const product = { name: 'Rose', images: [{ variantId: 'red', url: '/uploads/red.jpg', title: 'Red bloom' }] };
    expect(getProductImageProps(product).title).toBe('Red bloom');
    expect(getProductImageProps(product, { id: 'yellow' }))
      .toEqual({ src: PLACEHOLDER_PRODUCT, alt: 'Rose', title: undefined });
  });

  it('prefers saved image text and filters filename and blank alt values', () => {
    expect(getImageText({ alt: 'Merchant alt', media: { alt: '  View of the dial ', title: ' Side view ' } }, 'Watch'))
      .toEqual({ alt: 'View of the dial', title: 'Side view' });
    expect(getImageText({ alt: 'Merchant alt', media: { alt: 'filename.png', title: '   ' } }, 'Watch'))
      .toEqual({ alt: 'Merchant alt', title: undefined });
    expect(getImageText({ alt: 'Product image' }, 'Watch')).toEqual({ alt: 'Watch', title: undefined });
    expect(getImageText(null)).toEqual({ alt: '', title: undefined });
  });
  it('defines correct placeholder defaults for products, categories, and brands', () => {
    expect(PLACEHOLDER_PRODUCT).toBe('/product-placeholder.svg');
    expect(PLACEHOLDER_CATEGORY).toBe('/category-placeholder.svg');
    expect(PLACEHOLDER_BRAND).toBe('/product-placeholder.svg');
    expect(PLACEHOLDER_DEFAULT).toBe('/product-placeholder.svg');
  });

  describe('getMediaUrl', () => {
    it('resolves the reported premium image to the bundled hero replacement', () => {
      const asset = 'https://plus.unsplash.com/premium_photo-1683121817275-85d1dcf9e4c4';
      expect(getMediaUrl(asset + '?q=80&w=1170')).toBe('/assets/fresh-arrivals-hero.webp');
      expect(getMediaUrl(asset + '-other')).toBe(asset + '-other');
    });
    it('returns empty string for falsy path', () => {
      expect(getMediaUrl(null)).toBe('');
      expect(getMediaUrl(undefined)).toBe('');
      expect(getMediaUrl('')).toBe('');
    });

    it('returns absolute URLs as-is', () => {
      expect(getMediaUrl('https://example.com/photo.jpg')).toBe('https://example.com/photo.jpg');
      expect(getMediaUrl('http://example.com/photo.jpg')).toBe('http://example.com/photo.jpg');
      expect(getMediaUrl('data:image/png;base64,123')).toBe('data:image/png;base64,123');
    });

    it('prepends / to uploads/ path', () => {
      expect(getMediaUrl('uploads/products/item.png')).toBe('/uploads/products/item.png?mediaVersion=editable1');
    });

    it('adds revision hints without duplicating query separators', () => {
      expect(getMediaUrl('/uploads/image.png', 'changed')).toBe('/uploads/image.png?mediaVersion=editable1&v=changed');
    });

    it('returns root paths as-is', () => {
      expect(getMediaUrl('/product-placeholder.svg')).toBe('/product-placeholder.svg');
    });

    it('routes single filename or thumbnail directory into /uploads/', () => {
      expect(getMediaUrl('sample.png')).toBe('/uploads/sample.png?mediaVersion=editable1');
      expect(getMediaUrl('thumbnails/sample.png')).toBe('/uploads/thumbnails/sample.png?mediaVersion=editable1');
    });
  });

  describe('onImageError', () => {
    it('replaces image src with the given placeholder', () => {
      const handler = onImageError(PLACEHOLDER_PRODUCT);
      const img = {
        dataset: {},
        src: 'https://broken.example.com/image.jpg',
      };

      handler({ currentTarget: img });

      expect(img.src).toBe(PLACEHOLDER_PRODUCT);
      expect(img.dataset.fallbackApplied).toBe('1');
    });

    it('prevents infinite recursion if fallback image also encounters an error', () => {
      const handler = onImageError(PLACEHOLDER_CATEGORY);
      const img = {
        dataset: { fallbackApplied: '1' },
        src: PLACEHOLDER_CATEGORY,
      };

      handler({ currentTarget: img });

      // Should not re-set src or trigger loops
      expect(img.src).toBe(PLACEHOLDER_CATEGORY);
    });

    it('handles subsequent errors when the image element is reused with a new src', () => {
      const handler = onImageError(PLACEHOLDER_PRODUCT);
      const img = {
        dataset: {},
        src: 'https://broken1.example.com/item.jpg',
      };

      handler({ currentTarget: img });
      expect(img.src).toBe(PLACEHOLDER_PRODUCT);

      // Element reused with another broken image
      img.src = 'https://broken2.example.com/item.jpg';
      handler({ currentTarget: img });
      expect(img.src).toBe(PLACEHOLDER_PRODUCT);
    });
  });
});
