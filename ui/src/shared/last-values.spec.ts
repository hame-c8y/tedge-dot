import type { Config } from '../generated/config-builder';
import {
  type DeviceData,
  type PointLookup,
  alarmsRequest,
  childExternalId,
  childIdOf,
  childRequest,
  deviceState,
  emptyData,
  eventsRequest,
  gatewaySerialRequest,
  hasLatestValues,
  lastValuesOf,
  latestFromManagedObject,
  latestFromMeasurements,
  managedObjectRequest,
  measurementsRequest,
  newestTime,
  operationsRequest,
  serialOf,
  withAlarm,
  withEvent,
  withManagedObject,
  withMeasurement,
  withOperation,
} from './last-values';

// Responses in the shapes Cumulocity sends, with invented ids, names and values.
const BASE = 'https://t100200.example.cumulocity.com';
const GATEWAY_ID = '58104721';
const CHILD_ID = '58104890';
const source = { id: CHILD_ID, name: 'Pump01', self: `${BASE}/inventory/managedObjects/${CHILD_ID}` };

const GATEWAY_IDS = {
  externalIds: [
    {
      externalId: '00:1b:44:11:3a:b7',
      managedObject: { id: GATEWAY_ID, self: `${BASE}/inventory/managedObjects/${GATEWAY_ID}` },
      self: `${BASE}/identity/externalIds/c8y_MacAddress/00:1b:44:11:3a:b7`,
      type: 'c8y_MacAddress',
    },
    {
      externalId: 'tedge-gw-07',
      managedObject: { id: GATEWAY_ID, self: `${BASE}/inventory/managedObjects/${GATEWAY_ID}` },
      self: `${BASE}/identity/externalIds/c8y_Serial/tedge-gw-07`,
      type: 'c8y_Serial',
    },
  ],
  self: `${BASE}/identity/globalIds/${GATEWAY_ID}/externalIds`,
};

const CHILD_ID_RESPONSE = {
  externalId: 'tedge-gw-07:device:Pump01',
  managedObject: { id: CHILD_ID, self: `${BASE}/inventory/managedObjects/${CHILD_ID}` },
  self: `${BASE}/identity/externalIds/c8y_Serial/tedge-gw-07:device:Pump01`,
  type: 'c8y_Serial',
};

/** The child device as GET /inventory/managedObjects/<id>?withLatestValues=true gives it. */
const PUMP01: Config = {
  id: CHILD_ID,
  self: `${BASE}/inventory/managedObjects/${CHILD_ID}`,
  name: 'Pump01',
  type: 'pump-v2',
  owner: 'device_tedge-gw-07',
  creationTime: '2026-11-30T08:12:44.511Z',
  lastUpdated: '2026-12-14T10:41:13.020Z',
  c8y_IsDevice: {},
  c8y_SupportedOperations: ['c8y_CallMethod', 'c8y_ParameterUpdate'],
  c8y_RequiredAvailability: { responseInterval: 10 },
  c8y_Availability: { status: 'AVAILABLE', lastMessage: '2026-12-14T10:41:05.000Z' },
  c8y_LatestMeasurements: {
    opcua: {
      bearingTemperature: { value: 47.900000000000006, unit: '°C', time: '2026-12-14T10:41:12.000Z' },
      flow: { value: 6.6, unit: 'l/min', time: '2026-12-14T10:41:10.000Z' },
    },
    c8y_Pressure: { outlet: { value: 2.31, unit: 'bar', time: '2026-12-14T10:40:58.000Z' } },
  },
  c8y_PreviousMeasurements: {
    opcua: { bearingTemperature: { value: 47.6, unit: '°C', time: '2026-12-14T10:41:02.000Z' } },
  },
  pump_v2_control_parameters: { speedSetpoint: 1450, mode: 'auto' },
  pump_speed: 42,
  firmware: { version: '2.4.1' },
};

/** The same child on a tenant that doesn't store latest values. */
const { c8y_LatestMeasurements: _latest, c8y_PreviousMeasurements: _previous, ...PUMP01_PLAIN } = PUMP01;

/** A measurement as Cumulocity lists it and sends it in realtime. */
function measurement(id: string, time: string, type: string, fragments: Config): Config {
  return { id, self: `${BASE}/measurement/measurements/${id}`, time, type, source, ...fragments };
}

