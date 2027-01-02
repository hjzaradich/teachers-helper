import { expect, it } from 'vitest';
import { listedCommands, type PaletteCommand } from './routes';

const command = (label: string, onlyWhenTyped?: boolean): PaletteCommand => ({ id: label, label, onlyWhenTyped, run() {} });

it('lists a command that is only for the typed after two letters, and not before', () => {
  const commands = [command('Today'), command('Period 1', true)];
  const listed = (typed: string) => listedCommands(commands, typed).map((c) => c.label);
  expect(['', 'p', ' p ', 'pe', 'zz'].map(listed)).toEqual([['Today'], ['Today'], ['Today'], ['Today', 'Period 1'], ['Today', 'Period 1']]);
});
