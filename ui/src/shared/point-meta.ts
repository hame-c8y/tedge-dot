/**
 * What a point becomes in Cumulocity, read from and written to its `meta` as the flows read it:
 * the kinds the points table shows and the cards of the point drawer's In Cumulocity section.
 *
 * The source of truth is flows/README.md and the headers of the flows' main.js (ot-measurement,
 * ot-alarm, ot-event, ot-parameter-state), with contract §3.1 (access), §4 and §4.3 (the value a
 * point's samples carry after its map) and §5.2 (parameters and their set names, as
 * impl/rust/crates/sdk/src/descriptor.rs derives them). A write changes only the keys its card
 * sets: every other key of `meta`, of `meta.measurement`, of `meta.parameter` and of each alarm
 * and event table stays, and a table left without keys goes, an empty `meta` included.
 */
import { type Config } from '../generated/config-builder';

/** What a point becomes in Cumulocity; a point with none is Not sent. */
export type PointKind = 'measurement' | 'alarm' | 'event' | 'parameter' | 'method';

/** The kinds in the order the table's tags and filters show them. */
export const KIND_ORDER: readonly PointKind[] = ['measurement', 'alarm', 'event', 'parameter', 'method'];

/** What a point's samples carry as `value` (contract §5, `value_repr`). */
export type ValueKind = 'number' | 'boolean' | 'string';

const NUMBER_DATATYPES = ['int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64'];

/** The keys of `meta` the cards write. */
const CARD_META_KEYS = ['measurement', 'alarm', 'event', 'parameter'];

const isTable = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
const tableOf = (value: unknown): Config => (isTable(value) ? value : {});
const listOf = (value: unknown): unknown[] => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);
/** A non-empty string, else undefined: an empty field writes no key. */
const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined);
const metaOf = (point: Config | undefined): Config => tableOf(point?.['meta']);
/** `access` as the SDK parses it (connector.rs `Access::parse`): case-insensitive, `read` when absent. */
const accessOf = (point: Config | undefined): string => (typeof point?.['access'] === 'string' ? point['access'].toLowerCase() : 'read');

/** Whether the point is a method (`access = "call_method"`): called, never read or written. */
export function isMethod(point: Config | undefined): boolean {
  return accessOf(point) === 'call_method';
}

/** Whether the connector may write the point (`write` or `read_write`), which makes it a parameter by default (§5.2). */
export function isWritable(point: Config | undefined): boolean {
  const access = accessOf(point);
  return access === 'write' || access === 'read_write' || access === 'readwrite';
}

/** The point with `meta[key]` set, or removed for undefined; a `meta` left empty goes. */
function withMetaKey(point: Config, key: string, value: unknown): Config {
  const meta: Config = { ...metaOf(point) };
  if (value === undefined) {
    delete meta[key];
  } else {
    meta[key] = value;
  }
  const next: Config = { ...point };
  if (Object.keys(meta).length) {
    next['meta'] = meta;
  } else {
    delete next['meta'];
  }
  return next;
}

/**
 * `base` with each key of `updates` set, or removed when its update is undefined. A value the card
 * cannot show (`shows` false) stays when the card leaves its key empty, as the card never saw it.
 */
function patched(base: Config, updates: Record<string, unknown>, shows: (key: string, value: unknown) => boolean): Config {
  const next: Config = { ...base };
  for (const [key, value] of Object.entries(updates)) {
    if (value !== undefined) {
      next[key] = value;
    } else if (shows(key, base[key])) {
      delete next[key];
    }
  }
  return next;
}

/** A JSON-like value as text, whatever the order of its keys, to compare two values. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join(',')}]`;
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (isTable(value)) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

// --- the value and the kinds ------------------------------------------------------------------

function kindOfValue(value: unknown): ValueKind | undefined {
  switch (typeof value) {
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'string':
      return 'string';
    default:
      return undefined;
  }
}

/** A map's output type as map.rs `output_kind` reads it: `as`, else the first case's `to`, else `default`. */
function mapKind(map: unknown): ValueKind | undefined {
  if (!isTable(map) || !Object.keys(map).length) {
    return undefined; // `map = {}` is no map (§4.3)
  }
  if (map['as'] === 'number' || map['as'] === 'string') {
    return map['as'];
  }
  if (map['as'] === 'bool') {
    return 'boolean';
  }
  const first = Array.isArray(map['cases']) ? map['cases'][0] : undefined;
  return kindOfValue(isTable(first) ? first['to'] : undefined) ?? kindOfValue(map['default']);
}

