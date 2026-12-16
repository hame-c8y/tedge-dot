// Incomplete addresses, as both connectors refuse them with the whole file. Verdicts of tedge-dot
// 0.1.0 (C), `tedge-dot read`; the Rust connectors' parsers ask for the same keys.
import { type Config, parseToml } from '../generated/config-builder';
import { addressFaults, otherForms } from './address-check';
import { checkFile } from './file-checks';
import { LibraryCatalog, type LibrarySource } from './libraries';

const DEVICES: Record<string, string> = {
  modbus: '{ transport = "tcp", host = "10.0.0.1" }',
  opcua: '{ endpoint = "opc.tcp://m:4840" }',
  canbus: '{ interface = "can0", database = "x.dbc" }',
  canopen: '{ node_id = 5 }',
  snmp: '{ host = "10.0.0.1" }',
  profibus: '{ station = 3 }',
  'aveva-pi': '{ base_url = "https://pi/piwebapi", data_server = "PI" }',
};
/** By protocol: an address, and what is wrong with it, by key. */
const CASES: Record<string, [address: string, faults: Record<string, string>][]> = {
  modbus: [
    ['{ table = "holding", address = 0 }', {}],
    ['{ table = "holding" }', { address: 'Required' }],
    ['{ address = 7, count = 2 }', { table: 'Required' }],
    ['{ count = 1 }', { table: 'Required', address: 'Required' }],
  ],
  opcua: [
    ['{ node_id = "ns=2;s=A" }', {}],
    ['{ namespace = 0, identifier = "A" }', {}],
    ['{ index = 2 }', { node_id: 'Required' }],
    ['{ namespace = 2, index = 2 }', { identifier: 'Required' }],
    ['{ identifier = "A" }', { namespace: 'Required' }],
    ['{ node_id = "ns=2;s=A", namespace = 2 }', {}],
    ['{ node_id = "" }', { node_id: 'Required' }], // the Rust connector refuses it, the C one reads no node
    ['{ namespace = 2, identifier = "" }', {}],
  ],
  canbus: [
    ['{ message_name = "M", signal_name = "S" }', {}],
    ['{ message_name = "M" }', { signal_name: 'Required' }],
    ['{ signal_name = "S" }', { message_name: 'Required' }],
  ],
  canopen: [
    ['{ index = 24641 }', {}],
    ['{ subindex = 1 }', { index: 'Required' }],
  ],
  profibus: [
    ['{ direction = "input", byte_offset = 0 }', {}],
    ['{ direction = "input" }', { byte_offset: 'Required' }],
    ['{ byte_offset = 0, bit_offset = 1 }', { direction: 'Required' }],
  ],
  snmp: [
    ['{ oid = "1.3.6.1.2.1.1.3.0" }', {}],
    ['{ trap = "1.3.6.1.6.3.1.1.5.3" }', {}],
    ['{ oid = "1.3.6.1.2.1.2.2.1.1", trap = ["1.3.6.1.6.3.1.1.5.3"] }', {}],
    ['{ trap = [] }', { oid: 'Required: oid or trap' }],
    ['{ oid = "1.3.6.1.2.1.2.2.1.1", trap = [] }', { trap: 'Value needed' }],
    ['{ type = "counter64" }', { oid: 'Required: oid or trap' }],
  ],
  'aveva-pi': [
    ['{ tag = "T" }', {}],
    ['{ web_id = "W" }', {}],
    ['{ tag = "" }', { tag: 'Required: tag, path, or web_id' }],
    ['{ tag = "T", path = "P" }', { path: 'Only one of tag, path, and web_id' }],
    ['{ tag = "T", path = "P", web_id = "W" }', { path: 'Only one of tag, path, and web_id', web_id: 'Only one of tag, path, and web_id' }],
  ],
};
const ALL = Object.entries(CASES).flatMap(([protocol, cases]) => cases.map(([address, faults]) => ({ protocol, address, faults, name: `${protocol} ${address}` })));

const deviceFile = (protocol: string, points: string, more = '') =>
  `[connector]\nprotocol = "${protocol}"\nservice_name = "tedge-dot-x"\n\n[[device]]\nname = "M1"\nprotocol_address = ${DEVICES[protocol]}\n${more}\n${points}`;
const point = (address: string | undefined, more = '', table = 'device.point') => `[[${table}]]\nid = "p"\n${more}${address ? `address = ${address}\n` : ''}`;
const DATATYPE = 'datatype = "float32"\n';
const library = (protocol: string, points: string, name = 'lib') => ({ protocol, name, source: 'repository' as LibrarySource, config: parseToml(`[library]\nprotocol = "${protocol}"\n\n${points}`) });
const problems = (text: string, catalog?: LibraryCatalog) => checkFile('connector', text, catalog ? { catalog, unknownLibrariesAsWarnings: true } : {}).fields;
const under = (path: string, faults: Record<string, string>) => Object.entries(faults).map(([key, message]) => [`${path}/${key}`, message]);
const shown = (list: { path: string; message: string }[]) => list.map(p => [p.path, p.message]);

