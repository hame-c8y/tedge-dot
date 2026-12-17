import { emitToml, getAt, parseToml, setAt, type Config } from '../generated/config-builder';
import {
  groupingInForce,
  inheritedPolicies,
  pollInterval,
  REPORT_KEYS,
  reportInForce,
  samplingInterval,
  type PointContext,
} from './in-force';
import {
  canSubscribe,
  formatDuration,
  isDurationPath,
  isOff,
  isOn,
  limitsInterval,
  type LeftModes,
  type LeftPolicies,
  otherPolicyError,
  parseDuration,
  readByOf,
  switchGroupBy,
  switchAggregates,
  switchTransmit,
  tidyDuration,
  type Transmit,
  transmitInForce,
  valuesPerDay,
  withReadBy,
  withTransmit,
} from './transmit';
import { validateConnectorFile } from './validation';

const pumpFile = (connector = '', device = '', point = '') =>
  parseToml(`
[connector]
protocol     = "opcua"
service_name = "tedge-dot-opcua-line"
output       = "group"
${connector}

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }
${device}

  [[device.point]]
  id       = "bearingTemperature"
  datatype = "float64"
  address  = { node_id = "ns=2;s=Pump01.Bearing" }
  ${point}
`);

const ctxOf = (config: Config, libraryPoint?: Config): PointContext => ({
  config,
  device: 0,
  point: getAt(config, '/device/0/point/0'),
  libraryPoint,
  library: libraryPoint && 'pump-v2',
});
const transmitOf = (config: Config, libraryPoint?: Config) => {
  const ctx = ctxOf(config, libraryPoint);
  return transmitInForce(reportInForce(ctx), groupingInForce(ctx));
};
/** The file with bearingTemperature written for `next`, as the drawer writes it. */
const apply = (config: Config, next: Transmit, libraryPoint?: Config) => {
  const ctx = ctxOf(config, libraryPoint);
  return setAt(config, '/device/0/point/0', withTransmit(ctx.point, next, inheritedPolicies(ctx)));
};
const pointOf = (config: Config) => getAt(config, '/device/0/point/0') as Config;

describe('Read by', () => {
  it('subscribes to an OPC UA variable unless it says subscribe = false', () => {
    expect(readByOf('opcua', { id: 'flow' })).toBe('subscription');
    expect(readByOf('opcua', { id: 'flow', subscribe: true })).toBe('subscription');
    expect(readByOf('opcua', { id: 'flow', subscribe: false })).toBe('cyclic');
    // An OPC UA method is called, never read.
    expect(readByOf('opcua', { id: 'start', access: 'call_method' })).toBe('cyclic');
  });

  it('receives SNMP notifications and CAN frames, and reads other points cyclically', () => {
    expect(readByOf('snmp', { id: 'linkDown', address: { trap: '1.3.6.1.6.3.1.1.5.3' } })).toBe('received');
    expect(readByOf('snmp', { id: 'ifIndex', address: { trap: ['1.3.6.1.6.3.1.1.5.3'], oid: '1.3.6.1.2.1.2.2.1.1' } })).toBe('received');
    expect(readByOf('snmp', { id: 'uptime', address: { oid: '1.3.6.1.2.1.1.3.0' } })).toBe('cyclic');
    expect(readByOf('canbus', { id: 'rpm', address: { message_name: 'ENGINE_STATUS', signal_name: 'RPM' } })).toBe('received');
    expect(readByOf('modbus', { id: 'level', address: { table: 'holding', address: 7, count: 2 } })).toBe('cyclic');
  });

  it('offers a subscription for OPC UA variables only', () => {
    expect(canSubscribe('opcua', { id: 'flow' })).toBe(true);
    expect(canSubscribe('opcua', { id: 'start', access: 'call_method' })).toBe(false);
    expect(canSubscribe('modbus', { id: 'level' })).toBe(false);
    expect(canSubscribe('snmp', { id: 'linkDown', address: { trap: '1.3.6.1.6.3.1.1.5.3' } })).toBe(false);
  });

  it('writes Cyclic read as subscribe = false and Subscription as no key', () => {
    const config = pumpFile('', 'poll_interval = "5s"');
    const cyclic = setAt(config, '/device/0/point/0', withReadBy(pointOf(config), 'cyclic'));
    expect(pointOf(cyclic)['subscribe']).toBe(false);
    expect(readByOf('opcua', pointOf(cyclic))).toBe('cyclic');
    // Read by then shows the poll interval in force.
    expect(pollInterval(ctxOf(cyclic))).toEqual({ value: '5s', source: 'device' });
    const back = withReadBy(pointOf(cyclic), 'subscription');
    expect(back).toEqual(pointOf(config));
    expect('subscribe' in back).toBe(false);
    expect(withReadBy({ id: 'flow', subscribe: true }, 'subscription')).toEqual({ id: 'flow' });
  });

  it('writes only what differs from the library point', () => {
    const library = { id: 'flow', subscribe: false };
    expect(withReadBy({ id: 'flow' }, 'subscription', library)).toEqual({ id: 'flow', subscribe: true });
    expect(withReadBy({ id: 'flow', subscribe: true }, 'cyclic', library)).toEqual({ id: 'flow' });
  });

  it('shows the sampling interval of the device for a subscription (Pump01)', () => {
    const config = pumpFile('', 'sampling_interval = "2s"');
    expect(readByOf('opcua', pointOf(config))).toBe('subscription');
    expect(samplingInterval(ctxOf(config))).toEqual({ value: '2s', source: 'device' });
  });
});

