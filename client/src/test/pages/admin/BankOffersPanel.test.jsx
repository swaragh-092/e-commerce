import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import BankOffersPanel from '../../../components/admin/BankOffersPanel';
import { getBankOffers, saveBankOffer } from '../../../services/paymentService';

vi.mock('../../../services/paymentService', () => ({
  getBankOffers: vi.fn(),
  saveBankOffer: vi.fn(),
}));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));

beforeEach(() => {
  vi.clearAllMocks();
  getBankOffers.mockResolvedValue({ data: { data: [] } });
  saveBankOffer.mockImplementation(async (provider, offer) => ({ data: { data: { ...offer, provider } } }));
});

describe('Admin bank offer controls', () => {
  it('saves sale and coupon switches separately with a new offer disabled', async () => {
    render(<BankOffersPanel gateway={{ id: 'razorpay', name: 'Razorpay' }} canManage />);
    fireEvent.click(screen.getByRole('button', { name: 'Add offer' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Gateway offer ID/ }), { target: { value: 'offer_Bank100' } });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Allow with store coupons' }));
    expect(screen.getByRole('checkbox', { name: 'Enabled' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBankOffer).toHaveBeenCalledWith('razorpay', {
      offerId: 'offer_Bank100', mode: 'test', type: 'instant_discount', enabled: false,
      allowWithSaleItems: false, allowWithStoreCoupons: true,
    }));
    expect(await screen.findByText('Disabled')).toBeInTheDocument();
  });

  it('lets an admin enable an existing verified Razorpay offer', async () => {
    getBankOffers.mockResolvedValue({ data: { data: [{
      offerId: 'offer_Bank100', mode: 'test', type: 'instant_discount', enabled: false,
      allowWithSaleItems: false, allowWithStoreCoupons: false, verified: true,
    }] } });
    render(<BankOffersPanel gateway={{ id: 'razorpay', name: 'Razorpay' }} canManage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Enabled' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saveBankOffer).toHaveBeenCalledWith('razorpay', expect.objectContaining({ enabled: true })));
  });
});
