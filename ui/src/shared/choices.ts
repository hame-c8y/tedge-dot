/**
 * Choices from lists that load: the options come from a search, and what is chosen loads more.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */

/**
 * Late answers: a choice that loads something, such as a file picked from a list, can be followed
 * by another one before its answer is there. Only the latest choice's answer counts.
 */
export class Latest {
  private count = 0;

  /** A new choice; the result says whether it is still the latest one, for when its answer comes. */
  next(): () => boolean {
    const own = ++this.count;
    return () => own === this.count;
  }
}

/**
 * Loads where only the latest choice's answer counts, as with `Latest`, and where choosing the same
 * thing again while it still loads joins that load instead of starting another: the second one
 * would know nothing of what the first was started for.
 */
export class LatestLoad {
  private count = 0;
  private pending?: { key: string; own: number; done: Promise<void> };

  /** Starts `load` for `key`, which is told whether it is still the latest when its answer comes. */
  start(key: string, load: (latest: () => boolean) => Promise<void>): Promise<void> {
    if (this.pending?.key === key && this.pending.own === this.count) {
      return this.pending.done;
    }
    const own = ++this.count;
    const done = load(() => own === this.count);
    const settled = () => {
      if (this.pending?.own === own) this.pending = undefined;
    };
    this.pending = { key, own, done };
    done.then(settled, settled);
    return done;
  }
}

/** The pick while its list still has it: a search that takes it out drops it, as nobody sees it any more. */
export function stillListed<T extends { id: unknown }>(picked: T | undefined, list: readonly { id: unknown }[]): T | undefined {
  return picked && list.some(item => String(item.id) === String(picked.id)) ? picked : undefined;
}
