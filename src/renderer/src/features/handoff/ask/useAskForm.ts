import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Ask, JobTypeName } from '../../../../../shared/contract/handoff';
import { invoke } from '../../../api';
import { useAction } from '../../../hooks/useAction';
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
  /** The unit that she came from. */
  unit: AskUnit | null;
  /** Undefined if they cannot be listed. */
  units: AskUnit[] | undefined;
}

/** Every form is about a unit: where the draft goes, and the name of it that Claude sees. */
export interface UnitTyped {
  unitId: string | null;
  unit: string;
}

/**
 * What she typed and has not added, for each form and each request that she changes. Only here, in the memory of the
 * window: it is there after a lock, and gone once the app has quit.
 */
const kept = new Map<string, { typed: UnitTyped; cameFrom: string | null }>();

interface Options<Typed> {
  type: JobTypeName;
  props: Pick<AskFormProps, 'jobId' | 'unit'>;
  /** What is in the form at first. */
  start(): Typed;
  /** Turns what she typed into the request, or says what is wrong with it. */
  read(typed: Typed): Ask | { problem: FieldProblem };
}

/** Keeps what she types in a form, and adds or changes the request. For `AskForm`. */
export function useAskForm<Typed extends UnitTyped>({ type, props: { jobId, unit }, start, read }: Options<Typed>) {
  const key = jobId === null ? type : `job ${jobId}`;
  const cameFrom = unit?.id ?? null;
  const [typed, setTyped] = useState<Typed>(() => {
    const before = kept.get(key);
    if (!before) return start();
    // From the page of another unit: what she typed stays, and is for that one now.
    if (unit && unit.id !== before.cameFrom) {
      kept.set(key, { typed: { ...before.typed, unitId: unit.id, unit: unit.name }, cameFrom });
    }
    return kept.get(key)!.typed as Typed;
  });
  const latest = useRef(typed);
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const isOpen = useRef(false);
  useEffect(() => {
    isOpen.current = true;
    return () => void (isOpen.current = false);
  }, []);

  const set = (patch: Partial<Typed>) => {
    latest.current = { ...latest.current, ...patch };
    kept.set(key, { typed: latest.current, cameFrom });
    setProblem(null);
    setTyped(latest.current);
  };

  const close = () => {
    kept.delete(key);
    // She may have gone somewhere else in the meantime.
    if (isOpen.current) void navigate('/claude-drafts');
  };

  const submit = () =>
    run(async () => {
      const ask = read(latest.current);
      if ('problem' in ask) return setProblem(ask.problem);
      setProblem(null);
      await invoke('handoff:ask', { jobId, ask });
      close();
    });

  return { typed, set, problem, showProblem: setProblem, error, submit, cancel: close, changing: jobId !== null };
}
