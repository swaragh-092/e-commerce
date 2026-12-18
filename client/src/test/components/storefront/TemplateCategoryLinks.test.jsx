import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import TemplateCategoryLinks, { CatalogueCategoryStrip } from '../../../components/storefront/TemplateCategoryLinks';

vi.mock('../../../context/CategoryContext', () => ({
  useCategories: () => ({ loading: false, categories: [{ slug: 'fruit', name: 'Fruit', children: [
    { slug: 'papaya', name: 'Papaya', icon: '/papaya-icon.webp', image: '/papaya-photo.webp' },
    { slug: 'melon', name: 'Melon' },
    ...Array.from({ length: 7 }, (_, index) => ({ slug: `fruit-${index}`, name: `Fruit ${index}` })),
    { name: 'Missing slug' },
  ] }] }),
}));

it('shows every linked subcategory on the catalogue, including entries past the eighth', () => {
  render(<MemoryRouter><CatalogueCategoryStrip activeCategory="fruit" /></MemoryRouter>);
  const links = screen.getAllByRole('link');
  expect(links).toHaveLength(9);
  expect(links[0]).toHaveAccessibleName('Papaya');
  expect(links[8]).toHaveAttribute('href', '/products?category=fruit-6');
  expect(screen.queryByText('Missing slug')).not.toBeInTheDocument();
});

it('omits the strip on a leaf category', () => {
  render(<MemoryRouter><CatalogueCategoryStrip activeCategory="papaya" /></MemoryRouter>);
  expect(screen.queryByRole('heading', { name: 'Browse seed categories' })).not.toBeInTheDocument();
});

it('links to the live category filters and uses the catalogue icon before a design fallback', () => {
  render(<MemoryRouter><TemplateCategoryLinks categoryStyle="crop-groups" title="Seed varieties" columns="1"
    fallbacks={[{ props: { label: 'papaya', image: '/papaya-fallback.webp' } }]} /></MemoryRouter>);
  const section = screen.getByRole('region', { name: 'Seed varieties' });
  expect(within(section).getByRole('link', { name: 'Fruit' })).toHaveAttribute('href', '/products?category=fruit');
  expect(within(section).queryByRole('link', { name: 'Melon' })).toBeNull();
  const card = within(section).getByRole('link', { name: 'Papaya' });
  expect(card).toHaveAttribute('href', '/products?category=papaya');
  expect(card.querySelector('img')).toHaveAttribute('src', '/papaya-icon.webp');
  fireEvent.error(card.querySelector('img'));
  expect(card.querySelector('img')).toHaveAttribute('src', '/papaya-photo.webp');
  fireEvent.error(card.querySelector('img'));
  expect(card.querySelector('img')).toHaveAttribute('src', '/papaya-fallback.webp');
});

it('lets a configured artwork override take priority over live catalogue artwork', () => {
  render(<MemoryRouter><TemplateCategoryLinks categoryStyle="crop-groups" title="Seed varieties"
    fallbacks={[{ props: { label: 'papaya', image: '/custom-papaya.webp', categoryArtworkUse: 'override' } }]} /></MemoryRouter>);
  const card = screen.getByRole('link', { name: 'Papaya' });
  expect(card.querySelector('img')).toHaveAttribute('src', '/custom-papaya.webp');
});