/** The kind a datatype decodes to (§4), or the one the address implies without a datatype (§3.3). */
function datatypeKind(point: Config): ValueKind | undefined {
  const datatype = point['datatype'];
  if (datatype === 'bool') {
    return 'boolean';
  }
  if (datatype === 'string' || datatype === 'bytes') {
    return 'string';
  }
  if (NUMBER_DATATYPES.includes(datatype)) {
    return 'number';
  }
  if (datatype !== undefined) {
    return undefined;
  }
  const address = tableOf(point['address']);
  if (address['table'] === 'coil' || address['table'] === 'discrete_input') {
    return 'boolean'; // a Modbus coil or discrete input is a bool
  }
  if (typeof address['bit_offset'] === 'number') {
    // A PROFIBUS bit field: a bool, or a number for more than one bit.
    return typeof address['bit_count'] === 'number' && address['bit_count'] > 1 ? 'number' : 'boolean';
  }
  return undefined;
}

/**
 * What the point's samples carry as `value`: its value map's output type (§4.3), else its
 * datatype's (§4), else the one its address implies. Undefined when they carry none: a method, a
 * write-only point (never read, §3.1), a raw-mode point (§5.1) or a point without a known datatype.
 */
export function valueKind(point: Config): ValueKind | undefined {
  const access = accessOf(point);
  if (access === 'call_method' || access === 'write' || point['mode'] === 'raw') {
    return undefined;
  }
  return mapKind(point['map']) ?? datatypeKind(point);
}

/**
 * Whether the value can be a measurement: a number or boolean datatype, or a text with a value
 * map to numbers. The flows send booleans as 1 and 0 and skip text; a point the connector never
 * reads (write-only, a method) or reads raw has no value to send.
 */
export function measurable(point: Config): boolean {
  const kind = valueKind(point);
  return kind === 'number' || kind === 'boolean';
}

/** Why the Measurement card cannot be on, in a few words; undefined when it can. */
function measurementReason(point: Config): string | undefined {
  const access = accessOf(point);
  if (access === 'call_method') {
    return 'A method has no value';
  }
  if (access === 'write') {
    return 'Write-only points are not read';
  }
  if (point['mode'] === 'raw') {
    return 'Raw values are not measurements';
  }
  const kind = valueKind(point);
  if (kind === 'string') {
    return 'Text is not sent as a measurement';
  }
  return kind === undefined ? 'No data type' : undefined;
}

/** Whether `meta[key]` declares at least one alarm or event table. */
function declares(point: Config, key: 'alarm' | 'event'): boolean {
  return listOf(metaOf(point)[key]).some(isTable);
}

/**
 * The kinds a point has, in KIND_ORDER, by design.md's table "What a point becomes in
 * Cumulocity". A call_method point is only ['method']. No kinds is Not sent.
 */
export function kindsOf(point: Config): PointKind[] {
  if (isMethod(point)) {
    return ['method'];
  }
  const kinds: PointKind[] = [];
  if (measurementCard(point).on) {
    kinds.push('measurement');
  }
  if (declares(point, 'alarm')) {
    kinds.push('alarm');
  }
  if (declares(point, 'event')) {
    kinds.push('event');
  }
  if (parameterCard(point).on) {
    kinds.push('parameter');
  }
  return kinds;
}

// --- Measurement ------------------------------------------------------------------------------

/** The Measurement card: whether the point becomes a measurement, and the names it sets itself. */
export interface MeasurementCard {
  /** Whether the point becomes a measurement. */
  on: boolean;
  /** On or off only because of the point's value, with no meta.measurement. */
  implicit: boolean;
  /** Whether the card can be on at all (measurable). */
  available: boolean;
  type?: string;
  fragment?: string;
  series?: string;
  /** The deprecated meta.measurement.group: shown as the type and fragment it sets. */
  group?: string;
  /** Why the card cannot be on, such as "Text is not sent as a measurement"; undefined when available. */
  reason?: string;
}

const NAME_KEYS = ['type', 'fragment', 'series', 'group'] as const;
type NameKey = (typeof NAME_KEYS)[number];

