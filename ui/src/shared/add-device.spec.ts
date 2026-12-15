import { emitToml, newConfig, parseToml, type Config } from '../generated/config-builder';
import {
  type NewDeviceDraft,
  deviceNameProblem,
  deviceTable,
  libraryFromPoints,
  libraryNameProblem,
  newFileWith,
  pointSources,
  savedLibrary,
  targetsFor,
  withNewDevice,
} from './add-device';
import { fileChanges } from './file-changes';
import { emitLibraryToml, writeKeepingLayout } from './toml-write';
import { validateConnectorFile, validateLibraryFile } from './validation';

const PUMP_FILE = `# Pumps of line 2
[connector]
protocol      = "opcua"
service_name  = "tedge-dot-opcua-pump"
poll_interval = "2s"

[mqtt]
host = "127.0.0.1"
port = 1883

[[device]]
name             = "Pump01"
protocol_address = { endpoint = "opc.tcp://192.168.0.20:4840/" }
points_from      = ["pump-v2"]

  # Mounted after the pump came
  [[device.point]]
  id       = "bearingTemperature"
  datatype = "float64"
  unit     = "°C"
  address  = { node_id = "ns=2;s=Pump01.BearingTemperature" }

# The spare pump, set up but switched off
[[device]]
name             = "PumpSpare"
enabled          = false
protocol_address = { endpoint = "opc.tcp://192.168.0.29:4840/" }
`;

const ENDPOINT = { endpoint: 'opc.tcp://192.168.0.21:4840/' };
const METER_ADDRESS = { transport: 'tcp', host: '10.0.0.17', port: 502, unit_id: 1 };

const NAMESPACES = ['http://opcfoundation.org/UA/', 'urn:line2:pump-server', 'http://acme.example/pumps/'];

/** Points from Browse server with what each became in Cumulocity (suggest.ts). */
const BROWSED: Config[] = [
  { id: 'flow', datatype: 'float64', unit: 'l/min', address: { node_id: 'ns=2;s=Pump02.Flow' } },
  { id: 'running', datatype: 'bool', address: { node_id: 'ns=2;s=Pump02.Running' } },
  {
    id: 'pumpFault',
    datatype: 'bool',
    address: { node_id: 'ns=2;s=Pump02.PumpFault' },
    meta: { measurement: false, alarm: { severity: 'major' } },
  },
  { id: 'mode', datatype: 'string', address: { node_id: 'ns=2;s=Pump02.Mode' }, meta: { event: { type: 'mode_event' } } },
  {
    id: 'speedSetpoint',
    datatype: 'float64',
    access: 'read_write',
    address: { node_id: 'ns=2;s=Pump02.SpeedSetpoint' },
    meta: { measurement: false },
  },
];

const draft = (over: Partial<NewDeviceDraft> = {}): NewDeviceDraft => ({
  protocol: 'opcua',
  name: 'Pump02',
  protocolAddress: ENDPOINT,
  source: 'library',
  library: 'pump-v2',
  points: [],
  ...over,
});

describe('deviceNameProblem', () => {
  const pumps = parseToml(PUMP_FILE);

  it('needs a name', () => {
    expect(deviceNameProblem(pumps, '')).toBe('Name needed');
    expect(deviceNameProblem(pumps, '   ')).toBe('Name needed');
  });

  it('says that the file has a device of that name, a disabled one too', () => {
    expect(deviceNameProblem(pumps, 'Pump01')).toBe('The file has a device of that name');
    expect(deviceNameProblem(pumps, ' Pump01 ')).toBe('The file has a device of that name');
    expect(deviceNameProblem(pumps, 'PumpSpare')).toBe('The file has a device of that name');
    // Names compare as the connector compares them.
    expect(deviceNameProblem(pumps, 'pump01')).toBeUndefined();
    expect(deviceNameProblem(pumps, 'Pump02')).toBeUndefined();
  });

  it("names a character a topic level can't hold", () => {
    expect(deviceNameProblem(pumps, 'line2/Pump02')).toBe('A name can\'t have "/"');
    expect(deviceNameProblem(pumps, 'Pump+')).toBe('A name can\'t have "+"');
    expect(deviceNameProblem(pumps, '#2')).toBe('A name can\'t have "#"');
    expect(deviceNameProblem(pumps, 'Pump 02')).toBeUndefined();
  });

  it('checks only the name for a new file', () => {
    expect(deviceNameProblem(undefined, 'Pump01')).toBeUndefined();
    expect(deviceNameProblem(undefined, '')).toBe('Name needed');
  });
});

