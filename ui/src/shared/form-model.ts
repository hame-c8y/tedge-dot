/**
 * The form view's logic, kept out of the component so it can be tested on its own.
 *
 * The form edits the parsed connector file with the docs site's config builder model
 * (src/generated/config-builder.ts) and writes it back with the builder's `emitToml`. That layout
 * has no comments, so a file whose text is not already in it loses its comments and formatting
 * on the first form edit: `rewriteChanges` tells the editor when to ask first.
 */
import { emitToml, parseToml, protocolInfo, setAt, type Config } from '../generated/config-builder';

/** How the form edits a value. */
export type FieldKind = 'text' | 'integer' | 'number' | 'choice' | 'check' | 'list';

export interface ShapeField {
  /** The key, or for a field of a table in the table its path there, such as `auth/method`. */
  key: string;
  /** For a field of a table in the table: its name with the table's, such as Auth method. */
  label?: string;
  kind: FieldKind;
  /** For a list that the protocol also takes as one text: a single entry is written as text. */
  single?: boolean;
  options?: readonly string[];
  /** A word shown after an option, such as "deprecated". */
  notes?: Readonly<Record<string, string>>;
  placeholder?: string;
  /** A short note under the field, such as what an empty field means. */
  hint?: string;
}

/** A field of a protocol table offered as a choice, with what an empty field means. */
export type FieldChoice = Pick<ShapeField, 'options' | 'notes' | 'hint'>;

/**
 * The `protocol_address` keys of each protocol that the form keeps in a device's collapsed
 * settings: options most devices leave alone. The others are always shown.
 */
export const ADDRESS_OPTIONS: Readonly<Record<string, readonly string[]>> = {
  opcua: [
    'password_file',
    'user_certificate',
    'user_private_key',
    'allow_plaintext_password',
    'allow_deprecated_security',
    'trust_any_server_certificate',
  ],
};

/** The key of `protocol_address` that says where a device is: without it, no connector can reach the device. */
export function connectionKey(protocol: string, transport?: unknown): string | undefined {
  const keys: Record<string, string> = {
    opcua: 'endpoint',
    modbus: transport === 'rtu' ? 'serial_port' : 'host',
    snmp: 'host',
    canbus: 'interface',
    canopen: 'node_id',
    profibus: 'station_address',
    'aveva-pi': 'base_url',
  };
  return keys[protocol];
}

/** Where a device connects, in a few characters, from its `protocol_address`. */
export function addressSummary(protocol: string, address: unknown): string | undefined {
  if (!address || typeof address !== 'object' || Array.isArray(address)) {
    return undefined;
  }
  const a = address as Config;
  const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : undefined);
  const hostPort = (host: unknown, port: unknown) => (text(host) ? (text(port) ? `${text(host)}:${text(port)}` : text(host)) : undefined);
  switch (protocol) {
    case 'opcua':
      return text(a['endpoint']);
    case 'modbus': {
      const where = a['transport'] === 'rtu' ? text(a['serial_port']) : hostPort(a['host'], a['port']);
      return where && text(a['unit_id']) ? `${where}, unit ${text(a['unit_id'])}` : where;
    }
    case 'snmp':
      return hostPort(a['host'], a['port']);
    case 'canbus':
      return text(a['interface']);
    case 'canopen':
      return text(a['node_id']) && `node ${text(a['node_id'])}`;
    case 'profibus':
      return text(a['station_address']) && `station ${text(a['station_address'])}`;
    case 'aveva-pi':
      return text(a['base_url']);
    default:
      return undefined;
  }
}

/**
 * The fields of a protocol table (`protocol_address`, a point's `address`, `[connection]`) from
 * the builder's protocol shape, in the shape's order. A table in the table gives its own fields, or
 * none when the shape doesn't say what it holds (`tableKeys` names those).
 */
export function shapeFields(schema: any): ShapeField[] {
  return Object.entries<any>(schema?.properties ?? {}).flatMap(([key, s]): ShapeField[] => {
    if (s?.type === 'object') {
      return shapeFields(s).map(f => ({ ...f, key: `${key}/${f.key}`, label: labelOf(`${key}_${f.key}`) }));
    }
    if (Array.isArray(s?.enum)) {
      return [{ key, kind: 'choice', options: s.enum.map(String) }];
    }
    if (s?.type === 'boolean') {
      return [{ key, kind: 'check' }];
    }
    const placeholder = exampleIn(s?.description);
    const types: unknown[] = [s, ...(s?.oneOf ?? s?.anyOf ?? [])].map(t => t?.type);
    if (types.includes('array')) {
      return [{ key, kind: 'list', single: types.includes('string'), placeholder }];
    }
    const kind: FieldKind = s?.type === 'integer' || s?.type === 'number' ? s.type : 'text';
    return [{ key, kind, placeholder }];
  });
}

