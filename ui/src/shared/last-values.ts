/**
 * The last values Cumulocity holds for a connector device's points, shown next to each point in
 * the editor (spec "Last value of a point" and "Devices in the editor", design "Last values" and
 * "Many devices"). This module builds the requests and reads the responses; an Angular service
 * sends them with FetchClient and feeds realtime notifications into the `with*` functions.
 *
 * A connector device is the child device thin-edge.io registers for it (ot-registration), with
 * thin-edge.io's default external ID `<gateway's c8y_Serial>:device:<device name>` of type
 * c8y_Serial. Its managed object, read with `withLatestValues=true`, carries `c8y_Availability`,
 * the latest measurements (`c8y_LatestMeasurements`, by fragment and series; a feature the tenant
 * may not enable) and the parameter fragments of ot-parameter-state (contract §5.2: a set is
 * `<set>: { <key>: value }`, a literal parameter `<fragment>: value`). Measurements are named as
 * ot-measurement names them (flows/README.md, Naming), alarms and events go by their type, and a
 * method call is a c8y_CallMethod operation that names its point (operations/c8y_CallMethod).
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import type { Config } from '../generated/config-builder';
import type { PointKind } from './point-meta';

/** A REST request for FetchClient: the path and its query parameters. */
export interface Request {
  path: string;
  params: Record<string, string | number | boolean>;
}

/** The external ID type thin-edge.io registers the gateway and its child devices with. */
export const SERIAL_TYPE = 'c8y_Serial';

/** How far back the measurement query reads where the tenant provides no latest values. */
export const RECENT_MINUTES = 10;

/** The fragment of a managed object read with `withLatestValues=true`. */
const LATEST = 'c8y_LatestMeasurements';

/** The fragment of a method call operation. */
const CALL_METHOD = 'c8y_CallMethod';

/** Keys of a measurement that are not fragments. */
const MEASUREMENT_KEYS = new Set(['id', 'self', 'time', 'type', 'source', 'creationTime', 'lastUpdated']);

/** Alarm severities, the most severe first, as Cumulocity spells them. */
const SEVERITY_ORDER = ['CRITICAL', 'MAJOR', 'MINOR', 'WARNING'];

/** How many events and method calls the data keeps besides the newest of each type or method. */
const EVENTS_KEPT = 50;
const OPERATIONS_KEPT = 20;

/** The external ID of a connector device's child device. */
export function childExternalId(gatewaySerial: string, deviceName: string): string {
  return `${gatewaySerial}:device:${deviceName}`;
}

/** The external IDs of the gateway, among them its c8y_Serial. */
export function gatewaySerialRequest(gatewayId: string): Request {
  return { path: `/identity/globalIds/${pathSegment(gatewayId)}/externalIds`, params: {} };
}

/** The gateway's c8y_Serial external ID from the response of `gatewaySerialRequest`. */
export function serialOf(response: unknown): string | undefined {
  const ids: unknown[] = isTable(response) && Array.isArray(response['externalIds']) ? response['externalIds'] : [];
  for (const id of ids) {
    if (isTable(id) && id['type'] === SERIAL_TYPE && typeof id['externalId'] === 'string' && id['externalId']) {
      return id['externalId'];
    }
  }
  return undefined;
}

/** The child device of `deviceName` by its external ID. A 404 means the gateway hasn't registered it. */
export function childRequest(gatewaySerial: string, deviceName: string): Request {
  return { path: `/identity/externalIds/${SERIAL_TYPE}/${pathSegment(childExternalId(gatewaySerial, deviceName))}`, params: {} };
}

/** The child device's managed object id from the response of `childRequest`. */
export function childIdOf(response: unknown): string | undefined {
  const mo = isTable(response) ? response['managedObject'] : undefined;
  const id = isTable(mo) ? mo['id'] : undefined;
  if (typeof id === 'number') {
    return String(id);
  }
  return typeof id === 'string' && id ? id : undefined;
}

/** The child's managed object with its latest measurements, where the tenant provides them. */
export function managedObjectRequest(childId: string): Request {
  return { path: `/inventory/managedObjects/${pathSegment(childId)}`, params: { withLatestValues: true, withChildren: false } };
}

/**
 * The child's measurements of the last 10 minutes, newest first, for a tenant without latest
 * values. No `dateTo`, so a gateway whose clock runs ahead of the browser's still counts.
 */
export function measurementsRequest(childId: string, now: Date): Request {
  const from = new Date(now.getTime() - RECENT_MINUTES * 60_000);
  return { path: '/measurement/measurements', params: { source: childId, dateFrom: from.toISOString(), revert: true, pageSize: 100 } };
}