describe('transmitInForce', () => {
  it('is every reading without a change filter, with the heartbeat in force', () => {
    expect(transmitOf(pumpFile())).toEqual({ mode: 'every' });
    expect(transmitOf(pumpFile('report = { max_interval = "30m" }'))).toEqual({ mode: 'every', max_interval: '30m' });
    expect(transmitOf(pumpFile('', '', 'report = { min_interval = "10s" }'))).toEqual({ mode: 'every', min_interval: '10s' });
  });

  it('is on change with on_change, a deadband or a debounce in force', () => {
    const device = pumpFile('report = { max_interval = "30m" }', 'report = { on_change = true }', 'report = { deadband = 0.5 }');
    expect(transmitOf(device)).toEqual({
      mode: 'change',
      deadband: 0.5,
      max_interval: '30m',
    });
    expect(transmitOf(pumpFile('', '', 'report = { debounce = "5s", min_interval = "10s" }'))).toEqual({
      mode: 'change',
      debounce: '5s',
      min_interval: '10s',
    });
  });

  it('counts off values as not set, and carries those of its fields', () => {
    const off = pumpFile(
      'report = { on_change = true, max_interval = "30m" }',
      '',
      'report = { on_change = false, deadband = 0, debounce = "0", max_interval = "0" }'
    );
    expect(transmitOf(off)).toEqual({ mode: 'every', max_interval: '0' });
  });

  it('is every interval when grouping by sample with every', () => {
    expect(transmitOf(pumpFile('', '', 'grouping = { aggregate = ["mean", "min", "max"], every = "10s" }'))).toEqual({
      mode: 'interval',
      every: '10s',
      aggregates: ['mean', 'min', 'max'],
    });
    const held = pumpFile('', 'grouping = { by = "sample", every = "1s" }');
    expect(transmitOf(held)).toEqual({ mode: 'interval', every: '1s', aggregates: [] });
    // Without its every yet: the choice stays, and the checks report what is missing.
    expect(transmitOf(pumpFile('', '', 'grouping = { by = "sample" }'))).toEqual({ mode: 'interval', aggregates: [] });
    expect(transmitOf(pumpFile('', '', 'grouping = { aggregate = "mean" }'))).toEqual({ mode: 'interval', aggregates: ['mean'] });
    // An aggregate under by = "time" is ignored.
    expect(transmitOf(pumpFile('grouping = { aggregate = "mean", every = "1s" }', 'grouping = { by = "time" }')).mode).toBe('every');
  });
});

