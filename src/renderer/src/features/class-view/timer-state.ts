// The timer as the window counts it. It lives outside the screen, so that it goes on when another tool
// is open and through a lock. The main process keeps its own count, and says when it ends.
import { invoke, on } from '../../api';
import { makeStore } from './store';

export const MOST_MINUTES = 90;
const LOOK_MS = 200;
/** A sound for a timer that ended while the Mac slept would only startle. */
const TOO_LATE_MS = 5000;

export type Timer =
  | { at: 'idle' }
  /** It counts to a moment and not by ticks. `left` is in seconds, to be shown. */
  | { at: 'running'; endsAt: number; left: number }
  | { at: 'paused'; leftMs: number; left: number }
  | { at: 'up' };

const timer = makeStore<Timer>({ at: 'idle' });
const sound = makeStore(true);
export const useTimer = timer.use;
export const useSound = sound.use;
export const setSound = sound.set;

const inSeconds = (ms: number) => Math.ceil(ms / 1000);
export const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

let looking: ReturnType<typeof setInterval> | undefined;
/** Changes at every start and stop, so that an answer that comes after the next one counts for nothing. */
let turn = 0;

function show(next: Timer) {
  clearInterval(looking);
  timer.set(next);
  if (next.at === 'running') looking = setInterval(look, LOOK_MS);
}

function look() {
  const now = timer.get();
  if (now.at !== 'running') return;
  const ms = now.endsAt - Date.now();
  if (ms <= 0) end(now.endsAt);
  else if (inSeconds(ms) !== now.left) timer.set({ ...now, left: inSeconds(ms) });
}

function end(endsAt: number) {
  show({ at: 'up' });
  if (sound.get() && Date.now() - endsAt < TOO_LATE_MS) ring();
}

// Chromium lets a page that is covered or hidden look at the clock only now and then. This comes in time.
on('classView:timeUp', ({ endsAt }) => {
  const now = timer.get();
  if (now.at === 'running' && now.endsAt === Date.parse(endsAt)) end(now.endsAt);
});

/** One that the main process knows of and this page does not, because the page was loaded since. */
export function takeUp(endsAt: string | null) {
  const end = endsAt === null ? 0 : Date.parse(endsAt);
  if (timer.get().at === 'idle' && end > Date.now()) show({ at: 'running', endsAt: end, left: inSeconds(end - Date.now()) });
}

export async function start(ms: number) {
  const own = ++turn;
  const endsAt = Date.now() + ms;
  // First, so that nothing runs here that the main process has refused.
  await invoke('classView:timer', { endsAt: new Date(endsAt).toISOString() });
  if (own === turn) show({ at: 'running', endsAt, left: inSeconds(ms) });
}

/** A pause or a stop shows once the main process has agreed. If it does not, the timer goes on. */
async function letGo(next: Timer) {
  const own = ++turn;
  const before = timer.get();
  await invoke('classView:timer', { endsAt: null });
  // It may have ended meanwhile.
  if (own === turn && timer.get().at === before.at) show(next);
}

export async function pause() {
  const now = timer.get();
  if (now.at !== 'running') return;
  const leftMs = Math.max(0, now.endsAt - Date.now());
  await letGo({ at: 'paused', leftMs, left: inSeconds(leftMs) });
}

export async function goOn() {
  const now = timer.get();
  if (now.at === 'paused') await start(now.leftMs);
}

export const stop = () => letGo({ at: 'idle' });

/** When class view is left, which stops it in the main process too. */
export function forgetTimer() {
  turn++;
  show({ at: 'idle' });
}

/** Three short notes, made here: there is no sound file. Where a sound is refused there is none. */
function ring() {
  try {
    const audio = new AudioContext();
    for (const n of [0, 1, 2]) {
      const at = audio.currentTime + n * 0.45;
      const note = audio.createOscillator();
      const volume = audio.createGain();
      note.frequency.value = 880;
      volume.gain.setValueAtTime(0.0001, at);
      volume.gain.exponentialRampToValueAtTime(0.5, at + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
      note.connect(volume).connect(audio.destination);
      note.start(at);
      note.stop(at + 0.4);
      if (n === 2) note.onended = () => void audio.close().catch(() => {});
    }
    void audio.resume().catch(() => {});
  } catch {
    // The words on the screen say it too.
  }
}
