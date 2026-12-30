import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GiftCardPage from '../../../pages/storefront/GiftCardPage';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), open: vi.fn(), cashfree: vi.fn() }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('../../../hooks/useSettings', () => ({ useSettings: () => ({ settings: { general: { storeName: 'My Shop' } } }) }));
vi.mock('../../../services/api', () => ({ default: { get: mocks.get, post: mocks.post } }));
vi.mock('../../../utils/loadPaymentScript', () => ({
    default: async (_, name) => name === 'Cashfree' ? () => ({ checkout: mocks.cashfree }) : class Razorpay {
        constructor(options) { mocks.checkout = options; }
        open = mocks.open;
    },
}));

const access = { id: 'ae956e46-5796-43a7-9cc2-f3b9ac4bb90d', token: 'a'.repeat(64) };
const response = (data) => ({ data: { data } });

const click = name => fireEvent.click(screen.getByRole('button', { name }));
const change = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const shopper = { id: 'u1', firstName: 'Ria', lastName: 'Singh', email: 'ria@example.org' };
const active = { enabled: true, minimum: 500, maximum: 5000, validity_days: null,
    minDeliveryDate: '2026-12-25', maxDeliveryDate: '2027-03-25' };

describe('GiftCardPage', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.auth = { isAuthenticated: false, user: null };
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
        fireEvent.click(await screen.findByRole('button', { name: 'Custom' }));
        change(/amount in inr/i, '850');
        click('Continue to delivery');
        fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: 'buyer@example.org' } });
        fireEvent.change(screen.getByLabelText(/recipient email/i), { target: { value: 'recipient@example.org' } });
        fireEvent.click(screen.getByRole('button', { name: 'Review gift' }));
        expect(screen.getByText(/valid for 365 days/i)).toBeInTheDocument();
        expect(mocks.post).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: /pay.*850/i }));
        await waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/purchases', expect.objectContaining({
            amount: 850, expectedValidityDays: 365, recipientEmail: 'recipient@example.org',
        }), { skipAuthRefresh: true });
    });

    it('collects a Cashfree phone number and opens the configured session', async () => {
        mocks.auth = { isAuthenticated: true, user: shopper };
        mocks.get.mockResolvedValue(response({ ...active, providers: ['cashfree'] }));
        mocks.post.mockImplementation(async url => response(url === '/gift-cards/purchases'
            ? { ...access, provider: 'cashfree', paymentSessionId: 'test-session', mode: 'sandbox', amount: 50000 }
            : { payment: 'pending' }));
        mocks.cashfree.mockResolvedValue({});
        render(<GiftCardPage />);
        fireEvent.click(await screen.findByRole('button', { name: 'Continue to delivery' }));
        change(/Recipient email/, 'friend@example.org');
        click('Review gift');
        expect(screen.getByRole('button', { name: 'Pay ₹500' })).toBeDisabled();
        change(/Buyer mobile number/, '9876543210');
        click('Pay ₹500');
        await waitFor(() => expect(mocks.cashfree).toHaveBeenCalledWith({
            paymentSessionId: 'test-session', redirectTarget: '_modal',
        }));
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/purchases', expect.objectContaining({
            provider: 'cashfree', buyerPhone: '9876543210',
        }), { skipAuthRefresh: true });
        expect(mocks.open).not.toHaveBeenCalled();
    });

    it('reviews and pays the selected gift card amount without asking for a promo code', async () => {
        mocks.auth = { isAuthenticated: true, user: shopper };
        mocks.get.mockResolvedValue(response(active));
        mocks.post.mockResolvedValue(response({ ...access, amount: 200000, value: 200000 }));
        render(<GiftCardPage />);
        fireEvent.click(await screen.findByRole('button', { name: '₹2,000' }));
        click('Continue to delivery');
        change(/Recipient email/, 'friend@example.org');
        click('Review gift');
        expect(screen.getByRole('heading', { name: 'Review your gift' })).toBeVisible();
        expect(screen.queryByLabelText(/promo code/i)).toBeNull();
        expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull();
        expect(screen.getByText('Total').parentElement).toHaveTextContent('₹2,000');
        expect(mocks.post).not.toHaveBeenCalled();
        click('Pay ₹2,000');
        await waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
        expect(mocks.post).toHaveBeenCalledOnce();
        const [url, body] = mocks.post.mock.calls[0];
        expect(url).toBe('/gift-cards/purchases');
        expect(body.amount).toBe(2000);
        expect(body).not.toHaveProperty('promoCode');
        expect(body).not.toHaveProperty('expectedPaidAmount');
        expect(mocks.checkout.amount).toBe(200000);
    });

    it('uses the signed-in buyer, saves the selected art and note and reviews a scheduled delivery', async () => {
        mocks.auth = { isAuthenticated: true, user: shopper };
        mocks.get.mockResolvedValue(response(active));
        mocks.post.mockResolvedValue(response({ ...access, amount: 200000 }));
        render(<GiftCardPage />);
        fireEvent.click(await screen.findByRole('button', { name: 'Birthday' }));
        click('₹2,000');
        expect(screen.getByRole('img', { name: /My Shop, Birthday gift card, ₹2,000/ })).toBeVisible();
        click('Continue to delivery');
        expect(screen.queryByLabelText(/your email/i)).toBeNull();
        expect(screen.getByText('Ria Singh')).toBeVisible();
        click('Edit name');
        expect(screen.getByLabelText(/From .optional/)).toHaveValue('Ria Singh');
        change(/From .optional/, 'Ria');
        change(/Recipient email/, 'friend@example.org');
        change(/Personal message/, 'Happy birthday!');
        click('Schedule');
        change(/Delivery date/, '2027-01-09');
        click('Review gift');
        expect(screen.getByText(/9 January 2027 from 9 a.m. IST/)).toBeVisible();
        click('Edit details');
        expect(screen.getByLabelText(/Personal message/)).toHaveValue('Happy birthday!');
        click('Review gift');
        click('Pay ₹2,000');
        await waitFor(() => expect(mocks.open).toHaveBeenCalledOnce());
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/purchases', {
            design: 'birthday', amount: 2000, buyerEmail: shopper.email, recipientEmail: 'friend@example.org',
            expectedValidityDays: null, deliveryDate: '2027-01-09', senderName: 'Ria', message: 'Happy birthday!',
        }, { skipAuthRefresh: true });
        expect(mocks.checkout.prefill.email).toBe(shopper.email);
    });

    it('sends to myself without email fields or hidden details from another recipient', async () => {
        mocks.auth = { isAuthenticated: true, user: shopper };
        mocks.get.mockResolvedValue(response(active));
        mocks.post.mockResolvedValue(response({ ...access, amount: 50000 }));
        render(<GiftCardPage />);
        fireEvent.click(await screen.findByRole('button', { name: 'Continue to delivery' }));
        change(/Recipient email/, 'friend@example.org');
        change(/Personal message/, 'For a friend');
        click('Schedule');
        change(/Delivery date/, '2027-01-09');
        click('Gift card');
        click('Myself');
        click('Continue to delivery');
        expect(screen.queryByLabelText(/email/i)).toBeNull();
        click('After payment');
        click('Review gift');
        expect(screen.queryByText('For a friend')).toBeNull();
        click('Pay ₹500');
        await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/gift-cards/purchases', expect.objectContaining({
            buyerEmail: shopper.email, recipientEmail: shopper.email, senderName: '', message: '', deliveryDate: '',
        }), { skipAuthRefresh: true }));
    });

    it('only requests one address for a phone-only shopper purchasing for themselves', async () => {
        mocks.auth = { isAuthenticated: true, user: { ...shopper, email: '919999999999@phone.local' } };
        mocks.get.mockResolvedValue(response(active));
        render(<GiftCardPage />);
        fireEvent.click(await screen.findByRole('button', { name: 'Myself' }));
        click('Continue to delivery');
        expect(screen.getByLabelText(/Your email/)).toHaveValue('');
        expect(screen.queryByLabelText(/Recipient email/)).toBeNull();
        change(/Your email/, 'mail@example.org');
        click('Review gift');
        expect(screen.getByText('mail@example.org')).toBeVisible();
    });

    it('honors the merchant limits and clears private drafts on account changes', async () => {
        mocks.get.mockResolvedValue(response({ ...active, minimum: 800, maximum: 1200 }));
        mocks.auth = { isAuthenticated: true, user: shopper };
        const { rerender } = render(<GiftCardPage />);
        await screen.findByRole('button', { name: '₹800' });
        expect(screen.queryByRole('button', { name: '₹500' })).toBeNull();
        click('Custom');
        for (const value of ['799', '849.50', '1201']) {
            change(/amount in inr/i, value);
            expect(screen.getByRole('button', { name: 'Continue to delivery' })).toBeDisabled();
        }
        change(/amount in inr/i, '999');
        click('Continue to delivery');
        change(/Recipient email/, 'friend@example.org');
        mocks.auth = { isAuthenticated: false, user: shopper };
        rerender(<GiftCardPage />);
        click('Continue to delivery');
        expect(screen.getByLabelText(/Recipient email/)).toHaveValue('');
        expect(screen.getByLabelText(/Your email/)).toHaveValue('');
        expect(screen.queryByText(shopper.email)).toBeNull();
    });

    it.each([[401, 'INTERNAL_SERVER_ERROR'], [502, 'GIFT_GATEWAY_AUTH_FAILED']])(
        'keeps the signed-in buyer on review after gateway failure %s', async (status, code) => {
            mocks.auth = { isAuthenticated: true, user: shopper };
            mocks.get.mockResolvedValue(response(active));
            mocks.post.mockRejectedValue({ response: { status, data: { error: { code } } } });
            render(<GiftCardPage />);
            fireEvent.click(await screen.findByRole('button', { name: 'Myself' }));
            click('Continue to delivery');
            click('Review gift');
            click('Pay ₹500');
            expect(await screen.findByText(/payments are unavailable/)).toBeVisible();
            expect(screen.getByRole('button', { name: 'Pay ₹500' })).toBeEnabled();
            expect(mocks.post).toHaveBeenCalledOnce();
            expect(mocks.post.mock.calls[0][2].skipAuthRefresh).toBe(true);
            expect(mocks.open).not.toHaveBeenCalled();
        },
    );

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
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/status', access, { signal: expect.any(AbortSignal), skipAuthRefresh: true });
        fireEvent.change(field, { target: { value: 'fixed@example.org' } });
        fireEvent.click(screen.getByRole('button', { name: 'Update recipient' }));
        expect(await screen.findByText(/Contact the store to arrange redelivery/)).toBeVisible();
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/recipient', { ...access, recipientEmail: 'fixed@example.org' }, { skipAuthRefresh: true });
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
        expect(mocks.post).toHaveBeenCalledWith('/gift-cards/verify', { ...access, paymentId: 'pay_123' }, { skipAuthRefresh: true });
        expect(screen.getByText('Email sent.')).toBeVisible();
        expect(screen.queryByRole('button', { name: /Resume|Buy another/ })).toBeNull();
    });

    it('automatically shows email sent after a temporary delivery status error', async () => {
        vi.useFakeTimers();
        try {
            sessionStorage.setItem('digitalGiftCardPurchase', JSON.stringify(access));
            mocks.get.mockResolvedValue(response(active));
            mocks.post.mockResolvedValueOnce(response({ payment: 'confirmed', delivery: 'pending' }))
                .mockRejectedValueOnce({ response: { status: 503 } })
                .mockResolvedValueOnce(response({ payment: 'confirmed', delivery: 'sent', recipientSent: true }));
            render(<GiftCardPage />);
            await act(async () => { await vi.advanceTimersByTimeAsync(0); });
            expect(screen.getByText('Sending gift card…')).toBeVisible();
            await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
            expect(screen.getByText('Sending gift card…')).toBeVisible();
            await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
            expect(screen.getByText('Email sent.')).toBeVisible();
            await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
            expect(mocks.post).toHaveBeenCalledTimes(3);
        } finally {
            vi.useRealTimers();
        }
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
        expect(mocks.post).toHaveBeenLastCalledWith('/gift-cards/status', receipt, { signal: expect.any(AbortSignal), skipAuthRefresh: true });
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
        fireEvent.click(await screen.findByRole('button', { name: 'Custom' }));
        change(/amount in inr/i, '700');
        click('Continue to delivery');
        fireEvent.change(screen.getByLabelText(/your email/i), { target: { value: 'buyer@example.org' } });
        fireEvent.change(screen.getByLabelText(/recipient email/i), { target: { value: 'recipient@example.org' } });
        click('Schedule');
        expect(screen.getByLabelText(/Delivery date/)).toHaveAttribute('max', policy.maxDeliveryDate);
        click('After payment');
        fireEvent.click(screen.getByRole('button', { name: 'Review gift' }));
        mocks.get.mockResolvedValue(response({ ...policy, validity_days: 90 }));
        fireEvent.click(screen.getByRole('button', { name: /pay.*700/i }));
        expect(await screen.findByText(/Valid for 90 days/)).toBeVisible();
        expect(screen.getByLabelText(/amount in inr/i)).toHaveValue(700);
        expect(mocks.open).not.toHaveBeenCalled();
    });
});
