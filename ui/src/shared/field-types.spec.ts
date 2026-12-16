import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { PROTOCOL_IDS, SCHEMA, protocolInfo } from '../generated/config-builder';
import librarySchema from '../generated/point-library.schema.json';
import { shapeFields } from './form-model';

const drawers = ['connectors/drawers', 'connectors/points'].flatMap(dir => readdirSync(join(__dirname, '..', dir)).map(f => readFileSync(join(__dirname, '..', dir, f), 'utf8')));

/* eslint-disable @typescript-eslint/no-explicit-any */
const resolved = (schema: any): any => (schema?.$ref ? resolved((SCHEMA as any).$defs[schema.$ref.split('/').pop()]) : schema);
const typesOf = (schema: any): string[] => {
  const s = resolved(schema);
  return s?.enum ? ['choice'] : [s, ...(s?.oneOf ?? s?.anyOf ?? [])].flatMap(t => resolved(t)?.type ?? []);
};
/** The types a field of a kind can write. */
const WRITES: Record<string, string[]> = { text: ['string'], choice: ['choice', 'string'], check: ['boolean'], toggle: ['boolean'], integer: ['integer'], number: ['number'], list: ['array'] };

function at(schema: any, keys: readonly string[]): any {
  return keys.reduce((s, key) => resolved(resolved(s)?.properties?.[key]), schema);
}

/** The schemas a template's path may stand for. */
function schemasOf(path: string): any[] {
  const keys = (text: string) => text.split('/').filter(Boolean);
  const [, base, rest = ''] = /^(?:(\w+)\(\)\s*\+\s*)?'?([^'()]*)'?$/.exec(path) ?? [];
  const tables: Record<string, any[]> = {
    device: [(SCHEMA as any).$defs.device],
    base: [(SCHEMA as any).$defs.complete_point, (SCHEMA as any).$defs.point],
    groupingPath: [(SCHEMA as any).$defs.grouping],
    address: PROTOCOL_IDS.map(p => protocolInfo(p).protocol_address),
  };
  if (base) {
    return (tables[base] ?? []).map(s => at(s, keys(rest))).filter(Boolean);
  }
  return rest ? [at(SCHEMA, keys(rest))].filter(Boolean) : [];
}

describe('the fields of the drawers', () => {
  it('write the type the schema asks for', () => {
    const fields = drawers.flatMap(text => [...text.matchAll(/<tdot-field\s(?:"[^"]*"|[^">])*>/g)].map(m => m[0]));
    const wrong: string[] = [];
    let checked = 0;
    for (const field of fields) {
      const path = /\spath="([^"]*)"/.exec(field)?.[1] ?? /\[path\]="([^"]*)"/.exec(field)?.[1] ?? '';
      const kind = /\skind="(\w+)"/.exec(field)?.[1] ?? 'text';
      for (const schema of schemasOf(path)) {
        const types = typesOf(schema);
        if (types.length) {
          checked++;
          if (!WRITES[kind].some(t => types.includes(t))) {
            wrong.push(`${path}: ${kind}, not ${types.join(' or ')}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(50);
    expect(schemasOf('/connector/point_library_path')).toHaveLength(1);
  });
});

/** The paths a template's `[path]` stands for: with every table it can point to, and either way of a condition. */
function pathsOf(expression: string): string[] {
  const tables = { device: ['/device/0'], base: ['/device/0/point/0'], address: ['/device/0/protocol_address'], groupingPath: ['/connector/grouping', '/connector/batch'] };
  const names = [...expression.matchAll(/(\w+)\(\)/g)].map(m => m[1]);
  const values = (name: string): unknown[] => (tables as Record<string, string[]>)[name] ?? [true, false];
  const choices = names.reduce<unknown[][]>((all, name) => all.flatMap(chosen => values(name).map(v => [...chosen, v])), [[]]);
  return choices.map(chosen => new Function(...names, `return ${expression}`)(...chosen.map(v => () => v)));
}

/** Whether the schema names every key of a path, the protocol's own tables by at least one protocol. */
function knows(path: string): boolean {
  const defs = (SCHEMA as any).$defs;
  const keys = path.split('/').slice(1);
  const within = (schema: any, rest: string[]): boolean => {
    const s = resolved(schema);
    return !rest.length || (s?.type === 'array' ? /^\d+$/.test(rest[0]) && within(s.items, rest.slice(1)) : !!s?.properties?.[rest[0]] && within(s.properties[rest[0]], rest.slice(1)));
  };
  const protocol = (table: 'protocol_address' | 'address' | 'connection', rest: string[]) => PROTOCOL_IDS.some(p => within((protocolInfo(p) as any)[table], rest));
  if (keys[0] === 'library') {
    return within((librarySchema as any).properties.library, keys.slice(1));
  }
  if (keys[0] === 'connection') {
    return protocol('connection', keys.slice(1));
  }
  if (keys[0] === 'device' && keys[2] === 'protocol_address') {
    return protocol('protocol_address', keys.slice(3));
  }
  if (keys[0] === 'device' && keys[2] === 'point') {
    return keys[4] === 'address' ? protocol('address', keys.slice(5)) : [defs.point, defs.complete_point].some(s => within(s, keys.slice(4)));
  }
  return within(SCHEMA, keys);
}

describe('the paths of the fields', () => {
  const fields = drawers.flatMap(text => [...text.matchAll(/<tdot-(?:field|libraries|durations?)\s(?:"[^"]*"|[^">])*>/g)].map(m => m[0]));
  const paths = fields.flatMap(field => {
    const fixed = /\spath="([^"]*)"/.exec(field)?.[1];
    const bound = /\[path\]="([^"]*)"/.exec(field)?.[1];
    return fixed !== undefined ? [fixed] : bound && /^[\w()+\s'/?:]*$/.test(bound) ? pathsOf(bound) : [];
  });

  it('are keys the schema has, so that a field never writes one tedge-dot refuses', () => {
    const other = [
      // group_by goes with [connector] batch alone, and by with grouping.
      '/connector/batch/by',
      '/connector/grouping/group_by',
      // tedge-dot reads it (connector-opcua/src/config.rs); the site's protocols.json leaves it out.
      '/connection/allow_deprecated_security',
    ];
    expect(paths.filter(path => !knows(path) && !other.includes(path))).toEqual([]);
    expect(paths.length).toBeGreaterThan(60);
    for (const path of ['/device/0/enabled', '/library/type', '/connector/batch/group_by', '/device/0/point/0/address/node_id', '/device/0/protocol_address/password_file']) {
      expect([path, paths.includes(path)]).toEqual([path, true]);
    }
  });

  it('would have told of a point separator for one device', () => {
    expect(knows('/connector/measurement/point_separator')).toBe(true);
    expect(knows('/device/0/measurement/point_separator')).toBe(false);
    expect(knows('/device/0/point/0/adress')).toBe(false);
  });
});

describe('the fields of a protocol table', () => {
  it('write the type the protocol\'s shape asks for, for every protocol', () => {
    const wrong = PROTOCOL_IDS.flatMap(protocol =>
      (['protocol_address', 'address', 'connection'] as const).flatMap(table => {
        const schema = (protocolInfo(protocol) as any)[table];
        return shapeFields(schema)
          .filter(f => !WRITES[f.kind].some(t => typesOf(at(schema, f.key.split('/'))).includes(t)))
          .map(f => `${protocol} ${table}.${f.key}: ${f.kind}`);
      })
    );
    expect(wrong).toEqual([]);
  });
});