/** GET /measurement/measurements?source=<id>&dateFrom=...&revert=true&pageSize=100 */
const RECENT_MEASUREMENTS: Config[] = [
  measurement('6201', '2026-12-14T10:41:12.000Z', 'opcua', { opcua: { bearingTemperature: { value: 47.9, unit: '°C' } } }),
  measurement('6200', '2026-12-14T10:41:10.000Z', 'opcua', { opcua: { flow: { value: 6.6, unit: 'l/min' } } }),
  measurement('6198', '2026-12-14T10:41:02.000Z', 'opcua', { opcua: { bearingTemperature: { value: 47.6, unit: '°C' } } }),
  measurement('6190', '2026-12-14T10:40:58.000Z', 'c8y_Pressure', { c8y_Pressure: { outlet: { value: 2.31, unit: 'bar' } } }),
];

/** GET /alarm/alarms?source=<id>&status=ACTIVE,ACKNOWLEDGED */
const BEARING_HOT: Config = {
  id: '7301',
  self: `${BASE}/alarm/alarms/7301`,
  type: 'bearingHot',
  severity: 'MAJOR',
  status: 'ACTIVE',
  text: 'bearingTemperature is 92.4',
  count: 3,
  time: '2026-12-14T10:40:57.000Z',
  firstOccurrenceTime: '2026-12-14T10:38:02.000Z',
  creationTime: '2026-12-14T10:38:02.415Z',
  lastUpdated: '2026-12-14T10:40:57.311Z',
  source,
};
const SEAL_LEAK: Config = {
  id: '7295',
  self: `${BASE}/alarm/alarms/7295`,
  type: 'sealLeak',
  severity: 'MINOR',
  status: 'ACKNOWLEDGED',
  text: 'sealLeak is true',
  count: 1,
  time: '2026-12-14T09:12:30.000Z',
  creationTime: '2026-12-14T09:12:30.902Z',
  lastUpdated: '2026-12-14T09:20:11.140Z',
  source,
};

/** GET /event/events?source=<id>&pageSize=50 */
const EVENTS: Config[] = [
  {
    id: '8410',
    type: 'modeChanged',
    text: 'mode changed to auto',
    time: '2026-12-14T10:30:04.000Z',
    creationTime: '2026-12-14T10:30:04.377Z',
    lastUpdated: '2026-12-14T10:30:04.377Z',
    source,
  },
  {
    id: '8402',
    type: 'modeChanged',
    text: 'mode changed to manual',
    time: '2026-12-14T09:58:41.000Z',
    creationTime: '2026-12-14T09:58:41.608Z',
    lastUpdated: '2026-12-14T09:58:41.608Z',
    source,
  },
];

/** GET /devicecontrol/operations?deviceId=<id>&fragmentType=c8y_CallMethod&revert=true&pageSize=20 */
const OPERATIONS: Config[] = [
  {
    id: '9120',
    self: `${BASE}/devicecontrol/operations/9120`,
    creationTime: '2026-12-14T10:20:00.512Z',
    deviceId: CHILD_ID,
    deviceName: 'Pump01',
    status: 'SUCCESSFUL',
    description: 'Call startPump',
    c8y_CallMethod: { point: 'startPump', arguments: [] },
  },
  {
    id: '9101',
    self: `${BASE}/devicecontrol/operations/9101`,
    creationTime: '2026-12-14T09:05:12.044Z',
    deviceId: CHILD_ID,
    deviceName: 'Pump01',
    status: 'FAILED',
    failureReason: 'call rejected: BadUserAccessDenied',
    description: 'Call setOperatingLevel',
    c8y_CallMethod: { point: 'setOperatingLevel', arguments: [60] },
  },
];