describe('deviceTable and withNewDevice', () => {
  it('adds Pump02 with the library pump-v2 as one change at the end of the file', () => {
    const device = deviceTable(draft());
    expect(device).toEqual({ name: 'Pump02', protocol_address: ENDPOINT, points_from: ['pump-v2'] });

    const next = withNewDevice(parseToml(PUMP_FILE), device);
    expect(next['device'].map((d: Config) => d['name'])).toEqual(['Pump01', 'PumpSpare', 'Pump02']);
    const text = writeKeepingLayout(PUMP_FILE, next);
    expect(text?.startsWith(PUMP_FILE)).toBe(true);
    expect(fileChanges(PUMP_FILE, text!)).toHaveLength(1);
    expect(parseToml(text!)['device'][2]).toEqual(device);
    expect(validateConnectorFile(text!).fields).toEqual([]);
  });

  it('holds the points from a list or the server when no library takes them', () => {
    const device = deviceTable(draft({ source: 'server', library: undefined, points: BROWSED }));
    expect(Object.keys(device)).toEqual(['name', 'protocol_address', 'point']);
    expect(device['point']).toEqual(BROWSED);
    expect(device['point'][0]).not.toBe(BROWSED[0]);
  });

  it('references the library, not its points, for the source Library', () => {
    // Points the step showed from the library stay out of the device.
    expect(deviceTable(draft({ points: BROWSED }))).not.toHaveProperty('point');
    // Without a library chosen, the device has no points yet.
    expect(deviceTable(draft({ library: undefined }))).toEqual({ name: 'Pump02', protocol_address: ENDPOINT });
  });

  it('drops empty connection fields and surrounding spaces of the name', () => {
    const device = deviceTable(draft({ name: ' Pump02 ', protocolAddress: { ...ENDPOINT, user: '', password: undefined } }));
    expect(device).toEqual({ name: 'Pump02', protocol_address: ENDPOINT, points_from: ['pump-v2'] });
  });

  it('changes neither the draft nor the config', () => {
    const given = draft({ source: 'list', library: undefined, points: BROWSED });
    const before = structuredClone(given);
    const config = parseToml(PUMP_FILE);
    const copy = structuredClone(config);
    withNewDevice(config, deviceTable(given));
    expect(given).toEqual(before);
    expect(config).toEqual(copy);
  });

  it('starts the device list of a file without devices', () => {
    const { device: _template, ...noDevices } = newConfig('modbus');
    const next = withNewDevice(noDevices, { name: 'meter01', protocol_address: METER_ADDRESS });
    expect(next['device']).toHaveLength(1);
  });
});

describe('pointSources', () => {
  it('are Browse server for OPC UA, Library for all, and a list where an address fits in a cell', () => {
    expect(pointSources('opcua')).toEqual(['server', 'library', 'list']);
    expect(pointSources('modbus')).toEqual(['library', 'list']);
    expect(pointSources('canbus')).toEqual(['library']);
  });
});

describe('targetsFor', () => {
  const files = [
    { name: 'opcua-pump', protocol: 'opcua' },
    { name: 'modbus-press', protocol: 'modbus' },
    { name: 'opcua-line3', protocol: 'opcua' },
    { name: 'modbus-meters', protocol: 'modbus' },
    { name: 'broken', protocol: undefined },
    { name: 'modbus-press', protocol: 'modbus' },
  ];
  const open = { name: 'opcua-pump', protocol: 'opcua' };

  it("offers the open file, the gateway's other files of the protocol and a new file on the tab", () => {
    expect(targetsFor('tab', 'opcua', open, files)).toEqual([
      { kind: 'open', name: 'opcua-pump' },
      { kind: 'file', name: 'opcua-line3' },
      { kind: 'new' },
    ]);
  });

  it("offers the gateway's Modbus files and a new file for Modbus from an OPC UA file, not the open file", () => {
    expect(targetsFor('tab', 'modbus', open, files)).toEqual([
      { kind: 'file', name: 'modbus-press' },
      { kind: 'file', name: 'modbus-meters' },
      { kind: 'new' },
    ]);
    expect(targetsFor('tab', 'snmp', open, files)).toEqual([{ kind: 'new' }]);
  });

  it('offers only the open file under Management', () => {
    expect(targetsFor('management', 'opcua', open, [])).toEqual([{ kind: 'open', name: 'opcua-pump' }]);
    expect(targetsFor('management', 'opcua', open, files)).toEqual([{ kind: 'open', name: 'opcua-pump' }]);
  });
});

