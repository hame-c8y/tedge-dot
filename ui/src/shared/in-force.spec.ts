import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { levelNaming, resolveName } from '../generated/batch';
import { getAt, parseToml, setAt, type Config } from '../generated/config-builder';
import {
  connectorPollInterval,
  connectorSamplingInterval,
  devicePollInterval,
  deviceSamplingInterval,
  deviceTypeInForce,
  groupingInForce,
  hintFor,
  inheritedPolicies,
  isGrouped,
  libraryPointOf,
  measurementNamesInForce,
  pollInterval,
  reportInForce,
  samplingInterval,
  type InForce,
  type PointContext,
} from './in-force';
import { LibraryCatalog } from './libraries';
import { formatDuration, parseDuration } from './transmit';

const repo = join(__dirname, '..', '..', '..');
const durationText = (value: unknown) => formatDuration(parseDuration(value) ?? 0);

const pumpLibrary = parseToml(`
[library]
protocol = "opcua"
type     = "pump-v2"

[[point]]
id            = "flow"
datatype      = "float64"
address       = { node_id = "ns=2;s=Flow" }
poll_interval = "5s"
sampling_interval = "250ms"
report        = { deadband = 1, debounce = "5s" }
batch         = { group_by = "frame", window = "100ms" }
meta          = { measurement = { group = "process" } }

[[point]]
id       = "speed"
datatype = "float64"
address  = { node_id = "ns=2;s=Speed" }
`);
const extrasLibrary = parseToml(`
[library]
protocol = "opcua"

[[point]]
id       = "vibration"
datatype = "float64"
address  = { node_id = "ns=2;s=Vibration" }
`);
const catalog = new LibraryCatalog([
  { protocol: 'opcua', name: 'pump-v2', source: 'repository', config: pumpLibrary },
  { protocol: 'opcua', name: 'site-extras', source: 'repository', config: extrasLibrary },
]);

const pumpFile = parseToml(`
[connector]
protocol      = "opcua"
poll_interval = "10s"

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }
points_from      = ["site-extras", "pump-v2"]
poll_interval    = "1s"

  [[device.point]]
  id            = "flow"
  poll_interval = "500ms"
  report        = { deadband = 0.5 }

  [[device.point]]
  id       = "bearingTemperature"
  datatype = "float64"
  address  = { node_id = "ns=2;s=Pump01.Bearing" }
`);

const libFlow = pumpLibrary['point'][0] as Config;
/** The own point `p` of device 0, with the library point it overrides when it has one. */
const own = (config: Config, p: number): PointContext => {
  const point = getAt(config, `/device/0/point/${p}`) as Config;
  const lib = libraryPointOf(config, 0, catalog, point['id']);
  return { config, device: 0, point, libraryPoint: lib?.point, library: lib?.library };
};
const valueAndSource = ({ value, source, library }: InForce) => (library ? { value, source, library } : { value, source });

describe('isGrouped', () => {
  it('is grouped output with "group" or its deprecated name "measurements"', () => {
    expect(isGrouped({ connector: { output: 'group' } })).toBe(true);
    expect(isGrouped({ connector: { output: 'measurements' } })).toBe(true);
    expect(isGrouped({ connector: { output: 'single' } })).toBe(false);
    expect(isGrouped({ connector: { output: 'samples' } })).toBe(false);
    expect(isGrouped({ connector: {} })).toBe(false);
    expect(isGrouped({ library: { protocol: 'opcua' } })).toBe(false);
  });
});

