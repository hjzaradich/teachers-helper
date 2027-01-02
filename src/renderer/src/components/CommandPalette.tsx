import { Command } from 'cmdk';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { listedCommands, ROUTES, TEACHING_PLACES, usePaletteCommands, type PaletteCommand } from '../routes';
import { PracticeNote } from './PracticeNote';

const onMac = navigator.platform.startsWith('Mac');

export const PALETTE_SHORTCUT = onMac ? '⌘K' : 'Ctrl K';

/** Not Control-K on a Mac: there it deletes to the end of the line. */
export function isPaletteShortcut(event: KeyboardEvent): boolean {
  const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
  return key.toLowerCase() === 'k' && !altKey && !shiftKey && metaKey === onMac && ctrlKey === !onMac;
}

/** False from the moment it closes, before its `onClose` is called. */
export const paletteIsOpen = (): boolean => document.querySelector('dialog.palette[open]') !== null;

/** The search box. It is open for as long as it is on the page. */
export function CommandPalette({ onLock, onClose }: { onLock(): void; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const added = usePaletteCommands();
  const [typed, setTyped] = useState('');

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    field.current?.focus();
  }, []);

  // Typing selects the best match, which comes first. cmdk scrolls to where it was before the list was put in order.
  const type = (text: string) => {
    setTyped(text);
    requestAnimationFrame(() => list.current?.scrollTo(0, 0));
  };

  const commands: PaletteCommand[] = [
    ...[...ROUTES, ...TEACHING_PLACES].map(({ path, label }) => ({ id: path, label, run: () => void navigate(path) })),
    { id: 'lock', label: 'Lock', run: onLock },
    ...added,
  ];

  const choose = (command: PaletteCommand) => {
    dialog.current?.close(); // first, so that focus is back before the screen changes
    command.run();
  };

  const closeIfOutside = (event: MouseEvent) => {
    if (event.target === dialog.current) dialog.current?.close();
  };

  const items = (practice: boolean) =>
    listedCommands(commands, typed)
      .filter((command) => !!command.practice === practice)
      .map((command) => (
        <Command.Item key={command.id} value={command.label} onSelect={() => choose(command)}>
          {command.label}
        </Command.Item>
      ));
  const madeUp = items(true);

  return (
    <dialog className="palette" aria-label="Search" ref={dialog} onClose={onClose} onClick={closeIfOutside}>
      <Command label="Search" vimBindings={false}>
        <Command.Input ref={field} placeholder="Go to a screen or run a command" value={typed} onValueChange={type} />
        <Command.List label="Results" ref={list}>
          <Command.Empty>Nothing matches that.</Command.Empty>
          {/* Two groups, as cmdk puts the one with the best match first, and hides one without any. */}
          <Command.Group>{items(false)}</Command.Group>
          {madeUp.length > 0 && <Command.Group heading={<PracticeNote />}>{madeUp}</Command.Group>}
        </Command.List>
      </Command>
    </dialog>
  );
}
