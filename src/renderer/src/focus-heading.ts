/**
 * For the `ref` of the heading of a step that has no text field to start in. With focus there, a
 * screen reader reads the new step and Tab starts at its top.
 */
export const focusHeading = (heading: HTMLHeadingElement | null) => heading?.focus();
