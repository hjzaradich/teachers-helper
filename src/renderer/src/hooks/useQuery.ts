import { useEffect, useState } from 'react';
import type { IpcEvents, IpcInvoke } from '../../../shared/ipc-contract';
import { invoke, messageOf, on } from '../api';

/**
 * Asks the main process for something, and asks again whenever one of `tables` changes, and after
 * every `alsoOn` event, for what is not in a table.
 * If that fails, the last answer stays and `error` says what went wrong.
 */
export function useQuery<K extends keyof IpcInvoke>(
  channel: K,
  req: IpcInvoke[K][0],
  tables: string[],
  alsoOn?: keyof IpcEvents,
): { data: IpcInvoke[K][1] | undefined; error: string | null } {
  // Compared by content, so that a request or list written inline is not a new one at every render.
  const question = JSON.stringify([channel, req]);
  const tableList = JSON.stringify(tables);
  const [answer, setAnswer] = useState<{ question: string; data: IpcInvoke[K][1] }>();
  const [failure, setFailure] = useState<{ question: string; message: string } | null>(null);

  useEffect(() => {
    let asked = 0;
    let newestAnswered = 0;
    let stopped = false;

    const ask = () => {
      const turn = ++asked;
      const isNews = () => {
        if (stopped || turn < newestAnswered) return false;
        newestAnswered = turn;
        return true;
      };
      invoke(channel, req).then(
        (data) => {
          if (!isNews()) return;
          setAnswer({ question, data });
          setFailure(null);
        },
        (thrown) => {
          if (isNews()) setFailure({ question, message: messageOf(thrown) });
        },
      );
    };

    const stopListening = on('data:changed', (change) => {
      if (change.tables.some((table) => tables.includes(table))) ask();
    });
    const stopListeningToo = alsoOn && on(alsoOn, ask);
    ask();
    return () => {
      stopped = true;
      stopListening();
      stopListeningToo?.();
    };
  }, [question, tableList, alsoOn]);

  // The answer to another question, such as about another student, must not pass for this one's.
  return {
    data: answer?.question === question ? answer.data : undefined,
    error: failure?.question === question ? failure.message : null,
  };
}
