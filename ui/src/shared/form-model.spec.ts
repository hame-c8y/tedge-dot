import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PROTOCOL_IDS, emitToml, getAt, newConfig, parseToml, protocolInfo, setAt, type Config } from '../generated/config-builder';
import { emitLibraryToml } from './toml-write';
import {
  ADDRESS_OPTIONS,
  addDevice,
  addLibraryPoint,
  addressSummary,
  addPoint,
  connectionKey,
  newLibrary,
  removeLibraryPoint,
  switchLibraryProtocol,
  commentLines,
  displayValue,
  extraKeys,
  keysWithoutField,
  listText,
  listValue,
  tableKeys,
  isPushed,
  labelOf,
  pointSummary,
  removeDevice,
  removePoint,
  rewriteChanges,
  exampleIn,
  shapeFields,
  splitList,
  switchProtocol,
  withProtocol,
  uniqueId,
} from './form-model';
import { validateConnectorFile, validateLibraryFile } from './validation';

const repo = join(__dirname, '..', '..', '..');
const packaged = (name: string) => readFileSync(join(repo, 'packaging', 'config', name), 'utf8');

describe('rewriteChanges and commentLines', () => {
  it('a file in the builder layout is written back unchanged', () => {
    const text = emitToml(newConfig('modbus'));
    expect(rewriteChanges(text)).toBe(false);
    expect(commentLines(text)).toBe(0);
  });

  it('a packaged file with comments would be rewritten', () => {
    const text = packaged('opcua.toml');
    expect(rewriteChanges(text)).toBe(true);
    expect(commentLines(text)).toBeGreaterThan(5);
  });

  it('a file in its own layout would be rewritten, though it has no comments', () => {
    const text = '[connector]\nprotocol      = "modbus"\n\n[mqtt]\nhost = "127.0.0.1"\nport = 1883\n';
    expect(rewriteChanges(text)).toBe(true);
    expect(commentLines(text)).toBe(0);
  });

  it('counts whole-line and trailing comments, not # inside strings', () => {
    const text = [
      '# a comment',
      'id = "temp#1"          # trailing',
      "node = 'ns=2;s=#x'",
      'path = "a\\"#b"',
      'doc = """',
      '# inside a multi-line string',
      '"""',
      '  # indented',
    ].join('\n');
    expect(commentLines(text)).toBe(3);
  });
});

