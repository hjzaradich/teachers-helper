// The roles that the group maker hands out. One list for all classes.
export const FIRST_ROLES = ['Materials', 'Recorder', 'Timekeeper', 'Reporter'];
export const MOST_ROLES = 8;
export const LONGEST_ROLE = 40;

export const TOO_MANY_ROLES = 'There can be up to eight roles. Remove one first.';

/** What to tell her about this list, or null if it can be kept. */
export function rolesProblem(roles: string[]): string | null {
  const names = roles.map((role) => role.trim());
  if (names.length > MOST_ROLES) return TOO_MANY_ROLES;
  if (names.includes('')) return 'Type a name for the role, or remove it.';
  if (names.some((name) => name.length > LONGEST_ROLE)) return `Use up to ${LONGEST_ROLE} letters for a role.`;
  if (new Set(names.map((name) => name.toLowerCase())).size < names.length) {
    return 'You already have a role with that name. Type another name.';
  }
  return null;
}
