/** The same labels in the same order, where a label that is there already gets a number. Capitals make no difference. */
export function distinctLabels(labels: string[]): string[] {
  const used = new Set<string>();
  return labels.map((label) => {
    let distinct = label;
    for (let n = 2; used.has(distinct.toLowerCase()); n++) distinct = `${label} (${n})`;
    used.add(distinct.toLowerCase());
    return distinct;
  });
}