/**
 * The child's alarms that are not cleared: active and acknowledged, which still stand on the
 * device, so that a reload shows what the realtime updates keep.
 */
export function alarmsRequest(childId: string): Request {
  return { path: '/alarm/alarms', params: { source: childId, status: 'ACTIVE,ACKNOWLEDGED', pageSize: 100 } };
}

/** The child's newest 50 events (Cumulocity lists events newest first). */
export function eventsRequest(childId: string): Request {
  return { path: '/event/events', params: { source: childId, pageSize: EVENTS_KEPT } };
}

/**
 * The child's newest 20 method calls. Operations are listed oldest first unless a date range
 * asks for `revert`, so the range starts at the epoch.
 */
export function operationsRequest(childId: string): Request {
  return {
    path: '/devicecontrol/operations',
    params: { deviceId: childId, fragmentType: CALL_METHOD, dateFrom: '1970-01-01T00:00:00.000Z', revert: true, pageSize: OPERATIONS_KEPT },
  };
}

/** A measurement value with its unit and time. */
export interface Reading {
  value: unknown;
  unit?: string;
  time: string;
}

/** What Cumulocity holds for one child device. */
export interface DeviceData {
  mo?: Config;
  /** By `<fragment>.<series>`. */
  latest: Map<string, Reading>;
  alarms: Config[];
  events: Config[];
  operations: Config[];
}

export function emptyData(): DeviceData {
  return { latest: new Map(), alarms: [], events: [], operations: [] };
}

/** The latest measurements of a managed object read withLatestValues=true; empty when the tenant doesn't provide them. */
export function latestFromManagedObject(mo: Config): Map<string, Reading> {
  const latest = new Map<string, Reading>();
  const fragments = isTable(mo) ? mo[LATEST] : undefined;
  if (!isTable(fragments)) {
    return latest;
  }
  for (const [fragment, series] of Object.entries(fragments)) {
    if (!isTable(series)) {
      continue;
    }
    for (const [name, entry] of Object.entries(series)) {
      const reading = readingOf(entry, isTable(entry) ? entry['time'] : undefined);
      if (reading) {
        latest.set(`${fragment}.${name}`, reading);
      }
    }
  }
  return latest;
}

/** Whether the tenant provided latest values on the managed object (else the measurement query is needed). */
export function hasLatestValues(mo: Config): boolean {
  return latestFromManagedObject(mo).size > 0;
}

/** From a measurement query, newest first: the newest reading of each fragment.series. */
export function latestFromMeasurements(measurements: readonly Config[]): Map<string, Reading> {
  return withReadings(new Map(), measurements.flatMap(measurementReadings)) ?? new Map();
}

/** Realtime: a new measurement merged into the data; a series keeps the newer reading. */
export function withMeasurement(data: DeviceData, measurement: Config): DeviceData {
  const latest = withReadings(data.latest, measurementReadings(measurement));
  return latest ? { ...data, latest } : data;
}

/** Realtime: an alarm merged into the data by its id, unless the data holds a newer state of it; a CLEARED alarm goes. */
export function withAlarm(data: DeviceData, alarm: Config): DeviceData {
  if (!isTable(alarm)) {
    return data;
  }
  if (alarm['status'] === 'CLEARED') {
    const at = data.alarms.findIndex(a => sameId(a, alarm));
    return at < 0 || !replaces(alarm, data.alarms[at]) ? data : { ...data, alarms: data.alarms.filter((_, n) => n !== at) };
  }
  const alarms = upserted(data.alarms, alarm);
  return alarms ? { ...data, alarms: newestFirst(alarms, 'time') } : data;
}

/** Realtime: an event merged into the data; it keeps the newest 50 and the newest of each type. */
export function withEvent(data: DeviceData, event: Config): DeviceData {
  const events = isTable(event) ? upserted(data.events, event) : undefined;
  return events ? { ...data, events: kept(newestFirst(events, 'time'), EVENTS_KEPT, e => e['type']) } : data;
}

/**
 * Realtime: a method call merged into the data; other operations are left out, as the query
 * reads only c8y_CallMethod. A call never goes back to an earlier status (operations have no
 * lastUpdated). The data keeps the newest 20 calls and the newest call of each method.
 */
export function withOperation(data: DeviceData, operation: Config): DeviceData {
  const operations = isTable(operation) && isTable(operation[CALL_METHOD]) ? upserted(data.operations, operation) : undefined;
  return operations
    ? { ...data, operations: kept(newestFirst(operations, 'creationTime'), OPERATIONS_KEPT, o => o[CALL_METHOD]?.['point']) }
    : data;
}

