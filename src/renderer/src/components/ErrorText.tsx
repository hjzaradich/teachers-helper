/** Read out by a screen reader as soon as it appears. */
export function ErrorText({ text }: { text: string | null }) {
  return text && <p role="alert">{text}</p>;
}