describe('withTransmit', () => {
  it('writes aggregates in grouped output (mean, min and max every 10 s)', () => {
    const config = pumpFile();
    const after = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean', 'min', 'max'] });
    expect(pointOf(after)['grouping']).toEqual({ aggregate: ['mean', 'min', 'max'], every: '10s' });
    expect(pointOf(after)['report']).toBeUndefined();
    expect(emitToml(after)).toContain('grouping = { aggregate = ["mean", "min", "max"], every = "10s" }');
    expect(valuesPerDay(samplingInterval(ctxOf(after)).value, transmitOf(after))).toBe(25_920);
  });

  it('switches off an inherited heartbeat for aggregates, so no report policy is in force', () => {
    const config = pumpFile('report = { max_interval = "30m" }');
    const after = apply(config, { ...transmitOf(config), mode: 'interval', every: '10s', aggregates: ['mean'] });
    expect(pointOf(after)['report']).toEqual({ max_interval: '0' });
    expect(pointOf(after)['grouping']).toEqual({ aggregate: 'mean', every: '10s' });
    const report = reportInForce(ctxOf(after));
    expect(REPORT_KEYS.every(key => isOff(key, report[key].value))).toBe(true);
    expect(validateConnectorFile(emitToml(after)).fields).toEqual([]);
    expect(transmitOf(after)).toEqual({ mode: 'interval', every: '10s', aggregates: ['mean'] });
  });

  it('removes those off values when the point leaves aggregates', () => {
    const config = pumpFile('report = { max_interval = "30m" }');
    const aggregated = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean'] });
    const every = apply(aggregated, { ...transmitOf(aggregated), mode: 'every' });
    expect(pointOf(every)).toEqual(pointOf(config));
    expect(transmitOf(every)).toEqual({ mode: 'every', max_interval: '30m' });
    const change = apply(aggregated, { ...transmitOf(aggregated), mode: 'change' });
    expect(pointOf(change)['report']).toEqual({ on_change: true });
    expect(pointOf(change)['grouping']).toBeUndefined();
  });

  it('writes an off value for each inherited report key that is on', () => {
    const config = pumpFile(
      'report = { max_interval = "30m" }',
      'report = { on_change = true, deadband = 0.5, min_interval = "10s", debounce = "5s" }'
    );
    const after = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean', 'max'] });
    expect(pointOf(after)['report']).toEqual({ on_change: false, deadband: 0, min_interval: '0', max_interval: '0', debounce: '0' });
    const back = apply(after, { ...transmitOf(after), mode: 'change' });
    expect(pointOf(back)['report']).toBeUndefined();
    expect(transmitOf(back)).toEqual({ mode: 'change', deadband: 0.5, min_interval: '10s', debounce: '5s', max_interval: '30m' });
  });

  it('writes On change as on_change = true, and only what differs from the inherited values', () => {
    const config = pumpFile('report = { max_interval = "30m" }');
    const change = apply(config, { ...transmitOf(config), mode: 'change' });
    expect(pointOf(change)['report']).toEqual({ on_change: true });
    const deadband = apply(change, { ...transmitOf(change), deadband: 0.5 });
    expect(pointOf(deadband)['report']).toEqual({ on_change: true, deadband: 0.5 });
    // A device that is on change already needs only the deadband on the point.
    const device = pumpFile('report = { max_interval = "30m" }', 'report = { on_change = true }');
    expect(pointOf(apply(device, { ...transmitOf(device), deadband: '0.5' }))['report']).toEqual({ deadband: 0.5 });
    // The inherited heartbeat is not written again.
    expect(pointOf(apply(config, { mode: 'every', max_interval: '30m' }))).toEqual(pointOf(config));
  });

  it('switches off the change filters a point inherits for every reading', () => {
    const config = pumpFile('report = { max_interval = "30m" }', 'report = { on_change = true, deadband = 0.5 }');
    const every = apply(config, { ...transmitOf(config), mode: 'every' });
    expect(pointOf(every)['report']).toEqual({ on_change: false, deadband: 0 });
    expect(transmitOf(every)).toEqual({ mode: 'every', max_interval: '30m' });
    const back = apply(every, { ...transmitOf(every), mode: 'change' });
    expect(pointOf(back)['report']).toBeUndefined();
  });

  it("keeps the point's own off value when another field changes, and inherits a field left empty", () => {
    const config = pumpFile('report = { max_interval = "30m" }', '', 'report = { max_interval = "0" }');
    expect(transmitOf(config)).toEqual({ mode: 'every', max_interval: '0' });
    expect(pointOf(apply(config, transmitOf(config)))).toEqual(pointOf(config));
    const limited = apply(config, { ...transmitOf(config), min_interval: '5s' });
    expect(pointOf(limited)['report']).toEqual({ max_interval: '0', min_interval: '5s' });
    const own = pumpFile('report = { max_interval = "30m" }', '', 'report = { max_interval = "10m" }');
    const inherited = apply(own, { ...transmitOf(own), max_interval: undefined });
    expect(pointOf(inherited)['report']).toBeUndefined();
    expect(transmitOf(inherited)).toEqual({ mode: 'every', max_interval: '30m' });
  });

  it('writes held values every interval as by = "sample"', () => {
    const config = pumpFile('report = { max_interval = "30m" }');
    const held = apply(config, { mode: 'interval', every: '10s', aggregates: [] });
    expect(pointOf(held)['grouping']).toEqual({ by: 'sample', every: '10s' });
    // Without an aggregate, a report policy may stay.
    expect(pointOf(held)['report']).toBeUndefined();
    expect(transmitOf(held)).toEqual({ mode: 'interval', every: '10s', aggregates: [], max_interval: '30m' });
  });

  it("keeps a held point's own on_change, and drops an off one that a deadband makes moot", () => {
    const config = pumpFile('', 'report = { on_change = true }', 'report = { on_change = false }');
    const held = apply(config, { ...transmitOf(config), mode: 'interval', every: '10s', aggregates: [] });
    expect(pointOf(held)['report']).toEqual({ on_change: false });
    const deadband = apply(config, { ...transmitOf(config), mode: 'change', deadband: 0.5 });
    expect(pointOf(deadband)['report']).toEqual({ deadband: 0.5 });
    expect(transmitOf(deadband)).toEqual({ mode: 'change', deadband: 0.5 });
  });

  it('writes held values under an inherited aggregate as "last", the value held at the sample time', () => {
    const config = pumpFile('', 'grouping = { aggregate = "mean", every = "1s" }');
    const held = apply(config, { mode: 'interval', every: '10s', aggregates: [] });
    expect(pointOf(held)['grouping']).toEqual({ aggregate: 'last', every: '10s' });
  });

  it('leaves an inherited interval for every reading with by = "time"', () => {
    const config = pumpFile('grouping = { by = "sample", every = "10s" }');
    const every = apply(config, { mode: 'every' });
    expect(pointOf(every)['grouping']).toEqual({ by: 'time' });
    expect(transmitOf(every)).toEqual({ mode: 'every' });
    expect(pointOf(apply(every, { mode: 'interval', every: '10s', aggregates: [] }))['grouping']).toBeUndefined();
  });

  it('writes no by next to an aggregate under another policy of the connector or the device', () => {
    const config = pumpFile('grouping = { by = "frame", window = "500ms" }');
    const after = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean'] });
    expect(pointOf(after)['grouping']).toEqual({ aggregate: 'mean', every: '10s' });
    expect(groupingInForce(ctxOf(after)).by).toEqual({ value: 'sample', source: 'point' });
    // Nor when what it inherits names the default by.
    const ctx = ctxOf(pumpFile());
    const inherited = { report: {}, grouping: { by: 'time' } };
    expect(withTransmit(ctx.point, { mode: 'interval', every: '10s', aggregates: ['mean'] }, inherited)['grouping']).toEqual({
      aggregate: 'mean',
      every: '10s',
    });
  });

  it("writes by = \"sample\" over a library point's other policy", () => {
    const library = { id: 'bearingTemperature', batch: { group_by: 'frame', window: '100ms' } };
    const config = pumpFile();
    const after = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean'] }, library);
    expect(pointOf(after)['grouping']).toEqual({ by: 'sample', aggregate: 'mean', every: '10s' });
    expect(transmitOf(after, library)).toEqual({ mode: 'interval', every: '10s', aggregates: ['mean'] });
  });

  it("writes a point's deprecated batch as grouping when its grouping changes", () => {
    const config = pumpFile('', '', 'batch = { group_by = "sample", every = "1s" }');
    expect(pointOf(apply(config, transmitOf(config)))).toEqual(pointOf(config));
    const after = apply(config, { mode: 'interval', every: '10s', aggregates: ['mean'] });
    expect(pointOf(after)['batch']).toBeUndefined();
    expect(pointOf(after)['grouping']).toEqual({ every: '10s', by: 'sample', aggregate: 'mean' });
  });

  it('keeps a list of one aggregate as it is written', () => {
    const config = pumpFile('', '', 'grouping = { aggregate = ["mean"], every = "10s" }');
    expect(pointOf(apply(config, { ...transmitOf(config), every: '20s' }))['grouping']).toEqual({ aggregate: ['mean'], every: '20s' });
  });

  it('changes nothing when the transmit in force is written back', () => {
    for (const config of [
      pumpFile(),
      pumpFile('report = { max_interval = "30m" }', 'report = { on_change = true }', 'report = { deadband = "2%", debounce = "5s" }'),
      pumpFile(
        'report = { max_interval = "30m" }',
        '',
        'report = { max_interval = "0" }\n  grouping = { aggregate = "mean", every = "10s" }'
      ),
      pumpFile('grouping = { by = "frame", window = "500ms" }', '', 'report = { min_interval = "10s" }'),
    ]) {
      expect(pointOf(apply(config, transmitOf(config)))).toEqual(pointOf(config));
    }
  });
});

