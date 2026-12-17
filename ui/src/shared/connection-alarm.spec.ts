import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { type Config, parseToml } from '../generated/config-builder';
import { connectionAlarms, connectionWhen, declaresConnectionAlarm, ownConditionText, withConnectionWhen } from './connection-alarm';
import { fileChanges } from './file-changes';
import { checkFile } from './file-checks';
import { LibraryCatalog } from './libraries';
import { type AlarmSpec, type HeldWhen, connectionAlarmsOf, isSkipped, keptKeys, withAlarms } from './point-meta';
import { ChoiceMemory } from './switch-memory';
import { writeKeepingLayout } from './toml-write';

const FILE = `[connector]
protocol = "modbus"
service_name = "tedge-dot-x"

# The press in hall 3.
[[device]]
name = "plc1"
protocol_address = { transport = "tcp", host = "10.0.0.1", port = 502, unit_id = 1 }

[[device.point]]
id = "temp"
datatype = "uint16"
address = { table = "holding", address = 1, count = 1 }
meta = { alarm = { type = "hot", when = { above = 80 } } }
`;
const withMeta = (meta: string): string => FILE.replace('unit_id = 1 }\n', `unit_id = 1 }\nmeta = ${meta}\n`);
const alarms = (meta: string): AlarmSpec[] => connectionAlarms(parseToml(withMeta(meta)), 0, undefined);
const catalog = new LibraryCatalog([]);

/** The flow itself, as it stands in this repository: flows can't be imported. */
function flow(): { onMessage: (message: object, context: object) => object[]; onInterval: (time: Date, context: object) => { topic: string }[] } {
  const source = readFileSync(join(__dirname, '..', '..', '..', 'flows', 'ot-alarm', 'main.js'), 'utf8').replace(/^export /gm, '');
  return new Function(`${source}\nreturn { onMessage, onInterval };`)();
}
/** The types of the alarms the flow raises for a device that stays `status`, within a day. */
function raised(meta: Config, status: string): string[] {
  const store = () => {
    const map = new Map<string, unknown>();
    return { get: (key: string) => map.get(key), set: (key: string, value: unknown) => map.set(key, value) };
  };
  const context = { script: store(), mapper: store(), flow: store(), config: {} };
  const send = (topic: string, payload: object) => run.onMessage({ topic, payload: new TextEncoder().encode(JSON.stringify(payload)), time: new Date(0) }, context);
  const run = flow();
  send('te/device/plc1//', {});
  const now = send('te/device/plc1/ot/modbus/status/link', { status, reason: 'timeout', meta, points: [] }) as { topic: string; payload: string }[];
  const later = run.onInterval(new Date(24 * 3_600_000), context) as { topic: string; payload: string }[];
  return [...now, ...later].filter(m => m.payload).map(m => m.topic.split('/').pop()!);
}

