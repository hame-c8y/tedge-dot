import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { PROTOCOL_IDS, SCHEMA, protocolInfo } from '../generated/config-builder';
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
