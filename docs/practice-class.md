# The practice classes

Five made-up classes, 150 students, in `src/main/content/practice/`. Nobody in them is real, and they are not modelled on any class or school. `practice.ts` checks their shape and reads them, and `practice.test.ts` checks that they make sense and give every feature something to show.

Days are counted back from the week the classes are loaded in, so they never look old. Everything in them happened in an earlier week.

## Who to look at, and for what

| To try | Look at |
|---|---|
| Quick capture that fits two students | Period 3: `jordan k` fits Jordan Kim and Jordan Kaplan. Also Kayla B. and Kayla O. (Period 1), the two Sams and Samir (Period 2), Maya and Mya, Ayden and Aiden, two students called Alex (Period 5), Emma Reyes and Emma Rhodes (Period 6) |
| The same full name in two classes | Daniel Nguyen, Periods 2 and 6 |
| First names that are also ordinary words | Mark, Hope, Faith (Period 3), Art, Will (Period 5) |
| Names that are hard to type or match | Mei Lin Zhao, Joaquín Herrera (Period 2), Ben O'Rourke (Period 3), Theo van der Meer (Period 5), Mary Beth Sumner (Period 6) |
| A preferred name that is not in the name | Alexandra Petrova, called Sasha (Period 5) |
| Nobody has noted them lately | Three or four students in every class. Vivian Cho (Period 1), Annika Solberg (Period 2), Silas Hartwell (Period 3), Violet Ashby (Period 5) and Genevieve Lacroix (Period 6) have no note at all |
| Searching notes | "safety" with the tag Lab skills |
| Missing work | Hudson Crane (Period 3) is missing four assignments. Logan Pierce (Period 2), Keegan Doyle (Period 5) and Finn Gallagher (Period 6) are missing two |
| Almost no scores yet | Dmitri Sokolov (Period 6) has one final score and five excused assignments |
| A full conference sheet | Priya Raman (Period 1), Mei Lin Zhao (Period 2), Elena Marchetti (Period 5), Anaya Kulkarni (Period 6). Each has more than two work samples to choose from |
| A goal that comes up again and again | Marcus Oyelaran (Period 1) and Odessa Flint (Period 6), science vocabulary. Chloe Whitfield (Period 1), reasoning |
| What came up | The enzyme and leaf disk lab reports, which every class has done. The most common wrong idea is not the same in every class |
| Seating | Filled in for four classes. Period 6 has none, to try making one |

## Work still to score

| Class | Assignment | State |
|---|---|---|
| Period 1 | Gel electrophoresis lab report | Nobody scored. The one to score from the start |
| Period 2 | Do all your cells have the same DNA? | 11 of 28 scored |
| Period 3 | Strawberry DNA lab report | 12 left, one of them half done |
| Period 5 | DNA to protein model | Two criteria scored for the whole class, for trying one criterion at a time |
| Period 6 | Do all your cells have the same DNA? | Everyone scored, ready to be marked Final |

## Choices made

- Notes hold nothing about health, accommodations, discipline or family circumstances, not even made up. A test looks for the plainest words, so a new note still needs reading.
- Notes, family contacts and the comments with their own wording were written by hand. Points, and the choice of unchanged comments from the bank, came from a one-time script that gave each student a usual level, a direction and one habit to work on. The JSON files are now the source, so change them directly.
- Notes and pictures follow the starter labs: what students do on each day of the gel lab, and foam read at the mL mark.
- Six drawings serve as work samples, and several students share each one.
- `sortName` is given only where the last word of a name is not the whole surname.
