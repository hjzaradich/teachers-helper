export type NoteSource = 'capture' | 'seat' | 'grading' | 'page';
export type ContactMethod = 'phone' | 'email' | 'in-person' | 'message' | 'other';
export type ScoreStatus = 'open' | 'scored' | 'missing' | 'excused';
export type CommentKind = 'praise' | 'next-step' | 'misconception';
export type Tone = 'positive' | 'neutral' | 'corrective';

export interface StudentRef {
  id: string;
  code: string;
  name: string;
  /** '' : none. */
  preferredName: string;
  practice: boolean;
}

export interface Tag {
  id: string;
  name: string;
  tone: Tone;
}
