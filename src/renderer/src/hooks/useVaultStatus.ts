import { useEffect, useState } from 'react';
import type { VaultStatus } from '../../../shared/types';
import { invoke, on } from '../api';

/** Undefined until the main process has answered, and 'unknown' if it could not. */
export function useVaultStatus(): VaultStatus | 'unknown' | undefined {
  const [status, setStatus] = useState<VaultStatus | 'unknown'>();
  useEffect(() => {
    const stop = on('vault:state', setStatus);
    // A change that arrives before this answer is the newer of the two.
    const answer = (first: VaultStatus | 'unknown') => setStatus((current) => current ?? first);
    invoke('vault:status', undefined).then(answer, () => answer('unknown'));
    return stop;
  }, []);
  return status;
}
