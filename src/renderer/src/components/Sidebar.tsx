import { useId } from 'react';
import { NavLink } from 'react-router';
import { ClassViewButton } from '../features/class-view/ClassViewButton';
import { useQuery } from '../hooks/useQuery';
import { ROUTES } from '../routes';

export function Sidebar() {
  const waiting = useWaitingDrafts();
  const waitingId = useId();
  return (
    <nav className="sidebar" aria-label="Main">
      {ROUTES.map(({ path, label }) => {
        const count = path === '/claude-drafts' ? waiting : 0;
        return (
          // The number is the link's description, so that its name stays the same.
          <NavLink key={path} to={path} draggable={false} aria-describedby={count > 0 ? waitingId : undefined}>
            {label}
            {count > 0 && (
              <>
                {' '}
                <span className="count" aria-hidden="true">
                  {count}
                </span>
                <span id={waitingId} hidden>
                  {count} waiting
                </span>
              </>
            )}
          </NavLink>
        );
      })}
      <ClassViewButton />
    </nav>
  );
}

/** How many drafts from Claude wait for her. None are shown if that cannot be read. */
function useWaitingDrafts(): number {
  const { data: drafts } = useQuery('drafts:list', undefined, ['claude_draft']);
  return drafts?.filter(({ state }) => state === 'waiting').length ?? 0;
}
