import { describe, expect, it } from 'vitest';
import { EMPTY_ROSTER, readRoster, rosterEntries, type Known, type RosterForm } from './roster';

const ana: Known = { id: 'a', code: 'AAAA', name: 'Ana Ruiz', preferredName: '', practice: false, classNames: ['Period 1'] };
const madeUp: Known = { ...ana, id: 'p', code: 'PPPP', name: 'Bo Lind', practice: true };
const form = (pasted: string, edits: RosterForm['edits'] = {}): RosterForm => ({ pasted, edits });

const entries = (f: RosterForm, known: Known[] = []) => rosterEntries(readRoster(f, known, false).lines);

describe('readRoster', () => {
  it('reads nothing from an empty box', () => {
    expect(readRoster(EMPTY_ROSTER, [ana], false)).toEqual({ lines: [], repeated: [] });
  });

  it('keeps the sort name that was read, and works out a new one for a corrected name', () => {
    expect(entries(form('de la Cruz, Ana\nJorden Kim', { 'Jorden Kim#0': { name: 'Jordan Kim' } }))).toEqual([
      { name: 'Ana de la Cruz', sortName: 'de la Cruz, Ana' },
      { name: 'Jordan Kim', sortName: 'Kim, Jordan' },
    ]);
  });

  it('keeps a correction when more names are typed above it', () => {
    const edited = { 'Jorden Kim#0': { name: 'Jordan Kim' } };
    expect(entries(form('Sam Lee\nJorden Kim', edited))).toMatchObject([{ name: 'Sam Lee' }, { name: 'Jordan Kim' }]);
  });

  it('reads a corrected "Kim, Jordan" as the pasted list does', () => {
    const edits = { 'Jorden Kim#0': { name: 'Kim, Jordan' } };
    expect(entries(form('Jorden Kim', edits))).toEqual([{ name: 'Jordan Kim', sortName: 'Kim, Jordan' }]);
    // The field keeps what she typed.
    expect(readRoster(form('Jorden Kim', edits), [], false).lines[0]!.typed).toBe('Kim, Jordan');
  });

  it('keeps a last name of several words when only the first name is corrected', () => {
    const edits = { 'Ana de la Cruz#0': { name: 'Anna de la Cruz' } };
    expect(entries(form('de la Cruz, Ana', edits))).toEqual([{ name: 'Anna de la Cruz', sortName: 'de la Cruz, Anna' }]);
  });

  it('points out names that are there twice, and keeps both', () => {
    const roster = readRoster(form('Sam Lee\nsam  lee'), [], false);
    expect(roster.repeated).toEqual(['Sam Lee']);
    expect(rosterEntries(roster.lines)).toHaveLength(2);
  });

  it('finds students she already has by their plain name, of the same kind only', () => {
    const [anaLine, boLine] = readRoster(form('ANA RUÍZ\nBo Lind'), [ana, madeUp], false).lines;
    expect(anaLine!.matches).toEqual([ana]);
    expect(boLine!.matches).toEqual([]);
    expect(readRoster(form('Bo Lind'), [ana, madeUp], true).lines[0]!.matches).toEqual([madeUp]);
  });
});

describe('rosterEntries', () => {
  it('will not go on until she says whether it is the same student', () => {
    expect(entries(form('Ana Ruiz'), [ana])).toBe('Say for each student you already have whether it is the same one.');
  });

  it('takes the student she already has, or makes a new one', () => {
    const same = { 'Ana Ruiz#0': { same: { name: 'ana ruiz', id: 'a' } } };
    const other = { 'Ana Ruiz#0': { same: { name: 'ana ruiz', id: null } } };
    expect(entries(form('Ana Ruiz', same), [ana])).toEqual([{ name: 'Ana Ruiz', sortName: 'Ruiz, Ana', studentId: 'a' }]);
    expect(entries(form('Ana Ruiz', other), [ana])).toEqual([{ name: 'Ana Ruiz', sortName: 'Ruiz, Ana' }]);
  });

  it('asks again once the name is changed', () => {
    const edits = { 'Ana Ruis#0': { name: 'Ana Ruiz', same: { name: 'ana ruis', id: null } } };
    expect(entries(form('Ana Ruis', edits), [ana])).toMatch(/Say for each student/);
  });

  it('asks again when the student who was chosen is gone', () => {
    const edits = { 'Ana Ruiz#0': { same: { name: 'ana ruiz', id: 'deleted' } } };
    expect(entries(form('Ana Ruiz', edits), [ana])).toMatch(/Say for each student/);
  });

  it('says that a student is in this class already, rather than adding nobody', () => {
    const { lines } = readRoster(form('Ana Ruiz', { 'Ana Ruiz#0': { same: { name: 'ana ruiz', id: 'a' } } }), [ana], false);
    expect(rosterEntries(lines, new Set(['a']))).toBe(
      'Already in this class: Ana Ruiz. Take that line out of the box, or choose “Someone else”.',
    );
  });

  it('will not make two lines one student', () => {
    const chosen = { same: { name: 'ana ruiz', id: 'a' } };
    expect(entries(form('Ana Ruiz\nAna Ruiz', { 'Ana Ruiz#0': chosen, 'Ana Ruiz#1': chosen }), [ana])).toBe(
      'Two lines are marked as the same student. Choose “Someone else” for one, or take one out of the box.',
    );
  });

  it('will not save an emptied name', () => {
    expect(entries(form('Ana Ruiz', { 'Ana Ruiz#0': { name: ' ' } }))).toBe(
      'A name is empty. Type it, or take its line out of the box.',
    );
  });
});
