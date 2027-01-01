import { Component, type ReactNode, type RefObject } from 'react';

interface Held {
  task: string;
  control: string | undefined;
  /** Where the cursor was, in a field that has one. */
  cursor: [number, number] | null;
}

interface KeepFocusProps {
  /** The tasks that are in Done, which can be closed. */
  done: string[];
  /** Where focus goes when the task is gone. */
  otherwise: RefObject<HTMLElement | null>;
  children: ReactNode;
}

const isTextField = (element: Element | null): element is HTMLInputElement | HTMLTextAreaElement =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;

/**
 * A row that moves to another list is made anew, and focus would be lost with the old one.
 * This puts it back on the same control of the same task. A class, because only a class can look at
 * the page just before it changes.
 */
export class KeepFocus extends Component<KeepFocusProps> {
  override getSnapshotBeforeUpdate(): Held | null {
    const element = document.activeElement;
    const task = element?.closest<HTMLElement>('[data-task]')?.dataset.task;
    if (!task) return null;
    const { control } = (element as HTMLElement).dataset;
    const start = isTextField(element) ? element.selectionStart : null; // null for a checkbox or a date
    const cursor: Held['cursor'] = start === null ? null : [start, (element as HTMLInputElement).selectionEnd!];
    return { task, control, cursor };
  }

  override componentDidUpdate(_props: KeepFocusProps, _state: unknown, held: Held | null) {
    if (!held || document.activeElement !== document.body) return;
    const row = document.querySelector(`[data-task="${CSS.escape(held.task)}"]`);
    // The control can be gone, as Save is once the editor closes. The title is always there.
    const target = row
      ? (row.querySelector<HTMLElement>(`[data-control="${held.control}"]`) ??
        row.querySelector<HTMLElement>('[data-control="title"]'))
      : this.props.done.includes(held.task)
        ? document.querySelector<HTMLElement>('[data-control="done-toggle"]')
        : this.props.otherwise.current;
    target?.focus();
    if (held.cursor && isTextField(target)) target.setSelectionRange(...held.cursor);
  }

  override render() {
    return this.props.children;
  }
}
