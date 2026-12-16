/**
 * The checks of `report` (contract §5.3) that the schema can't make, as the connectors make them when
 * they load a file (impl/rust/crates/sdk/src):
 *
 * - One table's Heartbeat is longer than its At most every (report.rs `check_values`). Inheritance may
 *   bring the two together the other way around: the connectors then use twice At most every and log
 *   it (`effective`), so that is a warning.
 * - Aggregates use every reading, so no report policy may be in force at their point (measure.rs
 *   `check_resolved`).
 *
 * The second one is decided by the values in force. It is reported once, at the table that sets the
 * later of the two values, where it can be switched off without changing other points.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config } from '../generated/config-builder';
import { isTable, isUnsure, pathOf, problemAt, tablesOf } from './grouping-check';
import { type InForce, REPORT_KEYS, type ReportKey, type Source, groupingInForce, reportInForce } from './in-force';
import { type LibraryCatalog } from './libraries';
import { contextOf, durationText } from './point-views';
import { type PointRow, deviceRows, libraryRows } from './points-model';
import { aggregateList, formatDuration, isOn, parseDuration } from './transmit';
import { type FieldProblem } from './validation';

interface Problems {
  fields: FieldProblem[];
  warnings: FieldProblem[];
}

/** The report keys as the form names them. */
export const REPORT_LABELS: Record<ReportKey, string> = {
  on_change: 'On change',
  deadband: 'Deadband',
  min_interval: 'At most every',
  debounce: 'Debounce',
  max_interval: 'Heartbeat',
};

/** "Deadband, At most every and Heartbeat". */
export function reportNames(keys: readonly ReportKey[]): string {
  const names = keys.map(key => REPORT_LABELS[key]);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '');
}

/** The order in which the levels merge: a later one wins. */
const RANK: Record<Source, number> = { default: 0, poll: 0, connector: 1, device: 2, library: 3, point: 4 };
const AGGREGATES = ['mean', 'min', 'max', 'last'];

/** Aggregates in force together with report keys that are on. */
export interface AggregateConflict {
  /** The report keys that are on. */
  keys: ReportKey[];
  /** The value that the later level sets. */
  later: { path: string; source: Source };
}

/** Whether a point's event is raised on every sample, which keeps its readings out of aggregates. */
export function everyEvent(point: Config): boolean {
  return point['meta']?.event?.every === true;
}

/** What keeps the aggregates in force from getting every reading, if anything does. */
export function aggregateConflict(report: Record<ReportKey, InForce>, grouping: Record<string, InForce>): AggregateConflict | undefined {
  const aggregate = grouping['aggregate'];
  const names = aggregateList(aggregate?.value);
  if (grouping['by']?.value !== 'sample' || !names.length || !names.every(n => AGGREGATES.includes(n))) {
    return undefined;
  }
  const keys = REPORT_KEYS.filter(key => isOn(key, report[key].value));
  if (!keys.length) {
    return undefined;
  }
  const last = keys.reduce((a, b) => (RANK[report[b].source] > RANK[report[a].source] ? b : a));
  const later = RANK[report[last].source] >= RANK[aggregate.source] ? { path: `report/${last}`, source: report[last].source } : { path: 'grouping/aggregate', source: aggregate.source };
  return { keys, later };
}

/**
 * The Heartbeat the connectors use in place of one that isn't longer than At most every, when the
 * two come from different tables; undefined when the one in force is used.
 */
export function raisedHeartbeat(report: Record<ReportKey, InForce>): string | undefined {
  const min = parseDuration(report.min_interval.value);
  const max = parseDuration(report.max_interval.value);
  return min && max && max <= min && report.min_interval.source !== report.max_interval.source ? formatDuration(min * 2) : undefined;
}

/** A table as written: a Heartbeat that isn't longer than its own At most every. */
function tableProblems(config: Config, table: unknown, base: string): FieldProblem[] {
  const report = isTable(table) ? table['report'] : undefined;
  const min = isTable(report) ? parseDuration(report['min_interval']) : undefined;
  const max = isTable(report) ? parseDuration(report['max_interval']) : undefined;
  return min && max && max <= min ? [problemAt(config, `${base}/report/max_interval`, 'Must be longer than At most every')] : [];
}

const sourceName = (value: InForce): string => (value.source === 'library' ? (value.library ?? 'the library') : `the ${value.source}`);

