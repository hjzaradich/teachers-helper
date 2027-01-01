import type { LabContent } from '../../shared/content-formats';
import type { HandoffResult } from './formats';

/** A small lab that meets the schema. Tests break one thing at a time. */
export function sampleLab(): LabContent {
  return {
    title: 'Foam and temperature',
    topic: 'Enzymes',
    drivingQuestion: 'Why can a high fever be dangerous?',
    summary: 'Students compare foam at three temperatures.',
    periods: { min: 1, max: 1 },
    studentsPerGroup: 4,
    costPerGroup: null,
    equipment: [{ name: 'Graduated cylinder, 100 mL', perGroup: 3, note: '' }],
    materials: [{ name: 'Hydrogen peroxide, 3%', amount: 30, unit: 'mL', per: 'group', sds: true, note: '' }],
    procedures: {
      full: { intro: 'Follow the steps.', steps: ['Add 10 mL of peroxide to each cylinder.'] },
      questionOnly: { intro: 'Plan a test of temperature.', steps: [] },
      studentDesigned: { intro: 'Choose what to change.', steps: [] },
    },
    dataTables: [{ title: 'Foam', columns: ['Temperature (°C)', 'Foam (mL)'], rows: [['5', ''], ['22', '']] }],
    analysisQuestions: [{ question: 'Which made the most foam?', answer: 'The one nearest 37 °C.' }],
    teacherNotes: '',
    hazards: [{ hazard: 'Peroxide can irritate eyes.', precaution: 'Wear goggles.' }],
    prepSteps: [{ text: 'Mix the yeast.', daysBefore: 0 }],
  };
}

export function sampleResult(batchId: string, jobId: string, output: LabContent = sampleLab()): HandoffResult {
  return {
    format: 'teachers-helper/result',
    version: 1,
    batchId,
    jobs: [{ id: jobId, status: 'done', note: '', output }],
  };
}
