/**
 * The names of the series that grouped output publishes (contract §5.5), which only the resolved
 * file decides. Two points of a device with the same type, fragment and series overwrite each
 * other's values. Where one of them is aggregated, the connectors refuse the file
 * (impl/rust/crates/sdk/src/measure.rs `check_resolved`); otherwise it is a warning here.
 *
 * The connectors compare every point in typed mode that has no `measurement = false`, also a text
 * or a method, so the problems do the same. Only values that are sent can overwrite each other, so
 * the warnings leave those out.
 *
 * It is reported at the table that names the series of the later point: one series for a whole
 * device is a problem of the device's settings, once, and not of each of its points.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config } from '../generated/config-builder';
import { Findings } from './findings';
import { isTable, isUnsure, problemAt, tablesOf } from './grouping-check';
import { groupingInForce, isGrouped, measurementNamesInForce } from './in-force';
import { type LibraryCatalog } from './libraries';
import { everyEvent, measurementCard } from './point-meta';
import { contextOf } from './point-views';
import { deviceRows } from './points-model';
import { aggregateList } from './transmit';
import { type FieldProblem } from './validation';

interface Series {
  id: string;
  aggregated: boolean;
}

/** The points of a device that have the same series. With a library that isn't known, only warnings: it can name them. */
export function seriesProblems(config: Config, catalog: LibraryCatalog | undefined): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  const found = new Findings();
  const protocol = String(config['connector']?.protocol ?? '');
  tablesOf(isGrouped(config) ? config['device'] : undefined).forEach((device, d) => {
    if (!isTable(device) || device['enabled'] === false) {
      return;
    }
    const unsure = isUnsure(device, protocol, catalog);
    /** By type, fragment and series: the first point, as the connectors keep it, and the first whose value is sent. */
    const first = new Map<string, Series>();
    const sent = new Map<string, Series>();
    for (const row of deviceRows(config, d, catalog)) {
      const typed = (row.point['mode'] ?? device['default_mode'] ?? 'typed') === 'typed';
      if (row.disabled || !typed || row.point['meta']?.measurement === false) {
        continue;
      }
      const ctx = contextOf(config, d, row);
      const { type, fragment, series } = measurementNamesInForce(ctx);
      const grouping = groupingInForce(ctx);
      const aggregates = grouping.by.value === 'sample' && !everyEvent(row.point) ? aggregateList(grouping.aggregate.value) : [];
      const mine: Series = { id: row.id, aggregated: aggregates.length > 0 };
      const sends = measurementCard(row.point).on;
      // A list of aggregates gives a series for each, a single one keeps the name.
      const names = Array.isArray(grouping.aggregate.value) && mine.aggregated ? aggregates.map(a => `${series.value}_${a}`) : [String(series.value)];
      let reported = false;
      for (const name of names) {
        const key = JSON.stringify([type.value, fragment.value, name]);
        const other = first.get(key);
        const refused = other && (mine.aggregated || other.aggregated);
        const clash = refused ? other : sends ? sent.get(key) : undefined;
        // A repeated id is a problem of its own.
        if (clash && clash.id !== mine.id && !reported) {
          reported = true;
          const why = refused ? 'not possible with aggregates' : 'the values overwrite each other';
          const base = series.source === 'connector' ? '/connector' : series.source === 'device' ? `/device/${d}` : undefined;
          if (base) {
            found.add(!!refused && !unsure, problemAt(config, `${base}/measurement/series`, `"${clash.id}" and "${mine.id}" get the same series "${name}": ${why}`));
          } else if (row.path) {
            found.add(!!refused && !unsure, problemAt(config, `${row.path}/meta/measurement/series`, `Same series "${name}" as "${clash.id}": ${why}`));
          } else {
            const problem = problemAt(config, `/device/${d}/points_from`, `point "${row.id}" of "${row.library}" has the same series "${name}" as "${clash.id}": ${why}`);
            found.add(!!refused && !unsure, problem, `${problem.path} ${row.id}`);
          }
        }
        if (!other) {
          first.set(key, mine);
        }
        if (sends && !sent.has(key)) {
          sent.set(key, mine);
        }
      }
    }
  });
  return { fields: found.fields, warnings: found.warnings };
}
