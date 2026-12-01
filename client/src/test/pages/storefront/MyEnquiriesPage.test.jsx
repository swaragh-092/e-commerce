import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import MyEnquiriesPage from '../../../pages/storefront/MyEnquiriesPage';
import { ProtectedRoute } from '../../../routes/ProtectedRoute';
import api from '../../../services/api';
import { PERMISSIONS } from '../../../utils/permissions';

vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../services/api', () => ({ default: { get: vi.fn() } }));

const enquiry = {
  id: 'enquiry-1', subject: 'Marigold', status: 'responded',
  createdAt: '2026-11-01T10:00:00Z', message: 'Do you have a 50g pack?',
  replies: [{ id: 'reply-1', message: 'Yes, the 50g pack is available.', createdAt: '2026-11-02T10:00:00Z' }],
};

const account = { user: { id: 'customer-1' }, isAuthenticated: true, hasPermission: () => true };
const app = (auth) => (
  <MemoryRouter initialEntries={['/account/enquiries']}>
    <AuthContext.Provider value={auth}>
      <Routes>
        <Route element={<ProtectedRoute permission={PERMISSIONS.ACCOUNT_SELF} />}>
          <Route path="/account/enquiries" element={<MyEnquiriesPage />} />
        </Route>
        <Route path="/login" element={<h1>Sign in</h1>} />
      </Routes>
    </AuthContext.Provider>
  </MemoryRouter>
);
const response = (items, totalPages = 1) => ({ data: { data: items, meta: { totalPages } } });

beforeEach(() => api.get.mockReset());

describe('My Enquiries', () => {
  it('redirects guests to sign-in without requesting enquiry history', async () => {
    render(app({ isAuthenticated: false }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('shows enquiry status and expands the original message and staff replies', async () => {
    api.get.mockResolvedValue(response([enquiry]));
    render(app(account));
    expect(screen.getByRole('link', { name: 'My Account' })).toHaveAttribute('href', '/account');
    expect(await screen.findByText('Replied')).toBeInTheDocument();
    expect(screen.queryByText(enquiry.message)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Marigold/ }));
    const details = within(await screen.findByRole('region', { name: /Marigold/ }));
    expect(details.getByText(enquiry.message)).toBeInTheDocument();
    expect(details.getByText(enquiry.replies[0].message)).toBeInTheDocument();
  });

  it('paginates enquiry history and shows when staff have not replied', async () => {
    api.get.mockResolvedValueOnce(response([enquiry], 2))
      .mockResolvedValueOnce(response([{ ...enquiry, id: 'enquiry-2', subject: 'Cart enquiry', status: 'pending', replies: [] }], 2));
    render(app(account));
    fireEvent.click(await screen.findByRole('button', { name: /go to page 2/i }));
    expect(api.get).toHaveBeenLastCalledWith('/enquiries/mine', expect.objectContaining({ params: { page: 2 } }));
    expect(await screen.findByText('Awaiting reply')).toBeInTheDocument();
    expect(screen.queryByText('Marigold')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cart enquiry/ }));
    expect(await screen.findByText('No replies yet.')).toBeInTheDocument();
  });

  it('retries a failed request and handles an empty account history', async () => {
    api.get.mockRejectedValueOnce(new Error('Unable to load history')).mockResolvedValueOnce(response([], 0));
    render(app(account));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load history');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'No enquiries yet' })).toBeInTheDocument();
  });
});
