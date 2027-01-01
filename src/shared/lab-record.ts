import type { z } from 'zod';
import { labSchema, type LabContent } from './content-formats';

/** The check for a lab in her data, which she may save half written. */
export const labRecordSchema: z.ZodType<LabContent> = labSchema({ complete: false });

/** A new lab of her own, before she has written anything but its title. */
export function blankLab(title: string): LabContent {
  const procedure = () => ({ intro: '', steps: [] });
  return {
    title,
    topic: '',
    drivingQuestion: '',
    summary: '',
    periods: { min: 1, max: 1 },
    studentsPerGroup: 4,
    costPerGroup: null,
    equipment: [],
    materials: [],
    procedures: { full: procedure(), questionOnly: procedure(), studentDesigned: procedure() },
    dataTables: [],
    analysisQuestions: [],
    teacherNotes: '',
    hazards: [],
    prepSteps: [],
  };
}
