import type { Ask } from '../../../shared/contract/handoff';
import type { LessonOutline } from '../../../shared/draft-formats';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

type SlideAsk = Extract<Ask, { type: 'slide-deck' }>;

/**
 * The outline that the slides are made from, as it is saved now: the last whole version, without an unfinished edit.
 * Throws a PlainError if it is gone, or if it has no such day. `again` is for a request without a form.
 */
export function readOutline(db: Db, { outlineId, day }: SlideAsk, again = false): LessonOutline {
  const refuse = (what: string, orElse: string) =>
    new PlainError(again ? `The outline ${what}, so this cannot be asked again as it was. Fill in a new request.` : `That outline ${what}. ${orElse}`);

  const row = db.get<{ content: string }>('SELECT content FROM lesson_outline WHERE id = ?', [outlineId]);
  if (!row) throw refuse('is no longer there', 'Choose another one.');
  // Checked before it was stored.
  const outline = JSON.parse(row.content) as LessonOutline;
  const { length } = outline.days;
  if (day !== null && day > length) {
    throw refuse(`${again ? 'now has' : 'has'} ${length} ${length === 1 ? 'day' : 'days'}`, 'Choose the day again.');
  }
  return outline;
}
