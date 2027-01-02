# SDD ledger — plan: docs/superpowers/plans/2027-01-01-m2-students.md, track Q (quick capture and class view)

Branch `claude/project-thread-uchd3n`, from `m2-students` at 9be20f6 (the track's review base). Implementers run one at a time, and only the track's own end-to-end files run here: the joining thread runs the whole suite at the join.

## Pre-flight

| Tasks | What one makes and the other needs | Found |
|---|---|---|
| N2, Q1 | `readCapture`, `CaptureStudent` | agree; it needs to say who is made up, for the practice line |
| P3, Q1 | `addNote`, `addContact` | joined already: used at once |
| Q1, Q2 | `capture-window.ts` is a stub until Q2, `capture:close`, the page of the box | Q1 works in the stub window; Q2 owns showing, hiding and clearing |
| Q2, Q4 | the shortcut does nothing in class view | `newNote` in `index.ts` already sees to it; Q4 tests it |
| Q3, Q4 | `classView:*`, the pairs, the roles | both write `features/class-view/index.ts`, in order |
| Q2, other tests | a hidden window from the start | tests that count windows or take the first one meet it: shared files |
| Q4, M1 | reminders, where unlocking leads | shared files: requested |

| Task | Agrees with itself |
|---|---|
| Q1 | yes, but undo must live somewhere: in memory, gone at a lock |
| Q2 | no place in the contract to say that the saved shortcut could not be taken: requested. "After a lock the box is empty" against "nothing is lost to a lock": see rulings |
| Q3 | no route for `Group settings`: requested |
| Q4 | "names and nothing else" against the practice line: see rulings. Where the timer lives through a lock: see rulings |

## Rulings

- Ruling: a line half typed in the capture box is lost at a lock — Q2 names that outcome and its test, and Review Focus 2 asks for keeping only in P3 and G3 — costs one line of typing. A click elsewhere keeps it.
- Ruling: class view of a practice class shows the practice line, once — the constraint says everything shown about made-up students carries it, and it says nothing about a student — costs a line on the projector.
- Ruling: the end of a running timer is kept in the window outside the screen, and its moment in the main process — it must survive a lock by sleep without a new channel — costs nothing if wrong.
- Ruling: a student in several classes is one student in the box, with the class names joined — the note is about the student — costs a longer line.
- Ruling: `keep_apart`, `picked` and `group_member` leave out students who are not enrolled now (from F1).
