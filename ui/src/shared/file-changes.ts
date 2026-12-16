/**
 * The changes between two versions of a connector file or point library, by device and point: the
 * one source of the number of changes on the OT connectors tab, the list the number opens, and the
 * marks on changed points (design.md "Changes not installed yet"). An entry is a place that
 * differs, not a key or a line: a point, a device's settings, the settings of the file. A device
 * added or removed is one entry with its points, and so is a new file.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config, parseToml } from '../generated/config-builder';
import { addressSummary, displayValue, labelOf } from './form-model';
import { type AlarmSpec, type Condition, type EventSpec, type PointKind, alarmDefaults, alarmsOf, connectionAlarmsOf, eventDefaults, eventsOf, kindsOf, measurementCard, parameterCard } from './point-meta';
import { type LibraryCatalog } from './libraries';
import { type PointRow, pointAddress } from './points-model';
import { isSecretKey } from './secrets';
import { sameConfig } from './toml-write';
import { formatDuration, parseDuration } from './transmit';

export interface FileChange {
  /** Unique in the list. */
  id: string;
  /** What differs: `text` is a difference in comments or the layout only, or a text that can't be read. */
  place: 'text' | 'file' | 'settings' | 'device' | 'point';
  state: 'added' | 'removed' | 'changed';
  /** Where, such as "Pump01 · bearingTemperature". */
  title: string;
  /** What changed there, each in a few words. */
  details: string[];
  /** The device's index in the version after; undefined in a library, or when the device is gone. */
  device?: number;
  /** The point's index among its device's own in the version after; undefined when it is gone. */
  point?: number;
}

const isTable = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
const tablesOf = (value: unknown): Config[] => (Array.isArray(value) ? value.map(v => (isTable(v) ? v : {})) : []);
const nameOf = (table: Config, key: string): string => displayValue(table[key]);
const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

// --- matching ---------------------------------------------------------------------------------

/**
 * The index in `after` of what each entry of `before` became: the first free one of its name, or
 * else the only one at its address that no other name claims.
 */
function matched(before: readonly Config[], after: readonly Config[], nameKey: string, addressKey: string): (number | undefined)[] {
  const free = new Set(after.keys());
  const found = before.map(old => {
    const at = [...free].find(i => nameOf(after[i], nameKey) === nameOf(old, nameKey));
    if (at !== undefined) {
      free.delete(at);
    }
    return at;
  });
  const atAddress = (table: Config, address: unknown) => isTable(table[addressKey]) && sameConfig(table[addressKey], address);
  before.forEach((old, i) => {
    const address = old[addressKey];
    if (found[i] !== undefined || !isTable(address)) {
      return;
    }
    const candidates = [...free].filter(j => atAddress(after[j], address));
    const rivals = before.filter((other, j) => found[j] === undefined && atAddress(other, address));
    if (candidates.length === 1 && rivals.length === 1) {
      found[i] = candidates[0];
      free.delete(candidates[0]);
    }
  });
  return found;
}

// --- words ------------------------------------------------------------------------------------

/** The keys whose form label says more than the key, by their path in a point, device or connector. */
const WORDS: Readonly<Record<string, string>> = {
  datatype: 'Data type',
  poll_interval: 'Cyclic read rate',
  points_from: 'Point libraries',
  'report.min_interval': 'At most every',
  'report.max_interval': 'Heartbeat',
  'grouping.every': 'Every',
  'grouping.aggregate': 'Aggregates',
  'meta.parameter.set': 'Parameter set',
  'meta.parameter.group': 'Parameter group',
  'meta.parameter.key': 'Parameter key',
  'meta.parameter.fragment': 'Parameter fragment',
  'meta.measurement.type': 'Measurement type',
  'meta.measurement.fragment': 'Measurement fragment',
  'meta.measurement.series': 'Series',
  'meta.measurement.group': 'Measurement group',
  'meta.alarm.after': 'Raise after',
  'meta.alarm.repeat_after': 'Repeat after',
  'measurement.type': 'Measurement type',
  'measurement.fragment': 'Measurement fragment',
};
/** Switches: what their value says, true first. */
const SWITCHES: Readonly<Record<string, readonly [string, string]>> = {
  enabled: ['Enabled', 'Disabled'],
  subscribe: ['Subscription', 'Cyclic read'],
  'report.on_change': ['On change', 'Every reading'],
};
/** The value an absent switch means. */
const SWITCH_DEFAULTS: Readonly<Record<string, boolean>> = { enabled: true, subscribe: true, 'report.on_change': false };

