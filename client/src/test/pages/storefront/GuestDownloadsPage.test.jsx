import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import GuestDownloadsPage from '../../../pages/storefront/GuestDownloadsPage';
import api from '../../../services/api';
import { saveDownload } from '../../../utils/saveDownload';

vi.mock('../../../components/common/PageSEO', () => ({ default: () => null }));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../../utils/saveDownload', () => ({ saveDownload: vi.fn() }));

afterEach(() => {
  window.history.replaceState(null, '', '/');
  vi.clearAllMocks();
});

it('opens an emailed link in the existing guest download tab', async () => {
  window.history.replaceState(null, '', '/downloads');
  const token = { orderId: 'order', expiresAt: 1234567890, ticket: 'signed-ticket' };
  const file = { orderItemId: 'line', productName: 'Worksheet', filename: 'worksheet.txt' };
  const contents = new Blob(['worksheet']);
  api.post.mockResolvedValueOnce({ data: { data: [file] } }).mockResolvedValueOnce({ data: contents });
  render(<GuestDownloadsPage />);
  expect(screen.getByRole('textbox', { name: /Order number/i })).toBeInTheDocument();

  window.history.replaceState(null, '', `/downloads#${token.orderId}/${token.expiresAt}/${token.ticket}`);
  fireEvent(window, new HashChangeEvent('hashchange'));
  expect(await screen.findByText('worksheet.txt')).toBeInTheDocument();
  expect(window.location.hash).toBe('');
  expect(api.post).toHaveBeenNthCalledWith(1, '/digital-downloads/guest/files', token, expect.anything());

  fireEvent.click(screen.getByRole('button', { name: 'Download', exact: true }));
  await waitFor(() => expect(saveDownload).toHaveBeenCalledWith(contents, 'worksheet.txt'));
  expect(api.post).toHaveBeenNthCalledWith(2, '/digital-downloads/guest/files/line', token, { responseType: 'blob' });
});
