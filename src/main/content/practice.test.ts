import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays } from '../../shared/dates';
import comments from './comments.json';
import { practiceClasses, practiceTime, readSample, type PracticeClass } from './practice';
import rubrics from './rubrics.json';

const samplesFolder = join(__dirname, 'practice/samples');
const students = practiceClasses.flatMap((c) => c.students);
const entriesOf = (c: PracticeClass, student: string) =>
  c.assignments.map((a) => ({ assignment: a, entry: a.entries.find((e) => e.student === student)! }));
const unique = (values: string[]) => expect(values.filter((v, i) => values.indexOf(v) !== i)).toEqual([]);
const firstName = (name: string) => name.split(' ')[0]!;

const practiceDay = (when: { weeksAgo: number; weekday: number }, today: string) => practiceTime(when, today).day;

describe('practiceTime', () => {
  it('counts weeks back from the week that today is in, which starts on Monday', () => {
    // 2027-01-08 is a Friday and 2027-01-10 the Sunday after it.
    expect(practiceDay({ weeksAgo: 1, weekday: 2 }, '2027-01-08')).toBe('2026-12-29');
    expect(practiceDay({ weeksAgo: 1, weekday: 2 }, '2027-01-10')).toBe('2026-12-29');
    expect(practiceDay({ weeksAgo: 1, weekday: 5 }, '2027-01-11')).toBe('2027-01-08');
  });

  it('gives the moment in the time zone of the Mac, and the start of the school day if there is no time', () => {
    const when = { weeksAgo: 1, weekday: 2 };
    expect(practiceTime({ ...when, time: '10:42' }, '2027-01-08').at).toBe(new Date(2026, 11, 29, 10, 42).toISOString());
    expect(practiceTime(when, '2027-01-08').at).toBe(new Date(2026, 11, 29, 8, 0).toISOString());
  });
});

