import { useEffect, useState } from 'react';
import type { VaultStatus } from '../../../shared/types';
import { invoke, on } from '../api';

/** Undefined until the main process has answered. */
export function useVaultStatus(): VaultStatus | undefined {
  const [status, setStatus] = useState<VaultStatus>();
  useEffect(() => {
    const stop = on('vault:state', setStatus);
    // A change that arrives before this answer is the newer of the two.
    void invoke('vault:status', undefined).then((first) => setStatus((current) => current ?? first));
    return stop;
  }, []);
  return status;
}
