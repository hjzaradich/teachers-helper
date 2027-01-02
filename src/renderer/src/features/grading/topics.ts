import type { BankComment } from '../../../../shared/contract/grading';

const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en'));

export const topicsOf = (bank: BankComment[]) => distinct(bank.map(({ topic }) => topic));
export const unitsOf = (bank: BankComment[]) => distinct(bank.map(({ unit }) => unit));
