import { useCallback, useState } from 'react';
import type { IpcInvoke } from '../../../shared/ipc-contract';
import type { Settings } from '../../../shared/types';
import { invoke } from '../api';
import { useQuery } from './useQuery';

/** The settings as stored. `update` saves a change, and throws if it cannot. */
export function useSettings() {
  const first = useQuery('settings:get', undefined, []);
  const [saved, setSaved] = useState<Settings>();
  const update = useCallback(async (patch: IpcInvoke['settings:update'][0]) => {
    setSaved(await invoke('settings:update', patch));
  }, []);
  return { settings: saved ?? first.data, error: first.error, update };
}
