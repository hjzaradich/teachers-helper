import type { Session } from 'electron';

/** Refuses whatever a page asks for, such as the microphone or the location. No screen needs any of it. */
export function refusePermissions(session: Session): void {
  session.setPermissionRequestHandler((_page, _permission, answer) => answer(false));
  session.setPermissionCheckHandler(() => false);
}
