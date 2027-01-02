import { beforeEach, expect, it, vi } from 'vitest';

const { heard, showBanner, clearBanner, mayBeOnProjector } = vi.hoisted(() => ({
  heard: new Map<string, (payload: unknown) => void>(),
  showBanner: vi.fn(),
  clearBanner: vi.fn(),
  mayBeOnProjector: vi.fn(() => false),
}));
vi.mock('../../api', () => ({ on: (event: string, listener: (payload: unknown) => void) => heard.set(event, listener) }));
vi.mock('../../components/Banners', () => ({ showBanner, clearBanner }));
vi.mock('../class-view/visit', () => ({ mayBeOnProjector }));

import { setNamesHidden, tellLost } from './hidden-names';

const student = (practice: boolean) => ({ id: 's', code: 'S-01', name: 'Ada Lockhart', preferredName: '', practice });
const say = (who: string) => `The change for ${who} was not saved.`;
const lock = () => heard.get('vault:state')!({ state: 'locked' });

beforeEach(() => {
  lock();
  setNamesHidden(false);
  mayBeOnProjector.mockReturnValue(false);
  vi.clearAllMocks();
});

it('says with the name of a made-up student that they are made up, and of no other', () => {
  tellLost(student(true), say);
  expect(showBanner).toHaveBeenLastCalledWith('grading-lost', 'The change for Ada Lockhart was not saved.', true);
  setNamesHidden(true);
  expect(showBanner).toHaveBeenLastCalledWith('grading-lost', 'The change for S-01 was not saved.', true);
  setNamesHidden(false);
  tellLost(student(false), say);
  expect(showBanner).toHaveBeenLastCalledWith('grading-lost', 'The change for Ada Lockhart was not saved.', false);
  tellLost(undefined, say);
  expect(showBanner).toHaveBeenLastCalledWith('grading-lost', 'The change for a student was not saved.', false);
});

it('keeps nothing of the student after a lock, whether the banner goes or stays', () => {
  tellLost(student(true), say);
  lock();
  expect(clearBanner).toHaveBeenCalledWith('grading-lost');

  tellLost(student(true), say);
  mayBeOnProjector.mockReturnValue(true);
  lock();
  expect(showBanner.mock.lastCall!.slice(0, 2)).toEqual(['grading-lost', 'The change for a student was not saved.']);
  expect(showBanner.mock.lastCall![2]).toBeFalsy();
  showBanner.mockClear();
  setNamesHidden(true);
  expect(showBanner).not.toHaveBeenCalled();
});
