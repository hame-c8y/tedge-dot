/**
 * What an address must name, by protocol, as both connectors ask for it when they load a file
 * (impl/c/connectors and impl/rust/crates/connector-*): one incomplete address and they refuse the
 * whole file. The schema only asks for an address, whatever is in it.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { METHOD_ADDRESS_KEYS, type Config } from '../generated/config-builder';
import { Findings } from './findings';
import { isTable, isUnsure, problemAt, tablesOf } from './grouping-check';
import { type LibraryCatalog } from './libraries';
import { isMethod } from './point-meta';
import { type PointRow, deviceRows, libraryRows } from './points-model';
import { type FieldProblem } from './validation';

interface AddressForms {
  /** The ways to name what the point reads, each with the keys it needs. */
  forms: readonly (readonly string[])[];
  /** Only one of the ways counts: the connector refuses two, or leaves one unread. */
  exclusive?: 'refused' | 'unread';
  /** A key that is there has to have a value, also when another one names the point. */
  filled?: boolean;
}

const FORMS: Record<string, AddressForms> = {
  modbus: { forms: [['table', 'address']] },
  opcua: { forms: [['node_id'], ['namespace', 'identifier']], exclusive: 'unread' },
  canbus: { forms: [['message_name', 'signal_name']] },
  canopen: { forms: [['index']] },
  profibus: { forms: [['direction', 'byte_offset']] },
  snmp: { forms: [['oid'], ['trap']], filled: true }, // a trap's `oid` is the varbind it reads
  'aveva-pi': { forms: [['tag'], ['path'], ['web_id']], exclusive: 'refused' },
};
const METHOD: AddressForms = { forms: [['object_id', 'method_id']] };
/** The schema's words for a key that isn't there. */
const MISSING = 'is required';

/** What is wrong with an address: at its key, and for a point of a library in words about the point. */
export interface AddressFault {
  key: string;
  message: string;
  ofPoint: string;
}

const isEmpty = (value: unknown): boolean => value === '' || (Array.isArray(value) && !value.length);
/** Whether the address has a value for the key. A text identifier of OPC UA can be empty, its node ID can't. */
const isGiven = (address: Config, key: string): boolean => address[key] !== undefined && (key === 'identifier' || !isEmpty(address[key]));
/** "tag, path, and web_id". */
const listed = (keys: readonly string[], word: 'and' | 'or'): string =>
  keys.length < 3 ? keys.join(` ${word} `) : `${keys.slice(0, -1).join(', ')}, ${word} ${keys.at(-1)}`;

/** The keys that name what a point reads, in any of the ways. */
export function namingKeys(protocol: string): string[] {
  return (FORMS[protocol]?.forms ?? []).flat();
}

/** The keys of the ways to address a point that `key` is not part of, where only one way counts. */
export function otherForms(protocol: string, key: string): string[] {
  const { forms, exclusive } = FORMS[protocol] ?? { forms: [] };
  return exclusive && forms.some(form => form.includes(key)) ? forms.filter(form => !form.includes(key)).flat() : [];
}

/** What an address lacks, or has too much of, by key. The way that was begun counts, else the first. */
export function addressFaults(protocol: string, address: Config, method = false): AddressFault[] {
  const rule = method ? (protocol === 'opcua' ? METHOD : undefined) : FORMS[protocol];
  if (!rule) {
    return [];
  }
  const { forms, exclusive, filled } = rule;
  const given = forms.filter(form => form.some(key => isGiven(address, key)));
  if (exclusive === 'refused' && given.length > 1) {
    const one = `nly one of ${listed(forms.flat(), 'and')}`;
    return given.slice(1).map(([key]) => ({ key, message: `O${one}`, ofPoint: `can have o${one}` }));
  }
  if (forms.some(form => form.every(key => isGiven(address, key)))) {
    const empty = filled ? forms.flat().filter(key => isEmpty(address[key])) : [];
    return empty.map(key => ({ key, message: 'Value needed', ofPoint: `needs a value for address.${key}` }));
  }
  const form = given[0] ?? forms[0];
  const others = given.length || exclusive === 'unread' ? [] : forms.slice(1).flat();
  return form
    .filter(key => !isGiven(address, key))
    .map(key => ({ key, message: others.length ? `Required: ${listed([key, ...others], 'or')}` : 'Required', ofPoint: `needs address.${listed([key, ...others], 'or')}` }));
}

