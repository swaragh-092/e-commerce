import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProductFilters from '../../components/product/ProductFilters';

const state = vi.hoisted(() => ({ settings: { catalog: {} }, categories: [] }));
vi.mock('../../context/CategoryContext', () => ({ useCategories: () => ({ categories: state.categories }) }));
vi.mock('../../hooks/useSettings', () => ({
  useCurrency: () => ({ symbol: '$' }),
  useSettings: () => ({ settings: state.settings }),
  useFeature: () => false,
  useFeatureVisible: () => false,
}));

const filters = { category: '', minPrice: '', maxPrice: '', page: 3 };
const vegetables = {
  name: 'Vegetables', slug: 'vegetables', children: [
    { name: 'Cabbage', slug: 'cabbage', children: [{ name: 'Red Cabbage', slug: 'red-cabbage' }] },
    { name: 'Cucumber', slug: 'cucumber' },
    { name: 'Beetroot', slug: 'beetroot' },
  ],
};
const tree = [
  ...Array.from({ length: 8 }, (_, index) => ({ name: `Category ${index + 1}`, slug: `category-${index + 1}` })),
  vegetables,
];

const renderFilters = (props) => {
  const onFilterChange = vi.fn();
  render(<ProductFilters filters={filters} onFilterChange={onFilterChange} {...props} />);
  return { input: screen.getByRole('combobox', { name: 'Search categories' }), onFilterChange };
};

beforeEach(() => {
  state.categories = tree;
  state.settings = { catalog: {} };
});

describe('Category dropdown', () => {
  it('shows the selected category and a limited set of suggestions on open', async () => {
    const { input } = renderFilters({ filters: { ...filters, category: 'vegetables' } });

    expect(input).toHaveValue('Vegetables');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    fireEvent.focus(input);
    const list = await screen.findByRole('listbox');

    const options = within(list).getAllByRole('option');
    expect(options).toHaveLength(6);
    expect(options[0]).toHaveTextContent('Vegetables');
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(within(list).getByRole('option', { name: 'All Products' })).toBeInTheDocument();
    expect(within(list).getByRole('option', { name: 'Vegetables › Cabbage' })).toBeInTheDocument();
    expect(within(list).queryByRole('option', { name: /Red Cabbage/ })).not.toBeInTheDocument();
  });

  it('searches nested categories outside the initial suggestions and applies only the chosen result', async () => {
    const { input, onFilterChange } = renderFilters();
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'rEd cab' } });

    const list = await screen.findByRole('listbox');
    expect(within(list).getAllByRole('option')).toHaveLength(1);
    expect(within(list).getByRole('option', { name: 'Vegetables › Cabbage › Red Cabbage' })).toBeInTheDocument();
    expect(onFilterChange).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onFilterChange).toHaveBeenCalledWith({ ...filters, category: 'red-cabbage', page: 1 });
  });

  it('retains a deeper selected category when the page limits search depth and allows clearing it', async () => {
    const { input, onFilterChange } = renderFilters({ categoryDepth: 1, filters: { ...filters, category: 'red-cabbage' } });
    expect(input).toHaveValue('Red Cabbage');
    fireEvent.focus(input);
    expect(await screen.findByRole('option', { name: /Red Cabbage/, selected: true })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'cucumber' } });
    expect(await screen.findByText('No matching categories')).toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'all products' } });
    fireEvent.click(await screen.findByRole('option', { name: 'All Products' }));
    expect(onFilterChange).toHaveBeenCalledWith({ ...filters, category: '', page: 1 });
  });
});