/**
 * Realtime: the child's managed object, unless the data holds a newer one. Its latest
 * measurements, when it carries any, are merged into `latest`; a notification without them keeps
 * the readings the data has.
 */
export function withManagedObject(data: DeviceData, mo: Config): DeviceData {
  if (!isTable(mo) || (data.mo && !replaces(mo, data.mo))) {
    return data;
  }
  const latest = withReadings(data.latest, [...latestFromManagedObject(mo)]) ?? data.latest;
  return { ...data, mo, latest };
}

/** What the editor knows of a point, to match data to it. */
export interface PointLookup {
  id: string;
  kinds: readonly PointKind[];
  /** The measurement's fragment and series in force. */
  fragment?: string;
  series?: string;
  /** In grouped output with a list of aggregates: each is the series `<series>_<aggregate>`. */
  aggregates?: readonly string[];
  /** Alarm and event types in force. */
  alarmTypes: readonly string[];
  eventTypes: readonly string[];
  /** Parameter: the set names and the key in force, or a literal fragment. A key `<set>.<key>` names its set. */
  parameter?: { sets: readonly string[]; key: string } | { fragment: string };
}

export interface LastValue {
  kind: PointKind;
  /** The value with its unit, the alarm's or event's text, a call's arguments or its failure reason. */
  text: string;
  /** A measurement's or event's time, since when an alarm stands, when a method was called. */
  time?: string;
  /** Alarm severity, as Cumulocity spells it: CRITICAL, MAJOR, MINOR or WARNING. */
  severity?: string;
  /** Operation status (PENDING, EXECUTING, SUCCESSFUL, FAILED), or the alarm's (ACTIVE, ACKNOWLEDGED). */
  status?: string;
}

/**
 * One value per kind the point has and data exists for, in the order of `kinds`. A measurement
 * matches fragment.series in force, then any fragment with a series named as the point id (the
 * gateway's ot-measurement settings may rename measurements in single output); alarms and events
 * by type, the most severe alarm and the newest event; parameters by set and key; methods by
 * c8y_CallMethod.point, the newest call.
 */
export function lastValuesOf(lookup: PointLookup, data: DeviceData): LastValue[] {
  const values: LastValue[] = [];
  for (const kind of new Set(lookup.kinds)) {
    const value = VALUE_OF[kind]?.(lookup, data);
    if (value) {
      values.push(value);
    }
  }
  return values;
}

export type DeviceState =
  | { kind: 'no-device' }
  | { kind: 'unavailable'; since?: string }
  | { kind: 'data'; time: string }
  | { kind: 'none' };

/**
 * no-device when the child is unknown (mo undefined after a 404), unavailable when
 * c8y_Availability.status is UNAVAILABLE, with the time Cumulocity last got data from it, else
 * the newest of c8y_Availability.lastMessage and the latest readings.
 */
export function deviceState(known: boolean, data: DeviceData): DeviceState {
  if (!known) {
    return { kind: 'no-device' };
  }
  const time = newestTime(data);
  const availability = data.mo?.['c8y_Availability'];
  if (isTable(availability) && availability['status'] === 'UNAVAILABLE') {
    return time ? { kind: 'unavailable', since: time } : { kind: 'unavailable' };
  }
  return time ? { kind: 'data', time } : { kind: 'none' };
}

/** The newest of c8y_Availability.lastMessage and the times of the latest readings. */
export function newestTime(data: DeviceData): string | undefined {
  const availability = data.mo?.['c8y_Availability'];
  const times: unknown[] = [isTable(availability) ? availability['lastMessage'] : undefined, ...[...data.latest.values()].map(r => r.time)];
  let newest: string | undefined;
  for (const time of times) {
    if (typeof time === 'string' && isNewer(time, newest)) {
      newest = time;
    }
  }
  return newest;
}

// --- matching -------------------------------------------------------------------------------

const VALUE_OF: Record<PointKind, (lookup: PointLookup, data: DeviceData) => LastValue | undefined> = {
  measurement: measurementValue,
  alarm: alarmValue,
  event: eventValue,
  parameter: parameterValue,
  method: methodValue,
};

function measurementValue(lookup: PointLookup, data: DeviceData): LastValue | undefined {
  // A list of aggregates publishes the first one the device has, in the list's order, and names it.
  for (const aggregate of lookup.aggregates?.length ? lookup.aggregates : [undefined]) {
    const suffix = aggregate ? `_${aggregate}` : '';
    let reading = lookup.fragment && lookup.series ? data.latest.get(`${lookup.fragment}.${lookup.series}${suffix}`) : undefined;
    if (!reading) {
      for (const [key, candidate] of data.latest) {
        if (key.slice(key.indexOf('.') + 1) === `${lookup.id}${suffix}` && (!reading || isNewer(candidate.time, reading.time))) {
          reading = candidate;
        }
      }
    }
    if (reading) {
      const value = formatValue(reading.value);
      const text = reading.unit ? `${value} ${reading.unit}` : value;
      return { kind: 'measurement', text: aggregate ? `${text} · ${aggregate}` : text, time: reading.time };
    }
  }
  return undefined;
}

