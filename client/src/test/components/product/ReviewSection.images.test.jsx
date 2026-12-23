import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReviewSection from '../../../components/product/ReviewSection';

const state = vi.hoisted(() => ({
  canCreate: true,
  videosEnabled: false,
  list: vi.fn(),
  getMyReview: vi.fn(),
  getEligibility: vi.fn(),
  listUploads: vi.fn(),
  uploadImage: vi.fn(),
  create: vi.fn(),
  removeMine: vi.fn(),
}));

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: true, user: { id: 'customer' }, hasPermission: () => state.canCreate }),
}));

vi.mock('../../../hooks/useSettings', () => ({
  useFeature: (key) => key === 'reviews',
  useSettings: () => ({ settings: { reviewMedia: {
    enabled: true, maxImages: 5, maxImageMb: 10, formats: ['image/png'],
    videosEnabled: state.videosEnabled, maxVideos: 2, maxVideoMb: 4, videoFormats: ['video/webm'],
  } } }),
}));

vi.mock('../../../services/reviewService', () => ({
  reviewService: state,
  reviewImageUrl: ({ id }) => `/test-images/${id}`,
}));

beforeEach(() => {
  vi.clearAllMocks();
  state.canCreate = true;
  state.videosEnabled = false;
  state.list.mockResolvedValue({ data: [] });
  state.getMyReview.mockResolvedValue(null);
  state.getEligibility.mockResolvedValue({ isVerifiedPurchase: false, canSubmit: true });
  state.listUploads.mockResolvedValue([]);
});

const view = (section) => render(<MemoryRouter><ReviewSection slug="a-product" section={section} /></MemoryRouter>);

describe('review photos', () => {
  it('deletes only the confirmed review and removes it from the public list', async () => {
    const ownReview = { id: 'own-review', status: 'approved', rating: 4, title: 'My review' };
    state.getMyReview.mockResolvedValue(ownReview);
    state.list.mockResolvedValueOnce({ data: [ownReview] }).mockResolvedValue({ data: [] });
    state.removeMine.mockResolvedValue(null);
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(state.removeMine).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm deletion' }));
    await waitFor(() => expect(state.removeMine).toHaveBeenCalledWith('a-product', ownReview.id, expect.any(Object)));
    expect(await screen.findByText('Your review was deleted.')).toBeVisible();
    expect(screen.queryByText(ownReview.title)).not.toBeInTheDocument();
  });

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

  it('submits multiple photos and videos together', async () => {
    state.videosEnabled = true;
    state.uploadImage.mockImplementation(async (_, id, file) => ({
      id, status: 'staged', ...(file.type === 'video/webm' && { kind: 'video' }),
    }));
    state.create.mockResolvedValue({});
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Write a Review' }));
    const input = screen.getByLabelText('Add review photos and videos');
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveAttribute('accept', 'image/png,video/webm');
    const photo = (name) => new File(['pixels'], name, { type: 'image/png' });
    const video = (name) => new File(['video'], name, { type: 'video/webm' });
    fireEvent.change(input, { target: { files: [photo('one.png'), video('one.webm'), photo('two.png'), video('two.webm')] } });
    await waitFor(() => expect(state.uploadImage).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(input).toBeEnabled());
    expect(input).toHaveAttribute('accept', 'image/png');
    fireEvent.click(screen.getByLabelText('5 Stars'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Review Title' }), { target: { value: 'Mixed uploads' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Review' }));
    await waitFor(() => expect(state.create).toHaveBeenCalledWith('a-product', {
      title: 'Mixed uploads', body: '', rating: 5, imageIds: state.uploadImage.mock.calls.map((call) => call[1]),
    }));
  });

  it('plays an approved review video', async () => {
    state.list.mockResolvedValue({ data: [{
      id: 'review', status: 'approved', rating: 4,
      images: [{ id: 'public-video', status: 'approved', kind: 'video' }],
    }] });
    view();
    fireEvent.click(await screen.findByRole('button', { name: 'Open review video 1' }));
    const player = screen.getByLabelText('Review video 1', { selector: 'video' });
    expect(player).toHaveAttribute('src', '/test-images/public-video');
    expect(player).toHaveAttribute('controls');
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