/**
 * The faults of a row's address; without any, the point needs all of it. `unsure`: a library that
 * isn't known can make the point a method.
 */
function faultsOf(protocol: string, row: PointRow, unsure: boolean): AddressFault[] {
  const address = row.point['address'] ?? {};
  if (!isTable(address)) {
    return []; // the schema reports one that is none
  }
  const likeMethod = METHOD_ADDRESS_KEYS.some(key => key in address);
  const method = isMethod(row.point);
  if (!method && likeMethod && protocol === 'opcua') {
    // Reported as it is: a method's address on a value.
    return unsure && row.own?.['access'] === undefined ? addressFaults(protocol, address, true) : [];
  }
  return addressFaults(protocol, address, method);
}

/**
 * The incomplete addresses of a connector file. A switched off device or point counts for nothing,
 * as in the connectors, which drop it first. An address counts as a whole, so one of the point's
 * own has to be complete. One that comes from a library shows at the point that patches it, where
 * an address of its own can complete it, else where the device names the library. `known` has the
 * problems found before: one place gets one problem.
 */
export function addressProblems(config: Config, catalog: LibraryCatalog | undefined, known: readonly FieldProblem[]): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  const protocol = String(config['connector']?.protocol ?? '');
  const reported = new Set(known.map(p => p.path));
  const found = new Findings();
  tablesOf(config['device']).forEach((device, d) => {
    if (!isTable(device) || device['enabled'] === false) {
      return;
    }
    const unsure = isUnsure(device, protocol, catalog);
    for (const row of deviceRows(config, d, catalog)) {
      if (row.disabled || (row.path && reported.has(`${row.path}/access`))) {
        continue;
      }
      const ofLibrary = row.own?.['address'] === undefined;
      const faults = faultsOf(protocol, row, unsure);
      if (row.point['address'] === undefined) {
        if (unsure) {
          continue; // With a library that isn't known, the address is most likely there.
        }
        // Asked for at its fields, where the point has some: a method gets its IDs from Browse.
        if (!row.path || !faults.length || isMethod(row.point)) {
          if (!reported.has(`${row.path}/address`)) {
            found.add(true, ...placed(config, d, row, 'address', MISSING, 'needs an address'));
          }
          continue;
        }
      }
      for (const { key, message, ofPoint } of faults) {
        if (!reported.has(`${row.path}/address/${key}`)) {
          found.add(!unsure || !ofLibrary, ...placed(config, d, row, `address/${key}`, message, ofPoint));
        }
      }
    }
  });
  return { fields: found.fields, warnings: found.warnings };
}

/** The schema's problems without those for a missing address whose fields have theirs (`asked`): one place gets one problem. */
export function besideAddressFields(known: readonly FieldProblem[], asked: readonly FieldProblem[]): FieldProblem[] {
  const addresses = new Set(asked.map(p => p.path.slice(0, p.path.lastIndexOf('/'))));
  return known.filter(p => p.message !== MISSING || !addresses.has(p.path));
}

/** The problem at the point's own field, or for an inherited point where the device names the library: one for each library. */
function placed(config: Config, d: number, row: PointRow, at: string, message: string, ofPoint: string): [FieldProblem, string] {
  if (row.path) {
    const path = `${row.path}/${at}`;
    return [problemAt(config, path, message), path];
  }
  const path = `/device/${d}/points_from`;
  return [problemAt(config, path, `point "${row.id}" of "${row.library}" ${ofPoint}`), `${path} ${row.library}`];
}

/**
 * The incomplete addresses of a point library. A point without an address is left alone: it can
 * patch a point of another library.
 */
export function libraryAddressProblems(config: Config, known: readonly FieldProblem[]): FieldProblem[] {
  const protocol = String(config['library']?.protocol ?? '');
  const reported = new Set(known.map(p => p.path));
  return libraryRows(config).flatMap(row =>
    row.disabled || row.point['address'] === undefined
      ? []
      : faultsOf(protocol, row, true)
          .map(({ key, message }) => problemAt(config, `${row.path}/address/${key}`, message))
          .filter(p => !reported.has(p.path))
  );
}