describe('the practice classes', () => {
  it('are five, of about 30 students', () => {
    expect(practiceClasses).toHaveLength(5);
    for (const c of practiceClasses) {
      expect(c.students.length).toBeGreaterThanOrEqual(27);
      expect(c.students.length).toBeLessThanOrEqual(33);
    }
    unique(practiceClasses.map((c) => c.key));
    unique(students.map((s) => s.key));
  });

  it.each(practiceClasses)('$title holds together', (c) => {
    const keys = c.students.map((s) => s.key);
    unique(c.students.map((s) => s.name));
    const seats = c.students.flatMap((s) => (s.seat ? [s.seat] : []));
    unique(seats.map((s) => `${s.row}-${s.column}`));
    expect(seats.every((s) => s.row < c.grid.rows && s.column < c.grid.columns)).toBe(true);
    for (const pair of c.keepApart) {
      expect(pair[0]).not.toBe(pair[1]);
      expect(keys).toEqual(expect.arrayContaining(pair));
    }
    unique(c.assignments.map((a) => a.key));

    for (const a of c.assignments) {
      const rubric = rubrics.find((r) => r.key === a.rubric)!;
      expect(rubric, a.rubric).toBeDefined();
      expect(a.entries.map((e) => e.student)).toEqual(keys);
      if (a.state === 'final') expect(a.entries.filter((e) => e.status === 'not-scored')).toEqual([]);
      // Misconceptions belong to a unit, and an assignment is about one.
      const units = a.entries.flatMap((e) =>
        e.comments.flatMap((u) => comments.find((b) => b.kind === u.kind && b.topic === u.topic)?.unit ?? []),
      );
      expect(new Set(units).size, a.key).toBeLessThanOrEqual(1);
      for (const e of a.entries) {
        const where = `${a.key}, ${e.student}`;
        if (e.status === 'scored') expect(e.points, where).not.toContain(null);
        if (e.status === 'scored' || (e.status === 'not-scored' && e.points.length > 0)) {
          expect(e.points.length, where).toBe(rubric.criteria.length);
        } else expect(e.points, where).toEqual([]);
        if (e.status === 'not-scored' && e.points.length > 0) expect(e.points, where).toContain(null);
        if (e.status !== 'scored') expect([e.late, e.comments], where).toEqual([false, []]);
        unique(e.comments.map((u) => `${where}: ${u.kind} ${u.topic} ${u.text}`));
        for (const use of e.comments) {
          const i = rubric.criteria.findIndex((criterion) => criterion.name === use.criterion);
          if (use.criterion !== null) expect(i, `${where}: ${use.criterion}`).toBeGreaterThanOrEqual(0);
          if (use.kind === null || use.topic === null) {
            expect([use.kind, use.topic], where).toEqual([null, null]);
            expect(use.text, where).toBeDefined();
            continue;
          }
          const entry = comments.find((b) => b.kind === use.kind && b.topic === use.topic)!;
          expect(entry, `${where}: ${use.kind} ${use.topic}`).toBeDefined();
          if (use.criterion === null) continue;
          // Praise on a weak criterion, or a correction on a perfect one, would look like a mistake.
          if (use.kind === 'praise') expect(e.points[i], where).toBeGreaterThanOrEqual(3);
          else expect(e.points[i], where).toBeLessThanOrEqual(3);
        }
      }
    }
    for (const s of c.students) {
      for (const sample of s.samples) {
        if (!sample.assignment) continue;
        const match = entriesOf(c, s.key).find((e) => e.assignment.key === sample.assignment);
        expect(match?.entry.status, `${s.key}: ${sample.assignment}`).toBe('scored');
      }
    }
  });

  it('do not show a good graph, table or diagram beside advice to fix it', () => {
    for (const c of practiceClasses) {
      for (const s of c.students) {
        for (const sample of s.samples) {
          const entry = entriesOf(c, s.key).find((e) => e.assignment.key === sample.assignment)?.entry;
          const topics = entry?.comments.filter((u) => u.kind !== 'praise').map((u) => u.topic) ?? [];
          const clash = /graph|table/.test(sample.file) ? ['Graph', 'Units'] : ['Direction of osmosis'];
          expect(topics.filter((t) => t && clash.includes(t)), `${s.key}: ${sample.file}`).toEqual([]);
        }
      }
    }
  });

  it('call a family about missing work only after it was due', () => {
    const today = '2027-01-08';
    for (const c of practiceClasses) {
      for (const s of c.students) {
        for (const contact of s.contacts.filter((x) => x.topic.includes('issing'))) {
          const wanted = { One: 1, Two: 2, Three: 3, Four: 4 }[contact.topic.split(' ')[0]!] ?? 1;
          const due = entriesOf(c, s.key).filter(
            (e) =>
              (e.entry.status === 'missing' || (wanted === 1 && e.entry.late)) &&
              practiceTime(e.assignment.when, today).at < practiceTime(contact.when, today).at,
          );
          expect(due.length, `${s.key}: ${contact.topic}`).toBeGreaterThanOrEqual(wanted);
        }
      }
    }
  });

  it('agree about an assignment that several of them were given', () => {
    const all = practiceClasses.flatMap((c) => c.assignments);
    const shared = all.filter((a) => all.some((b) => b !== a && b.key === a.key));
    expect(shared.length).toBeGreaterThan(0);
    for (const a of shared) {
      const first = all.find((b) => b.key === a.key)!;
      expect([a.title, a.rubric, a.when]).toEqual([first.title, first.rubric, first.when]);
    }
  });

  it('name each comment in the bank by its kind and topic alone', () => {
    unique(comments.map((b) => `${b.kind} ${b.topic}`));
  });

  it('use every sample picture, and none that is missing', () => {
    const files = readdirSync(samplesFolder).sort();
    expect([...new Set(students.flatMap((s) => s.samples.map((x) => x.file)))].sort()).toEqual(files);
    let total = 0;
    for (const file of files) {
      const bytes = readSample(file);
      expect(bytes.equals(readFileSync(join(samplesFolder, file))), file).toBe(true);
      expect(bytes.subarray(1, 4).toString(), file).toBe('PNG');
      total += bytes.length;
    }
    expect(total).toBeLessThan(1_000_000);
    expect(() => readSample('nothing.png')).toThrow();
  });

  it('do not repeat a note', () => {
    unique(students.flatMap((s) => s.notes.map((n) => n.text)));
  });

  it('hold nothing the app promises not to store', () => {
    const words =
      /\b(diagnos\w*|medica\w*|ill|sick|asthma\w*|allerg\w*|anxi\w*|depress\w*|adhd|autis\w*|dyslexi\w*|disab\w*|iep|504|accommodat\w*|therap\w*|counsel\w*|suspend\w*|suspension|detention|expel\w*|divorce\w*|custody|nurse|hospital|pregnan\w*|religio\w*|immigra\w*|punish\w*|referr\w*|misbehav\w*|principal|bull(y|ied)\w*|mother|father|mom|dad|parents?|brother|sister|siblings?)\b/i;
    const texts = students.flatMap((s) => [
      ...s.notes.map((n) => n.text),
      ...s.contacts.flatMap((x) => [x.topic, x.outcome]),
      ...s.samples.map((x) => x.title),
    ]);
    const edited = practiceClasses.flatMap((c) =>
      c.assignments.flatMap((a) => a.entries.flatMap((e) => e.comments.flatMap((u) => (u.text ? [u.text] : [])))),
    );
    for (const text of [...texts, ...edited]) {
      expect(text).not.toMatch(words);
      expect(text, 'an address, a link or a phone number').not.toMatch(/@|https?:|\d{3}[-. ]\d{4}/);
    }
  });
});