describe('switchTransmit', () => {
  /** The file after Transmit of bearingTemperature is set to each of `modes` in turn in the drawer; `edit` runs between two. */
  const choose = (config: Config, modes: Transmit['mode'] | Transmit['mode'][], edit = (c: Config) => c) => {
    let left: LeftModes = new Map();
    return [modes].flat().reduce((file, mode, i) => {
      const at = i ? edit(file) : file;
      const ctx = ctxOf(at);
      const next = switchTransmit(ctx.point, transmitOf(at), mode, groupingInForce(ctx), inheritedPolicies(ctx), left);
      left = next.left;
      return setAt(at, '/device/0/point/0', next.table);
    }, config);
  };
  const isList = (step: object): step is readonly string[] => Array.isArray(step);
  /** The file after clicks on modes and aggregates, with edits between them. */
  const clicks = (config: Config, ...steps: (Transmit['mode'] | readonly string[] | Partial<Transmit>)[]) => {
    let left: LeftModes = new Map();
    return steps.reduce<Config>((file, step) => {
      const ctx = ctxOf(file);
      const current = transmitOf(file);
      if (typeof step !== 'string' && !isList(step)) {
        return apply(file, { ...current, ...step });
      }
      const next = typeof step === 'string'
        ? switchTransmit(ctx.point, current, step, groupingInForce(ctx), inheritedPolicies(ctx), left)
        : switchAggregates(ctx.point, current, step, inheritedPolicies(ctx), left);
      left = next.left;
      return setAt(file, '/device/0/point/0', next.table);
    }, config);
  };
  /** The file after its Every field is cleared. */
  const clear = (config: Config) => apply(config, { ...transmitOf(config), every: undefined });

  it('starts every interval with 1m when no table sets a duration', () => {
    const config = choose(pumpFile(), 'interval');
    expect(pointOf(config)['grouping']).toEqual({ by: 'sample', every: '1m' });
    expect(transmitOf(config)).toEqual({ mode: 'interval', every: '1m', aggregates: [] });
  });

  it('starts with 1m also when the choice came without a duration before', () => {
    expect(pointOf(choose(pumpFile('grouping = { by = "sample" }'), ['change', 'interval']))['grouping']).toEqual({ every: '1m' });
    expect(pointOf(choose(pumpFile('', '', 'batch = { aggregate = "mean" }'), ['every', 'interval']))).toMatchObject({ grouping: { aggregate: 'mean', every: '1m' } });
  });

  it('keeps the duration in force, inherited or own', () => {
    expect(pointOf(choose(pumpFile('grouping = { every = "30s" }'), 'interval'))['grouping']).toEqual({ by: 'sample' });
    expect(pointOf(choose(pumpFile('', '', 'grouping = { every = "30s" }'), 'interval'))['grouping']).toEqual({ by: 'sample', every: '30s' });
  });

  it('takes an inherited interval back when a point leaves its own choice', () => {
    const connector = 'grouping = { aggregate = ["mean", "max"], every = "10s" }';
    const config = choose(pumpFile(connector, '', 'grouping = { by = "time" }'), 'interval');
    expect(pointOf(config)).toEqual(pointOf(pumpFile(connector)));
  });

  it('leaves the change filters behind for every interval: it has no field for them', () => {
    const own = choose(pumpFile('', '', 'report = { deadband = 2, debounce = "5s", max_interval = "1h" }'), 'interval');
    expect(pointOf(own)['report']).toEqual({ max_interval: '1h' });
    const inherited = choose(pumpFile('report = { on_change = true, deadband = 2 }'), 'interval');
    expect(pointOf(inherited)['report']).toEqual({ on_change: false, deadband: 0 });
    expect(validateConnectorFile(emitToml(inherited)).fields).toEqual([]);
  });

  it('gives the file back when other choices are taken back, inherited or own', () => {
    const files = [
      pumpFile(),
      pumpFile('report = { max_interval = "30m" }'),
      pumpFile('report = { deadband = 2 }'),
      pumpFile('grouping = { by = "sample", every = "10s" }'),
      pumpFile('', 'grouping = { aggregate = ["mean", "max"], every = "10s" }'),
      pumpFile('', '', 'report = { min_interval = "5s" }'),
      pumpFile('', '', 'report = { deadband = "2%", debounce = "5s", max_interval = "1h" }'),
      pumpFile('', '', 'grouping = { aggregate = "mean", every = "10s" }'),
      pumpFile('report = { max_interval = "30m" }', '', 'report = { max_interval = "0" }\n  grouping = { aggregate = "mean", every = "10s" }'),
      pumpFile('', '', 'batch = { group_by = "sample", every = "30s" }'),
    ];
    for (const config of files) {
      const mode = transmitOf(config).mode;
      const others = (['every', 'change', 'interval'] as const).filter(m => m !== mode);
      for (const way of [[others[0]], [others[1]], others, [...others].reverse()]) {
        expect(choose(config, [...way, mode])).toEqual(config);
      }
    }
  });

  it('does not bring back a key that the policy refuses', () => {
    expect(pointOf(choose(pumpFile('', '', 'grouping = { by = "time", every = "1m" }'), ['interval', 'every']))['grouping']).toEqual({ by: 'time' });
  });

  it('keeps an edit of At most every and Heartbeat, which two choices share', () => {
    const edit = (c: Config) => apply(c, { ...transmitOf(c), max_interval: '2h' });
    const config = choose(pumpFile('', '', 'report = { deadband = 2, max_interval = "1h" }'), ['every', 'change'], edit);
    expect(pointOf(config)['report']).toEqual({ deadband: 2, max_interval: '2h' });
  });

  it('keeps At most every and Heartbeat over aggregates, which take them out', () => {
    const config = pumpFile('', '', 'report = { max_interval = "30m" }');
    expect(pointOf(clicks(config, 'interval', ['mean']))).not.toHaveProperty('report');
    expect(pointOf(clicks(config, 'interval', ['mean'], 'change'))['report']).toEqual({ on_change: true, max_interval: '30m' });
    expect(clicks(config, 'interval', ['mean'], 'change', 'every')).toEqual(config);
    expect(clicks(config, 'interval', ['mean'], 'every')).toEqual(config);
    // An edit under the choice in between counts, also when the aggregates come back first.
    expect(pointOf(clicks(config, 'change', { max_interval: '2h' }, 'interval', ['mean'], 'every'))['report']).toEqual({ max_interval: '2h' });
    expect(pointOf(clicks(config, 'interval', ['mean'], 'every', { max_interval: '2h' }, 'interval', 'change'))['report']).toEqual({ on_change: true, max_interval: '2h' });
  });

  it('keeps At most every of every interval, which has its field, too', () => {
    const config = pumpFile('', '', 'report = { min_interval = "1h", max_interval = "2h" }');
    const held = clicks(config, 'interval', { min_interval: '20s' });
    expect(pointOf(held)['report']).toEqual({ min_interval: '20s', max_interval: '2h' });
    expect(pointOf(clicks(config, 'interval', { min_interval: '20s' }, 'every'))['report']).toEqual({ min_interval: '20s', max_interval: '2h' });
    expect(pointOf(clicks(config, 'interval', { min_interval: undefined }, 'every'))['report']).toEqual({ max_interval: '2h' });
    expect(pointOf(clicks(config, 'interval', 'every', { min_interval: '5s' }, 'interval'))['report']).toEqual({ min_interval: '5s', max_interval: '2h' });
  });

  it('brings the report policy back when the last aggregate goes', () => {
    const config = pumpFile('', '', 'report = { min_interval = "20s" }\n  grouping = { by = "sample", every = "1m" }');
    expect(pointOf(clicks(config, ['mean']))).not.toHaveProperty('report');
    expect(clicks(config, ['mean'], ['mean', 'max'], ['max'], [])).toEqual(config);
    const inherited = pumpFile('report = { max_interval = "30m" }', '', 'grouping = { by = "sample", every = "1m" }');
    expect(pointOf(clicks(inherited, ['mean']))['report']).toEqual({ max_interval: '0' });
    expect(clicks(inherited, ['mean'], [])).toEqual(inherited);
    // An inherited aggregate can't go: `last` stands in, and the report policy stays off.
    const aggregated = clicks(pumpFile('grouping = { aggregate = "mean", every = "1m" }\nreport = { min_interval = "5s" }', '', 'report = { min_interval = "0" }'), []);
    expect(pointOf(aggregated)).toMatchObject({ grouping: { aggregate: 'last' }, report: { min_interval: '0' } });
  });

  it('clears the duration back to the inherited one, and to none without one', () => {
    const inherits = clear(pumpFile('grouping = { by = "sample", every = "30s" }', '', 'grouping = { every = "5s" }'));
    expect(pointOf(inherits)).not.toHaveProperty('grouping');
    expect(transmitOf(inherits)).toMatchObject({ mode: 'interval', every: '30s' });
    const none = clear(pumpFile('', '', 'grouping = { by = "sample", every = "5s" }'));
    expect(pointOf(none)['grouping']).toEqual({ by: 'sample' });
    expect(transmitOf(none)).toEqual({ mode: 'interval', aggregates: [] });
    expect(pointOf(clear(pumpFile('', '', 'grouping = { aggregate = "mean", every = "5s" }')))['grouping']).toEqual({ aggregate: 'mean' });
  });
});

