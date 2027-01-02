// Attaching files to students. Not kept in the page, because she can go to another one while a large file is prepared.
import { useEffect, useSyncExternalStore } from 'react';
import { invoke, messageOf, on } from '../../api';
import { clearBanner, showBanner } from '../../components/Banners';
import { mayBeOnProjector } from '../class-view/visit';
import { openSince } from './lock-watch';
import { prepare } from './prepare';

const TITLE_MAX = 200;
const BANNER = 'samples';
const CUT_SHORT =
  'The app locked while work samples were being attached. Look at which ones are there, and attach the rest again.';
const REFUSED_BEHIND_HER = 'A work sample could not be attached. Open the page of that student to see why.';
/** The same after a lock, when that page no longer knows why. */
const REFUSED_EARLIER =
  'A work sample could not be attached before the app locked. Look at which work samples are there, and attach the rest again.';

interface Adding {
  /** How many files are still to be done. */
  left: number;
  /** How many were attached since nothing was left. */
  added: number;
  /** What went wrong since then, a sentence for each file. */
  problems: string[];
}

const NOTHING: Adding = { left: 0, added: 0, problems: [] };
const byStudent = new Map<string, Adding>();
const listeners = new Set<() => void>();
/** The student whose page is open. */
let onScreen: string | null = null;
/** One file at a time, whoever it is for, so that a pile of photos is never in memory all at once. */
let last: Promise<void> = Promise.resolve();

/** What the banner says now. */
let said: string | null = null;

function say(text: string | null): void {
  said = text;
  if (text === null) clearBanner(BANNER);
  else showBanner(BANNER, text);
}

const stateOf = (studentId: string) => byStudent.get(studentId) ?? NOTHING;

function change(studentId: string, step: (now: Adding) => Partial<Adding>): void {
  const now = stateOf(studentId);
  byStudent.set(studentId, { ...now, ...step(now) });
  for (const listener of listeners) listener();
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

on('vault:state', ({ state }) => {
  if (state !== 'locked') return;
  const cutShort = [...byStudent.values()].some(({ left }) => left > 0);
  byStudent.clear(); // it holds names of files
  if (cutShort) say(CUT_SHORT);
  // In class view it has not been seen yet.
  else if (!mayBeOnProjector()) say(null);
  else if (said === REFUSED_BEHIND_HER) say(REFUSED_EARLIER);
});

/** What is being attached to a student, and how it went. That is forgotten when she leaves the page after it ended. */
export function useAdding(studentId: string): Adding {
  useEffect(() => {
    onScreen = studentId;
    if (stateOf(studentId).problems.length > 0) say(null);
    return () => {
      onScreen = null;
      if (stateOf(studentId).left === 0) byStudent.delete(studentId);
    };
  }, [studentId]);
  return useSyncExternalStore(listen, () => stateOf(studentId));
}

/** The name without its ending. "Lab 3.5" has none. */
function titleOf(name: string): string {
  const title = name.normalize('NFC').replace(/\.\p{L}[\p{L}\d]{1,4}$/u, '').trim();
  return [...title].slice(0, TITLE_MAX).join('').trim() || 'Work sample';
}

/** Stores each file as soon as it is ready. One that is refused does not stop the others. */
export function attach(studentId: string, files: File[]): void {
  if (files.length === 0) return;
  say(null);
  if (stateOf(studentId).left === 0) change(studentId, () => NOTHING);
  change(studentId, ({ left }) => ({ left: left + files.length }));
  const isOpen = openSince();
  for (const file of files) last = last.then(() => attachOne(studentId, file, isOpen));
}

async function attachOne(studentId: string, file: File, isOpen: () => boolean): Promise<void> {
  if (!isOpen()) return;
  let result: (now: Adding) => Partial<Adding>;
  try {
    const prepared = await prepare(file);
    if (!isOpen()) return;
    await invoke('samples:add', { studentId, assignmentId: null, title: titleOf(file.name), ...prepared });
    result = ({ added }) => ({ added: added + 1 });
  } catch (thrown) {
    result = ({ problems }) => ({ problems: [...problems, `${file.name}: ${messageOf(thrown)}`] });
  }
  if (!isOpen()) return;
  const before = stateOf(studentId).problems.length;
  change(studentId, (now) => ({ ...result(now), left: now.left - 1 }));
  if (onScreen !== studentId && stateOf(studentId).problems.length > before) say(REFUSED_BEHIND_HER);
}
