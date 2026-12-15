/**
 * The tree of Browse in a point's drawer: what a click picks in a namespace file. Only what fits
 * the point's access can be picked, methods for a `call_method` point and variables for any other,
 * and a node that gives several points, such as a structure, opens like a folder and lists them as
 * its fields (design.md "The point's drawer", Browse).
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import type { Config } from '../generated/config-builder';
import { type NamespaceIndex, type TreeRow, ancestors, matches, treeRows, visibleNodes, whyNoPoints } from './namespace-file';
import { isMethodPoint, matchTarget, nodeOfKey, pointKey } from './namespace-points';

export interface PickRow extends TreeRow {
  /** The point a click picks: the node's only one, or the field's. Without it, a click opens the row or does nothing. */
  key?: string;
  /** For a field of the node `id`: its name and data type. */
  field?: PickField;
  /** Why a variable or method can't be picked. */
  why?: string;
}

export interface PickField {
  key: string;
  name: string;
  datatype?: string;
}

/** What a search leaves: nodes with those above them, and fields by key. */
export interface PickSearch {
  nodes: ReadonlySet<string>;
  fields: ReadonlySet<string>;
}

/** The keys of the node's points that fit: method points for a method, the others for any other point. */
function fittingKeys(index: NamespaceIndex, id: string, method: boolean): string[] {
  return (index.byId.get(id)?.points ?? []).flatMap((point, n) => (isMethodPoint(point) === method ? [pointKey(id, n)] : []));
}

/** The fields a node lists to pick from, in the file's order; none for a node with one point or none. */
function fieldsOf(index: NamespaceIndex, id: string, method: boolean): PickField[] {
  const points: Config[] = index.byId.get(id)?.points ?? [];
  if (points.length < 2) {
    return [];
  }
  const keys = fittingKeys(index, id, method);
  return keys.length < 2
    ? []
    : points.flatMap((point, n) => {
        const key = pointKey(id, n);
        return keys.includes(key) ? [{ key, name: String(point['address']?.field ?? point['name'] ?? point['id']), datatype: point['datatype'] }] : [];
      });
}

/** Why the node can't be picked: its points don't fit the access, or it gives none. */
function whyNot(index: NamespaceIndex, id: string, method: boolean): string | undefined {
  const node = index.byId.get(id);
  if (!node) {
    return undefined;
  }
  if (!node.points?.length) {
    return whyNoPoints(node);
  }
  if (fittingKeys(index, id, method).length) {
    return undefined;
  }
  return method ? 'Not a method: access is call_method' : 'A method: needs access call_method';
}

/**
 * What `text` leaves of the tree, or undefined without a text: the nodes a search finds, and the
 * structures with a field of that name. A structure found by itself keeps all its fields, since
 * it can only be picked through them; any other keeps the fields found.
 */
export function pickSearch(index: NamespaceIndex, method: boolean, text: string): PickSearch | undefined {
  const visible = visibleNodes(index, { text });
  if (!visible) {
    return undefined;
  }
  const term = text.trim().toLowerCase();
  const nodes = new Set(visible);
  const fields = new Set<string>();
  for (const node of index.file.nodes) {
    const own = fieldsOf(index, node.id, method);
    const found = own.length && matches(index, node.id, { text }) ? own : own.filter(f => f.name.toLowerCase().includes(term));
    if (found.length) {
      [node.id, ...ancestors(index, node.id)].forEach(id => nodes.add(id));
      found.forEach(f => fields.add(f.key));
    }
  }
  return { nodes, fields };
}

/** Whether a search leaves the point `key` in the tree. */
export function leaves(index: NamespaceIndex, method: boolean, search: PickSearch | undefined, key: string): boolean {
  const id = nodeOfKey(key);
  return !search || (fieldsOf(index, id, method).length ? search.fields.has(key) : search.nodes.has(id));
}

/** The rows the tree shows, as `treeRows`, with the fields of an open structure before the nodes below it. */
export function pickRows(
  index: NamespaceIndex,
  method: boolean,
  expanded: ReadonlySet<string>,
  search?: PickSearch,
  collapsed: ReadonlySet<string> = new Set()
): PickRow[] {
  return treeRows(index, expanded, search?.nodes, collapsed).flatMap((row): PickRow[] => {
    const fields = fieldsOf(index, row.id, method).filter(f => !search || search.fields.has(f.key));
    if (!fields.length) {
      const keys = fittingKeys(index, row.id, method);
      return [{ ...row, key: keys.length === 1 ? keys[0] : undefined, why: whyNot(index, row.id, method) }];
    }
    const open = search ? !collapsed.has(row.id) : expanded.has(row.id);
    const below = fields.map(field => ({ id: row.id, depth: row.depth + 1, hasChildren: false, expanded: false, key: field.key, field }));
    return [{ ...row, hasChildren: true, expanded: open }, ...(open ? below : [])];
  });
}

/**
 * The key of the node or field a point has now, when the file holds it. `namespaces` is the table
 * the point's address is numbered in; without one, the numbers are the server's.
 */
export function currentKey(index: NamespaceIndex, point: Config | undefined, namespaces: readonly string[] | undefined): string | undefined {
  const match = point && matchTarget(index, { points: [point], namespaces: namespaces && [...namespaces] });
  return match?.existing.keys().next().value;
}
