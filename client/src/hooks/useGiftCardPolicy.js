import { useCallback, useEffect, useState } from 'react';
import api from '../services/api';
import { getApiErrorMessage } from '../utils/apiErrors';

export function useGiftCardPolicy(enabled = true) {
  const [policy, setPolicy] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    setPolicy(null);
    setError('');
    if (!enabled) return undefined;
    const controller = new AbortController();
    api.get('/gift-cards/policy', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setPolicy(data.data);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(getApiErrorMessage(err, 'Could not load gift card options.'));
      });
    return () => controller.abort();
  }, [enabled, revision]);

  return { policy: enabled ? policy : null, error, reload };
}