describe('poll and sampling intervals', () => {
  it('resolves the poll interval from the point, the library point, the device, the connector, then 2 s', () => {
    expect(valueAndSource(pollInterval(own(pumpFile, 0)))).toEqual({ value: '500ms', source: 'point' });
    const noOwn = setAt(pumpFile, '/device/0/point/0/poll_interval', undefined);
    expect(valueAndSource(pollInterval(own(noOwn, 0)))).toEqual({ value: '5s', source: 'library', library: 'pump-v2' });
    expect(valueAndSource(pollInterval(own(pumpFile, 1)))).toEqual({ value: '1s', source: 'device' });
    const noDevice = setAt(pumpFile, '/device/0/poll_interval', undefined);
    expect(valueAndSource(pollInterval(own(noDevice, 1)))).toEqual({ value: '10s', source: 'connector' });
    const none = setAt(noDevice, '/connector/poll_interval', undefined);
    expect(valueAndSource(pollInterval(own(none, 1)))).toEqual({ value: '2s', source: 'default' });
  });

  it('says where the interval comes from', () => {
    const noOwn = setAt(pumpFile, '/device/0/point/0/poll_interval', undefined);
    const none = setAt(setAt(pumpFile, '/device/0/poll_interval', undefined), '/connector/poll_interval', undefined);
    expect(hintFor(pollInterval(own(pumpFile, 0)))).toBe('From the point');
    expect(hintFor(pollInterval(own(noOwn, 0)))).toBe('From pump-v2');
    expect(hintFor(pollInterval(own(pumpFile, 1)))).toBe('From the device');
    expect(hintFor(pollInterval(own(setAt(pumpFile, '/device/0/poll_interval', undefined), 1)))).toBe('From the connector');
    expect(hintFor(pollInterval(own(none, 1)), durationText)).toBe('Default: 2 s');
  });

  it('shows 2 s as the default in Connector settings when no level sets a poll interval', () => {
    const none = setAt(setAt(pumpFile, '/device/0/poll_interval', undefined), '/connector/poll_interval', undefined);
    expect(connectorPollInterval(none)).toEqual({ value: '2s', source: 'default' });
    expect(hintFor(connectorPollInterval(none), durationText)).toBe('Default: 2 s');
    expect(connectorPollInterval(pumpFile)).toEqual({ value: '10s', source: 'connector' });
  });

  it('takes the sampling interval from the device for a point that sets none (Pump01)', () => {
    const config = setAt(setAt(pumpFile, '/device/0/sampling_interval', '2s'), '/connector/sampling_interval', '1s');
    const inForce = samplingInterval(own(config, 1));
    expect(inForce).toEqual({ value: '2s', source: 'device' });
    expect(hintFor(inForce)).toBe('From the device');
  });

  it('resolves the sampling interval from the point, the library point and the connector, else the poll interval', () => {
    const config = setAt(pumpFile, '/connector/sampling_interval', '1s');
    expect(valueAndSource(samplingInterval(own(setAt(config, '/device/0/point/0/sampling_interval', '100ms'), 0)))).toEqual({
      value: '100ms',
      source: 'point',
    });
    expect(valueAndSource(samplingInterval(own(config, 0)))).toEqual({ value: '250ms', source: 'library', library: 'pump-v2' });
    expect(valueAndSource(samplingInterval(own(config, 1)))).toEqual({ value: '1s', source: 'connector' });
    // Without a sampling interval at any level, the poll interval in force: here the device's.
    const inForce = samplingInterval(own(pumpFile, 1));
    expect(inForce).toEqual({ value: '1s', source: 'poll' });
    expect(hintFor(inForce)).toBe('From the poll interval');
  });

  it('lets a sampling interval at any level win over every poll interval', () => {
    // The point polls every 500 ms, but [connector] samples every 200 ms (contract §3.1).
    const config = setAt(pumpFile, '/connector/sampling_interval', '200ms');
    const flow = { ...own(config, 0), libraryPoint: undefined, library: undefined };
    expect(samplingInterval(flow)).toEqual({ value: '200ms', source: 'connector' });
  });

  it('resolves a device and the connector on their own', () => {
    expect(devicePollInterval(pumpFile, 0)).toEqual({ value: '1s', source: 'device' });
    expect(devicePollInterval(setAt(pumpFile, '/device/0/poll_interval', undefined), 0)).toEqual({ value: '10s', source: 'connector' });
    expect(deviceSamplingInterval(pumpFile, 0)).toEqual({ value: '1s', source: 'poll' });
    expect(deviceSamplingInterval(setAt(pumpFile, '/device/0/sampling_interval', '2s'), 0)).toEqual({ value: '2s', source: 'device' });
    expect(connectorSamplingInterval(pumpFile)).toEqual({ value: '10s', source: 'poll' });
    expect(connectorSamplingInterval(setAt(pumpFile, '/connector/sampling_interval', '500ms'))).toEqual({
      value: '500ms',
      source: 'connector',
    });
  });

  it('counts the values of an inherited row as the library point', () => {
    const row = { config: pumpFile, device: 0, point: libFlow, libraryPoint: libFlow, library: 'pump-v2' };
    expect(pollInterval(row)).toEqual({ value: '5s', source: 'library', library: 'pump-v2' });
    expect(pollInterval({ config: pumpFile, device: 0, point: libFlow, library: 'pump-v2' })).toEqual({
      value: '5s',
      source: 'library',
      library: 'pump-v2',
    });
    // A copy of the library point is the same row.
    expect(pollInterval({ ...row, libraryPoint: structuredClone(libFlow) }).source).toBe('library');
  });

  it('resolves a point of a point library on its own', () => {
    expect(pollInterval({ config: pumpLibrary, point: libFlow })).toEqual({ value: '5s', source: 'point' });
    expect(pollInterval({ config: pumpLibrary, point: pumpLibrary['point'][1] })).toEqual({ value: '2s', source: 'default' });
  });
});