describe('the deadband', () => {
  const set = (deadband: unknown) => getAt(apply(pumpFile(), { mode: 'change', deadband } as Transmit), '/device/0/point/0/report');

  it('is a number, or a percentage as text', () => {
    expect(set('5')).toEqual({ deadband: 5 });
    expect(set('0.5')).toEqual({ deadband: 0.5 });
    expect(set('2%')).toEqual({ deadband: '2%' });
    expect(set(' 2.5 % ')).toEqual({ deadband: '2.5%' });
  });

  it('keeps other text for the check to report, once', () => {
    for (const text of ['abc', '-2%', '-1', '0,5', '2.%']) {
      const config = apply(pumpFile(), { mode: 'change', deadband: text });
      expect(getAt(config, '/device/0/point/0/report/deadband')).toBe(text);
      expect(validateConnectorFile(emitToml(config)).fields.map(f => [f.path, f.message])).toEqual([
        ['/device/0/point/0/report/deadband', 'A number from 0, or a percentage such as 2%'],
      ]);
    }
  });
});

describe('every reading', () => {
  it('takes at most every and a heartbeat, and is every reading with them', () => {
    const config = apply(pumpFile('report = { max_interval = "1h" }'), { mode: 'every', min_interval: '5s', max_interval: '30m' });
    expect(pointOf(config)['report']).toEqual({ min_interval: '5s', max_interval: '30m' });
    expect(transmitOf(config)).toEqual({ mode: 'every', min_interval: '5s', max_interval: '30m' });
    expect(apply(config, { mode: 'every' })).toEqual(pumpFile('report = { max_interval = "1h" }'));
  });
});

