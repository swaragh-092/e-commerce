import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { AuthContext } from '../../../context/AuthContext';
import { NotificationProvider } from '../../../context/NotificationContext';
import { SettingsContext } from '../../../context/ThemeContext';
import AccountPage from '../../../pages/storefront/AccountPage';
import { userService } from '../../../services/userService';

vi.mock('../../../components/storefront/AccountDownloads', () => ({ default: () => null }));
vi.mock('../../../services/userService', () => ({ userService: {
  getAddresses: vi.fn(),
  createAddress: vi.fn(),
  updateAddress: vi.fn(),
} }));

const address = { id: 'address-1', fullName: 'Test Customer', addressLine1: 'Main Street', city: 'Mumbai', postalCode: '400001', country: 'India', phone: null };

it.each([
  { action: 'Add Address', edit: false },
  { action: 'Edit', edit: true },
])('requires a phone number when saving from $action', async ({ action, edit }) => {
  vi.clearAllMocks();
  userService.getAddresses.mockResolvedValue(edit ? [address] : []);
  render(
    <MemoryRouter initialEntries={['/profile']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <HelmetProvider>
        <SettingsContext.Provider value={{ settings: {} }}>
          <AuthContext.Provider value={{ user: { id: 'customer', role: 'customer' }, hasPermission: () => false }}>
            <NotificationProvider><AccountPage /></NotificationProvider>
          </AuthContext.Provider>
        </SettingsContext.Provider>
      </HelmetProvider>
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole('tab', { name: 'Addresses' }));
  fireEvent.click(await screen.findByRole('button', { name: action, exact: true }));
  const dialog = within(screen.getByRole('dialog'));
  if (!edit) {
    for (const [label, value] of Object.entries({
      'Full Name': address.fullName, 'Address Line 1': address.addressLine1, City: address.city,
      'Postal Code': address.postalCode, Country: address.country,
    })) {
      fireEvent.change(dialog.getByRole('textbox', { name: new RegExp(label) }), { target: { value } });
    }
  }
  const phone = dialog.getByRole('textbox', { name: /Phone/ });
  const save = dialog.getByRole('button', { name: 'Save' });
  expect(phone).toBeRequired();
  fireEvent.change(phone, { target: { value: '   ' } });
  fireEvent.click(save);
  expect(dialog.getByText('Phone number is required')).toBeVisible();
  expect(userService.createAddress).not.toHaveBeenCalled();
  expect(userService.updateAddress).not.toHaveBeenCalled();

  fireEvent.change(phone, { target: { value: '9876543210' } });
  fireEvent.click(save);
  const payload = expect.objectContaining({ phone: '9876543210' });
  if (edit) expect(userService.updateAddress).toHaveBeenCalledWith(address.id, payload);
  else expect(userService.createAddress).toHaveBeenCalledWith(payload);
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
});