function alarmValue(lookup: PointLookup, data: DeviceData): LastValue | undefined {
  let alarm: Config | undefined;
  for (const candidate of data.alarms) {
    if (candidate['status'] === 'CLEARED' || !lookup.alarmTypes.includes(candidate['type'])) {
      continue;
    }
    const worse = alarm ? severityRank(candidate) - severityRank(alarm) : -1;
    if (worse < 0 || (worse === 0 && isNewer(candidate['time'], alarm?.['time']))) {
      alarm = candidate;
    }
  }
  if (!alarm) {
    return undefined;
  }
  const since = text(alarm['firstOccurrenceTime']) ?? text(alarm['time']);
  return {
    kind: 'alarm',
    text: text(alarm['text']) ?? String(alarm['type']),
    ...(since ? { time: since } : {}),
    ...(text(alarm['severity']) ? { severity: alarm['severity'] } : {}),
    ...(text(alarm['status']) ? { status: alarm['status'] } : {}),
  };
}

function eventValue(lookup: PointLookup, data: DeviceData): LastValue | undefined {
  const event = newest(data.events.filter(e => lookup.eventTypes.includes(e['type'])), 'time');
  if (!event) {
    return undefined;
  }
  const time = text(event['time']);
  return { kind: 'event', text: text(event['text']) ?? String(event['type']), ...(time ? { time } : {}) };
}

function parameterValue(lookup: PointLookup, data: DeviceData): LastValue | undefined {
  const parameter = lookup.parameter;
  const mo = data.mo;
  if (!parameter || !mo) {
    return undefined;
  }
  let value: unknown;
  if ('fragment' in parameter) {
    value = mo[parameter.fragment];
  } else {
    const dotted = dottedKey(parameter.key);
    const key = dotted?.key ?? parameter.key;
    for (const set of dotted ? [dotted.set] : parameter.sets) {
      const fragment = mo[set];
      if (isTable(fragment) && fragment[key] !== undefined) {
        value = fragment[key];
        break;
      }
    }
  }
  return value === undefined || value === null ? undefined : { kind: 'parameter', text: formatValue(value) };
}

function methodValue(lookup: PointLookup, data: DeviceData): LastValue | undefined {
  const call = newest(
    data.operations.filter(o => isTable(o[CALL_METHOD]) && o[CALL_METHOD]['point'] === lookup.id),
    'creationTime'
  );
  if (!call) {
    return undefined;
  }
  const time = text(call['creationTime']);
  const status = text(call['status']);
  return { kind: 'method', text: callText(call), ...(time ? { time } : {}), ...(status ? { status } : {}) };
}

/** A call as the row shows it: the failure reason of a failed call, else its arguments, then its outputs when Cumulocity got any. */
function callText(operation: Config): string {
  const reason = text(operation['failureReason']);
  if (operation['status'] === 'FAILED' && reason) {
    return reason;
  }
  const call = operation[CALL_METHOD];
  const list = (value: unknown) => (Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]);
  const args = list(call['arguments']).map(formatValue).join(', ');
  const outputs = list(call['outputs']).map(formatValue).join(', ');
  return outputs ? `${args} → ${outputs}`.trim() : args;
}

/**
 * A key that names its set too, `<set>.<key>`, split at its only dot; undefined for a plain key
 * (ot-parameter-state's dottedKey).
 */
function dottedKey(key: string): { set: string; key: string } | undefined {
  const dot = key.indexOf('.');
  if (dot <= 0 || dot === key.length - 1 || key.indexOf('.', dot + 1) !== -1) {
    return undefined;
  }
  return { set: key.slice(0, dot), key: key.slice(dot + 1) };
}