describe('switchGroupBy', () => {
  /** The connector's grouping after Group by is set to each of `choices` in turn. */
  const groupBy = (connector: string, ...choices: (string | undefined)[]) => {
    let left: LeftPolicies = new Map();
    return choices.reduce<Config>((table, by) => {
      const next = switchGroupBy(table, by, left);
      left = next.left;
      return next.table;
    }, pumpFile(connector)['connector']);
  };

  it('starts sample with 1m, and frame without a window', () => {
    expect(groupBy('', 'sample')['grouping']).toEqual({ by: 'sample', every: '1m' });
    expect(groupBy('', 'frame')['grouping']).toEqual({ by: 'frame' });
    expect(groupBy('grouping = { every = "10s" }', 'sample')['grouping']).toEqual({ by: 'sample', every: '10s' });
  });

  it('leaves no key of the former policy', () => {
    const sample = 'grouping = { by = "sample", every = "10s", aggregate = "mean" }';
    expect(groupBy(sample, 'time')['grouping']).toEqual({ by: 'time' });
    expect(groupBy(sample, 'frame')['grouping']).toEqual({ by: 'frame' });
    expect(groupBy(sample, undefined)).not.toHaveProperty('grouping');
    expect(groupBy('grouping = { by = "frame", window = "1s" }', 'sample')['grouping']).toEqual({ by: 'sample', every: '1m' });
  });

  it('brings back what a policy had when the choice is taken back', () => {
    for (const connector of ['', 'grouping = { by = "sample", every = "10s", aggregate = "mean" }', 'grouping = { by = "frame", window = "1s" }', 'grouping = { by = "time" }']) {
      const own = pumpFile(connector)['connector'].grouping;
      for (const other of ['time', 'frame', 'sample', undefined].filter(by => by !== own?.by)) {
        expect(groupBy(connector, other, own?.by)['grouping']).toEqual(own);
      }
    }
    expect(groupBy('grouping = { aggregate = "mean", every = "10s" }', 'frame', 'time', 'sample')['grouping']).toEqual({ aggregate: 'mean', every: '10s' });
  });

  it('does not bring back a key the policy refuses', () => {
    expect(groupBy('grouping = { by = "time", every = "1m" }', 'frame', 'time')['grouping']).toEqual({ by: 'time' });
  });

  it('writes the older batch as grouping', () => {
    const connector = groupBy('batch = { group_by = "sample", every = "10s" }', 'time');
    expect(connector).not.toHaveProperty('batch');
    expect(connector['grouping']).toEqual({ by: 'time' });
  });
});

