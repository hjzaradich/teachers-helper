import type { ReactNode } from 'react';

/** Looks like a link, for a quiet way to another form on the same screen. */
export function ActionLink({ onClick, children }: { onClick(): void; children: ReactNode }) {
  return (
    <a
      href="#"
      onClick={(event) => {
        event.preventDefault();
        onClick();
      }}
    >
      {children}
    </a>
  );
}
