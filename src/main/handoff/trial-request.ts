import { forClaude, type HandoffRequest } from './formats';
import { labDraftJob } from './lab-draft';

const batchId = 'trial-enzyme-lab';

/** The sample in the trial kit, made the way the app will make its requests. */
export const trialRequest: HandoffRequest = {
  format: 'teachers-helper/request',
  version: 1,
  forClaude: forClaude(batchId),
  batchId,
  createdAt: '2027-01-01T12:00:00Z',
  jobs: [
    labDraftJob('lab-1', 'Lab draft: enzymes and temperature', {
      unit: 'Enzymes',
      idea: 'Why can a high fever be dangerous? Students measure the foam that yeast makes from dilute hydrogen peroxide at different temperatures.',
      classMinutes: 50,
      periods: 1,
      groupsPerSection: 8,
      studentsPerGroup: 4,
      equipment: [
        'Graduated cylinders, 10 mL and 100 mL',
        'Beakers, 250 mL',
        'Thermometers',
        'Hot plate (one, for the teacher)',
        'Stopwatches or phones',
        'Safety goggles and gloves',
      ],
      budgetPerGroup: 2,
      notes: '',
    }),
  ],
};
