/**
 * What a check finds in a file, once for each place. Several devices and points can lead to the
 * same place, such as the connector's `grouping`, in any order: a problem there wins over a
 * warning, which would otherwise hide that the connectors refuse the file.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type FieldProblem } from './validation';

export class Findings {
  private readonly found = new Map<string, { problem: FieldProblem; place: string; blocks: boolean }>();

  /**
   * Adds a problem (`blocks`) or a warning. `place` tells apart what shares a path, such as the
   * points of two libraries at one `points_from`, and `kind` two warnings about the same field.
   */
  add(blocks: boolean, problem: FieldProblem, place = problem.path, kind = ''): void {
    const key = `${kind}\n${place}`;
    const before = this.found.get(key);
    if (!before || (blocks && !before.blocks)) {
      this.found.set(key, { problem, place, blocks });
    }
  }

  get fields(): FieldProblem[] {
    return [...this.found.values()].filter(f => f.blocks).map(f => f.problem);
  }

  get warnings(): FieldProblem[] {
    const blocked = new Set([...this.found.values()].filter(f => f.blocks).map(f => f.place));
    return [...this.found.values()].filter(f => !f.blocks && !blocked.has(f.place)).map(f => f.problem);
  }
}
