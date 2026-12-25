import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import CategoriesPage from '../../../pages/admin/CategoriesPage';

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => false }) }));
vi.mock('../../../hooks/useSettings', () => ({ useSettings: () => ({ settings: {} }), useFeature: () => false }));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));
vi.mock('../../../services/categoryService', () => ({
    getCategoryTree: async () => ({ data: [{
        id: 'root', name: 'Devices', description: 'Description '.repeat(100),
        children: Array.from({ length: 10 }, (_, i) => ({ id: String(i), name: 'Model ' + i, children: [] })),
    }] }),
}));

it('shows children and resets flat pagination when searching a hierarchy path', async () => {
    render(<MemoryRouter><CategoriesPage /></MemoryRouter>);
    expect(await screen.findByText('Subcategories (10)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Flat View'));
    expect(screen.queryByText('Model 9')).toBeNull();
    fireEvent.click(screen.getByLabelText('Go to next page'));
    expect(screen.getByText('Model 9')).toBeInTheDocument();
    const search = screen.getByLabelText('Search categories by name or path');
    fireEvent.change(search, { target: { value: 'devices > model 3' } });
    expect(screen.getByText('Model 3')).toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'absent' } });
    expect(screen.getByText('No matching categories.')).toBeInTheDocument();
});