describe('reportInForce', () => {
  // Contract §5.3: a heartbeat for every point, on change for the device, a deadband and a rate limit for the point.
  const config = parseToml(`
[connector]
protocol = "modbus"
report   = { max_interval = "30m" }

[[device]]
name             = "plc-1"
protocol_address = { transport = "tcp", host = "192.168.0.10", port = 502, unit_id = 1 }
report           = { on_change = true }

  [[device.point]]
  id      = "boiler_temp"
  address = { table = "holding", address = 7, count = 2 }
  report  = { deadband = 0.5, min_interval = "10s" }
`);
  const ctx = (point: Config, libraryPoint?: Config): PointContext => ({
    config,
    device: 0,
    point,
    libraryPoint,
    library: libraryPoint && 'acme-meter',
  });

  it('merges the levels key by key, the most specific winning', () => {
    const inForce = reportInForce(ctx(config['device'][0]['point'][0]));
    expect(Object.fromEntries(Object.entries(inForce).map(([k, v]) => [k, valueAndSource(v)]))).toEqual({
      on_change: { value: true, source: 'device' },
      deadband: { value: 0.5, source: 'point' },
      min_interval: { value: '10s', source: 'point' },
      max_interval: { value: '30m', source: 'connector' },
      debounce: { value: undefined, source: 'default' },
    });
  });

  it('puts the library point between the device and the point', () => {
    const library = { id: 'boiler_temp', report: { deadband: 1, debounce: '5s', on_change: false } };
    const inForce = reportInForce(ctx({ id: 'boiler_temp', report: { deadband: 0.5 } }, library));
    expect(valueAndSource(inForce.deadband)).toEqual({ value: 0.5, source: 'point' });
    expect(valueAndSource(inForce.debounce)).toEqual({ value: '5s', source: 'library', library: 'acme-meter' });
    expect(valueAndSource(inForce.on_change)).toEqual({ value: false, source: 'library', library: 'acme-meter' });
    expect(hintFor(inForce.debounce)).toBe('From acme-meter');
  });

  it('keeps off values in force: they are how a level switches off what it inherits', () => {
    const inForce = reportInForce(ctx({ id: 'boiler_temp', report: { on_change: false, deadband: 0, max_interval: '0' } }));
    expect(inForce.on_change).toEqual({ value: false, source: 'point' });
    expect(inForce.deadband).toEqual({ value: 0, source: 'point' });
    expect(inForce.max_interval).toEqual({ value: '0', source: 'point' });
  });

  it('resolves a device without a point', () => {
    const inForce = reportInForce({ config, device: 0, point: {} });
    expect(inForce.on_change).toEqual({ value: true, source: 'device' });
    expect(inForce.max_interval).toEqual({ value: '30m', source: 'connector' });
    expect(inForce.deadband).toEqual({ value: undefined, source: 'default' });
    expect(hintFor(inForce.deadband)).toBe('Default');
  });
});