/** The keys of a protocol table that hold a table, whose own error no field shows. */
export function tableKeys(schema: any): string[] {
  return Object.entries<any>(schema?.properties ?? {}).filter(([, s]) => s?.type === 'object').map(([key]) => key);
}

/** The keys a table holds that none of `fields` covers, those of a table in it as `auth.realm`. */
export function keysWithoutField(table: unknown, fields: readonly string[]): string[] {
  const top = new Set(fields.map(f => f.split('/')[0]));
  const inner = [...top].flatMap(key => {
    const own = fields.filter(f => f.startsWith(`${key}/`)).map(f => f.slice(key.length + 1));
    return own.length ? extraKeys((table as Config | undefined)?.[key], own).map(k => `${key}.${k}`) : [];
  });
  return [...extraKeys(table, [...top]), ...inner];
}

/**
 * The example a description gives after "e.g.", without the sentence's closing punctuation:
 * "RTU: e.g. /dev/ttyRS485." gives "/dev/ttyRS485". The field shows it after its own "e.g.";
 * a description without an example gives none (the field's help shows the description).
 */
export function exampleIn(description: unknown): string | undefined {
  const m = typeof description === 'string' ? /\be\.g\.\s+(\S+)/.exec(description) : null;
  return m ? m[1].replace(/[.,;:)]+$/, '') || undefined : undefined;
}

/** The keys of a table that the form has no field for, in the table's order. */
export function extraKeys(table: unknown, known: readonly string[]): string[] {
  if (!table || typeof table !== 'object' || Array.isArray(table)) {
    return [];
  }
  return Object.keys(table).filter(k => !known.includes(k));
}

/** Whether a form edit would change more than the edited value: comments or layout would go. */
export function rewriteChanges(text: string): boolean {
  return emitToml(parseToml(text)) !== text;
}

/** The lines of a TOML text that hold a comment, whole-line or after a value. */
export function commentLines(text: string): number {
  let count = 0;
  let multiline: '"""' | "'''" | undefined;
  for (const line of text.split('\n')) {
    let i = 0;
    let commented = false;
    while (i < line.length) {
      if (multiline) {
        const end = line.indexOf(multiline, i);
        if (end < 0) {
          break;
        }
        i = end + 3;
        multiline = undefined;
        continue;
      }
      const rest = line.slice(i);
      if (rest.startsWith('"""') || rest.startsWith("'''")) {
        multiline = rest.slice(0, 3) as '"""' | "'''";
        i += 3;
        continue;
      }
      const c = line[i];
      if (c === '#') {
        commented = true;
        break;
      }
      if (c === '"' || c === "'") {
        // A one-line string: skip to its end; a basic string may escape its quote.
        i++;
        while (i < line.length && line[i] !== c) {
          i += c === '"' && line[i] === '\\' ? 2 : 1;
        }
      }
      i++;
    }
    if (commented) {
      count++;
    }
  }
  return count;
}

/** `base`, or `base_2`, `base_3`, ... when `base` is taken. */
export function uniqueId(base: string, taken: readonly unknown[]): string {
  if (!taken.includes(base)) {
    return base;
  }
  let n = 2;
  while (taken.includes(`${base}_${n}`)) {
    n++;
  }
  return `${base}_${n}`;
}

