// The pages of lesson outlines and question sets in the export.
import type { PlanKind } from '../features/plans/saved-plans';
import { outlineMarkdown, questionsMarkdown } from '../features/plans/documents';
import { OUTLINES } from '../features/plans/outlines';
import { QUESTIONS } from '../features/plans/questions';
import type { Db } from './db';
import { safeName, uniqueNames } from './export-all-names';

interface PlanPage {
  name: string;
  text: string;
}

/** One page for each, as it was last complete. `unreadable` names those that are damaged, which are only in the tables. */
export function planPages(db: Db): { outlines: PlanPage[]; questions: PlanPage[]; unreadable: string[] } {
  const unreadable: string[] = [];
  const pagesOf = <Content extends { title: string }>(kind: PlanKind<Content>, folder: string, name: string, write: (content: Content) => string) => {
    const unique = uniqueNames();
    return db
      .all<{ title: string; content: string }>(`SELECT title, content FROM ${kind.table} ORDER BY title COLLATE NOCASE, created_at, rowid`)
      .flatMap(({ title, content }): PlanPage[] => {
        const file = `${folder}/${unique(safeName(title, name))}.md`;
        try {
          return [{ name: file, text: write(kind.schema.parse(JSON.parse(content))) }];
        } catch {
          // Without the error, which can quote the text.
          console.error('An outline or a question set could not be read for the export');
          unreadable.push(title);
          return [];
        }
      });
  };
  return {
    outlines: pagesOf(OUTLINES, 'outlines', 'Outline', outlineMarkdown),
    questions: pagesOf(QUESTIONS, 'questions', 'Questions', questionsMarkdown),
    unreadable,
  };
}
