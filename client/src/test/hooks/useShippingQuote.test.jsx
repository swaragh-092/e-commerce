import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { calculateShipping } from '../../services/shippingService';
import { useShippingQuote } from '../../hooks/useShippingQuote';

vi.mock('../../services/shippingService', () => ({ calculateShipping: vi.fn() }));
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(350); });
const response = quoteId => ({ data: { data: { quoteId, serviceable: true } } });
afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
});

it('hides old totals immediately on input changes and ignores late responses', async () => {
    vi.useFakeTimers();
    let delayed;
    calculateShipping.mockResolvedValueOnce(response('first'))
        .mockImplementationOnce(() => new Promise(resolve => { delayed = resolve; }))
        .mockResolvedValueOnce(response('latest'));
    const { result, rerender } = renderHook(([paymentMethod, cart]) =>
        useShippingQuote({ paymentMethod }, [cart]), { initialProps: ['cod', 1] });
    await tick();
    expect(result.current.quote.quoteId).toBe('first');
    rerender(['prepaid', 1]);
    expect(result.current).toMatchObject({ quote: null, loading: true });
    await tick();
    const signal = calculateShipping.mock.calls[1][1];
    rerender(['prepaid', 2]);
    expect(signal.aborted).toBe(true);
    await tick();
    await act(async () => delayed(response('stale')));
    expect(result.current.quote.quoteId).toBe('latest');
});

it('cancels the debounce when shipping is no longer required', async () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(enabled => useShippingQuote(enabled ? { address: 1 } : null, []),
        { initialProps: true });
    rerender(false);
    await tick();
    expect(result.current).toEqual({ quote: null, error: null, loading: false });
    expect(calculateShipping).not.toHaveBeenCalled();
});
