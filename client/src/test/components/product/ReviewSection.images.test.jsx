import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewSection from '../../../components/product/ReviewSection';

const state = vi.hoisted(() => ({
  canCreate: true,
  list: vi.fn(),
  getMyReview: vi.fn(),
  getEligibility: vi.fn(),
  listUploads: vi.fn(),
  uploadImage: vi.fn(),
  create: vi.fn(),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'customer' }, hasPermission: () => state.canCreate }),
}));

vi.mock('../../../hooks/useSettings', () => ({
  useFeature: (key) => key === 'reviews',
  useSettings: () => ({ settings: { reviewMedia: {
    enabled: true, maxImages: 5, maxImageMb: 10, formats: ['image/png'],
  } } }),
}));

vi.mock('../../../services/reviewService', () => ({
  reviewService: state,
  reviewImageUrl: ({ id }) => `/test-images/${id}`,
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.canCreate = true;
  state.list.mockResolvedValue({ data: [] });
  state.getMyReview.mockResolvedValue(null);
  state.getEligibility.mockResolvedValue({ isVerifiedPurchase: false, canSubmit: true });
  state.listUploads.mockResolvedValue([]);
});

const view = (section) => render(<MemoryRouter><ReviewSection slug="a-product" section={section} /></MemoryRouter>);

describe('review photos', () => {
  it('retries the same upload and submits the final staged ID', async () => {
    state.uploadImage.mockRejectedValueOnce(new Error('Upload interrupted')).mockImplementationOnce(async (_, id) => ({ id, status: 'staged' }));
    state.create.mockResolvedValue({});
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a Review' }));
    const input = screen.getByLabelText('Add review photos');
    await waitFor(() => expect(input).toBeEnabled());
    fireEvent.change(input, { target: { files: [new File(['pixels'], 'sample.png', { type: 'image/png' })] } });
    expect(await screen.findByText('Upload interrupted')).toBeVisible();
    const id = state.uploadImage.mock.calls[0][1];
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByAltText('Selected review image 1')).toHaveAttribute('src', `/test-images/${id}`);
    expect(state.uploadImage.mock.calls[1][1]).toBe(id);
    fireEvent.click(screen.getByLabelText('5 Stars'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Review Title' }), { target: { value: 'Great fit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Review' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledWith('a-product', {
      title: 'Great fit', body: '', rating: 5, imageIds: [id],
    }));
  });

  it('shows a public approved image while withholding the composer from an account without reviews.create', async () => {
    state.canCreate = false;
    state.list.mockResolvedValue({ data: [{ id: 'review', status: 'approved', rating: 4, images: [{ id: 'public-photo', status: 'approved' }] }] });
    view();
    const photo = await screen.findByRole('button', { name: 'Open review image 1' });
    fireEvent.click(photo);
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Write a Review' })).not.toBeInTheDocument();
    expect(state.getEligibility).not.toHaveBeenCalled();
  });
});
