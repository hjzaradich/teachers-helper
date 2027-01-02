import { NavLink } from 'react-router';
import { ClassViewButton } from '../features/class-view/ClassViewButton';
import { ROUTES } from '../routes';

export function Sidebar() {
  return (
    <nav className="sidebar" aria-label="Main">
      {ROUTES.map(({ path, label }) => (
        <NavLink key={path} to={path} draggable={false}>
          {label}
        </NavLink>
      ))}
      <ClassViewButton />
    </nav>
  );
}
