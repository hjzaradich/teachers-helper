// A made-up lab as long as the one that Claude sent in the trial, and the note that comes with it.
import type { LabContent } from '../src/shared/content-formats';

const BATHS = ['Ice water', 'Room temperature', 'Body temperature', 'Hot tap water'];

export const BIG_LAB: LabContent = {
  title: 'Catalase at four temperatures',
  topic: 'Catalase and temperature',
  drivingQuestion: 'How does temperature change how fast an enzyme from yeast breaks down hydrogen peroxide?',
  summary:
    'Students bring yeast and hydrogen peroxide to four temperatures, mix them, and measure how high the foam rises in one minute. They compare three trials for each temperature and a control without yeast, and explain the pattern with the shape of the enzyme.',
  periods: { min: 1, max: 2 },
  studentsPerGroup: 4,
  costPerGroup: 1.85,
  equipment: [
    { name: 'Test tubes, 18 × 150 mm', perGroup: 13, note: '12 for the trials and 1 for the control.' },
    { name: 'Small test tubes, 13 × 100 mm', perGroup: 4, note: 'They hold the yeast while it comes to temperature.' },
    { name: 'Test tube rack', perGroup: 1, note: 'It needs room for 17 tubes. Two small racks also work.' },
    { name: 'Beakers, 400 mL', perGroup: 4, note: 'Water baths.' },
    { name: 'Thermometers, alcohol or digital', perGroup: 4, note: 'One stays in each bath. No mercury.' },
    { name: 'Graduated cylinder, 10 mL', perGroup: 1, note: '' },
    { name: 'Ruler with millimeters', perGroup: 1, note: '' },
    { name: 'Timer', perGroup: 1, note: 'A phone in a clear bag works too.' },
    { name: 'Permanent marker', perGroup: 1, note: '' },
    { name: 'Splash goggles', perGroup: 4, note: 'One pair for each student.' },
    { name: 'Aprons', perGroup: 4, note: 'One for each student.' },
    { name: 'Digital balance', perGroup: 0.125, note: 'For the teacher. One for the whole class.' },
  ],
  materials: [
    { name: 'Hydrogen peroxide, 3%', amount: 45, unit: 'mL', per: 'group', sds: true, note: '3 mL for each of 13 tubes, and a little spare. Keep it in its brown bottle until the class starts.' },
    { name: 'Active dry yeast', amount: 7, unit: 'g', per: 'section', sds: false, note: 'For the teacher. One packet makes the suspension for 8 groups. Each group gets 15 mL of it.' },
    { name: 'Distilled water', amount: 300, unit: 'mL', per: 'section', sds: false, note: '250 mL for the yeast suspension, and the rest for the controls.' },
    { name: 'Dish soap, clear', amount: 13, unit: 'drop', per: 'group', sds: true, note: 'One drop in each tube holds the bubbles together.' },
    { name: 'Ice', amount: 1, unit: 'cup', per: 'group', sds: false, note: '' },
    { name: 'Plastic transfer pipettes, 3 mL', amount: 3, unit: 'each', per: 'group', sds: false, note: 'One for peroxide, one for yeast and one for water. Do not mix them up.' },
    { name: 'Paper cups, 90 mL', amount: 2, unit: 'each', per: 'group', sds: false, note: 'One for peroxide and one for the yeast suspension.' },
    { name: 'Masking tape', amount: 40, unit: 'cm', per: 'group', sds: false, note: 'For labels.' },
    { name: 'Graph paper', amount: 4, unit: 'each', per: 'group', sds: false, note: 'One sheet for each student.' },
    { name: 'Paper towels', amount: 8, unit: 'each', per: 'group', sds: false, note: '' },
    { name: 'Nitrile gloves, pairs', amount: 4, unit: 'each', per: 'group', sds: false, note: 'One pair for each student. No latex.' },
    { name: 'Wooden stir sticks', amount: 2, unit: 'each', per: 'section', sds: false, note: 'For the teacher, to mix the yeast.' },
  ],
  procedures: {
    full: {
      intro:
        'Yeast cells make catalase, an enzyme that breaks hydrogen peroxide down into water and oxygen. With a drop of soap, the oxygen makes foam. The higher the foam after one minute, the faster the enzyme worked.',
      steps: [
        'Put on splash goggles, an apron and gloves. Keep them on until everything is cleaned up.',
        'Label 12 large test tubes with the bath and the trial: I1 to I3 for ice water, R1 to R3 for room temperature, B1 to B3 for body temperature and H1 to H3 for hot tap water.',
        'Label the last large test tube C, for the control.',
        'Label the 4 small test tubes I, R, B and H.',
        'Make the ice water bath: half fill a beaker with water and add ice until it is three quarters full.',
        'Make the room temperature bath: fill a second beaker three quarters full with water that has stood in the room.',
        'Make the body temperature bath: mix warm and cold tap water in a third beaker until the thermometer shows 37 °C.',
        'Make the hot bath: fill a fourth beaker with hot tap water. If it is above 50 °C, add cold water until it is not.',
        'Put a thermometer in each bath. Write down the four temperatures in Table 1.',
        'Measure 3 mL of hydrogen peroxide into each of the 13 large test tubes.',
        'Add 1 drop of dish soap to each large test tube. Swirl gently so that it does not foam.',
        'Swirl the cup of yeast suspension. Put 3.5 mL of it in each of the 4 small test tubes.',
        'Stand the large and the small tubes in the bath that is on their label. Put tube C in the room temperature bath.',
        'Wait 5 minutes, so that the liquids reach the temperature of their bath.',
        'Take tube I1 and hold the ruler beside it. Mark the top of the liquid with the marker.',
        'Draw up 1 mL of cold yeast from small tube I. Get the timer ready.',
        'Add the yeast to tube I1 all at once, and start the timer. Do not cover the tube.',
        'After 60 seconds, measure from your mark to the top of the foam in millimeters. Write it in Table 1.',
        'Repeat steps 15 to 18 for tubes I2 and I3.',
        'Repeat steps 15 to 18 for the three R tubes, the three B tubes and the three H tubes, each with the yeast from its own bath.',
        'Add 1 mL of distilled water instead of yeast to tube C. Measure after 60 seconds and write down what you see.',
        'Read the four thermometers again, and write the temperatures in Table 1.',
        'Work out the average of the three trials for each bath. Put your averages in Table 2 on the board.',
        'Pour all liquids down the sink with plenty of water. Rinse the tubes, the pipettes and the cylinder.',
        'Wipe the table with a wet paper towel. Put gloves and towels in the trash, and wash your hands with soap.',
      ],
    },
    questionOnly: {
      intro:
        'How does temperature change how fast catalase from yeast breaks down hydrogen peroxide? Plan an experiment that answers this. You can use up to 45 mL of 3% hydrogen peroxide, 15 mL of yeast suspension, dish soap, ice, and tap water no hotter than 50 °C. Say what you will change, what you will measure, what you will keep the same and what your control is.',
      steps: [
        'Show your plan to your teacher, and wait for a yes before you start.',
        'Put on splash goggles, an apron and gloves.',
        'Never close or cover a tube that has peroxide and yeast in it.',
      ],
    },
    studentDesigned: {
      intro:
        'Choose your own question about what changes how fast catalase works. You could vary the temperature, the amount of yeast, or the amount of 3% peroxide. Your plan must name one thing you change, at least four values of it, three trials for each, and a control.',
      steps: [
        'Write your question and your plan, with every amount, and get them approved by your teacher.',
        'Put on splash goggles, an apron and gloves before you touch any material.',
      ],
    },
  },
  dataTables: [
    {
      title: 'Table 1. Foam height after 60 seconds',
      columns: [
        'Water bath', 'Temperature at the start (°C)', 'Temperature at the end (°C)', 'Trial 1 (mm)', 'Trial 2 (mm)', 'Trial 3 (mm)',
        'Average (mm)', 'Lowest (mm)', 'Highest (mm)', 'Observations',
      ],
      rows: [...BATHS, 'Control, no yeast'].map((bath) => [bath, ...Array<string>(9).fill('')]),
    },
    {
      title: 'Table 2. Averages of the whole class, in millimeters',
      columns: ['Water bath', ...Array.from({ length: 8 }, (_, i) => `Group ${i + 1}`), 'Class average'],
      rows: BATHS.map((bath) => [bath, ...Array<string>(9).fill('')]),
    },
  ],
  analysisQuestions: [
    { question: 'At which temperature did the foam rise highest?', answer: 'For most groups in the bath at body temperature. Hot tap water can come close to it.' },
    { question: 'Draw a graph of average foam height against temperature. What shape does it have?', answer: 'It rises from ice water to about 37 °C, and levels off or falls after that.' },
    { question: 'Why was there less foam in ice water?', answer: 'Molecules move more slowly in the cold, so enzyme and substrate meet less often.' },
    { question: 'What would you expect if the yeast had been boiled first? Explain with the shape of the enzyme.', answer: 'Little or no foam. Boiling changes the shape of the active site, so that peroxide no longer fits.' },
    { question: 'What does the control without yeast show?', answer: 'That the foam comes from something in the yeast, and not from peroxide and soap alone.' },
    { question: 'Name two sources of error, and say how each could change your results.', answer: 'The baths drift toward room temperature, which makes them more alike. Yeast settles, so a tube can get fewer cells and make less foam.' },
  ],
  teacherNotes: [
    'The biology: catalase breaks hydrogen peroxide down into water and oxygen. Nearly all cells that live in air have it, because peroxide is a harmful by-product of their own metabolism. Warmth speeds the reaction up until the protein starts to lose its shape.',
    'What to expect: a few millimeters of foam in ice water, and several centimeters near 37 °C. Yeast catalase still works at 50 °C for a few minutes, so do not promise a sharp drop.',
    'Timing: 10 minutes to set up, 5 minutes to wait, 20 minutes for the trials and 10 minutes to clean up. With short periods, leave the graph for the second day.',
    'What goes wrong: yeast that was not stirred, peroxide that is too old, and a shared pipette that brings yeast into the peroxide cup. If peroxide foams before yeast is added, replace it.',
    'Disposal: everything goes down the sink with plenty of water.',
  ].join('\n\n'),
  hazards: [
    { hazard: 'Hydrogen peroxide at 3% can irritate eyes and skin.', precaution: 'Wear splash goggles and gloves the whole time. If some gets in your eyes, rinse them at the eyewash for 15 minutes and call your teacher.' },
    { hazard: 'The reaction makes oxygen gas.', precaution: 'Never close a tube with a stopper, a thumb or tape. Keep the tubes away from flames.' },
    { hazard: 'Glass tubes and thermometers can break.', precaution: 'Do not pick up broken glass. Tell your teacher.' },
    { hazard: 'Foam and water on the floor are slippery.', precaution: 'Wipe up spills at once.' },
    { hazard: 'Hot tap water can be uncomfortably hot.', precaution: 'Check the temperature before you put your hand in. Use nothing above 50 °C.' },
    { hazard: 'Some people are allergic to yeast.', precaution: 'Tell your teacher before the lab if you are. Do not taste anything.' },
  ],
  prepSteps: [
    { text: 'Buy fresh 3% hydrogen peroxide, yeast and clear dish soap. Opened peroxide weakens within weeks.', daysBefore: 7 },
    { text: 'Do a trial run of all four temperatures with the yeast you bought.', daysBefore: 3 },
    { text: 'Set out racks, tubes and beakers for each group.', daysBefore: 1 },
    { text: 'Mix 7 g of yeast with 250 mL of distilled water at about 30 °C. This serves 8 groups. Let it stand for 10 minutes, stir, and use it within 2 hours.', daysBefore: 0 },
    { text: 'Pour 45 mL of peroxide and 15 mL of yeast suspension for each group into labeled paper cups.', daysBefore: 0 },
  ],
};

