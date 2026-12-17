import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProductDigitalFiles from '../../../components/admin/ProductDigitalFiles';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({
  default: { get: vi.fn(), postForm: vi.fn() },
}));

beforeEach(() => vi.resetAllMocks());

it('replaces the current file for the selected variant', async () => {
  api.get.mockResolvedValueOnce({ data: { data: [{ id: 'old', variantId: 'small', filename: 'old.pdf' }] } });
  api.postForm.mockResolvedValueOnce({ data: { data: { id: 'new', filename: 'new.jpg', sizeBytes: 6 } } });

  const { container } = render(<ProductDigitalFiles productId="product" variants={[{ id: 'small', sku: 'Small' }]} />);
  await screen.findByText('Ready: old.pdf');
  const file = new File(['sample'], 'new.jpg', { type: 'image/jpeg' });
  fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [file] } });

  expect(await screen.findByText('Ready: new.jpg · 6 B')).toBeInTheDocument();
  expect(screen.queryByText('Ready: old.pdf')).not.toBeInTheDocument();
  const [endpoint, body] = api.postForm.mock.calls[0];
  expect(endpoint).toBe('/digital-downloads/products/product/assets');
  expect(body.get('variantId')).toBe('small');
  expect(body.get('file').name).toBe('new.jpg');
});


it('explains why an empty JPG cannot be sent', async () => {
  api.get.mockResolvedValueOnce({ data: { data: [] } });
  const { container } = render(<ProductDigitalFiles productId="product" />);
  await screen.findByText('No file attached');
  const uploadCount = api.postForm.mock.calls.length;
  const file = new File([], 'empty.jpg', { type: 'image/jpeg' });
  fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [file] } });
  expect(screen.getByRole('alert')).toHaveTextContent('“empty.jpg” is empty');
  expect(api.postForm).toHaveBeenCalledTimes(uploadCount);
});


describe('publish checklist', () => {
  it('shows a missing buyer file and lets staff jump to its upload', async () => {
    api.get.mockResolvedValueOnce({ data: { data: [] } });
    render(<ProductDigitalFiles productId="product" />);

    expect(await screen.findByText('Buyer file — File missing')).toBeInTheDocument();
    expect(screen.getByText(/0 of 1 required buyer files ready/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select for upload' }));
    expect(screen.getByRole('button', { name: 'Upload file buyers receive' })).toHaveFocus();
  });

  it('keeps a rejected scan on the checklist until a clean retry succeeds', async () => {
    api.get.mockResolvedValueOnce({ data: { data: [] } });
    api.postForm.mockRejectedValueOnce({ response: { status: 422, data: { error: {
      code: 'DIGITAL_FILE_REJECTED', message: 'The file did not pass the malware scan.',
    } } } }).mockResolvedValueOnce({ data: { data: { id: 'clean', filename: 'clean.jpg', sizeBytes: 5 } } });
    const { container } = render(<ProductDigitalFiles productId="product" />);
    await screen.findByText('Buyer file — File missing');
    const input = container.querySelector('input[type=file]');
    fireEvent.change(input, { target: { files: [new File(['bad'], 'rejected.jpg')] } });

    expect(await screen.findByText('Buyer file — Scan failed')).toBeInTheDocument();
    expect(screen.getByText(/0 of 1 required buyer files ready/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry upload' }));
    fireEvent.change(input, { target: { files: [new File(['clean'], 'clean.jpg')] } });
    expect(await screen.findByText('All required buyer files are ready.')).toBeInTheDocument();
    expect(screen.queryByText('Buyer file — Scan failed')).not.toBeInTheDocument();
  });

  it('identifies the active variant without a scan and targets its upload', async () => {
    api.get.mockResolvedValueOnce({ data: { data: [{ id: 'asset', variantId: 'small', filename: 'small.jpg' }] } });
    api.postForm.mockResolvedValueOnce({ data: { data: { id: 'large-file', filename: 'large.jpg' } } });
    const { container } = render(<ProductDigitalFiles productId="product" variants={[
      { id: 'small', sku: 'Small' },
      { id: 'large', sku: 'Large' },
      { id: 'inactive', sku: 'Inactive', isActive: false },
    ]} />);

    expect(await screen.findByText('Large — File missing')).toBeInTheDocument();
    expect(screen.getByText('Small — Ready: small.jpg')).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 required buyer files ready/)).toBeInTheDocument();
    expect(screen.queryByText('Inactive — File missing')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select for upload: Large' }));
    fireEvent.change(container.querySelector('input[type=file]'), { target: { files: [new File(['large'], 'large.jpg')] } });
    expect(await screen.findByText('All required buyer files are ready.')).toBeInTheDocument();
    expect(api.postForm.mock.calls[0][1].get('variantId')).toBe('large');
  });
});
