import { expect, it, vi } from 'vitest';
import { classViewState } from './class-view-state';

it('is off to begin with, and tells every listener of a change only', () => {
  const state = classViewState();
  const seen = vi.fn();
  state.onChange(seen);
  expect(state.isOn()).toBe(false);
  state.set(false);
  state.set(true);
  state.set(true);
  expect(state.isOn()).toBe(true);
  state.set(false);
  expect(seen.mock.calls).toEqual([[true], [false]]);
});
