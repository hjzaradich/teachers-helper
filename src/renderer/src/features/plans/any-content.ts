// Reads content that can be anything. What is not of the kind that is asked for is empty.

export const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
export const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** One for each line that has something on it. */
export const linesOf = (text: string): string[] => text.split('\n').filter((line) => line.trim() !== '');