/** What the editor knows of Pump01's points, with the names the flows use by default in single output. */
const BEARING: PointLookup = {
  id: 'bearingTemperature',
  kinds: ['measurement', 'alarm'],
  fragment: 'opcua',
  series: 'bearingTemperature',
  alarmTypes: ['bearingHot'],
  eventTypes: [],
};
const FLOW: PointLookup = { id: 'flow', kinds: ['measurement'], fragment: 'opcua', series: 'flow', alarmTypes: [], eventTypes: [] };
const MODE: PointLookup = {
  id: 'mode',
  kinds: ['event', 'parameter'],
  alarmTypes: [],
  eventTypes: ['modeChanged'],
  parameter: { sets: ['pump_v2_control_parameters'], key: 'mode' },
};
const START: PointLookup = { id: 'startPump', kinds: ['method'], alarmTypes: [], eventTypes: [] };

const shown = (mo: Config = PUMP01): DeviceData => ({
  mo,
  latest: hasLatestValues(mo) ? latestFromManagedObject(mo) : latestFromMeasurements(RECENT_MEASUREMENTS),
  alarms: [BEARING_HOT, SEAL_LEAK],
  events: EVENTS,
  operations: OPERATIONS,
});

describe('the child device', () => {
  it("is the gateway's c8y_Serial with the device name, as thin-edge.io registers it", () => {
    expect(childExternalId('tedge-gw-07', 'Pump01')).toBe('tedge-gw-07:device:Pump01');
  });

  it("reads the gateway's c8y_Serial among its external ids", () => {
    expect(gatewaySerialRequest(GATEWAY_ID)).toEqual({ path: '/identity/globalIds/58104721/externalIds', params: {} });
    expect(serialOf(GATEWAY_IDS)).toBe('tedge-gw-07');
    expect(serialOf({ externalIds: [GATEWAY_IDS.externalIds[0]] })).toBeUndefined();
    expect(serialOf(undefined)).toBeUndefined();
  });

  it('looks the child up by its external id, encoded as a path segment', () => {
    expect(childRequest('tedge-gw-07', 'Pump01')).toEqual({
      path: '/identity/externalIds/c8y_Serial/tedge-gw-07:device:Pump01',
      params: {},
    });
    expect(childRequest('tedge-gw-07', 'Pump 02').path).toBe('/identity/externalIds/c8y_Serial/tedge-gw-07:device:Pump%2002');
    expect(childIdOf(CHILD_ID_RESPONSE)).toBe(CHILD_ID);
    // The body of a 404: the gateway hasn't registered the device.
    const notFound = {
      error: 'identity/Not Found',
      message: 'External id not found; external id = ID [type=c8y_Serial, value=tedge-gw-07:device:Pump02]',
    };
    expect(childIdOf(notFound)).toBeUndefined();
  });
});

describe('the requests for a shown device', () => {
  it('reads the managed object with its latest values', () => {
    expect(managedObjectRequest(CHILD_ID)).toEqual({
      path: '/inventory/managedObjects/58104890',
      params: { withLatestValues: true, withChildren: false },
    });
  });

  it('reads the last 10 minutes of measurements, newest first', () => {
    expect(measurementsRequest(CHILD_ID, new Date('2026-12-14T10:45:00.000Z'))).toEqual({
      path: '/measurement/measurements',
      params: { source: CHILD_ID, dateFrom: '2026-12-14T10:35:00.000Z', revert: true, pageSize: 100 },
    });
  });

  it('reads the alarms that stand, the newest 50 events and the newest 20 method calls', () => {
    expect(alarmsRequest(CHILD_ID)).toEqual({
      path: '/alarm/alarms',
      params: { source: CHILD_ID, status: 'ACTIVE,ACKNOWLEDGED', pageSize: 100 },
    });
    expect(eventsRequest(CHILD_ID)).toEqual({ path: '/event/events', params: { source: CHILD_ID, pageSize: 50 } });
    expect(operationsRequest(CHILD_ID)).toEqual({
      path: '/devicecontrol/operations',
      params: { deviceId: CHILD_ID, fragmentType: 'c8y_CallMethod', dateFrom: '1970-01-01T00:00:00.000Z', revert: true, pageSize: 20 },
    });
  });
});

