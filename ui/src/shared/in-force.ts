/**
 * The value in force of each field of the editor and where it comes from, so an empty field can
 * show what applies as its placeholder and its hint can name the source: the point, a point
 * library, the device, the connector, a default, or for a sampling interval the poll interval.
 *
 * The rules are the connectors': the intervals as impl/rust/crates/sdk/src/config.rs resolves them
 * (contract §3.1), `report` and `grouping` key by key over `[connector]`, the device, the library
 * point and the point (§5.3, §5.5, with `batch` read as `grouping`), the measurement names by §5.5
 * with the docs site's grouped-output engine (src/generated/batch.ts), and the device type from the
 * first library that declares one (§3.4). They only drive what the form shows: the gateway
 * resolves on its own.
 */
import { groupingOf, levelNaming, type LevelNaming } from '../generated/batch';
import { type Config, getAt } from '../generated/config-builder';
import { type LibraryCatalog, resolveDevice } from './libraries';

/** Where a value in force comes from. */
export type Source = 'point' | 'library' | 'device' | 'connector' | 'default' | 'poll';

export interface InForce<T = unknown> {
  value: T | undefined;
  source: Source;
  /** For source 'library': the library's name. */
  library?: string;
}

/**
 * A point and what it inherits. An inherited row passes its library point as `point` and as
 * `libraryPoint` (or leaves `libraryPoint` out and names the `library`): its values then count
 * as the library's.
 */
export interface PointContext {
  config: Config;
  /** The device's index; undefined for a point library. */
  device?: number;
  /** The point's own table (for an inherited row, the library point). */
  point: Config;
  /** What the point patches or inherits from its library, and that library's name. */
  libraryPoint?: Config;
  library?: string;
}

/** A point's poll interval when no level sets one (config.rs `default_poll_interval`). */
export const DEFAULT_POLL_INTERVAL = '2s';

export const REPORT_KEYS = ['on_change', 'deadband', 'min_interval', 'max_interval', 'debounce'] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export const GROUPING_KEYS = ['by', 'every', 'window', 'aggregate'] as const;
export type GroupingKey = (typeof GROUPING_KEYS)[number];

const isTable = (value: unknown): value is Config =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
const tableOf = (value: unknown): Config => (isTable(value) ? value : {});
/** Whether a level sets a key: an empty text is no value, as `setAt` writes none. */
const isSet = (value: unknown): boolean => value !== undefined && value !== null && value !== '';

const protocolOf = (config: Config): string => String(config?.['connector']?.protocol ?? config?.['library']?.protocol ?? '');

function deviceOf(config: Config, d: number | undefined): Config {
  const devices: unknown[] = Array.isArray(config?.['device']) ? config['device'] : [];
  return d === undefined ? {} : tableOf(devices[d]);
}

/** A level of a point: its own table or the library point, with the source its values have. */
interface PointLevels {
  own: Config;
  lib: Config;
  library?: string;
}

const sameTable = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The point's own table and its library point; an inherited row has no table of its own. */
function levelsOf(ctx: PointContext): PointLevels {
  const point = tableOf(ctx.point);
  const inherited = ctx.libraryPoint !== undefined ? sameTable(point, ctx.libraryPoint) : ctx.library !== undefined;
  if (inherited) {
    return { own: {}, lib: ctx.libraryPoint ?? point, library: ctx.library };
  }
  return { own: point, lib: tableOf(ctx.libraryPoint), library: ctx.library };
}

/** The first level that sets a value, most specific first. */
function firstSet<T>(levels: readonly [unknown, Source][], library: string | undefined): InForce<T> | undefined {
  for (const [value, source] of levels) {
    if (isSet(value)) {
      return source === 'library' ? { value: value as T, source, library } : { value: value as T, source };
    }
  }
  return undefined;
}

/** Whether a connector file publishes grouped measurements itself: `output = "group"`, or its deprecated name `"measurements"`. */
export function isGrouped(config: Config): boolean {
  const output = config?.['connector']?.output;
  return output === 'group' || output === 'measurements';
}

