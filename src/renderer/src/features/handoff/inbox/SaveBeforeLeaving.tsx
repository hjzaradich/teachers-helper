import { useCallback, useEffect, useState } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router';
import { Question } from '../../../components/Question';

interface Props {
  saver: { isSettled(): boolean; settle(): Promise<void> };
  /** Puts the focus back on the page. */
  onStay(): void;
}

/**
 * Lets another screen come only once everything typed is saved, and asks if that does not work. Only one thing on a
 * page can hold her back like this. A lock takes the page away all the same.
 */
export function SaveBeforeLeaving({ saver, onStay }: Props) {
  const [failed, setFailed] = useState(false);
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      ({ currentLocation, nextLocation }) => !saver.isSettled() && currentLocation.pathname !== nextLocation.pathname,
      [saver],
    ),
  );

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    let gone = false;
    saver.settle().then(
      () => !gone && blocker.proceed(),
      () => !gone && setFailed(true),
    );
    return () => {
      gone = true;
      setFailed(false);
    };
  }, [blocker, saver]);

  if (!failed || blocker.state !== 'blocked') return null;
  return (
    <Question
      text="What you typed last could not be saved. If you leave now, you may lose it."
      yes="Leave anyway"
      no="Stay here"
      onYes={() => blocker.proceed()}
      onNo={() => {
        blocker.reset();
        onStay();
      }}
    />
  );
}