describe('shapeFields and extraKeys', () => {
  it('turns a protocol shape into fields', () => {
    const fields = shapeFields(protocolInfo('modbus').protocol_address);
    const byKey = Object.fromEntries(fields.map(f => [f.key, f]));
    expect(byKey['transport'].kind).toBe('choice');
    expect(byKey['transport'].options).toContain('tcp');
    expect(byKey['port'].kind).toBe('integer');
    expect(byKey['host'].kind).toBe('text');
  });

  it('offers the example a description gives as the placeholder, without its own "e.g."', () => {
    const placeholder = (protocol: string, table: 'protocol_address' | 'address', key: string) =>
      shapeFields(protocolInfo(protocol)[table]).find(f => f.key === key)?.placeholder;
    expect(placeholder('opcua', 'address', 'node_id')).toBe('ns=2;s=Temperature');
    expect(placeholder('opcua', 'protocol_address', 'endpoint')).toBe('opc.tcp://192.168.0.20:4840/');
    expect(placeholder('modbus', 'protocol_address', 'serial_port')).toBe('/dev/ttyRS485');
    expect(placeholder('modbus', 'protocol_address', 'port')).toBeUndefined();
    expect(exampleIn('SocketCAN interface, e.g. can0.')).toBe('can0');
    expect(exampleIn('The PI Web API root, e.g. https://pi.example.com/piwebapi (http:// only)')).toBe('https://pi.example.com/piwebapi');
    expect(exampleIn('TCP: usually 502.')).toBeUndefined();
    expect(exampleIn(undefined)).toBeUndefined();
  });

  it('a shape without properties has no fields', () => {
    expect(shapeFields({ type: 'object' })).toEqual([]);
    // A table the shape doesn't describe has no field: a text in its place would break the file.
    expect(shapeFields(protocolInfo('modbus').connection)).toEqual([]);
    expect(tableKeys(protocolInfo('modbus').connection)).toEqual(['serial']);
    expect(shapeFields(undefined)).toEqual([]);
  });

  it('lists the keys the form has no field for', () => {
    expect(extraKeys({ host: 'a', vendor_flag: true }, ['host', 'port'])).toEqual(['vendor_flag']);
    expect(extraKeys(undefined, ['host'])).toEqual([]);
  });

  it('give a table in the table its own fields, with its name', () => {
    const fields = shapeFields(protocolInfo('aveva-pi').connection);
    expect(fields.map(f => [f.key, f.label, f.kind])).toEqual([
      ['auth/method', 'Auth method', 'choice'],
      ['auth/username', 'Auth username', 'text'],
      ['auth/password_file', 'Auth password file', 'text'],
      ['auth/token_file', 'Auth token file', 'text'],
      ['auth/cert_file', 'Auth cert file', 'text'],
      ['auth/key_file', 'Auth key file', 'text'],
      ['tls/ca_file', 'TLS CA file', 'text'],
      ['tls/insecure_skip_verify', 'Skip TLS certificate check', 'check'],
    ]);
    const keys = fields.map(f => f.key);
    expect(keysWithoutField({ auth: { method: 'basic', realm: 'x' }, tls: {}, retries: 3 }, keys)).toEqual(['retries', 'auth.realm']);
    expect(keysWithoutField(undefined, keys)).toEqual([]);
  });

  it('write a list as an array, and a single entry as text where the protocol takes that', () => {
    const trap = shapeFields(protocolInfo('snmp').address).find(f => f.key === 'trap')!;
    expect([trap.kind, trap.single]).toEqual(['list', true]);
    expect(listText(['1.3.6.1', '1.3.6.2'])).toBe('1.3.6.1, 1.3.6.2');
    expect(listText('1.3.6.1')).toBe('1.3.6.1');
    expect(listValue('1.3.6.1', true)).toBe('1.3.6.1');
    expect(listValue('1.3.6.1, 1.3.6.2', true)).toEqual(['1.3.6.1', '1.3.6.2']);
    expect(listValue('/etc/tedge/points')).toEqual(['/etc/tedge/points']);
    expect(listValue(' , ')).toBeUndefined();
  });
});

describe('devices and points', () => {
  it('adds a device from the template with the next free name', () => {
    const config = addDevice(newConfig('modbus'));
    expect(config.device.map((d: any) => d.name)).toEqual(['plc1', 'plc2']);
    expect(config.device[1].protocol_address).toEqual(protocolInfo('modbus').newDevice.protocol_address);
  });

  it('adds a point with an id no other point on the device has', () => {
    let config = newConfig('opcua');
    config = addPoint(config, 0);
    config = addPoint(config, 0);
    expect(config.device[0].point.map((p: any) => p.id)).toEqual(['temperature', 'temperature_2', 'temperature_3']);
  });

  it('removes a device and a point', () => {
    let config = addPoint(addDevice(newConfig('modbus')), 0);
    config = removePoint(config, 0, 0);
    expect(config.device[0].point.map((p: any) => p.id)).toEqual(['temperature_2']);
    config = removeDevice(config, 0);
    expect(config.device.map((d: any) => d.name)).toEqual(['plc2']);
  });

  it('drops the list with its last item, so no empty list is written', () => {
    let config = addDevice(newConfig('modbus'));
    const points = config.device[0].point.length;
    for (let i = 0; i < points; i++) {
      config = removePoint(config, 0, 0);
    }
    expect('point' in config.device[0]).toBe(false);
    expect(config.device[0].name).toBeDefined();
    while (config.device?.length) {
      config = removeDevice(config, 0);
    }
    expect('device' in config).toBe(false);
    expect('point' in removeLibraryPoint(newLibrary('modbus'), 0)).toBe(false);
  });
});

