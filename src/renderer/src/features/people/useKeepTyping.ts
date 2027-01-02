import { useRef, type FocusEvent, type RefObject } from 'react';

/**
 * For a question that comes up over a form: when she answers that she goes on, puts the focus back in
 * the field she was in, so that what she types next lands there. `onFocus` goes on the form around the
 * fields, and `otherwise` gets the focus if she was in none.
 */
export function useKeepTyping(otherwise: RefObject<HTMLElement | null>) {
  const lastField = useRef<HTMLElement>(null);
  return {
    onFocus: ({ target }: FocusEvent) => {
      if (target.matches('input, textarea, select')) lastField.current = target as HTMLElement;
    },
    /** To be called while the question is still up, or after. */
    back: () => (lastField.current?.isConnected ? lastField.current : otherwise.current)?.focus(),
  };
}