/** "Not with Heartbeat from the connector": for a point whose aggregates are the later value. */
function notWith(keys: readonly ReportKey[], report: Record<ReportKey, InForce>): string {
  const sources = new Set(keys.map(key => sourceName(report[key])));
  return `Not with ${reportNames(keys)}${sources.size === 1 ? ` from ${[...sources][0]}` : ''}`;
}

/**
 * The report problems of a connector file. A switched off device counts for nothing, and neither do
 * a switched off point's values in force, as in the connectors. While a library isn't known, a
 * conflict with aggregates is only a warning: the library can switch either off.
 */
export function reportProblems(config: Config, catalog: LibraryCatalog | undefined): Problems {
  const fields = tableProblems(config, config['connector'], '/connector');
  const warnings: FieldProblem[] = [];
  const protocol = String(config['connector']?.protocol ?? '');
  const seen = new Set<string>();
  tablesOf(config['device']).forEach((device, d) => {
    if (!isTable(device) || device['enabled'] === false) {
      return;
    }
    const base = `/device/${d}`;
    fields.push(...tableProblems(config, device, base), ...tablesOf(device['point']).flatMap((point, p) => tableProblems(config, point, `${base}/point/${p}`)));
    const conflicts = isUnsure(device, protocol, catalog) ? warnings : fields;
    /** The table a level's value is written in; undefined for a library's point that the device doesn't patch. */
    const tableAt = (source: Source, row: PointRow): { path: string; table: Config | undefined } | undefined =>
      source === 'connector' ? { path: '/connector', table: config['connector'] } : source === 'device' ? { path: base, table: device } : row.path ? { path: row.path, table: row.own } : undefined;
    const once = (into: FieldProblem[], problem: FieldProblem) => {
      if (!seen.has(problem.path)) {
        seen.add(problem.path);
        into.push(problem);
      }
    };
    /** The points of a library with one message, which stands at the device's `points_from`. */
    const inherited = new Map<string, string[]>();
    for (const row of deviceRows(config, d, catalog)) {
      if (row.disabled) {
        continue;
      }
      const ctx = contextOf(config, d, row);
      const report = reportInForce(ctx);
      const conflict = everyEvent(row.point) ? undefined : aggregateConflict(report, groupingInForce(ctx));
      if (conflict) {
        const at = tableAt(conflict.later.source, row);
        const aggregateIsLater = conflict.later.path === 'grouping/aggregate';
        if (at) {
          const path = aggregateIsLater ? pathOf(at.table, at.path, 'aggregate') : `${at.path}/${conflict.later.path}`;
          once(conflicts, problemAt(config, path, aggregateIsLater ? notWith(conflict.keys, report) : 'Not with aggregates, which need every reading'));
        } else {
          const what = `of "${row.library}" has aggregates: ${aggregateIsLater ? lowerFirst(notWith(conflict.keys, report)) : `not with its ${REPORT_LABELS[conflict.keys[0]]}`}`;
          inherited.set(what, [...(inherited.get(what) ?? []), row.id]);
        }
      }
      const raised = raisedHeartbeat(report);
      if (raised) {
        const { min_interval: min, max_interval: max } = report;
        const [source, key] = RANK[max.source] > RANK[min.source] ? [max.source, 'max_interval'] : [min.source, 'min_interval'];
        const at = tableAt(source, row);
        const what = `Heartbeat (${durationText(max.value)}) is not longer than At most every (${durationText(min.value)}): tedge-dot uses ${raised}`;
        once(warnings, at ? problemAt(config, `${at.path}/report/${key}`, what) : problemAt(config, `${base}/points_from`, `point "${row.id}" of "${row.library}": ${what}`));
      }
    }
    for (const [what, [first, ...others]] of inherited) {
      conflicts.push(problemAt(config, `${base}/points_from`, `point "${first}"${others.length ? ` (and ${others.length} more)` : ''} ${what}`));
    }
  });
  return { fields, warnings };
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** The report problems of a point library: aggregates with a report policy are a warning, as the device's own point can switch either off. */
export function libraryReportProblems(config: Config): Problems {
  return {
    fields: tablesOf(config['point']).flatMap((point, p) => tableProblems(config, point, `/point/${p}`)),
    warnings: libraryRows(config).flatMap(row => {
      const ctx = contextOf(config, undefined, row);
      const conflict = row.path && !row.disabled && !everyEvent(row.point) ? aggregateConflict(reportInForce(ctx), groupingInForce(ctx)) : undefined;
      return conflict ? [problemAt(config, `${row.path}/${conflict.later.path}`, 'Not with aggregates, which need every reading')] : [];
    }),
  };
}
