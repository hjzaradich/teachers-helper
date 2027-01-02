import type { FeatureContext } from './features/context';

/** Whether the projector may be on. In memory only: a new start is never in class view. */
export function classViewState(): FeatureContext['classView'] {
  let on = false;
  const listeners: ((on: boolean) => void)[] = [];
  return {
    isOn: () => on,
    set(next) {
      if (next === on) return;
      on = next;
      for (const listener of listeners) listener(on);
    },
    onChange: (fn) => void listeners.push(fn),
  };
}