/** A comma-separated list as its items, without blanks. */
export function splitList(text: string): string[] {
  return text
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

const devicesOf = (config: Config): Config[] => (Array.isArray(config.device) ? config.device : []);
const pointsOf = (device: Config | undefined): Config[] => (Array.isArray(device?.point) ? device.point : []);

/** A new device from the protocol's template, named after the template with the next number. */
export function addDevice(config: Config): Config {
  const template = structuredClone(protocolInfo(config.connector?.protocol ?? '').newDevice);
  const devices = devicesOf(config);
  const stem = String(template.name ?? 'device').replace(/\d+$/, '');
  const name = uniqueId(`${stem}${devices.length + 1}`, devices.map(d => d.name));
  return setAt(config, `/device/${devices.length}`, { ...template, name });
}

/** A new point on device `d`, from the protocol's template, with an id no other point there has. */
export function addPoint(config: Config, d: number): Config {
  const template = structuredClone(protocolInfo(config.connector?.protocol ?? '').newPoint);
  const points = pointsOf(devicesOf(config)[d]);
  const id = uniqueId(String(template.id ?? 'point'), points.map(p => p.id));
  return setAt(config, `/device/${d}/point/${points.length}`, { ...template, id });
}

/** A new point at the end of a point library, from its protocol's template, with a new id. */
export function addLibraryPoint(library: Config): Config {
  const template = structuredClone(protocolInfo(library.library?.protocol ?? '').newPoint);
  const points = Array.isArray(library.point) ? library.point : [];
  const id = uniqueId(String(template.id ?? 'point'), points.map(p => p.id));
  return setAt(library, `/point/${points.length}`, { ...template, id });
}

export function removeLibraryPoint(library: Config, p: number): Config {
  return withList(library, 'point', (Array.isArray(library.point) ? library.point : []).filter((_, i) => i !== p));
}

/**
 * `table` with `key` set to `items`, or without `key` when no items are left: an empty array
 * would be written as `key = []` at the top of its table, where it says nothing.
 */
function withList(table: Config, key: string, items: Config[]): Config {
  const { [key]: _old, ...rest } = table;
  return items.length ? { ...rest, [key]: items } : rest;
}

/** A new point library of `protocol`: the [library] table and one point from the template. */
export function newLibrary(protocol: string): Config {
  return addLibraryPoint({ library: { protocol }, point: [] });
}

/**
 * A point library on another protocol, by the rules of `switchProtocol`: points get the new
 * protocol's address template and data type, and OPC UA's namespaces go with OPC UA.
 */
export function switchLibraryProtocol(library: Config, protocol: string): Config {
  const old = library.library?.protocol ?? '';
  const switched = switchProtocol({ connector: { protocol: old }, device: [{ point: library.point ?? [] }] }, protocol);
  const { namespaces, ...table } = library.library ?? {};
  return {
    ...library,
    library: { ...table, protocol, ...(protocol === 'opcua' && namespaces !== undefined ? { namespaces } : {}) },
    point: switched.device[0].point,
  };
}

/**
 * The copy of a file after a protocol was chosen. A `file` that has none gets only the key: its
 * addresses are those of the protocol it lacks, so there is nothing to switch.
 */
export function withProtocol(kind: 'connector' | 'library', file: Config, copy: Config, protocol: string): Config {
  if (!file[kind]?.protocol) {
    return setAt(copy, `/${kind}/protocol`, protocol);
  }
  return kind === 'library' ? switchLibraryProtocol(copy, protocol) : switchProtocol(copy, protocol);
}

export function removeDevice(config: Config, d: number): Config {
  return withList(config, 'device', devicesOf(config).filter((_, i) => i !== d));
}

export function removePoint(config: Config, d: number, p: number): Config {
  const devices = devicesOf(config);
  const device = withList(devices[d] ?? {}, 'point', pointsOf(devices[d]).filter((_, i) => i !== p));
  return { ...config, device: devices.map((dev, i) => (i === d ? device : dev)) };
}

/**
 * `value` with its default part replaced: a name made from the old protocol's default (`opc1`,
 * `temperature_2`) is made from the new one's (`plc1`, `uptime_2`), keeping the number. Anything
 * else was chosen by the user and stays.
 */
function renamedDefault(value: unknown, from: unknown, to: unknown, pattern: (stem: string) => RegExp): unknown {
  if (typeof value !== 'string' || typeof from !== 'string' || typeof to !== 'string') {
    return value;
  }
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = pattern(escape(from)).exec(value);
  return m ? `${to}${m[1] ?? ''}` : value;
}

/** Each value renamed by `rename`, with a suffix where that would repeat a value already used. */
function renamedAll(values: unknown[], rename: (value: unknown) => unknown): unknown[] {
  const taken: unknown[] = [];
  return values.map(value => {
    const next = rename(value);
    const unique = next !== value && typeof next === 'string' ? uniqueId(next, [...taken, ...values.filter(v => v !== value)]) : next;
    taken.push(unique);
    return unique;
  });
}

/**
 * The configuration on another protocol: every device and point gets the new protocol's address
 * template and the template's data type (an address and its data type belong together, as the
 * register count of a Modbus value shows), the protocol's own tables and keys go, and policies
 * stay. Names that were the old protocol's defaults become the new one's: the service name, device
 * names such as `opc1`, and point ids such as `temperature`; names the user chose stay.
 */
export function switchProtocol(config: Config, protocol: string): Config {
  const info = protocolInfo(protocol);
  const old = config.connector?.protocol ?? '';
  const oldInfo = protocolInfo(old);
  const stem = (template: Config) => String(template?.name ?? '').replace(/\d+$/, '');
  const deviceNames = renamedAll(devicesOf(config).map(d => d.name), name =>
    renamedDefault(name, stem(oldInfo.newDevice), stem(info.newDevice), from => new RegExp(`^${from}(\\d+)$`))
  );
  const pointIds = (device: Config) =>
    renamedAll(pointsOf(device).map(p => p.id), id =>
      renamedDefault(id, oldInfo.newPoint?.id, info.newPoint?.id, from => new RegExp(`^${from}(_\\d+)?$`))
    );
  const { sampling_interval, ...connector } = config.connector ?? {};
  const serviceName =
    connector.service_name === undefined || connector.service_name === `tedge-dot-${old}`
      ? `tedge-dot-${protocol}`
      : connector.service_name;
  const next: Config = {
    ...config,
    connector: {
      ...connector,
      protocol,
      service_name: serviceName,
      ...(protocol === 'opcua' && sampling_interval !== undefined ? { sampling_interval } : {}),
    },
    device: devicesOf(config).map((device, d) => {
      const ids = pointIds(device);
      return {
        ...device,
        ...(device.name !== undefined ? { name: deviceNames[d] } : {}),
        protocol_address: structuredClone(info.newDevice.protocol_address),
        point: pointsOf(device).map((point, p) => {
          const { address, subscribe, sampling_interval: pointSampling, datatype, ...rest } = point;
          return {
            ...rest,
            ...(point.id !== undefined ? { id: ids[p] } : {}),
            ...(info.newPoint.datatype !== undefined ? { datatype: info.newPoint.datatype } : datatype !== undefined ? { datatype } : {}),
            ...(protocol === 'opcua' && pointSampling !== undefined ? { sampling_interval: pointSampling } : {}),
            ...(protocol === 'opcua' && subscribe !== undefined ? { subscribe } : {}),
            address: structuredClone(info.newPoint.address),
          };
        }),
      };
    }),
  };
  if (!Array.isArray(config.device)) {
    delete next['device'];
  }
  delete next['connection'];
  return next;
}

/**
 * Whether a point's value is pushed to the connector rather than polled: an OPC UA point it
 * subscribes to (`subscribe` not false), an SNMP trap or varbind point (`address.trap` set, SNMP
 * connector spec §3.3) and every CAN bus point, whose value arrives in its frame (CAN bus spec §5).
 */
export function isPushed(protocol: string, point: Config): boolean {
  if (protocol === 'opcua') {
    return point?.subscribe !== false;
  }
  if (protocol === 'snmp') {
    const trap = point?.address?.trap;
    return trap !== undefined && trap !== null && trap !== '';
  }
  return protocol === 'canbus';
}

/** A collapsed point at a glance: datatype, unit, how it is read, and the policies it sets itself. */
export function pointSummary(config: Config, device: Config, point: Config): string {
  const parts: string[] = [point.datatype, point.unit].filter(Boolean).map(String);
  const protocol = config.connector?.protocol ?? config.library?.protocol ?? '';
  const interval = point.poll_interval ?? device?.poll_interval;
  if (isPushed(protocol, point)) {
    parts.push(`subscribed${point.sampling_interval ? ` ${point.sampling_interval}` : ''}`);
  } else {
    parts.push(interval ? `polled ${interval}` : 'polled');
  }
  if (point.report) {
    parts.push('own report');
  }
  if (point.grouping || point.batch) {
    parts.push('own grouping');
  }
  return parts.join(' · ');
}

/** Labels that sentence case gets wrong: acronyms, units, and terms with their own spelling. */
const LABELS: Record<string, string> = {
  id: 'ID',
  node_id: 'Node ID',
  unit_id: 'Unit ID',
  web_id: 'Web ID',
  oid: 'OID',
  tls: 'TLS',
  tls_ca_file: 'TLS CA file',
  tls_insecure_skip_verify: 'Skip TLS certificate check',
  dbc_file: 'DBC file',
  af_database: 'AF database',
  application_uri: 'Application URI',
  base_url: 'Base URL',
  connect_timeout_s: 'Connect timeout (s)',
  request_timeout_s: 'Request timeout (s)',
  baudrate: 'Baud rate',
  databits: 'Data bits',
  stopbits: 'Stop bits',
  datatype: 'Data type',
  mqtt: 'MQTT',
  max_inflight: 'Max. requests in flight',
  max_inflight_total: 'Max. requests in flight, total',
};

/** A TOML key as a form label, in sentence case: `poll_interval` is "Poll interval". */
export function labelOf(key: string): string {
  const known = LABELS[key];
  if (known) {
    return known;
  }
  const words = key.replace(/[_.]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A list as its field shows it, comma-separated; one text is a list of one. */
export function listText(value: unknown): string {
  return Array.isArray(value) ? value.join(', ') : displayValue(value);
}

/** What a list field writes: nothing when empty, and one entry as text where the key takes that (`single`). */
export function listValue(text: string, single = false): string[] | string | undefined {
  const items = splitList(text);
  return single && items.length === 1 ? items[0] : items.length ? items : undefined;
}

/** A value as a text field shows it: nothing for no value, JSON for tables and arrays. */
export function displayValue(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