describe('an alarm on the connection', () => {
  it('is on with an empty table, which the flow raises with every default', () => {
    expect(raised({ alarm: {} }, 'disconnected')).toEqual(['link_alarm']);
    expect(raised({ alarm: {} }, 'degraded')).toEqual(['link_alarm']);
    expect(raised({ alarm: {} }, 'connected')).toEqual([]);
    const on = writeKeepingLayout(FILE, { ...parseToml(FILE), device: [{ ...parseToml(FILE)['device'][0], meta: { alarm: {} } }] })!;
    expect(parseToml(on)['device'][0]['meta']).toEqual({ alarm: {} });
    expect(on).toContain('# The press in hall 3.');
    expect(alarms('{ alarm = {} }')).toEqual([{ when: { op: 'true' } }]);
  });

  it('says why the flow skips one, and only then', () => {
    const entries: [Config, string | undefined][] = [
      [{}, undefined],
      [{ type: 'plc_offline', severity: 'critical', after: '5m', repeat_after: 0 }, undefined],
      [{ after: '1.5m', repeat_after: '0', repeat_max: '12h' }, undefined],
      [{ when: { equals: 'disconnected' } }, undefined],
      [{ type: 'plc/offline' }, 'Type not valid'],
      [{ type: '' }, 'Type not valid'],
      [{ severity: 'Critical' }, 'Severity not valid'],
      [{ when: { equal: 'disconnected' } }, 'Condition not valid'],
      [{ when: 'disconnected' }, 'Condition not valid'],
    ];
    for (const [entry, problem] of entries) {
      expect([entry, connectionAlarmsOf({ meta: { alarm: entry } })[0].problem]).toEqual([entry, problem]);
      expect([entry, raised({ alarm: entry }, 'disconnected').length]).toEqual([entry, problem ? 0 : 1]);
    }
    expect(connectionAlarmsOf({ meta: { alarm: [{}, { severity: 'minor' }] } }).map(a => a.problem)).toEqual([undefined, 'Same type as another alarm']);
  });

  it('reads the durations as the flow does', () => {
    const good = ['0', 0, '30', 30, 1.5, '30s', ' 30 s ', '\t30\v\f s\r\n', '1.5m', '1.5', '500ms', '2h'];
    const bad = ['', 'soon', '1h30m', '-5', -5, '1.5ms', '.5s', '5.', '1e3s', '+2s', '10 sec', '10\u00a0s', '\u202f10s', '10s\ufeff', '2 3s', 's', true, ['5m'], { s: 5 }];
    for (const value of [...good, ...bad]) {
      for (const key of ['after', 'repeat_after', 'repeat_max']) {
        const alarm = { [key]: value };
        const spec = connectionAlarmsOf({ meta: { alarm } })[0];
        const skipped = bad.includes(value);
        expect([alarm, spec.badDurations, isSkipped(spec)]).toEqual([alarm, skipped ? [key] : undefined, skipped]);
        expect([alarm, raised({ alarm }, 'disconnected').length]).toEqual([alarm, skipped ? 0 : 1]);
      }
    }
  });

  it('keeps a file with a delay that is no duration from being installed', () => {
    const check = (meta: string) => {
      const { fields, warnings } = checkFile('connector', withMeta(meta), { catalog });
      return [fields.map(f => [f.path, f.message]), warnings.map(w => [w.path, w.message])];
    };
    const not = 'A number with ms, s, m or h';
    expect(check('{ alarm = { after = "10", repeat_after = 600 } }')).toEqual([[], []]);
    expect(check('{ alarm = { after = "soon" } }')).toEqual([[['/device/0/meta/alarm/after', not]], []]);
    // Each on its own, next to what else is wrong with the alarm.
    expect(check('{ alarm = [{}, { type = "b", severity = "bad", repeat_after = "x", repeat_max = "y" }] }')).toEqual([
      [['/device/0/meta/alarm/1/repeat_after', not], ['/device/0/meta/alarm/1/repeat_max', not]],
      [['/device/0/meta/alarm/1', 'Severity not valid: the alarm is skipped']],
    ]);
    expect(check('{ alarm = { after = "soon" } }\nenabled = false')).toEqual([[], []]);
    // The flow skips it, so it takes no type away from a point's alarm, or from the next one.
    expect(check('{ alarm = [{ type = "hot", after = "soon" }, { type = "c", after = "soon" }, { type = "c" }] }')[1]).toEqual([]);
  });

  it('stands while not connected, or for one status, and keeps a condition of its own', () => {
    const [plain, down, degraded, both, odd] = alarms(
      '{ alarm = [{ type = "a" }, { type = "b", when = { equals = ["disconnected"] } }, { type = "c", when = { equals = "degraded" } }, { type = "d", when = { equals = ["degraded", "disconnected"] } }, { type = "e", when = { abve = 1 }, repeat_max = "12h", note = "x" }] }'
    );
    expect([plain, down, degraded, both, odd].map(connectionWhen)).toEqual(['not_connected', 'disconnected', 'degraded', 'other', 'other']);
    const memory = new ChoiceMemory<HeldWhen>();
    expect([plain, down, degraded, both, odd].map(a => ownConditionText(a, memory))).toEqual([undefined, undefined, undefined, 'Equals degraded, disconnected', 'Not valid']);
    expect(keptKeys(odd, true)).toEqual(['repeat_max', 'note']);
    expect(keptKeys({ ...plain, after: '5m' }, false)).toEqual(['after']);
    const write = (spec: AlarmSpec) => withAlarms({}, [spec])['meta'].alarm;
    expect(write(withConnectionWhen(both, 'other', new ChoiceMemory()))).toEqual({ type: 'd', when: { equals: ['degraded', 'disconnected'] } });
    expect(write(withConnectionWhen(both, 'not_connected', new ChoiceMemory()))).toEqual({ type: 'd' });
    expect(write(withConnectionWhen(plain, 'degraded', new ChoiceMemory()))).toEqual({ type: 'a', when: { equals: 'degraded' } });
    expect(write(withConnectionWhen(odd, 'not_connected', new ChoiceMemory()))).toEqual({ type: 'e', repeat_max: '12h', note: 'x' });
  });

  it('warns of one that is never raised and of the type of a point', () => {
    expect(alarms('{ alarm = { when = { equals = "down" } } }')[0].warning).toBe('Never raised: the status is connected, degraded or disconnected');
    expect(alarms('{ alarm = { when = { above = 1 } } }')[0].warning).toBe('Never raised: the value is text');
    expect(alarms('{ alarm = { type = "hot" } }')[0].warning).toBe('Same type as the alarm of "temp"');
    const file = checkFile('connector', withMeta('{ owner = "x", alarm = [{ severity = "bad" }, { type = "hot" }] }'), { catalog });
    expect(file.fields).toEqual([]);
    expect(file.warnings.map(w => [w.path, w.message])).toEqual([
      ['/device/0/meta/alarm/0', 'Severity not valid: the alarm is skipped'],
      ['/device/0/meta/alarm/1', 'Same type as the alarm of "temp"'],
    ]);
    expect(checkFile('connector', withMeta('{ alarm = {} }'), { catalog }).warnings).toEqual([]);
    expect(checkFile('connector', withMeta('{ alarm = { type = "hot" } }').replace('meta = { alarm = { type = "hot", when', 'enabled = false\nmeta = { alarm = { type = "hot", when'), { catalog }).warnings).toEqual([]);
  });

  it('is declared by a device that is switched on', () => {
    expect(declaresConnectionAlarm(parseToml(withMeta('{ alarm = {} }')))).toBe(true);
    expect(declaresConnectionAlarm(parseToml(withMeta('{ alarm = {} }\nenabled = false')))).toBe(false);
    expect(declaresConnectionAlarm(parseToml(withMeta('{ alarm = false, owner = "x" }')))).toBe(false);
    expect(declaresConnectionAlarm(parseToml(FILE))).toBe(false);
    expect(declaresConnectionAlarm(undefined)).toBe(false);
  });

  it('is told among the changes of the device settings', () => {
    const details = (before: string, after: string) => fileChanges(before, after).flatMap(c => [c.title, ...c.details]);
    const on = withMeta('{ alarm = {} }');
    expect(details(FILE, on)).toEqual(['plc1 · Device settings', 'Connection alarm added']);
    expect(details(FILE, withMeta('{ alarm = { severity = "critical", when = { equals = "degraded" } } }'))[1]).toBe('Connection alarm added: severity critical, equals degraded');
    expect(details(on, withMeta('{ alarm = { after = "5m" } }'))[1]).toBe('Connection alarm: raise after 5m');
    expect(details(on, withMeta('{ alarm = [{}, { type = "b" }] }'))[1]).toBe('Connection alarm: 2 alarms');
    expect(details(on, FILE)).toEqual(['plc1 · Device settings', 'Connection alarm removed']);
  });
});
