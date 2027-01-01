/** Stands in for a screen that is not built yet. */
export function Placeholder({ label }: { label: string }) {
  return (
    <main className="screen">
      <h1>{label}</h1>
      <p className="help">This arrives in a later build.</p>
    </main>
  );
}