describe('latest measurements', () => {
  it('come from the managed object where the tenant stores them', () => {
    expect(hasLatestValues(PUMP01)).toBe(true);
    expect(latestFromManagedObject(PUMP01)).toEqual(
      new Map([
        ['opcua.bearingTemperature', { value: 47.900000000000006, unit: '°C', time: '2026-12-14T10:41:12.000Z' }],
        ['opcua.flow', { value: 6.6, unit: 'l/min', time: '2026-12-14T10:41:10.000Z' }],
        ['c8y_Pressure.outlet', { value: 2.31, unit: 'bar', time: '2026-12-14T10:40:58.000Z' }],
      ])
    );
  });

  it('come from the measurement query on a tenant without latest values, the newest of each series', () => {
    expect(hasLatestValues(PUMP01_PLAIN)).toBe(false);
    expect(hasLatestValues({ ...PUMP01_PLAIN, c8y_LatestMeasurements: {} })).toBe(false);
    expect(latestFromManagedObject(PUMP01_PLAIN).size).toBe(0);
    expect(latestFromMeasurements(RECENT_MEASUREMENTS)).toEqual(
      new Map([
        ['opcua.bearingTemperature', { value: 47.9, unit: '°C', time: '2026-12-14T10:41:12.000Z' }],
        ['opcua.flow', { value: 6.6, unit: 'l/min', time: '2026-12-14T10:41:10.000Z' }],
        ['c8y_Pressure.outlet', { value: 2.31, unit: 'bar', time: '2026-12-14T10:40:58.000Z' }],
      ])
    );
    // Whatever the order, a series keeps its newest reading.
    expect(latestFromMeasurements([...RECENT_MEASUREMENTS].reverse()).get('opcua.bearingTemperature')?.value).toBe(47.9);
  });

  it('give a series without a unit no unit', () => {
    const running = measurement('6202', '2026-12-14T10:41:12.000Z', 'opcua', { opcua: { running: { value: 1, unit: '' } } });
    const latest = latestFromMeasurements([running]);
    expect(latest.get('opcua.running')).toEqual({ value: 1, time: '2026-12-14T10:41:12.000Z' });
  });
});

