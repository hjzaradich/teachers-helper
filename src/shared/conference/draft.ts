// A first draft of a conference sheet, made only from what is in the evidence.
import type { Tone } from '../people/types';

/** Only what may be used. The caller leaves out drafts, and `final` is checked again here. */
export interface SheetEvidence {
  notes: { text: string; day: string; tagName: string | null; tone: Tone | null }[];
  comments: {
    text: string;
    topic: string | null;
    kind: 'praise' | 'next-step' | 'misconception' | null;
    assignment: string;
    day: string;
    final: boolean;
  }[];
  results: { assignmentId: string; assignment: string; day: string; final: boolean; status: 'scored' | 'missing' | 'excused' | 'open'; percent: number | null }[];
  samples: { id: string; day: string }[];
}

export interface SheetLine {
  text: string;
  sources: string[];
}

export interface SheetContent {
  strengths: SheetLine[];
  /** With the id, because two assignments can have one title. */
  trend: { assignmentId: string; title: string; day: string; percent: number }[];
  missing: { assignmentId: string; title: string; day: string }[];
  sampleIds: string[];
  goal: SheetLine | null;
}

type Comment = SheetEvidence['comments'][number];

/** The most she may have on a sheet, so that it fits one page. */
export const SHEET_LIMITS = { strengths: 3, strength: 300, goal: 400, samples: 2 } as const;
const TREND_POINTS = 12;
/** Of the missing work on paper. More would leave no room for the rest, so the ones before are counted. */
export const MISSING_LISTED = 6;

// Days are YYYY-MM-DD, so they sort as text. Sorting keeps the order given within a day.
const oldestFirst = (a: { day: string }, b: { day: string }) => a.day.localeCompare(b.day);
const newestFirst = (a: { day: string }, b: { day: string }) => b.day.localeCompare(a.day);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// From the text itself: through a Date, a time zone could move the day.
export const shortDay = (day: string) => `${MONTHS[Number(day.slice(5, 7)) - 1]} ${Number(day.slice(8, 10))}`;

const commentSource = (comment: Comment) => `Comment on ${comment.assignment}, ${shortDay(comment.day)}`;

/** On one line. A long text is cut after its last whole sentence that fits, or else after a word. */
function cut(typed: string, length: number): string {
  const text = typed.trim().replace(/\s+/g, ' ');
  if (text.length <= length) return text;
  // One more character than fits, to see whether the last one ends its word.
  const start = text.slice(0, length + 1);
  const sentences = /^.*[.!?]["'”’)]?(?=\s)/s.exec(start);
  if (sentences) return sentences[0];
  const words = /^.*\S(?=\s)/s.exec(start.slice(0, length));
  // A single word too long to keep is cut inside, without halving an emoji.
  return `${words ? words[0] : text.slice(0, length - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

interface Candidate {
  from: 'note' | 'comment';
  text: string;
  topic: string | null;
  day: string;
  source: string;
}

const clash = (a: Candidate, b: Candidate) =>
  a.text.toLowerCase() === b.text.toLowerCase() || (a.topic !== null && a.topic === b.topic);

function strengthsFrom({ notes, comments }: SheetEvidence): SheetLine[] {
  const candidates: Candidate[] = [
    ...notes
      .filter((note) => note.tone === 'positive')
      .map((note) => ({
        from: 'note' as const,
        text: note.text,
        topic: null,
        day: note.day,
        source: `${note.tagName ? `${note.tagName} note` : 'Note'}, ${shortDay(note.day)}`,
      })),
    ...comments
      .filter((comment) => comment.final && comment.kind === 'praise')
      .map((comment) => ({
        from: 'comment' as const,
        text: comment.text,
        topic: comment.topic,
        day: comment.day,
        source: commentSource(comment),
      })),
  ]
    .map((candidate) => ({ ...candidate, text: cut(candidate.text, SHEET_LIMITS.strength) }))
    .filter((candidate) => candidate.text !== '')
    .sort(newestFirst);

  const chosen: Candidate[] = [];
  const take = (candidate: Candidate | undefined) => {
    if (candidate && chosen.length < SHEET_LIMITS.strengths && !chosen.some((other) => clash(candidate, other))) chosen.push(candidate);
  };
  // First the newest there is, then the newest of the other kind, so that both are there.
  take(candidates[0]);
  take(candidates.find((candidate) => candidate.from !== chosen[0]!.from && !clash(candidate, chosen[0]!)));
  candidates.forEach(take);
  return chosen.sort(newestFirst).map(({ text, source }) => ({ text, sources: [source] }));
}

function goalFrom({ comments }: SheetEvidence): SheetLine | null {
  // Newest first, so each group starts with its newest, and the groups start newest first.
  const topics = new Map<string, Comment[]>();
  for (const comment of comments.filter((c) => c.final && (c.kind === 'next-step' || c.kind === 'misconception')).sort(newestFirst)) {
    if (comment.topic === null || comment.text.trim() === '') continue;
    topics.set(comment.topic, [...(topics.get(comment.topic) ?? []), comment]);
  }
  // A stable sort, so among equally common topics the newest stays first.
  const most = [...topics.values()].sort((a, b) => b.length - a.length)[0];
  if (!most) return null;
  return { text: cut(most[0]!.text, SHEET_LIMITS.goal), sources: most.map(commentSource) };
}

export function draftSheet(evidence: SheetEvidence): SheetContent {
  const final = evidence.results.filter((result) => result.final).sort(oldestFirst);
  return {
    strengths: strengthsFrom(evidence),
    trend: final
      .flatMap(({ assignmentId, assignment, day, status, percent }) =>
        status === 'scored' && percent !== null ? [{ assignmentId, title: assignment, day, percent }] : [],
      )
      .slice(-TREND_POINTS),
    missing: final.filter((result) => result.status === 'missing').map(({ assignmentId, assignment, day }) => ({ assignmentId, title: assignment, day })),
    sampleIds: [...evidence.samples]
      .sort(newestFirst)
      .slice(0, SHEET_LIMITS.samples)
      .map((sample) => sample.id),
    goal: goalFrom(evidence),
  };
}
