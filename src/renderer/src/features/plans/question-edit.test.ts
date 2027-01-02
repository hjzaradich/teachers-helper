import { expect, it } from 'vitest';
import { moved } from './outline-edit';
import { asQuestions, choicesOf, fromRows, isWritten, rightPlace, rowsOf, sameChoices, startOf, withChoices, type CheckInEdit, type Choice } from './question-edit';

const hook = (question: string) => ({ question, howToUse: 'In pairs.', listenFor: 'Water.' });
const checkIn = (change: Partial<CheckInEdit> = {}): CheckInEdit => ({
  question: 'What moves?', choices: ['Salt', 'Water', 'Sugar'], answer: 'Water', explanation: 'It is small.', ...change,
});
const set = { title: 'Osmosis', hooks: ['a', 'b', 'c'].map(hook), checkIns: [checkIn(), checkIn({ choices: [] })] };

it('leaves a set that fits as it is', () => {
  expect(asQuestions(set)).toEqual(set);
});

it('makes something to show of any content, and keeps what can be read of it', () => {
  for (const content of [null, undefined, 7, 'text', [], {}, { title: 3, hooks: 'x', checkIns: { 0: 'x' } }]) {
    expect(asQuestions(content)).toEqual({ title: '', hooks: [], checkIns: [] });
  }
  const broken = { title: 'Osmosis', hooks: [null, { question: 'Why?' }], checkIns: [7, { question: 'What?', choices: ['a', null], answer: 4 }] };
  expect(asQuestions(broken)).toEqual({
    title: 'Osmosis',
    hooks: [{ question: '', howToUse: '', listenFor: '' }, { question: 'Why?', howToUse: '', listenFor: '' }],
    checkIns: [{ question: '', choices: [], answer: '', explanation: '' }, { question: 'What?', choices: ['a', ''], answer: '', explanation: '' }],
  });
});

it('asks before a question goes that has anything in it', () => {
  expect(isWritten({ question: ' ', howToUse: '', listenFor: '' })).toBe(false);
  expect(isWritten({ question: '', howToUse: '', listenFor: 'Water' })).toBe(true);
  expect(isWritten({ question: '', choices: [], answer: '', explanation: '' })).toBe(false);
  expect(isWritten({ question: '', choices: [''], answer: '', explanation: '' })).toBe(true);
});

it('says which questions are left out, and ignores places that name nothing', () => {
  const { hooks, checkIns } = rowsOf(set, ['hooks.2', 'checkIns.0', 'hooks.3', 'checkIns.-1', 'title', 'hooks.x', '']);
  expect(hooks.map(({ kept }) => kept)).toEqual([true, true, false]);
  expect(checkIns.map(({ kept }) => kept)).toEqual([false, true]);
  expect(fromRows('Osmosis', { hooks, checkIns })).toEqual({ content: set, leftOut: ['hooks.2', 'checkIns.0'] });
});

it('takes the places of questions that are left out along when the list changes', () => {
  const rows = rowsOf(set, ['hooks.1', 'checkIns.1']);
  const after = (hooks: typeof rows.hooks) => {
    const { content, leftOut } = fromRows('Osmosis', { ...rows, hooks });
    return [content.hooks.map(({ question }) => question).join(''), leftOut];
  };
  const [a, b, c] = rows.hooks as [typeof rows.hooks[0], typeof rows.hooks[0], typeof rows.hooks[0]];
  const added = { item: hook('new'), kept: true };
  expect(after(moved(rows.hooks, 1, 0))).toEqual(['bac', ['hooks.0', 'checkIns.1']]);
  expect(after(moved(rows.hooks, 0, 2))).toEqual(['bca', ['hooks.0', 'checkIns.1']]);
  expect(after([a, added, b, c])).toEqual(['anewbc', ['hooks.2', 'checkIns.1']]);
  expect(after([a, b, added, c])).toEqual(['abnewc', ['hooks.1', 'checkIns.1']]);
  expect(after([b, c])).toEqual(['bc', ['hooks.0', 'checkIns.1']]);
  expect(after([a, c])).toEqual(['ac', ['checkIns.1']]);
});

/** What her typing and pressing does, one step after the other, as the editor does it. */
function editing(first: CheckInEdit) {
  let now = { checkIn: first, ...startOf(first) };
  const change = (next: (choices: Choice[]) => Choice[]) => {
    now = withChoices(now.checkIn, next(choicesOf(now.checkIn, now.right)), now.written);
    return now;
  };
  return {
    type: (at: number, text: string) => change((choices) => choices.map((choice, i) => (i === at ? { ...choice, text } : choice))),
    pick: (at: number) => change((choices) => choices.map((choice, i) => ({ ...choice, right: i === at }))),
    remove: (at: number) => change((choices) => choices.filter((_, i) => i !== at)),
    add: () => change((choices) => [...choices, { text: '', right: false }]),
    move: (from: number, to: number) => change((choices) => moved(choices, from, to)),
  };
}

it('lets the answer follow the text of the right choice, and no other', () => {
  const { type, pick } = editing(checkIn());
  expect(type(1, 'Only water')).toMatchObject({ checkIn: { choices: ['Salt', 'Only water', 'Sugar'], answer: 'Only water' }, right: 1 });
  expect(type(0, 'Salts')).toMatchObject({ checkIn: { answer: 'Only water' }, right: 1 });
  expect(pick(2)).toMatchObject({ checkIn: { choices: ['Salts', 'Only water', 'Sugar'], answer: 'Sugar' }, right: 2 });
});