describe('otherPolicyError', () => {
  const errors = new Map([
    ['/connector/grouping/every', 'does not apply to by = "time"'],
    ['/connector/report/debounce', 'bad'],
    ['/device/0/grouping/by', 'wrong'],
  ]);

  it('names a key without a field in the chosen mode', () => {
    expect(otherPolicyError(errors, '/connector', 'change')).toBe('grouping.every: does not apply to by = "time"');
    expect(otherPolicyError(errors, '/connector', 'interval')).toBe('report.debounce: bad');
    expect(otherPolicyError(errors, '/device/0', 'every')).toBe('grouping.by: wrong');
    expect(otherPolicyError(errors, '/device/0', 'every', ['grouping/by'])).toBeUndefined();
    expect(otherPolicyError(errors, '/device/0/point/0', 'every')).toBeUndefined();
  });
});

describe('valuesPerDay', () => {
  it('counts every interval times the aggregates', () => {
    expect(valuesPerDay('2s', { mode: 'interval', every: '10s', aggregates: ['mean', 'min', 'max'] })).toBe(25_920);
    expect(valuesPerDay('2s', { mode: 'interval', every: '10s', aggregates: ['mean'] })).toBe(8_640);
    expect(valuesPerDay('30s', { mode: 'interval', every: '1s', aggregates: [] })).toBe(86_400);
    expect(valuesPerDay('2s', { mode: 'interval', aggregates: ['mean'] })).toBeUndefined();
  });

  it('is bounded by the longer of the read interval and min_interval; a heartbeat adds nothing', () => {
    expect(valuesPerDay('2s', { mode: 'every' })).toBe(43_200);
    expect(valuesPerDay('2s', { mode: 'every', max_interval: '30m' })).toBe(43_200);
    expect(valuesPerDay('2s', { mode: 'every', min_interval: '10s' })).toBe(8_640);
    expect(valuesPerDay('1m', { mode: 'change', min_interval: '10s' })).toBe(1_440);
    expect(valuesPerDay('500ms', { mode: 'change', deadband: 0.5 })).toBe(172_800);
  });

  it('is unbounded for a received point without min_interval, and for the fastest sampling', () => {
    expect(valuesPerDay(undefined, { mode: 'every' })).toBeUndefined();
    expect(valuesPerDay(undefined, { mode: 'change' })).toBeUndefined();
    expect(valuesPerDay(undefined, { mode: 'change', min_interval: '1m' })).toBe(1_440);
    expect(valuesPerDay('0', { mode: 'change' })).toBeUndefined();
  });
});

