// An address field that is changed on a point which overrides a library's: the rest of the
// library's address goes along, and nothing is written that the library has already.
import { type Config, getAt, parseToml, setAt } from '../generated/config-builder';
import { LibraryCatalog, type LibrarySource } from './libraries';
import { splitNodeId } from './namespace-points';
import { libraryNamespaces, withBrowsedAddress, withOverriddenAddress } from './override-address';
import { deviceRows } from './points-model';

const UA = 'http://opcfoundation.org/UA/';
const lib = (protocol: string, address: string, more = '', name = 'lib') => ({
  protocol,
  name,
  source: 'repository' as LibrarySource,
  config: parseToml(`[library]\nprotocol = "${protocol}"\n${more}\n[[point]]\nid = "p"\ndatatype = "float32"\naddress = ${address}\n`),
});

/** A flat address as the file has it. */
const inline = (address: Config) => `{ ${Object.entries(address).map(([key, value]) => `${key} = ${JSON.stringify(value)}`).join(', ')} }`;

/** The drawer of a device's point that overrides `p`: a field gives its value, as each key typed does. */
function drawer(protocol: string, library: ReturnType<typeof lib>, own = '', device = '', more = '') {
  const catalog = new LibraryCatalog([library]);
  const start = parseToml(
    `[connector]\nprotocol = "${protocol}"\n\n[[device]]\nname = "d"\npoints_from = ["lib"]\nprotocol_address = { host = "h"${device} }\n\n[[device.point]]\nid = "p"\nunit = "x"\n${own ? `address = ${own}\n` : ''}${more}`
  );
  let copy: Config = start;
  const path = '/device/0/point/0';
  const of = () => ({ protocol, device: 0, path, address: getAt(library.config, '/point/0/address'), namespaces: libraryNamespaces(copy, 0, 'p', protocol, catalog), catalog });
  return {
    start,
    copy: () => copy,
    own: () => getAt(copy, `${path}/address`),
    inForce: () => deviceRows(copy, 0, catalog)[0].point['address'],
    namespaces: () => getAt(copy, '/device/0/protocol_address/namespaces'),
    set: (key: string, value: unknown) => {
      copy = withOverriddenAddress(setAt(copy, `${path}/address/${key}`, value), copy, start, key, of());
    },
    browse: (address: Config) => {
      copy = withBrowsedAddress(setAt(copy, `${path}/address`, address), start, of());
    },
  };
}

