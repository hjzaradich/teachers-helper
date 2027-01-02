import { describe, expect, it } from 'vitest';
import { namesWithCodes, paletteLabels } from './labels';

const student = (id: string, code: string, classNames: string[], name = 'Jordan Kim') => ({ id, code, name, classNames });

describe('paletteLabels', () => {
  it('names each student with their classes', () => {
    const labels = paletteLabels([], [], [student('a', 'AAAA', ['Period 3', 'Period 5']), student('b', 'BBBB', [])]);
    expect(labels.students).toEqual(['Jordan Kim, Period 3, Period 5', 'Jordan Kim']);
  });

  it('adds the code where two are still alike', () => {
    const labels = paletteLabels([], [], [
      student('a', 'AAAA', ['Period 3']),
      student('b', 'BBBB', ['Period 3']),
      student('c', 'CCCC', ['Period 3'], 'Sam Lee'),
    ]);
    expect(labels.students).toEqual(['Jordan Kim, Period 3 (AAAA)', 'Jordan Kim, Period 3 (BBBB)', 'Sam Lee, Period 3']);
  });

  it('tells classes apart from each other and from what is there already', () => {
    expect(paletteLabels(['Today'], ['Today', 'P1', 'p1'], []).classes).toEqual(['Today (2)', 'P1', 'p1 (2)']);
  });
});

describe('namesWithCodes', () => {
  it('adds the code only to names that more than one student has', () => {
    const names = namesWithCodes([
      { id: 'a', code: 'AAAA', name: 'Jordan Kim' },
      { id: 'b', code: 'BBBB', name: 'jordan  kim' },
      { id: 'c', code: 'CCCC', name: 'Sam Lee' },
    ]);
    expect([...names]).toEqual([['a', 'Jordan Kim (AAAA)'], ['b', 'jordan  kim (BBBB)'], ['c', 'Sam Lee']]);
  });
});
