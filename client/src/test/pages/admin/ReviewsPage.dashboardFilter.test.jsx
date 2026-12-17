import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewsPage from '../../../pages/admin/ReviewsPage';
import { getAdminReviews, updateReviewStatus } from '../../../services/adminService';
import { useAuth } from '../../../hooks/useAuth';
import { useNotification } from '../../../context/NotificationContext';

vi.mock('@mui/x-data-grid', () => ({
  DataGrid: ({ rows, columns }) => rows.map((row) => (
    <div key={row.id}>{columns.find(({ field }) => field === 'actions').renderCell({ row })}</div>
  )),
}));
vi.mock('../../../services/adminService', () => ({
  getAdminReviews: vi.fn(),
  updateReviewStatus: vi.fn(),
  deleteReview: vi.fn(),
}));
vi.mock('../../../context/NotificationContext', () => ({
  useNotification: vi.fn(),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: vi.fn() }));

const renderReviews = (url = '/admin/reviews') => render(
  <MemoryRouter initialEntries={[url]}>
    <ReviewsPage />
  </MemoryRouter>
);

describe('ReviewsPage', () => {
  const confirm = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    confirm.mockResolvedValue(true);
    useNotification.mockReturnValue({ notify: vi.fn(), confirm });
    useAuth.mockReturnValue({ hasPermission: () => true });
    getAdminReviews.mockResolvedValue({
      data: {
        data: { rows: [{ id: 'review-1', status: 'pending' }], counts: { pending: 1, approved: 0, rejected: 0, total: 1 } },
        meta: { total: 1 },
      },
    });
  });

  it('applies the Pending Reviews dashboard filter from the URL', async () => {
    renderReviews('/admin/reviews?status=pending');

    await waitFor(() => expect(getAdminReviews).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending' })));
    expect(screen.getByRole('button', { name: /Pending Approval/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens the pending queue by default and still allows staff to see all reviews', async () => {
    renderReviews();
    expect(screen.getByRole('button', { name: /Pending Approval/ })).toHaveAttribute('aria-pressed', 'true');
    expect(getAdminReviews).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending' }));

    fireEvent.click(screen.getByRole('button', { name: /Total Reviews/ }));
    await waitFor(() => expect(getAdminReviews).toHaveBeenLastCalledWith(expect.objectContaining({ status: '' })));
  });

  it('honors an explicit approved filter', async () => {
    renderReviews('/admin/reviews?status=approved');
    expect(screen.getByRole('button', { name: /Approved/ })).toHaveAttribute('aria-pressed', 'true');
    await screen.findByRole('button', { name: 'View Details' });
    expect(getAdminReviews).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'approved' }));
  });

  it.each([['Approve', 'approved'], ['Reject', 'rejected']])('can %s from Review Details', async (action, status) => {
    updateReviewStatus.mockResolvedValue({});
    renderReviews();
    fireEvent.click(await screen.findByRole('button', { name: 'View Details' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Review Details' }));

    fireEvent.click(dialog.getByRole('button', { name: action }));

    expect(await dialog.findByText(status)).toBeVisible();
    expect(updateReviewStatus).toHaveBeenCalledWith('review-1', status);
    expect(dialog.getByRole('button', { name: action })).toBeDisabled();
    expect(getAdminReviews).toHaveBeenCalledTimes(2);
  });

  it('keeps review details read-only for staff without moderation permission', async () => {
    useAuth.mockReturnValue({ hasPermission: () => false });
    renderReviews();
    fireEvent.click(await screen.findByRole('button', { name: 'View Details' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Review Details' }));

    expect(dialog.getByRole('button', { name: 'Close' })).toBeEnabled();
    expect(dialog.queryByRole('button', { name: /approve|reject/i })).not.toBeInTheDocument();
  });
  it('requests the pending-photo moderation queue', async () => {
    render(<MemoryRouter><ReviewsPage /></MemoryRouter>);
    fireEvent.click(screen.getByRole('checkbox', { name: 'With pending attachments' }));
    await waitFor(() => expect(getAdminReviews).toHaveBeenLastCalledWith(expect.objectContaining({
      pendingImages: true, status: '', page: 1,
    })));
  });
});
