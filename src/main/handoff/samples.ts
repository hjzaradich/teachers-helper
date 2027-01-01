import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LessonOutline } from '../../shared/draft-formats';
import { forClaude, type HandoffJob, type HandoffRequest, type HandoffResult } from './formats';
import { lessonOutlineJob } from './lesson-outline';
import { questionSetJob } from './question-set';
import { rubricDraftJob } from './rubric-draft';
import { slideDeckJob } from './slide-deck';

// One made-up request for each job type, and what Claude answered when it was tried. Used by tests only.
// The files are in samples/<name>/. See "The other Claude drafts" in docs/handoff.md.

export const SAMPLES_DIR = join(__dirname, 'samples');

export function sampleAnswer(name: string): HandoffResult | null {
  const file = join(SAMPLES_DIR, name, 'result.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as HandoffResult) : null;
}

function request(name: string, job: HandoffJob): HandoffRequest {
  const batchId = `sample-${name}`;
  return {
    format: 'teachers-helper/request',
    version: 1,
    forClaude: forClaude(batchId),
    batchId,
    createdAt: '2027-01-01T12:00:00Z',
    jobs: [job],
  };
}

const DIRECTIONS = `Cell Membrane Model Project

Build a 3D model of a cell membrane that shows how things get in and out of a cell. You may use any materials from home or the classroom. You have two class periods and may finish at home.

Your model must have:
- a phospholipid bilayer with heads and tails facing the right way
- at least two different membrane proteins, one of them a channel protein
- cholesterol
- something that is crossing the membrane by diffusion and something that is crossing by active transport
- a label or key for every part

With your model, turn in one page of writing:
1. Explain how the structure of the bilayer controls what can cross it.
2. Compare diffusion and active transport. Use the words concentration gradient and energy.
3. Describe one way your model is different from a real membrane.

Your work should be neat enough that someone else can read the labels. Cite any pictures you used. Projects turned in late lose 10% per day.

40 points: model 20, writing 20`;

export function sampleRequests(): Record<string, HandoffRequest> {
  const outline = sampleAnswer('lesson-outline')?.jobs[0];
  return {
    'rubric-draft': request(
      'rubric-draft',
      rubricDraftJob('rubric-1', 'Rubric: cell membrane model', {
        assignment: 'Cell membrane model project',
        directions: DIRECTIONS,
        levelsPerCriterion: 4,
        totalPoints: 40,
        notes: '',
      }),
    ),
    'lesson-outline': request(
      'lesson-outline',
      lessonOutlineJob('outline-1', 'Lesson outline: osmosis', {
        topic: 'Osmosis: why cells gain or lose water',
        unit: 'Cell transport',
        classMinutes: 50,
        days: 2,
        materials: [
          {
            title: 'Osmosis reading.docx',
            text: 'Osmosis is the diffusion of water across a selectively permeable membrane. Water moves from where there is less dissolved solute to where there is more. A cell in a hypotonic solution gains water. A cell in a hypertonic solution loses water. In an isotonic solution water moves both ways at the same rate, so the cell stays the same size. Plant cells have a cell wall, so they become firm and do not burst.\n\nQuestions\n1. What happens to a red blood cell in pure water?\n2. Why does lettuce go limp in salty dressing?',
            complete: true,
          },
          {
            title: 'Unit 3 transport slides.pptx',
            text: 'Passive transport needs no energy from the cell. Diffusion, facilitated diffusion, osmosis. Active transport needs ATP. Concentration gradient: the difference in concentration between two places.',
            complete: false,
          },
        ],
        misconceptions: ['Direction of osmosis', 'Diffusion at equilibrium'],
        notes: 'The egg lab comes the day after this lesson.',
      }),
    ),
    ...(outline?.status === 'done' && {
      'slide-deck': request(
        'slide-deck',
        slideDeckJob('slides-1', 'Slides: osmosis, day 1', {
          outline: outline.output as LessonOutline,
          day: 1,
          maxSlides: 12,
          notes: '',
        }),
      ),
    }),
    'question-set': request(
      'question-set',
      questionSetJob('questions-1', 'Hooks and check-ins: natural selection', {
        unit: 'Natural selection',
        topic: '',
        hooks: 3,
        checkIns: 8,
        notes: '',
      }),
    ),
  };
}
