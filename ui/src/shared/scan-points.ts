/**
 * Points from a namespace file next to those a device or library has (design.md of
 * browse-server-drawer, D5 and D6): the nodes it reads already, by their address in the numbering
 * of the table each point belongs to, and the IDs that new points can't have.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import type { Config } from '../generated/config-builder';
import type { LibraryCatalog } from './libraries';
import type { NamespaceIndex } from './namespace-file';
import { addressKey, applyChange, pointKey, proposedPoint, translatePoint } from './namespace-points';
import { libraryTables } from './override-address';
import type { PointKind } from './point-meta';
import { deviceRows, libraryRows } from './points-model';
import { suggestForPoint, withKind } from './suggest';

/** A point that reads a node: its address, the namespace table it is numbered in, and what to say at the node. */
export interface ReadPoint {
  point: Config;
  /** Without a table, the numbers are the server's, as the scan has them. */
  namespaces?: readonly string[];
  note: string;
}

const tableOf = (value: unknown): string[] | undefined => (Array.isArray(value) ? value.map(String) : undefined);

/**
 * The points device `d` reads with: its own, in its table, and those of its libraries, each in the
 * library's, or in the device's for a library without one (opcua-connector-spec.md, namespaces).
 */
export function deviceReads(config: Config, d: number, catalog: LibraryCatalog | undefined): ReadPoint[] {
  const protocol = String(config['connector']?.['protocol'] ?? '');
  const device = Array.isArray(config['device']) ? config['device'][d] : undefined;
  const own = tableOf(device?.['protocol_address']?.['namespaces']);
  const tables = libraryTables(config, d, protocol, catalog);
  return deviceRows(config, d, catalog).map(row => {
    // An override without an address of its own reads the library's node.
    const fromLibrary = !!row.library && (row.inherited || row.own?.['address'] === undefined);
    return fromLibrary
      ? { point: row.point, namespaces: tables.get(row.id) ?? own, note: `In ${row.library}` }
      : { point: row.point, namespaces: own, note: 'On the device' };
  });
}

/** The points of a library, in its table. */
export function libraryReads(library: Config): ReadPoint[] {
  const namespaces = tableOf(library['library']?.['namespaces']);
  return libraryRows(library).map(row => ({ point: row.point, namespaces, note: 'In this library' }));
}

/** The scan's points that `reads` read already, by key, with what to say at them. */
export function readNodes(index: NamespaceIndex, reads: readonly ReadPoint[]): Map<string, string> {
  const byAddress = new Map<string, string>();
  for (const node of index.file.nodes) {
    node.points?.forEach((p, n) => {
      const key = addressKey(p, index.file.namespaces);
      if (key && !byAddress.has(key)) byAddress.set(key, pointKey(node.id, n));
    });
  }
  const out = new Map<string, string>();
  for (const read of reads) {
    const address = addressKey(read.point, read.namespaces ?? index.file.namespaces);
    const key = address && byAddress.get(address);
    if (key && !out.has(key)) out.set(key, read.note);
  }
  return out;
}

/** The IDs a new point can't have, with the reason: those of device `d`, its own and its libraries'. */
export function deviceIds(config: Config, d: number, catalog: LibraryCatalog | undefined): Map<string, string> {
  return new Map(
    deviceRows(config, d, catalog)
      .filter(row => row.id)
      .map(row => [row.id, row.inherited ? `${row.library} has this ID` : 'The device has this ID'])
  );
}

/** The IDs of a library's points, which a new point can't have. */
export function libraryIds(library: Config): Map<string, string> {
  return new Map(
    libraryRows(library)
      .filter(row => row.id)
      .map(row => [row.id, 'The library has this ID'])
  );
}

/** A new point's ID that has to change, by key: empty, used twice among the new points, or taken. */
export function idProblems(points: readonly { key: string; id: string }[], taken: ReadonlyMap<string, string>): Map<string, string> {
  const ids = points.map(p => p.id.trim());
  const count = new Map<string, number>();
  for (const id of ids) {
    count.set(id, (count.get(id) ?? 0) + 1);
  }
  const out = new Map<string, string>();
  points.forEach(({ key }, i) => {
    const id = ids[i];
    const reason = !id ? 'Enter an ID' : (count.get(id) ?? 0) > 1 ? 'Used twice' : taken.get(id);
    if (reason) out.set(key, reason);
  });
  return out;
}

/**
 * The rows the table lists: all, or with only those whose ID has to change, also the row being
 * edited, which stays until the user leaves it, so that a keystroke that fixes its ID doesn't take
 * the field away.
 */
export function listedRows<T extends { key: string }>(points: readonly T[], problems: ReadonlyMap<string, string>, onlyProblems: boolean, editing?: string): readonly T[] {
  return onlyProblems ? points.filter(p => problems.has(p.key) || p.key === editing) : points;
}

/**
 * A ticked node's point. Its ID is known at once; the point is made when a row of the table or Add
 * asks for it, as a tick on a folder can take 200 000 points and the table shows 100.
 */
export class TickedPoint {
  readonly editable = true;
  readonly id: string;
  private made?: { base: Config; point: Config; kind: PointKind };

  constructor(
    private readonly index: NamespaceIndex,
    readonly key: string,
    proposedId: string,
    private readonly givenId: string | undefined,
    private readonly chosen: PointKind | undefined
  ) {
    this.id = givenId ?? proposedId;
  }

  get base(): Config {
    return this.make().base;
  }

  get point(): Config {
    return this.make().point;
  }

  get kind(): PointKind {
    return this.make().kind;
  }

  private make(): { base: Config; point: Config; kind: PointKind } {
    if (!this.made) {
      const proposed = proposedPoint(this.index, this.key)!;
      const base = applyChange(proposed, { id: this.givenId });
      const kind = this.chosen ?? suggestForPoint(proposed);
      this.made = { base, point: withKind(base, kind), kind };
    }
    return this.made;
  }
}

/** A new point with its address in another table's numbering, made when its row shows. */
export class MovedPoint {
  private moved?: Config;

  constructor(
    private readonly of: { key: string; base: Config; point: Config; kind?: PointKind; editable: boolean },
    private readonly from: readonly string[],
    private readonly to: string[]
  ) {}

  get key(): string {
    return this.of.key;
  }

  get base(): Config {
    return this.of.base;
  }

  get kind(): PointKind | undefined {
    return this.of.kind;
  }

  get editable(): boolean {
    return this.of.editable;
  }

  get point(): Config {
    return (this.moved ??= translatePoint(this.of.point, this.from, this.to));
  }
}
