// Her answers to the school setup questions.
import type { IpcInvoke } from '../../../shared/ipc-contract';
import { schoolQuestions } from '../../content';
import { PlainError } from '../../plain-error';
import type { Db } from '../../vault/db';

const LONGEST = 5000;

/** Every question in the order it is shown, with an empty answer where there is none. */
export function getSchoolAnswers(db: Db): IpcInvoke['school:get'][1] {
  const rows = db.all<{ key: string; answer: string }>('SELECT key, answer FROM school_answer');
  const answers = new Map(rows.map((row) => [row.key, row.answer]));
  return schoolQuestions.map((question) => ({ ...question, answer: answers.get(question.key) ?? '' }));
}

/** Kept as typed. A blank one is no answer, so it has no row. */
export function setSchoolAnswer(db: Db, key: IpcInvoke['school:setAnswer'][0]['key'], answer: string, now: Date): void {
  if (!schoolQuestions.some((question) => question.key === key)) {
    throw new PlainError('That question is not on the list.');
  }
  // The same words each time, so that they are not read out again while she goes on typing.
  if (answer.length > LONGEST) {
    throw new PlainError('This answer is over 5,000 characters, so it is not saved. Make it shorter to save it.');
  }
  if (answer.trim() === '') {
    db.run('DELETE FROM school_answer WHERE key = ?', [key]);
    return;
  }
  db.run(
    `INSERT INTO school_answer(key, answer, updated_at) VALUES(?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET answer = excluded.answer, updated_at = excluded.updated_at`,
    [key, answer, now.toISOString()],
  );
}