describe('an address that does not name what to read', () => {
  it.each(ALL)('is refused at its field, in a connector file and in a library: $name', ({ protocol, address, faults }) => {
    expect(shown(problems(deviceFile(protocol, point(address, DATATYPE))))).toEqual(under('/device/0/point/0/address', faults));
    const file = checkFile('library', `[library]\nprotocol = "${protocol}"\n\n${point(address, DATATYPE, 'point')}`);
    expect(shown(file.fields)).toEqual(under('/point/0/address', faults));
    expect(Object.fromEntries(addressFaults(protocol, parseToml(`a = ${address}`)['a']).map(f => [f.key, f.message]))).toEqual(faults);
  });

  it.each(ALL)('counts for a point of a library, where it comes from or is replaced: $name', ({ protocol, address, faults }) => {
    const complete = CASES[protocol][0][0];
    const of = (lib: string | undefined, own: string | undefined, more = '') =>
      shown(problems(deviceFile(protocol, own === 'inherited' ? '' : point(own, more), 'points_from = ["lib"]'), new LibraryCatalog([library(protocol, point(lib, DATATYPE, 'point'))])));
    // The whole address counts: the point's own, else the library's, shown where the point can set its own.
    expect(of(complete, address)).toEqual(under('/device/0/point/0/address', faults));
    expect(of(address, complete)).toEqual([]);
    expect(of(address, undefined, 'unit = "x"\n')).toEqual(under('/device/0/point/0/address', faults));
    const inherited = of(address, 'inherited');
    expect(inherited.map(([path]) => path)).toEqual(Object.keys(faults).length ? ['/device/0/points_from'] : []);
    // The connectors drop a point or a device that is switched off before they read its address.
    expect(of(address, undefined, 'enabled = false\n')).toEqual([]);
    expect(shown(problems(deviceFile(protocol, point(address, `${DATATYPE}enabled = false\n`))))).toEqual([]);
    expect(shown(problems(deviceFile(protocol, point(address, DATATYPE), 'enabled = false')))).toEqual([]);
    const off = new LibraryCatalog([library(protocol, point(address, `${DATATYPE}enabled = false\n`, 'point'))]);
    expect(shown(problems(deviceFile(protocol, '', 'points_from = ["lib"]'), off))).toEqual([]);
    expect(shown(problems(deviceFile(protocol, point(undefined, 'enabled = true\n'), 'points_from = ["lib"]'), off))).toEqual(under('/device/0/point/0/address', faults));
  });

  const catalog = (protocol: string, points: string) => new LibraryCatalog([library(protocol, points)]);

  it('says which point of which library it is, once for each library', () => {
    const two = `${point('{ index = 2 }', DATATYPE, 'point')}\n[[point]]\nid = "q"\naddress = { index = 3 }\n`;
    expect(shown(problems(deviceFile('opcua', '', 'points_from = ["lib"]'), catalog('opcua', two)))).toEqual([['/device/0/points_from', 'point "p" of "lib" needs address.node_id']]);
    expect(shown(problems(deviceFile('snmp', '', 'points_from = ["lib"]'), catalog('snmp', point('{ trap = [] }', DATATYPE, 'point'))))).toEqual([['/device/0/points_from', 'point "p" of "lib" needs address.oid or trap']]);
    expect(shown(problems(deviceFile('aveva-pi', '', 'points_from = ["lib"]'), catalog('aveva-pi', point('{ tag = "T", path = "P" }', DATATYPE, 'point'))))).toEqual([
      ['/device/0/points_from', 'point "p" of "lib" can have only one of tag, path, and web_id'],
    ]);
  });

  /** What a point without any address needs. */
  const NEEDS: Record<string, Record<string, string>> = {
    modbus: { table: 'Required', address: 'Required' },
    opcua: { node_id: 'Required' },
    canbus: { message_name: 'Required', signal_name: 'Required' },
    canopen: { index: 'Required' },
    profibus: { direction: 'Required', byte_offset: 'Required' },
    snmp: { oid: 'Required: oid or trap' },
    'aveva-pi': { tag: 'Required: tag, path, or web_id' },
  };
  const refs = 'points_from = ["lib"]';
  const own = '/device/0/point/0/address';

  it.each(Object.entries(NEEDS))('asks for a missing address at its fields, also where a library could have had it: %s', (protocol, faults) => {
    const complete = point(CASES[protocol][0][0], DATATYPE, 'point');
    expect(shown(problems(deviceFile(protocol, point(undefined, DATATYPE))))).toEqual(under(own, faults));
    const other = catalog(protocol, complete.replace('"p"', '"other"'));
    expect(shown(problems(deviceFile(protocol, point(undefined, DATATYPE), refs), other))).toEqual(under(own, faults));
    expect(shown(problems(deviceFile(protocol, point(undefined, DATATYPE), 'points_from = []'), other))).toEqual(under(own, faults));
    const none = catalog(protocol, point(undefined, DATATYPE, 'point'));
    expect(shown(problems(deviceFile(protocol, point(undefined, 'unit = "x"\n'), refs), none))).toEqual(under(own, faults));
    expect(shown(problems(deviceFile(protocol, point(undefined, 'unit = "x"\n'), refs), catalog(protocol, complete)))).toEqual([]);
    // An inherited point has no fields, and a library's point can patch another library's.
    expect(shown(problems(deviceFile(protocol, '', refs), none))).toEqual([['/device/0/points_from', 'point "p" of "lib" needs an address']]);
    expect(checkFile('library', `[library]\nprotocol = "${protocol}"\n\n${point(undefined, 'unit = "x"\n', 'point')}`).fields).toEqual([]);
    expect(shown(problems(deviceFile(protocol, point(undefined, `${DATATYPE}enabled = false\n`))))).toEqual([]);
  });

  it('asks for a missing address as a whole, where it has no fields or they are not known', () => {
    const METHOD = 'access = "call_method"\n';
    expect(shown(problems(deviceFile('opcua', point(undefined, METHOD))))).toEqual([[own, 'is required']]); // Browse gives a method's IDs
    expect(shown(problems(deviceFile('modbus', point(undefined, METHOD))))).toEqual([[own, 'is required']]);
    expect(shown(problems(deviceFile('modbus', point(undefined, DATATYPE)).replace('"modbus"', '"other"')))).toEqual([[own, 'is required']]);
    // Another problem of the address as a whole stays, as it stands.
    expect(shown(problems(deviceFile('modbus', point('"x"', DATATYPE))))).toEqual([[own, 'must be object']]);
  });

  it('leaves what an unknown library could have to a warning', () => {
    const refs = 'points_from = ["lib", "elsewhere"]';
    const check = (own: string, lib: string) => checkFile('connector', deviceFile('opcua', own, refs), { catalog: catalog('opcua', lib), unknownLibrariesAsWarnings: true });
    const warned = (r: ReturnType<typeof check>) => shown(r.warnings).filter(([, message]) => !message.includes('elsewhere'));
    const lib = point('{ index = 2 }', DATATYPE, 'point');
    const inherited = check('', lib);
    expect([shown(inherited.fields), warned(inherited)]).toEqual([[], [['/device/0/points_from', 'point "p" of "lib" needs address.node_id']]]);
    const patched = check(point(undefined, 'unit = "x"\n'), lib);
    expect([shown(patched.fields), warned(patched)]).toEqual([[], [['/device/0/point/0/address/node_id', 'Required']]]);
    // One of its own replaces whatever a library has.
    expect(shown(check(point('{ index = 3 }'), lib).fields)).toEqual([['/device/0/point/0/address/node_id', 'Required']]);
    const none = check(point(undefined, 'unit = "x"\n'), point('{ node_id = "i=1" }', DATATYPE, 'point').replace('"p"', '"q"'));
    expect([shown(none.fields), warned(none)]).toEqual([[], []]);
    const method = check(point('{ object_id = "i=1" }'), '');
    expect(shown(method.fields)).toEqual([['/device/0/point/0/address/method_id', 'Required']]);
  });

  it("asks for a method's two IDs, also where the library makes the point a method", () => {
    const METHOD = 'access = "call_method"\n';
    expect(shown(problems(deviceFile('opcua', point('{ object_id = "i=1", method_id = "i=2" }', METHOD))))).toEqual([]);
    expect(problems(deviceFile('opcua', point('{ object_id = "i=1" }', METHOD))).map(p => p.path)).toEqual(['/device/0/point/0/address/method_id']);
    const lib = catalog('opcua', point('{ object_id = "i=1", method_id = "i=2" }', METHOD, 'point'));
    expect(shown(problems(deviceFile('opcua', point('{ object_id = "i=3" }'), 'points_from = ["lib"]'), lib))).toEqual([['/device/0/point/0/address/method_id', 'Required']]);
    expect(shown(problems(deviceFile('opcua', point('{ object_id = "i=3", method_id = "i=4" }'), 'points_from = ["lib"]'), lib))).toEqual([]);
  });

  it('knows the other ways to name a point', () => {
    expect(otherForms('opcua', 'namespace')).toEqual(['node_id']);
    expect(otherForms('opcua', 'node_id')).toEqual(['namespace', 'identifier']);
    expect(otherForms('opcua', 'index')).toEqual([]);
    expect(otherForms('aveva-pi', 'path')).toEqual(['tag', 'web_id']);
    expect(otherForms('snmp', 'trap')).toEqual([]);
    expect(otherForms('unknown', 'x')).toEqual([]);
    expect(addressFaults('unknown', {} as Config)).toEqual([]);
  });
});
