import type { ComponentProps } from 'react';
import { TextArea, TextField } from '../labs/fields';

// The lab editor's fields. Their `path` is for showing what kept a lab from being saved. A plan is saved as she
// types, and says in one place what it needs.

export const ShortText = (props: Omit<ComponentProps<typeof TextField>, 'path'>) => <TextField {...props} path="" />;

/** Grows with what is in it. */
export const LongText = (props: Omit<ComponentProps<typeof TextArea>, 'path'>) => <TextArea {...props} path="" />;
