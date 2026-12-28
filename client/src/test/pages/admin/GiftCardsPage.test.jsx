import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import GiftCardsPage from '../../../pages/admin/GiftCardsPage';
import { PERMISSIONS } from '../../../utils/permissions';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), hasPermission: vi.fn() }));
vi.mock('../../../services/api', () => ({ default: { get: mocks.get, post: mocks.post, put: mocks.put } }));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: mocks.hasPermission }) }));

beforeEach(() => {
    vi.resetAllMocks();
    mocks.get.mockImplementation(async (url) => ({ data: { data:
        url.endsWith('/policy') ? { enabled: false, minimum: 500, maximum: 5000, issuanceAvailable: true } :
            url.endsWith('/cards') ? [] : null,
    } }));
    mocks.post.mockResolvedValue({ data: { data: { id: 'issued-reference' } } });
});

it('lets permitted staff issue a gift card even when new sales are paused', async () => {
    mocks.hasPermission.mockImplementation((permission) => permission === PERMISSIONS.GIFT_CARDS_ISSUE);
    render(<GiftCardsPage />);
    const create = screen.getByRole('button', { name: 'Create gift card' });
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    fireEvent.change(await screen.findByRole('spinbutton', { name: /amount/i }), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText(/recipient email/i), { target: { value: 'recipient@example.org' } });
    fireEvent.change(screen.getByLabelText(/internal reason/i), { target: { value: 'Customer goodwill' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create and email' }));
    await screen.findByText(/queued for email/i);
    expect(mocks.post).toHaveBeenCalledWith('/gift-cards/admin/issue', expect.objectContaining({
        id: expect.any(String), amount: 500, recipientEmail: 'recipient@example.org', reason: 'Customer goodwill',
    }));
});

it('hides manual issuance from staff without gift card issuance permission', async () => {
    mocks.hasPermission.mockReturnValue(false);
    render(<GiftCardsPage />);
    await screen.findByRole('button', { name: 'Save policy' });
    expect(screen.queryByRole('button', { name: 'Create gift card' })).toBeNull();
});

it('blocks new staff issuance when Platform Features pauses it', async () => {
    mocks.hasPermission.mockImplementation((permission) => permission === PERMISSIONS.GIFT_CARDS_ISSUE);
    mocks.get.mockImplementation(async (url) => ({ data: { data:
        url.endsWith('/policy') ? { enabled: true, minimum: 500, maximum: 5000, issuanceAvailable: false } :
            url.endsWith('/cards') ? [] : null,
    } }));
    render(<GiftCardsPage />);
    await screen.findByText(/paused in Platform Features/i);
    expect(screen.getByRole('button', { name: 'Create gift card' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Save policy' })).toBeDisabled();
});

it('shows an explicit empty state after loading gift-card records', async () => {
  render(<GiftCardsPage />);
  expect(screen.getByText('Loading gift cards…')).toBeInTheDocument();
  expect(await screen.findByText(/No gift cards found/)).toBeInTheDocument();
});
it('shows a loading failure instead of claiming there are no gift cards', async () => {
  mocks.get.mockRejectedValue(new Error('Unavailable'));
  render(<GiftCardsPage />);
  expect(await screen.findByText('Gift cards could not be loaded.')).toBeInTheDocument();
});

it('shows setup issues separately from the saved policy, preserving manual issuance', async () => {
    mocks.hasPermission.mockReturnValue(true);
    mocks.get.mockImplementation(async url => ({ data: { data: url.endsWith('/policy')
        ? { enabled: true, issuanceAvailable: true, salesAvailable: false, minimum: 500, maximum: 5000 }
        : url.endsWith('/cards') ? [] : null } }));
    render(<GiftCardsPage />);
    expect(await screen.findByText(/webhook secret/i)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Create gift card' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Enable new gift card sales' })).toBeChecked();
});

it('honors ledger-based refund eligibility and warns about replacing a delivered code', async () => {
    mocks.hasPermission.mockReturnValue(true);
    const row = { id: 'original', card_id: 'replacement', amount: 50000, balance: 50000, held: 0, suffix: '1234',
        delivery_status: 'bounced', sent_at: '2026-12-01T01:00:00Z', refundable: false };
    mocks.get.mockImplementation(async url => ({ data: { data: url.endsWith('/cards') ? [row] : null } }));
    render(<GiftCardsPage />);
    expect(await screen.findByRole('button', { name: 'Refund' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delivery' }));
    expect(await screen.findByText(/invalidates the sent code/i)).toBeVisible();
    fireEvent.change(screen.getByLabelText('New recipient email'), { target: { value: 'new@example.org' } });
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: 'Address confirmed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await screen.findByText('Delivery queued.');
    expect(mocks.post).toHaveBeenCalledWith('/gift-cards/admin/delivery',
        { id: 'original', recipientEmail: 'new@example.org', reason: 'Address confirmed' });
});

it('keeps full bearer codes out of admin search query strings', async () => {
    render(<GiftCardsPage />);
    await screen.findByText(/No gift cards found/);
    const field = screen.getByLabelText(/Search by purchase/);
    fireEvent.change(field, { target: { value: 'A'.repeat(32) + '1234' } });
    expect(field).toHaveValue('1234');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/gift-cards/admin/cards', { params: { search: '1234' } }));
});

it('saves an active gift-card-only promo from the admin form', async () => {
    mocks.hasPermission.mockImplementation(permission => permission === PERMISSIONS.GIFT_CARDS_MANAGE);
    mocks.put.mockResolvedValue({ data: { data: { code: 'GIFT10', percent_off: 10, active: true } } });
    render(<GiftCardsPage />);
    fireEvent.change(await screen.findByLabelText(/Promo code/i), { target: { value: 'gift10' } });
    fireEvent.change(screen.getByLabelText(/Percent off/i), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save promo' }));
    expect(await screen.findByText('GIFT10 · 10% off · Active')).toBeVisible();
    expect(mocks.put).toHaveBeenCalledWith('/gift-cards/admin/promos', { code: 'GIFT10', percentOff: 10, active: true });
});
