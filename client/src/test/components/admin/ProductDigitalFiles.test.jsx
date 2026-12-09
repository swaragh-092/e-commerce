import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import ProductDigitalFiles from '../../../components/admin/ProductDigitalFiles';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn(), post: vi.fn() },
}));

it('replaces the current file for the selected variant', async () => {
  api.get.mockResolvedValueOnce({ data: { data: [{ id: 'old', variantId: 'small', filename: 'old.pdf' }] } });
  api.post.mockResolvedValueOnce({ data: { data: { id: 'new', filename: 'new.pdf' } } });

  const { container } = render(<ProductDigitalFiles productId="product" variants={[{ id: 'small', sku: 'Small' }]} />);
  await screen.findByText('old.pdf');
  const file = new File(['sample'], 'new.pdf', { type: 'application/pdf' });
  fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [file] } });

  expect(await screen.findByText('new.pdf')).toBeInTheDocument();
  expect(screen.queryByText('old.pdf')).not.toBeInTheDocument();
  const [endpoint, body] = api.post.mock.calls[0];
  expect(endpoint).toBe('/digital-downloads/products/product/assets');
  expect(body.get('variantId')).toBe('small');
  expect(body.get('file').name).toBe('new.pdf');
});