/**
 * The Measurement card: on unless `meta.measurement = false` (a boolean: a string is not a
 * switch) or the value is not measurable. The names are the ones the point sets itself; `group`
 * is the deprecated name that the flows read as the type and fragment the point does not set.
 */
export function measurementCard(point: Config): MeasurementCard {
  const available = measurable(point);
  const value = metaOf(point)['measurement'];
  const names = tableOf(value);
  const card: MeasurementCard = { on: available && value !== false, implicit: value === undefined || value === null, available };
  for (const key of NAME_KEYS) {
    const name = textOf(names[key]);
    if (name !== undefined) {
      card[key] = name;
    }
  }
  const reason = measurementReason(point);
  if (reason) {
    card.reason = reason;
  }
  return card;
}

/**
 * The point with meta.measurement for `card`: off writes `false`; on removes `false`; names write
 * only the keys set; setting type or fragment removes group. A type or fragment counts as set when
 * it differs from the point's own: then both are written as the card shows them (the one not set
 * takes the group's name), so the flows still publish what they did under `group`. Other keys of
 * the table stay.
 */
export function withMeasurement(
  point: Config,
  card: { on: boolean; type?: string; fragment?: string; series?: string; group?: string }
): Config {
  if (!card.on) {
    return withMetaKey(point, 'measurement', false);
  }
  const value = metaOf(point)['measurement'];
  const names = tableOf(value);
  const want: Record<NameKey, string | undefined> = {
    type: textOf(card.type),
    fragment: textOf(card.fragment),
    series: textOf(card.series),
    group: textOf(card.group),
  };
  const setsAnew = (key: 'type' | 'fragment') => want[key] !== undefined && want[key] !== textOf(names[key]);
  if (want.group !== undefined && (setsAnew('type') || setsAnew('fragment'))) {
    want.type ??= want.group;
    want.fragment ??= want.group;
    want.group = undefined;
  }
  const next = patched(names, want, (_, name) => typeof name === 'string');
  if (Object.keys(next).length) {
    return withMetaKey(point, 'measurement', next);
  }
  // On without names is the default: no key, unless the point says so in its own way (`true`).
  return isTable(value) || value === false ? withMetaKey(point, 'measurement', undefined) : point;
}

// --- Alarm and Event --------------------------------------------------------------------------

/** When an alarm stands or an event is raised: one condition of the `when` table, as the cards edit it. */
export type Condition = (
  | { op: 'true' } // an alarm without `when` (while the value is true), an event `when = { equals = true }`
  | { op: 'above' | 'below'; value?: number; hysteresis?: number } // without a value: not entered yet
  | { op: 'equals' | 'not_equals'; values: (string | number | boolean)[] }
) & {
  /** Keys of the `when` table this condition does not cover, such as a second limit, kept. */
  extra?: Config;
};

/** One alarm of `meta.alarm`, as its card edits it. */
export interface AlarmSpec {
  type?: string;
  severity?: string;
  text?: string;
  when: Condition;
  /** keys of this alarm table no field covers, kept */
  extra?: Config;
  /** Why the flows skip this alarm, such as "Severity not valid"; read only, never written. */
  problem?: string;
  /** What the condition never or always does with the point's value; read only, never written. */
  warning?: string;
}

/** One event of `meta.event`, as its card edits it. */
export interface EventSpec {
  type?: string;
  text?: string;
  /** undefined: on every change */
  when?: Condition;
  /** true: an event for every reading, not only on a change. */
  every?: boolean;
  extra?: Config;
  /** Why the flows skip this event, such as "Condition not valid"; read only, never written. */
  problem?: string;
  /** What the condition never or always does with the point's value; read only, never written. */
  warning?: string;
}

/** The operators of a condition, in the order the cards offer them. */
const OPS: readonly Condition['op'][] = ['true', 'above', 'below', 'equals', 'not_equals'];

/** The operators a value can meet: the flows compare by type, so a number is never `true`. */
const OPS_OF: Readonly<Record<ValueKind, readonly Condition['op'][]>> = {
  boolean: ['true', 'equals', 'not_equals'],
  number: ['above', 'below', 'equals', 'not_equals'],
  string: ['equals', 'not_equals'],
};

/** The operators to offer for a value of `kind`, all when that isn't known, with the one the file has. */
export function conditionOps(kind: ValueKind | undefined, current?: Condition['op']): Condition['op'][] {
  return OPS.filter(op => !kind || OPS_OF[kind].includes(op) || op === current);
}