/** A value in a few words: durations as people read them, lists with commas. */
function valueText(key: string, value: unknown): string {
  if (Array.isArray(value) && value.every(v => typeof v !== 'object')) {
    return value.join(', ');
  }
  const ms = /(interval|debounce|every|window|timeout)$/.test(key) ? parseDuration(value) : undefined;
  return ms === undefined ? displayValue(value) : formatDuration(ms);
}

/** One key that differs, such as "Unit °C, was K"; a secret without its value. */
function keyWords(at: string, before: unknown, after: unknown): string {
  const path = at.replace(/^connector\./, '');
  const key = path.split('.').pop()!;
  const label = WORDS[path] ?? labelOf(key);
  const secret = [before, after].some(v => v !== undefined) && isSecretKey(key);
  const switched = SWITCHES[path];
  if (switched && [before, after].every(v => v === undefined || typeof v === 'boolean')) {
    return switched[(after ?? SWITCH_DEFAULTS[path]) ? 0 : 1];
  }
  const structure = [before, after].some(v => isTable(v) || (Array.isArray(v) && v.some(isTable)));
  if (secret || structure) {
    return `${label} ${before === undefined ? 'added' : after === undefined ? 'removed' : 'changed'}`;
  }
  const was = before === undefined ? '' : valueText(key, before);
  if (after === undefined) {
    return was ? `${label} removed, was ${was}` : `${label} removed`;
  }
  return `${label} ${valueText(key, after)}${was ? `, was ${was}` : ''}`;
}

/** The keys that differ between two tables, nested tables key by key, without those in `skip`. */
function tableWords(before: Config, after: Config, skip: readonly string[] = [], prefix = ''): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(key => {
    const path = prefix + key;
    const [was, is] = [before[key], after[key]];
    if (skip.includes(path) || sameConfig(was, is)) {
      return [];
    }
    if ((isTable(was) && (isTable(is) || is === undefined)) || (isTable(is) && was === undefined)) {
      const words = tableWords(isTable(was) ? was : {}, isTable(is) ? is : {}, skip, `${path}.`);
      return words.length ? words : skip.some(s => s.startsWith(`${path}.`)) ? [] : [keyWords(path, was, is)];
    }
    return [keyWords(path, was, is)];
  });
}