/** A value as text: numbers without the noise of binary fractions (47.900000000000006 is 47.9). */
/** A number as the table shows it: two decimals at most, three significant digits below 1. */
function formatValue(value: unknown): string {
  if (typeof value === 'number') {
    if (Number.isInteger(value) || !Number.isFinite(value)) {
      return String(value);
    }
    return String(Math.abs(value) >= 1 ? Number(value.toFixed(2)) : Number(value.toPrecision(3)));
  }
  if (typeof value === 'string') {
    return value;
  }
  if (value === undefined || value === null) {
    return '';
  }
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

function severityRank(alarm: Config): number {
  const rank = SEVERITY_ORDER.indexOf(String(alarm['severity']).toUpperCase());
  return rank < 0 ? SEVERITY_ORDER.length : rank;
}

// --- merging --------------------------------------------------------------------------------

function readingOf(entry: unknown, time: unknown): Reading | undefined {
  if (!isTable(entry) || entry['value'] === undefined || typeof time !== 'string' || !time) {
    return undefined;
  }
  const unit = entry['unit'];
  return typeof unit === 'string' && unit ? { value: entry['value'], unit, time } : { value: entry['value'], time };
}

/** The readings of one measurement, by `<fragment>.<series>`. */
function measurementReadings(measurement: Config): [string, Reading][] {
  if (!isTable(measurement)) {
    return [];
  }
  const readings: [string, Reading][] = [];
  for (const [fragment, series] of Object.entries(measurement)) {
    if (MEASUREMENT_KEYS.has(fragment) || !isTable(series)) {
      continue;
    }
    for (const [name, entry] of Object.entries(series)) {
      const reading = readingOf(entry, measurement['time']);
      if (reading) {
        readings.push([`${fragment}.${name}`, reading]);
      }
    }
  }
  return readings;
}

/** `latest` with each reading that is newer than the one it holds for its series; undefined when none is. */
function withReadings(latest: ReadonlyMap<string, Reading>, readings: readonly [string, Reading][]): Map<string, Reading> | undefined {
  let next: Map<string, Reading> | undefined;
  for (const [key, reading] of readings) {
    const known = (next ?? latest).get(key);
    if (known && !isNewer(reading.time, known.time)) {
      continue;
    }
    next ??= new Map(latest);
    next.set(key, reading);
  }
  return next;
}

/** `items` with `item` added or in place of the same object, unless that is newer; undefined when nothing changes. */
function upserted(items: readonly Config[], item: Config): Config[] | undefined {
  const at = items.findIndex(i => sameId(i, item));
  if (at < 0) {
    return [...items, item];
  }
  return replaces(item, items[at]) ? items.map((i, n) => (n === at ? item : i)) : undefined;
}

const OPERATION_STEPS: Record<string, number> = { PENDING: 0, EXECUTING: 1, SUCCESSFUL: 2, FAILED: 2 };

/** Whether `item` may replace `known`, the same object: by lastUpdated, else (operations) by how far its status got. */
function replaces(item: Config, known: Config): boolean {
  const a = Date.parse(item['lastUpdated']);
  const b = Date.parse(known['lastUpdated']);
  if (!Number.isNaN(a) && !Number.isNaN(b)) {
    return a >= b;
  }
  return (OPERATION_STEPS[item['status']] ?? 0) >= (OPERATION_STEPS[known['status']] ?? 0);
}

function sameId(a: Config, b: Config): boolean {
  return a?.['id'] !== undefined && b?.['id'] !== undefined && String(a['id']) === String(b['id']);
}

/** The items sorted by `key`, the newest first; items without a time go last, in their order. */
function newestFirst(items: readonly Config[], key: string): Config[] {
  const at = (item: Config) => {
    const time = Date.parse(item[key]);
    return Number.isNaN(time) ? -Infinity : time;
  };
  return [...items].sort((x, y) => at(y) - at(x));
}

/** The first `limit` items, and after them the first item of each group none of those has. */
function kept(items: readonly Config[], limit: number, groupOf: (item: Config) => unknown): Config[] {
  const groups = new Set<unknown>();
  return items.filter((item, n) => {
    const group = groupOf(item);
    const first = !groups.has(group);
    groups.add(group);
    return n < limit || first;
  });
}

function newest(items: readonly Config[], key: string): Config | undefined {
  let found: Config | undefined;
  for (const item of items) {
    if (!found || isNewer(item[key], found[key])) {
      found = item;
    }
  }
  return found;
}

/** Whether time `a` is after `b`; a time that is not one is never newer, and any time is newer than none. */
function isNewer(a: unknown, b: unknown): boolean {
  const x = typeof a === 'string' ? Date.parse(a) : NaN;
  if (Number.isNaN(x)) {
    return false;
  }
  const y = typeof b === 'string' ? Date.parse(b) : NaN;
  return Number.isNaN(y) || x > y;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

/** An id as a path segment: encoded, with the colons of external IDs kept as @c8y/client sends them. */
function pathSegment(id: string): string {
  return encodeURIComponent(id).replace(/%3A/gi, ':');
}

function isTable(value: unknown): value is Config {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
