import { useEffect, useState } from 'react';
import { getSessionId } from '../services/session';
import { calculateShipping } from '../services/shippingService';

// Match the response during render, before the debounce or effect cleanup runs.
// Context includes local cart inputs that are looked up server-side.
export function useShippingQuote(payload, context) {
    const key = payload ? JSON.stringify([payload, context]) : null;
    const [result, setResult] = useState(null);
    useEffect(() => {
        setResult(null);
        if (!key) return undefined;

        const controller = new AbortController();
        const timer = setTimeout(async () => {
            try {
                const [request] = JSON.parse(key);
                const response = await calculateShipping({ ...request, sessionId: getSessionId() }, controller.signal);
                const quote = response.data?.data;
                if (!quote) throw new Error('Delivery quote missing');
                if (!controller.signal.aborted) setResult({ key, quote });
            } catch (error) {
                if (!controller.signal.aborted) setResult({ key, error });
            }
        }, 350);

        return () => {
            controller.abort();
            clearTimeout(timer);
        };
    }, [key]);

    const current = result?.key === key ? result : null;
    return { quote: current?.quote ?? null, error: current?.error ?? null, loading: Boolean(key && !current) };
}