it('keeps the mark where it is while two choices have the same text', () => {
  const marked = editing(checkIn({ choices: ['Water', 'Wat'], answer: 'Wat' }));
  expect(marked.type(1, 'Water')).toMatchObject({ checkIn: checkIn({ choices: ['Water', 'Water'], answer: 'Water' }), right: 1 });
  expect(marked.type(1, 'Waters')).toMatchObject({ checkIn: checkIn({ choices: ['Water', 'Waters'], answer: 'Waters' }), right: 1 });

  const other = editing(checkIn({ choices: ['Wat', 'Water'], answer: 'Water' }));
  expect(other.type(0, 'Water')).toMatchObject({ checkIn: { answer: 'Water' }, right: 1 });
  expect(other.type(0, 'Waters')).toMatchObject({ checkIn: checkIn({ choices: ['Waters', 'Water'], answer: 'Water' }), right: 1 });
  // The right one, emptied to be typed again, beside a new one that is empty too.
  other.add();
  other.type(1, '');
  expect(other.type(1, 'Ice')).toMatchObject({ checkIn: checkIn({ choices: ['Waters', 'Ice', ''], answer: 'Ice' }), right: 1 });
});

it('keeps the mark on a choice that moves', () => {
  const { move, type } = editing(checkIn({ choices: ['Water', 'Salt', 'Water'] }));
  expect(move(0, 1)).toMatchObject({ checkIn: checkIn({ choices: ['Salt', 'Water', 'Water'] }), right: 1 });
  expect(move(2, 0)).toMatchObject({ right: 2 });
  expect(type(2, 'Ice')).toMatchObject({ checkIn: { choices: ['Water', 'Salt', 'Ice'], answer: 'Ice' }, right: 2 });
});

it('marks none once the right choice is removed, until she picks one', () => {
  const { remove, type, pick } = editing(checkIn());
  expect(remove(1)).toMatchObject({ checkIn: checkIn({ choices: ['Salt', 'Sugar'] }), right: null });
  // A text that comes to be the same as the old answer on its way to another one is not a pick.
  expect(type(0, 'Water')).toMatchObject({ right: null });
  expect(type(0, 'Waterfall')).toMatchObject({ checkIn: { choices: ['Waterfall', 'Sugar'], answer: 'Water' }, right: null });
  expect(pick(0)).toMatchObject({ checkIn: { answer: 'Waterfall' }, right: 0 });
});

it('does not take the twin of a right choice for it when that is removed', () => {
  expect(editing(checkIn({ choices: ['Water', 'Water'] })).remove(0)).toMatchObject({ checkIn: { choices: ['Water'] }, right: null });
});

it('keeps the text of the answer when an open question gets choices, and when it loses them all', () => {
  const open = editing(checkIn({ choices: [], answer: 'Water, because it is small.' }));
  expect(open.add()).toMatchObject({ checkIn: checkIn({ choices: [''], answer: 'Water, because it is small.' }), right: null });
  expect(open.type(0, 'Salt')).toMatchObject({ checkIn: { answer: 'Water, because it is small.' }, right: null });
  expect(open.remove(0)).toMatchObject({ checkIn: checkIn({ choices: [], answer: 'Water, because it is small.' }), right: null });

  const closed = editing(checkIn());
  closed.remove(1);
  closed.remove(0);
  expect(closed.remove(0)).toMatchObject({ checkIn: checkIn({ choices: [], answer: 'Water' }), right: null });
});

it('puts the written answer back once the last choice goes, and not the text of the choice she picked', () => {
  const answer = 'Water, because it is small.';
  const { add, type, pick, remove } = editing(checkIn({ choices: [], answer }));
  add();
  type(0, 'Water');
  expect(pick(0)).toMatchObject({ checkIn: { answer: 'Water' } });
  expect(remove(0)).toMatchObject({ checkIn: { choices: [], answer } });
  // Also one that had choices already when the page opened, and none of them picked.
  const reopened = editing(checkIn({ choices: ['Salt'], answer }));
  reopened.pick(0);
  expect(reopened.remove(0)).toMatchObject({ checkIn: { answer } });
});

it('says which two choices are the same', () => {
  expect(sameChoices(checkIn())).toBeNull();
  expect(sameChoices(checkIn({ choices: ['', ' ', 'Salt'] }))).toBeNull();
  expect(sameChoices(checkIn({ choices: ['Salt', 'Water', 'Salt '] }))).toBe('Choices A and C are the same. Change one of them.');
});

it('finds the right choice by its text, and none for an answer that is not one of them', () => {
  expect(rightPlace(checkIn())).toBe(1);
  expect(rightPlace(checkIn({ answer: 'B' }))).toBeNull();
  // Nothing is written there yet, so nobody can have meant it.
  expect(rightPlace(checkIn({ choices: ['Salt', ''], answer: '' }))).toBeNull();
});

it('looks for the mark again when the content has changed under it', () => {
  expect(choicesOf(checkIn(), 0).map(({ right }) => right)).toEqual([false, true, false]);
  expect(choicesOf(checkIn(), 7).map(({ right }) => right)).toEqual([false, true, false]);
  expect(choicesOf(checkIn(), null).map(({ right }) => right)).toEqual([false, false, false]);
});
