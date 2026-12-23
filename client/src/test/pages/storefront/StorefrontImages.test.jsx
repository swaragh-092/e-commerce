import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import StorefrontImage, { StorefrontImages } from '../../../components/storefront/StorefrontImage';
import { TemplateGallery } from '../../../components/storefront/TemplateContentBlocks';
import BlogDetailPage from '../../../pages/storefront/BlogDetailPage';
import GalleryPage from '../../../pages/storefront/GalleryPage';
import BlogService from '../../../services/blogService';
import { galleryService } from '../../../services/galleryService';
import { SettingsContext } from '../../../context/ThemeContext';

vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../services/blogService', () => ({ default: { getPublicPostBySlug: vi.fn() } }));
vi.mock('../../../services/galleryService', () => ({ galleryService: { getPublic: vi.fn(), listPublic: vi.fn() } }));

const photo = { id: 'photo', url: '/uploads/flower.jpg', alt: 'Dahlia in bloom', title: 'Summer flowers' };

function view(element) {
  return render(<MemoryRouter initialEntries={['/photos/flowers']}>
    <SettingsContext.Provider value={{ settings: {} }}>
      <Routes><Route path="/photos/:slug" element={element} /></Routes>
    </SettingsContext.Provider>
  </MemoryRouter>);
}

it('applies the right text to blog covers, article images and attached gallery photos', async () => {
  BlogService.getPublicPostBySlug.mockResolvedValue({ data: {
    title: 'In the garden', featuredImage: { ...photo, alt: 'Garden path', title: 'Cover' },
    content: '<img src="/uploads/garden.jpg" alt="June garden" title="June" onerror="bad()">',
    gallery: { items: [{ id: 'item', media: photo }] },
  } });
  view(<BlogDetailPage />);
  expect(await screen.findByAltText('Garden path')).toHaveAttribute('title', 'Cover');
  expect(screen.getByAltText('June garden')).toHaveAttribute('title', 'June');
  expect(screen.getByAltText('June garden')).not.toHaveAttribute('onerror');
  expect(screen.getByAltText(photo.alt)).toHaveAttribute('title', photo.title);
});

it('keeps the gallery thumbnail and full-size image in sync', async () => {
  galleryService.getPublic.mockResolvedValue({ data: {
    gallery: { title: 'Flowers' }, items: [{ id: 'item', media: photo }],
  } });
  view(<GalleryPage />);
  expect(await screen.findByAltText(photo.alt)).toHaveAttribute('title', photo.title);
  expect(screen.getByRole('heading', { level: 1, name: 'Flowers' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back to galleries' })).toHaveAttribute('href', '/gallery');
  fireEvent.click(screen.getByRole('button', { name: photo.alt }));
  expect(within(await screen.findByRole('dialog')).getByAltText(photo.alt)).toHaveAttribute('title', photo.title);
});

it('keeps the gallery banner, section headings and return link when browsing an editorial album', async () => {
  const album = {
    id: 'flowers', slug: 'flowers', title: 'Flowers', coverImage: photo,
    description: 'Details about the flowers and how they were grown.',
  };
  galleryService.listPublic.mockResolvedValue({ data: [album] });
  galleryService.getPublic.mockResolvedValue({ data: { gallery: album, items: [{ id: 'item', media: photo }] } });
  const settings = { storefrontDesign: { document: {
    schemaVersion: 1, routes: { gallery: 'gallery-template' },
    templates: { 'gallery-template': { route: 'gallery', blocks: [
      { id: 'content', type: 'page-content', props: { coverStyle: 'editorial', title: 'Photo gallery' } },
    ] } },
  } } };
  render(<MemoryRouter initialEntries={['/gallery']}>
    <SettingsContext.Provider value={{ settings }}>
      <Routes>
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="/gallery/:slug" element={<GalleryPage />} />
      </Routes>
    </SettingsContext.Provider>
  </MemoryRouter>);

  const link = await screen.findByRole('link', { name: 'Flowers' });
  expect(screen.getByRole('heading', { name: 'Photo gallery', level: 1 })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Photo gallery', level: 2 })).toBeVisible();
  expect(within(link).getByRole('heading', { name: 'Flowers', level: 3 })).toBeVisible();
  expect(screen.queryByText(album.description)).not.toBeInTheDocument();
  expect(within(link).getByAltText(photo.alt)).toBeVisible();

  fireEvent.click(link);
  expect(await screen.findByRole('heading', { name: 'Flowers', level: 2 })).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Photo gallery', level: 1 })).toBeVisible();
  expect(screen.getByText(album.description)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Photo gallery' })).toHaveAttribute('href', '/gallery');
  fireEvent.click(screen.getByRole('link', { name: 'Back to galleries' }));
  expect(await screen.findByRole('link', { name: 'Flowers' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Back to galleries' })).not.toBeInTheDocument();
});

it('uses current library text for optimized images, category images and designer galleries', async () => {
  const imageText = { [photo.url]: { alt: photo.alt, title: photo.title } };
  const categories = [{ children: [{ image: '/uploads/tree.jpg', imageMedia: { alt: 'Tree', title: 'Oak' } }] }];
  view(<StorefrontImages imageText={imageText} categories={categories}>
    <StorefrontImage src="/uploads/tree.jpg?mediaVersion=editable1&w=400" alt="Category" />
    <StorefrontImage src="https://other.test/uploads/tree.jpg" alt="Other tree" />
    <TemplateGallery props={{}} blocks={[{ id: 'slide', props: { image: photo.url, alt: 'Previous', imageTitle: 'Old' } }]} />
  </StorefrontImages>);
  expect(screen.getByAltText('Tree')).toHaveAttribute('title', 'Oak');
  expect(screen.getByAltText('Other tree')).not.toHaveAttribute('title');
  expect(screen.getByAltText(photo.alt)).toHaveAttribute('title', photo.title);
  fireEvent.click(screen.getByRole('button', { name: 'View ' + photo.alt }));
  expect(within(await screen.findByRole('dialog')).getByAltText(photo.alt)).toHaveAttribute('title', photo.title);
});
