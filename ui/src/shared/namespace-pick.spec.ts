import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type NamespaceFile, checkNamespaceFile, indexNamespace } from './namespace-file';
import { type PickRow, currentKey, leaves, pickRows, pickSearch } from './namespace-pick';
import { pointKey } from './namespace-points';

const VECTORS = join(__dirname, '../../../doc/contract/test-vectors/namespace-file/valid');
const vector = (name: string): NamespaceFile => JSON.parse(readFileSync(join(VECTORS, name), 'utf8'));

const L = 'nsu=urn:acme:line;s=Line1';
const TEMP = pointKey(`${L}.Temperature`, 0);
const CURRENT = pointKey(`${L}.Motor`, 0);
const VOLTAGE = pointKey(`${L}.Motor`, 1);
const RESET = pointKey(`${L}.Reset`, 0);

/** Line1 with Temperature, Motor (a structure with Current and Voltage, and a Serial below it), Reset (a method) and Curve (an array). */
const minimal = vector('minimal.json');
const index = indexNamespace(
  checkNamespaceFile({
    ...minimal,
    nodes: [
      ...minimal.nodes,
      vector('structure.json').nodes[2],
      { id: `${L}.Motor.Serial`, parent: `${L}.Motor`, browse_name: 'Serial', display_name: 'Serial', node_class: 'Variable', datatype: 'String', points: [{ id: 'serial', datatype: 'string', address: { node_id: 'ns=2;s=Line1.Motor.Serial' } }] },
      vector('method.json').nodes[2],
      { id: `${L}.Curve`, parent: L, browse_name: 'Curve', display_name: 'Curve', node_class: 'Variable', datatype: 'Double', skipped: 'array of any length' },
    ],
  })
);
const OPEN = new Set(['i=85', L]);
const nameOf = (row: PickRow) => row.field?.name ?? index.byId.get(row.id)!.display_name;
const find = (rows: PickRow[], name: string) => rows.find(r => nameOf(r) === name)!;
const names = (rows: PickRow[]) => rows.map(nameOf);

describe('what Browse offers', () => {
  it('picks variables for a point that reads a value, and says why not a method', () => {
    const rows = pickRows(index, false, OPEN);
    expect(find(rows, 'Temperature')).toMatchObject({ key: TEMP, why: undefined });
    expect(find(rows, 'Reset')).toMatchObject({ key: undefined, why: 'A method: needs access call_method' });
    expect(find(rows, 'Curve')).toMatchObject({ key: undefined, why: 'array of any length' });
    expect(find(rows, 'Line1')).toMatchObject({ key: undefined, why: undefined, hasChildren: true });
  });

  it('picks only methods for a method point', () => {
    const rows = pickRows(index, true, new Set([...OPEN, `${L}.Motor`]));
    expect(find(rows, 'Reset')).toMatchObject({ key: RESET, why: undefined });
    expect(find(rows, 'Temperature')).toMatchObject({ key: undefined, why: 'Not a method: access is call_method' });
    // A structure lists no fields then; what is below it still shows.
    expect(find(rows, 'Motor')).toMatchObject({ key: undefined, why: 'Not a method: access is call_method', hasChildren: true });
    expect(names(rows)).toEqual(['Objects', 'Line1', 'Curve', 'Motor', 'Serial', 'Reset', 'Temperature']);
  });
});

describe('the fields of a structure', () => {
  it('opens like a folder, with its fields before the nodes below it', () => {
    const closed = find(pickRows(index, false, OPEN), 'Motor');
    expect(closed).toMatchObject({ hasChildren: true, expanded: false });
    expect([closed.key, closed.why]).toEqual([undefined, undefined]);
    const rows = pickRows(index, false, new Set([...OPEN, `${L}.Motor`]));
    expect(names(rows)).toEqual(['Objects', 'Line1', 'Curve', 'Motor', 'Current', 'Voltage', 'Serial', 'Reset', 'Temperature']);
    expect(find(rows, 'Motor').expanded).toBe(true);
    expect(find(rows, 'Voltage')).toMatchObject({ key: VOLTAGE, depth: find(rows, 'Motor').depth + 1, hasChildren: false, field: { datatype: 'float64' } });
  });

  it('opens a structure with nothing below it', () => {
    const flat = indexNamespace(checkNamespaceFile({ ...minimal, nodes: [...minimal.nodes, vector('structure.json').nodes[2]] }));
    expect(pickRows(flat, false, OPEN).find(r => r.id === `${L}.Motor`)).toMatchObject({ hasChildren: true, expanded: false });
    expect(pickRows(flat, false, new Set([...OPEN, `${L}.Motor`])).filter(r => r.field)).toHaveLength(2);
  });
});

describe('searching in Browse', () => {
  const rowsFor = (text: string, method = false, collapsed = new Set<string>()) => pickRows(index, method, OPEN, pickSearch(index, method, text), collapsed);

  it('leaves the tree as it is without a text', () => {
    expect(pickSearch(index, false, ' ')).toBeUndefined();
    expect(leaves(index, false, undefined, CURRENT)).toBe(true);
  });

  it('finds a field by its name, with the structure open', () => {
    expect(names(rowsFor('volt'))).toEqual(['Objects', 'Line1', 'Motor', 'Voltage']);
    expect(names(rowsFor('volt', false, new Set([`${L}.Motor`])))).toEqual(['Objects', 'Line1', 'Motor']);
  });

  it('keeps all fields of a structure found by its own name', () => {
    expect(names(rowsFor('motor'))).toEqual(['Objects', 'Line1', 'Motor', 'Current', 'Voltage', 'Serial']);
  });

  it('finds no fields for a method point', () => {
    expect(rowsFor('volt', true)).toEqual([]);
  });

  it('tells which picks it hides', () => {
    const search = pickSearch(index, false, 'volt');
    expect(leaves(index, false, search, VOLTAGE)).toBe(true);
    expect(leaves(index, false, search, CURRENT)).toBe(false);
    expect(leaves(index, false, search, TEMP)).toBe(false);
  });
});

describe('what the point has now', () => {
  const field = (node_id: string) => ({ id: 'v', address: { node_id, field: 'Voltage' } });

  it('is a field, a node or a method', () => {
    expect(currentKey(index, field('ns=2;s=Line1.Motor'), undefined)).toBe(VOLTAGE);
    expect(currentKey(index, index.byId.get(`${L}.Temperature`)!.points![0], undefined)).toBe(TEMP);
    expect(currentKey(index, index.byId.get(`${L}.Reset`)!.points![0], undefined)).toBe(RESET);
  });

  it('is found by namespace, not by its number', () => {
    const table = ['http://opcfoundation.org/UA/', 'urn:other', 'urn:third', 'urn:acme:line'];
    expect(currentKey(index, field('ns=3;s=Line1.Motor'), table)).toBe(VOLTAGE);
    expect(currentKey(index, field('ns=2;s=Line1.Motor'), table)).toBeUndefined();
  });

  it('is nothing for a new point or a node the file lacks', () => {
    expect(currentKey(index, undefined, undefined)).toBeUndefined();
    expect(currentKey(index, { id: 'new' }, undefined)).toBeUndefined();
    expect(currentKey(index, field('ns=2;s=Elsewhere'), undefined)).toBeUndefined();
  });
});
