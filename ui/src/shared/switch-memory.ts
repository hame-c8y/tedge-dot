import { sameConfig } from './toml-write';

/**
 * What a switch of the editor wrote in each of its two positions. A switch writes a key only where
 * the value in force would be the other one, so an explicit `enabled = true`, or the names of a
 * measurement, would be lost with the switch off. Switching back gives the file as it was.
 */
export class SwitchMemory {
  private readonly held = new Map<boolean, unknown>();

  /**
   * The value to write for the position `on`, when the switch leaves the other one with `value`:
   * the one it had there before, if that still `means` the position, else a `fresh` one.
   */
  turn(on: boolean, value: unknown, means: (value: unknown) => boolean, fresh: () => unknown): unknown {
    this.held.set(!on, value);
    const before = this.held.get(on);
    return this.held.has(on) && means(before) === on ? before : fresh();
  }
}

/**
 * What a switch of a yes or no writes: nothing where the value without the key, `fallback`, is the
 * wanted one, else the value itself.
 */
export function switched(value: unknown, on: boolean, fallback: boolean, memory: SwitchMemory): unknown {
  return memory.turn(on, value, v => Boolean(v ?? fallback), () => (on === fallback ? undefined : on));
}

/**
 * What the choices of a select held, such as the conditions of an alarm. Each choice has settings
 * the others can't keep, so going back to a former one brings its value back, as long as nobody
 * changed the value in between: then what was entered last goes on into the next choice.
 */
export class ChoiceMemory<T> {
  private readonly held = new Map<string, T>();
  private wrote?: T;

  /** The value for the choice `to`, when `from` is left with `value`: the one it had before, else a `fresh` one. */
  turn(from: string, value: T, to: string, fresh: () => T): T {
    if (!this.untouched(value)) {
      this.held.clear();
    }
    this.held.set(from, value);
    this.wrote = this.held.get(to) ?? fresh();
    return this.wrote;
  }

  /** What the choice `to` would bring back now, while the value is `value`; undefined when nothing. */
  recall(to: string, value: T): T | undefined {
    return this.untouched(value) ? this.held.get(to) : undefined;
  }

  private untouched(value: T): boolean {
    return this.wrote !== undefined && sameConfig(this.wrote, value);
  }
}

/** A memory for each entry of a list, such as a point's alarms. */
export class ChoiceMemories<T> {
  private readonly all: ChoiceMemory<T>[] = [];

  at(index: number): ChoiceMemory<T> {
    return (this.all[index] ??= new ChoiceMemory<T>());
  }

  /** The entry at `index` left the list: the ones after it move up. */
  remove(index: number): void {
    this.all.splice(index, 1);
  }
}
