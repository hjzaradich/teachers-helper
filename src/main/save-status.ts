const NOT_SAVED = "Your latest changes are not saved yet. Teacher's Helper will keep trying.";

/** Whether everything is saved, and what to tell her if it is not. */
export class SaveStatus {
  // Why the last save failed, until one works.
  private saveError: Error | null = null;

  // True from a lock that failed for another reason, such as the keys file, until a lock works.
  private lockFailed = false;

  // What she asked for that did not happen because of it, until everything is saved.
  private refused: string | null = null;

  /** `send` passes the warning on to every window, or null once all is well. */
  constructor(private readonly send: (warning: string | null) => void) {}

  hasProblem(): boolean {
    return this.saveError !== null || this.lockFailed;
  }

  tell(): void {
    if (this.hasProblem()) {
      this.send(this.refused ? `${NOT_SAVED} ${this.refused}` : NOT_SAVED);
    } else {
      this.refused = null;
      this.send(null);
    }
  }

  saveFailed(error: Error): void {
    this.saveError = error;
    this.tell();
  }

  saved(): void {
    this.saveError = null;
    this.tell();
  }

  /** `refused` says what did not happen because of it. */
  lockRefused(error: unknown, refused: string): void {
    // The data file has been reported already, and the next save puts that right. Nothing else has.
    if (error !== this.saveError) this.lockFailed = true;
    this.refused = refused;
    this.tell();
  }

  /** To be told of every lock that worked: it saves everything first. */
  locked(): void {
    this.saveError = null;
    this.lockFailed = false;
    this.tell();
  }
}
