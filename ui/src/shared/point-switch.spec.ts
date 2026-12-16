import { METHOD_ADDRESS_KEYS, parseToml, setAt, validateConfig, type Config } from '../generated/config-builder';
import { samplingInterval } from './in-force';
import { NOTHING_TAKEN, readByError, switchAccess, switchReadBy } from './point-switch';
import { readByOf } from './transmit';

const FILE = `
[connector]
protocol     = "opcua"
service_name = "tedge-dot-opcua-line"

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }

  [[device.point]]
  id            = "flow"
  name          = "Flow"
  datatype      = "float64"
  unit          = "l/min"
  access        = "read"
  poll_interval = "1m"
  subscribe     = false
  address       = { node_id = "ns=2;s=Pump01.Flow", field = "Value" }
  report        = { deadband = 0.5 }
  meta          = { measurement = { type = "Pump" }, alarm = { when = { above = 5 } }, line = "3" }
`;

const problemsOf = (point: Config) => validateConfig(setAt(parseToml(FILE), '/device/0/point/0', point)).map(p => p.path);
const flow = () => parseToml(FILE)['device'][0].point[0] as Config;
const asMethod = (point: Config, taken = NOTHING_TAKEN) => switchAccess('opcua', { ...point, access: 'call_method' }, 'method', taken);

describe('switchAccess', () => {
  it('leaves a method only what a method can have', () => {
    const { point } = asMethod(flow());
    expect(point).toEqual({ id: 'flow', name: 'Flow', access: 'call_method', meta: { line: '3' } });
    const called = { ...point, address: { object_id: 'ns=2;s=Pump01', method_id: 'ns=2;s=Pump01.Reset' } };
    expect(problemsOf(called)).toEqual([]);
  });

  it("leaves a value without the method's address", () => {
    const method = { id: 'reset', access: 'call_method', address: { object_id: 'ns=2;s=Pump01', method_id: 'ns=2;s=Pump01.Reset', inputs: ['int32'] } };
    const { point } = switchAccess('opcua', { ...method, access: 'read' }, 'value', NOTHING_TAKEN);
    expect(point).toEqual({ id: 'reset', access: 'read' });
    expect(METHOD_ADDRESS_KEYS).toEqual(['object_id', 'method_id', 'inputs']);
  });

  it('brings everything back when the choice only passed by', () => {
    const passed = asMethod(flow());
    const back = switchAccess('opcua', { ...passed.point, access: 'read' }, 'value', passed.taken);
    expect(back.point).toEqual(flow());
    // And once more, with a method picked in between.
    const again = asMethod(back.point, back.taken);
    const picked = { ...again.point, address: { object_id: 'ns=2;s=Pump01', method_id: 'ns=2;s=Pump01.Reset' } };
    const value = switchAccess('opcua', { ...picked, access: 'read' }, 'value', again.taken);
    expect(value.point).toEqual(flow());
    expect(asMethod(value.point, value.taken).point['address']).toEqual(picked.address);
  });

  it('keeps what was set since', () => {
    const passed = asMethod(flow());
    const back = switchAccess('opcua', { ...passed.point, access: 'read', unit: 'm³/h' }, 'value', passed.taken);
    expect(back.point['unit']).toBe('m³/h');
  });

  it('leaves the address of a protocol without method addresses', () => {
    const level = { id: 'level', access: 'call_method', datatype: 'int16', address: { table: 'holding', address: 7 } };
    expect(switchAccess('modbus', level, 'method', NOTHING_TAKEN).point).toEqual({ id: 'level', access: 'call_method', address: { table: 'holding', address: 7 } });
  });
});

describe('switchReadBy', () => {
  it('takes the poll interval out for a subscription, which would sample at it', () => {
    const { point } = switchReadBy('opcua', flow(), 'subscription', NOTHING_TAKEN);
    expect(readByOf('opcua', point)).toBe('subscription');
    expect('poll_interval' in point).toBe(false);
    expect(samplingInterval({ config: parseToml(FILE), device: 0, point })).toEqual({ value: '2s', source: 'poll' });
  });

  it('takes the sampling interval out for a cyclic read, and brings each back', () => {
    const subscribed = { id: 'flow', sampling_interval: '500ms' };
    const cyclic = switchReadBy('opcua', subscribed, 'cyclic', NOTHING_TAKEN);
    expect(cyclic.point).toEqual({ id: 'flow', subscribe: false });
    const back = switchReadBy('opcua', { ...cyclic.point, poll_interval: '1m' }, 'subscription', cyclic.taken);
    expect(back.point).toEqual(subscribed);
    expect(switchReadBy('opcua', back.point, 'cyclic', back.taken).point).toEqual({ id: 'flow', subscribe: false, poll_interval: '1m' });
  });

  it('leaves the intervals when nothing switches', () => {
    const both = { id: 'flow', poll_interval: '1m', sampling_interval: '500ms' };
    expect(switchReadBy('opcua', both, 'subscription', NOTHING_TAKEN).point).toEqual(both);
  });

  it('switches a point over a library that reads it cyclically', () => {
    const library = { id: 'flow', subscribe: false };
    const { point, taken } = switchReadBy('opcua', { id: 'flow', poll_interval: '1m' }, 'subscription', NOTHING_TAKEN, library);
    expect(point).toEqual({ id: 'flow', subscribe: true });
    expect(switchReadBy('opcua', point, 'cyclic', taken, library).point).toEqual({ id: 'flow', poll_interval: '1m' });
  });
});

describe('readByError', () => {
  const at = '/device/0/point/0';
  const bad = 'A number with ms, s, m or h';

  it('is an error the fields next to Read by do not show', () => {
    const poll = new Map([[`${at}/poll_interval`, bad]]);
    expect(readByError(poll, at, 'subscription')).toBe(`poll_interval: ${bad}`);
    expect(readByError(poll, at, 'cyclic')).toBeUndefined();
    expect(readByError(new Map([[`${at}/subscribe`, 'must be boolean']]), at, 'cyclic')).toBe('must be boolean');
    expect(readByError(new Map([['/device/0/point/1/subscribe', 'must be boolean']]), at, 'cyclic')).toBeUndefined();
  });
});
