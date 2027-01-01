import type { NoteSource } from '../../../../shared/people/types';

export interface NoteFormProps {
  studentId: string;
  source: NoteSource;
  onDone(): void;
}

/** Where a note is written, wherever that is. Not built yet: it draws nothing. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function NoteForm(_props: NoteFormProps) {
  return null;
}