function pollOf(config: Config, d: number | undefined, levels: PointLevels): InForce<string> {
  return (
    firstSet<string>(
      [
        [levels.own['poll_interval'], 'point'],
        [levels.lib['poll_interval'], 'library'],
        [deviceOf(config, d)['poll_interval'], 'device'],
        [config?.['connector']?.poll_interval, 'connector'],
      ],
      levels.library
    ) ?? { value: DEFAULT_POLL_INTERVAL, source: 'default' }
  );
}

function samplingOf(config: Config, d: number | undefined, levels: PointLevels): InForce<string> {
  return (
    firstSet<string>(
      [
        [levels.own['sampling_interval'], 'point'],
        [levels.lib['sampling_interval'], 'library'],
        [deviceOf(config, d)['sampling_interval'], 'device'],
        [config?.['connector']?.sampling_interval, 'connector'],
      ],
      levels.library
    ) ?? { value: pollOf(config, d, levels).value, source: 'poll' }
  );
}

const NO_POINT: PointLevels = { own: {}, lib: {} };

/** point, library point, device, connector, default "2s" (config.rs). */
export function pollInterval(ctx: PointContext): InForce<string> {
  return pollOf(ctx.config, ctx.device, levelsOf(ctx));
}

/** point, library point, device, connector, then the poll interval in force (source 'poll'). OPC UA only matters. */
export function samplingInterval(ctx: PointContext): InForce<string> {
  return samplingOf(ctx.config, ctx.device, levelsOf(ctx));
}

/** Device d's poll interval: the device's, the connector's or 2 s. */
export function devicePollInterval(config: Config, d: number): InForce<string> {
  return pollOf(config, d, NO_POINT);
}

/** Device d's sampling interval: the device's, the connector's, else its poll interval in force. */
export function deviceSamplingInterval(config: Config, d: number): InForce<string> {
  return samplingOf(config, d, NO_POINT);
}

/** The connector's poll interval: its own or 2 s. */
export function connectorPollInterval(config: Config): InForce<string> {
  return pollOf(config, undefined, NO_POINT);
}

/** The connector's sampling interval: its own, else its poll interval in force. */
export function connectorSamplingInterval(config: Config): InForce<string> {
  return samplingOf(config, undefined, NO_POINT);
}

function reportOf(config: Config, d: number | undefined, levels: PointLevels): Record<ReportKey, InForce> {
  const tables: [Config, Source][] = [
    [tableOf(levels.own['report']), 'point'],
    [tableOf(levels.lib['report']), 'library'],
    [tableOf(deviceOf(config, d)['report']), 'device'],
    [tableOf(config?.['connector']?.report), 'connector'],
  ];
  const entries = REPORT_KEYS.map(key => {
    const found = firstSet(
      tables.map(([table, source]) => [table[key], source] as [unknown, Source]),
      levels.library
    );
    return [key, found ?? { value: undefined, source: 'default' }];
  });
  return Object.fromEntries(entries) as Record<ReportKey, InForce>;
}

/** Key by key, connector, device, library point, point (§5.3). Without the point, `ctx.point = {}`. */
export function reportInForce(ctx: PointContext): Record<ReportKey, InForce> {
  return reportOf(ctx.config, ctx.device, levelsOf(ctx));
}

/** One level's grouping keys with their sources, `aggregate` without `by` choosing "sample" there. */
function applyGrouping(
  into: Partial<Record<GroupingKey, InForce>>,
  table: Config,
  at: (key: string) => InForce['source'],
  library: string | undefined
): void {
  const inForce = (value: unknown, key: string): InForce => {
    const source = at(key);
    return source === 'library' ? { value, source, library } : { value, source };
  };
  for (const key of GROUPING_KEYS) {
    if (key in table && table[key] !== undefined) {
      into[key] = inForce(table[key], key);
    }
  }
  if ('aggregate' in table && !('by' in table)) {
    into.by = inForce('sample', 'aggregate');
  }
}