describe('lastValuesOf', () => {
  it('shows the newest value of the measurement in force with its unit and time', () => {
    expect(lastValuesOf(FLOW, shown())).toEqual([{ kind: 'measurement', text: '6.6 l/min', time: '2026-12-14T10:41:10.000Z' }]);
    // 47.900000000000006 as a person reads it.
    expect(lastValuesOf(BEARING, shown())[0]).toEqual({ kind: 'measurement', text: '47.9 °C', time: '2026-12-14T10:41:12.000Z' });
  });

  it('rounds a value to two decimals, and a value below 1 to three significant digits', () => {
    const at = (value: number) => ({ ...emptyData(), latest: new Map([['opcua.bearingTemperature', { value, unit: '°C', time: '2026-12-14T10:41:12.000Z' }]]) });
    expect(lastValuesOf(BEARING, at(19.3205417764768))[0].text).toBe('19.32 °C');
    expect(lastValuesOf(BEARING, at(0.000123456))[0].text).toBe('0.000123 °C');
    expect(lastValuesOf(BEARING, at(824))[0].text).toBe('824 °C');
  });

  it('shows the same values on a tenant without latest values', () => {
    expect(lastValuesOf(FLOW, shown(PUMP01_PLAIN))).toEqual([{ kind: 'measurement', text: '6.6 l/min', time: '2026-12-14T10:41:10.000Z' }]);
  });

  it('falls back to a series named as the point id when the gateway renames the measurement', () => {
    // The gateway's ot-measurement has type = "c8y_PumpReading": the fragment the editor expects isn't there.
    const renamed = latestFromMeasurements([
      measurement('6200', '2026-12-14T10:41:10.000Z', 'c8y_PumpReading', { c8y_PumpReading: { flow: { value: 6.4, unit: 'l/min' } } }),
    ]);
    expect(lastValuesOf(FLOW, { ...emptyData(), latest: renamed })).toEqual([
      { kind: 'measurement', text: '6.4 l/min', time: '2026-12-14T10:41:10.000Z' },
    ]);
    // Renamed series as well: nothing to show.
    const flowRate = measurement('6200', '2026-12-14T10:41:10.000Z', 'opcua', { opcua: { flowRate: { value: 6.4 } } });
    const series = latestFromMeasurements([flowRate]);
    expect(lastValuesOf(FLOW, { ...emptyData(), latest: series })).toEqual([]);
  });

  it('shows the active alarm of a type the point declares, with its severity and since when it stands', () => {
    expect(lastValuesOf(BEARING, shown())[1]).toEqual({
      kind: 'alarm',
      text: 'bearingTemperature is 92.4',
      time: '2026-12-14T10:38:02.000Z',
      severity: 'MAJOR',
      status: 'ACTIVE',
    });
    const leak: PointLookup = { id: 'sealLeak', kinds: ['alarm'], alarmTypes: ['sealLeak'], eventTypes: [] };
    expect(lastValuesOf(leak, shown())).toEqual([
      { kind: 'alarm', text: 'sealLeak is true', time: '2026-12-14T09:12:30.000Z', severity: 'MINOR', status: 'ACKNOWLEDGED' },
    ]);
  });

  it('shows the most severe of the alarms a point declares', () => {
    // Raised once: no firstOccurrenceTime, so it stands since its time.
    const { firstOccurrenceTime: _first, ...once } = BEARING_HOT;
    const critical = {
      ...once,
      id: '7302',
      type: 'bearingOverheat',
      severity: 'CRITICAL',
      text: 'bearingTemperature is 104.0',
      count: 1,
      time: '2026-12-14T10:39:30.000Z',
    };
    const both: PointLookup = { ...BEARING, kinds: ['alarm'], alarmTypes: ['bearingHot', 'bearingOverheat'] };
    expect(lastValuesOf(both, { ...shown(), alarms: [BEARING_HOT, critical] })).toEqual([
      { kind: 'alarm', text: 'bearingTemperature is 104.0', time: '2026-12-14T10:39:30.000Z', severity: 'CRITICAL', status: 'ACTIVE' },
    ]);
  });

  it("shows a point's newest event and its parameter value from the managed object", () => {
    expect(lastValuesOf(MODE, shown())).toEqual([
      { kind: 'event', text: 'mode changed to auto', time: '2026-12-14T10:30:04.000Z' },
      { kind: 'parameter', text: 'auto' },
    ]);
  });

  it('finds a parameter in each set it may be in, by a key that names its set, and as a literal fragment', () => {
    const speed: PointLookup = {
      id: 'speedSetpoint',
      kinds: ['parameter'],
      alarmTypes: [],
      eventTypes: [],
      parameter: { sets: ['pump_v2_commissioning_parameters', 'pump_v2_control_parameters'], key: 'speedSetpoint' },
    };
    expect(lastValuesOf(speed, shown())).toEqual([{ kind: 'parameter', text: '1450' }]);
    const firmware: PointLookup = {
      ...speed,
      id: 'firmwareVersion',
      parameter: { sets: ['pump_v2_control_parameters'], key: 'firmware.version' },
    };
    expect(lastValuesOf(firmware, shown())).toEqual([{ kind: 'parameter', text: '2.4.1' }]);
    const literal: PointLookup = { ...speed, id: 'pumpSpeed', parameter: { fragment: 'pump_speed' } };
    expect(lastValuesOf(literal, shown())).toEqual([{ kind: 'parameter', text: '42' }]);
    const missing: PointLookup = { ...speed, parameter: { fragment: 'pump_mode' } };
    expect(lastValuesOf(missing, shown())).toEqual([]);
  });

  it("shows a method's last call with its status, and a failed call's reason", () => {
    expect(lastValuesOf(START, shown())).toEqual([{ kind: 'method', text: '', time: '2026-12-14T10:20:00.512Z', status: 'SUCCESSFUL' }]);
    const level: PointLookup = { ...START, id: 'setOperatingLevel' };
    expect(lastValuesOf(level, shown())).toEqual([
      { kind: 'method', text: 'call rejected: BadUserAccessDenied', time: '2026-12-14T09:05:12.044Z', status: 'FAILED' },
    ]);
    const { failureReason: _reason, ...failed } = OPERATIONS[1];
    const retried = { ...failed, id: '9130', creationTime: '2026-12-14T10:42:00.100Z', status: 'EXECUTING' };
    expect(lastValuesOf(level, { ...shown(), operations: [retried, ...OPERATIONS] })).toEqual([
      { kind: 'method', text: '60', time: '2026-12-14T10:42:00.100Z', status: 'EXECUTING' },
    ]);
  });

  it('shows nothing for a kind without data, and nothing at all without data', () => {
    const quiet: PointLookup = { ...BEARING, alarmTypes: ['bearingVibration'] };
    expect(lastValuesOf(quiet, shown()).map(v => v.kind)).toEqual(['measurement']);
    expect(lastValuesOf(BEARING, emptyData())).toEqual([]);
    expect(lastValuesOf(MODE, emptyData())).toEqual([]);
  });
});