describe('groupingInForce', () => {
  const values = (inForce: Record<string, InForce>) => Object.fromEntries(Object.entries(inForce).map(([k, v]) => [k, valueAndSource(v)]));

  it('merges key by key; an aggregate without by chooses "sample" at its level', () => {
    const config = parseToml(`
[connector]
protocol = "opcua"
output   = "group"
grouping = { by = "frame", window = "500ms" }

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }

  [[device.point]]
  id       = "flow"
  grouping = { aggregate = "mean", every = "10s" }
`);
    expect(values(groupingInForce({ config, device: 0, point: config['device'][0]['point'][0] }))).toEqual({
      by: { value: 'sample', source: 'point' },
      every: { value: '10s', source: 'point' },
      window: { value: '500ms', source: 'connector' },
      aggregate: { value: 'mean', source: 'point' },
    });
  });

  it('reads the deprecated batch as grouping, with group_by as by', () => {
    const config = parseToml(`
[connector]
protocol = "opcua"
output   = "group"
grouping = { aggregate = ["mean", "max"], every = "1s" }

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }
batch            = { group_by = "time" }
`);
    expect(values(groupingInForce({ config, device: 0, point: {} }))).toEqual({
      by: { value: 'time', source: 'device' },
      every: { value: '1s', source: 'connector' },
      window: { value: undefined, source: 'default' },
      aggregate: { value: ['mean', 'max'], source: 'connector' },
    });
  });

  it("merges a library's batch with the point's grouping key by key (library.rs)", () => {
    // a_library_batch_merges_with_a_site_grouping: { by = "frame", window = "200ms" }.
    const library = { id: 't', batch: { group_by: 'frame', window: '100ms' } };
    const point = { id: 't', grouping: { window: '200ms' } };
    const config = { connector: { protocol: 'modbus' } };
    const inForce = groupingInForce({ config, device: 0, point, libraryPoint: library, library: 'framed' });
    expect(values(inForce)).toEqual({
      by: { value: 'frame', source: 'library', library: 'framed' },
      every: { value: undefined, source: 'default' },
      window: { value: '200ms', source: 'point' },
      aggregate: { value: undefined, source: 'default' },
    });
  });

  it("keeps a library point's by over the point's aggregate, as the merged definition has it", () => {
    const library = { id: 't', grouping: { by: 'frame', window: '100ms' } };
    const point = { id: 't', grouping: { aggregate: 'mean', every: '1s' } };
    const inForce = groupingInForce({ config: {}, device: 0, point, libraryPoint: library, library: 'framed' });
    expect(inForce.by.value).toBe('frame');
  });

  it('groups by time by default', () => {
    expect(groupingInForce({ config: { connector: { protocol: 'opcua' } }, point: {} }).by).toEqual({ value: 'time', source: 'default' });
    expect(hintFor(groupingInForce({ config: {}, point: {} }).by)).toBe('Default: time');
  });
});

describe('inheritedPolicies', () => {
  it("leaves out the point's own keys and keeps the library point's", () => {
    const ctx = { ...own(setAt(pumpFile, '/connector/report', { max_interval: '30m' }), 0) };
    expect(inheritedPolicies(ctx)).toEqual({
      report: { deadband: 1, max_interval: '30m', debounce: '5s' },
      grouping: { by: 'frame', window: '100ms' },
      libraryPoint: libFlow,
    });
    const ownOnly = { config: pumpFile, device: 0, point: { id: 'x', report: { deadband: 2 } } };
    expect(inheritedPolicies(ownOnly)).toEqual({ report: {}, grouping: {} });
  });
});