/** What a new alarm starts with: the first operator the value can meet, with nothing entered. */
export function startCondition(kind: ValueKind | undefined): Condition {
  return withOp(undefined, conditionOps(kind)[0]);
}

/** A condition with another operator, keeping the value where the operators share one. */
export function withOp(when: Condition | undefined, op: Condition['op']): Condition {
  if (op === 'true') {
    return { op };
  }
  if (op === 'above' || op === 'below') {
    const value = when && 'values' in when ? when.values.find(v => typeof v === 'number') : when && 'value' in when ? when.value : undefined;
    const hysteresis = when && 'hysteresis' in when ? when.hysteresis : undefined;
    return { op, ...(typeof value === 'number' ? { value } : {}), ...(hysteresis !== undefined ? { hysteresis } : {}) };
  }
  return { op, values: when && 'values' in when ? when.values : when && 'value' in when && when.value !== undefined ? [when.value] : [] };
}

/** Values typed as a list, each of the type the point's value has where it can be, as the flows compare by type. */
export function parseValues(text: string, kind?: ValueKind): (string | number | boolean)[] {
  return text
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
    .map(v => {
      if (kind !== 'number' && kind !== 'string' && (v === 'true' || v === 'false')) {
        return v === 'true';
      }
      return kind !== 'boolean' && kind !== 'string' && Number.isFinite(Number(v)) ? Number(v) : v;
    });
}

/** Whether the condition still needs its limit or values. */
export function needsValue(when: Condition | undefined): boolean {
  return when?.op === 'above' || when?.op === 'below'
    ? when.value === undefined || !Number.isFinite(when.value)
    : when?.op === 'equals' || when?.op === 'not_equals'
      ? !when.values.length
      : false;
}

/** What the field of a condition says while its limit or values are missing. */
export const VALUE_NEEDED = 'Value needed';

/** Whether one of the point's alarms still needs its limit or values. */
export function alarmNeedsValue(point: Config): boolean {
  return alarmsOf(point).some(a => needsValue(a.when));
}

/** The severities ot-alarm accepts, as written. */
export const ALARM_SEVERITIES: readonly string[] = ['critical', 'major', 'minor', 'warning'];

