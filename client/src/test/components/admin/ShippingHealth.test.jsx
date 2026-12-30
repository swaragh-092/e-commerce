import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import ShippingHealth from '../../../components/admin/ShippingHealth';
import { applyItemProfile } from '../../../services/adminService';

vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => true }) }));
vi.mock('../../../services/adminService', () => ({
  getShippingHealth: async () => ({ data: { data: { count: 1, rows: [{ id: 'one', name: 'Seeds', sku: 'S1',
    updatedAt: '2026-01-01', issues: ['weightGrams'], blockedVariants: [], packingMode: 'separate' }] } } }),
  getShippingHistory: async () => ({ data: { data: [] } }),
  applyItemProfile: vi.fn(async () => ({ data: { data: { count: 1 } } })),
}));
vi.mock('../../../services/settingsService', () => ({
  getSettingsGroup: async () => ({ itemProfiles: [{ id: 'profile', name: 'Small', weightGrams: 20, lengthCm: 12, breadthCm: 4, heightCm: 3 }] }),
  updateSettingsBulk: vi.fn(),
}));
it('requires staff verification and defaults to preserving packing preferences and product values', async () => {
  render(<MemoryRouter><ShippingHealth /></MemoryRouter>);
  await screen.findByText(/1 of 1 enabled/);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Seeds' }));
  fireEvent.mouseDown(screen.getByRole('combobox', { name: /Item profile/ }));
  fireEvent.click(await screen.findByRole('option', { name: /Small/ }));
  const apply = screen.getByText('Apply to selected products');
  expect(apply).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox', { name: /I verified/ }));
  fireEvent.click(apply);
  await waitFor(() => expect(applyItemProfile).toHaveBeenCalledWith(expect.objectContaining({
    targets: [{ id: 'one', updatedAt: '2026-01-01' }], verified: true, replace: false, packMode: 'keep',
  })));
  await screen.findByText(/Updated 1 products/);
});