describe('realtime updates', () => {
  it('show a new measurement without another request; an older one changes nothing', () => {
    const data = shown();
    const arrived = measurement('6205', '2026-12-14T10:41:14.000Z', 'opcua', { opcua: { bearingTemperature: { value: 48.1, unit: '°C' } } });
    const next = withMeasurement(data, arrived);
    expect(lastValuesOf(BEARING, next)[0]).toEqual({ kind: 'measurement', text: '48.1 °C', time: '2026-12-14T10:41:14.000Z' });
    // The data it was given stays as it was.
    expect(lastValuesOf(BEARING, data)[0].text).toBe('47.9 °C');
    const late = measurement('6199', '2026-12-14T10:41:03.000Z', 'opcua', { opcua: { bearingTemperature: { value: 47.7, unit: '°C' } } });
    expect(withMeasurement(next, late)).toBe(next);
  });

  it('drop a cleared alarm and keep an acknowledged one', () => {
    const cleared = withAlarm(shown(), { ...BEARING_HOT, status: 'CLEARED', lastUpdated: '2026-12-14T10:43:20.106Z' });
    expect(cleared.alarms.map(a => a['id'])).toEqual(['7295']);
    expect(lastValuesOf(BEARING, cleared).map(v => v.kind)).toEqual(['measurement']);
    const acknowledged = withAlarm(shown(), { ...BEARING_HOT, status: 'ACKNOWLEDGED', lastUpdated: '2026-12-14T10:42:00.000Z' });
    expect(lastValuesOf(BEARING, acknowledged)[1]).toMatchObject({ kind: 'alarm', severity: 'MAJOR', status: 'ACKNOWLEDGED' });
  });

  it('add a new alarm, and keep the newer state of one they already have', () => {
    const raised = withAlarm(emptyData(), BEARING_HOT);
    expect(lastValuesOf(BEARING, raised)).toEqual([
      { kind: 'alarm', text: 'bearingTemperature is 92.4', time: '2026-12-14T10:38:02.000Z', severity: 'MAJOR', status: 'ACTIVE' },
    ]);
    const stale = { ...BEARING_HOT, count: 2, text: 'bearingTemperature is 91.8', lastUpdated: '2026-12-14T10:39:40.000Z' };
    expect(withAlarm(raised, stale)).toBe(raised);
    // A clear for an alarm the data doesn't hold changes nothing.
    expect(withAlarm(raised, { ...SEAL_LEAK, status: 'CLEARED' })).toBe(raised);
    // Nor does a clear older than the state the data holds (the alarm was set active again).
    expect(withAlarm(raised, { ...BEARING_HOT, status: 'CLEARED', lastUpdated: '2026-12-14T10:39:00.000Z' })).toBe(raised);
  });

  it('put a new event first', () => {
    const next = withEvent(shown(), {
      id: '8415',
      type: 'modeChanged',
      text: 'mode changed to manual',
      time: '2026-12-14T10:44:19.000Z',
      creationTime: '2026-12-14T10:44:19.250Z',
      lastUpdated: '2026-12-14T10:44:19.250Z',
      source,
    });
    expect(next.events.map(e => e['id'])).toEqual(['8415', '8410', '8402']);
    expect(lastValuesOf(MODE, next)[0]).toEqual({ kind: 'event', text: 'mode changed to manual', time: '2026-12-14T10:44:19.000Z' });
  });

  it('keep the newest 50 events, and the newest of each type beyond them', () => {
    const tick = (n: number): Config => ({
      id: `t${n}`,
      type: 'trapReceived',
      text: 'linkDown',
      time: new Date(Date.UTC(2026, 11, 14, 11, 0, n)).toISOString(),
    });
    let data: DeviceData = { ...emptyData(), events: EVENTS };
    for (let n = 0; n < 60; n++) {
      data = withEvent(data, tick(n));
    }
    expect(data.events).toHaveLength(51);
    expect(data.events[0]['id']).toBe('t59');
    expect(data.events[50]['id']).toBe('8410');
  });

  it('follow a method call to its final status and never back', () => {
    const call = {
      id: '9140',
      creationTime: '2026-12-14T10:45:00.020Z',
      deviceId: CHILD_ID,
      status: 'PENDING',
      c8y_CallMethod: { point: 'startPump', arguments: [] },
    };
    const pending = withOperation(shown(), call);
    expect(lastValuesOf(START, pending)[0]).toMatchObject({ status: 'PENDING', time: '2026-12-14T10:45:00.020Z' });
    const done = withOperation(withOperation(pending, { ...call, status: 'EXECUTING' }), { ...call, status: 'SUCCESSFUL' });
    expect(lastValuesOf(START, done)[0]).toMatchObject({ status: 'SUCCESSFUL' });
    // A notification that arrives late doesn't take the call back to EXECUTING.
    expect(withOperation(done, { ...call, status: 'EXECUTING' })).toBe(done);
    // Other operations of the child aren't method calls.
    expect(withOperation(done, { id: '9141', creationTime: '2026-12-14T10:46:00.000Z', status: 'PENDING', c8y_Restart: {} })).toBe(done);
  });

  it("take a newer managed object's parameters and keep the readings it doesn't carry", () => {
    const data = shown();
    const update = {
      ...PUMP01_PLAIN,
      lastUpdated: '2026-12-14T10:44:02.881Z',
      pump_v2_control_parameters: { speedSetpoint: 1500, mode: 'manual' },
    };
    const next = withManagedObject(data, update);
    expect(lastValuesOf(MODE, next)[1]).toEqual({ kind: 'parameter', text: 'manual' });
    expect(next.latest).toBe(data.latest);
    expect(withManagedObject(next, { ...PUMP01_PLAIN, lastUpdated: '2026-12-14T10:43:00.000Z' })).toBe(next);
    // The first managed object fills the latest values it carries.
    expect(withManagedObject(emptyData(), PUMP01).latest).toEqual(latestFromManagedObject(PUMP01));
  });
});