describe('measurementNamesInForce', () => {
  const names = (config: Config, point: Config, extra: Partial<PointContext> = {}) => {
    const inForce = measurementNamesInForce({ config, device: 0, point, ...extra });
    return Object.fromEntries(Object.entries(inForce).map(([k, v]) => [k, valueAndSource(v)]));
  };
  const file = (connector: string, point = '') =>
    parseToml(`[connector]
protocol = "opcua"
output   = "group"
${connector}

[[device]]
name             = "Pump01"
protocol_address = {}

  [[device.point]]
  id = "flow"
  ${point}
`);

  it('resolves the rows of the naming table of contract §5.5', () => {
    const nothing = file('');
    expect(names(nothing, nothing['device'][0]['point'][0])).toEqual({
      type: { value: 'opcua', source: 'default' },
      fragment: { value: 'opcua', source: 'default' },
      series: { value: 'flow', source: 'default' },
    });
    const sensor = file('measurement = { type = "c8y_Sensor" }');
    expect(names(sensor, sensor['device'][0]['point'][0])).toEqual({
      type: { value: 'c8y_Sensor', source: 'connector' },
      fragment: { value: 'c8y_Sensor', source: 'default' },
      series: { value: 'flow', source: 'default' },
    });
    const battery = file(
      'measurement = { type = "c8y_Sensor" }',
      'meta = { measurement = { fragment = "c8y_Battery", series = "level" } }'
    );
    expect(names(battery, battery['device'][0]['point'][0])).toEqual({
      type: { value: 'c8y_Sensor', source: 'connector' },
      fragment: { value: 'c8y_Battery', source: 'point' },
      series: { value: 'level', source: 'point' },
    });
    const combined = setAt(file('measurement = { type = "Combined", point_separator = "." }'), '/device/0/point/0/id', 'c8y_Battery.level');
    expect(names(combined, combined['device'][0]['point'][0])).toEqual({
      type: { value: 'Combined', source: 'connector' },
      fragment: { value: 'c8y_Battery', source: 'connector' },
      series: { value: 'level', source: 'connector' },
    });
  });

  it('shows the deprecated group as the type and fragment it sets', () => {
    const config = file('', 'meta = { measurement = { group = "process", series = "flow" } }');
    expect(names(config, config['device'][0]['point'][0])).toEqual({
      type: { value: 'process', source: 'point' },
      fragment: { value: 'process', source: 'point' },
      series: { value: 'flow', source: 'point' },
    });
    // The series stays when the point's id changes.
    expect(names(config, { ...config['device'][0]['point'][0], id: 'flowRate' })['series']).toEqual({ value: 'flow', source: 'point' });
    // A level's own type or fragment wins over its group.
    const typed = file('', 'meta = { measurement = { group = "process", fragment = "c8y_Flow" } }');
    expect(names(typed, typed['device'][0]['point'][0])['fragment']).toEqual({ value: 'c8y_Flow', source: 'point' });
    expect(names(typed, typed['device'][0]['point'][0])['type']).toEqual({ value: 'process', source: 'point' });
  });

  it("takes the device's names before the connector's", () => {
    const config = setAt(file('measurement = { type = "c8y_Sensor", fragment = "plant" }'), '/device/0/measurement', { group: 'line3' });
    expect(names(config, config['device'][0]['point'][0])).toEqual({
      type: { value: 'line3', source: 'device' },
      fragment: { value: 'line3', source: 'device' },
      series: { value: 'flow', source: 'default' },
    });
  });

  it("merges the library point's meta.measurement with the point's", () => {
    const config = file('');
    const inForce = names(config, { id: 'flow', meta: { measurement: { series: 'rate' } } }, { libraryPoint: libFlow, library: 'pump-v2' });
    expect(inForce).toEqual({
      type: { value: 'process', source: 'library', library: 'pump-v2' },
      fragment: { value: 'process', source: 'library', library: 'pump-v2' },
      series: { value: 'rate', source: 'point' },
    });
  });

  it("uses only meta.measurement and the flow's defaults in single output", () => {
    const config = setAt(file('measurement = { type = "c8y_Sensor", point_separator = "." }'), '/connector/output', undefined);
    const point = { id: 'Line1.Speed', meta: { measurement: { series: 'speed' } } };
    expect(names(setAt(config, '/device/0/measurement', { type: 'x' }), point)).toEqual({
      type: { value: 'opcua', source: 'default' },
      fragment: { value: 'opcua', source: 'default' },
      series: { value: 'speed', source: 'point' },
    });
    expect(names(config, { id: 'Line1.Speed', meta: { measurement: { type: 'c8y_Speed' } } })['fragment']).toEqual({
      value: 'c8y_Speed',
      source: 'default',
    });
  });

  it('names the points of the naming vectors as the SDKs do (test-vectors/measurements)', () => {
    type Vector = {
      name: string;
      config: string;
      steps: { read?: { point: string; value: number } }[];
      messages: { topic: string; payload: Config }[];
    };
    const file = join(repo, 'doc', 'contract', 'test-vectors', 'measurements', 'vectors.json');
    const vectors: Vector[] = JSON.parse(readFileSync(file, 'utf8')).cases;
    const cases = vectors.filter(v => v.name.startsWith('naming precedence') || v.name.startsWith('under a type, the point id split'));
    expect(cases).toHaveLength(2);
    for (const vector of cases) {
      const config = parseToml(vector.config);
      for (const { read } of vector.steps.filter(s => s.read)) {
        // Where the vector publishes the value: the topic's type, the fragment and the series.
        const expected = vector.messages.flatMap(m =>
          Object.entries(m.payload)
            .filter(([fragment]) => fragment !== 'time')
            .flatMap(([fragment, series]) =>
              Object.entries(series as Config)
                .filter(([, value]) => value === read!.value)
                .map(([name]) => ({ type: m.topic.split('/m/')[1], fragment, series: name }))
            )
        );
        const point = (config['device'][0]['point'] as Config[]).find(p => p['id'] === read!.point)!;
        const inForce = measurementNamesInForce({ config, device: 0, point });
        expect([{ type: inForce.type.value, fragment: inForce.fragment.value, series: inForce.series.value }]).toEqual(expected);
      }
    }
  });

  it("gives the names the site's resolveName gives", () => {
    const configs = [
      file('measurement = { group = "plant", series = "x", point_separator = "_" }', 'meta = { measurement = { type = "T" } }'),
      setAt(file('measurement = { point_separator = "." }'), '/device/0/point/0/id', 'a.b.c'),
      setAt(file('measurement = { point_separator = "." }'), '/device/0/point/0/id', '.leading'),
      setAt(file('measurement = { type = "c8y_Sensor" }'), '/device/0/measurement', { fragment: 'f' }),
    ];
    for (const config of configs) {
      const device = config['device'][0];
      const point = device['point'][0];
      const m = config['connector']['measurement'] ?? {};
      const expected = resolveName({ connector: levelNaming(m), separator: m['point_separator'] ?? '' }, 'opcua', device, point);
      const inForce = measurementNamesInForce({ config, device: 0, point });
      expect({ type: inForce.type.value, fragment: inForce.fragment.value, series: inForce.series.value }).toEqual(expected);
    }
  });
});

