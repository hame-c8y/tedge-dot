/**
 * The alarms on a device's own connection, which the device declares in its `meta` and ot-alarm
 * raises from the link status (flows/README.md "Connection alarms"). The table is a point's, with
 * other defaults and a condition on the status: `connected`, `degraded` or `disconnected`.
 *
 * Plain TypeScript, without Angular, so it is unit-tested as it is.
 */
import { type Config } from '../generated/config-builder';
import { type LibraryCatalog } from './libraries';
import { type AlarmSpec, CONNECTION_ALARM_TYPE, type Condition, type WhenMemory, alarmDefaults, alarmsOf, alsoText, connectionAlarmsOf, durationFindings, formerWhen, isSkipped, withWhen } from './point-meta';
import { deviceRows } from './points-model';
import { type FieldProblem, describePointer } from './validation';

/** What ot-alarm uses for the keys an alarm on the connection leaves out. */
export const CONNECTION_DEFAULTS = {
  type: CONNECTION_ALARM_TYPE,
  severity: 'major',
  text: 'Connection to {device} is {value}: {reason}',
  after: '1m',
  repeat_after: '10m',
};

/** When an alarm stands: without a condition of its own, for one status, or for anything else the file says. */
export type ConnectionWhen = 'not_connected' | 'disconnected' | 'degraded' | 'other';

const STATUSES = ['connected', 'degraded', 'disconnected'];

export function connectionWhen(alarm: AlarmSpec): ConnectionWhen {
  const { when } = alarm;
  if (when.op === 'true') {
    return alarm.extra?.['when'] === undefined ? 'not_connected' : 'other';
  }
  const only = when.op === 'equals' && when.values.length === 1 && !when.extra ? when.values[0] : undefined;
  return only === 'disconnected' || only === 'degraded' ? only : 'other';
}

/** The alarm for another status; its other keys stay. The condition of its own comes back from `memory`. */
export function withConnectionWhen(alarm: AlarmSpec, when: ConnectionWhen, memory: WhenMemory): AlarmSpec {
  const fresh = (): Condition => (when === 'other' ? alarm.when : when === 'not_connected' ? { op: 'true' } : { op: 'equals', values: [when] });
  return withWhen(alarm, connectionWhen(alarm), when, memory, fresh);
}

/**
 * The condition of its own that the alarm has, or had until When changed, as the choice shows it:
 * "Above 5", or "Not valid" for one the flow can't use. Undefined without one.
 */
export function ownConditionText(alarm: AlarmSpec, memory: WhenMemory): string | undefined {
  const own = connectionWhen(alarm) === 'other' ? alarm : formerWhen(alarm, 'other', memory);
  if (!own) {
    return undefined;
  }
  const { when } = own;
  if (when.op === 'true') {
    return 'Not valid';
  }
  const value = 'values' in when ? when.values.join(', ') : when.value;
  const also = alsoText(when);
  return `${WHEN_TEXT[when.op]} ${value ?? ''}${also ? `. ${also}` : ''}`.trim();
}
const WHEN_TEXT = { above: 'Above', below: 'Below', equals: 'Equals', not_equals: 'Not equals' };

/**
 * The device's connection alarms with what is wrong with each: why the flow skips it, or a warning
 * that it never or always stands, or that a point of the device has an alarm of the same type. The
 * flow keeps the one it sees first, which the file doesn't tell.
 */
export function connectionAlarms(config: Config, d: number, catalog: LibraryCatalog | undefined): AlarmSpec[] {
  const device = config['device']?.[d];
  const alarms = connectionAlarmsOf(device ?? {});
  if (!alarms.length) {
    return [];
  }
  const points = new Map<string, string>();
  for (const row of deviceRows(config, d, catalog)) {
    for (const alarm of row.disabled ? [] : alarmsOf(row.point)) {
      const type = alarm.type ?? alarmDefaults(row.id).type;
      if (!isSkipped(alarm) && !points.has(type)) {
        points.set(type, row.id);
      }
    }
  }
  return alarms.map(alarm => {
    const owner = points.get(alarm.type ?? CONNECTION_ALARM_TYPE);
    const { when } = alarm;
    const never = when.op === 'equals' && !when.extra && !when.values.some(v => STATUSES.includes(v as string));
    const warning = never ? `Never raised: the status is ${STATUSES.join(', ').replace(/, ([^,]*)$/, ' or $1')}` : (alarm.warning ?? (owner && `Same type as the alarm of "${owner}"`));
    return warning && !isSkipped(alarm) ? { ...alarm, warning } : alarm;
  });
}

/** Whether a device of the file that is not switched off declares an alarm on its connection. */
export function declaresConnectionAlarm(config: Config | undefined): boolean {
  const devices: Config[] = Array.isArray(config?.['device']) ? config['device'] : [];
  return devices.some(device => device?.['enabled'] !== false && connectionAlarmsOf(device ?? {}).length > 0);
}

/**
 * What the file's checks say about the connection alarms, as the flow skips one without a word: a
 * delay that is no duration is a problem, the rest are warnings.
 */
export function connectionAlarmProblems(config: Config, catalog: LibraryCatalog | undefined): { fields: FieldProblem[]; warnings: FieldProblem[] } {
  const fields: FieldProblem[] = [];
  const warnings: FieldProblem[] = [];
  const devices: Config[] = Array.isArray(config['device']) ? config['device'] : [];
  devices.forEach((device, d) => {
    if (device?.['enabled'] === false) {
      return;
    }
    const list: unknown = device?.['meta']?.alarm;
    const places = Array.isArray(list) ? list.flatMap((entry, i) => (typeof entry === 'object' && entry && !Array.isArray(entry) ? [`/${i}`] : [])) : [''];
    connectionAlarms(config, d, catalog).forEach((alarm, i) => {
      const path = `/device/${d}/meta/alarm${places[i]}`;
      fields.push(...durationFindings(path, alarm).map(f => ({ path: f.path, message: f.message, label: describePointer(config, f.path) })));
      const message = alarm.problem ? `${alarm.problem}: the alarm is skipped` : alarm.warning;
      if (message) {
        warnings.push({ path, message, label: describePointer(config, path) });
      }
    });
  });
  return { fields, warnings };
}
