import { expect, it } from 'vitest';
import { prepDay } from './prep';

it('counts back from the lab, and puts what is late on today', () => {
  expect(prepDay('2027-03-02', 2, '2027-02-20')).toEqual({ date: '2027-02-28', late: false });
  expect(prepDay('2027-03-02', 2, '2027-02-28')).toEqual({ date: '2027-02-28', late: false });
  expect(prepDay('2027-03-02', 2, '2027-03-01')).toEqual({ date: '2027-03-01', late: true });
});