/** A value usable as one MQTT topic level, as the flows require of an alarm or event type. */
const isTopicLevel = (value: unknown): boolean => typeof value === 'string' && /^[^/+#]+$/.test(value);

/** What is left of `table` without `keys`, or undefined when nothing is. */
function without(table: Config, keys: readonly string[]): Config | undefined {
  const rest: Config = { ...table };
  for (const key of keys) {
    delete rest[key];
  }
  return Object.keys(rest).length ? rest : undefined;
}

/**
 * A `when` table as a condition, or undefined when it names none the flows know (ot-alarm
 * `conditionOf`): `equals` or `not_equals` with a value or a list, `above` or `below` with a
 * number, or with the empty text of a limit not entered yet. The flows raise while ANY of its
 * conditions holds; the first of these, in the flows' order, is the condition, and the other keys
 * stay in its `extra`.
 */
function readCondition(when: unknown): Condition | undefined {
  if (!isTable(when)) {
    return undefined;
  }
  for (const op of ['equals', 'not_equals'] as const) {
    if (when[op] !== undefined) {
      const extra = without(when, [op]);
      return { op, values: listOf(when[op]) as (string | number | boolean)[], ...(extra ? { extra } : {}) };
    }
  }
  for (const op of ['above', 'below'] as const) {
    const value = when[op];
    if (value === '' || (typeof value === 'number' && Number.isFinite(value))) {
      const hysteresis = typeof when['hysteresis'] === 'number' ? (when['hysteresis'] as number) : undefined;
      const extra = without(when, hysteresis === undefined ? [op] : [op, 'hysteresis']);
      return { op, ...(value === '' ? {} : { value }), ...(hysteresis !== undefined ? { hysteresis } : {}), ...(extra ? { extra } : {}) };
    }
  }
  return undefined;
}

/**
 * The `when` table of a condition, or undefined for none. An alarm's "while the value is true" is
 * no `when`; an event's is `equals = true` (raised when the value becomes true). `equals` and
 * `not_equals` write a single value when there is one, a list otherwise. A limit not entered yet is
 * written as an empty text, which the flows skip: the file keeps the operator, and its checks ask
 * for the value.
 */
function conditionTable(condition: Condition | undefined, event: boolean): Config | undefined {
  if (!condition) {
    return undefined;
  }
  const table: Config = {};
  switch (condition.op) {
    case 'true':
      if (!event) {
        return undefined;
      }
      table['equals'] = true;
      break;
    case 'above':
    case 'below':
      table[condition.op] = needsValue(condition) ? '' : condition.value;
      if (typeof condition.hysteresis === 'number' && Number.isFinite(condition.hysteresis)) {
        table['hysteresis'] = condition.hysteresis;
      }
      break;
    case 'equals':
    case 'not_equals':
      table[condition.op] = condition.values.length === 1 ? condition.values[0] : [...condition.values];
      break;
  }
  return withExtra(table, condition.extra);
}

/** `table` with the keys of `extra` it does not set itself. */
function withExtra(table: Config, extra: Config | undefined): Config {
  for (const [key, value] of Object.entries(extra ?? {})) {
    if (!(key in table) && value !== undefined) {
      table[key] = value;
    }
  }
  return table;
}

/** The alarm or event tables `meta[key]` declares: one table or a list of them. */
function entriesOf(point: Config, key: 'alarm' | 'event'): Config[] {
  return listOf(metaOf(point)[key]).filter(isTable);
}

function readAlarm(entry: Config): AlarmSpec {
  const spec: AlarmSpec = { when: { op: 'true' } };
  const extra: Config = {};
  for (const [key, value] of Object.entries(entry)) {
    const condition = key === 'when' ? readCondition(value) : undefined;
    if ((key === 'type' || key === 'severity' || key === 'text') && typeof value === 'string') {
      spec[key] = value;
    } else if (condition) {
      spec.when = condition;
    } else {
      extra[key] = value; // an unknown key, or a value no field can show (a `when` the flows cannot use)
    }
  }
  if (Object.keys(extra).length) {
    spec.extra = extra;
  }
  return spec;
}

/** `equals = true` alone is an event's "when the value becomes true", which writes it. */
const isTrue = (c: Condition): boolean => c.op === 'equals' && c.values.length === 1 && c.values[0] === true && !c.extra;

function readEvent(entry: Config): EventSpec {
  const spec: EventSpec = {};
  const extra: Config = {};
  for (const [key, value] of Object.entries(entry)) {
    const condition = key === 'when' ? readCondition(value) : undefined;
    if ((key === 'type' || key === 'text') && typeof value === 'string') {
      spec[key] = value;
    } else if (condition) {
      spec.when = isTrue(condition) ? { op: 'true' } : condition;
    } else if (key === 'every' && value === true) {
      spec.every = true;
    } else {
      extra[key] = value;
    }
  }
  if (Object.keys(extra).length) {
    spec.extra = extra;
  }
  return spec;
}

function alarmTable(spec: AlarmSpec): Config {
  const table: Config = {};
  for (const key of ['type', 'severity', 'text'] as const) {
    const value = textOf(spec[key]);
    if (value !== undefined) {
      table[key] = value;
    }
  }
  const when = conditionTable(spec.when, false);
  if (when) {
    table['when'] = when;
  }
  return withExtra(table, spec.extra);
}

function eventTable(spec: EventSpec): Config {
  const table: Config = {};
  for (const key of ['type', 'text'] as const) {
    const value = textOf(spec[key]);
    if (value !== undefined) {
      table[key] = value;
    }
  }
  const when = conditionTable(spec.when, true);
  if (when) {
    table['when'] = when;
  }
  if (spec.every === true) {
    table['every'] = true;
  }
  return withExtra(table, spec.extra);
}

/**
 * Why the flows skip an entry, as ot-alarm and ot-event check it: a type that is not one topic
 * level (default `<point>_alarm`), an unknown severity, a `when` with no condition they know.
 */
function entryProblem(entry: Config, defaultType: string, severity: boolean): string | undefined {
  if (!isTopicLevel(entry['type'] === undefined ? defaultType : entry['type'])) {
    return 'Type not valid';
  }
  if (severity && entry['severity'] !== undefined && !ALARM_SEVERITIES.includes(entry['severity'])) {
    return 'Severity not valid';
  }
  if (entry['when'] !== undefined && !readCondition(entry['when'])) {
    return 'Condition not valid';
  }
  return undefined;
}

const VALUE_TEXT: Readonly<Record<ValueKind, string>> = { number: 'a number', boolean: 'a boolean', string: 'text' };

/**
 * Whether a `when` table, or an alarm without one, can never hold for a value of `kind`, or always
 * does: the flows compare with `===` and take limits only for numbers (ot-alarm `evaluate`), so
 * `equals = "1"` never meets the number 1 and `not_equals = "1"` always does. Undefined when it
 * depends on the value, or the value's kind isn't known.
 */
function conditionWarning(when: unknown, kind: ValueKind | undefined): string | undefined {
  if (!kind || !isTable(when)) {
    return undefined;
  }
  const lists = (key: string) => listOf(when[key]).some(value => kindOfValue(value) === kind);
  if (when['not_equals'] !== undefined) {
    return lists('not_equals') ? undefined : `Always raised: the value is ${VALUE_TEXT[kind]}`;
  }
  const limited = kind === 'number' && (typeof when['above'] === 'number' || typeof when['below'] === 'number');
  return limited || lists('equals') ? undefined : `Never raised: the value is ${VALUE_TEXT[kind]}`;
}

/**
 * The specs of `meta[key]` with the problem of each entry: its own, or a type an earlier usable
 * entry of the point has, as the flows keep only the first declaration of a type. An entry without
 * one, whose condition has its value, gets the warning of a condition that never or always holds.
 */
function specsOf<S extends { when?: Condition; problem?: string; warning?: string }>(point: Config, key: 'alarm' | 'event', read: (entry: Config) => S): S[] {
  const id = String(point['id'] ?? '');
  const defaultType = `${id}_${key}`;
  const taken = new Set<string>();
  const kind = valueKind(point);
  return entriesOf(point, key).map(entry => {
    // A copy, so a spec's lists and tables are not the point's.
    const spec = read(structuredClone(entry));
    let problem = entryProblem(entry, defaultType, key === 'alarm');
    if (!problem) {
      const type = String(entry['type'] ?? defaultType);
      problem = taken.has(type) ? `Same type as another ${key}` : undefined;
      taken.add(type);
    }
    if (problem) {
      spec.problem = problem;
    } else if (!needsValue(spec.when)) {
      const warning = conditionWarning(entry['when'] ?? (key === 'alarm' ? { equals: true } : undefined), kind);
      if (warning) {
        spec.warning = warning;
      }
    }
    return spec;
  });
}

/** The alarms the point declares (a table or a list of tables), in order, each with its problem if the flows skip it. */
export function alarmsOf(point: Config): AlarmSpec[] {
  return specsOf(point, 'alarm', readAlarm);
}

/** The events the point declares (a table or a list of tables), in order, each with its problem if the flows skip it. */
export function eventsOf(point: Config): EventSpec[] {
  return specsOf(point, 'event', readEvent);
}

/** What the file's checks say about an alarm's or event's condition, at its path below the point. */
export interface ConditionFinding {
  path: string;
  message: string;
  /** A missing value is a problem; a condition that never or always holds, a warning. */
  blocks: boolean;
}

/** The conditions of the point's alarms and events that need a value, or never or always hold. */
export function conditionFindings(point: Config): ConditionFinding[] {
  const findings: ConditionFinding[] = [];
  for (const key of ['alarm', 'event'] as const) {
    const specs = key === 'alarm' ? alarmsOf(point) : eventsOf(point);
    const list = metaOf(point)[key];
    // A spec per table: where the list holds something else too, its index differs.
    const places = Array.isArray(list) ? list.flatMap((entry, i) => (isTable(entry) ? [`/meta/${key}/${i}`] : [])) : [`/meta/${key}`];
    specs.forEach((spec, i) => {
      if (needsValue(spec.when)) {
        findings.push({ path: `${places[i]}/when/${spec.when!.op}`, message: VALUE_NEEDED, blocks: true });
      } else if (spec.warning) {
        findings.push({ path: places[i], message: spec.warning, blocks: false });
      }
    });
  }
  return findings;
}

/**
 * The point with `meta[key]` holding `tables`. A table equal to one the point holds (read the
 * same) keeps that entry as written, so a list changes only where its specs did. None removes
 * the key, one writes a table (a list of one when the point holds a list), more a list.
 */
function withEntries(point: Config, key: 'alarm' | 'event', tables: Config[], readBack: (entry: Config) => Config): Config {
  const current = metaOf(point)[key];
  const originals = listOf(current).filter(isTable);
  const keys = originals.map(entry => canonical(readBack(entry)));
  const used = new Set<number>();
  const written = tables.map(table => {
    const want = canonical(table);
    const at = keys.findIndex((k, i) => !used.has(i) && k === want);
    if (at < 0) {
      return table;
    }
    used.add(at);
    return originals[at];
  });
  if (!written.length) {
    return withMetaKey(point, key, undefined);
  }
  return withMetaKey(point, key, written.length === 1 && !Array.isArray(current) ? written[0] : written);
}

/** 0 alarms removes meta.alarm, 1 writes a table, more write a list of tables; extra keys stay. */
export function withAlarms(point: Config, alarms: readonly AlarmSpec[]): Config {
  return withEntries(point, 'alarm', alarms.map(alarmTable), entry => alarmTable(readAlarm(entry)));
}

/** As withAlarms, for meta.event. */
export function withEvents(point: Config, events: readonly EventSpec[]): Config {
  return withEntries(point, 'event', events.map(eventTable), entry => eventTable(readEvent(entry)));
}

/** ot-alarm's defaults, for placeholders: type "<point>_alarm", severity "major", text "{point} is {value}". */
export function alarmDefaults(pointId: string): { type: string; severity: string; text: string } {
  return { type: `${pointId}_alarm`, severity: 'major', text: '{point} is {value}' };
}

/** ot-event's defaults: type "<point>_event", text "{point} changed to {value}", or "{point} is {value}" with a condition. */
export function eventDefaults(pointId: string, when?: Condition): { type: string; text: string } {
  return { type: `${pointId}_event`, text: when ? '{point} is {value}' : '{point} changed to {value}' };
}

// --- Parameter --------------------------------------------------------------------------------

/** The Parameter card: whether the point is a parameter, and the options that name its sets and key. */
export interface ParameterCard {
  on: boolean;
  /** On or off only because of `access`, with no meta.parameter. */
  implicit: boolean;
  writable: boolean;
  set?: string | string[];
  group?: string | string[];
  key?: string;
  fragment?: string;
}

/** Whether a `set` or `group` value is one the card shows: a string or a list of strings. */
const isNames = (value: unknown): value is string | string[] =>
  typeof value === 'string' || (Array.isArray(value) && value.every(v => typeof v === 'string'));

/** A card's set or group as written: a non-empty string, the non-empty strings of a list, else undefined. */
function namesToWrite(value: string | string[] | undefined): string | string[] | undefined {
  if (Array.isArray(value)) {
    const names = value.filter(v => typeof v === 'string' && v !== '');
    return names.length ? names : undefined;
  }
  return textOf(value);
}

/**
 * The Parameter card (§5.2): a writable point is a parameter unless `meta.parameter = false`, a
 * read-only one only with `meta.parameter = true`, a table or a set name (any other value counts
 * as on, as the flow reads it). A method never is. A bare string `meta.parameter = "x"` reads as
 * the set `x`.
 */
export function parameterCard(point: Config): ParameterCard {
  const writable = isWritable(point);
  const value = metaOf(point)['parameter'];
  const implicit = value === undefined || value === null;
  const card: ParameterCard = { on: !isMethod(point) && value !== false && (writable || !implicit), implicit, writable };
  if (typeof value === 'string' && value) {
    card.set = value;
  }
  const options = tableOf(value);
  for (const key of ['set', 'group'] as const) {
    const names = options[key];
    if (isNames(names) && names.length) {
      card[key] = Array.isArray(names) ? [...names] : names;
    }
  }
  for (const key of ['key', 'fragment'] as const) {
    const text = textOf(options[key]);
    if (text !== undefined) {
      card[key] = text;
    }
  }
  return card;
}

/**
 * Writable and on with no options removes meta.parameter; writable and off writes false;
 * read-only and on writes true; options write a table (a bare string meta.parameter = "x" reads as
 * set). The table keeps its other keys (`title`, `min`, `max` and the like), and a point with
 * such keys stays a table when on; a set alone that the point writes as a bare string stays one.
 * A method point is left alone: it is never a parameter.
 */
export function withParameter(
  point: Config,
  card: { on: boolean; set?: string | string[]; group?: string | string[]; key?: string; fragment?: string }
): Config {
  if (isMethod(point)) {
    return point;
  }
  const writable = isWritable(point);
  const current = metaOf(point)['parameter'];
  const options = patched(
    tableOf(current),
    { set: namesToWrite(card.set), group: namesToWrite(card.group), key: textOf(card.key), fragment: textOf(card.fragment) },
    (key, value) => (key === 'set' || key === 'group' ? isNames(value) : typeof value === 'string')
  );
  let next: unknown;
  if (!card.on) {
    next = writable ? false : undefined;
  } else if (Object.keys(options).length) {
    const bare = typeof current === 'string' && Object.keys(options).length === 1 && options['set'] === current;
    next = bare ? current : options;
  } else {
    next = writable ? undefined : true;
  }
  return withMetaKey(point, 'parameter', next);
}

/** A set name or key the flows use verbatim: a plain identifier (ot-parameter-state `isValidSet`). */
const SET_NAME = /^[A-Za-z0-9_]+$/;

/** Trimmed as the SDKs trim a device type: C's whitespace, not JavaScript's. */
const trimC = (text: string): string => text.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, '');