describe('switchProtocol', () => {
  it('gives devices and points the new protocol addresses and keeps ids and policies', () => {
    const modbus = setAt(newConfig('modbus'), '/device/0/point/0/report', { on_change: true });
    const opcua = switchProtocol(modbus, 'opcua');
    expect(opcua.connector.protocol).toBe('opcua');
    expect(opcua.connector.service_name).toBe('tedge-dot-opcua');
    expect(opcua.device[0].name).toBe('opc1');
    expect(opcua.device[0].protocol_address).toEqual(protocolInfo('opcua').newDevice.protocol_address);
    expect(opcua.device[0].point[0].id).toBe('temperature');
    expect(opcua.device[0].point[0].report).toEqual({ on_change: true });
    expect(opcua.device[0].point[0].address).toEqual(protocolInfo('opcua').newPoint.address);
    expect(opcua.device[0].point[0].datatype).toBe(protocolInfo('opcua').newPoint.datatype);
    expect(validateConnectorFile(emitToml(opcua)).fields).toEqual([]);
  });

  it('gives default device names and point ids the new protocol defaults, keeping the number', () => {
    let config = addPoint(addDevice(newConfig('opcua')), 0);
    config = setAt(config, '/device/0/point/2', { ...config.device[0].point[0], id: 'flow' });
    config = setAt(config, '/device/2', { ...config.device[0], name: 'Pump01' });
    const snmp = switchProtocol(config, 'snmp');
    expect(snmp.device.map((d: any) => d.name)).toEqual(['switch1', 'switch2', 'Pump01']);
    expect(snmp.device[0].point.map((p: any) => p.id)).toEqual(['uptime', 'uptime_2', 'flow']);
    expect(validateConnectorFile(emitToml(snmp)).fields).toEqual([]);
  });

  it('does not rename a device or point onto a name the user already uses', () => {
    let config = addDevice(newConfig('opcua'));
    config = setAt(config, '/device/1/name', 'plc1');
    config = setAt(config, '/device/0/point/1', { ...config.device[0].point[0], id: 'temperature_x' });
    const modbus = switchProtocol(config, 'modbus');
    expect(modbus.device.map((d: any) => d.name)).toEqual(['plc1_2', 'plc1']);
    expect(modbus.device[0].point.map((p: any) => p.id)).toEqual(['temperature', 'temperature_x']);
  });

  it('gives a library point with the default id the new protocol default', () => {
    const canbus = switchLibraryProtocol(newLibrary('opcua'), 'canbus');
    expect(canbus.point[0].id).toBe(protocolInfo('canbus').newPoint.id);
  });

  it('keeps a service name that is not the old default, and drops the old [connection]', () => {
    const config = { ...newConfig('modbus'), connector: { protocol: 'modbus', service_name: 'line-3' }, connection: { timeout: '1s' } };
    const next = switchProtocol(config, 'opcua');
    expect(next.connector.service_name).toBe('line-3');
    expect(next['connection']).toBeUndefined();
  });

  it('drops OPC UA only keys when leaving OPC UA', () => {
    const config = setAt(setAt(newConfig('opcua'), '/connector/sampling_interval', '1s'), '/device/0/point/0/subscribe', false);
    const next = switchProtocol(config, 'modbus');
    expect(next.connector.sampling_interval).toBeUndefined();
    expect(next.device[0].point[0].subscribe).toBeUndefined();
  });
});

describe('withProtocol', () => {
  const FILE = '[connector]\nservice_name = "x"\n\n[[device]]\nname = "Pump01"\nprotocol_address = { transport = "tcp", host = "10.0.0.7" }\n\n[[device.point]]\nid = "flow"\ndatatype = "float32"\naddress = { table = "holding", address = 7 }\n';

  it('adds only the key to a file without a protocol, whichever is chosen and chosen again', () => {
    const file = parseToml(FILE);
    for (const protocol of PROTOCOL_IDS) {
      const once = withProtocol('connector', file, file, protocol);
      expect(once).toEqual({ ...file, connector: { ...file['connector'], protocol } });
      expect(withProtocol('connector', file, once, 'modbus')).toEqual({ ...file, connector: { ...file['connector'], protocol: 'modbus' } });
    }
    expect(validateConnectorFile(emitToml(withProtocol('connector', file, file, 'modbus'))).fields).toEqual([]);
    expect(withProtocol('connector', {}, {}, 'snmp')).toEqual({ connector: { protocol: 'snmp' } });
    const library = parseToml('[library]\ntype = "t"\n\n[[point]]\nid = "flow"\naddress = { node_id = "ns=2;s=F" }\n');
    expect(withProtocol('library', library, library, 'opcua')).toEqual({ ...library, library: { type: 't', protocol: 'opcua' } });
  });

  it('switches a file that has one, also an unknown one', () => {
    for (const protocol of ['opcua', 'foo']) {
      const file = parseToml(FILE.replace('[connector]', `[connector]\nprotocol = "${protocol}"`));
      expect(withProtocol('connector', file, file, 'modbus')).toEqual(switchProtocol(file, 'modbus'));
    }
    const library = newLibrary('opcua');
    expect(withProtocol('library', library, library, 'canbus')).toEqual(switchLibraryProtocol(library, 'canbus'));
  });
});