describe('each feature has something to show', () => {
  it('quick capture: first names shared in a class and across classes, and awkward ones', () => {
    const period3 = practiceClasses.find((c) => c.key === 'period-3')!;
    // "jordan k" fits two students in one class.
    expect(period3.students.filter((s) => s.name.startsWith('Jordan K'))).toHaveLength(2);
    for (const c of practiceClasses) {
      const firsts = c.students.map((s) => firstName(s.preferredName));
      expect(new Set(firsts).size, c.key).toBeLessThan(firsts.length);
    }
    // The same full name in two classes.
    const names = students.map((s) => s.name);
    expect(new Set(names).size).toBe(names.length - 1);
    expect(names.some((n) => /[^\x20-\x7e]/.test(n))).toBe(true);
    expect(names.some((n) => n.includes('-'))).toBe(true);
    expect(names.some((n) => n.includes("'"))).toBe(true);
    expect(students.some((s) => s.preferredName.includes(' '))).toBe(true);
    expect(students.filter((s) => !s.name.startsWith(s.preferredName)).length).toBeGreaterThanOrEqual(5);
    expect(students.filter((s) => s.pronunciation).length).toBeGreaterThanOrEqual(10);
  });

  it.each(practiceClasses)('$title: some students nobody has noted lately, whatever day it is loaded', (c) => {
    const quiet = (today: string) =>
      c.students
        .filter((s) => s.notes.every((n) => practiceDay(n.when, today) < addDays(today, -21)))
        .map((s) => s.key);
    const monday = quiet('2027-01-04');
    expect(monday.length).toBeGreaterThanOrEqual(3);
    expect(monday.length).toBeLessThanOrEqual(8);
    for (let day = 5; day <= 10; day++) expect(quiet(`2027-01-${String(day).padStart(2, '0')}`)).toEqual(monday);
    expect(c.students.some((s) => s.notes.length === 0)).toBe(true);
  });

  it('notes: every tag and source, and lab skills notes about safety', () => {
    const notes = students.flatMap((s) => s.notes);
    expect(new Set(notes.map((n) => n.tag)).size).toBe(4);
    expect(new Set(notes.map((n) => n.source)).size).toBe(3);
    expect(notes.filter((n) => n.tag === 'Lab skills' && /safety/i.test(n.text)).length).toBeGreaterThanOrEqual(5);
  });

  it.each(practiceClasses)('$title: missing, excused and late work, and something still to score', (c) => {
    const final = c.assignments.filter((a) => a.state === 'final');
    expect(final.length).toBeGreaterThanOrEqual(6);
    const weeks = final.map((a) => a.when.weeksAgo);
    expect(Math.max(...weeks) - Math.min(...weeks)).toBeGreaterThanOrEqual(10);
    expect(c.assignments.filter((a) => a.state === 'draft')).toHaveLength(1);
    const entries = final.flatMap((a) => a.entries);
    expect(entries.some((e) => e.status === 'missing')).toBe(true);
    expect(entries.some((e) => e.status === 'excused')).toBe(true);
    expect(entries.some((e) => e.late)).toBe(true);
  });

  it('scoring: a lab report nobody is scored on, one under way, and one ready to be marked Final', () => {
    const drafts = practiceClasses.map((c) => {
      const draft = c.assignments.find((a) => a.state === 'draft')!;
      return { ...draft, class: c.key, left: draft.entries.filter((e) => e.status === 'not-scored').length };
    });
    const untouched = drafts.find((d) => d.left === d.entries.length)!;
    expect(untouched.rubric).toBe('lab-report');
    expect(practiceClasses.flatMap((c) => c.assignments).filter((a) => a.key === untouched.key)).toHaveLength(1);
    expect(drafts.find((d) => d.class === 'period-3')!.left).toBe(12);
    // One of them was left halfway through a student.
    expect(drafts.some((d) => d.entries.some((e) => e.points.includes(null)))).toBe(true);
    expect(drafts.some((d) => d.left === 0 && !d.entries.some((e) => e.points.includes(null)))).toBe(true);
  });

  it('comments: some from the bank as they are, some changed, some typed, and some on the whole piece of work', () => {
    const uses = practiceClasses.flatMap((c) => c.assignments.flatMap((a) => a.entries.flatMap((e) => e.comments)));
    expect(uses.filter((u) => u.kind && !u.text).length).toBeGreaterThan(200);
    expect(uses.filter((u) => u.kind && u.text).length).toBeGreaterThanOrEqual(20);
    expect(uses.filter((u) => !u.kind).length).toBeGreaterThanOrEqual(20);
    expect(uses.some((u) => u.criterion === null)).toBe(true);
  });

  it.each(practiceClasses)('$title: what came up has a clear leader on every lab report', (c) => {
    for (const a of c.assignments.filter((x) => x.state === 'final' && x.rubric === 'lab-report')) {
      const counts = new Map<string, number>();
      for (const use of a.entries.flatMap((e) => e.comments)) {
        if (use.kind === 'misconception' && use.topic) counts.set(use.topic, (counts.get(use.topic) ?? 0) + 1);
      }
      const sorted = [...counts.values()].sort((x, y) => y - x);
      expect(sorted.length, a.key).toBeGreaterThanOrEqual(2);
      expect(sorted[0]!, a.key).toBeGreaterThanOrEqual(4);
      expect(sorted[0]!, a.key).toBeGreaterThan(sorted[1]!);
    }
  });

  it('conference sheets: full ones, and the cases with little to draw on', () => {
    const facts = practiceClasses.flatMap((c) =>
      c.students.map((s) => {
        const final = entriesOf(c, s.key).filter((e) => e.assignment.state === 'final');
        const uses = final.flatMap((e) => e.entry.comments);
        const goals = uses.filter((u) => u.kind === 'next-step' || u.kind === 'misconception').map((u) => u.topic);
        return {
          praise: uses.filter((u) => u.kind === 'praise').length + s.notes.filter((n) => n.tag === 'Praise').length,
          scored: final.filter((e) => e.entry.status === 'scored').length,
          missing: final.filter((e) => e.entry.status === 'missing').length,
          repeatedGoal: new Set(goals).size < goals.length,
          samples: s.samples.length,
        };
      }),
    );
    const count = (test: (f: (typeof facts)[number]) => boolean) => facts.filter(test).length;
    expect(count((f) => f.praise >= 3 && f.scored >= 4 && f.repeatedGoal && f.samples >= 2)).toBeGreaterThanOrEqual(5);
    expect(count((f) => f.repeatedGoal)).toBeGreaterThan(75);
    expect(count((f) => f.praise === 0)).toBeGreaterThanOrEqual(1);
    expect(count((f) => f.missing >= 3)).toBeGreaterThanOrEqual(1);
    expect(count((f) => f.scored <= 1)).toBeGreaterThanOrEqual(1);
    expect(count((f) => f.samples > 2)).toBeGreaterThanOrEqual(1);
  });

  it('seating: charts filled in, one still empty, and pairs to keep apart', () => {
    const seated = practiceClasses.map((c) => c.students.filter((s) => s.seat).length);
    expect(seated.filter((n) => n === 0)).toHaveLength(1);
    expect(practiceClasses.every((c) => c.keepApart.length > 0)).toBe(true);
  });

  it('family contacts in every class', () => {
    expect(practiceClasses.every((c) => c.students.some((s) => s.contacts.length > 0))).toBe(true);
  });
});
