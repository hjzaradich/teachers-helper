/** An error whose message is written for the person at the screen. Any other error stays in the log. */
export class PlainError extends Error {
  override name = 'PlainError';
}