describe('form edits keep what the form does not show', () => {
  it('a point keeps its meta table when its unit changes', () => {
    const text = [
      '[connector]',
      'protocol = "opcua"',
      '',
      '[[device]]',
      'name = "Pump01"',
      'protocol_address = { endpoint = "opc.tcp://127.0.0.1:4840/" }',
      '',
      '  [[device.point]]',
      '  id = "flow"',
      '  datatype = "float64"',
      '  address = { node_id = "ns=2;s=Pump01.Flow" }',
      '  meta = { measurement = { fragment = "process" } }',
      '',
    ].join('\n');
    const edited = emitToml(setAt(parseToml(text), '/device/0/point/0/unit', 'm3/h'));
    const again = parseToml(edited);
    expect(getAt(again, '/device/0/point/0/unit')).toBe('m3/h');
    expect(getAt(again, '/device/0/point/0/meta')).toEqual({ measurement: { fragment: 'process' } });
  });

  it('a port typed in the form is written as a number', () => {
    const config = setAt(newConfig('modbus'), '/device/0/protocol_address/port', 5020);
    expect(emitToml(config)).toMatch(/port\s*=\s*5020\b/);
  });
});

describe('small helpers', () => {
  it('uniqueId, splitList and displayValue', () => {
    expect(uniqueId('a', ['b'])).toBe('a');
    expect(uniqueId('a', ['a', 'a_2'])).toBe('a_3');
    expect(splitList(' demo-sim, , other ')).toEqual(['demo-sim', 'other']);
    expect(displayValue(undefined)).toBe('');
    expect(displayValue(5020)).toBe('5020');
    expect(displayValue({ a: 1 })).toBe('{"a":1}');
  });

  it('pointSummary says how a point is read', () => {
    const opcua = newConfig('opcua');
    expect(pointSummary(opcua, opcua.device[0], opcua.device[0].point[0])).toBe('float64 · subscribed');
    const modbus = newConfig('modbus');
    expect(pointSummary(modbus, { poll_interval: '5s' }, { datatype: 'uint16', report: {} })).toBe('uint16 · polled 5s · own report');
  });
});

describe('isPushed', () => {
  it('counts an OPC UA point as pushed unless it says subscribe = false', () => {
    expect(isPushed('opcua', { id: 'flow' })).toBe(true);
    expect(isPushed('opcua', { id: 'flow', subscribe: true })).toBe(true);
    expect(isPushed('opcua', { id: 'flow', subscribe: false })).toBe(false);
  });

  it('counts SNMP trap and varbind points as pushed, and polls object points', () => {
    expect(isPushed('snmp', { id: 'linkDown', datatype: 'string', address: { trap: '1.3.6.1.6.3.1.1.5.3' } })).toBe(true);
    expect(isPushed('snmp', { id: 'linkUpOrDown', address: { trap: ['1.3.6.1.6.3.1.1.5.3', '1.3.6.1.6.3.1.1.5.4'] } })).toBe(true);
    expect(isPushed('snmp', { id: 'ifIndex', address: { trap: '1.3.6.1.6.3.1.1.5.3', oid: '1.3.6.1.2.1.2.2.1.1' } })).toBe(true);
    expect(isPushed('snmp', { id: 'uptime', address: { oid: '1.3.6.1.2.1.1.3.0' } })).toBe(false);
    expect(isPushed('snmp', { id: 'uptime' })).toBe(false);
  });

  it('counts every CAN bus point as pushed, in its frame', () => {
    expect(isPushed('canbus', { id: 'rpm', address: { message_name: 'ENGINE_STATUS', signal_name: 'RPM' } })).toBe(true);
  });

  it('polls the points of other protocols', () => {
    expect(isPushed('modbus', { id: 'level', address: { table: 'holding', address: 7, count: 2 } })).toBe(false);
    expect(isPushed('modbus', { id: 'level', subscribe: true })).toBe(false);
  });
});

