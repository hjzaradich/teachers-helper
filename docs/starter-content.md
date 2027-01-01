# Starter content: where it came from and what still needs checking

The files are in `src/main/content/`: nine labs, `checklists.json`, `school-questions.json`, `safety-check.json`, `rubrics.json` and `comments.json`. `content.test.ts` checks their shape. Everything was drafted by the builder from the sources below. Nobody has run these labs as written, so all of it ships as "Draft, not yet verified by you", and the safety check still has to be done for each lab.

## Safety facts, and where each was checked

| Fact used | Source |
|---|---|
| The four steps of the safety check: Safety Data Sheets and hazard analysis, risk assessment, safety controls, teacher's trial run | NSTA, [Science Activity Safety Checklist](https://static.nsta.org/pdfs/ScienceActivitySafetyChecklist.pdf) and [the article about it](https://www.nsta.org/blog/science-activity-safety-checklist); [Three-step method for safer labs](https://www.nsta.org/blog/three-step-method-safer-labs) |
| Indirectly vented splash goggles (Z87 and D3) for chemicals, including household ones, and for glassware; safety glasses for solid materials and projectiles | NSTA, [Eye protection FAQ](https://www.nsta.org/eye-protection-and-safer-practices-faq) |
| 3% hydrogen peroxide: rinse eyes 15 minutes, pressure can build in containers, protect from light | [Safety Data Sheet, 3% solution](https://westliberty.edu/health-and-safety/files/2021/10/Hydrogen-Peroxide-3.pdf) |
| Do not return unused peroxide to the bottle; weak solutions are low hazard; eye protection; pressure if blocked | [Practical Biology, catalase](https://practicalbiology.org/bio-molecules/factors-affecting-enzyme-activity/investigating-an-enzyme-controlled-reaction-catalase-and-hydrogen-peroxide-concentration.html) |
| 91% isopropyl alcohol: highly flammable, flash point about 14 °C, serious eye irritation, dizziness, no drain disposal | [Safety Data Sheet, 91%](https://alliancechemical.com/cdn/shop/files/isopropyl-alcohol-91_58a5781e-9389-4213-8b35-f5592dd8b19f.pdf) |
| No flammable liquids in ordinary refrigerators (the labs apply the same rule to freezers) | [University of Minnesota](https://hsrm.umn.edu/refrigerators-freezers-laboratory) |
| Eggs at 40 °F or below; wash hands and surfaces after raw egg. The 2-hour limit is FDA advice for cooked egg dishes, used here for raw eggs as a cautious rule | [FDA, egg safety](https://www.fda.gov/food/buy-store-serve-safe-food/what-you-need-know-about-egg-safety) |
| Raw red kidney beans are toxic; lima beans also contain lectins. That raw lima beans can release cyanide is general knowledge, not checked | [Health Canada](https://www.canada.ca/en/health-canada/services/food-nutrition/food-safety/chemical-contaminants/natural-toxins/lectins-legumes.html) |
| Microwaving agarose: flask 2 to 4 times the volume, short bursts, sudden boiling | [University of Pennsylvania](https://ehrs.upenn.edu/health-safety/lab-safety/chemical-hygiene-plan/fact-sheets/fact-sheet-agarose-heating-safety) |
| Power off before the chamber is opened; wells at the black end | [Purdue](https://www.chem.purdue.edu/teacher/table_of_contents/Gel%20Electrophoresis/DYE_ELEC.5.11.96.pdf) |
| Ticks: EPA-registered repellent, clothing and body checks | [CDC](https://www.cdc.gov/ticks/prevention/index.html) |
| Outdoor site check, hand washing, allergies, sun | [Practical Biology, biodiversity](https://practicalbiology.org/environment/fieldwork-techniques/biodiversity-in-your-backyard.html) |
| Exercise: opting out at any time, data without names, stable surroundings, no competition | [Practical Biology, exercise](https://practicalbiology.org/control-and-communication/control-of-heart-rate/observing-the-effects-of-exercise-on-the-human-body.html) |

## Methods and expected results

| Lab | Source |
|---|---|
| Cell transport | [Carolina, Osmosis Eggsperiment](https://knowledge.carolina.com/discipline/life-science/osmosis-eggsperiment/), including the sample masses quoted in the teacher notes. Its vinegar soak is 24 hours and it does not mention a refrigerator; this lab soaks for about 48 hours in the cold, so those masses come from different conditions |
| DNA | [National Human Genome Research Institute](https://www.genome.gov/sites/default/files/media/files/2023-04/How_to_extract_DNA_from_a_strawberry_508.pdf). Its soap, salt and water proportions are kept, and the amount of alcohol is cut to 5 mL used per group |
| Photosynthesis | [College Board, Investigation 5](https://secure-media.collegeboard.org/digitalServices/pdf/ap/bio-manual/Bio_Lab5-Photosynthesis.pdf) |
| Cellular respiration | [University of Waterloo](https://uwaterloo.ca/centre-advanced-science-education/news/fermentation-sugars-using-yeast-discovery-experiment) for which sugars ferment. It used more sugar, quick-rise yeast and no temperature control |
| Biotechnology | [Bio-Rad](https://www.bio-rad.com/sites/default/files/webroot/web/pdf/lse/literature/M1665078EDU.pdf) for gel strength, buffer, voltage and pouring temperature |
| Natural selection | [UC Berkeley, Clipbirds](https://ucmp.berkeley.edu/education/lessons/clipbirds) for the idea. The rules and points here are new |

## Not checked

- No lab has been tried. Amounts worked out for these versions, such as the yeast strength in the enzyme lab, the tube volumes in the fermentation lab, and the order of the food dyes on a gel, rest on calculation and general knowledge. Each lab's teacher notes say what to look for in the trial run.
- The Safety Data Sheets read were for one maker's product. Flinn's sheets and the CLEAPSS student safety sheets would not open from the build session. The teacher needs the sheet for the product actually bought.
- Safety Data Sheets were not read for vinegar, dish soap, baking soda, agarose, TAE, glycerol, food coloring or disinfectant.
- Advice on allergies (strawberry, latex with banana and kiwi, yeast dust), on weekly eyewash checks and on not pressing the neck for a pulse is general knowledge, not taken from a source read here.
- Heating yeast above 80 °C for 15 minutes to stop its catalase, and using outlets with GFCI protection, are general knowledge too.
- Costs per group are estimates.
- State and district rules were not checked.

A second reader, also Claude, checked all nine labs for safety, arithmetic and biology, and its findings were fixed. That is not a substitute for a teacher's trial run.

## Choices made

- Food dyes stand in for laboratory dyes in the gel lab, because some laboratory dyes are harmful and some run the other way.
- The heated yeast in the enzyme lab is prepared by the teacher and used cold, so students never handle very hot water and the damage to the enzyme is clear.
- The fermentation lab traps gas in nested tubes, not balloons, to avoid latex.
- The heart rate lab uses marching in place, not steps, so that nobody can trip on a step.
- In a rubric, `weight` multiplies a criterion's points. Levels run from 4 to 1.
- In a comment, `{name}` stands for the student's preferred name. `unit` uses the same words as a lab's `topic`, where there is such a lab.