describe('deviceState', () => {
  it('is No device yet before the gateway registers the device', () => {
    // Pump02 was added but not installed: its external id gives a 404.
    expect(deviceState(false, emptyData())).toEqual({ kind: 'no-device' });
  });

  it('warns with the time of the last data when Cumulocity reports the child unavailable', () => {
    const meter05 = {
      ...PUMP01_PLAIN,
      name: 'meter05',
      c8y_Availability: { status: 'UNAVAILABLE', lastMessage: '2026-12-14T09:02:00.000Z' },
    };
    expect(deviceState(true, { ...emptyData(), mo: meter05 })).toEqual({ kind: 'unavailable', since: '2026-12-14T09:02:00.000Z' });
    const silent = { ...meter05, c8y_Availability: { status: 'UNAVAILABLE' } };
    expect(deviceState(true, { ...emptyData(), mo: silent })).toEqual({ kind: 'unavailable' });
  });

  it('is the newest of the last message and the latest readings', () => {
    expect(deviceState(true, shown())).toEqual({ kind: 'data', time: '2026-12-14T10:41:12.000Z' });
    const quiet = { ...PUMP01_PLAIN, c8y_Availability: { status: 'AVAILABLE', lastMessage: '2026-12-14T10:44:30.000Z' } };
    expect(deviceState(true, shown(quiet))).toEqual({ kind: 'data', time: '2026-12-14T10:44:30.000Z' });
    expect(newestTime(shown())).toBe('2026-12-14T10:41:12.000Z');
  });

  it('goes by the readings for a child without c8y_Availability, and is none without data', () => {
    const { c8y_Availability: _availability, c8y_RequiredAvailability: _required, ...unmonitored } = PUMP01;
    expect(deviceState(true, shown(unmonitored))).toEqual({ kind: 'data', time: '2026-12-14T10:41:12.000Z' });
    expect(deviceState(true, { ...emptyData(), mo: { id: CHILD_ID, name: 'Pump01' } })).toEqual({ kind: 'none' });
  });
});
