/** Read out by a screen reader as soon as it appears. `id` lets a field point to it. */
export function ErrorText({ text, id }: { text: string | null; id?: string }) {
  return (
    text && (
      <p role="alert" id={id}>
        {text}
      </p>
    )
  );
}
