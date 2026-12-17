/**
 * Data reporting of a point: Read by (how the connector gets the value) and Transmit (which
 * readings it publishes), to and from the point's `subscribe`, `report` and `grouping` keys, and
 * how many values a day a choice sends at most.
 *
 * It follows the connectors: `subscribe` as contract §3.1 and the OPC UA connector spec §3.8 have
 * it, the reporting policy of §5.3 (impl/rust/crates/sdk/src/report.rs, where "0", `false` and 0
 * switch a key off) and grouped output by sample with aggregates of §5.5 (measure.rs, which refuses
 * a point whose policy has an aggregate and a report policy that is not passthrough). Durations
 * parse as config.rs `parse_duration` parses them.
 */
import { groupingOf } from '../generated/batch';
import { type Config } from '../generated/config-builder';
import { parsePercent } from '../generated/report';
import { isPushed } from './form-model';
import { type InForce, REPORT_KEYS, type ReportKey } from './in-force';

export type ReadBy = 'subscription' | 'cyclic' | 'received';

/** The protocols that subscribe to a point unless it says `subscribe = false`. */
const SUBSCRIBING = ['opcua'];

const isTable = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
const tableOf = (value: unknown): Config => (isTable(value) ? value : {});

/** Whether the protocol can subscribe to the point (OPC UA variables, not methods). */
export function canSubscribe(protocol: string, point: Config): boolean {
  return SUBSCRIBING.includes(protocol) && point?.['access'] !== 'call_method';
}

/** received for a pushed point (isPushed), subscription for an OPC UA variable with subscribe absent or true, else cyclic. */
export function readByOf(protocol: string, point: Config): ReadBy {
  if (canSubscribe(protocol, point)) {
    return point?.['subscribe'] === false ? 'cyclic' : 'subscription';
  }
  // isPushed counts OPC UA's subscriptions, taken above; an OPC UA method is never read.
  return !SUBSCRIBING.includes(protocol) && isPushed(protocol, point) ? 'received' : 'cyclic';
}

/**
 * subscription removes `subscribe` (it defaults to true), cyclic writes subscribe = false. Given
 * the library point the point patches, it writes only what differs from it: `subscribe = true`
 * over a library's `false`, and nothing for cyclic when the library says `false` already.
 */
export function withReadBy(point: Config, readBy: 'subscription' | 'cyclic', libraryPoint?: Config): Config {
  const { subscribe: _old, ...rest } = point;
  const inheritsCyclic = libraryPoint?.['subscribe'] === false;
  if (readBy === 'cyclic') {
    return inheritsCyclic ? rest : { ...point, subscribe: false };
  }
  return inheritsCyclic ? { ...point, subscribe: true } : rest;
}

/** The keys that take a duration, in every table the form edits. */
const DURATION_KEYS = ['poll_interval', 'sampling_interval', 'min_interval', 'max_interval', 'debounce', 'window', 'every', 'operation_timeout', 'stall_timeout'];

/** Whether the value at `path` is a duration. */
export function isDurationPath(path: string): boolean {
  return DURATION_KEYS.includes(path.slice(path.lastIndexOf('/') + 1));
}

/**
 * A duration as the form writes it: "10 s" and "10" become `10s`, since a number without a unit means
 * seconds and a user may have meant minutes. `0`, which switches a setting off, stays.
 */
export function tidyDuration(text: string): string {
  const tidy = text.replace(/\s+/g, '');
  return /^\d+(\.\d+)?$/.test(tidy) && Number(tidy) > 0 ? `${tidy}s` : tidy;
}

export type TransmitMode = 'every' | 'change' | 'interval';

export interface Transmit {
  mode: TransmitMode;
  deadband?: number | string;
  min_interval?: string;
  debounce?: string;
  /** Heartbeat, with every and change. */
  max_interval?: string;
  /** Interval mode (grouped output only); left out while no table sets one, which the checks report. */
  every?: string;
  aggregates?: string[];
}