function groupingOfLevels(config: Config, d: number | undefined, levels: PointLevels): Record<GroupingKey, InForce> {
  const result: Partial<Record<GroupingKey, InForce>> = {};
  applyGrouping(result, tableOf(groupingOf(tableOf(config?.['connector']))), () => 'connector', undefined);
  applyGrouping(result, tableOf(groupingOf(deviceOf(config, d))), () => 'device', undefined);
  // The library point and the point merge first, as definitions of one point do (library.rs), and
  // the merged table is the point's level.
  const lib = tableOf(groupingOf(levels.lib));
  const own = tableOf(groupingOf(levels.own));
  applyGrouping(result, { ...lib, ...own }, key => (key in own ? 'point' : 'library'), levels.library);
  return Object.fromEntries(
    GROUPING_KEYS.map(key => [key, result[key] ?? { value: key === 'by' ? 'time' : undefined, source: 'default' }])
  ) as Record<GroupingKey, InForce>;
}

/** Key by key like report, `batch`/`group_by` read as `grouping`/`by` (§5.5); a table with aggregate and no by means by "sample". */
export function groupingInForce(ctx: PointContext): Record<GroupingKey, InForce> {
  return groupingOfLevels(ctx.config, ctx.device, levelsOf(ctx));
}

/**
 * The `report` and `grouping` a point inherits from the connector, its device and its library
 * point, without its own keys, as tables, and the library point: what `withTransmit` writes against.
 */
export function inheritedPolicies(ctx: PointContext): { report: Config; grouping: Config; libraryPoint?: Config } {
  const { lib, library } = levelsOf(ctx);
  const levels: PointLevels = { own: {}, lib, library };
  const values = (record: Record<string, InForce>) =>
    Object.fromEntries(Object.entries(record).filter(([, v]) => v.source !== 'default').map(([k, v]) => [k, v.value]));
  return {
    report: values(reportOf(ctx.config, ctx.device, levels)),
    grouping: values(groupingOfLevels(ctx.config, ctx.device, levels)),
    ...(Object.keys(lib).length ? { libraryPoint: lib } : {}),
  };
}

type Names = Record<keyof LevelNaming, InForce<string>>;

/**
 * The type, fragment and series of a point's measurements by §5.5 levels 1 to 5, as resolveName
 * resolves them in grouped output. In single output the measurement flow names them: from
 * meta.measurement, else its defaults (the protocol, the type, the point id) as source 'default'.
 */
export function measurementNamesInForce(ctx: PointContext): Names {
  const { own, lib, library } = levelsOf(ctx);
  const config = ctx.config;
  const grouped = isGrouped(config);
  const id = String(own['id'] ?? lib['id'] ?? '');

  // Level 1: the point's meta.measurement, the library point's patched by the point's own, as meta merges.
  const ownMeta = tableOf(own['meta']);
  const libMeta = tableOf(lib['meta']);
  const ownTable = isTable(ownMeta['measurement']) ? ownMeta['measurement'] : undefined;
  const merged =
    'measurement' in ownMeta
      ? ownTable && isTable(libMeta['measurement'])
        ? { ...libMeta['measurement'], ...ownTable }
        : ownMeta['measurement']
      : libMeta['measurement'];
  const pointSource = (key: string): InForce<string> =>
    ownTable && key in ownTable ? { value: '', source: 'point' } : { value: '', source: 'library', library };

  const levels: { table: unknown; at: (key: string) => InForce<string> }[] = [{ table: merged, at: pointSource }];
  const measurement = tableOf(config?.['connector']?.measurement);
  if (grouped) {
    levels.push({ table: deviceOf(config, ctx.device)['measurement'], at: () => ({ value: '', source: 'device' }) });
    levels.push({ table: measurement, at: () => ({ value: '', source: 'connector' }) });
  }
  const named = (key: keyof LevelNaming): InForce<string> | undefined => {
    for (const level of levels) {
      const value = levelNaming(level.table)[key];
      if (value) {
        // `group` names the type and the fragment a level does not name itself.
        const t = tableOf(level.table);
        const from = key !== 'series' && !(typeof t[key] === 'string' && t[key]) ? 'group' : key;
        return { ...level.at(from), value };
      }
    }
    return undefined;
  };

  // Level 4: the point id split at the connector's point_separator, in grouped output.
  const separator = grouped && typeof measurement['point_separator'] === 'string' ? measurement['point_separator'] : '';
  const at = separator ? id.indexOf(separator) : -1;
  const split =
    at > 0 && at + separator.length < id.length ? { prefix: id.slice(0, at), suffix: id.slice(at + separator.length) } : undefined;
  const fromSplit = (value: string | undefined): InForce<string> | undefined => (value ? { value, source: 'connector' } : undefined);

  // Level 5: the protocol for the type, the type for the fragment, the point id for the series.
  const type = named('type') ?? fromSplit(split?.prefix) ?? { value: protocolOf(config), source: 'default' };
  const fragment = named('fragment') ?? fromSplit(split?.prefix) ?? { value: type.value, source: 'default' };
  const series = named('series') ?? fromSplit(split?.suffix) ?? { value: id, source: 'default' };
  return { type, fragment, series };
}

