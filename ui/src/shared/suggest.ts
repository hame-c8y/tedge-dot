/**
 * What a point from a scan or a pasted list becomes in Cumulocity, suggested by rules on its name,
 * its type and its access alone, so a suggestion is predictable and needs no service (design.md
 * "Add device", spec "Points for a new device"): a method a Method; a writable value a Parameter
 * without a measurement, so that setpoints don't fill the measurements; a boolean named like an
 * alarm an Alarm while it is true; another number or boolean a Measurement; anything else, such as
 * a text, an Event on every change.
 *
 * `withKind` writes a suggestion, or the kind a user picks instead, into the point's `meta` with
 * point-meta's card writers, so it writes the flows' keys (flows/README.md) as a point's drawer does.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import type { Config } from '../generated/config-builder';
import {
  KIND_ORDER,
  type PointKind,
  type ValueKind,
  alarmsOf,
  eventsOf,
  isMethod,
  isWritable,
  measurable,
  parameterCard,
  startCondition,
  valueKind,
  withAlarms,
  withEvents,
  withMeasurement,
  withParameter,
} from './point-meta';

export interface SuggestInput {
  /** The node's or point's name; for a point, its id and name. */
  name: string;
  /** A contract datatype (`float64`) or an OPC UA type name, as a namespace file has it (`Double`). */
  datatype?: string;
  writable: boolean;
  method: boolean;
}

/** A boolean is an alarm when a word of its name starts with one of these. */
const ALARM_WORDS = ['alarm', 'fault', 'error', 'trip'];

/** Boolean types: the contract's and OPC UA's. */
const BOOLEAN_TYPES = ['bool', 'boolean'];

/** Number types: the contract's (§4), and OPC UA's built-in and abstract ones in lower case. */
const NUMBER_TYPES = [
  ...['int8', 'uint8', 'int16', 'uint16', 'int32', 'uint32', 'int64', 'uint64', 'float32', 'float64'],
  ...['sbyte', 'byte', 'float', 'double', 'number', 'integer', 'uinteger', 'decimal'],
];

/**
 * The words of a name, in lower case: split at separators, digits and camelCase humps, so
 * `PumpFault`, `pump_fault` and `PUMP1_FAULT` each have the word `fault`.
 */
export function nameWords(name: string): string[] {
  return name
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z]+/)
    .filter(Boolean)
    .map(word => word.toLowerCase());
}

/**
 * Whether a name reads as an alarm flag: a word of it starts with alarm, fault, error or trip
 * (`PumpFault`, `MotorTripped`, `HIGH_ALARM`). Words, not any part of the name, so `UseDefault`
 * and `StripSpeed` are not alarms.
 */
export function alarmName(name: string): boolean {
  return nameWords(name).some(word => ALARM_WORDS.some(start => word.startsWith(start)));
}

/** The value a type name gives: boolean, number, or undefined for anything else (a text, bytes, a structure). */
function valueOfType(datatype: string | undefined): ValueKind | undefined {
  const name = (datatype ?? '').trim().toLowerCase();
  return BOOLEAN_TYPES.includes(name) ? 'boolean' : NUMBER_TYPES.includes(name) ? 'number' : undefined;
}

function suggest(name: string, value: ValueKind | undefined, writable: boolean, method: boolean): PointKind {
  if (method) {
    return 'method';
  }
  if (writable) {
    return 'parameter';
  }
  if (value === 'boolean' && alarmName(name)) {
    return 'alarm';
  }
  return value === 'number' || value === 'boolean' ? 'measurement' : 'event';
}

/**
 * Method for a method; Parameter for a writable value; Alarm for a boolean whose name contains
 * alarm, fault, error or trip (as `alarmName` reads it); Measurement for another number or
 * boolean; Event for a text, and for any other type or none.
 */
export function suggestKind(input: SuggestInput): PointKind {
  return suggest(input.name, valueOfType(input.datatype), input.writable, input.method);
}

/**
 * The suggestion for a point, from its id and name, its access and the value its samples carry
 * (point-meta's `valueKind`): a value map's output where it has one, so a text mapped to numbers
 * is a Measurement and a code mapped to labels an Event, and a Modbus coil without a datatype is
 * a boolean. Always one of `kindChoices(point)`.
 */
export function suggestForPoint(point: Config): PointKind {
  const name = [point['id'], point['name']].filter(part => typeof part === 'string').join(' ');
  return suggest(name, valueKind(point), isWritable(point), isMethod(point));
}

/**
 * The point set up as `kind`, written with point-meta's card writers; the flows' defaults (type,
 * severity, text) stay unwritten:
 * - measurement: the measurement on, so a new point's meta stays as it is;
 * - alarm: one alarm with the condition its card starts with (a boolean's "while true", which is no
 *   `when`; a number's "above" without its limit), the measurement off;
 * - event: one event on every change, the measurement off;
 * - parameter: the measurement off, and `meta.parameter = true` for a read-only point;
 * - method: the point as it is.
 * Only a measurable value gets `measurement = false`: a text or a write-only point is never a
 * measurement. The kind's own alarms or events stay and the other kind's go, and a read-only point
 * stops being a parameter, so another kind for a point set up before (a changed suggestion) gives
 * the point that kind gives at first.
 */
export function withKind(point: Config, kind: PointKind): Config {
  let next: Config = structuredClone(point);
  if (kind === 'method' || isMethod(next)) {
    return next;
  }
  const off = next['meta']?.['measurement'] === false;
  const measure = kind === 'measurement' || !measurable(next);
  if (measure && off) {
    next = withMeasurement(next, { on: true });
  } else if (!measure && !off) {
    next = withMeasurement(next, { on: false });
  }
  const alarms = alarmsOf(next).length;
  if (kind === 'alarm' && !alarms) {
    next = withAlarms(next, [{ when: startCondition(valueKind(next)) }]);
  } else if (kind !== 'alarm' && alarms) {
    next = withAlarms(next, []);
  }
  const events = eventsOf(next).length;
  if (kind === 'event' && !events) {
    next = withEvents(next, [{}]);
  } else if (kind !== 'event' && events) {
    next = withEvents(next, []);
  }
  const parameter = parameterCard(next);
  if (kind === 'parameter' && !parameter.on) {
    next = withParameter(next, { on: true });
  } else if (kind !== 'parameter' && parameter.on && !parameter.writable) {
    next = withParameter(next, { on: false });
  }
  return next;
}

/**
 * The kinds a user may pick for the point in Add device: method only for a method point, else
 * measurement (if measurable), alarm, event, parameter.
 */
export function kindChoices(point: Config): PointKind[] {
  if (isMethod(point)) {
    return ['method'];
  }
  return KIND_ORDER.filter(kind => kind !== 'method' && (kind !== 'measurement' || measurable(point)));
}