describe('labelOf', () => {
  it('writes keys as sentence-case labels', () => {
    expect(labelOf('poll_interval')).toBe('Poll interval');
    expect(labelOf('point_separator')).toBe('Point separator');
    expect(labelOf('node_id')).toBe('Node ID');
    expect(labelOf('mqtt')).toBe('MQTT');
    expect(labelOf('connect_timeout_s')).toBe('Connect timeout (s)');
  });
});

describe('point library edits', () => {
  it('starts a library with one valid point and adds points with new ids', () => {
    const library = newLibrary('modbus');
    expect(validateLibraryFile(emitLibraryToml(library)).fields).toEqual([]);
    const two = addLibraryPoint(library);
    expect(two.point).toHaveLength(2);
    expect(two.point[1].id).not.toBe(two.point[0].id);
    expect(removeLibraryPoint(two, 0).point).toEqual([two.point[1]]);
  });

  it('switches a library to another protocol, keeping ids and dropping OPC UA namespaces', () => {
    const opcua: Config = { ...newLibrary('opcua'), library: { protocol: 'opcua', type: 'pump', namespaces: ['http://opcfoundation.org/UA/'] } };
    const modbus = switchLibraryProtocol(opcua, 'modbus');
    expect(modbus.library).toEqual({ protocol: 'modbus', type: 'pump' });
    expect(modbus.point[0].id).toBe(opcua.point[0].id);
    expect(modbus.point[0].address).toEqual(protocolInfo('modbus').newPoint.address);
  });
});

describe('addressSummary', () => {
  it('names where a device connects', () => {
    expect(addressSummary('opcua', { endpoint: 'opc.tcp://192.168.0.20:4840/', security_policy: 'None' })).toBe('opc.tcp://192.168.0.20:4840/');
    expect(addressSummary('modbus', { transport: 'tcp', host: '192.168.0.10', port: 502, unit_id: 1 })).toBe('192.168.0.10:502, unit 1');
    expect(addressSummary('modbus', { transport: 'rtu', serial_port: '/dev/ttyRS485', unit_id: 3 })).toBe('/dev/ttyRS485, unit 3');
    expect(addressSummary('snmp', { host: '192.168.0.30' })).toBe('192.168.0.30');
    expect(addressSummary('canbus', { interface: 'can0' })).toBe('can0');
    expect(addressSummary('canopen', { node_id: 5 })).toBe('node 5');
    expect(addressSummary('profibus', { station_address: 3 })).toBe('station 3');
    expect(addressSummary('aveva-pi', { base_url: 'https://pi.example.com/piwebapi' })).toBe('https://pi.example.com/piwebapi');
  });

  it('gives nothing without an address', () => {
    expect(addressSummary('opcua', undefined)).toBeUndefined();
    expect(addressSummary('opcua', {})).toBeUndefined();
    expect(addressSummary('modbus', { transport: 'tcp' })).toBeUndefined();
    expect(addressSummary('bacnet', { host: 'x' })).toBeUndefined();
  });

  it('has nothing to show without the key that says where the device is', () => {
    for (const protocol of PROTOCOL_IDS) {
      for (const transport of protocol === 'modbus' ? ['tcp', 'rtu'] : [undefined]) {
        const key = connectionKey(protocol, transport)!;
        expect(Object.keys(protocolInfo(protocol).protocol_address.properties)).toContain(key);
        expect(addressSummary(protocol, { transport })).toBeUndefined();
        expect(addressSummary(protocol, { transport, [key]: '5' })).toContain('5');
      }
    }
  });

  it('keeps only keys the protocol shape knows as address options', () => {
    for (const [protocol, keys] of Object.entries(ADDRESS_OPTIONS)) {
      const known = Object.keys(protocolInfo(protocol).protocol_address.properties);
      expect(keys.filter(k => !known.includes(k))).toEqual([]);
    }
  });
});
