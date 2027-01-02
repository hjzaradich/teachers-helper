import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import type { Ask, HandoffInvoke, JobTypeName } from '../../../../../shared/contract/handoff';
import { invoke, messageOf } from '../../../api';
import type { FieldProblem } from './limits';

export interface AskUnit {
  id: string;
  name: string;
  /** With its course, for a menu. */
  label: string;
}

/** What each form gets. */
export interface AskFormProps<T extends JobTypeName = JobTypeName> {
  /** The request in the outbox that she changes, or null for a new one. */
  jobId: string | null;
  /** What she asked for in it. */
  ask: Extract<Ask, { type: T }> | null;
  /** The files whose text went into it, as they were then. */
  files: HandoffInvoke['handoff:getAsk'][1]['files'];
  /** The unit that she came from. */
  unit: AskUnit | null;
  /** The id of the outline that she came from. */
  outlineId: string | null;
  /** Undefined if they cannot be listed. */
  units: AskUnit[] | undefined;
}

/** What every form has: the unit that the draft goes into. */
export interface UnitTyped {
  unitId: string | null;
  /** The name of it that Claude sees, in a form that has one. */
  unit?: string;
}

/**
 * What she typed and has not added, for each form and each request that she changes. Only here, in the memory of the
 * window: it is there after a lock, and gone once the app has quit.
 */
const kept = new Map<string, Kept>();

interface Kept {
  typed: UnitTyped;
  cameFrom: string | null;
  /** What she typed last, if only the unit that she came from has changed it since. */
  before?: UnitTyped;
}

/** True if she has typed nothing since she submitted this. */
const isStill = (now: Kept | undefined, submitted: UnitTyped): boolean => !now || now.typed === submitted || now.before === submitted;

/** What ends with an add: null if it went well, or what went wrong. */
type Ended = (submitted: UnitTyped, error: string | null) => void;

// Adding can take a while, and she can leave the form and come back to it meanwhile. So this is not kept in the form.
const adding = new Set<string>();
/** The form that is open now, by its key. */
const open = new Map<string, Ended>();

/** A request that could not be added, or a change that could not be saved. */
export interface Refusal {
  type: JobTypeName;
  jobId: string | null;
  message: string;
}

/** Those she has done nothing about yet, by the key of the form. Most likely she was elsewhere when it came. */
const refused = new Map<string, Refusal>();
let refusals: Refusal[] = [];
const listeners = new Set<() => void>();

function setRefused(key: string, refusal: Refusal | null): void {
  if (refusal) refused.set(key, refusal);
  else if (!refused.delete(key)) return;
  tellRefusals();
}

function tellRefusals(): void {
  refusals = [...refused.values()];
  for (const listener of listeners) listener();
}

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** For the outbox, which is where she looks for what she has asked for. */
export const useRefusals = (): Refusal[] => useSyncExternalStore(listen, () => refusals);

/** Adds or changes one request. What she typed since she submitted it stays. */
async function add(key: string, submitted: UnitTyped, jobId: string | null, ask: Ask): Promise<void> {
  adding.add(key);
  let error: string | null = null;
  try {
    await invoke('handoff:ask', { jobId, ask });
    if (isStill(kept.get(key), submitted)) kept.delete(key);
  } catch (thrown) {
    error = messageOf(thrown);
    setRefused(key, { type: ask.type, jobId, message: error });
  } finally {
    adding.delete(key);
  }
  open.get(key)?.(submitted, error);
}

interface Options<Typed> {
  type: JobTypeName;
  props: Pick<AskFormProps, 'jobId' | 'unit' | 'outlineId'>;
  /** What is in the form at first. */
  start(): Typed;
  /**
   * What becomes of what she typed when she comes to the form from another unit or outline. If this is left out, all of
   * it stays and only the unit, with its name, is the new one. A form with things that belong to a unit needs its own.
   */
  arrive?(typed: Typed): Typed;
  /** Turns what she typed into the request, or says what is wrong with it. */
  read(typed: Typed): Ask | { problem: FieldProblem };
}

/** Keeps what she types in a form, and adds or changes the request. For `AskForm`. */
export function useAskForm<Typed extends UnitTyped>({ type, props: { jobId, unit, outlineId }, start, arrive, read }: Options<Typed>) {
  const key = jobId === null ? type : `job ${jobId}`;
  const cameFrom = outlineId ?? unit?.id ?? null;
  const [typed, setTyped] = useState<Typed>(() => {
    const before = kept.get(key);
    if (!before) return start();
    const typedBefore = before.typed as Typed;
    if (cameFrom === null || cameFrom === before.cameFrom) return typedBefore;
    const now = arrive ? arrive(typedBefore) : unit ? movedTo(typedBefore, unit) : typedBefore;
    kept.set(key, { typed: now, cameFrom, before: before.before ?? typedBefore });
    // It was about the form as it was. The outbox hears of it below, not while this renders.
    if (now !== typedBefore) refused.delete(key);
    return now;
  });
  const latest = useRef(typed);
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [error, setError] = useState(() => refused.get(key)?.message ?? null);
  const [busy, setBusy] = useState(() => adding.has(key));
  /** True once a request was added that lacks what she typed since. */
  const [addedWithout, setAddedWithout] = useState(false);
  const navigate = useNavigate();

  useLayoutEffect(tellRefusals, []);

  // Before anything else can happen, so that the end of an add is never missed.
  useLayoutEffect(() => {
    const ended: Ended = (submitted, failed) => {
      setBusy(false);
      setError(failed);
      if (failed !== null) return;
      if (isStill(kept.get(key), submitted)) void navigate('/claude-drafts');
      else setAddedWithout(true);
    };
    open.set(key, ended);
    return () => void (open.get(key) === ended && open.delete(key));
  }, [key, navigate]);

  const clearError = () => {
    setError(null);
    setRefused(key, null);
  };

  const set = (patch: Partial<Typed>) => {
    latest.current = { ...latest.current, ...patch };
    kept.set(key, { typed: latest.current, cameFrom });
    setProblem(null);
    clearError();
    setTyped(latest.current);
  };

  const submit = () => {
    if (adding.has(key)) return;
    clearError(); // so that the same error is announced again
    setAddedWithout(false);
    let ask: Ask | { problem: FieldProblem };
    try {
      ask = read(latest.current);
    } catch (thrown) {
      return setError(messageOf(thrown));
    }
    if ('problem' in ask) return setProblem(ask.problem);
    setProblem(null);
    setBusy(true);
    // Also if she has typed nothing, for when she comes back to it. What was there before this no longer counts.
    kept.set(key, { typed: latest.current, cameFrom });
    void add(key, latest.current, jobId, ask);
  };

  const cancel = () => {
    if (adding.has(key)) return;
    kept.delete(key);
    setRefused(key, null);
    void navigate('/claude-drafts');
  };

  return { typed, set, problem, showProblem: setProblem, error, busy, addedWithout, submit, cancel, changing: jobId !== null };
}

/** The same for another unit. For the one it is for already, a name that she wrote stays. */
export const movedTo = <Typed extends UnitTyped>(typed: Typed, { id, name }: AskUnit): Typed =>
  id === typed.unitId ? typed : { ...typed, unitId: id, ...(typed.unit !== undefined && { unit: name }) };