/** The keys of each mode's fields, which a Transmit carries. */
const MODE_KEYS: Record<TransmitMode, readonly Exclude<ReportKey, 'on_change'>[]> = {
  every: ['min_interval', 'max_interval'],
  change: ['deadband', 'min_interval', 'debounce', 'max_interval'],
  interval: ['deadband', 'min_interval', 'debounce', 'max_interval'],
};

/** The value that switches a report key off (§5.3). */
function offValue(key: ReportKey): string | number | boolean {
  return key === 'on_change' ? false : key === 'deadband' ? 0 : '0';
}

/** Whether a report value is off: not set, or "0", `false` or 0 (§5.3). */
export function isOff(key: string, value: unknown): boolean {
  if (value === undefined || value === null) {
    return true;
  }
  if (key === 'on_change') {
    return value === false;
  }
  if (key === 'deadband') {
    return value === 0 || (typeof value === 'string' && parsePercent(value) === 0);
  }
  return parseDuration(value) === 0;
}

/** Whether a report value is in effect; what is no valid value is not, as the schema reports it. */
export function isOn(key: ReportKey, value: unknown): boolean {
  if (key === 'on_change') {
    return value === true;
  }
  const amount = key !== 'deadband' ? parseDuration(value) : typeof value === 'string' ? parsePercent(value) : value;
  return typeof amount === 'number' && amount > 0;
}

/**
 * Whether At most every has a say under Every interval without aggregates, where it holds back the
 * values too: its field shows then. `own` is the table's own value, also one that switches it off.
 */
export function limitsInterval(current: Transmit, own: unknown): boolean {
  return current.mode === 'interval' && !current.aggregates?.length && (own !== undefined || isOn('min_interval', current.min_interval));
}

