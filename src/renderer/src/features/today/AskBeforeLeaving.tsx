import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, type BlockerFunction } from 'react-router';
import { Question } from '../../components/Question';

/**
 * Asks before another screen takes the place of one with something typed and not saved. Only one can be
 * on the page at a time, because the router asks only one. A lock takes the whole screen away unasked.
 */
export function AskBeforeLeaving({ unsaved }: { unsaved: boolean }) {
  const blocker = useBlocker(
    useCallback<BlockerFunction>(
      // Going to the same screen, as some commands do on Settings, loses nothing.
      ({ currentLocation, nextLocation }) => unsaved && currentLocation.pathname !== nextLocation.pathname,
      [unsaved],
    ),
  );

  // Where to go on when she stays. Not the link she came by.
  const lastFocused = useRef<HTMLElement>(null);
  useEffect(() => {
    const note = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.closest('main')) return;
      if (!target.closest('a, [role="alertdialog"]')) lastFocused.current = target;
    };
    document.addEventListener('focusin', note);
    return () => document.removeEventListener('focusin', note);
  }, []);

  const stay = useCallback(() => {
    blocker.reset?.();
    const target = lastFocused.current?.isConnected ? lastFocused.current : document.querySelector<HTMLElement>('.content');
    target?.focus();
  }, [blocker]);

  // Saved or cancelled while it asks, there is nothing left to ask about.
  useEffect(() => {
    if (blocker.state === 'blocked' && !unsaved) stay();
  }, [blocker, unsaved, stay]);

  if (blocker.state !== 'blocked') return null;
  return (
    <div className="ask-leaving">
      <Question
        text="You have changes that are not saved."
        yes="Leave without saving"
        no="Keep editing"
        onYes={() => blocker.proceed()}
        onNo={stay}
      />
    </div>
  );
}