export const BIG_LAB_NOTE = [
  'I wrote this for groups of four with one period of 50 minutes, and made room for a second one. A group that works fast can finish the trials and the cleaning up on the first day. The graph and the questions can then wait for the second day, or go home.',
  'You did not say what equipment you have, so I chose common things: test tubes, beakers, thermometers and a balance. The number of test tubes is the thing to check first, because each group needs 13 large ones and 4 small ones. If you have fewer, let each group do two of the four temperatures, and put the results together in the second table. The rest of the lab stays as it is.',
  'Please look at three things when you review this. First, the temperature of your hot tap water: students must not work with water above 50 °C, and some taps give more than that. Second, the yeast: packets differ, so try yours beforehand and use less of it if the foam reaches the top of a tube. Third, the peroxide: I planned for the 3% kind from a drugstore. Do not use a stronger one.',
  'I left out a boiled sample on purpose, because students would have to handle very hot liquid. You could show one yourself. Boil a little of the suspension, let it cool, and add it to peroxide in front of the class. It makes the point about the shape of an enzyme better than the hot bath does, where yeast keeps working for some minutes.',
  'The cost is an estimate from grocery store prices, without gloves. I cannot tell whether your school asks for a written approval before students use peroxide, or how it wants the rest disposed of, so please check that with whoever is in charge of safety.',
].join('\n\n');