describe('Save as library', () => {
  const saving = draft({
    source: 'server',
    library: undefined,
    protocolAddress: { endpoint: 'opc.tcp://192.168.0.21:4840/', namespaces: NAMESPACES },
    points: BROWSED,
    saveAsLibrary: { name: 'pump-v2', type: 'pump-v2' },
  });

  it('gives the device points_from = ["pump-v2"] and no points of its own', () => {
    const device = deviceTable(saving);
    expect(device['points_from']).toEqual(['pump-v2']);
    expect(device).not.toHaveProperty('point');
  });

  it('creates the entry tedge-dot-points.opcua.pump-v2 with the points', () => {
    const saved = savedLibrary(saving)!;
    expect(saved.file).toMatchObject({ kind: 'library', name: 'pump-v2', protocol: 'opcua', type: 'tedge-dot-points.opcua.pump-v2' });
    expect(saved.file.path).toBe('/etc/tedge/plugins/ot/points.d/opcua/pump-v2.toml');
    expect(saved.library).toEqual({ library: { protocol: 'opcua', type: 'pump-v2', namespaces: NAMESPACES }, point: BROWSED });
    expect(validateLibraryFile(emitLibraryToml(saved.library)).fields).toEqual([]);
  });

  it('references the name the entry gets, without a typed .toml', () => {
    const typed = { ...saving, saveAsLibrary: { name: ' pump-v2.toml ' } };
    expect(deviceTable(typed)['points_from']).toEqual(['pump-v2']);
    expect(savedLibrary(typed)?.file.type).toBe('tedge-dot-points.opcua.pump-v2');
  });

  it('creates nothing without Save as library or for the source Library', () => {
    expect(savedLibrary({ ...saving, saveAsLibrary: undefined })).toBeUndefined();
    expect(savedLibrary(draft({ saveAsLibrary: { name: 'pump-v3' } }))).toBeUndefined();
    expect(deviceTable(draft({ saveAsLibrary: { name: 'pump-v3' } }))['points_from']).toEqual(['pump-v2']);
  });
});

describe('libraryFromPoints', () => {
  const listed: Config[] = [
    { id: 'voltage_l1', datatype: 'float32', unit: 'V', address: { table: 'input', address: 0, count: 2 } },
    {
      id: 'energy_total',
      datatype: 'uint32',
      unit: 'kWh',
      address: { table: 'holding', address: 8, count: 2 },
      transform: { multiplier: 0.1 },
    },
    { id: 'relay', datatype: 'bool', access: 'read_write', address: { table: 'coil', address: 12 }, meta: { measurement: false } },
  ];

  it('holds [library] with the protocol and type, then the points', () => {
    const library = libraryFromPoints('modbus', listed, 'em-3p-meter');
    expect(library).toEqual({ library: { protocol: 'modbus', type: 'em-3p-meter' }, point: listed });
    expect(library['point'][0]).not.toBe(listed[0]);
    expect(validateLibraryFile(emitLibraryToml(library)).fields).toEqual([]);
  });

  it('declares no blank type, and a namespace table only for OPC UA', () => {
    expect(libraryFromPoints('modbus', listed, '  ')['library']).toEqual({ protocol: 'modbus' });
    expect(libraryFromPoints('modbus', listed, undefined, NAMESPACES)['library']).toEqual({ protocol: 'modbus' });
    expect(libraryFromPoints('opcua', BROWSED, ' pump-v2 ', NAMESPACES)['library']).toEqual({
      protocol: 'opcua',
      type: 'pump-v2',
      namespaces: NAMESPACES,
    });
    expect(libraryFromPoints('opcua', BROWSED, undefined, [])['library']).toEqual({ protocol: 'opcua' });
  });
});

describe('libraryNameProblem', () => {
  const taken = ['pump-v1', 'em-3p-meter'];

  it('takes a name as Add file takes a library name', () => {
    expect(libraryNameProblem('pump-v2', taken)).toBeUndefined();
    expect(libraryNameProblem(' pump-v2.toml ', taken)).toBeUndefined();
    expect(libraryNameProblem('Pump_V2.1', taken)).toBeUndefined();
  });

  it('needs a name the repository allows', () => {
    expect(libraryNameProblem('', taken)).toBe('Name needed');
    expect(libraryNameProblem('.toml', taken)).toBe('Name needed');
    for (const name of ['pump v2', '-pump', 'line2/pump', 'pump#2']) {
      expect(libraryNameProblem(name, taken)).toBe('Letters, digits, ".", "_" and "-", starting with a letter or digit');
    }
    expect(libraryNameProblem('p'.repeat(101), taken)).toBe('Up to 100 characters');
    expect(libraryNameProblem('p'.repeat(100), taken)).toBeUndefined();
  });

  it('says when a library of the protocol has the name', () => {
    expect(libraryNameProblem('pump-v1', taken)).toBe('A point library has that name');
    expect(libraryNameProblem('pump-v1.toml', taken)).toBe('A point library has that name');
  });
});

describe('newFileWith', () => {
  const meter = { name: 'meter01', protocol_address: METER_ADDRESS, points_from: ['em-3p-meter'] };

  it("is the protocol's new file with the device in place of the template's", () => {
    const file = newFileWith('modbus', meter);
    const template = newConfig('modbus');
    expect(file).toEqual({ ...template, device: [meter] });
    expect(validateConnectorFile(emitToml(file)).fields).toEqual([]);
  });

  it("names the service after the new file's name", () => {
    expect(newFileWith('modbus', meter, 'modbus-meters')['connector']['service_name']).toBe('tedge-dot-modbus-meters');
    expect(newFileWith('modbus', meter, 'modbus-meters.toml')['connector']['service_name']).toBe('tedge-dot-modbus-meters');
    // A name Add file refuses leaves the template's service name for its own check.
    expect(newFileWith('modbus', meter, 'points.meters')['connector']['service_name']).toBe('tedge-dot-modbus');
  });
});