/** The names a `set` or `group` option holds: one string or a list, without empty or repeated ones. */
function namesIn(value: unknown): string[] {
  const names: string[] = [];
  for (const name of Array.isArray(value) ? value : [value]) {
    if (typeof name === 'string' && name && !names.includes(name)) {
      names.push(name);
    }
  }
  return names;
}

/** The set a key `<set>.<key>` names: split at its only dot, both halves non-empty (descriptor.rs `dotted_key`). */
function dottedSet(key: unknown): string | undefined {
  if (typeof key !== 'string') {
    return undefined;
  }
  const dot = key.indexOf('.');
  return dot > 0 && dot < key.length - 1 && !key.includes('.', dot + 1) ? key.slice(0, dot) : undefined;
}

/**
 * The set names the flows derive for a point (contract §5.2), for the placeholder; [] for a
 * literal fragment. As ot-parameter-state derives them, whether or not the point is a parameter
 * now: a key `<set>.<key>` names its set, then `set` (verbatim), then for each `group` (default
 * "control") `<device type, else protocol>_<group>_parameters` with every run of characters
 * outside [A-Za-z0-9] folded to one `_`. A name that is not a plain identifier is skipped, as the
 * flow skips it.
 */
export function parameterSets(point: Config, deviceType: string | undefined, protocol: string): string[] {
  const value = metaOf(point)['parameter'];
  const options = typeof value === 'string' ? { set: value } : tableOf(value);
  const fragment = options['fragment'];
  if (typeof fragment === 'string' && SET_NAME.test(fragment)) {
    return [];
  }
  const named = dottedSet(options['key']);
  if (named !== undefined && SET_NAME.test(named)) {
    return [named];
  }
  const absolute = namesIn(options['set']).filter(name => SET_NAME.test(name));
  if (absolute.length) {
    return absolute;
  }
  const qualifier = trimC(deviceType ?? '') || protocol;
  const groups = namesIn(options['group']);
  const sets = (groups.length ? groups : ['control']).map(group => `${qualifier}_${group}_parameters`.replace(/[^A-Za-z0-9]+/g, '_'));
  return [...new Set(sets)];
}

// --- Also set ---------------------------------------------------------------------------------

/** meta.on_change, deadband, min_interval and debounce: deprecated, listed under Also set. */
export const DEPRECATED_META_KEYS: readonly string[] = ['on_change', 'deadband', 'min_interval', 'debounce'];

/** The deprecated reporting keys the point's `meta` sets, in its order (ot-measurement: use `report`). */
export function deprecatedMetaKeys(point: Config): string[] {
  return Object.keys(metaOf(point)).filter(key => DEPRECATED_META_KEYS.includes(key));
}

/**
 * Keys of meta that no card covers (not measurement, alarm, event, parameter, nor deprecated ones),
 * in order. A method shows no cards, so for one these are every key but the deprecated ones.
 */
export function otherMetaKeys(point: Config): string[] {
  const covered = isMethod(point) ? DEPRECATED_META_KEYS : [...CARD_META_KEYS, ...DEPRECATED_META_KEYS];
  return Object.keys(metaOf(point)).filter(key => !covered.includes(key));
}