/** The device's own type, else the first library that declares one (source 'library'), else value undefined. */
export function deviceTypeInForce(config: Config, d: number, catalog: LibraryCatalog | undefined): InForce<string> {
  const device = deviceOf(config, d);
  const own = device['type'];
  if (typeof own === 'string' && own.trim()) {
    return { value: own, source: 'device' };
  }
  const inherited = catalog ? resolveDevice(device, protocolOf(config), catalog).type : undefined;
  return inherited ? { value: inherited.name, source: 'library', library: inherited.library } : { value: undefined, source: 'default' };
}

/**
 * The library point device d's point `id` patches or inherits, and its library: what
 * `PointContext.libraryPoint` and `library` hold. Undefined when no library of the device has it.
 */
export function libraryPointOf(
  config: Config,
  d: number,
  catalog: LibraryCatalog | undefined,
  id: string
): { point: Config; library: string } | undefined {
  if (!catalog) {
    return undefined;
  }
  const { point: _own, ...device } = deviceOf(config, d);
  const found = resolveDevice(device, protocolOf(config), catalog).inherited.find(p => p.point['id'] === id);
  return found && { point: found.point, library: found.library };
}

/**
 * The library's value of a field of a point that overrides a library's, by the field's path in the
 * point, such as `/unit` or `/transform/offset`: what the point gets while its own is empty. An
 * address counts as a whole (contract §3.4), so one of its own leaves nothing of the library's.
 */
export function libraryValue(ctx: PointContext, path: string): InForce | undefined {
  const { own, lib, library } = levelsOf(ctx);
  if (path.startsWith('/address/') && own['address'] !== undefined) {
    return undefined;
  }
  const value = getAt(lib, path);
  return value === undefined || isTable(value) ? undefined : { value, source: 'library', library };
}

const HINTS: Record<Exclude<Source, 'library' | 'default'>, string> = {
  point: 'From the point',
  device: 'From the device',
  connector: 'From the connector',
  poll: 'From the poll interval',
};

/**
 * "From the point", "From pump-v2", "From the device", "From the connector", "Default: 2 s" or
 * "From the poll interval"; `format` writes the value of a default (formatDuration for "2 s").
 */
export function hintFor(inForce: InForce, format: (value: unknown) => string = String): string {
  if (inForce.source === 'library') {
    return inForce.library ? `From ${inForce.library}` : 'From the library';
  }
  if (inForce.source === 'default') {
    return inForce.value === undefined ? 'Default' : `Default: ${format(inForce.value)}`;
  }
  return HINTS[inForce.source];
}