describe('deviceTypeInForce', () => {
  it("takes the device's own type", () => {
    expect(deviceTypeInForce(setAt(pumpFile, '/device/0/type', 'pump'), 0, catalog)).toEqual({ value: 'pump', source: 'device' });
  });

  it('takes the type of the first library that declares one', () => {
    // site-extras declares none, so pump-v2's type applies.
    const inForce = deviceTypeInForce(pumpFile, 0, catalog);
    expect(inForce).toEqual({ value: 'pump-v2', source: 'library', library: 'pump-v2' });
    expect(hintFor(inForce)).toBe('From pump-v2');
    expect(deviceTypeInForce(setAt(pumpFile, '/device/0/type', '  '), 0, catalog).source).toBe('library');
  });

  it('has no type without one', () => {
    expect(deviceTypeInForce(pumpFile, 0, undefined)).toEqual({ value: undefined, source: 'default' });
    const extrasOnly = setAt(pumpFile, '/device/0/points_from', ['site-extras']);
    expect(deviceTypeInForce(extrasOnly, 0, catalog)).toEqual({ value: undefined, source: 'default' });
  });
});

describe('libraryPointOf', () => {
  it("finds the library point a device's point patches or inherits", () => {
    expect(libraryPointOf(pumpFile, 0, catalog, 'flow')).toEqual({ point: libFlow, library: 'pump-v2' });
    expect(libraryPointOf(pumpFile, 0, catalog, 'vibration')?.library).toBe('site-extras');
    expect(libraryPointOf(pumpFile, 0, catalog, 'bearingTemperature')).toBeUndefined();
    expect(libraryPointOf(pumpFile, 0, undefined, 'flow')).toBeUndefined();
  });
});

describe('hintFor', () => {
  it('names each source', () => {
    expect(hintFor({ value: '1s', source: 'point' })).toBe('From the point');
    expect(hintFor({ value: '1s', source: 'library', library: 'pump-v2' })).toBe('From pump-v2');
    expect(hintFor({ value: '1s', source: 'library' })).toBe('From the library');
    expect(hintFor({ value: '1s', source: 'device' })).toBe('From the device');
    expect(hintFor({ value: '1s', source: 'connector' })).toBe('From the connector');
    expect(hintFor({ value: '2s', source: 'poll' })).toBe('From the poll interval');
    expect(hintFor({ value: '2s', source: 'default' })).toBe('Default: 2s');
    expect(hintFor({ value: '2s', source: 'default' }, durationText)).toBe('Default: 2 s');
    expect(hintFor({ value: undefined, source: 'default' })).toBe('Default');
  });
});
