import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GiftCardPage from '../../../pages/storefront/GiftCardPage';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), open: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('../../../utils/loadPaymentScript', () => ({
    default: async () => class Razorpay {
        constructor(options) { mocks.checkout = options; }
        open = mocks.open;
    },
}));

const access = { id: 'ae956e46-5796-43a7-9cc2-f3b9ac4bb90d', token: 'a'.repeat(64) };
const response = (data) => ({ data: { data } });

describe('GiftCardPage', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        sessionStorage.clear();
        window.history.replaceState(null, '', '/gift-cards');
    });

    it('shows the paused state without a purchase form', async () => {
        mocks.get.mockResolvedValue(response({ enabled: false }));
        render(<GiftCardPage />);
        expect(await screen.findByText('Gift card sales are currently paused.')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Review gift' })).toBeNull();
    });

    it('reviews the custom amount and expiry before opening Razorpay', async () => {
        mocks.get.mockResolvedValue(response({ enabled: true, minimum: 500, maximum: 5000, validity_days: 365 }));
        mocks.post.mockImplementation(async (url) => response(url === '/gift-cards/purchases'
            ? { ...access, providerOrder: 'order_test', keyId: 'rzp_test', amount: 85000 }
            : { payment: 'pending' }));
        render(<GiftCardPage />);
        fireEvent.change(await screen.findByLabelText(/amount in inr/i), { target: { value: '850' } });
        fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: 'buyer@example.org' } });
        fireEvent.change(screen.getByLabelText(/recipient email/i), { target: { value: 'recipient@example.org' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review gift' }));
        expect(screen.getByText(/valid for 365 days/i)).toBeInTheDocument();
        expect(mocks.post).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /pay.*850/i }));
        await waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/purchases', expect.objectContaining({
            amount: 850, expectedValidityDays: 365, recipientEmail: 'recipient@example.org',
        }));
    });

    it('checks a private code while sales are paused, rejecting malformed codes locally', async () => {
        mocks.get.mockResolvedValue(response({ enabled: false, redeemable: true }));
        mocks.post.mockResolvedValue(response({ available: 50025, suffix: 'ABCD' }));
        render(<GiftCardPage />);
        const field = await screen.findByLabelText('Gift card code');
        fireEvent.change(field, { target: { value: 'not a code' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));
        expect(screen.getByText(/36-character/)).toBeVisible();
        expect(mocks.post).not.toHaveBeenCalled();
        fireEvent.change(field, { target: { value: 'abcd'.repeat(9) } });
        fireEvent.click(screen.getByRole('button', { name: 'Check balance' }));
        expect(await screen.findByText(/ending in ABCD/)).toHaveTextContent('₹500.25');
        expect(field).toHaveValue('');
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/balance', { code: 'ABCD'.repeat(9) });
    });

    it('uses receipt access only in memory and honors the server correction permission', async () => {
        window.history.replaceState(null, '', '/gift-cards#' + access.id + '/' + access.token);
        mocks.get.mockResolvedValue(response({ enabled: false }));
        mocks.post.mockResolvedValueOnce(response({
            payment: 'confirmed', delivery: 'pending', dueAt: '2099-01-01T03:30:00Z', canChangeRecipient: true,
        })).mockResolvedValueOnce(response({ delivery: 'pending' }))
            .mockResolvedValue(response({ payment: 'confirmed', delivery: 'bounced', recipientSent: true, canChangeRecipient: false }));
        render(<GiftCardPage />);
        const field = await screen.findByLabelText(/Correct recipient email/);
        expect(screen.getByText(/Scheduled for/)).toHaveTextContent('9 a.m. IST');
        expect(window.location.hash).toBe('');
        expect(sessionStorage.getItem('digitalGiftCardPurchase')).toBeNull();
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/status', access, { signal: expect.any(AbortSignal) });
        fireEvent.change(field, { target: { value: 'fixed@example.org' } });
        fireEvent.click(screen.getByRole('button', { name: 'Update recipient' }));
        expect(await screen.findByText(/Contact the store to arrange redelivery/)).toBeVisible();
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/recipient', { ...access, recipientEmail: 'fixed@example.org' });
        expect(screen.queryByLabelText(/Correct recipient email/)).toBeNull();
    });

    it('resumes the same pending purchase after dismissal and verifies the payment before confirmation', async () => {
        sessionStorage.setItem('digitalGiftCardPurchase', JSON.stringify(access));
        mocks.get.mockResolvedValue(response({ enabled: false }));
        let status = { payment: 'pending' };
        mocks.post.mockImplementation(async url => {
            if (url === '/gift-cards/resume') return response({ ...access, providerOrder: 'order_1', keyId: 'rzp_test', amount: 85000 });
            if (url === '/gift-cards/verify') status = { payment: 'confirmed', delivery: 'sent', amount: 85000 };
            return response(status);
        });
        render(<GiftCardPage />);
        const resume = await screen.findByRole('button', { name: 'Resume payment' });
        fireEvent.click(resume);
        await waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
        expect(resume).toBeDisabled();
        act(() => mocks.checkout.modal.ondismiss());
        fireEvent.click(resume);
        await waitFor(() => expect(mocks.open).toHaveBeenCalledTimes(2));
        expect(mocks.checkout).toMatchObject({ currency: 'INR', amount: 85000, order_id: 'order_1' });
        await act(async () => mocks.checkout.handler({ razorpay_payment_id: 'pay_123' }));
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/verify', { ...access, paymentId: 'pay_123' });
        expect(screen.getByText('Gift card email sent.')).toBeVisible();
        expect(screen.queryByRole('button', { name: /Resume|Buy another/ })).toBeNull();
    });

    it('switches to the buyer receipt and reloads balance availability in an already open tab', async () => {
        sessionStorage.setItem('digitalGiftCardPurchase', JSON.stringify(access));
        mocks.get.mockResolvedValueOnce(response({ enabled: true, redeemable: false }))
            .mockResolvedValue(response({ enabled: true, redeemable: true }));
        mocks.post.mockResolvedValueOnce(response({ payment: 'pending' }))
            .mockResolvedValue(response({ payment: 'confirmed', delivery: 'pending', canChangeRecipient: true }));
        render(<GiftCardPage />);
        await screen.findByText('Payment pending');
        const receipt = { ...access, token: 'b'.repeat(64) };
        act(() => {
            window.history.replaceState(null, '', '/gift-cards#' + receipt.id + '/' + receipt.token);
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        expect(await screen.findByLabelText(/Correct recipient email/)).toBeVisible();
        expect(await screen.findByLabelText('Gift card code')).toBeVisible();
        expect(window.location.hash).toBe('');
        expect(mocks.post).toHaveBeenLastCalledWith('/gift-cards/status', receipt, { signal: expect.any(AbortSignal) });
        expect(JSON.parse(sessionStorage.getItem('digitalGiftCardPurchase'))).toEqual(access);
    });

    it('recovers from a stale saved purchase and refreshes changed policy before payment', async () => {
        sessionStorage.setItem('digitalGiftCardPurchase', JSON.stringify(access));
        const policy = { enabled: true, minimum: 500, maximum: 5000, validity_days: null,
            minDeliveryDate: '2026-12-25', maxDeliveryDate: '2027-03-25' };
        mocks.get.mockResolvedValue(response(policy));
        mocks.post.mockRejectedValueOnce(new Error('Purchase not found'))
            .mockRejectedValue({ response: { data: { error: { code: 'GIFT_CARD_TERMS_CHANGED', message: 'Terms changed' } } } });
        render(<GiftCardPage />);
        await screen.findByText('Purchase not found');
        fireEvent.click(screen.getByRole('button', { name: 'Back to gift cards' }));
        expect(sessionStorage.getItem('digitalGiftCardPurchase')).toBeNull();
        fireEvent.change(await screen.findByLabelText(/amount in inr/i), { target: { value: '700' } });
        fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: 'buyer@example.org' } });
        fireEvent.change(screen.getByLabelText(/recipient email/i), { target: { value: 'recipient@example.org' } });
        expect(screen.getByLabelText('Delivery date')).toHaveAttribute('max', policy.maxDeliveryDate);
        fireEvent.click(screen.getByRole('button', { name: 'Review gift' }));
        mocks.get.mockResolvedValue(response({ ...policy, validity_days: 90 }));
        fireEvent.click(screen.getByRole('button', { name: /pay.*700/i }));
        expect(await screen.findByText(/Valid for 90 days/)).toBeVisible();
        expect(screen.getByLabelText(/amount in inr/i)).toHaveValue(700);
        expect(mocks.open).not.toHaveBeenCalled();
    });
});
