/** What to say once a PDF is saved at a path: only its name, because she has just chosen the folder. */
export const savedText = (path: string): string => `Saved as “${path.split(/[/\\]/).at(-1)}”.`;
