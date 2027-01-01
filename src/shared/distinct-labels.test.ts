import { expect, it } from 'vitest';
import { distinctLabels } from './distinct-labels';

it('numbers equal labels, and never makes one that is there already', () => {
  expect(distinctLabels(['Cells', 'Genes', 'Cells', 'cells'])).toEqual(['Cells', 'Genes', 'Cells (2)', 'cells (3)']);
  expect(distinctLabels(['Cells', 'Cells (2)', 'Cells'])).toEqual(['Cells', 'Cells (2)', 'Cells (3)']);
});