describe("the address of a point that overrides a library's", () => {
  const ADDRESSES: [protocol: string, address: string, key: string, value: unknown][] = [
    ['opcua', '{ node_id = "ns=2;s=Temp" }', 'index', 2],
    ['opcua', '{ node_id = "ns=2;s=Temp", index = 4, note = "x" }', 'index', 2],
    ['modbus', '{ table = "holding", address = 7, count = 2 }', 'address', 8],
    ['canbus', '{ message_name = "M", signal_name = "S" }', 'signal_name', 'T'],
    ['canopen', '{ index = 24641, subindex = 1 }', 'subindex', 2],
    ['profibus', '{ direction = "input", byte_offset = 3, bit_offset = 1 }', 'byte_offset', 4],
    ['snmp', '{ oid = "1.3.6.1", type = "gauge" }', 'trap', ['1.3.6.2', '1.3.6.3']],
  ];

  it.each(ADDRESSES)('%s: starts from %s when %s changes, and goes when it says nothing new', (protocol, address, key, value) => {
    const d = drawer(protocol, lib(protocol, address));
    const library = d.inForce();
    d.set(key, value);
    expect(d.own()).toEqual({ ...library, [key]: value });
    d.set(key, library[key]); // the library's own, or cleared where it has none
    expect(d.copy()).toEqual(d.start);
    d.set(key, value);
    d.set(key, undefined); // an empty field has the library's value
    expect(d.copy()).toEqual(d.start);
  });

  it('takes what is typed key by key, through the value of the library', () => {
    const d = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp", index = 2 }'));
    for (const text of ['n', 'ns=2;s=Tem', 'ns=2;s=Temp', 'ns=2;s=Temp1']) {
      d.set('node_id', text);
      expect(d.inForce()).toEqual({ node_id: text, index: 2 });
    }
    d.set('index', 25);
    expect(d.own()).toEqual({ node_id: 'ns=2;s=Temp1', index: 25 });
    d.set('index', undefined);
    expect(d.own()).toEqual({ node_id: 'ns=2;s=Temp1', index: 2 });
  });

  describe('gives an emptied field the value of the library', () => {
    /** Each field is set, then emptied: in one go, and after Apply, when the file has the point's own address. */
    const EMPTIED: [protocol: string, library: string, set: Config, key: string, left: Config | undefined][] = [
      ['opcua', '{ node_id = "ns=2;s=Temp" }', { index: 2 }, 'node_id', { node_id: 'ns=2;s=Temp', index: 2 }],
      ['opcua', '{ node_id = "ns=2;s=Temp" }', { index: 2 }, 'index', undefined],
      ['opcua', '{ node_id = "ns=2;s=Temp" }', { index: 2, node_id: 'ns=2;s=X' }, 'node_id', { node_id: 'ns=2;s=Temp', index: 2 }],
      ['opcua', '{ node_id = "ns=2;s=Temp" }', { index: 2, node_id: 'ns=2;s=X' }, 'index', { node_id: 'ns=2;s=X' }],
      ['opcua', '{ node_id = "ns=2;s=Temp", index = 1 }', { index: 2, node_id: 'ns=2;s=X' }, 'index', { node_id: 'ns=2;s=X', index: 1 }],
      ['opcua', '{ namespace = 2, identifier = "T", index = 1 }', { identifier: 'X', namespace: 3 }, 'identifier', { namespace: 3, identifier: 'T', index: 1 }],
      ['modbus', '{ table = "holding", address = 7 }', { address: 8, count: 2 }, 'address', { table: 'holding', address: 7, count: 2 }],
      ['modbus', '{ table = "holding", address = 7 }', { table: 'input', address: 8 }, 'table', { table: 'holding', address: 8 }],
      ['modbus', '{ table = "holding", address = 7 }', { table: 'input', address: 8 }, 'address', { table: 'input', address: 7 }],
      ['canbus', '{ message_name = "M", signal_name = "S" }', { message_name: 'N', signal_name: 'T' }, 'message_name', { message_name: 'M', signal_name: 'T' }],
      ['canopen', '{ index = 24641 }', { subindex: 2 }, 'index', { index: 24641, subindex: 2 }],
      ['profibus', '{ direction = "input", byte_offset = 3 }', { bit_offset: 1 }, 'direction', { direction: 'input', byte_offset: 3, bit_offset: 1 }],
      ['snmp', '{ oid = "1.3.6.1" }', { trap: '1.3.6.2' }, 'oid', { oid: '1.3.6.1', trap: '1.3.6.2' }],
      ['snmp', '{ oid = "1.3.6.1" }', { trap: '1.3.6.2' }, 'trap', undefined],
      ['aveva-pi', '{ tag = "T" }', { tag: 'U' }, 'tag', undefined],
      // Another way to name the point stays in use, also half typed: the library's own doesn't come between.
      ['opcua', '{ node_id = "ns=2;s=Temp", index = 1 }', { namespace: 3, identifier: 'A' }, 'identifier', { namespace: 3, index: 1 }],
      ['opcua', '{ node_id = "ns=2;s=Temp", index = 1 }', { index: 2, namespace: 3, identifier: 'A' }, 'node_id', { namespace: 3, identifier: 'A', index: 2 }],
      ['opcua', '{ node_id = "ns=2;s=Temp", index = 1 }', { namespace: 3 }, 'namespace', undefined],
      ['opcua', '{ node_id = "ns=2;s=Temp", index = 1 }', { namespace: 3, index: 2 }, 'namespace', { node_id: 'ns=2;s=Temp', index: 2 }],
      ['aveva-pi', '{ tag = "T" }', { path: 'P', tag: 'U' }, 'tag', { path: 'P' }],
      ['aveva-pi', '{ tag = "T" }', { path: 'P' }, 'path', undefined],
    ];

    it.each(EMPTIED)('%s: library %s, set %j, %s emptied', (protocol, address, set, key, left) => {
      const library = lib(protocol, address);
      const d = drawer(protocol, library);
      Object.entries(set).forEach(([k, value]) => d.set(k, value));
      const applied = drawer(protocol, library, inline(d.own()));
      expect(applied.own()).toEqual(d.own());
      for (const opened of [d, applied]) {
        opened.set(key, undefined);
        expect(opened.own()).toEqual(left);
        opened.set(key, set[key] ?? 5);
        opened.set(key, undefined);
        expect(opened.own()).toEqual(left);
      }
    });

    it('but leaves an address without it that the file had so', () => {
      const other = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp", index = 1 }'), '{ node_id = "ns=2;s=X" }');
      other.set('index', 3);
      other.set('node_id', 'ns=2;s=Y');
      other.set('index', undefined);
      expect(other.own()).toEqual({ node_id: 'ns=2;s=Y' });
      other.set('node_id', undefined); // the last key: as in the library
      expect(other.own()).toBeUndefined();

      // One that the file had incomplete stays too, until an edit needs what it lacks.
      const half = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp" }'), '{ index = 2 }');
      half.set('node_id', 'ns=2;s=Y');
      half.set('node_id', undefined);
      expect(half.copy()).toEqual(half.start);
      half.set('index', 3);
      half.set('node_id', 'ns=2;s=Y');
      half.set('node_id', undefined);
      expect(half.own()).toEqual({ node_id: 'ns=2;s=Temp', index: 3 });
    });
  });

  it("keeps an address of the point's own as it was, also one that says less than the library's", () => {
    const d = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp", index = 2 }'), '{ node_id = "ns=2;s=Temp" }');
    d.set('index', 3);
    d.set('index', undefined);
    expect(d.copy()).toEqual(d.start);
    d.set('index', 2);
    expect(d.own()).toBeUndefined();
    d.set('index', 4);
    expect(d.own()).toEqual({ node_id: 'ns=2;s=Temp', index: 4 });
  });

  it('leaves out the other ways to name the point', () => {
    const pi = drawer('aveva-pi', lib('aveva-pi', '{ tag = "T" }'));
    pi.set('path', 'P');
    expect(pi.own()).toEqual({ path: 'P' });
    pi.set('path', undefined);
    expect(pi.copy()).toEqual(pi.start);
    const ua = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp", index = 2 }'));
    ua.set('identifier', 'A');
    expect(ua.own()).toEqual({ index: 2, identifier: 'A' });
    ua.set('namespace', 3);
    ua.set('identifier', undefined);
    ua.set('namespace', undefined);
    expect(ua.copy()).toEqual(ua.start);
  });

  it('writes one trap as the library does', () => {
    const d = drawer('snmp', lib('snmp', '{ trap = ["1.3.6.2"] }'));
    d.set('oid', '1.3.6.1');
    d.set('trap', '1.3.6.2');
    d.set('oid', undefined);
    expect(d.own()).toBeUndefined();
  });

  describe('in OPC UA, numbers the node as the device does', () => {
    const TABLE = `namespaces = ["${UA}", "urn:server", "urn:acme"]`;
    const uriOf = (d: ReturnType<typeof drawer>) => splitNodeId(d.own()['node_id'], d.namespaces());

    it('in its namespace table, which gets what it lacks and gives it back', () => {
      const has = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp" }', TABLE), '', `, namespaces = ["${UA}", "urn:acme"]`);
      has.set('index', 2);
      expect(has.own()).toEqual({ node_id: 'ns=1;s=Temp', index: 2 });
      expect(has.namespaces()).toEqual([UA, 'urn:acme']);
      has.set('index', undefined);
      expect(has.copy()).toEqual(has.start);

      const lacks = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp" }', TABLE), '', `, namespaces = ["${UA}"]`);
      lacks.set('index', 2);
      expect(uriOf(lacks)).toEqual({ uri: 'urn:acme', rest: 's=Temp' });
      lacks.set('index', 25);
      expect(lacks.namespaces()).toEqual([UA, 'urn:acme']);
      lacks.set('index', undefined);
      expect(lacks.copy()).toEqual(lacks.start);
    });

    it('also when an emptied field gives the node back', () => {
      const library = lib('opcua', '{ node_id = "ns=2;s=Temp" }', TABLE);
      const d = drawer('opcua', library, '{ node_id = "ns=0;i=2258", index = 2 }', `, namespaces = ["${UA}"]`);
      d.set('node_id', undefined);
      expect([uriOf(d), d.own()['index']]).toEqual([{ uri: 'urn:acme', rest: 's=Temp' }, 2]);
      expect(d.namespaces()).toEqual([UA, 'urn:acme']);
      d.set('index', undefined);
      expect([d.own(), d.namespaces()]).toEqual([undefined, [UA]]);

      const parts = drawer('opcua', lib('opcua', '{ namespace = 2, identifier = "Temp" }', TABLE), '{ namespace = 0, identifier = "X", index = 2 }', `, namespaces = ["${UA}", "urn:acme"]`);
      parts.set('namespace', undefined);
      expect(parts.own()).toEqual({ namespace: 1, identifier: 'X', index: 2 });
      parts.set('identifier', undefined);
      expect(parts.own()).toEqual({ namespace: 1, identifier: 'Temp', index: 2 });
    });

    it('with a namespace and an identifier', () => {
      const d = drawer('opcua', lib('opcua', '{ namespace = 2, identifier = "Temp" }', TABLE), '', `, namespaces = ["${UA}", "urn:acme"]`);
      d.set('index', 2);
      expect(d.own()).toEqual({ namespace: 1, identifier: 'Temp', index: 2 });
    });

    it("with the library's table, when the device has none and no point depends on the server's numbers", () => {
      const library = lib('opcua', '{ node_id = "ns=2;s=Temp" }', TABLE);
      const d = drawer('opcua', library);
      d.set('index', 2);
      expect([d.own(), d.namespaces()]).toEqual([{ node_id: 'ns=2;s=Temp', index: 2 }, [UA, 'urn:server', 'urn:acme']]);
      d.set('index', undefined);
      expect(d.copy()).toEqual(d.start);
      const other = (address: string) => `\n[[device.point]]\nid = "q"\ndatatype = "bool"\naddress = ${address}\n`;
      const free = drawer('opcua', library, '', '', other('{ node_id = "i=2258" }'));
      free.set('index', 2);
      expect(free.namespaces()).toHaveLength(3);
      const bound = drawer('opcua', library, '', '', other('{ node_id = "ns=4;s=Q" }'));
      bound.set('index', 2);
      expect([bound.own(), bound.namespaces()]).toEqual([{ node_id: 'ns=2;s=Temp', index: 2 }, undefined]);
    });

    it('as the library does, when that has no table or a node outside it', () => {
      const none = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp" }'), '', `, namespaces = ["${UA}"]`);
      none.set('index', 2);
      expect([none.own(), none.namespaces()]).toEqual([{ node_id: 'ns=2;s=Temp', index: 2 }, [UA]]);
      const outside = drawer('opcua', lib('opcua', '{ node_id = "ns=7;s=Temp" }', TABLE), '', `, namespaces = ["${UA}"]`);
      outside.set('index', 2);
      expect([outside.own(), outside.namespaces()]).toEqual([{ node_id: 'ns=7;s=Temp', index: 2 }, [UA]]);
    });

    it('also for the node Browse gives, which goes when it is the one of the library', () => {
      const d = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp" }', TABLE), '', `, namespaces = ["${UA}", "urn:acme"]`);
      d.browse({ node_id: 'ns=1;s=Temp' });
      expect(d.copy()).toEqual(d.start);
      d.browse({ node_id: 'ns=1;s=Other' });
      expect(d.own()).toEqual({ node_id: 'ns=1;s=Other' });
      // The node without the library's array index is another address.
      const element = drawer('opcua', lib('opcua', '{ node_id = "ns=2;s=Temp", index = 2 }'));
      element.browse({ node_id: 'ns=2;s=Temp' });
      expect(element.own()).toEqual({ node_id: 'ns=2;s=Temp' });
    });
  });

  it('has the namespaces of the last library that gives the address', () => {
    const tables = (n: string) => `namespaces = ["${UA}", "urn:${n}"]`;
    const b = lib('opcua', '{ node_id = "ns=1;s=B" }', tables('b'), 'b');
    const unit = { ...lib('opcua', '{}', tables('c'), 'c'), config: parseToml(`[library]\nprotocol = "opcua"\n${tables('c')}\n[[point]]\nid = "p"\nunit = "x"\n`) };
    const catalog = new LibraryCatalog([lib('opcua', '{ node_id = "ns=1;s=A" }', tables('a'), 'a'), b, unit]);
    const of = (refs: string) => libraryNamespaces(parseToml(`[[device]]\npoints_from = ${refs}\n`), 0, 'p', 'opcua', catalog)?.[1];
    expect([of('["a", "b", "c"]'), of('["b", "a"]'), of('["c"]'), of('["elsewhere"]')]).toEqual(['urn:b', 'urn:a', undefined, undefined]);
  });
});
