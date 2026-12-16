import { emitToml, parseToml, type Config } from '../generated/config-builder';
import { alarmNeedsValue, alarmsOf, eventsOf, kindsOf, parameterCard } from './point-meta';
import { alarmName, kindChoices, nameWords, suggestForPoint, suggestKind, withKind } from './suggest';

/** The points of `[[point]]` tables, as a library holds them. */
const points = (toml: string): Config[] => parseToml(toml)['point'];

/** `value` and everything in it frozen, so a write that mutates its input throws. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(frozen);
    Object.freeze(value);
  }
  return value;
}

// The nodes of the spec's scenario "Suggestions" (Points for a new device).
const PUMP = points(`
[[point]]
id       = "flow"
name     = "Flow"
datatype = "float64"
access   = "read"
address  = { node_id = "ns=2;s=Pump.Flow" }

[[point]]
id       = "running"
name     = "Running"
datatype = "bool"
access   = "read"
address  = { node_id = "ns=2;s=Pump.Running" }

[[point]]
id       = "pump_fault"
name     = "PumpFault"
datatype = "bool"
access   = "read"
address  = { node_id = "ns=2;s=Pump.PumpFault" }

[[point]]
id       = "mode"
name     = "Mode"
datatype = "string"
access   = "read"
address  = { node_id = "ns=2;s=Pump.Mode" }

[[point]]
id       = "speed_setpoint"
name     = "SpeedSetpoint"
datatype = "float64"
access   = "read_write"
address  = { node_id = "ns=2;s=Pump.SpeedSetpoint" }

[[point]]
id       = "start_pump"
name     = "startPump"
access   = "call_method"
address  = { object_id = "ns=2;s=Pump", method_id = "ns=2;s=Pump.startPump" }
`).map(frozen);
const [FLOW, RUNNING, PUMP_FAULT, MODE, SPEED_SETPOINT, START_PUMP] = PUMP;

describe('suggestKind', () => {
  it('suggests what the spec scenario says for ticked nodes', () => {
    const nodes = [
      { name: 'Flow', datatype: 'Double', writable: false, method: false },
      { name: 'Running', datatype: 'Boolean', writable: false, method: false },
      { name: 'PumpFault', datatype: 'Boolean', writable: false, method: false },
      { name: 'Mode', datatype: 'String', writable: false, method: false },
      { name: 'SpeedSetpoint', datatype: 'Double', writable: true, method: false },
      { name: 'startPump', writable: false, method: true },
    ];
    expect(nodes.map(suggestKind)).toEqual(['measurement', 'measurement', 'alarm', 'event', 'parameter', 'method']);
  });

  it('reads the contract datatypes and OPC UA type names alike', () => {
    const kind = (datatype?: string) => suggestKind({ name: 'value', datatype, writable: false, method: false });
    for (const datatype of ['uint16', 'int32', 'float32', 'Int16', 'UInt32', 'Float', 'Double', 'Byte', 'SByte']) {
      expect(kind(datatype)).toBe('measurement');
    }
    expect(kind('bool')).toBe('measurement');
    for (const datatype of ['string', 'String', 'LocalizedText', 'bytes', 'ByteString', 'DateTime', undefined]) {
      expect(kind(datatype)).toBe('event');
    }
  });

  it('makes a boolean an alarm only by its name', () => {
    const kind = (name: string, datatype = 'bool') => suggestKind({ name, datatype, writable: false, method: false });
    for (const name of ['PumpFault', 'pump_fault', 'PUMP1_FAULT', 'HighAlarm', 'xAlarm', 'MotorTripped', 'Trip', 'ErrorActive', 'HTTPError']) {
      expect(kind(name)).toBe('alarm');
    }
    expect(kind('Running')).toBe('measurement');
    expect(kind('FaultCode', 'uint16')).toBe('measurement');
    expect(kind('PumpFault', 'string')).toBe('event');
  });

  it('puts method before writable, and writable before the rest', () => {
    expect(suggestKind({ name: 'ResetFault', datatype: 'Boolean', writable: true, method: false })).toBe('parameter');
    expect(suggestKind({ name: 'reset', writable: true, method: true })).toBe('method');
  });
});

describe('alarm names', () => {
  it('splits names at separators, digits and camelCase humps', () => {
    expect(nameWords('PumpFault')).toEqual(['pump', 'fault']);
    expect(nameWords('line1_temperature')).toEqual(['line', 'temperature']);
    expect(nameWords('HTTPErrorCount')).toEqual(['http', 'error', 'count']);
    expect(nameWords('PUMP1_FAULT')).toEqual(['pump', 'fault']);
  });

  it('matches the start of a word, not any part of the name', () => {
    expect(alarmName('UseDefault')).toBe(false);
    expect(alarmName('StripSpeed')).toBe(false);
    expect(alarmName('terrorist')).toBe(false);
    expect(alarmName('Faults')).toBe(true);
    expect(alarmName('pump alarm')).toBe(true);
  });
});

describe('suggestForPoint', () => {
  it('suggests the spec scenario for the points the nodes give', () => {
    expect(PUMP.map(suggestForPoint)).toEqual(['measurement', 'measurement', 'alarm', 'event', 'parameter', 'method']);
  });

  it('reads the id and the name', () => {
    expect(suggestForPoint({ id: 'p1_trip', datatype: 'bool', address: { node_id: 'ns=2;i=7' } })).toBe('alarm');
    expect(suggestForPoint({ id: 'x7', name: 'Overload trip', datatype: 'bool', address: { node_id: 'ns=2;i=7' } })).toBe('alarm');
  });

  it('suggests a parameter for a writable point, also a write-only one', () => {
    expect(suggestForPoint({ id: 'setpoint', datatype: 'uint16', access: 'write', address: { table: 'holding', address: 3 } })).toBe('parameter');
  });

  it('goes by the value a map gives', () => {
    // A number stored as text becomes a number (contract §4.3); a state code becomes a label.
    const text = { id: 'level', datatype: 'string', map: { as: 'number' }, address: { node_id: 'ns=2;s=Level' } };
    const cases = [
      { eq: 0, to: 'stopped' },
      { eq: 1, to: 'running' },
    ];
    const state = { id: 'op_state', datatype: 'uint16', map: { cases }, address: { table: 'holding', address: 4 } };
    expect(suggestForPoint(text)).toBe('measurement');
    expect(suggestForPoint(state)).toBe('event');
  });

  it('reads a Modbus coil without a datatype as a boolean', () => {
    expect(suggestForPoint({ id: 'pump_fault', address: { table: 'coil', address: 1 } })).toBe('alarm');
    expect(suggestForPoint({ id: 'pump_run', address: { table: 'coil', address: 2 } })).toBe('measurement');
  });

  it('suggests one of the choices', () => {
    for (const point of PUMP) {
      expect(kindChoices(point)).toContain(suggestForPoint(point));
    }
  });
});

describe('withKind', () => {
  it('leaves a new point as it is for a measurement', () => {
    const next = withKind(FLOW, 'measurement');
    expect(next).toEqual(FLOW);
    expect(next).not.toBe(FLOW);
    expect(kindsOf(next)).toEqual(['measurement']);
  });

  it('writes one alarm while the value is true, and the measurement off', () => {
    const next = withKind(PUMP_FAULT, 'alarm');
    expect(next['meta']).toEqual({ measurement: false, alarm: {} });
    expect(alarmsOf(next)).toEqual([{ when: { op: 'true' } }]);
    expect(kindsOf(next)).toEqual(['alarm']);
    expect(emitToml({ device: [{ name: 'pump1', point: [next] }] })).toContain('meta     = { measurement = false, alarm = {} }');
  });

  it('starts an alarm of a number or a text with what the value can meet, still without a value', () => {
    const number = withKind(FLOW, 'alarm');
    expect(number['meta']).toEqual({ measurement: false, alarm: { when: { above: '' } } });
    expect(alarmNeedsValue(number)).toBe(true);
    expect(withKind(MODE, 'alarm')['meta']).toEqual({ alarm: { when: { equals: [] } } });
    expect(alarmNeedsValue(withKind(PUMP_FAULT, 'alarm'))).toBe(false);
  });

  it('writes one event on every change, with the measurement off only for a measurable value', () => {
    const text = withKind(MODE, 'event');
    expect(text['meta']).toEqual({ event: {} });
    expect(eventsOf(text)).toEqual([{}]);
    expect(kindsOf(text)).toEqual(['event']);

    const number = withKind(FLOW, 'event');
    expect(number['meta']).toEqual({ measurement: false, event: {} });
    expect(kindsOf(number)).toEqual(['event']);
  });

  it('writes a parameter without a measurement', () => {
    const writable = withKind(SPEED_SETPOINT, 'parameter');
    expect(writable['meta']).toEqual({ measurement: false });
    expect(kindsOf(writable)).toEqual(['parameter']);

    const readOnly = withKind(FLOW, 'parameter');
    expect(readOnly['meta']).toEqual({ measurement: false, parameter: true });
    expect(parameterCard(readOnly)).toMatchObject({ on: true, implicit: false, writable: false });
    expect(kindsOf(readOnly)).toEqual(['parameter']);
  });

  it('leaves a method alone', () => {
    expect(withKind(START_PUMP, 'method')).toEqual(START_PUMP);
    expect(withKind(START_PUMP, 'alarm')).toEqual(START_PUMP);
    expect(kindsOf(withKind(START_PUMP, 'method'))).toEqual(['method']);
  });

  it('keeps a writable point a parameter, as the flows make it one', () => {
    expect(kindsOf(withKind(SPEED_SETPOINT, 'measurement'))).toEqual(['measurement', 'parameter']);
    expect(kindsOf(withKind({ ...SPEED_SETPOINT, datatype: 'bool' }, 'alarm'))).toEqual(['alarm', 'parameter']);
  });

  it('changes a suggestion: another kind gives the point picking that kind first gives', () => {
    for (const point of [FLOW, RUNNING, PUMP_FAULT, MODE, SPEED_SETPOINT]) {
      for (const first of kindChoices(point)) {
        for (const then of kindChoices(point)) {
          expect(withKind(withKind(point, first), then)).toEqual(withKind(point, then));
        }
      }
    }
  });

  it('keeps alarms and events of their own kind and the other keys of meta', () => {
    const point = frozen({
      ...PUMP_FAULT,
      meta: { alarm: { type: 'pump_fault', severity: 'critical' }, event: { text: 'Fault is {value}' }, source: 'line 2' },
    });
    expect(withKind(point, 'alarm')['meta']).toEqual({ alarm: { type: 'pump_fault', severity: 'critical' }, measurement: false, source: 'line 2' });
    expect(withKind(point, 'measurement')['meta']).toEqual({ source: 'line 2' });
  });

  it('writes nothing but meta', () => {
    const next = withKind(PUMP_FAULT, 'alarm');
    const { meta, ...rest } = next;
    expect(rest).toEqual(PUMP_FAULT);
    expect(meta).toBeDefined();
  });
});

describe('kindChoices', () => {
  it('offers only method for a method', () => {
    expect(kindChoices(START_PUMP)).toEqual(['method']);
  });

  it('offers measurement only for a measurable value', () => {
    expect(kindChoices(FLOW)).toEqual(['measurement', 'alarm', 'event', 'parameter']);
    expect(kindChoices(RUNNING)).toEqual(['measurement', 'alarm', 'event', 'parameter']);
    expect(kindChoices(MODE)).toEqual(['alarm', 'event', 'parameter']);
    expect(kindChoices({ ...FLOW, access: 'write' })).toEqual(['alarm', 'event', 'parameter']);
  });
});