/** `aggregate` as a list: one name, or the names of a list. */
export function aggregateList(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const sameTable = (a: Config, b: Config) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What the values in force amount to: interval when grouping by sample, also while its `every` is
 * still missing, so that the form keeps the choice and shows the field; change when on_change,
 * deadband or debounce is in force; else every. Off values ("0", false, 0) count as not set for the
 * mode. The Transmit carries the values in force of the mode's fields, off values included, so that
 * writing it back with `withTransmit` keeps them; with aggregates it carries no report keys, as they
 * are all off.
 */
export function transmitInForce(report: Record<string, InForce>, grouping: Record<string, InForce>): Transmit {
  const value = (key: string) => report[key]?.value;
  const fields = (mode: TransmitMode) =>
    Object.fromEntries(MODE_KEYS[mode].filter(key => value(key) !== undefined).map(key => [key, value(key)])) as Partial<Transmit>;
  if (grouping['by']?.value === 'sample') {
    const period = grouping['every']?.value;
    const every = period === undefined ? {} : { every: String(period) };
    const aggregates = aggregateList(grouping['aggregate']?.value);
    return aggregates.length ? { mode: 'interval', ...every, aggregates } : { mode: 'interval', ...fields('interval'), ...every, aggregates: [] };
  }
  if (!isOff('on_change', value('on_change')) || !isOff('deadband', value('deadband')) || !isOff('debounce', value('debounce'))) {
    return { mode: 'change', ...fields('change') };
  }
  return { mode: 'every', ...fields('every') };
}

/** The period Every interval starts with when no table sets one. */
const FIRST_PERIOD = '1m';

/**
 * A table's own `report` and `grouping` under the modes it left, for a choice taken back; under
 * `aggregates` the `report` it had before they switched it off.
 */
export type LeftModes = ReadonlyMap<TransmitMode | 'aggregates', Config>;

/** A grouping without the keys its own `by` refuses, which no choice brings back. */
function withoutOtherPolicies(grouping: Config): Config {
  const { by, window, every, aggregate, ...others } = grouping;
  return {
    ...(by === undefined ? {} : { by }),
    ...(window !== undefined && (by === undefined || by === 'frame') ? { window } : {}),
    ...(every !== undefined && (by === undefined || by === 'sample') ? { every } : {}),
    ...(aggregate !== undefined && (by === undefined || by === 'sample') ? { aggregate } : {}),
    ...others,
  };
}

/** The table with At most every and Heartbeat as `from` sets them. */
function withShared(table: Config, from: Config): Config {
  const report: Config = { ...tableOf(table['report']) };
  for (const key of MODE_KEYS.every) {
    const value = tableOf(from['report'])[key];
    if (value === undefined) {
      delete report[key];
    } else {
      report[key] = value;
    }
  }
  const { report: _report, ...others } = table;
  return Object.keys(report).length ? { ...others, report } : others;
}

/**
 * The table with another mode than `current`, the transmit in force. A mode it had before comes back
 * with what it had then, as a passing choice must not cost what was typed; At most every and
 * Heartbeat, which the modes share, stay as they are now, or were before aggregates switched them off.
 *
 * Every interval takes the period and the aggregates that `grouping` has in force, also those that
 * another policy ignores, such as the connector's under a point's own choice. Without a period it
 * starts with one, since the connectors refuse a file without; and it leaves the change filters
 * behind, which would hold values back without a field that says so.
 */
export function switchTransmit(
  table: Config,
  current: Transmit,
  mode: TransmitMode,
  grouping: Record<string, InForce>,
  inherited: Inherited,
  left: LeftModes
): { table: Config; left: LeftModes } {
  if (mode === current.mode) {
    return { table, left };
  }
  const { report, grouping: own, batch, ...rest } = table;
  const written = tableOf(groupingOf(table));
  const fits = withoutOtherPolicies(written);
  const asWritten = Object.keys(fits).length === Object.keys(written).length;
  const policy = asWritten ? { ...(own && { grouping: own }), ...(batch && { batch }) } : { grouping: fits };
  const next = new Map(left).set(current.mode, { ...(report && { report }), ...policy });
  next.delete(mode);
  const seen = hasAggregates(current) ? left.get('aggregates') : table;
  const target = switched(table, current, mode, grouping, inherited, left.get(mode));
  if (mode === 'interval' && aggregateList(tableOf(groupingOf(target))['aggregate'] ?? tableOf(inherited.grouping)['aggregate']).length) {
    next.set('aggregates', seen?.['report'] ? { report: seen['report'] } : {});
    return { table: target, left: next };
  }
  next.delete('aggregates');
  return { table: seen ? withShared(target, seen) : target, left: next };
}

const hasAggregates = (t: Transmit) => t.mode === 'interval' && !!t.aggregates?.length;

/** The table under `mode`: as it was `before` there, or with what is in force for a first choice. */
function switched(table: Config, current: Transmit, mode: TransmitMode, grouping: Record<string, InForce>, inherited: Inherited, before: Config | undefined): Config {
  const { report: _report, grouping: _grouping, batch: _batch, ...rest } = table;
  if (before) {
    const own = tableOf(groupingOf(before));
    if (mode === 'interval' && own['every'] === undefined && grouping['every']?.value === undefined) {
      const { batch: _older, ...others } = before;
      return { ...rest, ...others, grouping: { ...own, every: FIRST_PERIOD } };
    }
    return { ...rest, ...before };
  }
  if (mode !== 'interval') {
    return withTransmit(table, { ...current, mode }, inherited);
  }
  const filtered = current.mode === 'change' ? withTransmit(table, { ...current, mode: 'every' }, inherited) : table;
  const interval: Transmit = {
    mode,
    every: String(grouping['every']?.value ?? FIRST_PERIOD),
    aggregates: aggregateList(grouping['aggregate']?.value),
    deadband: 0,
    debounce: '0',
    min_interval: current.min_interval,
    max_interval: current.max_interval,
  };
  return withTransmit(filtered, interval, inherited);
}

/**
 * The table with other aggregates under Every interval. The first one switches the report policy
 * off, as they need every reading, and without any it comes back. Aggregates the table inherits
 * can't go: `last` then stands for a plain value.
 */
export function switchAggregates(table: Config, current: Transmit, aggregates: readonly string[], inherited: Inherited, left: LeftModes): { table: Config; left: LeftModes } {
  const next = withTransmit(table, { ...current, aggregates: [...aggregates] }, inherited);
  const had = hasAggregates(current);
  const has = aggregates.length > 0 || aggregateList(tableOf(inherited.grouping)['aggregate']).length > 0;
  if (had === has) {
    return { table: next, left };
  }
  const memory = new Map(left);
  if (has) {
    memory.set('aggregates', table['report'] ? { report: table['report'] } : {});
    return { table: next, left: memory };
  }
  const before = left.get('aggregates');
  memory.delete('aggregates');
  const { report: _report, ...rest } = next;
  return { table: before ? { ...rest, ...before } : next, left: memory };
}

/** The keys of `report` and `grouping` each mode has a field for. */
const FIELDS: Record<TransmitMode, readonly string[]> = {
  every: ['report/min_interval', 'report/max_interval'],
  change: ['report/deadband', 'report/min_interval', 'report/debounce', 'report/max_interval'],
  interval: ['grouping/every'],
};

/**
 * An error of the table at `base` that none of the mode's fields shows, with its key, for the
 * Transmit choice. `elsewhere` are keys of `grouping` with a field of their own next to it.
 */
export function otherPolicyError(errors: ReadonlyMap<string, string>, base: string, mode: TransmitMode, elsewhere: readonly string[] = []): string | undefined {
  for (const [path, message] of errors) {
    const [table, key] = path.startsWith(`${base}/`) ? path.slice(base.length + 1).split('/') : [];
    const name = table === 'batch' ? 'grouping' : table;
    const field = `${name}/${name === 'grouping' && key === 'group_by' ? 'by' : key}`;
    const shown = FIELDS[mode].includes(field) || elsewhere.includes(field);
    if ((name === 'report' || name === 'grouping') && !shown) {
      return `${table}${key ? `.${key}` : ''}: ${message}`;
    }
  }
  return undefined;
}

/** A deadband typed as a plain number is written as one, and a percentage without spaces. */
function deadbandOf(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const text = value.replace(/\s+/g, '');
  return /^(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : parsePercent(text) !== null ? text : value;
}

/** What a table inherits, for `withTransmit`; `inheritedPolicies` gives it for a point. */
export interface Inherited {
  /** The report and grouping in force WITHOUT the table's own keys: library point, device, connector. */
  report: Config;
  grouping: Config;
  /** The library point itself: its `grouping` merges with the point's table first (library.rs). */
  libraryPoint?: Config;
}

/**
 * The point, or a device's or the connector's table, with its own `report` and `grouping` keys
 * written for `next`, given what it inherits. Writes only what differs from the inherited values.
 * Choosing aggregates writes an off value for each inherited report key that is not off ("0" for
 * durations, false for on_change, 0 for deadband), since a point with both an aggregate and a
 * non-passthrough report policy is refused (measure.rs check_resolved); leaving aggregates
 * removes those off values.
 *
 * A field `next` leaves out is inherited, and an off value switches a report field off; nothing
 * else stands in for an `every` that no table sets. Every reading switches off the change filters
 * (on_change, deadband, debounce) and leaves interval grouping; On change sets `on_change = true`
 * unless a deadband or debounce is in force. Every interval needs `by = "sample"`, written only when
 * nothing else implies it; held values under an inherited aggregate are written as
 * `aggregate = "last"`, which publishes the value held at the sample time. A deprecated `batch` of
 * the point is written as `grouping` when its grouping changes.
 */
export function withTransmit(point: Config, next: Transmit, inherited: Inherited): Config {
  const inheritedReport = tableOf(inherited.report);
  const inheritedGrouping = tableOf(inherited.grouping);
  const ownGrouping = tableOf(groupingOf(point));
  let grouping: Config = { ...ownGrouping };
  let aggregates: string[] = [];

  if (next.mode === 'interval') {
    aggregates = [...new Set(next.aggregates ?? [])];
    if (!aggregates.length && inheritedGrouping['aggregate'] !== undefined) {
      aggregates = ['last'];
    }
    if (!aggregates.length) {
      delete grouping['aggregate'];
    } else if (!sameList(aggregateList(ownGrouping['aggregate'] ?? inheritedGrouping['aggregate']), aggregates)) {
      if (sameList(aggregateList(inheritedGrouping['aggregate']), aggregates)) {
        delete grouping['aggregate'];
      } else {
        grouping['aggregate'] = aggregates.length === 1 ? aggregates[0] : aggregates;
      }
    }
    if ((ownGrouping['every'] ?? inheritedGrouping['every']) !== next.every) {
      if (next.every === undefined || inheritedGrouping['every'] === next.every) {
        delete grouping['every'];
      } else {
        grouping['every'] = next.every;
      }
    }
    delete grouping['window'];
    // An aggregate without `by` chooses "sample" at its level (measure.rs merge_grouping_level),
    // whatever the connector or device chose, unless the library point it merges with first sets
    // another `by`. Without an aggregate of its own, the point groups as it inherits.
    const libraryBy = tableOf(groupingOf(tableOf(inherited.libraryPoint)))['by'];
    const needsBy =
      grouping['aggregate'] !== undefined ? libraryBy !== undefined && libraryBy !== 'sample' : inheritedGrouping['by'] !== 'sample';
    if (needsBy && grouping['by'] !== 'sample') {
      const { by: _by, ...others } = grouping;
      grouping = { by: 'sample', ...others };
    } else if (!needsBy && grouping['by'] !== 'sample') {
      delete grouping['by'];
    }
  } else {
    delete grouping['aggregate'];
    delete grouping['every'];
    if (grouping['by'] === 'sample') {
      delete grouping['by'];
    }
    if ((grouping['by'] ?? inheritedGrouping['by']) === 'sample') {
      grouping['by'] = 'time';
      delete grouping['window'];
    }
  }

  const report: Config = { ...tableOf(point['report']) };
  const own = (key: ReportKey) => report[key];
  /** The key off: kept when it is off already, inherited when the inherited value is off. */
  const switchOff = (key: ReportKey) => {
    if (isOff(key, own(key) ?? inheritedReport[key])) {
      return;
    }
    if (isOff(key, inheritedReport[key])) {
      delete report[key];
    } else {
      report[key] = offValue(key);
    }
  };
  /** The key at `value`, or inherited when `value` is undefined. */
  const setTo = (key: ReportKey, value: unknown) => {
    if (value === undefined) {
      delete report[key];
      return;
    }
    const same = (a: unknown) => (isOff(key, a) && isOff(key, value)) || a === value;
    if (same(own(key) ?? inheritedReport[key])) {
      return;
    }
    if (same(inheritedReport[key])) {
      delete report[key];
    } else {
      report[key] = isOff(key, value) ? offValue(key) : value;
    }
  };
  const nextValue = (key: Exclude<ReportKey, 'on_change'>) => (key === 'deadband' ? deadbandOf(next.deadband) : next[key]);

  if (aggregates.length) {
    REPORT_KEYS.forEach(switchOff);
  } else if (next.mode === 'every') {
    (['on_change', 'deadband', 'debounce'] as const).forEach(switchOff);
    MODE_KEYS.every.forEach(key => setTo(key, nextValue(key)));
  } else {
    MODE_KEYS[next.mode].forEach(key => setTo(key, nextValue(key)));
    const inForce = (key: ReportKey) => own(key) ?? inheritedReport[key];
    const filters = !isOff('deadband', inForce('deadband')) || !isOff('debounce', inForce('debounce'));
    if (next.mode === 'change' && !filters) {
      setTo('on_change', true);
    } else if (next.mode === 'change' && own('on_change') === false) {
      // A deadband or debounce filters changes anyway (report.rs filters_changes): the off value goes.
      delete report['on_change'];
    }
  }

  const result: Config = { ...point };
  if (!sameTable(report, tableOf(point['report']))) {
    if (Object.keys(report).length) {
      result['report'] = report;
    } else {
      delete result['report'];
    }
  }
  if (!sameTable(grouping, ownGrouping)) {
    delete result['batch'];
    if (Object.keys(grouping).length) {
      result['grouping'] = grouping;
    } else {
      delete result['grouping'];
    }
  }
  return result;
}

/** A table's groupings under the policies it left, by `by`, or '' for none. */
export type LeftPolicies = ReadonlyMap<string, Config>;

/**
 * A table with another policy of its own (`grouping.by`), as Group by in Connector settings sets it:
 * without the keys of the former one, which the connectors refuse next to it. A policy it had before
 * comes back as it was, for a choice taken back. "sample" starts with a period of its own, if the
 * table has none. Without `by`, the table groups by nothing of its own.
 */
export function switchGroupBy(table: Config, by: string | undefined, left: LeftPolicies): { table: Config; left: LeftPolicies } {
  const { grouping: _grouping, batch: _batch, ...rest } = table;
  const own = tableOf(groupingOf(table));
  const from = own['by'] ?? (own['aggregate'] === undefined ? '' : 'sample');
  const { by: _by, window, every, aggregate, ...others } = own;
  const fresh = withoutOtherPolicies({
    by,
    ...(by !== undefined && { window, aggregate, every: every ?? (by === 'sample' ? FIRST_PERIOD : undefined) }),
    ...others,
  });
  const grouping = left.get(by ?? '') ?? fresh;
  const next = new Map(left).set(from, withoutOtherPolicies(own));
  next.delete(by ?? '');
  return { table: Object.keys(grouping).length ? { ...rest, grouping } : rest, left: next };
}

const DAY_MS = 86_400_000;

/**
 * 86,400 s divided by the interval that bounds the choice: `every` for Every interval, times the
 * number of aggregates; else the longer of the read interval and `min_interval`. A heartbeat adds
 * nothing to the maximum. Undefined when nothing bounds it: a received point without
 * `min_interval`, or a sampling interval of "0" (the server's fastest).
 */
export function valuesPerDay(readInterval: string | undefined, transmit: Transmit): number | undefined {
  if (transmit.mode === 'interval') {
    const every = parseDuration(transmit.every);
    return every ? Math.floor(DAY_MS / every) * Math.max(1, transmit.aggregates?.length ?? 0) : undefined;
  }
  const bounds = [parseDuration(readInterval), parseDuration(transmit.min_interval)].filter(
    (ms): ms is number => ms !== undefined && ms > 0
  );
  return bounds.length ? Math.floor(DAY_MS / Math.max(...bounds)) : undefined;
}

/** C's isspace(), which the connectors trim (library.rs `trim_c`). */
const C_SPACE = /^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g;
const U64_MAX = 18446744073709551615n;

/**
 * Durations as the connectors read them ("500ms", "2s", "1.5m", "1h", "0"), in ms; undefined when
 * not one. A decimal number and an optional unit (`ms` in whole milliseconds, `s`, `m` or `h`; none
 * means seconds), as config.rs `parse_duration` reads them: "1h30m", signs and exponents are not
 * durations.
 */
export function parseDuration(text: unknown): number | undefined {
  if (typeof text !== 'string') {
    return undefined;
  }
  const s = text.replace(C_SPACE, '');
  const at = s.search(/[^0-9.]/);
  const number = at < 0 ? s : s.slice(0, at);
  const unit = at < 0 ? '' : s.slice(at).replace(C_SPACE, '');
  if (!/^[0-9]+(\.[0-9]+)?$/.test(number)) {
    return undefined;
  }
  if (unit === 'ms') {
    return !number.includes('.') && BigInt(number) <= U64_MAX ? Number(number) : undefined;
  }
  const scale = unit === '' || unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : undefined;
  if (scale === undefined) {
    return undefined;
  }
  const seconds = Number(number) * scale;
  // Duration::try_from_secs_f64 takes up to u64::MAX seconds; to the nanosecond, as a Duration holds it.
  return seconds < 2 ** 64 ? Math.round(seconds * 1e9) / 1e6 : undefined;
}

/** "2 s", "500 ms", "10 min", "1 h": the largest unit that gives at most one decimal. */
export function formatDuration(ms: number): string {
  if (ms === 0) {
    return '0 s';
  }
  for (const [size, unit] of [
    [3_600_000, 'h'],
    [60_000, 'min'],
    [1000, 's'],
  ] as const) {
    if (ms >= size && Number.isInteger(Math.round(((ms * 10) / size) * 1e6) / 1e6)) {
      return `${Math.round((ms / size) * 10) / 10} ${unit}`;
    }
  }
  return `${ms} ms`;
}
