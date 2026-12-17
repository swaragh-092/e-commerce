import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import DigitalDownloadsSettings from '../../../components/admin/settings/DigitalDownloadsSettings';
import api from '../../../services/api';

vi.mock('../../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

it('searches eligible drafts and creates a sandbox order for the chosen variant', async () => {
  const products = [{
    id: 'worksheet', name: 'Worksheet', type: 'variable',
    variants: [{ id: 'pdf', label: 'Format: PDF', filename: 'worksheet.pdf' }],
  }];
  api.get.mockImplementation(async (url) => ({
    data: { data: url.endsWith('/settings')
      ? { assetSetup: true, buyerAccess: true, autoEmail: false, checkout: false, sandboxEnabled: true }
      : products },
  }));
  api.post.mockResolvedValue({ data: { data: { orderId: 'sandbox-order' } } });
  render(<MemoryRouter><Routes>
    <Route path="/" element={<DigitalDownloadsSettings />} />
    <Route path="/payment/:orderId" element={<div>Sandbox payment</div>} />
  </Routes></MemoryRouter>);

  const search = await screen.findByRole('combobox', { name: 'Draft product' });
  fireEvent.change(search, { target: { value: 'Work' } });
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/digital-downloads/sandbox/products', expect.objectContaining({
    params: { search: 'Work' },
  })));
  fireEvent.click(await screen.findByRole('option', { name: 'Worksheet' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Billing state or province' }), { target: { value: 'Maharashtra' } });
  expect(screen.getByRole('button', { name: 'Create sandbox order' })).toBeDisabled();

  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Variant' }));
  fireEvent.click(screen.getByRole('option', { name: 'Format: PDF' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create sandbox order' }));
  expect(await screen.findByText('Sandbox payment')).toBeInTheDocument();
  expect(api.post).toHaveBeenCalledWith('/digital-downloads/sandbox/orders', {
    productId: 'worksheet', variantId: 'pdf', billingState: 'Maharashtra',
  });
});