function conditionText(when: Condition | undefined): string {
  if (!when) {
    return 'on change';
  }
  switch (when.op) {
    case 'true':
      return 'while true';
    case 'above':
    case 'below':
      return `${when.op} ${when.value}${when.hysteresis === undefined ? '' : `, hysteresis ${when.hysteresis}`}`;
    default:
      return `${when.op === 'equals' ? 'equals' : 'not equal to'} ${when.values.join(', ')}`;
  }
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** What an alarm or event says, part by part, to tell which parts changed. */
function specParts(spec: AlarmSpec | EventSpec, defaults: { severity?: string; text: string }): string[] {
  return [
    conditionText(spec.when),
    ...(defaults.severity ? [`severity ${capital((spec as AlarmSpec).severity ?? defaults.severity)}`] : []),
    ...((spec as EventSpec).every ? ['every sample'] : []),
    ...(spec.text ? [`text "${spec.text}"`] : []),
  ];
}

/** The alarms or events added, removed and changed, each found by its type. */
function specWords(kind: 'alarm' | 'event', before: Config, after: Config): string[] {
  const label = kind === 'alarm' ? 'Alarm' : 'Event';
  const read = (point: Config) => {
    const id = nameOf(point, 'id');
    const specs: (AlarmSpec | EventSpec)[] = kind === 'alarm' ? alarmsOf(point) : eventsOf(point);
    const defaults = kind === 'alarm' ? alarmDefaults(id) : eventDefaults(id);
    return specs.map(spec => ({ type: spec.type ?? defaults.type, own: spec.type, parts: specParts(spec, defaults), spec }));
  };
  const old = read(before);
  const now = read(after);
  const free = new Set(old);
  const words = now.flatMap(spec => {
    // A type that follows the point's id follows it when the point is renamed.
    const was = [...free].find(o => o.type === spec.type) ?? [...free].find(o => o.own === undefined && spec.own === undefined);
    if (!was) {
      return [`${label} ${spec.type} added: ${spec.parts.join(', ')}`];
    }
    free.delete(was);
    if (sameConfig(was.spec, spec.spec)) {
      return [];
    }
    const changed = spec.parts.filter(p => !was.parts.includes(p));
    return [`${label} ${spec.type}: ${changed.length ? changed.join(', ') : 'changed'}`];
  });
  return [...words, ...[...free].map(o => `${label} ${o.type} removed`)];
}

/** The kinds whose cards are switches, as On or Off in the point's drawer. */
function switchWords(before: Config, after: Config): string[] {
  const words: string[] = [];
  const [measured, measures] = [measurementCard(before), measurementCard(after)];
  if (measured.on !== measures.on) {
    words.push(`Measurement ${measures.on ? 'added' : 'removed'}`);
  }
  const [settable, sets] = [parameterCard(before), parameterCard(after)];
  if (settable.on !== sets.on) {
    words.push(`Parameter ${sets.on ? 'added' : 'removed'}`);
  }
  return words;
}

/** The keys of `meta` that make a point something in Cumulocity. */
const CARD_KEYS = ['measurement', 'alarm', 'event', 'parameter'] as const;

/**
 * What a point that overrides a library's says about its kinds. The file has only what differs from
 * the library, so these words tell what is set here, and not what the point becomes.
 */
function overrideWords(before: Config, after: Config): string[] {
  return CARD_KEYS.flatMap(key => {
    const [was, is] = [before['meta']?.[key], after['meta']?.[key]];
    if (sameConfig(was, is)) {
      return [];
    }
    if (is === undefined || typeof is === 'boolean') {
      return [`${capital(key)} ${is === undefined ? 'as in the library' : is ? 'on' : 'off'}`];
    }
    if (!isTable(is)) {
      return key === 'alarm' || key === 'event' ? specWords(key, before, after) : [keyWords(`meta.${key}`, was, is)];
    }
    const words = tableWords(isTable(was) ? was : {}, is, [], `meta.${key}.`);
    return key === 'alarm' || key === 'event' ? [`${capital(key)}: ${words.map(w => w.charAt(0).toLowerCase() + w.slice(1)).join(', ')}`] : words;
  });
}

/** A point's changes in words; one that `overrides` a library's has only what differs from it. */
function pointWords(protocol: string, before: Config, after: Config, overrides: boolean): string[] {
  const words: string[] = [];
  const skip = ['id', 'meta.alarm', 'meta.event'];
  if (nameOf(before, 'id') !== nameOf(after, 'id')) {
    words.push(`Renamed, was ${nameOf(before, 'id') || 'without an id'}`);
  }
  const [was, is] = [pointAddress(protocol, before), pointAddress(protocol, after)];
  if (was !== is) {
    skip.push('address');
    words.push(is ? `Address ${is}${was && `, was ${was}`}` : overrides ? 'Address as in the library' : `Address removed, was ${was}`);
  }
  if (overrides) {
    return [...words, ...tableWords(before, after, [...skip, ...CARD_KEYS.map(key => `meta.${key}`)]), ...overrideWords(before, after)];
  }
  const switched = switchWords(before, after);
  // A switch that writes `measurement = false` or `parameter = true` is already told.
  for (const key of ['measurement', 'parameter']) {
    if ([before, after].some(p => typeof p['meta']?.[key] === 'boolean')) {
      skip.push(`meta.${key}`);
    }
  }
  return [...words, ...tableWords(before, after, skip), ...switched, ...specWords('alarm', before, after), ...specWords('event', before, after)];
}

/** What a new point is: its data type and unit, then what it becomes. */
function newPointWords(point: Config): string[] {
  const kinds = kindsOf(point).filter(k => k !== 'alarm' && k !== 'event');
  const type = [point['datatype'], point['unit']].filter(v => typeof v === 'string' && v).join(', ');
  return [type ? `Added: ${type}` : 'Added', ...kinds.map(k => `${capital(k)} added`), ...specWords('alarm', { id: point['id'] }, point), ...specWords('event', { id: point['id'] }, point)];
}

/** What a new override sets, such as "Added: alarm off". */
function overrideAdded(protocol: string, point: Config): string[] {
  const words = pointWords(protocol, { id: point['id'] }, point, true);
  return ['Override added', ...words];
}

// --- the changes ------------------------------------------------------------------------------

/**
 * Whether a point of the device overrides a library's: a library that the device lists has its id.
 * While a library isn't known, one without an address must be meant for it, as every point needs one.
 */
function overridesOf(device: Config, protocol: string, catalog: LibraryCatalog | undefined): (point: Config) => boolean {
  const refs: unknown[] = Array.isArray(device['points_from']) ? device['points_from'] : [];
  const ids = new Set(refs.flatMap(ref => tablesOf(catalog?.get(protocol, String(ref))?.config?.['point']).map(point => point['id'])));
  return point => refs.length > 0 && (point['address'] === undefined || ids.has(point['id']));
}

/**
 * The changes of the points of one device (`d` after the edit) or of a library (no `d`), by which
 * points override a library's, `overridden` before and `overrides` after.
 */
function pointChanges(
  protocol: string,
  before: readonly Config[],
  after: readonly Config[],
  device: string | undefined,
  d: number | undefined,
  overridden: (point: Config) => boolean = () => false,
  overrides = overridden
): FileChange[] {
  const title = (point: Config) => [device, nameOf(point, 'id') || 'Point without an id'].filter(Boolean).join(' · ');
  const base = { place: 'point' as const, ...(d === undefined ? {} : { device: d }) };
  const places = matched(before, after, 'id', 'address');
  const from = new Map(places.flatMap((to, i) => (to === undefined ? [] : [[to, before[i]] as const])));
  return [
    ...after.flatMap((point, p): FileChange[] => {
      const old = from.get(p);
      if (!old) {
        return [{ ...base, id: `${d}/point/${p}`, state: 'added', title: title(point), details: overrides(point) ? overrideAdded(protocol, point) : newPointWords(point), point: p }];
      }
      if (sameConfig(old, point)) {
        return [];
      }
      const words = pointWords(protocol, old, point, overridden(old) && overrides(point));
      return [{ ...base, id: `${d}/point/${p}`, state: 'changed', title: title(point), details: words.length ? words : ['Changed'], point: p }];
    }),
    ...before.flatMap((point, i): FileChange[] =>
      places[i] === undefined ? [{ ...base, id: `${d}/gone/${i}`, state: 'removed', title: title(point), details: ['Deleted'] }] : []
    ),
  ];
}

/** The alarm on a device's connection, which is a table as a point's alarm is. */
function connectionWords(before: Config, after: Config): string[] {
  const [was, is] = [before['meta']?.alarm, after['meta']?.alarm];
  if (sameConfig(was, is)) {
    return [];
  }
  const [had, has] = [before, after].map(device => connectionAlarmsOf(device).length);
  if (!has) {
    return had ? ['Connection alarm removed'] : [];
  }
  const words = isTable(is) ? tableWords(isTable(was) ? was : {}, is, [], 'meta.alarm.').map(w => w.charAt(0).toLowerCase() + w.slice(1)) : has > 1 ? [`${has} alarms`] : [];
  return [`Connection alarm${had ? '' : ' added'}${words.length ? `: ${words.join(', ')}` : had ? ' changed' : ''}`];
}

/** The differences between two parsed versions. */
function configChanges(before: Config, after: Config, catalog: LibraryCatalog | undefined): FileChange[] {
  const library = isTable(after['library']) || isTable(before['library']);
  const protocol = displayValue(after[library ? 'library' : 'connector']?.['protocol']);
  const changes: FileChange[] = [];
  const settings = tableWords(before, after, ['device', 'point']);
  if (settings.length) {
    changes.push({ id: 'file', place: 'file', state: 'changed', title: library ? 'Library settings' : 'Connector settings', details: settings });
  }
  if (library) {
    return [...changes, ...pointChanges(protocol, tablesOf(before['point']), tablesOf(after['point']), undefined, undefined)];
  }
  const old = tablesOf(before['device']);
  const now = tablesOf(after['device']);
  const places = matched(old, now, 'name', 'protocol_address');
  const from = new Map(places.flatMap((to, i) => (to === undefined ? [] : [[to, old[i]] as const])));
  // "1 point, more from demo-sim": how many a library gives is not in the file.
  const points = (device: Config) => {
    const own = tablesOf(device['point']).length;
    const libraries = Array.isArray(device['points_from']) ? device['points_from'].filter(l => typeof l === 'string') : [];
    if (!libraries.length) {
      return count(own, 'point');
    }
    return `${own ? `${count(own, 'point')}, more` : 'points'} from ${libraries.join(', ')}`;
  };
  now.forEach((device, d) => {
    const name = nameOf(device, 'name') || `Device ${d + 1}`;
    const was = from.get(d);
    if (!was) {
      const address = addressSummary(protocol, device['protocol_address']);
      changes.push({ id: `${d}`, place: 'device', state: 'added', title: name, details: [`Device added: ${[address, points(device)].filter(Boolean).join(', ')}`], device: d });
      return;
    }
    const renamed = nameOf(was, 'name') !== nameOf(device, 'name');
    const words = [...(renamed ? [`Renamed, was ${nameOf(was, 'name') || 'without a name'}`] : []), ...tableWords(was, device, ['name', 'point', 'meta.alarm']), ...connectionWords(was, device)];
    if (words.length) {
      changes.push({ id: `${d}/settings`, place: 'settings', state: 'changed', title: `${name} · Device settings`, details: words, device: d });
    }
    changes.push(...pointChanges(protocol, tablesOf(was['point']), tablesOf(device['point']), name, d, overridesOf(was, protocol, catalog), overridesOf(device, protocol, catalog)));
  });
  old.forEach((device, i) => {
    if (places[i] === undefined) {
      changes.push({ id: `gone/${i}`, place: 'device', state: 'removed', title: nameOf(device, 'name') || `Device ${i + 1}`, details: [`Device deleted with ${points(device)}`] });
    }
  });
  return changes;
}

function compare(before: string, after: string, catalog: LibraryCatalog | undefined): FileChange[] {
  if (before === after) {
    return [];
  }
  const text = (id: string, details: string): FileChange[] => [{ id, place: 'text', state: 'changed', title: 'File', details: [details] }];
  let now: Config;
  let old: Config;
  try {
    now = parseToml(after);
    old = parseToml(before);
  } catch {
    return text('unreadable', 'Not readable yet, see Changes');
  }
  if (!before.trim()) {
    const devices = tablesOf(now['device']);
    const points = [now, ...devices].reduce((sum, table) => sum + tablesOf(table['point']).length, 0);
    return [{ id: 'file', place: 'file', state: 'added', title: 'New file', details: [[...(now['library'] ? [] : [count(devices.length, 'device')]), count(points, 'point')].join(', ')] }];
  }
  const changes = configChanges(old, now, catalog);
  return changes.length ? changes : text('text', 'Only comments or the layout differ');
}

/** The newest comparisons: the tab asks again for every draft whenever something on it changes. */
const recent: { before: string; after: string; catalog?: LibraryCatalog; changes: readonly FileChange[] }[] = [];
const KEPT = 20;

/**
 * The places where `after` differs from `before`, in the file's order; none when the texts are
 * equal. The `catalog` tells which points override a library's.
 */
export function fileChanges(before: string, after: string, catalog?: LibraryCatalog): readonly FileChange[] {
  const known = recent.find(r => r.before === before && r.after === after && r.catalog === catalog);
  if (known) {
    return known.changes;
  }
  const changes = compare(before, after, catalog);
  recent.unshift({ before, after, catalog, changes });
  recent.length = Math.min(recent.length, KEPT);
  return changes;
}

/** What History says about a version: its changes since the one before it, or a note without any. */
export interface VersionChanges {
  changes: readonly FileChange[];
  note?: string;
}

/**
 * What changed in the version `text` since the one before it, `older`; undefined when there is
 * none. A `text` that is undefined could not be read.
 */
export function versionChanges(text: string | undefined, older: { text: string | undefined } | undefined, catalog?: LibraryCatalog): VersionChanges {
  const note = (words: string): VersionChanges => ({ changes: [], note: words });
  if (text === undefined) {
    return note('Not readable');
  }
  if (!older) {
    // Not "first": Cumulocity deletes old snapshots by its retention rules.
    return note('Oldest version kept');
  }
  if (older.text === undefined) {
    return note('The version before is not readable');
  }
  if (older.text === text) {
    return note('Same as the version before');
  }
  const changes = fileChanges(older.text, text, catalog);
  const only = changes.length === 1 && changes[0].place === 'text' ? changes[0] : undefined;
  return only ? note(only.id === 'unreadable' ? 'Not compared: a syntax error in this version or the one before' : only.details[0]) : { changes };
}

// --- the marks in the form --------------------------------------------------------------------

/** What the gateway has of a file, and where the file in the editor differs from it. */
export interface Installed {
  config: Config;
  changes: readonly FileChange[];
}

/** The content `before` with its `changes`; undefined without content, or when it can't be read. */
export function installedOf(before: string, changes: readonly FileChange[]): Installed | undefined {
  try {
    return before.trim() ? { config: parseToml(before), changes } : undefined;
  } catch {
    return undefined;
  }
}

/** The row keys of the own points of device `d`, or of a library, that `changes` lists. */
export function changedKeys(changes: readonly FileChange[], d: number | undefined): Set<string> {
  return new Set(changes.filter(c => c.place === 'point' && c.device === d && c.point !== undefined).map(c => `own:${c.point}`));
}

/**
 * The device of the version before that device `d` of the version after was; undefined for a new
 * device, whose points have no marks of their own.
 */
export function deviceBefore(before: Config, after: Config, d: number): number | undefined {
  const at = matched(tablesOf(before['device']), tablesOf(after['device']), 'name', 'protocol_address').indexOf(d);
  return at < 0 ? undefined : at;
}

/** The kinds of a point that are not on the gateway yet, for New on its cards. */
export interface NewKinds {
  kinds: ReadonlySet<PointKind>;
  /** The types of the alarms and events, as in force. */
  alarms: ReadonlySet<string>;
  events: ReadonlySet<string>;
}

/**
 * What `row` becomes that its installed point doesn't. That one is found among `installed` by the
 * row's id, or for a renamed point by its address, when no row of `current` has its id any more.
 */
export function newKinds(row: PointRow, installed: readonly PointRow[], current: readonly PointRow[]): NewKinds {
  const ids = new Set(current.map(r => r.id));
  const old = installed.find(r => r.id === row.id) ?? installed.find(r => !!r.address && r.address === row.address && !ids.has(r.id));
  const had = new Set(old?.kinds ?? []);
  // A type left to its default follows the point's id, so a renamed point keeps its alarm.
  const anew = (read: (p: Config) => { type?: string }[], defaults: (id: string) => { type: string }) => {
    const was = old ? read(old.point) : [];
    const types = new Set(was.map(s => s.type ?? defaults(old!.id).type));
    const byDefault = was.some(s => s.type === undefined);
    return new Set(
      read(row.point)
        .filter(s => !types.has(s.type ?? defaults(row.id).type) && !(byDefault && s.type === undefined))
        .map(s => s.type ?? defaults(row.id).type)
    );
  };
  return { kinds: new Set(row.kinds.filter(k => !had.has(k))), alarms: anew(alarmsOf, alarmDefaults), events: anew(eventsOf, eventDefaults) };
}
