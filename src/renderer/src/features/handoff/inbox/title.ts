/** The title in what a draft holds, which can be anything. Empty if there is none. */
export function titleIn(content: unknown): string {
  const title = (content as { title?: unknown } | null)?.title;
  return typeof title === 'string' ? title : '';
}