describe('durations', () => {
  it('reads durations as config.rs parse_duration does', () => {
    expect(parseDuration('500ms')).toBe(500);
    expect(parseDuration('2s')).toBe(2_000);
    expect(parseDuration('5m')).toBe(300_000);
    expect(parseDuration('2h')).toBe(7_200_000);
    expect(parseDuration('3')).toBe(3_000);
    expect(parseDuration('1.5m')).toBe(90_000);
    expect(parseDuration('1.1s')).toBe(1_100);
    expect(parseDuration(' 2 s\t')).toBe(2_000);
    expect(parseDuration('0')).toBe(0);
    expect(parseDuration('18446744073709551615ms')).toBe(18446744073709551615);
  });

  it('drops the spaces people type, for the fields that take a duration', () => {
    expect([' 10 s', '1.5 m', '500ms', '10\u00a0s'].map(tidyDuration)).toEqual(['10s', '1.5m', '500ms', '10s']);
    // Seconds without a unit; 0 switches off, and the rest is for the checks.
    expect(['10', ' 1.5 ', '0', '0.0', '', '1.', '-5', 'soon', '5 d'].map(tidyDuration)).toEqual(['10s', '1.5s', '0', '0.0', '', '1.', '-5', 'soon', '5d']);
    expect(['/connector/poll_interval', '/connector/operation_timeout', '/connector/stall_timeout', '/device/0/report/min_interval', 'every'].map(isDurationPath)).not.toContain(false);
    expect(isDurationPath('/device/0/name')).toBe(false);
  });

  it('refuses what the connectors refuse', () => {
    // duration_grammar_matches_the_c_sdk and invalid_durations_are_none_not_panics (config.rs).
    for (const bad of [
      '1.5ms', '1e3s', '+2s', '.5s', '5.s', '0x10', '2 fortnights', '2s x', 's', 'ms', '2 3s', ' 2s',
      '100000000000000000000s', '18446744073709551616ms', '-66', '-5s', 'NaN', 'inf', '1e300h', '', 'abc', '1h30m',
    ]) {
      expect(parseDuration(bad)).toBeUndefined();
    }
    expect(parseDuration(2)).toBeUndefined();
    expect(parseDuration(undefined)).toBeUndefined();
  });

  it('formats durations for hints', () => {
    expect(formatDuration(2_000)).toBe('2 s');
    expect(formatDuration(500)).toBe('500 ms');
    expect(formatDuration(600_000)).toBe('10 min');
    expect(formatDuration(3_600_000)).toBe('1 h');
    expect(formatDuration(1_500)).toBe('1.5 s');
    expect(formatDuration(90_000)).toBe('1.5 min');
    expect(formatDuration(61_000)).toBe('61 s');
    expect(formatDuration(86_400_000)).toBe('24 h');
    expect(formatDuration(0)).toBe('0 s');
  });

  it('knows the off values of each report key', () => {
    expect(isOff('max_interval', '0')).toBe(true);
    expect(isOff('max_interval', '0s')).toBe(true);
    expect(isOff('max_interval', '30m')).toBe(false);
    expect(isOff('on_change', false)).toBe(true);
    expect(isOff('on_change', true)).toBe(false);
    expect(isOff('deadband', 0)).toBe(true);
    expect(isOff('deadband', '0%')).toBe(true);
    expect(isOff('deadband', '2%')).toBe(false);
    expect(isOff('debounce', undefined)).toBe(true);
  });
});

describe('isOn', () => {
  it('is a report value in effect: not an off value, and not what the schema refuses', () => {
    for (const [key, value] of [['on_change', true], ['deadband', 0.5], ['deadband', '2%'], ['min_interval', '10s'], ['debounce', '500 ms']] as const) {
      expect([key, value, isOn(key, value)]).toEqual([key, value, true]);
    }
    for (const [key, value] of [['on_change', false], ['deadband', 0], ['deadband', '0%'], ['deadband', 'abc'], ['min_interval', '0'], ['max_interval', '0s'], ['debounce', 'soon'], ['deadband', undefined]] as const) {
      expect([key, value, isOn(key, value)]).toEqual([key, value, false]);
    }
  });
});

describe('limitsInterval', () => {
  const held = { mode: 'interval', every: '1m', aggregates: [] } as const;

  it('shows At most every under Every interval while a value is set or in force', () => {
    expect(limitsInterval({ ...held, aggregates: [], min_interval: '10s' }, undefined)).toBe(true);
    expect(limitsInterval({ ...held, aggregates: [], min_interval: '10s' }, '10s')).toBe(true);
    // Switched off here: the field stays, so that this can be undone.
    expect(limitsInterval({ ...held, aggregates: [], min_interval: '0' }, '0')).toBe(true);
    expect(limitsInterval({ ...held, aggregates: [] }, undefined)).toBe(false);
    expect(limitsInterval({ ...held, aggregates: [], min_interval: '0' }, undefined)).toBe(false);
    expect(limitsInterval({ ...held, aggregates: ['mean'], min_interval: '10s' }, '10s')).toBe(false);
    expect(limitsInterval({ mode: 'every', min_interval: '10s' }, '10s')).toBe(false);
  });
});
