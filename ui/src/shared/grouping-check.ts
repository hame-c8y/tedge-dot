/**
 * The checks of `grouping` (contract §5.5) that the schema can't make, as the connectors make them
 * when they load a file (impl/rust/crates/sdk/src/measure.rs), and refuse all of it: each table as
 * written, for keys of another policy and durations out of range (`check_values`), and the policy
 * each point ends up with, for the duration it needs (`GroupBy::from_table`).
 *
 * A missing duration is reported once, at the table that chose the policy, so that the field next
 * to the choice shows it. The output doesn't matter: the connectors check it in single output, too.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config } from '../generated/config-builder';
import { type InForce, groupingInForce } from './in-force';
import { type LibraryCatalog, resolveDevice } from './libraries';
import { contextOf } from './point-views';
import { deviceRows, libraryRows } from './points-model';
import { parseDuration } from './transmit';
import { type FieldProblem, describePointer } from './validation';

export const isTable = (value: unknown): value is Config => typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);
export const tablesOf = (value: unknown): Config[] => (Array.isArray(value) ? value : []);

/** The policy each key belongs to. */
const POLICY_OF: Record<string, string> = { window: 'frame', every: 'sample', aggregate: 'sample' };
/** The duration a policy needs, with an example. */
const NEEDS: Record<string, { key: 'every' | 'window'; example: string }> = {
  sample: { key: 'every', example: '1m' },
  frame: { key: 'window', example: '500ms' },
};
/** The durations' ranges in milliseconds. */
const RANGES: Record<string, { min: number; max: number; text: string }> = {
  window: { min: 1, max: 60_000, text: 'From 1 ms to 60 s' },
  every: { min: 100, max: 3_600_000, text: 'From 100 ms to 1 h' },
};

export const problemAt = (config: Config, path: string, message: string): FieldProblem => ({ path, message, label: describePointer(config, path) });

/** The path of a key of the table's grouping, which has the older name `batch` in some files. */
export function pathOf(table: Config | undefined, base: string, key: string): string {
  return `${base}/${table?.['grouping'] === undefined && table?.['batch'] !== undefined ? 'batch' : 'grouping'}/${key}`;
}

/** Whether a library of the device isn't known, so that what its points set is open. */
export function isUnsure(device: Config, protocol: string, catalog: LibraryCatalog | undefined): boolean {
  return catalog ? resolveDevice({ ...device, point: [] }, protocol, catalog).missing.length > 0 : tablesOf(device['points_from']).length > 0;
}

/** One table's own grouping as written. What the schema reports, such as text that is no duration, is left to it. */
function tableProblems(config: Config, table: unknown, base: string): FieldProblem[] {
  const grouping = isTable(table) ? (table['grouping'] ?? table['batch']) : undefined;
  if (!isTable(table) || !isTable(grouping)) {
    return [];
  }
  const by = table['grouping'] === undefined ? grouping['group_by'] : grouping['by'];
  return Object.keys(POLICY_OF).flatMap(key => {
    if (grouping[key] === undefined) {
      return [];
    }
    if (['time', 'frame', 'sample'].includes(by) && by !== POLICY_OF[key]) {
      return [problemAt(config, pathOf(table, base, key), `does not apply to by = "${by}"`)];
    }
    const range = RANGES[key];
    const ms = range && parseDuration(grouping[key]);
    return ms !== undefined && (ms < range.min || ms > range.max) ? [problemAt(config, pathOf(table, base, key), range.text)] : [];
  });
}

/**
 * The grouping problems of a connector file. Switched off devices and points count for nothing, as
 * in the connectors. With a library that isn't known, or without a catalog, a missing duration is
 * only a warning: the library can set it.
 */
export function groupingProblems(config: Config, catalog: LibraryCatalog | undefined): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  const fields = tableProblems(config, config['connector'], '/connector');
  const warnings: FieldProblem[] = [];
  const protocol = String(config['connector']?.protocol ?? '');
  const reported = new Set<string>();
  tablesOf(config['device']).forEach((device, d) => {
    if (!isTable(device) || device['enabled'] === false) {
      return;
    }
    const base = `/device/${d}`;
    fields.push(...tableProblems(config, device, base), ...tablesOf(device['point']).flatMap((point, p) => tableProblems(config, point, `${base}/point/${p}`)));
    const unsure = isUnsure(device, protocol, catalog);
    for (const row of deviceRows(config, d, catalog)) {
      if (row.disabled) {
        continue;
      }
      const grouping = groupingInForce(contextOf(config, d, row));
      const needs = NEEDS[String(grouping.by.value)];
      if (!needs || grouping[needs.key].value !== undefined) {
        continue;
      }
      const source = grouping.by.source;
      // The library's choice shows at the point that patches it, else where the device names the library.
      const problem =
        source === 'connector'
          ? problemAt(config, pathOf(config['connector'], '/connector', needs.key), `Duration needed, such as ${needs.example}`)
          : source === 'device'
            ? problemAt(config, pathOf(device, base, needs.key), `Duration needed, such as ${needs.example}`)
            : row.path
              ? problemAt(config, pathOf(row.own, row.path, needs.key), `Duration needed, such as ${needs.example}`)
              : problemAt(config, `${base}/points_from`, `point "${row.id}" of "${row.library}" needs grouping.${needs.key}, such as ${needs.example}`);
      const once = row.path || source !== 'library' ? problem.path : `${problem.path} ${row.library}`;
      if (!reported.has(once)) {
        reported.add(once);
        (unsure ? warnings : fields).push(problem);
      }
    }
  });
  return { fields, warnings };
}

/**
 * The problem of a duration that a device or point lacks, for its own field: the table that chose
 * the policy has it, such as the connector's for a point that inherits `by = "sample"`.
 */
export function inheritedProblem(errors: ReadonlyMap<string, string>, grouping: Record<string, InForce>, key: 'every' | 'window', device: number | undefined): string | undefined {
  const source = grouping['by']?.source;
  const base = source === 'connector' ? '/connector' : source === 'device' ? `/device/${device}` : undefined;
  return base && grouping[key]?.value === undefined ? (errors.get(`${base}/grouping/${key}`) ?? errors.get(`${base}/batch/${key}`)) : undefined;
}

/**
 * The grouping problems of a point library. A policy without its duration is a warning: the device
 * or the connector that uses the library can set it.
 */
export function libraryGroupingProblems(config: Config): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  return {
    fields: tablesOf(config['point']).flatMap((point, p) => tableProblems(config, point, `/point/${p}`)),
    warnings: libraryRows(config).flatMap(row => {
      const grouping = groupingInForce(contextOf(config, undefined, row));
      const needs = NEEDS[String(grouping.by.value)];
      return needs && row.path && !row.disabled && grouping[needs.key].value === undefined
        ? [problemAt(config, pathOf(row.own, row.path, needs.key), `is not set; the device that uses the library needs it`)]
        : [];
    }),
  };
}
