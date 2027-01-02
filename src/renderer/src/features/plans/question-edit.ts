// What the questions' editor does to a set. No React here, so that it can be tested by itself.
import type { QuestionSet } from '../../../../shared/draft-formats';
import { fieldsOf, listOf, textOf } from './any-content';

/** A set while she edits it. Anything can be empty. */
export type QuestionsEdit = QuestionSet;
export type HookEdit = QuestionSet['hooks'][number];
export type CheckInEdit = QuestionSet['checkIns'][number];

export const BLANK_HOOK: HookEdit = { question: '', howToUse: '', listenFor: '' };
export const BLANK_CHECK_IN: CheckInEdit = { question: '', choices: [], answer: '', explanation: '' };

/** Content can be anything. What is not where a set has it is left empty, and she can fill it in. */
export function asQuestions(content: unknown): QuestionsEdit {
  const { title, hooks, checkIns } = fieldsOf(content);
  return {
    title: textOf(title),
    hooks: listOf(hooks).map(fieldsOf).map(({ question, howToUse, listenFor }) => ({
      question: textOf(question),
      howToUse: textOf(howToUse),
      listenFor: textOf(listenFor),
    })),
    checkIns: listOf(checkIns).map(fieldsOf).map(({ question, choices, answer, explanation }) => ({
      question: textOf(question),
      choices: listOf(choices).map(textOf),
      answer: textOf(answer),
      explanation: textOf(explanation),
    })),
  };
}

export const isWritten = (question: HookEdit | CheckInEdit): boolean =>
  Object.values(question).some((value: string | string[]) => (typeof value === 'string' ? value.trim() !== '' : value.length > 0));

// Which questions are left out is kept beside the set, by their places, such as "hooks.2". While the lists change, each
// question carries it with it.

export interface Row<T> {
  item: T;
  kept: boolean;
}
export interface QuestionRows {
  hooks: Row<HookEdit>[];
  checkIns: Row<CheckInEdit>[];
}

export function rowsOf({ hooks, checkIns }: QuestionsEdit, leftOut: string[]): QuestionRows {
  const rows = <T>(list: keyof QuestionRows, items: T[]): Row<T>[] =>
    items.map((item, i) => ({ item, kept: !leftOut.includes(`${list}.${i}`) }));
  return { hooks: rows('hooks', hooks), checkIns: rows('checkIns', checkIns) };
}

export function fromRows(title: string, { hooks, checkIns }: QuestionRows): { content: QuestionsEdit; leftOut: string[] } {
  const places = (list: keyof QuestionRows, rows: Row<unknown>[]) =>
    rows.flatMap(({ kept }, i) => (kept ? [] : [`${list}.${i}`]));
  return {
    content: { title, hooks: hooks.map(({ item }) => item), checkIns: checkIns.map(({ item }) => item) },
    leftOut: [...places('hooks', hooks), ...places('checkIns', checkIns)],
  };
}

export const letterOf = (place: number): string => String.fromCharCode(65 + place);

// A check-in says which choice is right by repeating its text. While she types, two choices can have the same text for
// a moment, so the editor remembers the place of the right one as well.

export interface Choice {
  text: string;
  right: boolean;
}

/** The place of the right choice, going by the text alone. Null if the answer is none of them. */
export function rightPlace({ choices, answer }: CheckInEdit): number | null {
  const at = answer === '' ? -1 : choices.indexOf(answer);
  return at < 0 ? null : at;
}

/** `right` is the place that was remembered. It no longer counts if the content has changed under it. */
export function choicesOf(checkIn: CheckInEdit, right: number | null): Choice[] {
  const place = right === null || checkIn.choices[right] === checkIn.answer ? right : rightPlace(checkIn);
  return checkIn.choices.map((text, i) => ({ text, right: i === place }));
}

/** What the editor of a check-in remembers beside its content. */
export interface Remembered {
  /** The place of the right choice. Null until she picks one. */
  right: number | null;
  /** The answer that somebody wrote, which is not the text of a choice. Null if there is none. */
  written: string | null;
}

export function startOf(checkIn: CheckInEdit): Remembered {
  const right = rightPlace(checkIn);
  return { right, written: right === null ? checkIn.answer : null };
}

/**
 * The answer follows the right choice. While none is right it stays as it was, and once the last choice goes the
 * written one comes back.
 */
export function withChoices(
  checkIn: CheckInEdit,
  choices: Choice[],
  before: string | null,
): Remembered & { checkIn: CheckInEdit } {
  const right = choices.findIndex((choice) => choice.right);
  const written = checkIn.choices.length === 0 ? checkIn.answer : before;
  const answer = (choices.length === 0 ? written : choices[right]?.text) ?? checkIn.answer;
  return {
    checkIn: { ...checkIn, choices: choices.map(({ text }) => text), answer },
    right: right < 0 ? null : right,
    written,
  };
}

/** Names the first two choices that have the same text, in a sentence. Null if there are none. */
export function sameChoices({ choices }: CheckInEdit): string | null {
  const texts = choices.map((text) => text.trim());
  const second = texts.findIndex((text, i) => text !== '' && texts.indexOf(text) < i);
  if (second < 0) return null;
  return `Choices ${letterOf(texts.indexOf(texts[second]!))} and ${letterOf(second)} are the same. Change one of them.`;
}
